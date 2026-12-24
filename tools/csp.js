/*!
 * The page rule (Content-Security-Policy): only the app's own files may run, and the page may talk only to its own server.
 * Used by server.js (as a header) and by tools/build-static.js (inside the published page).
 */
'use strict';

/** api: '' when the data is saved at the page's own address or only on the device, else the address of the online database */
function policy(api) {
  return [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' data: https://fonts.gstatic.com",
    "img-src 'self' data: blob:",
    "media-src 'self' blob:",
    "connect-src 'self'" + (api ? ' ' + api : ''),
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'"
  ].join('; ');
}

module.exports = { policy };
