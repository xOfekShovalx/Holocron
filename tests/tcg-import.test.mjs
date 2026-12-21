// TCGplayer lists ("4 Name [SET]") read back into every game, deck and collection. Run with: node --test tests/*.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as L from "../js/logic.js";
import * as M from "../js/mtg-logic.js";
import * as F from "../js/fab-logic.js";
import * as S from "../js/sorcery-logic.js";

const tcg = (game, rows) => L.listFile("tcg", "x", { game }, rows)[1];

test("Star Wars: TCGplayer list reads back", () => {
  const R = (f) => JSON.parse(readFileSync(new URL(`../data/${f}`, import.meta.url)));
  const db = new L.CardDb(R("cards.json"), R("cm_products.json"), R("cm_prices.json"));
  const row = (id, qty, section) => { const c = db.byId.get(id); return c && { qty, name: c.fullName, tcgName: c.subtitle ? `${c.name} - ${c.subtitle}` : c.name, set: c.set, number: c.number, section }; };
  const leader = db.cards.find((c) => c.type === "Leader" && c.variant === "Normal" && c.subtitle), base = db.cards.find((c) => c.type === "Base" && c.variant === "Normal");
  const units = db.cards.filter((c) => !c.landscape && c.variant === "Normal").slice(0, 10);
  const drows = L.deckRows([["Leader", { [leader.id]: 1 }], ["Base", { [base.id]: 1 }], ["Deck", Object.fromEntries(units.map((c) => [c.id, 3]))]], row);
  const text = tcg("Star Wars: Unlimited", drows);
  assert.match(text, /\[SOR\]|\[SHD\]|\[TWI\]/);
  const d = L.deckImportAny(text, 1, db);
  assert.deepEqual(d.unmatched, []); assert.equal(d.deck.leader, leader.id); assert.equal(d.deck.base, base.id);
  assert.equal(L.importSwuCollection(text, db).unmatched.length, 0);
});

test("Magic: TCGplayer list reads back", () => {
  const card = (name, type, keys, ci = "R") => [name, "{R}", 1, type, "", ci, ci, "lllllll", 0, keys, null, keys[0]];
  const db = new M.MtgDb({ formats: ["commander", "standard", "pioneer", "modern", "legacy", "vintage", "pauper"], cards: [
    card("Lightning Bolt", "Instant", ["m10:146", "2xm:141"]), card("Krenko, Mob Boss", "Legendary Creature — Goblin Warrior", ["m13:139"]), card("Mountain", "Basic Land — Mountain", ["m10:242"], ""),
  ] }, ["m10", "2xm", "m13"].map((s) => [s, s]));
  const row = (id, qty, section) => { const c = db.cardOf(id), p = M.parseSlot(id); return c && { qty, name: c.name, set: p.set.toUpperCase(), number: p.num, section }; };
  const text = tcg("Magic: The Gathering", L.deckRows([["Deck", { "m10:146": 4, "2xm:141": 2, "m10:242": 20 }]], row));
  assert.match(text, /4 Lightning Bolt \[M10\]/);
  const r = M.importMtgDeck(text, db, L.parseCsv);
  assert.equal(r.unmatched.length, 0); assert.equal(r.cards["m10:146"], 4); assert.equal(r.cards["2xm:141"], 2);
  const c = M.importMtgCollection(text, db, L.parseCsv);
  assert.equal(c.unmatched.length, 0); assert.equal(c.add["m10:146"], 4);
});

test("Flesh and Blood: TCGplayer list reads back", () => {
  const card = (name, pitch, type, keys) => [name, pitch, 0, 0, 0, 0, 0, type, "", "Warrior", "", 0, keys.map((k) => [k, "C", k + ".webp", null, "", null]), "llll", ""];
  const db = new F.FabDb({ sets: [["WTR", "Welcome to Rathe", "2019"]], cards: [
    card("Dorinthea Ironsong", 0, "Hero - Warrior", ["WTR113.FS"]), card("Snatch", 1, "Action", ["WTR167.FS"]), card("Snatch", 3, "Action", ["WTR169.US"]),
  ] });
  const P = { 1: "Red", 2: "Yellow", 3: "Blue" };
  const row = (id, qty, section) => { const c = db.cardOf(id), p = F.parseKey(id); return c && { qty, name: c.name + (c.pitch ? ` (${P[c.pitch]})` : ""), set: p.set, number: p.id, section }; };
  const text = tcg("Flesh and Blood", L.deckRows([["Hero", { "WTR113.FS": 1 }], ["Deck", { "WTR167.FS": 3, "WTR169.US": 2 }]], row));
  assert.match(text, /3 Snatch \(Red\) \[WTR\]/);
  const x = F.importFabDeck(text, db);
  assert.equal(x.hero, "WTR113.FS"); assert.equal(x.unmatched.length, 0);
  assert.equal(F.importFabCollection(text, db, L.parseCsv).unmatched.length, 0);
});

test("Sorcery: TCGplayer list reads back", () => {
  const db = new S.SorceryDb(JSON.parse(readFileSync(new URL("./fixtures/sorcery-cards.json", import.meta.url))), { createdAt: "x", p: {} });
  const row = (id, qty, section) => { const p = db.printing(id); return p && { qty, name: p.card.name, set: db.set.get(p.set)?.name || p.set, section }; };
  const av = db.cards.find((c) => c.avatar), rest = db.cards.filter((c) => !c.avatar).slice(0, 8);
  const text = tcg("Sorcery: Contested Realm", L.deckRows([["Avatar", { [av.def]: 1 }], ["Deck", Object.fromEntries(rest.map((c) => [c.def, 2]))]], row));
  assert.match(text, /\[(A|B)\]/);
  const x = S.importSorceryDeck(text, db);
  assert.equal(x.avatar, av.def); assert.equal(x.unmatched.length, 0);
  assert.equal(S.importSorceryCollection(text, db, L.parseCsv).unmatched.length, 0);
});

test("Sorcery: TCGplayer dollars sit beside Cardmarket euros", () => {
  const json = JSON.parse(readFileSync(new URL("./fixtures/sorcery-cards.json", import.meta.url)));
  const key = json.cards[0][12][0][0];
  const db = new S.SorceryDb(json, { createdAt: "x", p: { [key]: 0.1 }, u: { [key]: 0.25 } });
  assert.deepEqual(db.price(key), [0.1, 0.25]);
  assert.deepEqual(new S.SorceryDb(json, { createdAt: "x", p: { [key]: 0.1 } }).price(key), [0.1, null]);
});
