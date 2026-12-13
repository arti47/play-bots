/* bots/core/fakefire/hub.js — the stand-in Firebase server: one in-memory Realtime Database
   per bot run, shared by every device (browser tab) in it.

   Wire protocol (same origin as the app, under /__fakefire/<hub id>/):
     GET  stream?cid=…&uid=…     Server-Sent Events: "snapshot" (whole tree) then "op" events
                                 { from, seq, puts:[{ path, value }] } in the order the hub applied them
     POST write  { cid, uid, seq, op, path, value }   → { ok } or { ok:false, error }
     POST read   { cid, uid, path }                   → { ok } (the .read rule for a listener)
   Writes from one device are applied in its seq order, checked against the rules file, then sent
   to every connected device (the writer too, as its acknowledgement), each after a network delay.

   For the bots (Node side): hub.denials (every refused read/write), hub.idle() (resolves when
   nothing is in flight), hub.tree (the server's data), hub.stats. */
const fs = require("fs");
const T = require("./tree");
const { makeRules } = require("./rules");

let nextId = 1;
const hubs = new Map();

// spikes: { p, ms: [min, max] } — now and then a message is held up much longer (a phone on a bad
// connection); order per device is kept (a later message never overtakes an earlier one).
function createHub({ rulesFile = null, rules = null, latency = [30, 90], seed = 1, spikes = null } = {}) {
  const id = "h" + nextId++ + "x" + (seed >>> 0).toString(36);
  const spec = rules || (rulesFile ? JSON.parse(fs.readFileSync(rulesFile, "utf8")) : { rules: { ".read": true, ".write": true } });
  const R = makeRules(spec);
  let s = seed >>> 0 || 1;
  const rand = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  const delay = () => (Array.isArray(latency) ? latency[0] + rand() * (latency[1] - latency[0]) : +latency || 0) + (spikes && rand() < spikes.p ? spikes.ms[0] + rand() * (spikes.ms[1] - spikes.ms[0]) : 0);

  const hub = {
    id, tree: null, denials: [], byPath: {}, rules: R, clients: new Map(), stats: { writes: 0, denied: 0, reads: 0, events: 0 },
    inflight: 0, _idleWaiters: [],
    base: `/__fakefire/${id}`,
    upDelay: () => delay() / 2,
    _busy(n) { this.inflight += n; if (this.inflight <= 0) { this.inflight = 0; const w = this._idleWaiters; this._idleWaiters = []; w.forEach((f) => f()); } },
    // Resolves once no write or delivery is in flight (then a short settle).
    idle(settle = 50) { return new Promise((res) => { const done = () => setTimeout(res, settle); if (!this.inflight) done(); else this._idleWaiters.push(done); }); },

    client(cid) {
      if (!this.clients.has(cid)) this.clients.set(cid, { cid, uid: null, res: null, nextSeq: 1, held: new Map(), lastAt: 0, connected: false });
      return this.clients.get(cid);
    },
    // Each device gets its messages in exactly the order the hub sent them (a FIFO per device,
    // drained by one timer), each no earlier than its own network delay — like one websocket.
    send(c, event, data) {
      const payload = JSON.stringify(data); // as of now, not as of delivery
      const at = Math.max(Date.now() + delay() / 2, c.lastAt); c.lastAt = at;
      this._busy(1);
      (c.queue || (c.queue = [])).push({ at, text: `event: ${event}\ndata: ${payload}\n\n` });
      this._drain(c);
    },
    _drain(c) {
      if (c.timer) return;
      const next = () => {
        c.timer = null;
        while (c.queue.length && c.queue[0].at <= Date.now()) {
          const m = c.queue.shift();
          try { if (c.res) c.res.write(m.text); } catch (_) {}
          this.stats.events++; this._busy(-1);
        }
        if (c.queue.length) c.timer = setTimeout(next, Math.max(0, c.queue[0].at - Date.now()));
      };
      c.timer = setTimeout(next, Math.max(0, c.queue[0].at - Date.now()));
    },
    broadcast(op) { for (const c of this.clients.values()) if (c.connected) this.send(c, "op", op); },

    // Apply one write if the rules allow it. Returns the puts (path + stored value) it made.
    commit(w, auth) {
      const now = Date.now();
      const puts = w.op === "update"
        ? Object.entries(w.value || {}).map(([k, v]) => ({ path: T.join(T.split(w.path).concat(T.split(k))), value: T.store(v, now) }))
        : [{ path: T.join(T.split(w.path)), value: T.store(w.value, now) }];
      let newRoot = T.clone(this.tree);
      for (const p of puts) newRoot = T.setAt(newRoot, T.split(p.path), T.clone(p.value));
      for (const { path: p } of puts) {
        if (!R.canWrite(this.tree, newRoot, p, auth)) return { ok: false, error: "PERMISSION_DENIED", path: "/" + T.split(p).join("/") };
        const bad = R.validates(this.tree, newRoot, p, auth);
        if (bad) return { ok: false, error: "PERMISSION_DENIED (validate)", path: bad };
      }
      this.tree = newRoot;
      return { ok: true, puts };
    },

    handleWrite(body) {
      const c = this.client(body.cid); c.uid = body.uid || c.uid;
      c.held.set(body.seq, body);
      const results = [];
      while (c.held.has(c.nextSeq)) {
        const w = c.held.get(c.nextSeq); c.held.delete(c.nextSeq); c.nextSeq++;
        const auth = w.uid ? { uid: w.uid, provider: "anonymous", token: {} } : null;
        const r = this.commit(w, auth);
        this.stats.writes++;
        const key = T.split(w.path).map((x, i) => (i > 0 && /^(camp_|-|[0-9a-z]{10,})/.test(x) ? "…" : x)).slice(0, 4).join("/");
        this.byPath[key] = (this.byPath[key] || 0) + 1;
        if (process.env.FAKEFIRE_LOG) require("fs").appendFileSync(process.env.FAKEFIRE_LOG, JSON.stringify({ hub: this.id, t: Date.now(), cid: w.cid, op: w.op, path: w.path, v: JSON.stringify(w.value) }) + "\n");
        if (r.ok) this.broadcast({ from: w.cid, seq: w.seq, puts: r.puts });
        else { this.stats.denied++; this.denials.push({ t: Date.now(), kind: "write", op: w.op, path: r.path || "/" + w.path, uid: w.uid, cid: w.cid, error: r.error }); }
        results.push({ seq: w.seq, ok: r.ok, error: r.error, path: r.path });
      }
      return results;
    },
    handleRead(body) {
      this.stats.reads++;
      const auth = body.uid ? { uid: body.uid, provider: "anonymous", token: {} } : null;
      const ok = R.canRead(this.tree, body.path, auth, body.q);
      if (!ok) this.denials.push({ t: Date.now(), kind: "read", op: "listen", path: "/" + T.split(body.path).join("/"), uid: body.uid, cid: body.cid, error: "PERMISSION_DENIED" });
      // A one-off read (once / get) is answered from the server's data, as Firebase does — not from
      // a device's own copy, which may still be catching up.
      return ok ? { ok, value: T.get(this.tree, T.split(body.path)) } : { ok };
    },
    close() { for (const c of this.clients.values()) { try { c.res && c.res.end(); } catch (_) {} } hubs.delete(this.id); },
  };
  hubs.set(id, hub);
  return hub;
}

