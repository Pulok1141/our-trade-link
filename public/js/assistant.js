/*!
 * Our Trade Link — the smart assistant
 * Most questions and short entries are understood on this device: instant, free and offline.
 * The online AI helpers (several models, see api/_lib/ai.js) are used only when the shop's owner has switched them on.
 * Nothing is ever saved by the assistant itself: it opens the normal form, filled in, for a person to check.
 */
(function (root) {
  'use strict';
  root.OTLViews = root.OTLViews || {};
  root.OTLViews.assistant = function (H) {
    var S = H.S, U = H.U, A = root.OTLAuth, I = root.OTLInsights;
    var t = H.t, T = H.T, esc = H.esc, icon = H.icon, money = H.money;
    var ai = null, aiFor = '';                 // last known state of the online helpers, and for which account
    var log = [], logFor = '', photo = null;

    function who() { var s = A.session(); return s && s.user ? (s.shop ? s.shop.id : '') + ':' + s.user.id : ''; }
    function chat() { if (logFor !== who()) { log = []; logFor = who(); } return log; } // another account never sees this one's questions
    function pn(id) { return H.pname(S.getRaw('products', id)); }
    function qty(n, id) { var p = S.getRaw('products', id); return U.qty(n, p ? p.unit : 'bag'); }
    function facts() { return I.factSheet(H.data(), H.today(), { product: H.pname }); }
    function rangeName(r) { return t('range_' + (r === 'all' ? 'all' : r)); }

    /* =====================================================================
     * Answers worked out on this device
     * ===================================================================== */

    function answer(u) {
      var d = H.data(), td = H.today(), r = I.rangeDates(u.range || 'all', td), a = { text: '', rows: [], href: '' };
      if (u.range === 'all') r = I.dataSpan(d, td);
      var rep = function () { return I.profitReport(d, r[0], r[1]); };
      var name = rangeName(u.range || 'all'), x, hit, list;
      switch (u.topic) {
        case 'sales':
          x = rep(); a.href = '#/reports';
          if (u.productId) { hit = x.byProduct.filter(function (p) { return p.productId === u.productId; })[0]; a.text = t('ans_sold_p', { r: name, p: pn(u.productId), q: qty(hit ? hit.qty : 0, u.productId), x: money(hit ? hit.sales : 0) }); }
          else if (u.customerId) { hit = x.byCustomer.filter(function (c) { return c.customerId === u.customerId; })[0]; a.href = '#/customer/' + u.customerId; a.text = t('ans_sold_c', { r: name, name: S.getRaw('customers', u.customerId).name, x: money(hit ? hit.billed : 0), n: U.loc(hit ? hit.bills : 0) }); }
          else { a.text = t('ans_sales', { r: name, x: money(x.billed), n: U.loc(x.count) }) + ' ' + t('ans_received', { r: name, x: money(x.received) }); a.rows = x.byProduct.slice(0, 6).map(function (p) { return [pn(p.productId) + ' · ' + qty(p.qty, p.productId), money(p.sales)]; }); }
          break;
        case 'profit':
          x = rep(); a.href = '#/reports'; a.text = t('ans_profit', { r: name, x: money(x.profit), p: U.loc(x.margin), s: money(x.sales) }) + (x.noCost.length ? ' ' + t('rep_no_cost', { p: x.noCost.map(pn).join(', ') }) : '');
          a.rows = x.byProduct.slice(0, 6).map(function (p) { return [pn(p.productId), money(p.profit)]; });
          break;
        case 'received':
          x = rep(); a.href = '#/transactions?type=receipt'; a.text = t('ans_received', { r: name, x: money(x.received) });
          a.rows = I.moneyByMethod(d, r[0], r[1]).filter(function (m) { return m.in; }).map(function (m) { return [t('m_' + m.method), money(m.in)]; });
          break;
        case 'purchase': x = rep(); a.href = '#/transactions?type=purchase'; a.text = t('ans_purchase', { r: name, x: money(x.purchases), n: U.loc(x.purchaseCount) }); break;
        case 'stock':
          a.href = '#/stock'; list = I.restockPlan(d, td);
          if (u.productId) { hit = list.filter(function (p) { return p.productId === u.productId; })[0]; a.text = t('ans_stock', { p: pn(u.productId), q: qty(hit ? hit.current : 0, u.productId) }) + (hit && hit.daysLeft != null ? ' ' + t('ans_stock_days', { n: U.loc(hit.daysLeft) }) : ''); }
          else { a.text = t('ans_stock_all'); a.rows = list.map(function (p) { return [pn(p.productId), qty(p.current, p.productId)]; }); }
          break;
        case 'due':
          list = I.reminderList(d, td).sort(function (m, n) { return n.due - m.due; });
          if (u.customerId) { hit = list.filter(function (c) { return c.customer.id === u.customerId; })[0]; a.href = '#/customer/' + u.customerId; x = S.getRaw('customers', u.customerId).name; a.text = hit ? t('ans_due_c', { name: x, x: money(hit.due) }) + (hit.oldestDays != null ? ' ' + t('ans_due_old', { n: U.loc(hit.oldestDays) }) : '') : t('ans_due_c_none', { name: x }); }
          else { a.href = '#/dues'; a.text = t('ans_due', { x: money(list.reduce(function (s, c) { return s + Math.round(c.due * 100); }, 0) / 100), n: U.loc(list.length) }); a.rows = list.slice(0, 6).map(function (c) { return [c.customer.name, money(c.due), '#/customer/' + c.customer.id]; }); }
          break;
        case 'supplierDue':
          list = S.all('suppliers').map(function (s) { return { s: s, due: H.C.supplierSummary(s, d).due }; }).filter(function (s) { return s.due > 0; }).sort(function (m, n) { return n.due - m.due; });
          if (u.supplierId) { hit = list.filter(function (s) { return s.s.id === u.supplierId; })[0]; a.href = '#/supplier/' + u.supplierId; a.text = t('ans_owe_s', { name: S.getRaw('suppliers', u.supplierId).name, x: money(hit ? hit.due : 0) }); }
          else { a.href = '#/dues?tab=suppliers'; a.text = t('ans_owe', { x: money(list.reduce(function (s, c) { return s + Math.round(c.due * 100); }, 0) / 100), n: U.loc(list.length) }); a.rows = list.slice(0, 6).map(function (s) { return [s.s.name, money(s.due), '#/supplier/' + s.s.id]; }); }
          break;
        case 'restock':
          list = I.restockPlan(d, td).filter(function (p) { return p.urgency === 'now' || p.urgency === 'soon'; }); a.href = '#/reports/restock';
          a.text = t(list.length ? 'ans_restock' : 'restock_none'); a.rows = list.map(function (p) { return [pn(p.productId) + ' · ' + t('urg_' + p.urgency), t('ans_buy', { q: qty(p.qty, p.productId) })]; });
          break;
        case 'forecast':
          if (u.productId) { hit = I.restockPlan(d, td).filter(function (p) { return p.productId === u.productId; })[0]; a.href = '#/reports/restock'; a.text = t('ans_stock', { p: pn(u.productId), q: qty(hit ? hit.current : 0, u.productId) }) + (hit && hit.daysLeft != null ? ' ' + t('ans_stock_days', { n: U.loc(hit.daysLeft) }) : ''); }
          else { x = I.trend(d, td); a.href = '#/reports'; a.text = t('ans_forecast', { x: money(x.next7), n: U.loc(x.basedOnDays) }); }
          break;
        case 'compare': x = I.trend(d, td); a.href = '#/reports'; a.text = t('ans_compare', { a: money(x.last7), b: money(x.prev7) }) + (x.change == null ? '' : ' ' + t(x.change >= 0 ? 'ans_up' : 'ans_down', { p: U.loc(Math.abs(x.change)) })); break;
        case 'top': x = rep(); a.href = '#/reports'; a.text = t('ans_top', { r: name }); a.rows = x.byCustomer.slice(0, 5).map(function (c) { var cc = S.getRaw('customers', c.customerId); return [cc ? cc.name : '—', money(c.billed), '#/customer/' + c.customerId]; }); break;
        case 'topProduct': x = rep(); a.href = '#/reports'; a.text = t('ans_top_p', { r: name }); a.rows = x.byProduct.slice(0, 5).map(function (p) { return [pn(p.productId) + ' · ' + qty(p.qty, p.productId), money(p.sales)]; }); break;
        case 'delivery': list = I.deliveries(d).filter(function (v) { return v.status !== 'done'; }); a.href = '#/deliveries'; a.text = t(list.length ? 'ans_delivery' : 'dl_none', { n: U.loc(list.length) }); a.rows = list.slice(0, 6).map(function (v) { return [(v.customer ? v.customer.name : '—') + ' · ' + (v.sale.no || ''), t('dl_' + v.status), '#/invoice/sale/' + v.sale.id]; }); break;
        case 'check': list = I.checkEntries(d, td); a.href = '#/reports/check'; a.text = t(list.length ? 'ans_check' : 'chk_ok_title', { n: U.loc(list.length) }); break;
      }
      if ((u.topic === 'top' || u.topic === 'topProduct') && !a.rows.length) a.text = t('rep_no_sales');
      return a;
    }

    /* =====================================================================
     * Entries said in a sentence
     * ===================================================================== */

    function entryCard(e, source) {
      var party = e.partyId ? S.getRaw(e.type === 'sale' || e.type === 'receipt' ? 'customers' : 'suppliers', e.partyId) : null, name = party ? party.name : e.partyName;
      var row = function (k, v) { return v ? '<div class="sum-row"><span>' + T(k) + '</span><b>' + v + '</b></div>' : ''; };
      return '<div class="ai-entry"><b>' + icon(e.type === 'sale' ? 'sale' : e.type === 'purchase' ? 'purchase' : 'money') + T('ent_' + e.type) + '</b>' + row(e.type === 'sale' || e.type === 'receipt' ? 'customer' : 'supplier', name ? esc(name) : '<span class="amt warn">' + T('ent_who') + '</span>') +
        (e.items || []).map(function (it) { return '<div class="sum-row"><span>' + esc(it.productId ? pn(it.productId) : it.name || '?') + '</span><b>' + (it.qty ? esc(qty(it.qty, it.productId)) : '<span class="amt warn">' + T('ent_qty') + '</span>') + (it.rate != null ? ' × ' + money(it.rate) : '') + '</b></div>'; }).join('') +
        row('discount', e.discount ? money(e.discount) : '') + row(e.items && e.items.length ? 'paid' : 'amount', e.paid != null ? money(e.paid) + ' · ' + T('m_' + (e.method || 'cash')) : '') +
        '</div><p class="hint">' + T(source === 'ai' ? 'ent_check_ai' : 'ent_check') + '</p>';
    }

    function openEntry(e) {
      var money2 = e.type === 'receipt' || e.type === 'payment', kind = e.type === 'sale' || e.type === 'receipt' ? 'customer' : 'supplier';
      if (money2) {
        if (e.partyId) H.paymentModal(kind, e.partyId, null, { amount: e.paid, method: e.method, date: e.date });
        else { U.toast(t('ent_pick_person'), 'info'); H.go(kind === 'customer' ? '#/customers' : '#/suppliers'); }
        return;
      }
      H.prefill(e.type, {
        partyId: e.partyId, partyName: e.partyName || '', date: e.date || '', method: e.method || 'cash', paid: e.paid != null ? String(e.paid) : '', discount: e.discount ? String(e.discount) : '',
        items: (e.items || []).map(function (it) { return { productId: it.productId || '', qty: it.qty ? String(it.qty) : '', rate: it.rate != null ? String(it.rate) : '' }; })
      });
    }

    function matchParty(name, kind) { var list = S.all(kind === 'sale' || kind === 'receipt' ? 'customers' : 'suppliers'), key = H.norm(name); return key ? list.filter(function (p) { return H.norm(p.name) === key; })[0] || null : null; }

    /* =====================================================================
     * Online AI
     * ===================================================================== */

    /** Reads whether the AI helpers can be used; calls back when known. */
    function loadStatus(cb) {
      if (!A.isCloud()) { ai = { cloud: false }; aiFor = who(); if (cb) cb(ai); return; }
      A.ai('status').then(function (s) { s.cloud = true; ai = s; aiFor = who(); if (cb) cb(s); }, function (e) { ai = { cloud: true, offline: true, error: e }; aiFor = who(); if (cb) cb(ai); });
    }
    function usable() { return !!(ai && aiFor === who() && ai.ready && ai.on); }
    function lang() { return U.prefs.lang; }
    function names(col) { return S.all(col).map(function (p) { return p.name; }); }
    function productList() { return H.products().map(function (p) { return { id: p.id, name: p.name_en || '', bangla: p.name_bn || '', unit: p.unit }; }); }
    function modelName(m) { return /claude/.test(m) ? 'Claude' : /gemini/.test(m) ? 'Gemini' : /gpt/.test(m) ? 'GPT' : String(m || '').replace(/^.*\//, ''); }
    function byline(m) { return '<small class="ai-by">' + icon('spark') + T('ai_answer_by', { m: modelName(m) }) + '</small>'; }

    function askOnline(question) { return A.ai('ask', { question: question, facts: facts(), lang: lang() }); }
    function entryOnline(text) {
      return A.ai('entry', { text: text, products: productList(), customers: names('customers'), suppliers: names('suppliers') }).then(function (r) {
        var p = matchParty(r.party, r.type);
        return { type: r.type, partyId: p ? p.id : null, partyName: p ? p.name : r.party, items: r.items, paid: r.paid, discount: r.discount, method: r.method, date: r.date && r.date <= H.today() ? r.date : '', model: r.model };
      });
    }

    /** Button "write it nicely" in the message window (reminders). Sends the name, the due and its age only. */
    function smartMessage(box, party, getText, setText) {
      if (!box || !party || !party.id) return;
      var show = function () {
        if (!usable()) return;
        var row = I.reminderList(H.data(), H.today()).filter(function (x) { return x.customer.id === party.id; })[0];
        if (!row) return;
        box.innerHTML = '<button type="button" class="btn btn-ghost btn-sm" data-ai-write>' + icon('spark') + T('ai_write') + '</button>';
        box.querySelector('[data-ai-write]').addEventListener('click', function (e) {
          var b = e.currentTarget, tail = getText().split('\n').slice(1).join('\n'); // our own lines (wallet numbers, thanks) stay as they are
          b.disabled = true; b.classList.add('loading');
          A.ai('message', { name: party.name, amount: row.due, days: row.oldestDays, lang: lang(), tone: row.oldestDays > 60 ? 'firm' : 'warm' }).then(function (r) { setText(r.text + (tail ? '\n' + tail : '')); }, function (er) { U.toast(H.errorText(er), 'error'); })
            .then(function () { b.disabled = false; b.classList.remove('loading'); });
        });
      };
      if (ai && aiFor === who()) show(); else loadStatus(show);
    }

    /* ---------- photo of a supplier's bill ---------- */

    function shrink(file) {
      return new Promise(function (ok, bad) {
        var url = URL.createObjectURL(file), img = new Image();
        img.onload = function () {
          var k = Math.min(1, 1700 / Math.max(img.naturalWidth, img.naturalHeight)), c = document.createElement('canvas');
          c.width = Math.max(1, Math.round(img.naturalWidth * k)); c.height = Math.max(1, Math.round(img.naturalHeight * k));
          var g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
          URL.revokeObjectURL(url);
          ok(c.toDataURL('image/jpeg', 0.82)); // also drops the place and time hidden in phone photos
        };
        img.onerror = function () { URL.revokeObjectURL(url); bad(Object.assign(new Error('err_ai_photo'), { code: 'err_ai_photo' })); };
        img.src = url;
      });
    }

    function readBill(file, done) {
      shrink(file).then(function (data) { photo = data; return A.ai('bill', { image: data, products: productList(), suppliers: names('suppliers') }); })
        .then(function (b) { done(); if (!b.readable) { U.toast(t('bill_unreadable'), 'error'); return; } billModal(b); }, function (e) { done(); U.toast(H.errorText(e), 'error'); });
    }

    function billModal(b) {
      var sup = matchParty(b.supplier, 'purchase'), unsure = b.items.filter(function (x) { return !x.sure; }).length;
      U.modal({
        title: t('bill_title'), size: 'lg',
        body: (b.readers.length > 1 ? '<p class="notice' + (unsure ? '' : ' ok') + '">' + icon(unsure ? 'alert' : 'check') + '<span>' + T(unsure ? 'bill_two_diff' : 'bill_two_same', { a: modelName(b.readers[0]), b: modelName(b.readers[1]), n: U.loc(unsure) }) + '</span></p>' : '<p class="notice">' + icon('info') + '<span>' + T('bill_one', { a: modelName(b.readers[0]) }) + '</span></p>') +
          '<div class="bill-split"><a class="bill-photo" href="' + photo + '" target="_blank" rel="noopener"><img alt="' + T('bill_photo') + '" src="' + photo + '"></a><div>' +
          '<div class="sum-row"><span>' + T('supplier') + '</span><b>' + esc(sup ? sup.name : b.supplier || '—') + (sup || !b.supplier ? '' : ' <span class="badge b-amber">' + T('sup_new') + '</span>') + '</b></div><div class="sum-row"><span>' + T('date') + '</span><b>' + (b.date ? U.date(b.date) : '—') + '</b></div>' +
          '<div class="table-wrap"><table class="table mini"><thead><tr><th>' + T('product') + '</th><th class="r">' + T('qty') + '</th><th class="r">' + T('rate') + '</th><th></th></tr></thead><tbody>' + b.items.map(function (x) {
            return '<tr class="' + (x.sure ? '' : 'row-warn') + '"><td>' + esc(x.productId ? pn(x.productId) : x.name) + (x.productId ? '' : '<small class="cell-sub">' + T('bill_no_product') + '</small>') + (x.other ? '<small class="cell-sub">' + T('bill_other', { q: x.other.qty != null ? num(x.other.qty) : '—', r: x.other.rate != null ? money(x.other.rate) : '—' }) + '</small>' : '') + '</td><td class="r">' + (x.qty != null ? num(x.qty) : '—') + '</td><td class="r">' + (x.rate != null ? money(x.rate) : '—') + '</td><td>' + (x.sure ? icon('check') : '<span class="badge b-amber">' + T('bill_look') + '</span>') + '</td></tr>';
          }).join('') + '</tbody></table></div><div class="sum-row"><span>' + T('bill_lines_total') + '</span><b>' + money(b.linesTotal) + '</b></div>' + (b.total != null ? '<div class="sum-row"><span>' + T('bill_paper_total') + '</span><b class="' + (b.totalMatches ? 'amt pos' : 'amt neg') + '">' + money(b.total) + '</b></div>' : '') +
          '</div></div><p class="hint">' + T('ent_check_ai') + '</p>',
        footer: '<button type="button" class="btn btn-ghost" data-close>' + T('cancel') + '</button><button type="button" class="btn btn-primary" data-open>' + icon('purchase') + T('ent_open') + '</button>',
        onMount: function (el, close) {
          el.querySelector('[data-open]').addEventListener('click', function () {
            close();
            openEntry({ type: 'purchase', partyId: sup ? sup.id : null, partyName: sup ? sup.name : b.supplier, date: b.date && b.date <= H.today() ? b.date : '', items: b.items, paid: b.paid, method: 'cash' });
          });
        }
      });
    }
    function num(v) { return U.num(v); }

    /* =====================================================================
     * The page
     * ===================================================================== */

    var QUESTION = /[?？]|(^|\s)(how|what|who|which|when|show|tell|koto|ke|ki|kon|কত|কতো|কী|কি|কে|কার|কাদের|কোন|কবে|দেখাও|বলো|বলুন)(\s|$|\?)/i;
    var ASKS = ['ask_1', 'ask_2', 'ask_3', 'ask_4', 'ask_5', 'ask_6'];

    function handle(text, again) {
      var entry = I.parseEntry(text, H.data()), isQ = QUESTION.test(text), u = I.understand(text, H.data()), me = chat();
      var item = { q: text };
      me.push(item);
      if (me.length > 30) me.shift();
      if (!isQ && entry && (entry.complete || (entry.items.length && entry.items.some(function (x) { return x.qty; })))) { item.entry = entry; item.more = !entry.complete ? 'entry' : ''; }
      else if (u) { item.answer = answer(u); item.more = 'ask'; }
      else if (usable()) { goOnline(item, !isQ && /[\d০-৯]/.test(text) ? 'entry' : 'ask', again); return; }
      else item.unknown = true;
      again();
    }

    function goOnline(item, job, again) {
      item.busy = true; item.more = ''; item.unknown = false; again();
      (job === 'entry' ? entryOnline(item.q).then(function (e) { item.entry = e; item.source = 'ai'; item.model = e.model; }) : askOnline(item.q).then(function (r) { item.ai = r.answer; item.model = r.model; }))
        .catch(function (e) { item.error = H.errorText(e); }).then(function () { item.busy = false; again(); });
    }

    function bubble(x, i) {
      var h = '<div class="ai-q">' + esc(x.q) + '</div><div class="ai-a">';
      if (x.answer) h += '<p>' + esc(x.answer.text) + '</p>' + (x.answer.rows.length ? '<div class="ai-rows">' + x.answer.rows.map(function (r) { return '<div class="sum-row"><span>' + (r[2] ? '<a class="strong-link" href="' + r[2] + '">' + esc(r[0]) + '</a>' : esc(r[0])) + '</span><b>' + esc(r[1]) + '</b></div>'; }).join('') + '</div>' : '') + '<small class="ai-by">' + icon('check') + T('ans_local') + '</small>';
      if (x.entry) h += entryCard(x.entry, x.source) + (x.model ? byline(x.model) : '');
      if (x.ai) h += '<div class="ai-text">' + esc(x.ai).replace(/\n+/g, '<br>') + '</div>' + byline(x.model);
      if (x.unknown) h += '<p>' + T('ans_unknown') + '</p>';
      if (x.error) h += '<p class="amt neg">' + esc(x.error) + '</p>';
      if (x.busy) h += '<div class="ai-dots" role="status" aria-label="' + T('ai_thinking') + '"><i></i><i></i><i></i></div>';
      var b = (x.entry ? '<button type="button" class="btn btn-primary btn-sm" data-open="' + i + '">' + icon('edit') + T('ent_open') + '</button>' : '') + (x.answer && x.answer.href ? '<a class="btn btn-ghost btn-sm" href="' + x.answer.href + '">' + icon('eye') + T('ans_details') + '</a>' : '') +
        (x.more && usable() && !x.busy ? '<button type="button" class="btn btn-ghost btn-sm" data-more="' + i + '">' + icon('spark') + T(x.more === 'entry' ? 'ai_read' : 'ai_more') + '</button>' : '');
      return h + (b ? '<div class="btn-row">' + b + '</div>' : '') + '</div>';
    }

    function adviceHtml(a) { return '<p>' + esc(a.summary) + '</p><ol class="ai-advice">' + a.actions.map(function (x) { return '<li><b>' + esc(x.title) + '</b><span>' + esc(x.why) + '</span></li>'; }).join('') + '</ol>' + byline(a.model); }

    function AssistantView() {
      var el = null, advice = null;
      function thread() {
        var b = el && el.querySelector('[data-thread]');
        if (!b) return;
        var list = chat();
        b.innerHTML = list.length ? list.map(bubble).join('') : '<div class="ai-hello">' + icon('spark', 'xl') + '<h2>' + T('ai_hello') + '</h2><p>' + T('ai_hello_text') + '</p></div>';
        b.scrollTop = b.scrollHeight;
      }
      function tools() {
        var b = el && el.querySelector('[data-tools]');
        if (!b) return;
        b.innerHTML = '<section class="card"><div class="card-head"><h2>' + icon('camera') + T('bill_title') + '</h2></div><p class="muted">' + T('bill_desc') + '</p>' + (usable() ? '<label class="btn btn-dark file-btn" data-billbtn>' + icon('camera') + T('bill_choose') + '<input type="file" accept="image/*" data-bill hidden></label>' : '') + '</section>' +
          '<section class="card"><div class="card-head"><h2>' + icon('trend') + T('adv_title') + '</h2></div><div data-advice>' + (advice ? adviceHtml(advice) : '<p class="muted">' + T('adv_desc') + '</p>') + '</div>' + (usable() ? '<button type="button" class="btn btn-ghost" data-adv>' + icon('spark') + T(advice ? 'adv_again' : 'adv_btn') + '</button>' : '') + '</section>' + aiCard();
      }
      return {
        nav: 'assistant', live: false, title: function () { return t('nav_assistant'); },
        html: function () {
          return H.pageHead(t('ai_title'), T('ai_sub')) + '<div class="ai-page"><section class="card ai-chat"><div class="ai-thread" data-thread aria-live="polite"></div><div class="chips">' + ASKS.map(function (k) { return '<button type="button" class="chip" data-ask="' + k + '">' + T(k) + '</button>'; }).join('') + '</div>' +
            '<form class="ai-form" data-aiform autocomplete="off"><input class="input input-lg" name="q" maxlength="500" placeholder="' + T('ai_ph') + '" aria-label="' + T('ai_ph') + '">' + (speech() ? '<button type="button" class="icon-btn" data-mic title="' + T('ai_mic') + '" aria-label="' + T('ai_mic') + '">' + icon('mic') + '</button>' : '') + '<button type="submit" class="btn btn-primary" aria-label="' + T('ai_send') + '">' + icon('send') + '</button></form><p class="hint">' + T(speech() ? 'ai_mic_note' : 'ai_type_note') + '</p></section><aside data-tools></aside></div>';
        },
        mount: function (node) {
          el = node;
          var f = el.querySelector('[data-aiform]');
          thread(); tools();
          loadStatus(function () { if (document.body.contains(f)) { tools(); thread(); } });
          f.addEventListener('submit', function (e) { e.preventDefault(); var q = f.q.value.trim(); if (!q) return; f.q.value = ''; handle(q, thread); });
          el.addEventListener('click', function (e) {
            var b = e.target.closest('[data-ask],[data-open],[data-more],[data-mic],[data-adv]');
            if (!b) return;
            var x = b.dataset;
            if (x.ask) handle(t(x.ask), thread);
            else if (x.open) openEntry(chat()[+x.open].entry);
            else if (x.more) { var it = chat()[+x.more]; goOnline(it, it.more, thread); }
            else if ('mic' in x) listen(b, f.q, function () { f.requestSubmit ? f.requestSubmit() : handle(f.q.value.trim(), thread); });
            else { b.disabled = true; b.classList.add('loading'); A.ai('advice', { facts: facts(), lang: lang() }).then(function (r) { advice = r; }, function (er) { U.toast(H.errorText(er), 'error'); }).then(function () { if (document.body.contains(f)) tools(); }); }
          });
          el.addEventListener('change', function (e) {
            if (!e.target.matches('[data-bill]') || !e.target.files[0]) return;
            var b = el.querySelector('[data-billbtn]'), file = e.target.files[0];
            b.classList.add('loading'); e.target.disabled = true;
            readBill(file, function () { if (document.body.contains(b)) tools(); });
          });
          bindAiCard(el, function () { tools(); thread(); });
          if (!(root.matchMedia && matchMedia('(pointer: coarse)').matches)) f.q.focus();
        }
      };
    }

    /* ---------- voice typing (done by the browser, not by our AI helpers) ---------- */

    function speech() { return root.SpeechRecognition || root.webkitSpeechRecognition || null; }
    function listen(btn, input, done) {
      var R = speech(), r = new R(), heard = '';
      r.lang = lang() === 'bn' ? 'bn-BD' : 'en-US'; r.interimResults = true; r.maxAlternatives = 1;
      btn.classList.add('listening');
      r.onresult = function (e) { heard = Array.prototype.map.call(e.results, function (x) { return x[0].transcript; }).join(' ').trim(); input.value = heard; };
      r.onerror = function (e) { if (e.error !== 'no-speech' && e.error !== 'aborted') U.toast(t(e.error === 'not-allowed' ? 'mic_denied' : 'mic_failed'), 'error'); };
      r.onend = function () { btn.classList.remove('listening'); if (heard && document.body.contains(input)) done(); };
      try { r.start(); } catch (e) { btn.classList.remove('listening'); }
    }

    /* ---------- on / off, and who does what ---------- */

    var JOBS = [['ask', 'ai_job_ask'], ['entry', 'ai_job_entry'], ['billA', 'ai_job_bill_a'], ['billB', 'ai_job_bill_b'], ['advice', 'ai_job_advice'], ['message', 'ai_job_message']];

    function aiCard() {
      var s = aiFor === who() ? ai : null, own = (A.session() || {}).user, owner = own && own.role === 'owner', h = '';
      if (!s) h = '<p class="muted">' + T('loading') + '</p>';
      else if (!s.cloud) h = '<p class="muted">' + T('ai_need_cloud') + '</p>';
      else if (s.offline) h = '<p class="muted">' + esc(H.errorText(s.error)) + '</p>';
      else if (!s.ready) h = '<p class="notice">' + icon('info') + '<span>' + T('ai_not_ready') + '</span></p>';
      else {
        h = '<div class="sum-row"><span>' + T('status') + '</span><b>' + (s.on ? '<span class="badge b-green">' + icon('check') + T('ai_on') + '</span>' : '<span class="badge b-slate">' + T('ai_off') + '</span>') + '</b></div>' +
          (s.on ? '<div class="sum-row"><span>' + T('ai_used') + '</span><b>' + T('ai_used_n', { n: U.loc(s.used), m: U.loc(s.limit) }) + '</b></div>' : '') +
          (owner ? '<button type="button" class="btn ' + (s.on ? 'btn-ghost' : 'btn-primary') + ' btn-sm" data-ai-switch="' + (s.on ? '0' : '1') + '">' + icon(s.on ? 'x' : 'spark') + T(s.on ? 'ai_turn_off' : 'ai_turn_on') + '</button>' : s.on ? '' : '<p class="hint">' + T('ai_ask_owner') + '</p>') +
          '<details class="ai-models"><summary>' + T('ai_who_does') + '</summary><table class="table mini"><tbody>' + JOBS.map(function (j) { return '<tr><td>' + T(j[1]) + '</td><td>' + (s.models[j[0]] || []).map(modelName).filter(function (m, i, a) { return a.indexOf(m) === i; }).map(esc).join(' → ') + '</td></tr>'; }).join('') + '</tbody></table><p class="hint">' + T('ai_who_note') + '</p></details>';
      }
      return '<section class="card ai-card" data-aicard><div class="card-head"><h2>' + icon('spark') + T('ai_card') + '</h2></div><p class="muted">' + T('ai_card_desc') + '</p>' + h + '</section>';
    }

    function bindAiCard(el, after) {
      el.addEventListener('click', function (e) {
        var b = e.target.closest('[data-ai-switch]');
        if (!b) return;
        var on = b.dataset.aiSwitch === '1';
        (on ? U.confirmBox(t('ai_privacy'), { title: t('ai_privacy_title'), okText: t('ai_privacy_ok') }) : Promise.resolve(true)).then(function (ok) {
          if (!ok) return;
          b.disabled = true;
          A.ai('switch', { on: on }).then(function (s) { s.cloud = true; ai = s; aiFor = who(); U.toast(t(on ? 'ai_is_on' : 'ai_is_off')); after(); }, function (er) { b.disabled = false; U.toast(H.errorText(er), 'error'); });
        });
      });
    }
    /** The same card for the Settings page: fills itself in once the state is known. */
    function settingsCard() { return '<div data-aislot>' + aiCard() + '</div>'; }
    function bindSettingsCard(el) {
      var draw = function () { var s = el.querySelector('[data-aislot]'); if (s) s.innerHTML = aiCard(); };
      bindAiCard(el, draw); loadStatus(draw);
    }

    return { AssistantView: AssistantView, smartMessage: smartMessage, settingsCard: settingsCard, bindSettingsCard: bindSettingsCard, answer: answer };
  };
})(typeof self !== 'undefined' ? self : this);
