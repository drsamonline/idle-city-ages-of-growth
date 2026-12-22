#!/usr/bin/env node
/* test/save.test.js — the save-file gate, proved in plain Node.
 *
 * WHY THIS EXISTS. `loadGame()` used to trust whatever JSON it found: an age
 * past the last age, a money value of Infinity, a building off the grid, or a
 * `{}` written by a bad import all became live state, and the game then threw
 * somewhere far from the cause (or silently overwrote a good city). src/save.js
 * is the gate that now sits in front of it; this file is what keeps the gate
 * honest, and it needs no browser: the module is pure.
 *
 *   node test/save.test.js        (or: npm test)
 *
 * MIT. (c) 2026 Dr Sohil Momin.
 */
"use strict";

const path = require("path");
const SaveIO = require(path.join(__dirname, "..", "src", "save.js"));

const AGES = 12; // the game's AGES.length is 12; the exact value does not matter
const OPTS = {
  ages: AGES,
  gw: 44,
  gh: 28,
  ids: ["hall", "zoneR", "zoneC", "zoneI", "road", "park"],
  // the real DEFS gives the Town Hall a 2x2 footprint; everything else is 1x1
  sizes: { hall: 2 }
};

let passed = 0, failed = 0;
function ok(name, cond, detail) {
  if (cond) { passed++; console.log("  ok   " + name); }
  else { failed++; console.log("  FAIL " + name + (detail ? "  <- " + detail : "")); }
}
function gate(raw, opt) { return SaveIO.sanitise(raw, opt || OPTS); }

/* ---- 1. what is refused ------------------------------------------------- */
ok("null is refused", gate(null).ok === false);
ok("an array is refused", gate([]).ok === false);
ok("a string is refused", gate("{}").ok === false);
ok("a number is refused", gate(42).ok === false);
ok("a null reason is named", gate(null).reason === "not-an-object", gate(null).reason);

const newer = gate({ v: 2, money: 1 });
ok("a save from a newer build is refused", newer.ok === false && newer.reason === "newer-version", newer.reason);

const badV = gate({ v: "1" });
ok("a non-integer version is refused", badV.ok === false && badV.reason === "bad-version", badV.reason);
ok("version 0 is refused", gate({ v: 0 }).reason === "bad-version");

const notList = gate({ v: 1, buildings: {} });
ok("buildings that are not a list are refused", notList.ok === false && notList.reason === "buildings-not-a-list", notList.reason);

// A city with buildings but no Town Hall cannot be played: nothing can be placed
// without one, so loading it is a dead end rather than a smaller city.
const noHall = gate({ v: 1, buildings: [["zoneR", 5, 5, 1, 0, 0]] });
ok("buildings without a Town Hall are refused", noHall.ok === false && noHall.reason === "no-town-hall", noHall.reason);

/* ---- 2. what is repaired ------------------------------------------------ */
// A legacy save carries no `v` at all (every save before 1.0 did not write one).
const legacy = gate({ age: 3, money: 900, buildings: [["hall", 20, 14, 1, 0, 0]] });
ok("a save with no version is accepted", legacy.ok === true, legacy.reason);
ok("a save with no version is stamped with the current one", legacy.ok && legacy.save.v === SaveIO.VERSION);

// age is an index into AGES: 999 would make AGES[999] undefined and the next
// render throw. It is clamped, not refused — the rest of the city is fine.
const oldAge = gate({ v: 1, age: 999 });
ok("an age past the last age is clamped", oldAge.ok && oldAge.save.age === AGES - 1, oldAge.save && oldAge.save.age);
ok("the clamped age is reported as a repair", oldAge.repairs.indexOf("age") >= 0, oldAge.repairs.join(","));

const negAge = gate({ v: 1, age: -5 });
ok("a negative age is clamped to 0", negAge.ok && negAge.save.age === 0);

// Infinity is what a hand-edited "1e999" becomes, and it makes every cost
// comparison false forever. Non-finite is not a big number, it is corruption:
// it takes the default. A merely absurd finite number is capped instead.
const infMoney = gate({ v: 1, money: Infinity });
ok("an infinite balance becomes the default", infMoney.ok && infMoney.save.money === 0, infMoney.save && infMoney.save.money);
ok("the repaired balance is reported", infMoney.repairs.indexOf("money") >= 0);

const hugeMoney = gate({ v: 1, money: 1e300 });
ok("an absurd finite balance is capped", hugeMoney.ok && hugeMoney.save.money === SaveIO.CAP, hugeMoney.save && hugeMoney.save.money);

