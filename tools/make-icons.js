/*!
 * Generates the PNG app icons (favicon, PWA, Apple touch) from the OTL logo geometry.
 * Pure Node.js (zlib only) — no image libraries needed.   Run:  npm run icons
 * The shapes match public/icons/logo.svg exactly (64x64 design grid).
 */
'use strict';
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const OUT = path.join(__dirname, '..', 'public', 'icons');

/* ---------- PNG encoder ---------- */
const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function encodePng(w, h, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 4 + 1)] = 0;
    rgba.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0))
  ]);
}

/* ---------- geometry (64-unit grid) ---------- */
function inRoundRect(u, v, x, y, w, h, r) {
  if (u < x || v < y || u > x + w || v > y + h) return false;
  const dx = Math.max(x + r - u, 0, u - (x + w - r));
  const dy = Math.max(y + r - v, 0, v - (y + h - r));
  return dx * dx + dy * dy <= r * r;
}
function inRect(u, v, x, y, w, h) { return u >= x && v >= y && u <= x + w && v <= y + h; }
function inEllipse(u, v, cx, cy, rx, ry) { const a = (u - cx) / rx, b = (v - cy) / ry; return a * a + b * b <= 1; }
function lerp(a, b, t) { return a + (b - a) * t; }
const RED_TOP = [0xff, 0x3a, 0x4c], RED_BOT = [0xc0, 0x10, 0x1f];
function red(v, y0, y1) { const t = Math.min(1, Math.max(0, (v - y0) / (y1 - y0))); return RED_TOP.map((c, i) => lerp(c, RED_BOT[i], t)); }

/** Returns [r,g,b,a] (0..255, a 0..1) of the logo at point (u,v). */
function logoAt(u, v, fullBleed) {
  let col = [0, 0, 0], a = 0;
  const over = (c, alpha) => { col = col.map((x, i) => x * (1 - alpha) + c[i] * alpha); a = a + alpha * (1 - a); };
  const tile = fullBleed || inRoundRect(u, v, 0, 0, 64, 64, 14);
  if (!tile) return [0, 0, 0, 0];
  over([0x0b, 0x0b, 0x0d], 1);
  if (!fullBleed && !inRoundRect(u, v, 1.5, 1.5, 61, 61, 12.5)) over([255, 255, 255], 0.14);
  if (inEllipse(u, v, 17, 32, 9, 12) && !inEllipse(u, v, 17, 32, 5, 8)) over(red(v, 20, 44), 1);
  if (inRect(u, v, 28.5, 20, 13, 4) || inRect(u, v, 33, 20, 4, 24)) over([255, 255, 255], 1);
  if (inRect(u, v, 44, 20, 4, 24) || inRect(u, v, 44, 40, 12, 4)) over([255, 255, 255], 1);
  if (inRoundRect(u, v, 8, 49, 48, 3, 1.5)) over(red(v, 47, 54), 1);
  return [col[0], col[1], col[2], a];
}

/**
 * size: output px. scale: logo size relative to canvas (1 = edge to edge).
 * fullBleed: square black background (maskable / Apple icons).
 */
function render(size, scale, fullBleed) {
  const SS = 5;
  const buf = Buffer.alloc(size * size * 4);
  const pad = (1 - scale) / 2;
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let r = 0, g = 0, b = 0, al = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const fx = (px + (sx + 0.5) / SS) / size, fy = (py + (sy + 0.5) / SS) / size;
          const u = ((fx - pad) / scale) * 64, v = ((fy - pad) / scale) * 64;
          let c;
          if (fullBleed && (u < 0 || v < 0 || u > 64 || v > 64)) c = [0x0b, 0x0b, 0x0d, 1];
          else c = logoAt(u, v, fullBleed);
          r += c[0] * c[3]; g += c[1] * c[3]; b += c[2] * c[3]; al += c[3];
        }
      }
      const i = (py * size + px) * 4;
      const n = SS * SS;
      buf[i] = al ? Math.round(r / al) : 0;
      buf[i + 1] = al ? Math.round(g / al) : 0;
      buf[i + 2] = al ? Math.round(b / al) : 0;
      buf[i + 3] = Math.round((al / n) * 255);
    }
  }
  return encodePng(size, size, buf);
}

fs.mkdirSync(OUT, { recursive: true });
const jobs = [
  ['icon-32.png', 32, 1, false],
  ['icon-192.png', 192, 1, false],
  ['icon-512.png', 512, 1, false],
  ['icon-maskable-512.png', 512, 0.78, true],
  ['apple-touch-icon.png', 180, 0.86, true]
];
for (const [name, size, scale, full] of jobs) {
  const png = render(size, scale, full);
  fs.writeFileSync(path.join(OUT, name), png);
  console.log('wrote', name, png.length, 'bytes');
}

// Windows icon (desktop shortcut / launcher): an .ico that holds PNG images, one per size.
const icoSizes = [16, 24, 32, 48, 64, 128, 256];
const icoPngs = icoSizes.map((s) => render(s, 1, false));
const header = Buffer.alloc(6 + 16 * icoSizes.length);
header.writeUInt16LE(0, 0);
header.writeUInt16LE(1, 2); // type: icon
header.writeUInt16LE(icoSizes.length, 4);
let offset = header.length;
icoSizes.forEach((s, i) => {
  const e = 6 + 16 * i;
  header.writeUInt8(s >= 256 ? 0 : s, e);     // width (0 means 256)
  header.writeUInt8(s >= 256 ? 0 : s, e + 1); // height
  header.writeUInt8(0, e + 2);                // palette colours
  header.writeUInt8(0, e + 3);                // reserved
  header.writeUInt16LE(1, e + 4);             // colour planes
  header.writeUInt16LE(32, e + 6);            // bits per pixel
  header.writeUInt32LE(icoPngs[i].length, e + 8);
  header.writeUInt32LE(offset, e + 12);
  offset += icoPngs[i].length;
});
const ico = Buffer.concat([header, ...icoPngs]);
fs.writeFileSync(path.join(OUT, 'otl.ico'), ico);
console.log('wrote otl.ico', ico.length, 'bytes');
