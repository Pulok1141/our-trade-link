/* Translation tests: every word shown in the app exists in English AND Bangla. */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const L = require('../public/js/i18n.js');

const FILES = fs.readdirSync(path.join(__dirname, '..', 'public', 'js')).filter((f) => !['i18n.js', 'calc.js', 'db.js', 'xlsx.js', 'codes.js', 'invoice-export.js'].includes(f)); // the others hold no texts
const src = FILES.map((f) => fs.readFileSync(path.join(__dirname, '..', 'public', 'js', f), 'utf8')).join('\n');
const BENGALI = /[\u0980-\u09FF]/;

test('English and Bangla have exactly the same keys', () => {
  const en = Object.keys(L.en).sort(), bn = Object.keys(L.bn).sort();
  assert.deepEqual(en.filter((k) => !L.bn[k]), [], 'missing in Bangla');
  assert.deepEqual(bn.filter((k) => !L.en[k]), [], 'missing in English');
});

test('every snake_case key used in the code is translated', () => {
  const NOT_KEYS = new Set(['name_en', 'name_bn', 'd0_30', 'd31_60', 'd61_90', // record fields and due-age bucket ids, not text
    'below_cost', 'trx_twice', 'high_rate', 'big_qty', // kinds of unusual entry (their texts are chk_...)
    'sales_total', 'goods_profit', 'dl_status', 'code_128', 'ean_13', 'ean_8', 'upc_a']);
  const used = new Set();
  const re = /'([a-z][a-z0-9]*(?:_[a-z0-9]+)+)'/g;
  let m;
  while ((m = re.exec(src))) if (!NOT_KEYS.has(m[1])) used.add(m[1]);
  const missing = [...used].filter((k) => !(k in L.en));
  assert.deepEqual(missing.sort(), []);
  assert.ok(used.size > 500, 'scanned ' + used.size + ' keys');
});

test('every word passed to t()/T() is translated (one-word keys too)', () => {
  const missing = new Set();
  for (const m of src.matchAll(/\b[tT]\('([a-z][a-z0-9_]*[a-z0-9])'/g)) if (!(m[1] in L.en) || !(m[1] in L.bn)) missing.add(m[1]);
  assert.deepEqual([...missing], []);
});

test('dynamically built keys exist', () => {
  const keys = [];
  ['cash', 'bkash', 'nagad', 'rocket', 'upay', 'bank', 'cheque'].forEach((m) => keys.push('m_' + m));
  ['cement', 'bricks', 'sand', 'concrete', 'redsand', 'rod', 'other'].forEach((c) => keys.push('cat_' + c));
  ['owner', 'admin'].forEach((r) => keys.push('role_' + r));
  ['created', 'edited', 'deleted', 'restored'].forEach((a) => keys.push('act_' + a));
  ['login', 'signup', 'logout', 'expired', 'failed', 'blocked'].forEach((e) => keys.push('ev_' + e));
  ['online', 'offline', 'local'].forEach((x) => keys.push('acct_mode_' + x));
  ['due', 'oldest', 'name'].forEach((x) => keys.push('due_sort_' + x));
  ['dues', 'accounts', 'help'].forEach((x) => keys.push('nav_' + x));
  ['err_identifier', 'err_name', 'err_password_short', 'err_password_long', 'err_password_match', 'err_exists', 'err_login', 'err_disabled',
    'err_locked', 'err_owner_only', 'err_not_found', 'err_self', 'err_current_password', 'err_offline', 'err_offline_unknown', 'err_need_online', 'err_access_key', 'err_session_ended'].forEach((k) => keys.push(k));
  ['bag', 'piece', 'cft', 'kg', 'ton', 'truck'].forEach((u) => ['_one', '_many', '_label'].forEach((s) => keys.push('unit_' + u + s)));
  ['name', 'due', 'bill', 'recent'].forEach((s) => keys.push('sort_' + s));
  ['today', 'yesterday', '7', '30', 'month', 'lastmonth', 'year', 'all'].forEach((r) => keys.push('range_' + r));
  ['dashboard', 'sale', 'purchase', 'transactions', 'customers', 'suppliers', 'stock', 'products', 'settings', 'reports', 'assistant', 'deliveries', 'reminders'].forEach((n) => keys.push('nav_' + n));
  ['err_date', 'err_customer', 'err_supplier', 'err_no_items', 'err_item_product', 'err_item_qty', 'err_item_rate', 'err_discount', 'err_charges', 'err_paid', 'err_discount_exceeds'].forEach((k) => keys.push(k));
  ['now', 'soon', 'ok', 'idle'].forEach((u) => keys.push('urg_' + u));
  ['trx_twice', 'twice', 'future', 'free', 'below_cost', 'high_rate', 'big_qty'].forEach((c) => keys.push('chk_' + c));
  ['personal', 'agent', 'merchant'].forEach((w) => keys.push('wal_' + w, 'wal_do_' + w));
  ['pending', 'way', 'done', 'to_way', 'to_done', 'date', 'truck', 'driver', 'phone', 'address'].forEach((d) => keys.push('dl_' + d));
  ['sale', 'purchase', 'receipt', 'payment'].forEach((e) => keys.push('ent_' + e));
  ['todo_remind', 'todo_deliver', 'todo_check'].forEach((x) => keys.push(x + '_n', x + '_one'));
  ['err_ai_setup', 'err_ai_credit', 'err_ai_busy', 'err_ai_photo', 'err_ai_off', 'err_ai_limit', 'err_ai_empty'].forEach((e) => keys.push(e));
  for (const k of keys) {
    assert.ok(L.en[k], 'en missing ' + k);
    assert.ok(L.bn[k], 'bn missing ' + k);
  }
});

test('Bangla text is really Bangla', () => {
  const allowLatin = new Set(['lang_switch', 'sl']);
  const bad = Object.keys(L.bn).filter((k) => !allowLatin.has(k) && !BENGALI.test(L.bn[k]));
  assert.deepEqual(bad, []);
});

test('placeholders like {n} match in both languages', () => {
  const ph = (s) => (s.match(/\{\w+\}/g) || []).sort().join(',');
  const bad = Object.keys(L.en).filter((k) => ph(L.en[k]) !== ph(L.bn[k]));
  assert.deepEqual(bad, []);
});

test('the required product names and units are translated', () => {
  assert.equal(L.en.prod_cement, 'Cement'); assert.equal(L.bn.prod_cement, 'সিমেন্ট');
  assert.equal(L.en.prod_bricks, 'Bricks'); assert.equal(L.bn.prod_bricks, 'ইট');
  assert.equal(L.en.prod_sand, 'Sand'); assert.equal(L.bn.prod_sand, 'বালু');
  assert.equal(L.en.prod_concrete, 'Concrete'); assert.equal(L.bn.prod_concrete, 'কংক্রিট');
  assert.equal(L.en.prod_redsand, 'Red Sand'); assert.equal(L.bn.prod_redsand, 'লাল বালু');
  assert.equal(L.en.unit_bag_one, 'Bag'); assert.equal(L.en.unit_bag_many, 'Bags');
  assert.equal(L.en.unit_piece_many, 'Pieces'); assert.equal(L.bn.unit_piece_many, 'পিস');
  assert.equal(L.months.bn.length, 12);
});
