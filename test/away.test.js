#!/usr/bin/env node
/* test/away.test.js — the offline cap, and the sentence that reports it.
 *
 * THE BUG THIS EXISTS FOR. `loadGame()` clamped the away window with a bare
 * `Math.min(4 * 3600, …)` and then printed the CLAMPED number as the time you
 * were gone. A player who closed the tab for twelve hours was told
 *
 *     🌅 While away (4h 0m): +12👥 · +340💰 · 2 quests · 88🍖
 *
 * which reads as "nothing happened for the other eight hours" — the cap was
 * invisible and the one number a returning player most wants to trust was
 * wrong. The cap was also a magic number inside a 500-line function, so no test
 * could reach it at all, and the duration formatter sat beside it, untested.
 *
 * The fix lifts both into src/away.js: the window is a value carrying raw,
 * elapsed and lost, and the report names the cap. This test is what keeps the
 * cap honest — it asserts the numbers, the boundary (a window one second over
 * the cap is capped, one second under is not), the junk-input path a corrupt
 * save can produce, and that game.js actually calls the module instead of
 * carrying a second clamp.
 *
 *   node test/away.test.js
 *
 * MIT. (c) 2026 Dr Sohil Momin.
 */
"use strict";

const fs = require("fs");
const path = require("path");
const Away = require(path.join(__dirname, "..", "src", "away.js"));

const repo = path.join(__dirname, "..");
let passed = 0, failed = 0;

function ok(name, cond, detail) {
  if (cond) { passed++; console.log("  ok   " + name); }
  else { failed++; console.log("  FAIL " + name + (detail ? "  <- " + detail : "")); }
}

/* ---- 1. the cap is a name, and it is four hours ------------------------- */
ok("the cap is four hours", Away.CAP_SECONDS === 4 * 3600, String(Away.CAP_SECONDS));
ok("a return under five seconds is a reload, not an absence", Away.MIN_SECONDS === 5,
  String(Away.MIN_SECONDS));

/* ---- 2. the window is three facts, not one ----------------------------- */
const H = 3600 * 1000;
const NOW = 1700000000000;

const short = Away.window(NOW, NOW - 30 * 1000);          // 30 seconds gone
ok("30s away: raw is 30s", short.raw === 30, String(short.raw));
ok("30s away: the whole absence is simulated", short.elapsed === 30, String(short.elapsed));
ok("30s away: nothing is lost", short.lost === 0, String(short.lost));
ok("30s away: not capped", short.capped === false);
ok("30s away: simulated", short.simulated === true);

const twelve = Away.window(NOW, NOW - 12 * H);            // twelve hours gone
ok("12h away: raw is twelve hours", twelve.raw === 12 * 3600, String(twelve.raw));
ok("12h away: four hours are simulated", twelve.elapsed === Away.CAP_SECONDS,
  String(twelve.elapsed));
ok("12h away: the other eight are named as lost", twelve.lost === 8 * 3600,
  String(twelve.lost));
ok("12h away: capped", twelve.capped === true);
ok("12h away: simulated", twelve.simulated === true);

/* ---- 3. the boundary is the cap, and one second either side of it ------- */
const just = Away.window(NOW, NOW - (Away.CAP_SECONDS - 1) * 1000);
ok("one second under the cap is not capped", just.capped === false);
ok("one second under the cap loses nothing", just.lost === 0, String(just.lost));
ok("one second under the cap simulates all of it", just.elapsed === Away.CAP_SECONDS - 1,
  String(just.elapsed));

const exact = Away.window(NOW, NOW - Away.CAP_SECONDS * 1000);
ok("exactly at the cap is not capped", exact.capped === false);
ok("exactly at the cap loses nothing", exact.lost === 0, String(exact.lost));
ok("exactly at the cap simulates all of it", exact.elapsed === Away.CAP_SECONDS,
  String(exact.elapsed));
ok("exactly at the cap says nothing about a cap", Away.capNote(exact) === "", Away.capNote(exact));

const over = Away.window(NOW, NOW - (Away.CAP_SECONDS + 1) * 1000);
ok("one second over the cap is capped", over.capped === true);
ok("one second over the cap loses exactly that second", over.lost === 1, String(over.lost));
ok("one second over the cap still simulates the cap",
  over.elapsed === Away.CAP_SECONDS, String(over.elapsed));

