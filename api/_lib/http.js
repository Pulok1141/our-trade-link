/*!
 * Our Trade Link — HTTP side of the online API (shared by the Vercel Function and the local test server)
 */
'use strict';

const MAX_BODY = 4 * 1024 * 1024; // Vercel accepts at most 4.5 MB per request

// Websites allowed to call the API from a browser (the API's own address is always allowed).
const DEFAULT_ORIGINS = [
  'https://pulok1141.github.io',
  'https://our-trade-link.vercel.app',
  'https://ourtradelink.vercel.app',
  'https://our-trade-link.onrender.com',
  'https://our-trade-link-nine.vercel.app'
];

function readRaw(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) { reject(Object.assign(new Error('too_large'), { status: 413 })); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

async function readJson(req) {
  if (req.method !== 'POST') return {};
  // On Vercel the body has already been read and is offered as req.body (reading the stream again would wait forever)
  if ('body' in req) {
    const b = req.body;
    if (b == null) return {};
    if (Buffer.isBuffer(b)) return b.length ? JSON.parse(b.toString('utf8')) : {};
    if (typeof b === 'string') return b ? JSON.parse(b) : {};
    return b;
  }
  const raw = await readRaw(req);
  return raw ? JSON.parse(raw) : {};
}

function clientIp(req) {
  const xf = String(req.headers['x-forwarded-for'] || req.headers['x-real-ip'] || '').split(',')[0].trim();
  return (xf || (req.socket && req.socket.remoteAddress) || '').replace(/^::ffff:/, '').slice(0, 64);
}

/**
 * opts.getCloud(): the cloud from api/_lib/cloud.js, or null when no online database is set up
 * opts.origins: extra allowed browser origins
 * opts.aiKey: key for the online AI; opts.aiToken: true uses the short-lived token Vercel adds to each request (paid gateway only)
 * opts.cronSecret: if set, the nightly backup needs "Authorization: Bearer <secret>"
 */
function createHandler(opts) {
  opts = opts || {};
  const origins = new Set(DEFAULT_ORIGINS.concat(opts.origins || []));

  function allowedOrigin(req) {
    const o = req.headers.origin;
    if (!o) return null;
    if (origins.has(o)) return o;
    const host = req.headers['x-forwarded-host'] || req.headers.host;
    if (host && (o === 'https://' + host || o === 'http://' + host)) return o;
    return null;
  }

  function send(res, status, body, origin, download) {
    const headers = {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff'
    };
    if (origin) {
      headers['Access-Control-Allow-Origin'] = origin;
      headers['Vary'] = 'Origin';
      headers['Access-Control-Expose-Headers'] = 'Content-Disposition';
    }
    if (download) headers['Content-Disposition'] = 'attachment; filename="' + download.replace(/[^\w.-]/g, '') + '"';
    res.writeHead(status, headers);
    res.end(JSON.stringify(body));
  }

  return async function handler(req, res) {
    const origin = allowedOrigin(req);
    if (req.method === 'OPTIONS') {
      const headers = { 'Cache-Control': 'no-store', 'Vary': 'Origin' };
      if (origin) {
        Object.assign(headers, {
          'Access-Control-Allow-Origin': origin,
          'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-OTL-Key',
          'Access-Control-Max-Age': '86400'
        });
      }
      res.writeHead(origin ? 204 : 403, headers);
      return res.end();
    }
    if (req.headers.origin && !origin) return send(res, 403, { ok: false, error: 'origin_not_allowed' }, null);

    const url = new URL(req.url || '/', 'http://localhost');
    let route = url.searchParams.get('route');
    if (route == null) route = url.pathname.replace(/^\/api\/?/, '');
    route = route.replace(/^cloud\/?/, '').replace(/^\/+|\/+$/g, '');

    const cloud = opts.getCloud ? opts.getCloud() : null;
    if (!cloud) {
      // the website still works on each device on its own until an online database is connected
      if (route === 'health' || route === 'auth/status') return send(res, 200, { ok: true, app: 'Our Trade Link', cloud: true, ready: false }, origin);
      return send(res, 503, { ok: false, error: 'err_cloud_not_ready' }, origin);
    }

    let body = {};
    try {
      body = await readJson(req);
    } catch (e) {
      return send(res, e && e.status === 413 ? 413 : 400, { ok: false, error: e && e.status === 413 ? 'too_large' : 'bad_json' }, origin);
    }
    if (!body || typeof body !== 'object' || Array.isArray(body)) body = {};

    const auth = String(req.headers.authorization || '');
    const token = /^Bearer\s+/i.test(auth) ? auth.replace(/^Bearer\s+/i, '').trim() : '';
    const cronOk = opts.cronSecret ? token === opts.cronSecret : true;

    const out = await cloud.handle({
      method: req.method,
      route,
      token,
      body,
      cronOk,
      meta: { ip: clientIp(req), ua: String(req.headers['user-agent'] || ''), aiKey: opts.aiKey || (opts.aiToken ? String(req.headers['x-vercel-oidc-token'] || '') : '') }
    });
    return send(res, out.status, out.body, origin, out.download);
  };
}

module.exports = { createHandler, DEFAULT_ORIGINS };
