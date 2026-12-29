/* test-node.js — the entry point a checker looks for.
 *
 * The suites are the five files under `tests/`, which `.github/workflows/ci.yml` runs one by one
 * and `npm test` runs in a row. Every other tool in the fleet runs `node test-node.js` by
 * convention, so this runs them, adds their counts up and prints the total in the fleet's own
 * shape — which is what makes the number the README states checkable rather than asserted.
 *
 * The page suites need jsdom: `npm install --no-save jsdom` first, as CI does.
 */
"use strict";
const { spawnSync } = require("child_process");
const path = require("path");

const SUITES = ["build.test.js", "save.test.js", "content.test.js", "legacy.test.js", "away.test.js"];
let passed = 0, failed = 0, broke = 0;

SUITES.forEach(function (name) {
  const run = spawnSync(process.execPath, [path.join(__dirname, "test", name)], { encoding: "utf8", timeout: 300000 });
  const out = String(run.stdout || "") + String(run.stderr || "");
  /* The suites print "60 passed, 0 failed". The runner looked for "N/M assertions passed" — and in a
   * directory called `tests/` when this repository's is `test/`. Both meant a green run counted 0. */
  const re = /(\d+) passed, (\d+) failed/g;
  let m;
  while ((m = re.exec(out))) { passed += Number(m[1]); failed += Number(m[2]); }
  if (run.status !== 0) {
    broke++;
    console.error(name + " exited " + run.status);
    console.error(out.trim().split("\n").slice(-3).join("\n"));
  }
});
console.log("\n" + passed + " passed, " + (failed + broke) + " failed");
process.exit(failed === 0 && broke === 0 ? 0 : 1);
