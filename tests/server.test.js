/* Sync server tests: API, conflict handling, persistence, security, live events. */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { createApp } = require('../server.js');

function tmpDir() { return fs.mkdtempSync(path.join(os.tmpdir(), 'otl-test-')); }

function start(opts) {
  const app = createApp(Object.assign({ quiet: true }, opts));
  return new Promise((resolve) => {
    app.server.listen(0, '127.0.0.1', () => {
      app.base = `http://127.0.0.1:${app.server.address().port}`;
      resolve(app);
    });
  });
}

/** Creates (first run) or signs in the shop owner and keeps the token on the app object. */
async function signIn(app, extraHeaders) {
  const h = Object.assign({ 'Content-Type': 'application/json' }, extraHeaders || {});
  const body = JSON.stringify({ name: 'Shop Owner', identifier: 'owner@gmail.com', password: 'secret123' });
  let res = await fetch(app.base + '/api/auth/signup', { method: 'POST', headers: h, body });
  if (res.status !== 200) res = await fetch(app.base + '/api/auth/login', { method: 'POST', headers: h, body });
  const j = await res.json();
  app.token = j.token;
  return j;
}
function stop(app) { return new Promise((r) => app.close(r)); }

async function sync(app, body, headers) {
  if (!app.token && !(headers && headers.noAuth)) await signIn(app, headers);
  const h = Object.assign({ 'Content-Type': 'application/json' }, app.token ? { Authorization: 'Bearer ' + app.token } : {}, headers || {});
  delete h.noAuth;
  const res = await fetch(app.base + '/api/sync', { method: 'POST', headers: h, body: JSON.stringify(body) });
  return { status: res.status, json: await res.json() };
}

const rec = (id, updatedAt, extra) => Object.assign({ id, updatedAt, createdAt: 1 }, extra || {});

test('health, static files and app shell', async () => {
  const app = await start({ dataDir: tmpDir(), key: '' });
  try {
    const h = await (await fetch(app.base + '/api/health')).json();
    assert.equal(h.ok, true);
    assert.equal(h.app, 'Our Trade Link');
    assert.equal(h.accounts, false);
    assert.equal(h.dbId, undefined); // nothing about the shop data before sign-in
    const index = await fetch(app.base + '/');
    assert.equal(index.status, 200);
    assert.match(index.headers.get('content-type'), /text\/html/);
    assert.match(await index.text(), /Our Trade Link/);
    const js = await fetch(app.base + '/js/calc.js');
    assert.match(js.headers.get('content-type'), /javascript/);
    const sw = await fetch(app.base + '/sw.js');
    assert.equal(sw.headers.get('service-worker-allowed'), '/');
    const etag = js.headers.get('etag');
    const cached = await fetch(app.base + '/js/calc.js', { headers: { 'If-None-Match': etag } });
    assert.equal(cached.status, 304);
    const spa = await fetch(app.base + '/customers');
    assert.equal(spa.status, 200); // client-side route falls back to the app shell
    const missing = await fetch(app.base + '/nope.png');
    assert.equal(missing.status, 404);
  } finally { await stop(app); }
});

test('path traversal is blocked (server source and data are never served)', async () => {
  const app = await start({ dataDir: tmpDir(), key: '' });
  try {
    for (const p of ['/..%2fserver.js', '/%2e%2e/server.js', '/..%5cserver.js', '/js/..%2f..%2fserver.js', '/%2e%2e%2fdata%2fdb.json']) {
      const res = await new Promise((resolve) => {
        http.get(app.base + p, (r) => { let b = ''; r.on('data', (c) => (b += c)); r.on('end', () => resolve({ status: r.statusCode, body: b })); });
      });
      assert.ok(!/createApp|collections/.test(res.body), 'leaked content for ' + p);
      assert.ok([400, 403, 404, 200].includes(res.status));
    }
  } finally { await stop(app); }
});

test('push and pull: a second device receives everything', async () => {
  const app = await start({ dataDir: tmpDir(), key: '' });
  try {
    const a = await sync(app, { sinceRev: 0, changes: [
      { col: 'customers', rec: rec('c1', 100, { name: 'Abdul Karim' }) },
      { col: 'sales', rec: rec('s1', 100, { customerId: 'c1', items: [{ productId: 'p-cement', qty: 10, rate: 520 }] }) }
    ] });
    assert.equal(a.status, 200);
    assert.equal(a.json.accepted, 2);
    assert.equal(a.json.rev, 2);
    const b = await sync(app, { sinceRev: 0, changes: [] });
    assert.equal(b.json.changes.length, 2);
    assert.deepEqual(b.json.changes.map((c) => c.rec.id).sort(), ['c1', 's1']);
    const c = await sync(app, { sinceRev: 2, changes: [] });
    assert.equal(c.json.changes.length, 0, 'only newer revisions are returned');
  } finally { await stop(app); }
});

