/* core/ux/checks.js — is this screen easy to use, for this persona? Game-neutral: works from a
   screen snapshot (core/ux/observe.js) plus the adapter's ux block (jargon, dead-end exceptions).
   Finding kinds and how much they cost the screen's ease score:
     fail  dead-end · dialog-no-forward · blocked · no-feedback · unlabelled · overflow · budget · error · stall · a11y-serious
     warn  no-primary · choice-overload · jargon · reading-level · small-target · out-of-thumb · attention
           · low-contrast · cut-off · dead-tap · rage-tap · wander · slow · help-needed · surprise · stuck · a11y
     note  visual-change · storage
   A fail fails the run (exit 1) unless the adapter lists it under ux.accept.            */
const KINDS = {
  "dead-end": ["fail", "No clear way on from this screen"],
  "dialog-no-forward": ["fail", "After a result, the dialog offers only a way out (✕), not a next step"],
  "no-feedback": ["fail", "An action gave no visible sign that it worked"],
  unlabelled: ["fail", "Controls without a name (a screen reader says just \"button\")"],
  overflow: ["fail", "The screen scrolls sideways (something is wider than the screen)"],
  budget: ["fail", "The task took more taps or time than its budget"],
  error: ["fail", "A page error"],
  blocked: ["fail", "The next step is covered by something else (a bubble, banner or toast sits on top of it)"],
  stall: ["fail", "The bot could not finish the task (a control it needed was missing)"],
  "a11y-serious": ["fail", "Serious accessibility problem (axe)"],
  "no-primary": ["warn", "No one action stands out as the next step"],
  "choice-overload": ["warn", "Too many equally important choices at once"],
  jargon: ["warn", "Game words with no explanation on screen"],
  "reading-level": ["warn", "The words on screen are harder to read than this persona can manage"],
  "small-target": ["warn", "Tap targets smaller than a fingertip"],
  "out-of-thumb": ["warn", "The main action is out of thumb reach (top of a phone screen)"],
  attention: ["warn", "Something other than the next step catches the eye first"],
  "low-contrast": ["warn", "Text too faint against its background"],
  "cut-off": ["warn", "Labels cut off"],
  "dead-tap": ["warn", "A tap that did nothing (looks tappable, isn't)"],
  "rage-tap": ["warn", "Repeated taps on the same spot"],
  wander: ["warn", "Back-and-forth between the same screens (searching)"],
  slow: ["warn", "The screen took too long to respond"],
  "help-needed": ["warn", "Help had to be opened to finish the task"],
  surprise: ["warn", "The result was not what the player predicted"],
  stuck: ["warn", "The player said they were stuck"],
  "lost-place": ["warn", "After an interruption the screen didn't say where you were or what's next"],
  "no-undo": ["warn", "A mistake could not be undone"],
  a11y: ["warn", "Accessibility problem (axe)"],
  "visual-change": ["note", "The screen looks different from the last accepted picture"],
  storage: ["note", "Saved data is large"],
  "label-not-in-name": ["warn", "A control's name doesn't contain the words it shows (voice control can't find it by what it says)"],
  "not-keyboard": ["fail", "A control can't be reached with the keyboard"],
  "far-by-keyboard": ["warn", "The next step takes many Tab presses to reach"],
  "no-focus-ring": ["warn", "The control with keyboard focus doesn't look any different"],
  "off-book": ["warn", "A word the rulebook doesn't use (it has its own word for this)"],
  "not-easier": ["warn", "Doing the task again took more taps than the first time"],
  "still-needs-help": ["warn", "Help was still needed the third time"],
  "repeat-stall": ["warn", "Doing the task again, the same steps didn't work (the app reopened somewhere else, or something was used up)"],
  "lost-work": ["fail", "An interruption lost saved data"],
  "not-recovered": ["warn", "After an interruption the task couldn't be finished"],
  confusion: ["warn", "The AI player answered a question about the game wrong (the app didn't teach it)"],
};
const WEIGHT = { fail: 25, warn: 8, note: 2 };
const sevOf = (kind) => (KINDS[kind] || ["warn"])[0];

