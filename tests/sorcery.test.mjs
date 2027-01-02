// Sorcery side. Run with: node --test tests/*.test.mjs
// Uses tests/fixtures/sorcery-cards.json, made by: python3 -I tools/build_sorcery.py tests/fixtures/sorcery-api.json
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  SorceryDb, parseKey, group, elementsExactly, cardMatches, sortSlots, layoutSlots, addToBinder, ownedByCard, encodeSorcery, decodeSorcery,
  importSorceryCollection, copiesAllowed, deckCounts, deckIssues, deckNeeds, deckText, importSorceryDeck,
} from "../js/sorcery-logic.js";
import { parseCsv } from "../js/logic.js";

const db = new SorceryDb(JSON.parse(readFileSync(new URL("./fixtures/sorcery-cards.json", import.meta.url))), { createdAt: "2026-12-20", p: { "001-fireball-b-s": 1.5 } });
const card = (n) => db.cards.find((c) => c.name === n);

test("printing keys", () => {
  assert.deepEqual(parseKey("006-apply_alkahest-b-f"), { key: "006-apply_alkahest-b-f", set: "006", finish: "f", product: "b" });
  assert.equal(parseKey("001-spire-b-s").finish, "s");
});

test("card data: defaults, pictures, types", () => {
  const w = card("Apprentice Wizard");
  assert.equal(w.def, "002-apprentice_wizard-b-s"); // standard, booster, newest set
  assert.equal(db.img(db.printing(w.def)), "https://xofekshovalx.github.io/collector-sorcery-images/img/002-apprentice_wizard-b-s.webp");
  assert.equal(db.printingKeys(w)[0], "002-apprentice_wizard-b-s");
  assert.deepEqual(db.types, ["Avatar", "Minion", "Magic", "Artifact", "Site"]);
  assert.ok(card("Spire").site && card("Sorcerer").avatar);
  assert.equal(db.price("001-fireball-b-s")[0], 1.5);
});

test("element filter is exact; groups", () => {
  assert.ok(elementsExactly(card("Mudflow"), ["E", "W"]));
  assert.ok(!elementsExactly(card("Mudflow"), ["E"]));
  assert.ok(elementsExactly(card("Philosopher's Stone"), ["N"]));
  assert.ok(!elementsExactly(card("Fireball"), ["N"]));
  const own = new Map();
  assert.deepEqual(db.cards.filter((c) => cardMatches(c, { els: ["F"] }, own)).map((c) => c.name).sort(), ["Arid Desert", "Fireball"]);
  assert.deepEqual(db.cards.filter((c) => cardMatches(c, { rarity: "Elite" }, own)).map((c) => c.name), ["Mudflow"]);
  assert.equal(group(card("Mudflow")), "Several elements");
  assert.equal(group(card("Spire")), "Air"); // a site goes with its element
  assert.equal(group(card("Sorcerer")), "Avatars");
});

test("binders: element pages, saving", () => {
  let u = { binders: [{ id: 1, name: "All", trade: false, sort: "ELEMENT", slots: [] }], decks: [] };
  for (const k of ["001-spire-b-s", "001-fireball-b-s", "002-apprentice_wizard-b-s", "001-sorcerer-b-s"]) u = addToBinder(u, 1, k, 1, db);
  const cells = layoutSlots(u.binders[0].slots, "ELEMENT", db);
  assert.equal(cells[0].id, "001-sorcerer-b-s"); // avatars first, then air (its sites first), fire, …
  assert.equal(cells[9].id, "001-spire-b-s");
  assert.equal(cells[10].id, "002-apprentice_wizard-b-s");
  assert.equal(cells[18].id, "001-fireball-b-s");
  assert.equal(sortSlots(u.binders[0].slots, "VALUE", db)[0].id, "001-fireball-b-s");
  assert.equal(ownedByCard(u, db).get(card("Spire").i), 1);
  u.decks = [{ id: 2, name: "Air", format: "limited", avatar: "001-sorcerer-b-s", cards: { "001-spire-b-s": 3 } }];
  assert.deepEqual(decodeSorcery(encodeSorcery(u)), u);
  assert.throws(() => decodeSorcery('{"format":"collector-fab","binders":[]}'));
});