const nanMoney = gate({ v: 1, money: NaN });
ok("a NaN balance becomes the default", nanMoney.ok && nanMoney.save.money === 0);

const strMoney = gate({ v: 1, money: "999999" });
ok("a string balance is not coerced", strMoney.ok && strMoney.save.money === 0, strMoney.save && strMoney.save.money);

const negPop = gate({ v: 1, pop: -40 });
ok("a negative population is clamped to 0", negPop.ok && negPop.save.pop === 0);

const missingFood = gate({ v: 1 });
ok("a missing field takes its default", missingFood.ok && missingFood.save.food === 60, missingFood.save && missingFood.save.food);

/* ---- 3. buildings and roads -------------------------------------------- */
const mixed = gate({
  v: 1,
  buildings: [
    ["hall", 20, 14, 1, 0, 0],
    ["zoneR", 5, 5, 2, 50, 120],      // valid
    ["nope", 6, 6, 1, 0, 0],          // unknown type
    ["zoneR", 99, 5, 1, 0, 0],        // off the grid (x)
    ["zoneR", 5, -1, 1, 0, 0],        // off the grid (z)
    ["zoneR", 5.5, 5, 1, 0, 0],       // not a tile
    "garbage",                         // not an entry at all
    ["zoneC", 7, 7, 99, 0, 0]         // level past any real one
  ]
});
ok("the valid buildings survive", mixed.ok && mixed.save.buildings.length === 3, mixed.save && mixed.save.buildings.length);
ok("an unknown building type is dropped", !mixed.save.buildings.some((b) => b[0] === "nope"));
ok("an off-grid building is dropped", mixed.save.buildings.every((b) => b[1] >= 0 && b[1] < 44 && b[2] >= 0 && b[2] < 28));
ok("the dropped count is reported", mixed.repairs.indexOf("buildings-dropped:5") >= 0, mixed.repairs.join(","));
const lvl = mixed.save.buildings.filter((b) => b[0] === "zoneC")[0];
ok("a level past any real one is clamped", lvl && lvl[3] === 9, lvl && lvl[3]);
ok("a valid level is kept as it was", mixed.save.buildings.filter((b) => b[0] === "zoneR")[0][3] === 2);

const roads = gate({
  v: 1,
  buildings: [["hall", 20, 14, 1, 0, 0]],
  roads: [[1, 2], [44, 2], [-1, 3], [3], "x"]
});
ok("valid roads survive", roads.ok && roads.save.roads.length === 1, roads.save && roads.save.roads.length);
ok("off-grid roads are dropped", roads.repairs.indexOf("roads-dropped:4") >= 0, roads.repairs.join(","));

/* ---- 3b. footprints and overlap (2026-11-12) ------------------------- */
// bAt() returns the FIRST match, so a building that overlaps one kept earlier can
// never be selected or demolished again, yet still counts toward population and
// quests — and a duplicated `unique` wonder locks the real one out. The gate now
// mirrors canPlace(): whole footprint on the grid, no shared ground.
const overlap = gate({
  v: 1,
  buildings: [
    ["hall", 20, 14, 1, 0, 0],   // 2x2 at 20,14 -> holds (20,14)(21,14)(20,15)(21,15)
    ["zoneR", 21, 15, 1, 0, 0],  // inside the hall's footprint
    ["zoneR", 5, 5, 1, 0, 0],    // clear
    ["zoneR", 5, 5, 1, 0, 0],    // the same tile again
    ["park", 6, 6, 1, 0, 0]      // clear
  ]
});
ok("a building inside another's footprint is dropped", !overlap.save.buildings.some((b) => b[0] === "zoneR" && b[1] === 21), JSON.stringify(overlap.save.buildings));
ok("a duplicated tile keeps one building", overlap.save.buildings.filter((b) => b[0] === "zoneR" && b[1] === 5 && b[2] === 5).length === 1, JSON.stringify(overlap.save.buildings));
ok("the two clear buildings still load", overlap.save.buildings.length === 3, overlap.save.buildings.length);
ok("the overlapped count is reported", overlap.repairs.indexOf("buildings-overlap:2") >= 0, overlap.repairs.join(","));
ok("an overlapped save is repaired, not refused", overlap.ok === true, overlap.reason);

