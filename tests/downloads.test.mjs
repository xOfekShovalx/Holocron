// The Collector's own .txt, .csv and .json downloads import back, in every game. Run with: node --test tests/*.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as L from "../js/logic.js";
import * as M from "../js/mtg-logic.js";
import * as F from "../js/fab-logic.js";
import * as S from "../js/sorcery-logic.js";

const same = (a, b) => assert.deepEqual(Object.entries(a || {}).sort(), Object.entries(b || {}).sort());
const file = (f, rows, meta = {}) => L.listFile(f, "x", meta, rows)[1];
const exact = (add, slots) => slots.every((s) => add[s.id] === s.qty);

test("Star Wars: collection csv and json keep printings, every file makes the same deck", () => {
  const R = (f) => JSON.parse(readFileSync(new URL(`../data/${f}`, import.meta.url)));
  const db = new L.CardDb(R("cards.json"), R("cm_products.json"), R("cm_prices.json"));
  const row = (id, qty, section) => { const c = db.byId.get(id); return c && { qty, name: c.fullName, set: c.set, number: c.number, finish: c.variant, price: db.eur(c), section }; };
  const slots = db.cards.filter((c, i) => i % 97 === 0).slice(0, 30).map((c, i) => ({ id: c.id, qty: (i % 3) + 1 }));
  const rows = L.binderRows([{ name: "B", slots }], row);
  for (const f of ["csv", "json"]) assert.ok(exact(L.importSwuCollection(file(f, rows), db).add, slots), f);
  assert.equal(L.importSwuCollection(file("txt", rows), db).cards, slots.reduce((a, s) => a + s.qty, 0));
  const leaders = db.cards.filter((c) => c.type === "Leader" && c.variant === "Normal"), base = db.cards.find((c) => c.type === "Base" && c.variant === "Normal");
  const units = db.cards.filter((c) => !c.landscape && c.variant === "Normal").slice(0, 12);
  const d = { leader: leaders[0].id, leader2: leaders[3].id, base: base.id, cards: Object.fromEntries(units.slice(0, 10).map((c) => [c.id, 3])), side: Object.fromEntries(units.slice(10).map((c) => [c.id, 1])) };
  const drows = L.deckRows([["Leader", { [d.leader]: 1, [d.leader2]: 1 }], ["Base", { [d.base]: 1 }], ["Deck", d.cards], ["Sideboard", d.side]], row);
  for (const f of ["csv", "json"]) {
    const x = L.deckImportAny(file(f, drows, { name: "T", format: "Twin Suns" }), 1, db).deck;
    assert.deepEqual([x.leader, x.leader2, x.base, x.format], [d.leader, d.leader2, d.base, "twinsuns"], f);
    same(x.cards, d.cards); same(x.side, d.side);
  }
  const t = L.deckImportAny(file("txt", drows), 1, db).deck; // names only: leaders and base found by type
  assert.deepEqual([t.leader, t.leader2, t.base], [d.leader, d.leader2, d.base]);
  assert.equal(L.deckImportAny(L.deckExport({ name: "Z", leader: d.leader, base: d.base, cards: d.cards, side: {} }), 2, db).deck.leader, d.leader);
});

