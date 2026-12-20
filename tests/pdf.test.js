/* Invoice PDF writer: the file must be a valid PDF (correct byte offsets) holding the invoice picture. */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { pdfFromJpeg } = require('../public/js/invoice-export.js');

// Smallest possible JPEG-shaped payload: the PDF writer copies the bytes unchanged.
const fakeJpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 0x0a, 0x0d, 0xff, 0xd9]);

test('PDF has a correct cross-reference table and an untouched image stream', () => {
  const bytes = pdfFromJpeg(fakeJpeg, 1240, 1754, 'INV-000001 - Our Trade Link');
  const text = Buffer.from(bytes).toString('latin1');
  assert.ok(text.startsWith('%PDF-1.4\n'));
  assert.ok(text.trimEnd().endsWith('%%EOF'));
  const startxref = Number(/startxref\n(\d+)\n%%EOF/.exec(text)[1]);
  assert.equal(text.slice(startxref, startxref + 4), 'xref');
  const entries = text.slice(startxref).split('\n').slice(3, 9);
  entries.forEach((line, i) => {
    const off = Number(line.slice(0, 10));
    assert.equal(text.slice(off, off + String(i + 1).length + 6), (i + 1) + ' 0 obj', 'object ' + (i + 1));
  });
  // the image bytes are stored exactly, and the declared length matches
  const len = Number(/\/Length (\d+) >>\nstream\n/.exec(text)[1]);
  assert.equal(len, fakeJpeg.length);
  const start = text.indexOf('stream\n') + 7;
  assert.deepEqual(Array.from(bytes.slice(start, start + len)), Array.from(fakeJpeg));
  // page keeps the A4 shape of the picture
  const box = /\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/.exec(text);
  assert.equal(Number(box[1]), 595.28);
  assert.ok(Math.abs(Number(box[2]) - 841.89) < 0.5);
  assert.match(text, /\/Title \(INV-000001 - Our Trade Link\)/);
});

test('non-English or special characters in the title cannot break the file', () => {
  const text = Buffer.from(pdfFromJpeg(fakeJpeg, 100, 100, 'চালান (1) \\ test')).toString('latin1');
  assert.match(text, /\/Title \( \\\(1\\\) \\\\ test\)/);
});
