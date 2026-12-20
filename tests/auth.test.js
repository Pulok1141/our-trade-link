/* Admin accounts: sign up with Gmail or mobile, sign in, sign out, owner controls, data protection. */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createApp } = require('../server.js');

function tmpDir() { return fs.mkdtempSync(path.join(os.tmpdir(), 'otl-auth-')); }
function start(dir) {
  const app = createApp({ quiet: true, dataDir: dir || tmpDir(), key: '' });
  return new Promise((resolve) => app.server.listen(0, '127.0.0.1', () => { app.base = `http://127.0.0.1:${app.server.address().port}`; resolve(app); }));
}
function stop(app) { return new Promise((r) => app.close(r)); }
async function call(app, method, url, body, token) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = 'Bearer ' + token;
  const res = await fetch(app.base + url, { method, headers, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, json: await res.json() };
}
const rec = (id, updatedAt, extra) => Object.assign({ id, updatedAt, createdAt: 1 }, extra || {});

test('first sign-up becomes the owner; later sign-ups need the owner\'s code', async () => {
  const app = await start();
  try {
    let st = await call(app, 'GET', '/api/auth/status');
    assert.deepEqual([st.json.hasAccounts, st.json.needCode], [false, false]);

    const owner = await call(app, 'POST', '/api/auth/signup', { name: 'Mahmud', identifier: 'Owner.Shop@Gmail.com', password: 'secret123' });
    assert.equal(owner.status, 200);
    assert.equal(owner.json.user.role, 'owner');
    assert.equal(owner.json.user.identifier, 'owner.shop@gmail.com');
    assert.equal(owner.json.user.idType, 'email');
    assert.ok(owner.json.token.length > 30);
    assert.ok(owner.json.user.createdAt > 0);

    st = await call(app, 'GET', '/api/auth/status');
    assert.equal(st.json.needCode, true);

    const noCode = await call(app, 'POST', '/api/auth/signup', { name: 'Rafi', identifier: '01712345678', password: 'secret123' });
    assert.equal(noCode.status, 403);
    assert.equal(noCode.json.error, 'err_signup_code');

    const list = await call(app, 'GET', '/api/accounts', null, owner.json.token);
    const code = list.json.signupCode;
    assert.match(code, /^[A-Z0-9]{4}-[A-Z0-9]{4}$/);
    const admin = await call(app, 'POST', '/api/auth/signup', { name: 'Rafi', identifier: '+880 1712-345678', password: 'secret123', code: code.toLowerCase() });
    assert.equal(admin.status, 200);
    assert.equal(admin.json.user.role, 'admin');
    assert.equal(admin.json.user.identifier, '01712345678');
    assert.equal(admin.json.user.idType, 'phone');

    const dup = await call(app, 'POST', '/api/auth/signup', { name: 'Xy', identifier: '01712345678', password: 'secret123', code });
    assert.equal(dup.status, 409);

    // an admin never sees the sign-up code
    const adminList = await call(app, 'GET', '/api/accounts', null, admin.json.token);
    assert.equal(adminList.json.signupCode, null);
    assert.equal(adminList.json.users.length, 2);
  } finally { await stop(app); }
});

test('bad input is refused with a clear reason', async () => {
  const app = await start();
  try {
    const bad = async (body) => (await call(app, 'POST', '/api/auth/signup', body)).json.error;
    assert.equal(await bad({ name: 'A B', identifier: 'not-an-email', password: 'secret123' }), 'err_identifier');
    assert.equal(await bad({ name: 'A B', identifier: '01212345678', password: 'secret123' }), 'err_identifier');
    assert.equal(await bad({ name: 'A', identifier: 'a@gmail.com', password: 'secret123' }), 'err_name');
    assert.equal(await bad({ name: 'A B', identifier: 'a@gmail.com', password: '123' }), 'err_password_short');
  } finally { await stop(app); }
});

