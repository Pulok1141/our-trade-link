/* Profit, cash closing, restock advice, reminders, payment SMS, the assistant, Excel files, QR codes and barcodes. */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const I = require('../public/js/insights.js');
const C = require('../public/js/calc.js');
const L = require('../public/js/i18n.js');
const X = require('../public/js/xlsx.js');
const Q = require('../public/js/codes.js');
const TODAY = '2026-12-20';
const D = (n) => C.addDays(TODAY, -n);
const it = (productId, qty, rate) => ({ productId, qty, rate });

function shop() {
  return {
    products: [
      { id: 'cem', name_en: 'Cement', name_bn: 'সিমেন্ট', category: 'cement', core: true, unit: 'bag', buyRate: 490, sellRate: 520, lowStock: 50, openingStock: 0 },
      { id: 'bri', name_en: 'Bricks', name_bn: 'ইট', category: 'bricks', core: true, unit: 'piece', buyRate: 11, sellRate: 13, lowStock: 1000, openingStock: 0 },
      { id: 'rod', name_en: 'Rod', name_bn: 'রড', category: 'rod', core: true, unit: 'kg', buyRate: 92, sellRate: 98, lowStock: 500, openingStock: 0 }
    ],
    suppliers: [{ id: 's1', name: 'Rahman Cement Traders', phone: '01711000001' }, { id: 's2', name: 'Chattogram Steel House' }],
    customers: [{ id: 'c1', name: 'Abdul Karim', phone: '01712-345678' }, { id: 'c2', name: 'Jahanara Begum', phone: '01555112233', creditLimit: 5000 }],
    purchases: [{ id: 'pu1', no: 'PUR-1', date: D(20), supplierId: 's1', items: [it('cem', 100, 490)], paid: 9000, method: 'cash' }, { id: 'pu2', no: 'PUR-2', date: D(20), supplierId: 's2', items: [it('rod', 1000, 92)], paid: 0 }],
    sales: [
      { id: 'sa1', no: 'INV-1', date: D(10), customerId: 'c1', items: [it('cem', 40, 520)], discount: 100, charges: 200, paid: 10000, method: 'cash' },
      { id: 'sa2', no: 'INV-2', date: D(0), customerId: 'c2', items: [it('cem', 20, 520), it('rod', 10.5, 98)], paid: 5000, method: 'bkash', trxId: 'CLO7ABCD12' }
    ],
    payments: [{ id: 'py1', no: 'RCV-1', date: D(0), partyType: 'customer', partyId: 'c1', amount: 2000, method: 'cash' }, { id: 'py2', no: 'PAY-1', date: D(0), partyType: 'supplier', partyId: 's1', amount: 500, method: 'cash' }],
    adjustments: [], settings: []
  };
}

test('profit = goods sold - buying cost - discount', () => {
  const r = I.profitReport(shop(), D(30), TODAY);
  // cement 60 x (520-490) = 1800, rod 10.5 x 6 = 63, discount 100
  assert.equal(r.profit, 1763);
  assert.equal(r.count, 2);
  assert.equal(r.received, 17000);
  assert.equal(r.byProduct.find((x) => x.productId === 'cem').qty, 60);
  assert.equal(I.profitReport(shop(), TODAY, TODAY).profit, 663);
});

test('daily cash closing counts only cash and carries the last count over', () => {
  const d = shop();
  const r = I.cashClosing(d, TODAY, { opening: 1000, expenses: 300, counted: 2100 });
  assert.deepEqual([r.cashIn, r.cashOut, r.expected, r.difference], [2000, 500, 2200, -100]);
  assert.deepEqual(r.wallets.map((w) => [w.method, w.in]), [['bkash', 5000]]);
  d.settings.push({ id: I.closingId(TODAY), date: TODAY, counted: 2100 });
  assert.equal(I.cashClosing(d, C.addDays(TODAY, 1), {}).opening, 2100);
});

test('credit limit, restock advice and reminders', () => {
  const d = shop();
  assert.equal(I.creditCheck(d.customers[0], 999999), null, 'no limit set');
  assert.deepEqual(I.creditCheck(d.customers[1], 6000), { limit: 5000, after: 6000, over: 1000 });
  const cem = I.restockPlan(d, TODAY).find((x) => x.productId === 'cem');
  assert.ok(cem.urgency === 'now' || cem.urgency === 'soon', cem.urgency);
  assert.equal(I.waNumber('01712-345678'), '8801712345678');
  assert.equal(I.waNumber(''), '');
  assert.equal(I.reminderList(d, TODAY)[0].customer.id, 'c1', 'the oldest due comes first');
  assert.deepEqual(I.usualItems(d, 'sale', 'c1', 4).map((x) => x.productId), ['cem']);
});

test('one transaction ID is never taken twice; unusual entries are found', () => {
  const d = shop();
  assert.equal(I.trxUsedBy(d, ' clo7 abcd12 ').rec.id, 'sa2');
  assert.equal(I.trxUsedBy(d, 'CLO7ABCD12', 'sa2'), null, 'the entry itself does not count');
  d.sales.push(Object.assign({}, d.sales[1], { id: 'sa3', no: 'INV-3' }), { id: 'sa4', no: 'INV-4', date: D(1), customerId: 'c1', items: [it('cem', 1, 400)], paid: 400 }, { id: 'sa5', no: 'INV-5', date: C.addDays(TODAY, 3), customerId: 'c1', items: [it('cem', 2, 520)], paid: 0 });
  assert.deepEqual([...new Set(I.checkEntries(d, TODAY).map((x) => x.type))].sort(), ['below_cost', 'future', 'trx_twice', 'twice']);
});

