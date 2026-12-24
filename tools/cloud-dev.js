/*!
 * Try the online version on this computer, without the real online database.   Run:  npm run cloud-dev
 *
 *   http://localhost:4100   like https://ourtradelink.vercel.app (website and online API at one address)
 *   http://localhost:4101   like the GitHub Pages copy (calls the online API at :4100)
 *
 * Data is kept in memory only and is gone when this stops. Options:
 *   --port=4100 --pages-port=4101   other ports
 *   --no-db                         start as if no online database is connected yet (device-only mode)
 * While it runs, http://localhost:4100/__dev/db?on=1 (or on=0) connects or disconnects the pretend database.
 */
'use strict';
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { build } = require('./build-static.js');
const { createCloud } = require('../api/_lib/cloud.js');
const { createUpstash } = require('../api/_lib/upstash.js');
const { createMemoryRedis } = require('../api/_lib/memory-redis.js');
const { createHandler } = require('../api/_lib/http.js');
const { createAi } = require('../api/_lib/ai.js');

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8', '.woff2': 'font/woff2'
};

function arg(name, def) {
  const hit = process.argv.find((a) => a.startsWith('--' + name + '='));
  return hit ? hit.slice(name.length + 3) : def;
}

function start(opts) {
  opts = opts || {};
  const port = Number(opts.port || 4100), pagesPort = Number(opts.pagesPort || port + 1);
  const work = opts.dir || fs.mkdtempSync(path.join(os.tmpdir(), 'otl-cloud-dev-'));
  const release = 'dev' + Date.now().toString(36).slice(-5);
  const site = build(path.join(work, 'site'), release, 'cloud').out;
  const pages = build(path.join(work, 'pages'), release, 'http://localhost:' + port + '/').out;

  const mem = opts.mem || createMemoryRedis({ token: 'dev' });
  // pretend Gmail: nothing is sent, the mails can be read at /__dev/mail
  const mails = [];
  const mail = opts.mail !== undefined ? opts.mail : {
    sendCode: async (m) => { mails.push(m); if (!opts.quiet) console.log('  pretend mail to ' + m.to + ': code ' + m.code); },
    sendChanged: async (m) => { mails.push(Object.assign({ changed: true }, m)); }
  };
  const cloud = createCloud({ mail, redis: createUpstash({ url: 'https://memory.local', token: 'dev', fetch: mem.fetch }), ai: opts.ai || createAi({ provider: opts.aiProvider || process.env.OTL_DEV_AI || 'groq', fetch: require('./fake-ai.js').fetch }), log: opts.quiet ? () => {} : (...a) => console.log(...a) });
  let dbOn = !opts.noDb;
  const api = createHandler({
    getCloud: () => (dbOn ? cloud : null),
    aiKey: opts.aiKey !== undefined ? opts.aiKey : process.env.OTL_DEV_AI === 'none' ? '' : 'pretend', // answers come from tools/fake-ai.js: no real AI is asked, nothing leaves this computer
    origins: ['http://localhost:' + pagesPort, 'http://127.0.0.1:' + pagesPort]
  });

  function serveStatic(dir, req, res) {
    const url = new URL(req.url, 'http://localhost');
    let p;
    try { p = decodeURIComponent(url.pathname); } catch (e) { res.writeHead(400); return res.end(); }
    if (p === '/') p = '/index.html';
    const file = path.normalize(path.join(dir, p));
    if (!file.startsWith(dir)) { res.writeHead(403); return res.end(); }
    fs.readFile(file, (err, buf) => {
      if (err) {
        if (!path.extname(p)) return serveStatic(dir, Object.assign(req, { url: '/' }), res);
        res.writeHead(404); return res.end('Not found');
      }
      const h = { 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-cache' };
      if (path.basename(file) === 'sw.js') h['Service-Worker-Allowed'] = '/';
      res.writeHead(200, h);
      res.end(buf);
    });
  }

  const main = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname === '/__dev/db') {
      if (url.searchParams.has('on')) dbOn = url.searchParams.get('on') === '1';
      if (url.searchParams.has('wipe')) mem.flushall();
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ on: dbOn, keys: mem.keys().length, commands: mem.commandCount() }));
    }
    if (url.pathname === '/__dev/mail') { res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify(mails)); }
    if (url.pathname.startsWith('/api/')) return api(req, res).catch((e) => { res.writeHead(500); res.end(String(e)); });
    serveStatic(site, req, res);
  });
  const pagesServer = http.createServer((req, res) => serveStatic(pages, req, res));

  return new Promise((resolve) => {
    main.listen(port, '127.0.0.1', () => pagesServer.listen(pagesPort, '127.0.0.1', () => {
      resolve({
        port, pagesPort, mem, work, mails,
        setDb: (on) => { dbOn = !!on; },
        close: () => Promise.all([new Promise((r) => main.close(r)), new Promise((r) => pagesServer.close(r))])
      });
    }));
  });
}

module.exports = { start };

if (require.main === module) {
  start({ port: arg('port', 4100), pagesPort: arg('pages-port'), noDb: process.argv.includes('--no-db') }).then((s) => {
    console.log('\n  Our Trade Link, online version on this computer (pretend database in memory)');
    console.log('  Like the Vercel website:   http://localhost:' + s.port);
    console.log('  Like the GitHub Pages copy: http://localhost:' + s.pagesPort);
    console.log('  Database is ' + (process.argv.includes('--no-db') ? 'NOT connected (device-only mode)' : 'connected') + '.  Ctrl+C to stop.\n');
  });
}