test("collection import: text and CSV", () => {
  const r = importSorceryCollection("3 Apprentice Wizard\n1x Fireball (foil)\nSpellbook (4)\n2 Nonexistent Card", db, parseCsv);
  assert.equal(r.add["002-apprentice_wizard-b-s"], 3);
  assert.equal(r.add["001-fireball-b-s"], 1); // no foil printing, so the standard one
  assert.deepEqual(r.unmatched, [{ label: "Nonexistent Card", count: 2 }]);
  const c = importSorceryCollection("Quantity,Name,Finish\n2,Apprentice Wizard,Foil\n1,Spire,Standard", db, parseCsv);
  assert.equal(c.add["001-apprentice_wizard-b-f"], 2);
  assert.equal(c.add["001-spire-b-s"], 1);
});

test("decks: constructed rules, text round trip", () => {
  assert.deepEqual(["Apprentice Wizard", "Fireball", "Mudflow", "Philosopher's Stone"].map((n) => copiesAllowed(card(n))), [4, 3, 2, 1]);
  const d = { id: 1, name: "T", avatar: null, cards: { "002-apprentice_wizard-b-s": 5, "001-philosophers_stone-b-s": 2, "001-spire-b-s": 3 } };
  assert.deepEqual(deckCounts(d, db), { spellbook: 7, atlas: 3 });
  const issues = deckIssues(d, db);
  assert.ok(issues.includes("No avatar chosen yet"));
  assert.ok(issues.some((i) => /Apprentice Wizard: 5 copies, at most 4/.test(i)));
  assert.ok(issues.some((i) => /Philosopher's Stone: 2 copies, at most 1 \(Unique\)/.test(i)));
  assert.ok(issues.some((i) => /spellbook has 7 cards; it needs at least 60/.test(i)));
  assert.ok(issues.some((i) => /atlas has 3 sites; it needs at least 30/.test(i)));
  const big = { id: 2, name: "OK", avatar: "001-sorcerer-b-s", cards: {} };
  // 60 spells and 30 sites made of many 1-ofs isn't possible with this tiny data, so check the limits directly
  assert.equal(deckIssues({ ...big, cards: {} }, db).filter((i) => /avatar/.test(i)).length, 0);
  const need = deckNeeds(d, db, new Map([[card("Spire").i, 1]]));
  assert.equal(need.find((y) => y.c.name === "Spire").missing, 2);
  const t = deckText({ ...d, avatar: "001-sorcerer-b-s" }, db);
  assert.match(t, /^Avatar \(1\)\n1 Sorcerer\n\nSpellbook \(7\)/);
  const back = importSorceryDeck("Name: Air rush\n" + t, db);
  assert.equal(back.name, "Air rush");
  assert.equal(back.avatar, "001-sorcerer-b-s");
  assert.equal(back.cards["002-apprentice_wizard-b-s"], 5);
  assert.equal(back.cards["001-spire-b-s"], 3);
});

test("decks: limited rules (24 spells, 12 sites, no rarity limit)", () => {
  const d = { id: 1, name: "L", format: "limited", avatar: "001-sorcerer-b-s", cards: { "002-apprentice_wizard-b-s": 5, "001-philosophers_stone-b-s": 2, "001-spire-b-s": 3 } };
  const issues = deckIssues(d, db);
  assert.ok(!issues.some((i) => /copies/.test(i)));
  assert.ok(issues.some((i) => /spellbook has 7 cards; it needs at least 24/.test(i)));
  assert.ok(issues.some((i) => /atlas has 3 sites; it needs at least 12/.test(i)));
  assert.equal(copiesAllowed(card("Philosopher's Stone"), "limited"), 99);
  assert.equal(decodeSorcery(encodeSorcery({ binders: [], decks: [{ id: 3, name: "Old", avatar: null, cards: {} }] })).decks[0].format, "constructed");
});

test("starting decks have an avatar and their format's spells and sites: 36 and 16 in a precon, 60 and 30 in Constructed", async () => {
  const { SORCERY_STARTERS } = await import("../js/sorcery-starters.js");
  assert.equal(SORCERY_STARTERS.length, 10);
  assert.equal(new Set(SORCERY_STARTERS.map((s) => s.id)).size, 10);
  for (const s of SORCERY_STARTERS) {
    let part = null; const n = { Avatar: 0, Spellbook: 0, Atlas: 0 };
    for (const line of s.list.split("\n")) {
      if (n[line] !== undefined) { part = line; continue; }
      const m = /^(\d+) (.+)$/.exec(line); assert.ok(m && part, `${s.id}: ${line}`);
      n[part] += Number(m[1]);
    }
    assert.deepEqual(n, s.format === "precon" ? { Avatar: 1, Spellbook: 36, Atlas: 16 } : { Avatar: 1, Spellbook: 60, Atlas: 30 }, s.id);
  }
});
