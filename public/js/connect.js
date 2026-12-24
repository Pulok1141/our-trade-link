/*!
 * Our Trade Link — open an account on another device with a QR code
 * The code holds only the website address and the account's Gmail or mobile number, never a password or a sign-in.
 * That part of the address (after #) stays inside the phone's browser: it is not sent to any server.
 */
(function (root) {
  'use strict';
  root.OTLViews = root.OTLViews || {};
  root.OTLViews.connect = function (H) {
    var U = H.U, Q = root.OTLCodes;
    var t = H.t, T = H.T, esc = H.esc, icon = H.icon;

    function isLocalHost(h) { return /^(localhost|127\.|\[?::1)/.test(h) || /\.localhost$/.test(h); }

    var WEBSITE = 'https://our-trade-link.vercel.app/';
    var wifi = ''; // the shop computer's address on the shop Wi-Fi, told by its own server

    /**
     * The address another device can open, and what kind it is:
     *   here  this same website        wifi  this computer, over the shop Wi-Fi
     *   site  the public website, for a copy that nothing else can reach
     */
    function place() {
      if (/^https?:$/.test(location.protocol) && !isLocalHost(location.hostname)) return { kind: 'here', url: location.origin + location.pathname.replace(/index\.html$/, '') };
      var api = H.S.apiBase ? H.S.apiBase() : '';
      if (/^https:/.test(api)) return { kind: 'here', url: api };
      return wifi ? { kind: 'wifi', url: wifi } : { kind: 'site', url: WEBSITE };
    }
    function appAddress() { return place().url; }
    function accountLink(identifier) { return appAddress() + '#/login?u=' + encodeURIComponent(identifier); }
    function noteKey(normal) { return { here: normal, wifi: 'qr_wifi', site: 'qr_site' }[place().kind]; }

    /** Opened on the shop computer itself (localhost): ask its server for the Wi-Fi address. */
    function findWifi() {
      if (!/^http:$/.test(location.protocol) || !isLocalHost(location.hostname) || H.S.mode() !== 'lan') return Promise.resolve('');
      return fetch('api/health', { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (j) {
        var ip = j && j.lan && j.lan[0];
        wifi = ip && /^\d+(\.\d+){3}$/.test(ip) ? 'http://' + ip + (location.port ? ':' + location.port : '') + '/' : '';
        return wifi;
      }).catch(function () { return wifi; });
    }

    function picture(link, title, sub) {
      var q = Q.qr(link), px = Math.floor(560 / (q.size + 8)), side = px * (q.size + 8), W = 640, top = 92, c = document.createElement('canvas');
      c.width = W; c.height = top + side + 96;
      var g = c.getContext('2d'), left = Math.floor((W - side) / 2);
      g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
      g.fillStyle = '#0b0b0d'; g.fillRect(0, 0, W, 70); g.fillStyle = '#e5172a'; g.fillRect(0, 70, W, 5);
      g.textAlign = 'center'; g.fillStyle = '#fff'; g.font = '700 28px Inter, "Hind Siliguri", "Segoe UI", "Nirmala UI", sans-serif';
      g.fillText(H.shopName(), W / 2, 45, W - 40);
      g.fillStyle = '#000';
      for (var y = 0; y < q.size; y++) for (var x = 0; x < q.size; x++) if (q.get(x, y)) g.fillRect(left + (x + 4) * px, top + (y + 4) * px, px, px);
      g.font = '700 26px Inter, "Hind Siliguri", "Segoe UI", "Nirmala UI", sans-serif'; g.fillText(title, W / 2, top + side + 28, W - 40);
      g.fillStyle = '#52525b'; g.font = '500 19px Inter, "Hind Siliguri", "Segoe UI", "Nirmala UI", sans-serif'; g.fillText(sub, W / 2, top + side + 62, W - 40);
      return c;
    }

    /** Small card for the Accounts page. */
    function accountCard(user) {
      if (!wifi) findWifi().then(function (w) { var el = w && document.querySelector('.qr-card'); if (el) el.outerHTML = cardHtml(user); });
      return cardHtml(user);
    }
    function cardHtml(user) {
      var link = accountLink(user.identifier), kind = place().kind;
      return '<section class="card qr-card"><div class="card-head"><h2>' + icon('qr') + T('qr_title') + '</h2></div>' + '<div class="qr-flex"><button type="button" class="qr-pic" data-qr-me title="' + T('qr_bigger') + '">' + Q.qrSvg(link, { label: t('qr_title') }) + '</button><div><ol class="help-steps"><li>' + T('qr_s1') + '</li><li>' + T('qr_s2') + '</li><li>' + T(kind === 'site' ? 'qr_s3_site' : 'qr_s3') + '</li></ol>' +
        (kind === 'here' ? '' : '<p class="notice">' + icon('info') + '<span>' + T(noteKey('')) + '</span></p>') +
        '<p class="hint">' + icon('lock') + T('qr_safe') + '</p><button type="button" class="btn btn-ghost btn-sm" data-qr-me>' + icon('download') + T('qr_save') + '</button></div></div></section>';
    }

    function accountModal(user) {
      findWifi().then(function () { codeModal(accountLink(user.identifier), t('qr_of', { name: user.name }), user.name, user.identifier, noteKey('qr_safe')); });
    }

    function codeModal(link, title, line1, line2, note) {
      U.modal({
        title: title, size: 'sm',
        body: '<div class="qr-big">' + Q.qrSvg(link, { label: title }) + '<b>' + esc(line1) + '</b><small>' + esc(line2) + '</small></div><p class="hint">' + icon(note === 'qr_safe' ? 'lock' : 'info') + T(note) + '</p>',
        footer: '<button type="button" class="btn btn-ghost" data-qlink>' + icon('copy') + T('qr_copy') + '</button><button type="button" class="btn btn-ghost" data-qprint>' + icon('print') + T('print') + '</button><button type="button" class="btn btn-primary" data-qsave>' + icon('download') + T('qr_save') + '</button>',
        onMount: function (el) {
          el.querySelector('[data-qlink]').addEventListener('click', function () { H.copyText(link); });
          el.querySelector('[data-qprint]').addEventListener('click', function () { U.printHtml('<div class="qr-print"><h2>' + esc(H.shopName()) + '</h2>' + Q.qrSvg(link, {}) + '<b>' + esc(line1) + '</b><p>' + esc(line2) + '</p><small>' + T(note) + '</small></div>'); });
          el.querySelector('[data-qsave]').addEventListener('click', function () {
            picture(link, line1, line2).toBlob(function (b) { U.downloadFile('our-trade-link-qr-' + line1.replace(/[^\w\u0980-\u09FF-]+/g, '-') + '.png', b, 'image/png'); }, 'image/png');
          });
        }
      });
    }

    /** Front page: open the app on a phone. */
    function appModal() {
      findWifi().then(function () { var a = appAddress(); codeModal(a, t('qr_app_title'), t('app_name'), a.replace(/^https?:\/\//, '').replace(/\/$/, ''), noteKey('qr_app_note')); });
    }

    /** "#/login?u=..." from a scanned code -> the Gmail or mobile number, or '' */
    function fromAddress() {
      var m = /^#\/login\?u=([^&]+)/.exec(location.hash);
      if (!m) return '';
      var id = '';
      try { id = decodeURIComponent(m[1]); } catch (e) { return ''; }
      return /^[^\s<>"']{3,80}$/.test(id) ? id : '';
    }

    return { accountCard: accountCard, accountModal: accountModal, appModal: appModal, appAddress: appAddress, accountLink: accountLink, fromAddress: fromAddress };
  };
})(typeof self !== 'undefined' ? self : this);
