/*!
 * Our Trade Link — mobile banking (bKash, Nagad, Rocket, Upay), due reminders, small receipts
 * The shop's own wallet numbers are shown to customers; money goes straight to the shop's wallet, never through this app.
 */
(function (root) {
  'use strict';
  root.OTLViews = root.OTLViews || {};
  root.OTLViews.pay = function (H) {
    var C = H.C, S = H.S, U = H.U, I = root.OTLInsights, Q = root.OTLCodes;
    var t = H.t, T = H.T, esc = H.esc, icon = H.icon, money = H.money;
    var DIAL = { bkash: '*247#', nagad: '*167#', rocket: '*322#', upay: '*268#' };
    var TYPES = ['personal', 'agent', 'merchant'];

    function methodBadge(m) { return '<span class="pay-badge">' + icon(m === 'cash' ? 'money' : m === 'bank' || m === 'cheque' ? 'wallet' : 'phone') + T('m_' + (m || 'cash')) + '</span>'; }
    function isWallet(m) { return I.WALLETS.indexOf(m) >= 0; }

    /** The shop's own numbers: [{ method, number, type }] */
    function wallets() {
      var w = H.shop().wallets || {};
      return I.WALLETS.filter(function (m) { return w[m] && w[m].number; }).map(function (m) { return { method: m, number: w[m].number, type: TYPES.indexOf(w[m].type) >= 0 ? w[m].type : 'personal' }; });
    }
    function walletLine(w) { return t('m_' + w.method) + ': ' + w.number + ' (' + t('wal_' + w.type) + ')'; }

    /** Write a message in one language without changing the language of the screen. */
    // English messages say "Tk": the ৳ sign would make phone companies count (and charge) the SMS as a long one
    function inLang(lang, fn) { var was = U.prefs.lang; U.prefs.lang = lang; try { var s = fn(); return lang === 'en' ? s.replace(/৳\s?/g, 'Tk ') : s; } finally { U.prefs.lang = was; } }

    /* ---------- settings: the shop's numbers ---------- */

    function walletCard() {
      var w = H.shop().wallets || {};
      return '<section class="card"><div class="card-head"><h2>' + icon('phone') + T('wal_title') + '</h2></div><p class="muted">' + T('wal_desc') + '</p><form class="wallet-form" data-wallets novalidate autocomplete="off">' +
        I.WALLETS.map(function (m) {
          var x = w[m] || {};
          return '<div class="wallet-row"><b>' + T('m_' + m) + '</b><input class="input" name="' + m + '" inputmode="tel" maxlength="16" value="' + esc(x.number || '') + '" placeholder="01XXXXXXXXX" aria-label="' + T('m_' + m) + '">' +
            '<select class="input" name="' + m + '_type" aria-label="' + T('wal_type') + '">' + TYPES.map(function (y) { return '<option value="' + y + '"' + (x.type === y ? ' selected' : '') + '>' + T('wal_' + y) + '</option>'; }).join('') + '</select></div>';
        }).join('') + '<div class="form-errors" data-err hidden></div><div><button type="submit" class="btn btn-primary">' + icon('check') + T('save') + '</button></div></form><p class="hint">' + T('wal_note') + '</p></section>';
    }

    function bindWalletCard(el) {
      var f = el.querySelector('[data-wallets]');
      if (!f) return;
      f.addEventListener('submit', function (e) {
        e.preventDefault();
        var out = {}, bad = [];
        I.WALLETS.forEach(function (m) {
          var n = C.normalizeDigits(f[m].value).replace(/[^\d]/g, '').replace(/^88(?=01)/, '');
          if (!n) return;
          // a Rocket account is the mobile number plus one check digit
          if (!(m === 'rocket' ? /^01[3-9]\d{8,9}$/ : /^01[3-9]\d{8}$/).test(n)) { bad.push(t('m_' + m)); return; }
          out[m] = { number: n, type: f[m + '_type'].value };
        });
        var err = f.querySelector('[data-err]');
        err.hidden = !bad.length;
        if (bad.length) { err.textContent = t('wal_bad', { p: bad.join(', ') }); return; }
        S.save('settings', Object.assign({}, S.getRaw('settings', 'shop') || { id: 'shop' }, { id: 'shop', wallets: out, deleted: undefined }));
        U.toast(t('settings_saved'));
      });
    }

    /* ---------- transaction ID box (payment window and bill form) ---------- */

    function trxField(value, method, cls) {
      return '<label class="field ' + (cls || '') + '" data-trx-field' + (method && method !== 'cash' ? '' : ' hidden') + '><span class="label">' + T('trx_id') + ' <em>(' + T('optional') + ')</em></span>' +
        '<input class="input mono" name="trxId" maxlength="40" autocapitalize="characters" value="' + esc(value || '') + '" placeholder="9GH7K2L1MN"><span class="hint">' + T('trx_hint') + '</span></label>';
    }
    /** Resolves true when the ID is new, or the user says to save anyway. */
    function trxOk(trxId, exceptId) {
      var hit = I.trxUsedBy(H.data(), trxId, exceptId);
      return hit ? U.confirmBox(t('trx_used', { id: I.cleanTrx(trxId), no: hit.rec.no || '', d: U.date(hit.rec.date) }), { title: t('trx_used_title'), okText: t('trx_save_anyway'), danger: true }) : Promise.resolve(true);
    }

    /* ---------- how the customer pays ---------- */

    function payMessage(name, amount, list, lang) {
      return inLang(lang, function () {
        return t('pay_msg', { name: name, x: money(amount), shop: H.shopName() }) + '\n' + list.map(function (w) { return walletLine(w) + ' — ' + t('wal_do_' + w.type); }).join('\n') + '\n' + t('pay_msg_end');
      });
    }

    function collectModal(customerId, preset) {
      var c = S.get('customers', customerId);
      if (!c) return;
      var list = wallets();
      if (!list.length) {
        U.confirmBox(t('wal_none'), { title: t('wal_title'), okText: t('nav_settings') }).then(function (ok) { if (ok) H.go('#/settings'); });
        return;
      }
      var st = { w: list[0], amount: String(preset || C.customerSummary(c, H.data()).due || '') };
      U.modal({
        title: t('collect_title', { name: c.name }),
        body: '<div class="collect"><div class="segmented seg-full" data-wsel>' + list.map(function (w, i) { return '<label><input type="radio" name="w" value="' + i + '"' + (i ? '' : ' checked') + '><span>' + T('m_' + w.method) + '</span></label>'; }).join('') + '</div>' +
          H.field('pay_amount', '<input class="input input-lg" name="amount" inputmode="decimal" value="' + esc(st.amount) + '">', true) + '<div data-how></div><p class="hint">' + T('collect_note') + '</p></div>',
        footer: '<button type="button" class="btn btn-ghost" data-share>' + icon('send') + T('collect_send') + '</button><button type="button" class="btn btn-primary" data-got>' + icon('check') + T('collect_got') + '</button>',
        onMount: function (el, close) {
          var amt = el.querySelector('[name=amount]');
          function how() {
            var a = H.numOrNaN(amt.value), w = st.w;
            el.querySelector('[data-how]').innerHTML = '<div class="wallet-big"><small>' + T('m_' + w.method) + ' · ' + T('wal_' + w.type) + '</small><b class="mono">' + esc(U.loc(w.number.replace(/^(\d{5})(\d+)$/, '$1-$2'))) + '</b>' +
              '<button type="button" class="btn btn-soft btn-sm" data-copy>' + icon('copy') + T('copy_number') + '</button></div><ol class="help-steps">' +
              '<li>' + T('collect_s1', { app: t('m_' + w.method), code: DIAL[w.method] }) + '</li><li>' + T('collect_s2', { do: t('wal_do_' + w.type), n: w.number }) + '</li><li>' + T('collect_s3', { x: isFinite(a) && a > 0 ? money(a) : '—' }) + '</li><li>' + T('collect_s4') + '</li></ol>';
          }
          how();
          amt.addEventListener('input', how);
          el.querySelector('[data-wsel]').addEventListener('change', function (e) { st.w = list[+e.target.value]; how(); });
          el.addEventListener('click', function (e) {
            if (e.target.closest('[data-copy]')) H.copyText(st.w.number);
            if (e.target.closest('[data-share]')) { var a = H.numOrNaN(amt.value); sendModal(c, payMessage(c.name, a > 0 ? a : 0, [st.w], U.prefs.lang), function (lang) { return payMessage(c.name, a > 0 ? a : 0, [st.w], lang); }); }
            if (e.target.closest('[data-got]')) { var v = H.numOrNaN(amt.value); close(); H.paymentModal('customer', c.id, null, { amount: v > 0 ? v : '', method: st.w.method }); }
          });
        }
      });
    }

    /* ---------- sending a message: WhatsApp, SMS, copy, share ---------- */

    function smsHref(phone, text) { var id = C.normalizeIdentifier(phone || ''); return 'sms:' + (id && id.type === 'phone' ? '+88' + id.value : '') + (/iPhone|iPad|iPod/.test(navigator.userAgent) ? '&' : '?') + 'body=' + encodeURIComponent(text); }

    function sendModal(party, text, make, onSent, another) {
      var wa = I.waNumber(party.phone);
      U.modal({
        title: t('send_title', { name: party.name }),
        body: (make ? '<div class="segmented" data-mlang><label><input type="radio" name="ml" value="bn"' + (U.prefs.lang === 'bn' ? ' checked' : '') + '><span>বাংলা</span></label><label><input type="radio" name="ml" value="en"' + (U.prefs.lang === 'en' ? ' checked' : '') + '><span>English</span></label></div>' : '') +
          H.field('send_text', '<textarea class="input" name="text" rows="7"></textarea>') + '<div data-smart></div>' +
          (wa ? '' : '<p class="notice">' + icon('alert') + '<span>' + T('send_no_phone') + '</span></p>') +
          '<div class="send-row"><a class="btn btn-primary" data-send="wa" target="_blank" rel="noopener">' + icon('send') + 'WhatsApp</a><a class="btn btn-dark" data-send="sms">' + icon('mail') + 'SMS</a><button type="button" class="btn btn-ghost" data-send="copy">' + icon('copy') + T('copy') + '</button>' +
          (navigator.share ? '<button type="button" class="btn btn-ghost" data-send="share">' + icon('upload') + T('share') + '</button>' : '') + '</div><p class="hint">' + T('send_hint') + '</p>',
        onMount: function (el) {
          var box = el.querySelector('[name=text]');
          function links() {
            el.querySelector('[data-send=wa]').href = 'https://wa.me/' + wa + '?text=' + encodeURIComponent(box.value);
            el.querySelector('[data-send=sms]').href = smsHref(party.phone, box.value);
          }
          box.value = text; links();
          box.addEventListener('input', links);
          var ml = el.querySelector('[data-mlang]');
          if (ml) ml.addEventListener('change', function (e) { box.value = make(e.target.value); links(); });
          if (H.smartMessage && another) H.smartMessage(el.querySelector('[data-smart]'), party, function () { return box.value; }, function (s) { box.value = s; links(); }, function (i, row) { var l = ml && ml.querySelector(':checked'); return another(i, row, l ? l.value : U.prefs.lang); });
          el.addEventListener('click', function (e) {
            var b = e.target.closest('[data-send]');
            if (!b) return;
            if (b.dataset.send === 'copy') H.copyText(box.value);
            if (b.dataset.send === 'share') navigator.share({ text: box.value }).catch(function () { /* closed */ });
            if (onSent) { onSent(); onSent = null; }
          });
        }
      });
    }

    /* ---------- due reminders ---------- */

    /** The first line of a reminder in other words: friendly ones first, a firm one when the due is more than 60 days old. */
    function otherWords(i, row, lang) {
      var keys = row.oldestDays > 60 ? ['rem_w4', 'rem_w1', 'rem_w2', 'rem_w3'] : ['rem_w1', 'rem_w2', 'rem_w3'];
      return inLang(lang, function () { return t(keys[i % keys.length], { name: row.customer.name, shop: H.shopName(), x: money(row.due) }) + (row.oldestDate ? ' ' + t('rem_msg_old', { d: U.date(row.oldestDate) }) : ''); });
    }

    function reminderText(c, lang) {
      var d = H.data(), a = C.dueAging(c, d, 'customer', H.today());
      return inLang(lang, function () {
        var w = wallets(), sh = H.shop(), s = t('rem_msg', { name: c.name, shop: H.shopName(), x: money(a.due) });
        if (a.oldestDate) s += ' ' + t('rem_msg_old', { d: U.date(a.oldestDate) });
        s += '\n' + t('rem_msg_ask');
        if (w.length) s += '\n' + w.map(walletLine).join('\n');
        return s + '\n' + t('rem_msg_thanks', { shop: H.shopName() }) + (sh.phone ? ' ' + sh.phone : '');
      });
    }

    function remindModal(customerId) {
      var c = S.get('customers', customerId);
      if (!c) return;
      sendModal(c, reminderText(c, U.prefs.lang), function (lang) { return reminderText(c, lang); }, function () {
        var now = S.get('customers', customerId);
        if (now && now.remindedOn !== H.today()) S.save('customers', Object.assign({}, now, { remindedOn: H.today() }));
      }, otherWords);
    }

    function RemindersView() {
      var el = null;
      function body() {
        var list = I.reminderList(H.data(), H.today()), total = 0;
        list.forEach(function (x) { total += C.toUnits(x.due); });
        return '<div class="notice' + (list.length ? '' : ' ok') + '">' + icon(list.length ? 'info' : 'check') + '<span>' + (list.length ? T('rem_count', { n: U.loc(list.filter(function (x) { return x.ready; }).length), x: money(total / 100) }) : T('empty_due')) + '</span></div>' +
          '<div class="check-list">' + list.slice(0, 200).map(function (x) {
            var c = x.customer;
            return '<div class="check-item card' + (x.ready ? ' level-2' : '') + '"><span class="avatar">' + esc(U.initials(c.name)) + '</span><div class="ci-main"><b><a class="strong-link" href="#/customer/' + c.id + '">' + esc(c.name) + '</a> <span class="amt neg">' + money(x.due) + '</span></b><small>' +
              (x.oldestDays == null ? T('age_opening') : T('due_oldest') + ': ' + H.tn('days_n', x.oldestDays)) + ' · ' + (x.remindedOn ? T('rem_last', { d: U.date(x.remindedOn) }) : T('rem_never')) + (x.hasPhone ? '' : ' · ' + T('send_no_phone_short')) + '</small></div>' +
              '<div class="row-actions"><button type="button" class="btn btn-soft btn-sm" data-remind="' + c.id + '">' + icon('bell') + T('remind') + '</button><button type="button" class="btn btn-ghost btn-sm" data-collect="' + c.id + '">' + icon('phone') + T('collect') + '</button></div></div>';
          }).join('') + '</div>';
      }
      return {
        nav: 'reminders', title: function () { return t('rem_title'); },
        html: function () { return H.pageHead(t('rem_title'), T('rem_sub'), '<button type="button" class="btn btn-primary" data-sms-in>' + icon('mail') + T('sms_btn') + '</button>') + '<div data-body></div>'; },
        mount: function (node) { el = node; this.refresh(); },
        refresh: function () { if (el) el.querySelector('[data-body]').innerHTML = body(); }
      };
    }

    /* ---------- payment SMS -> payment entry ---------- */

    function smsModal(first) {
      U.modal({
        title: t('sms_title'),
        body: '<p class="muted">' + T('sms_desc') + '</p>' + H.field('sms_text', '<textarea class="input" name="sms" rows="5" placeholder="You have received Tk 5,000.00 from 01712345678 ... TrxID 9GH7K2L1MN at 05/12/2026 14:22" autofocus></textarea>') +
          (navigator.clipboard && navigator.clipboard.readText ? '<button type="button" class="btn btn-ghost btn-sm" data-paste>' + icon('copy') + T('sms_paste') + '</button>' : '') + '<div data-found></div>',
        footer: '<button type="button" class="btn btn-ghost" data-close>' + T('cancel') + '</button><button type="button" class="btn btn-primary" data-next disabled>' + icon('check') + T('sms_next') + '</button>',
        onMount: function (el, close) {
          var box = el.querySelector('[name=sms]'), next = el.querySelector('[data-next]'), found = null;
          function read() {
            found = I.parsePaymentSms(box.value);
            var out = el.querySelector('[data-found]');
            next.disabled = !found;
            if (!found) { out.innerHTML = box.value.trim() ? '<p class="notice">' + icon('alert') + '<span>' + T('sms_bad') + '</span></p>' : ''; return; }
            var isIn = found.direction === 'in', col = isIn ? 'customers' : 'suppliers', d = H.data();
            var match = I.partyByPhone(d[col], found.phone), used = found.trxId && I.trxUsedBy(d, found.trxId);
            var list = S.all(col).sort(function (a, b) { return a.name.localeCompare(b.name); });
            out.innerHTML = '<dl class="me-facts sms-facts"><div><dt>' + T('amount') + '</dt><dd><b>' + money(found.amount) + '</b></dd></div><div><dt>' + T('method') + '</dt><dd>' + (found.method ? T('m_' + found.method) : '—') + '</dd></div><div><dt>' + T('trx_id') + '</dt><dd class="mono">' + esc(found.trxId || '—') + '</dd></div><div><dt>' + T('phone') + '</dt><dd>' + esc(found.phone || '—') + '</dd></div><div><dt>' + T('date') + '</dt><dd>' + (found.date ? U.date(found.date) : T('today')) + '</dd></div></dl>' +
              (used ? '<p class="notice">' + icon('alert') + '<span>' + T('trx_used', { id: found.trxId, no: used.rec.no || '', d: U.date(used.rec.date) }) + '</span></p>' : '') +
              H.field(isIn ? 'customer' : 'supplier', '<select class="input" name="who"><option value="">—</option>' + list.map(function (p) { return '<option value="' + p.id + '"' + (match && match.id === p.id ? ' selected' : '') + '>' + esc(p.name + (p.phone ? ' · ' + p.phone : '')) + '</option>'; }).join('') + '</select>', true, '', match ? T('sms_matched') : T('sms_pick'));
            next.disabled = !match;
          }
          box.addEventListener('input', read);
          el.addEventListener('change', function (e) { if (e.target.name === 'who') next.disabled = !e.target.value; });
          var p = el.querySelector('[data-paste]');
          if (p) p.addEventListener('click', function () { navigator.clipboard.readText().then(function (s) { box.value = s; read(); }, function () { box.focus(); U.toast(t('sms_paste_no'), 'info'); }); });
          next.addEventListener('click', function () {
            var who = el.querySelector('[name=who]').value;
            if (!found || !who) return;
            var today = H.today();
            close();
            H.paymentModal(found.direction === 'in' ? 'customer' : 'supplier', who, null, { amount: found.amount, method: found.method || 'bkash', trxId: found.trxId, date: found.date && found.date <= today ? found.date : today });
          });
          if (first) { box.value = first; read(); }
        }
      });
    }

    /* ---------- small receipts for 58 mm and 80 mm printers ---------- */

    function rHead(title) {
      var sh = H.shop();
      return '<div class="rc-shop">' + esc(H.shopName()) + '</div>' + [sh.address, sh.phone].filter(Boolean).map(function (x) { return '<div class="rc-c">' + esc(x) + '</div>'; }).join('') + '<div class="rc-title">' + T(title) + '</div>';
    }
    function rLine(a, b, cls) { return '<div class="rc-line ' + (cls || '') + '"><span>' + a + '</span><span>' + b + '</span></div>'; }
    function rFoot(no) {
      var w = wallets();
      return (w.length ? '<div class="rc-sep"></div>' + w.map(function (x) { return '<div class="rc-c">' + esc(walletLine(x)) + '</div>'; }).join('') : '') +
        '<div class="rc-sep"></div><div class="rc-c">' + esc(H.shop().footer || t('inv_thanks')) + '</div>' + (no ? '<div class="rc-code">' + Q.barcodeSvg(no, { height: 34, text: true }) + '</div>' : '');
    }

    function billReceipt(kind, doc) {
      var isSale = kind === 'sale', party = S.getRaw(isSale ? 'customers' : 'suppliers', doc[isSale ? 'customerId' : 'supplierId']) || { name: '—' };
      var b = H.invoiceBalances(kind, doc, party), tt = b.tt;
      return '<div class="rc">' + rHead(isSale ? 'inv_title' : 'inv_purchase_title') + rLine(esc(doc.no || ''), U.date(doc.date)) + rLine(T(isSale ? 'customer' : 'supplier'), esc(party.name)) + (party.phone ? rLine('', esc(party.phone)) : '') + '<div class="rc-sep"></div>' +
        (doc.items || []).map(function (it) {
          var p = S.getRaw('products', it.productId);
          return '<div class="rc-item"><b>' + esc(H.pname(p)) + '</b>' + rLine(esc(U.qty(it.qty, p ? p.unit : 'bag')) + ' × ' + money(it.rate), money(C.lineAmount(it.qty, it.rate))) + '</div>';
        }).join('') + '<div class="rc-sep"></div>' + (tt.discount || tt.charges ? rLine(T('subtotal'), money(tt.subtotal)) : '') + (tt.discount ? rLine(T('discount'), money(-tt.discount)) : '') + (tt.charges ? rLine(T('charges'), money(tt.charges)) : '') +
        rLine(T('total_bill'), money(tt.total), 'big') + rLine(T('paid') + (tt.paid ? ' (' + T('m_' + (doc.method || 'cash')) + ')' : ''), money(tt.paid)) + (doc.trxId ? rLine('TrxID', esc(doc.trxId)) : '') + rLine(T('due'), money(tt.due)) +
        (party.id && (b.prev || b.after !== tt.due) ? '<div class="rc-sep"></div>' + rLine(T('inv_prev_due'), money(b.prev)) + rLine(T('inv_balance_after'), money(b.after), 'big') : '') + rFoot(doc.no) + '</div>';
    }

    function moneyReceipt(p) {
      var kind = p.partyType, isIn = kind === 'customer', party = S.getRaw(isIn ? 'customers' : 'suppliers', p.partyId) || { name: '—' };
      var bal = party.id ? C.partySummary(party, H.data(), kind) : { due: 0, advance: 0 };
      return '<div class="rc">' + rHead(isIn ? 'rc_money_title' : 'rc_paid_title') + rLine(esc(p.no || ''), U.date(p.date)) + rLine(T(isIn ? 'customer' : 'supplier'), esc(party.name)) + '<div class="rc-sep"></div>' +
        rLine(T('amount'), money(p.amount), 'big') + rLine(T('method'), T('m_' + (p.method || 'cash'))) + (p.trxId ? rLine('TrxID', esc(p.trxId)) : '') + (p.note ? rLine(T('note'), esc(p.note)) : '') + '<div class="rc-sep"></div>' + rLine(T(bal.advance > 0 ? 'advance' : 'rc_due_now'), money(bal.advance > 0 ? bal.advance : bal.due), 'big') + rFoot(p.no) + '</div>';
    }

    function printReceipt(html, width) {
      // the paper is exactly as long as the receipt, so the printer does not feed blank paper
      var probe = document.createElement('div');
      probe.className = 'rc-probe w' + width;
      probe.innerHTML = html;
      document.body.appendChild(probe);
      var mm = Math.ceil(probe.offsetHeight * 25.4 / 96) + 8;
      probe.remove();
      U.printHtml('<div class="rc-paper w' + width + '">' + html + '</div>', '@page{size:' + width + 'mm ' + Math.max(60, mm) + 'mm;margin:0}');
    }

    function receiptModal(html) {
      var width = U.lsGet('otl:receipt', '80') === '58' ? '58' : '80';
      U.modal({
        title: t('rc_title'), size: 'sm',
        body: '<div class="segmented seg-full" data-rw><label><input type="radio" name="rw" value="58"' + (width === '58' ? ' checked' : '') + '><span>' + U.loc(58) + ' mm</span></label><label><input type="radio" name="rw" value="80"' + (width === '80' ? ' checked' : '') + '><span>' + U.loc(80) + ' mm</span></label></div><div class="rc-preview"><div class="rc-paper w' + width + '">' + html + '</div></div><p class="hint">' + T('rc_hint') + '</p>',
        footer: '<button type="button" class="btn btn-ghost" data-close>' + T('cancel') + '</button><button type="button" class="btn btn-primary" data-print>' + icon('print') + T('print') + '</button>',
        onMount: function (el) {
          el.querySelector('[data-rw]').addEventListener('change', function (e) { width = e.target.value; U.lsSet('otl:receipt', width); el.querySelector('.rc-paper').className = 'rc-paper w' + width; });
          el.querySelector('[data-print]').addEventListener('click', function () { printReceipt(html, width); });
        }
      });
    }

    /* ---------- sending a bill to the customer ---------- */

    function shareBill(kind, doc, btn) {
      var isSale = kind === 'sale', party = S.getRaw(isSale ? 'customers' : 'suppliers', doc[isSale ? 'customerId' : 'supplierId']) || { name: '—' };
      var make = function (lang) {
        return inLang(lang, function () {
          var b = H.invoiceBalances(kind, doc, party), w = isSale && b.after > 0 ? wallets() : [];
          return t('bill_msg', { name: party.name, shop: H.shopName(), no: doc.no || '', d: U.date(doc.date) }) + '\n' + H.itemsSummary(doc.items, H.byId(H.data().products)) + '\n' + t('total_bill') + ': ' + money(b.tt.total) + '\n' + t('paid') + ': ' + money(b.tt.paid) + '\n' + t('inv_balance_after') + ': ' + money(b.after) + (w.length ? '\n' + w.map(walletLine).join('\n') : '') + '\n' + t('inv_thanks');
        });
      };
      var asText = function () { sendModal(party, make(U.prefs.lang), make); };
      if (!navigator.canShare || !root.OTLInvoiceExport) return asText();
      btn.disabled = true;
      root.OTLInvoiceExport.pdfBlob(H.invoiceModel(kind, doc), (doc.no || 'Invoice') + ' - ' + H.shopName()).then(function (blob) {
        btn.disabled = false;
        var file = new File([blob], H.invoiceFileName(kind, doc, 'pdf'), { type: 'application/pdf' });
        if (!navigator.canShare({ files: [file] })) return asText();
        return navigator.share({ files: [file], title: doc.no || '' }).catch(function (e) { if (e && e.name !== 'AbortError') asText(); });
      }, function () { btn.disabled = false; asText(); });
    }

    // buttons that appear on several screens
    document.addEventListener('click', function (e) {
      var b = e.target.closest && e.target.closest('[data-remind],[data-collect],[data-sms-in]');
      if (!b) return;
      if (b.dataset.remind) remindModal(b.dataset.remind);
      else if (b.dataset.collect) collectModal(b.dataset.collect);
      else smsModal();
    });

    return {
      methodBadge: methodBadge, isWallet: isWallet, wallets: wallets, walletLine: walletLine, walletCard: walletCard, bindWalletCard: bindWalletCard, trxField: trxField, trxOk: trxOk, inLang: inLang,
      collectModal: collectModal, remindModal: remindModal, reminderText: reminderText, sendModal: sendModal, smsModal: smsModal, RemindersView: RemindersView,
      billReceipt: billReceipt, moneyReceipt: moneyReceipt, receiptModal: receiptModal, shareBill: shareBill
    };
  };
})(typeof self !== 'undefined' ? self : this);
