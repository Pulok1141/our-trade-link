/*!
 * Our Trade Link — Admin accounts (sign up, sign in, sessions, login history)
 *
 * Stored in data/accounts.json, separate from the shop data:
 *  - passwords are never stored, only a scrypt hash with a random salt
 *  - sign-in tokens are never stored, only their SHA-256 hash
 *  - the first account becomes the shop owner; later accounts need the owner's sign-up code
 */
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { normalizeIdentifier } = require('../public/js/calc.js');

const SESSION_IDLE_MS = 120 * 24 * 3600 * 1000;  // signed out after 120 days without use
const MAX_SESSIONS_PER_USER = 20;
const MAX_LOGIN_HISTORY = 1000;
const LOCK_AFTER = 5;                             // wrong passwords before a short lock
const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

function now() { return Date.now(); }
function sha256(s) { return crypto.createHash('sha256').update(String(s)).digest('hex'); }
function newCode() {
  const b = crypto.randomBytes(8);
  let s = '';
  for (let i = 0; i < 8; i++) s += CODE_CHARS[b[i] % CODE_CHARS.length];
  return s.slice(0, 4) + '-' + s.slice(4);
}
function hashPassword(password, salt) {
  return crypto.scryptSync(String(password), salt, 64, { N: 16384, r: 8, p: 1 }).toString('hex');
}
function safeEqualHex(a, b) {
  const x = Buffer.from(String(a), 'hex'), y = Buffer.from(String(b), 'hex');
  return x.length === y.length && x.length > 0 && crypto.timingSafeEqual(x, y);
}
function cleanName(s) { return String(s == null ? '' : s).replace(/\s+/g, ' ').trim().slice(0, 60); }
function cleanUa(s) { return String(s || '').slice(0, 200); }

class AuthError extends Error {
  constructor(code, status, extra) { super(code); this.code = code; this.status = status || 400; Object.assign(this, extra || {}); }
}

