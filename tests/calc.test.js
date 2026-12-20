/* Calculation engine tests — every number the shop sees comes from these functions. */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../public/js/calc.js');

/* ---------- a realistic shop dataset (same as the in-app demo data) ---------- */
const TODAY = '2026-12-20';
const D = (n) => C.addDays(TODAY, -n);
const it = (productId, qty, rate) => ({ productId, qty, rate });

function demoData() {
  const products = [
    { id: 'p-cement', category: 'cement', unit: 'bag', buyRate: 490, sellRate: 520, openingStock: 0, lowStock: 50 },
    { id: 'p-bricks', category: 'bricks', unit: 'piece', buyRate: 11, sellRate: 13, openingStock: 0, lowStock: 1000 },
    { id: 'p-sand', category: 'sand', unit: 'bag', buyRate: 45, sellRate: 60, openingStock: 0, lowStock: 50 },
    { id: 'p-concrete', category: 'concrete', unit: 'bag', buyRate: 150, sellRate: 180, openingStock: 0, lowStock: 30 },
    { id: 'p-redsand', category: 'redsand', unit: 'bag', buyRate: 70, sellRate: 90, openingStock: 0, lowStock: 50 },
    { id: 'p-rod', category: 'rod', unit: 'kg', buyRate: 92, sellRate: 98, openingStock: 0, lowStock: 500 }
  ];
  const suppliers = [{ id: 's1', name: 'Rahman Cement Traders' }, { id: 's2', name: 'Karim Bricks Field' }, { id: 's3', name: 'Sylhet Sand Supply' }, { id: 's4', name: 'Chattogram Steel House' }];
  const customers = [
    { id: 'c1', name: 'Abdul Karim', phone: '01712-345678', address: 'Mirpur 10, Dhaka', openingDue: 2500 },
    { id: 'c2', name: 'Rafiq Hossain', phone: '01815-223344', address: 'Uttara Sector 7, Dhaka' },
    { id: 'c3', name: 'Salma Construction', phone: '01922-556677', address: 'Gazipur Chowrasta' },
    { id: 'c4', name: 'Nazmul Islam', phone: '01633-889900', address: 'Savar Bazar' },
    { id: 'c5', name: 'Jahanara Begum', phone: '01555-112233', address: 'Keraniganj, Dhaka' },
    { id: 'c6', name: 'Mizanur Rahman', phone: '01799-445566', address: 'Tongi, Gazipur' }
  ];
  const purchases = [
    { id: 'pu1', no: 'PUR-000001', date: D(9), supplierId: 's1', items: [it('p-cement', 500, 490)], paid: 100000 },
    { id: 'pu2', no: 'PUR-000002', date: D(8), supplierId: 's2', items: [it('p-bricks', 20000, 11)], paid: 40000 },
    { id: 'pu3', no: 'PUR-000003', date: D(8), supplierId: 's3', items: [it('p-sand', 400, 45), it('p-redsand', 300, 70), it('p-concrete', 200, 150)], paid: 30000 },
    { id: 'pu4', no: 'PUR-000004', date: D(3), supplierId: 's1', items: [it('p-cement', 300, 495)], paid: 50000 },
    { id: 'pu5', no: 'PUR-000005', date: D(6), supplierId: 's4', items: [it('p-rod', 1500, 92)], paid: 60000 }
  ];
  const sales = [
    { id: 'sa1', no: 'INV-000001', date: D(7), customerId: 'c1', items: [it('p-cement', 40, 520), it('p-sand', 30, 60)], paid: 15000 },
    { id: 'sa2', no: 'INV-000002', date: D(7), customerId: 'c2', items: [it('p-bricks', 3000, 13)], paid: 39000 },
    { id: 'sa3', no: 'INV-000003', date: D(6), customerId: 'c3', items: [it('p-cement', 120, 515), it('p-concrete', 50, 180)], discount: 800, charges: 1500, paid: 40000 },
    { id: 'sa4', no: 'INV-000004', date: D(5), customerId: 'c4', items: [it('p-redsand', 60, 90), it('p-sand', 40, 60)], paid: 7800 },
    { id: 'sa5', no: 'INV-000005', date: D(5), customerId: 'c5', items: [it('p-cement', 25, 520), it('p-bricks', 1500, 13)], paid: 20000 },
    { id: 'sa6', no: 'INV-000006', date: D(4), customerId: 'c6', items: [it('p-cement', 60, 520)], paid: 31200 },
    { id: 'sa7', no: 'INV-000007', date: D(3), customerId: 'c1', items: [it('p-bricks', 2000, 13)], paid: 10000 },
    { id: 'sa8', no: 'INV-000008', date: D(2), customerId: 'c3', items: [it('p-cement', 80, 515), it('p-redsand', 40, 90)], charges: 1000, paid: 25000 },
    { id: 'sa9', no: 'INV-000009', date: D(2), customerId: 'c2', items: [it('p-concrete', 30, 180), it('p-sand', 25, 60)], paid: 6900 },
    { id: 'sa10', no: 'INV-000010', date: D(1), customerId: 'c4', items: [it('p-cement', 35, 520)], paid: 12000 },
    { id: 'sa11', no: 'INV-000011', date: D(0), customerId: 'c5', items: [it('p-cement', 20, 520), it('p-redsand', 20, 90)], paid: 12200 },
    { id: 'sa12', no: 'INV-000012', date: D(0), customerId: 'c6', items: [it('p-cement', 45, 520), it('p-bricks', 1000, 13)], paid: 30000 },
    // rod is sold by the kg, including part kilos
    { id: 'sa13', no: 'INV-000013', date: D(4), customerId: 'c3', items: [it('p-rod', 400, 98)], paid: 39200 },
    { id: 'sa14', no: 'INV-000014', date: D(1), customerId: 'c1', items: [it('p-rod', 250.5, 98)], paid: 20000 }
  ];
  const payments = [
    { id: 'py1', no: 'RCV-000001', date: D(2), partyType: 'customer', partyId: 'c1', amount: 3000 },
    { id: 'py2', no: 'RCV-000002', date: D(1), partyType: 'customer', partyId: 'c3', amount: 20000 },
    { id: 'py3', no: 'PAY-000001', date: D(2), partyType: 'supplier', partyId: 's1', amount: 20000 }
  ];
  return { products, suppliers, customers, purchases, sales, payments, adjustments: [], settings: [] };
}

