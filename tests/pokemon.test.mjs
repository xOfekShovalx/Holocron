// Pokémon side. Run with: node --test tests/*.test.mjs
// Uses tests/fixtures/pokemon-cards.json (six cards cut from a real build of tools/build_pokemon.py) and the tiny
// TCGdex sample in tests/fixtures/tcgdex-mini.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, mkdtempSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  scanPick, PokemonDb, group, hasTypes, cardMatches, sortSlots, layoutSlots, addToBinder, ownedByCard, encodePokemon, decodePokemon, checkPokemon, energy, energies, TYPE_ORDER,
} from "../js/pokemon-logic.js";

const fx = JSON.parse(readFileSync(new URL("./fixtures/pokemon-cards.json", import.meta.url)));
const db = new PokemonDb(fx.cards, { createdAt: "2026-12-22", p: { "base1-4~h.u": 350 }, u: { "me06-006~r": 0.25 } });
const card = (name) => db.cards.find((c) => c.name === name);

test("card data: versions, keys, pictures, prices", () => {
  const zard = card("Charizard");
  assert.equal(zard.kind, "P"); assert.equal(zard.types, "R"); assert.equal(zard.sub, "Stage2"); assert.equal(zard.hp, 120);
  const base = db.printing("base1-4~h.1.sl");
  assert.equal(base.version, "1st Edition Holo (Shadowless)");
  assert.ok(base.foil);
  assert.equal(db.img(base), "https://assets.tcgdex.net/en/base/base1/4/high.webp");
  assert.deepEqual(db.price("base1-4~h.u"), [350, null]);
  assert.deepEqual(db.price("me06-006~r"), [null, 0.25]);
  const combee = card("Combee");
  assert.deepEqual(db.printingKeys(combee), ["me06-006~n", "me06-006~r"]);
  assert.equal(combee.def, "me06-006~n"); // the plain copy, not the reverse holo
  assert.equal(zard.def, "base1-4~h.u"); // Base Set first, its Unlimited copy counts as plain
  assert.ok(!db.printing("me06-006~n").foil && db.printing("me06-006~r").foil);
  assert.equal(db.printing("me06-006~n").mark, "J");
  assert.ok(db.marks.includes("J"));
});

test("rules text arrives later and makes text search work", () => {
  const d = new PokemonDb(fx.cards);
  const f = { q: "fire spin", in: "text", types: [] };
  assert.equal(d.cards.filter((c) => cardMatches(c, f, new Map())).length, 0);
  d.setText(fx.text);
  assert.ok(d.hasText);
  const zard = d.cards.find((c) => c.name === "Charizard");
  assert.ok(zard.atk.some((a) => a[0] === "Fire Spin" && a[1] === "RRRR"));
  assert.deepEqual(d.cards.filter((c) => cardMatches(c, f, new Map())).map((c) => c.name), ["Charizard"]);
  assert.ok(zard.printings[0].ill);
});

test("filters: energy types, kind, stage, set number search", () => {
  const m = (f) => db.cards.filter((c) => cardMatches(c, { q: "", types: [], ...f }, new Map())).map((c) => c.name).sort();
  assert.deepEqual(m({ types: ["R"] }), ["Basic Fire Energy", "Charizard"]);
  assert.deepEqual(m({ types: ["R"], kind: "P" }), ["Charizard"]);
  assert.deepEqual(m({ kind: "T" }), ["Professor's Research", "Rare Candy"]);
  assert.deepEqual(m({ sub: "Supporter" }), ["Professor's Research"]);
  assert.deepEqual(m({ q: "bs 4" }), ["Charizard"]); // set code and number
  assert.deepEqual(m({ q: "me06-006" }), ["Combee"]);
  assert.deepEqual(m({ mark: "J" }), ["Combee"]);
  assert.ok(hasTypes(card("Charizard"), []));
});

