/*!
 * Our Trade Link — Sync Server (zero dependencies, Node.js >= 18)
 *
 *  - Serves the web app from ./public
 *  - Stores all shop data in ./data/db.json (atomic writes + daily backups)
 *  - POST /api/sync    two-way sync (last-write-wins per record, server revision counter)
 *  - GET  /api/events  Server-Sent Events: pushes a "rev" event so every open device refreshes live
 *  - GET  /api/health  status
 *  - GET  /api/backup  download a full JSON backup
 *  - /api/auth/*       admin sign up, sign in, sign out (accounts kept in ./data/accounts.json)
 *
 * Shop data is only sent to signed-in accounts.
 * Optional: set OTL_KEY=<secret> to also require an access key for the API.
 */
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { createAccounts, AuthError } = require('./lib/accounts.js');
const { policy } = require('./tools/csp.js');

const COLLECTIONS = ['products', 'customers', 'suppliers', 'sales', 'purchases', 'payments', 'adjustments', 'settings'];
const ID_RE = /^[A-Za-z0-9_-]{1,100}$/;
const MAX_BODY = 25 * 1024 * 1024; // 25 MB
const BACKUPS_TO_KEEP = 30;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.woff2': 'font/woff2'
};

function createApp(options) {
  options = options || {};
  const dataDir = path.resolve(options.dataDir || process.env.OTL_DATA_DIR || path.join(__dirname, 'data'));
  const publicDir = path.resolve(options.publicDir || path.join(__dirname, 'public'));
  const accessKey = options.key !== undefined ? options.key : (process.env.OTL_KEY || '');
  const dbFile = path.join(dataDir, 'db.json');
  const backupDir = path.join(dataDir, 'backups');
  const log = options.quiet ? () => {} : (...a) => console.log(new Date().toISOString(), ...a);

  fs.mkdirSync(backupDir, { recursive: true });
  const accounts = createAccounts({ dataDir, log });

  /* ---------------- database ---------------- */

  let db = null;

  function emptyDb() {
    const collections = {};
    COLLECTIONS.forEach((c) => { collections[c] = {}; });
    return { dbId: crypto.randomUUID(), rev: 0, createdAt: Date.now(), collections };
  }

  function readJson(file) {
    try {
      return JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (e) {
      return null;
    }
  }

  function loadDb() {
    let data = fs.existsSync(dbFile) ? readJson(dbFile) : null;
    if (fs.existsSync(dbFile) && !data) {
      log('WARNING: db.json is unreadable, trying db.json.bak');
      data = readJson(dbFile + '.bak');
    }
    if (!data || typeof data !== 'object' || !data.collections) data = emptyDb();
    COLLECTIONS.forEach((c) => { if (!data.collections[c]) data.collections[c] = {}; });
    if (!data.dbId) data.dbId = crypto.randomUUID();
    if (typeof data.rev !== 'number') data.rev = 0;
    return data;
  }

  db = loadDb();

  let saveTimer = null;
  let dirty = false;

  function writeNow() {
    if (!dirty) return;
    dirty = false;
    const json = JSON.stringify(db);
    const tmp = dbFile + '.tmp';
    fs.writeFileSync(tmp, json);
    if (fs.existsSync(dbFile)) {
      try { fs.copyFileSync(dbFile, dbFile + '.bak'); } catch (e) { /* ignore */ }
    }
    fs.renameSync(tmp, dbFile);
    dailyBackup(json);
  }

  function dailyBackup(json) {
    const d = new Date();
    const name = `db-${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}.json`;
    const file = path.join(backupDir, name);
    try {
      fs.writeFileSync(file, json); // latest state of the day
      const files = fs.readdirSync(backupDir).filter((f) => /^db-\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort();
      while (files.length > BACKUPS_TO_KEEP) fs.unlinkSync(path.join(backupDir, files.shift()));
    } catch (e) {
      log('backup failed', e.message);
    }
  }

  /** A separate copy just before everything is erased or replaced; the newest 10 are kept. */
  function safetyBackup() {
    fs.writeFileSync(path.join(backupDir, 'before-erase-' + Date.now() + '.json'), JSON.stringify(db));
    const files = fs.readdirSync(backupDir).filter((f) => /^before-erase-\d+\.json$/.test(f)).sort();
    while (files.length > 10) fs.unlinkSync(path.join(backupDir, files.shift()));
  }

  function scheduleSave() {
    dirty = true;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      try { writeNow(); } catch (e) { log('save failed', e.message); dirty = true; }
    }, 150);
  }

  function flush() {
    clearTimeout(saveTimer);
    writeNow();
  }

  /* ---------------- sync logic ---------------- */

  function validRecord(col, rec) {
    return COLLECTIONS.includes(col) && rec && typeof rec === 'object' && !Array.isArray(rec) &&
      typeof rec.id === 'string' && ID_RE.test(rec.id) &&
      typeof rec.updatedAt === 'number' && isFinite(rec.updatedAt);
  }

  /**
   * Deleting single entries is free; more than 30 in an hour need the account password first (POST /api/auth/verify).
   * user id -> { n: deleted so far, until: when counting starts again, ok: until when the password check counts }
   */
  const wipes = new Map();
  function wipeEntry(userId) {
    let w = wipes.get(userId);
    if (!w) wipes.set(userId, w = { n: 0, until: 0, ok: 0 });
    if (Date.now() > w.until) { w.n = 0; w.until = Date.now() + 3600 * 1000; }
    return w;
  }
  function isWipe(ch) {
    const cur = ch && validRecord(ch.col, ch.rec) && ch.rec.deleted ? db.collections[ch.col][ch.rec.id] : null;
    return !!cur && !cur.deleted && !cur.demo && ch.rec.updatedAt > cur.updatedAt;
  }

  /** Apply client changes (last-write-wins by updatedAt) and return server changes since `sinceRev`. */
  function sync(body, user) {
    const sinceRev = Number(body.sinceRev) || 0;
    const changes = Array.isArray(body.changes) ? body.changes : [];
    const stale = [], refused = [];
    let accepted = 0, rejected = 0, invalid = 0;
    const gone = changes.filter(isWipe).length, w = gone && user ? wipeEntry(user.id) : null;
    const locked = !!w && w.ok < Date.now() && w.n + gone > 30;
    if (w && !locked) w.n += gone;

    for (const ch of changes) {
      if (!ch || !validRecord(ch.col, ch.rec)) { invalid++; continue; }
      const coll = db.collections[ch.col];
      const existing = coll[ch.rec.id];
      if (locked && isWipe(ch)) {
        // put back as it was; one step newer than the delete, so every device takes it again
        coll[ch.rec.id] = Object.assign({}, existing, { updatedAt: ch.rec.updatedAt + 1, _rev: ++db.rev });
        refused.push({ col: ch.col, id: ch.rec.id });
      } else if (!existing || ch.rec.updatedAt > existing.updatedAt) {
        const rec = Object.assign({}, ch.rec);
        // who entered it: the device stamps the account that made the change; fill in if missing
        if (user) {
          if (!rec.createdBy) rec.createdBy = existing ? existing.createdBy : user.id;
          if (!rec.createdBy) delete rec.createdBy;
          if (!rec.updatedBy) rec.updatedBy = user.id;
          if (rec.deleted && !(existing && existing.deleted) && !rec.deletedBy) rec.deletedBy = user.id;
        }
        rec._rev = ++db.rev;
        coll[rec.id] = rec;
        accepted++;
      } else if (ch.rec.updatedAt < existing.updatedAt) {
        rejected++;
        stale.push({ col: ch.col, rec: existing }); // client must take the newer server copy
      }
      // equal updatedAt = same version, nothing to do
    }
    if (accepted || refused.length) {
      scheduleSave();
      broadcast();
    }

    const out = [];
    const reset = sinceRev > db.rev || (body.dbId && body.dbId !== db.dbId);
    const from = reset ? 0 : sinceRev;
    for (const col of COLLECTIONS) {
      const coll = db.collections[col];
      for (const id in coll) if (coll[id]._rev > from) out.push({ col, rec: coll[id] });
    }
    for (const s of stale) if (!(s.rec._rev > from)) out.push(s);
    return { ok: true, dbId: db.dbId, rev: db.rev, reset, accepted, rejected, invalid, refused, changes: out };
  }

  /* ---------------- live events (SSE) ---------------- */

  const clients = new Set();

  function broadcast() {
    const msg = `event: rev\ndata: ${JSON.stringify({ rev: db.rev, dbId: db.dbId })}\n\n`;
    for (const res of clients) {
      try { res.write(msg); } catch (e) { clients.delete(res); }
    }
  }

  const heartbeat = setInterval(() => {
    for (const res of clients) {
      try { res.write(': ping\n\n'); } catch (e) { clients.delete(res); }
    }
  }, 25000);
  heartbeat.unref();

  /* ---------------- http ---------------- */

  function send(res, status, body, headers) {
    const isObj = typeof body === 'object' && !Buffer.isBuffer(body);
    const data = isObj ? JSON.stringify(body) : body;
    res.writeHead(status, Object.assign({
      'Content-Type': isObj ? 'application/json; charset=utf-8' : 'text/plain; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff'
    }, headers || {}));
    res.end(data);
  }

  function authorized(req, url) {
    if (!accessKey) return true;
    const given = req.headers['x-otl-key'] || url.searchParams.get('key') || '';
    const a = Buffer.from(String(given));
    const b = Buffer.from(String(accessKey));
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }

  function bearer(req, url) {
    const h = String(req.headers.authorization || '');
    if (/^Bearer\s+/i.test(h)) return h.replace(/^Bearer\s+/i, '').trim();
    return url.searchParams.get('token') || '';
  }

  function clientMeta(req) {
    return { ip: (req.socket && req.socket.remoteAddress || '').replace(/^::ffff:/, ''), ua: req.headers['user-agent'] || '' };
  }

  async function jsonBody(req) {
    try {
      return JSON.parse(await readBody(req) || '{}');
    } catch (e) {
      const err = new AuthError(e.message === 'too_large' ? 'too_large' : 'bad_json', e.message === 'too_large' ? 413 : 400);
      throw err;
    }
  }

  function readBody(req) {
    return new Promise((resolve, reject) => {
      let size = 0;
      const chunks = [];
      req.on('data', (c) => {
        size += c.length;
        if (size > MAX_BODY) { reject(new Error('too_large')); req.destroy(); return; }
        chunks.push(c);
      });
      req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
      req.on('error', reject);
    });
  }

  function serveStatic(req, res, url) {
    let pathname;
    try { pathname = decodeURIComponent(url.pathname); } catch (e) { return send(res, 400, 'Bad request'); }
    if (pathname.includes('\0')) return send(res, 400, 'Bad request');
    if (pathname === '/') pathname = '/index.html';
    const file = path.normalize(path.join(publicDir, pathname));
    if (file !== publicDir && !file.startsWith(publicDir + path.sep)) return send(res, 403, 'Forbidden');

    fs.stat(file, (err, st) => {
      if (err || !st.isFile()) {
        // unknown route without a file extension -> app shell (client-side routing)
        if (!path.extname(pathname)) return serveFile(req, res, path.join(publicDir, 'index.html'));
        return send(res, 404, 'Not found');
      }
      serveFile(req, res, file, st);
    });
  }

  function serveFile(req, res, file, st) {
    st = st || fs.statSync(file);
    const etag = `"${st.size.toString(16)}-${Math.floor(st.mtimeMs).toString(16)}"`;
    const headers = {
      'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
      'ETag': etag,
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'same-origin',
      'X-Frame-Options': 'SAMEORIGIN'
    };
    if (path.basename(file) === 'sw.js') headers['Service-Worker-Allowed'] = '/';
    if (path.extname(file) === '.html') headers['Content-Security-Policy'] = policy('') + "; frame-ancestors 'self'";
    if (req.headers['if-none-match'] === etag) {
      res.writeHead(304, headers);
      return res.end();
    }
    res.writeHead(200, headers);
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(file).pipe(res);
  }

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    try {
      if (url.pathname.startsWith('/api/')) {
        if (url.pathname === '/api/health') {
          return send(res, 200, { ok: true, app: 'Our Trade Link', time: Date.now(), auth: !!accessKey, authorized: authorized(req, url), accounts: accounts.count() > 0, lan: isLoopback(req) ? wifiAddresses(server) : undefined });
        }
        if (!authorized(req, url)) return send(res, 401, { ok: false, error: 'unauthorized' });

        /* ----- accounts (no sign-in needed) ----- */
        if (url.pathname === '/api/auth/status' && req.method === 'GET') {
          return send(res, 200, Object.assign({ ok: true }, accounts.status()));
        }
        if (url.pathname === '/api/auth/signup' && req.method === 'POST') {
          return send(res, 200, Object.assign({ ok: true }, accounts.signup(await jsonBody(req), clientMeta(req))));
        }
        if (url.pathname === '/api/auth/login' && req.method === 'POST') {
          return send(res, 200, Object.assign({ ok: true }, accounts.login(await jsonBody(req), clientMeta(req))));
        }

        /* ----- everything below needs a signed-in account ----- */
        const auth = accounts.sessionFor(bearer(req, url));
        if (!auth) return send(res, 401, { ok: false, error: 'signin' });

        if (url.pathname === '/api/auth/logout' && req.method === 'POST') {
          accounts.logout(bearer(req, url));
          return send(res, 200, { ok: true });
        }
        if (url.pathname === '/api/auth/me' && req.method === 'GET') return send(res, 200, Object.assign({ ok: true }, accounts.me(auth)));
        if (url.pathname === '/api/auth/password' && req.method === 'POST') {
          return send(res, 200, Object.assign({ ok: true }, accounts.changePassword(auth, await jsonBody(req))));
        }
        if (url.pathname === '/api/auth/verify' && req.method === 'POST') {
          const v = accounts.verify(auth, await jsonBody(req));
          safetyBackup(); // no copy, no erase: an error here stops it
          wipeEntry(auth.user.id).ok = Date.now() + 2 * 3600 * 1000;
          return send(res, 200, Object.assign({ ok: true }, v));
        }
        if (url.pathname === '/api/accounts' && req.method === 'GET') return send(res, 200, Object.assign({ ok: true }, accounts.list(auth)));
        if (url.pathname === '/api/accounts/disable' && req.method === 'POST') {
          return send(res, 200, Object.assign({ ok: true }, accounts.setDisabled(auth, await jsonBody(req))));
        }
        if (url.pathname === '/api/accounts/reset' && req.method === 'POST') {
          return send(res, 200, Object.assign({ ok: true }, accounts.resetPassword(auth, await jsonBody(req))));
        }

        if (url.pathname === '/api/sync' && req.method === 'POST') {
          return send(res, 200, sync(await jsonBody(req), auth.user));
        }

        if (url.pathname === '/api/events' && req.method === 'GET') {
          res.writeHead(200, {
            'Content-Type': 'text/event-stream; charset=utf-8',
            'Cache-Control': 'no-store',
            'Connection': 'keep-alive',
            'X-Accel-Buffering': 'no'
          });
          res.write(`retry: 3000\nevent: rev\ndata: ${JSON.stringify({ rev: db.rev, dbId: db.dbId })}\n\n`);
          clients.add(res);
          req.on('close', () => clients.delete(res));
          return;
        }

        if (url.pathname === '/api/backup' && req.method === 'GET') {
          const out = { app: 'Our Trade Link', exportedAt: new Date().toISOString(), dbId: db.dbId, rev: db.rev, data: {} };
          COLLECTIONS.forEach((c) => { out.data[c] = Object.values(db.collections[c]); });
          return send(res, 200, out, { 'Content-Disposition': `attachment; filename="our-trade-link-server-backup-${Date.now()}.json"` });
        }

        return send(res, 404, { ok: false, error: 'not_found' });
      }

      if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Method not allowed');
      return serveStatic(req, res, url);
    } catch (e) {
      if (e instanceof AuthError) {
        return send(res, e.status, { ok: false, error: e.code, retryAfter: e.retryAfter });
      }
      log('error', e && e.stack);
      if (!res.headersSent) send(res, 500, { ok: false, error: 'server_error' });
    }
  });

  function close(cb) {
    clearInterval(heartbeat);
    for (const res of clients) { try { res.end(); } catch (e) { /* ignore */ } }
    clients.clear();
    try { flush(); } catch (e) { /* ignore */ }
    try { accounts.flush(); } catch (e) { /* ignore */ }
    server.close(cb);
  }

  return { server, close, flush, getDb: () => db, dataDir, accounts };
}