/* ---------- numbers ---------- */

test('parseNumber understands English & Bangla digits, commas and taka signs', () => {
  assert.equal(C.parseNumber('১,২৫০.৫০'), 1250.5);
  assert.equal(C.parseNumber('1,25,000'), 125000);
  assert.equal(C.parseNumber('৳ 500'), 500);
  assert.equal(C.parseNumber('500 টাকা'), 500);
  assert.equal(C.parseNumber(' 42 '), 42);
  assert.equal(C.parseNumber(12.5), 12.5);
  assert.equal(C.parseNumber('-5'), -5);
  assert.ok(Number.isNaN(C.parseNumber('')));
  assert.ok(Number.isNaN(C.parseNumber('abc')));
  assert.ok(Number.isNaN(C.parseNumber('1.2.3')));
  assert.ok(Number.isNaN(C.parseNumber(Infinity)));
});

test('rounding is exact to the paisa (no floating point drift)', () => {
  assert.equal(C.round2(1.005), 1.01);
  assert.equal(C.round2(0.1 + 0.2), 0.3);
  assert.equal(C.round2(2.675), 2.68);
  assert.equal(C.round2(-1.005), -1.01);
  assert.equal(C.toUnits('১০.২৫'), 1025);
  assert.equal(C.lineAmount(3, 0.1), 0.3);
  assert.equal(C.lineAmount(40, 520), 20800);
  assert.equal(C.lineAmount(2.5, 33.33), 83.33); // 83.325 rounds half-up
  assert.equal(C.lineAmount('১২০', '৫১৫'), 61800);
  let total = { items: [] };
  for (let i = 0; i < 1000; i++) total.items.push(it('x', 1, 0.1));
  assert.equal(C.invoiceTotals(total).subtotal, 100); // 1000 x 0.10 is exactly 100.00
});

/* ---------- invoices ---------- */