test('last write wins; stale edits are rejected and the newer copy is sent back', async () => {
  const app = await start({ dataDir: tmpDir(), key: '' });
  try {
    await sync(app, { sinceRev: 0, changes: [{ col: 'customers', rec: rec('c1', 200, { name: 'New name' }) }] });
    const stale = await sync(app, { sinceRev: 1, changes: [{ col: 'customers', rec: rec('c1', 150, { name: 'Old name' }) }] });
    assert.equal(stale.json.rejected, 1);
    assert.equal(stale.json.accepted, 0);
    const back = stale.json.changes.find((x) => x.rec.id === 'c1');
    assert.equal(back.rec.name, 'New name');
    const newer = await sync(app, { sinceRev: 1, changes: [{ col: 'customers', rec: rec('c1', 300, { name: 'Newest' }) }] });
    assert.equal(newer.json.accepted, 1);
    const same = await sync(app, { sinceRev: 2, changes: [{ col: 'customers', rec: rec('c1', 300, { name: 'Newest' }) }] });
    assert.equal(same.json.accepted + same.json.rejected, 0, 'identical version is a no-op');
  } finally { await stop(app); }
});

test('invalid records are ignored', async () => {
  const app = await start({ dataDir: tmpDir(), key: '' });
  try {
    const r = await sync(app, { sinceRev: 0, changes: [
      { col: 'hackers', rec: rec('x', 1) },
      { col: 'customers', rec: { id: '../../etc', updatedAt: 1 } },
      { col: 'customers', rec: { id: 'ok', updatedAt: 'yesterday' } },
      { col: 'customers', rec: null },
      null
    ] });
    assert.equal(r.json.invalid, 5);
    assert.equal(r.json.accepted, 0);
    const bad = await fetch(app.base + '/api/sync', { method: 'POST', headers: { Authorization: 'Bearer ' + app.token }, body: '{not json' });
    assert.equal(bad.status, 400);
  } finally { await stop(app); }
});

test('data survives a restart (atomic file + backups)', async () => {
  const dir = tmpDir();
  let app = await start({ dataDir: dir, key: '' });
  await sync(app, { sinceRev: 0, changes: [{ col: 'products', rec: rec('p-cement', 5, { sellRate: 525 }) }] });
  const dbId = app.getDb().dbId;
  await stop(app);
  assert.ok(fs.existsSync(path.join(dir, 'db.json')));
  assert.ok(fs.readdirSync(path.join(dir, 'backups')).some((f) => /^db-\d{4}-\d{2}-\d{2}\.json$/.test(f)));
  app = await start({ dataDir: dir, key: '' });
  try {
    const r = await sync(app, { sinceRev: 0, changes: [] });
    assert.equal(r.json.dbId, dbId);
    assert.equal(r.json.rev, 1);
    assert.equal(r.json.changes[0].rec.sellRate, 525);
  } finally { await stop(app); }
});

test('a device with a different/empty server database is told to re-upload (reset)', async () => {
  const app = await start({ dataDir: tmpDir(), key: '' });
  try {
    const r1 = await sync(app, { sinceRev: 50, changes: [] });
    assert.equal(r1.json.reset, true);
    const r2 = await sync(app, { sinceRev: 0, dbId: 'some-other-db', changes: [] });
    assert.equal(r2.json.reset, true);
    const r3 = await sync(app, { sinceRev: 0, dbId: r2.json.dbId, changes: [] });
    assert.equal(r3.json.reset, false);
  } finally { await stop(app); }
});

test('optional access key protects the API', async () => {
  const app = await start({ dataDir: tmpDir(), key: 'shop-secret' });
  try {
    const h = await (await fetch(app.base + '/api/health')).json();
    assert.equal(h.auth, true);
    assert.equal(h.authorized, false);
    assert.equal((await sync(app, { sinceRev: 0 })).status, 401);
    assert.equal((await sync(app, { sinceRev: 0 }, { 'X-OTL-Key': 'wrong' })).status, 401);
    assert.equal((await sync(app, { sinceRev: 0 }, { 'X-OTL-Key': 'shop-secret' })).status, 200);
    assert.equal((await fetch(app.base + '/api/backup')).status, 401);
  } finally { await stop(app); }
});

test('live events: every device is notified the moment data changes', async () => {
  const app = await start({ dataDir: tmpDir(), key: '' });
  try {
    const events = [];
    await signIn(app);
    const denied = await fetch(app.base + '/api/events');
    assert.equal(denied.status, 401); // live updates only for signed-in devices
    const req = http.get(app.base + '/api/events?token=' + encodeURIComponent(app.token));
    const got = new Promise((resolve) => {
      req.on('response', (res) => {
        res.setEncoding('utf8');
        res.on('data', (chunk) => {
          for (const m of chunk.split('\n\n')) {
            const line = m.split('\n').find((l) => l.startsWith('data: '));
            if (line) events.push(JSON.parse(line.slice(6)));
            if (events.length === 2) resolve();
          }
        });
      });
    });
    await new Promise((r) => setTimeout(r, 150));
    await sync(app, { sinceRev: 0, changes: [{ col: 'sales', rec: rec('s9', 10) }] });
    await got;
    assert.equal(events[0].rev, 0);
    assert.equal(events[1].rev, 1);
    req.destroy();
  } finally { await stop(app); }
});

test('backup endpoint returns every collection', async () => {
  const app = await start({ dataDir: tmpDir(), key: '' });
  try {
    await sync(app, { sinceRev: 0, changes: [{ col: 'customers', rec: rec('c1', 1, { name: 'A' }) }] });
    assert.equal((await fetch(app.base + '/api/backup')).status, 401);
    const b = await (await fetch(app.base + '/api/backup', { headers: { Authorization: 'Bearer ' + app.token } })).json();
    assert.equal(b.app, 'Our Trade Link');
    assert.equal(b.data.customers.length, 1);
    assert.ok(Array.isArray(b.data.sales));
  } finally { await stop(app); }
});
