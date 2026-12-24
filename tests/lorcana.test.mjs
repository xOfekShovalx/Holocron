// Disney Lorcana side. Run with: node --test tests/*.test.mjs
// Uses tests/fixtures/lorcana-cards.json, made by: python3 -I tools/build_lorcana.py tests/fixtures/lorcana-source.json
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  LorcanaDb, group, GROUPS, colourHit, cardMatches, sortSlots, layoutSlots, addToBinder, ownedByCard, encodeLorcana, decodeLorcana, checkLorcana,
  importLorcanaCollection, findCard, findPrints, findSet, legalIn, legalLine, inkMark, symbols,
} from "../js/lorcana-logic.js";
import { parseCsv, listFile, binderRows, toCsv } from "../js/logic.js";
import { install } from "../js/lorcana.js";

const db = new LorcanaDb(JSON.parse(readFileSync(new URL("./fixtures/lorcana-cards.json", import.meta.url))), { createdAt: "2026-12-24", p: { "23~n": 0.8, "23~f": 3.1, "207~f": 210 }, u: { "23~n": 1, "42~n": 4 } });
const card = (n) => findCard(db, n);
const names = (l) => l.map((c) => c.name);

test("cards: a normal and a foil copy are separate; the default picture is the newest regular one", () => {
  const st = card("Stitch - Rock Star");
  assert.deepEqual(st.prints.map((p) => p.key), ["23~n", "23~f", "1700~n", "1700~f"]);
  assert.equal(st.def, "1700~n");
  assert.equal(card("Elsa - Spirit of Winter").def, "42~n"); // not the Enchanted one
  assert.deepEqual(db.price("23~f"), [3.1, null]);
  assert.match(db.img(db.printing("23~n")), /product\/492708_200w\.jpg$/);
  assert.match(db.img(db.printing("23~n"), true), /492708_in_1000x1000\.jpg$/);
  assert.equal(db.img(db.printing("900~n")), null); // a quest card without a picture
  assert.equal(db.printing("207~n").card.name, "Elsa - Spirit of Winter"); // a finish the data doesn't list still finds its card
  assert.equal(db.printing("99999~n"), null);
  assert.deepEqual(db.types, ["Character", "Action", "Song", "Item", "Location"]);
});

test("ink filter: one ink shows its own cards, two inks show that pair's cards", () => {
  const f = (cols, more = {}) => names(db.cards.filter((c) => cardMatches(c, { q: "", cols, ...more }, new Map(), db)));
  assert.deepEqual(f(["M"]), ["Elsa - Spirit of Winter", "Hiram Flaversham - Toymaker"]);
  assert.deepEqual(f(["T", "M"]), ["Mickey Mouse & Minnie Mouse - Adventuring Duo"]);
  assert.deepEqual(f(["A", "R"]), []);
  assert.ok(colourHit(card("Dinglehopper"), []));
  assert.deepEqual(f([], { type: "Song" }), ["A Whole New World"]);
  assert.deepEqual(f([], { type: "Location" }), ["Never Land - Mermaid Lagoon"]);
  assert.deepEqual(f([], { rarity: "EN" }), ["Elsa - Spirit of Winter"]);
  assert.deepEqual(f([], { set: "14" }), ["Mickey Mouse & Minnie Mouse - Adventuring Duo", "Te Kā - The Burning One"]);
  assert.deepEqual(names(db.cards.filter((c) => cardMatches(c, { q: "te ka", cols: [] }, new Map(), db))), ["Te Kā - The Burning One"]);
  assert.deepEqual(names(db.cards.filter((c) => cardMatches(c, { q: "14-61", cols: [] }, new Map(), db))), ["Mickey Mouse & Minnie Mouse - Adventuring Duo"]);
});

test("binders: a page run per ink, dual-ink cards and cards without ink after them; saved data comes back", () => {
  assert.equal(group(card("Mickey Mouse & Minnie Mouse - Adventuring Duo")), "Two inks");
  assert.equal(group(card("Ursula - Quest Sorceress")), "No ink");
  for (const c of db.cards) assert.ok(GROUPS.includes(group(c)), c.name);
  let u = { binders: [{ id: 1, name: "B", trade: false, sort: "INK", slots: [] }], decks: [] };
  for (const [id, n] of [["900~n", 1], ["3070~n", 1], ["195~f", 2], ["42~n", 1], ["32~n", 3], ["23~f", 1]]) u = addToBinder(u, 1, id, n, db);
  const cells = layoutSlots(sortSlots(u.binders[0].slots, "INK", db), "INK", db);
  assert.deepEqual([0, 9, 18, 27, 36].map((i) => cells[i] && group(db.cardOf(cells[i].id))), ["Amber", "Amethyst", "Steel", "Two inks", "No ink"]);
  assert.equal(cells[0].id, "32~n"); assert.equal(cells[1].id, "23~f");
  assert.equal(ownedByCard(u, db).get(card("Dinglehopper").i), 3);
  const back = decodeLorcana(encodeLorcana(u));
  assert.deepEqual(back.binders[0].slots, u.binders[0].slots);
  assert.equal(checkLorcana(back, db).cards, 9);
  assert.throws(() => decodeLorcana(JSON.stringify({ format: "collector-cyberpunk", binders: [] })), /Not Lorcana data/);
});

