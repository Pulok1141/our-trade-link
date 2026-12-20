/* Every browser script and the online API parse without errors (a typo would stop the whole app). */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

function jsFiles(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
    const p = path.join(dir, d.name);
    return d.isDirectory() ? jsFiles(p) : d.name.endsWith('.js') ? [p] : [];
  });
}

test('all app scripts parse', () => {
  const root = path.join(__dirname, '..');
  const files = jsFiles(path.join(root, 'public')).concat(jsFiles(path.join(root, 'api')));
  assert.ok(files.length >= 12, 'found ' + files.length);
  for (const f of files) {
    assert.doesNotThrow(() => new vm.Script(fs.readFileSync(f, 'utf8'), { filename: f }), path.relative(root, f));
  }
});
