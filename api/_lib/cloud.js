/*!
 * Our Trade Link — online accounts and sync (runs as a Vercel Function, data in Upstash Redis)
 *
 *  - "Create account" makes a NEW shop with that person as its owner. Every shop's data is private:
 *    an account only ever sees its own shop.
 *  - The owner adds staff accounts (Gmail or mobile number + password). Staff cannot add or remove
 *    accounts. Every account can sign in from any number of phones and computers at the same time.
 *  - Passwords are never stored, only a scrypt hash with a random salt. Sign-in tokens are never
 *    stored, only their SHA-256 hash. Sessions end after 120 days without use, when the password is
 *    changed, or when the owner turns the account off.
 *  - Sync is the same as the shop computer's: last write wins per record (by updatedAt), every
 *    accepted change gets the next revision number, devices ask for "everything after revision N".
 *  - Every edit and delete is written to the shop's change history (who, when, before and after).
 *  - A compressed copy of every shop is saved each night: the last 7 days, then one a week for
 *    8 weeks, then one a month for 12 months.
 *  - The AI helpers (ai.js) answer only when the shop's owner has switched them on.
 */
'use strict';

const crypto = require('crypto');
const zlib = require('zlib');
const { normalizeIdentifier, normalizeDigits } = require('../../public/js/calc.js');

const COLLECTIONS = ['products', 'customers', 'suppliers', 'sales', 'purchases', 'payments', 'adjustments', 'settings'];
const ID_RE = /^[A-Za-z0-9_-]{1,100}$/;
const SHOP_RE = /^s[0-9a-f]{16}$/;
const TOKEN_RE = /^(s[0-9a-f]{16})\.([A-Za-z0-9_-]{43})$/;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const SAFE_RE = /^before-\d{13}$/;

const SESSION_TTL_S = 120 * 24 * 3600;     // signed out after 120 days without use
const SESSION_TOUCH_MS = 6 * 3600 * 1000;  // "last used" is refreshed at most every 6 hours
const MAX_SESSIONS_PER_USER = 20;
const MAX_USERS_PER_SHOP = 50;
const MAX_LOGINS = 1000;
const LOCK_AFTER = 5;                       // wrong passwords before the account is paused
const LOCK_S = 15 * 60;
const MAX_CHANGES = 500;                    // records in one upload
const PAGE = 800;                           // records in one download
const MAX_RECORD_CHARS = 200000;
const MAX_SHOP_RECORDS = 300000;
const BACKUP_DAYS = 7;                      // nightly copies kept: every day for a week,
const BACKUP_WEEKS = 8;                     // then the last one of each week,
const BACKUP_MONTHS = 12;                   // then the last one of each month
const BACKUP_TTL_S = 420 * 24 * 3600;       // old copies are deleted by the rules above; this is only the last resort
const BACKUP_BUDGET = 40 * 1024 * 1024;     // copies of one shop never take more than this
const SAFETY_KEEP = 3;                      // copies made just before everything is erased or replaced
const CODE_MINUTES = 10, CODE_TRIES = 5;    // "forgot password" code: how long it works, how many wrong tries it allows
const CODE_WAIT_S = 60, CODES_PER_DAY = 8;  // next code after a minute, and only so many a day for one Gmail
const WIPE_LIMIT = 30, WIPE_OK_S = 2 * 3600; // more deletes than this in an hour need the account password; how long one check counts
const MANY_DELETES = 25;                    // deletes in one upload that also get such a copy first
const MAX_HISTORY = 3000;                   // edits and deletes remembered per shop
const FREE_BYTES = 256 * 1024 * 1024;       // size of the free online database (Upstash free plan)
const AI_PER_MINUTE = 8, AI_PER_SHOP_DAY = 80, AI_PER_DAY = 600;
const FREE_PER_SHOP_DAY = 40, FREE_PER_DAY = 95; // the free online AI answers 100 questions a day for the whole website

class CloudError extends Error {
  constructor(code, status, extra) { super(code); this.code = code; this.status = status || 400; Object.assign(this, extra || {}); }
}

function sha256(s) { return crypto.createHash('sha256').update(String(s)).digest('hex'); }
function hex(n) { return crypto.randomBytes(n).toString('hex'); }
function hashPassword(password, salt) {
  return crypto.scryptSync(String(password), salt, 64, { N: 16384, r: 8, p: 1 }).toString('hex');
}
function safeEqualHex(a, b) {
  const x = Buffer.from(String(a), 'hex'), y = Buffer.from(String(b), 'hex');
  return x.length === y.length && x.length > 0 && crypto.timingSafeEqual(x, y);
}
function cleanName(s) { return String(s == null ? '' : s).replace(/\s+/g, ' ').trim().slice(0, 60); }
function cleanUa(s) { return String(s || '').slice(0, 200); }
function parse(s) { if (s == null) return null; try { return JSON.parse(s); } catch (e) { return null; } }
function pairs(flat) { const out = []; for (let i = 0; i + 1 < (flat || []).length; i += 2) out.push([flat[i], flat[i + 1]]); return out; }
function isoDay(ms) { return new Date(ms).toISOString().slice(0, 10); }
function weekOf(day) { return Math.floor((Date.parse(day) / 86400000 + 3) / 7); } // Monday to Sunday

/** Which nightly copies to keep. list: [{ day, bytes }], newest first. */
function keepBackups(list, today) {
  const age = (d) => Math.round((Date.parse(today) - Date.parse(d)) / 86400000);
  const weeks = new Set(), months = new Set(), keep = [];
  list.forEach((x, i) => {
    const w = weekOf(x.day), m = x.day.slice(0, 7), a = age(x.day);
    const lastOfWeek = !weeks.has(w) && a < BACKUP_WEEKS * 7 + 7, lastOfMonth = !months.has(m) && a < BACKUP_MONTHS * 31;
    weeks.add(w); months.add(m);
    if (i === 0 || a < BACKUP_DAYS || lastOfWeek || lastOfMonth) keep.push(x);
  });
  let bytes = 0;
  return new Set(keep.filter((x, i) => { bytes += x.bytes || 0; return i < 2 || bytes <= BACKUP_BUDGET; }).map((x) => x.day));
}

/* Copies are packed with Brotli (about a quarter smaller than gzip). Older gzip copies can still be read. */
function pack(obj) {
  const raw = Buffer.from(JSON.stringify(obj));
  return { raw: raw.length, text: 'b1:' + zlib.brotliCompressSync(raw, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 9, [zlib.constants.BROTLI_PARAM_LGWIN]: 24, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: raw.length } }).toString('base64') };
}
function unpack(text) {
  const br = String(text).startsWith('b1:'), buf = Buffer.from(br ? text.slice(3) : text, 'base64');
  return JSON.parse((br ? zlib.brotliDecompressSync(buf) : zlib.gunzipSync(buf)).toString('utf8'));
}

