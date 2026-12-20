/*!
 * Our Trade Link — Offline-first data store + live sync
 *
 * Every record lives in IndexedDB on this device (localStorage fallback), so the app works
 * with no internet. When the Our Trade Link server is reachable, changes are pushed/pulled
 * automatically (last-write-wins per record) and other devices are notified instantly via
 * Server-Sent Events. Other open tabs on the same device are kept in step with BroadcastChannel.
 */
(function (root) {
  'use strict';

  var COLS = ['products', 'customers', 'suppliers', 'sales', 'purchases', 'payments', 'adjustments', 'settings'];
  var DB_NAME = 'our-trade-link';
  var DB_VERSION = 1;
  var LS_KEY = 'otl:db';
  var KEY_STORAGE = 'otl:key';

  var state = {};
  COLS.forEach(function (c) { state[c] = new Map(); });
  var meta = { k: 'meta', deviceId: '', lastRev: 0, dbId: null };
  var outbox = new Set();
  var listeners = new Set();
  var statusListeners = new Set();
  var adapter = null;
  var version = 0;
  var snapshotCache = null;
  var snapshotVersion = -1;

  /**
   * Is there a shop server behind this page? Not when the file is opened directly, and not on a
   * static website such as GitHub Pages (marked by <meta name="otl-server" content="none"> or a
   * *.github.io address). Then everything is saved on this device only, with no sync.
   */
  function detectServer() {
    if (!/^https?:$/.test(location.protocol)) return false;
    var m = root.document && document.querySelector('meta[name="otl-server"]');
    if (m && m.getAttribute('content') === 'none') return false;
    if (/\.github\.io$/i.test(location.hostname)) return false;
    return true;
  }
  var canServer = detectServer();
  var status = { mode: canServer ? 'connecting' : 'local', pending: 0, lastSync: 0, syncing: false, storage: 'indexeddb' };
  var serverSeen = false;
  var syncing = false;
  var inited = false;
  var syncAgain = false;
  var syncTimer = null;
  var events = null;
  var channel = null;

  /* ---------------- utilities ---------------- */

  function uid() {
    var b = new Uint8Array(12);
    (root.crypto || root.msCrypto).getRandomValues(b);
    var s = Date.now().toString(36);
    for (var i = 0; i < b.length; i++) s += (b[i] % 36).toString(36);
    return s;
  }

  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function keyOf(col, id) { return col + '/' + id; }
  function splitKey(k) { var i = k.indexOf('/'); return [k.slice(0, i), k.slice(i + 1)]; }
  function reqP(r) { return new Promise(function (res, rej) { r.onsuccess = function () { res(r.result); }; r.onerror = function () { rej(r.error); }; }); }

  /* ---------------- storage adapters ---------------- */

  var IDBAdapter = {
    name: 'indexeddb',
    db: null,
    open: function () {
      var self = this;
      return new Promise(function (resolve, reject) {
        if (!root.indexedDB) return reject(new Error('no indexedDB'));
        var r;
        try { r = indexedDB.open(DB_NAME, DB_VERSION); } catch (e) { return reject(e); }
        r.onupgradeneeded = function () {
          var d = r.result;
          if (!d.objectStoreNames.contains('records')) d.createObjectStore('records', { keyPath: 'k' });
          if (!d.objectStoreNames.contains('meta')) d.createObjectStore('meta', { keyPath: 'k' });
          if (!d.objectStoreNames.contains('outbox')) d.createObjectStore('outbox', { keyPath: 'k' });
        };
        r.onsuccess = function () { self.db = r.result; resolve(); };
        r.onerror = function () { reject(r.error); };
        r.onblocked = function () { reject(new Error('blocked')); };
      });
    },
    loadAll: function () {
      var t = this.db.transaction(['records', 'meta', 'outbox'], 'readonly');
      return Promise.all([
        reqP(t.objectStore('records').getAll()),
        reqP(t.objectStore('meta').get('meta')),
        reqP(t.objectStore('outbox').getAllKeys())
      ]).then(function (r) {
        return { records: r[0].map(function (x) { return { col: x.col, rec: x.rec }; }), meta: r[1], outbox: r[2] };
      });
    },
    write: function (w) {
      var self = this;
      return new Promise(function (resolve, reject) {
        var t = self.db.transaction(['records', 'meta', 'outbox'], 'readwrite');
        var rs = t.objectStore('records'), ob = t.objectStore('outbox');
        (w.records || []).forEach(function (x) { rs.put({ k: keyOf(x.col, x.rec.id), col: x.col, rec: x.rec }); });
        (w.outboxAdd || []).forEach(function (k) { ob.put({ k: k }); });
        (w.outboxDel || []).forEach(function (k) { ob.delete(k); });
        if (w.meta) t.objectStore('meta').put(w.meta);
        t.oncomplete = function () { resolve(); };
        t.onerror = function () { reject(t.error); };
        t.onabort = function () { reject(t.error || new Error('aborted')); };
      });
    },
    outboxKeys: function () {
      return reqP(this.db.transaction('outbox', 'readonly').objectStore('outbox').getAllKeys());
    }
  };

  var LSAdapter = {
    name: 'localstorage',
    data: null,
    open: function () {
      var raw = localStorage.getItem(LS_KEY);
      this.data = raw ? JSON.parse(raw) : { records: {}, meta: null, outbox: {} };
      return Promise.resolve();
    },
    loadAll: function () {
      var d = this.data, recs = [];
      for (var k in d.records) recs.push(d.records[k]);
      return Promise.resolve({ records: recs, meta: d.meta, outbox: Object.keys(d.outbox) });
    },
    write: function (w) {
      var d = this.data;
      (w.records || []).forEach(function (x) { d.records[keyOf(x.col, x.rec.id)] = { col: x.col, rec: x.rec }; });
      (w.outboxAdd || []).forEach(function (k) { d.outbox[k] = 1; });
      (w.outboxDel || []).forEach(function (k) { delete d.outbox[k]; });
      if (w.meta) d.meta = w.meta;
      localStorage.setItem(LS_KEY, JSON.stringify(d));
      return Promise.resolve();
    },
    outboxKeys: function () { return Promise.resolve(Object.keys(this.data.outbox)); }
  };

  /* ---------------- events ---------------- */

  function notify(source, items) {
    version++;
    listeners.forEach(function (fn) { try { fn({ source: source, items: items || [] }); } catch (e) { console.error(e); } });
  }

  function setStatus(patch) {
    for (var k in patch) status[k] = patch[k];
    status.pending = outbox.size;
    statusListeners.forEach(function (fn) { try { fn(Object.assign({}, status)); } catch (e) { console.error(e); } });
  }

  /* ---------------- public data API ---------------- */

  function all(col) {
    var out = [];
    state[col].forEach(function (r) { if (!r.deleted) out.push(r); });
    return out;
  }

  function get(col, id) {
    var r = state[col].get(id);
    return r && !r.deleted ? r : null;
  }

  function getRaw(col, id) { return state[col].get(id) || null; }

  /** All records (including tombstones) for the calculation engine. Cached until data changes. */
  function snapshot() {
    if (snapshotVersion === version && snapshotCache) return snapshotCache;
    var s = {};
    COLS.forEach(function (c) { s[c] = Array.from(state[c].values()); });
    snapshotCache = s;
    snapshotVersion = version;
    return s;
  }

  /** Save (insert or update) records. Returns the saved copies. */
  function saveMany(items, opts) {
    opts = opts || {};
    var now = Date.now();
    var writes = [], keys = [];
    items.forEach(function (it) {
      if (COLS.indexOf(it.col) === -1) throw new Error('Unknown collection ' + it.col);
      var rec = clone(it.rec);
      var existing = rec.id ? state[it.col].get(rec.id) : null;
      if (!rec.id) rec.id = uid();
      rec.createdAt = existing && existing.createdAt ? existing.createdAt : (rec.createdAt || now);
      // who entered / changed / deleted it (the signed-in account)
      if (actor && !opts.keepTime) {
        if (existing && existing.createdBy) rec.createdBy = existing.createdBy;
        else if (!existing) rec.createdBy = actor;
        rec.updatedBy = actor;
        if (rec.deleted && !(existing && existing.deleted)) { rec.deletedBy = actor; rec.deletedAt = now; }
        if (!rec.deleted) { delete rec.deletedBy; delete rec.deletedAt; }
      }
      // always newer than the version it is based on (protects against device clock differences)
      rec.updatedAt = opts.keepTime && rec.updatedAt ? rec.updatedAt : Math.max(now, existing ? (existing.updatedAt || 0) + 1 : 0);
      if (!rec.deleted) delete rec.deleted;
      delete rec._rev;
      state[it.col].set(rec.id, rec);
      writes.push({ col: it.col, rec: rec });
      keys.push(keyOf(it.col, rec.id));
      outbox.add(keyOf(it.col, rec.id));
    });
    var p = adapter.write({ records: writes, outboxAdd: keys }).catch(function (e) {
      console.error('Storage write failed', e);
      if (root.OTLApp && root.OTLApp.storageError) root.OTLApp.storageError(e);
    });
    notify('local', writes);
    broadcastTabs(writes);
    setStatus({});
    scheduleSync(700);
    return { saved: writes.map(function (w) { return w.rec; }), done: p };
  }

  function save(col, rec) {
    return saveMany([{ col: col, rec: rec }]).saved[0];
  }

  function remove(col, id) {
    var r = state[col].get(id);
    if (!r) return null;
    var copy = clone(r);
    copy.deleted = true;
    return save(col, copy);
  }

  function on(fn) { listeners.add(fn); return function () { listeners.delete(fn); }; }
  function onStatus(fn) { statusListeners.add(fn); fn(Object.assign({}, status)); return function () { statusListeners.delete(fn); }; }

  /* ---------------- multi-tab ---------------- */

  function broadcastTabs(writes) {
    if (!channel) return;
    try { channel.postMessage({ type: 'records', items: writes }); } catch (e) { /* ignore */ }
  }

  function setupChannel() {
    if (!root.BroadcastChannel) return;
    channel = new BroadcastChannel('otl-sync');
    channel.onmessage = function (ev) {
      var m = ev.data || {};
      if (m.type !== 'records') return;
      var applied = [];
      (m.items || []).forEach(function (x) {
        if (!state[x.col]) return;
        var cur = state[x.col].get(x.rec.id);
        if (!cur || x.rec.updatedAt > cur.updatedAt) {
          state[x.col].set(x.rec.id, x.rec);
          applied.push(x);
        }
      });
      if (applied.length) notify('tab', applied);
    };
  }

  /* ---------------- sync ---------------- */

  /* signed-in account: token for the server, id stamped on every change */
  var authToken = '';
  var actor = null;
  function setAuth(token, userId) {
    var changed = (token || '') !== authToken;
    authToken = token || '';
    actor = userId || null;
    if (changed) {
      reconnectEvents();
      if (authToken) { setStatus({ mode: 'connecting', authReason: '' }); scheduleSync(20); }
      else { clearTimeout(syncTimer); setStatus({ mode: serverSeen ? 'offline' : status.mode, syncing: false }); }
    }
  }

  function accessKey() { try { return localStorage.getItem(KEY_STORAGE) || ''; } catch (e) { return ''; } }
  function setAccessKey(k) { try { localStorage.setItem(KEY_STORAGE, k || ''); } catch (e) { /* ignore */ } reconnectEvents(); scheduleSync(10); }

  function headers() {
    var h = { 'Content-Type': 'application/json' };
    var k = accessKey();
    if (k) h['X-OTL-Key'] = k;
    if (authToken) h.Authorization = 'Bearer ' + authToken;
    return h;
  }

  function scheduleSync(ms) {
    if (!canServer) return;
    clearTimeout(syncTimer);
    syncTimer = setTimeout(sync, ms == null ? 500 : ms);
  }

  function fetchTimeout(url, opts, ms) {
    var ctrl = root.AbortController ? new AbortController() : null;
    var t = ctrl ? setTimeout(function () { ctrl.abort(); }, ms) : null;
    if (ctrl) opts.signal = ctrl.signal;
    return fetch(url, opts).finally(function () { if (t) clearTimeout(t); });
  }

  function sync() {
    if (!canServer || !inited) return Promise.resolve(false);
    if (syncing) { syncAgain = true; return Promise.resolve(false); }
    if (!authToken) {
      // signed in on this device without the server (offline): check if the server is back
      return fetchTimeout('api/health', { cache: 'no-store' }, 6000).then(function (r) {
        if (!authToken) setStatus({ mode: r.ok ? 'auth' : 'offline', authReason: 'signin', syncing: false });
      }, function () {
        if (!authToken) setStatus({ mode: serverSeen || meta.dbId ? 'offline' : 'local', syncing: false });
      }).then(function () { return false; });
    }
    var tokenUsed = authToken;
    if (root.navigator && navigator.onLine === false && serverSeen) {
      setStatus({ mode: 'offline', syncing: false });
      return Promise.resolve(false);
    }
    syncing = true;
    setStatus({ syncing: true });
    var sent = [];
    return adapter.outboxKeys().then(function (stored) {
      stored.forEach(function (k) { outbox.add(k); });
      outbox.forEach(function (k) {
        var p = splitKey(k);
        var rec = state[p[0]] && state[p[0]].get(p[1]);
        if (rec) sent.push({ col: p[0], rec: rec });
      });
      return fetchTimeout('api/sync', {
        method: 'POST',
        headers: headers(),
        cache: 'no-store',
        body: JSON.stringify({ sinceRev: meta.lastRev, dbId: meta.dbId, deviceId: meta.deviceId, changes: sent })
      }, 20000);
    }).then(function (res) {
      if (res.status === 401) {
        return res.json().catch(function () { return {}; }).then(function (j) {
          var e = new Error('auth'); e.auth = true; e.reason = j && j.error === 'signin' ? 'signin' : 'key'; throw e;
        });
      }
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return res.json();
    }).then(function (data) {
      if (!data || data.ok !== true) throw new Error('bad response');
      var outboxDel = [];
      sent.forEach(function (x) {
        var cur = state[x.col].get(x.rec.id);
        var k = keyOf(x.col, x.rec.id);
        if (cur && cur.updatedAt === x.rec.updatedAt) { outbox.delete(k); outboxDel.push(k); }
      });
      var applied = [];
      (data.changes || []).forEach(function (x) {
        if (!state[x.col] || !x.rec || !x.rec.id) return;
        var cur = state[x.col].get(x.rec.id);
        if (!cur || x.rec.updatedAt > cur.updatedAt) {
          var rec = Object.assign({}, x.rec);
          delete rec._rev;
          state[x.col].set(rec.id, rec);
          applied.push({ col: x.col, rec: rec });
          var k = keyOf(x.col, rec.id);
          if (outbox.has(k)) { outbox.delete(k); outboxDel.push(k); }
        }
      });
      var outboxAdd = [];
      if (data.reset) {
        // server database is new or was replaced: upload everything this device knows
        COLS.forEach(function (c) { state[c].forEach(function (r) { var k = keyOf(c, r.id); outbox.add(k); outboxAdd.push(k); }); });
        syncAgain = true;
      }
      meta.lastRev = data.rev;
      meta.dbId = data.dbId;
      meta.lastSync = Date.now();
      serverSeen = true;
      return adapter.write({ records: applied, outboxDel: outboxDel, outboxAdd: outboxAdd, meta: Object.assign({}, meta) }).then(function () {
        if (applied.length) { notify('remote', applied); broadcastTabs(applied); }
        ensureEvents();
        setStatus({ mode: 'online', lastSync: meta.lastSync, syncing: false });
        return true;
      });
    }).catch(function (e) {
      if (e && e.auth && tokenUsed !== authToken) { syncAgain = true; return false; } // signed in/out while this was running
      if (e && e.auth) setStatus({ mode: 'auth', authReason: e.reason, syncing: false });
      else setStatus({ mode: serverSeen || meta.dbId ? 'offline' : 'local', syncing: false });
      return false;
    }).finally(function () {
      syncing = false;
      if (syncAgain) { syncAgain = false; scheduleSync(200); }
    });
  }

  function ensureEvents() {
    if (events || !root.EventSource || !canServer || !authToken) return;
    var k = accessKey();
    events = new EventSource('api/events?token=' + encodeURIComponent(authToken) + (k ? '&key=' + encodeURIComponent(k) : ''));
    events.addEventListener('rev', function (ev) {
      try {
        var d = JSON.parse(ev.data);
        if (d.rev !== meta.lastRev || d.dbId !== meta.dbId) scheduleSync(50);
      } catch (e) { /* ignore */ }
    });
    events.onerror = function () {
      if (events && events.readyState === 2) { events = null; }
      setTimeout(function () { scheduleSync(100); }, 1500);
    };
  }

  function reconnectEvents() {
    if (events) { try { events.close(); } catch (e) { /* ignore */ } events = null; }
  }

  /* ---------------- backup / restore ---------------- */

  function exportAll() {
    var data = {};
    COLS.forEach(function (c) { data[c] = Array.from(state[c].values()).filter(function (r) { return !r.deleted; }); });
    return { app: 'Our Trade Link', format: 1, exportedAt: new Date().toISOString(), data: data };
  }

  /** Replace all data with a backup. Records not in the backup are deleted (and the deletion syncs). */
  function importAll(backup) {
    if (!backup || !backup.data || typeof backup.data !== 'object') throw new Error('invalid_backup');
    var items = [];
    var keep = {};
    COLS.forEach(function (c) {
      var list = Array.isArray(backup.data[c]) ? backup.data[c] : [];
      list.forEach(function (r) {
        if (!r || typeof r !== 'object' || typeof r.id !== 'string') return;
        keep[keyOf(c, r.id)] = true;
        var copy = clone(r);
        delete copy.deleted;
        items.push({ col: c, rec: copy });
      });
    });
    COLS.forEach(function (c) {
      state[c].forEach(function (r) {
        if (!keep[keyOf(c, r.id)] && !r.deleted) {
          var copy = clone(r);
          copy.deleted = true;
          items.push({ col: c, rec: copy });
        }
      });
    });
    return saveMany(items);
  }

  /* ---------------- init ---------------- */

  function init() {
    return IDBAdapter.open().then(function () { adapter = IDBAdapter; }, function () {
      adapter = LSAdapter;
      return LSAdapter.open();
    }).then(function () {
      status.storage = adapter.name;
      return adapter.loadAll();
    }).then(function (loaded) {
      loaded.records.forEach(function (x) { if (state[x.col]) state[x.col].set(x.rec.id, x.rec); });
      (loaded.outbox || []).forEach(function (k) { outbox.add(k); });
      if (loaded.meta) meta = Object.assign(meta, loaded.meta);
      if (meta.lastSync) status.lastSync = meta.lastSync;
      if (!meta.deviceId) {
        meta.deviceId = uid();
        return adapter.write({ meta: Object.assign({}, meta) });
      }
    }).then(function () {
      version++;
      inited = true;
      setupChannel();
      if (root.navigator && navigator.storage && navigator.storage.persist) {
        navigator.storage.persist().catch(function () { /* ignore */ });
      }
      if (canServer) {
        root.addEventListener('online', function () { scheduleSync(100); });
        root.addEventListener('offline', function () { setStatus({ mode: serverSeen ? 'offline' : status.mode }); });
        document.addEventListener('visibilitychange', function () { if (!document.hidden) scheduleSync(100); });
        setInterval(function () { scheduleSync(0); }, 20000);
        scheduleSync(50);
      }
      setStatus({});
    });
  }

  root.OTLStore = {
    COLS: COLS,
    init: init,
    uid: uid,
    all: all,
    get: get,
    getRaw: getRaw,
    snapshot: snapshot,
    save: save,
    saveMany: saveMany,
    remove: remove,
    on: on,
    onStatus: onStatus,
    syncNow: function () { return sync(); },
    setAuth: setAuth,
    serverAvailable: function () { return canServer; },
    exportAll: exportAll,
    importAll: importAll,
    accessKey: accessKey,
    setAccessKey: setAccessKey,
    status: function () { return Object.assign({}, status); },
    meta: function () { return Object.assign({}, meta); }
  };
})(typeof self !== 'undefined' ? self : this);
