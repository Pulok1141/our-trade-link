/*!
 * Our Trade Link — Calculation Engine
 * Pure functions only (no DOM, no storage). Shared by the browser app and the Node test-suite.
 * All money is calculated in integer paisa (1/100 Taka) and all quantities in 1/100 units,
 * so totals never suffer from floating-point drift (e.g. 0.1 + 0.2).
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.OTLCalc = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var DP = 2;
  var SCALE = 100;

  /* ---------- numbers ---------- */

  var BN_DIGITS = '০১২৩৪৫৬৭৮৯';

  /** Convert Bangla digits to English digits and strip commas/currency. */
  function normalizeDigits(value) {
    return String(value == null ? '' : value).replace(/[০-৯]/g, function (d) {
      return String(BN_DIGITS.indexOf(d));
    });
  }

  /** Parse user input ("১,২৫০.৫০", "1,250.5", 1250.5) to a finite number (NaN if invalid). */
  function parseNumber(value) {
    if (typeof value === 'number') return isFinite(value) ? value : NaN;
    var s = normalizeDigits(value).replace(/[,\s৳]/g, '').replace(/tk|taka|টাকা/gi, '');
    if (s === '' || s === '-' || s === '.') return NaN;
    if (!/^-?\d*\.?\d*$/.test(s)) return NaN;
    var n = Number(s);
    return isFinite(n) ? n : NaN;
  }

  /** Number -> integer units of 1/100 (rounded half-up, without float error: 1.005 -> 101). */
  function toUnits(value) {
    var x = typeof value === 'number' ? value : parseNumber(value);
    if (!isFinite(x)) return 0;
    var s = String(x);
    if (s.indexOf('e') !== -1 || s.indexOf('E') !== -1) return Math.round(x * SCALE);
    var neg = x < 0;
    var u = Math.round(Number((neg ? s.slice(1) : s) + 'e' + DP));
    return neg ? -u : u;
  }

  function fromUnits(units) {
    var v = units / SCALE;
    return v === 0 ? 0 : v; // avoid -0
  }

  /** Round any number to 2 decimals accurately. */
  function round2(value) {
    return fromUnits(toUnits(value));
  }

  /** qty x rate, exact to the paisa. Both inputs are taken at 2-decimal precision. */
  function lineUnits(qty, rate) {
    var q = toUnits(qty);
    var r = toUnits(rate);
    var raw = q * r; // in 1/10000 units, exact integer
    var neg = raw < 0;
    var u = Math.floor((Math.abs(raw) + 50) / 100); // half-up
    return neg ? -u : u;
  }

  function lineAmount(qty, rate) {
    return fromUnits(lineUnits(qty, rate));
  }

  /* ---------- record helpers ---------- */

  function active(list) {
    var out = [];
    if (!list) return out;
    for (var i = 0; i < list.length; i++) if (list[i] && !list[i].deleted) out.push(list[i]);
    return out;
  }

  function byDateAsc(a, b) {
    if (a.date !== b.date) return a.date < b.date ? -1 : 1;
    return (a.createdAt || 0) - (b.createdAt || 0);
  }

  function byDateDesc(a, b) {
    return -byDateAsc(a, b);
  }

  /* ---------- speed: one pass over the records, then every customer, supplier and product is a quick look-up ---------- */

  var indexes = typeof WeakMap === 'function' ? new WeakMap() : null;

  /**
   * The app's own data copy (store snapshot, marked "frozen": it is replaced, never changed) is sorted once
   * by customer, supplier and product. Lists with thousands of bills then open without delay.
   * Any other data object is simply read from start to end every time.
   */
  function indexOf(data) {
    if (!indexes || !data || !data.frozen) return null;
    var ix = indexes.get(data);
    if (ix) return ix;
    ix = { docs: { customer: {}, supplier: {} }, pays: { customer: {}, supplier: {} }, flow: {} };
    var add = function (map, key, rec) { if (key == null) return; (map[key] || (map[key] = [])).push(rec); };
    var flowOf = function (id) { return ix.flow[id] || (ix.flow[id] = { purchased: 0, sold: 0, adjusted: 0, purchaseCost: 0 }); };
    var i, j, list, its;
    list = active(data.sales);
    for (i = 0; i < list.length; i++) {
      add(ix.docs.customer, list[i].customerId, list[i]);
      its = list[i].items || [];
      for (j = 0; j < its.length; j++) flowOf(its[j].productId).sold += toUnits(its[j].qty);
    }
    list = active(data.purchases);
    for (i = 0; i < list.length; i++) {
      add(ix.docs.supplier, list[i].supplierId, list[i]);
      its = list[i].items || [];
      for (j = 0; j < its.length; j++) {
        var fl = flowOf(its[j].productId);
        fl.purchased += toUnits(its[j].qty);
        fl.purchaseCost += lineUnits(its[j].qty, its[j].rate);
      }
    }
    list = active(data.payments);
    for (i = 0; i < list.length; i++) if (ix.pays[list[i].partyType]) add(ix.pays[list[i].partyType], list[i].partyId, list[i]);
    list = active(data.adjustments);
    for (i = 0; i < list.length; i++) flowOf(list[i].productId).adjusted += toUnits(list[i].qty);
    indexes.set(data, ix);
    return ix;
  }

  /** This party's bills (sales of a customer, purchases from a supplier). */
  function docsOf(data, kind, partyId) {
    var ix = indexOf(data);
    if (ix) return ix.docs[kind][partyId] || [];
    var key = kind === 'supplier' ? 'supplierId' : 'customerId';
    return active(kind === 'supplier' ? data.purchases : data.sales).filter(function (d) { return d[key] === partyId; });
  }

  /** This party's separate payments. */
  function paysOf(data, kind, partyId) {
    var ix = indexOf(data);
    if (ix) return ix.pays[kind][partyId] || [];
    return active(data.payments).filter(function (p) { return p.partyType === kind && p.partyId === partyId; });
  }

  /* ---------- invoices (sales & purchases share the same shape) ---------- */

  /**
   * doc = { items:[{productId, qty, rate}], discount, charges, paid }
   * returns { subtotal, discount, charges, total, paid, due, extraPaid, qtyByProduct }
   * due = total - paid. If the customer paid more than this bill, due is 0 and extraPaid > 0
   * (the extra automatically reduces the party's previous due in the ledger).
   */
  function invoiceUnits(doc) {
    var items = (doc && doc.items) || [];
    var sub = 0;
    var qtyByProduct = {};
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      if (!it) continue;
      sub += lineUnits(it.qty, it.rate);
      if (it.productId) qtyByProduct[it.productId] = (qtyByProduct[it.productId] || 0) + toUnits(it.qty);
    }
    var discount = toUnits(doc && doc.discount);
    var charges = toUnits(doc && doc.charges);
    var total = sub - discount + charges;
    var paid = toUnits(doc && doc.paid);
    var balance = total - paid;
    return {
      subtotal: sub,
      discount: discount,
      charges: charges,
      total: total,
      paid: paid,
      balance: balance,
      due: balance > 0 ? balance : 0,
      extraPaid: balance < 0 ? -balance : 0,
      qtyByProduct: qtyByProduct
    };
  }

  function invoiceTotals(doc) {
    var u = invoiceUnits(doc);
    var q = {};
    for (var k in u.qtyByProduct) q[k] = fromUnits(u.qtyByProduct[k]);
    return {
      subtotal: fromUnits(u.subtotal),
      discount: fromUnits(u.discount),
      charges: fromUnits(u.charges),
      total: fromUnits(u.total),
      paid: fromUnits(u.paid),
      balance: fromUnits(u.balance),
      due: fromUnits(u.due),
      extraPaid: fromUnits(u.extraPaid),
      qtyByProduct: q
    };
  }

  /* ---------- stock ---------- */

  /**
   * Live stock of one product. Never stored — always derived from the ledger:
   * current = opening + purchased - sold + adjustments
   */
  function productStockUnits(product, data) {
    var id = product.id;
    var purchased = 0, sold = 0, adjusted = 0, purchaseCost = 0;
    var ix = indexOf(data);
    if (ix) {
      var fl = ix.flow[id];
      if (fl) { purchased = fl.purchased; sold = fl.sold; adjusted = fl.adjusted; purchaseCost = fl.purchaseCost; }
    } else {
      var purchases = active(data.purchases);
      for (var i = 0; i < purchases.length; i++) {
        var its = purchases[i].items || [];
        for (var j = 0; j < its.length; j++) {
          if (its[j].productId === id) {
            purchased += toUnits(its[j].qty);
            purchaseCost += lineUnits(its[j].qty, its[j].rate);
          }
        }
      }
      var sales = active(data.sales);
      for (i = 0; i < sales.length; i++) {
        var sits = sales[i].items || [];
        for (j = 0; j < sits.length; j++) if (sits[j].productId === id) sold += toUnits(sits[j].qty);
      }
      var adj = active(data.adjustments);
      for (i = 0; i < adj.length; i++) if (adj[i].productId === id) adjusted += toUnits(adj[i].qty);
    }
    var opening = toUnits(product.openingStock);
    var current = opening + purchased - sold + adjusted;
    // weighted average purchase cost per unit (paisa); falls back to the product's buy rate
    var avgCost = purchased > 0 ? Math.round((purchaseCost * SCALE) / purchased) : toUnits(product.buyRate);
    var value = current > 0 ? lineUnits(fromUnits(current), fromUnits(avgCost)) : 0;
    var low = toUnits(product.lowStock);
    return {
      opening: opening, purchased: purchased, sold: sold, adjusted: adjusted, current: current,
      avgCost: avgCost, value: value, isLow: low > 0 && current <= low && (opening !== 0 || purchased !== 0 || sold !== 0 || adjusted !== 0), isNegative: current < 0,
      isOut: current <= 0 // nothing left (or never bought yet)
    };
  }

  function productStock(product, data) {
    var u = productStockUnits(product, data);
    return {
      opening: fromUnits(u.opening), purchased: fromUnits(u.purchased), sold: fromUnits(u.sold),
      adjusted: fromUnits(u.adjusted), current: fromUnits(u.current), avgCost: fromUnits(u.avgCost),
      value: fromUnits(u.value), isLow: u.isLow, isNegative: u.isNegative, isOut: u.isOut
    };
  }

  /** Stock for every active product, keyed by product id. */
  function stockMap(data) {
    var map = {};
    var products = active(data.products);
    for (var i = 0; i < products.length; i++) map[products[i].id] = productStock(products[i], data);
    return map;
  }

  /* ---------- parties (customers & suppliers) ---------- */

  /**
   * kind: 'customer' | 'supplier'
   * totalBill = sum of invoice totals; totalPaid = paid on invoices + separate payments
   * due = openingDue + totalBill - totalPaid   (negative = advance)
   */
  function partySummaryUnits(party, data, kind) {
    var docs = docsOf(data, kind, party.id);
    var bill = 0, paidOnBills = 0, discount = 0, count = 0, lastDate = '';
    for (var i = 0; i < docs.length; i++) {
      var t = invoiceUnits(docs[i]);
      bill += t.total;
      paidOnBills += t.paid;
      discount += t.discount;
      count++;
      if (docs[i].date > lastDate) lastDate = docs[i].date;
    }
    var payments = 0, paymentCount = 0;
    var pays = paysOf(data, kind, party.id);
    for (i = 0; i < pays.length; i++) {
      payments += toUnits(pays[i].amount);
      paymentCount++;
      if (pays[i].date > lastDate) lastDate = pays[i].date;
    }
    var opening = toUnits(party.openingDue);
    var paid = paidOnBills + payments;
    var balance = opening + bill - paid;
    return {
      openingDue: opening, totalBill: bill, paidOnBills: paidOnBills, payments: payments,
      totalPaid: paid, balance: balance, due: balance > 0 ? balance : 0, advance: balance < 0 ? -balance : 0,
      discount: discount, invoiceCount: count, paymentCount: paymentCount, lastDate: lastDate
    };
  }

  function partySummary(party, data, kind) {
    var u = partySummaryUnits(party, data, kind);
    return {
      openingDue: fromUnits(u.openingDue), totalBill: fromUnits(u.totalBill), paidOnBills: fromUnits(u.paidOnBills),
      payments: fromUnits(u.payments), totalPaid: fromUnits(u.totalPaid), balance: fromUnits(u.balance),
      due: fromUnits(u.due), advance: fromUnits(u.advance), discount: fromUnits(u.discount),
      invoiceCount: u.invoiceCount, paymentCount: u.paymentCount, lastDate: u.lastDate
    };
  }

  function customerSummary(c, data) { return partySummary(c, data, 'customer'); }
  function supplierSummary(s, data) { return partySummary(s, data, 'supplier'); }

  /**
   * Chronological ledger with running balance.
   * rows: { type:'opening'|'sale'|'purchase'|'payment', date, ref, debit, credit, balance, doc }
   * debit increases what the party owes, credit decreases it.
   */
  function partyLedger(party, data, kind) {
    var rows = [];
    var docs = docsOf(data, kind, party.id);
    for (var i = 0; i < docs.length; i++) {
      var t = invoiceUnits(docs[i]);
      rows.push({ type: kind === 'supplier' ? 'purchase' : 'sale', date: docs[i].date, createdAt: docs[i].createdAt || 0,
        ref: docs[i].no || '', debitU: t.total, creditU: t.paid, doc: docs[i] });
    }
    var pays = paysOf(data, kind, party.id);
    for (i = 0; i < pays.length; i++) {
      var p = pays[i];
      rows.push({ type: 'payment', date: p.date, createdAt: p.createdAt || 0, ref: p.no || '',
        debitU: 0, creditU: toUnits(p.amount), doc: p });
    }
    rows.sort(byDateAsc);
    var opening = toUnits(party.openingDue);
    if (opening !== 0) {
      rows.unshift({ type: 'opening', date: '', createdAt: 0, ref: '', debitU: opening > 0 ? opening : 0,
        creditU: opening < 0 ? -opening : 0, doc: null });
    }
    var bal = 0;
    for (i = 0; i < rows.length; i++) {
      bal += rows[i].debitU - rows[i].creditU;
      rows[i].debit = fromUnits(rows[i].debitU);
      rows[i].credit = fromUnits(rows[i].creditU);
      rows[i].balance = fromUnits(bal);
    }
    return rows;
  }

  /* ---------- dashboard ---------- */

  function dashboardStats(data, today) {
    var sales = active(data.sales);
    var purchases = active(data.purchases);
    var pays = active(data.payments);
    var products = active(data.products);
    var s = {
      salesTotal: 0, salesPaid: 0, salesCount: 0, salesDiscount: 0,
      purchaseTotal: 0, purchasePaid: 0, purchaseCount: 0,
      receivedPayments: 0, paidPayments: 0, receiptCount: 0, paymentOutCount: 0,
      todaySales: 0, todayCount: 0, todayReceived: 0, todayPurchase: 0
    };
    var i, t;
    for (i = 0; i < sales.length; i++) {
      t = invoiceUnits(sales[i]);
      s.salesTotal += t.total; s.salesPaid += t.paid; s.salesDiscount += t.discount; s.salesCount++;
      if (sales[i].date === today) { s.todaySales += t.total; s.todayCount++; s.todayReceived += t.paid; }
    }
    for (i = 0; i < purchases.length; i++) {
      t = invoiceUnits(purchases[i]);
      s.purchaseTotal += t.total; s.purchasePaid += t.paid; s.purchaseCount++;
      if (purchases[i].date === today) s.todayPurchase += t.total;
    }
    for (i = 0; i < pays.length; i++) {
      var amt = toUnits(pays[i].amount);
      if (pays[i].partyType === 'customer') {
        s.receivedPayments += amt; s.receiptCount++;
        if (pays[i].date === today) s.todayReceived += amt;
      } else if (pays[i].partyType === 'supplier') {
        s.paidPayments += amt; s.paymentOutCount++;
      }
    }
    var customerDue = 0, customerAdvance = 0, dueCustomers = 0;
    var customers = active(data.customers);
    for (i = 0; i < customers.length; i++) {
      var cs = partySummaryUnits(customers[i], data, 'customer');
      customerDue += cs.due; customerAdvance += cs.advance; if (cs.due > 0) dueCustomers++;
    }
    var supplierDue = 0, supplierAdvance = 0;
    var suppliers = active(data.suppliers);
    for (i = 0; i < suppliers.length; i++) {
      var ss = partySummaryUnits(suppliers[i], data, 'supplier');
      supplierDue += ss.due; supplierAdvance += ss.advance;
    }
    var stockByCategory = {}, stockValue = 0, lowStock = [];
    for (i = 0; i < products.length; i++) {
      var st = productStockUnits(products[i], data);
      var cat = products[i].category || 'other';
      stockByCategory[cat] = (stockByCategory[cat] || 0) + st.current;
      stockValue += st.value;
      if (st.isLow || st.isNegative) lowStock.push(products[i].id);
    }
    var received = s.salesPaid + s.receivedPayments;
    var paidOut = s.purchasePaid + s.paidPayments;
    var catOut = {};
    for (var c in stockByCategory) catOut[c] = fromUnits(stockByCategory[c]);
    return {
      cementStock: fromUnits(stockByCategory.cement || 0),
      stockByCategory: catOut,
      stockValue: fromUnits(stockValue),
      lowStock: lowStock,
      totalSales: fromUnits(s.salesTotal),
      totalSalesDiscount: fromUnits(s.salesDiscount),
      salesCount: s.salesCount,
      totalPurchase: fromUnits(s.purchaseTotal),
      purchaseCount: s.purchaseCount,
      receiptCount: s.receiptCount,
      paymentOutCount: s.paymentOutCount,
      totalTransactions: s.salesCount + s.purchaseCount + s.receiptCount + s.paymentOutCount,
      totalReceived: fromUnits(received),
      totalPaidOut: fromUnits(paidOut),
      cashBalance: fromUnits(received - paidOut),
      customerDue: fromUnits(customerDue),
      customerAdvance: fromUnits(customerAdvance),
      dueCustomers: dueCustomers,
      supplierDue: fromUnits(supplierDue),
      supplierAdvance: fromUnits(supplierAdvance),
      todaySales: fromUnits(s.todaySales),
      todayCount: s.todayCount,
      todayReceived: fromUnits(s.todayReceived),
      todayPurchase: fromUnits(s.todayPurchase)
    };
  }

  /* ---------- dates ---------- */

  function pad(n) { return (n < 10 ? '0' : '') + n; }

  /** Local date (not UTC) as YYYY-MM-DD — important for Bangladesh (UTC+6). */
  function isoDate(d) {
    d = d || new Date();
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }

  function addDays(iso, n) {
    var p = iso.split('-');
    var d = new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]) + n);
    return isoDate(d);
  }

  /** Sales totals for the last `days` days ending `today` (inclusive). */
  function dailySeries(data, today, days) {
    var out = [];
    var idx = {};
    for (var i = days - 1; i >= 0; i--) {
      var d = addDays(today, -i);
      idx[d] = out.length;
      out.push({ date: d, salesU: 0, purchaseU: 0 });
    }
    var sales = active(data.sales);
    for (i = 0; i < sales.length; i++) if (idx[sales[i].date] != null) out[idx[sales[i].date]].salesU += invoiceUnits(sales[i]).total;
    var pur = active(data.purchases);
    for (i = 0; i < pur.length; i++) if (idx[pur[i].date] != null) out[idx[pur[i].date]].purchaseU += invoiceUnits(pur[i]).total;
    return out.map(function (r) { return { date: r.date, sales: fromUnits(r.salesU), purchase: fromUnits(r.purchaseU) }; });
  }

  /* ---------- search ---------- */

  function norm(s) {
    return normalizeDigits(s).toLowerCase().replace(/\s+/g, ' ').trim();
  }

  /** Search parties by name (primary), phone or address. Name prefix matches rank first. */
  function searchParties(list, query, limit) {
    var q = norm(query);
    var items = active(list);
    if (!q) return items.slice().sort(function (a, b) { return norm(a.name) < norm(b.name) ? -1 : 1; });
    var scored = [];
    for (var i = 0; i < items.length; i++) {
      var p = items[i];
      var name = norm(p.name), phone = norm(p.phone).replace(/[^0-9+]/g, ''), addr = norm(p.address);
      var score = -1;
      if (name === q) score = 0;
      else if (name.indexOf(q) === 0) score = 1;
      else if ((' ' + name).indexOf(' ' + q) !== -1) score = 2;
      else if (name.indexOf(q) !== -1) score = 3;
      else if (phone && q.replace(/[^0-9+]/g, '') && phone.indexOf(q.replace(/[^0-9+]/g, '')) !== -1) score = 4;
      else if (addr.indexOf(q) !== -1) score = 5;
      if (score >= 0) scored.push({ p: p, s: score });
    }
    scored.sort(function (a, b) { return a.s - b.s || (norm(a.p.name) < norm(b.p.name) ? -1 : 1); });
    var res = scored.map(function (x) { return x.p; });
    return limit ? res.slice(0, limit) : res;
  }

  /* ---------- numbering ---------- */

  /** Next document number, e.g. INV-000124, based on the highest existing number with that prefix. */
  function nextNumber(list, prefix) {
    var max = 0;
    var re = new RegExp('^' + prefix + '-(\\d+)$');
    for (var i = 0; i < (list || []).length; i++) {
      var m = re.exec((list[i] && list[i].no) || '');
      if (m) { var n = parseInt(m[1], 10); if (n > max) max = n; }
    }
    var s = String(max + 1);
    while (s.length < 6) s = '0' + s;
    return prefix + '-' + s;
  }

  /* ---------- validation ---------- */

  /**
   * Validate a sale/purchase document. Returns an array of error keys (empty = valid).
   * stockMapNow is optional; when provided for a sale, over-selling is reported as a warning.
   */
  function validateInvoice(doc, kind, options) {
    var errors = [];
    var warnings = [];
    options = options || {};
    if (!doc.date || !/^\d{4}-\d{2}-\d{2}$/.test(doc.date)) errors.push('err_date');
    var partyKey = kind === 'purchase' ? 'supplierId' : 'customerId';
    if (!doc[partyKey]) errors.push(kind === 'purchase' ? 'err_supplier' : 'err_customer');
    var items = doc.items || [];
    if (!items.length) errors.push('err_no_items');
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      if (!it.productId) { errors.push('err_item_product'); break; }
      var q = typeof it.qty === 'number' ? it.qty : parseNumber(it.qty);
      var r = typeof it.rate === 'number' ? it.rate : parseNumber(it.rate);
      if (!isFinite(q) || q <= 0) { errors.push('err_item_qty'); break; }
      if (!isFinite(r) || r < 0) { errors.push('err_item_rate'); break; }
    }
    var num = function (v) { var n = typeof v === 'number' ? v : parseNumber(v === '' || v == null ? 0 : v); return n; };
    if (!isFinite(num(doc.discount)) || num(doc.discount) < 0) errors.push('err_discount');
    if (!isFinite(num(doc.charges)) || num(doc.charges) < 0) errors.push('err_charges');
    if (!isFinite(num(doc.paid)) || num(doc.paid) < 0) errors.push('err_paid');
    if (!errors.length) {
      var t = invoiceUnits(doc);
      if (t.total < 0) errors.push('err_discount_exceeds');
      if (kind === 'sale' && options.stock) {
        for (var pid in t.qtyByProduct) {
          var available = toUnits(options.stock[pid] != null ? options.stock[pid] : 0);
          // when editing, the units already in the original doc are added back
          var prev = (options.previousQty && options.previousQty[pid]) ? toUnits(options.previousQty[pid]) : 0;
          if (t.qtyByProduct[pid] > available + prev) warnings.push(pid);
        }
      }
    }
    return { errors: errors, stockWarnings: warnings };
  }

  /* ---------------------------------------------------------------------
   * Accounts: sign-in name is a Gmail/email address or a Bangladesh mobile number
   * --------------------------------------------------------------------- */

  /**
   * "Rahim@Gmail.com " -> { type: 'email', value: 'rahim@gmail.com' }
   * "+880 1712-345678", "০১৭১২৩৪৫৬৭৮" -> { type: 'phone', value: '01712345678' }
   * Anything else -> null.
   */
  function normalizeIdentifier(raw) {
    var s = normalizeDigits(raw).trim();
    if (!s) return null;
    if (s.indexOf('@') >= 0) {
      s = s.toLowerCase().replace(/\s+/g, '');
      return s.length <= 120 && /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(s) ? { type: 'email', value: s } : null;
    }
    var d = s.replace(/[\s\-().]/g, '');
    if (/^\+?880/.test(d)) d = '0' + d.replace(/^\+?880/, '');
    return /^01[3-9]\d{8}$/.test(d) ? { type: 'phone', value: d } : null;
  }

  /* ---------------------------------------------------------------------
   * Due ageing: which bills are still unpaid, and for how long
   * --------------------------------------------------------------------- */

  function daysBetween(fromIso, toIso) {
    if (!fromIso || !toIso) return 0;
    var a = fromIso.split('-'), b = toIso.split('-');
    var da = Date.UTC(+a[0], +a[1] - 1, +a[2]), db = Date.UTC(+b[0], +b[1] - 1, +b[2]);
    return Math.round((db - da) / 86400000);
  }

  /**
   * Splits a party's current due into the bills it is made of. Money paid (on bills, as
   * separate payments, and over-payments) is applied to the OLDEST debt first (FIFO), so what
   * remains is exactly the unpaid part of the newest bills. The remaining amounts always add up
   * to the party's current due.
   * Buckets: opening (previous balance with no date), d0_30, d31_60, d61_90, d90 (days old).
   */
  function dueAging(party, data, kind, today) {
    var docs = docsOf(data, kind, party.id).slice().sort(byDateAsc);
    var debts = [];
    var credit = 0;
    var opening = toUnits(party.openingDue);
    if (opening > 0) debts.push({ type: 'opening', date: '', doc: null, totalU: opening, remainingU: opening });
    else if (opening < 0) credit += -opening;
    for (var i = 0; i < docs.length; i++) {
      var t = invoiceUnits(docs[i]);
      if (t.balance > 0) debts.push({ type: kind === 'supplier' ? 'purchase' : 'sale', date: docs[i].date, doc: docs[i], totalU: t.total, paidU: t.paid, remainingU: t.balance });
      else credit += -t.balance; // paid more than this bill: the extra pays older bills
    }
    var pays = paysOf(data, kind, party.id);
    var lastPayment = '';
    for (i = 0; i < pays.length; i++) {
      credit += toUnits(pays[i].amount);
      if (pays[i].date > lastPayment) lastPayment = pays[i].date;
    }
    for (i = 0; i < docs.length; i++) {
      if (toUnits(docs[i].paid) > 0 && docs[i].date > lastPayment) lastPayment = docs[i].date;
    }
    for (i = 0; i < debts.length && credit > 0; i++) {
      var use = Math.min(credit, debts[i].remainingU);
      debts[i].remainingU -= use;
      credit -= use;
    }
    var buckets = { opening: 0, d0_30: 0, d31_60: 0, d61_90: 0, d90: 0 };
    var unpaid = [];
    var oldest = '';
    var dueU = 0;
    for (i = 0; i < debts.length; i++) {
      var d = debts[i];
      if (d.remainingU <= 0) continue;
      var age = d.date ? Math.max(0, daysBetween(d.date, today)) : null;
      var b = age === null ? 'opening' : age <= 30 ? 'd0_30' : age <= 60 ? 'd31_60' : age <= 90 ? 'd61_90' : 'd90';
      buckets[b] += d.remainingU;
      dueU += d.remainingU;
      if (d.date && (!oldest || d.date < oldest)) oldest = d.date;
      unpaid.push({ type: d.type, date: d.date, doc: d.doc, ageDays: age, bucket: b,
        total: fromUnits(d.totalU), remaining: fromUnits(d.remainingU) });
    }
    var out = {};
    for (var k in buckets) out[k] = fromUnits(buckets[k]);
    return {
      due: fromUnits(dueU),
      advance: fromUnits(credit),
      unpaid: unpaid,
      buckets: out,
      oldestDate: oldest,
      oldestDays: oldest ? daysBetween(oldest, today) : null,
      hasOpening: buckets.opening > 0,
      lastPaymentDate: lastPayment
    };
  }

  return {
    normalizeDigits: normalizeDigits,
    normalizeIdentifier: normalizeIdentifier,
    daysBetween: daysBetween,
    dueAging: dueAging,
    parseNumber: parseNumber,
    toUnits: toUnits,
    fromUnits: fromUnits,
    round2: round2,
    lineAmount: lineAmount,
    lineUnits: lineUnits,
    invoiceUnits: invoiceUnits,
    docsOf: docsOf,
    paysOf: paysOf,
    active: active,
    byDateAsc: byDateAsc,
    byDateDesc: byDateDesc,
    invoiceTotals: invoiceTotals,
    productStock: productStock,
    stockMap: stockMap,
    partySummary: partySummary,
    customerSummary: customerSummary,
    supplierSummary: supplierSummary,
    partyLedger: partyLedger,
    dashboardStats: dashboardStats,
    isoDate: isoDate,
    addDays: addDays,
    dailySeries: dailySeries,
    searchParties: searchParties,
    nextNumber: nextNumber,
    validateInvoice: validateInvoice
  };
});
