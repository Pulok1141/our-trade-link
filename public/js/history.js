/*!
 * Our Trade Link — change history (who changed what, before and after) and online storage
 */
(function (root) {
  'use strict';
  root.OTLViews = root.OTLViews || {};
  root.OTLViews.history = function (H) {
    var S = H.S, U = H.U, A = root.OTLAuth;
    var t = H.t, T = H.T, esc = H.esc, icon = H.icon, money = H.money;
    // name shown for each saved field; a field not listed here is shown as "other details"
    var FIELD = {
      name: 'name', name_en: 'prod_name_en', name_bn: 'prod_name_bn', phone: 'phone', address: 'address', note: 'note', openingDue: 'opening_due', creditLimit: 'credit_limit', remindedOn: 'remind',
      date: 'date', items: 'items_section', discount: 'discount', charges: 'charges', paid: 'paid', method: 'method', trxId: 'trx_id', customerId: 'customer', supplierId: 'supplier', partyId: 'tx_party', amount: 'amount', delivery: 'dl_title',
      buyRate: 'buy_rate', sellRate: 'sell_rate', openingStock: 'opening_stock', lowStock: 'low_alert', unit: 'unit', category: 'category', barcode: 'barcode', qty: 'qty', reason: 'adj_reason', productId: 'product', owner: 'shop_owner', footer: 'invoice_footer', wallets: 'wal_title', opening: 'close_opening', expenses: 'close_expenses', counted: 'close_counted'
    };
    var MONEY = { openingDue: 1, creditLimit: 1, discount: 1, charges: 1, paid: 1, amount: 1, buyRate: 1, sellRate: 1, opening: 1, expenses: 1, counted: 1 };
    var COL = { sales: 'tx_sale', purchases: 'tx_purchase', payments: 'tx_payment', adjustments: 'adjust_stock', customers: 'customer', suppliers: 'supplier', products: 'product', settings: 'nav_settings' };

    function show(field, v) {
      if (v == null || v === '') return '<span class="muted">—</span>';
      if (field === 'items' && Array.isArray(v)) return esc(v.map(function (x) { var p = Array.isArray(x) ? S.getRaw('products', x[0]) : null; return p ? H.pname(p) + ' ' + U.qty(x[1], p.unit) + ' × ' + money(x[2]) : ''; }).filter(Boolean).join(', '));
      if (MONEY[field] && typeof v === 'number') return money(v);
      if (field === 'method') return T('m_' + v);
      if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return U.date(v);
      if (field === 'productId') return esc(H.pname(S.getRaw('products', v)));
      if (/^(customer|supplier|party)Id$/.test(field)) { var p = S.getRaw('customers', v) || S.getRaw('suppliers', v); return esc(p ? p.name : '—'); }
      if (field === 'unit') return esc(U.unitLabel(v));
      if (field === 'category') return T('cat_' + v);
      if (typeof v === 'object' || /^[[{]/.test(v)) return '<span class="muted">…</span>';
      return esc(typeof v === 'number' ? U.num(v) : v);
    }

    function table(list, names) {
      return '<div class="table-wrap"><table class="table responsive"><thead><tr><th>' + T('acct_when') + '</th><th>' + T('acct_who') + '</th><th>' + T('acct_action') + '</th><th>' + T('acct_what') + '</th><th>' + T('hist_change') + '</th></tr></thead><tbody>' +
        (list.length ? list.map(function (x) {
          return '<tr><td data-label="' + T('acct_when') + '">' + esc(U.timeAgo(x.at)) + '</td><td data-label="' + T('acct_who') + '"><b>' + esc(names[x.by] || t('acct_unknown')) + '</b></td>' +
            '<td data-label="' + T('acct_action') + '"><span class="badge ' + (x.act === 'deleted' ? 'b-red' : x.act === 'restored' ? 'b-green' : 'b-amber') + '">' + T('act_' + x.act) + '</span></td>' +
            '<td data-label="' + T('acct_what') + '">' + T(COL[x.col] || 'details') + (x.no ? ' · ' + esc(x.no) : '') + '</td>' +
            '<td data-label="' + T('hist_change') + '">' + ((x.ch || []).length ? x.ch.map(function (c) { return '<div class="hist-line"><b>' + T(FIELD[c[0]] || 'hist_other') + '</b> <s>' + show(c[0], c[1]) + '</s> → ' + show(c[0], c[2]) + '</div>'; }).join('') : '—') + '</td></tr>';
        }).join('') : H.emptyRow(5, t('hist_none'))) + '</tbody></table></div>';
    }

    /** Card on the Accounts page. It loads when opened, because most visits do not need it. */
    function historyCard() { return A.isCloud() ? '<section class="card table-card"><div class="card-head pad"><h2>' + icon('list') + T('hist_title') + '</h2><button type="button" class="btn btn-ghost btn-sm" data-hist>' + icon('eye') + T('hist_show') + '</button></div><p class="muted pad-x">' + T('hist_desc') + '</p><div data-hist-body></div></section>' : ''; }
    function openHistory(el, names) {
      var box = el.querySelector('[data-hist-body]');
      box.innerHTML = '<p class="muted pad-x">' + T('loading') + '</p>';
      return A.history().then(function (r) { box.innerHTML = table(r.history || [], names); }, function (e) { box.innerHTML = '<p class="muted pad-x">' + esc(H.errorText(e)) + '</p>'; });
    }

    function mb(n) { return U.loc((Math.max(0, n) / 1048576).toFixed(n < 104857600 ? 1 : 0)) + ' MB'; }
    function storageBlock() { return '<div data-storage></div>'; }
    function loadStorage(el) {
      var box = el.querySelector('[data-storage]');
      if (!box || !A.isCloud()) return;
      A.storage().then(function (s) {
        var p = Math.min(100, s.used / s.limit * 100);
        box.innerHTML = '<div class="store-head"><b>' + T('store_used', { a: mb(s.used), b: mb(s.limit) }) + '</b><span class="muted">' + T('store_records', { n: U.num(s.records) }) + '</span></div><div class="store-bar"><i style="width:' + Math.max(1, p).toFixed(1) + '%"></i></div><p class="hint">' + T('store_room', { n: U.num(Math.floor(s.roomFor / 1000) * 1000) }) + '</p>';
      }, function () { box.innerHTML = ''; });
    }

    return { historyCard: historyCard, openHistory: openHistory, storageBlock: storageBlock, loadStorage: loadStorage };
  };
})(typeof self !== 'undefined' ? self : this);
