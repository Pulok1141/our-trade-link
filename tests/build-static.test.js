'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { build, releaseId, defaultApi } = require('../tools/build-static');

const PUBLIC = path.join(__dirname, '..', 'public');

function listFiles(dir, base = dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? listFiles(p, base) : [path.relative(base, p).split(path.sep).join('/')];
  }).sort();
}

test('website copy: device-only, every app file stamped, nothing else changed', () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'otl-build-'));
  const before = fs.readFileSync(path.join(PUBLIC, 'index.html'), 'utf8');
  try {
    const r = build(out, 'abc12345');
    assert.strictEqual(r.release, 'abc12345');
    assert.deepStrictEqual(listFiles(out), listFiles(PUBLIC));

    const html = fs.readFileSync(path.join(out, 'index.html'), 'utf8');
    assert.ok(html.includes('<meta name="otl-server" content="none">'));
    assert.ok(!html.includes('content="auto"'));
    assert.ok(!html.includes('?v=dev'));
    assert.strictEqual(r.stamped, (before.match(/\?v=dev/g) || []).length);
    assert.ok(r.stamped >= 8, 'the stylesheet and every script carry the release');
    for (const f of ['css/styles.css', 'js/calc.js', 'js/i18n.js', 'js/db.js', 'js/auth.js', 'js/ui.js', 'js/invoice-export.js', 'js/app.js']) {
      assert.ok(html.includes(f + '?v=abc12345'), f + ' is stamped');
    }
    // every other file is copied byte for byte
    for (const f of listFiles(PUBLIC).filter((f) => f !== 'index.html')) {
      assert.ok(fs.readFileSync(path.join(out, f)).equals(fs.readFileSync(path.join(PUBLIC, f))), f + ' copied unchanged');
    }
    // the shop server's own copy is untouched
    assert.strictEqual(fs.readFileSync(path.join(PUBLIC, 'index.html'), 'utf8'), before);
    assert.ok(before.includes('<meta name="otl-server" content="auto">'));
  } finally {
    fs.rmSync(out, { recursive: true, force: true });
  }
});

test('website copy: online versions point at the online database', () => {
  for (const [api, meta] of [['cloud', 'cloud'], ['https://ourtradelink.vercel.app', 'https://ourtradelink.vercel.app/'], ['http://127.0.0.1:4100/', 'http://127.0.0.1:4100/']]) {
    const out = fs.mkdtempSync(path.join(os.tmpdir(), 'otl-build-'));
    try {
      const r = build(out, 'abc12345', api);
      assert.strictEqual(r.api, meta);
      const html = fs.readFileSync(path.join(out, 'index.html'), 'utf8');
      assert.ok(html.includes('<meta name="otl-server" content="' + meta + '">'), api);
      // page rule: only own files run, and data goes only to the online database
      const rule = /http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(html)[1];
      assert.ok(rule.includes("script-src 'self';"), 'no code from anywhere else');
      assert.ok(rule.includes("connect-src 'self'" + (meta === 'cloud' ? '' : ' ' + meta) + ';'), rule);
      assert.ok(!/<script>|\son\w+=/.test(html), 'no code inside the page itself');
    } finally {
      fs.rmSync(out, { recursive: true, force: true });
    }
  }
  for (const bad of ['http://evil.example/', 'javascript:alert(1)', 'https://a b/', '"><script>']) {
    assert.throws(() => build(path.join(os.tmpdir(), 'otl-never'), 'x', bad), /--api/, bad);
  }
});

test('website copy: where the data goes when --api is not given', () => {
  assert.strictEqual(defaultApi({}), 'none');
  assert.strictEqual(defaultApi({ VERCEL: '1' }), 'cloud');
  assert.strictEqual(defaultApi({ VERCEL: '1', OTL_API: 'https://our-trade-link.vercel.app/' }), 'https://our-trade-link.vercel.app/');
  assert.strictEqual(defaultApi({ OTL_API: 'none' }), 'none');
});

test('website copy: release id comes from the commit and is safe in an address', () => {
  assert.strictEqual(releaseId({ GITHUB_SHA: '3A0420A2F1D5E6' }), '3a0420a2');
  assert.strictEqual(releaseId({ VERCEL_GIT_COMMIT_SHA: '9071a9d0aa' }), '9071a9d0');
  assert.strictEqual(releaseId({ RENDER_GIT_COMMIT: '489AF9F51C' }), '489af9f5');
  assert.match(releaseId({}), /^[a-z0-9]+$/);
  assert.throws(() => build(PUBLIC, 'x'), /public folder/);
});

test('Render copy: free static site, same online data, same protection as on Vercel', () => {
  const y = fs.readFileSync(path.join(__dirname, '..', 'render.yaml'), 'utf8');
  assert.match(y, /runtime: static/);
  assert.ok(!/plan:|envVars|databases:/.test(y), 'nothing that costs money, no settings with secrets');
  assert.match(y, /buildCommand: node tools\/build-static\.js dist --api=https:\/\/our-trade-link\.vercel\.app\/\r?\n/);
  assert.match(y, /staticPublishPath: \.\/dist/);
  const vercel = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'vercel.json'), 'utf8'));
  for (const h of vercel.headers.flatMap((x) => x.headers)) assert.ok(y.includes('name: ' + h.key) && y.includes('value: ' + h.value), h.key);
});
