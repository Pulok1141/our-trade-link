'use strict';
// "Forgot password" by Gmail code, the password check before everything is erased, and the mail sender
const test = require('node:test');
const assert = require('node:assert');
const net = require('node:net');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createCloud } = require('../api/_lib/cloud.js');
const { createUpstash } = require('../api/_lib/upstash.js');
const { createMemoryRedis } = require('../api/_lib/memory-redis.js');
const { createMailer } = require('../api/_lib/mail.js');
const { createApp } = require('../server.js');

const owner = { name: 'Shop Owner', identifier: 'owner@gmail.com', password: 'secret123' };

function start(opts) {
  opts = opts || {};
  const clock = { t: Date.parse('2026-12-20T10:00:00Z') }, now = () => clock.t, mails = [], notices = [];
  const mem = createMemoryRedis({ now, token: 't' });
  const mail = opts.mail !== undefined ? opts.mail : { sendCode: async (m) => { if (mails.fail) throw new Error('down'); mails.push(m); }, sendChanged: async (m) => { notices.push(m); } };
  const cloud = createCloud({ redis: createUpstash({ url: 'https://memory.test', token: 't', fetch: mem.fetch }), now, sleep: () => Promise.resolve(), mail });
  const call = async (method, route, body, token, ip) => { const r = await cloud.handle({ method, route, body: body || {}, token, meta: { ip: ip || '10.0.0.1', ua: 'test' } }); return { status: r.status, json: r.body }; };
  return { clock, mem, cloud, mails, notices, call };
}
const rec = (id, at, extra) => ({ col: 'customers', rec: Object.assign({ id, name: 'C ' + id, updatedAt: at, createdAt: at }, extra) });

test('forgot password: the code from the Gmail sets a new password, signs this device in and all others out', async () => {
  const a = start();
  const s = (await a.call('POST', 'auth/signup', owner)).json;
  await a.call('POST', 'sync', { sinceRev: 0, changes: [rec('c1', a.clock.t)] }, s.token);
  const f = await a.call('POST', 'auth/forgot', { identifier: ' Owner@Gmail.com ' });
  assert.deepEqual(f.json, { ok: true, minutes: 10, wait: 60 });
  assert.equal(a.mails.length, 1);
  assert.equal(a.mails[0].to, 'owner@gmail.com');
  assert.match(a.mails[0].code, /^\d{6}$/);
  assert.ok(!JSON.stringify(f.json).includes(a.mails[0].code), 'the code goes to the mail only');
  const bn = a.mails[0].code.replace(/\d/g, (d) => '০১২৩৪৫৬৭৮৯'[d]); // typed with Bangla digits
  const r = await a.call('POST', 'auth/recover', { identifier: 'owner@gmail.com', code: bn, password: 'brand-new-1' });
  assert.equal(r.status, 200);
  assert.equal(r.json.user.identifier, 'owner@gmail.com');
  assert.equal(r.json.shop.id, s.shop.id);
  assert.equal((await a.call('GET', 'auth/me', null, s.token)).status, 401, 'the old sign-in ended');
  assert.equal((await a.call('POST', 'auth/login', owner)).status, 401, 'the old password is gone');
  assert.equal((await a.call('POST', 'auth/login', { identifier: owner.identifier, password: 'brand-new-1' })).status, 200);
  const data = await a.call('POST', 'sync', { sinceRev: 0, changes: [] }, r.json.token);
  assert.deepEqual(data.json.changes.map((x) => x.rec.id), ['c1'], 'the shop data is untouched');
  assert.equal(a.notices.length, 1, 'the owner is told by mail');
  assert.equal((await a.call('POST', 'auth/recover', { identifier: 'owner@gmail.com', code: a.mails[0].code, password: 'again-again' })).json.error, 'err_code', 'a code works once');
});

