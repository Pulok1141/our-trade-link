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
  const cloud = opts.noDb ? null : createCloud({ redis, now, sleep: () => Promise.resolve(), ai: opts.ai });
  const handler = createHandler({ getCloud: () => cloud, origins: ['http://pages.test'], cronSecret: opts.cronSecret, aiKey: opts.aiKey });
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
    const onRender = await call(app, 'GET', 'health', null, null, { Origin: 'https://our-trade-link.onrender.com' });
    assert.equal(onRender.headers.get('access-control-allow-origin'), 'https://our-trade-link.onrender.com');
    assert.equal((await call(app, 'POST', 'auth/login', owner, null, { Origin: 'https://other.onrender.com' })).status, 403, 'only this one Render address');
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

test('nightly online backups: 7 daily, then weekly and monthly copies, owner can download one and it restores in the app', async () => {
  const app = await start({ cronSecret: 'cron-secret-123' });
  try {
    const a = (await call(app, 'POST', 'auth/signup', owner)).json;
    await call(app, 'POST', 'sync', { sinceRev: 0, dbId: a.shop.id, changes: [{ col: 'customers', rec: rec('c1', 100) }, { col: 'customers', rec: rec('gone', 100, { deleted: true }) }] }, a.token);
    assert.equal((await call(app, 'GET', 'cron/backup')).status, 401, 'needs the cron secret when one is set');
    const run = await call(app, 'GET', 'cron/backup', null, 'cron-secret-123');
    assert.equal(run.json.saved, 1);
    assert.equal((await call(app, 'GET', 'cron/backup', null, 'cron-secret-123')).json.skipped, true, 'once per day');

    for (let d = 1; d <= 100; d++) {
      app.clock.t += 86400000;
      await call(app, 'POST', 'sync', { sinceRev: 0, dbId: a.shop.id, changes: [{ col: 'customers', rec: rec('c2', 200 + d) }] }, a.token);
      await call(app, 'GET', 'cron/backup', null, 'cron-secret-123');
    }
    const list = await call(app, 'GET', 'backups', null, a.token);
    assert.equal(list.status, 200);
    const days = list.json.backups.map((b) => b.day), age = (day) => Math.round((app.clock.t - Date.parse(day)) / 86400000);
    assert.ok(days.length >= 14 && days.length <= 27, 'kept: ' + days.length);
    assert.equal(days.filter((x) => age(x) < 7).length, 7, 'every one of the last 7 days');
    assert.ok(days.some((x) => age(x) > 80), 'an old monthly copy is still there: ' + days);
    assert.deepEqual(days, days.slice().sort().reverse(), 'newest first');
    const latest = list.json.backups[0];
    assert.equal(latest.records, 2);
    const snap = await call(app, 'GET', 'backups/' + latest.day, null, a.token);
    assert.equal(snap.json.app, 'Our Trade Link');
    assert.deepEqual(snap.json.data.customers.map((c) => c.id).sort(), ['c1', 'c2'], 'deleted records are left out');
    assert.match(snap.headers.get('content-disposition'), /attachment/);
    const oldest = await call(app, 'GET', 'backups/' + days[days.length - 1], null, a.token);
    assert.equal(oldest.json.data.customers.length, 2, 'the oldest copy still opens');
    const now = await call(app, 'GET', 'backup', null, a.token);
    assert.equal(now.json.data.customers.length, 2);
    app.clock.t += 86400000;
    const quiet = await call(app, 'GET', 'cron/backup', null, 'cron-secret-123');
    assert.deepEqual([quiet.json.saved, quiet.json.kept], [0, 1], 'nothing changed: the last copy is kept, the same data is not stored twice');
  } finally { await app.close(); }
});

test('change history: who changed what, only inside the own shop, staff see only their own', async () => {
  const app = await start();
  try {
    const a = (await call(app, 'POST', 'auth/signup', owner)).json, b = (await call(app, 'POST', 'auth/signup', { name: 'Other', identifier: 'other@gmail.com', password: 'secret123' })).json;
    const put = (u, r) => call(app, 'POST', 'sync', { sinceRev: 0, dbId: u.shop.id, changes: [{ col: 'customers', rec: r }] }, u.token);
    await put(a, rec('c1', 100, { phone: '01711111111' }));
    assert.equal((await call(app, 'GET', 'history', null, a.token)).json.history.length, 0, 'a new record is not a change');
    await put(a, rec('c1', 200, { phone: '01822222222' }));
    await put(a, rec('c1', 300, { phone: '01822222222', deleted: true }));
    const h = (await call(app, 'GET', 'history', null, a.token)).json.history;
    assert.deepEqual(h.map((x) => x.act), ['deleted', 'edited'], 'newest first');
    assert.deepEqual(h[1].ch, [['phone', '01711111111', '01822222222']]);
    assert.equal(h[1].by, a.user.id);
    assert.equal((await call(app, 'GET', 'history', null, b.token)).json.history.length, 0, 'another shop sees nothing of it');
    assert.equal((await call(app, 'GET', 'history')).status, 401);
    const st = (await call(app, 'GET', 'storage', null, a.token)).json;
    assert.equal(st.limit, 256 * 1024 * 1024);
    assert.ok(st.records === 1 && st.used > 0 && st.roomFor > 50000, JSON.stringify(st));
  } finally { await app.close(); }
});

