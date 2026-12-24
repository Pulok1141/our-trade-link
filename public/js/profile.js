/*!
 * Our Trade Link — profile pictures, and the password check before all data is erased or replaced
 * A picture is made small on the device itself (the original photo, with its place and time, is never uploaded)
 * and saved with the shop's own data, so it shows on every device of that shop and nowhere else.
 */
(function (root) {
  'use strict';
  root.OTLViews = root.OTLViews || {};
  root.OTLViews.profile = function (H) {
    var U = H.U, S = H.S, A = root.OTLAuth;
    var t = H.t, T = H.T, esc = H.esc, icon = H.icon;
    var SAFE_IMG = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+\/=]+$/;
    var SIDE = 256, MAX_CHARS = 40000, MAX_FILE = 30 * 1024 * 1024;

    /* ---------- picture ---------- */

    function photoId(userId) { return 'photo-' + userId; }
    function photoOf(userId) {
      var r = S.get('settings', photoId(userId));
      return r && SAFE_IMG.test(r.img || '') ? r.img : '';
    }
    function inside(user) {
      var img = photoOf(user.id);
      return img ? '<img src="' + img + '" alt="">' : esc(U.initials(user.name));
    }
    /** The round-cornered picture of an account: the photo, or the first letters of the name. */
    function avatar(user, size) {
      return '<span class="avatar' + (size ? ' ' + size : '') + '" data-avatar="' + esc(user.id) + '" data-avatar-name="' + esc(user.name) + '">' + inside(user) + '</span>';
    }
    /** Own picture on the Accounts page: press it to change it. */
    function avatarButton(user) {
      var label = T(photoOf(user.id) ? 'photo_change' : 'photo_add');
      return '<button type="button" class="avatar-btn" data-photo title="' + label + '" aria-label="' + label + '">' + avatar(user, 'lg') + '<i>' + icon('camera') + '</i></button>';
    }
    /** A picture saved on another device appears here too, without opening the page again. */
    function refreshAvatars() {
      document.querySelectorAll('[data-avatar]').forEach(function (el) {
        var img = photoOf(el.getAttribute('data-avatar')), old = el.querySelector('img');
        if ((old ? old.getAttribute('src') : '') !== img) el.innerHTML = inside({ id: el.getAttribute('data-avatar'), name: el.getAttribute('data-avatar-name') });
      });
    }
    S.on(refreshAvatars);

    function photoModal() {
      var user = A.session().user, had = photoOf(user.id);
      var pic = null, zoom = 1, x = 0, y = 0; // x, y: how far the picture is moved, in parts of the frame
      U.modal({
        title: t('photo_title'), size: 'sm',
        body: '<div class="photo-edit"><canvas width="' + SIDE + '" height="' + SIDE + '" hidden></canvas><div class="photo-now">' + avatar(user, 'xl') + '</div>' +
          '<label class="photo-zoom" hidden><span>' + T('photo_zoom') + '</span><input type="range" min="1" max="4" step="0.02" value="1"></label>' +
          '<p class="hint" data-drag hidden>' + T('photo_drag') + '</p><div class="form-errors" role="alert" data-err hidden></div>' +
          '<div class="btn-row"><label class="btn btn-ghost file-btn">' + icon('camera') + T('photo_choose') + '<input type="file" accept="image/*" hidden></label>' +
          (had ? '<button type="button" class="btn btn-ghost" data-remove>' + icon('trash') + T('photo_remove') + '</button>' : '') + '</div>' +
          '<p class="hint">' + icon('lock') + T('photo_note') + '</p></div>',
        footer: '<button type="button" class="btn btn-ghost" data-close>' + T('cancel') + '</button><button type="button" class="btn btn-primary" data-save disabled>' + icon('check') + T('save') + '</button>',
        onMount: function (el, close) {
          var c = el.querySelector('canvas'), range = el.querySelector('[type=range]'), err = el.querySelector('[data-err]'), save = el.querySelector('[data-save]');

          function paint(g, side) {
            var k = Math.max(side / pic.width, side / pic.height) * zoom, w = pic.width * k, h = pic.height * k;
            var mx = (w - side) / 2 / side, my = (h - side) / 2 / side;
            x = Math.max(-mx, Math.min(mx, x)); y = Math.max(-my, Math.min(my, y)); // never an empty edge
            g.fillStyle = '#fff'; g.fillRect(0, 0, side, side);
            g.imageSmoothingQuality = 'high';
            g.drawImage(pic, (side - w) / 2 + x * side, (side - h) / 2 + y * side, w, h);
          }
          function draw() { paint(c.getContext('2d'), SIDE); }
          function fail(key) { err.textContent = t(key); err.hidden = false; }

          el.querySelector('[type=file]').addEventListener('change', function (e) {
            var file = e.target.files[0];
            e.target.value = '';
            err.hidden = true;
            if (!file) return;
            if (!/^image\//.test(file.type || 'image/') || file.size > MAX_FILE) { fail('photo_bad'); return; }
            var url = URL.createObjectURL(file), img = new Image();
            img.onload = function () {
              // a smaller copy first: moving a 12-megapixel photo would not be smooth on a phone
              var k = Math.min(1, 1400 / Math.max(img.naturalWidth, img.naturalHeight)), small = document.createElement('canvas');
              small.width = Math.max(1, Math.round(img.naturalWidth * k)); small.height = Math.max(1, Math.round(img.naturalHeight * k));
              small.getContext('2d').drawImage(img, 0, 0, small.width, small.height);
              URL.revokeObjectURL(url);
              pic = small; zoom = 1; x = 0; y = 0; range.value = 1;
              c.hidden = false; el.querySelector('.photo-now').hidden = true; el.querySelector('.photo-zoom').hidden = false; el.querySelector('[data-drag]').hidden = false;
              save.disabled = false;
              draw();
            };
            img.onerror = function () { URL.revokeObjectURL(url); fail('photo_bad'); };
            img.src = url;
          });
          range.addEventListener('input', function () { zoom = Number(range.value) || 1; draw(); });
          var from = null;
          c.addEventListener('pointerdown', function (e) { from = { px: e.clientX, py: e.clientY, x: x, y: y }; try { c.setPointerCapture(e.pointerId); } catch (e2) { /* ignore */ } });
          c.addEventListener('pointermove', function (e) {
            if (!from) return;
            var w = c.getBoundingClientRect().width;
            x = from.x + (e.clientX - from.px) / w; y = from.y + (e.clientY - from.py) / w;
            draw();
          });
          ['pointerup', 'pointercancel'].forEach(function (n) { c.addEventListener(n, function () { from = null; }); });

          save.addEventListener('click', function () {
            if (!pic) return;
            draw();
            var q = 0.86, img = c.toDataURL('image/jpeg', q);
            while (img.length > MAX_CHARS && q > 0.3) { q -= 0.1; img = c.toDataURL('image/jpeg', q); }
            var rec = Object.assign({}, S.getRaw('settings', photoId(user.id)) || {}, { id: photoId(user.id), img: img });
            delete rec.deleted;
            S.save('settings', rec);
            refreshAvatars(); close(); U.toast(t('photo_saved'));
          });
          var rm = el.querySelector('[data-remove]');
          if (rm) rm.addEventListener('click', function () {
            S.save('settings', { id: photoId(user.id), img: '', createdAt: S.getRaw('settings', photoId(user.id)).createdAt });
            refreshAvatars(); close(); U.toast(t('photo_removed'));
          });
        }
      });
    }

    /* ---------- password before everything is erased or replaced ---------- */

    /** Online shops: only the owner may erase or replace everything. */
    function mayErase() { var s = A.session(); return !!s && (!A.isCloud() || s.user.role === 'owner'); }

    /**
     * Asks for the password of the signed-in account. Answers { copy: true|false } when it is right, else null.
     * Nothing may be erased or replaced without that answer.
     */
    function askPassword(o) {
      return new Promise(function (resolve) {
        var s = A.session(), answer = null;
        if (!s || !mayErase()) { U.toast(t('err_owner_only'), 'error'); resolve(null); return; }
        U.modal({
          title: o.title, size: 'sm',
          body: '<p class="confirm-msg">' + esc(o.message) + '</p><form class="grid" data-pass novalidate>' +
            H.field('safe_pw', H.pwInput('password', 'new-password'), true, '', T('safe_note', { id: s.user.identifier })) +
            '<label class="switch"><input type="checkbox" name="copy" checked><span class="track"></span>' + T('safe_copy') + '</label>' +
            '<div class="form-errors" role="alert" data-err hidden></div><button type="submit" hidden></button></form>',
          footer: '<button type="button" class="btn btn-ghost" data-close>' + T('cancel') + '</button><button type="button" class="btn btn-danger" data-ok disabled>' + icon('lock') + esc(o.okText) + '</button>',
          onMount: function (el, close) {
            H.bindEyes(el);
            var f = el.querySelector('[data-pass]'), ok = el.querySelector('[data-ok]'), err = el.querySelector('[data-err]'), busy = false;
            f.password.addEventListener('input', function () { ok.disabled = busy || !f.password.value; });
            function submit(e) {
              if (e) e.preventDefault();
              if (busy || !f.password.value) return;
              busy = true; ok.disabled = true; ok.classList.add('loading'); err.hidden = true;
              A.verifyPassword(f.password.value).then(function () {
                var now = A.session();
                if (!now || now.user.id !== s.user.id || !el.isConnected) return; // signed out or closed meanwhile
                answer = { copy: f.copy.checked };
                close();
              }, function (e2) {
                busy = false; ok.classList.remove('loading');
                f.password.value = ''; f.password.focus();
                err.textContent = H.errorText(e2); err.hidden = false;
              });
            }
            f.addEventListener('submit', submit);
            ok.addEventListener('click', submit);
          },
          onClose: function () { resolve(answer); }
        });
      });
    }

    /* Many entries deleted without the password: the server put them back. Offer to do it properly. */
    var putBack = [], putBackShop = null, asking = false;
    S.onRefused(function (list) {
      if (putBackShop !== S.currentShop()) { putBack = []; putBackShop = S.currentShop(); }
      putBack = putBack.concat(list);
      if (asking) return;
      asking = true;
      setTimeout(function () { // one delete can arrive in several uploads
        if (!H.signedIn()) { putBack = []; asking = false; return; }
        if (!mayErase()) { U.toast(t('wipe_owner', { n: U.loc(putBack.length) }), 'error'); putBack = []; asking = false; return; }
        askPassword({ title: t('wipe_title'), message: t('wipe_ask', { n: U.loc(putBack.length) }), okText: t('delete') }).then(function (yes) {
          var ids = putBack, same = putBackShop === S.currentShop();
          putBack = []; asking = false;
          if (!yes || !same) return;
          var undo = H.keepCopy(yes);
          S.saveMany(ids.map(function (x) { return { col: x.col, rec: S.getRaw(x.col, x.id) }; }).filter(function (x) { return x.rec && !x.rec.deleted; })
            .map(function (x) { return { col: x.col, rec: Object.assign({}, x.rec, { deleted: true }) }; }));
          U.toast(t('deleted'), 'success', undo);
        });
      }, 800);
    });

    /* ---------- forgot password ---------- */

    function forgotModal(prefill) {
      var id = H.C.normalizeIdentifier(prefill), timer = null;
      if (!A.isCloud()) { // shop computer or device only: no mail can be sent from there
        U.modal({ title: t('forgot_link'), size: 'sm', body: '<p>' + T('auth_forgot') + '</p>', footer: '<button type="button" class="btn btn-primary" data-close>' + T('ok') + '</button>' });
        return;
      }
      U.modal({
        title: t('forgot_title'), size: 'sm',
        body: '<form class="grid" data-ask novalidate><p class="muted">' + T('forgot_s1') + '</p>' +
          H.field('gmail_or_mobile', '<input class="input" name="identifier" type="text" inputmode="email" autocapitalize="none" spellcheck="false" autocomplete="username" placeholder="name@gmail.com · 01XXXXXXXXX" value="' + esc(id ? id.value : '') + '">', true) +
          '<button type="submit" class="btn btn-primary btn-block">' + icon('mail') + T('forgot_send') + '</button></form>' +
          '<form class="grid" data-set novalidate hidden><p class="notice">' + icon('mail') + '<span data-sent></span></p><input type="hidden" name="identifier" autocomplete="username">' +
          H.field('forgot_code', '<input class="input code-input" name="code" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="8" placeholder="••••••">', true) +
          H.field('new_password', H.pwInput('password', 'new-password'), true, '', T('password_hint')) +
          H.field('confirm_password', H.pwInput('confirm', 'new-password'), true) +
          '<button type="submit" class="btn btn-primary btn-block">' + icon('check') + T('forgot_save') + '</button>' +
          '<button type="button" class="btn btn-ghost btn-block" data-again disabled></button></form>' +
          '<div class="form-errors" role="alert" data-err hidden></div>',
        footer: '<button type="button" class="btn btn-ghost" data-close>' + T('cancel') + '</button>',
        onClose: function () { clearInterval(timer); },
        onMount: function (el, close) {
          H.bindEyes(el);
          var ask = el.querySelector('[data-ask]'), set = el.querySelector('[data-set]'), err = el.querySelector('[data-err]'), again = el.querySelector('[data-again]'), who = '';
          function fail(e) { err.textContent = e.code ? H.errorText(e) : t('err_generic'); err.hidden = false; err.scrollIntoView({ block: 'nearest' }); }
          function work(btn, promise, done) {
            err.hidden = true; btn.disabled = true; btn.classList.add('loading');
            promise.then(function (r) { btn.classList.remove('loading'); btn.disabled = false; done(r); }, function (e) { btn.classList.remove('loading'); btn.disabled = false; fail(e); });
          }
          function countdown(s) {
            clearInterval(timer);
            var until = Date.now() + s * 1000;
            function tick() {
              var left = Math.ceil((until - Date.now()) / 1000);
              again.disabled = left > 0;
              again.textContent = left > 0 ? t('forgot_wait', { s: U.loc(left) }) : t('forgot_again');
              if (left <= 0) clearInterval(timer);
            }
            timer = setInterval(tick, 1000);
            tick();
          }
          function sent(r) {
            ask.hidden = true; set.hidden = false;
            set.identifier.value = who;
            el.querySelector('[data-sent]').textContent = t('forgot_sent', { id: who, m: U.loc(r.minutes || 10) });
            set.code.value = ''; set.code.focus();
            countdown(r.wait || 60);
          }
          ask.addEventListener('submit', function (e) {
            e.preventDefault();
            var x = H.C.normalizeIdentifier(ask.identifier.value);
            who = x ? x.value : '';
            work(ask.querySelector('[type=submit]'), A.forgot(ask.identifier.value), sent);
          });
          again.addEventListener('click', function () { work(again, A.forgot(who), sent); });
          set.addEventListener('submit', function (e) {
            e.preventDefault();
            var code = H.C.normalizeDigits(set.code.value).replace(/\D/g, '');
            if (code.length !== 6) { fail({ code: 'err_code_6' }); set.code.focus(); return; }
            if (set.password.value !== set.confirm.value) { fail({ code: 'err_password_match' }); return; }
            work(set.querySelector('[type=submit]'), A.recover({ identifier: who, code: code, password: set.password.value }), function (s) {
              close();
              U.toast(t('forgot_done'), 'success');
              H.enterApp(s);
            });
          });
          if (!ask.identifier.value) setTimeout(function () { ask.identifier.focus(); }, 80);
        }
      });
    }

    /* ---------- accounts with a mobile number: the Gmail that gets the codes ---------- */

    /** The server said this account has no Gmail yet, so a forgotten password could not be replaced by its person. */
    function needsGmail(u) { return A.isCloud() && !!u && u.idType === 'phone' && u.hasGmail === false; }

    function recoveryLine(u) {
      if (!A.isCloud() || u.idType !== 'phone') return '';
      if (needsGmail(u)) return '<div class="notice recovery-note" data-recovery-note>' + icon('mail') + '<div><span>' + T('recovery_missing') + '</span><button type="button" class="btn btn-primary btn-sm" data-recovery>' + icon('plus') + T('recovery_add') + '</button></div></div>';
      return u.recovery ? '<div class="me-id recovery-line">' + icon('mail') + '<span><small>' + T('recovery_gmail') + '</small><b>' + esc(u.recovery) + '</b></span><button type="button" class="btn btn-ghost btn-sm" data-recovery>' + T('recovery_change') + '</button></div>' : '';
    }

    function recoveryModal(done) {
      var s = A.session();
      if (!s || document.querySelector('[data-recform]')) return;
      U.modal({
        title: t('recovery_title'), size: 'sm',
        body: '<form class="grid" data-recform novalidate><p class="muted">' + T('recovery_desc') + '</p>' +
          H.field('recovery_gmail', '<input class="input" name="gmail" type="email" inputmode="email" autocomplete="email" placeholder="yourname@gmail.com" value="' + esc(s.user.recovery || '') + '">', true) +
          H.field('current_password', H.pwInput('password', 'current-password'), true) +
          '<div class="form-errors" role="alert" data-err hidden></div><button type="submit" hidden></button></form>',
        footer: '<button type="button" class="btn btn-ghost" data-close>' + T('move_later') + '</button><button type="button" class="btn btn-primary" data-ok>' + icon('check') + T('save') + '</button>',
        onMount: function (el, close) {
          H.bindEyes(el);
          var f = el.querySelector('[data-recform]'), ok = el.querySelector('[data-ok]'), err = el.querySelector('[data-err]');
          function submit(e) {
            if (e) e.preventDefault();
            if (ok.disabled) return;
            err.hidden = true; ok.disabled = true; ok.classList.add('loading');
            A.setRecovery(f.gmail.value, f.password.value).then(function (u) {
              close();
              U.toast(t('recovery_saved', { id: u.recovery }), 'success');
              if (done) done(u);
            }, function (e2) {
              ok.disabled = false; ok.classList.remove('loading');
              err.textContent = H.errorText(e2); err.hidden = false;
            });
          }
          f.addEventListener('submit', submit);
          ok.addEventListener('click', submit);
        }
      });
    }

    return { needsGmail: needsGmail, recoveryLine: recoveryLine, recoveryModal: recoveryModal, forgotModal: forgotModal, avatar: avatar, avatarButton: avatarButton, photoModal: photoModal, askPassword: askPassword, mayErase: mayErase };
  };
})(typeof self !== 'undefined' ? self : this);
