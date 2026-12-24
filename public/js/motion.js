/*!
 * Our Trade Link — small animations (the look itself is in styles.css, "motion")
 * Figures are always correct: an animation that cannot run (hidden tab, "reduce motion" switched on) shows the final value at once.
 */
(function (root) {
  'use strict';
  function calm() { return !root.requestAnimationFrame || document.hidden || (root.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches); }

  /** A page was opened: its cards slide in and its big figures count up. */
  function enter(main) {
    var fab = document.querySelector('.fab');
    if (fab) fab.classList.remove('away');
    lastY = 0;
    if (calm()) return;
    main.classList.remove('page-enter');
    void main.offsetWidth; // start the animation again
    main.classList.add('page-enter');
    clearTimeout(enter.timer);
    enter.timer = setTimeout(function () { main.classList.remove('page-enter'); }, 1100);
    main.querySelectorAll('.hero-value [data-kpi], .kpi-value').forEach(countUp);
  }

  function countUp(el) {
    var U = root.OTLUI, C = root.OTLCalc, html = el.innerHTML, text = el.textContent.trim();
    if (el.children.length || !/^[-−]?\s*৳?\s*[\d০-৯][\d০-৯,]*(\.[\d০-৯]+)?$/.test(text)) return;
    var to = C.parseNumber(text.replace(/[৳\s]/g, '').replace('−', '-'));
    if (!isFinite(to) || Math.abs(to) < 5) return;
    var fmt = text.indexOf('৳') >= 0 ? U.money : U.num, start = 0, over = false, shown = '';
    var end = function () { if (over) return; over = true; if (el.innerHTML === shown) el.innerHTML = html; };
    var step = function (now) {
      if (over) return;
      if (!start) start = now;
      var p = Math.min(1, (now - start) / 650), v = to * (1 - Math.pow(1 - p, 3));
      if (p >= 1) return end();
      if (shown && el.innerHTML !== shown) { over = true; return; } // new data arrived meanwhile
      el.textContent = fmt(Math.round(v));
      shown = el.innerHTML;
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
    setTimeout(end, 900); // also when the tab was hidden half-way
  }

  function read(main) { var m = {}; main.querySelectorAll('[data-kpi]').forEach(function (e) { if (e.dataset.kpi) m[e.dataset.kpi] = e.textContent; }); return m; }

  /** A figure that changed while the page was open lights up for a moment. */
  function flash(main, before) {
    if (calm()) return;
    main.querySelectorAll('[data-kpi]').forEach(function (e) {
      var k = e.dataset.kpi, box = e.closest('.kpi, .hero-card') || e;
      if (!k || before[k] == null || before[k] === e.textContent) return;
      box.classList.add('just-changed');
      setTimeout(function () { box.classList.remove('just-changed'); }, 1300);
    });
  }

  document.addEventListener('pointerdown', function (e) {
    var b = e.target.closest && e.target.closest('.btn, .chip, .fab');
    if (!b || b.disabled || calm()) return;
    var r = b.getBoundingClientRect(), d = Math.max(r.width, r.height) * 2, i = document.createElement('i');
    i.className = 'ripple';
    i.style.cssText = 'width:' + d + 'px;height:' + d + 'px;left:' + (e.clientX - r.left - d / 2) + 'px;top:' + (e.clientY - r.top - d / 2) + 'px';
    b.appendChild(i);
    setTimeout(function () { i.remove(); }, 550);
  }, { passive: true });

  /* phones: the assistant button steps aside while scrolling down and comes back when scrolling up */
  var lastY = 0, waiting = false;
  root.addEventListener('scroll', function () {
    if (waiting) return;
    waiting = true;
    requestAnimationFrame(function () {
      waiting = false;
      var y = root.scrollY, fab = document.querySelector('.fab');
      if (Math.abs(y - lastY) < 8) return;
      if (fab) fab.classList.toggle('away', y > lastY && y > 60);
      lastY = y;
    });
  }, { passive: true });

  root.OTLMotion = { enter: enter, read: read, flash: flash };
})(typeof self !== 'undefined' ? self : this);
