/* bots/core/fakefire/tree.js — the data model of a Firebase Realtime Database, shared by the
   stand-in server (Node) and the stand-in SDK (browser). Faithful where apps trip up:
     - values are validated like the SDK does (undefined, NaN, bad keys throw synchronously);
     - arrays are stored as objects keyed 0,1,2… and come back as arrays only when dense enough;
     - empty objects / arrays and nulls are not stored (a field set to {} reads back missing);
     - children are ordered like Firebase: integer keys first (numerically), then strings. */
(function (root) {
  const BAD_KEY = /[.#$\/\[\]\x00-\x1f\x7f]/;

  function split(path) { return String(path || "").split("/").filter(Boolean); }
  function join(parts) { return parts.join("/"); }

  // Validate like the SDK: throws Error with Firebase's wording.
  function validate(fn, value, where = "") {
    if (value === undefined) throw new Error(`${fn} failed: First argument contains undefined in property '${where || "<root>"}'`);
    if (typeof value === "function") throw new Error(`${fn} failed: First argument contains a function in property '${where}'`);
    if (typeof value === "number" && !isFinite(value)) throw new Error(`${fn} failed: First argument contains ${value} in property '${where}'`);
    if (value && typeof value === "object") {
      for (const [k, v] of Object.entries(value)) {
        if (k === ".sv" || k === ".value" || k === ".priority") continue;
        if (!k.length || BAD_KEY.test(k)) throw new Error(`${fn} failed: First argument contains an invalid key (${k}) in property '${where ? where + "." : ""}${k}'.  Keys must be non-empty strings and can't contain ".", "#", "$", "/", "[", or "]"`);
        validate(fn, v, where ? `${where}.${k}` : k);
      }
    }
  }
  function validatePath(fn, path) {
    for (const p of split(path)) if (/[.#$\[\]\x00-\x1f\x7f]/.test(p)) throw new Error(`${fn} failed: First argument was an invalid path = "${path}". Paths must be non-empty strings and can't contain ".", "#", "$", "[", or "]"`);
  }

  // A JS value → the stored form (plain objects only; empties and nulls dropped). Returns null for nothing.
  function store(value, now) {
    if (value === null || value === undefined) return null;
    if (typeof value !== "object") return value;
    if (value[".sv"] === "timestamp") return now != null ? now : Date.now();
    const out = {};
    const entries = Object.entries(value); // arrays: "0","1",… (holes skipped)
    for (const [k, v] of entries) { const s = store(v, now); if (s !== null) out[k] = s; }
    return Object.keys(out).length ? out : null;
  }

  const isIntKey = (k) => /^(0|-?[1-9]\d{0,9})$/.test(k) && Math.abs(+k) <= 2147483647;
  function keyCompare(a, b) {
    const ai = isIntKey(a), bi = isIntKey(b);
    if (ai && bi) return +a - +b;
    if (ai) return -1; if (bi) return 1;
    return a < b ? -1 : a > b ? 1 : 0;
  }
  function keys(node) { return node && typeof node === "object" ? Object.keys(node).sort(keyCompare) : []; }

  // Stored form → what val() returns (dense integer-keyed objects come back as arrays, like the SDK).
  function toVal(node) {
    if (node === null || node === undefined) return null;
    if (typeof node !== "object") return node;
    const ks = keys(node);
    const allInt = ks.length && ks.every((k) => /^(0|[1-9]\d*)$/.test(k));
    if (allInt) {
      const max = Math.max(...ks.map(Number));
      if (max < 2 * ks.length) { const arr = []; for (const k of ks) arr[+k] = toVal(node[k]); return arr; }
    }
    const out = {};
    for (const k of ks) out[k] = toVal(node[k]);
    return out;
  }

  function get(tree, parts) {
    let n = tree;
    for (const p of parts) { if (!n || typeof n !== "object") return null; n = n[p]; if (n === undefined) return null; }
    return n === undefined ? null : n;
  }

  // Write a stored value at a path (null deletes); prunes parents left empty. Mutates; returns the new root.
  function setAt(tree, parts, stored) {
    if (!parts.length) return stored;
    const rootObj = tree && typeof tree === "object" ? tree : {};
    const chain = [rootObj];
    let n = rootObj;
    for (let i = 0; i < parts.length - 1; i++) {
      const p = parts[i];
      if (!n[p] || typeof n[p] !== "object") { if (stored === null) return Object.keys(rootObj).length ? rootObj : null; n[p] = {}; }
      n = n[p]; chain.push(n);
    }
    const last = parts[parts.length - 1];
    if (stored === null) delete n[last]; else n[last] = stored;
    for (let i = chain.length - 1; i > 0; i--) if (!Object.keys(chain[i]).length) delete chain[i - 1][parts[i - 1]];
    return Object.keys(rootObj).length ? rootObj : null;
  }

  // Apply one write op ({ op: "set"|"update", path, value }) to a tree. Returns the new root.
  function apply(tree, w, now) {
    const parts = split(w.path);
    if (w.op === "update") {
      let t = tree;
      for (const [k, v] of Object.entries(w.value || {})) t = setAt(t, parts.concat(split(k)), store(v, now));
      return t;
    }
    return setAt(tree, parts, store(w.value, now));
  }

  const clone = (t) => (t && typeof t === "object" ? JSON.parse(JSON.stringify(t)) : t);

  // Query: children of a stored node, ordered and limited ({ orderBy, child, equalTo, limitLast, limitFirst }).
  function query(node, q) {
    if (!q || (!q.orderBy && q.limitLast == null && q.limitFirst == null && q.equalTo === undefined)) return node;
    if (!node || typeof node !== "object") return null;
    let ks = keys(node);
    if (q.orderBy === "child") {
      const cv = (k) => { const v = get(node[k], split(q.child)); return v === null ? null : v; };
      if (q.equalTo !== undefined) ks = ks.filter((k) => cv(k) === q.equalTo);
      const rank = (v) => (v === null ? 0 : v === false ? 1 : v === true ? 2 : typeof v === "number" ? 3 : typeof v === "string" ? 4 : 5);
      ks.sort((a, b) => { const va = cv(a), vb = cv(b); const ra = rank(va), rb = rank(vb); if (ra !== rb) return ra - rb; if (ra >= 3 && ra <= 4 && va !== vb) return va < vb ? -1 : 1; return keyCompare(a, b); });
    } else if (q.equalTo !== undefined && q.orderBy === "key") ks = ks.filter((k) => k === q.equalTo);
    if (q.limitLast != null) ks = ks.slice(-q.limitLast);
    if (q.limitFirst != null) ks = ks.slice(0, q.limitFirst);
    if (!ks.length) return null;
    const out = {}; ks.forEach((k) => { out[k] = node[k]; });
    Object.defineProperty // child order for forEach (not enumerable data)(out, "__order", { enumerable: false, value: ks });
    return out;
  }
  function childOrder(node) { return node && node.__order ? node.__order : keys(node); }

  const api = { split, join, validate, validatePath, store, toVal, get, setAt, apply, clone, query, keys, childOrder, keyCompare };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.FakeTree = api;
})(typeof window !== "undefined" ? window : globalThis);
