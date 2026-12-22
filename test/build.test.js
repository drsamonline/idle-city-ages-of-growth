#!/usr/bin/env node
/* test/build.test.js — the repo's first test, and the one that matters most.
 *
 * THE BUG THIS EXISTS FOR. Three script blocks (a smoke test, an export-all
 * backup button and an import-all restore button) had been appended to the
 * BUILT `index.html` by hand, and not to `src/`. The next `npm run build`
 * therefore deleted them from the readable build — and the minified build, which
 * is generated from the same inlined source, had never carried them at all. So
 * the feature existed in exactly one of the two shipped files and would vanish
 * from that one on the next build.
 *
 * The fix moved them into `src/index.html`. This test is what keeps them there:
 * it rebuilds from `src/` into a throwaway directory and requires the result to
 * be BYTE-IDENTICAL to the committed artefacts. A change to `src/` that was
 * never rebuilt fails here, and a block added to a built file instead of the
 * source fails here too.
 *
 *   npm test
 *
 * MIT. (c) 2026 Dr Sohil Momin.
 */
"use strict";

const fs = require("fs");
const os = require("os");
const path = require("path");
const cp = require("child_process");

const repo = path.join(__dirname, "..");
let passed = 0, failed = 0;

function ok(name, cond, detail) {
  if (cond) { passed++; console.log("  ok   " + name); }
  else { failed++; console.log("  FAIL " + name + (detail ? "  <- " + detail : "")); }
}

/* ---- 1. the sources are there ------------------------------------------- */
["src/index.html", "src/style.css", "src/game.js", "src/legacy.js", "src/away.js", "build/build.js"].forEach((f) => {
  ok(f + " exists", fs.existsSync(path.join(repo, f)));
});

/* ---- 2. build from src/ in a throwaway directory ------------------------ */
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "idle-city-build-"));
for (const d of ["src", "build"]) {
  fs.cpSync(path.join(repo, d), path.join(tmp, d), { recursive: true });
}

let buildOutput = "";
try {
  buildOutput = cp.execFileSync(process.execPath, [path.join(tmp, "build", "build.js")], {
    cwd: tmp,
    encoding: "utf8",
    // the build's two dev dependencies live in the repo's node_modules, which is
    // not on the temp directory's resolution path
    env: Object.assign({}, process.env, { NODE_PATH: path.join(repo, "node_modules") })
  });
  ok("the build runs from src/ alone", true);
} catch (e) {
  ok("the build runs from src/ alone", false, (e.stderr || e.message || "").split("\n")[0]);
}

const builtHtml = path.join(tmp, "index.html");
const builtMin = path.join(tmp, "idle-city.min.html");
ok("the build writes index.html", fs.existsSync(builtHtml));
ok("the build writes idle-city.min.html", fs.existsSync(builtMin));

/* ---- 3. the committed artefacts ARE the build --------------------------- */
// This is the assertion that bites: edit src/ and forget to rebuild, and it fails.
for (const [name, built] of [["index.html", builtHtml], ["idle-city.min.html", builtMin]]) {
  if (!fs.existsSync(built) || !fs.existsSync(path.join(repo, name))) {
    ok(name + " is the build of src/", false, "missing file");
    continue;
  }
  const a = fs.readFileSync(built);
  const b = fs.readFileSync(path.join(repo, name));
  ok(name + " is the build of src/ (byte-identical)", a.equals(b),
    "run `npm run build` and commit the result");
}

/* ---- 4. the demo is the same file the repo ships ------------------------ */
for (const [pub, root] of [["docs/play/index.html", "index.html"],
                           ["docs/play/idle-city.min.html", "idle-city.min.html"]]) {
  const p = path.join(repo, pub), r = path.join(repo, root);
  const same = fs.existsSync(p) && fs.existsSync(r) && fs.readFileSync(p).equals(fs.readFileSync(r));
  ok(pub + " is identical to " + root, same, "the public demo has drifted from the app");
}