function lanAddresses() {
  const out = [];
  const ifs = os.networkInterfaces();
  for (const name in ifs) {
    for (const a of ifs[name] || []) if (a.family === 'IPv4' && !a.internal) out.push(a.address);
  }
  return out;
}

/** Is the page open on this computer itself? Only then is the computer's Wi-Fi address told (for the QR code). */
function isLoopback(req) { return /^(::1|127\.|::ffff:127\.)/.test(req.socket.remoteAddress || ''); }

/** Addresses a phone on the shop Wi-Fi can open: real network cards only, the usual home and shop ranges first. */
function wifiAddresses(server) {
  const at = server.address();
  if (at && /^(127\.|::1)/.test(at.address)) return [];
  const rank = (ip) => (/^192\.168\./.test(ip) ? 0 : /^10\./.test(ip) ? 1 : /^172\.(1[6-9]|2\d|3[01])\./.test(ip) ? 2 : 3);
  const ifs = os.networkInterfaces();
  const out = [];
  for (const name in ifs) {
    if (/vethernet|virtual|vmware|vbox|docker|wsl|hyper-v|tailscale|zerotier|loopback/i.test(name)) continue;
    for (const a of ifs[name] || []) if (a.family === 'IPv4' && !a.internal && !/^169\.254\./.test(a.address)) out.push(a.address);
  }
  return out.sort((a, b) => rank(a) - rank(b));
}