/* ---- 4. a reload is not an absence ------------------------------------- */
const zero = Away.window(NOW, NOW);
ok("no time gone: nothing is simulated", zero.simulated === false);
ok("no time gone: nothing is lost", zero.lost === 0);
const five = Away.window(NOW, NOW - 5 * 1000);
ok("exactly five seconds is still not simulated", five.simulated === false);
const six = Away.window(NOW, NOW - 6 * 1000);
ok("six seconds is simulated", six.simulated === true);

/* ---- 5. a corrupt save cannot make a NaN toast ------------------------- */
for (const [label, last] of [["undefined", undefined], ["null", null],
                             ["NaN", NaN], ["a string", "1700000000000"],
                             ["Infinity", Infinity]]) {
  const w = Away.window(NOW, last);
  ok("lastSave " + label + " measures no absence",
    w.raw === 0 && w.elapsed === 0 && w.lost === 0 && w.simulated === false && w.capped === false,
    JSON.stringify(w));
}
const skewed = Away.window(NOW, NOW + 10 * H);            // clock moved backwards
ok("a lastSave in the future measures no absence",
  skewed.raw === 0 && skewed.simulated === false, JSON.stringify(skewed));
const noNow = Away.window(undefined, NOW - H);
ok("a missing clock measures no absence", noNow.raw === 0 && noNow.simulated === false,
  JSON.stringify(noNow));

/* ---- 6. the one duration formatter ------------------------------------- */
ok("fmt(0) is 0m", Away.fmt(0) === "0m", Away.fmt(0));
ok("fmt(59) is 0m", Away.fmt(59) === "0m", Away.fmt(59));
ok("fmt(60) is 1m", Away.fmt(60) === "1m", Away.fmt(60));
ok("fmt(90) is 1m", Away.fmt(90) === "1m", Away.fmt(90));
ok("fmt(3599) is 59m", Away.fmt(3599) === "59m", Away.fmt(3599));
ok("fmt(3600) is 1h 0m", Away.fmt(3600) === "1h 0m", Away.fmt(3600));
ok("fmt(43200) is 12h 0m", Away.fmt(43200) === "12h 0m", Away.fmt(43200));
ok("fmt(5430) is 1h 30m", Away.fmt(5430) === "1h 30m", Away.fmt(5430));
ok("fmt of a negative is 0m", Away.fmt(-10) === "0m", Away.fmt(-10));
ok("fmt of a string is 0m", Away.fmt("90") === "0m", Away.fmt("90"));

/* ---- 7. the report names the cap --------------------------------------- */
ok("an uncapped window says nothing about a cap", Away.capNote(short) === "", Away.capNote(short));
ok("a capped window says how much was lost", Away.capNote(twelve).indexOf("8h 0m") >= 0,
  Away.capNote(twelve));
ok("a capped window names the cap itself", Away.capNote(twelve).indexOf("4h 0m") >= 0,
  Away.capNote(twelve));
ok("a capped window calls it an offline cap", Away.capNote(twelve).indexOf("offline cap") >= 0,
  Away.capNote(twelve));
ok("capNote survives a missing window", Away.capNote(undefined) === "");
ok("capNote survives junk", Away.capNote({ capped: true, lost: NaN }).indexOf("0m") >= 0,
  Away.capNote({ capped: true, lost: NaN }));

/* ---- 8. the game USES it, and keeps no second clamp -------------------- */
// The wiring is the point: a module nobody calls would pass every test above.
const game = fs.readFileSync(path.join(repo, "src", "game.js"), "utf8");
ok("game.js measures the window with Away.window", game.indexOf("Away.window(") >= 0);
ok("game.js reports the cap with Away.capNote", game.indexOf("Away.capNote(") >= 0);
ok("game.js reports the time you were GONE", game.indexOf("Away.fmt(aw.raw)") >= 0);
ok("game.js carries no second 4-hour clamp", game.indexOf("Math.min(4 * 3600") < 0);
ok("game.js keeps one duration formatter", (game.match(/function fmt\(/g) || []).length === 1);
ok("game.js's fmt is the module's", /function fmt\(sec\) \{\s*return Away\.fmt\(sec\);/.test(game));

const page = fs.readFileSync(path.join(repo, "src", "index.html"), "utf8");
const awayAt = page.indexOf('<script src="away.js"></script>');
const gameAt = page.indexOf('<script src="game.js"></script>');
ok("the page loads away.js", awayAt >= 0);
ok("the page loads away.js BEFORE game.js", awayAt >= 0 && gameAt >= 0 && awayAt < gameAt);

console.log("\n" + passed + " passed, " + failed + " failed");
process.exit(failed === 0 ? 0 : 1);