/* ---- 5. nothing is lost by the build ----------------------------------- */
// The blocks that were being destroyed. Both artefacts must carry them.
//
// THIS LIST KEEPS GROWING, and it has to. The first version of this test named
// only the smoke test, the backup export and the restore import — so on
// 2026-10-26 the estate batch added an undo hook, a keyboard layer and a
// mobile-width fix to the BUILT index.html and to the demo, and this test
// stayed green while the minified build carried none of them. The batch had
// reproduced the exact bug this file exists for, in a form the file could not
// see. Every feature appended to a built file belongs in this list.
const MUST_CARRY = [
  ["the smoke test", "__smokeTest"],
  ["the backup export", "__exportAll"],
  ["the restore import", "__importAll"],
  ["the undo hook", "__undo"],
  ["the keyboard layer", "__keyboardHelp"],
  ["the focus ring", ":focus-visible"],
  ["the mobile width fix", "max-width:172px"],
  // the save gate is a string, so it survives the minifier's toplevel mangle —
  // `SaveIO` itself does not, and a marker that the minified build cannot carry
  // would be a test that only ever passes for one of the two files.
  ["the save gate", "newer-version"],
  // the 2026-11-12 overlap rule: the strings survive the toplevel mangle, the
  // function names do not
  ["the overlap rule", "buildings-overlap"],
  ["the duplicate-road rule", "roads-duplicate"],
  // the legacy ladder (2026-11-21): the rank names are strings, so they survive
  // the toplevel mangle that erases `Legacy` itself
  ["the legacy ladder", "Ringbearer"],
  // the offline cap (2026-11-30): the report names it, and the words survive the
  // toplevel mangle that erases `Away` itself
  ["the offline cap", "offline cap"],
  // the save notice (2026-12-19): a refused or repaired save now reaches the
  // player instead of the console. The sentences are strings in src/save.js, so
  // they survive the mangle that erases `SaveIO`.
  ["the save notice", "Saved city not loaded"],
  ["the repair notice", "Saved city repaired"],
  // the slot panel (2026-12-22): a slot whose save was refused is not empty, and
  // the suffix it looks for is the one the loader wrote. The label is a string
  // literal, so it survives the toplevel mangle that erases `SaveIO`.
  ["the kept-copy label", "refused copy kept"],
  ["the kept-copy note", "nothing was thrown away"],
];
for (const name of ["index.html", "idle-city.min.html"]) {
  const html = fs.readFileSync(path.join(repo, name), "utf8");
  for (const [label, marker] of MUST_CARRY) {
    ok(name + " carries " + label, html.indexOf(marker) >= 0);
  }
}

/* ---- 6. the build is a real build -------------------------------------- */
const html = fs.readFileSync(path.join(repo, "index.html"), "utf8");
const min = fs.readFileSync(path.join(repo, "idle-city.min.html"), "utf8");
ok("index.html inlines the stylesheet", html.indexOf("--") > 0 && /<style>/.test(html));
ok("index.html has no external script", !/<script[^>]+src=/.test(html));
ok("the minified build is smaller", Buffer.byteLength(min) < Buffer.byteLength(html),
  Buffer.byteLength(min) + " vs " + Buffer.byteLength(html));
ok("the minified build is a whole page", /<html/i.test(min) && /<\/html>/i.test(min));

/* ---- 7. the game source is the source, not a copy ---------------------- */
const game = fs.readFileSync(path.join(repo, "src", "game.js"), "utf8");
ok("src/game.js is a substantial game, not a stub", game.length > 50000, game.length + " bytes");
ok("the inlined build contains the game source",
  html.indexOf(game.trim().slice(0, 200)) >= 0);
// The notice is only a notice if the loader SHOWS it: the sentences living in
// src/save.js would pass every test above while the page said nothing.
ok("the loader shows the refusal notice", game.indexOf("SaveIO.refuseNote(") >= 0);
ok("the loader shows the repair notice", game.indexOf("SaveIO.repairNote(") >= 0);
ok("the notice is a toast, not a console line", /function saySave\(msg\)[\s\S]{0,120}toast\(msg\)/.test(game));
// The kept copy is only kept if the panel can FIND it: the loader writes through
// the module's suffix, the panel reads through the same one, and a slot with a
// copy behind it stops calling itself empty.
ok("the loader writes the side key through the module", /localStorage\.setItem\(refusedAs/.test(game) && /SaveIO\.sideKey\(keyOf\(slot\), "refused"\)/.test(game), "game.js builds the suffix by hand");
ok("the loader builds no side key of its own", game.indexOf('keyOf(slot) + ".refused"') < 0 && game.indexOf('keyOf(slot) + ".repaired"') < 0, "a hand-built suffix can drift from the panel");
ok("the slot panel asks the module which suffixes exist", /function slotSides\(i\)[\s\S]{0,400}SaveIO\.SIDES/.test(game));
ok("the slot panel reads through the module's key", /function slotSides\(i\)[\s\S]{0,500}SaveIO\.sideKey\(keyOf\(i\)/.test(game));
ok("the slot panel shows the kept copy", /function updateSavesModal\(\)[\s\S]{0,700}SaveIO\.strayLabel\(sides\)/.test(game), "the label is built and never shown");
ok("the slot panel explains the copy on hover", /function updateSavesModal\(\)[\s\S]{0,700}SaveIO\.strayNote\(sides\)/.test(game));

fs.rmSync(tmp, { recursive: true, force: true });

console.log("\n" + passed + " passed, " + failed + " failed");
process.exit(failed ? 1 : 0);
