/* core/ux/personas.js — the kinds of people the UX bots play as. Game-neutral.
   Each persona sets how the browser looks to them (screen size, text size, colour vision, light),
   how strict the checks are for them (budgets, reading level, jargon, thumb reach), and — for
   scripted runs — how they behave (chaos taps, going back, reloading, skimming).
   The AI stranger bot gets the `brief` as its character sheet.

   Fields: id, label, brief, viewport {width,height}, dpr, fontScale (1 = normal), filter (CSS), pauseMs (look before a tap),
   reducedMotion, level ("new" | "some" | "veteran": the adapter maps it to the app's own help level),
   checks: { jargon, readingGrade, maxChoices, thumb, minTarget, tapsFactor, secondsFactor },
   behaviour: { chaos, back, reload, doubleTap, oddInput, rotate, skim, readsHelp }                 */

// Colour-vision filters (SVG colour matrices), for screenshots and visual checks.
const cvd = (m) => `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg'><filter id='f'><feColorMatrix type='matrix' values='${m}'/></filter></svg>`)}#f")`;
const FILTERS = {
  deuteranopia: cvd("0.625 0.375 0 0 0 0.7 0.3 0 0 0 0 0.3 0.7 0 0 0 0 0 1 0"),
  protanopia: cvd("0.567 0.433 0 0 0 0.558 0.442 0 0 0 0 0.242 0.758 0 0 0 0 0 1 0"),
  tritanopia: cvd("0.95 0.05 0 0 0 0 0.433 0.567 0 0 0 0.475 0.525 0 0 0 0 0 1 0"),
  lowLight: "brightness(0.55) contrast(0.85)",
};

const PHONE = { width: 390, height: 844 };
// pauseMs: how long the person looks before each tap (a bot taps faster than any person can read).
const base = (p) => ({ viewport: PHONE, dpr: 1, fontScale: 1, filter: null, reducedMotion: "reduce", level: "new", network: null, pauseMs: 350, ...p,
  checks: { jargon: true, readingGrade: 8, maxChoices: 5, thumb: true, minTarget: 44, tapsFactor: 1, secondsFactor: 1, ...(p.checks || {}) },
  behaviour: { ...(p.behaviour || {}) } });

const LIST = [
  { id: "newbie", label: "Total newbie", brief: "Never played a tabletop RPG or read the rules. Reads short text, taps what looks most important, gets nervous with jargon. Gives up after a few confusing screens." },
  { id: "non-rpg", label: "Not a gamer", brief: "Rarely plays games of any kind. Wants plain words and one obvious button. Doesn't know what dice notation (D20, 2D6) means.", checks: { readingGrade: 7 } },
  { id: "rpg-veteran", label: "Other-RPG veteran", brief: "Plays D&D every week but has never seen this game. Knows RPG words in general, assumes they mean what they mean in D&D, skims help.", level: "some", checks: { jargon: false, readingGrade: 12 } },
  { id: "rules-veteran", label: "Rules veteran", brief: "Knows this game's rulebook well. Wants speed, few taps, and to check the app applies the rules exactly. Annoyed by hand-holding.", level: "veteran", checks: { jargon: false, readingGrade: 14, maxChoices: 8, tapsFactor: 0.8 } },
  { id: "gm", label: "Game master", brief: "Runs the game for others, juggling several heroes and foes at once. Needs to find any hero's state fast and never lose track of turns.", level: "veteran", checks: { jargon: false, readingGrade: 14, maxChoices: 8 } },
  { id: "child", label: "Child (age 9–10)", brief: "Reads simple words, short sentences. Loves big pictures and buttons, skips long text, taps quickly.", checks: { readingGrade: 4, maxChoices: 4 }, behaviour: { skim: true } },
  { id: "parent-child", label: "Parent playing with a child", brief: "Plays with a child on one phone, passing it back and forth, often interrupted. Needs to see quickly whose turn it is and where they were.", behaviour: { reload: true } },
  { id: "second-language", label: "Second-language reader", brief: "Reads English slowly as a second language. Idioms and long sentences confuse; plain short words and icons help.", checks: { readingGrade: 6 } },
  { id: "impatient", label: "Impatient tapper", brief: "Taps the first big button without reading. Double-taps when nothing seems to happen.", pauseMs: 120, behaviour: { doubleTap: true, skim: true } },
  { id: "cautious", label: "Cautious reader", brief: "Reads everything, opens every help button, is afraid to press ✕ in case it cancels something.", behaviour: { readsHelp: true } },
  { id: "lost", label: "Lost user", brief: "When unsure, goes back to the first tab or presses Back, then tries to find the way again.", behaviour: { back: true } },
  { id: "skimmer", label: "Skimmer", brief: "Reads only bold text and button labels.", behaviour: { skim: true } },
  { id: "chaos", label: "Chaos tester", brief: "Double-taps, backs out of dialogs halfway, reloads mid-action, rotates the phone, types odd things (empty, very long, emoji, negative numbers).", pauseMs: 100, behaviour: { chaos: true, doubleTap: true, back: true, reload: true, oddInput: true, rotate: true } },
  { id: "large-text", label: "Large text (200%)", brief: "Uses the phone's largest text size. Needs labels that wrap, not cut off, and buttons still reachable.", fontScale: 2 },
  { id: "screen-reader", label: "Screen-reader user", brief: "Can't see the screen; hears controls in order. Needs every button named, and the next step early in reading order.", checks: { thumb: false } },
  { id: "one-handed", label: "One-handed on a big phone", brief: "Holds a big phone in one hand; can only reach the lower half comfortably.", viewport: { width: 430, height: 932 }, checks: { thumb: "strict" } },
  { id: "small-phone", label: "Small old phone", brief: "An old small phone (320×568).", viewport: { width: 320, height: 568 } },
  { id: "tablet", label: "Tablet, landscape", brief: "A tablet held sideways.", viewport: { width: 1024, height: 768 }, checks: { thumb: false } },
  { id: "colour-blind", label: "Colour-blind (red–green)", brief: "Can't tell red from green. Success and failure must not be shown by colour alone.", filter: FILTERS.deuteranopia },
  { id: "low-light", label: "Dim room, low brightness", brief: "Plays at night with the screen dimmed. Low-contrast text disappears.", filter: FILTERS.lowLight },
  { id: "keyboard", label: "Keyboard only", brief: "Uses a keyboard, no mouse or touch: Tab to move, Enter to press, Escape to close. Needs every control reachable and the focus always visible.", viewport: { width: 1280, height: 800 }, keyboard: true, checks: { thumb: false } },
  { id: "voice", label: "Voice control", brief: "Says what a button shows (\"tap Roll\"). Needs every control's name to contain the words it shows.", checks: { voice: true } },
  { id: "bad-network", label: "Bad network", brief: "On a train: slow and dropping connection.", network: "slow" },
].map(base);

const byId = Object.fromEntries(LIST.map((p) => [p.id, p]));
// Persona sets for the command line: --personas quick | all | id,id
const SETS = { quick: ["newbie", "impatient", "rules-veteran", "large-text"], all: LIST.map((p) => p.id) };
function pick(spec) {
  const ids = !spec ? SETS.quick : SETS[spec] || String(spec).split(",").map((s) => s.trim()).filter(Boolean);
  const bad = ids.filter((i) => !byId[i]);
  if (bad.length) throw Object.assign(new Error(`Unknown persona(s): ${bad.join(", ")}. Known: ${LIST.map((p) => p.id).join(", ")}`), { exitCode: 2 });
  return ids.map((i) => byId[i]);
}

module.exports = { LIST, byId, SETS, pick, FILTERS };