test('forgot password: codes end after 10 minutes or 5 wrong tries, and cannot be asked for without limit', async () => {
  const a = start();
  await a.call('POST', 'auth/signup', owner);
  const ask = () => a.call('POST', 'auth/forgot', { identifier: owner.identifier });
  const use = (code, ip) => a.call('POST', 'auth/recover', { identifier: owner.identifier, code, password: 'brand-new-1' }, null, ip);
  await ask();
  const wait = await ask();
  assert.equal(wait.json.error, 'err_code_wait');
  assert.ok(wait.json.retryAfter > 0 && wait.json.retryAfter <= 60);
  a.clock.t += 11 * 60000;
  assert.equal((await use(a.mails[0].code)).json.error, 'err_code', 'too late');
  await ask();
  const good = a.mails[1].code, wrong = good === '111111' ? '222222' : '111111';
  for (let i = 0; i < 5; i++) assert.equal((await use(wrong, '10.0.1.' + i)).json.error, 'err_code');
  assert.equal((await use(good, '10.0.2.1')).json.error, 'err_code', 'after 5 wrong tries even the right code is refused');
  assert.equal((await a.call('POST', 'auth/login', owner)).status, 200, 'the old password still works');
  let sent = 2, last;
  for (let i = 0; i < 12; i++) { a.clock.t += 61000; last = await ask(); if (last.status === 200) sent++; }
  assert.equal(sent, 8);
  assert.equal(last.json.error, 'err_rate_limited');
});

test('forgot password: nothing is given away and wrong use is refused', async () => {
  const a = start();
  await a.call('POST', 'auth/signup', owner);
  const known = await a.call('POST', 'auth/forgot', { identifier: owner.identifier }), unknown = await a.call('POST', 'auth/forgot', { identifier: 'nobody@gmail.com' });
  assert.deepEqual(known, unknown, 'the same answer for an unknown Gmail');
  assert.equal(a.mails.length, 1, 'but no mail to strangers');
  assert.equal((await a.call('POST', 'auth/recover', { identifier: 'nobody@gmail.com', code: '123456', password: 'brand-new-1' })).json.error, 'err_code');
  assert.equal((await a.call('POST', 'auth/forgot', { identifier: 'not an address' })).json.error, 'err_forgot_gmail');
  assert.equal((await a.call('POST', 'auth/recover', { identifier: owner.identifier, code: a.mails[0].code, password: '123' })).json.error, 'err_password_short');
  const stored = JSON.stringify(a.mem.keys().filter((k) => /code/.test(k)));
  assert.ok(!stored.includes(a.mails[0].code), 'the code itself is not stored');
  const other = await a.call('POST', 'auth/signup', { name: 'Other Shop', identifier: 'other@gmail.com', password: 'other-pass' });
  assert.equal((await a.call('POST', 'auth/recover', { identifier: 'other@gmail.com', code: a.mails[0].code, password: 'brand-new-1' })).json.error, 'err_code', 'a code opens only its own account');
  assert.equal((await a.call('GET', 'auth/me', null, other.json.token)).status, 200);
  a.clock.t += 61000; a.mails.fail = true;
  assert.equal((await a.call('POST', 'auth/forgot', { identifier: owner.identifier })).json.error, 'err_mail_failed');
  a.mails.fail = false;
  assert.equal((await a.call('POST', 'auth/forgot', { identifier: owner.identifier })).status, 200, 'after a failed mail it can be tried at once');
  const off = start({ mail: null });
  assert.equal((await off.call('POST', 'auth/forgot', { identifier: owner.identifier })).json.error, 'err_mail_off');
});

