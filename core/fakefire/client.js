/* bots/core/fakefire/client.js — the stand-in Firebase SDK (v8 "compat" API surface) served in
   place of the gstatic firebase-*-compat.js scripts (modular.js wraps it for the v9+ modular SDK). Talks to hub.js over SSE + POST.
   Covers what a typical Realtime Database app uses: initializeApp, anonymous auth, ref / child /
   set / update / push / remove / once / on("value") / off, orderByChild / equalTo / limitToLast /
   limitToFirst, snapshots (val, key, forEach, exists, child), ServerValue.TIMESTAMP.
   Behaves like the real SDK where it matters:
     - a local write fires this device's listeners at once (synchronously), then goes to the server;
     - a refused write is rolled back locally and its promise rejects (PERMISSION_DENIED);
     - a listener on a path the rules don't let you read never fires (and logs a warning);
     - bad values (undefined, NaN, keys with . # $ / [ ]) throw synchronously, like the SDK;
     - offline: writes queue and apply locally; going online resyncs and sends them in order.
   Needs window.__FAKEFIRE = { base } (set by the bot runner) and FakeTree (tree.js) loaded first. */
(function () {
  const T = window.FakeTree;
  const CFG = window.__FAKEFIRE || {};
  const store = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (_) { return null; } };
  const rid = (n) => { const a = new Uint8Array(n); crypto.getRandomValues(a); return [...a].map((x) => (x % 36).toString(36)).join(""); };
  const cid = "c" + rid(10);
  const S = {
    cid, server: null, pending: [], inflight: new Map(), visible: null, ready: false, online: true, seq: 0, listeners: [], waiters: [], es: null, unsent: [],
  };
  window.__fakefire = S;

  // ---- data: server tree + this device's unacknowledged writes ----
  function recompute() {
    if (!S.pending.length) S.visible = S.server;
    else { let t = T.clone(S.server); for (const w of S.pending) for (const p of w.puts) t = T.setAt(t, T.split(p.path), T.clone(p.value)); S.visible = t; }
    fire();
  }
  function fire() {
    if (!S.ready) return;
    for (const l of S.listeners.slice()) {
      if (!l.allowed || l.dead) continue;
      const node = T.query(T.get(S.visible, T.split(l.path)), l.q);
      const j = JSON.stringify(node) + "|" + (node && node.__order ? node.__order.join(",") : "");
      if (l.last === j) continue;
      l.last = j;
      if (CFG.trace && /combat/.test(l.path)) (S.trace || (S.trace = [])).push([Date.now() % 100000, "fire", l.path, j.slice(0, 2000)]);
      try { l.cb(new DataSnapshot(l.path, node)); } catch (e) { setTimeout(() => { throw e; }); }
    }
  }

  // ---- transport ----
  function connect() {
    if (S.es) { try { S.es.close(); } catch (_) {} }
    const es = new EventSource(`${CFG.base}/stream?cid=${cid}&uid=${encodeURIComponent(Auth.uid || "")}`);
    S.es = es;
    es.addEventListener("snapshot", (e) => {
      if (!S.online) return;
      const d = JSON.parse(e.data);
      S.server = d.tree; S.ready = true;
      if (typeof d.now === "number") S.offset = d.now - Date.now();   // .info/serverTimeOffset
      S.pending = S.pending.filter((w) => w.seq > (d.acked || 0)); // acks lost while offline
      for (const [seq, w] of S.inflight) if (seq <= (d.acked || 0)) { S.inflight.delete(seq); w.resolve(); }
      flush(); recompute();
      const w = S.waiters; S.waiters = []; w.forEach((f) => f());
    });
    es.addEventListener("op", (e) => {
      if (!S.online) return;
      const op = JSON.parse(e.data);
      if (CFG.trace && op.puts.some((p) => /combat/.test(p.path))) (S.trace || (S.trace = [])).push([Date.now() % 100000, "op", op.from === cid ? "mine" : "theirs", op.seq, S.pending.length]);
      for (const p of op.puts) S.server = T.setAt(S.server, T.split(p.path), T.clone(p.value));
      if (op.from === cid) S.pending = S.pending.filter((w) => w.seq !== op.seq);
      recompute();
    });
    es.onerror = () => {};
  }
  const serverNow = () => Date.now() + (S.offset || 0);
  const whenReady = () => (S.ready ? Promise.resolve() : new Promise((r) => S.waiters.push(r)));
  // One connection keeps order: a read sent after a write is answered after that write lands.
  // The writes to wait for are the ones sent before the read, taken at the call (not a later tick).
  const readUp = (path, q) => { const earlier = Promise.all(S.pending.map((w) => w.done));
    return whenReady().then(() => (S.online ? earlier.then(() => post("read", { cid, uid: Auth.uid, path, q })) : { ok: true })); }; /* offline: the cache answers */
  function flush() {
    if (!S.online || !S.ready) return;
    const batch = S.unsent; S.unsent = [];
    // The server applies one device's writes in order, holding any that arrive early; each response
    // settles every write it applied (this one, and any earlier-held ones it released). A write the
    // server is still holding stays pending — its promise resolves only once it has really landed.
    for (const w of batch) { S.inflight.set(w.seq, w); post("write", { cid, uid: Auth.uid, seq: w.seq, op: w.op, path: w.path, value: w.value }).then((res) => {
      for (const r of res || []) {
        const x = S.inflight.get(r.seq); if (!x) continue; S.inflight.delete(r.seq);
        if (r.ok) { x.resolve(); continue; }
        S.pending = S.pending.filter((p) => p.seq !== x.seq); recompute();
        const err = new Error(`${r.error}: Client doesn't have permission to access the desired data.`); err.code = "PERMISSION_DENIED";
        console.warn(`FIREBASE WARNING: ${x.op} at ${r.path || "/" + x.path} failed: permission_denied`);
        x.reject(err);
      }
    }, () => { S.inflight.delete(w.seq); S.unsent.push(w); }); }
  }
  const post = (what, body) => fetch(`${CFG.base}/${what}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.json());

  // A write: validate (sync throw), apply locally, fire listeners, queue for the server.
  function write(op, path, value, fn) {
    T.validatePath(fn, path);
    if (op === "update") { if (!value || typeof value !== "object") throw new Error(`${fn} failed: First argument must be an object containing the children to replace.`); for (const [k, v] of Object.entries(value)) { T.validatePath(fn, k); T.validate(fn, v, k); } }
    else if (value !== null) T.validate(fn, value);
    const now = serverNow();   // like the SDK: this device's clock corrected by the server's offset
    const puts = op === "update" ? Object.entries(value).map(([k, v]) => ({ path: T.join(T.split(path).concat(T.split(k))), value: T.store(v, now) })) : [{ path: T.join(T.split(path)), value: T.store(value, now) }];
    let resolve, reject;
    const p = new Promise((a, b) => { resolve = a; reject = b; });
    const w = { seq: ++S.seq, op, path: T.join(T.split(path)), value, puts, resolve, reject };
    w.done = p.then(() => {}, () => {});
    S.pending.push(w); S.unsent.push(w);
    recompute();
    flush();
    return p;
  }

  // ---- snapshots, references, queries ----
  class DataSnapshot {
    constructor(path, node) { this._path = path; this._node = node; const parts = T.split(path); this.key = parts.length ? parts[parts.length - 1] : null; this.ref = new Reference(path); }
    val() { return T.toVal(this._node); }
    exportVal() { return this.val(); }
    exists() { return this._node !== null && this._node !== undefined; }
    child(p) { return new DataSnapshot(T.join(T.split(this._path).concat(T.split(p))), T.get(this._node, T.split(p))); }
    hasChild(p) { return this.child(p).exists(); }
    hasChildren() { return !!(this._node && typeof this._node === "object" && T.childOrder(this._node).length); }
    numChildren() { return this._node && typeof this._node === "object" ? T.childOrder(this._node).length : 0; }
    forEach(fn) { if (!this._node || typeof this._node !== "object") return false; for (const k of T.childOrder(this._node)) if (fn(this.child(k)) === true) return true; return false; }
    toJSON() { return this.val(); }
  }

  class Query {
    constructor(path, q) { this._path = T.join(T.split(path)); this._q = q || {}; }
    _with(extra) { return new Query(this._path, { ...this._q, ...extra }); }
    orderByChild(c) { return this._with({ orderBy: "child", child: c }); }
    orderByKey() { return this._with({ orderBy: "key" }); }
    orderByValue() { return this._with({ orderBy: "value" }); }
    equalTo(v) { return this._with({ equalTo: v }); }
    limitToLast(n) { return this._with({ limitLast: n }); }
    limitToFirst(n) { return this._with({ limitFirst: n }); }
    startAt() { console.warn("fakefire: startAt not supported"); return this; }
    endAt() { console.warn("fakefire: endAt not supported"); return this; }
    _spec() { return JSON.stringify([this._path, this._q]); }
    on(event, cb, cancel) {
      if (event !== "value") { console.warn(`fakefire: on("${event}") is not supported — only "value"`); return cb; }
      const l = { path: this._path, q: this._q, cb, spec: this._spec(), allowed: false, last: undefined };
      S.listeners.push(l);
      readUp(this._path, this._q).then((r) => {
        if (l.dead) return;
        if (r && r.ok) { l.allowed = true; fire(); }
        else { l.dead = true; console.warn(`FIREBASE WARNING: listen at /${this._path} failed: permission_denied`); if (typeof cancel === "function") { const e = new Error("permission_denied"); e.code = "PERMISSION_DENIED"; cancel(e); } }
      });
      return cb;
    }
    off(event, cb) { const spec = this._spec(); S.listeners.forEach((l) => { if (l.spec === spec && (!cb || l.cb === cb)) l.dead = true; }); S.listeners = S.listeners.filter((l) => !l.dead); }
    once(event, cb) {
      return readUp(this._path, this._q).then((r) => {
        if (!r || !r.ok) { const e = new Error("permission_denied at /" + this._path); e.code = "PERMISSION_DENIED"; throw e; }
        // The server's answer for this place, with this device's own unsent / unacknowledged writes on top.
        let view = S.visible;
        if (r.value !== undefined) { const parts = T.split(this._path); view = T.setAt(T.clone(S.server), parts, T.clone(r.value)); for (const w of S.pending) for (const p of w.puts) view = T.setAt(view, T.split(p.path), T.clone(p.value)); }
        const snap = new DataSnapshot(this._path, T.query(T.get(view, T.split(this._path)), this._q));
        if (cb) cb(snap);
        return snap;
      });
    }
    get() { return this.once("value"); }
    get ref() { return new Reference(this._path); }
  }

  const PUSH = "-0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ_abcdefghijklmnopqrstuvwxyz";
  let lastPush = 0, lastRand = [];
  function pushId() {
    let now = serverNow(); const dup = now === lastPush; lastPush = now;
    let ts = ""; for (let i = 0; i < 8; i++) { ts = PUSH.charAt(now % 64) + ts; now = Math.floor(now / 64); }
    if (!dup) { const a = new Uint8Array(12); crypto.getRandomValues(a); lastRand = [...a].map((x) => x % 64); }
    else { let i = 11; while (i >= 0 && lastRand[i] === 63) { lastRand[i] = 0; i--; } if (i >= 0) lastRand[i]++; }
    return ts + lastRand.map((x) => PUSH.charAt(x)).join("");
  }

  class Reference extends Query {
    constructor(path) { super(path); const p = T.split(path); this.key = p.length ? p[p.length - 1] : null; }
    child(p) { return new Reference(T.join(T.split(this._path).concat(T.split(p)))); }
    get parent() { const p = T.split(this._path); return p.length ? new Reference(T.join(p.slice(0, -1))) : null; }
    get root() { return new Reference(""); }
    set(v, onDone) { const p = write("set", this._path, v, "Reference.set"); if (onDone) p.then(() => onDone(null), onDone); return p; }
    update(v, onDone) { const p = write("update", this._path, v, "Reference.update"); if (onDone) p.then(() => onDone(null), onDone); return p; }
    remove(onDone) { const p = write("set", this._path, null, "Reference.remove"); if (onDone) p.then(() => onDone(null), onDone); return p; }
    push(v, onDone) {
      const r = this.child(pushId());
      if (v === undefined) { const t = new Reference(r._path); t.then = (a, b) => Promise.resolve(r).then(a, b); t.catch = (b) => Promise.resolve(r).catch(b); return t; }
      const p = r.set(v, onDone);
      const t = new Reference(r._path); t.then = p.then.bind(p); t.catch = p.catch.bind(p); t.finally = p.finally.bind(p);
      return t;
    }
    onDisconnect() { const self = this; return { set: () => Promise.resolve(), remove: () => Promise.resolve(), update: () => Promise.resolve(), cancel: () => Promise.resolve(), _ref: self }; }
    transaction(fn) { const cur = T.toVal(T.get(S.visible, T.split(this._path))); const next = fn(cur); if (next === undefined) return Promise.resolve({ committed: false }); return this.set(next).then(() => ({ committed: true, snapshot: new DataSnapshot(this._path, T.store(next)) })); }
    toString() { return `${location.origin}/${this._path}`; }
  }

  // ---- auth (anonymous only; each device keeps its uid like the real SDK) ----
  const Auth = {
    uid: store("fakefire.uid") || null, user: null, cbs: [],
    _user() { return this.uid ? { uid: this.uid, isAnonymous: true, displayName: null, email: null, providerData: [], linkWithPopup: () => Promise.reject(Object.assign(new Error("Google sign-in is not available in the bots' stand-in Firebase."), { code: "auth/operation-not-supported-in-this-environment" })) } : null; },
    onAuthStateChanged(cb) { this.cbs.push(cb); setTimeout(() => cb(this.user), 0); return () => { this.cbs = this.cbs.filter((x) => x !== cb); }; },
    // Like the SDK: signing in again as the same user changes nothing and fires no auth-state event.
    signInAnonymously() {
      const was = this.user && this.user.uid;
      if (!this.uid) { this.uid = "u" + rid(20); store("fakefire.uid", this.uid); }
      if (!this.user) this.user = this._user();
      this.currentUser = this.user;
      if (was !== this.user.uid) this.cbs.forEach((cb) => setTimeout(() => cb(this.user), 0));
      return Promise.resolve({ user: this.user });
    },
    signOut() { this.user = null; this.currentUser = null; this.cbs.forEach((cb) => cb(null)); return Promise.resolve(); },
  };
  Auth.user = Auth._user(); Auth.currentUser = Auth.user;
  function GoogleAuthProvider() {}

  const DB = { ref: (p) => new Reference(p || ""), refFromURL: (u) => new Reference(new URL(u).pathname), goOffline: () => setOnline(false), goOnline: () => setOnline(true) };
  function setOnline(on) {
    if (S.online === on) return;
    S.online = on;
    if (!on) { if (S.es) { try { S.es.close(); } catch (_) {} S.es = null; } }
    else { S.ready = false; connect(); }
  }
  S.setOnline = setOnline;
  S.idle = () => !S.pending.length && !S.unsent.length;

  const app = { name: "[DEFAULT]", options: {}, database: () => DB, auth: () => Auth, storage: () => { throw new Error("Firebase Storage is not available in the bots' stand-in Firebase."); } };
  const firebase = {
    apps: [], SDK_VERSION: "fakefire",
    initializeApp(cfg) { app.options = cfg || {}; if (!this.apps.length) this.apps.push(app); return app; },
    app() { if (!this.apps.length) throw new Error("No Firebase App '[DEFAULT]' has been created"); return app; },
    database: Object.assign(() => DB, { ServerValue: { TIMESTAMP: { ".sv": "timestamp" } }, enableLogging() {} }),
    auth: Object.assign(() => Auth, { GoogleAuthProvider }),
    storage: () => app.storage(),
  };
  window.firebase = firebase;
  window.__fakefireSDK = firebase;   // the modular stand-in (modular.js) wraps this
  connect();
})();