test("legality: rotation dates and bans, for Core and Infinity", () => {
  const st = card("Stitch - Rock Star"), hi = card("Hiram Flaversham - Toymaker"), day = "2026-12-24";
  assert.equal(legalIn(st, "core", day).ok, true); // out with its first set, back with a reprint
  assert.equal(legalIn(st, "core", "2027-09-02").ok, false);
  assert.equal(legalIn(st, "infinity", "2030-01-01").ok, true);
  assert.deepEqual(legalIn(hi, "infinity", day), { ok: false, why: "banned in Infinity" });
  assert.equal(legalLine(card("Dinglehopper"), day), "Not legal in Core, legal in Infinity");
  assert.equal(legalIn(card("Ursula - Quest Sorceress"), "infinity", day).ok, false);
  assert.equal(legalIn(card("Te Kā - The Burning One"), "core", "2026-11-01").ok, false); // not out yet
});

test("import: Dreamborn's export, text lists, JSON and our own downloads", () => {
  const dream = "Set Number,Card Number,Variant,Count,Name,Color,Rarity\n001,23,normal,2,Stitch - Rock Star,Amber,Super Rare\n001,23,foil,1,Stitch - Rock Star,Amber,Super Rare\n001,207,foil,1,Elsa - Spirit of Winter,Amethyst,Enchanted\n003,4a,normal,3,Dalmatian Puppy - Tail Wagger,Amber,Common\n001,1,foil,1,Mickey Mouse - Brave Little Tailor,Ruby,Promo\n014,61,normal,0,Nobody,,\n014,9,normal,1,Not A Card,,";
  const want = { "23~n": 2, "23~f": 1, "207~f": 1, "436~n": 3, "674~f": 1 };
  const d = importLorcanaCollection(dream, db, parseCsv);
  assert.deepEqual(d.add, want); assert.deepEqual(d.unmatched, [{ label: "Not A Card", count: 1 }]);
  assert.deepEqual(importLorcanaCollection(dream.replaceAll(",", "\t"), db, parseCsv).add, want);
  const t = importLorcanaCollection("Characters (3)\n3 Dinglehopper\n2x Elsa: Spirit of Winter (Enchanted) [1]\n1 Stitch - Rock Star (Foil) [Fabled]\n1 14-90\n1 te ka - the burning one\n1 Bogus Name", db, parseCsv);
  assert.deepEqual(t.add, { "32~n": 3, "207~f": 2, "1700~f": 1, "3100~n": 2 });
  assert.equal(t.unmatched.length, 1);
  assert.deepEqual(importLorcanaCollection(JSON.stringify([{ id: "23~f", quantity: 2 }, { name: "Microbots", qty: 1 }]), db, parseCsv).add, { "23~f": 2, "1366~n": 1 });
  assert.equal(findSet(db, "014"), "14"); assert.equal(findSet(db, "hyperia city"), "14"); assert.equal(findSet(db, "q1"), "Q1");
  assert.equal(findPrints(db, "P1", "1")[0].id, 674);
  assert.throws(() => importLorcanaCollection("  ", db, parseCsv), /empty/);
});

test("ink drops and rules symbols are drawn; a dual-ink drop has both colours", () => {
  assert.equal((inkMark("MT").match(/class="li[MT]"/g) || []).length, 2);
  assert.match(inkMark(""), /liN/);
  const h = symbols("⟳, 2 ⬡ &lt;b&gt;");
  assert.match(h, /aria-label="exert"/); assert.match(h, /aria-label="ink"/); assert.match(h, /&lt;b&gt;/); assert.doesNotMatch(h, /[⟳⬡]|style=/);
});

test("the module starts, has the other games' shape, and shows the notice Ravensburger's fan policy asks for", async () => {
  const S = { prefs: {}, game: "lorcana", tab: "cards" };
  const m = install(new Proxy({ S, esc: String, store: {} }, { get: (t, k) => (k in t ? t[k] : () => "") }));
  assert.deepEqual(m.tabs, ["cards", "binders"]);
  for (const k of ["resetFilters", "grading", "binderList", "collection", "reload", "refreshDb", "retry", "dragCtx", "listDragCtx", "main", "load"]) assert.equal(typeof m[k], "function", k);
  assert.ok(S.lc);
  const { FAN_NOTICE } = await import("../js/lorcana.js");
  for (const w of ["Community Code Policy", "prohibited from charging", "not published, endorsed, or specifically approved by Disney or Ravensburger"]) assert.ok(FAN_NOTICE.includes(w), w);
});
