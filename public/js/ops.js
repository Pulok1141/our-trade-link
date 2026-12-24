/*!
 * Our Trade Link — deliveries by truck, barcode scanning and labels, credit limits
 */
(function (root) {
  'use strict';
  root.OTLViews = root.OTLViews || {};
  root.OTLViews.ops = function (H) {
    var C = H.C, S = H.S, U = H.U, I = root.OTLInsights, Q = root.OTLCodes;
    var t = H.t, T = H.T, esc = H.esc, icon = H.icon, money = H.money;
    var DL_FIELDS = ['status', 'date', 'truck', 'driver', 'phone', 'address'];
    var DL_TONE = { pending: 'b-amber', way: 'b-red', done: 'b-green' };

    /* =====================================================================
     * Deliveries (kept on the sale itself)
     * ===================================================================== */

    function dlBadge(status) { return '<span class="badge ' + DL_TONE[status] + '">' + icon(status === 'done' ? 'check' : 'truck') + T('dl_' + status) + '</span>'; }

    function deliveryFields(d) {
      d = d || {};
      return H.field('status', '<select class="input" name="dl_status">' + I.DELIVERY.map(function (s) { return '<option value="' + s + '"' + (d.status === s ? ' selected' : '') + '>' + T('dl_' + s) + '</option>'; }).join('') + '</select>') +
        H.field('dl_date', '<input class="input" type="date" name="dl_date" value="' + esc(d.date || '') + '">') +
        H.field('dl_truck', '<input class="input" name="dl_truck" maxlength="40" value="' + esc(d.truck || '') + '" placeholder="' + T('dl_truck_ph') + '">') +
        H.field('dl_driver', '<input class="input" name="dl_driver" maxlength="60" value="' + esc(d.driver || '') + '">') +
        H.field('dl_phone', '<input class="input" name="dl_phone" inputmode="tel" maxlength="20" value="' + esc(d.phone || '') + '" placeholder="01XXXXXXXXX">') +
        H.field('dl_address', '<input class="input" name="dl_address" maxlength="160" value="' + esc(d.address || '') + '">');
    }

    /** What is saved on the sale. */
    function cleanDelivery(d) {
      var out = {};
      DL_FIELDS.forEach(function (k) { var v = String(d[k] == null ? '' : d[k]).trim(); if (v) out[k] = v; });
      if (I.DELIVERY.indexOf(out.status) < 0) out.status = 'pending';
      if (out.status === 'done') out.doneOn = d.doneOn || H.today();
      return out;
    }

    function setDelivery(saleId, change) {
      var s = S.get('sales', saleId);
      if (!s) return;
      S.save('sales', Object.assign({}, s, { delivery: change ? cleanDelivery(Object.assign({}, s.delivery, change)) : undefined }));
    }

    function deliveryModal(saleId) {
      var s = S.get('sales', saleId);
      if (!s) return;
      var c = S.getRaw('customers', s.customerId) || {}, d = s.delivery || { status: 'pending', date: H.today(), address: c.address || '' };
      U.modal({
        title: t('dl_title') + ' — ' + (s.no || ''),
        body: '<form class="grid g-2" data-dlform novalidate autocomplete="off">' + deliveryFields(d) + '<button type="submit" hidden></button></form>',
        footer: (s.delivery ? '<button type="button" class="btn btn-ghost danger" data-none>' + icon('trash') + T('dl_remove') + '</button>' : '<button type="button" class="btn btn-ghost" data-close>' + T('cancel') + '</button>') + '<button type="button" class="btn btn-primary" data-save>' + icon('check') + T('save') + '</button>',
        onMount: function (el, close) {
          var f = el.querySelector('[data-dlform]');
          function submit(e) {
            if (e) e.preventDefault();
            var v = {};
            DL_FIELDS.forEach(function (k) { v[k] = f['dl_' + k].value; });
            setDelivery(saleId, v);
            U.toast(t('dl_saved'));
            close();
          }
          f.addEventListener('submit', submit);
          el.querySelector('[data-save]').addEventListener('click', submit);
          var none = el.querySelector('[data-none]');
          if (none) none.addEventListener('click', function () { setDelivery(saleId, null); close(); });
        }
      });
    }

    function deliverySlip(s) {
      var c = S.getRaw('customers', s.customerId) || { name: '—' }, d = s.delivery || {}, sh = H.shop();
      var row = function (k, v) { return v ? '<tr><td>' + T(k) + '</td><td>' + esc(v) + '</td></tr>' : ''; };
      return '<div class="invoice">' + H.printHeader('dl_slip_title', '<table class="inv-meta-t">' + row('invoice_no', s.no) + row('date', U.date(d.date || s.date)) + row('dl_truck', d.truck) + row('dl_driver', d.driver) + row('dl_phone', d.phone) + '</table>') +
        '<div class="inv-party"><div class="inv-label">' + T('dl_to') + '</div><div class="inv-pname">' + esc(c.name) + '</div>' + (c.phone ? '<div>' + T('phone') + ': ' + esc(c.phone) + '</div>' : '') + '<div>' + T('address') + ': ' + esc(d.address || c.address || '—') + '</div></div>' +
        '<table class="inv-items"><thead><tr><th>' + T('sl') + '</th><th>' + T('product') + '</th><th class="r">' + T('qty') + '</th><th class="r">' + T('dl_received') + '</th></tr></thead><tbody>' + (s.items || []).map(function (it, i) {
          var p = S.getRaw('products', it.productId);
          return '<tr><td>' + U.loc(i + 1) + '</td><td>' + esc(H.pname(p)) + '</td><td class="r"><b>' + esc(U.qty(it.qty, p ? p.unit : 'bag')) + '</b></td><td class="r">__________</td></tr>';
        }).join('') + '</tbody></table>' + (s.note ? '<p class="inv-notes">' + esc(s.note) + '</p>' : '') +
        '<div class="inv-sign"><div>' + T('dl_receiver_sign') + '</div><div>' + T('dl_driver') + '</div><div>' + T('inv_signature') + '</div></div><div class="inv-foot">' + esc(H.shopName()) + (sh.phone ? ' · ' + esc(sh.phone) : '') + '</div></div>';
    }

    /** Shown on the bill page of a sale. */
    function deliveryStrip(s) {
      if (!s.delivery) return '';
      var d = s.delivery;
      return '<div class="card delivery-strip">' + dlBadge(d.status) + '<span>' + [d.date ? U.date(d.date) : '', esc(d.truck || ''), esc(d.driver || ''), esc(d.address || '')].filter(Boolean).join(' · ') + '</span><div class="row-actions">' + nextButton(s) + '<button type="button" class="btn btn-ghost btn-sm" data-dl-print="' + s.id + '">' + icon('print') + T('dl_slip') + '</button></div></div>';
    }
    function nextButton(s) {
      var st = s.delivery.status;
      return st === 'done' ? '' : '<button type="button" class="btn btn-soft btn-sm" data-dl-next="' + s.id + '">' + icon(st === 'pending' ? 'truck' : 'check') + T(st === 'pending' ? 'dl_to_way' : 'dl_to_done') + '</button>';
    }

    function DeliveriesView() {
      var el = null, only = 'open';
      function body() {
        var all = I.deliveries(H.data()), n = { pending: 0, way: 0, done: 0 }, pm = H.byId(H.data().products);
        all.forEach(function (x) { n[x.status]++; });
        var rows = all.filter(function (x) { return only === 'done' ? x.status === 'done' : x.status !== 'done'; }).slice(0, 200);
        return '<div class="kpi-grid kpi-4">' + ['pending', 'way', 'done'].map(function (k) { return H.kpi({ id: 'dl-' + k, label: t('dl_' + k), value: U.loc(n[k]), icon: k === 'done' ? 'check' : 'truck', href: '#/deliveries', tone: k === 'way' && n[k] ? 'red' : '' }); }).join('') + '</div>' +
          '<div class="toolbar card"><div class="seg-mini"><button type="button" data-only="open" class="' + (only === 'open' ? 'active' : '') + '">' + T('dl_open') + '</button><button type="button" data-only="done" class="' + (only === 'done' ? 'active' : '') + '">' + T('dl_done') + '</button></div></div>' +
          (rows.length ? '<div class="check-list">' + rows.map(function (x) {
            var s = x.sale, d = x.d, late = x.status !== 'done' && x.date < H.today();
            return '<div class="check-item card' + (late ? ' level-2' : '') + '"><span class="ci-ic">' + icon('truck') + '</span><div class="ci-main"><b><a class="strong-link" href="#/invoice/sale/' + s.id + '">' + esc((x.customer ? x.customer.name : '—') + ' · ' + (s.no || '')) + '</a> ' + dlBadge(x.status) + '</b>' +
              '<small>' + esc(H.itemsSummary(s.items, pm)) + '</small><small>' + U.date(x.date) + (late ? ' · <span class="amt neg">' + T('dl_late') + '</span>' : '') + [d.truck, d.driver, d.address].filter(Boolean).map(function (v) { return ' · ' + esc(v); }).join('') + '</small></div>' +
              '<div class="row-actions">' + nextButton(s) + (d.phone ? '<a class="icon-btn" href="tel:' + esc(d.phone.replace(/[^\d+]/g, '')) + '" title="' + T('call') + '" aria-label="' + T('call') + '">' + icon('phone') + '</a>' : '') +
              '<button type="button" class="icon-btn" data-dl-edit="' + s.id + '" title="' + T('edit') + '" aria-label="' + T('edit') + '">' + icon('edit') + '</button><button type="button" class="icon-btn" data-dl-print="' + s.id + '" title="' + T('dl_slip') + '" aria-label="' + T('dl_slip') + '">' + icon('print') + '</button></div></div>';
          }).join('') + '</div>' : '<div class="empty-state card">' + icon('truck', 'xl') + '<h2>' + T(only === 'done' ? 'dl_none_done' : 'dl_none') + '</h2><p>' + T('dl_none_text') + '</p><a class="btn btn-primary" href="#/sale/new">' + icon('sale') + T('new_sale_btn') + '</a></div>');
      }
      return {
        nav: 'deliveries', title: function () { return t('dl_page'); },
        html: function () { return H.pageHead(t('dl_page'), T('dl_sub')) + '<div data-body></div>'; },
        mount: function (node) {
          el = node; var me = this; me.refresh();
          el.querySelector('[data-body]').addEventListener('click', function (e) { var b = e.target.closest('[data-only]'); if (b) { only = b.dataset.only; me.refresh(); } });
        },
        refresh: function () { if (el) el.querySelector('[data-body]').innerHTML = body(); }
      };
    }

    /* =====================================================================
     * Credit limit
     * ===================================================================== */

    function creditOk(customer, balanceAfter) {
      var c = I.creditCheck(customer, balanceAfter);
      return c ? U.confirmBox(t('credit_over', { name: customer.name, l: money(c.limit), x: money(c.after), y: money(c.over) }), { title: t('credit_title'), okText: t('credit_anyway'), danger: true }) : Promise.resolve(true);
    }

    /* =====================================================================
     * Barcodes
     * ===================================================================== */

    function codeKey(c) { c = C.normalizeDigits(c || '').trim().toUpperCase(); return /^\d+$/.test(c) ? c.replace(/^0+/, '') : c; }
    function productByCode(code) { var k = codeKey(code); return k ? H.products().filter(function (p) { return p.barcode && codeKey(p.barcode) === k; })[0] || null : null; }

    /** A number of the shop's own (starts with 20, kept free for shops), never used by another product. */
    function newCode() {
      for (var i = 0; i < 50; i++) { var c = Q.ownCode(Math.floor(Math.random() * 1e10)); if (!productByCode(c)) return c; }
      return '';
    }

    /** What a scanned code means: a product, or the number of a bill. */
    function lookup(code) {
      var p = productByCode(code), key = codeKey(code), hit = null;
      if (p) return { type: 'product', product: p };
      ['sales', 'purchases'].forEach(function (col) { S.all(col).forEach(function (d) { if (!hit && d.no && d.no.toUpperCase() === key) hit = { type: 'bill', kind: col === 'sales' ? 'sale' : 'purchase', id: d.id }; }); });
      return hit;
    }

    function onCode(code) {
      var x = lookup(code), cur = H.current();
      if (!x) { U.toast(t('scan_unknown', { c: code }), 'error', { label: t('nav_products'), run: function () { H.go('#/products'); } }); return false; }
      if (x.type === 'bill') H.go('#/invoice/' + x.kind + '/' + x.id);
      else if (cur && cur.addScanned) { cur.addScanned(x.product.id); U.toast(H.pname(x.product) + ' ✓'); }
      else H.prefill('sale', { items: [{ productId: x.product.id, qty: '1', rate: String(x.product.sellRate || '') }] });
      return true;
    }

    /** opts.onCode(text) returns true to close the window; without it the code is looked up. */
    function scanModal(opts) {
      opts = opts || {};
      var stream = null, timer = null, over = false;
      U.modal({
        title: t('scan_title'), size: 'sm',
        body: '<div class="scan-box" data-cam><video playsinline muted autoplay></video><i class="scan-line"></i><p class="scan-msg">' + T('scan_wait') + '</p></div><form data-typed autocomplete="off">' + H.field('scan_type', '<input class="input mono" name="code" autocomplete="off" autofocus>', false, '', T('scan_hint')) + '<button type="submit" class="btn btn-primary btn-block">' + icon('check') + T('scan_ok') + '</button></form>',
        onMount: function (el, close) {
          var video = el.querySelector('video'), msg = el.querySelector('.scan-msg'), last = '', lastAt = 0;
          function got(text) {
            if (over || !text || (text === last && Date.now() - lastAt < 2500)) return;
            last = text; lastAt = Date.now();
            if (navigator.vibrate) navigator.vibrate(60);
            if ((opts.onCode || onCode)(text) !== false) { over = true; close(); }
          }
          el.querySelector('[data-typed]').addEventListener('submit', function (e) { e.preventDefault(); got(e.target.code.value.trim()); e.target.code.select(); });
          if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { msg.textContent = t('scan_no_camera'); el.querySelector('[data-cam]').classList.add('off'); return; }
          navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 } } }).then(function (s) {
            stream = s;
            if (over || !document.body.contains(video)) { stop(); return; }
            video.srcObject = s;
            msg.textContent = t('scan_point');
            var native = null, canvas = document.createElement('canvas'), g = canvas.getContext('2d', { willReadFrequently: true });
            try { if (root.BarcodeDetector) native = new root.BarcodeDetector({ formats: ['code_128', 'ean_13', 'ean_8', 'upc_a'] }); } catch (e) { native = null; }
            var step = function () {
              if (over) return;
              var again = function () { timer = setTimeout(step, 140); };
              if (video.readyState < 2 || !video.videoWidth) return again();
              if (native) { native.detect(video).then(function (r) { if (r[0]) got(r[0].rawValue); again(); }, function () { native = null; again(); }); return; }
              // the middle of the picture is enough, and quick on any phone
              var w = Math.min(900, video.videoWidth), k = w / video.videoWidth, h = Math.round(video.videoHeight * k * 0.4);
              canvas.width = w; canvas.height = h;
              g.drawImage(video, 0, video.videoHeight * 0.3, video.videoWidth, video.videoHeight * 0.4, 0, 0, w, h);
              var hit = Q.readImage(g.getImageData(0, 0, w, h));
              if (hit) got(hit.text);
              again();
            };
            step();
          }, function () { msg.textContent = t('scan_denied'); el.querySelector('[data-cam]').classList.add('off'); });
        },
        onClose: stop
      });
      function stop() { over = true; clearTimeout(timer); if (stream) stream.getTracks().forEach(function (x) { x.stop(); }); stream = null; }
    }

    // a USB or Bluetooth scanner types the code very fast and presses Enter: catch it when no box is selected
    var keys = '', keyAt = 0;
    document.addEventListener('keydown', function (e) {
      if (!H.signedIn() || /INPUT|TEXTAREA|SELECT/.test((document.activeElement || {}).tagName || '') || document.querySelector('.modal-backdrop') || e.ctrlKey || e.metaKey || e.altKey) { keys = ''; return; }
      var now = Date.now();
      if (now - keyAt > 60) keys = '';
      keyAt = now;
      if (e.key === 'Enter') { if (keys.length >= 6) { e.preventDefault(); onCode(keys); } keys = ''; } else if (e.key.length === 1) keys += e.key;
    });

    function labelSheet(p, count, price) {
      var one = '<div class="label"><small>' + esc(H.shopName()) + '</small><b>' + esc(H.pname(p)) + '</b>' + Q.barcodeSvg(p.barcode, { height: 38 }) + (price ? '<b class="label-price">' + money(p.sellRate || 0) + ' / ' + esc(U.unitName(p.unit, 1)) + '</b>' : '') + '</div>';
      return '<div class="label-sheet">' + new Array(count + 1).join(one) + '</div>';
    }

    function labelModal(productId) {
      var p = S.get('products', productId);
      if (!p) return;
      if (!p.barcode) p = S.save('products', Object.assign({}, p, { barcode: newCode() }));
      U.modal({
        title: t('label_title', { p: H.pname(p) }), size: 'sm',
        body: '<div class="label-preview">' + labelSheet(p, 1, true) + '</div>' + H.field('label_count', '<input class="input" name="count" inputmode="numeric" value="24">') + '<label class="switch"><input type="checkbox" name="price" checked><span class="track"></span>' + T('label_price') + '</label>',
        footer: '<button type="button" class="btn btn-ghost" data-close>' + T('cancel') + '</button><button type="button" class="btn btn-primary" data-print>' + icon('print') + T('print') + '</button>',
        onMount: function (el) {
          el.querySelector('[data-print]').addEventListener('click', function () {
            var n = Math.max(1, Math.min(300, Math.floor(H.numOrNaN(el.querySelector('[name=count]').value)) || 24));
            U.printHtml(labelSheet(p, n, el.querySelector('[name=price]').checked), '@page{size:A4;margin:8mm}');
          });
        }
      });
    }

    /** Barcode box of the product window. */
    function barcodeField(value) {
      return '<div class="field span-2"><span class="label">' + T('barcode') + ' <em>(' + T('optional') + ')</em></span><div class="input-with-btn"><input class="input mono" name="barcode" maxlength="40" value="' + esc(value || '') + '"><button type="button" class="btn btn-soft btn-sm" data-bc-scan>' + icon('barcode') + T('scan') + '</button><button type="button" class="btn btn-ghost btn-sm" data-bc-new>' + T('barcode_make') + '</button></div><span class="hint">' + T('barcode_hint') + '</span></div>';
    }
    function bindBarcodeField(el) {
      var inp = el.querySelector('[name=barcode]');
      el.querySelector('[data-bc-scan]').addEventListener('click', function () { scanModal({ onCode: function (c) { inp.value = c; return true; } }); });
      el.querySelector('[data-bc-new]').addEventListener('click', function () { inp.value = newCode(); });
    }
    function barcodeError(code, productId) {
      if (!code) return '';
      if (!Q.barcode(code)) return t('barcode_bad');
      var other = productByCode(code);
      return other && other.id !== productId ? t('barcode_taken', { p: H.pname(other) }) : '';
    }

    document.addEventListener('click', function (e) {
      var b = e.target.closest && e.target.closest('[data-dl-next],[data-dl-edit],[data-dl-print],[data-scan],[data-print-label]');
      if (!b) return;
      var x = b.dataset;
      if (x.dlNext) { var s = S.get('sales', x.dlNext); if (s && s.delivery) { var to = s.delivery.status === 'pending' ? 'way' : 'done'; setDelivery(s.id, { status: to }); U.toast((s.no || '') + ' — ' + t('dl_' + to)); } }
      else if (x.dlEdit) deliveryModal(x.dlEdit);
      else if (x.dlPrint) { var d = S.get('sales', x.dlPrint); if (d) U.printHtml(deliverySlip(d)); }
      else if (x.printLabel) labelModal(x.printLabel);
      else scanModal();
    });

    return {
      DeliveriesView: DeliveriesView, deliveryFields: deliveryFields, cleanDelivery: cleanDelivery, deliveryModal: deliveryModal, deliverySlip: deliverySlip, deliveryStrip: deliveryStrip, DL_FIELDS: DL_FIELDS,
      creditOk: creditOk, scanModal: scanModal, productByCode: productByCode, newCode: newCode, onCode: onCode, labelModal: labelModal, barcodeField: barcodeField, bindBarcodeField: bindBarcodeField, barcodeError: barcodeError
    };
  };
})(typeof self !== 'undefined' ? self : this);