// The whole footprint must fit on the grid, not just its origin: 44 wide means a
// 2x2 at x=43 would draw off the map.
const edge = gate({ v: 1, buildings: [["hall", 20, 14, 1, 0, 0], ["hall", 43, 27, 1, 0, 0]] });
ok("a footprint running off the grid is dropped", edge.save.buildings.length === 1, edge.save.buildings.length);
ok("an off-grid footprint is counted as dropped", edge.repairs.indexOf("buildings-dropped:1") >= 0, edge.repairs.join(","));
const edgeZ = gate({ v: 1, buildings: [["hall", 20, 14, 1, 0, 0], ["hall", 10, 27, 1, 0, 0]] });
ok("the same rule applies on the z axis", edgeZ.save.buildings.length === 1, edgeZ.save.buildings.length);

// Dropping the duplicate must not quietly cost the city its Town Hall.
const twinHall = gate({ v: 1, buildings: [["zoneR", 4, 4, 1, 0, 0], ["hall", 20, 14, 1, 0, 0], ["hall", 20, 14, 1, 0, 0]] });
ok("a duplicated Town Hall keeps exactly one", twinHall.save.buildings.filter((b) => b[0] === "hall").length === 1);
ok("and the city is still playable", twinHall.ok === true && SaveIO.hasHall(twinHall.save.buildings));

// 1x1 callers (no sizes supplied) keep the old rule, so an older embed still works.
const noSizes = gate({ v: 1, buildings: [["hall", 20, 14, 1, 0, 0], ["zoneR", 21, 15, 1, 0, 0]] }, { ages: AGES, gw: 44, gh: 28, ids: OPTS.ids });
ok("without sizes a 1x1 neighbour is not treated as overlap", noSizes.save.buildings.length === 2, noSizes.save.buildings.length);
ok("sizeOf defaults to 1 for an unknown id", SaveIO.sizeOf("nope", { hall: 2 }) === 1);
ok("sizeOf reads the map", SaveIO.sizeOf("hall", { hall: 2 }) === 2);

// Roads: a doubled tile is one road, not two.
const dupRoads = gate({
  v: 1,
  buildings: [["hall", 20, 14, 1, 0, 0]],
  roads: [[1, 2], [1, 2], [2, 2], [2, 2], [2, 2]]
});
ok("a duplicated road tile is kept once", dupRoads.save.roads.length === 2, dupRoads.save.roads.length);
ok("the duplicated road count is reported", dupRoads.repairs.indexOf("roads-duplicate:3") >= 0, dupRoads.repairs.join(","));

/* ---- 4. the shapes the loader indexes -------------------------------- */
const shapes = gate({ v: 1, questsDone: "x", ach: null, tech: 7, cleared: {}, medals: "gold", chal: 5 });
ok("a non-list quest log becomes a list", Array.isArray(shapes.save.questsDone) && shapes.save.questsDone.length === 0);
ok("a non-list achievement log becomes a list", Array.isArray(shapes.save.ach));
ok("a non-list tech list becomes a list", Array.isArray(shapes.save.tech));
ok("a non-list cleared list becomes a list", Array.isArray(shapes.save.cleared));
ok("a non-object medal set becomes an object", shapes.save.medals !== null && typeof shapes.save.medals === "object" && !Array.isArray(shapes.save.medals));
ok("a non-object challenge is dropped", shapes.save.chal === null);

/* ---- 5. a clean save is left alone ------------------------------------ */
const clean = {
  v: 1, age: 2, money: 1234, mats: 55, fuel: 3, food: 60, waste: 0, legacy: 1,
  pop: 30, time: 900, seed: 7, questsDone: ["q1"], buildings: [["hall", 20, 14, 1, 0, 0]],
  roads: [[1, 2]], cleared: [], lastSave: 1700000000000, tut: 99, dead: false,
  warned: false, ach: ["a"], tech: ["t"], rp: 4, petT: 150, disT: 300, chal: null, medals: {}
};
const same = gate(clean);
ok("a clean save passes", same.ok === true, same.reason);
ok("a clean save needs no repair", same.repairs.length === 0, same.repairs.join(","));
ok("a clean save keeps its numbers", same.save.money === 1234 && same.save.pop === 30 && same.save.age === 2);
ok("a clean save keeps its buildings", same.save.buildings.length === 1 && same.save.buildings[0][0] === "hall");
ok("the gate reports its own version", SaveIO.VERSION === 1);