test('invoice totals: subtotal - discount + charges, paid and due', () => {
  const t = C.invoiceTotals({ items: [it('p-cement', 120, 515), it('p-concrete', 50, 180)], discount: 800, charges: 1500, paid: 40000 });
  assert.equal(t.subtotal, 70800);
  assert.equal(t.total, 71500);
  assert.equal(t.paid, 40000);
  assert.equal(t.due, 31500);
  assert.equal(t.extraPaid, 0);
  assert.deepEqual(t.qtyByProduct, { 'p-cement': 120, 'p-concrete': 50 });
});

test('paying more than the bill gives due 0 and reports the extra amount', () => {
  const t = C.invoiceTotals({ items: [it('p-cement', 10, 520)], paid: 6000 });
  assert.equal(t.total, 5200);
  assert.equal(t.due, 0);
  assert.equal(t.extraPaid, 800);
  assert.equal(t.balance, -800);
});

test('same product on two rows is counted together', () => {
  const t = C.invoiceTotals({ items: [it('p-cement', 10, 520), it('p-cement', 5, 500)] });
  assert.equal(t.qtyByProduct['p-cement'], 15);
  assert.equal(t.total, 7700);
});

/* ---------- stock ---------- */

test('live stock = opening + purchased - sold + adjustments, for every product', () => {
  const d = demoData();
  const sm = C.stockMap(d);
  assert.equal(sm['p-cement'].current, 375);
  assert.equal(sm['p-cement'].purchased, 800);
  assert.equal(sm['p-cement'].sold, 425);
  assert.equal(sm['p-bricks'].current, 12500);
  assert.equal(sm['p-sand'].current, 305);
  assert.equal(sm['p-concrete'].current, 120);
  assert.equal(sm['p-redsand'].current, 180);
  assert.equal(sm['p-rod'].current, 849.5); // 1500 kg - 400 - 250.5
});

test('rod in kg: part kilos are exact to the paisa', () => {
  const d = demoData();
  const t = C.invoiceTotals(d.sales[13]);
  assert.equal(t.total, 24549); // 250.5 kg x 98
  assert.equal(t.due, 4549);
  assert.equal(C.lineAmount('১২.৫', 98), 1225);
  const rod = C.productStock(d.products[5], d);
  assert.equal(rod.avgCost, 92);
  assert.equal(rod.value, 78154); // 849.5 kg x 92
});

test('weighted average cost and stock value', () => {
  const sm = C.stockMap(demoData());
  assert.equal(sm['p-cement'].avgCost, 491.88); // (500x490 + 300x495) / 800 = 491.875
  assert.equal(sm['p-cement'].value, 184455);   // 375 x 491.88
  assert.equal(sm['p-bricks'].value, 137500);
});

test('deleted records never count; adjustments and opening stock do', () => {
  const d = demoData();
  d.sales[0].deleted = true; // 40 cement
  d.adjustments.push({ id: 'a1', productId: 'p-cement', qty: -5, date: TODAY });
  d.adjustments.push({ id: 'a2', productId: 'p-cement', qty: 100, date: TODAY, deleted: true });
  d.products[0].openingStock = 10;
  const s = C.productStock(d.products[0], d);
  assert.equal(s.current, 10 + 800 - 385 - 5);
  assert.equal(s.adjusted, -5);
});

test('a product that was never stocked is not flagged as "running low"', () => {
  const d = { products: [{ id: 'p', lowStock: 50, openingStock: 0 }], sales: [], purchases: [], adjustments: [] };
  assert.equal(C.productStock(d.products[0], d).isLow, false);
  d.purchases.push({ id: 'x', date: TODAY, items: [it('p', 60, 1)] });
  d.sales.push({ id: 'y', date: TODAY, items: [it('p', 20, 1)] });
  assert.equal(C.productStock(d.products[0], d).isLow, true); // 40 left <= 50
});

test('low and negative stock flags', () => {
  const d = demoData();
  d.products[0].lowStock = 400;
  assert.equal(C.productStock(d.products[0], d).isLow, true);
  d.sales.push({ id: 'big', date: TODAY, customerId: 'c1', items: [it('p-cement', 1000, 520)] });
  const s = C.productStock(d.products[0], d);
  assert.equal(s.isNegative, true);
  assert.equal(s.current, -625);
});

