/* bots/core/styles.js — play styles. Game-neutral: a style weights generic intents
   (what a player wants to do); the adapter maps intents to the game's actions and adds
   game-specific hints (preferred professions, attribute order…) in its own styleHints. */
const STYLES = {
  fighter: {
    label: "Fighter", blurb: "Charges in, attacks first, pushes failed rolls.",
    intents: { attack: 8, try: 3, move: 1, other: 1, cast: 0.5, rest: 1, ask: 1, inspire: 1, note: 0.5, quest: 0.5, npc: 0.5, travel: 1 },
    push: 0.8, restBelow: 0.25, chaos: 0,
  },
  caster: {
    label: "Caster", blurb: "Spends WP on magic, rests to recover it.",
    intents: { cast: 8, attack: 1.5, try: 3, other: 1, rest: 2, ask: 2, inspire: 1, note: 1, quest: 1, npc: 1, travel: 1 },
    push: 0.3, restBelow: 0.5, chaos: 0,
  },
  cautious: {
    label: "Cautious", blurb: "Rests early, dodges and parries, asks before acting.",
    intents: { try: 4, rest: 3, ask: 3, other: 3, attack: 3, move: 1, note: 2, quest: 2, npc: 2, inspire: 1, travel: 1 },
    push: 0.1, restBelow: 0.75, chaos: 0,
  },
  chaos: {
    label: "Chaos", blurb: "Odd orders, random choices, stray taps.",
    intents: { attack: 2, cast: 2, try: 2, move: 2, other: 2, rest: 2, ask: 2, inspire: 2, note: 2, quest: 2, npc: 2, travel: 2 },
    push: 0.5, restBelow: 0.4, chaos: 0.35,
  },
};
const ORDER = ["fighter", "caster", "cautious", "chaos"];

// Seat n gets a style: rotate through the four, offset by the run's rng so styles move seats between runs.
function assignStyles(n, r) {
  const start = r.int(0, ORDER.length - 1);
  return Array.from({ length: n }, (_, i) => ORDER[(start + i) % ORDER.length]);
}

// Pick an intent from what is possible right now, weighted by the style.
function chooseIntent(style, available, r) {
  const s = STYLES[style] || STYLES.fighter;
  const opts = available.map((k) => [k, (s.intents[k] ?? 0.5)]);
  if (!opts.length) return null;
  return r.weighted(opts)[0];
}

module.exports = { STYLES, ORDER, assignStyles, chooseIntent };
