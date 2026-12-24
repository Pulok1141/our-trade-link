/*!
 * Our Trade Link — sends the "forgot password" code from the shop owner's own Gmail (free, no extra service)
 *
 * Settings (typed by the owner in Vercel, never kept in the code):
 *   OTL_MAIL_USER      the Gmail address that sends the codes
 *   OTL_MAIL_PASSWORD  a Google "App password" for it (16 letters; not the normal Gmail password)
 * Without them no mail is sent and the website says that codes are not switched on yet.
 */
'use strict';
const tls = require('tls');
const crypto = require('crypto');

const ADDRESS = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;
const b64 = (s) => Buffer.from(String(s), 'utf8').toString('base64');
const lines76 = (s) => s.replace(/(.{76})/g, '$1\r\n');
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** One mail over SMTP. Every answer of the mail server is checked; anything unexpected is an error. */
function smtpSend(o) {
  return new Promise((resolve, reject) => {
    const sock = o.connect ? o.connect() : tls.connect({ host: o.host, port: o.port, servername: o.host });
    const steps = [
      [220, 'EHLO our-trade-link'],
      [250, 'AUTH PLAIN ' + b64('\0' + o.user + '\0' + o.pass)],
      [235, 'MAIL FROM:<' + o.user + '>'],
      [250, 'RCPT TO:<' + o.to + '>'],
      [250, 'DATA'],
      [354, o.message.replace(/\r?\n/g, '\r\n').replace(/^\./gm, '..') + '\r\n.'],
      [250, 'QUIT']
    ];
    let i = 0, buf = '', over = false;
    const timer = setTimeout(() => end(new Error('mail timeout')), o.timeout || 20000);
    function end(err) {
      if (over) return;
      over = true;
      clearTimeout(timer);
      if (err) { sock.destroy(); reject(err); } else { sock.end(); resolve(); }
    }
    sock.setEncoding('utf8');
    sock.on('error', end);
    sock.on('close', () => end(new Error('mail connection closed')));
    sock.on('data', (d) => {
      buf += d;
      let m;
      // an answer can have several lines ("250-..."); its last line has a space after the number
      while (!over && (m = /^(?:\d{3}-[^\n]*\n)*(\d{3})(?: [^\n]*)?\r?\n/.exec(buf))) {
        buf = buf.slice(m[0].length);
        const [want, next] = steps[i];
        if (Number(m[1]) !== want) return end(Object.assign(new Error('mail step ' + i + ' answered ' + m[1]), { signIn: i === 2 && /^5/.test(m[1]) })); // never logs the address or password
        sock.write(next + '\r\n');
        if (++i === steps.length) return end();
      }
    });
  });
}

function compose(o) {
  const mark = 'otl' + crypto.randomBytes(12).toString('hex');
  const part = (type, body) => '--' + mark + '\r\nContent-Type: ' + type + '; charset=utf-8\r\nContent-Transfer-Encoding: base64\r\n\r\n' + lines76(b64(body)) + '\r\n';
  return ['From: "Our Trade Link" <' + o.from + '>', 'To: <' + o.to + '>', 'Subject: =?UTF-8?B?' + b64(o.subject) + '?=', 'Date: ' + new Date().toUTCString().replace('GMT', '+0000'),
    'Message-ID: <' + crypto.randomBytes(16).toString('hex') + '@' + o.from.split('@')[1] + '>', 'MIME-Version: 1.0', 'Auto-Submitted: auto-generated',
    'Content-Type: multipart/alternative; boundary="' + mark + '"', '', part('text/plain', o.text) + part('text/html', o.html) + '--' + mark + '--'].join('\r\n');
}

function page(rows) {
  return '<div style="max-width:460px;margin:0 auto;font-family:Segoe UI,Arial,sans-serif;color:#0b0b0d;border:1px solid #e4e4e7;border-radius:14px;overflow:hidden">' +
    '<div style="background:#0b0b0d;border-bottom:4px solid #e5172a;color:#fff;padding:16px 22px;font-size:18px;font-weight:700">Our Trade Link</div><div style="padding:22px;font-size:15px;line-height:1.6">' + rows.join('') + '</div></div>';
}

function createMailer(o) {
  o = o || {};
  const user = String(o.user || '').trim(), pass = String(o.pass || '').replace(/\s+/g, '');
  if (!ADDRESS.test(user) || !pass) return null;
  function send(to, subject, text, html) {
    if (!ADDRESS.test(to)) return Promise.reject(new Error('bad address'));
    return smtpSend({ host: o.host || 'smtp.gmail.com', port: o.port || 465, connect: o.connect, timeout: o.timeout, user, pass, to, message: compose({ from: user, to, subject, text, html }) });
  }
  return {
    sendCode: (x) => send(x.to, x.code + ' is your Our Trade Link code',
      'Your code: ' + x.code + '\n' + (x.account ? 'Account: ' + x.account + '\n' : '') + '\nEnter it in Our Trade Link to set a new password. It works for ' + x.minutes + ' minutes. Never give it to anyone.\nIf you did not ask for it, ignore this mail: your password stays the same.\n\n' +
      'আপনার কোড: ' + x.code + '\n\nনতুন পাসওয়ার্ড দিতে এটি Our Trade Link-এ লিখুন। কোডটি ' + x.minutes + ' মিনিট কাজ করবে। কাউকে দেবেন না।\nআপনি না চেয়ে থাকলে এই মেইল বাদ দিন: পাসওয়ার্ড আগের মতোই থাকবে।',
      page(['<p style="margin:0 0 6px">Hello ' + esc(x.name) + ',</p><p style="margin:0">Your code to set a new password:</p>',
        '<p style="margin:16px 0;font-size:34px;font-weight:800;letter-spacing:8px;color:#e5172a">' + esc(x.code) + '</p>',
        (x.account ? '<p style="margin:0 0 14px">Account: <b>' + esc(x.account) + '</b></p>' : '') + '<p style="margin:0 0 14px">It works for ' + x.minutes + ' minutes. Never give it to anyone. If you did not ask for it, ignore this mail: your password stays the same.</p>',
        '<p style="margin:0;color:#50505a">নতুন পাসওয়ার্ড দেওয়ার কোড এটি। ' + x.minutes + ' মিনিট কাজ করবে। কাউকে দেবেন না। আপনি না চেয়ে থাকলে এই মেইল বাদ দিন।</p>'])),
    sendChanged: (x) => send(x.to, 'Your Our Trade Link password was changed',
      'The password of your Our Trade Link account was just changed with a code from this Gmail. All other devices were signed out.\nIf this was not you, secure your Gmail first, then use "Forgot password?" again.\n\nআপনার পাসওয়ার্ড এইমাত্র বদলানো হয়েছে। আপনি না করে থাকলে আগে আপনার জিমেইল সুরক্ষিত করুন, তারপর আবার "পাসওয়ার্ড ভুলে গেছেন?" চাপুন।',
      page(['<p style="margin:0 0 14px">The password of your account was just changed with a code from this Gmail. All other devices were signed out. If this was not you, secure your Gmail first, then use “Forgot password?” again.</p>',
        '<p style="margin:0;color:#50505a">আপনার পাসওয়ার্ড এইমাত্র বদলানো হয়েছে। আপনি না করে থাকলে আগে আপনার জিমেইল সুরক্ষিত করুন।</p>']))
  };
}

module.exports = { createMailer };
