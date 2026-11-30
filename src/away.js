// IDLE CITY — Ages of Growth
// Author: Dr. Sohil Momin — Copyright (c) 2026 — PolyForm Noncommercial License 1.0.0 (see LICENSE)
// Please keep this notice in any copy or substantial reuse.
//
// src/away.js — how much of the time you were gone the city actually simulates,
// and what the welcome-back line is allowed to say about it.
//
// WHY THIS EXISTS. `loadGame()` clamped the away window with a bare
// `Math.min(4 * 3600, …)` and then printed the CLAMPED number as if it were the
// truth: a player who was gone twelve hours was told "While away (4h 0m)", which
// reads as "nothing happened for the other eight" — the cap was invisible, and
// the one number the player most wants to trust (what my city did while I was
// out) was quietly wrong. Two smaller faults came with it: the cap was a magic
// number in the middle of a 500-line function, so no test could reach it, and
// the duration formatter lived beside it, so the game's other four duration
// toasts could not be exercised either.
//
// So the window is a value now, and it carries three facts instead of one:
//   raw      — how long you were actually gone
//   elapsed  — how much of that was simulated (never more than CAP_SECONDS)
//   lost     — the difference, named in the report rather than swallowed
//
// Pure on purpose: no DOM, no state, no globals beyond `Away` — so
// test/away.test.js can exercise it in plain Node, and the page only calls it.
"use strict";

var Away = (function () {
  // The offline cap. Simulating longer than this on a phone would freeze the
  // first frame, so four hours is the ceiling — and now it is a NAME, so the
  // report, the docs and the test all read the same number.
  var CAP_SECONDS = 4 * 3600;
  // Below this, a return is a reload rather than an absence; nothing is
  // simulated and nothing is announced.
  var MIN_SECONDS = 5;

  // A duration in seconds, or 0 for anything that is not a positive finite
  // number. A save written by a broken build must not be able to produce a
  // NaN toast or a negative simulation.
  function secs(v) {
    return typeof v === "number" && isFinite(v) && v > 0 ? v : 0;
  }

  // window(nowMs, lastSaveMs) -> { raw, elapsed, lost, capped, simulated }
  //
  // `lastSaveMs` missing, non-numeric or in the future (a clock that moved
  // backwards) means there is no absence to measure: raw 0, nothing simulated.
  function window(nowMs, lastSaveMs) {
    var now = typeof nowMs === "number" && isFinite(nowMs) ? nowMs : 0;
    var last = typeof lastSaveMs === "number" && isFinite(lastSaveMs) ? lastSaveMs : now;
    var raw = secs((now - last) / 1000);
    var elapsed = Math.min(CAP_SECONDS, raw);
    return {
      raw: raw,
      elapsed: elapsed,
      lost: raw - elapsed,
      capped: raw > CAP_SECONDS,
      simulated: elapsed > MIN_SECONDS
    };
  }

  // "1h 30m" / "4h 0m" / "0m" — the game's one duration formatter. game.js's
  // `fmt()` delegates here, so the four other duration toasts are exercised by
  // the same test.
  function fmt(sec) {
    var s = secs(sec),
      h = Math.floor(s / 3600),
      m = Math.floor((s % 3600) / 60);
    return (h ? h + "h " : "") + m + "m";
  }

  // The cap, said out loud: "" when the whole absence was simulated, otherwise
  // the time that was NOT, and the cap that decided it.
  //
  //   " · ⏳ 8h 0m past the 4h 0m offline cap"
  function capNote(w) {
    if (!w || !w.capped) return "";
    return " · ⏳ " + fmt(w.lost) + " past the " + fmt(CAP_SECONDS) + " offline cap";
  }

  return {
    CAP_SECONDS: CAP_SECONDS,
    MIN_SECONDS: MIN_SECONDS,
    window: window,
    fmt: fmt,
    capNote: capNote
  };
})();

// Node (the tests) gets the module; the browser gets the global, which is what
// src/index.html loads it for.
if (typeof module !== "undefined" && module.exports) module.exports = Away;