test('payment messages of bKash, Nagad, Rocket and Upay are read', () => {
  const read = (s) => { const r = I.parsePaymentSms(s); return r && [r.method, r.amount, r.phone, r.trxId, r.date, r.direction]; };
  assert.deepEqual(read('You have received Tk 5,000.00 from 01712345678. Fee Tk 0.00. Balance Tk 12,345.67. TrxID CLO7ABCD12 at 20/12/2026 14:22'), ['bkash', 5000, '01712345678', 'CLO7ABCD12', '2026-12-20', 'in']);
  assert.deepEqual(read('Money Received.\nAmount: Tk 2,500.50\nSender: 01712345678\nRef: N/A\nTxnID: 73A1BC9D\nBalance: Tk 8,000.00\n20/12/2026 11:05'), ['nagad', 2500.5, '01712345678', '73A1BC9D', '2026-12-20', 'in']);
  assert.deepEqual(read('Tk1,200.00 received from A/C:017123456781 Fee:Tk0, Your A/C Balance: Tk9,100.00 TxnId:4512345678 Date:20-DEC-26 10:20:11 am.'), ['rocket', 1200, '01712345678', '4512345678', '2026-12-20', 'in']);
  assert.deepEqual(read('Tk. 700.00 has been received from 01712345678. Balance Tk. 900.00. TrxID 01JAB3C4 at 20/12/2026 09:10. upay'), ['upay', 700, '01712345678', '01JAB3C4', '2026-12-20', 'in']);
  assert.equal(I.parsePaymentSms('Your OTP is 123456'), null);
});

test('the assistant understands every sample question in both languages', () => {
  const want = ['sales', 'profit', 'due', 'restock', 'stock', 'topProduct'];
  for (const lang of ['en', 'bn']) want.forEach((topic, i) => {
    const q = L[lang]['ask_' + (i + 1)], u = I.understand(q, shop());
    assert.equal(u && u.topic, topic, q);
  });
  const u = (q) => { const r = I.understand(q, shop()); return r && [r.topic, r.range, r.customerId || r.supplierId || r.productId]; };
  assert.deepEqual(u('how much did I sell yesterday'), ['sales', 'yesterday', null]);
  assert.deepEqual(u('Karim due'), ['due', '', 'c1']);
  assert.deepEqual(u('করিমের কাছে কত বাকি'), ['due', '', 'c1']);
  assert.deepEqual(u('how much did Karim buy this month'), ['sales', 'month', 'c1']);
  assert.equal(u('kon product beshi bikri hoy')[0], 'topProduct');
  assert.equal(u('what is the weather'), null);
});

test('sentences become entries: who bought, how much, which rate, what was paid', () => {
  const e = (s) => { const r = I.parseEntry(s, shop()); return r && [r.type, r.partyId, r.items.map((x) => [x.productId, x.qty, x.rate]), r.paid, r.method]; };
  const sale = ['sale', 'c1', [['cem', 20, 520]], 5000, 'cash'];
  assert.deepEqual(e('Karim bought 20 bags cement at 520, paid 5000'), sale);
  assert.deepEqual(e('করিম ২০ বস্তা সিমেন্ট ৫২০ দরে নিয়েছে, ৫০০০ দিয়েছে'), sale);
  assert.deepEqual(e('Karim 20 bag cement 520 5000 paid bkash'), ['sale', 'c1', [['cem', 20, 520]], 5000, 'bkash']);
  assert.deepEqual(e('bought 100 bags cement at 495 from Rahman Cement Traders paid 20000'), ['purchase', 's1', [['cem', 100, 495]], 20000, 'cash']);
  assert.deepEqual(e('Received 3000 from Jahanara by bkash'), ['receipt', 'c2', [], 3000, 'bkash']);
  assert.equal(I.parseEntry('bought 10 bags cement at 495', shop()).partyId, null, 'a product word is never taken for a supplier');
});

test('Excel file: a real zip with every sheet, text made safe', () => {
  const b = Buffer.from(X.build([{ name: 'A/B', columns: [{ title: 'Name' }, { title: 'Taka', type: 'money' }], rows: [['<b>&"x"', 12.5], ['=1+1', 3]] }]));
  assert.equal(b.slice(0, 4).toString('hex'), '504b0304');
  const t = b.toString('utf8');
  assert.ok(t.includes('xl/worksheets/sheet1.xml') && t.includes('&lt;b&gt;&amp;') && !t.includes('<b>&"x"'));
  assert.ok(!/<f>/.test(t), 'typed text never becomes a formula');
});

test('QR codes and barcodes', () => {
  const q = Q.qr('https://our-trade-link.vercel.app/#/login?u=owner%40gmail.com');
  assert.equal(q.size, 17 + 4 * q.version);
  assert.ok(q.get(0, 0) && q.get(6, 6) && !q.get(1, 1), 'corner pattern');
  assert.equal(Q.isEan('4006381333931'), true);
  assert.equal(Q.isEan('4006381333932'), false);
  for (const code of [Q.ownCode(12345), 'OTL-ROD-10']) {
    const b = Q.barcode(code), line = [];
    for (let i = 0; i < 40; i++) line.push(230);
    [...b.widths].forEach((w, i) => { for (let k = 0; k < Number(w) * 3; k++) line.push(i % 2 ? 230 : 20); });
    for (let i = 0; i < 40; i++) line.push(230);
    assert.equal((Q.readLine(Float32Array.from(line)) || {}).text, code);
  }
});
