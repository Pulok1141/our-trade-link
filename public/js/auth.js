/*!
 * Our Trade Link — Admin sign up / sign in / sign out (browser side)
 *
 *  - Online: accounts live on the shop server (data/accounts.json); this device keeps a sign-in token.
 *  - Offline: an account that has signed in on this device before can sign in again without the
 *    server. The device keeps only a salted PBKDF2-SHA256 hash of the password, never the password.
 *  - Opened as a file (no server): accounts are kept on this device only.
 *  - Signing out never deletes shop data. Everything is there again after the next sign-in.
 */
(function (root) {
  'use strict';

  /* ---------------- SHA-256 / HMAC / PBKDF2 (pure JS, works without HTTPS) ---------------- */

  var K = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
    0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
    0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
    0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
  ]);
  var IV = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
  var Wbuf = new Uint32Array(64);

  function compress(H, bytes, off) {
    var w = Wbuf, i;
    for (i = 0; i < 16; i++) w[i] = (bytes[off + i * 4] << 24) | (bytes[off + i * 4 + 1] << 16) | (bytes[off + i * 4 + 2] << 8) | bytes[off + i * 4 + 3];
    for (i = 16; i < 64; i++) {
      var x = w[i - 15], y = w[i - 2];
      var s0 = ((x >>> 7) | (x << 25)) ^ ((x >>> 18) | (x << 14)) ^ (x >>> 3);
      var s1 = ((y >>> 17) | (y << 15)) ^ ((y >>> 19) | (y << 13)) ^ (y >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
    }
    var a = H[0], b = H[1], c = H[2], d = H[3], e = H[4], f = H[5], g = H[6], h = H[7];
    for (i = 0; i < 64; i++) {
      var S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      var t1 = (h + S1 + ((e & f) ^ (~e & g)) + K[i] + w[i]) | 0;
      var S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      var t2 = (S0 + ((a & b) ^ (a & c) ^ (b & c))) | 0;
      h = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
    }
    H[0] = (H[0] + a) | 0; H[1] = (H[1] + b) | 0; H[2] = (H[2] + c) | 0; H[3] = (H[3] + d) | 0;
    H[4] = (H[4] + e) | 0; H[5] = (H[5] + f) | 0; H[6] = (H[6] + g) | 0; H[7] = (H[7] + h) | 0;
  }

  function sha256(msg) {
    var len = msg.length;
    var total = ((len + 9 + 63) >> 6) << 6;
    var buf = new Uint8Array(total);
    buf.set(msg);
    buf[len] = 0x80;
    var bits = len * 8;
    buf[total - 4] = (bits >>> 24) & 255; buf[total - 3] = (bits >>> 16) & 255; buf[total - 2] = (bits >>> 8) & 255; buf[total - 1] = bits & 255;
    buf[total - 5] = Math.floor(len / 0x20000000) & 255;
    var H = new Int32Array(IV);
    for (var off = 0; off < total; off += 64) compress(H, buf, off);
    return wordsToBytes(H);
  }

  function wordsToBytes(H) {
    var out = new Uint8Array(32);
    for (var i = 0; i < 8; i++) { out[i * 4] = H[i] >>> 24; out[i * 4 + 1] = (H[i] >>> 16) & 255; out[i * 4 + 2] = (H[i] >>> 8) & 255; out[i * 4 + 3] = H[i] & 255; }
    return out;
  }

  /** PBKDF2-HMAC-SHA256 with a 32-byte result (one block), fast path with precomputed pads. */
  function pbkdf2Sync(password, salt, iterations) {
    var key = password.length > 64 ? sha256(password) : password;
    var ipad = new Uint8Array(64), opad = new Uint8Array(64);
    for (var i = 0; i < 64; i++) { var k = i < key.length ? key[i] : 0; ipad[i] = k ^ 0x36; opad[i] = k ^ 0x5c; }
    var Hi = new Int32Array(IV), Ho = new Int32Array(IV);
    compress(Hi, ipad, 0);
    compress(Ho, opad, 0);
    // inner(salt || INT(1)) can be any length: do it the long way once
    var first = new Uint8Array(salt.length + 4);
    first.set(salt);
    first[salt.length + 3] = 1;
    var innerMsg = new Uint8Array(64 + first.length);
    innerMsg.set(ipad); innerMsg.set(first, 64);
    var u = hmacFinish(Ho, sha256(innerMsg));
    var t = new Uint8Array(u);
    // later rounds: message is always 32 bytes -> exactly one padded block after the pad block
    var block = new Uint8Array(64);
    block[32] = 0x80; block[62] = 0x03; block[63] = 0x00; // length = (64 + 32) * 8 = 768 bits = 0x300
    for (var n = 1; n < iterations; n++) {
      block.set(u, 0);
      var H = new Int32Array(Hi);
      compress(H, block, 0);
      u = hmacFinish(Ho, wordsToBytes(H));
      for (var j = 0; j < 32; j++) t[j] ^= u[j];
    }
    return t;
  }

  function hmacFinish(Ho, innerDigest) {
    var block = new Uint8Array(64);
    block.set(innerDigest, 0);
    block[32] = 0x80; block[62] = 0x03;
    var H = new Int32Array(Ho);
    compress(H, block, 0);
    return wordsToBytes(H);
  }

  function utf8(s) { return new TextEncoder().encode(String(s)); }
  function toHex(b) { var s = ''; for (var i = 0; i < b.length; i++) s += (b[i] < 16 ? '0' : '') + b[i].toString(16); return s; }
  function fromHex(h) { var b = new Uint8Array(h.length / 2); for (var i = 0; i < b.length; i++) b[i] = parseInt(h.substr(i * 2, 2), 16); return b; }

  function pbkdf2(password, saltHex, iterations) {
    var pw = utf8(password), salt = fromHex(saltHex);
    var subtle = root.crypto && root.crypto.subtle && root.isSecureContext ? root.crypto.subtle : null;
    if (subtle) {
      return subtle.importKey('raw', pw, 'PBKDF2', false, ['deriveBits']).then(function (key) {
        return subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: salt, iterations: iterations }, key, 256);
      }).then(function (bits) { return toHex(new Uint8Array(bits)); }, function () { return toHex(pbkdf2Sync(pw, salt, iterations)); });
    }
    return new Promise(function (resolve) { setTimeout(function () { resolve(toHex(pbkdf2Sync(pw, salt, iterations))); }, 0); });
  }

  if (typeof module === 'object' && module.exports && typeof window === 'undefined') {
    module.exports = { sha256: sha256, pbkdf2Sync: pbkdf2Sync, toHex: toHex, fromHex: fromHex };
    return;
  }

  /* ---------------- storage ---------------- */

  var C = root.OTLCalc;
  var ITER = 40000;
  var LS_SESSION = 'otl:session', LS_DEVICE = 'otl:device-accounts', LS_LIST = 'otl:accounts-cache', LS_LOCAL = 'otl:local-accounts', LS_HISTORY = 'otl:device-logins', LS_TRIES = 'otl:password-tries';
  // where accounts live, as decided by db.js when the app starts: 'local' (this device), 'lan' (shop computer) or 'cloud' (online)
  function storeMode() { return root.OTLStore && root.OTLStore.mode ? root.OTLStore.mode() : (/^https?:$/.test(location.protocol) ? 'lan' : 'local'); }
  function serverOn() { return storeMode() !== 'local'; }
  function isCloud() { return storeMode() === 'cloud'; }
  var memPassword = null; // kept only in memory, to re-connect silently after an offline sign-in

  function readLS(k, d) { try { var v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } }
  function writeLS(k, v) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* storage full */ } }
  function randHex(n) { var b = new Uint8Array(n); root.crypto.getRandomValues(b); return toHex(b); }

  function session() { return readLS(LS_SESSION, null); }
  function setSession(s) { writeLS(LS_SESSION, s); }

  function addHistory(entry) {
    var h = readLS(LS_HISTORY, []);
    h.unshift(Object.assign({ at: Date.now() }, entry));
    writeLS(LS_HISTORY, h.slice(0, 200));
  }

  // accounts remembered for offline sign-in; the online version keeps its own list (each entry knows its shop)
  function deviceKey() { return isCloud() ? LS_DEVICE + ':cloud' : LS_DEVICE; }

  function rememberOnDevice(user, password, shop) {
    var salt = randHex(16);
    return pbkdf2(password, salt, ITER).then(function (hash) {
      var all = readLS(deviceKey(), {});
      all[user.identifier] = { userId: user.id, name: user.name, role: user.role, identifier: user.identifier, idType: user.idType, createdAt: user.createdAt, salt: salt, iter: ITER, hash: hash, savedAt: Date.now(), shop: shop || null };
      writeLS(deviceKey(), all);
    });
  }

  /** Session for an account the server (shop computer or online) just signed in. */
  function serverSession(j) {
    var s = { token: j.token, user: j.user, mode: 'online', at: Date.now() };
    if (isCloud()) { s.cloud = true; s.shop = j.shop; }
    return s;
  }

  function error(code, extra) { var e = new Error(code); e.code = code; if (extra) Object.assign(e, extra); return e; }

  function api(path, opts, token) {
    opts = opts || {};
    var ctrl = root.AbortController ? new AbortController() : null;
    var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, opts.timeout || 10000) : null;
    var headers = { 'Content-Type': 'application/json' };
    var key = !isCloud() && root.OTLStore && root.OTLStore.accessKey ? root.OTLStore.accessKey() : '';
    if (key) headers['X-OTL-Key'] = key;
    if (token) headers.Authorization = 'Bearer ' + token;
    var base = root.OTLStore && root.OTLStore.apiBase ? root.OTLStore.apiBase() : '';
    return fetch(base + path, { method: opts.method || 'GET', headers: headers, cache: 'no-store', body: opts.body ? JSON.stringify(opts.body) : undefined, signal: ctrl && ctrl.signal })
      .then(function (res) {
        return res.json().catch(function () { return {}; }).then(function (j) {
          if (!res.ok || (!j.ok && !(opts.raw && j.app))) {
            var code = j.error || ('HTTP ' + res.status);
            if (res.status === 401 && code === 'unauthorized') code = 'err_access_key';
            throw error(code, { status: res.status, retryAfter: j.retryAfter, server: true });
          }
          return j;
        });
      }, function () { throw error('err_offline', { network: true }); })
      .finally(function () { if (timer) clearTimeout(timer); });
  }

  /* ---------------- device-only accounts (app opened as a file, no server) ---------------- */

  function localStore() {
    var s = readLS(LS_LOCAL, null);
    if (!s) s = { users: [], logins: [] };
    delete s.signupCode; // sign-up codes are no longer used
    return s;
  }
  function newCode() {
    var chars = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789', b = new Uint8Array(8), out = '';
    root.crypto.getRandomValues(b);
    for (var i = 0; i < 8; i++) out += chars[b[i] % chars.length];
    return out.slice(0, 4) + '-' + out.slice(4);
  }
  function localPublic(u) {
    return { id: u.id, name: u.name, identifier: u.identifier, idType: u.idType, role: u.role, createdAt: u.createdAt, lastLoginAt: u.lastLoginAt, loginCount: u.loginCount || 0, disabled: !!u.disabled, activeSessions: 0 };
  }
  function localLogin(entry, ls) {
    ls.logins.unshift(Object.assign({ at: Date.now(), ua: (root.navigator && navigator.userAgent || '').slice(0, 300) }, entry));
    ls.logins = ls.logins.slice(0, 300);
  }

  /* ---------------- validation shared by forms ---------------- */

  function isGmail(v) { var id = C.normalizeIdentifier(v); return !!id && id.type === 'email'; }

  function validate(form, isSignup) {
    var id = C.normalizeIdentifier(form.identifier);
    if (!id) return 'err_identifier';
    if (isSignup && String(form.name || '').trim().length < 2) return 'err_name';
    var pw = String(form.password || '');
    if (pw.length < 6) return 'err_password_short';
    if (pw.length > 128) return 'err_password_long';
    if (isSignup && form.confirm != null && form.confirm !== pw) return 'err_password_match';
    if (isSignup && form.recovery != null && id.type === 'phone' && !isGmail(form.recovery)) return 'err_recovery_gmail'; // asked for on the online sign-up form
    return null;
  }

  /* ---------------- public API ---------------- */

  function serverStatus() {
    if (!serverOn()) {
      var ls = localStore();
      return Promise.resolve({ online: false, local: true, hasAccounts: ls.users.length > 0 });
    }
    return api('api/auth/status', { timeout: 6000 }).then(function (j) {
      if (isCloud()) return { online: true, cloud: true };
      return { online: true, hasAccounts: j.hasAccounts, needCode: j.needCode };
    }, function (e) {
      if (e.code === 'err_access_key') return { online: true, needKey: true };
      var dev = readLS(deviceKey(), {});
      if (isCloud()) return { online: false, cloud: true, hasAccounts: Object.keys(dev).length > 0 ? true : null, deviceAccounts: Object.keys(dev).length };
      // offline: accounts used on this device can sign in; with none we cannot know if the shop has an owner yet (null = unknown)
      return { online: false, hasAccounts: Object.keys(dev).length > 0 ? true : null, deviceAccounts: Object.keys(dev).length };
    });
  }

  function signup(form) {
    var bad = validate(form, true);
    if (bad) return Promise.reject(error(bad));
    var id = C.normalizeIdentifier(form.identifier);
    if (!serverOn()) {
      var ls = localStore();
      if (ls.users.some(function (u) { return u.identifier === id.value; })) return Promise.reject(error('err_exists'));
      var salt = randHex(16);
      return pbkdf2(form.password, salt, ITER).then(function (hash) {
        var u = { id: 'u-' + randHex(6), name: String(form.name).replace(/\s+/g, ' ').trim().slice(0, 60), identifier: id.value, idType: id.type,
          role: ls.users.length ? 'admin' : 'owner', createdAt: Date.now(), lastLoginAt: Date.now(), loginCount: 1, salt: salt, iter: ITER, hash: hash };
        ls.users.push(u);
        localLogin({ userId: u.id, ok: true, kind: 'signup' }, ls);
        writeLS(LS_LOCAL, ls);
        var s = { token: '', user: localPublic(u), mode: 'local', at: Date.now() };
        setSession(s);
        addHistory({ userId: u.id, name: u.name, kind: 'signup', mode: 'local' });
        return s;
      });
    }
    return api('api/auth/signup', { method: 'POST', body: { name: form.name, identifier: form.identifier, password: form.password, recovery: id.type === 'phone' && form.recovery || undefined } }).then(function (j) {
      memPassword = form.password;
      var s = serverSession(j);
      setSession(s);
      addHistory({ userId: j.user.id, name: j.user.name, kind: 'signup', mode: 'online' });
      return rememberOnDevice(j.user, form.password, s.shop).then(function () { return s; });
    });
  }

  function offlineLogin(form, reason) {
    var id = C.normalizeIdentifier(form.identifier);
    var dev = readLS(deviceKey(), {})[id.value];
    if (!dev || (isCloud() && !dev.shop)) return Promise.reject(error(reason === 'local' ? 'err_login' : 'err_offline_unknown'));
    return pbkdf2(form.password, dev.salt, dev.iter || ITER).then(function (hash) {
      if (hash !== dev.hash) throw error('err_login');
      memPassword = form.password;
      var user = { id: dev.userId, name: dev.name, role: dev.role, identifier: dev.identifier, idType: dev.idType, createdAt: dev.createdAt };
      var s = { token: '', user: user, mode: 'offline', at: Date.now() };
      if (isCloud()) { s.cloud = true; s.shop = dev.shop; }
      setSession(s);
      addHistory({ userId: user.id, name: user.name, kind: 'login', mode: 'offline' });
      return s;
    });
  }

  function login(form) {
    var bad = validate(form, false);
    if (bad) return Promise.reject(error(bad));
    var id = C.normalizeIdentifier(form.identifier);
    if (!serverOn()) {
      var ls = localStore();
      if (!ls.users.length) return Promise.reject(error('err_no_accounts_device')); // nobody has signed up in this browser yet
      var u = ls.users.filter(function (x) { return x.identifier === id.value; })[0];
      if (!u) return Promise.reject(error('err_login'));
      return pbkdf2(form.password, u.salt, u.iter || ITER).then(function (hash) {
        if (hash !== u.hash) { localLogin({ userId: u.id, ok: false, kind: 'login', reason: 'wrong' }, ls); writeLS(LS_LOCAL, ls); throw error('err_login'); }
        if (u.disabled) throw error('err_disabled');
        u.lastLoginAt = Date.now(); u.loginCount = (u.loginCount || 0) + 1;
        localLogin({ userId: u.id, ok: true, kind: 'login' }, ls);
        writeLS(LS_LOCAL, ls);
        var s = { token: '', user: localPublic(u), mode: 'local', at: Date.now() };
        setSession(s);
        addHistory({ userId: u.id, name: u.name, kind: 'login', mode: 'local' });
        return s;
      });
    }
    return api('api/auth/login', { method: 'POST', body: { identifier: form.identifier, password: form.password } }).then(function (j) {
      memPassword = form.password;
      var s = serverSession(j);
      setSession(s);
      addHistory({ userId: j.user.id, name: j.user.name, kind: 'login', mode: 'online' });
      return rememberOnDevice(j.user, form.password, s.shop).then(function () { return s; });
    }, function (e) {
      if (e.network) return offlineLogin(form);
      throw e;
    });
  }

  /** After an offline sign-in: connect to the server again without asking (password kept in memory only). */
  var reloginBusy = false;
  function relogin() {
    var s = session();
    if (!s || s.token || s.mode === 'local' || !memPassword || reloginBusy) return Promise.resolve(null);
    reloginBusy = true;
    return api('api/auth/login', { method: 'POST', body: { identifier: s.user.identifier, password: memPassword } }).then(function (j) {
      if (isCloud() && s.shop && j.shop && j.shop.id !== s.shop.id) return null; // never switch shops silently
      var ns = serverSession(j);
      setSession(ns);
      return rememberOnDevice(j.user, memPassword, ns.shop).then(function () { return ns; });
    }, function (e) {
      if (e.server && (e.code === 'err_login' || e.code === 'err_disabled')) memPassword = null; // password changed elsewhere
      return null;
    }).finally(function () { reloginBusy = false; });
  }

  function logout() {
    var s = session();
    memPassword = null;
    setSession(null);
    if (s) addHistory({ userId: s.user.id, name: s.user.name, kind: 'logout', mode: s.mode });
    if (s && s.token) return api('api/auth/logout', { method: 'POST', body: {} }, s.token).catch(function () { /* offline: the token stops working when it expires */ });
    return Promise.resolve();
  }

  /** The server no longer accepts this device's token (password changed, account disabled). */
  function expire() {
    var s = session();
    memPassword = null;
    setSession(null);
    if (s) addHistory({ userId: s.user.id, name: s.user.name, kind: 'expired', mode: s.mode });
  }

  function refreshMe() {
    var s = session();
    if (!s || !s.token) return Promise.resolve(s);
    return api('api/auth/me', {}, s.token).then(function (j) {
      var cur = session();
      if (cur && cur.token === s.token) { cur.user = j.user; if (cur.cloud && j.shop) cur.shop = j.shop; setSession(cur); }
      return cur;
    }, function (e) {
      if (e.server && e.status === 401 && e.code === 'signin') { expire(); throw error('err_session_ended'); }
      return s;
    });
  }

  function accounts() {
    var s = session();
    if (!s) return Promise.reject(error('err_login'));
    if (s.mode === 'local' || !serverOn()) {
      var ls = localStore();
      var me = ls.users.filter(function (u) { return u.id === s.user.id; })[0];
      var isOwner = !!me && me.role === 'owner';
      return Promise.resolve({ local: true, fetchedAt: Date.now(), me: s.user.id, isOwner: isOwner,
        users: ls.users.map(localPublic), logins: isOwner ? ls.logins : ls.logins.filter(function (l) { return l.userId === s.user.id; }) });
    }
    if (!s.token) {
      var c = readLS(listKey(), null);
      return Promise.resolve(c ? Object.assign(c, { cached: true }) : { cached: true, users: [], logins: [], me: s.user.id });
    }
    return api('api/accounts', {}, s.token).then(function (j) {
      j.fetchedAt = Date.now();
      writeLS(listKey(), j);
      return j;
    }, function (e) {
      if (e.server && e.status === 401) { expire(); throw error('err_session_ended'); }
      var c = readLS(listKey(), null);
      return c ? Object.assign(c, { cached: true }) : { cached: true, users: [], logins: [], me: s.user.id };
    });
  }

  function ownerAction(action, body) {
    var s = session();
    if (s && (s.mode === 'local' || !serverOn())) {
      var ls = localStore();
      var me = ls.users.filter(function (u) { return u.id === s.user.id; })[0];
      if (!me || me.role !== 'owner') return Promise.reject(error('err_owner_only'));
      var u = body && ls.users.filter(function (x) { return x.id === body.id; })[0];
      if (!u) return Promise.reject(error('err_not_found'));
      if (u.id === me.id) return Promise.reject(error('err_self'));
      if (action === 'disable') { u.disabled = !!body.disabled; writeLS(LS_LOCAL, ls); return Promise.resolve({ user: localPublic(u) }); }
      if (action === 'reset') {
        var temp = newCode().replace('-', '').toLowerCase(), salt = randHex(16);
        return pbkdf2(temp, salt, ITER).then(function (hash) { u.salt = salt; u.hash = hash; u.iter = ITER; writeLS(LS_LOCAL, ls); return { tempPassword: temp, user: localPublic(u) }; });
      }
    }
    if (!s || !s.token) return Promise.reject(error('err_need_online'));
    return api('api/accounts/' + action, { method: 'POST', body: body || {} }, s.token);
  }

  function listKey() { var s = session(); return s && s.cloud && s.shop ? LS_LIST + ':' + s.shop.id : LS_LIST; }

  /** Online version: the owner adds a staff account (staff do not create their own). */
  function addAccount(form) {
    var bad = validate(form, true);
    if (bad) return Promise.reject(error(bad));
    var s = session();
    if (!s || !s.token) return Promise.reject(error('err_need_online'));
    return api('api/accounts/add', { method: 'POST', body: { name: form.name, identifier: form.identifier, password: form.password } }, s.token);
  }

  /**
   * An account made earlier in device-only mode on this device, if the Gmail/mobile and password match.
   * Used to offer moving it online with the same details.
   */
  function deviceOnlyAccount(form) {
    var id = C.normalizeIdentifier(form.identifier);
    var u = id && localStore().users.filter(function (x) { return x.identifier === id.value; })[0];
    if (!u) return Promise.resolve(null);
    return pbkdf2(String(form.password || ''), u.salt, u.iter || ITER).then(function (hash) { return hash === u.hash ? localPublic(u) : null; });
  }

  function onlineBackups() {
    var s = session();
    if (!s || !s.token) return Promise.reject(error('err_need_online'));
    return api('api/backups', {}, s.token);
  }

  function onlineBackupFile(day) {
    var s = session();
    if (!s || !s.token) return Promise.reject(error('err_need_online'));
    return api(day ? 'api/backups/' + encodeURIComponent(day) : 'api/backup', { timeout: 30000, raw: true }, s.token);
  }

  /** Calls that need a live online sign-in: change history, storage used, AI helpers. */
  function online(path, opts) {
    var s = session();
    if (!s || !s.token || !isCloud()) return Promise.reject(error('err_need_online'));
    return api('api/' + path, opts || {}, s.token);
  }
  function ai(job, body) { return online('ai/' + job, job === 'status' ? {} : { method: 'POST', body: body || {}, timeout: 60000 }); }

  function changePassword(current, next) {
    var s = session();
    if (!s) return Promise.reject(error('err_login'));
    if (String(next || '').length < 6) return Promise.reject(error('err_password_short'));
    if (s.mode === 'local' || !serverOn()) {
      var ls = localStore();
      var u = ls.users.filter(function (x) { return x.id === s.user.id; })[0];
      if (!u) return Promise.reject(error('err_not_found'));
      return pbkdf2(current, u.salt, u.iter || ITER).then(function (h) {
        if (h !== u.hash) throw error('err_current_password');
        var salt = randHex(16);
        return pbkdf2(next, salt, ITER).then(function (nh) { u.salt = salt; u.hash = nh; u.iter = ITER; writeLS(LS_LOCAL, ls); return true; });
      });
    }
    if (!s.token) return Promise.reject(error('err_need_online'));
    return api('api/auth/password', { method: 'POST', body: { current: current, next: next } }, s.token).then(function (j) {
      memPassword = next;
      return rememberOnDevice(j.user, next, s.shop).then(function () { return true; });
    });
  }

  /**
   * Is this really the signed-in person? Asked before all data is erased or replaced.
   * With a server (online or shop computer) the server checks the password, never this device.
   */
  function verifyPassword(password) {
    var s = session();
    if (!s) return Promise.reject(error('err_session_ended'));
    if (s.mode === 'local' || !serverOn()) {
      var u = localStore().users.filter(function (x) { return x.id === s.user.id; })[0];
      if (!u) return Promise.reject(error('err_not_found'));
      var tries = readLS(LS_TRIES, null) || { n: 0, until: 0 };
      if (tries.until > Date.now()) return Promise.reject(error('err_locked', { retryAfter: Math.ceil((tries.until - Date.now()) / 1000) }));
      return pbkdf2(String(password || ''), u.salt, u.iter || ITER).then(function (h) {
        if (h === u.hash) { writeLS(LS_TRIES, null); return true; }
        tries.n++;
        writeLS(LS_TRIES, { n: tries.n, until: tries.n >= 5 ? Date.now() + 60000 * (tries.n - 4) : 0 });
        throw error('err_wrong_password');
      });
    }
    if (!s.token) return Promise.reject(error('err_need_online'));
    return api('api/auth/verify', { method: 'POST', body: { password: String(password || '') }, timeout: 40000 }, s.token).then(function () { return true; }, function (e) {
      throw e.code === 'signin' ? error('err_session_ended') : e;
    });
  }

  /** Online account with a mobile number: the Gmail that gets the codes if the password is forgotten. */
  function setRecovery(gmail, password) {
    if (!isGmail(gmail)) return Promise.reject(error('err_recovery_gmail'));
    return online('auth/recovery', { method: 'POST', body: { gmail: gmail, password: String(password || '') } }).then(function (j) {
      var s = session();
      if (s && s.user.id === j.user.id) { s.user = j.user; setSession(s); }
      return j.user;
    });
  }

  /** "Forgot password", step 1: a 6-digit code goes to the account's Gmail (online accounts only). */
  function forgot(identifier) {
    var id = C.normalizeIdentifier(identifier);
    if (!id) return Promise.reject(error('err_forgot_gmail'));
    return api('api/auth/forgot', { method: 'POST', body: { identifier: id.value }, timeout: 40000 });
  }
  /** Step 2: the code and a new password. This device is then signed in, all others are signed out. */
  function recover(form) {
    if (String(form.password || '').length < 6) return Promise.reject(error('err_password_short'));
    return api('api/auth/recover', { method: 'POST', body: { identifier: form.identifier, code: form.code, password: form.password }, timeout: 40000 }).then(function (j) {
      memPassword = form.password;
      var s = serverSession(j);
      setSession(s);
      addHistory({ userId: j.user.id, name: j.user.name, kind: 'login', mode: 'online' });
      return rememberOnDevice(j.user, form.password, s.shop).then(function () { return s; });
    });
  }

  root.OTLAuth = {
    verifyPassword: verifyPassword,
    forgot: forgot,
    setRecovery: setRecovery,
    recover: recover,
    session: session,
    serverStatus: serverStatus,
    signup: signup,
    login: login,
    logout: logout,
    relogin: relogin,
    expire: expire,
    refreshMe: refreshMe,
    accounts: accounts,
    ownerAction: ownerAction,
    changePassword: changePassword,
    validate: validate,
    deviceHistory: function () { return readLS(LS_HISTORY, []); },
    canRelogin: function () { return !!memPassword; },
    isLocal: function () { return !serverOn(); },
    isCloud: isCloud,
    addAccount: addAccount,
    deviceOnlyAccount: deviceOnlyAccount,
    deviceOnlyUsers: function () { return localStore().users.map(localPublic); },
    onlineBackups: onlineBackups,
    onlineBackupFile: onlineBackupFile,
    history: function () { return online('history'); },
    storage: function () { return online('storage'); },
    ai: ai
  };
})(typeof self !== 'undefined' ? self : this);
