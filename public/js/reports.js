/*!
 * Our Trade Link — Reports: profit and sales, what to buy, daily cash closing, entry check, Excel export
 * Screens only. The numbers come from insights.js, the Excel file from xlsx.js. app.js passes its helpers in as H.
 */
(function (root) {
  'use strict';
  root.OTLViews = root.OTLViews || {};
  root.OTLViews.reports = function (H) {
    var C = H.C, S = H.S, U = H.U, I = root.OTLInsights, X = root.OTLXlsx;
    var t = H.t, T = H.T, esc = H.esc, icon = H.icon, money = H.money, num = H.num;

    var RANGES = ['today', 'yesterday', '7', '30', 'month', 'lastmonth', 'year', 'all'];

    function pctText(x) { return U.loc(Math.abs(Math.round(x * 10) / 10)) + '%'; }
    function pnameOf(id) { return H.pname(S.getRaw('products', id)); }
    function partyName(col, id) { var p = S.getRaw(col, id); return p ? p.name : '—'; }
    function unitOf(id) { var p = S.getRaw('products', id); return p ? p.unit : 'bag'; }

    function tabs(active) {
      return '<nav class="tabs" aria-label="' + T('nav_reports') + '">' + [['', 'trend', 'rep_tab_profit'], ['restock', 'purchase', 'rep_tab_restock'], ['closing', 'wallet', 'rep_tab_closing'], ['check', 'shield', 'rep_tab_check']].map(function (x) {
        return '<a href="#/reports' + (x[0] ? '/' + x[0] : '') + '"' + (active === x[0] ? ' class="active" aria-current="page"' : '') + '>' + icon(x[1]) + '<span>' + T(x[2]) + '</span></a>';
      }).join('') + '</nav>';
    }

    /* ---------- chart: sales and profit side by side ---------- */

    function shortDate(iso, step) {
      var M = root.OTLI18n.months[U.prefs.lang], m = M[Number(iso.slice(5, 7)) - 1].slice(0, U.prefs.lang === 'bn' ? 6 : 3);
      if (step === 'month') return [m, U.loc(iso.slice(2, 4))];
      return [U.loc(Number(iso.slice(8))), m];
    }

    function profitChart(series) {
      var pts = series.points, W = 760, H0 = 280, pl = 66, pr = 10, pt = 18, pb = 44;
      var max = 0, min = 0;
      pts.forEach(function (p) { max = Math.max(max, p.sales, p.profit); min = Math.min(min, p.profit); });
      var ticks = H.niceTicks(max), step = ticks[1], low = 0;
      while (low > min) { low = C.round2(low - step); ticks.unshift(low); }
      var top = ticks[ticks.length - 1] || 1, span = top - low;
      var pw = W - pl - pr, ph = H0 - pt - pb, slot = pw / pts.length;
      var bw = Math.max(1.5, Math.min(20, slot * 0.36)), gap = Math.min(2, slot * 0.08);
      var Y = function (v) { return pt + (top - v) / span * ph; };
      var g = '', bars = '', labels = '', hits = '', zero = Y(0), every = Math.ceil(pts.length / 12);
      ticks.forEach(function (v) {
        g += '<line class="grid" x1="' + pl + '" x2="' + (W - pr) + '" y1="' + Y(v) + '" y2="' + Y(v) + '"/><text class="axis" x="' + (pl - 10) + '" y="' + (Y(v) + 4) + '" text-anchor="end">' + esc(U.compactMoney(v)) + '</text>';
      });
      pts.forEach(function (p, i) {
        var mid = pl + i * slot + slot / 2, x1 = mid - bw - gap / 2, x2 = mid + gap / 2;
        bars += '<path class="bar" data-i="' + i + '" d="' + H.barPath(x1, Y(p.sales), bw, zero - Y(p.sales), 4) + '"/>';
        bars += p.profit >= 0 ? '<path class="bar bar-profit" data-i="' + i + '" d="' + H.barPath(x2, Y(p.profit), bw, zero - Y(p.profit), 4) + '"/>'
          : '<rect class="bar bar-profit" data-i="' + i + '" x="' + x2 + '" y="' + zero + '" width="' + bw + '" height="' + (Y(p.profit) - zero) + '" rx="2"/>';
        if (i % every === 0) {
          var l = shortDate(p.from, series.step);
          labels += '<text class="axis" x="' + mid + '" y="' + (H0 - pb + 18) + '" text-anchor="middle">' + esc(l[0]) + '</text><text class="axis sub" x="' + mid + '" y="' + (H0 - pb + 33) + '" text-anchor="middle">' + esc(l[1]) + '</text>';
        }
        hits += '<rect class="hit" data-i="' + i + '" x="' + (pl + i * slot) + '" y="' + pt + '" width="' + slot + '" height="' + ph + '"/>';
      });
      return '<div class="chart-legend"><span><i class="lg-sales"></i>' + T('sum_sales') + '</span><span><i class="lg-profit"></i>' + T('rep_profit') + '</span></div>' +
        '<div class="chart-wrap"><svg class="chart" viewBox="0 0 ' + W + ' ' + H0 + '" role="img" aria-label="' + T('rep_chart') + '">' + g +
        '<line class="baseline" x1="' + pl + '" x2="' + (W - pr) + '" y1="' + zero + '" y2="' + zero + '"/>' + bars + labels + hits + '</svg><div class="chart-tip" hidden></div></div>';
    }

    function bindProfitChart(el, series) {
      var wrap = el.querySelector('.chart-wrap');
      if (!wrap) return;
      var tip = wrap.querySelector('.chart-tip');
      wrap.addEventListener('mousemove', function (e) {
        var r = e.target.closest('.hit');
        if (!r) { tip.hidden = true; return; }
        var p = series.points[+r.dataset.i];
        tip.innerHTML = '<span>' + U.date(p.from) + (p.to !== p.from ? ' – ' + U.date(p.to) : '') + '</span><b>' + T('sum_sales') + ' ' + money(p.sales) + '</b><b>' + T('rep_profit') + ' ' + money(p.profit) + '</b>';
        tip.hidden = false;
        var wb = wrap.getBoundingClientRect(), rb = r.getBoundingClientRect(), half = tip.offsetWidth / 2;
        tip.style.left = Math.max(half, Math.min(wb.width - half, rb.left - wb.left + rb.width / 2)) + 'px';
        tip.style.top = Math.max(0, e.clientY - wb.top - 88) + 'px';
        wrap.querySelectorAll('.bar').forEach(function (b) { b.classList.toggle('dim', b.dataset.i !== r.dataset.i); });
      });
      wrap.addEventListener('mouseleave', function () { tip.hidden = true; wrap.querySelectorAll('.bar').forEach(function (b) { b.classList.remove('dim'); }); });
    }

    /* ---------- profit and sales ---------- */

    function ProfitView(q) {
      var state = { range: (q && q.get('range')) || 'month', from: '', to: '' };
      if (RANGES.indexOf(state.range) < 0) state.range = 'month';
      var el = null, series = null;
      function dates() {
        if (state.range !== 'custom') { var r = I.rangeDates(state.range, H.today()); if (state.range === 'all') r = I.dataSpan(H.data(), H.today()); state.from = r[0]; state.to = r[1]; }
        return [state.from, state.to];
      }

      function html() {
        dates();
        return H.pageHead(t('rep_title'), T('rep_sub'),
          '<button type="button" class="btn btn-ghost" data-rep-print>' + icon('print') + T('print') + '</button>' +
          '<button type="button" class="btn btn-primary" data-excel>' + icon('download') + T('export_excel') + '</button>') + tabs('') +
          '<div class="toolbar card wrap"><div class="seg-mini" data-ranges>' + RANGES.map(function (x) {
            return '<button type="button" data-range="' + x + '" class="' + (state.range === x ? 'active' : '') + '">' + T('range_' + x) + '</button>';
          }).join('') + '</div>' +
          '<label class="date-range"><span>' + T('from') + '</span><input class="input" type="date" data-from value="' + esc(state.from) + '"></label>' +
          '<label class="date-range"><span>' + T('to') + '</span><input class="input" type="date" data-to value="' + esc(state.to) + '"></label></div><div data-rep-body></div>';
      }

      function change(now, before) {
        if (!before) return '';
        var p = (now - before) / Math.abs(before) * 100;
        return '<span class="delta ' + (p >= 0 ? 'up' : 'down') + '">' + (p >= 0 ? '▲ ' : '▼ ') + pctText(p) + '</span> ' + T('rep_vs_before');
      }

      function refresh() {
        if (!el) return;
        var d = H.data(), r = dates(), from = r[0], to = r[1];
        var rep = I.profitReport(d, from, to), days = C.daysBetween(from, to) + 1;
        var before = state.range === 'all' ? null : I.profitReport(d, C.addDays(from, -days), C.addDays(from, -1));
        series = I.profitSeries(d, from, to);
        var link = function (type) { return '#/transactions?type=' + type; };
        var h = '<div class="kpi-grid kpi-4">' +
          H.kpi({ id: 'rep-sales', label: t('sum_sales'), value: money(rep.billed), sub: (before && change(rep.billed, before.billed)) || T('kpi_invoices', { n: U.loc(rep.count) }), icon: 'sale', href: link('sale'), tone: 'red' }) +
          H.kpi({ id: 'rep-profit', label: t('rep_profit'), value: money(rep.profit), sub: T('rep_margin', { p: U.loc(rep.margin) }) + (before && before.profit ? ' · ' + change(rep.profit, before.profit) : ''), icon: 'trend', href: '#/reports' }) +
          H.kpi({ id: 'rep-received', label: t('kpi_received'), value: money(rep.received), sub: T('rep_average', { x: money(rep.average) }), icon: 'arrowIn', href: link('receipt') }) +
          H.kpi({ id: 'rep-purchase', label: t('sum_purchase'), value: money(rep.purchases), sub: T('kpi_purchases', { n: U.loc(rep.purchaseCount) }), icon: 'purchase', href: link('purchase') }) + '</div>';
        if (rep.noCost.length) h += '<div class="notice">' + icon('info') + '<span>' + T('rep_no_cost', { p: rep.noCost.map(pnameOf).join(', ') }) + ' <a href="#/products">' + T('nav_products') + '</a></span></div>';
        h += '<section class="card"><div class="card-head"><h2>' + icon('trend') + T('rep_chart') + '</h2><span class="muted">' + U.date(from) + ' – ' + U.date(to) + '</span></div>' +
          (rep.count ? profitChart(series) : '<div class="empty-inline tall">' + icon('trend') + '<span>' + T('rep_no_sales') + '</span></div>') +
          '<p class="hint">' + T('rep_profit_note') + '</p></section>';

        h += '<div class="grid dash-split"><section class="card table-card"><div class="card-head pad"><h2>' + icon('tag') + T('rep_by_product') + '</h2></div><div class="table-wrap"><table class="table responsive"><thead><tr><th>' + T('product') + '</th><th class="r">' + T('sold') + '</th><th class="r">' + T('sum_sales') + '</th><th class="r">' + T('rep_cost') + '</th><th class="r">' + T('rep_profit') + '</th></tr></thead><tbody>' +
          (rep.byProduct.length ? rep.byProduct.map(function (x) {
            return '<tr><td data-label="' + T('product') + '"><b>' + esc(pnameOf(x.productId)) + '</b></td><td class="r" data-label="' + T('sold') + '">' + esc(U.qty(x.qty, unitOf(x.productId))) + '</td><td class="r" data-label="' + T('sum_sales') + '">' + money(x.sales) + '</td><td class="r" data-label="' + T('rep_cost') + '">' + (x.unknown ? '—' : money(x.cost)) + '</td>' +
              '<td class="r strong" data-label="' + T('rep_profit') + '">' + (x.unknown ? '—' : '<span class="amt ' + (x.profit < 0 ? 'neg' : 'pos') + '">' + money(x.profit) + '</span><small class="cell-sub">' + U.loc(x.margin) + '%</small>') + '</td></tr>';
          }).join('') : H.emptyRow(5, t('rep_no_sales'))) + '</tbody></table></div></section>' +
          '<section class="card table-card"><div class="card-head pad"><h2>' + icon('users') + T('rep_by_customer') + '</h2></div><div class="table-wrap"><table class="table responsive"><thead><tr><th>' + T('customer') + '</th><th class="r">' + T('sum_sales') + '</th><th class="r">' + T('rep_profit') + '</th></tr></thead><tbody>' +
          (rep.byCustomer.length ? rep.byCustomer.slice(0, 10).map(function (x) {
            return '<tr><td data-label="' + T('customer') + '"><a class="strong-link" href="#/customer/' + esc(x.customerId) + '">' + esc(partyName('customers', x.customerId)) + '</a><small class="cell-sub">' + H.tn('bills_n', x.bills) + '</small></td><td class="r" data-label="' + T('sum_sales') + '">' + money(x.billed) + '</td><td class="r strong" data-label="' + T('rep_profit') + '"><span class="amt ' + (x.profit < 0 ? 'neg' : 'pos') + '">' + money(x.profit) + '</span></td></tr>';
          }).join('') : H.emptyRow(3, t('rep_no_sales'))) + '</tbody></table></div></section></div>';

        var ways = I.moneyByMethod(d, from, to).filter(function (x) { return x.in || x.out; }), most = 1;
        ways.forEach(function (x) { most = Math.max(most, x.in, x.out); });
        h += '<section class="card"><div class="card-head"><h2>' + icon('wallet') + T('rep_by_method') + '</h2></div>' + (ways.length ? '<div class="method-grid">' + ways.map(function (x) {
          return '<div class="method-card m-' + esc(x.method) + '"><b>' + H.methodBadge(x.method) + '</b><div class="mc-row"><span>' + T('sum_received') + '</span><b class="pos">' + money(x.in) + '</b></div><i class="mc-bar"><i style="width:' + Math.round(x.in / most * 100) + '%"></i></i>' +
            '<div class="mc-row"><span>' + T('sum_paid') + '</span><b class="neg">' + money(x.out) + '</b></div><div class="mc-row strong"><span>' + T('balance') + '</span><b>' + money(x.net) + '</b></div></div>';
        }).join('') + '</div>' : '<div class="empty-inline">' + icon('wallet') + '<span>' + T('empty_tx') + '</span></div>') + '</section>';
        el.querySelector('[data-rep-body]').innerHTML = h;
        bindProfitChart(el, series);
      }

      function mount(node) {
        el = node;
        refresh();
        el.querySelector('[data-ranges]').addEventListener('click', function (e) {
          var b = e.target.closest('[data-range]');
          if (!b) return;
          state.range = b.dataset.range;
          dates();
          el.querySelector('[data-from]').value = state.from; el.querySelector('[data-to]').value = state.to;
          el.querySelectorAll('[data-range]').forEach(function (x) { x.classList.toggle('active', x === b); });
          refresh();
        });
        ['from', 'to'].forEach(function (k) {
          el.querySelector('[data-' + k + ']').addEventListener('change', function (e) {
            if (!e.target.value) return;
            state[k] = e.target.value; state.range = 'custom';
            if (state.from > state.to) { if (k === 'from') state.to = state.from; else state.from = state.to; el.querySelector('[data-from]').value = state.from; el.querySelector('[data-to]').value = state.to; }
            el.querySelectorAll('[data-range]').forEach(function (x) { x.classList.remove('active'); });
            refresh();
          });
        });
        el.querySelector('[data-excel]').addEventListener('click', function () { excelExport(state.from, state.to); });
        el.querySelector('[data-rep-print]').addEventListener('click', function () { U.printHtml(profitDoc(state.from, state.to)); });
      }
      return { nav: 'reports', title: function () { return t('rep_title'); }, html: html, mount: mount, refresh: refresh };
    }

    function profitDoc(from, to) {
      var d = H.data(), rep = I.profitReport(d, from, to);
      var line = function (k, v, cls) { return '<tr' + (cls ? ' class="' + cls + '"' : '') + '><td>' + T(k) + '</td><td>' + money(v) + '</td></tr>'; };
      return '<div class="invoice">' + H.printHeader('rep_doc_title', '<table class="inv-meta-t"><tr><td>' + T('from') + '</td><td>' + U.date(from) + '</td></tr><tr><td>' + T('to') + '</td><td>' + U.date(to) + '</td></tr></table>') +
        '<table class="inv-items"><thead><tr><th>' + T('product') + '</th><th class="r">' + T('sold') + '</th><th class="r">' + T('sum_sales') + '</th><th class="r">' + T('rep_cost') + '</th><th class="r">' + T('rep_profit') + '</th></tr></thead><tbody>' +
        rep.byProduct.map(function (x) { return '<tr><td>' + esc(pnameOf(x.productId)) + '</td><td class="r">' + esc(U.qty(x.qty, unitOf(x.productId))) + '</td><td class="r">' + money(x.sales) + '</td><td class="r">' + (x.unknown ? '—' : money(x.cost)) + '</td><td class="r">' + (x.unknown ? '—' : money(x.profit)) + '</td></tr>'; }).join('') + '</tbody></table>' +
        '<div class="inv-bottom"><div class="inv-notes"><p>' + T('kpi_invoices', { n: U.loc(rep.count) }) + '</p><p>' + T('rep_profit_note') + '</p></div><table class="inv-totals">' +
        line('sum_sales', rep.billed) + line('kpi_received', rep.received) + line('sum_purchase', rep.purchases) + line('rep_cost', rep.cost) + line('rep_profit', rep.profit, 'grand') + '</table></div>' +
        '<div class="inv-foot">' + esc(H.shopName()) + ' · ' + T('printed_on', { d: U.date(H.today()) }) + '</div></div>';
    }

    /* ---------- what to buy ---------- */

    function RestockView() {
      var el = null;
      function body() {
        var plan = I.restockPlan(H.data(), H.today()), buy = plan.filter(function (x) { return x.need; });
        var total = buy.reduce(function (a, x) { return a + C.toUnits(x.cost); }, 0) / 100;
        var tone = { out: 'b-red', now: 'b-red', soon: 'b-amber', ok: 'b-green', idle: 'b-slate' };
        el.querySelector('[data-buy-all]').hidden = !buy.length;
        return '<div class="notice ' + (buy.length ? '' : 'ok') + '">' + icon(buy.length ? 'alert' : 'check') + '<span>' + (buy.length ? T('restock_need', { n: U.loc(buy.length), x: money(total) }) : T('restock_none')) + '</span></div>' +
          '<div class="card table-card"><div class="table-wrap"><table class="table responsive"><thead><tr><th>' + T('product') + '</th><th class="r">' + T('current_stock') + '</th><th class="r">' + T('restock_per_day') + '</th><th>' + T('restock_lasts') + '</th><th class="r">' + T('restock_buy') + '</th><th class="r">' + T('restock_cost') + '</th><th class="r">' + T('actions') + '</th></tr></thead><tbody>' +
          plan.map(function (x) {
            var sup = x.supplierId ? partyName('suppliers', x.supplierId) : '';
            return '<tr><td data-label="' + T('product') + '"><div><b>' + esc(pnameOf(x.productId)) + '</b>' + (sup ? '<small class="cell-sub">' + esc(sup) + '</small>' : '') + '</div></td>' +
              '<td class="r" data-label="' + T('current_stock') + '"><span class="' + (x.isOut ? 'amt neg' : x.isLow ? 'amt warn' : '') + '">' + esc(U.qty(x.current, x.unit)) + '</span></td>' +
              '<td class="r" data-label="' + T('restock_per_day') + '">' + (x.perDay ? esc(U.qty(x.perDay, x.unit)) : '—') + '</td>' +
              '<td data-label="' + T('restock_lasts') + '"><div><span class="badge ' + tone[x.urgency] + '">' + T('urg_' + x.urgency) + '</span>' + (x.isOut ? '' : x.daysLeft != null ? '<small class="cell-sub">' + (x.runsOut ? T('restock_until', { n: U.loc(x.daysLeft), d: U.date(x.runsOut) }) : T('restock_long')) + '</small>' : '') + '</div></td>' +
              '<td class="r strong" data-label="' + T('restock_buy') + '">' + (x.qty ? esc(U.qty(x.qty, x.unit)) : x.need ? T('restock_any') : '—') + '</td><td class="r" data-label="' + T('restock_cost') + '">' + (x.qty ? money(x.cost) : '—') + '</td>' +
              '<td class="r">' + (x.need ? '<button type="button" class="btn btn-soft btn-sm" data-buy="' + esc(x.productId) + '">' + icon('purchase') + T('restock_order') + '</button>' : '') + '</td></tr>';
          }).join('') + '</tbody></table></div></div><p class="hint">' + T('restock_note') + '</p>';
      }
      return {
        nav: 'reports', title: function () { return t('rep_tab_restock'); },
        html: function () {
          return H.pageHead(t('rep_tab_restock'), T('restock_sub'), '<button type="button" class="btn btn-primary" data-buy-all>' + icon('purchase') + T('restock_order_all') + '</button>') + tabs('restock') + '<div data-body></div>';
        },
        mount: function (node) {
          el = node;
          this.refresh();
          el.addEventListener('click', function (e) {
            var one = e.target.closest('[data-buy]'), all = e.target.closest('[data-buy-all]');
            if (!one && !all) return;
            var plan = I.restockPlan(H.data(), H.today()).filter(function (x) { return x.need && (all || x.productId === one.dataset.buy); });
            if (!plan.length) { U.toast(t('restock_none'), 'info'); return; }
            var sup = plan.map(function (x) { return x.supplierId; }).filter(Boolean);
            H.prefill('purchase', { partyId: sup.length && sup.every(function (x) { return x === sup[0]; }) ? sup[0] : null, items: plan.map(function (x) { return { productId: x.productId, qty: x.qty ? String(x.qty) : '', rate: x.rate ? String(x.rate) : '' }; }) });
          });
        },
        refresh: function () { if (el) el.querySelector('[data-body]').innerHTML = body(); }
      };
    }

    /* ---------- daily cash closing ---------- */

    function ClosingView(q) {
      var st = { day: (q && /^\d{4}-\d{2}-\d{2}$/.test(q.get('d') || '') && q.get('d')) || H.today() }, el = null;
      function saved() { return S.get('settings', I.closingId(st.day)); }
      function load() {
        var r = saved();
        st.opening = r ? String(r.opening) : ''; st.expenses = r && r.expenses ? String(r.expenses) : ''; st.expenseNote = r ? r.expenseNote || '' : ''; st.counted = r ? String(r.counted) : ''; st.note = r ? r.note || '' : '';
      }
      load();
      function form() { var v = function (x) { return String(x).trim() === '' ? '' : H.numOrNaN(x); }; return { opening: v(st.opening), expenses: v(st.expenses) || 0, counted: v(st.counted) }; }
      function calc() { var f = form(), ok = function (x) { return x === '' || isFinite(x); }; return I.cashClosing(H.data(), st.day, { opening: ok(f.opening) ? f.opening : '', expenses: isFinite(f.expenses) ? f.expenses : 0, counted: ok(f.counted) ? f.counted : '' }); }

      function side() {
        var c = calc(), r = saved();
        var row = function (k, v, cls) { return '<div class="sum-row ' + (cls || '') + '"><span>' + T(k) + '</span><b>' + v + '</b></div>'; };
        var diff = c.difference, h = row('close_opening', money(c.opening)) + row('close_cash_in', '+ ' + money(c.cashIn)) + row('close_cash_out', '− ' + money(c.cashOut)) + row('close_expenses', '− ' + money(c.expenses)) +
          '<div class="sum-total"><span>' + T('close_expected') + '</span><b data-closing="expected">' + money(c.expected) + '</b></div>';
        if (diff != null) h += '<div class="sum-due' + (diff ? ' has-due' : ' is-ok') + '"><span>' + T(diff === 0 ? 'close_match' : diff > 0 ? 'close_extra' : 'close_short') + '</span><b data-closing="difference">' + money(Math.abs(diff)) + '</b></div>';
        h += '<div class="party-due-box">' + row('sum_sales', money(c.sales) + ' <small>(' + U.loc(c.bills) + ')</small>') + row('rep_profit', money(c.profit)) + row('close_new_due', money(c.newDue)) +
          c.wallets.map(function (w) { return '<div class="sum-row"><span>' + H.methodBadge(w.method) + '</span><b>' + money(w.net) + '</b></div>'; }).join('') + '</div>';
        if (r && C.toUnits(r.expected) !== C.toUnits(I.cashClosing(H.data(), st.day, r).expected)) h += '<p class="notice">' + icon('alert') + '<span>' + T('close_changed') + '</span></p>';
        return h;
      }

      function history() {
        var list = S.all('settings').filter(function (r) { return /^closing-/.test(r.id); }).sort(function (a, b) { return a.date < b.date ? 1 : -1; }).slice(0, 60);
        return list.length ? list.map(function (r) {
          var diff = C.round2(r.counted - r.expected);
          return '<tr><td data-label="' + T('date') + '"><a class="strong-link" href="#/reports/closing?d=' + r.date + '">' + U.date(r.date) + '</a></td><td class="r" data-label="' + T('close_expected') + '">' + money(r.expected) + '</td><td class="r" data-label="' + T('close_counted') + '">' + money(r.counted) + '</td>' +
            '<td class="r strong" data-label="' + T('close_difference') + '"><span class="amt ' + (diff < 0 ? 'neg' : diff > 0 ? 'warn' : 'pos') + '">' + (diff ? (diff > 0 ? '+' : '−') + money(Math.abs(diff)) : T('ok')) + '</span></td></tr>';
        }).join('') : H.emptyRow(4, t('close_none'));
      }

      function html() {
        var r = saved(), c = calc(), F = H.field;
        return H.pageHead(t('rep_tab_closing'), T('close_sub'), '<button type="button" class="btn btn-ghost" data-close-print>' + icon('print') + T('print') + '</button>') + tabs('closing') +
          '<form class="inv-form" data-closing-form novalidate autocomplete="off"><div class="inv-main"><section class="card"><div class="card-head"><h2>' + icon('wallet') + T('close_count_title') + '</h2>' + (r ? '<span class="badge b-green">' + icon('check') + T('close_done') + '</span>' : '') + '</div><div class="grid g-2">' +
          F('date', H.dateInput('date', st.day), true) +
          F('close_opening', '<input class="input" name="opening" inputmode="decimal" value="' + esc(st.opening) + '" placeholder="' + esc(String(c.opening)) + '">', false, '', c.openingFrom ? T('close_opening_from', { d: U.date(c.openingFrom) }) : T('close_opening_hint')) +
          F('close_expenses', '<input class="input" name="expenses" inputmode="decimal" value="' + esc(st.expenses) + '" placeholder="' + U.loc(0) + '">', false, '', T('close_expenses_hint')) +
          F('close_expense_note', '<input class="input" name="expenseNote" value="' + esc(st.expenseNote) + '">') +
          F('close_counted', '<input class="input input-lg" name="counted" inputmode="decimal" value="' + esc(st.counted) + '" placeholder="' + U.loc(0) + '">', true, 'span-2') +
          F('note', '<input class="input" name="note" value="' + esc(st.note) + '">', false, 'span-2') + '</div></section>' +
          '<section class="card table-card"><div class="card-head pad"><h2>' + icon('list') + T('close_history') + '</h2></div><div class="table-wrap"><table class="table responsive"><thead><tr><th>' + T('date') + '</th><th class="r">' + T('close_expected') + '</th><th class="r">' + T('close_counted') + '</th><th class="r">' + T('close_difference') + '</th></tr></thead><tbody data-history>' + history() + '</tbody></table></div></section></div>' +
          '<aside class="inv-side"><section class="card summary-card"><h2>' + icon('receipt') + T('close_summary') + '</h2><div data-side>' + side() + '</div><div class="form-errors" data-errors hidden></div><div class="form-actions"><button type="submit" class="btn btn-primary btn-lg btn-block">' + icon('check') + T(r ? 'update' : 'close_save') + '</button></div></section></aside></form>';
      }

      function doc() {
        var c = calc(), line = function (k, v, cls) { return '<tr' + (cls ? ' class="' + cls + '"' : '') + '><td>' + T(k) + '</td><td>' + v + '</td></tr>'; };
        return '<div class="invoice">' + H.printHeader('close_doc_title', '<table class="inv-meta-t"><tr><td>' + T('date') + '</td><td>' + U.date(st.day) + '</td></tr></table>') +
          '<table class="inv-items"><thead><tr><th>' + T('method') + '</th><th class="r">' + T('sum_received') + '</th><th class="r">' + T('sum_paid') + '</th></tr></thead><tbody>' + I.moneyByMethod(H.data(), st.day, st.day).filter(function (x) { return x.method === 'cash' || x.in || x.out; }).map(function (x) { return '<tr><td>' + T('m_' + x.method) + '</td><td class="r">' + money(x.in) + '</td><td class="r">' + money(x.out) + '</td></tr>'; }).join('') + '</tbody></table>' +
          '<div class="inv-bottom"><div class="inv-notes">' + (st.expenseNote ? '<p>' + T('close_expenses') + ': ' + esc(st.expenseNote) + '</p>' : '') + (st.note ? '<p>' + esc(st.note) + '</p>' : '') + '<p>' + T('sum_sales') + ': ' + money(c.sales) + ' (' + U.loc(c.bills) + ')</p><p>' + T('close_new_due') + ': ' + money(c.newDue) + '</p></div><table class="inv-totals">' +
          line('close_opening', money(c.opening)) + line('close_cash_in', money(c.cashIn)) + line('close_cash_out', money(-c.cashOut)) + line('close_expenses', money(-c.expenses)) + line('close_expected', money(c.expected), 'grand') +
          (c.counted == null ? '' : line('close_counted', money(c.counted)) + line(c.difference === 0 ? 'close_match' : c.difference > 0 ? 'close_extra' : 'close_short', money(Math.abs(c.difference)), 'due')) + '</table></div>' +
          '<div class="inv-sign"><div>' + T('close_counted_by') + '</div><div>' + T('inv_signature') + '</div></div><div class="inv-foot">' + esc(H.shopName()) + ' · ' + T('printed_on', { d: U.date(H.today()) }) + '</div></div>';
      }

      function mount(node) {
        el = node;
        var f = el.querySelector('form');
        f.addEventListener('input', function (e) {
          if (e.target.name === 'date' || !(e.target.name in st)) return;
          st[e.target.name] = e.target.value;
          el.querySelector('[data-side]').innerHTML = side();
        });
        f.addEventListener('change', function (e) {
          if (e.target.name !== 'date' || !e.target.value || e.target.value === st.day) return;
          st.day = e.target.value > H.today() ? H.today() : e.target.value;
          load();
          H.rerender();
        });
        f.addEventListener('submit', function (e) {
          e.preventDefault();
          var v = form(), errs = [], box = el.querySelector('[data-errors]');
          if (v.counted === '' || !isFinite(v.counted) || v.counted < 0) errs.push(t('close_err_counted'));
          if (v.opening !== '' && !isFinite(v.opening) || !isFinite(v.expenses) || v.expenses < 0) errs.push(t('err_number'));
          box.hidden = !errs.length; box.innerHTML = errs.map(esc).join('<br>');
          if (errs.length) return;
          var c = calc();
          S.save('settings', Object.assign({}, S.getRaw('settings', I.closingId(st.day)) || {}, { id: I.closingId(st.day), date: st.day, opening: c.opening, expenses: c.expenses, expenseNote: st.expenseNote.trim(), counted: c.counted, expected: c.expected, note: st.note.trim(), deleted: undefined }));
          U.toast(t('close_saved', { d: U.date(st.day) }));
          load();
          H.rerender();
        });
        el.querySelector('[data-close-print]').addEventListener('click', function () { U.printHtml(doc()); });
      }
      return {
        nav: 'reports', live: false, title: function () { return t('rep_tab_closing'); }, html: html, mount: mount,
        onData: function () { if (!el) return; el.querySelector('[data-side]').innerHTML = side(); el.querySelector('[data-history]').innerHTML = history(); }
      };
    }

    /* ---------- entries that look wrong ---------- */

    function checkText(x) {
      var p = x.productId ? pnameOf(x.productId) : '';
      return t('chk_' + x.type, { p: p, x: x.rate != null ? money(x.rate) : '', y: x.cost != null ? money(x.cost) : x.usual != null ? (x.type === 'big_qty' ? U.qty(x.usual, unitOf(x.productId)) : money(x.usual)) : '', z: x.loss != null ? money(x.loss) : '', q: x.qty != null ? U.qty(x.qty, unitOf(x.productId)) : '', other: x.other ? x.other.no || '' : '' });
    }

    function CheckView() {
      var el = null;
      function body() {
        var list = I.checkEntries(H.data(), H.today());
        if (!list.length) return '<div class="empty-state card">' + icon('shield', 'xl') + '<h2>' + T('chk_ok_title') + '</h2><p>' + T('chk_ok_text') + '</p></div>';
        return '<div class="check-list">' + list.slice(0, 100).map(function (x) {
          var col = x.kind === 'sale' ? 'sales' : x.kind === 'purchase' ? 'purchases' : 'payments', d = x.doc;
          var who = x.kind === 'sale' ? partyName('customers', d.customerId) : x.kind === 'purchase' ? partyName('suppliers', d.supplierId) : partyName(d.partyType === 'supplier' ? 'suppliers' : 'customers', d.partyId);
          var href = x.kind === 'payment' ? '#/' + (d.partyType === 'supplier' ? 'supplier' : 'customer') + '/' + d.partyId : '#/invoice/' + x.kind + '/' + d.id;
          return '<div class="check-item card level-' + x.level + '"><span class="ci-ic">' + icon('alert') + '</span><div class="ci-main"><b>' + esc(checkText(x)) + '</b><small>' + esc((d.no || '') + ' · ' + who + ' · ' + U.date(d.date)) + '</small></div>' +
            '<div class="row-actions"><a class="btn btn-ghost btn-sm" href="' + href + '">' + icon('eye') + T('view') + '</a><button type="button" class="btn btn-soft btn-sm" data-fine="' + col + ':' + esc(d.id) + '">' + icon('check') + T('chk_fine') + '</button></div></div>';
        }).join('') + '</div>';
      }
      return {
        nav: 'reports', title: function () { return t('rep_tab_check'); },
        html: function () { return H.pageHead(t('rep_tab_check'), T('chk_sub')) + tabs('check') + '<div data-body></div>'; },
        mount: function (node) {
          el = node; this.refresh();
          el.addEventListener('click', function (e) {
            var b = e.target.closest('[data-fine]');
            if (!b) return;
            var v = b.dataset.fine.split(':'), r = S.get(v[0], v[1]);
            if (r) { S.save(v[0], Object.assign({}, r, { checkedOk: true })); U.toast(t('chk_marked')); }
          });
        },
        refresh: function () { if (el) el.querySelector('[data-body]').innerHTML = body(); }
      };
    }

    /* ---------- Excel ---------- */

    function excelBook(from, to) {
      var d = H.data(), inR = function (r) { return !r.deleted && (!from || r.date >= from) && (!to || r.date <= to); }, byDate = C.byDateAsc;
      var rep = I.profitReport(d, from || '', to || ''), td = H.today();
      var cT = function (title, type, width) { return { title: title, type: type || 'text', width: width }; };
      var bills = function (col, partyCol, key, name) {
        var list = d[col].filter(inR).sort(byDate), sum = [0, 0, 0, 0, 0, 0];
        var rows = list.map(function (s) {
          var x = C.invoiceTotals(s), p = S.getRaw(partyCol, s[key]) || {}, v = [x.subtotal, x.discount, x.charges, x.total, x.paid, x.due];
          v.forEach(function (n, i) { sum[i] += C.toUnits(n); });
          return [s.date, s.no || '', p.name || '', p.phone || '', H.itemsSummary(s.items, H.byId(d.products))].concat(v, [t('m_' + (s.method || 'cash')), s.trxId || '', s.note || '']);
        });
        return { name: name, columns: [cT(t('date'), 'date'), cT(t('ref')), cT(t(partyCol === 'customers' ? 'customer' : 'supplier'), 'text', 24), cT(t('phone')), cT(t('items_section'), 'text', 40), cT(t('subtotal'), 'money'), cT(t('discount'), 'money'), cT(t('charges'), 'money'), cT(t('total'), 'money'), cT(t('paid'), 'money'), cT(t('due'), 'money'), cT(t('method')), cT(t('trx_id')), cT(t('note'), 'text', 24)], rows: rows,
          totals: [null, t('total'), null, null, null].concat(sum.map(function (n) { return n / 100; }), [null, null, null]) };
      };
      var lines = [];
      [['sales', 'customers', 'customerId', 'tx_sale'], ['purchases', 'suppliers', 'supplierId', 'tx_purchase']].forEach(function (x) {
        d[x[0]].filter(inR).sort(byDate).forEach(function (s) {
          (s.items || []).forEach(function (it) { var p = S.getRaw('products', it.productId); lines.push([s.date, t(x[3]), s.no || '', (S.getRaw(x[1], s[x[2]]) || {}).name || '', H.pname(p), Number(it.qty) || 0, U.unitName(p ? p.unit : 'bag', 2), Number(it.rate) || 0, C.lineAmount(it.qty, it.rate)]); });
        });
      });
      var pays = d.payments.filter(inR).sort(byDate).map(function (p) {
        var isIn = p.partyType === 'customer', party = S.getRaw(isIn ? 'customers' : 'suppliers', p.partyId) || {};
        return [p.date, p.no || '', t(isIn ? 'tx_receipt' : 'tx_payment'), party.name || '', party.phone || '', t('m_' + (p.method || 'cash')), p.trxId || '', isIn ? C.round2(p.amount) : 0, isIn ? 0 : C.round2(p.amount), p.note || ''];
      });
      var parties = function (kind, name) {
        var col = kind === 'customer' ? 'customers' : 'suppliers';
        return { name: name, columns: [cT(t('name'), 'text', 26), cT(t('phone')), cT(t('address'), 'text', 28), cT(t('opening_due'), 'money'), cT(t('total_bill'), 'money'), cT(t('total_paid'), 'money'), cT(t('current_due'), 'money'), cT(t('oldest_unpaid'), 'date')],
          rows: S.all(col).sort(function (a, b) { return a.name.localeCompare(b.name); }).map(function (p) { var s = C.partySummary(p, d, kind), a = C.dueAging(p, d, kind, td); return [p.name, p.phone || '', p.address || '', p.openingDue || 0, s.totalBill, s.totalPaid, s.balance, a.oldestDate || '']; }) };
      };
      var sm = C.stockMap(d), cm = I.costMap(d);
      return [
        { name: t('close_summary'), columns: [cT(H.shopName(), 'text', 34), cT(t('amount'), 'money', 18)], rows: [
          [t('sum_sales'), rep.billed], [t('rep_cost'), rep.cost], [t('rep_profit'), rep.profit], [t('discount'), rep.discount], [t('kpi_received'), rep.received], [t('sum_purchase'), rep.purchases]
        ].concat(I.moneyByMethod(d, from || '', to || '').filter(function (x) { return x.in || x.out; }).map(function (x) { return [t('m_' + x.method) + ' (' + t('balance') + ')', x.net]; })) },
        bills('sales', 'customers', 'customerId', t('kpi_total_sales')), bills('purchases', 'suppliers', 'supplierId', t('kpi_total_purchase')),
        { name: t('xl_payments'), columns: [cT(t('date'), 'date'), cT(t('ref')), cT(t('tx_type')), cT(t('name'), 'text', 24), cT(t('phone')), cT(t('method')), cT(t('trx_id')), cT(t('sum_received'), 'money'), cT(t('sum_paid'), 'money'), cT(t('note'), 'text', 24)], rows: pays },
        { name: t('xl_items'), columns: [cT(t('date'), 'date'), cT(t('tx_type')), cT(t('ref')), cT(t('tx_party'), 'text', 24), cT(t('product')), cT(t('qty'), 'number'), cT(t('unit')), cT(t('rate'), 'money'), cT(t('amount'), 'money')], rows: lines },
        parties('customer', t('cust_title')), parties('supplier', t('sup_title')),
        { name: t('stock_title'), columns: [cT(t('product'), 'text', 20), cT(t('unit')), cT(t('opening_stock'), 'number'), cT(t('purchased'), 'number'), cT(t('sold'), 'number'), cT(t('adjusted'), 'number'), cT(t('current_stock'), 'number'), cT(t('buy_rate'), 'money'), cT(t('sell_rate'), 'money'), cT(t('avg_cost'), 'money'), cT(t('stock_value'), 'money')],
          rows: H.products().map(function (p) { var s = sm[p.id]; return [H.pname(p), U.unitName(p.unit, 2), s.opening, s.purchased, s.sold, s.adjusted, s.current, p.buyRate || 0, p.sellRate || 0, I.unitCost(cm, p.id) || 0, s.value]; }) }
      ];
    }

    function excelExport(from, to) {
      try {
        var name = 'our-trade-link' + (from ? '-' + from + (to !== from ? '-to-' + to : '') : '-all-' + H.today()) + '.xlsx';
        U.downloadFile(name, X.build(excelBook(from, to)), X.MIME);
        U.toast(t('excel_done'), 'success');
      } catch (e) { console.error(e); U.toast(t('download_failed'), 'error'); }
    }

    function ReportsView(tab, q) { return tab === 'restock' ? RestockView() : tab === 'closing' ? ClosingView(q) : tab === 'check' ? CheckView() : ProfitView(q); }

    return { ReportsView: ReportsView, excelExport: excelExport, excelBook: excelBook, checkText: checkText };
  };
})(typeof self !== 'undefined' ? self : this);
