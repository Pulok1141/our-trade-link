/* Online version tests: accounts, private shops, multi-device sync, security, backups. */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const { createCloud } = require('../api/_lib/cloud.js');
const { createUpstash } = require('../api/_lib/upstash.js');
const { createMemoryRedis } = require('../api/_lib/memory-redis.js');
const { createHandler } = require('../api/_lib/http.js');

function start(opts) {
  opts = opts || {};
  const clock = { t: Date.parse('2026-12-20T10:00:00Z') };
  const now = () => clock.t;
  const mem = createMemoryRedis({ now, token: 'test-token' });
  const redis = createUpstash({ url: 'https://memory.upstash.test', token: 'test-token', fetch: mem.fetch });
  const cloud = opts.noDb ? null : createCloud({ redis, now, sleep: () => Promise.resolve() });
  const handler = createHandler({ getCloud: () => cloud, origins: ['http://pages.test'], cronSecret: opts.cronSecret });
  const server = http.createServer((req, res) => handler(req, res).catch((e) => { res.writeHead(500); res.end(String(e)); }));
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => {
    resolve({ base: 'http://127.0.0.1:' + server.address().port, server, mem, clock, cloud, close: () => new Promise((r) => server.close(r)) });
  }));
}

async function call(app, method, route, body, token, headers) {
  const h = Object.assign({ 'Content-Type': 'application/json' }, token ? { Authorization: 'Bearer ' + token } : {}, headers || {});
  const res = await fetch(app.base + '/api/' + route, { method, headers: h, body: body ? JSON.stringify(body) : undefined });
  let json = null;
  try { json = await res.json(); } catch (e) { /* empty */ }
  return { status: res.status, json, headers: res.headers };
}

const owner = { name: 'Shop Owner', identifier: 'owner@gmail.com', password: 'secret123' };
function rec(id, updatedAt, extra) { return Object.assign({ id, name: 'Customer ' + id, updatedAt, createdAt: 1 }, extra || {}); }

test('without an online database the API says "not ready", so devices keep working on their own', async () => {
  const app = await start({ noDb: true });
  try {
    const h = await call(app, 'GET', 'health');
    assert.equal(h.status, 200);
    assert.deepEqual([h.json.cloud, h.json.ready], [true, false]);
    const s = await call(app, 'POST', 'auth/signup', owner);
    assert.equal(s.status, 503);
    assert.equal(s.json.error, 'err_cloud_not_ready');
  } finally { await app.close(); }
});

test('health asks the database itself: when it does not answer, the API says so', async () => {
  const app = await start();
  try {
    let r = await call(app, 'GET', 'health');
    assert.equal(r.status, 200);
    assert.equal(r.json.ready, true);
    app.mem.setDown(true);
    r = await call(app, 'GET', 'health');
    assert.equal(r.status, 503);
    assert.equal(r.json.error, 'err_cloud_unavailable');
    app.mem.setDown(false);
    r = await call(app, 'GET', 'health');
    assert.equal(r.json.ready, true);
  } finally { await app.close(); }
});

test('create account makes a new shop with an owner; sign in works from another device', async () => {
  const app = await start();
  try {
    const h = await call(app, 'GET', 'health');
    assert.deepEqual([h.json.cloud, h.json.ready], [true, true]);
    const su = await call(app, 'POST', 'auth/signup', owner);
    assert.equal(su.status, 200, JSON.stringify(su.json));
    assert.equal(su.json.user.role, 'owner');
    assert.match(su.json.shop.id, /^s[0-9a-f]{16}$/);
    assert.ok(su.json.token.startsWith(su.json.shop.id + '.'));
    assert.equal(su.json.user.salt, undefined, 'password hash never leaves the server');
    assert.equal(su.json.user.hash, undefined);

    const again = await call(app, 'POST', 'auth/signup', Object.assign({}, owner, { identifier: 'OWNER@gmail.com ' }));
    assert.equal(again.status, 409);
    assert.equal(again.json.error, 'err_exists');

    const li = await call(app, 'POST', 'auth/login', { identifier: 'owner@gmail.com', password: 'secret123' }, null, { 'User-Agent': 'Phone' });
    assert.equal(li.status, 200);
    assert.equal(li.json.shop.id, su.json.shop.id);
    assert.notEqual(li.json.token, su.json.token, 'each device gets its own sign-in');

    const me = await call(app, 'GET', 'auth/me', null, li.json.token);
    assert.equal(me.json.user.loginCount, 2);
    assert.equal(me.json.logins[0].kind, 'login');

    // nothing secret is stored in plain text
    const all = app.mem.keys().map((k) => JSON.stringify(app.mem.dump(k) instanceof Map ? Array.from(app.mem.dump(k)) : app.mem.dump(k))).join('\n');
    assert.ok(!all.includes('secret123'), 'password not stored');
    assert.ok(!all.includes(li.json.token.split('.')[1]), 'token not stored');
  } finally { await app.close(); }
});

