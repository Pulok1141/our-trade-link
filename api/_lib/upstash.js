/*!
 * Our Trade Link — Upstash Redis client over its REST API (plain HTTPS fetch, no packages)
 *
 *   cmd('GET', 'key')            one command
 *   pipeline([[...], [...]])     several commands in one request (not atomic)
 *   multi([[...], [...]])        several commands in one request, applied all together (atomic)
 */
'use strict';

class StoreError extends Error {
  constructor(message) { super(message); this.code = 'err_cloud_unavailable'; this.status = 503; }
}

function createUpstash(opts) {
  const base = String(opts.url || '').replace(/\/+$/, '');
  const token = String(opts.token || '');
  const doFetch = opts.fetch || globalThis.fetch;
  const timeoutMs = opts.timeoutMs || 8000;
  if (!/^https?:\/\//.test(base) || !token) throw new Error('Upstash URL and token are needed');

  async function post(path, body) {
    const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
    let res;
    try {
      res = await doFetch(base + path, {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: ctrl ? ctrl.signal : undefined
      });
    } catch (e) {
      throw new StoreError('online database unreachable: ' + (e && e.message));
    } finally {
      if (timer) clearTimeout(timer);
    }
    let json = null;
    try { json = await res.json(); } catch (e) { /* not JSON */ }
    if (!res.ok && !Array.isArray(json)) throw new StoreError('online database said ' + res.status + (json && json.error ? ': ' + json.error : ''));
    return json;
  }

  function args(list) { return list.map((a) => (typeof a === 'number' ? String(a) : a)); }
  function unwrap(r) {
    if (!r || typeof r !== 'object') throw new StoreError('bad answer from the online database');
    if (r.error) throw new StoreError(r.error);
    return r.result;
  }

  return {
    async cmd(...list) { return unwrap(await post('', args(list))); },
    async pipeline(cmds) {
      if (!cmds.length) return [];
      const out = await post('/pipeline', cmds.map(args));
      if (!Array.isArray(out)) throw new StoreError('bad answer from the online database');
      return out.map(unwrap);
    },
    async multi(cmds) {
      if (!cmds.length) return [];
      const out = await post('/multi-exec', cmds.map(args));
      if (!Array.isArray(out)) throw new StoreError(out && out.error ? out.error : 'transaction failed');
      return out.map(unwrap);
    }
  };
}

module.exports = { createUpstash, StoreError };