test("binders: type pages, owned counts, saved data round trip", () => {
  let u = { binders: [{ id: 1, name: "My collection", trade: false, sort: "TYPE", slots: [] }], decks: [] };
  for (const k of ["me06-006~r", "base1-4~h.u", "sv03-230~h", "me06-006~n"]) u = addToBinder(u, 1, k, 1, db);
  u = addToBinder(u, 1, "me06-006~n", 2, db);
  const slots = u.binders[0].slots;
  assert.deepEqual(slots.map((s) => group(db.cardOf(s.id))), ["Grass", "Grass", "Fire", "Energy"]);
  const cells = layoutSlots(slots, "TYPE", db);
  assert.equal(cells.indexOf(slots.find((s) => s.id === "base1-4~h.u")), 9); // Fire starts a new page
  assert.equal(ownedByCard(u, db).get(card("Combee").i), 4);
  const back = decodePokemon(encodePokemon(u));
  assert.deepEqual(back.binders[0].slots.map((s) => [s.id, s.qty]), slots.map((s) => [s.id, s.qty]));
  assert.equal(checkPokemon(back, db).cards, 6);
  assert.throws(() => decodePokemon(JSON.stringify({ format: "collector-onepiece", binders: [] })), /Not Pokémon data/);
  assert.deepEqual(sortSlots(slots, "VALUE", db)[0].id, "base1-4~h.u");
});