/* ---------- customers & suppliers ---------- */

test('customer due = previous due + total bill - (paid on bills + later payments)', () => {
  const d = demoData();
  const byId = Object.fromEntries(d.customers.map((c) => [c.id, C.customerSummary(c, d)]));
  assert.equal(byId.c1.totalBill, 73149);
  assert.equal(byId.c1.totalPaid, 48000);
  assert.equal(byId.c1.due, 27649); // 2500 + 73149 - 48000
  assert.equal(byId.c2.due, 0);
  assert.equal(byId.c3.due, 32300);
  assert.equal(byId.c4.due, 6200);
  assert.equal(byId.c5.due, 12500);
  assert.equal(byId.c6.due, 6400);
  assert.equal(byId.c1.invoiceCount, 3);
  assert.equal(byId.c1.paymentCount, 1);
  assert.equal(byId.c1.lastDate, D(1));
});

test('over-payment becomes advance, not negative due', () => {
  const d = demoData();
  d.payments.push({ id: 'x', date: TODAY, partyType: 'customer', partyId: 'c2', amount: 1000 });
  const s = C.customerSummary(d.customers[1], d);
  assert.equal(s.due, 0);
  assert.equal(s.advance, 1000);
  assert.equal(s.balance, -1000);
});

test('supplier (purchase) dues', () => {
  const d = demoData();
  const s = d.suppliers.map((x) => C.supplierSummary(x, d).due);
  assert.deepEqual(s, [223500, 180000, 39000, 78000]);
});

test('ledger running balance ends at the current due and is in date order', () => {
  const d = demoData();
  for (const c of d.customers) {
    const rows = C.partyLedger(c, d, 'customer');
    const last = rows.length ? rows[rows.length - 1].balance : 0;
    assert.equal(last, C.customerSummary(c, d).balance, c.name);
    for (let i = 2; i < rows.length; i++) assert.ok(rows[i - 1].date <= rows[i].date);
  }
  const rows = C.partyLedger(d.customers[0], d, 'customer');
  assert.equal(rows[0].type, 'opening');
  assert.equal(rows[0].balance, 2500);
});

/* ---------- due ageing (Due page) ---------- */

test('due ageing: payments clear the oldest bills first and the rest adds up to the due', () => {
  const d = {
    sales: [
      { id: 'a', no: 'INV-1', date: D(40), customerId: 'x', items: [it('p', 1, 10000)], paid: 2000 },
      { id: 'b', no: 'INV-2', date: D(10), customerId: 'x', items: [it('p', 1, 5000)], paid: 0 },
      { id: 'c', no: 'INV-3', date: D(100), customerId: 'x', items: [it('p', 1, 700)], paid: 700 }
    ],
    purchases: [],
    payments: [{ id: 'p1', date: D(5), partyType: 'customer', partyId: 'x', amount: 3000 }]
  };
  const party = { id: 'x', openingDue: 2500 };
  const a = C.dueAging(party, d, 'customer', TODAY);
  assert.equal(a.due, 12500); // 2500 + 15700 - 2700 - 3000
  assert.equal(a.due, C.customerSummary(party, d).due);
  assert.deepEqual(a.unpaid.map((u) => [u.doc && u.doc.no, u.remaining, u.ageDays]), [['INV-1', 7500, 40], ['INV-2', 5000, 10]]);
  assert.deepEqual(a.buckets, { opening: 0, d0_30: 5000, d31_60: 7500, d61_90: 0, d90: 0 });
  assert.equal(a.oldestDate, D(40));
  assert.equal(a.oldestDays, 40);
  assert.equal(a.lastPaymentDate, D(5));
});

test('due ageing: unpaid opening balance has its own bucket; over-payment is advance', () => {
  const d = { sales: [{ id: 'a', date: D(70), customerId: 'x', items: [it('p', 1, 1000)], paid: 0 }], purchases: [], payments: [] };
  let a = C.dueAging({ id: 'x', openingDue: 500 }, d, 'customer', TODAY);
  assert.deepEqual(a.buckets, { opening: 500, d0_30: 0, d31_60: 0, d61_90: 1000, d90: 0 });
  assert.equal(a.hasOpening, true);
  d.payments.push({ id: 'p', date: TODAY, partyType: 'customer', partyId: 'x', amount: 2000 });
  a = C.dueAging({ id: 'x', openingDue: 500 }, d, 'customer', TODAY);
  assert.equal(a.due, 0);
  assert.equal(a.advance, 500);
  assert.equal(a.unpaid.length, 0);
});