test('wrong passwords: same answer as an unknown account, then a pause after 5 tries', async () => {
  const app = await start();
  try {
    await call(app, 'POST', 'auth/signup', owner);
    const unknown = await call(app, 'POST', 'auth/login', { identifier: 'nobody@gmail.com', password: 'whatever1' });
    assert.equal(unknown.status, 401);
    assert.equal(unknown.json.error, 'err_login');
    for (let i = 0; i < 5; i++) {
      const bad = await call(app, 'POST', 'auth/login', { identifier: 'owner@gmail.com', password: 'wrong-pass' });
      assert.equal(bad.json.error, 'err_login');
    }
    const locked = await call(app, 'POST', 'auth/login', { identifier: 'owner@gmail.com', password: 'secret123' });
    assert.equal(locked.status, 429);
    assert.equal(locked.json.error, 'err_locked');
    assert.ok(locked.json.retryAfter > 0);
    app.clock.t += 16 * 60 * 1000;
    const ok = await call(app, 'POST', 'auth/login', { identifier: 'owner@gmail.com', password: 'secret123' });
    assert.equal(ok.status, 200);
  } finally { await app.close(); }
});

test('two devices of one account see each other\'s changes; newest change wins', async () => {
  const app = await start();
  try {
    const a = (await call(app, 'POST', 'auth/signup', owner)).json;
    const b = (await call(app, 'POST', 'auth/login', owner)).json;
    const shop = a.shop.id;

    let r1 = await call(app, 'POST', 'sync', { sinceRev: 0, dbId: shop, changes: [{ col: 'customers', rec: rec('c1', 100) }, { col: 'sales', rec: { id: 's1', total: 5200, updatedAt: 100 } }] }, a.token);
    assert.equal(r1.status, 200, JSON.stringify(r1.json));
    assert.equal(r1.json.accepted, 2);
    assert.equal(r1.json.rev, 2);
    assert.deepEqual(r1.json.changes, [], 'own changes are not sent back');

    let r2 = await call(app, 'POST', 'sync', { sinceRev: 0, dbId: shop, changes: [] }, b.token);
    assert.equal(r2.json.changes.length, 2);
    const c1 = r2.json.changes.find((x) => x.rec.id === 'c1').rec;
    assert.equal(c1.createdBy, a.user.id, 'who entered it is recorded');
    assert.equal(c1._rev, 1);

    // device B edits later, device A sends an older edit made offline
    await call(app, 'POST', 'sync', { sinceRev: 2, dbId: shop, changes: [{ col: 'customers', rec: rec('c1', 300, { name: 'New name' }) }] }, b.token);
    const old = await call(app, 'POST', 'sync', { sinceRev: 2, dbId: shop, changes: [{ col: 'customers', rec: rec('c1', 200, { name: 'Old offline name' }) }] }, a.token);
    assert.equal(old.json.rejected, 1);
    assert.equal(old.json.changes.find((x) => x.rec.id === 'c1').rec.name, 'New name', 'device gets the newer copy back');

    // nothing new: answer is cheap and empty
    const before = app.mem.commandCount();
    const idle = await call(app, 'POST', 'sync', { sinceRev: old.json.rev, dbId: shop, changes: [] }, b.token);
    assert.deepEqual(idle.json.changes, []);
    assert.equal(app.mem.commandCount() - before, 1, 'a quiet check costs one database command');
  } finally { await app.close(); }
});