/* ---- 6. what the player is told --------------------------------------- */
// The gate's verdict used to stop at `console.warn`: a refused save opened a
// fresh city in silence, and a repaired one loaded short of four buildings
// without a word. These are the sentences src/save.js hands the loader, and the
// loader shows (src/game.js `saySave`).
const REASONS = ["not-an-object", "bad-version", "newer-version", "buildings-not-a-list", "no-town-hall"];
REASONS.forEach(function(r) {
  const why = SaveIO.REFUSALS[r];
  ok("reason " + r + " has a sentence of its own", typeof why === "string" && why.length > 8, why);
  ok("reason " + r + " says the city was not loaded", SaveIO.refuseNote(r).indexOf("not loaded") >= 0, SaveIO.refuseNote(r));
});
const sentences = REASONS.map(function(r) { return SaveIO.refuseNote(r); });
ok("no two refusal reasons read the same", new Set(sentences).size === REASONS.length, sentences.join(" | "));
ok("the gate returns only reasons it can explain", REASONS.every(function(r) { return r in SaveIO.REFUSALS; }));
ok("an unknown reason still produces a sentence", SaveIO.refuseNote("something-new").indexOf("not loaded") >= 0, SaveIO.refuseNote("something-new"));
ok("an unknown reason never prints undefined", SaveIO.refuseNote("something-new").indexOf("undefined") < 0, SaveIO.refuseNote("something-new"));
ok("a refusal names where the old save went", SaveIO.refuseNote("no-town-hall", "idleCity_s0.refused").indexOf("idleCity_s0.refused") >= 0, SaveIO.refuseNote("no-town-hall", "idleCity_s0.refused"));
ok("a refusal without a key still says the save was kept", SaveIO.refuseNote("no-town-hall").indexOf("kept.") >= 0, SaveIO.refuseNote("no-town-hall"));
ok("a refusal never prints undefined for a missing key", SaveIO.refuseNote("no-town-hall").indexOf("undefined") < 0, SaveIO.refuseNote("no-town-hall"));
ok("the newer-version refusal is actionable", /newer version/i.test(SaveIO.refuseNote("newer-version")) && /reload/i.test(SaveIO.refuseNote("newer-version")), SaveIO.refuseNote("newer-version"));

ok("nothing repaired means nothing said", SaveIO.repairNote([]) === "", SaveIO.repairNote([]));
ok("a missing repair list means nothing said", SaveIO.repairNote(null) === "" && SaveIO.repairNote(undefined) === "");
ok("one dropped building is singular", SaveIO.repairNote(["buildings-dropped:1"]).indexOf("1 building dropped") >= 0, SaveIO.repairNote(["buildings-dropped:1"]));
ok("four dropped buildings are plural", SaveIO.repairNote(["buildings-dropped:4"]).indexOf("4 buildings dropped") >= 0, SaveIO.repairNote(["buildings-dropped:4"]));
ok("the same kind of repair is counted once", SaveIO.repairNote(["roads-duplicate:2", "roads-duplicate:3"]).indexOf("5 duplicate road tiles dropped") >= 0, SaveIO.repairNote(["roads-duplicate:2", "roads-duplicate:3"]));
ok("clamped values are counted apart from dropped things", (function() {
  const n = SaveIO.repairNote(["money", "pop", "age", "buildings-dropped:2"]);
  return n.indexOf("3 values clamped") >= 0 && n.indexOf("2 buildings dropped") >= 0;
})(), SaveIO.repairNote(["money", "pop", "age", "buildings-dropped:2"]));
ok("one clamped value is singular", SaveIO.repairNote(["money"]).indexOf("1 value clamped") >= 0, SaveIO.repairNote(["money"]));
ok("a repair list reads as a sentence, not a comma pile", SaveIO.repairNote(["age", "buildings-dropped:1", "roads-dropped:2"]).indexOf(" and ") >= 0, SaveIO.repairNote(["age", "buildings-dropped:1", "roads-dropped:2"]));
ok("a repair sentence ends in one full stop", /[^.]\.$/.test(SaveIO.repairNote(["age"])) === true, SaveIO.repairNote(["age"]));
ok("an unreadable repair token cannot print undefined", SaveIO.repairNote(["what:is:this", ""]).indexOf("undefined") < 0, SaveIO.repairNote(["what:is:this", ""]));
ok("a dropped count that is not a number still says something", SaveIO.repairNote(["buildings-dropped:x"]).indexOf("1 building dropped") >= 0, SaveIO.repairNote(["buildings-dropped:x"]));
ok("every refusal reason the gate can return has a sentence", (function() {
  // read the reasons out of the gate itself, not out of the list above
  const seen = [];
  const cases = [null, [], { v: 0 }, { v: 99 }, { v: 1, buildings: 7 }, { v: 1, buildings: [["park", 1, 1, 1, 0, 0]] }];
  cases.forEach(function(c) { const g = gate(c); if (!g.ok) seen.push(g.reason); });
  return seen.length > 0 && seen.every(function(r) { return r in SaveIO.REFUSALS; });
})());

