/* play-bots core — game-neutral. Use it from your own scripts if the CLI isn't enough:
     const { runAll, Screen, STYLES, fakefire, report } = require("play-bots");          */
const { serve, launch, seedScript, chromiumPath } = require("./env");
const { runMode, runAll, preparePage, makeContext, FAIL_TYPES } = require("./runner");
const { Screen } = require("./screen");
const { rng } = require("./rng");
const { STYLES, ORDER, assignStyles, chooseIntent } = require("./styles");
const report = require("./report");
const fakefire = require("./fakefire");
module.exports = { serve, launch, seedScript, chromiumPath, runMode, runAll, preparePage, makeContext, FAIL_TYPES, Screen, rng, STYLES, ORDER, assignStyles, chooseIntent, report, fakefire, run: (argv, opts) => require("../lib/run").main(argv, opts), drive: (argv, opts) => require("../lib/drive").main(argv, opts), init: (argv, opts) => require("../lib/init").main(argv, opts) };