const esc = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Checks one screen. ux = adapter.ux; ctx = { afterResult: bool } — set after an action that showed a result.
function checkScreen(snap, persona, ux = {}, ctx = {}) {
  const out = [];
  const add = (kind, detail, extra) => out.push({ kind, sev: sevOf(kind), message: KINDS[kind] ? KINDS[kind][1] : kind, detail: detail || "", screen: snap.signature, ...(extra || {}) });
  const C = persona.checks || {};
  const acts = snap.controls.filter((c) => !c.nav && !c.current && !c.inline && !c.disabled && !c.help && !c.field && c.label && c.onScreen !== false);
  const forward = acts.filter((c) => !c.close);
  const endOk = (ux.ends || []).some((re) => new RegExp(re, "i").test(snap.signature));
  const navLeft = snap.controls.some((c) => c.nav && !c.disabled);
  // Dead end: nothing to do but close / navigate away.
  if (!endOk && !forward.length && !snap.controls.some((c) => c.field && !c.disabled)) add("dead-end", snap.dialog ? `Dialog "${snap.dialog.title}" has only: ${acts.map((c) => c.label).join(", ") || "nothing"}` : `Only ${navLeft ? "the tab bar" : "nothing"} to tap`);
  // A result shown, and the only way on is a close button.
  if (snap.dialog && (snap.results.length || ctx.afterResult) && !forward.length && !endOk) add("dialog-no-forward", `"${snap.dialog.title}": result "${(snap.results[0] || "").slice(0, 80)}", controls: ${acts.map((c) => c.label).join(", ")}`);
  // A question ("How will you play?") legitimately offers equal answers: no-primary doesn't apply.
  const asks = [snap.dialog && snap.dialog.title, ...(snap.headings || [])].some((h) => /\?\s*$/.test(String(h || "")));
  if (forward.length >= 2 && snap.primary == null && !asks) add("no-primary", `Equal-looking: ${forward.slice().sort((a, b) => b.prom - a.prom).slice(0, 4).map((c) => c.label).join(" · ")}`);
  const equal = forward.filter((c) => c.prom >= snap.bestProm * 0.6);
  if (equal.length > (C.maxChoices || 5)) add("choice-overload", `${equal.length} similar choices (max ${C.maxChoices || 5}): ${equal.slice(0, 10).map((c) => c.label).join(" · ")}`);
  if (C.jargon && ux.jargon && ux.jargon.length) {
    const text = " " + snap.text.toLowerCase() + " ";
    const explained = new Set(snap.explained || []);
    // Explained = the word sits inside something the screen explains (a tap-to-explain word, "+D6" included).
    const tok = (w) => new RegExp("(^|[^a-z])" + esc(w) + "([^a-z]|$)", "i");
    const isExplained = (w) => [...explained].some((t) => tok(w).test(t));
    const hits = ux.jargon.filter((j) => { const w = (j.word || j).toLowerCase(); return !isExplained(w) && tok(w).test(text); });
    if (hits.length) add("jargon", hits.slice(0, 8).map((j) => (j.word || j) + (j.plain ? ` (say: "${j.plain}")` : "")).join(" · "));
  }
  if (snap.grade && snap.grade > (C.readingGrade || 8) + 2) add("reading-level", `Reading grade ≈ ${snap.grade} (this persona: ≤ ${C.readingGrade || 8})`);
  // Inline links/buttons inside a sentence are exempt (as in WCAG 2.5.8): a tappable word can't be finger-sized.
  const small = acts.filter((c) => c.onScreen !== false && !c.inline && (c.w < (C.minTarget || 44) - 8 || c.h < (C.minTarget || 44) - 12));
  if (small.length) add("small-target", small.slice(0, 6).map((c) => `${c.label} (${c.w}×${c.h})`).join(" · "));
  const prim = snap.primary != null ? snap.controls[snap.primary] : null;
  if (prim && prim.covered) add("blocked", `"${prim.label}" is under "${prim.covered}"`);
  else { const cov = acts.filter((c) => c.covered && c.onScreen !== false); if (cov.length && cov.length === forward.length) add("blocked", `Every way on is covered: ${cov.slice(0, 4).map((c) => `"${c.label}" under "${c.covered}"`).join(" · ")}`); }
  if (C.thumb && snap.W < 600 && prim && !snap.dialog) {
    const cy = prim.y + prim.h / 2, lim = snap.H * (C.thumb === "strict" ? 0.5 : 0.35);
    if (cy < lim) add("out-of-thumb", `"${prim.label}" sits at ${Math.round(cy / snap.H * 100)}% from the top`);
  }
  // A result catching the eye is the point of showing it; only something else competing counts.
  if (prim && snap.eye && snap.eye[0] && !snap.eye[0].res && snap.eye[0].prom > prim.prom * 1.6 && !(ux.eyeOk || []).some((re) => new RegExp(re, "i").test(snap.eye[0].text))) add("attention", `"${snap.eye[0].text || snap.eye[0].what}" is ${Math.round(snap.eye[0].prom / prim.prom * 10) / 10}× more eye-catching than "${prim.label}"`);
  if (snap.lowContrast && snap.lowContrast.length) add("low-contrast", snap.lowContrast.slice(0, 4).map((t) => `"${t.text}" ${t.c}:1`).join(" · "));
  const cut = acts.filter((c) => c.cut);
  if (cut.length) add("cut-off", cut.slice(0, 5).map((c) => c.label).join(" · "));
  const unl = snap.controls.filter((c) => !c.label && !c.field && c.onScreen !== false);
  if (unl.length) add("unlabelled", `${unl.length} control(s): ${unl.slice(0, 4).map((c) => `<${c.tag}${c.cls ? "." + c.cls : ""}> at ${c.x},${c.y}`).join(" · ")}`);
  // Voice control: you say what you see ("tap Roll"); the control's name must contain those words (WCAG 2.5.3).
  if (C.voice) {
    const W = (t) => (String(t).toLowerCase().match(/[a-zà-ÿ]{2,}/g) || []);
    // Only things you press (a named scrollable strip or region isn't targeted by its contents).
    const pressable = (c) => /^(button|a|summary)$/.test(c.tag) || /^(button|link|tab|menuitem|checkbox|radio|switch|option)$/.test(c.role);
    const bad = acts.filter((c) => pressable(c) && c.named && c.seen && W(c.seen).length && W(c.seen).some((w) => !W(c.label).includes(w)));
    if (bad.length) add("label-not-in-name", bad.slice(0, 5).map((c) => `shows "${c.seen.slice(0, 30)}", named "${c.label.slice(0, 40)}"`).join(" · "));
  }
  // The rulebook's own words: ux.terms [{ use, not: [words the rulebook doesn't use for it] }].
  if (ux.terms && ux.terms.length) {
    const text = " " + snap.text.toLowerCase() + " ";
    const tok = (w) => new RegExp("(^|[^a-z])" + esc(w.toLowerCase()) + "([^a-z]|$)", "i");
    const hits = []; for (const t of ux.terms) for (const w of t.not || []) if (tok(w).test(text)) hits.push(`"${w}" — the rulebook says "${t.use}"`);
    if (hits.length) add("off-book", hits.slice(0, 6).join(" · "));
  }
  if (snap.overflowX) add("overflow", `Page is wider than ${snap.W}px`);
  if (snap.storage > (ux.storageBudget || 3e6)) add("storage", `${Math.round(snap.storage / 1024)} KB in local storage`);
  return out.filter((f) => !(ux.accept || []).some((a) => (a.kind || a) === f.kind && (!a.screen || new RegExp(a.screen, "i").test(f.screen))));
}

// Ease score (0–100) of a set of findings: each distinct kind on the screen costs its weight once.
function ease(findings) {
  const kinds = new Map();
  for (const f of findings) kinds.set(f.kind, Math.max(kinds.get(f.kind) || 0, WEIGHT[f.sev] || 8));
  return Math.max(0, 100 - [...kinds.values()].reduce((a, b) => a + b, 0));
}

module.exports = { KINDS, WEIGHT, sevOf, checkScreen, ease };