/* ---- 7. the kept copy, and the slot list that used to call it empty ----- */
// A refused save is copied to a side key before a fresh city starts. The slot
// list asked the slot's own key and nothing else, so a slot whose save had been
// refused read `SLOT 2 — empty` with the player's city one key away. These are
// the two facts that fix has to hold: the suffix is named in ONE place, and a
// kept copy is never reported as nothing.
ok("the refused suffix is the one the loader writes", SaveIO.sideKey("idleCity_s0", "refused") === "idleCity_s0.refused", SaveIO.sideKey("idleCity_s0", "refused"));
ok("the repaired suffix is the one the loader writes", SaveIO.sideKey("idleCity_s1", "repaired") === "idleCity_s1.repaired", SaveIO.sideKey("idleCity_s1", "repaired"));
ok("the side key is never the slot key itself", SaveIO.sideKey("idleCity_s2", "refused") !== "idleCity_s2");
ok("both kinds are listed, so a panel can look for both", Object.keys(SaveIO.SIDES).sort().join(",") === "refused,repaired", Object.keys(SaveIO.SIDES).join(","));
ok("an unknown kind cannot invent a key", SaveIO.sideKey("idleCity_s0", "deleted") === "", SaveIO.sideKey("idleCity_s0", "deleted"));
ok("an unknown kind never prints undefined", SaveIO.sideKey("idleCity_s0", "deleted").indexOf("undefined") < 0);
ok("a missing base cannot invent a key", SaveIO.sideKey("", "refused") === "" && SaveIO.sideKey(null, "refused") === "" && SaveIO.sideKey(7, "refused") === "");

const none = SaveIO.strayLabel({ refused: false, repaired: false });
ok("a slot with nothing behind it adds nothing", none === "", none);
ok("a missing sides argument adds nothing", SaveIO.strayLabel() === "" && SaveIO.strayLabel(null) === "" && SaveIO.strayLabel("refused") === "");
ok("truthy-but-not-true does not count as a copy", SaveIO.strayLabel({ refused: 1 }) === "", SaveIO.strayLabel({ refused: 1 }));

const onlyRefused = SaveIO.strayLabel({ refused: true, repaired: false });
ok("a refused copy is named", onlyRefused.indexOf("refused") >= 0, onlyRefused);
ok("a refused copy does not claim a repaired one", onlyRefused.indexOf("repaired") < 0, onlyRefused);
ok("a kept copy is marked, not spelled out", onlyRefused.length < 32 && onlyRefused.indexOf(" · ") === 0, onlyRefused);

const onlyRepaired = SaveIO.strayLabel({ refused: false, repaired: true });
ok("a repaired copy is named", onlyRepaired.indexOf("repaired") >= 0, onlyRepaired);
ok("a repaired copy does not claim a refused one", onlyRepaired.indexOf("refused") < 0, onlyRepaired);
ok("the two labels read differently", onlyRepaired !== onlyRefused);

const both = SaveIO.strayLabel({ refused: true, repaired: true });
ok("both copies are named", both.indexOf("refused") >= 0 && both.indexOf("repaired") >= 0, both);
ok("two copies are plural", /copies/.test(both), both);
ok("the label never prints undefined", [none, onlyRefused, onlyRepaired, both].every(function (s) { return s.indexOf("undefined") < 0; }));

ok("no copy means no sentence", SaveIO.strayNote({ refused: false, repaired: false }) === "");
ok("a missing sides argument means no sentence", SaveIO.strayNote() === "");
ok("the note says nothing was thrown away", SaveIO.strayNote({ refused: true }).indexOf("thrown away") >= 0, SaveIO.strayNote({ refused: true }));
ok("the note names both copies when both are kept", /Both copies/.test(SaveIO.strayNote({ refused: true, repaired: true })), SaveIO.strayNote({ refused: true, repaired: true }));
ok("the note never prints undefined", SaveIO.strayNote({ refused: true }).indexOf("undefined") < 0);

console.log("\n" + passed + " passed, " + failed + " failed");
process.exit(failed ? 1 : 0);