test('forgot password: every kind of account gets its code by Gmail, also one with a mobile number', async () => {
  const a = start(), PHONE = '01712345678';
  // new shop with a mobile number and a Gmail for codes
  const s = (await a.call('POST', 'auth/signup', { name: 'Mobile Owner', identifier: '+880 1712-345678', password: 'secret123', recovery: ' Mobile.Owner@Gmail.com ' })).json;
  assert.equal(s.user.identifier, PHONE);
  assert.equal(s.user.recovery, 'mobile.owner@gmail.com');
  const f = await a.call('POST', 'auth/forgot', { identifier: PHONE });
  assert.equal(a.mails[0].to, 'mobile.owner@gmail.com');
  assert.equal(a.mails[0].account, '•••••••5678', 'the mail says which account, without the whole number');
  assert.deepEqual(f, await a.call('POST', 'auth/forgot', { identifier: '01812345678' }), 'an unknown number gets the same answer');
  assert.ok(!JSON.stringify(f.json).includes('gmail'), 'the Gmail is not given away');
  const r = await a.call('POST', 'auth/recover', { identifier: PHONE, code: a.mails[0].code, password: 'brand-new-1' });
  assert.equal(r.status, 200);
  assert.equal(r.json.shop.id, s.shop.id);
  assert.equal(a.notices[0].to, 'mobile.owner@gmail.com');
  assert.equal((await a.call('GET', 'auth/me', null, s.token)).status, 401, 'other devices are signed out');
  const boss = r.json.token;

  // staff: one with a Gmail, one with a mobile number and no Gmail yet
  await a.call('POST', 'accounts/add', { name: 'Gmail Staff', identifier: 'staff@gmail.com', password: 'staff-pass' }, boss);
  await a.call('POST', 'accounts/add', { name: 'Mobile Staff', identifier: '01912345678', password: 'staff-pass' }, boss);
  await a.call('POST', 'auth/forgot', { identifier: 'staff@gmail.com' });
  assert.equal(a.mails[1].to, 'staff@gmail.com');
  assert.deepEqual((await a.call('POST', 'auth/forgot', { identifier: '01912345678' })).json, { ok: true, minutes: 10, wait: 60 });
  assert.equal(a.mails.length, 2, 'no Gmail, no mail');
  const m = (await a.call('POST', 'auth/login', { identifier: '01912345678', password: 'staff-pass' })).json;
  assert.equal(m.user.hasGmail, false);
  const set = (body, token) => a.call('POST', 'auth/recovery', body, token);
  assert.equal((await set({ gmail: 'mobile.staff@gmail.com', password: 'wrong-pass' }, m.token)).json.error, 'err_current_password', 'only with the password');
  assert.equal((await set({ gmail: '01912345678', password: 'staff-pass' }, m.token)).json.error, 'err_recovery_gmail');
  assert.equal((await set({ gmail: 'mobile.staff@gmail.com', password: 'staff-pass' })).status, 401, 'only when signed in');
  assert.equal((await set({ gmail: 'mobile.staff@gmail.com', password: 'staff-pass' }, m.token)).json.user.recovery, 'mobile.staff@gmail.com');
  assert.equal((await a.call('GET', 'auth/me', null, m.token)).json.user.recovery, 'mobile.staff@gmail.com');

  // others in the shop see that there is a Gmail, not which one
  const seen = (await a.call('GET', 'accounts', null, boss)).json.users;
  assert.deepEqual(seen.map((u) => [u.name, u.hasGmail, u.recovery]), [['Mobile Owner', true, 'mobile.owner@gmail.com'], ['Gmail Staff', true, undefined], ['Mobile Staff', true, undefined]]);

  // a new Gmail makes a code sent to the earlier one useless
  a.clock.t += 61000;
  await a.call('POST', 'auth/forgot', { identifier: '01912345678' });
  assert.equal(a.mails[2].to, 'mobile.staff@gmail.com');
  await set({ gmail: 'new.staff@gmail.com', password: 'staff-pass' }, m.token);
  assert.equal((await a.call('POST', 'auth/recover', { identifier: '01912345678', code: a.mails[2].code, password: 'brand-new-2' })).json.error, 'err_code');
  // a Gmail account already gets its codes itself
  const g = (await a.call('POST', 'auth/login', { identifier: 'staff@gmail.com', password: 'staff-pass' })).json;
  assert.equal((await set({ gmail: 'x@gmail.com', password: 'staff-pass' }, g.token)).json.error, 'err_recovery_gmail');
});

