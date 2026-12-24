/*!
 * A pretend AI gateway for trying and testing the online version on this computer.
 * It answers in the same shape as the real one, with simple made-up answers. Nothing leaves this computer.
 */
'use strict';
const calls = [];
let refuse = {}; // model -> HTTP status to answer with

function reply(status, body) { const s = JSON.stringify(body); return { ok: status >= 200 && status < 300, status, text: async () => s, json: async () => JSON.parse(s) }; }

function answerFor(req) {
  const user = req.messages[1].content, text = typeof user === 'string' ? user : user[0].text;
  const name = req.response_format && req.response_format.json_schema.name;
  const list = (label) => { const m = new RegExp(label + ':\\n(.*)').exec(text); try { return JSON.parse(m[1]); } catch (e) { return null; } };
  if (name === 'bill') {
    const p = list('PRODUCTS') || [], s = list('SUPPLIERS') || [], other = /claude|gpt/.test(req.model);
    const rows = [[p[0], 100, 495], [p[1], 2000, other ? 12 : 11]].filter((x) => x[0]).map((x) => ({ product: x[0].id, name: x[0].name, qty: x[1], rate: x[2] }));
    return { readable: true, supplier: s[0] || 'Test Supplier', date: null, items: rows, total: 71500, paid: 20000 };
  }
  if (name === 'entry') { const p = list('PRODUCTS') || []; return { type: 'sale', party: 'Abdul Karim', items: p[0] ? [{ product: p[0].id, name: p[0].name, qty: 10, rate: 520 }] : [], paid: 1000, discount: null, method: 'cash', date: null }; }
  if (name === 'advice') return { summary: 'Pretend advice: sales are steady this week.', actions: [{ title: 'Buy cement', why: 'Stock lasts only a few days.' }, { title: 'Collect old dues', why: 'Two customers have old bills.' }] };
  if (/payment reminders/.test(req.messages[0].content)) { const u = JSON.parse(text); return 'Dear ' + u.customer + ', this is a kind reminder about your due of ' + u.amount_due_taka + ' Taka. Thank you.'; }
  return 'Pretend answer from ' + req.model + '.';
}

async function fetch(url, init) {
  const req = JSON.parse(init.body);
  calls.push({ url, model: req.model, req, headers: init.headers });
  const no = refuse[req.model] || refuse['*'];
  if (/groq/.test(url) && (req.providerOptions || req.max_tokens || !(req.max_completion_tokens <= 2200) || JSON.stringify(req.messages).length > 5e6)) return reply(400, { error: { message: 'wrong fields for this service' } });
  if (no) return reply(no, { error: { message: no === 403 ? 'Customer verification required' : 'refused', type: no === 403 ? 'customer_verification_required' : 'error' } });
  const a = answerFor(req);
  return reply(200, { choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: typeof a === 'string' ? a : JSON.stringify(a) } }] });
}

module.exports = { fetch, calls, setRefuse: (r) => { refuse = r || {}; }, reset: () => { calls.length = 0; refuse = {}; } };
