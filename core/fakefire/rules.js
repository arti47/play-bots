/* bots/core/fakefire/rules.js — evaluates a Firebase Realtime Database rules file
   (database.rules.json) the way the server does, closely enough to catch an app writing where
   its own rules forbid it:
     - .read / .write cascade: the first rule that grants, from the root down to the path, wins;
     - no rule on the way down = denied;
     - $wildcards bind the path segment; auth, data, newData, root and now are in scope, and for a
       read, query (orderByChild / orderByKey / orderByValue / equalTo / limitToFirst / limitToLast,
       as Firebase names them) so query-based read rules work;
     - an error while evaluating (e.g. auth.uid with no auth) makes that rule false.
   .validate rules are checked on every node a write touches. */
const T = require("./tree");

class RuleSnap {
  constructor(tree, parts) { this._t = tree; this._p = parts; }
  _n() { return T.get(this._t, this._p); }
  child(p) { return new RuleSnap(this._t, this._p.concat(T.split(p))); }
  parent() { return new RuleSnap(this._t, this._p.slice(0, -1)); }
  val() { return T.toVal(this._n()); }
  exists() { return this._n() !== null; }
  hasChild(p) { return this.child(p).exists(); }
  hasChildren(list) { const n = this._n(); if (!n || typeof n !== "object") return false; return list ? list.every((k) => this.hasChild(k)) : Object.keys(n).length > 0; }
  isString() { return typeof this._n() === "string"; }
  isNumber() { return typeof this._n() === "number"; }
  isBoolean() { return typeof this._n() === "boolean"; }
  getPriority() { return null; }
}

// Firebase's query object in read rules (a plain read has every field unset).
const NOQUERY = Object.freeze({ orderByKey: false, orderByPriority: false, orderByValue: false, orderByChild: null, startAt: null, endAt: null, equalTo: null, limitToFirst: null, limitToLast: null });
function ruleQuery(q) {
  if (!q) return NOQUERY;
  return { ...NOQUERY, orderByKey: q.orderBy === "key", orderByValue: q.orderBy === "value", orderByChild: q.orderBy === "child" ? q.child : null,
    equalTo: q.equalTo === undefined ? null : q.equalTo, limitToFirst: q.limitFirst == null ? null : q.limitFirst, limitToLast: q.limitLast == null ? (q.limit == null ? null : q.limit) : q.limitLast };
}

const cache = new Map();
function compile(expr, vars) {
  const key = expr + "|" + vars.join(",");
  if (!cache.has(key)) {
    // The rules language is a subset of JS expressions; "$name" is a valid JS identifier.
    // eslint-disable-next-line no-new-func
    cache.set(key, new Function("auth", "data", "newData", "root", "now", "query", ...vars, `return (${expr});`));
  }
  return cache.get(key);
}

function evalRule(rule, env) {
  if (rule === true || rule === false) return rule;
  const names = Object.keys(env.vars);
  try { return compile(String(rule), names)(env.auth, env.data, env.newData, env.root, env.now, env.query || NOQUERY, ...names.map((n) => env.vars[n])) === true; }
  catch (_) { return false; }
}

function makeRules(spec) {
  const rules = (spec && spec.rules) || {};

  // Walk from the root to `parts`, yielding each rule node with its depth and $vars.
  function* walk(parts) {
    let node = rules; const vars = {};
    for (let i = 0; ; i++) {
      yield { node, depth: i, vars: { ...vars } };
      if (i >= parts.length || !node) return;
      const seg = parts[i];
      if (node[seg] && typeof node[seg] === "object") node = node[seg];
      else {
        const wild = Object.keys(node).find((k) => k.startsWith("$") && typeof node[k] === "object");
        if (!wild) return;
        vars[wild] = seg; node = node[wild];
      }
    }
  }

  function can(kind, oldRoot, newRoot, path, auth, q) {
    const parts = T.split(path);
    for (const { node, depth, vars } of walk(parts)) {
      if (node && node[kind] !== undefined) {
        const here = parts.slice(0, depth);
        const ok = evalRule(node[kind], { auth, vars, now: Date.now(), query: ruleQuery(q), root: new RuleSnap(oldRoot, []), data: new RuleSnap(oldRoot, here), newData: new RuleSnap(newRoot, here) });
        if (ok) return { ok: true, at: "/" + T.join(here) };
      }
    }
    return { ok: false };
  }

  // .validate on every node from the write path down into the new value.
  function validates(oldRoot, newRoot, path, auth) {
    const parts = T.split(path);
    const visit = (ps) => {
      let rn = null, vars = {};
      for (const w of walk(ps)) if (w.depth === ps.length) { rn = w.node; vars = w.vars; }
      if (rn && rn[".validate"] !== undefined && T.get(newRoot, ps) !== null) {
        if (!evalRule(rn[".validate"], { auth, vars, now: Date.now(), root: new RuleSnap(oldRoot, []), data: new RuleSnap(oldRoot, ps), newData: new RuleSnap(newRoot, ps) })) return "/" + T.join(ps);
      }
      const n = T.get(newRoot, ps);
      if (n && typeof n === "object") for (const k of Object.keys(n)) { const bad = visit(ps.concat(k)); if (bad) return bad; }
      return null;
    };
    for (let d = 0; d < parts.length; d++) { // ancestors too
      const ps = parts.slice(0, d);
      let rn = null, vars = {};
      for (const w of walk(ps)) if (w.depth === ps.length) { rn = w.node; vars = w.vars; }
      if (rn && rn[".validate"] !== undefined && !evalRule(rn[".validate"], { auth, vars, now: Date.now(), root: new RuleSnap(oldRoot, []), data: new RuleSnap(oldRoot, ps), newData: new RuleSnap(newRoot, ps) })) return "/" + T.join(ps);
    }
    return visit(parts);
  }

  return {
    canRead: (tree, path, auth, q) => can(".read", tree, tree, path, auth, q).ok,
    canWrite: (oldRoot, newRoot, path, auth) => can(".write", oldRoot, newRoot, path, auth).ok,
    validates,
  };
}

module.exports = { makeRules };