test('forgot password: one Gmail is not flooded through many mobile accounts, and accounts made before still work', async () => {
  const a = start();
  for (let i = 0; i < 10; i++) {
    await a.call('POST', 'auth/signup', { name: 'Shop ' + i, identifier: '0171234560' + i, password: 'secret123', recovery: 'same@gmail.com' }, null, '10.1.0.' + i);
    assert.equal((await a.call('POST', 'auth/forgot', { identifier: '0171234560' + i }, null, '10.1.0.' + i)).status, 200);
  }
  assert.equal(a.mails.length, 8);
  const old = await a.call('POST', 'auth/signup', { name: 'Old App', identifier: '01812345678', password: 'secret123' }, null, '10.2.0.1');
  assert.equal(old.status, 200, 'an app version from before, without the new box, can still sign up');
  assert.equal(old.json.user.hasGmail, false);
  assert.equal((await a.call('POST', 'auth/signup', { name: 'Bad Gmail', identifier: '01812345679', password: 'secret123', recovery: 'nonsense' }, null, '10.2.0.2')).json.error, 'err_recovery_gmail');
  const refused = start({ mail: { sendCode: async () => { throw Object.assign(new Error('mail step 2 answered 535'), { signIn: true }); }, sendChanged: async () => {} } });
  await refused.call('POST', 'auth/signup', owner);
  assert.equal((await refused.call('POST', 'auth/forgot', { identifier: owner.identifier })).json.error, 'err_mail_login', 'a wrong app password is told apart from a short failure');
});

test('erasing everything: only the owner, only with the account password, and a copy is kept first', async () => {
  const a = start();
  const s = (await a.call('POST', 'auth/signup', owner)).json;
  await a.call('POST', 'accounts/add', { name: 'Staff One', identifier: 'staff@gmail.com', password: 'staff-pass' }, s.token);
  const staff = (await a.call('POST', 'auth/login', { identifier: 'staff@gmail.com', password: 'staff-pass' })).json;
  const many = []; for (let i = 0; i < 60; i++) many.push(rec('c' + i, a.clock.t));
  await a.call('POST', 'sync', { sinceRev: 0, changes: many }, s.token);
  assert.equal((await a.call('POST', 'auth/verify', { password: 'wrong' }, s.token)).json.error, 'err_wrong_password');
  assert.equal((await a.call('POST', 'auth/verify', {}, s.token)).json.error, 'err_wrong_password');
  assert.equal((await a.call('POST', 'auth/verify', { password: 'staff-pass' }, staff.token)).json.error, 'err_owner_only');
  assert.equal((await a.call('POST', 'auth/verify', { password: 'secret123' })).status, 401);
  assert.equal((await a.call('GET', 'backups', null, s.token)).json.safety.length, 0);
  assert.equal((await a.call('POST', 'auth/verify', { password: 'secret123' }, s.token)).json.verified, true);
  a.clock.t += 1000;
  for (let k = 0; k < 60; k += 30) await a.call('POST', 'sync', { sinceRev: 0, changes: many.slice(k, k + 30).map((x) => rec(x.rec.id, a.clock.t, { deleted: true })) }, s.token);
  const list = (await a.call('GET', 'backups', null, s.token)).json.safety;
  assert.equal(list.length, 1, 'one copy, also when the erase arrives in several uploads');
  const copy = (await a.call('GET', 'backups/' + list[0].name, null, s.token)).json;
  assert.equal(copy.data.customers.length, 60, 'everything is in it');
  assert.equal((await a.call('GET', 'backups/' + list[0].name, null, staff.token)).status, 403);
  let last; for (let i = 0; i < 12; i++) last = await a.call('POST', 'auth/verify', { password: 'guess' + i }, s.token);
  assert.equal(last.json.error, 'err_rate_limited', 'guessing is stopped');
});