test('sign in with Gmail or mobile (any format), wrong password, short lock after repeated tries', async () => {
  const app = await start();
  try {
    await call(app, 'POST', '/api/auth/signup', { name: 'Owner', identifier: '01642351582', password: 'pass1234' });
    for (const id of ['01642351582', '+8801642351582', '০১৬৪২৩৫১৫৮২', '01642-351582']) {
      const r = await call(app, 'POST', '/api/auth/login', { identifier: id, password: 'pass1234' });
      assert.equal(r.status, 200, id);
    }
    const wrong = await call(app, 'POST', '/api/auth/login', { identifier: '01642351582', password: 'nope' });
    assert.equal(wrong.status, 401);
    assert.equal(wrong.json.error, 'err_login');
    const unknown = await call(app, 'POST', '/api/auth/login', { identifier: '01999999999', password: 'pass1234' });
    assert.equal(unknown.json.error, 'err_login'); // same answer: no hint whether the account exists
    for (let i = 0; i < 4; i++) await call(app, 'POST', '/api/auth/login', { identifier: '01642351582', password: 'nope' });
    const locked = await call(app, 'POST', '/api/auth/login', { identifier: '01642351582', password: 'pass1234' });
    assert.equal(locked.status, 429);
    assert.ok(locked.json.retryAfter > 0);
  } finally { await stop(app); }
});

test('shop data is only available to signed-in accounts; sign out ends the session', async () => {
  const app = await start();
  try {
    assert.equal((await call(app, 'POST', '/api/sync', { sinceRev: 0 })).status, 401);
    assert.equal((await call(app, 'POST', '/api/sync', { sinceRev: 0 }, 'made-up-token')).status, 401);
    assert.equal((await call(app, 'GET', '/api/backup')).status, 401);
    const s = await call(app, 'POST', '/api/auth/signup', { name: 'Owner', identifier: 'o@gmail.com', password: 'pass1234' });
    const t = s.json.token;
    const ok = await call(app, 'POST', '/api/sync', { sinceRev: 0, changes: [] }, t);
    assert.equal(ok.status, 200);
    const out = await call(app, 'POST', '/api/auth/logout', {}, t);
    assert.equal(out.status, 200);
    assert.equal((await call(app, 'POST', '/api/sync', { sinceRev: 0 }, t)).status, 401);
  } finally { await stop(app); }
});

test('every entry remembers which account created, edited and deleted it', async () => {
  const app = await start();
  try {
    const o = (await call(app, 'POST', '/api/auth/signup', { name: 'Owner', identifier: 'o@gmail.com', password: 'pass1234' })).json;
    const code = (await call(app, 'GET', '/api/accounts', null, o.token)).json.signupCode;
    const a = (await call(app, 'POST', '/api/auth/signup', { name: 'Admin', identifier: '01812345678', password: 'pass1234', code })).json;
    await call(app, 'POST', '/api/sync', { sinceRev: 0, changes: [{ col: 'sales', rec: rec('s1', 10, { no: 'INV-000001' }) }] }, o.token);
    await call(app, 'POST', '/api/sync', { sinceRev: 0, changes: [{ col: 'sales', rec: rec('s1', 20, { no: 'INV-000001', paid: 5 }) }] }, a.token);
    await call(app, 'POST', '/api/sync', { sinceRev: 0, changes: [{ col: 'sales', rec: rec('s1', 30, { no: 'INV-000001', deleted: true }) }] }, a.token);
    // a device that already stamped the entry (e.g. made offline) keeps its own stamp
    await call(app, 'POST', '/api/sync', { sinceRev: 0, changes: [{ col: 'payments', rec: rec('p1', 5, { createdBy: o.user.id, updatedBy: o.user.id }) }] }, a.token);
    const db = app.getDb().collections;
    assert.equal(db.sales.s1.createdBy, o.user.id);
    assert.equal(db.sales.s1.updatedBy, a.user.id);
    assert.equal(db.sales.s1.deletedBy, a.user.id);
    assert.equal(db.payments.p1.createdBy, o.user.id);
  } finally { await stop(app); }
});

test('accounts and sessions survive a restart; passwords and tokens are never stored in plain text', async () => {
  const dir = tmpDir();
  let app = await start(dir);
  const s = (await call(app, 'POST', '/api/auth/signup', { name: 'Owner', identifier: 'o@gmail.com', password: 'MyShopPass99' })).json;
  await stop(app);
  const raw = fs.readFileSync(path.join(dir, 'accounts.json'), 'utf8');
  assert.ok(!raw.includes('MyShopPass99'));
  assert.ok(!raw.includes(s.token));
  app = await start(dir);
  try {
    assert.equal((await call(app, 'GET', '/api/auth/me', null, s.token)).status, 200); // still signed in
    const me = (await call(app, 'GET', '/api/auth/me', null, s.token)).json;
    assert.equal(me.user.name, 'Owner');
    assert.ok(me.logins.some((l) => l.kind === 'signup' && l.ok));
    assert.equal(me.user.hash, undefined);
    assert.equal(me.user.salt, undefined);
    assert.equal((await call(app, 'POST', '/api/auth/login', { identifier: 'o@gmail.com', password: 'MyShopPass99' })).status, 200);
  } finally { await stop(app); }
});