test('due ageing matches every demo customer and supplier', () => {
  const d = demoData();
  for (const c of d.customers) assert.equal(C.dueAging(c, d, 'customer', TODAY).due, C.customerSummary(c, d).due, c.name);
  for (const s of d.suppliers) assert.equal(C.dueAging(s, d, 'supplier', TODAY).due, C.supplierSummary(s, d).due, s.name);
  const k = C.dueAging(d.customers[0], d, 'customer', TODAY);
  assert.deepEqual(k.unpaid.map((u) => [u.doc ? u.doc.no : 'opening', u.remaining]), [['INV-000001', 7100], ['INV-000007', 16000], ['INV-000014', 4549]]);
});

/* ---------- dashboard ---------- */

test('dashboard totals are exact', () => {
  const s = C.dashboardStats(demoData(), TODAY);
  assert.equal(s.cementStock, 375);
  assert.equal(s.totalSales, 413849);
  assert.equal(s.totalPurchase, 820500);
  assert.equal(s.salesCount, 14);
  assert.equal(s.purchaseCount, 5);
  assert.equal(s.totalTransactions, 22);
  assert.equal(s.totalReceived, 331300);
  assert.equal(s.totalPaidOut, 300000);
  assert.equal(s.cashBalance, 31300);
  assert.equal(s.customerDue, 85049);
  assert.equal(s.dueCustomers, 5);
  assert.equal(s.supplierDue, 520500);
  assert.equal(s.todaySales, 48600);
  assert.equal(s.todayCount, 2);
  assert.equal(s.todayReceived, 42200);
  assert.equal(s.stockValue, 444434);
  assert.deepEqual(s.lowStock, []);
});

test('accounting identity: customer due = opening dues + sales - money received', () => {
  const d = demoData();
  const s = C.dashboardStats(d, TODAY);
  const opening = d.customers.reduce((a, c) => a + (c.openingDue || 0), 0);
  assert.equal(C.round2(opening + s.totalSales - s.totalReceived), s.customerDue);
  assert.equal(C.round2(s.totalPurchase - s.totalPaidOut), s.supplierDue);
});

test('editing a sale changes stock and dues instantly', () => {
  const d = demoData();
  d.sales[11] = Object.assign({}, d.sales[11], { items: [it('p-cement', 5, 520)], paid: 2600 });
  const s = C.dashboardStats(d, TODAY);
  assert.equal(s.cementStock, 415);
  assert.equal(C.customerSummary(d.customers[5], d).due, 0);
});

test('7-day sales series', () => {
  const series = C.dailySeries(demoData(), TODAY, 7);
  assert.equal(series.length, 7);
  assert.equal(series[6].date, TODAY);
  assert.equal(series[6].sales, 48600);
  assert.equal(series[0].date, D(6));
  assert.equal(series[0].sales, 71500);
});

/* ---------- search ---------- */

test('customer search by name (prefix first), phone and address, Bangla digits too', () => {
  const d = demoData();
  assert.equal(C.searchParties(d.customers, 'abdul')[0].name, 'Abdul Karim');
  assert.equal(C.searchParties(d.customers, 'KARIM')[0].name, 'Abdul Karim');
  assert.equal(C.searchParties(d.customers, 'rahman')[0].name, 'Mizanur Rahman');
  assert.equal(C.searchParties(d.customers, '01815')[0].name, 'Rafiq Hossain');
  assert.equal(C.searchParties(d.customers, '০১৮১৫')[0].name, 'Rafiq Hossain');
  assert.equal(C.searchParties(d.customers, 'gazipur').length, 2);
  assert.equal(C.searchParties(d.customers, 'zzz').length, 0);
  assert.equal(C.searchParties(d.customers, '').length, 6);
  const bn = [{ id: 'b', name: 'রহিম উদ্দিন' }, { id: 'c', name: 'করিম' }];
  assert.equal(C.searchParties(bn, 'রহিম')[0].id, 'b');
});

