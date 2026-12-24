/*!
 * Our Trade Link — Service Worker
 * Makes the whole app open and work with no internet connection.
 *  - App files: network-first (always fresh when online), cached copy when offline
 *  - Google Fonts: cache-first
 *  - /api/*: never cached (live sync data)
 */
'use strict';

const VERSION = 'otl-v2.1.0';
const FONT_CACHE = 'otl-fonts-v1';
const SHELL = [
  './',
  'index.html',
  'css/styles.css',
  'js/boot.js', 'js/calc.js',
  'js/i18n.js',
  'js/db.js',
  'js/auth.js',
  'js/ui.js',
  'js/invoice-export.js',
  'js/insights.js',
  'js/xlsx.js',
  'js/codes.js',
  'js/connect.js',
  'js/profile.js',
  'js/pay.js',
  'js/reports.js',
  'js/ops.js',
  'js/history.js',
  'js/assistant.js',
  'js/motion.js',
  'js/app.js',
  'manifest.webmanifest',
  'icons/logo.svg',
  'icons/icon-32.png',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-maskable-512.png',
  'icons/apple-touch-icon.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(VERSION)
      .then((cache) => cache.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' })))) // skip the browser's HTTP cache
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION && k !== FONT_CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

function timeout(ms) {
  return new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), ms));
}

async function networkFirst(request, isNavigation) {
  const cache = await caches.open(VERSION);
  try {
    // always ask the website for the newest copy (static hosts such as GitHub Pages let browsers cache files for 10 minutes)
    const fresh = isNavigation
      ? new Request(request.url, { cache: 'no-cache', credentials: 'same-origin' })
      : new Request(request, { cache: 'no-cache' });
    const response = await Promise.race([fetch(fresh), timeout(4000)]);
    if (response && response.ok && response.type === 'basic') {
      // one saved copy per file: "app.js?v=<release>" is stored as "app.js"
      const key = new URL(request.url); key.search = '';
      cache.put(isNavigation ? 'index.html' : key.href, response.clone());
    }
    return response;
  } catch (e) {
    const cached = isNavigation
      ? (await cache.match('index.html')) || (await cache.match('./'))
      : await cache.match(request, { ignoreSearch: true });
    if (cached) return cached;
    throw e;
  }
}

async function cacheFirst(request) {
  const cache = await caches.open(FONT_CACHE);
  const cached = await cache.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response && (response.ok || response.type === 'opaque')) cache.put(request, response.clone());
  return response;
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);

  if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
    event.respondWith(cacheFirst(request).catch(() => new Response('', { status: 503 })));
    return;
  }
  if (url.origin !== self.location.origin) return;
  if (url.pathname.indexOf('/api/') !== -1) return; // live data: network only

  event.respondWith(networkFirst(request, request.mode === 'navigate'));
});