test('owner controls: disable an account, reset its password; change own password', async () => {
  const app = await start();
  try {
    const o = (await call(app, 'POST', '/api/auth/signup', { name: 'Owner', identifier: 'o@gmail.com', password: 'pass1234' })).json;
    const code = (await call(app, 'GET', '/api/accounts', null, o.token)).json.signupCode;
    const a = (await call(app, 'POST', '/api/auth/signup', { name: 'Admin', identifier: 'a@gmail.com', password: 'pass1234', code })).json;

    // admins cannot use owner controls
    assert.equal((await call(app, 'POST', '/api/accounts/code', {}, a.token)).status, 403);
    assert.equal((await call(app, 'POST', '/api/accounts/disable', { id: o.user.id, disabled: true }, a.token)).status, 403);
    // owner cannot lock themself out
    assert.equal((await call(app, 'POST', '/api/accounts/disable', { id: o.user.id, disabled: true }, o.token)).status, 400);

    await call(app, 'POST', '/api/accounts/disable', { id: a.user.id, disabled: true }, o.token);
    assert.equal((await call(app, 'GET', '/api/auth/me', null, a.token)).status, 401);
    assert.equal((await call(app, 'POST', '/api/auth/login', { identifier: 'a@gmail.com', password: 'pass1234' })).json.error, 'err_disabled');
    await call(app, 'POST', '/api/accounts/disable', { id: a.user.id, disabled: false }, o.token);

    const reset = (await call(app, 'POST', '/api/accounts/reset', { id: a.user.id }, o.token)).json;
    assert.equal(reset.tempPassword.length, 8);
    assert.equal((await call(app, 'POST', '/api/auth/login', { identifier: 'a@gmail.com', password: 'pass1234' })).status, 401);
    assert.equal((await call(app, 'POST', '/api/auth/login', { identifier: 'a@gmail.com', password: reset.tempPassword })).status, 200);

    const newCode = (await call(app, 'POST', '/api/accounts/code', {}, o.token)).json.signupCode;
    assert.notEqual(newCode, code);
    assert.equal((await call(app, 'POST', '/api/auth/signup', { name: 'Late', identifier: 'l@gmail.com', password: 'pass1234', code })).status, 403);

    const second = (await call(app, 'POST', '/api/auth/login', { identifier: 'o@gmail.com', password: 'pass1234' })).json.token;
    assert.equal((await call(app, 'POST', '/api/auth/password', { current: 'wrong', next: 'newpass99' }, o.token)).json.error, 'err_current_password');
    assert.equal((await call(app, 'POST', '/api/auth/password', { current: 'pass1234', next: 'newpass99' }, o.token)).status, 200);
    assert.equal((await call(app, 'GET', '/api/auth/me', null, o.token)).status, 200);  // this device stays signed in
    assert.equal((await call(app, 'GET', '/api/auth/me', null, second)).status, 401);   // other devices must sign in again
    assert.equal((await call(app, 'POST', '/api/auth/login', { identifier: 'o@gmail.com', password: 'newpass99' })).status, 200);

    const list = (await call(app, 'GET', '/api/accounts', null, o.token)).json;
    assert.ok(list.logins.some((l) => l.reason === 'disabled'));
    assert.ok(list.users.every((u) => u.hash === undefined && u.salt === undefined));
  } finally { await stop(app); }
});

test('command-line password rescue for the owner', async () => {
  const dir = tmpDir();
  let app = await start(dir);
  await call(app, 'POST', '/api/auth/signup', { name: 'Owner', identifier: '01712345678', password: 'forgotten' });
  await stop(app);
  const { createAccounts } = require('../lib/accounts.js');
  const r = createAccounts({ dataDir: dir }).adminReset('০১৭১২৩৪৫৬৭৮');
  assert.ok(r && r.tempPassword);
  app = await start(dir);
  try {
    assert.equal((await call(app, 'POST', '/api/auth/login', { identifier: '01712345678', password: r.tempPassword })).status, 200);
  } finally { await stop(app); }
});