/* ---------- change history ---------- */

const QUIET = new Set(['id', 'updatedAt', 'updatedBy', 'createdAt', 'createdBy', 'deletedAt', 'deletedBy', 'deleted', '_rev', 'demo', 'img']);
function shortValue(v) {
  if (v == null || v === '') return null;
  if (Array.isArray(v)) return v.slice(0, 20).map((x) => (x && typeof x === 'object' && x.productId ? [String(x.productId).slice(0, 60), Number(x.qty) || 0, Number(x.rate) || 0] : String(typeof x === 'object' ? JSON.stringify(x) : x).slice(0, 60)));
  if (typeof v === 'object') return JSON.stringify(v).slice(0, 200);
  return typeof v === 'string' ? v.slice(0, 120) : v;
}
/** What an accepted change did to a saved record; null for new records and changes nobody can see. */
function changeEntry(col, rec, before, userId, at) {
  if (!before) return null;
  const e = { at, by: userId, col, id: rec.id, no: String(rec.no || rec.name || rec.name_en || before.no || before.name || '').slice(0, 60) };
  if (rec.deleted && !before.deleted) return Object.assign(e, { act: 'deleted' });
  if (rec.deleted) return null;
  e.act = before.deleted ? 'restored' : 'edited';
  e.ch = [];
  for (const k of new Set(Object.keys(before).concat(Object.keys(rec)))) {
    if (QUIET.has(k) || e.ch.length >= 12) continue;
    if (JSON.stringify(before[k] == null || before[k] === '' ? null : before[k]) !== JSON.stringify(rec[k] == null || rec[k] === '' ? null : rec[k])) e.ch.push([k, shortValue(before[k]), shortValue(rec[k])]);
  }
  return e.act === 'restored' || e.ch.length ? e : null;
}
function tempPassword() {
  const chars = 'abcdefghjkmnpqrstuvwxyz23456789', b = crypto.randomBytes(8);
  let s = '';
  for (let i = 0; i < 8; i++) s += chars[b[i] % chars.length];
  return s;
}
function checkPassword(pw) {
  pw = String(pw == null ? '' : pw);
  if (pw.length < 6) throw new CloudError('err_password_short');
  if (pw.length > 128) throw new CloudError('err_password_long');
  return pw;
}
function validRecord(col, rec) {
  return COLLECTIONS.includes(col) && rec && typeof rec === 'object' && !Array.isArray(rec) &&
    typeof rec.id === 'string' && ID_RE.test(rec.id) &&
    typeof rec.updatedAt === 'number' && isFinite(rec.updatedAt);
}
function publicUser(u) {
  return {
    id: u.id, name: u.name, identifier: u.identifier, idType: u.idType, role: u.role,
    createdAt: u.createdAt, lastLoginAt: u.lastLoginAt || null, loginCount: u.loginCount || 0,
    disabled: !!u.disabled, passwordChangedAt: u.passwordChangedAt || null, hasGmail: !!codeGmail(u)
  };
}
/** The Gmail that gets the "forgot password" codes of an account: its own, or the one added to a mobile-number account. */
function codeGmail(u) { return u.idType === 'email' ? u.identifier : u.recovery || ''; }
/** What a person sees of the own account. Others in the shop only see whether there is a Gmail, not which one. */
function ownUser(u) { return Object.assign(publicUser(u), u.recovery ? { recovery: u.recovery } : {}); }
function recoveryGmail(raw) {
  const id = normalizeIdentifier(raw);
  if (!id || id.type !== 'email') throw new CloudError('err_recovery_gmail');
  return id.value;
}
function publicShop(info, shopId) {
  return info ? { id: info.id, name: info.name, createdAt: info.createdAt } : { id: shopId, name: 'Our Trade Link', createdAt: null };
}

const P = 'otl:';
const K = {
  id: (v) => P + 'id:' + v,                         // Gmail/mobile -> "shopId:userId"
  shops: P + 'shops',                               // every shop (for nightly backups)
  info: (s) => P + 's:' + s + ':info',
  users: (s) => P + 's:' + s + ':users',            // userId -> account (with password hash)
  logins: (s) => P + 's:' + s + ':logins',          // newest first
  rev: (s) => P + 's:' + s + ':rev',                // last finished revision
  data: (s) => P + 's:' + s + ':d',                 // "col/id" -> record
  index: (s) => P + 's:' + s + ':z',                // "col/id" scored by revision
  lock: (s) => P + 's:' + s + ':lock',
  userSessions: (s, u) => P + 's:' + s + ':ss:' + u,
  session: (h) => P + 'ss:' + h,
  fail: (id) => P + 'fail:' + id,
  code: (id) => P + 'code:' + id,                   // "forgot password" code (only its hash), gone after 10 minutes
  codeTries: (id) => P + 'codetry:' + id,
  codeWait: (id) => P + 'codewait:' + id,
  wipeOk: (h) => P + 'wipeok:' + h,                 // this sign-in just gave the account password to erase or replace everything
  wipes: (h) => P + 'wipes:' + h,                   // entries this sign-in deleted in the last hour
  rate: (kind, ip) => P + 'rl:' + kind + ':' + ip,
  backup: (s, day) => P + 's:' + s + ':bk:' + day,
  backups: (s) => P + 's:' + s + ':bks',
  safety: (s) => P + 's:' + s + ':safe',            // copies made before a full erase
  backupRun: (day) => P + 'bkrun:' + day,
  history: (s) => P + 's:' + s + ':hist'            // edits and deletes, newest first
};

