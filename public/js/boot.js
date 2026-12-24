/*! Our Trade Link — runs before the page is drawn: saved theme and language, and the web fonts once they are here */
(function () {
  'use strict';
  try {
    var th = localStorage.getItem('otl:theme');
    var lg = localStorage.getItem('otl:lang');
    document.documentElement.setAttribute('data-theme', th || (window.matchMedia && matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark'));
    if (lg === 'bn') document.documentElement.setAttribute('lang', 'bn');
  } catch (e) { /* ignore */ }
  var font = document.getElementById('web-font');
  function show() { font.media = 'all'; }
  if (font) {
    font.addEventListener('load', show);
    if (font.sheet) show();
  }
})();
