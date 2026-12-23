// Magic side. Run with: node --test tests/*.test.mjs  (needs mtg/ from tools/build_mtg.py)
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { parseCsv } from "../js/logic.js";
import { MtgDb, parseSlot, slotId, colorGroup, sortSlots, layoutSlots, addToBinder, cardMatches, ownedByCard, isCommander, encodeMtg, decodeMtg, GROUPS, IMG, importMtgCollection, commanderIssues, canPair, wantsPartner, copiesAllowed, importMtgDeck, deckText, deckSize } from "../js/mtg-logic.js";

const dir = new URL("../mtg/", import.meta.url);
const have = existsSync(new URL("cards.json", dir));
const read = (f) => JSON.parse(readFileSync(new URL(f, dir)));
const fetcher = async (p) => read(p.replace(/^mtg\//, ""));

test("slot ids keep finish apart", () => {
  assert.deepEqual(parseSlot("ecc:12:f"), { key: "ecc:12", set: "ecc", num: "12", finish: "f" });
  assert.deepEqual(parseSlot("ecc:12"), { key: "ecc:12", set: "ecc", num: "12", finish: "n" });
  assert.equal(slotId("ecc:12", "e"), "ecc:12:e");
  assert.equal(IMG("fc817e07-c1f3"), "https://cards.scryfall.io/normal/front/f/c/fc817e07-c1f3.jpg");
  assert.equal(IMG(undefined), "", "a card whose set is still loading has no picture yet");
});

test("card data, colour groups, commanders", { skip: !have }, async () => {
  const db = new MtgDb(read("cards.json"), read("sets.json"));
  assert.ok(db.cards.length > 25000);
  const by = (n) => db.cards.find((c) => c.name === n);
  assert.equal(colorGroup(by("Sol Ring")), "C");
  assert.equal(colorGroup(by("Lightning Bolt")), "R");
  assert.equal(colorGroup(by("Counterspell")), "U");
  assert.equal(colorGroup(by("Lightning Helix")), "WR");
  assert.equal(colorGroup(by("Command Tower")), "L");
  assert.equal(colorGroup(by("Atraxa, Praetors' Voice")), "M");
  assert.ok(isCommander(by("Atraxa, Praetors' Voice")));
  assert.ok(!isCommander(by("Sol Ring")));
  assert.equal(db.legality(by("Sol Ring"), "commander"), "Legal");
  assert.equal(db.legality(by("Sol Ring"), "vintage"), "Restricted");
  const key = by("Sol Ring").def;
  await db.load(parseSlot(key).set, fetcher);
  const p = db.printing(key);
  assert.equal(p.card.name, "Sol Ring");
  assert.ok(p.img && p.finishes.length);
});

test("binder sorting: colour pages, mana value, same card together", { skip: !have }, async () => {
  const db = new MtgDb(read("cards.json"), read("sets.json"));
  const by = (n) => db.cards.find((c) => c.name === n);
  const ids = [by("Command Tower").def, by("Sol Ring").def, by("Lightning Bolt").def, slotId(by("Lightning Bolt").def, "f"), by("Serra Angel").def, by("Swords to Plowshares").def, by("Shock").def];
  for (const s of db.missingSets(ids)) await db.load(s, fetcher);
  let u = { binders: [{ id: 1, name: "b", trade: false, sort: "COLOR", slots: [] }], decks: [] };
  for (const id of ids) u = addToBinder(u, 1, id, 1, db);
  const order = [...u.binders[0].slots].sort((a, b) => a.pos - b.pos).map((s) => db.cardOf(s.id).name + (parseSlot(s.id).finish === "f" ? " (foil)" : ""));
  assert.deepEqual(order, ["Swords to Plowshares", "Serra Angel", "Lightning Bolt (foil)", "Lightning Bolt", "Shock", "Sol Ring", "Command Tower"]);
  const cells = layoutSlots(u.binders[0].slots, "COLOR", db);
  assert.equal(cells.indexOf(u.binders[0].slots.find((s) => db.cardOf(s.id).name === "Lightning Bolt")) % 9, 0, "red starts a new page");
  assert.equal(cells.length, 9 * 3 + 1, "white, red, colourless pages, then the land on page 4");
  const own = ownedByCard(u, db);
  assert.equal(own.get(by("Lightning Bolt").i), 2);
  const f = (x) => db.byName.filter((c) => cardMatches(c, { q: "", colors: new Set(), type: "", format: "", owned: false, ...x }, own));
  assert.equal(f({ owned: true }).length, 6);
  assert.ok(f({ format: "commander-cmd", colors: new Set(["W", "U", "B", "G"]) }).some((c) => c.name.startsWith("Atraxa")));
  assert.ok(f({ q: "sol ring" }).length >= 1);
  assert.equal(GROUPS.length, 18);
});

test("saved data round trip", () => {
  const u = { binders: [{ id: 5, name: "Mine", trade: true, sort: "SET", slots: [{ id: "lea:161:f", qty: 2, pos: 0 }] }], decks: [] };
  assert.deepEqual(decodeMtg(encodeMtg(u)), u);
  assert.throws(() => decodeMtg('{"binders":[],"decks":[]}'));
});

test("collection import: text, CSV, JSON", { skip: !have }, () => {
  const db = new MtgDb(read("cards.json"), read("sets.json"));
  const sol = db.cards.find((c) => c.name === "Sol Ring");
  const t = importMtgCollection("Commander\n1 Sol Ring (C21) 263 *F*\n2x Lightning Bolt\n1 Delver of Secrets\n3 Sol Ring\n1 Nonexistent Card\n// note", db, parseCsv);
  assert.equal(t.add["c21:263:f"], 1);
  assert.equal(t.add[sol.def], 3);
  assert.ok(Object.keys(t.add).some((k) => db.cardOf(k).name.startsWith("Delver of Secrets")));
  assert.deepEqual(t.unmatched, [{ label: "Nonexistent Card", count: 1 }]);
  assert.equal(t.cards, 8);
  const c = importMtgCollection("Name,Set code,Collector number,Foil,Quantity\nSol Ring,c21,263,foil,2\n\"Atraxa, Praetors' Voice\",,,normal,1\n", db, parseCsv);
  assert.equal(c.add["c21:263:f"], 2);
  assert.ok(Object.keys(c.add).some((k) => db.cardOf(k).name === "Atraxa, Praetors' Voice"));
  const j = importMtgCollection(JSON.stringify([{ name: "Sol Ring", set: "c21", collector_number: "263", quantity: 1, finish: "etched" }]), db, parseCsv);
  assert.deepEqual(j.add, { "c21:263:e": 1 });
});

test("Commander rules", { skip: !have }, () => {
  const db = new MtgDb(read("cards.json"), read("sets.json"));
  const by = (n) => db.cards.find((c) => c.name === n);
  const k = (n) => by(n).def;
  assert.equal(copiesAllowed(by("Forest")), Infinity);
  assert.equal(copiesAllowed(by("Relentless Rats")), Infinity);
  assert.equal(copiesAllowed(by("Seven Dwarves")), 7);
  assert.equal(copiesAllowed(by("Sol Ring")), 1);
  assert.ok(canPair(by("Thrasios, Triton Hero"), by("Tymna the Weaver")), "plain partners");
  assert.ok(canPair(by("Pir, Imaginative Rascal"), by("Toothy, Imaginary Friend")), "partner with");
  assert.ok(!canPair(by("Pir, Imaginative Rascal"), by("Tymna the Weaver")));
  assert.ok(canPair(by("Wilson, Refined Grizzly"), by("Raised by Giants")), "background");
  assert.ok(!canPair(by("Atraxa, Praetors' Voice"), by("Tymna the Weaver")));
  assert.ok(wantsPartner(by("Tymna the Weaver")) && !wantsPartner(by("Atraxa, Praetors' Voice")));
  const deck = { commanders: [k("Atraxa, Praetors' Voice")], cards: { [k("Sol Ring")]: 2, [k("Lightning Bolt")]: 1, [k("Forest")]: 30, [k("Relentless Rats")]: 5, [k("Black Lotus")]: 1 } };
  const issues = commanderIssues(deck, db).join(" | ");
  assert.match(issues, /Sol Ring: 2 copies/);
  assert.match(issues, /Lightning Bolt is outside/);
  assert.match(issues, /Black Lotus is banned/);
  assert.match(issues, /needs exactly 100/);
  assert.doesNotMatch(issues, /Forest|Relentless/);
  assert.equal(deckSize(deck), 40);
  const ok = { commanders: [k("Thrasios, Triton Hero"), k("Tymna the Weaver")], cards: { [k("Sol Ring")]: 1, [k("Plains")]: 97 } };
  assert.deepEqual(commanderIssues(ok, db), []);
});

test("deck list import and export", { skip: !have }, () => {
  const db = new MtgDb(read("cards.json"), read("sets.json"));
  const moxfield = "Commander\n1 Atraxa, Praetors' Voice (C16) 28\n\nDeck\n1 Sol Ring (C21) 263 *F*\n10 Forest\n1 Made Up\n\nSideboard\n1 Lightning Bolt";
  const r = importMtgDeck(moxfield, db, parseCsv);
  assert.deepEqual(r.commanders, ["c16:28"]);
  assert.equal(r.cards["c21:263:f"], 1, "*F* stays foil in the deck");
  assert.equal(Object.values(r.cards).reduce((a, n) => a + n, 0), 11);
  assert.deepEqual(r.unmatched, [{ label: "Made Up", count: 1 }]);
  const arch = importMtgDeck("1x Tymna the Weaver (cm2) 6 [Commander{top}]\n1x Sol Ring (c21) 263 [Ramp]", db, parseCsv);
  assert.equal(db.cardOf(arch.commanders[0]).name, "Tymna the Weaver");
  assert.equal(Object.keys(arch.cards).length, 1);
  const back = importMtgDeck(deckText({ commanders: r.commanders, cards: r.cards }, db), db, parseCsv);
  assert.deepEqual(back.commanders, r.commanders); assert.deepEqual(back.cards, r.cards);
  const mtgo = importMtgDeck("1 Sol Ring\n98 Plains\n\nSideboard\n1 Tymna the Weaver", db, parseCsv);
  assert.equal(db.cardOf(mtgo.commanders[0]).name, "Tymna the Weaver", "MTGO: commander in the sideboard");
  const lastBlock = importMtgDeck("1 Sol Ring\n97 Plains\n\n1 Thrasios, Triton Hero\n1 Tymna the Weaver", db, parseCsv);
  assert.equal(lastBlock.commanders.length, 2, "two partners in a last block");
  const firstLine = importMtgDeck("1 Atraxa, Praetors' Voice\n1 Sol Ring\n98 Forest", db, parseCsv);
  assert.equal(db.cardOf(firstLine.commanders[0]).name, "Atraxa, Praetors' Voice", "100-card list, commander first");
  const noCmd = importMtgDeck("1 Sol Ring\n10 Forest", db, parseCsv);
  assert.deepEqual(noCmd.commanders, [], "nothing guessed in a short list");
  assert.match(deckText({ commanders: r.commanders, cards: r.cards }, db), /Sol Ring \(C21\) 263 \*F\*/, "export keeps *F*");
  const mox = importMtgDeck("// COMMANDER\n1 Alania, Divergent Storm (BLB) 327 *F*\n\n1 Abrade (LCI) 131 *F*\n1 Arcane Signet (NCC) 360\n\n// MAYBEBOARD\n1 Sol Ring", db, parseCsv);
  assert.equal(db.cardOf(mox.commanders[0]).name, "Alania, Divergent Storm", "Moxfield // COMMANDER heading");
  assert.equal(Object.values(mox.cards).reduce((a, n) => a + n, 0), 2, "maybeboard left out");
  const wrongNumber = importMtgDeck("Commander\n1 Tymna the Weaver (CM2) 6\n\nDeck\n1 Sol Ring", db, parseCsv);
  assert.equal(db.cardOf(wrongNumber.commanders[0]).name, "Tymna the Weaver", "the name wins over a wrong number");
});

test("60-card formats: size, sideboard, four copies, legality, saving", async () => {
  const L = await import("../js/mtg-logic.js");
  const card = (i, name, type, text, legal) => ({ i, name, type, text, ci: "", legal });
  const cards = [card(0, "Bolt", "Instant", "", "b"), card(1, "Mountain", "Basic Land — Mountain", "", "l"), card(2, "Rats", "Creature — Rat", "A deck can have any number of cards named Rats.", "l"), card(3, "Odd", "Creature", "", "n")];
  const db = { cards, cardOf: (k) => cards[Number(k)], legality: (c) => ({ l: "Legal", b: "Banned", n: "Not legal" })[c.legal] };
  assert.equal(L.copies60(cards[0]), 4);
  assert.equal(L.copies60(cards[1]), Infinity);
  assert.equal(L.copies60(cards[2]), Infinity);
  const d = { id: 1, name: "M", format: "modern", commanders: [], cards: { 0: 3, 1: 20, 3: 1 }, side: { 0: 2, 2: 14 } };
  const issues = L.deckIssuesMtg(d, db);
  assert.ok(issues.some((i) => /24 cards; Modern needs at least 60/.test(i)));
  assert.ok(issues.some((i) => /sideboard has 16 cards/.test(i)));
  assert.ok(issues.some((i) => /Bolt: 5 copies \(up to 4/.test(i)));
  assert.ok(issues.some((i) => /Bolt is banned in Modern/.test(i)));
  assert.ok(issues.some((i) => /Odd isn't legal in Modern/.test(i)));
  assert.ok(!issues.some((i) => /Mountain|Rats:/.test(i)));
  const u = { binders: [], decks: [{ id: 1, name: "M", format: "pauper", commanders: [], cards: { "lea:161:n": 4 }, side: { "lea:162:n": 2 } }] };
  assert.deepEqual(L.decodeMtg(L.encodeMtg(u)), u);
  assert.match(L.deckText({ ...u.decks[0], cards: {}, side: {} }, { cardOf: () => null }), /^Deck/);
});