function createCloud(opts) {
  const r = opts.redis;
  const now = opts.now || Date.now;
  const log = opts.log || (() => {});
  const ai = opts.ai || null;
  const mail = opts.mail || null;
  const sleep = opts.sleep || ((ms) => new Promise((res) => setTimeout(res, ms)));

  /* ---------------- helpers ---------------- */

  async function rateLimit(kind, ip, max, windowS) {
    if (!ip) return;
    const k = K.rate(kind, ip);
    const n = await r.cmd('INCR', k);
    if (n === 1) await r.cmd('EXPIRE', k, windowS);
    if (n > max) throw new CloudError('err_rate_limited', 429, { retryAfter: windowS });
  }

  function loginEntry(shopId, entry) {
    return [['LPUSH', K.logins(shopId), JSON.stringify(Object.assign({ at: now() }, entry))], ['LTRIM', K.logins(shopId), 0, MAX_LOGINS - 1]];
  }

  function newSessionCmds(shopId, user, meta) {
    const token = shopId + '.' + crypto.randomBytes(32).toString('base64url');
    const h = sha256(token);
    const s = { shop: shopId, user: user.id, at: now(), seen: now(), ip: meta.ip || '', ua: cleanUa(meta.ua) };
    return { token, cmds: [['SET', K.session(h), JSON.stringify(s), 'EX', SESSION_TTL_S], ['SADD', K.userSessions(shopId, user.id), h]] };
  }

  /** Keep at most MAX_SESSIONS_PER_USER sign-ins per account; forget ones that already ended. */
  async function tidySessions(shopId, userId) {
    const setKey = K.userSessions(shopId, userId);
    if ((await r.cmd('SCARD', setKey)) <= MAX_SESSIONS_PER_USER) return;
    const hashes = await r.cmd('SMEMBERS', setKey);
    const vals = await r.cmd('MGET', ...hashes.map(K.session));
    const alive = [], dead = [];
    hashes.forEach((h, i) => { const s = parse(vals[i]); if (s) alive.push({ h, seen: s.seen || 0 }); else dead.push(h); });
    alive.sort((a, b) => a.seen - b.seen);
    const drop = dead.concat(alive.slice(0, Math.max(0, alive.length - MAX_SESSIONS_PER_USER)).map((x) => x.h));
    if (drop.length) await r.pipeline([['DEL', ...drop.map(K.session)], ['SREM', setKey, ...drop]]);
  }

  async function endSessions(shopId, userId, exceptHash) {
    const setKey = K.userSessions(shopId, userId);
    const hashes = await r.cmd('SMEMBERS', setKey);
    const drop = hashes.filter((h) => h !== exceptHash);
    if (drop.length) await r.pipeline([['DEL', ...drop.map(K.session)], ['SREM', setKey, ...drop]]);
  }

  /** Who is calling? withRev also reads the shop's revision in the same round trip (one command). */
  async function authenticate(token, withRev) {
    const m = TOKEN_RE.exec(String(token || ''));
    if (!m) return null;
    const shopId = m[1], h = sha256(token);
    const keys = [K.session(h)];
    if (withRev) keys.push(K.rev(shopId));
    const vals = await r.cmd('MGET', ...keys);
    const s = parse(vals[0]);
    if (!s || s.shop !== shopId) return null;
    if (now() - (s.seen || 0) > SESSION_TOUCH_MS) {
      s.seen = now();
      await r.cmd('SET', K.session(h), JSON.stringify(s), 'EX', SESSION_TTL_S);
    }
    return { shopId, userId: s.user, hash: h, session: s, rev: withRev ? Number(vals[1] || 0) : undefined };
  }

  /** Signed-in account with its details (role, name). Null if signed out or turned off. */
  async function authUser(token) {
    const a = await authenticate(token, false);
    if (!a) return null;
    const user = parse(await r.cmd('HGET', K.users(a.shopId), a.userId));
    if (!user || user.disabled) return null;
    a.user = user;
    return a;
  }

  async function shopInfo(shopId) { return parse(await r.cmd('GET', K.info(shopId))); }

  /** Claim a Gmail/mobile for a new account. A claim left behind by an unfinished sign-up is reused. */
  async function claimIdentifier(value, shopId, userId) {
    const ok = await r.cmd('SET', K.id(value), shopId + ':' + userId, 'NX');
    if (ok === 'OK') return;
    const cur = String((await r.cmd('GET', K.id(value))) || '');
    const [cs, cu] = cur.split(':');
    if (cs && cu && (await r.cmd('HEXISTS', K.users(cs), cu))) throw new CloudError('err_exists', 409);
    await r.cmd('SET', K.id(value), shopId + ':' + userId);
  }

  function newUser(body, role, meta, extra) {
    const id = normalizeIdentifier(body.identifier);
    if (!id) throw new CloudError('err_identifier');
    const name = cleanName(body.name);
    if (name.length < 2) throw new CloudError('err_name');
    const password = checkPassword(body.password);
    const salt = hex(16);
    const recovery = id.type === 'phone' && body.recovery ? { recovery: recoveryGmail(body.recovery) } : {};
    return Object.assign({
      id: 'u-' + hex(6), name, identifier: id.value, idType: id.type, role,
      salt, hash: hashPassword(password, salt),
      createdAt: now(), createdIp: meta.ip || '', createdUa: cleanUa(meta.ua),
      lastLoginAt: null, loginCount: 0, disabled: false
    }, recovery, extra || {});
  }

  async function withShopLock(shopId, fn) {
    const k = K.lock(shopId), v = hex(8);
    let got = false;
    for (let i = 0; i < 25 && !got; i++) {
      got = (await r.cmd('SET', k, v, 'NX', 'PX', 15000)) === 'OK';
      if (!got) await sleep(80 + i * 40 + Math.floor(Math.random() * 60));
    }
    if (!got) throw new CloudError('busy', 503, { retryAfter: 2 });
    const started = Date.now();
    try {
      return await fn();
    } finally {
      if (Date.now() - started < 12000) await r.cmd('DEL', k).catch(() => {}); // after 15 s the lock frees itself
    }
  }

  /* ---------------- accounts ---------------- */

  async function signup(body, meta) {
    body = body || {};
    await rateLimit('signup', meta.ip, 10, 3600);
    const shopId = 's' + hex(8);
    const user = newUser(body, 'owner', meta, { lastLoginAt: now(), loginCount: 1 });
    await claimIdentifier(user.identifier, shopId, user.id);
    const info = { id: shopId, name: cleanName(body.shopName) || 'Our Trade Link', ownerId: user.id, createdAt: now() };
    const sess = newSessionCmds(shopId, user, meta);
    await r.multi([
      ['SET', K.info(shopId), JSON.stringify(info)],
      ['HSET', K.users(shopId), user.id, JSON.stringify(user)],
      ['SET', K.rev(shopId), '0'],
      ['SADD', K.shops, shopId]
    ].concat(sess.cmds, loginEntry(shopId, { userId: user.id, identifier: user.identifier, ok: true, kind: 'signup', ip: meta.ip || '', ua: cleanUa(meta.ua) })));
    log('shop created', shopId);
    return { token: sess.token, user: ownUser(user), shop: publicShop(info) };
  }

  async function login(body, meta) {
    body = body || {};
    const id = normalizeIdentifier(body.identifier);
    if (!id) throw new CloudError('err_identifier');
    await rateLimit('login', meta.ip, 40, 600);
    const [fails, claim] = await r.cmd('MGET', K.fail(id.value), K.id(id.value));
    if (Number(fails) >= LOCK_AFTER) {
      const ttl = await r.cmd('TTL', K.fail(id.value));
      throw new CloudError('err_locked', 429, { retryAfter: ttl > 0 ? ttl : LOCK_S });
    }
    let user = null, shopId = null;
    if (claim) {
      const parts = String(claim).split(':');
      shopId = parts[0];
      user = parse(await r.cmd('HGET', K.users(shopId), parts[1]));
    }
    // always spend the same hashing time, so an unknown Gmail/mobile looks like a wrong password
    const ok = user ? safeEqualHex(hashPassword(String(body.password || ''), user.salt), user.hash) : (hashPassword('x', 'otl-dummy-salt'), false);
    const who = { identifier: id.value, ip: meta.ip || '', ua: cleanUa(meta.ua) };
    if (!ok) {
      const cmds = [['INCR', K.fail(id.value)], ['EXPIRE', K.fail(id.value), LOCK_S]];
      if (user) cmds.push(...loginEntry(shopId, Object.assign({ userId: user.id, ok: false, kind: 'login', reason: 'wrong' }, who)));
      await r.pipeline(cmds);
      throw new CloudError('err_login', 401);
    }
    if (user.disabled) {
      await r.pipeline(loginEntry(shopId, Object.assign({ userId: user.id, ok: false, kind: 'login', reason: 'disabled' }, who)));
      throw new CloudError('err_disabled', 403);
    }
    user.lastLoginAt = now();
    user.loginCount = (user.loginCount || 0) + 1;
    const sess = newSessionCmds(shopId, user, meta);
    const res = await r.multi([['HSET', K.users(shopId), user.id, JSON.stringify(user)], ['DEL', K.fail(id.value)], ['GET', K.info(shopId)]]
      .concat(sess.cmds, loginEntry(shopId, Object.assign({ userId: user.id, ok: true, kind: 'login' }, who))));
    await tidySessions(shopId, user.id);
    return { token: sess.token, user: ownUser(user), shop: publicShop(parse(res[2]), shopId) };
  }

  /* ---------------- forgot password: a code sent to the account's Gmail ---------------- */

  /** Step 1. The answer is the same whether or not there is such an account, or a Gmail on it. */
  async function forgot(body, meta) {
    const id = normalizeIdentifier(body && body.identifier);
    if (!id) throw new CloudError('err_forgot_gmail');
    if (!mail) throw new CloudError('err_mail_off', 503);
    await rateLimit('forgot', meta.ip, 20, 3600);
    if ((await r.cmd('SET', K.codeWait(id.value), '1', 'NX', 'EX', CODE_WAIT_S)) !== 'OK') {
      const ttl = await r.cmd('TTL', K.codeWait(id.value));
      throw new CloudError('err_code_wait', 429, { retryAfter: ttl > 0 ? ttl : CODE_WAIT_S });
    }
    await rateLimit('forgot-id', id.value, CODES_PER_DAY, 24 * 3600);
    const out = { minutes: CODE_MINUTES, wait: CODE_WAIT_S };
    const claim = await r.cmd('GET', K.id(id.value));
    const user = claim ? parse(await r.cmd('HGET', K.users(claim.split(':')[0]), claim.split(':')[1])) : null;
    const to = user && !user.disabled ? codeGmail(user) : '';
    if (!to) return out;
    if (to !== id.value) { // several mobile accounts can share one Gmail: it too gets only so many codes a day
      try { await rateLimit('forgot-id', to, CODES_PER_DAY, 24 * 3600); } catch (e) { if (e.code === 'err_rate_limited') return out; throw e; }
    }
    const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0'), salt = hex(16);
    await r.multi([['SET', K.code(id.value), JSON.stringify({ salt, hash: hashPassword(code, salt), claim }), 'EX', CODE_MINUTES * 60], ['DEL', K.codeTries(id.value)]]);
    try {
      await mail.sendCode({ to, name: user.name, code, minutes: CODE_MINUTES, account: id.type === 'phone' ? '•••••••' + id.value.slice(-4) : '' });
    } catch (e) {
      log('code mail failed', e && e.message);
      await r.pipeline([['DEL', K.code(id.value)], ['DEL', K.codeWait(id.value)]]);
      throw new CloudError(e && e.signIn ? 'err_mail_login' : 'err_mail_failed', 502);
    }
    return out;
  }

  /** Step 2. The right code sets a new password, signs every other device out and signs this one in. */
  async function recover(body, meta) {
    body = body || {};
    const id = normalizeIdentifier(body.identifier);
    if (!id) throw new CloudError('err_forgot_gmail');
    const next = checkPassword(body.password);
    await rateLimit('recover', meta.ip, 40, 3600);
    const [tries, raw] = await r.pipeline([['INCR', K.codeTries(id.value)], ['GET', K.code(id.value)]]);
    if (tries === 1) await r.cmd('EXPIRE', K.codeTries(id.value), CODE_MINUTES * 60);
    const saved = parse(raw);
    // the same hashing time and the same answer, whatever is wrong
    const right = safeEqualHex(hashPassword(normalizeDigits(body.code).replace(/\D/g, ''), saved ? saved.salt : 'otl-dummy-salt'), saved ? saved.hash : hex(64));
    if (!saved || tries > CODE_TRIES || !right) {
      if (saved && tries >= CODE_TRIES) await r.cmd('DEL', K.code(id.value));
      throw new CloudError('err_code', 403);
    }
    const [shopId, userId] = String(saved.claim).split(':');
    const [claim, userRaw] = await r.pipeline([['GET', K.id(id.value)], ['HGET', K.users(shopId), userId]]);
    const user = parse(userRaw);
    if (claim !== saved.claim || !user || user.disabled) throw new CloudError('err_code', 403);
    if ((await r.cmd('DEL', K.code(id.value))) !== 1) throw new CloudError('err_code', 403); // one code works once
    user.salt = hex(16);
    user.hash = hashPassword(next, user.salt);
    user.passwordChangedAt = now();
    user.lastLoginAt = now();
    user.loginCount = (user.loginCount || 0) + 1;
    await endSessions(shopId, userId);
    const sess = newSessionCmds(shopId, user, meta);
    const res = await r.multi([['HSET', K.users(shopId), userId, JSON.stringify(user)], ['DEL', K.fail(id.value), K.codeTries(id.value), K.codeWait(id.value)], ['GET', K.info(shopId)]]
      .concat(sess.cmds, loginEntry(shopId, { userId, identifier: id.value, ip: meta.ip || '', ua: cleanUa(meta.ua), ok: true, kind: 'recover' })));
    if (mail && codeGmail(user)) await mail.sendChanged({ to: codeGmail(user) }).catch((e) => log('notice mail failed', e && e.message));
    return { token: sess.token, user: ownUser(user), shop: publicShop(parse(res[2]), shopId) };
  }

  async function logout(a) {
    await r.pipeline([['DEL', K.session(a.hash)], ['SREM', K.userSessions(a.shopId, a.userId), a.hash]]
      .concat(loginEntry(a.shopId, { userId: a.userId, ok: true, kind: 'logout' })));
    return {};
  }

  function historyFrom(rawList, userId, limit) {
    const out = [];
    for (const raw of rawList || []) {
      const l = parse(raw);
      if (!l || (userId && l.userId !== userId)) continue;
      out.push({ at: l.at, userId: l.userId || null, identifier: l.identifier || '', ok: !!l.ok, kind: l.kind || 'login', reason: l.reason || '', ip: l.ip || '', ua: l.ua || '' });
      if (out.length >= limit) break;
    }
    return out;
  }

  async function me(a) {
    const [logins, info] = await r.pipeline([['LRANGE', K.logins(a.shopId), 0, 299], ['GET', K.info(a.shopId)]]);
    return { user: ownUser(a.user), shop: publicShop(parse(info), a.shopId), logins: historyFrom(logins, a.user.id, 30) };
  }

  async function list(a) {
    const [usersRaw, logins, info] = await r.pipeline([['HGETALL', K.users(a.shopId)], ['LRANGE', K.logins(a.shopId), 0, 299], ['GET', K.info(a.shopId)]]);
    const users = pairs(usersRaw).map(([, v]) => parse(v)).filter(Boolean).sort((x, y) => (x.createdAt || 0) - (y.createdAt || 0));
    const counts = users.length ? await r.pipeline(users.map((u) => ['SCARD', K.userSessions(a.shopId, u.id)])) : [];
    const isOwner = a.user.role === 'owner';
    return {
      users: users.map((u, i) => Object.assign(u.id === a.user.id ? ownUser(u) : publicUser(u), { activeSessions: counts[i] || 0 })),
      me: a.user.id,
      isOwner,
      shop: publicShop(parse(info), a.shopId),
      logins: isOwner ? historyFrom(logins, null, 100) : historyFrom(logins, a.user.id, 30)
    };
  }

  function requireOwner(a) { if (a.user.role !== 'owner') throw new CloudError('err_owner_only', 403); }

  async function findUser(a, id) {
    if (typeof id !== 'string' || !ID_RE.test(id)) throw new CloudError('err_not_found', 404);
    const u = parse(await r.cmd('HGET', K.users(a.shopId), id));
    if (!u) throw new CloudError('err_not_found', 404);
    if (u.id === a.user.id) throw new CloudError('err_self', 400);
    return u;
  }

  async function addUser(a, body, meta) {
    requireOwner(a);
    body = body || {};
    if ((await r.cmd('HLEN', K.users(a.shopId))) >= MAX_USERS_PER_SHOP) throw new CloudError('err_too_many_users', 400);
    const user = newUser(body, 'admin', meta, { addedBy: a.user.id });
    await claimIdentifier(user.identifier, a.shopId, user.id);
    await r.multi([['HSET', K.users(a.shopId), user.id, JSON.stringify(user)]]
      .concat(loginEntry(a.shopId, { userId: user.id, identifier: user.identifier, ok: true, kind: 'signup', by: a.user.id, ip: meta.ip || '', ua: cleanUa(meta.ua) })));
    return { user: publicUser(user) };
  }

  async function setDisabled(a, body) {
    requireOwner(a);
    const u = await findUser(a, body && body.id);
    u.disabled = !!body.disabled;
    await r.cmd('HSET', K.users(a.shopId), u.id, JSON.stringify(u));
    if (u.disabled) await endSessions(a.shopId, u.id);
    return { user: publicUser(u) };
  }

  async function resetPassword(a, body) {
    requireOwner(a);
    const u = await findUser(a, body && body.id);
    const temp = tempPassword();
    u.salt = hex(16);
    u.hash = hashPassword(temp, u.salt);
    u.passwordChangedAt = now();
    await r.pipeline([['HSET', K.users(a.shopId), u.id, JSON.stringify(u)], ['DEL', K.fail(u.identifier)]]);
    await endSessions(a.shopId, u.id);
    return { tempPassword: temp, user: publicUser(u) };
  }

  async function changePassword(a, body) {
    body = body || {};
    const u = a.user;
    if (!safeEqualHex(hashPassword(String(body.current || ''), u.salt), u.hash)) throw new CloudError('err_current_password', 403);
    const next = checkPassword(body.next);
    u.salt = hex(16);
    u.hash = hashPassword(next, u.salt);
    u.passwordChangedAt = now();
    await r.cmd('HSET', K.users(a.shopId), u.id, JSON.stringify(u));
    await endSessions(a.shopId, u.id, a.hash); // other devices sign in again with the new password
    return { user: ownUser(u) };
  }

  /** A mobile-number account adds or changes the Gmail that gets its codes. Only with the account password. */
  async function setRecovery(a, body) {
    body = body || {};
    const u = a.user;
    if (u.idType === 'email') throw new CloudError('err_recovery_gmail'); // its own Gmail already gets the codes
    await rateLimit('recovery', a.shopId + ':' + u.id, 10, 600);
    const gmail = recoveryGmail(body.gmail);
    if (!safeEqualHex(hashPassword(String(body.password || ''), u.salt), u.hash)) throw new CloudError('err_current_password', 403);
    u.recovery = gmail;
    await r.pipeline([['HSET', K.users(a.shopId), u.id, JSON.stringify(u)], ['DEL', K.code(u.identifier)]]); // a code sent to an earlier Gmail stops working
    return { user: ownUser(u) };
  }

  /** The owner's password once more, before everything is erased or replaced. A copy of the shop is put aside first. */
  async function verify(a, body) {
    requireOwner(a);
    await rateLimit('verify', a.shopId + ':' + a.userId, 10, 600);
    if (!safeEqualHex(hashPassword(String((body && body.password) || ''), a.user.salt), a.user.hash)) throw new CloudError('err_wrong_password', 403);
    await safetyCopy(a.shopId); // no copy, no erase: an error here stops it
    await r.cmd('SET', K.wipeOk(a.hash), '1', 'EX', WIPE_OK_S);
    return { verified: true };
  }

  /* ---------------- sync ---------------- */

  function stamp(rec, existing, userId) {
    const out = Object.assign({}, rec);
    delete out._rev;
    if (!out.createdBy) out.createdBy = existing ? existing.createdBy : userId;
    if (!out.createdBy) delete out.createdBy;
    if (!out.updatedBy) out.updatedBy = userId;
    if (out.deleted && !(existing && existing.deleted) && !out.deletedBy) out.deletedBy = userId;
    return out;
  }

  /** Deleting single entries is free; deleting many needs the account password first (see verify). */
  async function mayDelete(a, n) {
    const [ok, total] = await r.pipeline([['GET', K.wipeOk(a.hash)], ['INCRBY', K.wipes(a.hash), n]]);
    if (total === n) await r.cmd('EXPIRE', K.wipes(a.hash), 3600);
    if (ok || total <= WIPE_LIMIT) return true;
    await r.cmd('INCRBY', K.wipes(a.hash), -n); // not deleted, so not counted
    return false;
  }

  async function sync(a, body) {
    body = body || {};
    if (body.dbId && body.dbId !== a.shopId) throw new CloudError('err_wrong_shop', 409);
    const sinceRev = Math.max(0, Math.floor(Number(body.sinceRev) || 0));
    const changes = Array.isArray(body.changes) ? body.changes : [];
    if (changes.length > MAX_CHANGES) throw new CloudError('too_many_changes', 413);
    let rev = a.rev, accepted = 0, rejected = 0, invalid = 0;
    const stale = [], written = new Map(), refused = [];

    const valid = [];
    for (const ch of changes) {
      if (!ch || !validRecord(ch.col, ch.rec)) { invalid++; continue; }
      let size = 0;
      try { size = JSON.stringify(ch.rec).length; } catch (e) { size = Infinity; }
      if (size > MAX_RECORD_CHARS) { invalid++; continue; }
      valid.push(ch);
    }

    if (valid.length) {
      await withShopLock(a.shopId, async () => {
        const keys = valid.map((ch) => ch.col + '/' + ch.rec.id);
        const [curRev, existingRaw, count] = await r.pipeline([['GET', K.rev(a.shopId)], ['HMGET', K.data(a.shopId), ...keys], ['HLEN', K.data(a.shopId)]]);
        rev = Number(curRev || 0);
        const batch = new Map(), before = new Map();
        let fresh = 0;
        valid.forEach((ch, i) => {
          const key = keys[i];
          const existing = batch.has(key) ? batch.get(key) : parse(existingRaw[i]);
          if (!existing) fresh++;
          else if (!before.has(key) && !batch.has(key)) before.set(key, existing);
          if (!existing || ch.rec.updatedAt > existing.updatedAt) {
            batch.set(key, stamp(ch.rec, existing, a.userId));
            accepted++;
          } else if (ch.rec.updatedAt < existing.updatedAt) {
            rejected++;
            stale.push({ key, col: ch.col, rec: existing }); // the device must take the newer online copy
          }
          // equal updatedAt = same version, nothing to do
        });
        if (count + fresh > MAX_SHOP_RECORDS) throw new CloudError('err_shop_full', 507);
        // however it was started, a mass delete never happens without a copy to go back to
        const gone = [...batch].filter(([k, rec]) => rec.deleted && before.has(k) && !before.get(k).deleted && !before.get(k).demo);
        if (gone.length && !(await mayDelete(a, gone.length))) {
          // put back as they were; one step newer than the delete, so every device takes them again
          for (const [k, rec] of gone) {
            batch.set(k, Object.assign({}, before.get(k), { updatedAt: rec.updatedAt + 1 }));
            refused.push({ col: k.slice(0, k.indexOf('/')), id: rec.id });
          }
          accepted -= gone.length;
        } else if (gone.length >= MANY_DELETES) await safetyCopy(a.shopId, 3600 * 1000);
        const back = new Set(refused.map((x) => x.col + '/' + x.id));
        if (batch.size) {
          const hset = [], zadd = [], hist = [];
          for (const [key, rec] of batch) {
            const line = back.has(key) ? null : changeEntry(key.slice(0, key.indexOf('/')), rec, before.get(key), a.userId, now());
            if (line) hist.push(JSON.stringify(line));
            rev++;
            hset.push(key, JSON.stringify(rec));
            zadd.push(rev, key);
            if (!back.has(key)) written.set(key, rev);
          }
          await r.multi([['HSET', K.data(a.shopId), ...hset], ['ZADD', K.index(a.shopId), ...zadd], ['SET', K.rev(a.shopId), String(rev)]]
            .concat(hist.length ? [['LPUSH', K.history(a.shopId), ...hist], ['LTRIM', K.history(a.shopId), 0, MAX_HISTORY - 1]] : []));
        }
      });
    }

    // the online data was replaced by an older copy: the device sends everything it has again
    const reset = sinceRev > rev;
    const from = reset ? 0 : sinceRev;
    const out = [];
    let upto = rev, more = false;
    if (rev > from) {
      const z = await r.cmd('ZRANGEBYSCORE', K.index(a.shopId), '(' + from, String(rev), 'WITHSCORES', 'LIMIT', 0, PAGE);
      const need = [], needRev = [];
      let last = from;
      for (const [member, score] of pairs(z)) {
        const s = Number(score);
        last = s;
        if (written.get(member) === s) continue; // the device just sent this exact version
        need.push(member);
        needRev.push(s);
      }
      if (z.length / 2 >= PAGE && last < rev) { more = true; upto = last; }
      if (need.length) {
        const vals = await r.cmd('HMGET', K.data(a.shopId), ...need);
        vals.forEach((v, i) => {
          const rec = parse(v);
          if (!rec) return;
          rec._rev = needRev[i];
          out.push({ col: need[i].slice(0, need[i].indexOf('/')), rec });
        });
      }
    }
    const sentKeys = new Set(out.map((x) => x.col + '/' + x.rec.id));
    for (const s of stale) if (!sentKeys.has(s.key)) out.push({ col: s.col, rec: s.rec });
    return { dbId: a.shopId, rev: upto, more, reset, accepted, rejected, invalid, refused, changes: out };
  }

  /* ---------------- backups ---------------- */

  function exportFrom(flat, shopId) {
    const data = {};
    COLLECTIONS.forEach((c) => { data[c] = []; });
    let records = 0;
    for (const [key, raw] of pairs(flat)) {
      const col = key.slice(0, key.indexOf('/'));
      const rec = parse(raw);
      if (!rec || !data[col] || rec.deleted) continue;
      data[col].push(rec);
      records++;
    }
    return { snapshot: { app: 'Our Trade Link', format: 1, exportedAt: new Date(now()).toISOString(), shopId, data }, records };
  }

  /** quietMs: skip when the last such copy is younger than this (one erase arrives in several uploads). */
  async function safetyCopy(shopId, quietMs) {
    const [rev, idxRaw] = await r.pipeline([['GET', K.rev(shopId)], ['HGETALL', K.safety(shopId)]]);
    const idx = pairs(idxRaw).map(([name, v]) => Object.assign({ name }, parse(v))).sort((x, y) => (y.at || 0) - (x.at || 0));
    if (idx[0] && (idx[0].rev === Number(rev || 0) || now() - idx[0].at < (quietMs || 0))) return;
    const { snapshot, records } = exportFrom(await r.cmd('HGETALL', K.data(shopId)), shopId);
    if (!records) return;
    const p = pack(snapshot), name = 'before-' + now(), old = idx.slice(SAFETY_KEEP - 1).map((x) => x.name);
    await r.multi([['SET', K.backup(shopId, name), p.text, 'EX', BACKUP_TTL_S], ['HSET', K.safety(shopId), name, JSON.stringify({ at: now(), rev: Number(rev || 0), records, bytes: p.text.length })]]
      .concat(old.length ? [['HDEL', K.safety(shopId), ...old], ['DEL', ...old.map((n) => K.backup(shopId, n))]] : []));
  }

  async function backupNow(a) {
    const flat = await r.cmd('HGETALL', K.data(a.shopId));
    return exportFrom(flat, a.shopId).snapshot;
  }

  /** Nightly: save a compressed copy of every shop and drop the ones no longer needed. Runs once per day however often it is called. */
  async function backupAll() {
    const day = isoDay(now());
    if ((await r.cmd('SET', K.backupRun(day), String(now()), 'NX', 'EX', 30 * 3600)) !== 'OK') return { day, skipped: true };
    const shops = await r.cmd('SMEMBERS', K.shops);
    let saved = 0, kept = 0;
    for (const shopId of shops) {
      try {
        const [rev, idxRaw] = await r.pipeline([['GET', K.rev(shopId)], ['HGETALL', K.backups(shopId)]]);
        const idx = pairs(idxRaw).map(([d, v]) => Object.assign({ day: d }, parse(v))).sort((x, y) => (x.day < y.day ? 1 : -1));
        const latest = idx[0];
        const cmds = [];
        if (latest && latest.rev === Number(rev || 0) && latest.day !== day) {
          // nothing changed since the last copy: keep that copy longer instead of saving the same data again
          cmds.push(['EXPIRE', K.backup(shopId, latest.day), BACKUP_TTL_S]);
          cmds.push(['HSET', K.backups(shopId), latest.day, JSON.stringify(Object.assign({}, latest, { day: undefined, checkedAt: now() }))]);
          kept++;
        } else {
          const flat = await r.cmd('HGETALL', K.data(shopId));
          if (!flat.length) continue;
          const { snapshot, records } = exportFrom(flat, shopId);
          const p = pack(snapshot);
          cmds.push(['SET', K.backup(shopId, day), p.text, 'EX', BACKUP_TTL_S]);
          cmds.push(['HSET', K.backups(shopId), day, JSON.stringify({ at: now(), rev: Number(rev || 0), records, bytes: p.text.length, raw: p.raw })]);
          if (latest && latest.day === day) idx.shift();
          idx.unshift({ day, bytes: p.text.length });
          saved++;
        }
        const keep = keepBackups(idx, day), old = idx.filter((x) => !keep.has(x.day)).map((x) => x.day);
        if (old.length) cmds.push(['HDEL', K.backups(shopId), ...old], ['DEL', ...old.map((d) => K.backup(shopId, d))]);
        await r.multi(cmds);
      } catch (e) {
        log('backup failed for', shopId, e && e.message);
      }
    }
    return { day, shops: shops.length, saved, kept };
  }

  async function listBackups(a) {
    requireOwner(a);
    const [raw, safeRaw] = await r.pipeline([['HGETALL', K.backups(a.shopId)], ['HGETALL', K.safety(a.shopId)]]);
    const safety = pairs(safeRaw).map(([name, v]) => Object.assign({ name }, parse(v))).map((x) => ({ name: x.name, at: x.at || null, records: x.records || 0 })).sort((x, y) => y.at - x.at);
    const list = pairs(raw).map(([day, v]) => {
      const x = parse(v) || {};
      return { day, at: x.at || null, checkedAt: x.checkedAt || null, records: x.records || 0, bytes: x.bytes || 0 };
    }).sort((x, y) => (x.day < y.day ? 1 : -1));
    return { backups: list, safety, keepDays: BACKUP_DAYS, keepWeeks: BACKUP_WEEKS, keepMonths: BACKUP_MONTHS };
  }

  async function getBackup(a, day) {
    requireOwner(a);
    if (!DAY_RE.test(day || '') && !SAFE_RE.test(day || '')) throw new CloudError('err_not_found', 404);
    const gz = await r.cmd('GET', K.backup(a.shopId, day));
    if (!gz) throw new CloudError('err_not_found', 404);
    return unpack(gz);
  }

  /** About how much of the free online database this shop uses (worked out from the last nightly copy, so it costs nothing). */
  async function storage(a) {
    const [count, hist, raw, safeRaw] = await r.pipeline([['HLEN', K.data(a.shopId)], ['LLEN', K.history(a.shopId)], ['HGETALL', K.backups(a.shopId)], ['HGETALL', K.safety(a.shopId)]]);
    const list = pairs(raw).map(([day, v]) => Object.assign({ day }, parse(v))).sort((x, y) => (x.day < y.day ? 1 : -1));
    const measured = list.find((x) => x.raw && x.records), each = Math.max(200, measured ? measured.raw / measured.records : 380) + 170; // plus its key and place in the index
    const records = Number(count) || 0, copies = list.concat(pairs(safeRaw).map((x) => parse(x[1]) || {})).reduce((s, x) => s + (x.bytes || 0), 0);
    const used = Math.round(records * each + copies + (Number(hist) || 0) * 260);
    return { records, used, limit: FREE_BYTES, copies: list.length, roomFor: Math.min(MAX_SHOP_RECORDS - records, Math.max(0, Math.floor((FREE_BYTES * 0.8 - used) / each))) };
  }

  /* ---------------- change history ---------------- */

  async function history(a) {
    const list = (await r.cmd('LRANGE', K.history(a.shopId), 0, a.user.role === 'owner' ? 399 : MAX_HISTORY - 1)).map(parse).filter(Boolean);
    return { history: a.user.role === 'owner' ? list : list.filter((x) => x.by === a.user.id).slice(0, 200) };
  }

  /* ---------------- AI helpers ---------------- */

  /** The owner said yes to one company; another company needs a new yes. */
  function aiAllowed(info) { return !!(info && info.ai && info.ai.on && (info.ai.via || 'gateway') === ai.provider); }
  function aiLimits() { return ai && ai.provider === 'groq' ? { shop: FREE_PER_SHOP_DAY, all: FREE_PER_DAY } : { shop: AI_PER_SHOP_DAY, all: AI_PER_DAY }; }

  async function aiStatus(a, meta) {
    const day = isoDay(now());
    const [infoRaw, used] = await r.cmd('MGET', K.info(a.shopId), K.rate('ais' + day, a.shopId));
    const info = parse(infoRaw) || {};
    const ready = !!(ai && meta.aiKey);
    return { ready, on: ready && aiAllowed(info), provider: ai ? ai.provider : '', used: Number(used || 0), limit: aiLimits().shop, models: ai ? ai.models : {} };
  }

  async function aiSwitch(a, body, meta) {
    requireOwner(a);
    const info = await shopInfo(a.shopId);
    if (!info) throw new CloudError('err_not_found', 404);
    info.ai = { on: !!(body && body.on), via: ai ? ai.provider : '', by: a.user.id, at: now() };
    await r.cmd('SET', K.info(a.shopId), JSON.stringify(info));
    return aiStatus(a, meta);
  }

  const cap = (list, max, fn) => (Array.isArray(list) ? list : []).slice(0, max).map(fn);
  const text = (v, max) => String(v == null ? '' : v).slice(0, max);

  async function aiJob(a, job, body, meta) {
    if (!ai || !meta.aiKey) throw new CloudError('err_ai_setup', 503);
    const info = await shopInfo(a.shopId);
    if (!aiAllowed(info)) throw new CloudError('err_ai_off', 403);
    body = body || {};
    if (JSON.stringify(body.facts || {}).length > 80000) throw new CloudError('too_large', 413);
    const day = isoDay(now());
    try {
      await rateLimit('aiu', a.user.id, AI_PER_MINUTE, 60);
      await rateLimit('ais' + day, a.shopId, aiLimits().shop, 2 * 86400);
      await rateLimit('aig' + day, 'all', aiLimits().all, 2 * 86400);
    } catch (e) { throw e.code === 'err_rate_limited' ? new CloudError('err_ai_limit', 429, { retryAfter: 60 }) : e; }
    const lang = body.lang === 'bn' ? 'bn' : 'en';
    const products = cap(body.products, 200, (p) => ({ id: text(p && p.id, 100), name: text(p && p.name, 80), bangla: text(p && p.bangla, 80), unit: text(p && p.unit, 20) }));
    const names = (list) => cap(list, 400, (x) => text(x, 80));
    try {
      if (job === 'ask') { if (!text(body.question, 500).trim()) throw new CloudError('err_ai_empty'); return await ai.ask({ question: body.question, facts: body.facts || {}, lang }, meta.aiKey); }
      if (job === 'advice') return await ai.advice({ facts: body.facts || {}, lang }, meta.aiKey);
      if (job === 'entry') { if (!text(body.text, 600).trim()) throw new CloudError('err_ai_empty'); return await ai.entry({ text: body.text, products, parties: { customers: names(body.customers), suppliers: names(body.suppliers) }, today: day }, meta.aiKey); }
      if (job === 'bill') return await ai.bill({ image: body.image, products, suppliers: names(body.suppliers) }, meta.aiKey);
      return await ai.message({ name: body.name, amount: body.amount, days: body.days, tone: body.tone, lang }, meta.aiKey);
    } catch (e) {
      if (e instanceof CloudError) throw e;
      if (e && /^err_ai_/.test(e.code || '')) throw new CloudError(e.code, e.status);
      throw e;
    }
  }

  /* ---------------- router ---------------- */

  /**
   * req: { method, route ('auth/login', 'sync', ...), token, body, meta: { ip, ua }, cronOk }
   * returns { status, body }
   */
  async function handle(req) {
    const method = req.method, route = String(req.route || '').replace(/^\/+|\/+$/g, '');
    const meta = req.meta || {};
    const ok = (body) => ({ status: 200, body: Object.assign({ ok: true }, body) });
    try {
      if (route === 'health') {
        await r.cmd('PING'); // the database really answers (a failure gives 503 err_cloud_unavailable)
        return ok({ app: 'Our Trade Link', cloud: true, ready: true, time: now() });
      }
      if (route === 'auth/status' && method === 'GET') return ok({ cloud: true, ready: true, mail: !!mail });
      if (route === 'auth/signup' && method === 'POST') return ok(await signup(req.body, meta));
      if (route === 'auth/login' && method === 'POST') return ok(await login(req.body, meta));
      if (route === 'auth/forgot' && method === 'POST') return ok(await forgot(req.body, meta));
      if (route === 'auth/recover' && method === 'POST') return ok(await recover(req.body, meta));
      if (route === 'cron/backup' && (method === 'GET' || method === 'POST')) {
        if (!req.cronOk) return { status: 401, body: { ok: false, error: 'unauthorized' } };
        return ok(await backupAll());
      }

      if (route === 'sync' && method === 'POST') {
        const a = await authenticate(req.token, true);
        if (!a) return { status: 401, body: { ok: false, error: 'signin' } };
        return ok(await sync(a, req.body));
      }

      const a = await authUser(req.token);
      if (!a) return { status: 401, body: { ok: false, error: 'signin' } };
      if (route === 'auth/logout' && method === 'POST') return ok(await logout(a));
      if (route === 'auth/me' && method === 'GET') return ok(await me(a));
      if (route === 'auth/password' && method === 'POST') return ok(await changePassword(a, req.body));
      if (route === 'auth/recovery' && method === 'POST') return ok(await setRecovery(a, req.body));
      if (route === 'auth/verify' && method === 'POST') return ok(await verify(a, req.body));
      if (route === 'accounts' && method === 'GET') return ok(await list(a));
      if (route === 'accounts/add' && method === 'POST') return ok(await addUser(a, req.body, meta));
      if (route === 'accounts/disable' && method === 'POST') return ok(await setDisabled(a, req.body));
      if (route === 'accounts/reset' && method === 'POST') return ok(await resetPassword(a, req.body));
      if (route === 'backup' && method === 'GET') return { status: 200, body: await backupNow(a), download: 'our-trade-link-online-backup-' + isoDay(now()) + '.json' };
      if (route === 'history' && method === 'GET') return ok(await history(a));
      if (route === 'storage' && method === 'GET') return ok(await storage(a));
      if (route === 'ai/status' && method === 'GET') return ok(await aiStatus(a, meta));
      if (route === 'ai/switch' && method === 'POST') return ok(await aiSwitch(a, req.body, meta));
      const job = /^ai\/(ask|advice|entry|bill|message)$/.exec(route);
      if (job && method === 'POST') return ok(await aiJob(a, job[1], req.body, meta));
      if (route === 'backups' && method === 'GET') return ok(await listBackups(a));
      if (route.startsWith('backups/') && method === 'GET') {
        const day = route.slice(8);
        return { status: 200, body: await getBackup(a, day), download: 'our-trade-link-backup-' + day + '.json' };
      }
      return { status: 404, body: { ok: false, error: 'not_found' } };
    } catch (e) {
      if (e instanceof CloudError) return { status: e.status, body: { ok: false, error: e.code, retryAfter: e.retryAfter } };
      if (e && e.code === 'err_cloud_unavailable') { log('store error', e.message); return { status: 503, body: { ok: false, error: 'err_cloud_unavailable', retryAfter: 5 } }; }
      log('error', e && e.stack);
      return { status: 500, body: { ok: false, error: 'server_error' } };
    }
  }

  return { handle, backupAll, keys: K };
}

module.exports = { createCloud, CloudError, keepBackups, pack, unpack, COLLECTIONS, SHOP_RE, TOKEN_RE };
