/* {{GAME}} referee — the rules, worked out again from what the screen shows, written from the
   RULEBOOK (never copied from the app's code). Each check returns findings: [{ type: "rules", message, detail }].
   Patterns:
     d20 roll-under (Dragonbane): success = roll ≤ target; 1 and 20 are special.
     dice pool (Year Zero):       successes = count of sixes.
     2d6 bands (PbtA):            10+ / 7–9 / 6−.
     d20 + modifier (D&D 5e):     total = roll + mod; success = total ≥ DC (or AC).
     damage:                      after = before − max(0, raw − armor), never below 0.      */
const num = (v) => (v === undefined || v === null || v === "" ? null : Number(v));

// Example: a d20 roll-under check against what the roll dialog shows.
function roll(r) {
  if (!r) return [];
  const roll = num(r.roll), target = num(r.target);
  if (roll === null || target === null) return [];
  const want = roll <= target ? "success" : "failure";
  return r.outcome && r.outcome !== want ? [{ type: "rules", message: `Rolled ${roll} against ${target}: the app says ${r.outcome}, the rules say ${want}` }] : [];
}

module.exports = { num, roll };