function createAccounts(opts) {
  const file = path.join(opts.dataDir, 'accounts.json');
  const log = opts.log || (() => {});
  let store = load();
  let saveTimer = null;
  const failures = new Map(); // ip|identifier -> { count, until }

  function empty() {
    return { version: 1, shopId: crypto.randomUUID(), signupCode: newCode(), createdAt: now(), users: [], sessions: [], logins: [] };
  }
  function load() {
    let data = null;
    for (const f of [file, file + '.bak']) {
      try { if (fs.existsSync(f)) { data = JSON.parse(fs.readFileSync(f, 'utf8')); break; } } catch (e) { log('accounts file unreadable:', f); }
    }
    if (!data || typeof data !== 'object' || !Array.isArray(data.users)) data = empty();
    if (!Array.isArray(data.sessions)) data.sessions = [];
    if (!Array.isArray(data.logins)) data.logins = [];
    if (!data.signupCode) data.signupCode = newCode();
    return data;
  }
  function writeNow() {
    clearTimeout(saveTimer);
    saveTimer = null;
    const tmp = file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(store, null, 1));
    if (fs.existsSync(file)) { try { fs.copyFileSync(file, file + '.bak'); } catch (e) { /* ignore */ } }
    fs.renameSync(tmp, file);
  }
  function save(soon) {
    if (soon) { writeNow(); return; }
    if (!saveTimer) saveTimer = setTimeout(() => { try { writeNow(); } catch (e) { log('accounts save failed', e.message); } }, 3000);
  }
  function flush() { if (saveTimer) writeNow(); }

  function publicUser(u) {
    return {
      id: u.id, name: u.name, identifier: u.identifier, idType: u.idType, role: u.role,
      createdAt: u.createdAt, lastLoginAt: u.lastLoginAt || null, loginCount: u.loginCount || 0,
      disabled: !!u.disabled, passwordChangedAt: u.passwordChangedAt || null
    };
  }
  function findByIdentifier(value) { return store.users.find((u) => u.identifier === value) || null; }
  function findById(id) { return store.users.find((u) => u.id === id) || null; }

  function recordLogin(entry) {
    store.logins.push(Object.assign({ at: now() }, entry));
    if (store.logins.length > MAX_LOGIN_HISTORY) store.logins.splice(0, store.logins.length - MAX_LOGIN_HISTORY);
  }

  function newSession(user, meta) {
    const token = crypto.randomBytes(32).toString('base64url');
    store.sessions.push({ id: crypto.randomUUID(), tokenHash: sha256(token), userId: user.id, createdAt: now(), lastSeenAt: now(), ip: meta.ip || '', ua: cleanUa(meta.ua) });
    const mine = store.sessions.filter((s) => s.userId === user.id);
    if (mine.length > MAX_SESSIONS_PER_USER) {
      const drop = new Set(mine.sort((a, b) => a.lastSeenAt - b.lastSeenAt).slice(0, mine.length - MAX_SESSIONS_PER_USER).map((s) => s.id));
      store.sessions = store.sessions.filter((s) => !drop.has(s.id));
    }
    return token;
  }

  function checkPassword(pw) {
    pw = String(pw == null ? '' : pw);
    if (pw.length < 6) throw new AuthError('err_password_short');
    if (pw.length > 128) throw new AuthError('err_password_long');
    return pw;
  }

  /* ---------- lockout after repeated wrong passwords ---------- */
  function lockKey(meta, identifier) { return (meta.ip || '') + '|' + identifier; }
  function assertNotLocked(key) {
    const f = failures.get(key);
    if (f && f.until > now()) throw new AuthError('err_locked', 429, { retryAfter: Math.ceil((f.until - now()) / 1000) });
  }
  function noteFailure(key) {
    const f = failures.get(key) || { count: 0, until: 0 };
    f.count++;
    if (f.count >= LOCK_AFTER) f.until = now() + Math.min(15 * 60 * 1000, 30000 * Math.pow(2, f.count - LOCK_AFTER));
    failures.set(key, f);
    if (failures.size > 5000) failures.delete(failures.keys().next().value);
  }

  /* ---------- public API ---------- */

  function status() {
    return { hasAccounts: store.users.length > 0, needCode: store.users.length > 0 };
  }

  function signup(body, meta) {
    body = body || {};
    const id = normalizeIdentifier(body.identifier);
    if (!id) throw new AuthError('err_identifier');
    const name = cleanName(body.name);
    if (name.length < 2) throw new AuthError('err_name');
    const password = checkPassword(body.password);
    const first = store.users.length === 0;
    if (!first) {
      const given = String(body.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (given !== store.signupCode.replace('-', '')) throw new AuthError('err_signup_code', 403);
    }
    if (findByIdentifier(id.value)) throw new AuthError('err_exists', 409);
    const salt = crypto.randomBytes(16).toString('hex');
    const user = {
      id: 'u-' + crypto.randomBytes(6).toString('hex'),
      name, identifier: id.value, idType: id.type,
      role: first ? 'owner' : 'admin',
      salt, hash: hashPassword(password, salt),
      createdAt: now(), createdIp: meta.ip || '', createdUa: cleanUa(meta.ua),
      lastLoginAt: now(), loginCount: 1, disabled: false
    };
    store.users.push(user);
    recordLogin({ userId: user.id, identifier: id.value, ok: true, kind: 'signup', ip: meta.ip || '', ua: cleanUa(meta.ua) });
    const token = newSession(user, meta);
    save(true);
    log(`account created: ${user.name} (${user.role})`);
    return { token, user: publicUser(user), shopId: store.shopId };
  }

  function login(body, meta) {
    body = body || {};
    const id = normalizeIdentifier(body.identifier);
    if (!id) throw new AuthError('err_identifier');
    const key = lockKey(meta, id.value);
    assertNotLocked(key);
    const user = findByIdentifier(id.value);
    // always spend the same hashing time so a wrong identifier looks like a wrong password
    const ok = user ? safeEqualHex(hashPassword(String(body.password || ''), user.salt), user.hash) : (hashPassword('x', 'otl-dummy-salt'), false);
    if (!ok) {
      noteFailure(key);
      recordLogin({ userId: user ? user.id : null, identifier: id.value, ok: false, kind: 'login', reason: 'wrong', ip: meta.ip || '', ua: cleanUa(meta.ua) });
      save();
      throw new AuthError('err_login', 401);
    }
    if (user.disabled) {
      recordLogin({ userId: user.id, identifier: id.value, ok: false, kind: 'login', reason: 'disabled', ip: meta.ip || '', ua: cleanUa(meta.ua) });
      save();
      throw new AuthError('err_disabled', 403);
    }
    failures.delete(key);
    user.lastLoginAt = now();
    user.loginCount = (user.loginCount || 0) + 1;
    recordLogin({ userId: user.id, identifier: id.value, ok: true, kind: 'login', ip: meta.ip || '', ua: cleanUa(meta.ua) });
    const token = newSession(user, meta);
    save(true);
    return { token, user: publicUser(user), shopId: store.shopId };
  }

  /** The signed-in user for a token, or null. */
  function sessionFor(token) {
    if (!token || typeof token !== 'string' || token.length > 200) return null;
    const h = sha256(token);
    const s = store.sessions.find((x) => x.tokenHash === h);
    if (!s) return null;
    if (now() - s.lastSeenAt > SESSION_IDLE_MS) {
      store.sessions = store.sessions.filter((x) => x !== s);
      save();
      return null;
    }
    const user = findById(s.userId);
    if (!user || user.disabled) return null;
    if (now() - s.lastSeenAt > 60000) { s.lastSeenAt = now(); save(); }
    return { session: s, user };
  }

  function logout(token) {
    const h = sha256(token || '');
    const s = store.sessions.find((x) => x.tokenHash === h);
    if (!s) return false;
    store.sessions = store.sessions.filter((x) => x !== s);
    recordLogin({ userId: s.userId, ok: true, kind: 'logout' });
    save(true);
    return true;
  }

  function historyFor(userId, limit) {
    const out = [];
    for (let i = store.logins.length - 1; i >= 0 && out.length < limit; i--) {
      const l = store.logins[i];
      if (!userId || l.userId === userId) out.push({ at: l.at, userId: l.userId, ok: l.ok, kind: l.kind || 'login', reason: l.reason || '', ip: l.ip || '', ua: l.ua || '' });
    }
    return out;
  }

  function me(auth) {
    return { user: publicUser(auth.user), shopId: store.shopId, logins: historyFor(auth.user.id, 30) };
  }

  function list(auth) {
    const isOwner = auth.user.role === 'owner';
    const active = {};
    store.sessions.forEach((s) => { active[s.userId] = (active[s.userId] || 0) + 1; });
    return {
      users: store.users.map((u) => Object.assign(publicUser(u), { activeSessions: active[u.id] || 0 })),
      me: auth.user.id,
      isOwner,
      signupCode: isOwner ? store.signupCode : null,
      logins: isOwner ? historyFor(null, 100) : historyFor(auth.user.id, 30)
    };
  }

  function requireOwner(auth) { if (auth.user.role !== 'owner') throw new AuthError('err_owner_only', 403); }

  function regenerateCode(auth) {
    requireOwner(auth);
    store.signupCode = newCode();
    save(true);
    return { signupCode: store.signupCode };
  }

  function setDisabled(auth, body) {
    requireOwner(auth);
    const u = findById(body && body.id);
    if (!u) throw new AuthError('err_not_found', 404);
    if (u.id === auth.user.id) throw new AuthError('err_self', 400);
    u.disabled = !!body.disabled;
    if (u.disabled) store.sessions = store.sessions.filter((s) => s.userId !== u.id);
    save(true);
    return { user: publicUser(u) };
  }

  function resetPassword(auth, body) {
    requireOwner(auth);
    const u = findById(body && body.id);
    if (!u) throw new AuthError('err_not_found', 404);
    if (u.id === auth.user.id) throw new AuthError('err_self', 400);
    const temp = newCode().replace('-', '').toLowerCase();
    u.salt = crypto.randomBytes(16).toString('hex');
    u.hash = hashPassword(temp, u.salt);
    u.passwordChangedAt = now();
    store.sessions = store.sessions.filter((s) => s.userId !== u.id);
    save(true);
    return { tempPassword: temp, user: publicUser(u) };
  }

  function changePassword(auth, body) {
    body = body || {};
    const u = auth.user;
    if (!safeEqualHex(hashPassword(String(body.current || ''), u.salt), u.hash)) throw new AuthError('err_current_password', 403);
    const next = checkPassword(body.next);
    u.salt = crypto.randomBytes(16).toString('hex');
    u.hash = hashPassword(next, u.salt);
    u.passwordChangedAt = now();
    store.sessions = store.sessions.filter((s) => s.userId !== u.id || s.id === auth.session.id); // other devices sign in again
    save(true);
    return { user: publicUser(u) };
  }

  /** Command-line rescue: give an account a new temporary password (used by tools/reset-password.js). */
  function adminReset(identifier) {
    const id = normalizeIdentifier(identifier);
    const u = id && findByIdentifier(id.value);
    if (!u) return null;
    const temp = newCode().replace('-', '').toLowerCase();
    u.salt = crypto.randomBytes(16).toString('hex');
    u.hash = hashPassword(temp, u.salt);
    u.passwordChangedAt = now();
    u.disabled = false;
    store.sessions = store.sessions.filter((s) => s.userId !== u.id);
    save(true);
    return { user: publicUser(u), tempPassword: temp };
  }

  return {
    status, signup, login, logout, sessionFor, me, list, regenerateCode, setDisabled, resetPassword, changePassword, adminReset,
    flush, count: () => store.users.length, nameOf: (id) => { const u = findById(id); return u ? u.name : null; }
  };
}

module.exports = { createAccounts, AuthError };
