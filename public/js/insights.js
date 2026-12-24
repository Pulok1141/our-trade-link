/*!
 * Our Trade Link — Business insights
 * Pure functions only (no screen, no storage), shared by the app and the tests. Built on calc.js, so all
 * money is whole paisa inside. Everything here works on the device with no internet:
 *   profit, sales trend, money by payment method, restock advice, reminders, credit limits, cash closing,
 *   unusual-entry checks, reading a payment SMS, plain-language questions and plain-language entries.
 */
(function (root, factory) {
  var node = typeof module === 'object' && module.exports;
  var api = factory(node ? require('./calc.js') : root.OTLCalc);
  if (node) module.exports = api;
  else root.OTLInsights = api;
})(typeof self !== 'undefined' ? self : this, function (C) {
  'use strict';

  var toU = C.toUnits, fromU = C.fromUnits, active = C.active;
  var METHODS = ['cash', 'bkash', 'nagad', 'rocket', 'upay', 'bank', 'cheque'];
  var WALLETS = ['bkash', 'nagad', 'rocket', 'upay'];

  function byId(list) { var m = {}; (list || []).forEach(function (r) { if (r) m[r.id] = r; }); return m; }
  function inRange(date, from, to) { return (!from || date >= from) && (!to || date <= to); }
  function pct(part, whole) { return whole ? Math.round(part / whole * 1000) / 10 : 0; }

  /** Split a whole number over weights so the parts add up exactly (largest remainder first). */
  function split(total, weights) {
    var sum = weights.reduce(function (a, b) { return a + b; }, 0);
    if (!sum) return weights.map(function (w, i) { return i === 0 ? total : 0; });
    var neg = total < 0, left = Math.abs(total);
    var parts = weights.map(function (w, i) {
      var exact = Math.abs(total) * w / sum, base = Math.floor(exact);
      left -= base;
      return { i: i, v: base, r: exact - base };
    });
    parts.slice().sort(function (a, b) { return b.r - a.r || a.i - b.i; }).slice(0, left).forEach(function (p) { p.v++; });
    return parts.map(function (p) { return neg ? -p.v : p.v; });
  }

  /* ---------- date ranges ---------- */

  function monthEnd(y, m) { var d = new Date(y, m, 0); return C.isoDate(d); } // m is 1..12

  function rangeDates(range, today) {
    var y = Number(today.slice(0, 4)), m = Number(today.slice(5, 7));
    if (range === 'today') return [today, today];
    if (range === 'yesterday') return [C.addDays(today, -1), C.addDays(today, -1)];
    if (range === '7') return [C.addDays(today, -6), today];
    if (range === '30') return [C.addDays(today, -29), today];
    if (range === 'month') return [today.slice(0, 8) + '01', today];
    if (range === 'lastmonth') {
      var py = m === 1 ? y - 1 : y, pm = m === 1 ? 12 : m - 1;
      return [py + '-' + (pm < 10 ? '0' : '') + pm + '-01', monthEnd(py, pm)];
    }
    if (range === 'year') return [y + '-01-01', today];
    return ['', ''];
  }

  /* ---------- cost and profit ---------- */

  /**
   * What each product costs the shop, transport and purchase discount included:
   * { productId: { costU, qtyU, from: 'purchases' | 'rate' | null } }  (cost of one unit = costU x 100 / qtyU)
   */
  function costMap(data) {
    var map = {};
    active(data.purchases).forEach(function (p) {
      var items = (p.items || []).filter(function (it) { return it && it.productId; });
      var lines = items.map(function (it) { return C.lineUnits(it.qty, it.rate); });
      var extra = split(toU(p.charges) - toU(p.discount), lines);
      items.forEach(function (it, i) {
        var m = map[it.productId] || (map[it.productId] = { costU: 0, qtyU: 0, from: 'purchases' });
        m.costU += lines[i] + extra[i];
        m.qtyU += toU(it.qty);
      });
    });
    (data.products || []).forEach(function (p) {
      if (map[p.id] && map[p.id].qtyU > 0) return;
      map[p.id] = toU(p.buyRate) > 0 ? { costU: toU(p.buyRate), qtyU: 100, from: 'rate' } : { costU: 0, qtyU: 0, from: null };
    });
    return map;
  }

  function costOf(cm, productId, qtyU) {
    var c = cm[productId];
    return c && c.qtyU > 0 ? Math.round(c.costU * qtyU / c.qtyU) : null;
  }

  function unitCost(cm, productId) { var u = costOf(cm, productId, 100); return u == null ? null : fromU(u); }

  /** One sale: goods sold (after discount), what they cost, and the profit. Transport charged to the customer is not profit. */
  function saleProfit(sale, cm) {
    var items = (sale.items || []).filter(function (it) { return it && it.productId; });
    var lines = items.map(function (it) { return C.lineUnits(it.qty, it.rate); });
    var disc = split(toU(sale.discount), lines);
    var out = { goodsU: 0, costU: 0, unknown: false, lines: [] };
    items.forEach(function (it, i) {
      var goods = lines[i] - disc[i], qtyU = toU(it.qty), cost = costOf(cm, it.productId, qtyU);
      if (cost == null) out.unknown = true;
      out.goodsU += goods;
      out.costU += cost == null ? goods : cost; // unknown cost: counted as no profit, never as pure profit
      out.lines.push({ productId: it.productId, qtyU: qtyU, goodsU: goods, costU: cost == null ? goods : cost, unknown: cost == null });
    });
    return out;
  }

  function profitReport(data, from, to) {
    var cm = costMap(data), prod = {}, cust = {}, unknown = {};
    var t = { goods: 0, cost: 0, charges: 0, discount: 0, billed: 0, paid: 0, count: 0, received: 0, purchases: 0, purchaseCount: 0 };
    active(data.sales).forEach(function (s) {
      if (!inRange(s.date, from, to)) return;
      var u = C.invoiceUnits(s), p = saleProfit(s, cm);
      t.goods += p.goodsU; t.cost += p.costU; t.charges += u.charges; t.discount += u.discount; t.billed += u.total; t.paid += u.paid; t.count++;
      p.lines.forEach(function (l) {
        var m = prod[l.productId] || (prod[l.productId] = { productId: l.productId, qtyU: 0, goods: 0, cost: 0, bills: 0, unknown: false });
        m.qtyU += l.qtyU; m.goods += l.goodsU; m.cost += l.costU; m.bills++; if (l.unknown) { m.unknown = true; unknown[l.productId] = true; }
      });
      var c = cust[s.customerId] || (cust[s.customerId] = { customerId: s.customerId, bills: 0, billed: 0, goods: 0, cost: 0 });
      c.bills++; c.billed += u.total; c.goods += p.goodsU; c.cost += p.costU;
    });
    active(data.payments).forEach(function (p) { if (p.partyType === 'customer' && inRange(p.date, from, to)) t.received += toU(p.amount); });
    active(data.purchases).forEach(function (p) { if (inRange(p.date, from, to)) { t.purchases += C.invoiceUnits(p).total; t.purchaseCount++; } });
    var rows = function (m, pick) { return Object.keys(m).map(function (k) { return pick(m[k]); }).sort(function (a, b) { return b.sales - a.sales; }); };
    return {
      from: from, to: to, count: t.count,
      billed: fromU(t.billed), sales: fromU(t.goods), cost: fromU(t.cost), profit: fromU(t.goods - t.cost), margin: pct(t.goods - t.cost, t.goods),
      discount: fromU(t.discount), charges: fromU(t.charges), received: fromU(t.paid + t.received), purchases: fromU(t.purchases), purchaseCount: t.purchaseCount,
      average: t.count ? fromU(Math.round(t.billed / t.count)) : 0,
      byProduct: rows(prod, function (x) { return { productId: x.productId, qty: fromU(x.qtyU), sales: fromU(x.goods), cost: fromU(x.cost), profit: fromU(x.goods - x.cost), margin: pct(x.goods - x.cost, x.goods), bills: x.bills, unknown: x.unknown }; }),
      byCustomer: rows(cust, function (x) { return { customerId: x.customerId, bills: x.bills, billed: fromU(x.billed), sales: fromU(x.goods), profit: fromU(x.goods - x.cost), margin: pct(x.goods - x.cost, x.goods) }; }),
      noCost: Object.keys(unknown)
    };
  }

  /** The shop's data with one person's bills only, for questions such as "how much cement did Karim buy?". */
  function onlyParty(data, customerId, supplierId) {
    if (!customerId && !supplierId) return data;
    return Object.assign({}, data, customerId ? {
      sales: (data.sales || []).filter(function (s) { return s.customerId === customerId; }),
      payments: (data.payments || []).filter(function (p) { return p.partyType === 'customer' && p.partyId === customerId; })
    } : { purchases: (data.purchases || []).filter(function (p) { return p.supplierId === supplierId; }) });
  }
  /** How much of one product was bought from suppliers. */
  function boughtOf(data, productId, from, to) {
    var q = 0, a = 0;
    active(data.purchases).forEach(function (p) {
      if (inRange(p.date, from, to)) (p.items || []).forEach(function (it) { if (it.productId === productId) { q += toU(it.qty); a += C.lineUnits(it.qty, it.rate); } });
    });
    return { qty: fromU(q), amount: fromU(a) };
  }

  /** First and last day with a sale or purchase (for "All time"). */
  function dataSpan(data, today) {
    var min = '', max = '';
    ['sales', 'purchases', 'payments'].forEach(function (c) {
      active(data[c]).forEach(function (r) { if (!r.date) return; if (!min || r.date < min) min = r.date; if (r.date > max) max = r.date; });
    });
    return [min || today, max && max > today ? max : today];
  }

  /** Sales and profit over time. Points are days (up to 31), weeks (up to 26) or months. */
  function profitSeries(data, from, to) {
    var days = C.daysBetween(from, to) + 1;
    var step = days <= 31 ? 'day' : days <= 183 ? 'week' : 'month';
    var points = [], at = from, guard = 0;
    while (at <= to && guard++ < 400) {
      var end = step === 'day' ? at : step === 'week' ? C.addDays(at, 6) : monthEnd(Number(at.slice(0, 4)), Number(at.slice(5, 7)));
      if (end > to) end = to;
      points.push({ from: at, to: end, salesU: 0, profitU: 0, count: 0 });
      at = C.addDays(end, 1);
    }
    var cm = costMap(data);
    active(data.sales).forEach(function (s) {
      if (!inRange(s.date, from, to)) return;
      var lo = 0, hi = points.length - 1;
      while (lo < hi) { var mid = (lo + hi) >> 1; if (points[mid].to < s.date) lo = mid + 1; else hi = mid; }
      var p = saleProfit(s, cm), pt = points[lo];
      if (!pt) return;
      pt.salesU += p.goodsU; pt.profitU += p.goodsU - p.costU; pt.count++;
    });
    return { step: step, points: points.map(function (p) { return { from: p.from, to: p.to, sales: fromU(p.salesU), profit: fromU(p.profitU), count: p.count }; }) };
  }

  /** Is this week better than last week? And what the next 7 days will probably bring at today's pace. */
  function trend(data, today) {
    var sum = function (from, to) { return active(data.sales).reduce(function (a, s) { return inRange(s.date, from, to) ? a + C.invoiceUnits(s).total : a; }, 0); };
    var last = sum(C.addDays(today, -6), today), prev = sum(C.addDays(today, -13), C.addDays(today, -7));
    var first = active(data.sales).reduce(function (a, s) { return !a || s.date < a ? s.date : a; }, '');
    var win = first ? Math.max(1, Math.min(28, C.daysBetween(first, today) + 1)) : 0;
    var perDay = win ? sum(C.addDays(today, -(win - 1)), today) / win : 0;
    return { last7: fromU(last), prev7: fromU(prev), change: prev ? pct(last - prev, prev) : null, next7: fromU(Math.round(perDay * 7)), basedOnDays: win };
  }

  /* ---------- money by payment method ---------- */

  function moneyByMethod(data, from, to) {
    var m = {};
    METHODS.forEach(function (k) { m[k] = { method: k, inU: 0, outU: 0, count: 0 }; });
    var add = function (method, dir, units) {
      if (!units) return;
      var x = m[method] || (m[method] = { method: method, inU: 0, outU: 0, count: 0 });
      x[dir] += units; x.count++;
    };
    active(data.sales).forEach(function (s) { if (inRange(s.date, from, to)) add(s.method || 'cash', 'inU', toU(s.paid)); });
    active(data.purchases).forEach(function (s) { if (inRange(s.date, from, to)) add(s.method || 'cash', 'outU', toU(s.paid)); });
    active(data.payments).forEach(function (p) { if (inRange(p.date, from, to)) add(p.method || 'cash', p.partyType === 'supplier' ? 'outU' : 'inU', toU(p.amount)); });
    return Object.keys(m).map(function (k) { var x = m[k]; return { method: x.method, in: fromU(x.inU), out: fromU(x.outU), net: fromU(x.inU - x.outU), count: x.count }; });
  }

  /* ---------- daily cash closing ---------- */

  function closingId(day) { return 'closing-' + day; }

  /** The last closed day before `day` (its counted cash is the next opening cash). */
  function lastClosing(data, day) {
    return active(data.settings).filter(function (r) { return /^closing-\d{4}-\d{2}-\d{2}$/.test(r.id) && r.date < day; })
      .sort(function (a, b) { return a.date < b.date ? 1 : -1; })[0] || null;
  }

  /**
   * Cash that should be in the drawer at the end of `day`: opening cash + cash received - cash paid - other costs.
   * Days between the last closing and this one are carried over, so a missed day never loses money.
   */
  function cashClosing(data, day, form) {
    form = form || {};
    var last = lastClosing(data, day), carry = 0;
    if (last) {
      var from = C.addDays(last.date, 1), to = C.addDays(day, -1);
      if (from <= to) { var gap = moneyByMethod(data, from, to).filter(function (x) { return x.method === 'cash'; })[0]; carry = toU(gap.net); }
    }
    var all = moneyByMethod(data, day, day), cash = all.filter(function (x) { return x.method === 'cash'; })[0];
    var opening = form.opening != null && form.opening !== '' ? toU(form.opening) : (last ? toU(last.counted) + carry : 0);
    var expenses = toU(form.expenses), expected = opening + toU(cash.in) - toU(cash.out) - expenses;
    var counted = form.counted != null && form.counted !== '' ? toU(form.counted) : null;
    var r = profitReport(data, day, day);
    return {
      day: day, opening: fromU(opening), openingFrom: last ? last.date : null, cashIn: cash.in, cashOut: cash.out, expenses: fromU(expenses),
      expected: fromU(expected), counted: counted == null ? null : fromU(counted), difference: counted == null ? null : fromU(counted - expected),
      wallets: all.filter(function (x) { return x.method !== 'cash' && (x.in || x.out); }),
      sales: r.billed, bills: r.count, profit: r.profit, newDue: fromU(active(data.sales).reduce(function (a, s) { return s.date === day ? a + C.invoiceUnits(s).due : a; }, 0))
    };
  }

  /* ---------- restock advice ---------- */

  function niceQty(x) {
    if (x <= 0) return 0;
    var step = x >= 10000 ? 1000 : x >= 2000 ? 500 : x >= 500 ? 100 : x >= 100 ? 50 : x >= 20 ? 10 : 5;
    return Math.ceil(x / step) * step;
  }

  /**
   * For every product: how fast it sells, when it will run out and how much to buy for the next 30 days.
   * urgency: 'out' (nothing in stock, whether it sells or not), 'now' (low, or 3 days left), 'soon' (10 days left),
   *          'ok' (enough), 'idle' (in stock, but no sale in 30 days).   need = should be bought
   * qty is 0 for an empty product with no sales and no low-stock alert: there is nothing to work an amount out from.
   */
  function restockPlan(data, today) {
    var from30 = C.addDays(today, -29), sold = {}, first = {}, lastBuy = {}, cm = costMap(data);
    active(data.sales).forEach(function (s) {
      (s.items || []).forEach(function (it) {
        if (!first[it.productId] || s.date < first[it.productId]) first[it.productId] = s.date;
        if (s.date >= from30 && s.date <= today) sold[it.productId] = (sold[it.productId] || 0) + toU(it.qty);
      });
    });
    active(data.purchases).slice().sort(C.byDateAsc).forEach(function (p) {
      (p.items || []).forEach(function (it) { lastBuy[it.productId] = { supplierId: p.supplierId, rate: C.round2(it.rate), date: p.date }; });
    });
    var rank = { out: 0, now: 1, soon: 2, ok: 3, idle: 4 };
    return active(data.products).map(function (p) {
      var st = C.productStock(p, data), s = sold[p.id] || 0;
      var days = first[p.id] ? Math.max(7, Math.min(30, C.daysBetween(first[p.id], today) + 1)) : 30;
      var perDay = s / 100 / days, left = perDay > 0 ? Math.max(0, st.current) / perDay : null;
      var urgency = st.isOut ? 'out' : st.isLow || (left != null && left <= 3) ? 'now' : left == null ? 'idle' : left <= 10 ? 'soon' : 'ok';
      var need = urgency === 'out' || urgency === 'now' || urgency === 'soon';
      // enough for 30 days and well above the low-stock alert
      var qty = need ? niceQty(Math.max(perDay * 30, (Number(p.lowStock) || 0) * 2) - Math.max(0, st.current)) : 0;
      var buy = lastBuy[p.id] || {}, rate = buy.rate || p.buyRate || unitCost(cm, p.id) || 0;
      return {
        productId: p.id, unit: p.unit, current: st.current, perDay: Math.round(perDay * 100) / 100, basedOnDays: days,
        daysLeft: left == null ? null : Math.floor(left), runsOut: left == null || left > 365 ? null : C.addDays(today, Math.floor(left)),
        qty: qty, rate: rate, cost: C.lineAmount(qty, rate), supplierId: buy.supplierId || null, urgency: urgency, need: need, isLow: st.isLow, isNegative: st.isNegative, isOut: st.isOut
      };
    }).sort(function (a, b) { return rank[a.urgency] - rank[b.urgency] || (a.perDay > 0 ? 0 : 1) - (b.perDay > 0 ? 0 : 1) || (a.daysLeft == null ? 1e9 : a.daysLeft) - (b.daysLeft == null ? 1e9 : b.daysLeft); });
  }

  /* ---------- customers: reminders, credit limit, usual order ---------- */

  /** "01712-345678" -> "8801712345678" for WhatsApp; '' when it is not a Bangladesh mobile number. */
  function waNumber(phone) { var id = C.normalizeIdentifier(phone || ''); return id && id.type === 'phone' ? '88' + id.value : ''; }

  /** Customers who owe money, most urgent first. `ready` = not reminded in the last 7 days and the due is a week old (or has no date). */
  function reminderList(data, today) {
    return active(data.customers).map(function (c) {
      var a = C.dueAging(c, data, 'customer', today);
      if (!(a.due > 0)) return null;
      var since = c.remindedOn ? C.daysBetween(c.remindedOn, today) : null;
      var old = a.oldestDays == null || a.oldestDays >= 7;
      return { customer: c, due: a.due, oldestDays: a.oldestDays, oldestDate: a.oldestDate, bills: a.unpaid.length, remindedOn: c.remindedOn || '', remindedDays: since, ready: old && (since == null || since >= 7), hasPhone: !!waNumber(c.phone) };
    }).filter(Boolean).sort(function (a, b) {
      return (b.ready ? 1 : 0) - (a.ready ? 1 : 0) || (b.oldestDays == null ? 999 : b.oldestDays) - (a.oldestDays == null ? 999 : a.oldestDays) || b.due - a.due;
    });
  }

  /** null when the customer has no limit or stays under it; otherwise how far over it goes. */
  function creditCheck(customer, balanceAfter) {
    var limit = customer ? toU(customer.creditLimit) : 0;
    if (!(limit > 0)) return null;
    var over = toU(balanceAfter) - limit;
    return over > 0 ? { limit: fromU(limit), after: C.round2(balanceAfter), over: fromU(over) } : null;
  }

  /** What this customer (or supplier) usually takes, with the last rate they paid. Fills the form with one tap. */
  function usualItems(data, kind, partyId, limit) {
    var docs = C.docsOf(data, kind === 'purchase' ? 'supplier' : 'customer', partyId).slice().sort(C.byDateDesc).slice(0, 20), m = {};
    docs.forEach(function (d) {
      (d.items || []).forEach(function (it) {
        var x = m[it.productId] || (m[it.productId] = { productId: it.productId, times: 0, qtys: [], rate: C.round2(it.rate), lastDate: d.date });
        x.times++; x.qtys.push(Number(it.qty) || 0);
      });
    });
    return Object.keys(m).map(function (k) {
      var q = m[k].qtys.slice().sort(function (a, b) { return a - b; });
      return { productId: k, times: m[k].times, qty: q[Math.floor((q.length - 1) / 2)], rate: m[k].rate, lastDate: m[k].lastDate };
    }).sort(function (a, b) { return b.times - a.times || (a.lastDate < b.lastDate ? 1 : -1); }).slice(0, limit || 3);
  }

  /* ---------- deliveries (kept on the sale itself) ---------- */

  var DELIVERY = ['pending', 'way', 'done'];

  function deliveries(data) {
    var cm = byId(data.customers);
    var rank = { way: 0, pending: 1, done: 2 };
    return active(data.sales).filter(function (s) { return s.delivery && DELIVERY.indexOf(s.delivery.status) >= 0; }).map(function (s) {
      return { sale: s, customer: cm[s.customerId] || null, status: s.delivery.status, date: s.delivery.date || s.date, d: s.delivery };
    }).sort(function (a, b) { return rank[a.status] - rank[b.status] || (a.status === 'done' ? (a.date < b.date ? 1 : -1) : (a.date < b.date ? -1 : 1)) || C.byDateDesc(a.sale, b.sale); });
  }

  /* ---------- entries that look wrong ---------- */

  function median(list) { var a = list.slice().sort(function (x, y) { return x - y; }); return a.length ? a[Math.floor((a.length - 1) / 2)] : 0; }
  function cleanTrx(v) { return C.normalizeDigits(v).toUpperCase().replace(/[^A-Z0-9]/g, ''); }

  /** Every payment that carries this transaction ID (bKash, Nagad, ... TrxID), so one payment is never entered twice. */
  function trxUsedBy(data, trxId, exceptId) {
    var want = cleanTrx(trxId);
    if (!want) return null;
    var hit = null;
    ['sales', 'purchases', 'payments'].forEach(function (col) {
      active(data[col]).forEach(function (r) { if (!hit && r.id !== exceptId && r.trxId && cleanTrx(r.trxId) === want) hit = { col: col, rec: r }; });
    });
    return hit;
  }

  /** Looks through the last 60 days for likely mistakes. Entries the shop marked as fine (`checkedOk`) are left out. */
  function checkEntries(data, today) {
    var from = C.addDays(today, -59), cm = costMap(data), out = [];
    var qtys = {}, rates = {};
    active(data.sales).forEach(function (s) { (s.items || []).forEach(function (it) { (qtys[it.productId] = qtys[it.productId] || []).push(Number(it.qty) || 0); (rates[it.productId] = rates[it.productId] || []).push(Number(it.rate) || 0); }); });
    // the usual rate and quantity of each product, worked out once
    var usual = {};
    Object.keys(qtys).forEach(function (id) { usual[id] = { n: qtys[id].length, qty: median(qtys[id]), rate: median(rates[id]) }; });
    var seen = {}, trx = {};
    ['sales', 'purchases'].forEach(function (col) {
      var kind = col === 'sales' ? 'sale' : 'purchase';
      active(data[col]).slice().sort(C.byDateAsc).forEach(function (s) {
        var sig = kind + '|' + (s.customerId || s.supplierId) + '|' + s.date + '|' + (s.items || []).map(function (it) { return it.productId + ':' + toU(it.qty) + ':' + toU(it.rate); }).sort().join(',');
        var twin = seen[sig];
        seen[sig] = s;
        if (s.trxId) { var k = cleanTrx(s.trxId); if (trx[k] && !s.checkedOk && s.date >= from) out.push({ type: 'trx_twice', level: 2, kind: kind, doc: s, other: trx[k] }); else trx[k] = s; }
        if (s.date < from || s.checkedOk) return;
        if (twin) out.push({ type: 'twice', level: 2, kind: kind, doc: s, other: twin });
        if (s.date > today) out.push({ type: 'future', level: 1, kind: kind, doc: s });
        if (kind !== 'sale') return;
        (s.items || []).forEach(function (it) {
          var cost = unitCost(cm, it.productId), rate = Number(it.rate) || 0, q = Number(it.qty) || 0;
          var us = usual[it.productId], mr = us.rate, mq = us.qty;
          if (rate === 0) out.push({ type: 'free', level: 2, kind: kind, doc: s, productId: it.productId });
          else if (cost != null && rate < cost) out.push({ type: 'below_cost', level: 2, kind: kind, doc: s, productId: it.productId, rate: rate, cost: cost, loss: C.lineAmount(q, C.round2(cost - rate)) });
          else if (us.n >= 5 && mr > 0 && rate > mr * 1.4) out.push({ type: 'high_rate', level: 1, kind: kind, doc: s, productId: it.productId, rate: rate, usual: mr });
          if (us.n >= 5 && mq > 0 && q > mq * 6) out.push({ type: 'big_qty', level: 1, kind: kind, doc: s, productId: it.productId, qty: q, usual: mq });
        });
      });
    });
    active(data.payments).slice().sort(C.byDateAsc).forEach(function (p) {
      if (!p.trxId) return;
      var k = cleanTrx(p.trxId);
      if (trx[k] && !p.checkedOk && p.date >= from) out.push({ type: 'trx_twice', level: 2, kind: 'payment', doc: p, other: trx[k] });
      else trx[k] = p;
    });
    return out.sort(function (a, b) { return b.level - a.level || C.byDateDesc(a.doc, b.doc); });
  }

  /* ---------- reading a payment SMS (bKash, Nagad, Rocket, Upay) ---------- */

  var MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
  function iso(y, m, d) { y = Number(y); if (y < 100) y += 2000; m = Number(m); d = Number(d); return m >= 1 && m <= 12 && d >= 1 && d <= 31 ? y + '-' + (m < 10 ? '0' : '') + m + '-' + (d < 10 ? '0' : '') + d : ''; }

  /**
   * "You have received Tk 5,000.00 from 01712345678. ... TrxID 9GH7K2L1MN at 05/12/2026 14:22"
   *   -> { method, amount, phone, trxId, date, direction: 'in' | 'out' }   (null when it is not a payment message)
   */
  function parsePaymentSms(text) {
    var s = C.normalizeDigits(text).replace(/\s+/g, ' ').trim();
    if (!s) return null;
    var amounts = [], re = /(?:tk|bdt|৳|taka)\.?\s*([\d,]+(?:\.\d{1,2})?)/gi, m;
    while ((m = re.exec(s))) {
      var before = s.slice(Math.max(0, m.index - 26), m.index).toLowerCase();
      amounts.push({ v: C.parseNumber(m[1]), other: /(balance|fee|charge|commission|bonus|cashback)\W*(?:is|was|of)?\W*$/.test(before) });
    }
    var amount = amounts.filter(function (a) { return a.v > 0 && !a.other; })[0];
    if (!amount) return null;
    var trx = /(?:trx|txn|trans(?:action)?)\s*\.?\s*(?:id|no)\s*[:.\-]?\s*([A-Za-z0-9]{6,20})/i.exec(s);
    var phone = /(?:\+?88)?(01[3-9]\d{8})/.exec(s.replace(/(01[3-9]\d{2})[- ](\d{6})/g, '$1$2'));
    var low = s.toLowerCase(), method = '';
    if (/bkash|বিকাশ/.test(low)) method = 'bkash';
    else if (/nagad/.test(low)) method = 'nagad';
    else if (/rocket|dbbl|dutch/.test(low)) method = 'rocket';
    else if (/upay|ucb/.test(low)) method = 'upay';
    else if (/txnid/.test(low) && /sender|money received|uddokta/.test(low)) method = 'nagad';
    else if (/txnid/.test(low) && /a\/c/.test(low)) method = 'rocket';
    else if (trx && /^\d{10}$/.test(trx[1])) method = 'rocket';
    else if (trx && /^[A-Z0-9]{10}$/.test(trx[1])) method = 'bkash';
    else if (trx && /^[A-Z0-9]{8}$/.test(trx[1])) method = 'nagad';
    var date = '', d = /\b(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{4}|\d{2})\b/.exec(s), dm = /\b(\d{1,2})[\/\- ]([A-Za-z]{3})[A-Za-z]*[\/\- ,]*(\d{4}|\d{2})\b/.exec(s);
    if (d) date = iso(d[3], d[2], d[1]);
    else if (dm && MONTHS[dm[2].toLowerCase()]) date = iso(dm[3], MONTHS[dm[2].toLowerCase()], dm[1]);
    var out = /\b(?:sent|send money|payment (?:of|to)|cash out|paid to|to a\/c)\b/i.test(s) && !/receiv/i.test(s);
    return { method: method, amount: C.round2(amount.v), phone: phone ? phone[1] : '', trxId: trx ? trx[1].toUpperCase() : '', date: date, direction: out ? 'out' : 'in' };
  }

  /** The customer or supplier with this mobile number. */
  function partyByPhone(list, phone) {
    var want = C.normalizeIdentifier(phone || '');
    if (!want || want.type !== 'phone') return null;
    return active(list).filter(function (p) { var id = C.normalizeIdentifier(p.phone || ''); return id && id.value === want.value; })[0] || null;
  }

  /* ---------- plain language ---------- */

  var WORDS = {
    cement: ['cement', 'cemment', 'simen', 'সিমেন্ট', 'সিমেনট'], bricks: ['brick', 'bricks', 'eet', 'ইট'], redsand: ['red sand', 'redsand', 'lal balu', 'লাল বালু', 'লালবালু', 'সিলেট বালু'],
    sand: ['sand', 'balu', 'বালু', 'বালি'], concrete: ['concrete', 'khoa', 'কংক্রিট', 'খোয়া'], rod: ['rod', 'steel', 'রড', 'রডের']
  };

  function nfc(s) { s = String(s == null ? '' : s); return s.normalize ? s.normalize('NFC') : s; } // Bangla letters such as য় can be typed in two ways
  function plain(s) { return ' ' + nfc(C.normalizeDigits(s)).toLowerCase().replace(/\d{1,3}(?:,\d{2,3})*,\d{3}(?!\d)/g, function (x) { return x.replace(/,/g, ''); }).replace(/[?!,;:।"'()]/g, ' ').replace(/(\d)\s*(tk|taka|টাকা|৳)/g, '$1 $2').replace(/\s+/g, ' ').trim() + ' '; }
  /** Is the word there? Bangla endings (-র, -এর, -কে, -টি ...) are allowed after it, a longer English word is not. */
  function has(text, words) { return words.some(function (w) { return findWord(text, w) >= 0; }); }
  function findWord(text, w) {
    w = nfc(w).toLowerCase();
    var from = 0, i;
    while ((i = text.indexOf(w, from)) >= 0) {
      var prev = text.charAt(i - 1), next = text.charAt(i + w.length);
      if (!/[a-z0-9\u0980-\u09ff]/.test(prev || ' ') && (/[^a-z]/.test(next || ' '))) return i;
      from = i + 1;
    }
    return -1;
  }

  function productWords(p) {
    var list = [];
    [p.name_en, p.name_bn].forEach(function (x) { if (x) list.push(plain(x).trim()); });
    if (p.core && WORDS[p.category]) list = list.concat(WORDS[p.category]);
    return list.filter(Boolean).sort(function (a, b) { return b.length - a.length; });
  }

  /** Every product named in the text with its position; the longest name wins ("red sand" is not "sand"). */
  function findProducts(text, products) {
    var hits = [];
    active(products).forEach(function (p) {
      productWords(p).some(function (w) { var i = findWord(text, w); if (i < 0) return false; hits.push({ productId: p.id, unit: p.unit, at: i, len: w.length }); return true; });
    });
    hits.sort(function (a, b) { return b.len - a.len; });
    var kept = [];
    hits.forEach(function (h) { if (!kept.some(function (k) { return h.at < k.at + k.len && k.at < h.at + h.len; })) kept.push(h); });
    return kept.sort(function (a, b) { return a.at - b.at; });
  }

  /* the sound of a name, so "করিম" finds "Karim" and "Hossain" finds "হোসেন" */
  var SOUND = { 'ক': 'k', 'খ': 'k', 'গ': 'g', 'ঘ': 'g', 'ঙ': 'n', 'চ': 'c', 'ছ': 'c', 'জ': 'j', 'ঝ': 'j', 'ঞ': 'n', 'ট': 't', 'ঠ': 't', 'ড': 'd', 'ঢ': 'd', 'ণ': 'n', 'ত': 't', 'থ': 't', 'দ': 'd', 'ধ': 'd', 'ন': 'n', 'প': 'p', 'ফ': 'f', 'ব': 'b', 'ভ': 'b', 'ম': 'm', 'য': 'j', 'র': 'r', 'ল': 'l', 'শ': 's', 'ষ': 's', 'স': 's', 'হ': 'h', 'ৎ': 't', 'ং': 'n' };
  function isBangla(w) { return /[\u0980-\u09ff]/.test(w); }
  function sound(w) {
    w = nfc(w).toLowerCase();
    var out = '';
    if (isBangla(w)) {
      w = w.replace(/য\u09bc/g, '').replace(/[ডঢ]\u09bc/g, 'র').replace(/\u09cdয/g, '');
      for (var i = 0; i < w.length; i++) out += SOUND[w.charAt(i)] || '';
    } else {
      out = w.replace(/[^a-z]/g, '').replace(/([kgcjtdbs])h/g, '$1').replace(/ph/g, 'f').replace(/q/g, 'k').replace(/z/g, 'j').replace(/v/g, 'b').replace(/x/g, 'ks').replace(/[aeiouyw]/g, '');
    }
    return out.replace(/(.)\1+/g, '$1');
  }

  /** The customer or supplier named in the text: full name first, then a first or last name if only one person has it, then the same sound in the other alphabet. */
  function findParty(text, list) {
    var people = active(list), best = null;
    people.forEach(function (p) { var w = plain(p.name).trim(); if (w && findWord(text, w) >= 0 && (!best || w.length > best.len)) best = { p: p, len: w.length, at: findWord(text, w) }; });
    if (best) return { party: best.p, at: best.at, len: best.len };
    var byWord = {}, bySound = {}, i, j;
    people.forEach(function (p) {
      plain(p.name).trim().split(' ').forEach(function (w) {
        if (w.length < 3 || COMMON[w]) return; // "cement" is the product, not "Rahman Cement Traders"
        (byWord[w] = byWord[w] || []).push(p);
        var k = sound(w) + (isBangla(w) ? '|bn' : '|en');
        if (k.length >= 6 && (bySound[k] = bySound[k] || []).indexOf(p) < 0) bySound[k].push(p);
      });
    });
    var hit = null;
    Object.keys(byWord).forEach(function (w) { var i = findWord(text, w); if (i >= 0 && byWord[w].length === 1 && (!hit || w.length > hit.len)) hit = { party: byWord[w][0], at: i, len: w.length }; });
    if (hit || !people.length) return hit;
    // other alphabet: two words of the name together are the surest, then one word that only one person has
    var words = [], re = /[^\s\d]+/g, m;
    while ((m = re.exec(text))) if (!COMMON[m[0]]) words.push({ w: m[0], at: m.index, k: sound(m[0]) + (isBangla(m[0]) ? '|en' : '|bn') });
    for (i = 0; i + 1 < words.length; i++) {
      var a = bySound[words[i].k], b = bySound[words[i + 1].k];
      if (!a || !b) continue;
      var both = a.filter(function (p) { return b.indexOf(p) >= 0; });
      if (both.length === 1) return { party: both[0], at: words[i].at, len: words[i + 1].at + words[i + 1].w.length - words[i].at };
    }
    for (j = 0; j < words.length; j++) {
      var one = bySound[words[j].k] || (/(র|কে|ের|য়ের)$/.test(words[j].w) ? bySound[sound(words[j].w.replace(/(ের|য়ের|র|কে)$/, '')) + '|en'] : null);
      if (one && one.length === 1) return { party: one[0], at: words[j].at, len: words[j].w.length };
    }
    return null;
  }

  var ASK = {
    advice: ['advice', 'advise', 'suggestion', 'suggest', 'what should i do', 'what to do', 'how is my shop', 'how is the shop', 'how is my business', 'how is business', 'poramorsho', 'ki korbo', 'পরামর্শ', 'কী করব', 'কি করব', 'কী করা উচিত', 'কি করা উচিত', 'ব্যবসা কেমন', 'দোকান কেমন'],
    stockValue: ['stock value', 'value of stock', 'value of my stock', 'stock worth', 'worth of stock', 'স্টকের দাম', 'স্টকের মূল্য', 'মজুদের দাম', 'মজুদের মূল্য', 'মালের দাম'],
    cash: ['cash balance', 'cash in hand', 'how much cash', 'balance', 'money do i have', 'money do we have', 'koto cash', 'ব্যালেন্স', 'হাতে কত', 'কত ক্যাশ', 'ক্যাশ কত', 'কত টাকা আছে', 'ক্যাশে কত'],
    count: ['how many customers', 'how many customer', 'number of customers', 'how many suppliers', 'how many supplier', 'number of suppliers', 'কতজন গ্রাহক', 'কত জন গ্রাহক', 'গ্রাহক কতজন', 'গ্রাহক কত জন', 'কতজন সাপ্লায়ার', 'কত জন সাপ্লায়ার'],
    price: ['price', 'prices', 'rate', 'rates', 'dam koto', 'koto dam', 'দাম', 'রেট'],
    profit: ['profit', 'profits', 'loss', 'losing', 'লোকসান', 'ক্ষতি', 'margin', 'labh', 'lav', 'লাভ', 'মুনাফা'],
    restock: ['finished', 'empty', 'low on', 'কম আছে', 'কমে গেছে', 'স্টক কম', 'কী কী শেষ', 'কি কি শেষ', 'কোনটা শেষ', 'কোনগুলো শেষ', 'কোন পণ্য শেষ', 'restock', 'reorder', 'out of stock', 'stock out', 'to buy', 'do i buy', 'stock shesh', 'shesh hoye', 'স্টক শেষ', 'মজুদ শেষ', 'শেষ হয়ে', 'স্টকে নেই', 'স্টক নেই', 'কী নেই', 'কি নেই', 'run out', 'running out', 'need to buy', 'should i buy', 'should we buy', 'what to buy', 'low stock', 'running low', 'is low', 'kinte hobe', 'kinbo', 'কিনতে হবে', 'কিনব', 'কেনা দরকার', 'শেষ হবে', 'ফুরাবে', 'কী কিনব', 'কি কিনব'],
    stock: ['stock', 'left', 'remaining', 'stok', 'ache', 'achhe', 'মজুদ', 'মজুত', 'স্টক', 'আছে', 'বাকি আছে'],
    due: ['due', 'dues', 'owe', 'owes', 'baki', 'pabo', 'বাকি', 'বকেয়া', 'পাওনা', 'পাব'],
    supplierDue: ['we owe', 'i owe', 'supplier due', 'to suppliers', 'সরবরাহকারীর', 'সাপ্লায়ার', 'দেনা', 'দিতে হবে'],
    received: ['customers pay', 'customer pay', 'customers paid', 'receive', 'received', 'collected', 'collection', 'cash in', 'income', 'joma', 'peyechi', 'pelam', 'জমা', 'আদায়', 'পেয়েছি', 'পেলাম'],
    purchase: ['purchase', 'purchased', 'bought', 'buy', 'kinechi', 'kinlam', 'ক্রয়', 'কিনেছি', 'কেনা হয়েছে', 'কিনলাম', 'কিনেছে', 'কিনেছেন', 'কিনল', 'কিনলো', 'কিনলেন', 'kineche', 'kinche', 'kinse'],
    top: ['best customer', 'top customer', 'biggest customer', 'best customers', 'top customers', 'biggest customers', 'সেরা গ্রাহক', 'বড় গ্রাহক', 'সবচেয়ে বেশি কে', 'কে বেশি'],
    topProduct: ['best product', 'top product', 'best selling', 'best seller', 'sells best', 'sell best', 'sells most', 'sells the most', 'sold most', 'most sold', 'which product', 'kon product', 'kon ponno', 'beshi bikri', 'beshi chole', 'সবচেয়ে বেশি বিক্রি', 'বেশি চলে', 'কোন পণ্য'],
    compare: ['compare', 'better than', 'last week', 'trend', 'গত সপ্তাহ', 'তুলনা', 'আগের চেয়ে'],
    forecast: ['next week', 'forecast', 'expect', 'আগামী সপ্তাহ', 'সামনের সপ্তাহ', 'সম্ভাবনা'],
    check: ['mistake', 'mistakes', 'wrong', 'error', 'errors', 'problem', 'problems', 'unusual', 'check my entries', 'check the entries', 'check entries', 'check everything', 'ভুল', 'সমস্যা', 'গরমিল'],
    delivery: ['delivery', 'deliveries', 'truck', 'ডেলিভারি', 'ট্রাক', 'পৌঁছ'],
    sales: ['sale', 'sales', 'sell', 'sold', 'bikri', 'বিক্রি', 'বিক্রয়', 'বেচা', 'বেচাকেনা']
  };

  /* words of everyday sentences are never taken for a person's name ("বিক্রি" is not "Bakar") */
  var COMMON = {};
  (function () {
    var add = function (w) { plain(w).trim().split(' ').forEach(function (x) { COMMON[x] = true; }); };
    Object.keys(ASK).forEach(function (k) { ASK[k].forEach(add); });
    Object.keys(WORDS).forEach(function (k) { WORDS[k].forEach(add); });
    ('today yesterday week month year total how much many what who which should have has from paid pay gave given received deposit advance bag bags piece pieces taka cash bkash nagad rocket upay bank cheque rate each discount less and the with for ' +
      'আজ আজকে আজকের গতকাল সপ্তাহ সপ্তাহে মাস মাসে বছর বছরে মোট কত কতো কার কাকে কে কি কী টাকা টাকার বস্তা ব্যাগ পিস কেজি দিয়েছে দিয়েছেন দিল দিলেন দিলাম নিয়েছে নিয়েছেন নিল নিলেন নিলাম জমা নগদ ক্যাশ বিকাশ রকেট উপায় ব্যাংক চেক দর দরে করে আর এবং ও থেকে হলো হয়েছে করেছি পরিশোধ ছাড় কম')
      .split(' ').forEach(add);
  })();

  var MONTH_NAMES = [['january', 'jan', 'জানুয়ারি', 'জানুয়ারী'], ['february', 'feb', 'ফেব্রুয়ারি', 'ফেব্রুয়ারী'], ['march', 'মার্চ'], ['april', 'এপ্রিল'], ['may', 'মে'], ['june', 'জুন'], ['july', 'জুলাই'], ['august', 'aug', 'আগস্ট', 'আগষ্ট'],
    ['september', 'sept', 'sep', 'সেপ্টেম্বর'], ['october', 'oct', 'অক্টোবর'], ['november', 'nov', 'নভেম্বর'], ['december', 'dec', 'ডিসেম্বর']];
  /** Dates named in a question: "last 15 days", "20 December", "in November", "20/12/2026", "গত ১৫ দিন". [from, to] or null. */
  function askedDates(s, today) {
    var m, y = Number(today.slice(0, 4)), day = function (d) { return d && d <= today ? [d, d] : null; };
    if (has(s, ['day before yesterday', 'গত পরশু', 'গতপরশু'])) return day(C.addDays(today, -2));
    if ((m = /(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s))) return day(iso(m[1], m[2], m[3]));
    if ((m = /(?:^|\D)(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{4}|\d{2})(?!\d)/.exec(s))) return day(iso(m[3], m[2], m[1]));
    if ((m = /(?:last|past|goto|গত|শেষ)\s+(\d{1,3})\s*(day|din|দিন|week|soptaho|সপ্তাহ|month|mas|মাস)/.exec(s)) && Number(m[1]) > 0) {
      var n = Number(m[1]) * (/^(week|soptaho|সপ্তাহ)/.test(m[2]) ? 7 : /^(month|mas|মাস)/.test(m[2]) ? 30 : 1);
      return [C.addDays(today, -(n - 1)), today];
    }
    for (var i = 0; i < 12; i++) for (var k = 0; k < MONTH_NAMES[i].length; k++) {
      var w = nfc(MONTH_NAMES[i][k]), at = findWord(s, w);
      if (at < 0) continue;
      var before = /(\d{1,2})(?:st|nd|rd|th|ই|শে|লা|রা|ঠা)?\s*(?:of\s+)?$/.exec(s.slice(0, at)), after = /^[\u0980-\u09ff]*\s+(\d{4}|\d{1,2})(?!\d)/.exec(s.slice(at + w.length));
      if ((w === 'may' || w === 'মে') && !before && !after && !/(?:in|of|for|during)\s+$/.test(s.slice(0, at)) && !/^\s+মাস/.test(s.slice(at + w.length))) continue; // "may I", "মেমো"
      var year = after && after[1].length === 4 ? Number(after[1]) : 0, d = before ? Number(before[1]) : after && after[1].length < 3 ? Number(after[1]) : 0;
      var first = function (yy) { return yy + '-' + (i < 9 ? '0' : '') + (i + 1) + '-01'; };
      if (d) return day(iso(year || (iso(y, i + 1, d) <= today ? y : y - 1), i + 1, d));
      var yy = year || (first(y) <= today ? y : y - 1), end = monthEnd(yy, i + 1);
      return first(yy) <= today ? [first(yy), end > today ? today : end] : null;
    }
    return null;
  }

  /**
   * Understands a common shop question: { topic, range, productId, customerId, supplierId } or null.
   * "আজ কত বিক্রি হলো?" -> sales, today.   "How much does Karim owe?" -> due of that customer.
   */
  function understand(question, data, today) {
    var s = plain(question);
    if (!s.trim()) return null;
    var dates = today ? askedDates(s, today) : null;
    var range = dates ? 'dates' : has(s, ['yesterday', 'গতকাল', 'গতকালকে', 'gotokal']) ? 'yesterday'
      : has(s, ['last month', 'goto mase', 'goto mash', 'গত মাসে', 'গত মাস', 'গতমাসে']) ? 'lastmonth'
        : has(s, ['this month', 'month', 'mase', 'mashe', 'এই মাসে', 'এ মাসে', 'এই মাস', 'মাসে']) ? 'month'
          : has(s, ['this week', 'last 7 days', '7 days', 'week', 'এই সপ্তাহে', 'সপ্তাহে', '7 দিনে', '7 দিন']) ? '7'
            : has(s, ['this year', 'year', 'এই বছর', 'বছরে']) ? 'year'
              : has(s, ['total', 'all time', 'ever', 'overall', 'মোট', 'সর্বমোট', 'এ পর্যন্ত']) ? 'all'
                : has(s, ['today', 'ajke', 'aj', 'আজ', 'আজকে', 'আজকের']) ? 'today' : '';
    var prod = findProducts(s, data.products)[0], cust = findParty(s, data.customers), sup = cust ? null : findParty(s, data.suppliers);
    var topic = '';
    ['check', 'advice', 'stockValue', 'cash', 'count', 'profit', 'restock', 'forecast', 'top', 'topProduct', 'price', 'supplierDue', 'compare', 'delivery', 'due', 'received', 'purchase', 'sales', 'stock'].some(function (k) { if (has(s, ASK[k])) { topic = k; return true; } return false; });
    if (topic === 'due' && prod && !cust && !sup && has(s, ['আছে', 'stock', 'left'])) topic = 'stock'; // "কত বস্তা সিমেন্ট বাকি আছে"
    if (topic === 'cash' && (cust || sup)) topic = cust ? 'due' : 'supplierDue'; // "balance of Karim"
    if (topic === 'due' && sup) topic = 'supplierDue';
    if (topic === 'purchase' && cust) topic = 'sales'; // "how much has Karim bought?"
    if (cust && (!topic || topic === 'due') && has(s, ['pay', 'paid', 'pays', 'diyeche', 'dise', 'দিয়েছে', 'দিয়েছেন', 'পরিশোধ'])) topic = 'received'; // "how much did Karim pay?"
    if (!topic && cust) topic = 'due';
    if (!topic && sup) topic = 'supplierDue';
    if (!topic && prod) topic = 'stock';
    if (!topic) return null;
    return { topic: topic, dates: dates, range: range || (['sales', 'received', 'purchase', 'profit'].indexOf(topic) >= 0 && (cust || sup || prod) ? 'all' : topic === 'profit' ? 'month' : ['sales', 'received', 'purchase'].indexOf(topic) >= 0 ? 'today' : topic === 'top' || topic === 'topProduct' ? '30' : ''), productId: prod ? prod.productId : null, customerId: cust ? cust.party.id : null, supplierId: sup ? sup.party.id : null };
  }

  var PAID = nfc('(?:paid|pay|gave|given|deposit|advance|received|joma|dilo|dise|diyeche|জমা|দিয়েছেন|দিয়েছে|দিলেন|দিলাম|দিল|পেলাম|পেয়েছি|পরিশোধ|নগদ|ক্যাশ|cash|bkash|nagad|rocket|upay|বিকাশে|বিকাশ|রকেট|উপায়)');
  var MONEY = '\\s*(?:tk|taka|টাকা|৳)?\\s*', LESS = nfc('(?:discount|less|ছাড়|কম)');
  var PAID_BEFORE = new RegExp(PAID + MONEY + '$'), PAID_AFTER = new RegExp('^' + MONEY + PAID), LESS_BEFORE = new RegExp(LESS + MONEY + '$'), LESS_AFTER = new RegExp('^' + MONEY + LESS);
  var UNIT_WORDS = 'bags?|bosta|pieces?|pcs?|kg|kilo|cft|ton|truck|বস্তা|ব্যাগ|পিস|টি|টা|কেজি|সিএফটি|টন|ট্রাক';
  var UNIT_AFTER = new RegExp('^\\s*(?:' + nfc(UNIT_WORDS) + ')(?![a-z\u0980-\u09ff])');

  /**
   * Reads one spoken or typed line as an entry (nothing is saved, the form opens for checking):
   * "Karim 50 bag cement 520, paid 10000 bkash"  ->  { type:'sale', partyId, items:[{productId, qty, rate}], paid, method }
   * "রফিক ৫০০০ টাকা দিয়েছে নগদ"                   ->  { type:'receipt', partyId, amount, method }
   */
  function parseEntry(text, data) {
    var s = plain(text);
    if (!s.trim()) return null;
    var prods = findProducts(s, data.products);
    var cust = findParty(s, data.customers), sup = findParty(s, data.suppliers);
    // "we bought from ..." is a purchase, "Karim bought ..." is a sale to Karim
    var own = has(s, ['purchase', 'purchased', 'we bought', 'i bought', 'kinlam', 'kinechi', 'কিনলাম', 'কিনেছি', 'ক্রয়']) || / (?:bought|buy) .*from /.test(s);
    var buy = own || (!cust && has(s, ['bought', 'buy', 'কেনা'])), who = buy ? sup : (cust || sup);
    var type = prods.length ? (buy || (sup && !cust) ? 'purchase' : 'sale') : (sup && !cust ? 'payment' : 'receipt');
    if (!who && type === 'purchase') who = sup;
    var bare = who ? s.slice(0, who.at) + new Array(who.len + 1).join('#') + s.slice(who.at + who.len) : s;
    var nums = [], re = /(^|[^\d.a-z])(\d+(?:\.\d+)?)(k)?(?=$|[^\d])/g, m;
    while ((m = re.exec(bare))) nums.push({ v: Number(m[2]) * (m[3] ? 1000 : 1), at: m.index + m[1].length, end: m.index + m[0].length, used: false });
    var after = function (x) { return bare.slice(x.end, x.end + 24); }, before = function (x) { return bare.slice(Math.max(0, x.at - 24), x.at); };
    var take = function (x) { x.used = true; return x.v; };
    var isQty = function (x) { return UNIT_AFTER.test(after(x)); };
    var first = function (test) { var hit = null; nums.some(function (x) { if (!x.used && !isQty(x) && test(x)) { hit = take(x); return true; } return false; }); return hit; };

    // money paid now: "paid 10000" first, then "10000 paid"
    var paid = first(function (x) { return PAID_BEFORE.test(before(x)); });
    if (paid == null) paid = first(function (x) { return PAID_AFTER.test(after(x)); });
    var discount = first(function (x) { return LESS_BEFORE.test(before(x)); });
    if (discount == null) discount = first(function (x) { return LESS_AFTER.test(after(x)); });

    // quantities: "50 bag cement" or "cement 50 bag"; whatever way the first one is said counts for all
    var free = function () { return nums.filter(function (x) { return !x.used; }); };
    var said = nums.filter(function (x) { return !x.used && isQty(x); });
    var lead = prods.length ? (said.length ? said[0].at < prods[0].at : free().some(function (x) { return x.at < prods[0].at; })) : false;
    var items = prods.map(function (p) { return { productId: p.productId, qty: null, rate: null, at: p.at, end: p.at + p.len, q: null }; });
    items.forEach(function (it, i) {
      var lo = i ? items[i - 1].end : 0, hi = i + 1 < items.length ? items[i + 1].at : bare.length;
      var spot = free().filter(function (x) { return lead ? x.at >= lo && x.at < it.at : x.at >= it.end && x.at < hi; });
      var q = spot.filter(isQty)[0] || (lead ? spot[spot.length - 1] : spot[0]);
      if (!q && !lead) q = free().filter(function (x) { return x.at >= lo && x.at < it.at && isQty(x); })[0];
      if (q) { it.qty = take(q); it.q = q; }
    });
    // rates: the first free number after the product, before the next product (or its quantity)
    items.forEach(function (it, i) {
      var next = items[i + 1], hi = next ? (next.q && next.q.at > it.end ? Math.min(next.at, next.q.at) : next.at) : bare.length;
      var r = free().filter(function (x) { return x.at >= Math.min(it.at, it.q ? it.q.at : it.at) && x.at < hi && !isQty(x); })[0];
      if (r) it.rate = take(r);
    });
    items = items.map(function (it) { return { productId: it.productId, qty: it.qty, rate: it.rate }; });
    var method = '';
    if (has(s, ['bkash', 'b kash', 'বিকাশ'])) method = 'bkash';
    else if (has(s, ['nagad'])) method = 'nagad';
    else if (has(s, ['rocket', 'রকেট'])) method = 'rocket';
    else if (has(s, ['upay', 'উপায়'])) method = 'upay';
    else if (has(s, ['bank', 'ব্যাংক'])) method = 'bank';
    else if (has(s, ['cheque', 'check', 'চেক'])) method = 'cheque';
    else if (has(s, ['cash', 'নগদ', 'ক্যাশ'])) method = 'cash';
    if (!items.length) {
      if (paid == null) { var one = nums.filter(function (x) { return !x.used; })[0]; paid = one ? one.v : null; }
      if (paid == null || !who) return who || paid != null ? { type: type, partyId: who ? who.party.id : null, partyName: who ? who.party.name : '', items: [], amount: paid, paid: paid, method: method || 'cash', discount: null, complete: false } : null;
      return { type: type, partyId: who.party.id, partyName: who.party.name, items: [], amount: paid, paid: paid, method: method || 'cash', discount: null, complete: true };
    }
    return {
      type: type, partyId: who ? who.party.id : null, partyName: who ? who.party.name : '', items: items, paid: paid, amount: null, discount: discount, method: method || 'cash',
      complete: !!who && items.every(function (it) { return it.qty > 0; })
    };
  }

  /* ---------- today's to-do list (made on the device, no internet needed) ---------- */

  var lastList = null; // the dashboard asks again on every visit: the same data gives the same answer at once
  function todayList(data, today) {
    if (data.frozen && lastList && lastList.data === data && lastList.today === today) return lastList.list;
    var plan = restockPlan(data, today).filter(function (x) { return x.need; });
    var rem = reminderList(data, today).filter(function (x) { return x.ready; });
    var del = deliveries(data).filter(function (x) { return x.status !== 'done' && x.date <= today; });
    var closed = active(data.settings).some(function (r) { return r.id === closingId(today); });
    var list = { restock: plan, reminders: rem, deliveries: del, checks: checkEntries(data, today), closed: closed, trend: trend(data, today) };
    if (data.frozen) lastList = { data: data, today: today, list: list };
    return list;
  }

  /* ---------- advice for the shop (made on the device: free, offline, only the shop's own figures) ---------- */

  var lastAdvice = null;
  /** { sales, bills, profit, trend, items: [{ type, ...figures }] }, the most important first. The words are added by the page. */
  function shopAdvice(data, today) {
    if (data.frozen && lastAdvice && lastAdvice.data === data && lastAdvice.today === today) return lastAdvice.advice;
    var from = C.addDays(today, -29), plan = restockPlan(data, today), rep = profitReport(data, from, today), st = C.dashboardStats(data, today), tr = trend(data, today);
    var cm = costMap(data), pm = byId(active(data.products)), items = [];
    var add = function (weight, type, x) { x.type = type; x.weight = weight; items.push(x); };
    var cost = function (list) { return fromU(list.reduce(function (a, r) { return a + toU(r.cost); }, 0)); };

    var out = plan.filter(function (r) { return r.isOut; }), low = plan.filter(function (r) { return r.need && !r.isOut; });
    if (out.length) add(out.some(function (r) { return r.perDay > 0; }) ? 100 : 80, 'out', { list: out, cost: cost(out) });
    if (low.length) add(90, 'low', { list: low, cost: cost(low) });

    var dues = reminderList(data, today), ready = dues.filter(function (x) { return x.ready; });
    var top = (ready.length ? ready : dues).slice().sort(function (a, b) { return b.due - a.due; })[0];
    if (top) add(ready.length ? 85 : 45, 'due', { customer: top.customer, due: top.due, days: top.oldestDays, total: st.customerDue });
    var over = dues.filter(function (x) { return Number(x.customer.creditLimit) > 0 && x.due > Number(x.customer.creditLimit); }).sort(function (a, b) { return b.due - a.due; })[0];
    if (over) add(75, 'limit', { customer: over.customer, due: over.due, limit: Number(over.customer.creditLimit) });

    // prices: what was really taken for one unit, or the price in the product list when nothing was sold
    var sold = byProduct(rep), loss = null, thin = null;
    Object.keys(pm).forEach(function (id) {
      var x = sold[id], c = unitCost(cm, id), rate = x && x.qty > 0 ? C.round2(x.sales / x.qty) : Number(pm[id].sellRate) || 0;
      if (c == null || !(c > 0) || !(rate > 0)) return;
      if (rate < c && (!loss || c - rate > loss.cost - loss.rate)) loss = { productId: id, rate: rate, cost: c };
      else if (x && rate >= c && x.margin < 3 && (!thin || x.margin < thin.margin)) thin = { productId: id, margin: x.margin, profit: x.profit, sales: x.sales };
    });
    if (loss) add(88, 'loss', loss);
    if (thin) add(50, 'thin', thin);
    if (rep.noCost.length) add(60, 'cost', { ids: rep.noCost.filter(function (id) { return pm[id]; }) });

    // regular customers who stopped coming
    var quiet = active(data.customers).map(function (c) {
      var docs = C.docsOf(data, 'customer', c.id), last = docs.reduce(function (a, s) { return s.date > a ? s.date : a; }, '');
      return { customer: c, bills: docs.length, last: last, days: last ? C.daysBetween(last, today) : 0 };
    }).filter(function (x) { return x.bills >= 2 && x.days > 30 && x.days <= 365; }).sort(function (a, b) { return b.bills - a.bills || a.days - b.days; });
    if (tr.change != null && tr.change <= -20) add(70, 'down', { change: -tr.change, last7: tr.last7, prev7: tr.prev7, quiet: quiet.slice(0, 3) });
    else if (quiet.length) add(55, 'quiet', quiet[0]);

    var owe = active(data.suppliers).map(function (s) { return { supplier: s, due: C.supplierSummary(s, data).due }; }).filter(function (x) { return x.due > 0; }).sort(function (a, b) { return b.due - a.due; })[0];
    if (owe) add(65, st.cashBalance >= owe.due ? 'pay' : 'paylow', { supplier: owe.supplier, due: owe.due, cash: st.cashBalance });

    var bought = {};
    active(data.purchases).forEach(function (p) { (p.items || []).forEach(function (it) { if (!bought[it.productId] || p.date > bought[it.productId]) bought[it.productId] = p.date; }); });
    var slow = plan.filter(function (r) { return r.urgency === 'idle' && (!bought[r.productId] || bought[r.productId] < from); })
      .map(function (r) { return { productId: r.productId, value: C.productStock(pm[r.productId], data).value }; }).filter(function (x) { return x.value > 0; }).sort(function (a, b) { return b.value - a.value; })[0];
    if (slow) add(40, 'slow', slow);

    var odd = checkEntries(data, today).length, wait = deliveries(data).filter(function (x) { return x.status !== 'done' && x.date <= today; });
    if (odd) add(78, 'check', { count: odd });
    if (wait.length) add(82, 'deliver', { count: wait.length, customer: wait[0].customer, date: wait[0].date });
    if (!active(data.sales).length) add(95, 'start', {});
    var best = rep.byProduct[0];
    if (best && best.sales > 0 && pm[best.productId]) add(20, 'best', { productId: best.productId, sales: best.sales, share: pct(best.sales, rep.sales) });

    items.sort(function (a, b) { return b.weight - a.weight; });
    var advice = { sales: rep.billed, bills: rep.count, profit: rep.profit, trend: tr, items: items.slice(0, 6) };
    if (data.frozen) lastAdvice = { data: data, today: today, advice: advice };
    return advice;
  }
  function byProduct(rep) { var m = {}; rep.byProduct.forEach(function (x) { m[x.productId] = x; }); return m; }

  /* ---------- a supplier's bill, read from its text (copied from the photo, or typed) ---------- */

  /**
   * One product per line, in any order: "1  Cement  50 bag  520  26,000". A line is sure when quantity x rate gives its amount.
   * Text copied from a photo sometimes comes column by column; that is read too.
   */
  function parseBill(text, data) {
    var lines = String(text || '').split(/\r?\n/).map(plain).filter(function (l) { return l.trim(); });
    var near = function (a, b) { return Math.abs(a - b) <= Math.max(1, b * 0.002); };
    var numbers = function (l) {
      var list = [], re = /\d+(?:\.\d+)?/g, m;
      while ((m = re.exec(l))) {
        var next = l.slice(m.index + m[0].length);
        if (m[0].replace(/\..*/, '').length >= 9 || /^\s*(?:mm|মিমি|মি\.মি|grade|%)/.test(next)) continue; // phone numbers and sizes
        list.push({ v: Number(m[0]), qty: UNIT_AFTER.test(next) });
      }
      return list;
    };
    var three = function (n) { // quantity x rate = amount
      for (var pass = 0; pass < 2; pass++) for (var k = n.length - 1; k > 1; k--) for (var j = k - 1; j > 0; j--) for (var i = j - 1; i >= 0; i--) {
        if (!pass && (n[i].v <= 1 || n[j].v <= 1)) continue;
        if (n[i].v > 0 && n[j].v > 0 && near(n[i].v * n[j].v, n[k].v)) return [n[i], n[j]];
      }
      return null;
    };
    var buy = function (id) { var p = (data.products || []).filter(function (x) { return x.id === id; })[0], c = p ? unitCost(costMap(data), id) : null; return c || (p && Number(p.buyRate)) || 0; };
    var off = function (rate, usual) { return usual > 0 && rate > 0 ? Math.abs(Math.log(rate / usual)) : 9; };
    var out = { supplier: '', date: '', items: [], total: null, paid: null, readers: [] }, bare = [], loose = [];
    var sup = findParty(' ' + lines.slice(0, 8).join(' ') + ' ', data.suppliers);
    if (sup) out.supplier = sup.party.name;

    lines.forEach(function (l) {
      var d = /(?:^|\D)(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{4}|\d{2})(?!\d)/.exec(l), hit = findProducts(l, data.products)[0];
      if (d && !hit) { if (!out.date) out.date = iso(d[3], d[2], d[1]); return; }
      var n = numbers(l), last = n.length ? n[n.length - 1].v : null;
      // the shop's name and what it deals in ("Rahman Cement Traders", "Rod, cement and bricks seller") are not goods on the bill
      if (hit && n.length < 2 && ((sup && findParty(' ' + l + ' ', [sup.party])) || findProducts(l, data.products).length > 1 || has(l, ['traders', 'trader', 'enterprise', 'store', 'stores', 'hardware', 'agency', 'dealer', 'seller', 'ট্রেডার্স', 'ট্রেডিং', 'এন্টারপ্রাইজ', 'স্টোর', 'হার্ডওয়্যার', 'এজেন্সি', 'ডিলার', 'বিক্রেতা']))) return;
      if (!hit && has(l, ['total', 'মোট', 'সর্বমোট', 'টোটাল'])) { if (last != null) out.total = last; return; }
      if (!hit && has(l, ['paid', 'advance', 'joma', 'জমা', 'পরিশোধ'])) { if (last != null) out.paid = last; return; }
      if (!hit && has(l, ['due', 'balance', 'বাকি', 'phone', 'mobile', 'মোবাইল', 'bill no', 'invoice', 'memo'])) return;
      var t3 = three(n), usual = hit ? buy(hit.productId) : 0, qty = null, rate = null;
      if (!hit && !t3) { if (n.length && !/[a-z\u0980-\u09ff]{3}/.test(l)) loose = loose.concat(n); return; }
      if (t3) {
        var swap = t3[1].qty || (!t3[0].qty && off(t3[0].v, usual) < off(t3[1].v, usual)); // the price is the one near the usual price
        qty = t3[swap ? 1 : 0].v; rate = t3[swap ? 0 : 1].v;
      } else {
        if (n.length > 2 && !n[0].qty && n[0].v <= 50 && /^\s*\d/.test(l)) n = n.slice(1); // the line number
        var q = n.filter(function (x) { return x.qty; })[0] || n[0], r = n.filter(function (x) { return x !== q; })[0];
        qty = q ? q.v : null; rate = r ? r.v : null;
        if (rate && qty && off(rate / qty, usual) < off(rate, usual) && off(rate / qty, usual) < 0.4) rate = C.round2(rate / qty); // only the amount was written
      }
      var item = { productId: hit ? hit.productId : '', name: l.replace(/[\d.\/\-=x×*@৳]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80), qty: qty, rate: rate, sure: !!(hit && t3), other: null };
      if (hit && !n.length) bare.push(item);
      out.items.push(item);
    });
    if (bare.length && loose.length >= bare.length * 2) { // column by column: all quantities, then all rates, then all amounts
      var c = bare.length, at = -1;
      for (var o = 0; at < 0 && o + 3 * c <= loose.length; o++) if (bare.every(function (x, i) { return loose[o + i].v > 0 && near(loose[o + i].v * loose[o + c + i].v, loose[o + 2 * c + i].v); })) at = o;
      if (at >= 0) bare.forEach(function (x, i) { x.qty = loose[at + i].v; x.rate = loose[at + c + i].v; x.sure = true; });
    }
    out.linesTotal = fromU(out.items.reduce(function (s, x) { return s + C.lineUnits(x.qty || 0, x.rate || 0); }, 0));
    out.totalMatches = out.total != null && Math.abs(out.total - out.linesTotal) < 1;
    out.readable = out.items.length > 0;
    return out;
  }

  /**
   * The facts the online AI may see: totals, products and customer names with what they owe.
   * Never phone numbers, addresses, notes, transaction IDs or accounts.
   */
  var STATUS = { out: 'OUT OF STOCK - must be bought', now: 'very low - buy now', soon: 'buy soon', ok: 'enough', idle: 'in stock, no sale in 30 days' };
  function factSheet(data, today, names) {
    names = names || { product: function (p) { return p.name_en || p.name_bn; } };
    var pm = byId(data.products), cm = byId(data.customers), sm = byId(data.suppliers);
    var pn = function (id) { return pm[id] ? names.product(pm[id]) : '?'; };
    var period = function (range) {
      var r = rangeDates(range, today); if (range === 'all') r = dataSpan(data, today);
      var x = profitReport(data, r[0], r[1]);
      return { from: r[0], to: r[1], bills: x.count, sales_total: x.billed, goods_profit: x.profit, margin_percent: x.margin, money_received: x.received, purchases: x.purchases };
    };
    var p30 = profitReport(data, C.addDays(today, -29), today), st = C.dashboardStats(data, today);
    return {
      today: today, currency: 'BDT (Taka)',
      periods: { today: period('today'), yesterday: period('yesterday'), last_7_days: period('7'), this_month: period('month'), last_month: period('lastmonth'), all_time: period('all') },
      trend: trend(data, today),
      daily_sales_last_14_days: C.dailySeries(data, today, 14).map(function (d) { return { date: d.date, sales: d.sales }; }),
      products: restockPlan(data, today).map(function (r) {
        var s = p30.byProduct.filter(function (x) { return x.productId === r.productId; })[0];
        return { name: pn(r.productId), unit: r.unit, stock: r.current, sold_per_day: r.perDay, days_left: r.daysLeft, status: STATUS[r.urgency], suggested_purchase: r.qty, last_buy_rate: r.rate, sell_rate: (pm[r.productId] || {}).sellRate || 0, sold_last_30_days: s ? s.qty : 0, profit_last_30_days: s ? s.profit : 0 };
      }),
      customer_dues_total: st.customerDue, customers_with_due: st.dueCustomers,
      customers_owing: reminderList(data, today).sort(function (a, b) { return b.due - a.due; }).slice(0, 40).map(function (x) { return { name: x.customer.name, due: x.due, oldest_bill_days: x.oldestDays, reminded_on: x.remindedOn || null }; }),
      best_customers_last_30_days: p30.byCustomer.slice(0, 10).map(function (x) { return { name: cm[x.customerId] ? cm[x.customerId].name : '?', bills: x.bills, bought: x.billed, profit: x.profit }; }),
      suppliers_we_owe: active(data.suppliers).map(function (s) { return { name: s.name, due: C.supplierSummary(s, data).due }; }).filter(function (x) { return x.due > 0; }).slice(0, 30),
      money_by_method_last_30_days: moneyByMethod(data, C.addDays(today, -29), today).filter(function (x) { return x.in || x.out; }).map(function (x) { return { method: x.method, in: x.in, out: x.out }; }),
      stock_value: st.stockValue, supplier_due_total: st.supplierDue,
      deliveries_waiting: deliveries(data).filter(function (x) { return x.status !== 'done'; }).length,
      possible_mistakes: checkEntries(data, today).slice(0, 10).map(function (x) { return { type: x.type, ref: x.doc.no, date: x.doc.date, product: x.productId ? pn(x.productId) : undefined, party: (cm[x.doc.customerId] || sm[x.doc.supplierId] || {}).name }; })
    };
  }

  return {
    METHODS: METHODS, WALLETS: WALLETS, DELIVERY: DELIVERY,
    split: split, rangeDates: rangeDates, dataSpan: dataSpan, costMap: costMap, unitCost: unitCost, profitReport: profitReport, profitSeries: profitSeries, trend: trend,
    moneyByMethod: moneyByMethod, closingId: closingId, cashClosing: cashClosing, restockPlan: restockPlan, shopAdvice: shopAdvice, onlyParty: onlyParty, boughtOf: boughtOf, parseBill: parseBill,
    waNumber: waNumber, reminderList: reminderList, creditCheck: creditCheck, usualItems: usualItems, deliveries: deliveries,
    cleanTrx: cleanTrx, trxUsedBy: trxUsedBy, checkEntries: checkEntries, parsePaymentSms: parsePaymentSms, partyByPhone: partyByPhone,
    findParty: findParty, findProducts: findProducts, understand: understand, parseEntry: parseEntry, todayList: todayList, factSheet: factSheet, plain: plain
  };
});