const readBody = (req) => new Promise((res) => { let b = ""; req.on("data", (d) => { b += d; }); req.on("end", () => { try { res(JSON.parse(b || "{}")); } catch (_) { res({}); } }); });

// HTTP handler for the static server: returns true when it answered the request.
function handle(req, res) {
  const m = req.url.match(/^\/__fakefire\/([^/]+)\/(stream|write|read)(\?.*)?$/);
  if (!m) return false;
  const hub = hubs.get(m[1]);
  if (!hub) { res.writeHead(404); res.end("no such hub"); return true; }
  if (m[2] === "stream") {
    const q = new URLSearchParams(m[3] || "");
    const c = hub.client(q.get("cid")); c.uid = q.get("uid"); c.res = res; c.connected = true; c.lastAt = 0;
    // A reconnect starts from a fresh snapshot: anything still queued for the old connection is dropped.
    if (c.queue && c.queue.length) { hub._busy(-c.queue.length); c.queue = []; }
    if (c.timer) { clearTimeout(c.timer); c.timer = null; }
    res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", Connection: "keep-alive" });
    res.write(": connected\n\n");
    hub.send(c, "snapshot", { tree: hub.tree, acked: c.nextSeq - 1, now: Date.now() });
    req.on("close", () => { if (c.res === res) { c.res = null; c.connected = false; } });
    return true;
  }
  hub._busy(1);
  readBody(req).then((body) => {
    setTimeout(() => { // the device → server leg of the network
      const out = m[2] === "write" ? hub.handleWrite(body) : hub.handleRead(body);
      res.writeHead(200, { "Content-Type": "application/json" }); res.end(JSON.stringify(out));
      hub._busy(-1);
    }, m[2] === "write" ? hub.upDelay() : 0);
  });
  return true;
}

module.exports = { createHub, handle };