test("Magic: printings, finishes, commander, format and sideboard come back", () => {
  const card = (name, type, keys, ci = "R") => [name, "{R}", 1, type, "", ci, ci, "lllllll", 0, keys, null, keys[0]];
  const db = new M.MtgDb({ formats: ["commander", "standard", "pioneer", "modern", "legacy", "vintage", "pauper"], cards: [
    card("Lightning Bolt", "Instant", ["m10:146", "2xm:141", "clb:187"]), card("Mountain", "Basic Land — Mountain", ["m10:242", "dmu:269"], ""),
    card("Krenko, Mob Boss", "Legendary Creature — Goblin Warrior", ["m13:139"]), card("Goblin Guide", "Creature — Goblin Scout", ["zen:126"]), card("Bonecrusher Giant // Stomp", "Creature — Giant // Instant — Adventure", ["eld:115"]),
  ] }, ["m10", "2xm", "clb", "dmu", "m13", "zen", "eld"].map((s) => [s, s]));
  const row = (id, qty, section) => { const c = db.cardOf(id), p = M.parseSlot(id); return c && { qty, name: c.name, set: p.set.toUpperCase(), number: p.num, finish: M.FINISH_NAMES[p.finish], price: null, section }; };
  const slots = [["m10:146", 4], ["2xm:141:f", 1], ["clb:187:e", 2], ["dmu:269", 9], ["eld:115", 1]].map(([id, qty]) => ({ id, qty }));
  const rows = L.binderRows([{ name: "B", slots }], row);
  for (const f of ["csv", "json"]) assert.ok(exact(M.importMtgCollection(file(f, rows), db, L.parseCsv).add, slots), f);
  const cmd = [["Commander", { "m13:139:f": 1 }], ["Deck", { "m10:146": 1, "dmu:269": 20 }]];
  const r = M.importMtgDeck(file("json", L.deckRows(cmd, row), { name: "Krenko", format: "Commander" }), db, L.parseCsv);
  assert.deepEqual([r.commanders, r.format, r.name], [["m13:139:f"], "commander", "Krenko"]); same(r.cards, cmd[1][1]);
  const six = [["Deck", { "m10:146": 4, "zen:126": 4, "dmu:269": 20 }], ["Sideboard", { "eld:115": 2 }]];
  for (const f of ["csv", "json"]) {
    const x = M.importMtgDeck(file(f, L.deckRows(six, row), { name: "Burn", format: "Modern" }), db, L.parseCsv);
    same(x.cards, six[0][1]); same(x.side, six[1][1]); assert.deepEqual(x.commanders, []);
    if (f === "json") assert.equal(x.format, "modern");
  }
});

test("Flesh and Blood: printings with pitch, foiling and edition; hero, format and sideboard", () => {
  const card = (name, pitch, type, keys) => [name, pitch, 0, 0, 0, 0, 0, type, "", "Warrior", "", 0, keys.map((k) => [k, "C", k + ".webp", null, "", null]), "llll", ""];
  const db = new F.FabDb({ sets: [["WTR", "Welcome to Rathe", "2019"], ["MST", "Part the Mistveil", "2024"]], cards: [
    card("Dorinthea Ironsong", 0, "Hero - Warrior", ["WTR113.FS"]), card("Snatch", 1, "Action", ["WTR167.FS", "WTR167.FR", "WTR167.US"]), card("Snatch", 3, "Action", ["WTR169.US"]),
    card("Dawnblade", 0, "Weapon - Sword", ["WTR115.FS", "WTR115.UR"]), card("Aether Dart", 1, "Action", ["MST095.NS", "MST095.NC", "MST095.NCFA"]),
  ] });
  const P = { 1: "Red", 2: "Yellow", 3: "Blue" };
  const row = (id, qty, section) => { const c = db.cardOf(id), p = F.parseKey(id); return c && { qty, name: c.name + (c.pitch ? ` (${P[c.pitch]})` : ""), set: p.set, number: p.id, finish: [F.EDITIONS[p.edition], F.FOILS[p.foil]].filter(Boolean).join(" "), price: null, section }; };
  const slots = db.cards.flatMap((c) => c.prints).map((p, i) => ({ id: p.key, qty: (i % 3) + 1 }));
  const rows = L.binderRows([{ name: "B", slots }], row);
  for (const f of ["csv", "json"]) assert.ok(exact(F.importFabCollection(file(f, rows), db, L.parseCsv).add, slots), f);
  assert.equal(F.importFabCollection(file("txt", rows), db, L.parseCsv).unmatched.length, 0);
  const d = [["Hero", { "WTR113.FS": 1 }], ["Deck", { "WTR167.FR": 3, "WTR115.UR": 1 }], ["Sideboard", { "MST095.NC": 2 }]];
  for (const f of ["csv", "json"]) {
    const x = F.importFabDeck(file(f, L.deckRows(d, row), { name: "Dori", format: "Living Legend" }), db);
    assert.equal(x.hero, "WTR113.FS"); same(x.cards, d[1][1]); same(x.side, d[2][1]);
    assert.equal(x.format, f === "json" ? "ll" : "cc");
  }
  assert.equal(F.importFabDeck(file("txt", L.deckRows(d, row)), db).hero, "WTR113.FS");
});