test('shops are private: another shop sees nothing and cannot write into this shop', async () => {
  const app = await start();
  try {
    const a = (await call(app, 'POST', 'auth/signup', owner)).json;
    const x = (await call(app, 'POST', 'auth/signup', { name: 'Other Shop', identifier: '01711111111', password: 'other123' })).json;
    assert.notEqual(x.shop.id, a.shop.id);
    assert.equal(x.user.role, 'owner');
    await call(app, 'POST', 'sync', { sinceRev: 0, dbId: a.shop.id, changes: [{ col: 'customers', rec: rec('secret-customer', 100) }] }, a.token);

    const theirs = await call(app, 'POST', 'sync', { sinceRev: 0, dbId: x.shop.id, changes: [] }, x.token);
    assert.deepEqual(theirs.json.changes, []);
    const sneaky = await call(app, 'POST', 'sync', { sinceRev: 0, dbId: a.shop.id, changes: [{ col: 'customers', rec: rec('secret-customer', 999, { name: 'hacked' }) }] }, x.token);
    assert.equal(sneaky.status, 409, 'a device of another shop is refused');
    const list = await call(app, 'GET', 'accounts', null, x.token);
    assert.deepEqual(list.json.users.map((u) => u.identifier), ['01711111111']);

    // a made-up token for shop A does not work
    const fake = a.shop.id + '.' + 'A'.repeat(43);
    assert.equal((await call(app, 'POST', 'sync', { sinceRev: 0, changes: [] }, fake)).status, 401);
    assert.equal((await call(app, 'GET', 'accounts', null, 'garbage')).status, 401);
  } finally { await app.close(); }
});

test('owner adds staff; staff signs in anywhere; staff cannot manage accounts; turning off ends every sign-in', async () => {
  const app = await start();
  try {
    const a = (await call(app, 'POST', 'auth/signup', owner)).json;
    const added = await call(app, 'POST', 'accounts/add', { name: 'Staff One', identifier: '01812345678', password: 'staff123' }, a.token);
    assert.equal(added.status, 200, JSON.stringify(added.json));
    assert.equal(added.json.user.role, 'admin');
    const dup = await call(app, 'POST', 'accounts/add', { name: 'Again', identifier: 'owner@gmail.com', password: 'staff123' }, a.token);
    assert.equal(dup.json.error, 'err_exists');

    const s1 = (await call(app, 'POST', 'auth/login', { identifier: '+8801812345678', password: 'staff123' })).json;
    const s2 = (await call(app, 'POST', 'auth/login', { identifier: '01812345678', password: 'staff123' })).json;
    assert.equal(s1.shop.id, a.shop.id, 'staff works in the owner\'s shop');
    await call(app, 'POST', 'sync', { sinceRev: 0, dbId: a.shop.id, changes: [{ col: 'sales', rec: { id: 'sale-by-staff', total: 100, updatedAt: 50 } }] }, s1.token);
    const ownerView = await call(app, 'POST', 'sync', { sinceRev: 0, dbId: a.shop.id, changes: [] }, a.token);
    assert.equal(ownerView.json.changes[0].rec.createdBy, s1.user.id);

    const noAdd = await call(app, 'POST', 'accounts/add', { name: 'X', identifier: 'x@gmail.com', password: 'xxxxxx1' }, s1.token);
    assert.equal(noAdd.json.error, 'err_owner_only');
    assert.equal((await call(app, 'GET', 'backups', null, s1.token)).json.error, 'err_owner_only');
    const staffList = await call(app, 'GET', 'accounts', null, s1.token);
    assert.equal(staffList.json.isOwner, false);
    assert.ok(staffList.json.logins.every((l) => l.userId === s1.user.id), 'staff see only their own sign-ins');

    const off = await call(app, 'POST', 'accounts/disable', { id: s1.user.id, disabled: true }, a.token);
    assert.equal(off.json.user.disabled, true);
    assert.equal((await call(app, 'POST', 'sync', { sinceRev: 0, changes: [] }, s1.token)).status, 401);
    assert.equal((await call(app, 'POST', 'sync', { sinceRev: 0, changes: [] }, s2.token)).status, 401, 'every device of that account is signed out');
    assert.equal((await call(app, 'POST', 'auth/login', { identifier: '01812345678', password: 'staff123' })).json.error, 'err_disabled');

    await call(app, 'POST', 'accounts/disable', { id: s1.user.id, disabled: false }, a.token);
    const reset = await call(app, 'POST', 'accounts/reset', { id: s1.user.id }, a.token);
    assert.match(reset.json.tempPassword, /^[a-z2-9]{8}$/);
    assert.equal((await call(app, 'POST', 'auth/login', { identifier: '01812345678', password: 'staff123' })).status, 401);
    assert.equal((await call(app, 'POST', 'auth/login', { identifier: '01812345678', password: reset.json.tempPassword })).status, 200);
    assert.equal((await call(app, 'POST', 'accounts/disable', { id: a.user.id, disabled: true }, a.token)).json.error, 'err_self');
  } finally { await app.close(); }
});

