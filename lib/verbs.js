/* lib/verbs.js — what a check script works with (rules and ui checks): the page, the screen map
   and a few verbs. `tap` / `type` / `choose` / `check` throw when the control is missing. */
const { Screen } = require("../core/screen");

// What a check script works with: the page, the screen and a few verbs.
function makeU(page, adapter) {
  const R = adapter.rulebook || {};
  const screen = new Screen(page, adapter.screenMap || {});
  const must = async (what, r, name) => { if (!r.ok) throw new Error(`${what} "${name}" — ${r.why}`); return true; };
  return {
    page, screen,
    tap: async (name, o) => must("Needed", await screen.tap(name, o), name),
    type: async (name, text, o) => must("Needed field", await screen.type(name, text, o), name),
    choose: async (name, v, o) => must("Needed choice", await screen.choose(name, v, o), name),
    check: async (name, on, o) => must("Needed box", await screen.check(name, on, o), name),
    read: (name, where) => screen.read(name, where), all: (name, where) => screen.all(name, where), has: (name, where) => screen.has(name, where),
    waitFor: (name, where, ms) => screen.waitFor(name, where, ms), closeDialogs: () => screen.closeDialogs(),
    eval: (fn, arg) => page.evaluate(fn, arg), wait: (ms) => page.waitForTimeout(ms),
    async dice(list) { if (!R.setDice) throw new Error("rulebook.setDice is missing — the adapter can't set dice"); await page.evaluate(`(${R.setDice})(${JSON.stringify(list)})`); },
    async go(route) { if (!(adapter.drive && adapter.drive.goRoute)) throw new Error("adapter.drive.goRoute is missing"); await page.evaluate(`(${adapter.drive.goRoute})(${JSON.stringify(route)})`); await page.waitForTimeout(250); },
  };
}

module.exports = { makeU };
