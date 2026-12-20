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
 *  - A copy of every shop is saved each night and kept for 7 days.
 */
'use strict';

const crypto = require('crypto');
const zlib = require('zlib');
const { normalizeIdentifier } = require('../../public/js/calc.js');

const COLLECTIONS = ['products', 'customers', 'suppliers', 'sales', 'purchases', 'payments', 'adjustments', 'settings'];
const ID_RE = /^[A-Za-z0-9_-]{1,100}$/;
const SHOP_RE = /^s[0-9a-f]{16}$/;
const TOKEN_RE = /^(s[0-9a-f]{16})\.([A-Za-z0-9_-]{43})$/;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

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
const BACKUP_DAYS = 7;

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
    disabled: !!u.disabled, passwordChangedAt: u.passwordChangedAt || null
  };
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
  rate: (kind, ip) => P + 'rl:' + kind + ':' + ip,
  backup: (s, day) => P + 's:' + s + ':bk:' + day,
  backups: (s) => P + 's:' + s + ':bks',
  backupRun: (day) => P + 'bkrun:' + day
};

function createCloud(opts) {
  const r = opts.redis;
  const now = opts.now || Date.now;
  const log = opts.log || (() => {});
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
    return Object.assign({
      id: 'u-' + hex(6), name, identifier: id.value, idType: id.type, role,
      salt, hash: hashPassword(password, salt),
      createdAt: now(), createdIp: meta.ip || '', createdUa: cleanUa(meta.ua),
      lastLoginAt: null, loginCount: 0, disabled: false
    }, extra || {});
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
    return { token: sess.token, user: publicUser(user), shop: publicShop(info) };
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
    return { token: sess.token, user: publicUser(user), shop: publicShop(parse(res[2]), shopId) };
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
    return { user: publicUser(a.user), shop: publicShop(parse(info), a.shopId), logins: historyFrom(logins, a.user.id, 30) };
  }

  async function list(a) {
    const [usersRaw, logins, info] = await r.pipeline([['HGETALL', K.users(a.shopId)], ['LRANGE', K.logins(a.shopId), 0, 299], ['GET', K.info(a.shopId)]]);
    const users = pairs(usersRaw).map(([, v]) => parse(v)).filter(Boolean).sort((x, y) => (x.createdAt || 0) - (y.createdAt || 0));
    const counts = users.length ? await r.pipeline(users.map((u) => ['SCARD', K.userSessions(a.shopId, u.id)])) : [];
    const isOwner = a.user.role === 'owner';
    return {
      users: users.map((u, i) => Object.assign(publicUser(u), { activeSessions: counts[i] || 0 })),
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
    return { user: publicUser(u) };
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

  async function sync(a, body) {
    body = body || {};
    if (body.dbId && body.dbId !== a.shopId) throw new CloudError('err_wrong_shop', 409);
    const sinceRev = Math.max(0, Math.floor(Number(body.sinceRev) || 0));
    const changes = Array.isArray(body.changes) ? body.changes : [];
    if (changes.length > MAX_CHANGES) throw new CloudError('too_many_changes', 413);
    let rev = a.rev, accepted = 0, rejected = 0, invalid = 0;
    const stale = [], written = new Map();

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
        const batch = new Map();
        let fresh = 0;
        valid.forEach((ch, i) => {
          const key = keys[i];
          const existing = batch.has(key) ? batch.get(key) : parse(existingRaw[i]);
          if (!existing) fresh++;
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
        if (batch.size) {
          const hset = [], zadd = [];
          for (const [key, rec] of batch) {
            rev++;
            hset.push(key, JSON.stringify(rec));
            zadd.push(rev, key);
            written.set(key, rev);
          }
          await r.multi([['HSET', K.data(a.shopId), ...hset], ['ZADD', K.index(a.shopId), ...zadd], ['SET', K.rev(a.shopId), String(rev)]]);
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
    return { dbId: a.shopId, rev: upto, more, reset, accepted, rejected, invalid, changes: out };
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

  async function backupNow(a) {
    const flat = await r.cmd('HGETALL', K.data(a.shopId));
    return exportFrom(flat, a.shopId).snapshot;
  }

  /** Nightly: keep a compressed copy of every shop for BACKUP_DAYS days. Runs once per day however often it is called. */
  async function backupAll() {
    const day = isoDay(now());
    if ((await r.cmd('SET', K.backupRun(day), String(now()), 'NX', 'EX', 30 * 3600)) !== 'OK') return { day, skipped: true };
    const shops = await r.cmd('SMEMBERS', K.shops);
    const cutoff = isoDay(now() - (BACKUP_DAYS - 1) * 86400000);
    let saved = 0, kept = 0;
    for (const shopId of shops) {
      try {
        const [rev, idxRaw] = await r.pipeline([['GET', K.rev(shopId)], ['HGETALL', K.backups(shopId)]]);
        const idx = pairs(idxRaw).map(([d, v]) => Object.assign({ day: d }, parse(v))).sort((x, y) => (x.day < y.day ? 1 : -1));
        const latest = idx[0];
        const old = idx.filter((x) => x.day < cutoff && x !== latest).map((x) => x.day);
        const cmds = [];
        if (latest && latest.rev === Number(rev || 0) && latest.day !== day) {
          // nothing changed since the last copy: keep that copy longer instead of saving the same data again
          cmds.push(['EXPIRE', K.backup(shopId, latest.day), (BACKUP_DAYS + 1) * 86400]);
          cmds.push(['HSET', K.backups(shopId), latest.day, JSON.stringify(Object.assign({}, latest, { day: undefined, checkedAt: now() }))]);
          kept++;
        } else {
          const flat = await r.cmd('HGETALL', K.data(shopId));
          if (!flat.length) continue;
          const { snapshot, records } = exportFrom(flat, shopId);
          const gz = zlib.gzipSync(JSON.stringify(snapshot)).toString('base64');
          cmds.push(['SET', K.backup(shopId, day), gz, 'EX', (BACKUP_DAYS + 1) * 86400]);
          cmds.push(['HSET', K.backups(shopId), day, JSON.stringify({ at: now(), rev: Number(rev || 0), records, bytes: gz.length })]);
          saved++;
        }
        if (old.length) cmds.push(['HDEL', K.backups(shopId), ...old]);
        await r.multi(cmds);
      } catch (e) {
        log('backup failed for', shopId, e && e.message);
      }
    }
    return { day, shops: shops.length, saved, kept };
  }

  async function listBackups(a) {
    requireOwner(a);
    const raw = await r.cmd('HGETALL', K.backups(a.shopId));
    const list = pairs(raw).map(([day, v]) => {
      const x = parse(v) || {};
      return { day, at: x.at || null, checkedAt: x.checkedAt || null, records: x.records || 0, bytes: x.bytes || 0 };
    }).sort((x, y) => (x.day < y.day ? 1 : -1));
    return { backups: list, keepDays: BACKUP_DAYS };
  }

  async function getBackup(a, day) {
    requireOwner(a);
    if (!DAY_RE.test(day || '')) throw new CloudError('err_not_found', 404);
    const gz = await r.cmd('GET', K.backup(a.shopId, day));
    if (!gz) throw new CloudError('err_not_found', 404);
    return JSON.parse(zlib.gunzipSync(Buffer.from(gz, 'base64')).toString('utf8'));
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
      if (route === 'auth/status' && method === 'GET') return ok({ cloud: true, ready: true });
      if (route === 'auth/signup' && method === 'POST') return ok(await signup(req.body, meta));
      if (route === 'auth/login' && method === 'POST') return ok(await login(req.body, meta));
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
      if (route === 'accounts' && method === 'GET') return ok(await list(a));
      if (route === 'accounts/add' && method === 'POST') return ok(await addUser(a, req.body, meta));
      if (route === 'accounts/disable' && method === 'POST') return ok(await setDisabled(a, req.body));
      if (route === 'accounts/reset' && method === 'POST') return ok(await resetPassword(a, req.body));
      if (route === 'backup' && method === 'GET') return { status: 200, body: await backupNow(a), download: 'our-trade-link-online-backup-' + isoDay(now()) + '.json' };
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

module.exports = { createCloud, CloudError, COLLECTIONS, SHOP_RE, TOKEN_RE };