test("Sorcery: printings, avatar and format", () => {
  const db = new S.SorceryDb(JSON.parse(readFileSync(new URL("./fixtures/sorcery-cards.json", import.meta.url))), { createdAt: "x", p: {} });
  const row = (id, qty, section) => { const p = db.printing(id); return p && { qty, name: p.card.name, set: db.set.get(p.set)?.name || p.set, number: "", finish: S.FINISH[p.finish], price: null, section }; };
  const slots = db.cards.flatMap((c) => c.prints).map((p, i) => ({ id: p.key, qty: (i % 3) + 1 }));
  const rows = L.binderRows([{ name: "B", slots }], row);
  for (const f of ["csv", "json"]) assert.ok(exact(S.importSorceryCollection(file(f, rows), db, L.parseCsv).add, slots), f);
  const av = db.cards.find((c) => c.avatar), rest = db.cards.filter((c) => !c.avatar).slice(0, 8);
  const cards = Object.fromEntries(rest.map((c) => [c.def, 2]));
  const d = [["Avatar", { [av.def]: 1 }], ["Spellbook", Object.fromEntries(rest.filter((c) => !c.site).map((c) => [c.def, 2]))], ["Atlas", Object.fromEntries(rest.filter((c) => c.site).map((c) => [c.def, 2]))]];
  for (const f of ["txt", "csv", "json"]) {
    const x = S.importSorceryDeck(file(f, L.deckRows(d, row), { name: "D", format: "Limited (Sealed or Draft)" }), db);
    assert.equal(x.avatar, av.def, f); same(x.cards, cards);
    if (f === "json") assert.equal(x.format, "limited");
  }
});

test("TCGplayer list: set codes only where TCGplayer has them", async () => {
  const L = await import("../js/logic.js");
  const rows = [
    { qty: 2, name: "Darth Vader, Commanding the First Legion", tcgName: "Darth Vader - Commanding the First Legion", set: "SOR" },
    { qty: 1, name: "Darth Vader, Commanding the First Legion", tcgName: "Darth Vader - Commanding the First Legion", set: "SOR" },
    { qty: 1, name: "Some Promo", set: "J24" },
  ];
  assert.equal(L.tcgTxt("Star Wars: Unlimited", rows), "3 Darth Vader - Commanding the First Legion [SOR]\n1 Some Promo\n");
  assert.equal(L.tcgTxt("Magic: The Gathering", [{ qty: 4, name: "Lightning Bolt", set: "M10" }, { qty: 1, name: "Opt", set: "PMEI" }, { qty: 1, name: "Brainstorm", set: "PLST" }]), "4 Lightning Bolt [M10]\n1 Opt\n1 Brainstorm [LIST]\n");
  assert.equal(L.tcgTxt("Sorcery: Contested Realm", [{ qty: 1, name: "Apprentice Wizard", set: "Beta" }]), "1 Apprentice Wizard [B]\n");
  assert.equal(L.tcgTxt("Flesh and Blood", [{ qty: 3, name: "Snatch (Red)", set: "WTR" }]), "3 Snatch (Red) [WTR]\n");
  const [n, t] = L.listFile("tcg", "My deck", { game: "Flesh and Blood" }, [{ qty: 1, name: "Snatch (Red)", set: "WTR" }]);
  assert.equal(n, "My deck TCGplayer.txt"); assert.equal(t, "1 Snatch (Red) [WTR]\n");
});

test("Sorcery precons count as the Precon format (36 spells, 16 sites)", async () => {
  const S2 = await import("../js/sorcery-logic.js");
  assert.equal(S2.FORMATS.precon.spell, 36); assert.equal(S2.FORMATS.precon.atlas, 16);
  assert.equal(S2.formatOf({ name: "Waveshaper (Beta Water precon)" }), "precon");
  assert.equal(S2.formatOf({ name: "Waveshaper (Beta Water precon)", format: "constructed" }), "constructed");
  assert.equal(S2.formatOf({ name: "My deck" }), "constructed");
  assert.equal(S2.formatOf({ name: "My deck", format: "precon" }), "precon");
});

test("Sorcery precons saved before the Precon format switch over once", async () => {
  const S2 = await import("../js/sorcery-logic.js");
  const old = JSON.stringify({ format: "collector-sorcery", version: 1, binders: [], decks: [{ id: 1, name: "Waveshaper (Beta Water precon)", format: "constructed", avatar: null, cards: {} }, { id: 2, name: "Mine", format: "constructed", avatar: null, cards: {} }] });
  const u = S2.decodeSorcery(old);
  assert.equal(u.decks[0].format, "precon"); assert.equal(u.decks[1].format, "constructed");
  const again = S2.decodeSorcery(S2.encodeSorcery({ binders: [], decks: [{ ...u.decks[0], format: "constructed" }] }));
  assert.equal(again.decks[0].format, "constructed", "a later choice of Constructed is kept");
});
