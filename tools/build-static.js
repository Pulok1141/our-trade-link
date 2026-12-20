/*!
 * Makes the website copy for free static hosts (GitHub Pages, Vercel).   Run:  npm run build
 *  - copies public/ to dist/
 *  - switches the page to device-only mode (there is no shop server online, so data is saved in each browser)
 *  - stamps this release on the app files, so a browser never mixes old and new files after an update
 * Your own public/ folder is not changed, so the shop server keeps working as before.
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');

function releaseId(env) {
  const sha = String(env.GITHUB_SHA || env.VERCEL_GIT_COMMIT_SHA || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  return sha.slice(0, 8) || Date.now().toString(36);
}

function build(outDir, release) {
  const src = path.join(ROOT, 'public');
  const out = path.resolve(ROOT, outDir || 'dist');
  if (out === src) throw new Error('The website copy cannot be written over the public folder');
  fs.rmSync(out, { recursive: true, force: true });
  fs.cpSync(src, out, { recursive: true });

  const file = path.join(out, 'index.html');
  let html = fs.readFileSync(file, 'utf8');
  const auto = '<meta name="otl-server" content="auto">';
  if (!html.includes(auto)) throw new Error('index.html: the otl-server setting was not found');
  html = html.replace(auto, '<meta name="otl-server" content="none">');
  const stamped = (html.match(/\?v=dev/g) || []).length;
  if (!stamped) throw new Error('index.html: no ?v=dev file links were found');
  html = html.replace(/\?v=dev/g, '?v=' + release);
  fs.writeFileSync(file, html);
  return { out, release, stamped };
}

module.exports = { build, releaseId };

if (require.main === module) {
  const r = build(process.argv[2], releaseId(process.env));
  console.log('Website copy ready in ' + path.relative(ROOT, r.out) + ': device-only mode, ' +
    r.stamped + ' app files stamped with release ' + r.release);
}
