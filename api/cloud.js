/*!
 * Our Trade Link — online API (Vercel Function). Every /api/... address is sent here (see vercel.json).
 * The online database is Upstash Redis, connected to the Vercel project from Storage. Vercel then
 * provides its address and key as environment variables; nothing secret is in this repository.
 */
'use strict';

const { createCloud } = require('./_lib/cloud.js');
const { createUpstash } = require('./_lib/upstash.js');
const { createHandler } = require('./_lib/http.js');
const { createAi } = require('./_lib/ai.js');
const { createMailer } = require('./_lib/mail.js');

let cloud;

// Online AI: free with the owner's own free Groq key. The paid AI gateway stays shut unless OTL_AI_PAID=1 is set on purpose.
const freeAi = () => env('GROQ_API_KEY'), paidAi = () => !freeAi() && process.env.OTL_AI_PAID === '1';

function env(...names) {
  for (const n of names) if (process.env[n]) return process.env[n];
  return '';
}

function getCloud() {
  if (cloud !== undefined) return cloud;
  let url = env('KV_REST_API_URL', 'UPSTASH_REDIS_REST_URL', 'OTL_REDIS_REST_URL');
  let token = env('KV_REST_API_TOKEN', 'UPSTASH_REDIS_REST_TOKEN', 'OTL_REDIS_REST_TOKEN');
  if (!url || !token) {
    // only a redis:// address was given: Upstash answers REST calls on the same host with the same password
    const m = /^rediss?:\/\/[^:]*:([^@]+)@([^:/]+)/.exec(env('KV_URL', 'REDIS_URL'));
    if (m && /\.upstash\.io$/.test(m[2])) { url = 'https://' + m[2]; token = decodeURIComponent(m[1]); }
  }
  cloud = url && token ? createCloud({ redis: createUpstash({ url, token }), ai: createAi({ provider: paidAi() ? 'gateway' : 'groq', log: (...a) => console.log(...a) }), mail: createMailer({ user: env('OTL_MAIL_USER'), pass: env('OTL_MAIL_PASSWORD') }), log: (...a) => console.log(...a) }) : null;
  return cloud;
}

const handler = createHandler({
  getCloud,
  origins: env('OTL_ALLOWED_ORIGINS').split(',').map((s) => s.trim()).filter(Boolean),
  aiKey: freeAi() || (paidAi() ? env('AI_GATEWAY_API_KEY') : ''),
  aiToken: paidAi(), // on Vercel the project can sign in to the gateway by itself
  cronSecret: env('CRON_SECRET')
});

module.exports = handler;
