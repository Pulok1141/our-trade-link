/*!
 * Our Trade Link — real Excel files (.xlsx) made on the device, no internet and no outside library.
 * OTLXlsx.build([{ name, columns: [{ title, type: 'text'|'number'|'money'|'date', width }], rows: [[...]], totals: [...] }]) -> Uint8Array
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.OTLXlsx = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var crcTable = null;
  function crc32(bytes) {
    if (!crcTable) {
      crcTable = [];
      for (var n = 0; n < 256; n++) { var c = n; for (var k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; crcTable[n] = c >>> 0; }
    }
    var crc = 0xFFFFFFFF;
    for (var i = 0; i < bytes.length; i++) crc = crcTable[(crc ^ bytes[i]) & 255] ^ (crc >>> 8);
    return (crc ^ 0xFFFFFFFF) >>> 0;
  }

  /** ZIP with stored (not compressed) files; Excel, Google Sheets and phones all open it. */
  function zip(files) {
    var enc = new TextEncoder(), parts = [], central = [], offset = 0;
    var le = function (size, v) { var a = []; for (var i = 0; i < size; i++) { a.push(v & 255); v = Math.floor(v / 256); } return a; };
    files.forEach(function (f) {
      var name = enc.encode(f.name), data = enc.encode(f.text), crc = crc32(data);
      var meta = le(2, 20).concat(le(2, 0x0800), le(2, 0), le(2, 0), le(2, 0x5A21), le(4, crc), le(4, data.length), le(4, data.length), le(2, name.length), le(2, 0));
      var head = Uint8Array.from([0x50, 0x4B, 3, 4].concat(meta));
      parts.push(head, name, data);
      central.push(Uint8Array.from([0x50, 0x4B, 1, 2].concat(le(2, 20), meta, le(2, 0), le(2, 0), le(2, 0), le(4, 0), le(4, offset))), name);
      offset += head.length + name.length + data.length;
    });
    var size = central.reduce(function (a, p) { return a + p.length; }, 0);
    var end = Uint8Array.from([0x50, 0x4B, 5, 6, 0, 0, 0, 0].concat(le(2, files.length), le(2, files.length), le(4, size), le(4, offset), le(2, 0)));
    var all = parts.concat(central, [end]), out = new Uint8Array(offset + size + end.length), at = 0;
    all.forEach(function (p) { out.set(p, at); at += p.length; });
    return out;
  }

  function xml(s) {
    return String(s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function colName(i) { var s = ''; i++; while (i > 0) { var r = (i - 1) % 26; s = String.fromCharCode(65 + r) + s; i = Math.floor((i - 1) / 26); } return s; }
  /** 'YYYY-MM-DD' -> Excel day number */
  function serial(iso) { var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || ''); return m ? Math.round(Date.UTC(+m[1], +m[2] - 1, +m[3]) / 86400000) + 25569 : null; }

  // styles: 0 text, 1 header, 2 number, 3 money, 4 date, 5 total text, 6 total number, 7 total money
  var STYLES = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    '<numFmts count="3"><numFmt numFmtId="164" formatCode="#,##0.00"/><numFmt numFmtId="165" formatCode="dd/mm/yyyy"/><numFmt numFmtId="166" formatCode="#,##0.##"/></numFmts>' +
    '<fonts count="3"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>' +
    '<fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFC8102E"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFF3F3F3"/></patternFill></fill></fills>' +
    '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="8">' +
    '<xf fontId="0"/><xf fontId="1" fillId="2" applyFont="1" applyFill="1"/><xf fontId="0" numFmtId="166" applyNumberFormat="1"/><xf fontId="0" numFmtId="164" applyNumberFormat="1"/><xf fontId="0" numFmtId="165" applyNumberFormat="1"/>' +
    '<xf fontId="2" fillId="3" applyFont="1" applyFill="1"/><xf fontId="2" fillId="3" numFmtId="166" applyFont="1" applyFill="1" applyNumberFormat="1"/><xf fontId="2" fillId="3" numFmtId="164" applyFont="1" applyFill="1" applyNumberFormat="1"/>' +
    '</cellXfs></styleSheet>';

  function cell(ref, value, type, total) {
    if (value == null || value === '') return total ? '<c r="' + ref + '" s="5"/>' : '';
    if ((type === 'number' || type === 'money') && isFinite(value)) return '<c r="' + ref + '" s="' + ((type === 'money' ? 3 : 2) + (total ? 4 : 0)) + '"><v>' + Number(value) + '</v></c>';
    if (type === 'date') { var d = serial(value); if (d != null) return '<c r="' + ref + '" s="4"><v>' + d + '</v></c>'; }
    return '<c r="' + ref + '" t="inlineStr" s="' + (total ? 5 : 0) + '"><is><t xml:space="preserve">' + xml(value) + '</t></is></c>';
  }

  function sheetXml(sh) {
    var cols = sh.columns, rows = sh.rows, last = colName(cols.length - 1), n = 1;
    var body = '<row r="1">' + cols.map(function (c, i) { return '<c r="' + colName(i) + '1" t="inlineStr" s="1"><is><t xml:space="preserve">' + xml(c.title) + '</t></is></c>'; }).join('') + '</row>';
    rows.forEach(function (r) { n++; body += '<row r="' + n + '">' + cols.map(function (c, i) { return cell(colName(i) + n, r[i], c.type); }).join('') + '</row>'; });
    if (sh.totals && rows.length) { n++; body += '<row r="' + n + '">' + cols.map(function (c, i) { return cell(colName(i) + n, sh.totals[i], c.type, true); }).join('') + '</row>'; }
    var width = function (c, i) {
      if (c.width) return c.width;
      var w = String(c.title).length;
      rows.slice(0, 200).forEach(function (r) { w = Math.max(w, String(r[i] == null ? '' : r[i]).length); });
      return Math.min(46, Math.max(c.type === 'money' ? 14 : 10, w + 3));
    };
    return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
      '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>' +
      '<cols>' + cols.map(function (c, i) { return '<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + width(c, i) + '" customWidth="1"/>'; }).join('') + '</cols>' +
      '<sheetData>' + body + '</sheetData>' + (rows.length ? '<autoFilter ref="A1:' + last + (rows.length + 1) + '"/>' : '') + '</worksheet>';
  }

  function sheetNames(sheets) {
    var used = {};
    return sheets.map(function (s) {
      var name = String(s.name).replace(/[\[\]:*?\/\\]/g, ' ').trim().slice(0, 28) || 'Sheet', base = name, k = 2;
      while (used[name.toLowerCase()]) name = base + ' ' + k++;
      used[name.toLowerCase()] = true;
      return name;
    });
  }

  function build(sheets) {
    var names = sheetNames(sheets), H = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
    var R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships', M = 'application/vnd.openxmlformats-officedocument.spreadsheetml.';
    var files = [
      { name: '[Content_Types].xml', text: H + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="' + M + 'sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="' + M + 'styles+xml"/>' + sheets.map(function (s, i) { return '<Override PartName="/xl/worksheets/sheet' + (i + 1) + '.xml" ContentType="' + M + 'worksheet+xml"/>'; }).join('') + '</Types>' },
      { name: '_rels/.rels', text: H + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="' + R + '/officeDocument" Target="xl/workbook.xml"/></Relationships>' },
      { name: 'xl/workbook.xml', text: H + '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="' + R + '"><sheets>' + names.map(function (n, i) { return '<sheet name="' + xml(n) + '" sheetId="' + (i + 1) + '" r:id="rId' + (i + 1) + '"/>'; }).join('') + '</sheets></workbook>' },
      { name: 'xl/_rels/workbook.xml.rels', text: H + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' + sheets.map(function (s, i) { return '<Relationship Id="rId' + (i + 1) + '" Type="' + R + '/worksheet" Target="worksheets/sheet' + (i + 1) + '.xml"/>'; }).join('') + '<Relationship Id="rId' + (sheets.length + 1) + '" Type="' + R + '/styles" Target="styles.xml"/></Relationships>' },
      { name: 'xl/styles.xml', text: STYLES }
    ].concat(sheets.map(function (s, i) { return { name: 'xl/worksheets/sheet' + (i + 1) + '.xml', text: sheetXml(s) }; }));
    return zip(files);
  }

  return { build: build, zip: zip, crc32: crc32, colName: colName, serial: serial, MIME: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' };
});
