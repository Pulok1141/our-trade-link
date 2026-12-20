/* The offline sign-in hash (pure JS, used where the browser has no built-in crypto) must match the standard. */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const A = require('../public/js/auth.js');

const enc = (s) => new TextEncoder().encode(s);

test('SHA-256 matches the standard for short and long inputs', () => {
  for (const s of ['', 'abc', 'Our Trade Link সিমেন্ট', 'x'.repeat(55), 'x'.repeat(56), 'x'.repeat(64), 'y'.repeat(1000)]) {
    assert.equal(A.toHex(A.sha256(enc(s))), crypto.createHash('sha256').update(s).digest('hex'), JSON.stringify(s.slice(0, 20)));
  }
});

test('PBKDF2-HMAC-SHA256 matches the standard (Bangla and long passwords too)', () => {
  const cases = [['secret123', 'a1b2c3d4e5f60718293a4b5c6d7e8f90', 1], ['secret123', 'a1b2c3d4e5f60718293a4b5c6d7e8f90', 1000],
    ['পাসওয়ার্ড১২৩', '00112233445566778899aabbccddeeff', 2500], ['p'.repeat(100), 'ffee', 10]];
  for (const [pw, salt, it] of cases) {
    const mine = A.toHex(A.pbkdf2Sync(enc(pw), A.fromHex(salt), it));
    const ref = crypto.pbkdf2Sync(Buffer.from(pw, 'utf8'), Buffer.from(salt, 'hex'), it, 32, 'sha256').toString('hex');
    assert.equal(mine, ref, pw.slice(0, 10) + ' x' + it);
  }
});

test('40,000 rounds finish fast enough for a phone', () => {
  const t = Date.now();
  A.pbkdf2Sync(enc('secret123'), A.fromHex('00112233445566778899aabbccddeeff'), 40000);
  assert.ok(Date.now() - t < 3000);
});
