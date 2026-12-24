/*!
 * Makes the website copy for free hosts (GitHub Pages, Vercel, Render).   Run:  npm run build
 *  - copies public/ to dist/
 *  - tells the page where its data is saved (--api=...):
 *      none                device-only: everything is saved in each browser (the default)
 *      cloud               the online database behind this same address (the Vercel website)
 *      https://address/    the online database at another address (the GitHub Pages and Render copies use the Vercel one)
 *  - adds the page rule from tools/csp.js: only the app's own files may run, and data goes only to the online database
 *  - stamps this release on the app files, so a browser never mixes old and new files after an update
 * Your own public/ folder is not changed, so the shop server keeps working as before.
 *
 * Without --api it uses the OTL_API setting if there is one, else cloud when Vercel builds it, else none.
 * (The second Vercel copy, ourtradelink.vercel.app, has OTL_API=https://our-trade-link.vercel.app/ in its Vercel settings.)
 *
 *   node tools/build-static.js dist --api=cloud
 *   node tools/build-static.js dist --api=https://our-trade-link.vercel.app/
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { policy } = require('./csp.js');

const ROOT = path.join(__dirname, '..');

function releaseId(env) {
  const sha = String(env.GITHUB_SHA || env.VERCEL_GIT_COMMIT_SHA || env.RENDER_GIT_COMMIT || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  return sha.slice(0, 8) || Date.now().toString(36);
}

function defaultApi(env) {
  if (env.OTL_API) return env.OTL_API;
  return env.VERCEL ? 'cloud' : 'none';
}

function apiSetting(value) {
  const v = String(value == null || value === '' ? 'none' : value).trim();
  if (v === 'none' || v === 'cloud') return v;
  if (/^https:\/\/[a-z0-9.-]+(:\d+)?\/?$/i.test(v) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\/?$/i.test(v)) return v.replace(/\/*$/, '/');
  throw new Error('--api must be none, cloud or an https:// address, not "' + v + '"');
}

function build(outDir, release, api) {
  const setting = apiSetting(api);
  const src = path.join(ROOT, 'public');
  const out = path.resolve(ROOT, outDir || 'dist');
  if (out === src) throw new Error('The website copy cannot be written over the public folder');
  fs.rmSync(out, { recursive: true, force: true });
  fs.cpSync(src, out, { recursive: true });

  const file = path.join(out, 'index.html');
  let html = fs.readFileSync(file, 'utf8');
  const auto = '<meta name="otl-server" content="auto">';
  if (!html.includes(auto)) throw new Error('index.html: the otl-server setting was not found');
  html = html.replace(auto, '<meta name="otl-server" content="' + setting + '">\n  <meta http-equiv="Content-Security-Policy" content="' + policy(/^http/.test(setting) ? setting : '') + '">');
  const stamped = (html.match(/\?v=dev/g) || []).length;
  if (!stamped) throw new Error('index.html: no ?v=dev file links were found');
  html = html.replace(/\?v=dev/g, '?v=' + release);
  fs.writeFileSync(file, html);
  return { out, release, stamped, api: setting };
}

module.exports = { build, releaseId, apiSetting, defaultApi };

if (require.main === module) {
  const args = process.argv.slice(2);
  const dir = args.find((a) => !a.startsWith('--'));
  const apiArg = args.find((a) => a.startsWith('--api='));
  const r = build(dir, releaseId(process.env), apiArg ? apiArg.slice(6) : defaultApi(process.env));
  const where = r.api === 'none' ? 'device-only mode' : r.api === 'cloud' ? 'online database at this address' : 'online database at ' + r.api;
  console.log('Website copy ready in ' + path.relative(ROOT, r.out) + ': ' + where + ', ' +
    r.stamped + ' app files stamped with release ' + r.release);
}
