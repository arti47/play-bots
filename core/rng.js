/* bots/core/rng.js — the bots' own seeded randomness (separate from the app's dice). */
function rng(seed) {
  let a = seed >>> 0;
  const next = () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  return {
    next,
    int: (lo, hi) => lo + Math.floor(next() * (hi - lo + 1)),
    chance: (p) => next() < p,
    pick: (arr) => (arr && arr.length ? arr[Math.floor(next() * arr.length)] : undefined),
    // Weighted pick: items [{ w, ... }] or [value, weight] pairs.
    weighted(items) {
      const list = items.filter((x) => (x.w ?? x[1]) > 0);
      const total = list.reduce((s, x) => s + (x.w ?? x[1]), 0);
      let r = next() * total;
      for (const x of list) { r -= x.w ?? x[1]; if (r <= 0) return x; }
      return list[list.length - 1];
    },
    shuffle(arr) { const a2 = arr.slice(); for (let i = a2.length - 1; i > 0; i--) { const j = Math.floor(next() * (i + 1)); [a2[i], a2[j]] = [a2[j], a2[i]]; } return a2; },
  };
}
module.exports = { rng };
