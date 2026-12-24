/*!
 * Our Trade Link — UI toolkit: translation, formatting, icons, logo, modal, toast, print
 */
(function (root) {
  'use strict';

  var C = root.OTLCalc;
  var L = root.OTLI18n;

  function lsGet(k, d) { try { var v = localStorage.getItem(k); return v == null ? d : v; } catch (e) { return d; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* ignore */ } }

  var prefs = {
    lang: lsGet('otl:lang', 'en') === 'bn' ? 'bn' : 'en',
    theme: lsGet('otl:theme', '') || (root.matchMedia && matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark')
  };

  /* ---------------- text ---------------- */

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  /** The online version says "internet" where the shop-computer version says "shop computer" (keys ending in _cloud). */
  function cloudMode() { return !!(root.OTLStore && root.OTLStore.mode && root.OTLStore.mode() === 'cloud'); }

  /** Plain-text translation (safe for textContent). */
  function t(key, vars) {
    var dict = L[prefs.lang] || L.en;
    if (cloudMode() && L.en[key + '_cloud'] != null) key = key + '_cloud';
    var s = dict[key];
    if (s == null) s = L.en[key];
    if (s == null) s = key;
    if (vars) s = s.replace(/\{(\w+)\}/g, function (m, k) { return vars[k] != null ? vars[k] : m; });
    return vars && prefs.lang === 'en' ? s.replace(ONE, oneOnly) : s;
  }
  // "1 bills" -> "1 bill", "1 customers have" -> "1 customer has"
  var ONE = /(^|[^\d.,])1 (customer|supplier|bill|sale|purchase|record|invoice|day|time|product|entrie)s( have| owe| look)?\b/g;
  function oneOnly(m, before, word, verb) { return before + '1 ' + (word === 'entrie' ? 'entry' : word) + (verb ? (verb === ' have' ? ' has' : verb + 's') : ''); }

  /** HTML-escaped translation (use inside templates). */
  function T(key, vars) { return esc(t(key, vars)); }

  /* ---------------- numbers & dates ---------------- */

  var BN = '০১২৩৪৫৬৭৮৯';
  function bnDigits(s) { return String(s).replace(/[0-9]/g, function (d) { return BN[d]; }); }
  function loc(s) { return prefs.lang === 'bn' ? bnDigits(s) : String(s); }

  var nf0 = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 });
  var nf2 = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  /** 125000 -> "1,25,000" (Bangladeshi grouping), 12.5 -> "12.50"; Bangla digits in bn mode. */
  function num(n) {
    n = C.round2(n || 0);
    var isInt = Math.round(n) === n;
    return loc((isInt ? nf0 : nf2).format(n));
  }

  function money(n) {
    n = C.round2(n || 0);
    return (n < 0 ? '−' : '') + '৳\u00a0' + num(Math.abs(n));
  }

  function compactMoney(n) {
    var a = Math.abs(n);
    if (a >= 10000000) return '৳' + loc(C.round2(n / 10000000)) + (prefs.lang === 'bn' ? ' কোটি' : 'Cr');
    if (a >= 100000) return '৳' + loc(C.round2(n / 100000)) + (prefs.lang === 'bn' ? ' লাখ' : 'L');
    if (a >= 1000) return '৳' + loc(C.round2(n / 1000)) + (prefs.lang === 'bn' ? ' হা.' : 'K');
    return '৳' + loc(C.round2(n));
  }

  function unitName(unit, n) {
    var one = Math.abs(C.round2(n)) === 1;
    var key = 'unit_' + (unit || 'bag') + (one ? '_one' : '_many');
    return t(key);
  }

  function unitLabel(unit) { return t('unit_' + (unit || 'bag') + '_label'); }

  function qty(n, unit) { return num(n) + ' ' + unitName(unit, n); }

  function date(iso) {
    if (!iso) return '—';
    var p = String(iso).split('-');
    if (p.length !== 3) return esc(iso);
    return loc(Number(p[2])) + ' ' + L.months[prefs.lang][Number(p[1]) - 1] + ' ' + loc(p[0]);
  }

  function weekday(iso) {
    var p = iso.split('-');
    var d = new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
    return L.weekdays[prefs.lang][d.getDay()];
  }

  function timeAgo(ms) {
    if (!ms) return t('never');
    var d = new Date(ms);
    var hh = d.getHours(), mm = d.getMinutes();
    var h12 = hh % 12 || 12;
    var clock = loc(h12 + ':' + (mm < 10 ? '0' : '') + mm);
    if (prefs.lang === 'bn') {
      // Bangla names the part of the day before the time instead of AM/PM.
      var part = hh < 4 ? 'রাত' : hh < 12 ? 'সকাল' : hh < 15 ? 'দুপুর' : hh < 18 ? 'বিকাল' : hh < 20 ? 'সন্ধ্যা' : 'রাত';
      return date(C.isoDate(d)) + ', ' + part + ' ' + clock;
    }
    return date(C.isoDate(d)) + ', ' + clock + ' ' + (hh >= 12 ? 'PM' : 'AM');
  }

  /* ---------------- icons & logo ---------------- */

  var ICONS = {
    dashboard: '<rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/>',
    sale: '<circle cx="9" cy="20" r="1.4"/><circle cx="18" cy="20" r="1.4"/><path d="M2 3h3l2.6 12.2a2 2 0 0 0 2 1.6h8.2a2 2 0 0 0 2-1.6L21.5 7H6.2"/>',
    purchase: '<path d="M1 4h13v12H1z"/><path d="M14 9h4l4 4v3h-8z"/><circle cx="5.5" cy="18.5" r="2"/><circle cx="17.5" cy="18.5" r="2"/>',
    users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.9"/><path d="M16 3.1a4 4 0 0 1 0 7.8"/>',
    factory: '<path d="M2 20V9l6 4V9l6 4V5h4l2 15z"/><path d="M2 20h20"/>',
    stock: '<path d="M12 2 2 7l10 5 10-5-10-5z"/><path d="m2 17 10 5 10-5"/><path d="m2 12 10 5 10-5"/>',
    list: '<path d="M8 6h13M8 12h13M8 18h13"/><circle cx="3.5" cy="6" r="1"/><circle cx="3.5" cy="12" r="1"/><circle cx="3.5" cy="18" r="1"/>',
    tag: '<path d="M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L2 12V2h10l8.6 8.6a2 2 0 0 1 0 2.8z"/><circle cx="7" cy="7" r="1.5"/>',
    settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1A1.7 1.7 0 0 0 9 19.4a1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1A1.7 1.7 0 0 0 4.7 15a1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1A1.7 1.7 0 0 0 4.6 9a1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1A1.7 1.7 0 0 0 9 4.7a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1A1.7 1.7 0 0 0 19.4 9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
    moon: '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
    trash: '<path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/>',
    print: '<path d="M6 9V2h12v7"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><path d="M6 14h12v8H6z"/>',
    phone: '<path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2z"/>',
    money: '<rect x="2" y="6" width="20" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/><path d="M6 12h.01M18 12h.01"/>',
    eye: '<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>',
    x: '<path d="M18 6 6 18M6 6l12 12"/>',
    menu: '<path d="M3 6h18M3 12h18M3 18h18"/>',
    globe: '<circle cx="12" cy="12" r="10"/><path d="M2 12h20"/><path d="M12 2a15 15 0 0 1 4 10 15 15 0 0 1-4 10 15 15 0 0 1-4-10 15 15 0 0 1 4-10z"/>',
    cloud: '<path d="M18 10h-1.3A8 8 0 1 0 9 20h9a5 5 0 0 0 0-10z"/>',
    refresh: '<path d="M21 2v6h-6"/><path d="M3 12a9 9 0 0 1 15-6.7L21 8"/><path d="M3 22v-6h6"/><path d="M21 12a9 9 0 0 1-15 6.7L3 16"/>',
    download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5"/><path d="M12 15V3"/>',
    upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m17 8-5-5-5 5"/><path d="M12 3v12"/>',
    info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-5M12 8h.01"/>',
    alert: '<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h.01"/>',
    check: '<path d="M20 6 9 17l-5-5"/>',
    back: '<path d="M19 12H5M12 19l-7-7 7-7"/>',
    sliders: '<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/>',
    wallet: '<path d="M20 12V8H6a2 2 0 0 1 0-4h12v4"/><path d="M4 6v12a2 2 0 0 0 2 2h14v-4"/><path d="M18 12a2 2 0 0 0 0 4h4v-4z"/>',
    trend: '<path d="m23 6-9.5 9.5-5-5L1 18"/><path d="M17 6h6v6"/>',
    receipt: '<path d="M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1z"/><path d="M8 7h8M8 11h8M8 15h5"/>',
    arrowIn: '<path d="M12 3v14"/><path d="m6 11 6 6 6-6"/><path d="M4 21h16"/>',
    arrowOut: '<path d="M12 21V7"/><path d="m6 13 6-6 6 6"/><path d="M4 3h16"/>',
    swap: '<path d="M17 3l4 4-4 4"/><path d="M3 7h18"/><path d="M7 21l-4-4 4-4"/><path d="M21 17H3"/>',
    keyboard: '<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M6 9h.01M10 9h.01M14 9h.01M18 9h.01M6 13h.01M18 13h.01M8 16h8"/>',
    shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/>',
    help: '<circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="4"/><path d="m4.9 4.9 4.3 4.3M14.8 14.8l4.3 4.3M14.8 9.2l4.3-4.3M4.9 19.1l4.3-4.3"/>',
    logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5"/><path d="M21 12H9"/>',
    lock: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
    key: '<circle cx="7.5" cy="15.5" r="4.5"/><path d="m10.7 12.3 9.3-9.3M17 6l3 3M15 8l2 2"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
    copy: '<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1"/>',
    mail: '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="m2 7 10 6 10-6"/>',
    cement: '<path d="M6 3h12l1.5 4-1 14h-13l-1-14z"/><path d="M4.5 7h15"/><path d="M9 12h6M9 15.5h6"/>',
    bricks: '<rect x="2" y="4" width="20" height="16" rx="1.5"/><path d="M2 9.3h20M2 14.6h20M8 4v5.3M16 4v5.3M12 9.3v5.3M8 14.6V20M16 14.6V20"/>',
    sand: '<path d="M2 20h20"/><path d="M4 20c1.2-5.5 4.2-9 8-9s6.8 3.5 8 9"/><path d="M9 15h.01M13 17h.01M15 13.5h.01M11 13h.01"/>',
    concrete: '<path d="M3 21h18"/><rect x="4" y="11" width="7" height="10" rx="1"/><rect x="13" y="6" width="7" height="15" rx="1"/><path d="M7 15h1M16 10h1M16 14h1M16 18h1"/>',
    redsand: '<path d="M2 20h20"/><path d="M3 20c1.5-6 4.8-10 9-10s7.5 4 9 10"/><path d="M8 16h.01M12 14h.01M16 16h.01M12 18h.01"/>',
    rod: '<path d="M3 17 17 3"/><path d="M7 21 21 7"/><path d="M3 21l1.5-1.5M19.5 4.5 21 3"/><path d="M6 14l1 1M9 11l1 1M12 8l1 1M10 18l1 1M13 15l1 1M16 12l1 1"/>',
    other: '<path d="M21 8 12 3 3 8v8l9 5 9-5z"/><path d="M3 8l9 5 9-5M12 13v8"/>',
    send: '<path d="M22 2 11 13"/><path d="M22 2 15 22l-4-9-9-4z"/>',
    bell: '<path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/>',
    qr: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="M14 14h3v3h-3zM20 14h1M14 20h1M18 18h3v3h-3z"/>',
    barcode: '<path d="M3 5v14M7 5v14M10 5v14M14 5v14M17 5v14M21 5v14"/>',
    camera: '<path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/>',
    truck: '<path d="M1 4h13v12H1z"/><path d="M14 9h4l4 4v3h-8z"/><circle cx="5.5" cy="18.5" r="2"/><circle cx="17.5" cy="18.5" r="2"/><path d="M4 8h6M4 11h4"/>',
    spark: '<path d="M12 3l1.9 5.6a2 2 0 0 0 1.3 1.3L21 12l-5.8 2.1a2 2 0 0 0-1.3 1.3L12 21l-1.9-5.6a2 2 0 0 0-1.3-1.3L3 12l5.8-2.1a2 2 0 0 0 1.3-1.3z"/><path d="M19 3v4M17 5h4"/>',
    mic: '<rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 10v1a7 7 0 0 0 14 0v-1M12 18v4M8 22h8"/>',
    excel: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/><path d="m9 12 6 6M15 12l-6 6"/>'
  };

  function icon(name, cls) {
    return '<svg class="ic ' + (cls || '') + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (ICONS[name] || ICONS.other) + '</svg>';
  }

  var logoCount = 0;
  /** OTL monogram: black tile, red "O", white "TL", red underline. Same geometry as icons/logo.svg */
  function logo(size) {
    var id = 'otlg' + (++logoCount);
    return '<svg class="logo" width="' + size + '" height="' + size + '" viewBox="0 0 64 64" role="img" aria-label="OTL">' +
      '<defs><linearGradient id="' + id + '" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ff3a4c"/><stop offset="1" stop-color="#c0101f"/></linearGradient></defs>' +
      '<rect width="64" height="64" rx="14" fill="#0b0b0d"/>' +
      '<rect x="0.75" y="0.75" width="62.5" height="62.5" rx="13.25" fill="none" stroke="#ffffff" stroke-opacity=".14" stroke-width="1.5"/>' +
      '<ellipse cx="17" cy="32" rx="7" ry="10" fill="none" stroke="url(#' + id + ')" stroke-width="4"/>' +
      '<path d="M28.5 20h13v4h-4.5v20h-4V24h-4.5z" fill="#ffffff"/>' +
      '<path d="M44 20h4v20h8v4H44z" fill="#ffffff"/>' +
      '<rect x="8" y="49" width="48" height="3" rx="1.5" fill="url(#' + id + ')"/>' +
      '</svg>';
  }

  /* ---------------- toast ---------------- */

  function toast(msg, type, action) {
    var rootEl = document.getElementById('toast-root');
    if (!rootEl) return;
    var el = document.createElement('div');
    el.className = 'toast toast-' + (type || 'success');
    el.setAttribute('role', type === 'error' ? 'alert' : 'status');
    el.innerHTML = icon(type === 'error' ? 'alert' : type === 'info' ? 'cloud' : 'check') + '<span class="toast-msg"></span>';
    el.querySelector('.toast-msg').textContent = msg;
    if (action) {
      var b = document.createElement('button');
      b.className = 'toast-action';
      b.textContent = action.label;
      b.onclick = function () { action.run(); dismiss(); };
      el.appendChild(b);
    }
    rootEl.appendChild(el);
    requestAnimationFrame(function () { el.classList.add('show'); });
    var timer = setTimeout(dismiss, action ? 9000 : type === 'error' ? 5000 : 3000);
    function dismiss() {
      clearTimeout(timer);
      el.classList.remove('show');
      setTimeout(function () { el.remove(); }, 300);
    }
    el.addEventListener('click', function (e) { if (!e.target.closest('.toast-action')) dismiss(); });
  }

  /* ---------------- modal ---------------- */

  var openModals = [];

  function modal(opts) {
    var rootEl = document.getElementById('modal-root');
    var wrap = document.createElement('div');
    wrap.className = 'modal-backdrop';
    wrap.innerHTML =
      '<div class="modal ' + (opts.size || '') + '" role="dialog" aria-modal="true" aria-label="' + esc(opts.title || '') + '">' +
      '<div class="modal-head"><h3>' + esc(opts.title || '') + '</h3>' +
      '<button type="button" class="icon-btn" data-close aria-label="' + T('close') + '">' + icon('x') + '</button></div>' +
      '<div class="modal-body">' + (opts.body || '') + '</div>' +
      (opts.footer ? '<div class="modal-foot">' + opts.footer + '</div>' : '') +
      '</div>';
    rootEl.appendChild(wrap);
    var prevFocus = document.activeElement;
    var closed = false;
    function close(result) {
      if (closed) return;
      closed = true;
      wrap.classList.remove('show');
      openModals = openModals.filter(function (m) { return m !== api; });
      setTimeout(function () { wrap.remove(); }, 200);
      if (prevFocus && prevFocus.focus) try { prevFocus.focus(); } catch (e) { /* ignore */ }
      if (opts.onClose) opts.onClose(result);
    }
    wrap.addEventListener('mousedown', function (e) { wrap._down = e.target; });
    wrap.addEventListener('click', function (e) {
      if ((e.target === wrap && wrap._down === wrap) || e.target.closest('[data-close]')) close();
    });
    var api = { el: wrap.querySelector('.modal'), close: close };
    openModals.push(api);
    requestAnimationFrame(function () { wrap.classList.add('show'); });
    if (opts.onMount) opts.onMount(api.el, close);
    setTimeout(function () {
      var f = api.el.querySelector('[autofocus], .modal-body input:not([type=hidden]):not([readonly]), .modal-body select, .modal-body textarea, .modal-foot .btn-primary');
      if (f) f.focus();
    }, 60);
    return api;
  }

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && openModals.length) {
      openModals[openModals.length - 1].close();
      e.stopPropagation();
    }
  });

  function confirmBox(message, opts) {
    opts = opts || {};
    return new Promise(function (resolve) {
      var answered = false;
      modal({
        title: opts.title || t('confirm_title'),
        size: 'sm',
        body: '<p class="confirm-msg"></p>',
        footer: '<button type="button" class="btn btn-ghost" data-close>' + esc(opts.cancelText || t('cancel')) + '</button>' +
          '<button type="button" class="btn ' + (opts.danger ? 'btn-danger' : 'btn-primary') + '" data-ok>' + esc(opts.okText || t('confirm')) + '</button>',
        onMount: function (el, close) {
          el.querySelector('.confirm-msg').textContent = message;
          var ok = el.querySelector('[data-ok]');
          ok.addEventListener('click', function () { answered = true; close(true); });
          setTimeout(function () { ok.focus(); }, 80);
        },
        onClose: function () { resolve(answered); }
      });
    });
  }

  /* ---------------- print ---------------- */

  /** pageCss: another paper size, e.g. '@page{size:80mm 120mm;margin:0}' for a small receipt (A4 otherwise). */
  function printHtml(html, pageCss) {
    var rootEl = document.getElementById('print-root');
    rootEl.innerHTML = (pageCss ? '<style media="print">' + pageCss + '</style>' : '') + html;
    document.body.classList.add('print-mode');
    var done = function () {
      document.body.classList.remove('print-mode');
      rootEl.innerHTML = '';
      root.removeEventListener('afterprint', done);
      root.removeEventListener('hashchange', done);
    };
    root.addEventListener('afterprint', done);
    // some mobile browsers never fire afterprint: leaving the page clears it too
    root.addEventListener('hashchange', done);
    setTimeout(function () { root.print(); }, 50);
  }

  /* ---------------- misc ---------------- */

  function initials(name) {
    var parts = String(name || '?').trim().split(/\s+/);
    var s = (parts[0] || '?').charAt(0) + (parts.length > 1 ? parts[parts.length - 1].charAt(0) : '');
    return s.toUpperCase();
  }

  function downloadFile(filename, content, type) {
    var blob = new Blob([content], { type: type || 'application/octet-stream' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }

  function setLang(l) { prefs.lang = l === 'bn' ? 'bn' : 'en'; lsSet('otl:lang', prefs.lang); applyDocAttrs(); }
  function setTheme(th) { prefs.theme = th === 'light' ? 'light' : 'dark'; lsSet('otl:theme', prefs.theme); applyDocAttrs(); }
  function applyDocAttrs() {
    var h = document.documentElement;
    h.setAttribute('lang', prefs.lang);
    h.setAttribute('data-theme', prefs.theme);
    var meta = document.querySelector('meta[name=theme-color]');
    if (meta) meta.setAttribute('content', prefs.theme === 'light' ? '#ffffff' : '#0b0b0d');
  }
  applyDocAttrs();

  root.OTLUI = {
    prefs: prefs, esc: esc, t: t, T: T, loc: loc, num: num, money: money, compactMoney: compactMoney,
    unitName: unitName, unitLabel: unitLabel, qty: qty, date: date, weekday: weekday, timeAgo: timeAgo,
    icon: icon, logo: logo, toast: toast, modal: modal, confirmBox: confirmBox, printHtml: printHtml,
    initials: initials, downloadFile: downloadFile, setLang: setLang, setTheme: setTheme, lsGet: lsGet, lsSet: lsSet
  };
})(typeof self !== 'undefined' ? self : this);