test('nobody can delete many entries without the account password: the server itself puts them back', async () => {
  const a = start();
  const s = (await a.call('POST', 'auth/signup', owner)).json;
  const many = []; for (let i = 0; i < 40; i++) many.push(rec('c' + i, a.clock.t));
  await a.call('POST', 'sync', { sinceRev: 0, changes: many }, s.token);
  a.clock.t += 5000;
  await a.call('POST', 'sync', { sinceRev: 0, changes: many.slice(0, 5).map((x) => rec(x.rec.id, a.clock.t, { deleted: true })) }, s.token);
  assert.equal((await a.call('GET', 'backups', null, s.token)).json.safety.length, 0, 'normal deleting makes no copy');
  const alive = async () => (await a.call('GET', 'backup', null, s.token)).json.data.customers.length;
  const wipe = (token) => a.call('POST', 'sync', { sinceRev: 0, changes: many.slice(5).map((x) => rec(x.rec.id, a.clock.t, { deleted: true })) }, token);
  const w = (await wipe(s.token)).json;
  assert.equal(w.refused.length, 35);
  assert.equal(w.accepted, 0);
  assert.equal(await alive(), 35, 'nothing was deleted');
  const back = w.changes.find((x) => x.rec.id === 'c20').rec;
  assert.ok(!back.deleted && back.name === 'C c20' && back.updatedAt > a.clock.t, 'the device gets them back, unchanged and newer than its delete');
  a.clock.t += 1000;
  // in small portions it does not work either
  let gone = 0;
  for (let k = 5; k < 40; k += 7) gone += (await a.call('POST', 'sync', { sinceRev: 0, changes: many.slice(k, k + 7).map((x) => rec(x.rec.id, a.clock.t, { deleted: true })) }, s.token)).json.accepted;
  assert.equal(gone, 21, '5 + 21 in this hour, the next 7 would pass 30');
  // a staff account cannot, and the owner's password check on one device does not open it for another sign-in
  await a.call('POST', 'accounts/add', { name: 'Staff One', identifier: 'staff@gmail.com', password: 'staff-pass' }, s.token);
  const more = []; for (let i = 0; i < 50; i++) more.push(rec('m' + i, a.clock.t));
  await a.call('POST', 'sync', { sinceRev: 0, changes: more }, s.token);
  a.clock.t += 1000;
  const wipeMore = async (token) => (await a.call('POST', 'sync', { sinceRev: 0, changes: more.map((x) => rec(x.rec.id, a.clock.t, { deleted: true })) }, token)).json;
  const staff = (await a.call('POST', 'auth/login', { identifier: 'staff@gmail.com', password: 'staff-pass' })).json.token;
  await a.call('POST', 'auth/verify', { password: 'secret123' }, s.token);
  assert.equal((await wipeMore(staff)).refused.length, 50);
  a.clock.t += 1000;
  const done = await wipeMore(s.token);
  assert.equal(done.refused.length, 0);
  assert.equal(done.accepted, 50, 'with the password it works');
  a.clock.t += 3 * 3600 * 1000; // the password check does not count for ever
  await a.call('POST', 'sync', { sinceRev: 0, changes: more.map((x) => rec(x.rec.id, a.clock.t)) }, s.token);
  a.clock.t += 1000;
  assert.equal((await wipeMore(s.token)).refused.length, 50);
});