/* ---------- numbering & validation ---------- */

test('document numbers continue from the highest, even past deleted ones', () => {
  assert.equal(C.nextNumber([], 'INV'), 'INV-000001');
  assert.equal(C.nextNumber([{ no: 'INV-000009' }, { no: 'INV-000012', deleted: true }, { no: 'RCV-000500' }], 'INV'), 'INV-000013');
});

test('validation catches every bad input', () => {
  const ok = { date: TODAY, customerId: 'c1', items: [it('p-cement', 1, 520)], discount: 0, charges: 0, paid: 0 };
  assert.deepEqual(C.validateInvoice(ok, 'sale').errors, []);
  const bad = (patch) => C.validateInvoice(Object.assign({}, ok, patch), 'sale').errors;
  assert.deepEqual(bad({ customerId: '' }), ['err_customer']);
  assert.deepEqual(bad({ date: '20-12-2026' }), ['err_date']);
  assert.deepEqual(bad({ items: [] }), ['err_no_items']);
  assert.deepEqual(bad({ items: [it('', 1, 1)] }), ['err_item_product']);
  assert.deepEqual(bad({ items: [it('p-cement', 0, 1)] }), ['err_item_qty']);
  assert.deepEqual(bad({ items: [it('p-cement', NaN, 1)] }), ['err_item_qty']);
  assert.deepEqual(bad({ items: [it('p-cement', 1, -1)] }), ['err_item_rate']);
  assert.deepEqual(bad({ items: [it('p-cement', 1, NaN)] }), ['err_item_rate']);
  assert.deepEqual(bad({ discount: -1 }), ['err_discount']);
  assert.deepEqual(bad({ paid: NaN }), ['err_paid']);
  assert.deepEqual(bad({ discount: 600 }), ['err_discount_exceeds']);
  assert.deepEqual(C.validateInvoice(Object.assign({}, ok, { customerId: undefined, supplierId: 's1' }), 'purchase').errors, []);
  assert.deepEqual(C.validateInvoice(ok, 'purchase').errors, ['err_supplier']);
});

test('over-selling is reported as a stock warning (edits add back their own quantity)', () => {
  const doc = { date: TODAY, customerId: 'c1', items: [it('p-cement', 50, 520)] };
  assert.deepEqual(C.validateInvoice(doc, 'sale', { stock: { 'p-cement': 40 } }).stockWarnings, ['p-cement']);
  assert.deepEqual(C.validateInvoice(doc, 'sale', { stock: { 'p-cement': 40 }, previousQty: { 'p-cement': 10 } }).stockWarnings, []);
});

test('dates use local calendar days', () => {
  assert.equal(C.addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(C.addDays('2024-03-01', -1), '2024-02-29');
  assert.match(C.isoDate(new Date(2026, 0, 5)), /^2026-01-05$/);
});

test('sign-in name: Gmail/email or Bangladesh mobile number, normalised', () => {
  assert.deepEqual(C.normalizeIdentifier(' Rahim.Uddin@Gmail.com '), { type: 'email', value: 'rahim.uddin@gmail.com' });
  assert.deepEqual(C.normalizeIdentifier('01712-345678'), { type: 'phone', value: '01712345678' });
  assert.deepEqual(C.normalizeIdentifier('+880 1712 345678'), { type: 'phone', value: '01712345678' });
  assert.deepEqual(C.normalizeIdentifier('8801712345678'), { type: 'phone', value: '01712345678' });
  assert.deepEqual(C.normalizeIdentifier('০১৬৪২৩৫১৫৮২'), { type: 'phone', value: '01642351582' });
  assert.equal(C.normalizeIdentifier('01212345678'), null); // not a mobile prefix
  assert.equal(C.normalizeIdentifier('0171234567'), null);  // too short
  assert.equal(C.normalizeIdentifier('rahim@gmail'), null);
  assert.equal(C.normalizeIdentifier('rahim gmail.com'), null);
  assert.equal(C.normalizeIdentifier(''), null);
});
