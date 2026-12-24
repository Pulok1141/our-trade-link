/*!
 * Our Trade Link — a small in-memory Redis for tests and for trying the online version on one computer.
 * Speaks the same REST protocol as Upstash (POST /, /pipeline, /multi-exec), so the real client code is used.
 * Only the commands the app needs are here. Nothing is kept after the program stops.
 */
'use strict';

function createMemoryRedis(opts) {
  opts = opts || {};
  const now = opts.now || Date.now;
  const data = new Map();   // key -> { type, value, exp }
  let commands = 0;

  function live(key) {
    const e = data.get(key);
    if (!e) return null;
    if (e.exp && e.exp <= now()) { data.delete(key); return null; }
    return e;
  }
  function typed(key, type, create) {
    const e = live(key);
    if (e) {
      if (e.type !== type) throw new Error('WRONGTYPE Operation against a key holding the wrong kind of value');
      return e;
    }
    if (!create) return null;
    const fresh = { type, value: type === 'string' ? '' : type === 'hash' ? new Map() : type === 'zset' ? new Map() : type === 'set' ? new Set() : [], exp: 0 };
    data.set(key, fresh);
    return fresh;
  }
  function str(v) { return v == null ? null : String(v); }
  function int(v) { const n = Number(v); if (!Number.isInteger(n)) throw new Error('ERR value is not an integer or out of range'); return n; }
  function dropIfEmpty(key, e) {
    const size = e.type === 'list' ? e.value.length : e.value.size;
    if (!size) data.delete(key);
  }
  function scoreBound(s, isMin) {
    s = String(s);
    if (s === '-inf') return { v: -Infinity, ex: false };
    if (s === '+inf' || s === 'inf') return { v: Infinity, ex: false };
    if (s[0] === '(') return { v: Number(s.slice(1)), ex: true };
    return { v: Number(s), ex: false };
  }
  function fmtScore(n) { return String(n); }

  const C = {
    PING: () => 'PONG',
    GET(k) { const e = typed(k, 'string'); return e ? e.value : null; },
    SET(k, v, ...rest) {
      let nx = false, xx = false, exp = 0, keep = false;
      for (let i = 0; i < rest.length; i++) {
        const o = String(rest[i]).toUpperCase();
        if (o === 'NX') nx = true;
        else if (o === 'XX') xx = true;
        else if (o === 'EX') exp = now() + int(rest[++i]) * 1000;
        else if (o === 'PX') exp = now() + int(rest[++i]);
        else if (o === 'KEEPTTL') keep = true;
        else throw new Error('ERR syntax error');
      }
      const cur = live(k);
      if (nx && cur) return null;
      if (xx && !cur) return null;
      data.set(k, { type: 'string', value: String(v), exp: exp || (keep && cur ? cur.exp : 0) });
      return 'OK';
    },
    MGET(...keys) { return keys.map((k) => { const e = live(k); return e && e.type === 'string' ? e.value : null; }); },
    DEL(...keys) { let n = 0; keys.forEach((k) => { if (live(k)) { data.delete(k); n++; } }); return n; },
    EXISTS(...keys) { return keys.filter((k) => live(k)).length; },
    INCR(k) { return C.INCRBY(k, 1); },
    INCRBY(k, by) {
      const e = typed(k, 'string', true);
      const n = (e.value === '' ? 0 : int(e.value)) + int(by);
      e.value = String(n);
      return n;
    },
    EXPIRE(k, s) { const e = live(k); if (!e) return 0; e.exp = now() + int(s) * 1000; return 1; },
    TTL(k) { const e = live(k); if (!e) return -2; if (!e.exp) return -1; return Math.ceil((e.exp - now()) / 1000); },
    HGET(k, f) { const e = typed(k, 'hash'); return e ? str(e.value.get(String(f))) : null; },
    HSET(k, ...fv) {
      if (!fv.length || fv.length % 2) throw new Error('ERR wrong number of arguments for HSET');
      const e = typed(k, 'hash', true);
      let added = 0;
      for (let i = 0; i < fv.length; i += 2) { if (!e.value.has(String(fv[i]))) added++; e.value.set(String(fv[i]), String(fv[i + 1])); }
      return added;
    },
    HMGET(k, ...fs) { const e = typed(k, 'hash'); return fs.map((f) => (e ? str(e.value.get(String(f))) : null)); },
    HGETALL(k) { const e = typed(k, 'hash'); const out = []; if (e) e.value.forEach((v, f) => out.push(f, v)); return out; },
    HKEYS(k) { const e = typed(k, 'hash'); return e ? Array.from(e.value.keys()) : []; },
    HDEL(k, ...fs) { const e = typed(k, 'hash'); if (!e) return 0; let n = 0; fs.forEach((f) => { if (e.value.delete(String(f))) n++; }); dropIfEmpty(k, e); return n; },
    HEXISTS(k, f) { const e = typed(k, 'hash'); return e && e.value.has(String(f)) ? 1 : 0; },
    HLEN(k) { const e = typed(k, 'hash'); return e ? e.value.size : 0; },
    ZADD(k, ...sm) {
      if (!sm.length || sm.length % 2) throw new Error('ERR syntax error');
      const e = typed(k, 'zset', true);
      let added = 0;
      for (let i = 0; i < sm.length; i += 2) { if (!e.value.has(String(sm[i + 1]))) added++; e.value.set(String(sm[i + 1]), Number(sm[i])); }
      return added;
    },
    ZCARD(k) { const e = typed(k, 'zset'); return e ? e.value.size : 0; },
    ZRANGEBYSCORE(k, min, max, ...rest) {
      const e = typed(k, 'zset');
      if (!e) return [];
      let withScores = false, offset = 0, count = -1;
      for (let i = 0; i < rest.length; i++) {
        const o = String(rest[i]).toUpperCase();
        if (o === 'WITHSCORES') withScores = true;
        else if (o === 'LIMIT') { offset = int(rest[++i]); count = int(rest[++i]); }
        else throw new Error('ERR syntax error');
      }
      const lo = scoreBound(min, true), hi = scoreBound(max, false);
      const rows = Array.from(e.value.entries())
        .filter(([, s]) => (lo.ex ? s > lo.v : s >= lo.v) && (hi.ex ? s < hi.v : s <= hi.v))
        .sort((a, b) => a[1] - b[1] || (a[0] < b[0] ? -1 : 1));
      const page = count < 0 ? rows.slice(offset) : rows.slice(offset, offset + count);
      const out = [];
      page.forEach(([m, s]) => { out.push(m); if (withScores) out.push(fmtScore(s)); });
      return out;
    },
    SADD(k, ...ms) { const e = typed(k, 'set', true); let n = 0; ms.forEach((m) => { if (!e.value.has(String(m))) { e.value.add(String(m)); n++; } }); return n; },
    SREM(k, ...ms) { const e = typed(k, 'set'); if (!e) return 0; let n = 0; ms.forEach((m) => { if (e.value.delete(String(m))) n++; }); dropIfEmpty(k, e); return n; },
    SMEMBERS(k) { const e = typed(k, 'set'); return e ? Array.from(e.value) : []; },
    SCARD(k) { const e = typed(k, 'set'); return e ? e.value.size : 0; },
    LPUSH(k, ...vs) { const e = typed(k, 'list', true); vs.forEach((v) => e.value.unshift(String(v))); return e.value.length; },
    LLEN(k) { const e = typed(k, 'list'); return e ? e.value.length : 0; },
    LRANGE(k, a, b) {
      const e = typed(k, 'list');
      if (!e) return [];
      const len = e.value.length;
      let s = int(a), t = int(b);
      if (s < 0) s = Math.max(0, len + s);
      if (t < 0) t = len + t;
      return e.value.slice(s, t + 1);
    },
    LTRIM(k, a, b) {
      const e = typed(k, 'list');
      if (!e) return 'OK';
      const kept = C.LRANGE(k, a, b);
      e.value = kept;
      dropIfEmpty(k, e);
      return 'OK';
    }
  };

  function exec(list) {
    if (!Array.isArray(list) || !list.length) throw new Error('ERR empty command');
    const name = String(list[0]).toUpperCase();
    const fn = C[name];
    if (!fn) throw new Error("ERR unknown command '" + name + "'");
    commands++;
    return fn.apply(null, list.slice(1).map((a) => (typeof a === 'number' ? String(a) : a)));
  }
  function wrap(list) { try { return { result: exec(list) }; } catch (e) { return { error: e.message }; } }

  /** fetch() look-alike that answers like the Upstash REST API. */
  async function fakeFetch(url, init) {
    if (opts.down) throw new TypeError('fetch failed');
    const path = new URL(url).pathname.replace(/\/+$/, '');
    const auth = init && init.headers && init.headers.Authorization;
    const reply = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => JSON.parse(JSON.stringify(body)) });
    if (opts.token && auth !== 'Bearer ' + opts.token) return reply(401, { error: 'Unauthorized' });
    const body = JSON.parse(init.body);
    if (path.endsWith('/pipeline')) return reply(200, body.map(wrap));
    if (path.endsWith('/multi-exec')) return reply(200, body.map(wrap));
    const r = wrap(body);
    return reply(r.error ? 400 : 200, r);
  }

  return {
    exec,
    fetch: fakeFetch,
    keys: () => Array.from(data.keys()).filter((k) => live(k)),
    dump: (key) => { const e = live(key); return e ? e.value : null; },
    commandCount: () => commands,
    flushall: () => { data.clear(); },
    setDown: (v) => { opts.down = !!v; }
  };
}

module.exports = { createMemoryRedis };