test('changing the password signs out the other devices but keeps this one', async () => {
  const app = await start();
  try {
    const a = (await call(app, 'POST', 'auth/signup', owner)).json;
    const b = (await call(app, 'POST', 'auth/login', owner)).json;
    const bad = await call(app, 'POST', 'auth/password', { current: 'nope', next: 'newpass123' }, a.token);
    assert.equal(bad.json.error, 'err_current_password');
    const ok = await call(app, 'POST', 'auth/password', { current: 'secret123', next: 'newpass123' }, a.token);
    assert.equal(ok.status, 200);
    assert.equal((await call(app, 'GET', 'auth/me', null, a.token)).status, 200);
    assert.equal((await call(app, 'GET', 'auth/me', null, b.token)).status, 401);
    assert.equal((await call(app, 'POST', 'auth/login', { identifier: owner.identifier, password: 'newpass123' })).status, 200);
    await call(app, 'POST', 'auth/logout', {}, a.token);
    assert.equal((await call(app, 'GET', 'auth/me', null, a.token)).status, 401, 'signed out');
  } finally { await app.close(); }
});

test('sessions end after 120 days without use, and stay alive while used', async () => {
  const app = await start();
  try {
    const a = (await call(app, 'POST', 'auth/signup', owner)).json;
    app.clock.t += 100 * 86400000;
    assert.equal((await call(app, 'GET', 'auth/me', null, a.token)).status, 200);
    app.clock.t += 100 * 86400000;
    assert.equal((await call(app, 'GET', 'auth/me', null, a.token)).status, 200, 'used 100 days ago: still signed in');
    app.clock.t += 121 * 86400000;
    assert.equal((await call(app, 'GET', 'auth/me', null, a.token)).status, 401);
  } finally { await app.close(); }
});

test('large uploads and downloads go in pages, nothing is lost', async () => {
  const app = await start();
  try {
    const a = (await call(app, 'POST', 'auth/signup', owner)).json;
    const shop = a.shop.id;
    for (let batch = 0; batch < 4; batch++) {
      const changes = [];
      for (let i = 0; i < 450; i++) changes.push({ col: 'sales', rec: { id: 'sale-' + batch + '-' + i, total: i, updatedAt: 10 + i, note: 'বিক্রয় ' + i } });
      const r = await call(app, 'POST', 'sync', { sinceRev: 0, dbId: shop, changes }, a.token);
      assert.equal(r.json.accepted, 450);
    }
    const tooMany = await call(app, 'POST', 'sync', { sinceRev: 0, dbId: shop, changes: new Array(501).fill({ col: 'sales', rec: rec('z', 1) }) }, a.token);
    assert.equal(tooMany.status, 413);

    const b = (await call(app, 'POST', 'auth/login', owner)).json;
    let since = 0, got = new Map(), rounds = 0, more = true;
    while (more && rounds < 10) {
      const r = await call(app, 'POST', 'sync', { sinceRev: since, dbId: shop, changes: [] }, b.token);
      r.json.changes.forEach((x) => got.set(x.rec.id, x.rec));
      since = r.json.rev;
      more = r.json.more;
      rounds++;
    }
    assert.equal(got.size, 1800);
    assert.equal(since, 1800);
    assert.equal(got.get('sale-3-449').note, 'বিক্রয় 449', 'Bangla text arrives intact');
    assert.ok(rounds >= 3, 'came in pages: ' + rounds);
  } finally { await app.close(); }
});

test('if the online data is ever replaced by an older copy, devices are asked to send everything again', async () => {
  const app = await start();
  try {
    const a = (await call(app, 'POST', 'auth/signup', owner)).json;
    const r = await call(app, 'POST', 'sync', { sinceRev: 57, dbId: a.shop.id, changes: [] }, a.token);
    assert.equal(r.json.reset, true);
  } finally { await app.close(); }
});

