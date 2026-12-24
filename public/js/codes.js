/*!
 * Our Trade Link — QR codes and barcodes, made and read on the device (no internet, no outside library).
 *   OTLCodes.qr(text)            -> { size, get(x, y) }        QR code (any text up to about 660 letters)
 *   OTLCodes.qrSvg(text)         -> '<svg ...>'
 *   OTLCodes.barcodeSvg(text)    -> '<svg ...>'                EAN-13 / EAN-8 when it is one, otherwise Code 128
 *   OTLCodes.readLine(luma)      -> { text, format } or null   one row of a camera picture (brightness 0..255)
 *   OTLCodes.readImage(img)      -> { text, format } or null   { data, width, height } from a canvas
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.OTLCodes = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* =====================================================================
   * QR code (byte mode, error level M, versions 1-20)
   * ===================================================================== */

  var ECC = [0, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26];
  var BLOCKS = [0, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16];

  function rawModules(v) {
    var r = (16 * v + 128) * v + 64;
    if (v >= 2) { var a = Math.floor(v / 7) + 2; r -= (25 * a - 10) * a - 55; if (v >= 7) r -= 36; }
    return r;
  }
  function dataCodewords(v) { return Math.floor(rawModules(v) / 8) - ECC[v] * BLOCKS[v]; }

  function gfMul(x, y) { var z = 0; for (var i = 7; i >= 0; i--) { z = (z << 1) ^ ((z >>> 7) * 0x11D); z ^= ((y >>> i) & 1) * x; } return z & 255; }
  function rsDivisor(degree) {
    var r = [], i, j, k = 1;
    for (i = 0; i < degree - 1; i++) r.push(0);
    r.push(1);
    for (i = 0; i < degree; i++) { for (j = 0; j < r.length; j++) { r[j] = gfMul(r[j], k); if (j + 1 < r.length) r[j] ^= r[j + 1]; } k = gfMul(k, 2); }
    return r;
  }
  function rsRemainder(data, div) {
    var r = div.map(function () { return 0; });
    data.forEach(function (b) { var f = b ^ r.shift(); r.push(0); div.forEach(function (c, i) { r[i] ^= gfMul(c, f); }); });
    return r;
  }
  function alignPositions(v, size) {
    if (v === 1) return [];
    var n = Math.floor(v / 7) + 2, step = Math.floor((v * 8 + n * 3 + 5) / (n * 4 - 4)) * 2, r = [6];
    for (var pos = size - 7; r.length < n; pos -= step) r.splice(1, 0, pos);
    return r;
  }

  function qr(text) {
    var bytes = Array.from(new TextEncoder().encode(String(text)));
    var v = 1, lenBits;
    for (; v <= 20; v++) { lenBits = v < 10 ? 8 : 16; if (4 + lenBits + bytes.length * 8 <= dataCodewords(v) * 8) break; }
    if (v > 20) throw new Error('Too long for a QR code');
    var bits = [], put = function (val, n) { for (var i = n - 1; i >= 0; i--) bits.push((val >>> i) & 1); };
    put(4, 4); put(bytes.length, lenBits); bytes.forEach(function (b) { put(b, 8); });
    var cap = dataCodewords(v) * 8;
    put(0, Math.min(4, cap - bits.length));
    put(0, (8 - bits.length % 8) % 8);
    for (var pad = 0xEC; bits.length < cap; pad ^= 0xEC ^ 0x11) put(pad, 8);
    var data = [], i, j;
    for (i = 0; i < bits.length; i += 8) { var b = 0; for (j = 0; j < 8; j++) b = b << 1 | bits[i + j]; data.push(b); }

    // error correction, then the blocks are mixed together
    var raw = Math.floor(rawModules(v) / 8), nb = BLOCKS[v], el = ECC[v], shortN = nb - raw % nb, shortLen = Math.floor(raw / nb), div = rsDivisor(el), blocks = [], k = 0;
    for (i = 0; i < nb; i++) {
      var part = data.slice(k, k + shortLen - el + (i < shortN ? 0 : 1));
      k += part.length;
      var ecc = rsRemainder(part, div);
      if (i < shortN) part.push(0);
      blocks.push(part.concat(ecc));
    }
    var words = [];
    for (i = 0; i < blocks[0].length; i++) for (j = 0; j < blocks.length; j++) if (i !== shortLen - el || j >= shortN) words.push(blocks[j][i]);

    var size = v * 4 + 17, m = [], fixed = [];
    for (i = 0; i < size; i++) { m.push(new Array(size).fill(false)); fixed.push(new Array(size).fill(false)); }
    var set = function (x, y, dark) { m[y][x] = !!dark; fixed[y][x] = true; };
    for (i = 0; i < size; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
    [[3, 3], [size - 4, 3], [3, size - 4]].forEach(function (c) {
      for (var dy = -4; dy <= 4; dy++) for (var dx = -4; dx <= 4; dx++) { var d = Math.max(Math.abs(dx), Math.abs(dy)), xx = c[0] + dx, yy = c[1] + dy; if (xx >= 0 && xx < size && yy >= 0 && yy < size) set(xx, yy, d !== 2 && d !== 4); }
    });
    var al = alignPositions(v, size), an = al.length;
    al.forEach(function (ax, ai) { al.forEach(function (ay, aj) {
      if ((ai === 0 && aj === 0) || (ai === 0 && aj === an - 1) || (ai === an - 1 && aj === 0)) return;
      for (var dy = -2; dy <= 2; dy++) for (var dx = -2; dx <= 2; dx++) set(ax + dx, ay + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
    }); });
    var format = function (mask) {
      var d = 0 << 3 | mask, rem = d, q; // level M = 00
      for (q = 0; q < 10; q++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
      var f = (d << 10 | rem) ^ 0x5412, bit = function (n) { return (f >>> n) & 1; };
      for (q = 0; q <= 5; q++) set(8, q, bit(q));
      set(8, 7, bit(6)); set(8, 8, bit(7)); set(7, 8, bit(8));
      for (q = 9; q < 15; q++) set(14 - q, 8, bit(q));
      for (q = 0; q < 8; q++) set(size - 1 - q, 8, bit(q));
      for (q = 8; q < 15; q++) set(8, size - 15 + q, bit(q));
      set(8, size - 8, true);
    };
    format(0);
    if (v >= 7) {
      var rem = v;
      for (i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1F25);
      var vb = v << 12 | rem;
      for (i = 0; i < 18; i++) { var a = size - 11 + i % 3, bb = Math.floor(i / 3), on = (vb >>> i) & 1; set(a, bb, on); set(bb, a, on); }
    }
    var at = 0;
    for (var right = size - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (var vert = 0; vert < size; vert++) for (j = 0; j < 2; j++) {
        var x = right - j, up = ((right + 1) & 2) === 0, y = up ? size - 1 - vert : vert;
        if (!fixed[y][x] && at < words.length * 8) { m[y][x] = ((words[at >>> 3] >>> (7 - (at & 7))) & 1) !== 0; at++; }
      }
    }
    var MASKS = [
      function (x, y) { return (x + y) % 2; }, function (x, y) { return y % 2; }, function (x) { return x % 3; }, function (x, y) { return (x + y) % 3; },
      function (x, y) { return (Math.floor(x / 3) + Math.floor(y / 2)) % 2; }, function (x, y) { return x * y % 2 + x * y % 3; },
      function (x, y) { return (x * y % 2 + x * y % 3) % 2; }, function (x, y) { return ((x + y) % 2 + x * y % 3) % 2; }
    ];
    var apply = function (n) { for (var y = 0; y < size; y++) for (var x = 0; x < size; x++) if (!fixed[y][x] && MASKS[n](x, y) === 0) m[y][x] = !m[y][x]; };
    var best = 0, low = Infinity;
    for (i = 0; i < 8; i++) { apply(i); format(i); var p = penalty(m, size); if (p < low) { low = p; best = i; } apply(i); }
    apply(best); format(best);
    return { size: size, version: v, mask: best, get: function (x, y) { return y >= 0 && y < size && x >= 0 && x < size && m[y][x]; } };
  }

  function penalty(m, size) {
    var p = 0, dark = 0, x, y;
    var line = function (get) {
      var run = 0, prev = null, s = '';
      for (var i = 0; i < size; i++) {
        var c = get(i); s += c ? '1' : '0';
        if (c === prev) { run++; if (run === 5) p += 3; else if (run > 5) p++; } else { run = 1; prev = c; }
      }
      var re = /(?=(10111010000|00001011101))/g;
      while (re.exec(s)) { p += 40; re.lastIndex++; }
    };
    for (y = 0; y < size; y++) line(function (i) { return m[y][i]; });
    for (x = 0; x < size; x++) line(function (i) { return m[i][x]; });
    for (y = 0; y < size; y++) for (x = 0; x < size; x++) {
      if (m[y][x]) dark++;
      if (y + 1 < size && x + 1 < size && m[y][x] === m[y][x + 1] && m[y][x] === m[y + 1][x] && m[y][x] === m[y + 1][x + 1]) p += 3;
    }
    return p + Math.max(0, Math.ceil(Math.abs(dark * 20 - size * size * 10) / (size * size)) - 1) * 10;
  }

  /** Always black on white, whatever the theme: phone cameras need the contrast and the white edge. */
  function qrSvg(text, opts) {
    opts = opts || {};
    var q = qr(text), edge = opts.edge == null ? 4 : opts.edge, n = q.size + edge * 2, path = '';
    for (var y = 0; y < q.size; y++) {
      for (var x = 0; x < q.size; x++) {
        if (!q.get(x, y)) continue;
        var w = 1; while (q.get(x + w, y)) w++;
        path += 'M' + (x + edge) + ' ' + (y + edge) + 'h' + w + 'v1h-' + w + 'z';
        x += w - 1;
      }
    }
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + n + ' ' + n + '" shape-rendering="crispEdges" role="img" aria-label="' + (opts.label || 'QR') + '"><rect width="' + n + '" height="' + n + '" fill="#fff"/><path d="' + path + '" fill="#000"/></svg>';
  }

  /* =====================================================================
   * Barcodes
   * ===================================================================== */

  var EAN_L = ['3211', '2221', '2122', '1411', '1132', '1231', '1114', '1312', '1213', '3112'];
  var EAN_G = EAN_L.map(function (s) { return s.split('').reverse().join(''); });
  var PARITY = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'];
  var C128 = ('212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 112232 122132 122231 113222 123122 123221 223211 221132 221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 ' +
    '212123 212321 232121 111323 131123 131321 112313 132113 132311 211313 231113 231311 112133 112331 132131 113123 113321 133121 313121 211331 231131 213113 213311 213131 311123 311321 331121 312113 312311 332111 ' +
    '314111 221411 431111 111224 111422 121124 121421 141122 141221 112214 112412 122114 122411 142112 142211 241211 221114 413111 241112 134111 111242 121142 121241 114212 124112 124211 411212 421112 421211 212141 ' +
    '214121 412121 111143 111341 131141 114113 114311 411113 411311 113141 114131 311141 411131 211412 211214 211232 2331112').split(' ');

  function eanCheck(d) { var s = 0; for (var i = d.length - 1, w = 3; i >= 0; i--, w = 4 - w) s += Number(d.charAt(i)) * w; return String((10 - s % 10) % 10); }
  function isEan(code) { return /^(\d{8}|\d{12}|\d{13})$/.test(code) && eanCheck(code.slice(0, -1)) === code.slice(-1); }

  /** A code of our own for goods without a printed one. "20..." is the range kept for use inside a shop. */
  function ownCode(n) { var d = '20' + ('0000000000' + Math.abs(Math.floor(n)) % 1e10).slice(-10); return d + eanCheck(d); }

  /** Bar and gap widths, starting with a bar. */
  function barcode(text) {
    text = String(text).trim();
    if (isEan(text)) {
      if (text.length === 12) text = '0' + text;
      var w = '111', i;
      if (text.length === 8) {
        for (i = 0; i < 4; i++) w += EAN_L[+text[i]];
        w += '11111';
        for (i = 4; i < 8; i++) w += EAN_L[+text[i]];
        return { format: 'ean8', text: text, widths: w + '111' };
      }
      var par = PARITY[+text[0]];
      for (i = 1; i < 7; i++) w += (par[i - 1] === 'L' ? EAN_L : EAN_G)[+text[i]];
      w += '11111';
      for (i = 7; i < 13; i++) w += EAN_L[+text[i]];
      return { format: 'ean13', text: text, widths: w + '111' };
    }
    var t = text.replace(/[^\x20-\x7e]/g, '');
    if (!t) return null;
    var codes = /^\d{4,}$/.test(t) && t.length % 2 === 0 ? [105].concat(t.match(/../g).map(Number)) : [104].concat(t.split('').map(function (c) { return c.charCodeAt(0) - 32; }));
    var sum = codes[0];
    codes.forEach(function (c, i) { if (i) sum += c * i; });
    return { format: 'code128', text: t, widths: codes.concat([sum % 103, 106]).map(function (c) { return C128[c]; }).join('') };
  }

  function barcodeSvg(text, opts) {
    opts = opts || {};
    var b = barcode(text);
    if (!b) return '';
    var h = opts.height || 40, x = 10, path = '';
    b.widths.split('').forEach(function (w, i) { w = Number(w); if (i % 2 === 0) path += 'M' + x + ' 0h' + w + 'v' + h + 'h-' + w + 'z'; x += w; });
    x += 10;
    var label = opts.text === false ? '' : '<text x="' + x / 2 + '" y="' + (h + 11) + '" font-family="monospace" font-size="10" text-anchor="middle" fill="#000">' + b.text.replace(/&/g, '&amp;').replace(/</g, '&lt;') + '</text>';
    return '<svg xmlns="http://www.w3.org/2000/svg" class="barcode" viewBox="0 0 ' + x + ' ' + (h + (label ? 14 : 0)) + '" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#fff"/><path d="' + path + '" fill="#000"/>' + label + '</svg>';
  }

  /* ---------- reading ---------- */

  /** Black and white stripes of one row: list of widths, first one white. The limit follows light and shadow. */
  function stripes(luma) {
    var n = luma.length, win = Math.max(8, Math.floor(n / 12)), runs = [], cur = 0, start = 0, i;
    var lo = new Float32Array(Math.ceil(n / win) + 1), hi = new Float32Array(lo.length);
    for (i = 0; i < lo.length; i++) { lo[i] = 255; hi[i] = 0; }
    for (i = 0; i < n; i++) { var b = Math.floor(i / win); if (luma[i] < lo[b]) lo[b] = luma[i]; if (luma[i] > hi[b]) hi[b] = luma[i]; }
    var allLo = 255, allHi = 0;
    for (i = 0; i < lo.length; i++) { if (lo[i] < allLo) allLo = lo[i]; if (hi[i] > allHi) allHi = hi[i]; }
    if (allHi - allLo < 40) return null;
    var limit = function (at) {
      var c = Math.floor(at / win), l = 255, h = 0;
      for (var k = Math.max(0, c - 1); k <= Math.min(lo.length - 1, c + 1); k++) { if (lo[k] < l) l = lo[k]; if (hi[k] > h) h = hi[k]; }
      return h - l < (allHi - allLo) * 0.3 ? (allLo + allHi) / 2 : (l + h) / 2;
    };
    for (i = 0; i < n; i++) { var dark = luma[i] < limit(i) ? 1 : 0; if (dark !== cur) { runs.push(i - start); start = i; cur = dark; } }
    runs.push(n - start);
    return runs;
  }

  /** Nearest pattern for these runs, or -1 when none is close enough. */
  function nearest(runs, at, len, modules, table) {
    var sum = 0, i, best = -1, low = 0.22 * modules;
    for (i = 0; i < len; i++) sum += runs[at + i];
    if (!sum) return -1;
    var unit = sum / modules;
    for (var t = 0; t < table.length; t++) {
      if (table[t].length !== len) continue;
      var err = 0, worst = 0;
      for (i = 0; i < len; i++) { var e = Math.abs(runs[at + i] / unit - (table[t].charCodeAt(i) - 48)); err += e; if (e > worst) worst = e; }
      if (worst < 0.75 && err < low) { low = err; best = t; }
    }
    return best;
  }
  function guard(runs, at, len, unit) { for (var i = 0; i < len; i++) if (runs[at + i] < unit * 0.4 || runs[at + i] > unit * 1.8) return false; return true; }

  function readEan(runs, s, digits) {
    var half = digits / 2, total = 3 + half * 4 + 5 + half * 4 + 3, modules = 11 + digits * 7;
    if (s + total > runs.length) return null;
    var width = 0, i;
    for (i = 0; i < total; i++) width += runs[s + i];
    var unit = width / modules;
    if (runs[s - 1] < unit * 4 || !guard(runs, s, 3, unit) || !guard(runs, s + 3 + half * 4, 5, unit) || !guard(runs, s + total - 3, 3, unit)) return null;
    var left = '', par = '', right = '', d;
    var both = EAN_L.concat(EAN_G);
    for (i = 0; i < half; i++) { d = nearest(runs, s + 3 + i * 4, 4, 7, half === 6 ? both : EAN_L); if (d < 0) return null; left += d % 10; par += d < 10 ? 'L' : 'G'; }
    for (i = 0; i < half; i++) { d = nearest(runs, s + 8 + half * 4 + i * 4, 4, 7, EAN_L); if (d < 0) return null; right += d; }
    var code = left + right;
    if (half === 6) { var f = PARITY.indexOf(par); if (f < 0) return null; code = f + code; }
    return eanCheck(code.slice(0, -1)) === code.slice(-1) ? { text: code, format: half === 6 ? 'ean13' : 'ean8' } : null;
  }

  function read128(runs, s) {
    var c = nearest(runs, s, 6, 11, C128);
    if (c < 103 || c > 105) return null;
    var codes = [c], at = s + 6;
    while (at + 6 <= runs.length) {
      c = nearest(runs, at, 6, 11, C128);
      if (c < 0) { if (at + 7 <= runs.length && nearest(runs, at, 7, 13, C128) === 106) break; return null; }
      codes.push(c); at += 6;
      if (codes.length > 60) return null;
    }
    if (codes.length < 3) return null;
    var check = codes.pop(), sum = codes[0];
    codes.forEach(function (x, i) { if (i) sum += x * i; });
    if (sum % 103 !== check || at + 7 > runs.length) return null;
    var set = codes[0] === 105 ? 'C' : codes[0] === 104 ? 'B' : 'A', out = '', once = '';
    for (var i = 1; i < codes.length; i++) {
      var x = codes[i], mode = once || set; once = '';
      if (mode === 'C') { if (x < 100) out += (x < 10 ? '0' : '') + x; else if (x === 100) set = 'B'; else if (x === 101) set = 'A'; }
      else if (x < 64 || (mode === 'B' && x < 96)) out += String.fromCharCode(x + 32);
      else if (x < 96) out += String.fromCharCode(x - 64);
      else if (x === 98) once = mode === 'A' ? 'B' : 'A';
      else if (x === 99) set = 'C';
      else if (x === 100 && mode === 'A') set = 'B';
      else if (x === 101 && mode === 'B') set = 'A';
    }
    return out ? { text: out, format: 'code128' } : null;
  }

  function readRuns(runs) {
    for (var s = 1; s + 27 <= runs.length; s += 2) { // odd places are black
      var hit = readEan(runs, s, 12) || readEan(runs, s, 8) || (runs[s - 1] >= runs[s] * 2 ? read128(runs, s) : null);
      if (hit) return hit;
    }
    return null;
  }

  function readLine(luma) {
    var runs = stripes(luma);
    if (!runs || runs.length < 28) return null;
    var hit = readRuns(runs);
    if (hit) return hit;
    var back = runs.slice().reverse();
    if (runs.length % 2 === 0) back.unshift(0); // the picture ended on black
    return readRuns(back);
  }

  /** Rows from the middle outwards. Two rows must agree, so a smudge is never taken for a code. */
  function readImage(img) {
    var w = img.width, h = img.height, d = img.data, seen = {}, rows = 26;
    for (var k = 0; k < rows; k++) {
      var off = Math.ceil(k / 2) * (k % 2 ? 1 : -1), y = Math.round(h / 2 + off * h / (rows + 2));
      if (y < 1 || y >= h - 1) continue;
      var line = new Float32Array(w);
      for (var x = 0; x < w; x++) { // average of three rows takes away camera noise
        var sum = 0;
        for (var r = -1; r <= 1; r++) { var p = ((y + r) * w + x) * 4; sum += d[p] * 0.3 + d[p + 1] * 0.59 + d[p + 2] * 0.11; }
        line[x] = sum / 3;
      }
      var hit = readLine(line);
      if (!hit) continue;
      var key = hit.format + hit.text;
      if (seen[key]) return hit;
      seen[key] = true;
    }
    return null;
  }

  return { qr: qr, qrSvg: qrSvg, barcode: barcode, barcodeSvg: barcodeSvg, isEan: isEan, eanCheck: eanCheck, ownCode: ownCode, readLine: readLine, readImage: readImage, C128: C128 };
});
