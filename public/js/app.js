/*!
 * Our Trade Link — Application (views, router, business actions)
 */
(function () {
  'use strict';

  var C = window.OTLCalc;
  var S = window.OTLStore;
  var U = window.OTLUI;
  var t = U.t, T = U.T, esc = U.esc, icon = U.icon, money = U.money, num = U.num;

  /* =====================================================================
   * Constants
   * ===================================================================== */

  var CORE_PRODUCTS = [
    { id: 'p-cement', category: 'cement', unit: 'bag', name_en: 'Cement', name_bn: 'সিমেন্ট', buyRate: 490, sellRate: 520, openingStock: 0, lowStock: 50, order: 1, core: true },
    { id: 'p-bricks', category: 'bricks', unit: 'piece', name_en: 'Bricks', name_bn: 'ইট', buyRate: 11, sellRate: 13, openingStock: 0, lowStock: 1000, order: 2, core: true },
    { id: 'p-sand', category: 'sand', unit: 'bag', name_en: 'Sand', name_bn: 'বালু', buyRate: 45, sellRate: 60, openingStock: 0, lowStock: 50, order: 3, core: true },
    { id: 'p-concrete', category: 'concrete', unit: 'bag', name_en: 'Concrete', name_bn: 'কংক্রিট', buyRate: 150, sellRate: 180, openingStock: 0, lowStock: 30, order: 4, core: true },
    { id: 'p-redsand', category: 'redsand', unit: 'bag', name_en: 'Red Sand', name_bn: 'লাল বালু', buyRate: 70, sellRate: 90, openingStock: 0, lowStock: 50, order: 5, core: true },
    { id: 'p-rod', category: 'rod', unit: 'kg', name_en: 'Rod', name_bn: 'রড', buyRate: 92, sellRate: 98, openingStock: 0, lowStock: 500, order: 6, core: true }
  ];
  var METHODS = window.OTLInsights.METHODS; // cash, bKash, Nagad, Rocket, Upay, bank, cheque
  var V = {};                               // screens and windows from the other files, filled in at the end of this file
  var UNITS = ['bag', 'piece', 'cft', 'kg', 'ton', 'truck'];
  var CATEGORIES = ['cement', 'bricks', 'sand', 'concrete', 'redsand', 'rod', 'other'];
  var KIND = {
    customer: { kind: 'customer', col: 'customers', docCol: 'sales', docKind: 'sale', key: 'customerId', list: '#/customers', detail: '#/customer/', docPrefix: 'INV', payPrefix: 'RCV' },
    supplier: { kind: 'supplier', col: 'suppliers', docCol: 'purchases', docKind: 'purchase', key: 'supplierId', list: '#/suppliers', detail: '#/supplier/', docPrefix: 'PUR', payPrefix: 'PAY' }
  };

  /* =====================================================================
   * Helpers
   * ===================================================================== */

  function today() { return C.isoDate(new Date()); }
  function data() { return S.snapshot(); }
  function n(v) { var x = C.parseNumber(v); return isFinite(x) ? x : 0; }
  function numOrNaN(v) { var x = C.parseNumber(v); return isFinite(x) ? C.round2(x) : NaN; }
  function optNum(v) { return String(v == null ? '' : v).trim() === '' ? 0 : numOrNaN(v); }
  function norm(s) { return C.normalizeDigits(s).toLowerCase().replace(/\s+/g, ' ').trim(); }
  function byId(list) { var m = {}; (list || []).forEach(function (r) { m[r.id] = r; }); return m; }
  function pname(p) {
    if (!p) return '—';
    return U.prefs.lang === 'bn' ? (p.name_bn || p.name_en || '') : (p.name_en || p.name_bn || '');
  }
  function products() {
    return S.all('products').sort(function (a, b) {
      return (a.order || 99) - (b.order || 99) || pname(a).localeCompare(pname(b));
    });
  }
  function shop() { return S.get('settings', 'shop') || { name: 'Our Trade Link' }; }
  function shopName() {
    var s = shop();
    return s.name && s.name.trim() && s.name.trim() !== 'Our Trade Link' ? s.name.trim() : t('app_name');
  }
  function go(hash) { if (location.hash === hash) route(); else location.hash = hash; }
  function defaultRate(p, kind) { return p ? (kind === 'sale' ? p.sellRate : p.buyRate) || 0 : 0; }
  function partyTxCount(kind, id) {
    var k = KIND[kind];
    var c = S.all(k.docCol).filter(function (d) { return d[k.key] === id; }).length;
    c += S.all('payments').filter(function (p) { return p.partyType === kind && p.partyId === id; }).length;
    return c;
  }

  function field(labelKey, control, required, cls, hint) {
    return '<label class="field ' + (cls || '') + '"><span class="label">' + T(labelKey) +
      (required ? ' <i class="req">*</i>' : '') + '</span>' + control +
      (hint ? '<span class="hint">' + hint + '</span>' : '') + '</label>';
  }

  /** Date box: today's date is filled in automatically and can be changed (picker or quick buttons). */
  function dateInput(name, value) {
    return '<div class="date-wrap"><input class="input" type="date" name="' + name + '" value="' + esc(value || today()) + '" required>' +
      '<div class="date-quick"><button type="button" class="chip-xs" data-date-set="0">' + T('today') + '</button>' +
      '<button type="button" class="chip-xs" data-date-set="-1">' + T('yesterday') + '</button></div></div>';
  }

  function pageHead(title, subHtml, actionsHtml, backHref) {
    return '<div class="page-head"><div class="ph-text">' +
      (backHref ? '<a class="back-link" href="' + backHref + '">' + icon('back') + T('back') + '</a>' : '') +
      '<h1>' + esc(title) + '</h1>' + (subHtml ? '<p>' + subHtml + '</p>' : '') + '</div>' +
      (actionsHtml ? '<div class="ph-actions">' + actionsHtml + '</div>' : '') + '</div>';
  }

  function notFound() {
    return '<div class="empty-state card">' + icon('alert', 'xl') + '<h2>' + T('not_found') + '</h2><p>' + T('not_found_text') +
      '</p><a class="btn btn-primary" href="#/dashboard">' + T('go_dashboard') + '</a></div>';
  }

  function emptyRow(cols, text) {
    return '<tr class="empty-row"><td colspan="' + cols + '"><div class="empty-inline">' + icon('list') + '<span>' + esc(text) + '</span></div></td></tr>';
  }

  /*
   * Long lists stay fast: the first 100 rows are drawn at once and the next ones as you scroll down.
   * Totals, Excel, CSV and print always use every row. "keep" remembers how many rows are open.
   */
  var LIST_STEP = 100;
  function listStart(keep, key) {
    if (keep.key !== key) { keep.key = key; keep.n = LIST_STEP; }
    keep.n = Math.min(Math.max(keep.n, LIST_STEP), 1000);
    return keep.n;
  }
  function listMore(box, rows, rowHtml, keep) {
    if (rows.length <= keep.n) return;
    var body = box.querySelector('tbody'), bar = document.createElement('div');
    bar.className = 'list-more';
    bar.innerHTML = '<span></span><button type="button" class="btn btn-ghost btn-sm">' + T('list_more') + '</button>';
    box.querySelector('.table-card').appendChild(bar);
    var watch = null;
    function label() { bar.firstChild.textContent = t('list_shown', { a: U.loc(keep.n), b: U.loc(rows.length) }); }
    function add() {
      body.insertAdjacentHTML('beforeend', rows.slice(keep.n, keep.n + LIST_STEP).map(rowHtml).join(''));
      keep.n = Math.min(rows.length, keep.n + LIST_STEP);
      if (keep.n >= rows.length) { if (watch) watch.disconnect(); bar.remove(); return; }
      label();
      if (watch) { watch.unobserve(bar); watch.observe(bar); } // still in sight: ask again
    }
    label();
    bar.lastChild.addEventListener('click', add);
    if (window.IntersectionObserver) {
      watch = new IntersectionObserver(function (seen) {
        if (!bar.isConnected) { watch.disconnect(); return; }
        if (seen.some(function (x) { return x.isIntersecting; })) add();
      }, { rootMargin: '500px' });
      watch.observe(bar);
    }
  }

  function dueBadge(s) {
    if (s.due > 0) return '<span class="amt neg">' + money(s.due) + '</span>';
    if (s.advance > 0) return '<span class="amt pos">' + money(s.advance) + ' <small>' + T('advance') + '</small></span>';
    return '<span class="amt zero">' + money(0) + '</span>';
  }

  function highlight(text, q) {
    var s = String(text || '');
    var qq = norm(q);
    var i = qq ? s.toLowerCase().indexOf(qq) : -1;
    if (i < 0) return esc(s);
    return esc(s.slice(0, i)) + '<mark>' + esc(s.slice(i, i + qq.length)) + '</mark>' + esc(s.slice(i + qq.length));
  }

  function itemsSummary(items, prodMap) {
    return (items || []).map(function (it) {
      var p = prodMap[it.productId];
      return pname(p) + ' ' + U.qty(it.qty, p ? p.unit : 'bag');
    }).join(', ');
  }

  /** Unified, newest-first list of sales, purchases and payments. */
  var lastTx = null; // kept until the shop data changes
  function txList(d) {
    if (d.frozen && lastTx && lastTx.data === d) return lastTx.list;
    var cm = byId(d.customers), sm = byId(d.suppliers), out = [];
    C.active(d.sales).forEach(function (s) {
      var tt = C.invoiceTotals(s), c = cm[s.customerId];
      out.push({ type: 'sale', id: s.id, date: s.date, createdAt: s.createdAt, no: s.no, partyName: c ? c.name : '—', partyHref: '#/customer/' + s.customerId, items: s.items, total: tt.total, paid: tt.paid, due: tt.due, doc: s });
    });
    C.active(d.purchases).forEach(function (s) {
      var tt = C.invoiceTotals(s), c = sm[s.supplierId];
      out.push({ type: 'purchase', id: s.id, date: s.date, createdAt: s.createdAt, no: s.no, partyName: c ? c.name : '—', partyHref: '#/supplier/' + s.supplierId, items: s.items, total: tt.total, paid: tt.paid, due: tt.due, doc: s });
    });
    C.active(d.payments).forEach(function (p) {
      var isIn = p.partyType === 'customer';
      var party = isIn ? cm[p.partyId] : sm[p.partyId];
      out.push({ type: isIn ? 'receipt' : 'payment', id: p.id, date: p.date, createdAt: p.createdAt, no: p.no, partyName: party ? party.name : '—', partyHref: (isIn ? '#/customer/' : '#/supplier/') + p.partyId, items: null, total: C.round2(p.amount), paid: C.round2(p.amount), due: 0, doc: p });
    });
    out.sort(C.byDateDesc);
    if (d.frozen) lastTx = { data: d, list: out };
    return out;
  }

  var TX_META = {
    sale: { key: 'tx_sale', icon: 'sale', cls: 'b-red' },
    purchase: { key: 'tx_purchase', icon: 'purchase', cls: 'b-slate' },
    receipt: { key: 'tx_receipt', icon: 'arrowIn', cls: 'b-green' },
    payment: { key: 'tx_payment', icon: 'arrowOut', cls: 'b-amber' }
  };
  function txBadge(type) {
    var m = TX_META[type];
    return '<span class="badge ' + m.cls + '">' + icon(m.icon) + T(m.key) + '</span>';
  }

  /* =====================================================================
   * Actions (shared by views)
   * ===================================================================== */

  function restoreAction(col, rec) {
    return { label: t('undo'), run: function () { var c = JSON.parse(JSON.stringify(rec)); delete c.deleted; S.save(col, c); } };
  }

  function deleteTx(type, id, after) {
    var col = type === 'sale' ? 'sales' : type === 'purchase' ? 'purchases' : 'payments';
    var rec = S.get(col, id);
    if (!rec) return;
    U.confirmBox(t('confirm_delete_tx', { ref: rec.no || '' }), { danger: true, okText: t('yes_delete') }).then(function (ok) {
      if (!ok) return;
      S.remove(col, id);
      U.toast(t('deleted') + ' — ' + (rec.no || ''), 'success', restoreAction(col, rec));
      if (after) after();
    });
  }

  function editTx(type, id) {
    if (type === 'sale') return go('#/sale/' + id);
    if (type === 'purchase') return go('#/purchase/' + id);
    var p = S.get('payments', id);
    if (p) paymentModal(p.partyType, p.partyId, p);
  }

  function viewTx(type, id) {
    if (type === 'sale' || type === 'purchase') return go('#/invoice/' + type + '/' + id);
    var p = S.get('payments', id);
    if (p) go((p.partyType === 'customer' ? '#/customer/' : '#/supplier/') + p.partyId);
  }

  function txActions(row) {
    return '<div class="row-actions">' +
      '<button type="button" class="icon-btn" data-tx-view="' + row.type + ':' + row.id + '" title="' + T('view') + '" aria-label="' + T('view') + '">' + icon('eye') + '</button>' +
      '<button type="button" class="icon-btn" data-tx-edit="' + row.type + ':' + row.id + '" title="' + T('edit') + '" aria-label="' + T('edit') + '">' + icon('edit') + '</button>' +
      '<button type="button" class="icon-btn danger" data-tx-del="' + row.type + ':' + row.id + '" title="' + T('delete') + '" aria-label="' + T('delete') + '">' + icon('trash') + '</button></div>';
  }

  function bindTxActions(el) {
    el.addEventListener('click', function (e) {
      var b = e.target.closest('[data-tx-view],[data-tx-edit],[data-tx-del]');
      if (!b) return;
      e.stopPropagation();
      var v = (b.dataset.txView || b.dataset.txEdit || b.dataset.txDel).split(':');
      if (b.dataset.txView) viewTx(v[0], v[1]);
      else if (b.dataset.txEdit) editTx(v[0], v[1]);
      else deleteTx(v[0], v[1]);
    });
  }

  /* ---------- party (customer / supplier) modal ---------- */

  function partyModal(kind, party, onSaved) {
    var k = KIND[kind], isC = kind === 'customer';
    var p = party || {};
    U.modal({
      title: t(party ? (isC ? 'cust_edit' : 'sup_edit') : (isC ? 'cust_new_title' : 'sup_new_title')),
      body: '<form class="grid g-2" data-pform novalidate autocomplete="off">' +
        field(isC ? 'cust_name' : 'sup_name', '<input class="input" name="name" value="' + esc(p.name || '') + '" autofocus>', true, 'span-2') +
        field('phone', '<input class="input" name="phone" inputmode="tel" value="' + esc(p.phone || '') + '" placeholder="01XXXXXXXXX">') +
        field('opening_due', '<input class="input" name="openingDue" inputmode="decimal" value="' + esc(p.openingDue ? String(p.openingDue) : '') + '" placeholder="' + U.loc(0) + '">') +
        field('address', '<input class="input" name="address" value="' + esc(p.address || '') + '">', false, 'span-2') +
        (isC ? field('credit_limit', '<input class="input" name="creditLimit" inputmode="decimal" value="' + esc(p.creditLimit ? String(p.creditLimit) : '') + '" placeholder="' + T('credit_none') + '">', false, 'span-2', T('credit_hint')) : '') +
        field('note', '<textarea class="input" name="note" rows="2">' + esc(p.note || '') + '</textarea>', false, 'span-2') +
        '<div class="form-errors span-2" data-errors hidden></div><button type="submit" hidden></button></form>',
      footer: '<button type="button" class="btn btn-ghost" data-close>' + T('cancel') + '</button><button type="button" class="btn btn-primary" data-save>' + icon('check') + T('save') + '</button>',
      onMount: function (el, close) {
        var f = el.querySelector('[data-pform]');
        function submit() {
          var name = f.name.value.trim();
          var od = optNum(f.openingDue.value), limit = isC ? optNum(f.creditLimit.value) : 0;
          var errs = [];
          if (!name) errs.push(t('err_name'));
          if (!isFinite(od)) errs.push(t('err_number') + ' — ' + t('opening_due'));
          if (!isFinite(limit) || limit < 0) errs.push(t('err_number') + ' — ' + t('credit_limit'));
          var box = el.querySelector('[data-errors]');
          if (errs.length) { box.hidden = false; box.innerHTML = errs.map(esc).join('<br>'); return; }
          var dup = S.all(k.col).some(function (x) { return x.id !== p.id && norm(x.name) === norm(name); });
          var nameChanged = !party || norm(party.name) !== norm(name);
          var ask = dup && nameChanged ? U.confirmBox(t(isC ? 'dup_name_warn' : 'dup_sup_warn', { name: name }), { okText: t('save') }) : Promise.resolve(true);
          ask.then(function (ok) {
            if (!ok) return;
            var rec = Object.assign({}, p, { name: name, phone: f.phone.value.trim(), address: f.address.value.trim(), openingDue: od, note: f.note.value.trim() });
            if (limit > 0) rec.creditLimit = limit; else delete rec.creditLimit;
            var saved = S.save(k.col, rec);
            U.toast(t(isC ? 'cust_saved' : 'sup_saved'));
            close();
            if (onSaved) onSaved(saved);
          });
        }
        el.querySelector('[data-save]').addEventListener('click', submit);
        f.addEventListener('submit', function (e) { e.preventDefault(); submit(); });
      }
    });
  }

  function deleteParty(kind, p, after) {
    var k = KIND[kind], isC = kind === 'customer';
    var cnt = partyTxCount(kind, p.id);
    if (cnt > 0) { U.toast(t(isC ? 'cust_delete_blocked' : 'sup_delete_blocked', { n: U.loc(cnt) }), 'error'); return; }
    U.confirmBox(t(isC ? 'confirm_delete_cust' : 'confirm_delete_sup', { name: p.name }), { danger: true, okText: t('yes_delete') }).then(function (ok) {
      if (!ok) return;
      S.remove(k.col, p.id);
      U.toast(t(isC ? 'cust_deleted' : 'sup_deleted'), 'success', restoreAction(k.col, p));
      if (after) after();
    });
  }

  /* ---------- payment modal ---------- */

  /** preset: { amount, method, date, trxId } already known (from a payment message or the assistant). */
  function paymentModal(kind, partyId, payment, preset) {
    var k = KIND[kind], isIn = kind === 'customer', first = payment || preset || {}, saving = false;
    var party = S.getRaw(k.col, partyId);
    if (!party) return;
    var s = C.partySummary(party, data(), kind);
    var dueNow = payment ? C.round2(s.balance + C.round2(payment.amount)) : s.balance;
    U.modal({
      title: payment ? t('pay_edit_title', { no: payment.no || '' }) : t(isIn ? 'pay_in_title' : 'pay_out_title', { name: party.name }),
      body: '<form class="grid g-2" data-payform novalidate autocomplete="off">' +
        '<div class="due-banner span-2"><div><span>' + T('current_due') + '</span><b>' + money(dueNow) + '</b></div>' +
        (dueNow > 0 ? '<button type="button" class="btn btn-soft btn-sm" data-fill-due>' + T('full_due') + '</button>' : '') + '</div>' +
        field('pay_amount', '<input class="input input-lg" name="amount" inputmode="decimal" value="' + (first.amount != null ? esc(String(first.amount)) : '') + '" placeholder="' + U.loc(0) + '" autofocus>', true, 'span-2') +
        field('date', dateInput('date', first.date || today()), true) +
        field('method', '<select class="input" name="method">' + METHODS.map(function (m) {
          return '<option value="' + m + '"' + ((first.method || 'cash') === m ? ' selected' : '') + '>' + T('m_' + m) + '</option>';
        }).join('') + '</select>') + V.trxField(first.trxId, first.method || 'cash', 'span-2') +
        field('note', '<input class="input" name="note" value="' + esc(payment ? payment.note || '' : '') + '">', false, 'span-2') +
        '<div class="form-hint span-2" data-hint hidden></div><div class="form-errors span-2" data-errors hidden></div><button type="submit" hidden></button></form>',
      footer: '<button type="button" class="btn btn-ghost" data-close>' + T('cancel') + '</button><button type="button" class="btn btn-primary" data-save>' + icon('check') + T('save') + '</button>',
      onMount: function (el, close) {
        var f = el.querySelector('[data-payform]');
        var hint = el.querySelector('[data-hint]');
        function check() {
          var a = numOrNaN(f.amount.value);
          var over = isFinite(a) && a > dueNow;
          hint.hidden = !over;
          if (over) hint.textContent = t('pay_more_than_due', { x: money(dueNow) });
        }
        f.amount.addEventListener('input', check);
        check();
        f.method.addEventListener('change', function () { el.querySelector('[data-trx-field]').hidden = f.method.value === 'cash'; });
        var fill = el.querySelector('[data-fill-due]');
        if (fill) fill.addEventListener('click', function () { f.amount.value = String(dueNow); check(); f.amount.focus(); });
        function submit() {
          var a = numOrNaN(f.amount.value);
          var box = el.querySelector('[data-errors]');
          var errs = [];
          if (!isFinite(a) || a <= 0) errs.push(t('err_amount'));
          if (!/^\d{4}-\d{2}-\d{2}$/.test(f.date.value)) errs.push(t('err_date'));
          if (errs.length) { box.hidden = false; box.innerHTML = errs.map(esc).join('<br>'); return; }
          if (saving) return; // a second press while a question is open must not save twice
          saving = true;
          var trx = f.method.value !== 'cash' ? window.OTLInsights.cleanTrx(f.trxId.value) : '';
          V.trxOk(trx, payment && payment.id).then(function (ok) {
            saving = false;
            if (!ok) return;
            var rec = Object.assign({}, payment || {}, {
              partyType: kind, partyId: party.id, amount: a, date: f.date.value, method: f.method.value, note: f.note.value.trim()
            });
            if (trx) rec.trxId = trx; else delete rec.trxId;
            if (!rec.no) rec.no = C.nextNumber(data().payments, k.payPrefix);
            var saved = S.save('payments', rec);
            close();
            U.toast(t('pay_saved', { no: saved.no }), 'success', isIn ? { label: t('rc_print'), run: function () { V.receiptModal(V.moneyReceipt(saved)); } } : null);
          });
        }
        el.querySelector('[data-save]').addEventListener('click', submit);
        f.addEventListener('submit', function (e) { e.preventDefault(); submit(); });
      }
    });
  }

  /* ---------- stock adjustment modal ---------- */

  function adjustModal(productId, adj) {
    var pid = adj ? adj.productId : productId;
    var isAdd = adj ? adj.qty > 0 : true;
    var p0 = S.getRaw('products', pid);
    U.modal({
      title: adj ? t('adj_edit_title', { no: adj.no || '' }) : t('adj_title', { p: pname(p0) }),
      body: '<form class="grid g-2" data-adjform novalidate autocomplete="off">' +
        field('product', '<select class="input" name="productId">' + products().map(function (p) {
          return '<option value="' + p.id + '"' + (p.id === pid ? ' selected' : '') + '>' + esc(pname(p)) + '</option>';
        }).join('') + '</select>', true, 'span-2') +
        '<div class="field span-2"><span class="label">' + T('adj_type') + '</span><div class="segmented">' +
        '<label><input type="radio" name="type" value="add"' + (isAdd ? ' checked' : '') + '><span>' + T('adj_add') + '</span></label>' +
        '<label><input type="radio" name="type" value="remove"' + (!isAdd ? ' checked' : '') + '><span>' + T('adj_remove') + '</span></label></div></div>' +
        field('qty', '<input class="input input-lg" name="qty" inputmode="decimal" value="' + (adj ? esc(String(Math.abs(adj.qty))) : '') + '" placeholder="' + U.loc(0) + '" autofocus>', true) +
        field('date', dateInput('date', adj ? adj.date : today()), true) +
        field('adj_reason', '<input class="input" name="reason" value="' + esc(adj ? adj.reason || '' : '') + '">', false, 'span-2') +
        '<div class="form-errors span-2" data-errors hidden></div><button type="submit" hidden></button></form>',
      footer: '<button type="button" class="btn btn-ghost" data-close>' + T('cancel') + '</button><button type="button" class="btn btn-primary" data-save>' + icon('check') + T('save') + '</button>',
      onMount: function (el, close) {
        var f = el.querySelector('[data-adjform]');
        function submit() {
          var q = numOrNaN(f.qty.value);
          var errs = [];
          if (!isFinite(q) || q <= 0) errs.push(t('err_item_qty'));
          if (!/^\d{4}-\d{2}-\d{2}$/.test(f.date.value)) errs.push(t('err_date'));
          var box = el.querySelector('[data-errors]');
          if (errs.length) { box.hidden = false; box.innerHTML = errs.map(esc).join('<br>'); return; }
          var type = f.querySelector('[name=type]:checked').value;
          var rec = Object.assign({}, adj || {}, { productId: f.productId.value, qty: type === 'add' ? q : -q, date: f.date.value, reason: f.reason.value.trim() });
          if (!rec.no) rec.no = C.nextNumber(data().adjustments, 'ADJ');
          S.save('adjustments', rec);
          U.toast(t('adj_saved'));
          close();
        }
        el.querySelector('[data-save]').addEventListener('click', submit);
        f.addEventListener('submit', function (e) { e.preventDefault(); submit(); });
      }
    });
  }

  /* ---------- product modal ---------- */

  function productModal(p) {
    var x = p || { category: 'other', unit: 'bag' };
    U.modal({
      title: t(p ? 'prod_edit' : 'prod_new'),
      size: 'md',
      body: '<form class="grid g-2" data-prodform novalidate autocomplete="off">' +
        field('prod_name_en', '<input class="input" name="name_en" value="' + esc(x.name_en || '') + '" autofocus>', true) +
        field('prod_name_bn', '<input class="input" name="name_bn" value="' + esc(x.name_bn || '') + '">') +
        field('category', '<select class="input" name="category">' + CATEGORIES.map(function (c) {
          return '<option value="' + c + '"' + (x.category === c ? ' selected' : '') + '>' + T('cat_' + c) + '</option>';
        }).join('') + '</select>') +
        field('unit', '<select class="input" name="unit">' + UNITS.map(function (u) {
          return '<option value="' + u + '"' + (x.unit === u ? ' selected' : '') + '>' + esc(U.unitLabel(u)) + '</option>';
        }).join('') + '</select>') +
        field('buy_rate', '<input class="input" name="buyRate" inputmode="decimal" value="' + esc(x.buyRate != null ? String(x.buyRate) : '') + '" placeholder="' + U.loc(0) + '">') +
        field('sell_rate', '<input class="input" name="sellRate" inputmode="decimal" value="' + esc(x.sellRate != null ? String(x.sellRate) : '') + '" placeholder="' + U.loc(0) + '">') +
        field('opening_stock', '<input class="input" name="openingStock" inputmode="decimal" value="' + esc(x.openingStock ? String(x.openingStock) : '') + '" placeholder="' + U.loc(0) + '">') +
        field('low_alert', '<input class="input" name="lowStock" inputmode="decimal" value="' + esc(x.lowStock ? String(x.lowStock) : '') + '" placeholder="' + U.loc(0) + '">') +
        V.barcodeField(x.barcode) +
        '<div class="form-errors span-2" data-errors hidden></div><button type="submit" hidden></button></form>',
      footer: '<button type="button" class="btn btn-ghost" data-close>' + T('cancel') + '</button><button type="button" class="btn btn-primary" data-save>' + icon('check') + T('save') + '</button>',
      onMount: function (el, close) {
        var f = el.querySelector('[data-prodform]');
        V.bindBarcodeField(el);
        function submit() {
          var errs = [];
          var nameEn = f.name_en.value.trim(), nameBn = f.name_bn.value.trim();
          if (!nameEn && !nameBn) errs.push(t('err_name'));
          var vals = {};
          ['buyRate', 'sellRate', 'openingStock', 'lowStock'].forEach(function (key) {
            var v = optNum(f[key].value);
            if (!isFinite(v) || (key !== 'openingStock' && v < 0)) errs.push(t('err_number') + ' — ' + f[key].closest('.field').querySelector('.label').textContent.replace('*', '').trim());
            vals[key] = v;
          });
          var code = C.normalizeDigits(f.barcode.value).trim(), codeErr = V.barcodeError(code, x.id);
          if (codeErr) errs.push(codeErr);
          var box = el.querySelector('[data-errors]');
          if (errs.length) { box.hidden = false; box.innerHTML = errs.map(esc).join('<br>'); return; }
          var rec = Object.assign({}, x, vals, { name_en: nameEn || nameBn, name_bn: nameBn, category: f.category.value, unit: f.unit.value });
          if (code) rec.barcode = code; else delete rec.barcode;
          if (!rec.order) rec.order = 50;
          S.save('products', rec);
          U.toast(t('prod_saved'));
          close();
        }
        el.querySelector('[data-save]').addEventListener('click', submit);
        f.addEventListener('submit', function (e) { e.preventDefault(); submit(); });
      }
    });
  }

  /* ---------- printing ---------- */

  function printHeader(titleKey, rightHtml) {
    var sh = shop();
    return '<div class="inv-top"><div class="inv-brand">' + U.logo(56) + '<div><div class="inv-shop">' + esc(shopName()) + '</div>' +
      '<div class="inv-tag">' + T('app_tagline') + '</div>' +
      (sh.owner ? '<div class="inv-small">' + esc(sh.owner) + '</div>' : '') +
      (sh.address ? '<div class="inv-small">' + esc(sh.address) + '</div>' : '') +
      (sh.phone ? '<div class="inv-small">' + T('shop_phone') + ': ' + esc(sh.phone) + '</div>' : '') +
      '</div></div><div class="inv-meta"><div class="inv-title">' + T(titleKey) + '</div>' + (rightHtml || '') + '</div></div>';
  }

  /** Party balance just before this bill and right after it (from the running ledger). */
  function invoiceBalances(kind, doc, party) {
    var k = kind === 'sale' ? KIND.customer : KIND.supplier;
    var tt = C.invoiceTotals(doc);
    var ledger = party.id ? C.partyLedger(party, data(), k.kind) : [];
    var idx = -1;
    for (var i = 0; i < ledger.length; i++) if (ledger[i].type !== 'payment' && ledger[i].doc && ledger[i].doc.id === doc.id) { idx = i; break; }
    return { tt: tt, prev: idx > 0 ? ledger[idx - 1].balance : 0, after: idx >= 0 ? ledger[idx].balance : tt.balance };
  }

  /** The same invoice as plain text, for the PDF / picture download. */
  function invoiceModel(kind, doc) {
    var isSale = kind === 'sale';
    var k = isSale ? KIND.customer : KIND.supplier;
    var party = S.getRaw(k.col, doc[k.key]) || { id: '', name: '—' };
    var b = invoiceBalances(kind, doc, party), tt = b.tt;
    var sh = shop();
    var shopLines = [];
    if (sh.owner) shopLines.push(sh.owner);
    if (sh.address) shopLines.push(sh.address);
    if (sh.phone) shopLines.push(t('shop_phone') + ': ' + sh.phone);
    var partyLines = [];
    if (party.phone) partyLines.push(t('phone') + ': ' + party.phone);
    if (party.address) partyLines.push(t('address') + ': ' + party.address);
    var totals = [{ label: t('subtotal'), value: money(tt.subtotal) }];
    if (tt.discount) totals.push({ label: t('discount'), value: money(-tt.discount) });
    if (tt.charges) totals.push({ label: t('charges'), value: money(tt.charges) });
    totals.push({ label: t('total_bill'), value: money(tt.total), cls: 'grand' });
    totals.push({ label: t('paid'), value: money(tt.paid) });
    totals.push({ label: t('due'), value: money(tt.due), cls: 'due' });
    if (party.id) {
      totals.push({ cls: 'sep' });
      totals.push({ label: t('inv_prev_due'), value: money(b.prev) });
      totals.push({ label: t('inv_balance_after'), value: money(b.after), cls: 'strong' });
    }
    return {
      lang: U.prefs.lang,
      shop: { name: shopName(), tagline: t('app_tagline'), lines: shopLines },
      title: t(isSale ? 'inv_title' : 'inv_purchase_title'),
      meta: [[t('invoice_no'), doc.no || ''], [t('date'), U.date(doc.date)], [t('method'), t('m_' + (doc.method || 'cash'))]].concat(doc.trxId ? [[t('trx_id'), doc.trxId]] : []),
      partyLabel: t(isSale ? 'inv_bill_to' : 'inv_from'),
      party: { name: party.name, lines: partyLines },
      columns: [t('sl'), t('product'), t('qty'), t('rate'), t('amount')],
      items: (doc.items || []).map(function (it, j) {
        var p = S.getRaw('products', it.productId);
        return { sl: U.loc(j + 1), name: pname(p), qty: U.qty(it.qty, p ? p.unit : 'bag'), rate: money(it.rate), amount: money(C.lineAmount(it.qty, it.rate)) };
      }),
      totals: totals,
      noteLabel: t('note'),
      note: doc.note || '',
      thanks: sh.footer || t('inv_thanks'),
      signs: [t(isSale ? 'inv_customer_sig' : 'supplier'), t('inv_signature')],
      footer: shopName() + ' · ' + t('printed_on', { d: U.date(today()) })
    };
  }

  function invoiceFileName(kind, doc, ext) {
    var party = S.getRaw(kind === 'sale' ? 'customers' : 'suppliers', doc[kind === 'sale' ? 'customerId' : 'supplierId']);
    var who = party ? String(party.name).replace(/[^\w\u0980-\u09FF-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) : '';
    return (doc.no || 'invoice') + (who ? '_' + who : '') + '_' + doc.date + '.' + ext;
  }

  function downloadInvoice(kind, doc, type, btn) {
    var X = window.OTLInvoiceExport;
    if (!X) { U.toast(t('download_failed'), 'error'); return; }
    if (btn) { btn.disabled = true; btn.classList.add('loading'); }
    var model = invoiceModel(kind, doc);
    var job = type === 'png' ? X.pngBlob(model) : X.pdfBlob(model, (doc.no || 'Invoice') + ' - ' + shopName());
    job.then(function (blob) {
      U.downloadFile(invoiceFileName(kind, doc, type === 'png' ? 'png' : 'pdf'), blob, blob.type);
      U.toast(t('download_done'), 'success');
    }).catch(function (e) {
      console.error(e);
      U.toast(t('download_failed'), 'error');
    }).then(function () {
      if (btn) { btn.disabled = false; btn.classList.remove('loading'); }
    });
  }

  function invoiceDoc(kind, doc) {
    var isSale = kind === 'sale';
    var k = isSale ? KIND.customer : KIND.supplier;
    var party = S.getRaw(k.col, doc[k.key]) || { id: '', name: '—' };
    var bal = invoiceBalances(kind, doc, party);
    var tt = bal.tt, prev = bal.prev, after = bal.after;
    var sh = shop();
    function row(key, v, cls) { return '<tr class="' + (cls || '') + '"><td>' + T(key) + '</td><td>' + money(v) + '</td></tr>'; }
    return '<div class="invoice">' +
      printHeader(isSale ? 'inv_title' : 'inv_purchase_title',
        '<table class="inv-meta-t"><tr><td>' + T('invoice_no') + '</td><td><b>' + esc(doc.no || '') + '</b></td></tr>' +
        '<tr><td>' + T('date') + '</td><td>' + U.date(doc.date) + '</td></tr>' +
        '<tr><td>' + T('method') + '</td><td>' + T('m_' + (doc.method || 'cash')) + '</td></tr>' + (doc.trxId ? '<tr><td>' + T('trx_id') + '</td><td>' + esc(doc.trxId) + '</td></tr>' : '') + '</table>') +
      '<div class="inv-party"><div class="inv-label">' + T(isSale ? 'inv_bill_to' : 'inv_from') + '</div>' +
      '<div class="inv-pname">' + esc(party.name) + '</div>' +
      (party.phone ? '<div>' + T('phone') + ': ' + esc(party.phone) + '</div>' : '') +
      (party.address ? '<div>' + T('address') + ': ' + esc(party.address) + '</div>' : '') + '</div>' +
      '<table class="inv-items"><thead><tr><th>' + T('sl') + '</th><th>' + T('product') + '</th><th class="r">' + T('qty') + '</th><th class="r">' + T('rate') + '</th><th class="r">' + T('amount') + '</th></tr></thead><tbody>' +
      (doc.items || []).map(function (it, j) {
        var p = S.getRaw('products', it.productId);
        return '<tr><td>' + U.loc(j + 1) + '</td><td>' + esc(pname(p)) + '</td><td class="r">' + esc(U.qty(it.qty, p ? p.unit : 'bag')) + '</td><td class="r">' + money(it.rate) + '</td><td class="r">' + money(C.lineAmount(it.qty, it.rate)) + '</td></tr>';
      }).join('') + '</tbody></table>' +
      '<div class="inv-bottom"><div class="inv-notes">' +
      (doc.note ? '<div class="inv-label">' + T('note') + '</div><p>' + esc(doc.note) + '</p>' : '') +
      '<p class="inv-thanks">' + esc(sh.footer || t('inv_thanks')) + '</p></div>' +
      '<table class="inv-totals">' + row('subtotal', tt.subtotal) +
      (tt.discount ? row('discount', -tt.discount) : '') +
      (tt.charges ? row('charges', tt.charges) : '') +
      row('total_bill', tt.total, 'grand') + row('paid', tt.paid) + row('due', tt.due, 'due') +
      (party.id ? '<tr class="sep"><td colspan="2"></td></tr>' + row('inv_prev_due', prev) + row('inv_balance_after', after, 'strong') : '') +
      '</table></div>' +
      '<div class="inv-sign"><div>' + T(isSale ? 'inv_customer_sig' : 'supplier') + '</div><div>' + T('inv_signature') + '</div></div>' +
      '<div class="inv-foot">' + esc(shopName()) + ' · ' + T('printed_on', { d: U.date(today()) }) + '</div></div>';
  }

  function statementDoc(kind, party) {
    var d = data(), s = C.partySummary(party, d, kind), rows = C.partyLedger(party, d, kind);
    return '<div class="invoice">' +
      printHeader('statement_title', '<table class="inv-meta-t"><tr><td>' + T('date') + '</td><td>' + U.date(today()) + '</td></tr></table>') +
      '<div class="inv-party"><div class="inv-label">' + T(kind === 'customer' ? 'customer' : 'supplier') + '</div><div class="inv-pname">' + esc(party.name) + '</div>' +
      (party.phone ? '<div>' + T('phone') + ': ' + esc(party.phone) + '</div>' : '') +
      (party.address ? '<div>' + T('address') + ': ' + esc(party.address) + '</div>' : '') + '</div>' +
      ledgerTable(kind, rows, false) +
      '<div class="inv-bottom"><div></div><table class="inv-totals">' +
      '<tr><td>' + T('total_bill') + '</td><td>' + money(s.totalBill) + '</td></tr>' +
      '<tr><td>' + T('total_paid') + '</td><td>' + money(s.totalPaid) + '</td></tr>' +
      '<tr class="grand"><td>' + T(s.advance > 0 ? 'advance' : 'current_due') + '</td><td>' + money(s.advance > 0 ? s.advance : s.due) + '</td></tr></table></div>' +
      '<div class="inv-foot">' + esc(shopName()) + ' · ' + T('printed_on', { d: U.date(today()) }) + '</div></div>';
  }

  function ledgerTable(kind, rows, withActions) {
    var isC = kind === 'customer';
    var body = rows.length ? rows.map(function (r) {
      var label, ic, ref = esc(r.ref);
      if (r.type === 'opening') { label = t('ledger_opening'); ic = 'wallet'; }
      else if (r.type === 'payment') { label = t(isC ? 'ledger_payment_in' : 'ledger_payment_out'); ic = isC ? 'arrowIn' : 'arrowOut'; }
      else { label = t(isC ? 'ledger_sale' : 'ledger_purchase'); ic = isC ? 'sale' : 'purchase'; if (withActions) ref = '<a href="#/invoice/' + r.type + '/' + r.doc.id + '">' + esc(r.ref) + '</a>'; }
      var txType = r.type === 'payment' ? (isC ? 'receipt' : 'payment') : r.type;
      var extra = r.doc && r.doc.items ? '<small>' + esc(itemsSummary(r.doc.items, byId(data().products))) + '</small>' : (r.doc && r.doc.method ? '<small>' + T('m_' + r.doc.method) + (r.doc.trxId ? ' · ' + esc(r.doc.trxId) : '') + (r.doc.note ? ' · ' + esc(r.doc.note) : '') + '</small>' : '');
      return '<tr><td data-label="' + T('date') + '">' + (r.date ? U.date(r.date) : '—') + '</td>' +
        '<td data-label="' + T('tx_type') + '"><div class="cell-type">' + icon(ic) + '<div><b>' + esc(label) + '</b>' + extra + '</div></div></td>' +
        '<td data-label="' + T('ref') + '">' + (ref || '—') + '</td>' +
        '<td class="r" data-label="' + T('debit') + '">' + (r.debit ? money(r.debit) : '—') + '</td>' +
        '<td class="r" data-label="' + T('credit') + '">' + (r.credit ? money(r.credit) : '—') + '</td>' +
        '<td class="r strong" data-label="' + T('balance') + '">' + money(r.balance) + '</td>' +
        (withActions ? '<td class="r">' + (r.doc ? txActions({ type: txType, id: r.doc.id }) : '') + '</td>' : '') + '</tr>';
    }).join('') : emptyRow(withActions ? 7 : 6, t('no_ledger'));
    return '<table class="table responsive ledger"><thead><tr><th>' + T('date') + '</th><th>' + T('tx_type') + '</th><th>' + T('ref') + '</th><th class="r">' + T('debit') + '</th><th class="r">' + T('credit') + '</th><th class="r">' + T('balance') + '</th>' + (withActions ? '<th class="r">' + T('actions') + '</th>' : '') + '</tr></thead><tbody>' + body + '</tbody></table>';
  }

  /* =====================================================================
   * Views
   * ===================================================================== */

  /* ---------- chart ---------- */

  function niceTicks(max) {
    if (!(max > 0)) return [0, 1000, 2000, 3000];
    var rough = max / 3;
    var pow = Math.pow(10, Math.floor(Math.log(rough) / Math.LN10));
    var r = rough / pow;
    var step = (r <= 1 ? 1 : r <= 2 ? 2 : r <= 2.5 ? 2.5 : r <= 5 ? 5 : 10) * pow;
    var ticks = [0];
    while (ticks[ticks.length - 1] < max) ticks.push(C.round2(ticks[ticks.length - 1] + step));
    return ticks;
  }

  function barPath(x, y, w, h, r) {
    if (h <= 0) return '';
    r = Math.min(r, h, w / 2);
    return 'M' + x + ',' + (y + h) + 'V' + (y + r) + 'Q' + x + ',' + y + ' ' + (x + r) + ',' + y + 'H' + (x + w - r) +
      'Q' + (x + w) + ',' + y + ' ' + (x + w) + ',' + (y + r) + 'V' + (y + h) + 'Z';
  }

  function salesChart(series) {
    var W = 700, H = 250, pl = 64, pr = 12, pt = 30, pb = 44;
    var max = 0;
    series.forEach(function (s) { if (s.sales > max) max = s.sales; });
    var ticks = niceTicks(max), top = ticks[ticks.length - 1] || 1;
    var pw = W - pl - pr, ph = H - pt - pb, slot = pw / series.length, bw = Math.min(28, slot * 0.46);
    var g = '';
    ticks.forEach(function (tv) {
      var y = pt + ph - (tv / top) * ph;
      g += '<line class="grid" x1="' + pl + '" x2="' + (W - pr) + '" y1="' + y + '" y2="' + y + '"/>' +
        '<text class="axis" x="' + (pl - 10) + '" y="' + (y + 4) + '" text-anchor="end">' + esc(U.compactMoney(tv)) + '</text>';
    });
    var maxIdx = -1;
    series.forEach(function (s, i) { if (s.sales > 0 && (maxIdx < 0 || s.sales > series[maxIdx].sales)) maxIdx = i; });
    var bars = '', labels = '', hits = '';
    var td = today();
    series.forEach(function (s, i) {
      var x = pl + i * slot + (slot - bw) / 2;
      var h = (s.sales / top) * ph;
      var y = pt + ph - h;
      bars += '<path class="bar' + (s.date === td ? ' bar-today' : '') + '" d="' + barPath(x, y, bw, h, 4) + '"/>';
      labels += '<text class="axis" x="' + (x + bw / 2) + '" y="' + (H - pb + 18) + '" text-anchor="middle">' + esc(U.weekday(s.date)) + '</text>' +
        '<text class="axis sub" x="' + (x + bw / 2) + '" y="' + (H - pb + 33) + '" text-anchor="middle">' + esc(U.loc(Number(s.date.slice(8)))) + '</text>';
      if (i === maxIdx) labels += '<text class="bar-label" x="' + (x + bw / 2) + '" y="' + (y - 8) + '" text-anchor="middle">' + esc(U.compactMoney(s.sales)) + '</text>';
      hits += '<rect class="hit" data-i="' + i + '" x="' + (pl + i * slot) + '" y="' + pt + '" width="' + slot + '" height="' + ph + '"><title>' + esc(U.date(s.date) + ': ' + money(s.sales)) + '</title></rect>';
    });
    return '<div class="chart-wrap"><svg class="chart" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + T('dash_chart') + '">' +
      g + '<line class="baseline" x1="' + pl + '" x2="' + (W - pr) + '" y1="' + (pt + ph) + '" y2="' + (pt + ph) + '"/>' +
      bars + labels + hits + '</svg><div class="chart-tip" hidden></div></div>';
  }

  function bindChart(el, series) {
    var wrap = el.querySelector('.chart-wrap');
    if (!wrap) return;
    var tip = wrap.querySelector('.chart-tip');
    wrap.addEventListener('mousemove', function (e) {
      var r = e.target.closest('.hit');
      if (!r) { tip.hidden = true; return; }
      var s = series[+r.dataset.i];
      tip.innerHTML = '<b>' + money(s.sales) + '</b><span>' + U.date(s.date) + ' · ' + esc(U.weekday(s.date)) + '</span>';
      tip.hidden = false;
      var wb = wrap.getBoundingClientRect(), rb = r.getBoundingClientRect();
      var x = rb.left - wb.left + rb.width / 2;
      tip.style.left = Math.max(60, Math.min(wb.width - 60, x)) + 'px';
      tip.style.top = Math.max(0, e.clientY - wb.top - 64) + 'px';
      wrap.querySelectorAll('.bar').forEach(function (b, i) { b.classList.toggle('dim', i !== +r.dataset.i); });
    });
    wrap.addEventListener('mouseleave', function () {
      tip.hidden = true;
      wrap.querySelectorAll('.bar').forEach(function (b) { b.classList.remove('dim'); });
    });
  }

  /* ---------- dashboard ---------- */

  function kpi(o) {
    return '<a class="kpi tone-' + (o.tone || 'default') + '" href="' + (o.href || '#/dashboard') + '">' +
      '<div class="kpi-top"><span class="kpi-ic">' + icon(o.icon) + '</span><span class="kpi-label">' + esc(o.label) + '</span></div>' +
      '<div class="kpi-value" data-kpi="' + (o.id || '') + '">' + o.value + '</div>' +
      (o.sub ? '<div class="kpi-sub">' + o.sub + '</div>' : '') + '</a>';
  }

  /** How a product's stock stands, the same words and colours on every page. */
  function stockState(s) {
    return s.isNegative ? { cls: 'neg', tone: 'b-red', key: 'negative_stock' } : s.isOut ? { cls: 'neg', tone: 'b-red', key: 'out_stock' }
      : s.isLow ? { cls: 'low', tone: 'b-amber', key: 'low' } : { cls: '', tone: 'b-green', key: 'ok' };
  }

  /** What needs doing today, worked out from the shop's own figures. */
  function todayCard(d, td) {
    if (!S.all('sales').length) return '';
    var x = window.OTLInsights.todayList(d, td), list = [];
    var add = function (ic, href, html, tone) { list.push('<a class="todo-item' + (tone ? ' ' + tone : '') + '" href="' + href + '">' + icon(ic) + '<span>' + html + '</span></a>'); };
    var now = x.restock.filter(function (r) { return r.urgency === 'out' || r.urgency === 'now'; });
    if (x.restock.length) add('stock', '#/reports/restock', T('todo_restock', { p: x.restock.slice(0, 5).map(function (r) { return pname(S.getRaw('products', r.productId)); }).join(', ') + (x.restock.length > 5 ? ' +' + U.loc(x.restock.length - 5) : '') }), now.length ? 'hot' : '');
    if (x.reminders.length) add('bell', '#/reminders', tn('todo_remind_n', x.reminders.length));
    if (x.deliveries.length) add('truck', '#/deliveries', tn('todo_deliver_n', x.deliveries.length));
    if (x.checks.length) add('alert', '#/reports/check', tn('todo_check_n', x.checks.length));
    if (!x.closed && new Date().getHours() >= 17) add('wallet', '#/reports/closing', T('todo_close'));
    return '<section class="card todo-card"><div class="card-head"><h2>' + icon('spark') + T('todo_title') + '</h2><a class="link" href="#/assistant">' + T('todo_ask') + '</a></div>' +
      (list.length ? '<div class="todo-list">' + list.join('') + '</div>' : '<p class="muted">' + T('todo_none') + '</p>') + '</section>';
  }

  function Dashboard() {
    var series = [];
    return {
      nav: 'dashboard',
      title: function () { return t('nav_dashboard'); },
      html: function () {
        var d = data(), td = today(), st = C.dashboardStats(d, td);
        var prods = products(), sm = C.stockMap(d), pm = byId(d.products);
        var cement = prods.filter(function (p) { return p.category === 'cement'; });
        var cUnit = cement[0] ? cement[0].unit : 'bag';
        var soldToday = 0;
        C.active(d.sales).forEach(function (s) {
          if (s.date !== td) return;
          (s.items || []).forEach(function (it) { var p = pm[it.productId]; if (p && p.category === 'cement') soldToday += n(it.qty); });
        });
        soldToday = C.round2(soldToday);
        var cementLow = cement.some(function (p) { return sm[p.id] && (sm[p.id].isLow || sm[p.id].isNegative || (sm[p.id].isOut && S.all('purchases').length)); });
        series = C.dailySeries(d, td, 7);
        var weekTotal = series.reduce(function (a, s) { return a + C.toUnits(s.sales); }, 0) / 100;
        var empty = !S.all('sales').length && !S.all('purchases').length && !S.all('customers').length;

        var h = pageHead(t('dash_welcome') + ' — ' + shopName(), T('dash_sub'),
          '<a class="btn btn-dark" href="#/purchase/new">' + icon('purchase') + T('new_purchase_btn') + '</a>' +
          '<a class="btn btn-primary" href="#/sale/new">' + icon('sale') + T('new_sale_btn') + '</a>');

        if (empty) {
          h += '<div class="welcome card">' + U.logo(64) + '<div><h2>' + T('welcome_title') + '</h2><p>' + T('welcome_text') + '</p>' +
            '<div class="btn-row"><a class="btn btn-primary" href="#/products">' + icon('tag') + T('welcome_prices') + '</a>' +
            '<button type="button" class="btn btn-ghost" data-demo>' + icon('download') + T('demo_load') + '</button></div></div></div>';
        }

        h += todayCard(d, td);

        // alerts
        var isOut = function (p) { return sm[p.id].isOut && !sm[p.id].isNegative; };
        var out = empty ? [] : prods.filter(isOut); // in a new, empty shop everything is at zero: the welcome box is enough
        var alerts = prods.filter(function (p) { return !isOut(p) && (sm[p.id].isLow || sm[p.id].isNegative); }).map(function (p) {
          return esc(t(sm[p.id].isNegative ? 'dash_neg_stock_msg' : 'dash_low_stock_msg', { p: pname(p), n: U.qty(sm[p.id].current, p.unit) }));
        });
        if (out.length) alerts.unshift('<b>' + T('dash_out_stock_msg', { p: out.map(pname).join(', ') }) + '</b>');
        if (alerts.length) {
          h += '<div class="alert-bar">' + icon('alert') + '<div>' + alerts.join('<br>') + '</div><a href="#/stock" class="btn btn-sm btn-soft">' + T('view_all') + '</a></div>';
        }

        h += '<div class="kpi-grid">' +
          '<a class="hero-card' + (cementLow ? ' is-low' : '') + '" href="#/stock">' +
          '<div class="hero-label">' + icon('cement') + '<span>' + T('kpi_cement_stock') + '</span><span class="live-pill"><i></i>' + T('live') + '</span></div>' +
          '<div class="hero-value"><span data-kpi="cement">' + num(st.cementStock) + '</span><small>' + esc(U.unitName(cUnit, st.cementStock)) + '</small></div>' +
          '<div class="hero-sub">' + T('sold_today', { n: U.qty(soldToday, cUnit) }) +
          (cement[0] && cement[0].lowStock ? ' · ' + T('low_at', { n: U.qty(cement[0].lowStock, cUnit) }) : '') + '</div>' +
          '<svg class="hero-art" viewBox="0 0 120 120" aria-hidden="true"><path d="M30 18h60l8 20-5 70H27l-5-70z"/><path d="M22 38h76M45 62h30M45 76h30"/></svg></a>' +
          kpi({ id: 'today', label: t('kpi_today_sales'), value: money(st.todaySales), sub: T('kpi_invoices', { n: U.loc(st.todayCount) }) + ' · ' + T('kpi_today_received', { x: money(st.todayReceived) }), icon: 'trend', href: '#/transactions?range=today', tone: 'red' }) +
          kpi({ id: 'cash', label: t('kpi_cash'), value: money(st.cashBalance), sub: T('kpi_cash_sub', { a: money(st.totalReceived), b: money(st.totalPaidOut) }), icon: 'wallet', href: '#/transactions' }) +
          kpi({ id: 'sales', label: t('kpi_total_sales'), value: money(st.totalSales), sub: T('kpi_invoices', { n: U.loc(st.salesCount) }), icon: 'sale', href: '#/transactions?type=sale' }) +
          kpi({ id: 'purchase', label: t('kpi_total_purchase'), value: money(st.totalPurchase), sub: T('kpi_purchases', { n: U.loc(st.purchaseCount) }), icon: 'purchase', href: '#/transactions?type=purchase' }) +
          kpi({ id: 'cdue', label: t('kpi_customer_due'), value: money(st.customerDue), sub: T('kpi_customers_due', { n: U.loc(st.dueCustomers) }), icon: 'users', href: '#/dues', tone: 'alert' }) +
          kpi({ id: 'sdue', label: t('kpi_supplier_due'), value: money(st.supplierDue), sub: T('kpi_supplier_sub'), icon: 'factory', href: '#/dues?tab=suppliers' }) +
          kpi({ id: 'tx', label: t('kpi_transactions'), value: U.loc(st.totalTransactions), sub: T('kpi_tx_breakdown', { a: U.loc(st.salesCount), b: U.loc(st.purchaseCount), c: U.loc(st.receiptCount + st.paymentOutCount) }), icon: 'list', href: '#/transactions' }) +
          kpi({ id: 'received', label: t('kpi_received'), value: money(st.totalReceived), icon: 'arrowIn', href: '#/transactions?type=receipt' }) +
          kpi({ id: 'paidout', label: t('kpi_paid_out'), value: money(st.totalPaidOut), icon: 'arrowOut', href: '#/transactions?type=payment' }) +
          kpi({ id: 'svalue', label: t('kpi_stock_value'), value: money(st.stockValue), sub: T('kpi_stock_value_sub'), icon: 'stock', href: '#/stock' }) +
          '</div>';

        // stock tiles
        h += '<section class="section"><div class="section-head"><h2>' + T('dash_all_stock') + '</h2><a href="#/stock" class="link">' + T('view_all') + '</a></div><div class="stock-tiles">' +
          prods.map(function (p) {
            var s = sm[p.id];
            var state = stockState(s), cls = state.cls;
            return '<a class="stock-tile ' + cls + '" href="#/stock"><span class="st-ic cat-' + esc(p.category) + '">' + icon(p.category) + '</span>' +
              '<div class="st-main"><span class="st-name">' + esc(pname(p)) + '</span><span class="st-val">' + num(s.current) + ' <small>' + esc(U.unitName(p.unit, s.current)) + '</small></span></div>' +
              (cls ? '<span class="badge ' + state.tone + '">' + T(state.key) + '</span>' : '') + '</a>';
          }).join('') + '</div></section>';

        // chart + top dues
        var dues = S.all('customers').map(function (c) { return { c: c, s: C.customerSummary(c, d) }; })
          .filter(function (x) { return x.s.due > 0; }).sort(function (a, b) { return b.s.due - a.s.due; }).slice(0, 6);
        var maxDue = dues.length ? dues[0].s.due : 1;
        h += '<div class="grid dash-split"><section class="card"><div class="card-head"><h2>' + icon('trend') + T('dash_chart') + '</h2><span class="muted">' + T('dash_chart_total', { x: money(weekTotal) }) + '</span></div>' +
          (weekTotal > 0 ? salesChart(series) : '<div class="empty-inline tall">' + icon('trend') + '<span>' + T('chart_empty') + '</span></div>') + '</section>' +
          '<section class="card"><div class="card-head"><h2>' + icon('users') + T('dash_top_due') + '</h2><a href="#/customers?due=1" class="link">' + T('view_all') + '</a></div>' +
          (dues.length ? '<div class="due-list">' + dues.map(function (x) {
            return '<a class="due-item" href="#/customer/' + x.c.id + '"><span class="avatar sm">' + esc(U.initials(x.c.name)) + '</span>' +
              '<div class="di-main"><b>' + esc(x.c.name) + '</b><span class="di-bar"><i style="width:' + Math.max(4, Math.round(x.s.due / maxDue * 100)) + '%"></i></span></div>' +
              '<span class="amt neg">' + money(x.s.due) + '</span></a>';
          }).join('') + '</div>' : '<div class="empty-inline tall">' + icon('check') + '<span>' + T('empty_due') + '</span></div>') + '</section></div>';

        // recent transactions
        var recent = txList(d).slice(0, 8);
        h += '<section class="card"><div class="card-head"><h2>' + icon('list') + T('dash_recent') + '</h2><a href="#/transactions" class="link">' + T('view_all') + '</a></div>' +
          '<div class="table-wrap"><table class="table responsive"><thead><tr><th>' + T('date') + '</th><th>' + T('tx_type') + '</th><th>' + T('ref') + '</th><th>' + T('tx_party') + '</th><th class="r">' + T('total') + '</th><th class="r">' + T('paid') + '</th><th class="r">' + T('due') + '</th><th class="r">' + T('actions') + '</th></tr></thead><tbody>' +
          (recent.length ? recent.map(txRow).join('') : emptyRow(8, t('empty_recent'))) + '</tbody></table></div></section>';
        return h;
      },
      mount: function (el) {
        bindChart(el, series);
        bindTxActions(el);
        var demo = el.querySelector('[data-demo]');
        if (demo) demo.addEventListener('click', loadDemo);
      }
    };
  }

  function txRow(r) {
    return '<tr><td data-label="' + T('date') + '">' + U.date(r.date) + '</td>' +
      '<td data-label="' + T('tx_type') + '">' + txBadge(r.type) + '</td>' +
      '<td data-label="' + T('ref') + '"><span class="mono">' + esc(r.no || '') + '</span></td>' +
      '<td data-label="' + T('tx_party') + '"><a class="strong-link" href="' + r.partyHref + '">' + esc(r.partyName) + '</a>' +
      (r.items ? '<small class="cell-sub">' + esc(itemsSummary(r.items, byId(data().products))) + '</small>' : (r.doc.method ? '<small class="cell-sub">' + T('m_' + r.doc.method) + (r.doc.trxId ? ' · ' + esc(r.doc.trxId) : '') + '</small>' : '')) + '</td>' +
      '<td class="r strong" data-label="' + T('total') + '">' + money(r.total) + '</td>' +
      '<td class="r" data-label="' + T('paid') + '">' + money(r.paid) + '</td>' +
      '<td class="r" data-label="' + T('due') + '">' + (r.due > 0 ? '<span class="amt neg">' + money(r.due) + '</span>' : '<span class="amt zero">—</span>') + '</td>' +
      '<td class="r" data-label="' + T('actions') + '">' + txActions(r) + '</td></tr>';
  }

  /* ---------- sale / purchase form ---------- */

  function loadDraft(kind) { try { return JSON.parse(localStorage.getItem('otl:draft:' + kind) || 'null'); } catch (e) { return null; } }
  function storeDraft(kind, st) { if (st.id || st.noDraft) return; try { localStorage.setItem('otl:draft:' + kind, JSON.stringify(st)); } catch (e) { /* ignore */ } }
  function clearDraft(kind) { try { localStorage.removeItem('otl:draft:' + kind); } catch (e) { /* ignore */ } }

  var waiting = null; // a form filled in by the assistant, a scan or the restock page: used once, never kept as a draft
  function prefill(kind, values) { waiting = { kind: kind, values: values }; go('#/' + kind + '/new'); }

  function InvoiceForm(kind, idParam, q) {
    var isSale = kind === 'sale';
    var col = isSale ? 'sales' : 'purchases';
    var k = isSale ? KIND.customer : KIND.supplier;
    var editing = idParam && idParam !== 'new' ? S.get(col, idParam) : null;
    var missing = idParam && idParam !== 'new' && !editing;
    var originalQty = editing ? C.invoiceTotals(editing).qtyByProduct : {};
    var st;

    function blankItem(pid) {
      var p = pid ? S.get('products', pid) : null;
      var r = defaultRate(p, kind);
      return { productId: pid || '', qty: '', rate: p && r ? String(r) : '' };
    }
    function fresh() {
      var first = products()[0];
      return { id: null, date: today(), partyId: null, partyName: '', phone: '', address: '', items: [blankItem(first ? first.id : '')], discount: '', charges: '', paid: '', method: 'cash', trxId: '', note: '', delivery: null };
    }
    function deliveryState(d) {
      if (!d) return null;
      var o = { doneOn: d.doneOn };
      V.DL_FIELDS.forEach(function (key) { o[key] = d[key] || ''; });
      return o;
    }

    if (editing) {
      var party0 = S.getRaw(k.col, editing[k.key]) || {};
      st = {
        id: editing.id, date: editing.date, partyId: editing[k.key], partyName: party0.name || '', phone: party0.phone || '', address: party0.address || '',
        items: (editing.items || []).map(function (it) { return { productId: it.productId, qty: String(it.qty), rate: String(it.rate) }; }),
        discount: editing.discount ? String(editing.discount) : '', charges: editing.charges ? String(editing.charges) : '',
        paid: String(editing.paid || 0), method: editing.method || 'cash', trxId: editing.trxId || '', note: editing.note || '', delivery: deliveryState(editing.delivery)
      };
    } else if (waiting && waiting.kind === kind) {
      var w = waiting.values, wp = w.partyId ? S.get(k.col, w.partyId) : null;
      waiting = null;
      st = Object.assign(fresh(), { noDraft: true, date: w.date || today(), dateTouched: !!w.date && w.date !== today(), partyId: wp ? wp.id : null, partyName: wp ? wp.name : w.partyName || '', phone: wp ? wp.phone || '' : '', address: wp ? wp.address || '' : '', discount: w.discount || '', paid: w.paid || '', method: w.method || 'cash', note: w.note || '' });
      st.items = (w.items || []).map(function (it) { var b = blankItem(it.productId && S.get('products', it.productId) ? it.productId : ''); b.qty = it.qty || ''; if (it.rate) b.rate = it.rate; return b; });
      if (!st.items.length) st.items = [blankItem('')];
    } else {
      st = loadDraft(kind) || fresh();
      if (!st.items || !st.items.length) st.items = [blankItem('')];
      if (!st.dateTouched || !st.date) st.date = today(); // a draft started yesterday still opens on today's date
      var pre = q && q.get(isSale ? 'c' : 's');
      if (pre) {
        var pp = S.get(k.col, pre);
        if (pp) { st.partyId = pp.id; st.partyName = pp.name; st.phone = pp.phone || ''; st.address = pp.address || ''; }
      }
      if (st.partyId && !S.get(k.col, st.partyId)) st.partyId = null;
    }

    var root = null;

    function unitOf(it) { var p = S.getRaw('products', it.productId); return p ? p.unit : 'bag'; }

    function available(pid) {
      var p = S.getRaw('products', pid);
      if (!p) return null;
      var cur = C.productStock(p, data()).current;
      return C.round2(cur + (isSale ? (originalQty[pid] || 0) : -(originalQty[pid] || 0)));
    }

    function stockHint(pid) {
      var p = S.getRaw('products', pid);
      if (!p) return '';
      var a = available(pid);
      var low = p.lowStock && a <= p.lowStock;
      return '<span class="' + (a <= 0 ? 'neg' : low ? 'warn' : 'ok') + '">' + T('in_stock', { n: U.qty(a, p.unit) }) + '</span>';
    }

    function itemRow(it, i) {
      var p = S.getRaw('products', it.productId);
      var opts = '<option value="">—</option>' + products().map(function (pp) {
        return '<option value="' + pp.id + '"' + (pp.id === it.productId ? ' selected' : '') + '>' + esc(pname(pp)) + ' (' + esc(U.unitLabel(pp.unit)) + ')</option>';
      }).join('') + (p && p.deleted ? '<option value="' + p.id + '" selected>' + esc(pname(p)) + '</option>' : '');
      var unit = unitOf(it);
      return '<tr data-i="' + i + '"><td class="c-sl">' + U.loc(i + 1) + '</td>' +
        '<td class="c-prod"><select class="input" name="productId" aria-label="' + T('product') + '">' + opts + '</select><div class="hint" data-stock-hint>' + stockHint(it.productId) + '</div></td>' +
        '<td class="c-qty"><div class="input-unit"><input class="input" name="qty" inputmode="decimal" value="' + esc(it.qty) + '" placeholder="' + U.loc(0) + '" aria-label="' + T('qty') + '"><span class="unit-tag" data-unit>' + esc(U.unitName(unit, n(it.qty))) + '</span></div></td>' +
        '<td class="c-rate"><input class="input" name="rate" inputmode="decimal" value="' + esc(it.rate) + '" placeholder="' + U.loc(0) + '" aria-label="' + T('rate') + '"><div class="hint" data-per>' + T('per_unit', { u: U.unitName(unit, 1) }) + '</div></td>' +
        '<td class="c-amt" data-amt>' + money(C.lineAmount(n(it.qty), n(it.rate))) + '</td>' +
        '<td class="c-x"><button type="button" class="icon-btn danger" data-remove aria-label="' + T('remove') + '" title="' + T('remove') + '">' + icon('trash') + '</button></td></tr>';
    }

    function renderItems() {
      var tb = root.querySelector('[data-items]');
      tb.innerHTML = st.items.map(itemRow).join('');
      tb.querySelectorAll('tr[data-i]').forEach(function (tr) { checkRow(tr); });
    }

    function checkRow(tr) {
      var it = st.items[+tr.dataset.i];
      var qi = tr.querySelector('[name=qty]'), ri = tr.querySelector('[name=rate]');
      var qv = C.parseNumber(it.qty), rv = C.parseNumber(it.rate);
      qi.classList.toggle('invalid', it.qty !== '' && (!isFinite(qv) || qv <= 0));
      ri.classList.toggle('invalid', it.rate !== '' && (!isFinite(rv) || rv < 0));
      var over = false;
      if (isSale && it.productId && isFinite(qv) && qv > 0) {
        var a = available(it.productId);
        var same = st.items.reduce(function (sum, x) { return x.productId === it.productId ? sum + n(x.qty) : sum; }, 0);
        over = a != null && C.round2(same) > a;
      }
      qi.classList.toggle('warn', over);
    }

    function docForCalc() {
      return {
        items: st.items.map(function (it) { return { productId: it.productId, qty: n(it.qty), rate: n(it.rate) }; }),
        discount: n(st.discount), charges: n(st.charges), paid: n(st.paid)
      };
    }

    function prevBalance() {
      if (!st.partyId) return 0;
      var party = S.get(k.col, st.partyId);
      if (!party) return 0;
      var d = data(), dd = {};
      for (var key in d) dd[key] = d[key];
      dd[col] = d[col].filter(function (x) { return x.id !== st.id; });
      return C.partySummary(party, dd, k.kind).balance;
    }

    function updateParty() {
      var b = root.querySelector('[data-party-badge]');
      if (!b) return;
      if (st.partyId && S.get(k.col, st.partyId)) {
        b.className = 'party-badge ok';
        b.innerHTML = icon('check') + T(isSale ? 'cust_existing' : 'sup_existing');
      } else if (st.partyName.trim()) {
        b.className = 'party-badge new';
        b.innerHTML = icon('plus') + T(isSale ? 'cust_new' : 'sup_new');
      } else {
        b.className = 'party-badge';
        b.innerHTML = '';
      }
    }

    function updateTotals() {
      if (!root) return;
      var tt = C.invoiceTotals(docForCalc());
      var set = function (key, html) { var e = root.querySelector('[data-sum=' + key + ']'); if (e) e.innerHTML = html; };
      set('subtotal', money(tt.subtotal));
      set('total', money(tt.total));
      set('due', money(tt.due));
      var extra = root.querySelector('[data-sum=extra]');
      extra.hidden = !(tt.extraPaid > 0);
      if (tt.extraPaid > 0) extra.textContent = t('extra_paid_note', { x: money(tt.extraPaid) });
      var prev = prevBalance();
      set('prev', money(prev));
      set('after', money(C.round2(prev + tt.balance)));
      ['discount', 'charges', 'paid'].forEach(function (name) {
        var inp = root.querySelector('[name=' + name + ']');
        var v = C.parseNumber(inp.value);
        inp.classList.toggle('invalid', inp.value.trim() !== '' && (!isFinite(v) || v < 0));
      });
      root.querySelector('[data-due-box]').classList.toggle('has-due', tt.due > 0);
      var lim = root.querySelector('[data-credit]');
      if (lim) {
        var cr = window.OTLInsights.creditCheck(st.partyId ? S.get('customers', st.partyId) : null, C.round2(prev + tt.balance));
        lim.hidden = !cr;
        if (cr) lim.innerHTML = icon('alert') + '<span>' + T('credit_note', { l: money(cr.limit), y: money(cr.over) }) + '</span>';
      }
      storeDraft(kind, st);
    }

    /** What this customer (or supplier) usually takes: one tap adds the line with the last quantity and rate. */
    function updateUsual() {
      var box = root && root.querySelector('[data-usual]');
      if (!box) return;
      var list = st.partyId && !editing ? window.OTLInsights.usualItems(data(), kind, st.partyId, 4) : [];
      box.hidden = !list.length;
      box.innerHTML = list.length ? '<span class="muted">' + T('usual_items') + '</span>' + list.map(function (x) {
        var p = S.get('products', x.productId);
        return p ? '<button type="button" class="chip" data-usual-item="' + p.id + '" data-q="' + x.qty + '" data-r="' + x.rate + '">' + icon('plus') + esc(pname(p) + ' · ' + U.qty(x.qty, p.unit)) + '</button>' : '';
      }).join('') : '';
    }

    /** Scanned barcode: the same product again adds one more to its line. */
    function addScanned(pid) {
      var it = st.items.filter(function (x) { return x.productId === pid && String(x.qty).trim() !== ''; })[0];
      if (it) it.qty = String(C.round2(n(it.qty) + 1));
      else {
        var last = st.items[st.items.length - 1], row = blankItem(pid);
        row.qty = '1';
        if (last && String(last.qty).trim() === '') st.items[st.items.length - 1] = row; else st.items.push(row);
      }
      renderItems(); updateTotals();
    }

    function html() {
      if (missing) return notFound();
      var title = editing ? t(isSale ? 'sale_edit_title' : 'pur_edit_title', { no: editing.no }) : t(isSale ? 'sale_title' : 'pur_title');
      var expectedNo = editing ? editing.no : C.nextNumber(data()[col], k.docPrefix);
      var back = editing ? '#/invoice/' + kind + '/' + editing.id : '';
      return pageHead(title, T(isSale ? 'sale_sub' : 'pur_sub'),
        (!editing ? '<button type="button" class="btn btn-ghost" data-clear>' + icon('refresh') + T('clear_form') + '</button>' : ''), back) +
        '<form class="inv-form" novalidate autocomplete="off">' +
        '<div class="inv-main">' +
        '<section class="card"><div class="card-head"><h2>' + icon(isSale ? 'users' : 'factory') + T(isSale ? 'cust_section' : 'sup_section') + '</h2><span class="party-badge" data-party-badge></span></div>' +
        '<div class="grid g-2">' +
        '<div class="field span-2"><span class="label">' + T(isSale ? 'cust_name' : 'sup_name') + ' <i class="req">*</i></span><div class="ac-wrap">' +
        '<input class="input input-lg" name="partyName" value="' + esc(st.partyName) + '" placeholder="' + T(isSale ? 'cust_pick_ph' : 'sup_pick_ph') + '" autocomplete="off" role="combobox" aria-autocomplete="list">' +
        '<div class="ac-list" role="listbox" hidden></div></div></div>' +
        field('phone', '<input class="input" name="phone" inputmode="tel" value="' + esc(st.phone) + '" placeholder="01XXXXXXXXX">') +
        field('address', '<input class="input" name="address" value="' + esc(st.address) + '">') +
        field('date', dateInput('date', st.date), true) +
        field('invoice_no', '<input class="input mono" value="' + esc(expectedNo) + '" readonly tabindex="-1">') +
        '</div></section>' +
        '<section class="card"><div class="card-head"><h2>' + icon('stock') + T('items_section') + '</h2><button type="button" class="btn btn-ghost btn-sm" data-scan>' + icon('barcode') + T('scan') + '</button></div>' +
        '<div class="chips usual" data-usual hidden></div>' +
        '<div class="chips" data-quick>' + products().map(function (p) {
          return '<button type="button" class="chip" data-add-product="' + p.id + '"><span class="cat-' + esc(p.category) + '">' + icon(p.category) + '</span>' + esc(pname(p)) + '</button>';
        }).join('') + '</div>' +
        '<div class="table-wrap"><table class="items-table"><thead><tr><th class="c-sl">' + T('sl') + '</th><th>' + T('product') + '</th><th class="c-qty">' + T('qty') + '</th><th class="c-rate">' + T('rate') + '</th><th class="c-amt">' + T('amount') + '</th><th class="c-x"></th></tr></thead>' +
        '<tbody data-items>' + st.items.map(itemRow).join('') + '</tbody></table></div>' +
        '<button type="button" class="btn btn-ghost btn-sm" data-add-row>' + icon('plus') + T('add_item') + '</button>' +
        '</section>' +
        (isSale ? '<details class="card dl-details"' + (st.delivery ? ' open' : '') + '><summary>' + icon('truck') + '<b>' + T('dl_title') + '</b><span class="muted">' + T('dl_hint') + '</span></summary><div class="grid g-2" data-dl>' + V.deliveryFields(st.delivery) + '</div></details>' : '') + '</div>' +
        '<aside class="inv-side"><section class="card summary-card">' +
        '<h2>' + icon('receipt') + T('payment_section') + '</h2>' +
        '<div class="sum-row"><span>' + T('subtotal') + '</span><b data-sum="subtotal"></b></div>' +
        '<label class="sum-input"><span>' + T('discount') + '</span><input class="input" name="discount" inputmode="decimal" value="' + esc(st.discount) + '" placeholder="' + U.loc(0) + '"></label>' +
        '<label class="sum-input"><span>' + T('charges') + '</span><input class="input" name="charges" inputmode="decimal" value="' + esc(st.charges) + '" placeholder="' + U.loc(0) + '"></label>' +
        '<div class="sum-total"><span>' + T('total_bill') + '</span><b data-sum="total"></b></div>' +
        '<div class="sum-input"><span>' + T(isSale ? 'received_now' : 'paid_now') + '</span><div class="input-with-btn"><input class="input" name="paid" inputmode="decimal" value="' + esc(st.paid) + '" placeholder="' + U.loc(0) + '" aria-label="' + T(isSale ? 'received_now' : 'paid_now') + '"><button type="button" class="btn btn-soft btn-sm" data-full-paid>' + T('full_paid') + '</button></div></div>' +
        '<label class="sum-input"><span>' + T('method') + '</span><select class="input" name="method">' + METHODS.map(function (m) {
          return '<option value="' + m + '"' + (st.method === m ? ' selected' : '') + '>' + T('m_' + m) + '</option>';
        }).join('') + '</select></label>' + V.trxField(st.trxId, st.method) +
        '<div class="sum-due" data-due-box><span>' + T('due') + '</span><b data-sum="due"></b></div>' +
        '<div class="sum-note" data-sum="extra" hidden></div>' +
        '<div class="party-due-box"><div class="sum-row"><span>' + T('prev_due') + '</span><b data-sum="prev"></b></div>' +
        '<div class="sum-row strong"><span>' + T(isSale ? 'after_sale_due' : 'after_pur_due') + '</span><b data-sum="after"></b></div></div>' +
        (isSale ? '<div class="notice" data-credit hidden></div>' : '') +
        '<label class="field"><span class="label">' + T('note') + ' <em>(' + T('optional') + ')</em></span><textarea class="input" name="note" rows="2">' + esc(st.note) + '</textarea></label>' +
        '<div class="form-errors" data-errors hidden></div>' +
        '<div class="form-actions"><button type="submit" class="btn btn-primary btn-lg btn-block" data-save>' + icon('check') + T(editing ? 'update' : 'save') + '</button>' +
        '<button type="button" class="btn btn-dark btn-block" data-save-print>' + icon('print') + T('save_print') + '</button></div>' +
        '<p class="kbd-hint">' + icon('keyboard') + T('form_shortcuts') + '</p>' +
        '</section></aside></form>';
    }

    function bindAutocomplete() {
      var input = root.querySelector('[name=partyName]');
      var list = root.querySelector('.ac-list');
      var f = root.querySelector('form');
      var sel = -1, res = [];
      function render() {
        var qv = input.value.trim();
        if (!qv) { list.hidden = true; return; }
        res = C.searchParties(S.all(k.col), qv, 6);
        if (!res.length) { list.hidden = true; return; }
        var d = data();
        list.innerHTML = res.map(function (p, i) {
          var s = C.partySummary(p, d, k.kind);
          return '<button type="button" class="ac-item' + (i === sel ? ' active' : '') + '" data-i="' + i + '" role="option"><span class="avatar sm">' + esc(U.initials(p.name)) + '</span>' +
            '<span class="ac-main"><b>' + highlight(p.name, qv) + '</b><small>' + esc([p.phone, p.address].filter(Boolean).join(' · ')) + '</small></span>' +
            '<span class="ac-due ' + (s.due > 0 ? 'neg' : '') + '">' + money(s.due) + '</span></button>';
        }).join('');
        list.hidden = false;
      }
      function pick(p) {
        st.partyId = p.id; st.partyName = p.name; st.phone = p.phone || ''; st.address = p.address || '';
        input.value = p.name; f.phone.value = st.phone; f.address.value = st.address;
        list.hidden = true;
        updateParty(); updateUsual(); updateTotals();
        var firstQty = root.querySelector('[data-items] [name=qty]');
        if (firstQty) firstQty.focus();
      }
      input.addEventListener('input', function () {
        st.partyName = input.value;
        var exact = S.all(k.col).filter(function (p) { return norm(p.name) === norm(input.value); });
        if (exact.length === 1) {
          st.partyId = exact[0].id;
          if (!f.phone.value.trim()) { f.phone.value = st.phone = exact[0].phone || ''; }
          if (!f.address.value.trim()) { f.address.value = st.address = exact[0].address || ''; }
        } else {
          st.partyId = null;
        }
        sel = -1; render(); updateParty(); updateUsual(); updateTotals();
      });
      input.addEventListener('keydown', function (e) {
        if (list.hidden) return;
        if (e.key === 'ArrowDown') { e.preventDefault(); sel = Math.min(res.length - 1, sel + 1); render(); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); sel = Math.max(0, sel - 1); render(); }
        else if (e.key === 'Enter' && sel >= 0) { e.preventDefault(); e.stopPropagation(); pick(res[sel]); }
        else if (e.key === 'Escape') { list.hidden = true; e.stopPropagation(); }
      });
      list.addEventListener('mousedown', function (e) {
        var b = e.target.closest('.ac-item');
        if (!b) return;
        e.preventDefault();
        pick(res[+b.dataset.i]);
      });
      input.addEventListener('blur', function () { setTimeout(function () { list.hidden = true; }, 150); });
      input.addEventListener('focus', render);
    }

    function addProduct(pid) {
      var last = st.items[st.items.length - 1];
      var idx;
      if (last && String(last.qty).trim() === '' && (!last.productId || last.productId === pid)) {
        var p = S.get('products', pid);
        last.productId = pid;
        last.rate = p && defaultRate(p, kind) ? String(defaultRate(p, kind)) : '';
        idx = st.items.length - 1;
      } else {
        st.items.push(blankItem(pid));
        idx = st.items.length - 1;
      }
      renderItems(); updateTotals();
      var qi = root.querySelector('tr[data-i="' + idx + '"] [name=qty]');
      if (qi) qi.focus();
    }

    function showErrors(list) {
      var box = root.querySelector('[data-errors]');
      var uniq = [];
      list.forEach(function (x) { if (uniq.indexOf(x) < 0) uniq.push(x); });
      box.hidden = !uniq.length;
      box.innerHTML = uniq.map(function (x) { return '<div>' + icon('alert') + esc(x) + '</div>'; }).join('');
      if (uniq.length) U.toast(uniq[0], 'error');
    }

    var saving = false;
    function save(print) {
      if (saving) return; // a second press while a question is open must not save twice
      var name = st.partyName.trim(), trx = st.method !== 'cash' ? window.OTLInsights.cleanTrx(st.trxId) : '';
      var rows = st.items.filter(function (it) { return String(it.qty).trim() !== ''; });
      var doc = {
        date: st.date,
        items: rows.map(function (it) { return { productId: it.productId, qty: numOrNaN(it.qty), rate: String(it.rate).trim() === '' ? NaN : numOrNaN(it.rate) }; }),
        discount: optNum(st.discount), charges: optNum(st.charges), paid: optNum(st.paid),
        method: st.method, note: String(st.note || '').trim()
      };
      doc[k.key] = name ? (st.partyId || 'new') : '';
      var stockNow = {};
      var sm = C.stockMap(data());
      for (var pid in sm) stockNow[pid] = sm[pid].current;
      var v = C.validateInvoice(doc, kind, isSale ? { stock: stockNow, previousQty: originalQty } : {});
      if (v.errors.length) { showErrors(v.errors.map(function (e) { return t(e); })); return; }
      showErrors([]);
      var ask = Promise.resolve(true);
      if (v.stockWarnings.length) {
        var msg = v.stockWarnings.map(function (id) {
          var p = S.getRaw('products', id);
          return t('stock_warn', { p: pname(p), n: U.qty(available(id), p ? p.unit : 'bag') });
        }).join('\n');
        ask = U.confirmBox(msg, { okText: t('save') });
      }
      saving = true;
      ask.then(function (ok) { return ok && V.trxOk(trx, editing && editing.id); }).then(function (ok) {
        var c = isSale && st.partyId ? S.get('customers', st.partyId) : null, due = C.invoiceTotals(doc).balance;
        return ok && c && due > 0 ? V.creditOk(c, C.round2(prevBalance() + due)) : ok;
      }).then(function (ok) {
        saving = false;
        if (!ok) return;
        var batch = [];
        var party = st.partyId ? S.get(k.col, st.partyId) : null;
        if (party) {
          if ((party.phone || '') !== st.phone.trim() || (party.address || '') !== st.address.trim()) {
            party = Object.assign({}, party, { phone: st.phone.trim(), address: st.address.trim() });
            batch.push({ col: k.col, rec: party });
          }
        } else {
          party = { id: S.uid(), name: name, phone: st.phone.trim(), address: st.address.trim(), openingDue: 0 };
          batch.push({ col: k.col, rec: party });
        }
        doc[k.key] = party.id;
        var rec;
        if (editing) {
          rec = Object.assign({}, S.getRaw(col, editing.id) || editing, doc);
        } else {
          rec = Object.assign({ id: S.uid(), no: C.nextNumber(data()[col], k.docPrefix) }, doc);
        }
        if (trx) rec.trxId = trx; else delete rec.trxId;
        // a delivery is saved only when something about it was filled in
        var dl = st.delivery;
        if (dl && ['truck', 'driver', 'phone', 'address', 'date'].some(function (key) { return String(dl[key] || '').trim(); })) rec.delivery = V.cleanDelivery(dl);
        else delete rec.delivery;
        batch.push({ col: col, rec: rec });
        S.saveMany(batch);
        if (!editing && !st.noDraft) clearDraft(kind);
        U.toast(t(editing ? (isSale ? 'updated_sale' : 'updated_purchase') : (isSale ? 'saved_sale' : 'saved_purchase'), { no: rec.no }));
        go('#/invoice/' + kind + '/' + rec.id + (print ? '?print=1' : ''));
      });
    }

    function mount(el) {
      if (missing) return;
      root = el;
      var f = el.querySelector('form');
      bindAutocomplete();
      updateParty();
      updateUsual();
      renderItems();
      updateTotals();

      f.addEventListener('input', function (e) {
        var x = e.target, tr = x.closest('tr[data-i]');
        if (x.name.indexOf('dl_') === 0) {
          st.delivery = st.delivery || { status: 'pending' };
          st.delivery[x.name.slice(3)] = x.value;
          st.dlSuggested = false;
          storeDraft(kind, st);
          return;
        }
        if (tr) {
          var it = st.items[+tr.dataset.i];
          if (x.name === 'qty') { it.qty = x.value; tr.querySelector('[data-unit]').textContent = U.unitName(unitOf(it), n(it.qty)); }
          else if (x.name === 'rate') it.rate = x.value;
          tr.querySelector('[data-amt]').innerHTML = money(C.lineAmount(n(it.qty), n(it.rate)));
          root.querySelectorAll('[data-items] tr[data-i]').forEach(checkRow);
          updateTotals();
          return;
        }
        if (['discount', 'charges', 'paid', 'trxId', 'note', 'phone', 'address', 'date'].indexOf(x.name) >= 0) {
          st[x.name] = x.value;
          if (x.name === 'date') st.dateTouched = x.value !== today();
          updateTotals();
        }
      });

      f.addEventListener('change', function (e) {
        var x = e.target;
        if (x.name === 'productId') {
          var i = +x.closest('tr').dataset.i, it = st.items[i];
          var old = S.getRaw('products', it.productId);
          var oldDefault = old ? String(defaultRate(old, kind)) : '';
          it.productId = x.value;
          var p = S.get('products', it.productId);
          if (p && (!String(it.rate).trim() || it.rate === oldDefault)) it.rate = defaultRate(p, kind) ? String(defaultRate(p, kind)) : '';
          renderItems(); updateTotals();
          var qi = root.querySelector('tr[data-i="' + i + '"] [name=qty]');
          if (qi) qi.focus();
        } else if (x.name === 'method' || x.name === 'date') {
          st[x.name] = x.value;
          if (x.name === 'date') st.dateTouched = x.value !== today();
          if (x.name === 'method') f.querySelector('[data-trx-field]').hidden = x.value === 'cash';
          updateTotals();
        }
      });
      if (isSale) f.querySelector('.dl-details').addEventListener('toggle', function (e) {
        // opening the delivery part suggests the bill's date and the customer's address
        // (closing it again without typing anything takes them back)
        if (e.target.open === !!st.delivery || (!e.target.open && !st.dlSuggested)) return;
        st.dlSuggested = e.target.open;
        st.delivery = e.target.open ? { status: 'pending', date: st.date, address: st.address } : null;
        f.dl_date.value = st.delivery ? st.date : ''; f.dl_address.value = st.delivery ? st.address : '';
        storeDraft(kind, st);
      });

      f.addEventListener('click', function (e) {
        var b;
        if ((b = e.target.closest('[data-usual-item]'))) {
          var uid = b.dataset.usualItem, line = { productId: uid, qty: b.dataset.q, rate: b.dataset.r }, end = st.items[st.items.length - 1];
          if (end && String(end.qty).trim() === '') st.items[st.items.length - 1] = line; else st.items.push(line);
          renderItems(); updateTotals();
        } else if ((b = e.target.closest('[data-add-row]'))) {
          st.items.push(blankItem(''));
          renderItems(); updateTotals();
          var sels = root.querySelectorAll('[data-items] [name=productId]');
          sels[sels.length - 1].focus();
        } else if ((b = e.target.closest('[data-add-product]'))) {
          addProduct(b.dataset.addProduct);
        } else if ((b = e.target.closest('[data-remove]'))) {
          st.items.splice(+b.closest('tr').dataset.i, 1);
          if (!st.items.length) st.items.push(blankItem(''));
          renderItems(); updateTotals();
        } else if ((b = e.target.closest('[data-full-paid]'))) {
          var tt = C.invoiceTotals(docForCalc());
          st.paid = String(tt.total);
          f.paid.value = st.paid;
          updateTotals();
        } else if ((b = e.target.closest('[data-save-print]'))) {
          save(true);
        }
      });

      f.addEventListener('keydown', function (e) {
        if ((e.ctrlKey || e.metaKey) && (e.key === 's' || e.key === 'S')) { e.preventDefault(); save(false); return; }
        if (e.key !== 'Enter' || e.target.tagName !== 'INPUT' || e.target.name === 'partyName') return;
        e.preventDefault();
        var tr = e.target.closest('tr[data-i]');
        if (tr && (e.target.name === 'qty' || e.target.name === 'rate')) {
          if (e.target.name === 'qty') { tr.querySelector('[name=rate]').focus(); return; }
          var i = +tr.dataset.i;
          if (i === st.items.length - 1) {
            st.items.push(blankItem(''));
            renderItems(); updateTotals();
          }
          var next = root.querySelector('tr[data-i="' + (i + 1) + '"] [name=productId]');
          if (next) next.focus();
        }
      });

      f.addEventListener('submit', function (e) { e.preventDefault(); save(false); });

      var clear = el.querySelector('[data-clear]');
      if (clear) clear.addEventListener('click', function () {
        if (!st.noDraft) clearDraft(kind);
        st = fresh();
        el.innerHTML = html();
        mount(el);
      });
    }

    return {
      nav: kind,
      live: false,
      addScanned: missing ? null : addScanned,
      title: function () { return editing ? t(isSale ? 'sale_edit_title' : 'pur_edit_title', { no: editing.no }) : t(isSale ? 'sale_title' : 'pur_title'); },
      html: html,
      mount: mount,
      onData: function () {
        if (!root || missing) return;
        root.querySelectorAll('[data-items] tr[data-i]').forEach(function (tr) {
          var it = st.items[+tr.dataset.i];
          if (!it) return;
          tr.querySelector('[data-stock-hint]').innerHTML = stockHint(it.productId);
          checkRow(tr);
        });
        updateParty();
        updateTotals();
      }
    };
  }

  /* ---------- invoice view ---------- */

  function InvoiceView(kind, id, q) {
    var col = kind === 'sale' ? 'sales' : 'purchases';
    var printOnce = q && q.get('print') === '1';
    return {
      nav: kind,
      title: function () { var d = S.get(col, id); return (d ? d.no + ' · ' : '') + t(kind === 'sale' ? 'tx_sale' : 'tx_purchase'); },
      html: function () {
        var doc = S.get(col, id);
        if (!doc) return notFound();
        var k = kind === 'sale' ? KIND.customer : KIND.supplier;
        return pageHead(doc.no + ' — ' + t(kind === 'sale' ? 'tx_sale' : 'tx_purchase'), U.date(doc.date),
          '<button type="button" class="btn btn-ghost" data-del>' + icon('trash') + T('delete') + '</button>' +
          '<a class="btn btn-ghost" href="#/' + kind + '/' + doc.id + '">' + icon('edit') + T('edit') + '</a>' +
          '<a class="btn btn-ghost" href="#/' + kind + '/new">' + icon('plus') + T(kind === 'sale' ? 'new_sale_btn' : 'new_purchase_btn') + '</a>' +
          (kind === 'sale' ? '<button type="button" class="btn btn-ghost" data-dl-edit="' + doc.id + '">' + icon('truck') + T(doc.delivery ? 'dl_edit' : 'dl_add') + '</button>' : '') +
          '<button type="button" class="btn btn-ghost" data-share>' + icon('send') + T('share') + '</button>' +
          '<button type="button" class="btn btn-ghost" data-receipt>' + icon('receipt') + T('rc_small') + '</button>' +
          '<button type="button" class="btn btn-ghost" data-dl="png" title="' + T('download_png_hint') + '">' + icon('download') + T('download_png') + '</button>' +
          '<button type="button" class="btn btn-dark" data-dl="pdf" title="' + T('download_pdf_hint') + '">' + icon('download') + T('download_pdf') + '</button>' +
          '<button type="button" class="btn btn-primary" data-print>' + icon('print') + T('print') + '</button>',
          k.detail + doc[k.key]) + (kind === 'sale' ? V.deliveryStrip(doc) : '') +
          '<div class="invoice-sheet">' + invoiceDoc(kind, doc) + '</div>';
      },
      mount: function (el) {
        var doc = S.get(col, id);
        if (!doc) return;
        el.querySelector('[data-print]').addEventListener('click', function () { U.printHtml(invoiceDoc(kind, S.get(col, id) || doc)); });
        el.querySelector('[data-receipt]').addEventListener('click', function () { V.receiptModal(V.billReceipt(kind, S.get(col, id) || doc)); });
        el.querySelector('[data-share]').addEventListener('click', function (e) { V.shareBill(kind, S.get(col, id) || doc, e.currentTarget); });
        el.querySelectorAll('[data-dl]').forEach(function (b) {
          b.addEventListener('click', function () { downloadInvoice(kind, S.get(col, id) || doc, b.dataset.dl, b); });
        });
        el.querySelector('[data-del]').addEventListener('click', function () {
          var k = kind === 'sale' ? KIND.customer : KIND.supplier;
          deleteTx(kind, id, function () { go(k.detail + doc[k.key]); });
        });
        if (printOnce) {
          printOnce = false;
          history.replaceState(null, '', '#/invoice/' + kind + '/' + id);
          setTimeout(function () { U.printHtml(invoiceDoc(kind, doc)); }, 350);
        }
      }
    };
  }

  /* ---------- party list ---------- */

  function PartyList(kind, q) {
    var k = KIND[kind], isC = kind === 'customer';
    var state = { q: (q && q.get('q')) || '', onlyDue: !!(q && q.get('due')), sort: q && q.get('due') ? 'due' : 'name' };
    var root = null, shown = {};

    function html() {
      return pageHead(t(isC ? 'cust_title' : 'sup_title'), '<span data-sub></span>',
        (isC ? '<a class="btn btn-dark" href="#/sale/new">' + icon('sale') + T('new_sale_btn') + '</a>' : '<a class="btn btn-dark" href="#/purchase/new">' + icon('purchase') + T('new_purchase_btn') + '</a>') +
        '<button type="button" class="btn btn-primary" data-add>' + icon('plus') + T(isC ? 'cust_add' : 'sup_add') + '</button>') +
        '<div class="toolbar card"><div class="search-box">' + icon('search') +
        '<input class="input" type="search" data-q value="' + esc(state.q) + '" placeholder="' + T(isC ? 'cust_search_ph' : 'sup_search_ph') + '" aria-label="' + T('search') + '"></div>' +
        '<label class="switch"><input type="checkbox" data-only-due' + (state.onlyDue ? ' checked' : '') + '><span class="track"></span>' + T('only_due') + '</label>' +
        '<select class="input select-sm" data-sort aria-label="' + T('sort_name') + '">' + ['name', 'due', 'bill', 'recent'].map(function (s) {
          return '<option value="' + s + '"' + (state.sort === s ? ' selected' : '') + '>' + T('sort_' + s) + '</option>';
        }).join('') + '</select></div>' +
        '<div data-list></div>';
    }

    function refresh() {
      if (!root) return;
      var d = data();
      var all = S.all(k.col);
      var sums = {};
      var totalDue = 0;
      all.forEach(function (p) { sums[p.id] = C.partySummary(p, d, kind); totalDue += C.toUnits(sums[p.id].due); });
      root.querySelector('[data-sub]').innerHTML = T(isC ? 'cust_sub' : 'sup_sub', { n: U.loc(all.length), x: money(totalDue / 100) });
      var rows = C.searchParties(all, state.q).map(function (p) { return { p: p, s: sums[p.id] }; });
      if (state.onlyDue) rows = rows.filter(function (r) { return r.s.due > 0; });
      if (state.sort === 'due') rows.sort(function (a, b) { return b.s.balance - a.s.balance; });
      else if (state.sort === 'bill') rows.sort(function (a, b) { return b.s.totalBill - a.s.totalBill; });
      else if (state.sort === 'recent') rows.sort(function (a, b) { return (b.s.lastDate || '') < (a.s.lastDate || '') ? -1 : (b.s.lastDate || '') > (a.s.lastDate || '') ? 1 : 0; });
      else if (!state.q) rows.sort(function (a, b) { return a.p.name.localeCompare(b.p.name); });
      var tb = 0, tp = 0, td = 0;
      rows.forEach(function (r) { tb += C.toUnits(r.s.totalBill); tp += C.toUnits(r.s.totalPaid); td += C.toUnits(r.s.due); });
      var emptyText = state.q ? t('empty_search', { q: state.q }) : t(isC ? 'empty_customers' : 'empty_suppliers');
      var box = root.querySelector('[data-list]'), n0 = listStart(shown, [state.q, state.onlyDue, state.sort].join('|'));
      box.innerHTML = '<div class="card table-card"><div class="table-wrap"><table class="table responsive clickable">' +
        '<thead><tr><th>' + T('name') + '</th><th>' + T('address') + '</th><th class="r">' + T('total_bill') + '</th><th class="r">' + T('total_paid') + '</th><th class="r">' + T('current_due') + '</th><th>' + T('last_activity') + '</th><th class="r">' + T('actions') + '</th></tr></thead><tbody>' +
        (rows.length ? rows.slice(0, n0).map(row).join('') : emptyRow(7, emptyText)) +
        '</tbody>' + (rows.length ? '<tfoot><tr><td colspan="2">' + T('total') + ' (' + U.loc(rows.length) + ')</td><td class="r">' + money(tb / 100) + '</td><td class="r">' + money(tp / 100) + '</td><td class="r"><span class="amt neg">' + money(td / 100) + '</span></td><td colspan="2"></td></tr></tfoot>' : '') +
        '</table></div></div>';
      listMore(box, rows, row, shown);

      function row(r) {
          var p = r.p, s = r.s;
          return '<tr data-href="' + k.detail + p.id + '"><td data-label="' + T('name') + '"><div class="cell-party"><span class="avatar">' + esc(U.initials(p.name)) + '</span><div><b>' + highlight(p.name, state.q) + '</b><small>' + (p.phone ? icon('phone') + esc(p.phone) : '—') + '</small></div></div></td>' +
            '<td data-label="' + T('address') + '">' + (p.address ? highlight(p.address, state.q) : '<span class="muted">—</span>') + '</td>' +
            '<td class="r" data-label="' + T('total_bill') + '">' + money(s.totalBill) + '<small class="cell-sub">' + T('kpi_invoices', { n: U.loc(s.invoiceCount) }) + '</small></td>' +
            '<td class="r" data-label="' + T('total_paid') + '">' + money(s.totalPaid) + '</td>' +
            '<td class="r" data-label="' + T('current_due') + '">' + dueBadge(s) + '</td>' +
            '<td data-label="' + T('last_activity') + '">' + (s.lastDate ? U.date(s.lastDate) : '<span class="muted">—</span>') + '</td>' +
            '<td class="r actions" data-label="' + T('actions') + '"><div class="row-actions">' +
            '<button type="button" class="icon-btn accent" data-pay="' + p.id + '" title="' + T(isC ? 'receive_payment' : 'pay_supplier') + '" aria-label="' + T(isC ? 'receive_payment' : 'pay_supplier') + '">' + icon('money') + '</button>' +
            '<a class="icon-btn" href="#/' + k.docKind + '/new?' + (isC ? 'c' : 's') + '=' + p.id + '" title="' + T(isC ? 'new_sale_btn' : 'new_purchase_btn') + '" aria-label="' + T(isC ? 'new_sale_btn' : 'new_purchase_btn') + '">' + icon(isC ? 'sale' : 'purchase') + '</a>' +
            '<button type="button" class="icon-btn" data-edit="' + p.id + '" title="' + T('edit') + '" aria-label="' + T('edit') + '">' + icon('edit') + '</button>' +
            '<button type="button" class="icon-btn danger" data-del="' + p.id + '" title="' + T('delete') + '" aria-label="' + T('delete') + '">' + icon('trash') + '</button></div></td></tr>';
      }
    }

    function mount(el) {
      root = el;
      refresh();
      var qi = el.querySelector('[data-q]');
      qi.addEventListener('input', function () { state.q = qi.value; refresh(); });
      el.querySelector('[data-only-due]').addEventListener('change', function (e) { state.onlyDue = e.target.checked; refresh(); });
      el.querySelector('[data-sort]').addEventListener('change', function (e) { state.sort = e.target.value; refresh(); });
      el.querySelector('[data-add]').addEventListener('click', function () { partyModal(kind, null, function (p) { go(k.detail + p.id); }); });
      el.querySelector('[data-list]').addEventListener('click', function (e) {
        var b = e.target.closest('[data-pay],[data-edit],[data-del]');
        if (b) {
          e.stopPropagation();
          var p = S.get(k.col, b.dataset.pay || b.dataset.edit || b.dataset.del);
          if (!p) return;
          if (b.dataset.pay) paymentModal(kind, p.id);
          else if (b.dataset.edit) partyModal(kind, p);
          else deleteParty(kind, p);
          return;
        }
        if (e.target.closest('a')) return;
        var tr = e.target.closest('tr[data-href]');
        if (tr) go(tr.dataset.href);
      });
      if (state.q) { qi.focus(); qi.setSelectionRange(qi.value.length, qi.value.length); }
    }

    return { nav: isC ? 'customers' : 'suppliers', title: function () { return t(isC ? 'cust_title' : 'sup_title'); }, html: html, mount: mount, refresh: refresh };
  }

  /* ---------- due list (customers who owe us / suppliers we owe) ---------- */

  var AGE_BUCKETS = [
    ['d0_30', 'age_0_30', 'ag-1'], ['d31_60', 'age_31_60', 'ag-2'], ['d61_90', 'age_61_90', 'ag-3'], ['d90', 'age_90', 'ag-4'], ['opening', 'age_opening', 'ag-0']
  ];

  /** Count text with English singular: "1 day" / "5 days" (Bangla has one form). */
  function tn(key, n) { return T(n === 1 ? key.replace(/_n$/, '_one') : key, { n: U.loc(n) }); }

  function dueRows(kind, d) {
    var td = today();
    return S.all(KIND[kind].col).map(function (p) {
      return { p: p, s: C.partySummary(p, d, kind), a: C.dueAging(p, d, kind, td) };
    });
  }

  function dueReportDoc(kind, rows, totals) {
    var isC = kind === 'customer';
    return '<div class="invoice">' +
      printHeader(isC ? 'due_report_cust' : 'due_report_sup', '<table class="inv-meta-t"><tr><td>' + T('date') + '</td><td>' + U.date(today()) + '</td></tr>' +
        '<tr><td>' + T('due_count') + '</td><td>' + U.loc(rows.length) + '</td></tr></table>') +
      '<table class="inv-items"><thead><tr><th>' + T('sl') + '</th><th>' + T('name') + '</th><th>' + T('phone') + '</th><th class="r">' + T('total_bill') + '</th><th class="r">' + T('total_paid') + '</th><th class="r">' + T('current_due') + '</th><th>' + T('oldest_unpaid') + '</th></tr></thead><tbody>' +
      rows.map(function (r, i) {
        return '<tr><td>' + U.loc(i + 1) + '</td><td><b>' + esc(r.p.name) + '</b>' + (r.p.address ? '<br><small>' + esc(r.p.address) + '</small>' : '') + '</td><td>' + esc(r.p.phone || '—') + '</td>' +
          '<td class="r">' + money(r.s.totalBill) + '</td><td class="r">' + money(r.s.totalPaid) + '</td><td class="r"><b>' + money(r.s.due) + '</b></td>' +
          '<td>' + (r.a.oldestDate ? U.date(r.a.oldestDate) + ' (' + tn('days_n', r.a.oldestDays) + ')' : T('age_opening')) + '</td></tr>';
      }).join('') + '</tbody></table>' +
      '<div class="inv-bottom"><div></div><table class="inv-totals"><tr class="grand"><td>' + T(isC ? 'due_total_cust' : 'due_total_sup') + '</td><td>' + money(totals.due) + '</td></tr></table></div>' +
      '<div class="inv-foot">' + esc(shopName()) + ' · ' + T('printed_on', { d: U.date(today()) }) + '</div></div>';
  }

  function DueView(q) {
    var state = { kind: q && q.get('tab') === 'suppliers' ? 'supplier' : 'customer', q: '', sort: 'due', open: {} };
    var root = null, lastRows = [], lastTotals = { due: 0 }, shown = {};

    function html() {
      return pageHead(t('due_title'), T('due_sub'),
        '<button type="button" class="btn btn-ghost" data-due-csv>' + icon('download') + T('export_csv') + '</button>' +
        '<button type="button" class="btn btn-primary" data-due-print>' + icon('print') + T('print_list') + '</button>') +
        '<div class="toolbar card"><div class="segmented" data-due-tab>' +
        '<label><input type="radio" name="dk" value="customer"' + (state.kind === 'customer' ? ' checked' : '') + '><span>' + icon('users') + T('due_tab_cust') + '</span></label>' +
        '<label><input type="radio" name="dk" value="supplier"' + (state.kind === 'supplier' ? ' checked' : '') + '><span>' + icon('factory') + T('due_tab_sup') + '</span></label></div>' +
        '<div class="search-box">' + icon('search') + '<input class="input" type="search" data-due-q placeholder="' + T('due_search_ph') + '" aria-label="' + T('search') + '"></div>' +
        '<select class="input select-sm" data-due-sort aria-label="' + T('sort_due') + '">' + ['due', 'oldest', 'name'].map(function (s) {
          return '<option value="' + s + '"' + (state.sort === s ? ' selected' : '') + '>' + T('due_sort_' + s) + '</option>';
        }).join('') + '</select></div>' +
        '<div data-due-body></div>';
    }

    function refresh() {
      if (!root) return;
      var kind = state.kind, isC = kind === 'customer', k = KIND[kind];
      var d = data();
      var all = dueRows(kind, d);
      var due = all.filter(function (r) { return r.s.due > 0; });
      var totalU = 0, overdueU = 0, advanceU = 0, buckets = { opening: 0, d0_30: 0, d31_60: 0, d61_90: 0, d90: 0 };
      var oldest = null;
      all.forEach(function (r) { advanceU += C.toUnits(r.s.advance); });
      due.forEach(function (r) {
        totalU += C.toUnits(r.s.due);
        for (var b in buckets) buckets[b] += C.toUnits(r.a.buckets[b]);
        overdueU += C.toUnits(r.a.buckets.d31_60) + C.toUnits(r.a.buckets.d61_90) + C.toUnits(r.a.buckets.d90);
        if (r.a.oldestDate && (!oldest || r.a.oldestDays > oldest.a.oldestDays)) oldest = r;
      });
      var ids = {};
      C.searchParties(due.map(function (r) { return r.p; }), state.q).forEach(function (p) { ids[p.id] = true; });
      var rows = due.filter(function (r) { return ids[r.p.id]; });
      if (state.sort === 'due') rows.sort(function (a, b) { return b.s.due - a.s.due; });
      else if (state.sort === 'oldest') rows.sort(function (a, b) { return (b.a.oldestDays || -1) - (a.a.oldestDays || -1) || b.s.due - a.s.due; });
      else rows.sort(function (a, b) { return a.p.name.localeCompare(b.p.name); });
      lastRows = rows;
      lastTotals = { due: totalU / 100 };

      var h = '<div class="kpi-grid kpi-4">' +
        kpi({ id: 'due-total', label: t(isC ? 'due_total_cust' : 'due_total_sup'), value: money(totalU / 100), sub: T(isC ? 'due_count_cust' : 'due_count_sup', { n: U.loc(due.length) }), icon: isC ? 'users' : 'factory', href: '#/dues' + (isC ? '' : '?tab=suppliers'), tone: 'alert' }) +
        kpi({ id: 'due-overdue', label: t('due_overdue'), value: money(overdueU / 100), sub: T('due_overdue_sub'), icon: 'alert', href: '#/dues' + (isC ? '' : '?tab=suppliers') }) +
        kpi({ id: 'due-oldest', label: t('due_oldest'), value: oldest ? tn('days_n', oldest.a.oldestDays) : '—', sub: oldest ? esc(oldest.p.name) : T('due_none_short'), icon: 'receipt', href: oldest ? k.detail + oldest.p.id : '#/dues' }) +
        kpi({ id: 'due-advance', label: t(isC ? 'due_advance_cust' : 'due_advance_sup'), value: money(advanceU / 100), sub: T('due_advance_sub'), icon: 'wallet', href: k.list }) +
        '</div>';

      // ageing breakdown
      h += '<section class="card"><div class="card-head"><h2>' + icon('trend') + T('due_ageing') + '</h2><span class="muted">' + T('due_ageing_sub') + '</span></div>' +
        '<div class="age-bar" role="img" aria-label="' + T('due_ageing') + '">' + AGE_BUCKETS.map(function (b) {
          var v = buckets[b[0]];
          return v > 0 ? '<i class="' + b[2] + '" style="width:' + (v / totalU * 100).toFixed(2) + '%" title="' + esc(t(b[1])) + ': ' + esc(U.money(v / 100)) + '"></i>' : '';
        }).join('') + '</div><div class="age-tiles">' + AGE_BUCKETS.map(function (b) {
          var v = buckets[b[0]];
          if (b[0] === 'opening' && !v) return '';
          return '<div class="age-tile"><span class="age-dot ' + b[2] + '"></span><div><span class="age-label">' + T(b[1]) + '</span><b>' + money(v / 100) + '</b>' +
            '<small>' + (totalU ? U.loc(Math.round(v / totalU * 100)) + '%' : '—') + '</small></div></div>';
        }).join('') + '</div></section>';

      // list
      var emptyText = state.q ? t('empty_search', { q: state.q }) : t(isC ? 'due_empty_cust' : 'due_empty_sup');
      var tb = 0, tp = 0, tdu = 0;
      rows.forEach(function (r) { tb += C.toUnits(r.s.totalBill); tp += C.toUnits(r.s.totalPaid); tdu += C.toUnits(r.s.due); });
      h += '<div class="card table-card"><div class="table-wrap"><table class="table responsive due-table">' +
        '<thead><tr><th>' + T('name') + '</th><th class="r">' + T('total_bill') + '</th><th class="r">' + T('total_paid') + '</th><th class="r">' + T('current_due') + '</th><th>' + T('unpaid_bills') + '</th><th>' + T('oldest_unpaid') + '</th><th>' + T('last_payment') + '</th><th class="r">' + T('actions') + '</th></tr></thead><tbody>' +
        (rows.length ? rows.slice(0, listStart(shown, [state.kind, state.q, state.sort].join('|'))).map(row).join('') : emptyRow(8, emptyText)) + '</tbody>' +
        (rows.length ? '<tfoot><tr><td>' + T('total') + ' (' + U.loc(rows.length) + ')</td><td class="r">' + money(tb / 100) + '</td><td class="r">' + money(tp / 100) + '</td><td class="r"><span class="amt neg">' + money(tdu / 100) + '</span></td><td colspan="4"></td></tr></tfoot>' : '') +
        '</table></div></div>';
      var box = root.querySelector('[data-due-body]');
      box.innerHTML = h;
      if (rows.length) listMore(box, rows, row, shown);

      function row(r) {
          var p = r.p, s = r.s, a = r.a, open = !!state.open[p.id];
          var ageCls = a.oldestDays == null ? 'ag-0' : a.oldestDays > 90 ? 'ag-4' : a.oldestDays > 60 ? 'ag-3' : a.oldestDays > 30 ? 'ag-2' : 'ag-1';
          var main = '<tr class="due-row' + (open ? ' open' : '') + '" data-toggle="' + p.id + '">' +
            '<td data-label="' + T('name') + '"><div class="cell-party"><span class="avatar">' + esc(U.initials(p.name)) + '</span><div><b>' + highlight(p.name, state.q) + '</b>' +
            '<small>' + (p.phone ? icon('phone') + esc(p.phone) : '—') + (p.address ? ' · ' + highlight(p.address, state.q) : '') + '</small></div></div></td>' +
            '<td class="r" data-label="' + T('total_bill') + '">' + money(s.totalBill) + '</td>' +
            '<td class="r" data-label="' + T('total_paid') + '">' + money(s.totalPaid) + '</td>' +
            '<td class="r" data-label="' + T('current_due') + '"><span class="amt neg">' + money(s.due) + '</span></td>' +
            '<td data-label="' + T('unpaid_bills') + '">' + tn('bills_n', a.unpaid.filter(function (u) { return u.doc; }).length) + (a.hasOpening ? ' <small class="muted">+ ' + T('age_opening') + '</small>' : '') + '</td>' +
            '<td data-label="' + T('oldest_unpaid') + '">' + (a.oldestDate ? '<span class="age-pill ' + ageCls + '">' + tn('days_n', a.oldestDays) + '</span><small class="cell-sub">' + U.date(a.oldestDate) + '</small>' : '<span class="age-pill ag-0">' + T('age_opening') + '</span>') + '</td>' +
            '<td data-label="' + T('last_payment') + '">' + (a.lastPaymentDate ? U.date(a.lastPaymentDate) : '<span class="muted">' + T('never') + '</span>') + '</td>' +
            '<td class="r actions" data-label="' + T('actions') + '"><div class="row-actions">' +
            '<button type="button" class="icon-btn accent" data-pay="' + p.id + '" title="' + T(isC ? 'receive_payment' : 'pay_supplier') + '" aria-label="' + T(isC ? 'receive_payment' : 'pay_supplier') + '">' + icon('money') + '</button>' +
            (isC ? '<button type="button" class="icon-btn" data-remind="' + p.id + '" title="' + T('remind') + '" aria-label="' + T('remind') + '">' + icon('bell') + '</button>' : '') +
            (p.phone ? '<a class="icon-btn" href="tel:' + esc(p.phone.replace(/[^\d+]/g, '')) + '" title="' + T('call') + '" aria-label="' + T('call') + '">' + icon('phone') + '</a>' : '') +
            '<a class="icon-btn" href="' + k.detail + p.id + '" title="' + T('view') + '" aria-label="' + T('view') + '">' + icon('eye') + '</a>' +
            '<button type="button" class="icon-btn" data-toggle-btn="' + p.id + '" title="' + T('due_details') + '" aria-label="' + T('due_details') + '" aria-expanded="' + open + '">' + icon('list') + '</button></div></td></tr>';
          var detail = open ? '<tr class="due-detail"><td colspan="8"><div class="due-detail-box">' +
            '<div class="dd-head"><b>' + T('due_breakdown', { name: p.name }) + '</b><span class="muted">' + T('due_fifo_note') + '</span></div>' +
            '<table class="table mini"><thead><tr><th>' + T('ref') + '</th><th>' + T('date') + '</th><th>' + T('age') + '</th><th>' + T('items_section') + '</th><th class="r">' + T('bill') + '</th><th class="r">' + T('due') + '</th></tr></thead><tbody>' +
            a.unpaid.map(function (u) {
              return '<tr><td>' + (u.doc ? '<a class="mono" href="#/invoice/' + u.type + '/' + u.doc.id + '">' + esc(u.doc.no || '') + '</a>' : T('ledger_opening')) + '</td>' +
                '<td>' + (u.date ? U.date(u.date) : '—') + '</td><td>' + (u.ageDays == null ? '—' : tn('days_n', u.ageDays)) + '</td>' +
                '<td><small>' + (u.doc ? esc(itemsSummary(u.doc.items, byId(d.products))) : '') + '</small></td>' +
                '<td class="r">' + money(u.total) + '</td><td class="r"><b class="amt neg">' + money(u.remaining) + '</b></td></tr>';
            }).join('') + '</tbody><tfoot><tr><td colspan="5">' + T('current_due') + '</td><td class="r"><b>' + money(s.due) + '</b></td></tr></tfoot></table>' +
            '<div class="btn-row"><button type="button" class="btn btn-primary btn-sm" data-pay="' + p.id + '">' + icon('money') + T(isC ? 'receive_payment' : 'pay_supplier') + '</button>' +
            (isC ? '<button type="button" class="btn btn-ghost btn-sm" data-remind="' + p.id + '">' + icon('bell') + T('remind') + '</button><button type="button" class="btn btn-ghost btn-sm" data-collect="' + p.id + '">' + icon('phone') + T('collect') + '</button>' : '') +
            '<button type="button" class="btn btn-ghost btn-sm" data-statement="' + p.id + '">' + icon('print') + T('print_statement') + '</button>' +
            '<a class="btn btn-ghost btn-sm" href="' + k.detail + p.id + '">' + icon('eye') + T('full_details') + '</a></div></div></td></tr>' : '';
          return main + detail;
      }
    }

    function mount(el) {
      root = el;
      refresh();
      el.querySelector('[data-due-tab]').addEventListener('change', function (e) {
        state.kind = e.target.value; state.open = {};
        history.replaceState(null, '', '#/dues' + (state.kind === 'supplier' ? '?tab=suppliers' : ''));
        refresh();
      });
      el.querySelector('[data-due-q]').addEventListener('input', function (e) { state.q = e.target.value; refresh(); });
      el.querySelector('[data-due-sort]').addEventListener('change', function (e) { state.sort = e.target.value; refresh(); });
      el.querySelector('[data-due-print]').addEventListener('click', function () { U.printHtml(dueReportDoc(state.kind, lastRows, lastTotals)); });
      el.querySelector('[data-due-csv]').addEventListener('click', function () {
        var head = [t('name'), t('phone'), t('address'), t('total_bill'), t('total_paid'), t('current_due'), t('unpaid_bills'), t('oldest_unpaid'), t('age'), t('last_payment')];
        var lines = [head].concat(lastRows.map(function (r) {
          return [r.p.name, r.p.phone || '', r.p.address || '', r.s.totalBill, r.s.totalPaid, r.s.due,
            r.a.unpaid.filter(function (u) { return u.doc; }).length, r.a.oldestDate || '', r.a.oldestDays == null ? '' : r.a.oldestDays, r.a.lastPaymentDate || ''];
        }));
        var csv = lines.map(function (row) { return row.map(function (v) { var s = String(v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }).join(','); }).join('\r\n');
        U.downloadFile('due-list-' + (state.kind === 'customer' ? 'customers' : 'suppliers') + '-' + today() + '.csv', '\uFEFF' + csv, 'text/csv;charset=utf-8');
      });
      el.querySelector('[data-due-body]').addEventListener('click', function (e) {
        var b = e.target.closest('[data-pay],[data-statement],[data-toggle-btn]');
        if (b && b.dataset.pay) { e.stopPropagation(); paymentModal(state.kind, b.dataset.pay); return; }
        if (b && b.dataset.statement) {
          e.stopPropagation();
          var party = S.get(KIND[state.kind].col, b.dataset.statement);
          if (party) U.printHtml(statementDoc(state.kind, party));
          return;
        }
        if (e.target.closest('a,[data-remind],[data-collect]')) return;
        var tr = e.target.closest('[data-toggle-btn],[data-toggle]');
        if (!tr) return;
        var id = tr.dataset.toggleBtn || tr.dataset.toggle;
        state.open[id] = !state.open[id];
        refresh();
      });
    }

    return { nav: 'dues', title: function () { return t('due_title'); }, html: html, mount: mount, refresh: refresh };
  }

  /* ---------- party detail ---------- */

  function PartyDetail(kind, id) {
    var k = KIND[kind], isC = kind === 'customer';
    return {
      nav: isC ? 'customers' : 'suppliers',
      title: function () { var p = S.get(k.col, id); return p ? p.name : t('not_found'); },
      html: function () {
        var p = S.get(k.col, id);
        if (!p) return notFound();
        var d = data(), s = C.partySummary(p, d, kind), rows = C.partyLedger(p, d, kind);
        return pageHead(p.name, T(isC ? 'cust_details' : 'sup_details'), '', k.list) +
          '<section class="card party-hero"><div class="ph-left"><span class="avatar xl">' + esc(U.initials(p.name)) + '</span><div>' +
          '<h2>' + esc(p.name) + '</h2>' +
          '<div class="ph-meta">' + (p.phone ? '<a href="tel:' + esc(p.phone.replace(/[^0-9+]/g, '')) + '">' + icon('phone') + esc(p.phone) + '</a>' : '') +
          (p.address ? '<span>' + icon('globe') + esc(p.address) + '</span>' : '') + '</div>' +
          (p.note ? '<p class="muted">' + esc(p.note) + '</p>' : '') + '</div></div>' +
          '<div class="ph-actions">' +
          '<button type="button" class="btn btn-primary" data-pay>' + icon('money') + T(isC ? 'receive_payment' : 'pay_supplier') + '</button>' +
          '<a class="btn btn-dark" href="#/' + k.docKind + '/new?' + (isC ? 'c' : 's') + '=' + p.id + '">' + icon(isC ? 'sale' : 'purchase') + T(isC ? 'new_sale_btn' : 'new_purchase_btn') + '</a>' +
          (p.phone ? '<a class="btn btn-ghost" href="tel:' + esc(p.phone.replace(/[^0-9+]/g, '')) + '">' + icon('phone') + T('call') + '</a>' : '') +
          (isC && s.due > 0 ? '<button type="button" class="btn btn-ghost" data-remind="' + p.id + '">' + icon('bell') + T('remind') + '</button><button type="button" class="btn btn-ghost" data-collect="' + p.id + '">' + icon('phone') + T('collect') + '</button>' : '') +
          '<button type="button" class="btn btn-ghost" data-print>' + icon('print') + T('print_statement') + '</button>' +
          '<button type="button" class="btn btn-ghost" data-edit>' + icon('edit') + T('edit') + '</button>' +
          '<button type="button" class="btn btn-ghost danger" data-delete>' + icon('trash') + T('delete') + '</button>' +
          '</div></section>' +
          '<div class="kpi-grid five">' +
          kpi({ label: t('total_bill'), value: money(s.totalBill), sub: T('kpi_invoices', { n: U.loc(s.invoiceCount) }), icon: 'receipt', href: '#' + location.hash.slice(1) }) +
          kpi({ label: t('total_paid'), value: money(s.totalPaid), icon: 'wallet', href: '#' + location.hash.slice(1) }) +
          kpi({ label: t(s.advance > 0 ? 'advance' : 'current_due'), value: money(s.advance > 0 ? s.advance : s.due), icon: 'alert', tone: s.due > 0 ? 'alert' : 'default', href: '#' + location.hash.slice(1), sub: [s.openingDue ? T('opening_due') + ': ' + money(s.openingDue) : '', isC && p.creditLimit ? T('credit_limit') + ': ' + money(p.creditLimit) : ''].filter(Boolean).join(' · ') }) +
          kpi({ label: t('invoices_count'), value: U.loc(s.invoiceCount), icon: isC ? 'sale' : 'purchase', href: '#' + location.hash.slice(1) }) +
          kpi({ label: t('last_activity'), value: s.lastDate ? U.date(s.lastDate) : '—', icon: 'list', href: '#' + location.hash.slice(1) }) +
          '</div>' +
          '<section class="card"><div class="card-head"><h2>' + icon('receipt') + T('ledger') + '</h2></div><div class="table-wrap">' + ledgerTable(kind, rows, true) + '</div></section>';
      },
      mount: function (el) {
        var p = S.get(k.col, id);
        if (!p) return;
        bindTxActions(el);
        el.querySelector('[data-pay]').addEventListener('click', function () { paymentModal(kind, id); });
        el.querySelector('[data-edit]').addEventListener('click', function () { partyModal(kind, S.get(k.col, id)); });
        el.querySelector('[data-delete]').addEventListener('click', function () { deleteParty(kind, S.get(k.col, id), function () { go(k.list); }); });
        el.querySelector('[data-print]').addEventListener('click', function () { U.printHtml(statementDoc(kind, S.get(k.col, id))); });
      }
    };
  }

  /* ---------- stock ---------- */

  function StockView() {
    return {
      nav: 'stock',
      title: function () { return t('stock_title'); },
      html: function () {
        var d = data(), sm = C.stockMap(d), prods = products(), pm = byId(d.products);
        var adj = C.active(d.adjustments).sort(C.byDateDesc);
        return pageHead(t('stock_title'), T('stock_sub'), '<a class="btn btn-primary" href="#/purchase/new">' + icon('purchase') + T('new_purchase_btn') + '</a>') +
          '<div class="stock-grid">' + prods.map(function (p) {
            var s = sm[p.id];
            var state = stockState(s), status = '<span class="badge ' + state.tone + '">' + icon(state.cls ? 'alert' : 'check') + T(state.key) + '</span>';
            return '<section class="card stock-card ' + state.cls + '">' +
              '<div class="sc-head"><span class="st-ic cat-' + esc(p.category) + '">' + icon(p.category) + '</span><div><b>' + esc(pname(p)) + '</b><small>' + esc(U.unitLabel(p.unit)) + '</small></div>' + status + '</div>' +
              '<div class="sc-value"><span>' + num(s.current) + '</span><small>' + esc(U.unitName(p.unit, s.current)) + '</small></div>' +
              '<div class="sc-break">' +
              '<div><span>' + T('opening_stock') + '</span><b>' + num(s.opening) + '</b></div>' +
              '<div><span>' + T('purchased') + '</span><b class="pos">+' + num(s.purchased) + '</b></div>' +
              '<div><span>' + T('sold') + '</span><b class="neg">−' + num(s.sold) + '</b></div>' +
              '<div><span>' + T('adjusted') + '</span><b>' + (s.adjusted > 0 ? '+' : '') + num(s.adjusted) + '</b></div></div>' +
              '<div class="sc-foot"><span>' + T('avg_cost') + ': <b>' + money(s.avgCost) + '</b> / ' + esc(U.unitName(p.unit, 1)) + '</span><span>' + T('stock_value') + ': <b>' + money(s.value) + '</b></span></div>' +
              '<div class="sc-actions"><button type="button" class="btn btn-ghost btn-sm" data-adjust="' + p.id + '">' + icon('sliders') + T('adjust_stock') + '</button>' +
              '<a class="btn btn-soft btn-sm" href="#/purchase/new">' + icon('plus') + T('tx_purchase') + '</a></div></section>';
          }).join('') + '</div>' +
          '<section class="card"><div class="card-head"><h2>' + icon('sliders') + T('adj_history') + '</h2></div><div class="table-wrap"><table class="table responsive">' +
          '<thead><tr><th>' + T('date') + '</th><th>' + T('ref') + '</th><th>' + T('product') + '</th><th class="r">' + T('qty') + '</th><th>' + T('adj_reason') + '</th><th class="r">' + T('actions') + '</th></tr></thead><tbody>' +
          (adj.length ? adj.map(function (a) {
            var p = pm[a.productId];
            return '<tr><td data-label="' + T('date') + '">' + U.date(a.date) + '</td><td data-label="' + T('ref') + '"><span class="mono">' + esc(a.no || '') + '</span></td>' +
              '<td data-label="' + T('product') + '">' + esc(pname(p)) + '</td>' +
              '<td class="r" data-label="' + T('qty') + '"><span class="amt ' + (a.qty < 0 ? 'neg' : 'pos') + '">' + (a.qty > 0 ? '+' : '−') + esc(U.qty(Math.abs(a.qty), p ? p.unit : 'bag')) + '</span></td>' +
              '<td data-label="' + T('adj_reason') + '">' + esc(a.reason || '—') + '</td>' +
              '<td class="r"><div class="row-actions"><button type="button" class="icon-btn" data-adj-edit="' + a.id + '" aria-label="' + T('edit') + '" title="' + T('edit') + '">' + icon('edit') + '</button>' +
              '<button type="button" class="icon-btn danger" data-adj-del="' + a.id + '" aria-label="' + T('delete') + '" title="' + T('delete') + '">' + icon('trash') + '</button></div></td></tr>';
          }).join('') : emptyRow(6, t('empty_adj'))) + '</tbody></table></div></section>';
      },
      mount: function (el) {
        el.addEventListener('click', function (e) {
          var b = e.target.closest('[data-adjust],[data-adj-edit],[data-adj-del]');
          if (!b) return;
          if (b.dataset.adjust) adjustModal(b.dataset.adjust);
          else if (b.dataset.adjEdit) { var a = S.get('adjustments', b.dataset.adjEdit); if (a) adjustModal(a.productId, a); }
          else {
            var r = S.get('adjustments', b.dataset.adjDel);
            if (!r) return;
            U.confirmBox(t('confirm_delete_tx', { ref: r.no || '' }), { danger: true, okText: t('yes_delete') }).then(function (ok) {
              if (ok) { S.remove('adjustments', r.id); U.toast(t('deleted'), 'success', restoreAction('adjustments', r)); }
            });
          }
        });
      }
    };
  }

  /* ---------- transactions ---------- */

  function rangeDates(range) {
    var td = today();
    if (range === 'today') return [td, td];
    if (range === '7') return [C.addDays(td, -6), td];
    if (range === '30') return [C.addDays(td, -29), td];
    if (range === 'month') return [td.slice(0, 8) + '01', td];
    return ['', ''];
  }

  function Transactions(q) {
    var state = { type: (q && q.get('type')) || 'all', range: (q && q.get('range')) || 'all', from: '', to: '', q: '' };
    var r0 = rangeDates(state.range);
    state.from = r0[0]; state.to = r0[1];
    var root = null, shown = {};
    var lastRows = [];

    function html() {
      return pageHead(t('tx_title'), T('tx_sub'), '<button type="button" class="btn btn-ghost" data-xl>' + icon('excel') + T('export_excel') + '</button><button type="button" class="btn btn-ghost" data-csv>' + icon('download') + T('export_csv') + '</button>' +
        '<a class="btn btn-primary" href="#/sale/new">' + icon('sale') + T('new_sale_btn') + '</a>') +
        '<div class="toolbar card wrap">' +
        '<div class="search-box">' + icon('search') + '<input class="input" type="search" data-q placeholder="' + T('tx_search_ph') + '" value="' + esc(state.q) + '" aria-label="' + T('search') + '"></div>' +
        '<select class="input select-sm" data-type aria-label="' + T('tx_type') + '">' + ['all', 'sale', 'purchase', 'receipt', 'payment'].map(function (x) {
          return '<option value="' + x + '"' + (state.type === x ? ' selected' : '') + '>' + (x === 'all' ? T('filter_all') : T(TX_META[x].key)) + '</option>';
        }).join('') + '</select>' +
        '<div class="seg-mini" data-ranges>' + ['today', '7', '30', 'month', 'all'].map(function (x) {
          return '<button type="button" data-range="' + x + '" class="' + (state.range === x ? 'active' : '') + '">' + T('range_' + x) + '</button>';
        }).join('') + '</div>' +
        '<label class="date-range"><span>' + T('from') + '</span><input class="input" type="date" data-from value="' + esc(state.from) + '"></label>' +
        '<label class="date-range"><span>' + T('to') + '</span><input class="input" type="date" data-to value="' + esc(state.to) + '"></label>' +
        '</div><div data-sums></div><div data-list></div>';
    }

    function filtered() {
      var qq = norm(state.q);
      return txList(data()).filter(function (r) {
        if (state.type !== 'all' && r.type !== state.type) return false;
        if (state.from && r.date < state.from) return false;
        if (state.to && r.date > state.to) return false;
        if (qq && norm(r.partyName).indexOf(qq) < 0 && norm(r.no).indexOf(qq) < 0) return false;
        return true;
      });
    }

    function refresh() {
      if (!root) return;
      var rows = filtered();
      lastRows = rows;
      var s = { sales: 0, purchase: 0, received: 0, paid: 0 };
      rows.forEach(function (r) {
        if (r.type === 'sale') { s.sales += C.toUnits(r.total); s.received += C.toUnits(r.paid); }
        else if (r.type === 'purchase') { s.purchase += C.toUnits(r.total); s.paid += C.toUnits(r.paid); }
        else if (r.type === 'receipt') s.received += C.toUnits(r.total);
        else s.paid += C.toUnits(r.total);
      });
      root.querySelector('[data-sums]').innerHTML = '<div class="sum-strip">' +
        '<div><span>' + T('tx_count', { n: U.loc(rows.length) }) + '</span></div>' +
        '<div><span>' + T('sum_sales') + '</span><b>' + money(s.sales / 100) + '</b></div>' +
        '<div><span>' + T('sum_purchase') + '</span><b>' + money(s.purchase / 100) + '</b></div>' +
        '<div><span>' + T('sum_received') + '</span><b class="pos">' + money(s.received / 100) + '</b></div>' +
        '<div><span>' + T('sum_paid') + '</span><b class="neg">' + money(s.paid / 100) + '</b></div></div>';
      var box = root.querySelector('[data-list]'), n0 = listStart(shown, [state.type, state.from, state.to, state.q].join('|'));
      box.innerHTML = '<div class="card table-card"><div class="table-wrap"><table class="table responsive"><thead><tr><th>' + T('date') + '</th><th>' + T('tx_type') + '</th><th>' + T('ref') + '</th><th>' + T('tx_party') + '</th><th class="r">' + T('total') + '</th><th class="r">' + T('paid') + '</th><th class="r">' + T('due') + '</th><th class="r">' + T('actions') + '</th></tr></thead><tbody>' +
        (rows.length ? rows.slice(0, n0).map(txRow).join('') : emptyRow(8, t('empty_tx'))) + '</tbody></table></div></div>';
      listMore(box, rows, txRow, shown);
    }

    function csv() {
      var pm = byId(data().products);
      var head = [t('date'), t('tx_type'), t('ref'), t('tx_party'), t('details'), t('total'), t('paid'), t('due')];
      var lines = [head].concat(lastRows.map(function (r) {
        return [r.date, t(TX_META[r.type].key), r.no || '', r.partyName,
          r.items ? (r.items || []).map(function (it) { var p = pm[it.productId]; return (p ? (p.name_en || p.name_bn) : '') + ' ' + it.qty + ' x ' + it.rate; }).join('; ') : t('m_' + (r.doc.method || 'cash')),
          r.total, r.paid, r.due];
      }));
      var text = '\ufeff' + lines.map(function (row) {
        return row.map(function (v) { var s = String(v == null ? '' : v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }).join(',');
      }).join('\r\n');
      U.downloadFile('our-trade-link-transactions-' + today() + '.csv', text, 'text/csv;charset=utf-8');
    }

    function mount(el) {
      root = el;
      refresh();
      bindTxActions(el);
      el.querySelector('[data-q]').addEventListener('input', function (e) { state.q = e.target.value; refresh(); });
      el.querySelector('[data-type]').addEventListener('change', function (e) { state.type = e.target.value; refresh(); });
      el.querySelector('[data-ranges]').addEventListener('click', function (e) {
        var b = e.target.closest('[data-range]');
        if (!b) return;
        state.range = b.dataset.range;
        var r = rangeDates(state.range);
        state.from = r[0]; state.to = r[1];
        el.querySelector('[data-from]').value = state.from;
        el.querySelector('[data-to]').value = state.to;
        el.querySelectorAll('[data-range]').forEach(function (x) { x.classList.toggle('active', x === b); });
        refresh();
      });
      ['from', 'to'].forEach(function (key) {
        el.querySelector('[data-' + key + ']').addEventListener('change', function (e) {
          state[key] = e.target.value;
          state.range = 'custom';
          el.querySelectorAll('[data-range]').forEach(function (x) { x.classList.remove('active'); });
          refresh();
        });
      });
      el.querySelector('[data-csv]').addEventListener('click', csv);
      el.querySelector('[data-xl]').addEventListener('click', function () { V.excelExport(state.from, state.to); });
    }

    return { nav: 'transactions', title: function () { return t('tx_title'); }, html: html, mount: mount, refresh: refresh };
  }

  /* ---------- products ---------- */

  function ProductsView() {
    return {
      nav: 'products',
      title: function () { return t('prod_title'); },
      html: function () {
        var d = data(), sm = C.stockMap(d);
        return pageHead(t('prod_title'), T('prod_sub'), '<button type="button" class="btn btn-primary" data-add>' + icon('plus') + T('prod_add') + '</button>') +
          '<div class="card table-card"><div class="table-wrap"><table class="table responsive"><thead><tr><th>' + T('product') + '</th><th>' + T('category') + '</th><th>' + T('unit') + '</th><th class="r">' + T('buy_rate') + '</th><th class="r">' + T('sell_rate') + '</th><th class="r">' + T('opening_stock') + '</th><th class="r">' + T('low_alert') + '</th><th class="r">' + T('current_stock') + '</th><th class="r">' + T('actions') + '</th></tr></thead><tbody>' +
          products().map(function (p) {
            var s = sm[p.id];
            return '<tr><td data-label="' + T('product') + '"><div class="cell-party"><span class="st-ic cat-' + esc(p.category) + '">' + icon(p.category) + '</span><div><b>' + esc(pname(p)) + '</b><small>' + esc(U.prefs.lang === 'bn' ? p.name_en : (p.name_bn || '')) + '</small></div></div></td>' +
              '<td data-label="' + T('category') + '">' + T('cat_' + (p.category || 'other')) + '</td>' +
              '<td data-label="' + T('unit') + '">' + esc(U.unitLabel(p.unit)) + '</td>' +
              '<td class="r" data-label="' + T('buy_rate') + '">' + money(p.buyRate || 0) + '</td>' +
              '<td class="r strong" data-label="' + T('sell_rate') + '">' + money(p.sellRate || 0) + '</td>' +
              '<td class="r" data-label="' + T('opening_stock') + '">' + esc(U.qty(p.openingStock || 0, p.unit)) + '</td>' +
              '<td class="r" data-label="' + T('low_alert') + '">' + (p.lowStock ? esc(U.qty(p.lowStock, p.unit)) : '—') + '</td>' +
              '<td class="r strong" data-label="' + T('current_stock') + '"><span class="' + (s.isOut ? 'amt neg' : s.isLow ? 'amt warn' : '') + '">' + esc(U.qty(s.current, p.unit)) + '</span></td>' +
              '<td class="r"><div class="row-actions"><button type="button" class="icon-btn" data-print-label="' + p.id + '" title="' + T('label_print') + '" aria-label="' + T('label_print') + '">' + icon('barcode') + '</button><button type="button" class="icon-btn" data-edit="' + p.id + '" title="' + T('edit') + '" aria-label="' + T('edit') + '">' + icon('edit') + '</button>' +
              (p.core ? '' : '<button type="button" class="icon-btn danger" data-del="' + p.id + '" title="' + T('delete') + '" aria-label="' + T('delete') + '">' + icon('trash') + '</button>') + '</div></td></tr>';
          }).join('') + '</tbody></table></div></div>';
      },
      mount: function (el) {
        el.querySelector('[data-add]').addEventListener('click', function () { productModal(null); });
        el.addEventListener('click', function (e) {
          var b = e.target.closest('[data-edit],[data-del]');
          if (!b) return;
          var p = S.get('products', b.dataset.edit || b.dataset.del);
          if (!p) return;
          if (b.dataset.edit) return productModal(p);
          if (p.core) return U.toast(t('prod_core_blocked'), 'error');
          var d = data(), used = 0;
          ['sales', 'purchases'].forEach(function (c) { C.active(d[c]).forEach(function (x) { if ((x.items || []).some(function (it) { return it.productId === p.id; })) used++; }); });
          used += C.active(d.adjustments).filter(function (a) { return a.productId === p.id; }).length;
          if (used) return U.toast(t('prod_delete_blocked', { n: U.loc(used) }), 'error');
          U.confirmBox(t('confirm_delete_prod', { name: pname(p) }), { danger: true, okText: t('yes_delete') }).then(function (ok) {
            if (ok) { S.remove('products', p.id); U.toast(t('prod_deleted'), 'success', restoreAction('products', p)); }
          });
        });
      }
    };
  }

  /* ---------- settings ---------- */


  function SettingsView() {
    var root = null;

    /* online version: nightly copies kept online (owner), and adding data saved earlier on this device */
    function cloudBackupsCard() {
      var s = A.session();
      var owner = !!(s && s.user && s.user.role === 'owner');
      var canMove = A.deviceOnlyUsers().length > 0;
      return '<section class="card"><div class="card-head"><h2>' + icon('shield') + T('cloud_backups') + '</h2></div>' +
        V.storageBlock() + '<p class="muted">' + T('cloud_backups_desc') + '</p>' +
        (owner ? '<div data-cloud-backups><p class="muted">' + T('loading') + '</p></div>' +
          '<div class="row-actions"><button type="button" class="btn btn-ghost btn-sm" data-cloud-now>' + icon('download') + T('cloud_backup_now') + '</button></div>'
          : '<p class="hint">' + T('cloud_backups_owner') + '</p>') +
        (canMove ? '<div class="row-actions"><button type="button" class="btn btn-soft btn-sm" data-move-device>' + icon('upload') + T('move_btn') + '</button></div>' : '') +
        '</section>';
    }

    function loadCloudBackups() {
      var box = root && root.querySelector('[data-cloud-backups]');
      if (!box) return;
      A.onlineBackups().then(function (r) {
        var list = r.backups || [];
        box.innerHTML = list.length || (r.safety || []).length ? '<div class="table-wrap"><table class="table mini"><tbody>' + (r.safety || []).map(function (b) {
          return '<tr><td><b>' + T('cloud_safety') + '</b><br><small>' + esc(U.timeAgo(b.at)) + '</small></td><td>' + T('backup_records', { n: U.loc(b.records) }) + '</td>' +
            '<td class="r"><button type="button" class="btn btn-ghost btn-sm" data-cloud-day="' + esc(b.name) + '">' + icon('download') + T('backup_download') + '</button></td></tr>';
        }).join('') + list.map(function (b) {
          return '<tr><td><b>' + esc(U.date(b.day)) + '</b></td><td>' + T('backup_records', { n: U.loc(b.records) }) + '</td>' +
            '<td class="r"><button type="button" class="btn btn-ghost btn-sm" data-cloud-day="' + esc(b.day) + '">' + icon('download') + T('backup_download') + '</button></td></tr>';
        }).join('') + '</tbody></table></div><p class="hint">' + T('cloud_backups_keep', { d: U.loc(r.keepDays || 7), w: U.loc(r.keepWeeks || 0), m: U.loc(r.keepMonths || 0) }) + '</p>' : '<p class="muted">' + T('cloud_backups_none') + '</p>';
      }, function (e) { box.innerHTML = '<p class="muted">' + esc(authErrorText(e)) + '</p>'; });
    }

    function downloadCloud(day, btn) {
      if (btn) btn.disabled = true;
      A.onlineBackupFile(day).then(function (obj) {
        U.downloadFile('our-trade-link-' + (day ? 'backup-' + day : 'online-copy-' + today()) + '.json', JSON.stringify(obj, null, 1), 'application/json');
      }, function (e) { U.toast(authErrorText(e), 'error'); }).then(function () { if (btn) btn.disabled = false; });
    }

    function syncBlock() {
      var st = S.status();
      if (!S.serverAvailable()) {
        // website or file mode: no server to sync with; everything stays in this browser
        return '<div class="sync-info"><div class="sync-row"><span>' + T('status') + '</span><b class="sync-pill-inline">' + statusInfo(st).html + '</b></div>' +
          '<div class="sync-row"><span>' + T('storage_engine') + '</span><b>' + (st.storage === 'indexeddb' ? 'IndexedDB' : 'localStorage') + '</b></div></div>' +
          '<p class="muted">' + T(/^https?:$/.test(location.protocol) ? 'sync_desc_web' : 'sync_desc_local') + '</p>';
      }
      var server = st.mode === 'online' || st.mode === 'offline' || st.mode === 'auth' || (st.mode === 'connecting');
      return '<div class="sync-info"><div class="sync-row"><span>' + T('status') + '</span><b class="sync-pill-inline">' + statusInfo(st).html + '</b></div>' +
        '<div class="sync-row"><span>' + T('last_sync') + '</span><b>' + U.timeAgo(st.lastSync) + '</b></div>' +
        '<div class="sync-row"><span>' + T('pending_changes') + '</span><b>' + U.loc(st.pending) + '</b></div>' +
        '<div class="sync-row"><span>' + T('storage_engine') + '</span><b>' + (st.storage === 'indexeddb' ? 'IndexedDB' : 'localStorage') + '</b></div></div>' +
        '<p class="muted">' + T(server ? 'sync_desc_server' : 'sync_desc_local') + '</p>';
    }
    function html() {
      var sh = shop();
      var hasDemo = S.all('customers').some(function (c) { return c.demo; });
      return pageHead(t('set_title'), T('set_sub')) +
        '<div class="settings-grid">' +
        '<section class="card"><div class="card-head"><h2>' + icon('receipt') + T('set_shop') + '</h2></div><form class="grid g-2" data-shop novalidate>' +
        field('shop_name', '<input class="input" name="name" value="' + esc(sh.name || 'Our Trade Link') + '">', false, 'span-2') +
        field('shop_owner', '<input class="input" name="owner" value="' + esc(sh.owner || '') + '">') +
        field('shop_phone', '<input class="input" name="phone" value="' + esc(sh.phone || '') + '">') +
        field('shop_address', '<input class="input" name="address" value="' + esc(sh.address || '') + '">', false, 'span-2') +
        field('invoice_footer', '<input class="input" name="footer" value="' + esc(sh.footer || '') + '" placeholder="' + T('inv_thanks') + '">', false, 'span-2') +
        '<div class="span-2"><button type="submit" class="btn btn-primary">' + icon('check') + T('save') + '</button></div></form></section>' +

        '<section class="card"><div class="card-head"><h2>' + icon('globe') + T('set_appearance') + '</h2></div>' +
        '<div class="field"><span class="label">' + T('language') + '</span><div class="segmented" data-lang-seg>' +
        '<label><input type="radio" name="lang" value="en"' + (U.prefs.lang === 'en' ? ' checked' : '') + '><span>English</span></label>' +
        '<label><input type="radio" name="lang" value="bn"' + (U.prefs.lang === 'bn' ? ' checked' : '') + '><span>বাংলা</span></label></div></div>' +
        '<div class="field"><span class="label">' + T('theme') + '</span><div class="segmented" data-theme-seg>' +
        '<label><input type="radio" name="theme" value="dark"' + (U.prefs.theme === 'dark' ? ' checked' : '') + '><span>' + icon('moon') + T('theme_dark') + '</span></label>' +
        '<label><input type="radio" name="theme" value="light"' + (U.prefs.theme === 'light' ? ' checked' : '') + '><span>' + icon('sun') + T('theme_light') + '</span></label></div></div>' +
        '<div class="field"><span class="label">' + T('install_app') + '</span><p class="muted">' + T('install_desc') + '</p>' +
        '<button type="button" class="btn btn-dark" data-install>' + icon('download') + T('install_app') + '</button></div></section>' +

        (S.serverAvailable()
          ? '<section class="card"><div class="card-head"><h2>' + icon('cloud') + T('set_sync') + '</h2><button type="button" class="btn btn-soft btn-sm" data-sync>' + icon('refresh') + T('sync_now') + '</button></div>' +
            '<div data-sync-block>' + syncBlock() + '</div>' +
            (S.mode() === 'lan' ? '<form class="key-row" data-key novalidate>' + field('access_key', '<input class="input" type="password" name="key" value="' + esc(S.accessKey()) + '" autocomplete="off">', false, '', T('access_key_desc')) +
            '<button type="submit" class="btn btn-ghost">' + T('save') + '</button></form>' : '') + '</section>'
          : '<section class="card"><div class="card-head"><h2>' + icon('cloud') + T('set_device_storage') + '</h2></div><div data-sync-block>' + syncBlock() + '</div></section>') +
        (S.mode() === 'cloud' ? cloudBackupsCard() : '') +
        V.walletCard() + V.settingsCard() +

        '<section class="card"><div class="card-head"><h2>' + icon('download') + T('set_backup') + '</h2></div><p class="muted">' + T('backup_desc') + '</p>' +
        '<div class="btn-row"><button type="button" class="btn btn-primary" data-backup>' + icon('download') + T('backup_download') + '</button><button type="button" class="btn btn-ghost" data-xl>' + icon('excel') + T('export_excel') + '</button>' +
        '<label class="btn btn-ghost file-btn">' + icon('upload') + T('backup_restore') + '<input type="file" accept=".json,application/json" data-restore hidden></label></div></section>' +

        '<section class="card"><div class="card-head"><h2>' + icon('keyboard') + T('set_training') + '</h2></div><p class="muted">' + T('training_desc') + '</p>' +
        '<div class="btn-row"><button type="button" class="btn btn-dark" data-demo' + (hasDemo ? ' disabled' : '') + '>' + icon('download') + T('demo_load') + '</button>' +
        '<button type="button" class="btn btn-ghost" data-demo-remove' + (!hasDemo ? ' disabled' : '') + '>' + icon('trash') + T('demo_remove') + '</button></div>' +
        '<ul class="tips"><li>' + T('tip_1') + '</li><li>' + T('tip_2') + '</li><li>' + T('tip_3') + '</li><li>' + T('tip_4') + '</li></ul></section>' +

        '<section class="card danger-card"><div class="card-head"><h2>' + icon('alert') + T('set_danger') + '</h2></div><p class="muted">' + T('reset_desc') + '</p>' +
        (V.mayErase() ? '<button type="button" class="btn btn-danger" data-reset>' + icon('lock') + T('reset_all') + '</button>' : '<p class="hint">' + icon('lock') + T('err_owner_only') + '</p>') +
        '<p class="about">' + U.logo(28) + '<span>' + T('about_text') + '</span></p></section>' +
        '</div>';
    }
    function mount(el) {
      root = el;
      el.querySelector('[data-shop]').addEventListener('submit', function (e) {
        e.preventDefault();
        var f = e.target;
        var rec = Object.assign({}, S.getRaw('settings', 'shop') || { id: 'shop' }, {
          id: 'shop', name: f.name.value.trim() || 'Our Trade Link', owner: f.owner.value.trim(), phone: f.phone.value.trim(), address: f.address.value.trim(), footer: f.footer.value.trim()
        });
        delete rec.deleted;
        S.save('settings', rec);
        renderShell();
        U.toast(t('settings_saved'));
      });
      el.querySelector('[data-lang-seg]').addEventListener('change', function (e) { setLanguage(e.target.value); });
      el.querySelector('[data-theme-seg]').addEventListener('change', function (e) { setThemeMode(e.target.value); });
      el.querySelector('[data-install]').addEventListener('click', function () {
        runInstall();
      });
      var syncBtn = el.querySelector('[data-sync]'), keyForm = el.querySelector('[data-key]');
      if (syncBtn) syncBtn.addEventListener('click', function () { S.syncNow(); });
      if (keyForm) keyForm.addEventListener('submit', function (e) {
        e.preventDefault();
        S.setAccessKey(e.target.key.value.trim());
        U.toast(t('settings_saved'));
      });
      el.querySelector('[data-backup]').addEventListener('click', function () {
        U.downloadFile('our-trade-link-backup-' + today() + '.json', JSON.stringify(S.exportAll(), null, 1), 'application/json');
      });
      el.querySelector('[data-restore]').addEventListener('change', function (e) {
        var file = e.target.files[0];
        e.target.value = '';
        if (!file) return;
        var reader = new FileReader();
        reader.onload = function () {
          var obj;
          try { obj = JSON.parse(reader.result); } catch (err) { obj = null; }
          if (!obj || obj.app !== 'Our Trade Link' || !obj.data) { U.toast(t('invalid_backup'), 'error'); return; }
          V.askPassword({ title: t('backup_restore'), message: t('restore_confirm'), okText: t('backup_restore') }).then(function (yes) {
            if (!yes) return;
            var back = keepCopy(yes), res = S.importAll(obj);
            seedDefaults();
            var count = res.saved.filter(function (r) { return !r.deleted; }).length;
            U.toast(t('restored', { n: U.loc(count) }), 'success', back);
          });
        };
        reader.readAsText(file);
      });
      el.querySelector('[data-xl]').addEventListener('click', function () { V.excelExport('', ''); });
      V.bindWalletCard(el);
      V.bindSettingsCard(el);
      V.loadStorage(el);
      if (el.querySelector('[data-cloud-backups]')) loadCloudBackups();
      el.addEventListener('click', function (e) {
        var day = e.target.closest('[data-cloud-day]');
        if (day) downloadCloud(day.getAttribute('data-cloud-day'), day);
        var now = e.target.closest('[data-cloud-now]');
        if (now) downloadCloud('', now);
        if (e.target.closest('[data-move-device]')) offerDeviceData(A.session(), true);
      });
      el.querySelector('[data-demo]').addEventListener('click', loadDemo);
      el.querySelector('[data-demo-remove]').addEventListener('click', askRemoveDemo);
      if (V.mayErase()) el.querySelector('[data-reset]').addEventListener('click', function () {
        V.askPassword({ title: t('reset_all'), message: t('reset_desc'), okText: t('reset_all') }).then(function (yes) {
          if (!yes) return;
          var back = keepCopy(yes);
          eraseAll();
          U.toast(t('reset_done'), 'success', back);
        });
      });
    }
    return {
      nav: 'settings',
      title: function () { return t('set_title'); },
      html: html,
      mount: mount,
      refresh: function () {
        if (!root) return;
        var b = root.querySelector('[data-sync-block]');
        if (b) b.innerHTML = syncBlock();
        var hasDemo = S.all('customers').some(function (c) { return c.demo; });
        root.querySelector('[data-demo]').disabled = hasDemo;
        root.querySelector('[data-demo-remove]').disabled = !hasDemo;
      },
      onStatus: function () { if (root) { var b = root.querySelector('[data-sync-block]'); if (b) b.innerHTML = syncBlock(); } }
    };
  }

  /* =====================================================================
   * Data seeding, demo, reset
   * ===================================================================== */

  function seedDefaults() {
    var items = [];
    CORE_PRODUCTS.forEach(function (p) {
      if (!S.getRaw('products', p.id)) items.push({ col: 'products', rec: Object.assign({}, p, { createdAt: 1, updatedAt: 1 }) });
    });
    if (!S.getRaw('settings', 'shop')) items.push({ col: 'settings', rec: { id: 'shop', name: 'Our Trade Link', owner: '', phone: '', address: '', footer: '', createdAt: 1, updatedAt: 1 } });
    if (items.length) S.saveMany(items, { keepTime: true });
  }

  function loadDemo() {
    if (S.all('customers').some(function (c) { return c.demo; })) { U.toast(t('demo_exists'), 'info'); return; }
    var td = today();
    function D(x) { return C.addDays(td, -x); }
    function mk(o) { o.id = S.uid(); o.demo = true; return o; }
    var sup = [
      mk({ name: 'Rahman Cement Traders', phone: '01711-000111', address: 'Tejgaon I/A, Dhaka', openingDue: 0 }),
      mk({ name: 'Karim Bricks Field', phone: '01811-000222', address: 'Savar, Dhaka', openingDue: 0 }),
      mk({ name: 'Sylhet Sand Supply', phone: '01911-000333', address: 'Narayanganj', openingDue: 0 }),
      mk({ name: 'Chattogram Steel House', phone: '01611-000444', address: 'Nawabpur Road, Dhaka', openingDue: 0 })
    ];
    var cus = [
      mk({ name: 'Abdul Karim', phone: '01712-345678', address: 'Mirpur 10, Dhaka', openingDue: 2500 }),
      mk({ name: 'Rafiq Hossain', phone: '01815-223344', address: 'Uttara Sector 7, Dhaka', openingDue: 0 }),
      mk({ name: 'Salma Construction', phone: '01922-556677', address: 'Gazipur Chowrasta', openingDue: 0 }),
      mk({ name: 'Nazmul Islam', phone: '01633-889900', address: 'Savar Bazar', openingDue: 0 }),
      mk({ name: 'Jahanara Begum', phone: '01555-112233', address: 'Keraniganj, Dhaka', openingDue: 0 }),
      mk({ name: 'Mizanur Rahman', phone: '01799-445566', address: 'Tongi, Gazipur', openingDue: 0 })
    ];
    function it(p, q, r) { return { productId: p, qty: q, rate: r }; }
    var d = data();
    var purSeq = C.nextNumber(d.purchases, 'PUR'), saleSeq = C.nextNumber(d.sales, 'INV');
    function seq(start, i) { var m = /^(\w+)-(\d+)$/.exec(start); var s = String(Number(m[2]) + i); while (s.length < 6) s = '0' + s; return m[1] + '-' + s; }
    var purchases = [
      { date: D(9), supplierId: sup[0].id, items: [it('p-cement', 500, 490)], discount: 0, charges: 0, paid: 100000, method: 'bank' },
      { date: D(8), supplierId: sup[1].id, items: [it('p-bricks', 20000, 11)], discount: 0, charges: 0, paid: 40000, method: 'cash' },
      { date: D(8), supplierId: sup[2].id, items: [it('p-sand', 400, 45), it('p-redsand', 300, 70), it('p-concrete', 200, 150)], discount: 0, charges: 0, paid: 30000, method: 'cash' },
      { date: D(6), supplierId: sup[3].id, items: [it('p-rod', 1500, 92)], discount: 0, charges: 0, paid: 60000, method: 'bank' },
      { date: D(3), supplierId: sup[0].id, items: [it('p-cement', 300, 495)], discount: 0, charges: 0, paid: 50000, method: 'bank' }
    ].map(function (p, i) { p.no = seq(purSeq, i); return mk(p); });
    var sales = [
      { date: D(7), customerId: cus[0].id, items: [it('p-cement', 40, 520), it('p-sand', 30, 60)], discount: 0, charges: 0, paid: 15000, method: 'cash' },
      { date: D(7), customerId: cus[1].id, items: [it('p-bricks', 3000, 13)], discount: 0, charges: 0, paid: 39000, method: 'bkash' },
      { date: D(6), customerId: cus[2].id, items: [it('p-cement', 120, 515), it('p-concrete', 50, 180)], discount: 800, charges: 1500, paid: 40000, method: 'bank' },
      { date: D(5), customerId: cus[3].id, items: [it('p-redsand', 60, 90), it('p-sand', 40, 60)], discount: 0, charges: 0, paid: 7800, method: 'cash' },
      { date: D(5), customerId: cus[4].id, items: [it('p-cement', 25, 520), it('p-bricks', 1500, 13)], discount: 0, charges: 0, paid: 20000, method: 'nagad' },
      { date: D(4), customerId: cus[5].id, items: [it('p-cement', 60, 520)], discount: 0, charges: 0, paid: 31200, method: 'cash' },
      { date: D(4), customerId: cus[2].id, items: [it('p-rod', 400, 98)], discount: 0, charges: 0, paid: 39200, method: 'cash' },
      { date: D(3), customerId: cus[0].id, items: [it('p-bricks', 2000, 13)], discount: 0, charges: 0, paid: 10000, method: 'cash' },
      { date: D(2), customerId: cus[2].id, items: [it('p-cement', 80, 515), it('p-redsand', 40, 90)], discount: 0, charges: 1000, paid: 25000, method: 'bank' },
      { date: D(2), customerId: cus[1].id, items: [it('p-concrete', 30, 180), it('p-sand', 25, 60)], discount: 0, charges: 0, paid: 6900, method: 'cash' },
      { date: D(1), customerId: cus[3].id, items: [it('p-cement', 35, 520)], discount: 0, charges: 0, paid: 12000, method: 'cash' },
      { date: D(1), customerId: cus[0].id, items: [it('p-rod', 250.5, 98)], discount: 0, charges: 0, paid: 20000, method: 'cash' },
      { date: D(0), customerId: cus[4].id, items: [it('p-cement', 20, 520), it('p-redsand', 20, 90)], discount: 0, charges: 0, paid: 12200, method: 'bkash' },
      { date: D(0), customerId: cus[5].id, items: [it('p-cement', 45, 520), it('p-bricks', 1000, 13)], discount: 0, charges: 0, paid: 30000, method: 'cash' }
    ].map(function (s, i) { s.no = seq(saleSeq, i); return mk(s); });
    var rcv = C.nextNumber(d.payments, 'RCV'), pay = C.nextNumber(d.payments, 'PAY');
    var payments = [
      mk({ no: seq(rcv, 0), date: D(2), partyType: 'customer', partyId: cus[0].id, amount: 3000, method: 'cash', note: '' }),
      mk({ no: seq(rcv, 1), date: D(1), partyType: 'customer', partyId: cus[2].id, amount: 20000, method: 'bank', note: '' }),
      mk({ no: seq(pay, 0), date: D(2), partyType: 'supplier', partyId: sup[0].id, amount: 20000, method: 'bank', note: '' })
    ];
    var batch = [];
    sup.forEach(function (r) { batch.push({ col: 'suppliers', rec: r }); });
    cus.forEach(function (r) { batch.push({ col: 'customers', rec: r }); });
    purchases.forEach(function (r) { batch.push({ col: 'purchases', rec: r }); });
    sales.forEach(function (r) { batch.push({ col: 'sales', rec: r }); });
    payments.forEach(function (r) { batch.push({ col: 'payments', rec: r }); });
    S.saveMany(batch);
    U.toast(t('demo_loaded'));
  }

  function removeDemo() {
    var batch = [];
    S.COLS.forEach(function (c) {
      S.all(c).forEach(function (r) { if (r.demo) batch.push({ col: c, rec: Object.assign({}, r, { deleted: true }) }); });
    });
    if (batch.length) S.saveMany(batch);
    U.toast(t('demo_removed', { n: U.loc(batch.length) }));
  }
  function askRemoveDemo() {
    var count = S.COLS.reduce(function (a, c) { return a + S.all(c).filter(function (r) { return r.demo; }).length; }, 0);
    U.confirmBox(t('demo_remove_ask', { n: U.loc(count) }), { danger: true, okText: t('demo_remove') }).then(function (ok) { if (ok) removeDemo(); });
  }

  /** Before everything is erased or replaced: a backup file if wanted, and an "Undo" for the next few seconds. */
  function keepCopy(answer) {
    var before = S.exportAll(), shopId = S.currentShop(), user = A.session().user.id;
    if (answer.copy) U.downloadFile('our-trade-link-before-erase-' + today() + '.json', JSON.stringify(before, null, 1), 'application/json');
    return { label: t('undo'), run: function () {
      var s = A.session();
      if (s && s.user.id === user && S.currentShop() === shopId) { S.importAll(before); U.toast(t('saved')); }
    } };
  }

  function eraseAll() {
    var batch = [];
    S.COLS.forEach(function (c) {
      S.all(c).forEach(function (r) {
        if (c === 'settings' && r.id.indexOf('closing-') !== 0) return; // shop details stay, cash closings go
        if (c === 'products' && r.core) return;
        batch.push({ col: c, rec: Object.assign({}, r, { deleted: true }) });
      });
    });
    CORE_PRODUCTS.forEach(function (p) {
      var cur = S.getRaw('products', p.id) || {};
      var rec = Object.assign({}, p, { createdAt: cur.createdAt || 1 });
      batch.push({ col: 'products', rec: rec });
    });
    S.saveMany(batch);
    clearDraft('sale'); clearDraft('purchase');
  }

  /* =====================================================================
   * Accounts: sign-in screen, account menu, Accounts page, Help page, install
   * ===================================================================== */

  var A = window.OTLAuth;
  var HELPLINE = '01642351582', HELPLINE_TEL = '+8801642351582';
  var DEV_NAME = 'Mahmudul Hasan Pulok', DEV_EMAIL = 'mahmudulhasanpulok33@gmail.com';
  var signedIn = false, appStarted = false;

  function creditHtml() {
    return '<span>© ' + U.loc(new Date().getFullYear()) + ' ' + esc(shopName()) + '</span>' +
      '<span>' + T('developed_by') + ' <a href="mailto:' + DEV_EMAIL + '"><b>' + DEV_NAME + '</b></a></span>' +
      '<a href="mailto:' + DEV_EMAIL + '">' + DEV_EMAIL + '</a>' +
      '<a href="tel:' + HELPLINE_TEL + '">' + T('helpline') + ': ' + esc(U.loc(HELPLINE)) + '</a>';
  }

  function authErrorText(e) {
    var code = (e && e.code) || 'err_generic';
    if (code === 'err_locked' || code === 'err_code_wait') return t(code, { s: U.loc(e.retryAfter || 60) });
    var s = t(code);
    return s === code ? t('err_generic') + (/^HTTP/.test(code) ? ' (' + code + ')' : '') : s;
  }

  function pwInput(name, autocomplete) {
    return '<div class="pw-wrap"><input class="input" type="password" name="' + name + '" autocomplete="' + autocomplete + '" minlength="6" maxlength="128" required>' +
      '<button type="button" class="pw-eye" data-eye aria-label="' + T('show_password') + '" title="' + T('show_password') + '">' + icon('eye') + '</button></div>';
  }

  function bindEyes(el) {
    el.querySelectorAll('[data-eye]').forEach(function (b) {
      b.addEventListener('click', function () {
        var inp = b.parentNode.querySelector('input');
        inp.type = inp.type === 'password' ? 'text' : 'password';
        b.classList.toggle('on', inp.type === 'text');
      });
    });
  }

  function roleBadge(role) {
    return '<span class="badge ' + (role === 'owner' ? 'b-red' : 'b-slate') + '">' + icon(role === 'owner' ? 'shield' : 'user') + T('role_' + (role || 'admin')) + '</span>';
  }

  function copyText(text) {
    (navigator.clipboard && navigator.clipboard.writeText ? navigator.clipboard.writeText(text) : Promise.reject())
      .then(function () { U.toast(t('copied'), 'success'); }, function () { U.toast(text, 'info'); });
  }

  /* ---------- sign in / sign up screen ---------- */

  function showAuth(opts) {
    opts = opts || {};
    signedIn = false;
    S.setAuth('', null);
    document.body.classList.add('auth-mode');
    document.body.classList.remove('drawer-open');
    document.querySelectorAll('.modal-backdrop').forEach(function (m) { m.remove(); });
    // signed out: nothing of the shop stays on the page behind this screen
    ['main', 'sidebar', 'topbar'].forEach(function (id) { var box = document.getElementById(id); if (box) box.innerHTML = ''; });
    var root = document.getElementById('auth-root');
    var st = { tab: opts.tab || 'signin', tabPicked: !!opts.picked, idType: /^[\d+০-৯]/.test(opts.identifier || '') ? 'phone' : 'email', server: null, notice: opts.notice || '', prefill: opts.identifier || '', values: {} };
    document.title = t('sign_in') + ' · ' + t('app_name');

    function keep() {
      var f = root.querySelector('[data-auth-form]');
      if (!f) return;
      ['name', 'identifier', 'recovery'].forEach(function (k) { if (f[k]) st.values[k] = f[k].value; });
    }

    function statusHtml(srv) {
      return (!srv ? '<span class="sync-dot syncing"></span>' + T('auth_checking')
        : srv.local ? '<span class="sync-dot local"></span>' + T('auth_local_mode')
        : srv.online ? '<span class="sync-dot online"></span>' + T('auth_server_ok')
        : '<span class="sync-dot offline"></span>' + T(srv.hasAccounts ? 'auth_offline_ok' : 'auth_offline_first')) +
        (offlineReady() ? '<span class="offline-ready" data-offline-ready>' + icon('check') + T('offline_ready') + '</span>' : '');
    }

    function render() {
      var srv = st.server || {};
      var first = srv.hasAccounts === false;
      if (first && !st.tabPicked) st.tab = 'signup'; // first visit opens on "create the owner account", but Sign in stays one tap away
      var isSignup = st.tab === 'signup';
      var title = isSignup ? (first ? t('auth_owner_title') : t('auth_signup_title')) : (first ? t('sign_in') : t('auth_signin_title'));
      var sub = isSignup ? (first ? t('auth_owner_sub') : t('auth_signup_sub')) : (first ? t('auth_signin_first_sub') : t('auth_signin_sub'));
      var idVal = st.values.identifier != null ? st.values.identifier : st.prefill;
      var statusLine = statusHtml(st.server);
      root.innerHTML =
        '<div class="auth">' +
        '<section class="auth-hero"><div class="auth-hero-in">' + U.logo(84) +
        '<h2>' + esc(shopName()) + '</h2><p class="auth-tag">' + T('app_tagline') + '</p>' +
        '<ul class="auth-points">' + ['auth_pt_stock', 'auth_pt_due', 'auth_pt_offline', 'auth_pt_lang'].map(function (k) {
          return '<li><span class="ap-ic">' + icon('check') + '</span><span>' + T(k) + '</span></li>';
        }).join('') + '</ul>' +
        '<a class="auth-help" href="tel:' + HELPLINE_TEL + '">' + icon('phone') + '<span>' + T('helpline') + ': <b>' + esc(U.loc(HELPLINE)) + '</b></span></a></div></section>' +
        '<section class="auth-panel">' +
        '<div class="auth-tools">' + authInstallBtn() + '<button type="button" class="btn btn-ghost btn-sm" data-a-lang>' + icon('globe') + '<span>' + T('lang_switch') + '</span></button>' +
        '<button type="button" class="icon-btn" data-a-theme aria-label="' + T(U.prefs.theme === 'dark' ? 'theme_light' : 'theme_dark') + '">' + icon(U.prefs.theme === 'dark' ? 'sun' : 'moon') + '</button></div>' +
        '<div class="auth-card">' +
        '<div class="auth-mobile-brand">' + U.logo(46) + '<div><b>' + esc(shopName()) + '</b><small>' + T('app_tagline') + '</small></div></div>' +
        '<h1>' + esc(title) + '</h1><p class="auth-sub">' + esc(sub) + '</p>' +
        (st.notice ? '<div class="auth-notice' + (st.notice === 'qr_welcome' ? ' auth-info' : '') + '">' + icon(st.notice === 'qr_welcome' ? 'qr' : 'alert') + '<span>' + T(st.notice) + '</span></div>' : '') +
        '<div class="segmented seg-full auth-tabs" data-tabs>' +
          '<label><input type="radio" name="tab" value="signin"' + (!isSignup ? ' checked' : '') + '><span>' + icon('lock') + T('sign_in') + '</span></label>' +
          '<label><input type="radio" name="tab" value="signup"' + (isSignup ? ' checked' : '') + '><span>' + icon('plus') + T('sign_up') + '</span></label></div>' +
        (first && !isSignup ? '<div class="auth-notice auth-info" data-first-signin>' + icon('info') + '<span>' + T(srv.local ? 'auth_signin_first_local' : 'auth_signin_first_server') + '</span></div>' : '') +
        '<form class="auth-form" data-auth-form novalidate>' +
        (isSignup ? field('full_name', '<input class="input" name="name" autocomplete="name" maxlength="60" required placeholder="' + T('full_name_ph') + '" value="' + esc(st.values.name || '') + '">', true) : '') +
        '<div class="field"><span class="label">' + T(isSignup ? 'auth_signup_with' : 'auth_signin_with') + '</span><div class="segmented seg-full" data-idtype>' +
        '<label><input type="radio" name="idtype" value="email"' + (st.idType === 'email' ? ' checked' : '') + '><span>' + icon('mail') + T('id_gmail') + '</span></label>' +
        '<label><input type="radio" name="idtype" value="phone"' + (st.idType === 'phone' ? ' checked' : '') + '><span>' + icon('phone') + T('id_mobile') + '</span></label></div></div>' +
        field(st.idType === 'email' ? 'gmail_address' : 'mobile_number', st.idType === 'email'
          ? '<input class="input" name="identifier" type="email" inputmode="email" autocomplete="username" placeholder="yourname@gmail.com" required value="' + esc(idVal) + '">'
          : '<input class="input" name="identifier" type="tel" inputmode="tel" autocomplete="username" placeholder="01XXXXXXXXX" required value="' + esc(idVal) + '">', true) +
        // online account with a mobile number: a Gmail too, so a forgotten password can always be replaced
        (isSignup && st.idType === 'phone' && A.isCloud() ? field('recovery_gmail', '<input class="input" name="recovery" type="email" inputmode="email" autocomplete="email" placeholder="yourname@gmail.com" required value="' + esc(st.values.recovery || '') + '">', true, '', T('recovery_hint')) : '') +
        field('password', pwInput('password', isSignup ? 'new-password' : 'current-password'), true, '', isSignup ? T('password_hint') : '') +
        (isSignup ? field('confirm_password', pwInput('confirm', 'new-password'), true) : '') +
        (srv.needKey ? field('access_key', '<input class="input" name="key" type="password" autocomplete="off" required>', true, '', T('access_key_desc')) : '') +
        '<div class="form-errors" data-err role="alert" hidden></div>' +
        '<button type="submit" class="btn btn-primary btn-lg btn-block" data-submit>' + icon(isSignup ? 'plus' : 'lock') + '<span>' + T(isSignup ? (first ? 'auth_create_owner' : 'auth_create') : 'sign_in') + '</span></button>' +
        '</form>' +
        (!isSignup ? '<button type="button" class="auth-forgot" data-a-forgot>' + icon('lock') + T('forgot_link') + '</button>' : '') +
        '<div class="auth-status">' + statusLine + '</div>' +
        (isSignup && first ? '<p class="auth-note">' + icon('shield') + '<span>' + T('auth_owner_note') + '</span></p>' : '') +
        '<div class="auth-tiles"><button type="button" class="auth-tile" data-a-tile="install"' + (installState() === 'installed' ? ' hidden' : '') + '><span class="at-ic">' + icon('download') + '</span><span><b>' + T('install_app') + '</b><small>' + T('tile_install') + '</small></span></button>' +
        '<button type="button" class="auth-tile" data-a-tile="qr"><span class="at-ic">' + icon('qr') + '</span><span><b>' + T('qr_app_title') + '</b><small>' + T('tile_qr') + '</small></span></button></div>' +
        '</div>' +
        '<footer class="auth-foot app-foot">' + creditHtml() + '</footer>' +
        '</section></div>';
      bind();
    }

    function bind() {
      bindEyes(root);
      root.querySelector('[data-a-lang]').addEventListener('click', function () { keep(); U.setLang(U.prefs.lang === 'en' ? 'bn' : 'en'); render(); });
      root.querySelector('[data-a-theme]').addEventListener('click', function () { keep(); U.setTheme(U.prefs.theme === 'dark' ? 'light' : 'dark'); render(); });
      var instBtn = root.querySelector('[data-a-install]');
      if (instBtn) instBtn.addEventListener('click', function () { keep(); runInstall(); });
      root.querySelectorAll('[data-a-tile]').forEach(function (b) {
        b.addEventListener('click', function () { keep(); if (b.dataset.aTile === 'qr') V.appModal(); else runInstall(); });
      });
      var forgot = root.querySelector('[data-a-forgot]');
      if (forgot) forgot.addEventListener('click', function () { keep(); V.forgotModal(st.values.identifier || ''); });
      var tabs = root.querySelector('[data-tabs]');
      if (tabs) tabs.addEventListener('change', function (e) { keep(); st.tab = e.target.value; st.tabPicked = true; st.notice = ''; render(); });
      root.querySelector('[data-idtype]').addEventListener('change', function (e) {
        keep(); st.idType = e.target.value; st.values.identifier = ''; st.prefill = ''; render();
        root.querySelector('[name=identifier]').focus();
      });
      var form = root.querySelector('[data-auth-form]');
      form.addEventListener('submit', function (e) {
        e.preventDefault();
        var err = root.querySelector('[data-err]');
        var btn = root.querySelector('[data-submit]');
        var isSignup = st.tab === 'signup';
        var val = {
          name: form.name ? form.name.value : '', identifier: form.identifier.value, password: form.password.value,
          confirm: form.confirm ? form.confirm.value : null, recovery: form.recovery ? form.recovery.value : null
        };
        if (form.key) S.setAccessKey(form.key.value.trim());
        var bad = A.validate(val, isSignup);
        if (bad) { err.textContent = t(bad); err.hidden = false; return; }
        err.hidden = true;
        btn.disabled = true; btn.classList.add('loading');
        function welcome(s, isNew) {
          U.toast(t(isNew ? 'auth_welcome_new' : 'auth_welcome', { name: s.user.name }), 'success');
          root.innerHTML = '';
          enterApp(s);
          if (V.needsGmail(s.user)) setTimeout(function () { if (signedIn && !document.querySelector('.modal-backdrop')) addGmail(); }, 1500);
        }
        function showError(e2) {
          if (e2.code === 'err_access_key') { keep(); st.server = Object.assign({}, st.server, { needKey: true }); render(); }
          btn = root.querySelector('[data-submit]');
          btn.disabled = false; btn.classList.remove('loading');
          err = root.querySelector('[data-err]');
          var noAccounts = !isSignup && e2.code === 'err_login' && st.server && st.server.hasAccounts === false;
          err.textContent = isSignup && e2.code === 'err_offline' ? t('err_signup_offline')
            : noAccounts ? t(st.server.local ? 'err_no_accounts_device' : 'err_no_accounts_server') : authErrorText(e2);
          err.hidden = false;
        }
        (isSignup ? A.signup(val) : A.login(val)).then(function (s) { welcome(s, isSignup); }).catch(function (e2) {
          if (!(S.mode() === 'cloud' && !isSignup && e2.code === 'err_login')) return showError(e2);
          // not an online account: was it made earlier in device-only mode on this device? Offer to move it online.
          return A.deviceOnlyAccount(val).then(function (u) {
            if (!u) return showError(e2);
            return U.confirmBox(t('move_account_desc', { id: u.identifier }), { title: t('move_account_title'), okText: t('move_account_ok') }).then(function (ok) {
              if (!ok) return showError(e2);
              return A.signup({ name: u.name, identifier: val.identifier, password: val.password, confirm: val.password })
                .then(function (s) { welcome(s, true); }, showError);
            });
          });
        });
      });
      setTimeout(function () {
        var idInp = root.querySelector('[name=identifier]');
        var f = root.querySelector(st.tab === 'signup' ? '[name=name]' : (idInp && idInp.value ? '[name=password]' : '[name=identifier]'));
        if (f && !document.querySelector('.modal-backdrop')) f.focus();
      }, 50);
    }

    render();
    var gen = ++authGen;
    A.serverStatus().then(function (s) { keep(); st.server = s; if (!signedIn && gen === authGen) render(); });
    // keep the "connected / offline" line true while this screen is open (only that line is redrawn, so typing is not lost)
    var poll = setInterval(function () {
      if (signedIn || gen !== authGen) { clearInterval(poll); return; }
      A.serverStatus().then(function (s) {
        if (signedIn || gen !== authGen || !st.server) return;
        var before = st.server;
        st.server = s;
        if (before.hasAccounts !== s.hasAccounts || before.needKey !== s.needKey) { st.server = before; keep(); st.server = s; render(); return; }
        refreshStatusLine();
      });
    }, 10000);
    function refreshStatusLine() {
      var line = root.querySelector('.auth-status');
      var html = statusHtml(st.server);
      if (line && line.getAttribute('data-html') !== html) { line.innerHTML = html; line.setAttribute('data-html', html); }
    }
    if ('serviceWorker' in navigator) navigator.serviceWorker.addEventListener('controllerchange', function () {
      if (!signedIn && gen === authGen) refreshStatusLine();
    });
  }

  /* ---------- after sign-in ---------- */

  var authGen = 0; // which sign-in screen is current (old ones stop checking)

  /** Online version: open the signed-in shop's own data on this device first (shops never mix), then start. */
  function enterApp(s) {
    return S.useShop(s.cloud && s.shop ? s.shop.id : null).then(function () {
      startApp(s);
      if (s.cloud) setTimeout(function () { offerDeviceData(s, false); }, 600);
    }, function (e) {
      console.error(e);
      U.toast(t('storage_error'), 'error');
    });
  }

  /** Does a saved sign-in belong to the way this page syncs now? (e.g. a device-only sign-in after the online database was connected) */
  function sessionFits(s) {
    var m = S.mode();
    if (m === 'cloud') return !!(s.cloud && s.shop && S.currentShop() === s.shop.id);
    if (m === 'lan') return !s.cloud && s.mode !== 'local';
    return s.mode === 'local';
  }

  /* ---------- moving data saved earlier in device-only mode into the online shop ---------- */

  var LS_MOVED = 'otl:device-data-moved', LS_MOVE_LATER = 'otl:device-data-later';
  function readJson(k) { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { return null; } }
  function writeJson(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* ignore */ } }

  function offerDeviceData(s, force) {
    if (!s || !s.cloud || !s.shop || S.currentShop() !== s.shop.id) return;
    if (!force && ((readJson(LS_MOVED) || {}).at || (readJson(LS_MOVE_LATER) || {})[s.shop.id])) return;
    S.deviceData().then(function (list) {
      // real entries only: not the built-in starting products, not demo data, not deleted ones,
      // and only what this shop does not already have in a newer version
      var items = (list || []).filter(function (x) {
        if (!x || !x.rec || S.COLS.indexOf(x.col) < 0 || x.rec.deleted || x.rec.demo || !((x.rec.updatedAt || 0) > 1)) return false;
        var cur = S.getRaw(x.col, x.rec.id);
        return !cur || (cur.updatedAt || 0) < x.rec.updatedAt;
      });
      if (!items.length) { if (force) U.toast(t('move_none'), 'info'); return; }
      function count(c) { return items.filter(function (x) { return x.col === c; }).length; }
      var msg = t('move_desc', { c: U.loc(count('customers')), s: U.loc(count('sales')), p: U.loc(count('purchases')), n: U.loc(items.length), shop: s.shop.name || t('app_name') });
      U.confirmBox(msg, { title: t('move_title'), okText: t('move_ok'), cancelText: t('move_later') }).then(function (ok) {
        if (!ok) {
          var later = readJson(LS_MOVE_LATER) || {};
          later[s.shop.id] = Date.now();
          writeJson(LS_MOVE_LATER, later);
          return;
        }
        if (S.currentShop() !== s.shop.id) return;
        // "entered by" the device-only account of this same person becomes their online account
        var map = {};
        A.deviceOnlyUsers().forEach(function (u) { if (u.identifier === s.user.identifier) map[u.id] = s.user.id; });
        var batch = items.map(function (x) {
          var rec = JSON.parse(JSON.stringify(x.rec));
          ['createdBy', 'updatedBy', 'deletedBy'].forEach(function (f) { if (rec[f] && map[rec[f]]) rec[f] = map[rec[f]]; });
          return { col: x.col, rec: rec };
        });
        S.saveMany(batch, { keepTime: true });
        writeJson(LS_MOVED, { shop: s.shop.id, at: Date.now(), n: batch.length });
        U.toast(t('move_done', { n: U.loc(batch.length) }), 'success');
        S.syncNow();
      });
    }, function (e) { console.error(e); });
  }

  function startApp(s) {
    signedIn = true;
    S.setAuth(s.token, s.user.id);
    document.body.classList.remove('auth-mode');
    var ar = document.getElementById('auth-root');
    if (ar) ar.innerHTML = '';
    appStarted = true;
    seedDefaults(); // only adds what is missing (each online shop has its own data)
    renderShell();
    route();
    if (s.token) {
      A.refreshMe().then(function () { if (signedIn) renderShell(); }, function (e) {
        if (e.code === 'err_session_ended') showAuth({ notice: 'auth_session_ended', identifier: s.user.identifier });
      });
    }
  }

  var reloginAt = 0;
  function handleAuthStatus(st) {
    if (!signedIn || st.mode !== 'auth' || st.authReason === 'key') return;
    var s = A.session();
    if (!s) return;
    if (s.token) {
      // ask the shop computer once more; only a clear "not signed in" ends the session (password changed or account turned off)
      if (Date.now() - reloginAt < 5000) return;
      reloginAt = Date.now();
      A.refreshMe().then(function () { S.syncNow(); }, function (e) {
        if (e.code === 'err_session_ended' && signedIn) showAuth({ notice: 'auth_session_ended', identifier: s.user.identifier });
      });
      return;
    }
    if (Date.now() - reloginAt < 15000) return;
    reloginAt = Date.now();
    A.relogin().then(function (ns) {
      if (ns && signedIn) { S.setAuth(ns.token, ns.user.id); U.toast(t('auth_reconnected'), 'success'); renderShell(); }
    });
  }

  function reconnectModal() {
    var s = A.session();
    if (!s) return;
    U.modal({
      title: t('auth_reconnect_title'), size: 'sm',
      body: '<form data-recon novalidate><p class="muted">' + T('auth_reconnect_desc', { id: s.user.identifier }) + '</p>' +
        field('password', pwInput('password', 'current-password'), true) + '<div class="form-errors" data-err hidden></div><button type="submit" hidden></button></form>',
      footer: '<button type="button" class="btn btn-ghost" data-close>' + T('cancel') + '</button><button type="button" class="btn btn-primary" data-ok>' + icon('lock') + T('sign_in') + '</button>',
      onMount: function (el, close) {
        bindEyes(el);
        var f = el.querySelector('[data-recon]');
        function submit(e) {
          if (e) e.preventDefault();
          var err = el.querySelector('[data-err]');
          A.login({ identifier: s.user.identifier, password: f.password.value }).then(function (ns) {
            close();
            S.setAuth(ns.token, ns.user.id);
            U.toast(ns.token ? t('auth_reconnected') : t('err_offline'), ns.token ? 'success' : 'info');
            renderShell();
          }, function (e2) { err.textContent = authErrorText(e2); err.hidden = false; });
        }
        f.addEventListener('submit', submit);
        el.querySelector('[data-ok]').addEventListener('click', submit);
      }
    });
  }

  /** next: another account's Gmail or mobile (from its QR code) to fill in after signing out. */
  function logoutFlow(next) {
    var pending = S.status().pending || 0, other = typeof next === 'string' ? next : '';
    var s = A.session();
    var msg = (other ? t('qr_switch', { a: s ? s.user.identifier : '', b: other }) : t('logout_confirm')) +(pending && s && s.mode !== 'local' ? '\n\n' + t('logout_pending', { n: U.loc(pending) }) : '');
    U.confirmBox(msg, { title: t('log_out'), okText: t('log_out') }).then(function (ok) {
      if (!ok) return;
      var id = s ? s.user.identifier : '';
      Promise.resolve(S.syncNow()).catch(function () { return false; }).then(function () { return A.logout(); }).then(function () {
        U.toast(t('logged_out'), 'info');
        if (other) showAuth({ tab: 'signin', picked: true, identifier: other, notice: 'qr_welcome' });
        else showAuth({ identifier: id });
      });
    });
  }

  /** This page was opened by scanning an account's QR code. The code names the account only; the password is always asked. */
  function openAccountLink() {
    var link = V.fromAddress(), id = C.normalizeIdentifier(link), s = A.session();
    if (!link) return false;
    history.replaceState(null, '', location.pathname + location.search + '#/dashboard');
    if (!signedIn) showAuth({ tab: 'signin', picked: true, identifier: id ? id.value : '', notice: id ? 'qr_welcome' : '' });
    else {
      route();
      if (id && s && s.user.identifier !== id.value) logoutFlow(id.value);
    }
    return true;
  }

  function passwordModal() {
    var s = A.session();
    U.modal({
      title: t('change_password'), size: 'sm',
      body: '<form class="grid" data-pwform novalidate>' +
        field('current_password', pwInput('current', 'current-password'), true) +
        field('new_password', pwInput('next', 'new-password'), true, '', T('password_hint')) +
        field('confirm_password', pwInput('confirm', 'new-password'), true) +
        '<div class="form-errors" data-err hidden></div><button type="submit" hidden></button></form>' +
        (s && s.mode === 'offline' ? '<p class="muted">' + T('err_need_online') + '</p>' : ''),
      footer: '<button type="button" class="btn btn-ghost" data-close>' + T('cancel') + '</button><button type="button" class="btn btn-primary" data-ok>' + icon('check') + T('save') + '</button>',
      onMount: function (el, close) {
        bindEyes(el);
        var f = el.querySelector('[data-pwform]');
        function submit(e) {
          if (e) e.preventDefault();
          var err = el.querySelector('[data-err]');
          if (f.next.value !== f.confirm.value) { err.textContent = t('err_password_match'); err.hidden = false; return; }
          A.changePassword(f.current.value, f.next.value).then(function () { close(); U.toast(t('password_changed'), 'success'); },
            function (e2) { err.textContent = authErrorText(e2); err.hidden = false; });
        }
        f.addEventListener('submit', submit);
        el.querySelector('[data-ok]').addEventListener('click', submit);
      }
    });
  }

  /** Mobile-number account: add or change the Gmail for password codes, then show it wherever it is on screen. */
  function addGmail() {
    V.recoveryModal(function () { document.querySelectorAll('[data-up-gmail]').forEach(function (b) { b.remove(); }); if (current && current.nav === 'accounts' && current.refresh) current.refresh(); });
  }

  function userMenuHtml() {
    var s = A.session();
    if (!s) return '';
    var u = s.user;
    return '<div class="user-menu"><button type="button" class="user-btn" data-user-btn aria-haspopup="true" aria-expanded="false" title="' + esc(u.name) + '">' +
      V.avatar(u, 'sm') + '<span class="user-name">' + esc(u.name) + '</span></button>' +
      '<div class="user-pop" data-user-pop hidden>' +
      '<div class="up-head">' + V.avatar(u) + '<div><b>' + esc(u.name) + '</b><small>' + esc(u.identifier) + '</small>' + roleBadge(u.role) + '</div></div>' +
      '<a class="up-item" href="#/accounts">' + icon('user') + T('my_account') + '</a>' +
      '<button type="button" class="up-item" data-up-qr>' + icon('qr') + T('qr_mine') + '</button>' +
      '<button type="button" class="up-item" data-up-pw>' + icon('lock') + T('change_password') + '</button>' +
      (V.needsGmail(u) ? '<button type="button" class="up-item" data-up-gmail>' + icon('mail') + T('recovery_add') + '</button>' : '') +
      '<button type="button" class="up-item up-small" data-up-lang>' + icon('globe') + T('language') + ': ' + T('lang_switch') + '</button>' +
      '<button type="button" class="up-item up-small" data-up-theme>' + icon(U.prefs.theme === 'dark' ? 'sun' : 'moon') + T(U.prefs.theme === 'dark' ? 'theme_light' : 'theme_dark') + '</button>' +
      '<a class="up-item" href="#/help">' + icon('help') + T('nav_help') + '</a>' +
      '<button type="button" class="up-item danger" data-up-out>' + icon('logout') + T('log_out') + '</button></div></div>';
  }

  function bindUserMenu(scope) {
    var btn = scope.querySelector('[data-user-btn]');
    if (!btn) return;
    var pop = scope.querySelector('[data-user-pop]');
    btn.addEventListener('click', function (e) { e.stopPropagation(); pop.hidden = !pop.hidden; btn.setAttribute('aria-expanded', String(!pop.hidden)); });
    pop.addEventListener('click', function (e) {
      if (e.target.closest('[data-up-pw]')) { pop.hidden = true; passwordModal(); }
      else if (e.target.closest('[data-up-gmail]')) { pop.hidden = true; addGmail(); }
      else if (e.target.closest('[data-up-qr]')) { pop.hidden = true; V.accountModal(A.session().user); }
      else if (e.target.closest('[data-up-lang]')) { pop.hidden = true; setLanguage(U.prefs.lang === 'en' ? 'bn' : 'en'); }
      else if (e.target.closest('[data-up-theme]')) { pop.hidden = true; setThemeMode(U.prefs.theme === 'dark' ? 'light' : 'dark'); }
      else if (e.target.closest('[data-up-out]')) { pop.hidden = true; logoutFlow(); }
      else if (e.target.closest('a')) pop.hidden = true;
    });
  }

  /* ---------- Accounts page ---------- */

  function uaShort(ua) {
    ua = ua || '';
    var os = /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iPhone/iPad' : /Windows/.test(ua) ? 'Windows' : /Mac OS/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : '';
    var br = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : '';
    return [br, os].filter(Boolean).join(' · ') || '—';
  }

  var ACT_COLS = { sales: 'tx_sale', purchases: 'tx_purchase', payments: 'tx_payment', adjustments: 'adjust_stock', customers: 'customer', suppliers: 'supplier', products: 'product', settings: 'nav_settings' };

  /** Every stamped change, newest first: who created, edited or deleted what. */
  function activityRows(filterUser) {
    var d = data(), rows = [];
    Object.keys(ACT_COLS).forEach(function (col) {
      (d[col] || []).forEach(function (r) {
        if (!r.updatedBy && !r.createdBy) return;
        var action = r.deleted ? 'deleted' : (r.updatedAt - (r.createdAt || 0) < 3000 ? 'created' : 'edited');
        var by = action === 'deleted' ? (r.deletedBy || r.updatedBy) : action === 'created' ? (r.createdBy || r.updatedBy) : r.updatedBy;
        if (filterUser && by !== filterUser) return;
        var what = r.no || r.name || (col === 'products' ? pname(r) : '') || '';
        var amount = null;
        if (col === 'sales' || col === 'purchases') amount = C.invoiceTotals(r).total;
        else if (col === 'payments') amount = r.amount;
        rows.push({ col: col, rec: r, action: action, by: by, at: action === 'deleted' && r.deletedAt ? r.deletedAt : r.updatedAt, what: what, amount: amount });
      });
    });
    rows.sort(function (a, b) { return b.at - a.at; });
    return rows;
  }

  function entryStats(userId) {
    var d = data(), o = { sales: 0, salesU: 0, purchases: 0, payments: 0, entries: 0 };
    Object.keys(ACT_COLS).forEach(function (col) {
      (d[col] || []).forEach(function (r) {
        if (r.deleted || r.createdBy !== userId) return;
        o.entries++;
        if (col === 'sales') { o.sales++; o.salesU += C.toUnits(C.invoiceTotals(r).total); }
        if (col === 'purchases') o.purchases++;
        if (col === 'payments') o.payments++;
      });
    });
    o.salesAmt = o.salesU / 100;
    return o;
  }

  function AccountsView() {
    var state = { list: null, filter: '', loading: true };
    var root = null;

    function nameMap() {
      var m = {};
      ((state.list && state.list.users) || []).forEach(function (u) { m[u.id] = u.name; });
      var s = A.session();
      if (s) m[s.user.id] = s.user.name;
      return m;
    }

    function html() {
      return pageHead(t('acct_title'), T('acct_sub'),
        '<button type="button" class="btn btn-ghost" data-pw>' + icon('lock') + T('change_password') + '</button>' +
        '<button type="button" class="btn btn-dark" data-out>' + icon('logout') + T('log_out') + '</button>') +
        '<div data-acct-body>' + body() + '</div>';
    }

    function body() {
      var s = A.session();
      if (!s) return '';
      var u = s.user, L2 = state.list || {};
      var me = (L2.users || []).filter(function (x) { return x.id === u.id; })[0] || u;
      var names = nameMap();
      var modeKey = s.mode === 'local' ? 'acct_mode_local' : s.token ? 'acct_mode_online' : 'acct_mode_offline';
      var h = '';
      if (L2.cached) h += '<div class="notice">' + icon('cloud') + '<span>' + T('acct_cached') + (L2.fetchedAt ? ' · ' + esc(U.timeAgo(L2.fetchedAt)) : '') + '</span></div>';

      var mine = entryStats(u.id);
      h += '<div class="grid g-2 acct-top"><section class="card me-card"><div class="me-head">' + V.avatarButton(u) + '<div><h2>' + esc(u.name) + '</h2>' +
        '<div class="me-id">' + icon(u.idType === 'phone' ? 'phone' : 'mail') + '<span>' + esc(u.identifier) + '</span></div>' + roleBadge(u.role) + '</div></div>' + V.recoveryLine(u) +
        '<dl class="me-facts"><div><dt>' + T('acct_signed_up') + '</dt><dd>' + esc(U.timeAgo(me.createdAt || u.createdAt)) + '</dd></div>' +
        '<div><dt>' + T('acct_last_login') + '</dt><dd>' + esc(U.timeAgo(me.lastLoginAt || s.at)) + '</dd></div>' +
        '<div><dt>' + T('acct_logins') + '</dt><dd>' + (me.loginCount ? U.loc(me.loginCount) : '—') + '</dd></div>' +
        '<div><dt>' + T('acct_this_device') + '</dt><dd>' + T(modeKey) + '</dd></div>' +
        '<div><dt>' + T('acct_entries') + '</dt><dd>' + U.loc(mine.entries) + '</dd></div>' +
        '<div><dt>' + T('acct_sales_by') + '</dt><dd>' + U.loc(mine.sales) + ' · ' + money(mine.salesAmt) + '</dd></div></dl></section>';

      var cloud = A.isCloud();
      h += '<section class="card code-card"><div class="card-head"><h2>' + icon('shield') + T('acct_how_title') + '</h2></div><p class="muted">' + T('acct_how_desc') + '</p>' +
        (L2.isOwner ? '<p class="hint">' + T('acct_how_owner') + '</p>' : cloud ? '<p class="hint">' + T('acct_how_staff') + '</p>' : '') +
        (cloud && L2.isOwner && !L2.cached ? '<form class="grid add-staff" data-add-staff novalidate><h3>' + icon('plus') + T('acct_add_title') + '</h3>' +
          field('full_name', '<input class="input" name="name" maxlength="60" autocomplete="off" required placeholder="' + T('full_name_ph') + '">', true) +
          field('gmail_or_mobile', '<input class="input" name="identifier" autocomplete="off" required placeholder="name@gmail.com · 01XXXXXXXXX">', true) +
          field('password', pwInput('password', 'new-password'), true, '', T('acct_add_pw_hint')) +
          '<div class="form-errors" data-err role="alert" hidden></div>' +
          '<div><button type="submit" class="btn btn-primary">' + icon('plus') + T('acct_add_btn') + '</button></div></form>' : '') +
        '</section>';
      h += '</div>' + V.accountCard(u);

      var users = L2.users || [];
      var cols = L2.isOwner ? 9 : 8;
      h += '<section class="card table-card"><div class="card-head pad"><h2>' + icon('users') + T('acct_all') + '</h2><span class="muted">' + T('acct_count', { n: U.loc(users.length) }) + '</span></div>' +
        '<div class="table-wrap"><table class="table responsive"><thead><tr><th>' + T('name') + '</th><th>' + T('acct_role') + '</th><th>' + T('acct_signed_up') + '</th><th>' + T('acct_last_login') + '</th><th class="r">' + T('acct_logins') + '</th><th class="r">' + T('acct_entries') + '</th><th class="r">' + T('acct_sales_by') + '</th><th>' + T('status') + '</th>' + (L2.isOwner ? '<th class="r">' + T('actions') + '</th>' : '') + '</tr></thead><tbody>' +
        (users.length ? users.map(function (x) {
          var sx = entryStats(x.id), self = x.id === u.id;
          return '<tr><td data-label="' + T('name') + '"><div class="cell-party">' + V.avatar(x) + '<div><b>' + esc(x.name) + (self ? ' <small class="muted">(' + T('acct_you') + ')</small>' : '') + '</b><small>' + esc(x.identifier) + '</small>' + ((self ? V.needsGmail(u) : V.needsGmail(x)) ? '<small class="no-gmail">' + T('recovery_none') + '</small>' : '') + '</div><button type="button" class="icon-btn" data-qr-user="' + x.id + '" title="' + T('qr_title') + '" aria-label="' + T('qr_title') + '">' + icon('qr') + '</button></div></td>' +
            '<td data-label="' + T('acct_role') + '">' + roleBadge(x.role) + '</td>' +
            '<td data-label="' + T('acct_signed_up') + '">' + esc(U.timeAgo(x.createdAt)) + '</td>' +
            '<td data-label="' + T('acct_last_login') + '">' + esc(U.timeAgo(x.lastLoginAt)) + '</td>' +
            '<td class="r" data-label="' + T('acct_logins') + '">' + U.loc(x.loginCount || 0) + '</td>' +
            '<td class="r" data-label="' + T('acct_entries') + '">' + U.loc(sx.entries) + '</td>' +
            '<td class="r" data-label="' + T('acct_sales_by') + '">' + U.loc(sx.sales) + ' · ' + money(sx.salesAmt) + '</td>' +
            '<td data-label="' + T('status') + '">' + (x.disabled ? '<span class="badge b-red">' + T('acct_disabled') + '</span>' : '<span class="badge b-green">' + T('acct_active') + '</span>') + '</td>' +
            (L2.isOwner ? '<td class="r actions" data-label="' + T('actions') + '">' + (self ? '—' : '<div class="row-actions">' +
              '<button type="button" class="btn btn-ghost btn-sm" data-toggle-user="' + x.id + '" data-dis="' + (x.disabled ? '0' : '1') + '">' + T(x.disabled ? 'acct_enable' : 'acct_disable') + '</button>' +
              '<button type="button" class="btn btn-ghost btn-sm" data-reset-user="' + x.id + '">' + T('acct_reset_pw') + '</button></div>') + '</td>' : '') + '</tr>';
        }).join('') : emptyRow(cols, state.loading ? t('loading') : t('acct_none'))) + '</tbody></table></div></section>';

      var acts = activityRows(state.filter).slice(0, 150);
      h += '<section class="card table-card"><div class="card-head pad"><h2>' + icon('list') + T('acct_activity') + '</h2>' +
        '<select class="input select-sm" data-filter aria-label="' + T('acct_filter') + '"><option value="">' + T('acct_all_people') + '</option>' +
        Object.keys(names).map(function (id) { return '<option value="' + esc(id) + '"' + (state.filter === id ? ' selected' : '') + '>' + esc(names[id]) + '</option>'; }).join('') + '</select></div>' +
        '<p class="muted pad-x">' + T('acct_activity_desc') + '</p>' +
        '<div class="table-wrap"><table class="table responsive"><thead><tr><th>' + T('acct_when') + '</th><th>' + T('acct_who') + '</th><th>' + T('acct_action') + '</th><th>' + T('acct_what') + '</th><th class="r">' + T('amount') + '</th></tr></thead><tbody>' +
        (acts.length ? acts.map(function (a) {
          var live = !a.rec.deleted;
          var link = live && (a.col === 'sales' || a.col === 'purchases') ? '#/invoice/' + (a.col === 'sales' ? 'sale' : 'purchase') + '/' + a.rec.id
            : live && a.col === 'customers' ? '#/customer/' + a.rec.id : live && a.col === 'suppliers' ? '#/supplier/' + a.rec.id : '';
          var label = T(a.col === 'payments' ? (a.rec.partyType === 'customer' ? 'tx_receipt' : 'tx_payment') : ACT_COLS[a.col]) + (a.what ? ' · ' + esc(a.what) : '');
          return '<tr><td data-label="' + T('acct_when') + '">' + esc(U.timeAgo(a.at)) + '</td>' +
            '<td data-label="' + T('acct_who') + '"><b>' + esc(names[a.by] || t('acct_unknown')) + '</b></td>' +
            '<td data-label="' + T('acct_action') + '"><span class="badge ' + (a.action === 'deleted' ? 'b-red' : a.action === 'created' ? 'b-green' : 'b-amber') + '">' + T('act_' + a.action) + '</span></td>' +
            '<td data-label="' + T('acct_what') + '">' + (link ? '<a href="' + link + '">' + label + '</a>' : label) + '</td>' +
            '<td class="r" data-label="' + T('amount') + '">' + (a.amount != null ? money(a.amount) : '—') + '</td></tr>';
        }).join('') : emptyRow(5, t('acct_no_activity'))) + '</tbody></table></div></section>' + V.historyCard();

      var logs = (L2.logins || []).slice(0, 60);
      var dev = A.deviceHistory().slice(0, 30);
      h += '<div class="grid g-2"><section class="card table-card"><div class="card-head pad"><h2>' + icon('lock') + T(L2.isOwner ? 'acct_history_all' : 'acct_history_mine') + '</h2></div>' +
        '<div class="table-wrap"><table class="table mini"><thead><tr><th>' + T('acct_when') + '</th><th>' + T('acct_who') + '</th><th>' + T('acct_event') + '</th><th>' + T('acct_device') + '</th></tr></thead><tbody>' +
        (logs.length ? logs.map(function (l) {
          return '<tr><td>' + esc(U.timeAgo(l.at)) + '</td><td>' + esc(names[l.userId] || l.identifier || t('acct_unknown')) + '</td>' +
            '<td>' + (l.ok ? '<span class="badge b-green">' + T('ev_' + (l.kind || 'login')) + '</span>' : '<span class="badge b-red">' + T(l.reason === 'disabled' ? 'ev_blocked' : 'ev_failed') + '</span>') + '</td>' +
            '<td><small>' + esc(uaShort(l.ua)) + (l.ip ? ' · ' + esc(l.ip) : '') + '</small></td></tr>';
        }).join('') : emptyRow(4, t(L2.cached ? 'acct_cached' : 'acct_no_activity'))) + '</tbody></table></div></section>' +
        '<section class="card table-card"><div class="card-head pad"><h2>' + icon('keyboard') + T('acct_history_device') + '</h2></div>' +
        '<div class="table-wrap"><table class="table mini"><thead><tr><th>' + T('acct_when') + '</th><th>' + T('acct_who') + '</th><th>' + T('acct_event') + '</th><th>' + T('acct_how') + '</th></tr></thead><tbody>' +
        (dev.length ? dev.map(function (l) {
          return '<tr><td>' + esc(U.timeAgo(l.at)) + '</td><td>' + esc(l.name || '') + '</td><td><span class="badge b-slate">' + T('ev_' + l.kind) + '</span></td><td><small>' + T('acct_mode_' + (l.mode || 'online')) + '</small></td></tr>';
        }).join('') : emptyRow(4, t('acct_no_activity'))) + '</tbody></table></div></section></div>';
      return h;
    }

    function refresh() {
      if (!root) return;
      var b = root.querySelector('[data-acct-body]');
      if (!b) return;
      // data arriving from other devices redraws this page: keep what the owner is typing in "Add a staff account"
      var f = b.querySelector('[data-add-staff]'), typed = null, focused = null;
      if (f && !state.clearAdd) {
        typed = { name: f.name.value, identifier: f.identifier.value, password: f.password.value };
        if (document.activeElement && f.contains(document.activeElement)) focused = document.activeElement.name;
      }
      state.clearAdd = false;
      var hist = b.querySelector('[data-hist-body]'), opened = hist ? hist.innerHTML : '';
      b.innerHTML = body();
      if (opened && (hist = b.querySelector('[data-hist-body]'))) hist.innerHTML = opened;
      bindEyes(b);
      var nf = b.querySelector('[data-add-staff]');
      if (nf && typed) {
        nf.name.value = typed.name; nf.identifier.value = typed.identifier; nf.password.value = typed.password;
        if (focused && nf[focused]) nf[focused].focus();
      }
    }

    function load() {
      A.accounts().then(function (l) { state.list = l; state.loading = false; refresh(); }, function (e) {
        state.loading = false;
        if (e.code === 'err_session_ended') { var s = A.session(); showAuth({ notice: 'auth_session_ended', identifier: s && s.user.identifier }); return; }
        refresh();
      });
    }

    function ownerDo(action, body2, after) {
      A.ownerAction(action, body2).then(function (r) { load(); if (after) after(r); else U.toast(t('saved'), 'success'); },
        function (e2) { U.toast(authErrorText(e2), 'error'); });
    }

    function mount(el) {
      root = el;
      load();
      el.querySelector('[data-pw]').addEventListener('click', passwordModal);
      el.querySelector('[data-out]').addEventListener('click', logoutFlow);
      var bodyEl = el.querySelector('[data-acct-body]');
      bindEyes(bodyEl);
      bodyEl.addEventListener('change', function (e) {
        if (e.target.matches('[data-filter]')) { state.filter = e.target.value; refresh(); }
      });
      bodyEl.addEventListener('submit', function (e) {
        var f = e.target.closest('[data-add-staff]');
        if (!f) return;
        e.preventDefault();
        var err = f.querySelector('[data-err]'), btn = f.querySelector('[type=submit]');
        btn.disabled = true; btn.classList.add('loading');
        A.addAccount({ name: f.name.value, identifier: f.identifier.value, password: f.password.value }).then(function (r) {
          U.toast(t('acct_added', { name: r.user.name, id: r.user.identifier }), 'success');
          state.clearAdd = true;
          load();
        }, function (e2) {
          btn.disabled = false; btn.classList.remove('loading');
          err.textContent = authErrorText(e2); err.hidden = false;
        });
      });
      bodyEl.addEventListener('click', function (e) {
        var b = e.target.closest('[data-toggle-user],[data-reset-user],[data-qr-me],[data-qr-user],[data-hist],[data-photo],[data-recovery]');
        if (!b) return;
        if ('photo' in b.dataset) V.photoModal();
        else if ('recovery' in b.dataset) addGmail();
        else if ('qrMe' in b.dataset) V.accountModal(A.session().user);
        else if (b.dataset.qrUser) {
          var who = ((state.list && state.list.users) || []).filter(function (x) { return x.id === b.dataset.qrUser; })[0];
          if (who) V.accountModal(who);
        } else if ('hist' in b.dataset) V.openHistory(bodyEl, nameMap());
        else if (b.dataset.toggleUser) {
          var dis = b.dataset.dis === '1';
          U.confirmBox(t(dis ? 'acct_disable_confirm' : 'acct_enable_confirm'), { danger: dis, okText: t(dis ? 'acct_disable' : 'acct_enable') })
            .then(function (ok) { if (ok) ownerDo('disable', { id: b.dataset.toggleUser, disabled: dis }); });
        } else if (b.dataset.resetUser) {
          U.confirmBox(t('acct_reset_confirm'), { okText: t('acct_reset_pw') }).then(function (ok) {
            if (!ok) return;
            ownerDo('reset', { id: b.dataset.resetUser }, function (r) {
              U.modal({ title: t('acct_reset_pw'), size: 'sm',
                body: '<p>' + T('acct_temp_pw', { name: r.user.name }) + '</p><div class="code-box"><span class="mono">' + esc(r.tempPassword) + '</span></div><p class="hint">' + T('acct_temp_pw_hint') + '</p>',
                footer: '<button type="button" class="btn btn-primary" data-close>' + T('done') + '</button>' });
            });
          });
        }
      });
    }

    return { nav: 'accounts', title: function () { return t('acct_title'); }, html: html, mount: mount, refresh: refresh };
  }

  /* ---------- Help & helpline page, install ---------- */

  var installPrompt = null;
  var justInstalled = false;
  function offlineReady() { return !!(navigator.serviceWorker && navigator.serviceWorker.controller); }
  function devicePlatform() {
    var ua = navigator.userAgent || '';
    if (/iPhone|iPad|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) return 'ios';
    return /Android/.test(ua) ? 'android' : 'pc';
  }
  function authInstallBtn() {
    var st = installState();
    return '<button type="button" class="btn btn-sm auth-install" data-a-install data-state="' + st + '"' + (st === 'installed' ? ' hidden' : '') +
      ' title="' + T('install_desc') + '">' + icon(justInstalled ? 'check' : 'download') + '<span>' + T(justInstalled ? 'installed_short' : 'install_app') + '</span></button>';
  }
  function showInstallHelp() {
    var p = devicePlatform(), st = installState();
    var steps = [['pc', 'inst_pc'], ['android', 'inst_android'], ['ios', 'inst_iphone']];
    steps.sort(function (a, b) { return (b[0] === p) - (a[0] === p); }); // this device first
    U.modal({
      title: t('install_app'),
      body: (st === 'installed' || justInstalled ? '<p class="notice ok">' + icon('check') + '<span>' + T('install_done') + '</span></p>' : '') +
        (st === 'insecure' ? '<p class="notice">' + icon('alert') + '<span>' + T('install_insecure') + '</span></p>' : '') +
        '<p class="muted">' + T('install_desc') + '</p>' +
        '<ul class="help-list inst-list">' + steps.map(function (x) {
          return '<li' + (x[0] === p ? ' class="this-device"' : '') + '>' + (x[0] === p ? '<span class="badge b-red">' + T('inst_this_device') + '</span> ' : '') + T(x[1]) + '</li>';
        }).join('') + '</ul>' +
        '<p class="hint">' + T('inst_already') + '</p>' +
        '<p class="notice ok">' + icon('cloud') + '<span>' + T(S.serverAvailable() ? 'inst_offline' : 'inst_offline_web') + '</span></p>',
      footer: '<button type="button" class="btn btn-primary" data-close>' + T('ok') + '</button>'
    });
  }
  function isStandalone() { return (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || window.navigator.standalone === true; }
  function installState() {
    if (isStandalone()) return 'installed';
    if (installPrompt) return 'ready';
    if (!window.isSecureContext) return 'insecure';
    return 'manual';
  }
  function installStateHtml() {
    var st = installState();
    if (st === 'installed') return '<span class="badge b-green">' + icon('check') + T('install_done') + '</span>';
    if (st === 'ready') return '<button type="button" class="btn btn-primary" data-install-now>' + icon('download') + T('install_app') + '</button>';
    if (st === 'insecure') return '<p class="notice">' + icon('alert') + '<span>' + T('install_insecure') + '</span></p>';
    return '<button type="button" class="btn btn-primary" data-install-now>' + icon('download') + T('install_app') + '</button>';
  }
  function updateInstallButtons() {
    var st = installState();
    document.querySelectorAll('[data-install-top]').forEach(function (b) { b.hidden = st !== 'ready'; });
    document.querySelectorAll('[data-install-state]').forEach(function (el) { el.innerHTML = installStateHtml(); });
    document.querySelectorAll('[data-a-tile=install]').forEach(function (b) { b.hidden = st === 'installed'; });
    document.querySelectorAll('[data-a-install]').forEach(function (b) { b.outerHTML = authInstallBtn(); });
    var ab = document.querySelector('[data-a-install]');
    if (ab) ab.addEventListener('click', runInstall);
  }
  function runInstall() {
    if (!installPrompt) { showInstallHelp(); return; }
    var p = installPrompt;
    installPrompt = null;
    p.prompt();
    Promise.resolve(p.userChoice).then(function (c) {
      if (c && c.outcome === 'accepted') U.toast(t('install_done'), 'success');
      updateInstallButtons();
    }, updateInstallButtons);
  }

  function HelpView() {
    var steps = ['help_s1', 'help_s2', 'help_s3', 'help_s4', 'help_s5', 'help_s6', 'help_s7'];
    return {
      nav: 'help',
      title: function () { return t('nav_help'); },
      html: function () {
        return pageHead(t('help_title'), T('help_sub')) +
          '<div class="grid g-2 help-top">' +
          '<section class="card helpline-card"><span class="hl-ic">' + icon('phone') + '</span><div><span class="hl-label">' + T('helpline') + '</span>' +
          '<a class="hl-num" href="tel:' + HELPLINE_TEL + '">' + esc(U.loc(HELPLINE)) + '</a><p class="muted">' + T('help_line_desc') + '</p>' +
          '<div class="btn-row"><a class="btn btn-primary" href="tel:' + HELPLINE_TEL + '">' + icon('phone') + T('call_now') + '</a>' +
          '<button type="button" class="btn btn-ghost" data-copy-num>' + icon('copy') + T('copy_number') + '</button></div></div></section>' +
          '<section class="card dev-card"><span class="hl-ic dark">' + U.logo(44) + '</span><div><span class="hl-label">' + T('help_developer') + '</span>' +
          '<b class="dev-name">' + DEV_NAME + '</b><a class="dev-mail" href="mailto:' + DEV_EMAIL + '">' + icon('mail') + '<span>' + DEV_EMAIL + '</span></a>' +
          '<p class="muted">' + T('help_dev_desc') + '</p><a class="btn btn-ghost" href="mailto:' + DEV_EMAIL + '">' + icon('mail') + T('send_email') + '</a></div></section></div>' +
          '<div class="grid g-2"><section class="card"><div class="card-head"><h2>' + icon('download') + T('install_app') + '</h2></div>' +
          '<p class="muted">' + T('install_desc') + '</p><div data-install-state>' + installStateHtml() + '</div>' +
          '<ul class="help-list">' + ['inst_pc', 'inst_android', 'inst_iphone', S.serverAvailable() ? 'inst_offline' : 'inst_offline_web'].map(function (k) { return '<li>' + T(k) + '</li>'; }).join('') + '</ul></section>' +
          '<section class="card"><div class="card-head"><h2>' + icon('list') + T('help_guide') + '</h2></div><ol class="help-steps">' +
          steps.map(function (k) { return '<li>' + T(k) + '</li>'; }).join('') + '</ol></section></div>';
      },
      mount: function (el) {
        el.querySelector('[data-copy-num]').addEventListener('click', function () { copyText(HELPLINE); });
        el.addEventListener('click', function (e) { if (e.target.closest('[data-install-now]')) runInstall(); });
      }
    };
  }

  /* =====================================================================
   * Shell (sidebar, topbar, status), router, boot
   * ===================================================================== */

  var NAV = [
    ['nav_group_main', [['dashboard', 'dashboard', '#/dashboard'], ['reports', 'trend', '#/reports'], ['assistant', 'spark', '#/assistant']]],
    ['nav_group_ops', [['sale', 'sale', '#/sale/new'], ['purchase', 'purchase', '#/purchase/new'], ['transactions', 'list', '#/transactions'], ['deliveries', 'truck', '#/deliveries']]],
    ['nav_group_manage', [['customers', 'users', '#/customers'], ['dues', 'receipt', '#/dues'], ['reminders', 'bell', '#/reminders'], ['suppliers', 'factory', '#/suppliers'], ['stock', 'stock', '#/stock'], ['products', 'tag', '#/products'], ['settings', 'settings', '#/settings']]],
    ['nav_group_support', [['accounts', 'shield', '#/accounts'], ['help', 'help', '#/help']]]
  ];

  var main, sidebar, topbar, current = null;

  function statusInfo(st) {
    var cls, text;
    if (st.mode === 'local') { cls = 'local'; text = t('st_local'); }
    else if (st.mode === 'auth') { cls = 'error'; text = t(st.authReason === 'key' ? 'st_auth' : 'st_signin'); }
    else if (st.syncing) { cls = 'syncing'; text = t('st_syncing'); }
    else if (st.mode === 'online') { cls = st.pending ? 'syncing' : 'online'; text = st.pending ? t('st_pending', { n: U.loc(st.pending) }) : t('st_online'); }
    else if (st.mode === 'offline') { cls = 'offline'; text = t('st_offline') + (st.pending ? ' · ' + t('st_pending', { n: U.loc(st.pending) }) : ''); }
    else { cls = 'syncing'; text = t('st_connecting'); }
    return { cls: cls, text: text, html: '<span class="sync-dot ' + cls + '"></span>' + esc(text) };
  }

  function renderStatus(st) {
    var info = statusInfo(st || S.status());
    document.querySelectorAll('[data-sync-pill]').forEach(function (el) {
      el.className = 'sync-pill ' + (el.hasAttribute('data-compact') ? 'compact ' : '') + info.cls;
      el.innerHTML = '<span class="sync-dot"></span><span class="sync-text">' + esc(info.text) + '</span>';
      el.title = info.text;
    });
    if (current && current.onStatus) current.onStatus(st);
  }

  function sideStock() {
    var d = data(), st = C.dashboardStats(d, today());
    var cem = products().filter(function (p) { return p.category === 'cement'; })[0];
    return '<span class="ss-label">' + icon('cement') + T('kpi_cement_stock') + '</span><span class="ss-val">' + num(st.cementStock) + ' <small>' + esc(U.unitName(cem ? cem.unit : 'bag', st.cementStock)) + '</small></span>';
  }

  function renderShell() {
    sidebar.innerHTML =
      '<a class="brand" href="#/dashboard">' + U.logo(44) + '<div><div class="brand-name">' + esc(shopName()) + '</div><div class="brand-tag">' + T('app_tagline') + '</div></div></a>' +
      '<nav class="nav">' + NAV.map(function (g) {
        return '<div class="nav-group"><div class="nav-label">' + T(g[0]) + '</div>' + g[1].map(function (it) {
          return '<a class="nav-item" href="' + it[2] + '" data-nav="' + it[0] + '">' + icon(it[1]) + '<span>' + T('nav_' + it[0]) + '</span></a>';
        }).join('') + '</div>';
      }).join('') + '</nav>' +
      '<div class="side-foot"><a class="side-stock" href="#/stock" data-side-stock>' + sideStock() + '</a>' +
      '<a class="side-help" href="tel:' + HELPLINE_TEL + '">' + icon('phone') + '<span>' + T('helpline') + ': ' + esc(U.loc(HELPLINE)) + '</span></a>' +
      '<button type="button" class="sync-pill" data-sync-pill></button></div>';
    var foot = document.getElementById('app-foot');
    if (foot) foot.innerHTML = creditHtml();

    topbar.innerHTML =
      '<button type="button" class="icon-btn menu-btn" data-menu aria-label="' + T('menu') + '">' + icon('menu') + '</button>' +
      '<a class="top-brand" href="#/dashboard">' + U.logo(32) + '</a>' +
      '<div class="search-wrap"><span class="search-ic">' + icon('search') + '</span>' +
      '<input class="input" type="search" data-gsearch placeholder="' + T('search_customer_ph') + '" aria-label="' + T('search_customer_ph') + '" autocomplete="off">' +
      '<kbd class="kbd">/</kbd><div class="search-results" data-gresults hidden></div></div>' +
      '<a class="btn btn-soft btn-sm top-ai" href="#/assistant" title="' + T('nav_assistant') + '">' + icon('spark') + '<span>' + T('ai_top') + '</span></a>' +
      '<div class="top-actions">' +
      '<button type="button" class="sync-pill compact" data-sync-pill data-compact></button>' +
      '<button type="button" class="btn btn-ghost btn-sm install-top" data-install-top hidden title="' + T('install_desc') + '">' + icon('download') + '<span>' + T('install_short') + '</span></button>' +
      '<button type="button" class="btn btn-ghost btn-sm lang-btn" data-lang title="' + T('language') + '">' + icon('globe') + '<span>' + T('lang_switch') + '</span></button>' +
      '<button type="button" class="icon-btn" data-theme title="' + T(U.prefs.theme === 'dark' ? 'theme_light' : 'theme_dark') + '" aria-label="' + T(U.prefs.theme === 'dark' ? 'theme_light' : 'theme_dark') + '">' + icon(U.prefs.theme === 'dark' ? 'sun' : 'moon') + '</button>' +
      '<a class="btn btn-primary btn-sm top-sale" href="#/sale/new">' + icon('plus') + '<span>' + T('new_sale_btn') + '</span></a>' + userMenuHtml() + '</div>';

    topbar.querySelector('[data-menu]').addEventListener('click', function () { document.body.classList.toggle('drawer-open'); });
    topbar.querySelector('[data-lang]').addEventListener('click', function () { setLanguage(U.prefs.lang === 'en' ? 'bn' : 'en'); });
    topbar.querySelector('[data-theme]').addEventListener('click', function () { setThemeMode(U.prefs.theme === 'dark' ? 'light' : 'dark'); });
    topbar.querySelector('[data-install-top]').addEventListener('click', runInstall);
    bindUserMenu(topbar);
    updateInstallButtons();
    document.querySelectorAll('[data-sync-pill]').forEach(function (b) {
      b.addEventListener('click', function () {
        var st = S.status(), s = A.session();
        if (st.mode === 'auth' && st.authReason === 'key') go('#/settings');
        else if (st.mode === 'auth' && s && !s.token) reconnectModal();
        else S.syncNow();
      });
    });
    bindGlobalSearch(topbar.querySelector('[data-gsearch]'), topbar.querySelector('[data-gresults]'));
    var fab = document.querySelector('.fab');
    if (!fab) { fab = document.createElement('a'); fab.className = 'fab'; fab.href = '#/assistant'; document.body.appendChild(fab); }
    fab.innerHTML = icon('spark');
    fab.title = t('nav_assistant'); fab.setAttribute('aria-label', t('nav_assistant'));
    renderStatus();
    if (current) setActiveNav(current.nav);
  }

  function bindGlobalSearch(input, box) {
    var sel = -1, res = [];
    function render() {
      var q = input.value.trim();
      if (!q) { box.hidden = true; return; }
      res = C.searchParties(S.all('customers'), q, 8);
      var d = data();
      box.innerHTML = (res.length ? res.map(function (c, i) {
        var s = C.customerSummary(c, d);
        return '<a class="sr-item' + (i === sel ? ' active' : '') + '" href="#/customer/' + c.id + '"><span class="avatar sm">' + esc(U.initials(c.name)) + '</span>' +
          '<span class="sr-main"><b>' + highlight(c.name, q) + '</b><small>' + esc([c.phone, c.address].filter(Boolean).join(' · ')) + '</small></span>' +
          '<span class="sr-due">' + dueBadge(s) + '</span></a>';
      }).join('') : '<div class="sr-empty">' + icon('search') + T('search_no_result') + '</div>') +
        '<a class="sr-all" href="#/customers?q=' + encodeURIComponent(q) + '">' + T('search_see_all') + ' →</a>';
      box.hidden = false;
    }
    input.addEventListener('input', function () { sel = -1; render(); });
    input.addEventListener('focus', render);
    input.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowDown') { e.preventDefault(); sel = Math.min(res.length - 1, sel + 1); render(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); sel = Math.max(0, sel - 1); render(); }
      else if (e.key === 'Enter') {
        e.preventDefault();
        var c = res[sel >= 0 ? sel : 0];
        if (c) { box.hidden = true; input.value = ''; input.blur(); go('#/customer/' + c.id); }
        else if (input.value.trim()) { go('#/customers?q=' + encodeURIComponent(input.value.trim())); input.value = ''; box.hidden = true; }
      } else if (e.key === 'Escape') { input.value = ''; box.hidden = true; input.blur(); }
    });
    box.addEventListener('click', function (e) {
      if (e.target.closest('a')) { box.hidden = true; input.value = ''; }
    });
  }

  function setActiveNav(navKey) {
    document.querySelectorAll('[data-nav]').forEach(function (a) { a.classList.toggle('active', a.dataset.nav === navKey); });
  }

  function setLanguage(l) {
    U.setLang(l);
    renderShell();
    rerenderCurrent();
  }

  function setThemeMode(th) {
    U.setTheme(th);
    renderShell();
    if (current && current.nav === 'settings') rerenderCurrent();
  }

  function rerenderCurrent() {
    if (!current) return;
    var y = window.scrollY;
    show(current);
    document.title = current.title() + ' · ' + t('app_name');
    window.scrollTo(0, y);
  }

  /** Every page gets a fresh box, so nothing it listens to is left behind when it closes. */
  function show(view) {
    var box = document.createElement('div');
    box.className = 'view';
    box.innerHTML = view.html();
    main.textContent = '';
    main.appendChild(box);
    if (view.mount) view.mount(box);
  }

  function parseHash() {
    var h = location.hash.replace(/^#\/?/, '');
    var qi = h.indexOf('?');
    var path = qi >= 0 ? h.slice(0, qi) : h;
    var query = new URLSearchParams(qi >= 0 ? h.slice(qi + 1) : '');
    return { parts: path.split('/').filter(Boolean).map(decodeURIComponent), q: query };
  }

  function route() {
    if (!signedIn) return;
    var r = parseHash();
    var p = r.parts;
    var view;
    switch (p[0]) {
      case 'sale': view = InvoiceForm('sale', p[1] || 'new', r.q); break;
      case 'purchase': view = InvoiceForm('purchase', p[1] || 'new', r.q); break;
      case 'invoice': view = InvoiceView(p[1] === 'purchase' ? 'purchase' : 'sale', p[2], r.q); break;
      case 'customers': view = PartyList('customer', r.q); break;
      case 'dues': view = DueView(r.q); break;
      case 'customer': view = PartyDetail('customer', p[1]); break;
      case 'suppliers': view = PartyList('supplier', r.q); break;
      case 'supplier': view = PartyDetail('supplier', p[1]); break;
      case 'stock': view = StockView(); break;
      case 'transactions': view = Transactions(r.q); break;
      case 'products': view = ProductsView(); break;
      case 'settings': view = SettingsView(); break;
      case 'accounts': view = AccountsView(); break;
      case 'help': view = HelpView(); break;
      case 'reports': view = V.ReportsView(p[1], r.q); break;
      case 'reminders': view = V.RemindersView(); break;
      case 'deliveries': view = V.DeliveriesView(); break;
      case 'assistant': view = V.AssistantView(); break;
      default: view = Dashboard();
    }
    current = view;
    show(view);
    window.OTLMotion.enter(main);
    setActiveNav(view.nav);
    document.body.setAttribute('data-page', view.nav);
    document.title = view.title() + ' · ' + t('app_name');
    window.scrollTo(0, 0);
    document.body.classList.remove('drawer-open');
    main.focus({ preventScroll: true });
  }

  var refreshQueued = false;
  function onDataChanged() {
    if (refreshQueued || !signedIn) return;
    refreshQueued = true;
    requestAnimationFrame(function () {
      refreshQueued = false;
      var ss = document.querySelector('[data-side-stock]');
      if (ss) ss.innerHTML = sideStock();
      var bn = document.querySelector('.brand-name');
      if (bn) bn.textContent = shopName();
      if (!current) return;
      if (current.live === false) { if (current.onData) current.onData(); return; }
      var before = window.OTLMotion.read(main);
      if (current.refresh) { current.refresh(); window.OTLMotion.flash(main, before); return; }
      var y = window.scrollY;
      var active = document.activeElement;
      var focusInMain = active && main.contains(active);
      show(current);
      window.OTLMotion.flash(main, before);
      window.scrollTo(0, y);
      if (focusInMain) main.focus({ preventScroll: true });
    });
  }

  function boot() {
    main = document.getElementById('main');
    sidebar = document.getElementById('sidebar');
    topbar = document.getElementById('topbar');
    window.OTLApp = {
      storageError: function () { U.toast(t('storage_error'), 'error'); },
      // exposed for automated tests and power users
      calc: C, store: S, ui: U, auth: A, loadDemo: loadDemo, removeDemo: removeDemo
    };
    S.init().then(function () {
      var session = A.session();
      if (session && !sessionFits(session)) {
        // e.g. signed in device-only before the online database was connected: sign in again (nothing on this device is lost)
        var wasLocal = session.mode === 'local' && S.mode() === 'cloud';
        A.expire();
        showAuth({ notice: wasLocal ? 'auth_cloud_ready' : '', identifier: session.user && session.user.identifier });
      } else if (session) startApp(session);
      else if (!V.fromAddress()) showAuth();
      openAccountLink();
      window.addEventListener('hashchange', function () { if (!openAccountLink()) route(); });
      S.on(onDataChanged);
      S.onStatus(function (st) { renderStatus(st); handleAuthStatus(st); });
      document.getElementById('drawer-backdrop').addEventListener('click', function () { document.body.classList.remove('drawer-open'); });
      document.addEventListener('keydown', function (e) {
        if (e.key === '/' && !/INPUT|TEXTAREA|SELECT/.test((document.activeElement || {}).tagName || '')) {
          var gs = document.querySelector('[data-gsearch]');
          if (gs) { e.preventDefault(); gs.focus(); }
        }
      });
      document.addEventListener('click', function (e) {
        var ds = e.target.closest('[data-date-set]');
        if (ds) {
          var inp = ds.closest('.date-wrap').querySelector('input[type=date]');
          inp.value = C.addDays(today(), Number(ds.dataset.dateSet) || 0);
          inp.dispatchEvent(new Event('input', { bubbles: true }));
          inp.dispatchEvent(new Event('change', { bubbles: true }));
          // on phones, focusing a date box opens the date picker over the form
          if (!(window.matchMedia && matchMedia('(pointer: coarse)').matches)) inp.focus();
        }
        if (!e.target.closest('.user-menu')) {
          var up = document.querySelector('[data-user-pop]');
          if (up) up.hidden = true;
        }
        if (!e.target.closest('.search-wrap')) {
          var r = document.querySelector('[data-gresults]');
          if (r) r.hidden = true;
        }
      });
      var splash = document.getElementById('splash');
      if (splash) { splash.classList.add('hide'); setTimeout(function () { splash.remove(); }, 500); }
    }).catch(function (err) {
      console.error(err);
      var splash = document.getElementById('splash');
      if (splash) splash.querySelector('.splash-text').textContent = 'Error: ' + (err && err.message);
    });

    window.addEventListener('beforeinstallprompt', function (e) { e.preventDefault(); installPrompt = e; updateInstallButtons(); });
    window.addEventListener('appinstalled', function () { installPrompt = null; justInstalled = true; updateInstallButtons(); U.toast(t('install_done'), 'success'); });

    if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
      window.addEventListener('load', function () {
        navigator.serviceWorker.register('sw.js').then(function (reg) {
          reg.addEventListener('updatefound', function () {
            var nw = reg.installing;
            if (!nw) return;
            nw.addEventListener('statechange', function () {
              if (nw.state === 'installed' && navigator.serviceWorker.controller) {
                U.toast(t('update_ready'), 'info', { label: t('reload'), run: function () { location.reload(); } });
              }
            });
          });
        }).catch(function () { /* offline-only mode still works */ });
      });
    }
  }

  /* ---------- screens kept in their own files (reports, payments, deliveries, QR codes, history, assistant) ---------- */

  var H = {
    C: C, S: S, U: U, t: t, T: T, esc: esc, icon: icon, money: money, num: num, today: today, data: data, n: n, numOrNaN: numOrNaN, optNum: optNum, norm: norm,
    byId: byId, pname: pname, products: products, shop: shop, shopName: shopName, go: go, KIND: KIND, METHODS: METHODS, defaultRate: defaultRate,
    field: field, dateInput: dateInput, pageHead: pageHead, notFound: notFound, emptyRow: emptyRow, dueBadge: dueBadge, highlight: highlight, itemsSummary: itemsSummary,
    txList: txList, txBadge: txBadge, printHeader: printHeader, invoiceBalances: invoiceBalances, invoiceDoc: invoiceDoc, invoiceModel: invoiceModel, invoiceFileName: invoiceFileName,
    downloadInvoice: downloadInvoice, niceTicks: niceTicks, barPath: barPath, kpi: kpi, tn: tn, rerender: rerenderCurrent, prefill: prefill,
    paymentModal: paymentModal, partyModal: partyModal, productModal: productModal, copyText: copyText, errorText: authErrorText,
    pwInput: pwInput, bindEyes: bindEyes, enterApp: enterApp, keepCopy: keepCopy,
    current: function () { return current; }, signedIn: function () { return signedIn; }
  };
  ['connect', 'profile', 'pay', 'reports', 'ops', 'history', 'assistant'].forEach(function (name) { Object.assign(V, window.OTLViews[name](H)); });
  H.methodBadge = V.methodBadge;
  H.smartMessage = V.smartMessage;

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