test('bad input is refused safely', async () => {
  const app = await start();
  try {
    const a = (await call(app, 'POST', 'auth/signup', owner)).json;
    const r = await call(app, 'POST', 'sync', { sinceRev: 0, dbId: a.shop.id, changes: [
      { col: 'nope', rec: rec('a', 1) }, { col: 'customers', rec: { id: '../etc', updatedAt: 1 } }, { col: 'customers', rec: { id: 'ok', updatedAt: 'x' } }, null,
      { col: 'customers', rec: rec('big', 1, { blob: 'x'.repeat(250000) }) }
    ] }, a.token);
    assert.equal(r.json.invalid, 5);
    assert.equal(r.json.accepted, 0);
    const bj = await fetch(app.base + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{not json' });
    assert.equal(bj.status, 400);
    for (const body of [{ name: 'A', identifier: 'a@gmail.com', password: 'secret123' }, { name: 'Abc', identifier: 'not-an-id', password: 'secret123' }, { name: 'Abc', identifier: 'b@gmail.com', password: '123' }]) {
      const s = await call(app, 'POST', 'auth/signup', body);
      assert.equal(s.status, 400);
    }
    assert.equal((await call(app, 'GET', 'nothing-here', null, a.token)).status, 404);
  } finally { await app.close(); }
});

test('only the app\'s own websites may call the API from a browser', async () => {
  const app = await start();
  try {
    const pre = await fetch(app.base + '/api/sync', { method: 'OPTIONS', headers: { Origin: 'http://pages.test', 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'authorization,content-type' } });
    assert.equal(pre.status, 204);
    assert.equal(pre.headers.get('access-control-allow-origin'), 'http://pages.test');
    assert.match(pre.headers.get('access-control-allow-headers'), /Authorization/);
    const gh = await call(app, 'GET', 'health', null, null, { Origin: 'https://pulok1141.github.io' });
    assert.equal(gh.headers.get('access-control-allow-origin'), 'https://pulok1141.github.io');
    const evil = await call(app, 'POST', 'auth/login', owner, null, { Origin: 'https://evil.example' });
    assert.equal(evil.status, 403);
    assert.equal(evil.headers.get('access-control-allow-origin'), null);
  } finally { await app.close(); }
});

test('sign-up and sign-in floods from one network are slowed down', async () => {
  const app = await start();
  try {
    let last;
    for (let i = 0; i < 11; i++) last = await call(app, 'POST', 'auth/signup', { name: 'Shop ' + i, identifier: 'shop' + i + '@gmail.com', password: 'secret123' }, null, { 'X-Forwarded-For': '203.0.113.9' });
    assert.equal(last.status, 429);
    assert.equal(last.json.error, 'err_rate_limited');
    const other = await call(app, 'POST', 'auth/signup', { name: 'Fine', identifier: 'fine@gmail.com', password: 'secret123' }, null, { 'X-Forwarded-For': '198.51.100.7' });
    assert.equal(other.status, 200, 'another network is not affected');
  } finally { await app.close(); }
});

test('nightly online backups: kept 7 days, owner can download one and it restores in the app', async () => {
  const app = await start({ cronSecret: 'cron-secret-123' });
  try {
    const a = (await call(app, 'POST', 'auth/signup', owner)).json;
    await call(app, 'POST', 'sync', { sinceRev: 0, dbId: a.shop.id, changes: [{ col: 'customers', rec: rec('c1', 100) }, { col: 'customers', rec: rec('gone', 100, { deleted: true }) }] }, a.token);
    assert.equal((await call(app, 'GET', 'cron/backup')).status, 401, 'needs the cron secret when one is set');
    const run = await call(app, 'GET', 'cron/backup', null, 'cron-secret-123');
    assert.equal(run.json.saved, 1);
    assert.equal((await call(app, 'GET', 'cron/backup', null, 'cron-secret-123')).json.skipped, true, 'once per day');

    for (let d = 1; d <= 9; d++) {
      app.clock.t += 86400000;
      if (d === 3) await call(app, 'POST', 'sync', { sinceRev: 0, dbId: a.shop.id, changes: [{ col: 'customers', rec: rec('c2', 200 + d) }] }, (await call(app, 'POST', 'auth/login', owner)).json.token);
      await call(app, 'GET', 'cron/backup', null, 'cron-secret-123');
    }
    const list = await call(app, 'GET', 'backups', null, a.token);
    assert.equal(list.status, 200);
    assert.ok(list.json.backups.length >= 1 && list.json.backups.length <= 7, 'kept: ' + list.json.backups.length);
    const latest = list.json.backups[0];
    assert.equal(latest.records, 2);
    const snap = await call(app, 'GET', 'backups/' + latest.day, null, a.token);
    assert.equal(snap.json.app, 'Our Trade Link');
    assert.deepEqual(snap.json.data.customers.map((c) => c.id).sort(), ['c1', 'c2'], 'deleted records are left out');
    assert.match(snap.headers.get('content-disposition'), /attachment/);
    const now = await call(app, 'GET', 'backup', null, a.token);
    assert.equal(now.json.data.customers.length, 2);
  } finally { await app.close(); }
});