test("energy symbols: inline SVG with classes only (the page allows no inline styles)", () => {
  for (const t of TYPE_ORDER) {
    const s = energy(t);
    assert.match(s, /^<svg class="pen /);
    assert.doesNotMatch(s, /style=/);
  }
  assert.equal(energy("X"), "");
  assert.equal((energies("WCC").match(/<svg/g) || []).length, 3);
});

test("TCGdex reader: reads the database as data and refuses anything that isn't", () => {
  const out = join(mkdtempSync(join(tmpdir(), "pk-")), "out.json");
  const log = execFileSync(process.execPath, [new URL("../tools/tcgdex_dump.mjs", import.meta.url).pathname, new URL("./fixtures/tcgdex-mini", import.meta.url).pathname, out], { encoding: "utf8" });
  const d = JSON.parse(readFileSync(out, "utf8"));
  assert.equal(d.cards.length, 1);
  assert.equal(d.errors.length, 1); // 99.ts tries to run a command: it is skipped, not run
  assert.match(d.errors[0], /unknown name require/);
  assert.match(log, /1 files not read/);
  const c = d.cards[0];
  assert.equal(c.name, "Charizard");
  assert.match(c.abilities[0][2], /Fire Energy for the rest of the turn\. This power/); // joined string
  assert.equal(c.attacks[0][3], "Discard 2 Energy cards attached to Charizard in order to use this attack. It's hot.");
  assert.deepEqual(c.attacks[0].slice(0, 3), ["Fire Spin", "Fire,Fire,Fire,Fire", 100]);
  assert.equal(d.sets.base1.serie, "base");
  assert.equal(d.sets.base1.code, "BS");
});

test("collection import: Live lines, set ids, names, CSV, JSON and our own downloads", async () => {
  const { importPokemonCollection, liveLine, findPrinting } = await import("../js/pokemon-logic.js");
  const { parseCsv, listCsv, listJson } = await import("../js/logic.js");
  assert.equal(findPrinting(db, "BS", "4").card.name, "Charizard");
  assert.equal(findPrinting(db, "me06", "6").card.name, "Combee"); // "006" without its zeros
  const r = importPokemonCollection("Pokémon: 2\n1 Charizard BS 4 (1st Edition Holo)\n1 Combee DLR 6\n2x me06-006\nTrainer: 1\n1 Rare Candy\n1 Not A Card XYZ 999\nTotal Cards: 5", db, parseCsv);
  assert.equal(r.add["base1-4~h.1.sl"], 1);
  assert.equal(r.add["me06-006~n"], 3);
  assert.equal(Object.keys(r.add).filter((k) => db.cardOf(k)?.name === "Rare Candy").length, 1);
  assert.deepEqual(r.unmatched.map((u) => u.label), ["Not A Card XYZ 999"]);
  const csv = importPokemonCollection("Quantity,Name,Set,Number,Version\n2,Combee,Delta Reign,006,Reverse Holo\n", db, parseCsv);
  assert.deepEqual(csv.add, { "me06-006~r": 2 });
  const json = importPokemonCollection(JSON.stringify([{ name: "Charizard", set: "base1", number: "4", quantity: 1 }]), db, parseCsv);
  assert.deepEqual(json.add, { "base1-4~h.u": 1 });
  // our own spreadsheet and data downloads read back by their ids
  const rows = [{ qty: 3, name: "Combee", set: "Delta Reign", number: "DLR 006", finish: "Reverse Holo", price: 0.2, id: "me06-006~r" }];
  assert.deepEqual(importPokemonCollection(listCsv(rows), db, parseCsv).add, { "me06-006~r": 3 });
  assert.deepEqual(importPokemonCollection(listJson({ game: "Pokémon Trading Card Game" }, rows), db, parseCsv).add, { "me06-006~r": 3 });
  assert.equal(liveLine(db, "me06-006~r", 4), "4 Combee DLR 6");
  assert.equal(liveLine(db, "base1-4~h.u", 1), "1 Charizard BS 4");
});

test("decks: 60 cards, 4 per name, basic Energy free, Standard marks, Expanded ban list, deck text round trip", async () => {
  const L = await import("../js/pokemon-logic.js");
  const { parseCsv } = await import("../js/logic.js");
  const ldb = new PokemonDb({ ...fx.cards, legal: { standard: { marks: ["H", "I", "J"], series: [], sets: [], banSets: [], banCards: [] },
    expanded: { marks: [], series: ["bw", "xy", "sm", "swsh", "sv", "me"], sets: [], banSets: [], banCards: ["swsh9-147"] } } });
  const k = (name) => L.deckKey(ldb, ldb.cards.find((c) => c.name === name));
  const deck = { id: 1, name: "Test", format: "standard", cards: { [k("Combee")]: 4, [k("Pikachu ex")]: 4, [k("Basic Fire Energy")]: 50, [k("Professor's Research")]: 2 } };
  assert.equal(L.deckCounts(deck, ldb).total, 60);
  // Professor's Research is marks D and G only: not in Standard; Expanded bans the Brilliant Stars printing, so the card is banned
  assert.deepEqual(L.deckIssues(deck, ldb), ["Professor's Research isn't legal in Standard."]);
  assert.deepEqual(L.deckIssues({ ...deck, format: "expanded" }, ldb), ["Professor's Research is banned in Expanded."]);
  assert.equal(L.legalIn(ldb, ldb.cards.find((c) => c.name === "Rare Candy"), "standard"), false); // its fixture printings are all old
  const five = { ...deck, cards: { [k("Combee")]: 5, [k("Basic Fire Energy")]: 55 } };
  assert.ok(L.deckIssues(five, ldb).some((i) => /Combee: 5 copies/.test(i)));
  assert.ok(L.deckIssues({ ...deck, cards: { [k("Basic Fire Energy")]: 60 } }, ldb).some((i) => /Basic Pokémon/.test(i)));
  assert.equal(L.ruleName({ name: "Professor's Research (Professor Oak)" }), "professor's research");
  // the deck as Pokémon TCG Live writes it, and back
  const txt = L.deckText(deck, ldb);
  assert.match(txt, /^Pokémon: 8\n4 Combee DLR 6\n4 Pikachu ex SVP 106\n\nTrainer: 2\n2 Professor's Research BLK 85\n\nEnergy: 50\n50 Basic Fire Energy MEE 10/);
  assert.match(txt, /Total Cards: 60$/);
  assert.deepEqual(L.importPokemonDeck(txt, ldb, parseCsv).cards, deck.cards);
  // Live's energy symbols in names
  assert.deepEqual(L.importPokemonDeck("8 Basic {R} Energy MEE 10", ldb, parseCsv).cards, { "mee-010~h.30th-anniver": 8 });
  assert.throws(() => L.importPokemonDeck("4 Nothing Real", ldb, parseCsv), /No cards/);
  // missing cards: any version of the same card counts as owned
  const own = new Map([[ldb.cardOf(k("Combee")).i, 3]]);
  assert.equal(L.deckNeeds(deck, ldb, own).find((y) => y.c.name === "Combee").missing, 1);
});

test("the scanner adds a plain copy, and Foil switches to the shiny one", () => {
  assert.equal(scanPick(["a-1~r", "a-1~n", "a-1~n.1"], false), "a-1~n");
  assert.equal(scanPick(["a-1~n", "a-1~r"], true), "a-1~r");
  assert.equal(scanPick(["a-1~h.1.sl", "a-1~h.u", "a-1~h.c99"], false), "a-1~h.u");
  assert.equal(scanPick(["a-1~h", "a-1~r"], false), "a-1~h");
  assert.equal(scanPick(["a-1~h", "a-1~r"], true), "a-1~r");
  assert.equal(scanPick(["a-1~h"], true), "a-1~h");
});