function cliArg(name) {
  const hit = process.argv.find((a) => a.startsWith('--' + name + '='));
  return hit ? hit.slice(name.length + 3) : undefined;
}

function openBrowser(url) {
  const { exec } = require('child_process');
  const cmd = process.platform === 'win32' ? `start "" "${url}"`
    : process.platform === 'darwin' ? `open "${url}"` : `xdg-open "${url}"`;
  exec(cmd, () => { /* if no browser opens, the URL is printed above */ });
}

// Is the thing on this port already an Our Trade Link server?
function isOtlRunning(port, cb) {
  const req = http.get({ host: '127.0.0.1', port, path: '/api/health', timeout: 2000 }, (res) => {
    let body = '';
    res.on('data', (d) => { body += d; });
    res.on('end', () => { try { cb(JSON.parse(body).app === 'Our Trade Link'); } catch (e) { cb(false); } });
  });
  req.on('timeout', () => req.destroy());
  req.on('error', () => cb(false));
}

if (require.main === module) {
  const port = Number(cliArg('port') || process.env.PORT) || 3000;
  const host = cliArg('host') || process.env.HOST || '0.0.0.0';
  const shouldOpen = process.argv.includes('--open');
  const localUrl = `http://localhost:${port}`;
  const app = createApp({ dataDir: cliArg('data') });
  app.server.on('error', (err) => {
    if (err.code !== 'EADDRINUSE') throw err;
    isOtlRunning(port, (running) => {
      if (running) {
        console.log(`\n  Our Trade Link is already running at ${localUrl}`);
        console.log('  (it is open in another window, so this one is not needed)\n');
        if (shouldOpen) openBrowser(localUrl);
        process.exit(0);
      }
      console.error(`\n  Port ${port} is being used by another program.`);
      console.error(`  Start on a different port instead, for example:  node server.js --port=${port + 1}\n`);
      process.exit(1);
    });
  });
  app.server.listen(port, host, () => {
    if (shouldOpen) openBrowser(localUrl);
    console.log('\n  ██████  ████████ ██');
    console.log(' ██    ██    ██    ██        Our Trade Link');
    console.log(' ██    ██    ██    ██        Cement Shop Manager');
    console.log('  ██████     ██    ███████\n');
    console.log(`  Local:    http://localhost:${port}`);
    lanAddresses().forEach((ip) => console.log(`  Network:  http://${ip}:${port}   (open on phone / other PC in the same Wi-Fi)`));
    console.log(`  Data:     ${path.join(app.dataDir, 'db.json')}`);
    if (process.env.OTL_KEY) console.log('  Access key protection: ON');
    console.log('\n  Press Ctrl+C to stop.\n');
  });
  const shutdown = () => {
    console.log('\nSaving data and shutting down...');
    app.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 2000).unref();
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

module.exports = { createApp, COLLECTIONS };
