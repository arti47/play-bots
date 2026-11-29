/* bots/core/fakefire/modular.js — the stand-in for the Firebase v9+ "modular" SDK. Apps that do
     import { initializeApp } from "https://www.gstatic.com/firebasejs/10.x/firebase-app.js";
   get an ES module per file instead of Google's. Every module carries the same guarded copy of the
   stand-in (tree.js + client.js, run once per page, whichever file loads first) and exports the
   modular functions as thin wrappers over it — so data quirks, rules, network delay and offline
   behave exactly as in the compat stand-in. Node side: moduleFor(file, shim) builds the source. */

// What each modular file exports. Every function receives the compat stand-in (window.__fakefireSDK).
const EXPORTS = {
  app: `
    export const SDK_VERSION = "fakefire";
    export function initializeApp(cfg) { return F.initializeApp(cfg); }
    export function getApp() { return F.app(); }
    export function getApps() { return F.apps.slice(); }
    export function deleteApp() { return Promise.resolve(); }
    export function registerVersion() {}
    export function setLogLevel() {}`,
  auth: `
    export function getAuth() { return F.auth(); }
    export function initializeAuth() { return F.auth(); }
    export function signInAnonymously(auth) { return (auth || F.auth()).signInAnonymously(); }
    export function onAuthStateChanged(auth, cb) { return (auth || F.auth()).onAuthStateChanged(typeof cb === "function" ? cb : cb && cb.next ? (u) => cb.next(u) : () => {}); }
    export function signOut(auth) { return (auth || F.auth()).signOut(); }
    export function setPersistence() { return Promise.resolve(); }
    export const browserLocalPersistence = { type: "LOCAL" };
    export const inMemoryPersistence = { type: "NONE" };
    export function GoogleAuthProvider() {}
    const noGoogle = () => Promise.reject(Object.assign(new Error("Google sign-in is not available in the bots' stand-in Firebase."), { code: "auth/operation-not-supported-in-this-environment" }));
    export const signInWithPopup = noGoogle, linkWithPopup = noGoogle, signInWithRedirect = noGoogle, linkWithRedirect = noGoogle;
    export function getRedirectResult() { return Promise.resolve(null); }`,
  database: `
    const C = (name, fn) => ({ _fakefireConstraint: name, apply: fn });
    export function getDatabase() { return F.database(); }
    export function connectDatabaseEmulator() {}
    export function ref(db, path) { return (db || F.database()).ref(path || ""); }
    export function refFromURL(db, url) { return (db || F.database()).refFromURL(url); }
    export function child(parent, path) { return parent.child(path); }
    export function set(r, v) { return r.set(v); }
    export function update(r, v) { return r.update(v); }
    export function remove(r) { return r.remove(); }
    export function push(r, v) { return r.push(v); }
    export function get(q) { return q.get(); }
    export function onValue(q, cb, cancel, opts) {
      if (cancel && typeof cancel === "object") { opts = cancel; cancel = undefined; }
      if (opts && opts.onlyOnce) { let done = false; const once = (s) => { if (done) return; done = true; q.off("value", once); cb(s); }; q.on("value", once, cancel); return () => q.off("value", once); }
      q.on("value", cb, cancel);
      return () => q.off("value", cb);
    }
    function unsupported(ev) { return () => { console.warn("fakefire: " + ev + " is not supported — only onValue"); return () => {}; }; }
    export const onChildAdded = unsupported("onChildAdded"), onChildChanged = unsupported("onChildChanged"), onChildRemoved = unsupported("onChildRemoved"), onChildMoved = unsupported("onChildMoved");
    export function off(q, ev, cb) { q.off(ev || "value", cb); }
    export function query(q, ...cs) { return cs.reduce((acc, c) => c.apply(acc), q); }
    export function orderByChild(c) { return C("orderByChild", (q) => q.orderByChild(c)); }
    export function orderByKey() { return C("orderByKey", (q) => q.orderByKey()); }
    export function orderByValue() { return C("orderByValue", (q) => q.orderByValue()); }
    export function equalTo(v) { return C("equalTo", (q) => q.equalTo(v)); }
    export function limitToFirst(n) { return C("limitToFirst", (q) => q.limitToFirst(n)); }
    export function limitToLast(n) { return C("limitToLast", (q) => q.limitToLast(n)); }
    export function startAt(v) { return C("startAt", (q) => q.startAt(v)); }
    export function endAt(v) { return C("endAt", (q) => q.endAt(v)); }
    export function serverTimestamp() { return { ".sv": "timestamp" }; }
    export function increment() { console.warn("fakefire: increment() is not supported"); return 0; }
    export function onDisconnect(r) { return r.onDisconnect(); }
    export function runTransaction(r, fn) { return r.transaction(fn); }
    export function goOffline(db) { (db || F.database()).goOffline(); }
    export function goOnline(db) { (db || F.database()).goOnline(); }
    export function enableLogging() {}`,
  other: `
    const missing = (what) => () => { throw new Error(what + " is not available in the bots' stand-in Firebase."); };
    export const getStorage = missing("Firebase Storage"), getFirestore = missing("Firestore"), getAnalytics = missing("Firebase Analytics"), getMessaging = missing("Firebase Messaging"), getFunctions = missing("Firebase Functions");`,
};

// Which modular file a URL is: "app" | "auth" | "database" | "other" — or null for a compat script.
function modularKind(url) {
  const file = String(url).split(/[?#]/)[0].split("/").pop();
  if (!/^firebase-[\w-]+\.js$/.test(file) || /-compat\.js$/.test(file)) return null;
  if (file === "firebase-app.js") return "app";
  if (file === "firebase-auth.js") return "auth";
  if (file === "firebase-database.js") return "database";
  return "other";
}

// The ES module served for one modular file: the guarded stand-in, then that file's exports.
function moduleFor(kind, shim) {
  return `/* fakefire: stand-in for firebase-${kind}.js (modular SDK) */
if (!window.__fakefireSDK) {
${shim}
}
const F = window.__fakefireSDK;
${EXPORTS[kind] || EXPORTS.other}
`;
}

module.exports = { modularKind, moduleFor, EXPORTS };
