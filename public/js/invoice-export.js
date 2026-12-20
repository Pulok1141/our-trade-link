/*!
 * Our Trade Link — Invoice download (PDF and PNG), fully offline.
 *
 * The invoice is drawn on a canvas (so Bangla text is shaped correctly by the browser's own
 * fonts) and then saved either as a PNG picture or wrapped into a real one-page PDF file.
 * No libraries and no internet needed.
 */
(function (root) {
  'use strict';

  var W = 1240;          // A4 width at 150 dpi
  var A4_H = 1754;       // A4 height at 150 dpi
  var M = 80;            // page margin
  var RED = '#e5172a', INK = '#111114', GREY = '#5b5b66', LIGHT = '#8a8a94', LINE = '#e3e3e8';

  /* ---------------- PDF writer (one page, one JPEG image) ---------------- */

  function pdfFromJpeg(jpeg, imgW, imgH, title) {
    var enc = new TextEncoder();
    var parts = [], offsets = [], length = 0;
    function add(x) { var b = typeof x === 'string' ? enc.encode(x) : x; parts.push(b); length += b.length; }
    function obj(n, body) { offsets[n] = length; add(n + ' 0 obj\n' + body + '\nendobj\n'); }
    var pageW = 595.28;
    var pageH = Math.round(pageW * imgH / imgW * 100) / 100;
    var safeTitle = String(title || 'Invoice').replace(/[^\x20-\x7e]/g, '').replace(/([\\()])/g, '\\$1');
    var d = new Date();
    var p2 = function (n) { return (n < 10 ? '0' : '') + n; };
    var stamp = 'D:' + d.getFullYear() + p2(d.getMonth() + 1) + p2(d.getDate()) + p2(d.getHours()) + p2(d.getMinutes()) + p2(d.getSeconds());

    add('%PDF-1.4\n%\u00e2\u00e3\u00cf\u00d3\n');
    obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
    obj(2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
    obj(3, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + pageW + ' ' + pageH + '] ' +
      '/Resources << /XObject << /Im0 4 0 R >> /ProcSet [/PDF /ImageC] >> /Contents 5 0 R >>');
    offsets[4] = length;
    add('4 0 obj\n<< /Type /XObject /Subtype /Image /Width ' + imgW + ' /Height ' + imgH +
      ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' + jpeg.length + ' >>\nstream\n');
    add(jpeg);
    add('\nendstream\nendobj\n');
    var content = 'q\n' + pageW + ' 0 0 ' + pageH + ' 0 0 cm\n/Im0 Do\nQ\n';
    obj(5, '<< /Length ' + enc.encode(content).length + ' >>\nstream\n' + content + 'endstream');
    obj(6, '<< /Title (' + safeTitle + ') /Producer (Our Trade Link) /Creator (Our Trade Link) /CreationDate (' + stamp + ') >>');
    var xref = length;
    var x = 'xref\n0 7\n0000000000 65535 f \n';
    for (var i = 1; i <= 6; i++) x += String(offsets[i]).padStart(10, '0') + ' 00000 n \n';
    add(x + 'trailer\n<< /Size 7 /Root 1 0 R /Info 6 0 R >>\nstartxref\n' + xref + '\n%%EOF\n');

    var out = new Uint8Array(length), pos = 0;
    parts.forEach(function (b) { out.set(b, pos); pos += b.length; });
    return out;
  }

  if (typeof module === 'object' && module.exports) {
    module.exports = { pdfFromJpeg: pdfFromJpeg };
    return;
  }

  /* ---------------- drawing ---------------- */

  function fontStack(lang) {
    return lang === 'bn'
      ? '"Hind Siliguri", "Noto Sans Bengali", "Nirmala UI", "Vrinda", "Inter", "Segoe UI", sans-serif'
      : '"Inter", "Segoe UI", "Hind Siliguri", "Nirmala UI", Arial, sans-serif';
  }

  function loadFonts() {
    if (!document.fonts || !document.fonts.load) return Promise.resolve();
    var wanted = ['400 24px "Inter"', '700 24px "Inter"', '400 24px "Hind Siliguri"', '700 24px "Hind Siliguri"'];
    var all = Promise.all(wanted.map(function (f) { return document.fonts.load(f).catch(function () { /* offline: system font */ }); }));
    return Promise.race([all, new Promise(function (r) { setTimeout(r, 2500); })]);
  }

  function Painter(ctx, lang, draw) {
    var family = fontStack(lang);
    function font(size, weight) { ctx.font = (weight || 400) + ' ' + size + 'px ' + family; }
    function fit(str, maxW) {
      str = String(str == null ? '' : str);
      if (!maxW || ctx.measureText(str).width <= maxW) return str;
      while (str.length > 1 && ctx.measureText(str + '…').width > maxW) str = str.slice(0, -1);
      return str + '…';
    }
    return {
      text: function (str, x, y, o) {
        o = o || {};
        font(o.size || 24, o.weight);
        var s = fit(str, o.maxWidth);
        if (!draw) return ctx.measureText(s).width;
        ctx.fillStyle = o.color || INK;
        ctx.textAlign = o.align || 'left';
        if ('letterSpacing' in ctx) ctx.letterSpacing = o.spacing ? o.spacing + 'px' : '0px';
        ctx.fillText(s, x, y);
        if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
        return ctx.measureText(s).width;
      },
      wrap: function (str, maxW, size, weight) {
        font(size, weight);
        var words = String(str || '').split(/\s+/), lines = [], line = '';
        words.forEach(function (w) {
          var test = line ? line + ' ' + w : w;
          if (ctx.measureText(test).width > maxW && line) { lines.push(line); line = w; } else line = test;
        });
        if (line) lines.push(line);
        return lines;
      },
      rect: function (x, y, w, h, color, r) {
        if (!draw) return;
        ctx.fillStyle = color;
        ctx.beginPath();
        if (r && ctx.roundRect) ctx.roundRect(x, y, w, h, r); else ctx.rect(x, y, w, h);
        ctx.fill();
      },
      line: function (x1, y1, x2, y2, color, width) {
        if (!draw) return;
        ctx.strokeStyle = color; ctx.lineWidth = width || 1;
        ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
      },
      logo: function (x, y, size) {
        if (!draw) return;
        ctx.save();
        ctx.translate(x, y);
        ctx.scale(size / 64, size / 64);
        var g = ctx.createLinearGradient(0, 0, 0, 64);
        g.addColorStop(0, '#ff3a4c'); g.addColorStop(1, '#c0101f');
        ctx.fillStyle = '#0b0b0d';
        ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(0, 0, 64, 64, 14); else ctx.rect(0, 0, 64, 64); ctx.fill();
        ctx.strokeStyle = g; ctx.lineWidth = 4;
        ctx.beginPath(); ctx.ellipse(17, 32, 7, 10, 0, 0, Math.PI * 2); ctx.stroke();
        ctx.fillStyle = '#ffffff';
        ctx.fill(new Path2D('M28.5 20h13v4h-4.5v20h-4V24h-4.5z'));
        ctx.fill(new Path2D('M44 20h4v20h8v4H44z'));
        ctx.fillStyle = g;
        ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(8, 49, 48, 3, 1.5); else ctx.rect(8, 49, 48, 3); ctx.fill();
        ctx.restore();
      }
    };
  }

  /** Draws the whole invoice; returns the height used. With draw=false it only measures. */
  function layout(ctx, m, draw) {
    var P = Painter(ctx, m.lang, draw);
    var right = W - M, y;

    if (draw) {
      var top = ctx.createLinearGradient(0, 0, W, 0);
      top.addColorStop(0, '#a50d1b'); top.addColorStop(0.5, RED); top.addColorStop(1, '#a50d1b');
      ctx.fillStyle = top; ctx.fillRect(0, 0, W, 14);
    }

    // shop (left)
    P.logo(M, 66, 116);
    var sx = M + 142;
    P.text(m.shop.name, sx, 112, { size: 44, weight: 700, maxWidth: 560 });
    P.text(m.shop.tagline, sx, 148, { size: 23, weight: 600, color: RED, maxWidth: 560 });
    var ly = 182;
    m.shop.lines.forEach(function (l) { P.text(l, sx, ly, { size: 21, color: GREY, maxWidth: 560 }); ly += 30; });
    var leftBottom = Math.max(66 + 116, ly - 14);

    // title + meta (right)
    P.text(m.title, right, 114, { size: 50, weight: 800, color: RED, align: 'right', spacing: 3, maxWidth: 420 });
    var my = 166;
    m.meta.forEach(function (r) {
      P.text(r[0], right - 250, my, { size: 21, color: LIGHT, align: 'right', maxWidth: 200 });
      P.text(r[1], right, my, { size: 22, weight: 700, align: 'right', maxWidth: 240 });
      my += 36;
    });
    y = Math.max(leftBottom, my - 20) + 30;
    P.line(M, y, right, y, INK, 3);

    // party box
    y += 32;
    var partyH = 104 + m.party.lines.length * 32;
    P.rect(M, y, right - M, partyH, '#f4f4f6', 16);
    P.rect(M, y, 8, partyH, RED, 4);
    P.text(m.partyLabel, M + 34, y + 40, { size: 19, weight: 700, color: LIGHT, spacing: 1.5 });
    P.text(m.party.name, M + 34, y + 82, { size: 33, weight: 700, maxWidth: right - M - 70 });
    var py = y + 118;
    m.party.lines.forEach(function (l) { P.text(l, M + 34, py, { size: 22, color: GREY, maxWidth: right - M - 70 }); py += 32; });
    y += partyH + 32;

    // items table
    var cSL = M + 24, cName = M + 96, cQty = right - 470, cRate = right - 250, cAmt = right - 24;
    P.rect(M, y, right - M, 60, INK, 10);
    P.text(m.columns[0], cSL, y + 39, { size: 21, weight: 700, color: '#fff' });
    P.text(m.columns[1], cName, y + 39, { size: 21, weight: 700, color: '#fff' });
    P.text(m.columns[2], cQty, y + 39, { size: 21, weight: 700, color: '#fff', align: 'right' });
    P.text(m.columns[3], cRate, y + 39, { size: 21, weight: 700, color: '#fff', align: 'right' });
    P.text(m.columns[4], cAmt, y + 39, { size: 21, weight: 700, color: '#fff', align: 'right' });
    y += 60;
    m.items.forEach(function (it, i) {
      if (i % 2 === 1) P.rect(M, y, right - M, 58, '#fafafb');
      P.text(it.sl, cSL, y + 38, { size: 22, color: GREY });
      P.text(it.name, cName, y + 38, { size: 23, weight: 600, maxWidth: cQty - cName - 230 });
      P.text(it.qty, cQty, y + 38, { size: 22, align: 'right', maxWidth: 220 });
      P.text(it.rate, cRate, y + 38, { size: 22, align: 'right', maxWidth: 200 });
      P.text(it.amount, cAmt, y + 38, { size: 22, weight: 700, align: 'right', maxWidth: 220 });
      y += 58;
      P.line(M, y, right, y, LINE, 1.5);
    });

    // notes (left) + totals (right)
    y += 30;
    var tx = right - 480, tw = 480, ty = y;
    m.totals.forEach(function (r) {
      if (r.cls === 'sep') { P.line(tx, ty + 10, right, ty + 10, LINE, 2); ty += 22; return; }
      if (r.cls === 'grand') {
        P.rect(tx, ty, tw, 60, INK, 10);
        P.text(r.label, tx + 20, ty + 40, { size: 24, weight: 700, color: '#fff', maxWidth: 240 });
        P.text(r.value, right - 20, ty + 40, { size: 27, weight: 800, color: '#fff', align: 'right', maxWidth: 220 });
        ty += 70;
        return;
      }
      var color = r.cls === 'due' ? RED : INK, weight = r.cls === 'due' || r.cls === 'strong' ? 700 : 400;
      P.text(r.label, tx + 20, ty + 34, { size: 22, color: r.cls ? color : GREY, weight: weight, maxWidth: 260 });
      P.text(r.value, right - 20, ty + 34, { size: 23, color: color, weight: weight === 700 ? 800 : 600, align: 'right', maxWidth: 220 });
      ty += 48;
    });
    var nx = M, nw = tx - M - 50, ny = y + 10;
    if (m.note) {
      P.text(m.noteLabel, nx, ny + 20, { size: 19, weight: 700, color: LIGHT, spacing: 1.5 });
      ny += 52;
      P.wrap(m.note, nw, 22).slice(0, 8).forEach(function (l) { P.text(l, nx, ny, { size: 22, color: GREY }); ny += 32; });
      ny += 12;
    }
    P.wrap(m.thanks, nw, 23, 600).slice(0, 3).forEach(function (l) { P.text(l, nx, ny + 24, { size: 23, weight: 600, color: INK }); ny += 34; });
    y = Math.max(ty, ny + 30) + 100;

    // signatures
    var sw = 340;
    P.line(M, y, M + sw, y, '#9a9aa3', 2);
    P.line(right - sw, y, right, y, '#9a9aa3', 2);
    P.text(m.signs[0], M + sw / 2, y + 36, { size: 20, color: GREY, align: 'center', maxWidth: sw });
    P.text(m.signs[1], right - sw / 2, y + 36, { size: 20, color: GREY, align: 'center', maxWidth: sw });
    y += 90;

    // footer
    P.line(M, y, right, y, LINE, 2);
    P.text(m.footer, W / 2, y + 40, { size: 19, color: LIGHT, align: 'center', maxWidth: right - M });
    return y + 70;
  }

  function render(model) {
    return loadFonts().then(function () {
      var probe = document.createElement('canvas').getContext('2d');
      var h = Math.max(A4_H, Math.ceil(layout(probe, model, false)));
      var canvas = document.createElement('canvas');
      canvas.width = W; canvas.height = h;
      var ctx = canvas.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, W, h);
      layout(ctx, model, true);
      return canvas;
    });
  }

  function canvasBlob(canvas, type, quality) {
    return new Promise(function (resolve, reject) {
      if (canvas.toBlob) {
        canvas.toBlob(function (b) { if (b) resolve(b); else reject(new Error('export_failed')); }, type, quality);
      } else {
        var bin = atob(canvas.toDataURL(type, quality).split(',')[1]);
        var bytes = new Uint8Array(bin.length);
        for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        resolve(new Blob([bytes], { type: type }));
      }
    });
  }

  function pdfBlob(model, title) {
    return render(model).then(function (canvas) {
      return canvasBlob(canvas, 'image/jpeg', 0.93).then(function (jpg) { return jpg.arrayBuffer(); }).then(function (buf) {
        return new Blob([pdfFromJpeg(new Uint8Array(buf), canvas.width, canvas.height, title)], { type: 'application/pdf' });
      });
    });
  }

  function pngBlob(model) {
    return render(model).then(function (canvas) { return canvasBlob(canvas, 'image/png'); });
  }

  root.OTLInvoiceExport = { render: render, pdfBlob: pdfBlob, pngBlob: pngBlob, pdfFromJpeg: pdfFromJpeg };
})(typeof self !== 'undefined' ? self : this);