test('AI helpers: off until the owner turns them on, several models, next one takes over, limits', async () => {
  const fake = require('../tools/fake-ai.js');
  fake.reset();
  const { createAi } = require('../api/_lib/ai.js');
  const app = await start({ ai: createAi({ fetch: fake.fetch }), aiKey: 'pretend' });
  try {
    const a = (await call(app, 'POST', 'auth/signup', owner)).json;
    const ask = (q) => call(app, 'POST', 'ai/ask', { question: q, facts: { today: { sales: 100 } }, lang: 'en' }, a.token);
    assert.equal((await call(app, 'POST', 'ai/ask', { question: 'x' })).status, 401, 'needs an account');
    let r = await ask('How are sales?');
    assert.deepEqual([r.status, r.json.error, fake.calls.length], [403, 'err_ai_off', 0], 'nothing is sent before the owner agrees');
    r = await call(app, 'POST', 'ai/switch', { on: true }, a.token);
    assert.deepEqual([r.json.ready, r.json.on], [true, true]);
    r = await ask('How are sales?');
    assert.equal(r.status, 200);
    assert.match(r.json.model, /^anthropic\//);
    assert.equal(fake.calls[0].req.providerOptions.gateway.disallowPromptTraining, true);
    fake.setRefuse({ [r.json.model]: 403 });
    r = await ask('And now?');
    assert.equal(r.status, 200);
    assert.match(r.json.model, /^google\//, 'the next model answers');
    r = await call(app, 'POST', 'ai/bill', { image: 'data:image/jpeg;base64,AAAA', products: [{ id: 'p1', name: 'Cement' }, { id: 'p2', name: 'Bricks' }], suppliers: ['Rahman'] }, a.token);
    assert.equal(r.status, 200);
    assert.deepEqual(r.json.items.map((x) => x.sure), [true, false], 'a line the two models read differently is marked');
    assert.equal(new Set(r.json.readers.map((m) => m.split('/')[0])).size, 2, 'two different companies read it');
    assert.equal((await call(app, 'POST', 'ai/bill', { image: 'https://example.com/a.jpg' }, a.token)).json.error, 'err_ai_photo');
    fake.setRefuse({ '*': 403 });
    assert.equal((await ask('Anyone?')).json.error, 'err_ai_credit');
    fake.setRefuse({});
    let last;
    for (let i = 0; i < 9; i++) last = await ask('Again ' + i);
    assert.deepEqual([last.status, last.json.error], [429, 'err_ai_limit']);
    assert.ok(!JSON.stringify(fake.calls.map((c) => c.req)).includes('owner@gmail.com'), 'the account name is never sent to an AI');
  } finally { fake.reset(); await app.close(); }
});

test('the free online AI: its own service and limits, a new yes is asked, and the paid one stays shut', async () => {
  const fake = require('../tools/fake-ai.js');
  fake.reset();
  const { createAi, GROQ, fit } = require('../api/_lib/ai.js');
  const app = await start({ ai: createAi({ provider: 'groq', fetch: fake.fetch }), aiKey: 'pretend' });
  try {
    const a = (await call(app, 'POST', 'auth/signup', owner)).json;
    // a shop that said yes to another company before
    const key = 'otl:s:' + a.token.split('.')[0] + ':info';
    app.mem.exec(['SET', key, JSON.stringify(Object.assign(JSON.parse(app.mem.dump(key)), { ai: { on: true } }))]);
    let r = await call(app, 'GET', 'ai/status', null, a.token);
    assert.deepEqual([r.json.ready, r.json.on, r.json.provider], [true, false, 'groq']);
    r = await call(app, 'POST', 'ai/switch', { on: true }, a.token);
    assert.equal(r.json.on, true);
    r = await call(app, 'POST', 'ai/advice', { facts: { today: 1 }, lang: 'en' }, a.token);
    assert.equal(r.status, 200);
    assert.equal(r.json.model, 'openai/gpt-oss-120b');
    assert.ok(fake.calls.every((c) => c.url === GROQ), 'only the free service is asked');
    assert.equal(fake.calls[0].req.response_format.json_schema.strict, true);
    fake.setRefuse({ 'openai/gpt-oss-120b': 429 });
    r = await call(app, 'POST', 'ai/ask', { question: 'How are sales?', facts: {}, lang: 'en' }, a.token);
    assert.equal(r.json.model, 'openai/gpt-oss-20b', 'the next model answers');
    fake.setRefuse({});
    r = await call(app, 'POST', 'ai/bill', { image: 'data:image/jpeg;base64,AAAA', products: [{ id: 'p1', name: 'Cement' }], suppliers: [] }, a.token);
    assert.deepEqual([r.status, r.json.readers, r.json.items[0].sure], [200, ['qwen/qwen3.8-27b'], false], 'one reader: every line is to be checked');
    const big = { a: 1, customers_owing: Array.from({ length: 40 }, (_, i) => ({ name: 'Customer number ' + i, due: 1000 + i })), products: Array.from({ length: 200 }, (_, i) => ({ name: 'Product ' + i, status: 'enough', stock: i })) };
    assert.ok(JSON.stringify(fit(big, 3000)).length <= 3000 && big.products.length === 200);
  } finally { fake.reset(); await app.close(); }
  // no key: even with Vercel's own token nothing is asked, so nothing can be charged
  const none = await start({ ai: createAi({ provider: 'groq', fetch: fake.fetch }) });
  try {
    const b = (await call(none, 'POST', 'auth/signup', owner)).json;
    const res = await fetch(none.base + '/api/ai/status', { headers: { Authorization: 'Bearer ' + b.token, 'x-vercel-oidc-token': 'vercel' } });
    assert.equal((await res.json()).ready, false);
    assert.equal(fake.calls.length, 0);
  } finally { await none.close(); }
});
