/* bots/core/coverage.js — how much of the game's rulebook the referee really checks.
   An adapter lists every rule its game defines (adapter.rules: the rules inventory, written from
   the rulebook, not from the referee) and marks each one:
     checked  — a referee check exists; flows call ctx.verify(bot, ruleId, findings) when it runs
     manual   — cannot be checked automatically (GM judgement, flavour…); give the reason in `why`
     gap      — not checked yet; give the reason in `why`
   A run counts how often each check fired. A checked rule that never fired is "not exercised":
   it is not proof of anything. Game-neutral. */
const STATUSES = ["checked", "manual", "gap"];

// Problems with the inventory itself (shown in the report; thrown by validate(…, {strict})).
function validate(rules) {
  if (rules == null) return [];
  if (!Array.isArray(rules)) return ["adapter.rules must be an array"];
  const out = [], ids = new Set();
  for (const [i, r] of rules.entries()) {
    const at = r && r.id ? `rule "${r.id}"` : `rule #${i + 1}`;
    if (!r || typeof r.id !== "string" || !r.id) { out.push(`${at}: needs an id`); continue; }
    if (ids.has(r.id)) out.push(`${at}: the id is used twice`);
    ids.add(r.id);
    if (!r.rule) out.push(`${at}: needs a "rule" (what the book says)`);
    if (!STATUSES.includes(r.status)) out.push(`${at}: status must be ${STATUSES.join(" / ")}, not "${r.status}"`);
    if ((r.status === "manual" || r.status === "gap") && !r.why) out.push(`${at}: a ${r.status} rule needs a "why"`);
  }
  return out;
}

// Hits per rule id across all results, and the inventory sorted into its buckets.
function summarize(rules, results) {
  const hits = {}, modes = {};
  for (const r of results) for (const [id, n] of Object.entries(r.coverage || {})) { hits[id] = (hits[id] || 0) + n; (modes[id] = modes[id] || []).push(r.mode); }
  if (!Array.isArray(rules)) return { inventory: false, unknown: Object.keys(hits).sort(), hits };
  const known = new Set(rules.map((r) => r.id));
  const rows = rules.map((r) => ({ id: r.id, rule: r.rule, cite: r.cite || "", status: r.status, why: r.why || "", hits: hits[r.id] || 0, modes: modes[r.id] || [] }));
  const of = (f) => rows.filter(f);
  const exercised = of((x) => x.status === "checked" && x.hits > 0);
  const idle = of((x) => x.status === "checked" && x.hits === 0);
  return {
    inventory: true, total: rows.length, rows, hits,
    exercised: exercised.length, idle: idle.map((x) => x.id), manual: of((x) => x.status === "manual").map((x) => x.id), gaps: of((x) => x.status === "gap").map((x) => x.id),
    unknown: Object.keys(hits).filter((id) => !known.has(id)).sort(),   // ctx.verify() ids missing from the inventory
    problems: validate(rules),
    // Rules whose source doesn't name a page (a chapter is a start; a page makes a check easy to verify).
    noPage: rows.filter((x) => x.status !== "manual" && !/\b(p|pp|page)\.?\s*\d/i.test(x.cite)).map((x) => x.id),
  };
}

// One line (and a few follow-ups) for the terminal.
function terminal(s) {
  if (!s.inventory) return "Rules coverage: no rules inventory (adapter.rules) — what the referee checks is unknown.";
  const pct = s.total ? Math.round((100 * s.exercised) / s.total) : 0;
  const lines = [`Rules coverage: ${s.exercised} of ${s.total} rules checked in this run (${pct}%) · ${s.idle.length} checked but not exercised · ${s.manual.length} manual · ${s.gaps.length} gaps`];
  const list = (label, ids) => { if (ids.length) lines.push(`    ${label}: ${ids.slice(0, 12).join(", ")}${ids.length > 12 ? ` … +${ids.length - 12}` : ""}`); };
  list("not exercised", s.idle);
  list("gaps", s.gaps);
  list("checks missing from the inventory", s.unknown);
  if (s.noPage && s.noPage.length) lines.push(`    ${s.noPage.length} rule${s.noPage.length > 1 ? "s" : ""} cite no page number`);
  for (const p of s.problems.slice(0, 5)) lines.push(`    inventory: ${p}`);
  return lines.join("\n");
}

module.exports = { STATUSES, validate, summarize, terminal };