test('shop computer: the password is checked by its server and a copy is written first', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'otl-verify-')), app = createApp({ dataDir: dir, quiet: true });
  await new Promise((r) => app.server.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + app.server.address().port + '/api/';
  const post = async (p, body, token) => { const r = await fetch(base + p, { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, token ? { Authorization: 'Bearer ' + token } : {}), body: JSON.stringify(body) }); return { status: r.status, json: await r.json() }; };
  const copies = () => fs.readdirSync(path.join(dir, 'backups')).filter((f) => /^before-erase-/.test(f)).length;
  try {
    const s = (await post('auth/signup', owner)).json;
    assert.equal((await post('auth/verify', { password: 'wrong' }, s.token)).json.error, 'err_wrong_password');
    assert.equal(copies(), 0);
    assert.equal((await post('auth/verify', { password: 'secret123' }, s.token)).json.verified, true);
    assert.equal(copies(), 1);
    // the shop computer refuses a mass delete too, until the password was given
    const many = (extra) => { const out = []; for (let i = 0; i < 50; i++) out.push(rec('c' + i, Date.now(), extra)); return out; };
    const s2 = (await post('auth/signup', { name: 'Staff One', identifier: 'staff@gmail.com', password: 'staff-pass' })).json;
    await post('sync', { sinceRev: 0, changes: many() }, s.token);
    await new Promise((r) => setTimeout(r, 5));
    const no = (await post('sync', { sinceRev: 0, changes: many({ deleted: true }) }, s2.token)).json;
    assert.equal(no.refused.length, 50);
    assert.equal(no.changes.filter((x) => x.col === 'customers' && !x.rec.deleted).length, 50);
    await new Promise((r) => setTimeout(r, 5));
    assert.equal((await post('sync', { sinceRev: 0, changes: many({ deleted: true }) }, s.token)).json.accepted, 50, 'the owner gave the password');
    let last; for (let i = 0; i < 7; i++) last = await post('auth/verify', { password: 'guess' + i }, s.token);
    assert.equal(last.json.error, 'err_locked');
  } finally { await new Promise((r) => app.close(r)); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('mail sender: speaks to the mail server correctly and never lets anything extra into the mail', async () => {
  let got = [], refuse = '';
  const server = net.createServer((c) => {
    let data = false, buf = ''; c.setEncoding('utf8'); c.write('220 test\r\n');
    c.on('data', (d) => {
      buf += d; let i;
      while ((i = buf.indexOf(data ? '\r\n.\r\n' : '\r\n')) >= 0) {
        const line = buf.slice(0, i); buf = buf.slice(i + (data ? 5 : 2)); got.push(line);
        if (data) { data = false; c.write('250 ok\r\n'); } else if (refuse && line.startsWith(refuse)) c.write('535 no\r\n');
        else if (/^EHLO/.test(line)) { c.write('250-test\r\n250-AUTH PLAIN\r\n'); setTimeout(() => c.write('250 SIZE 100\r\n'), 5); } else if (/^AUTH/.test(line)) c.write('235 ok\r\n');
        else if (line === 'DATA') { data = true; c.write('354 go\r\n'); } else if (line === 'QUIT') { c.write('221 bye\r\n'); c.end(); } else c.write('250 ok\r\n');
      }
    });
    c.on('error', () => {});
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const connect = () => net.connect(server.address().port, '127.0.0.1');
  try {
    assert.equal(createMailer({ user: '', pass: '' }), null, 'without settings there is no sender');
    const m = createMailer({ user: 'shop@gmail.com', pass: 'abcd efgh ijkl mnop', connect });
    await m.sendCode({ to: 'owner@gmail.com', name: '<b>Pulok</b>', code: '048213', minutes: 10 });
    assert.equal(Buffer.from(got[1].slice(11), 'base64').toString(), '\0shop@gmail.com\0abcdefghijklmnop');
    assert.deepEqual(got.slice(2, 5), ['MAIL FROM:<shop@gmail.com>', 'RCPT TO:<owner@gmail.com>', 'DATA']);
    const parts = [...got[5].matchAll(/base64\r\n\r\n([\s\S]*?)\r\n--/g)].map((x) => Buffer.from(x[1], 'base64').toString('utf8'));
    assert.equal(parts.length, 2);
    for (const p of parts) assert.ok(p.includes('048213') && p.includes('পাসওয়ার্ড'), 'the code, in English and Bangla');
    assert.ok(!parts[1].includes('<b>Pulok') && parts[1].includes('&lt;b&gt;Pulok'));
    assert.match(got[5], /^From: "Our Trade Link" <shop@gmail\.com>\r\nTo: <owner@gmail\.com>\r\n/);
    await assert.rejects(m.sendCode({ to: 'a@gmail.com\r\nBcc: x@y.com', name: 'x', code: '1', minutes: 10 }), /bad address/);
    refuse = 'AUTH'; got = [];
    await assert.rejects(m.sendCode({ to: 'owner@gmail.com', name: 'x', code: '111111', minutes: 10 }), (e) => /answered 535/.test(e.message) && e.signIn === true && !/abcd/.test(e.message));
    assert.ok(!got.includes('DATA'), 'nothing is sent when the sign-in is refused');
  } finally { server.close(); }
});
