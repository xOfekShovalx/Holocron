// Run with: node --test tests/
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import {
  CardDb, makeCard, realCost, deckIssues, sortSlots, layoutSlots, aspectGroup, aspectLabel, shownCards, toAdd, merged,
  missingFor, deckNeeds, importSwuCsv, importSwuCollection, parseCsv, encodeUser, decodeUser, deckExport, deckImport, variantRank,
} from "../js/logic.js";
import { writeBackup, openBackup, readBackup, checkBackup, WrongPassword } from "../js/store.js";

const read = (f) => JSON.parse(readFileSync(new URL(`../data/${f}`, import.meta.url)));
const db = new CardDb(read("cards.json"), read("cm_products.json"), read("cm_prices.json"));

test("card data loads and prices match", () => {
  assert.ok(db.cards.length > 5000);
  const priced = db.cards.filter((c) => c.variant === "Normal" && db.eur(c) != null).length;
  const normals = db.cards.filter((c) => c.variant === "Normal").length;
  assert.ok(priced / normals > 0.85, `only ${priced}/${normals} normals priced`);
});

test("aspect penalty counts duplicate icons (Vigilant Defense costs 6 in Ahsoka)", () => {
  const leader = db.byId.get("LOF_003"), base = db.byId.get("LOF_024");
  assert.deepEqual(base.aspects, ["Command"]);
  const vd = db.cards.find((c) => c.name === "Vigilant Defense" && c.variant === "Normal");
  assert.deepEqual(vd.aspects, ["Vigilance", "Vigilance"]);
  assert.equal(realCost(vd, leader, base), 6);
});

test("starter decks are complete and legal", () => {
  for (const o of read("decks.json")) {
    const d = deckImport(JSON.stringify({ metadata: { name: o.name }, leader: { id: o.leader }, secondleader: { id: o.secondleader }, base: { id: o.base }, deck: o.deck, sideboard: o.sideboard }), 1);
    for (const id of [d.leader, ...(o.secondleader ? [d.leader2] : []), d.base, ...Object.keys(d.cards), ...Object.keys(d.side)]) assert.ok(db.byId.has(id), `${o.name}: unknown ${id}`);
    assert.deepEqual(deckIssues(d, db.byId), [], o.name);
  }
});

const C = (s, n, nm, extra = {}) => makeCard({ s, n, nm, t: "Unit", a: [], c: 2, ...extra });
const tiny = (cards) => ({ byId: new Map(cards.map((c) => [c.id, c])), setOrder: ["SOR", "LOF"], printings: (c) => cards.filter((x) => x.identity === c.identity).sort((a, b) => ["SOR", "LOF"].indexOf(a.set) - ["SOR", "LOF"].indexOf(b.set)) });

test("aspect sort: exact groups, leaders/bases first, new page per group, versions together", () => {
  const blue = C("SOR", "10", "Guardian", { a: ["Vigilance"] });
  const blueHf = C("LOF", "798", "Guardian", { a: ["Vigilance"], v: "Hyperspace Foil" });
  const bb = C("SOR", "11", "Death Trooper", { a: ["Vigilance", "Villainy"] });
  const bw = C("SOR", "12", "Obi-Wan", { a: ["Vigilance", "Heroism"] });
  const base = C("SOR", "20", "Remnant", { t: "Base", a: ["Vigilance"] });
  const lead = C("SOR", "5", "Iden", { t: "Leader", a: ["Vigilance", "Villainy"] });
  const neutral = C("SOR", "40", "Thing");
  const all = [neutral, bb, blueHf, blue, bw, base, lead];
  const d = tiny(all);
  const sorted = sortSlots(all.map((c, i) => ({ id: c.id, qty: 1, pos: i })), "ASPECT", d);
  assert.deepEqual(sorted.map((s) => s.id), [base.id, blueHf.id, blue.id, bw.id, lead.id, bb.id, neutral.id]);
  const cells = layoutSlots(sorted, "ASPECT", d);
  const starts = cells.map((s, i) => (s && (i === 0 || !cells[i - 1]) ? i : -1)).filter((i) => i >= 0);
  assert.deepEqual(starts, [0, 9, 18, 27]);
  assert.equal(aspectLabel(bb), "Blue + Black");
  assert.ok(aspectGroup(blue) < aspectGroup(bw) && aspectGroup(bw) < aspectGroup(bb));
  assert.ok(variantRank("Hyperspace Foil") < variantRank("Normal"));
});

test("deck shows owned versions; add-missing prefers the deck's bling", () => {
  const n = C("LOF", "233", "Scimitar"), f = C("LOF", "735", "Scimitar", { v: "Foil" });
  const d = tiny([n, f]);
  assert.deepEqual([...shownCards({ [n.id]: 2 }, { [f.id]: 1 }, d)], [[f.id, { count: 1, missing: 0 }], [n.id, { count: 1, missing: 1 }]]);
  assert.deepEqual(toAdd({ [n.id]: 1, [f.id]: 2 }, { [n.id]: 1 }, d.byId), { [f.id]: 2 });
  assert.deepEqual(merged({ a: 2 }, { a: 1 }), { a: 3 });
  assert.equal(missingFor([{ [n.id]: 3 }], { [f.id]: 1 }, d.byId)[0].missing, 2);
});

test("user data and deck JSON round-trip in the Android format", () => {
  const u = { binders: [{ id: 1, name: "Main", trade: false, sort: "ASPECT", slots: [{ id: "LOF_003", qty: 2, pos: 0 }] }],
    decks: [{ id: 2, name: "Ahsoka", leader: "LOF_003", base: "LOF_024", cards: { LOF_057: 3 }, side: {}, check: new Set(), starter: false }] };
  assert.deepEqual(decodeUser(encodeUser(u)), u);
  const v1 = JSON.stringify({ version: 1, binders: [], decks: [{ id: 1, name: "Old" }, { id: 2, name: "New" }] });
  assert.deepEqual(decodeUser(v1).decks.map((d) => d.name), ["New", "Old"]);
  const back = deckImport(deckExport(u.decks[0]), 2);
  assert.deepEqual({ ...back, name: "Ahsoka" }, u.decks[0]);
  const t = { ...u, decks: [{ ...u.decks[0], format: "twinsuns", leader2: "LOF_004" }] };
  assert.deepEqual(decodeUser(encodeUser(t)), t);
  assert.deepEqual(deckImport(deckExport(t.decks[0]), 2).leader2, "LOF_004");
});

const sample = { binders: [{ id: 7, name: "My binder", trade: false, sort: "SET", slots: [{ id: "LOF_003", qty: 4, pos: 0 }] }], decks: [] };

test("backup: plain and encrypted, wrong password and tampering detected", async () => {
  const plain = await writeBackup(sample, null);
  assert.deepEqual(await readBackup(openBackup(plain), null), sample);
  await assert.rejects(readBackup(openBackup(plain.replace("My binder", "My bindex")), null), /damaged/);
  const enc = await writeBackup(sample, "correct horse");
  assert.ok(!enc.includes("My binder"));
  assert.deepEqual(await readBackup(openBackup(enc), "correct horse"), sample);
  await assert.rejects(readBackup(openBackup(enc), "wrong pass"), WrongPassword);
  assert.throws(() => openBackup("hello"), /isn't a backup file from The Collector/);
  assert.deepEqual(checkBackup(sample, db.byId), { binders: 1, cards: 4, decks: 0, unknown: 0 });
  // for the Android cross-check: a file the Android app must be able to read
  writeFileSync("/tmp/holocron-web-backup.json", enc);
});

test("backup written by the Android app opens here", { skip: !existsSync("/tmp/holocron-android-backup.json") }, async () => {
  const u = await readBackup(openBackup(readFileSync("/tmp/holocron-android-backup.json", "utf8")), "correct horse");
  assert.equal(u.binders[0].name, "From Android");
  assert.equal(u.binders[0].slots[0].qty, 3);
});

test("missing cards and add-missing include the deck's leader and base", () => {
  const d = { leader: "LOF_003", base: "LOF_024", cards: { LOF_057: 2 }, side: {} };
  assert.deepEqual(deckNeeds(d), { LOF_057: 2, LOF_003: 1, LOF_024: 1 });
  assert.deepEqual(toAdd(deckNeeds(d), { LOF_057: 2 }, db.byId), { LOF_003: 1, LOF_024: 1 });
  assert.equal(missingFor([deckNeeds(d)], {}, db.byId).reduce((a, n) => a + n.missing, 0), 4);
});

test("inside an aspect group: leaders, bases, then by cost, versions together", () => {
  const lead = C("SOR", "5", "Lead", { t: "Leader", a: ["Vigilance"] }), base = C("SOR", "20", "Base", { t: "Base", a: ["Vigilance"] });
  const c3 = C("SOR", "10", "Three", { a: ["Vigilance"], c: 3 }), c1 = C("SOR", "30", "One", { a: ["Vigilance"], c: 1 });
  const c1hf = C("LOF", "900", "One", { a: ["Vigilance"], c: 1, v: "Hyperspace Foil" }), c2 = C("SOR", "40", "Two", { a: ["Vigilance"], c: 2 });
  const all = [c3, c2, c1, base, c1hf, lead];
  const s = sortSlots(all.map((c, i) => ({ id: c.id, qty: 1, pos: i })), "ASPECT", tiny(all)).map((x) => x.id);
  assert.deepEqual(s, [lead.id, base.id, c1hf.id, c1.id, c2.id, c3.id]);
});

test("HoloScan collection CSV: numbers, counts, foils of older sets, unknown cards", () => {
  const csv = readFileSync(new URL("./fixtures/holoscan_swu.csv", import.meta.url), "utf8");
  const r = importSwuCsv(csv, db.byId);
  assert.equal(r.lines, 7);
  assert.equal(r.cards, 10);
  assert.deepEqual(r.unmatched, [{ label: "XYZ 5", count: 2 }]);
  assert.equal(r.add.LOF_008, 3);
  assert.equal(r.add.TWI_381F, 1); // hyperspace foil of an older set
  assert.equal(r.add.SOR_248F, 1);
  assert.equal(r.add.G25_2, 1);    // gift box promo, unpadded number
  assert.deepEqual(parseCsv('a,"b,c",d\r\n1,"x ""y""",3'), [["a", "b,c", "d"], ["1", 'x "y"', "3"]]);
});

test("collection import: JSON and text lists", () => {
  const j = importSwuCollection(JSON.stringify({ metadata: { name: "x" }, leader: { id: "LOF_003", count: 1 }, base: { id: "LOF_024", count: 1 }, deck: [{ id: "LOF_008", count: 3 }], sideboard: [] }), db);
  assert.deepEqual(j.add, { LOF_003: 1, LOF_024: 1, LOF_008: 3 });
  const a = importSwuCollection(JSON.stringify([{ set: "SOR", number: 248, count: 1, foil: true }, { id: "NOPE_1", count: 2 }]), db);
  assert.deepEqual(a.add, { SOR_248F: 1 }); assert.deepEqual(a.unmatched, [{ label: "NOPE_1", count: 2 }]);
  const ahsoka = db.byId.get("LOF_003");
  const t = importSwuCollection(`Leader\n1 ${ahsoka.fullName}\n3x LOF 8\nLOF_008 x2\n2x ${db.byId.get("TWI_381").fullName} (TWI 381, Hyperspace) ~€1.20\n1 Not A Card`, db);
  assert.deepEqual(t.add, { LOF_003: 1, LOF_008: 5, TWI_381: 2 });
  assert.equal(t.lines, 5); assert.deepEqual(t.unmatched, [{ label: "Not A Card", count: 1 }]);
  assert.throws(() => importSwuCollection("{bad", db));
});

test("duplicate ids: the first card wins", () => {
  const raw = JSON.parse(readFileSync(new URL("../data/cards.json", import.meta.url)));
  const first = raw.cards[0];
  const db2 = new CardDb({ sets: raw.sets, cards: [first, { ...first, nm: "Impostor", img: "https://cdn.svc.asmodee.net/x.png" }] }, { products: [] }, { p: [] });
  assert.equal(db2.cards.length, 1); assert.equal(db2.byId.get(`${first.s}_${first.n}`).name, first.nm);
  const ids = raw.cards.map((c) => `${c.s}_${c.n}`); assert.equal(new Set(ids).size, ids.length, "no duplicate ids in the data");
});

test("Twin Suns: two different leaders, 80+ cards, 1 copy, no Heroism with Villainy", async () => {
  const L = await import("../js/logic.js");
  const byId = new Map([
    ["H1", { identity: "h1", fullName: "Hero One", aspects: ["Vigilance", "Heroism"] }],
    ["V1", { identity: "v1", fullName: "Villain One", aspects: ["Aggression", "Villainy"] }],
    ["B", { identity: "b", fullName: "Base", aspects: ["Command"] }],
    ["U", { identity: "u", fullName: "Unit", aspects: [] }],
  ]);
  const d = { id: 1, name: "T", format: "twinsuns", leader: "H1", leader2: "V1", base: "B", cards: { U: 2 }, side: {}, check: new Set() };
  const issues = L.deckIssues(d, byId);
  assert.ok(issues.includes("Leaders and base mix Heroism and Villainy"));
  assert.ok(issues.includes("Deck has 2 cards (needs at least 80)"));
  assert.ok(issues.includes("2 copies of Unit (max 1)"));
  assert.ok(L.deckIssues({ ...d, leader2: null }, byId).includes("No second leader"));
  assert.ok(L.deckIssues({ ...d, leader2: "H1" }, byId).includes("The two leaders must be different"));
  assert.ok(L.deckIssues({ ...d, side: { U: 1 } }, byId).some((i) => /no sideboard/.test(i)));
  assert.ok(!L.deckIssues({ ...d, format: undefined }, byId).some((i) => /80|second leader/.test(i))); // Premier
  byId.set("P", { identity: "p", fullName: "Palpatine", aspects: ["Cunning", "Heroism", "Villainy"] });
  assert.ok(!L.deckIssues({ ...d, leader2: "P" }, byId).some((i) => /Heroism/.test(i)));
  assert.equal(L.realCost({ cost: 2, aspects: ["Aggression"] }, L.leaderPool(byId.get("H1"), byId.get("V1")), byId.get("B")), 2);
});

test("CSV export: quoting and no formulas", async () => {
  const L = await import("../js/logic.js");
  const t = L.toCsv(["Name", "Count"], [['Say "hi", friend', 2], ["=HYPERLINK(1)", 1], ["-5", -5], ["@x", 0]]);
  assert.equal(t, 'Name,Count\r\n"Say ""hi"", friend",2\r\n\'=HYPERLINK(1),1\r\n\'-5,-5\r\n\'@x,0\r\n');
  assert.deepEqual(L.parseCsv(t)[1], ['Say "hi", friend', "2"]);
  assert.equal(L.fileName("My: binder/1", "csv"), "My binder1.csv");
});

test("shared downloads: txt adds up names, csv and json keep every row", async () => {
  const { listTxt, listCsv, listJson, binderRows, deckRows } = await import("../js/logic.js");
  const row = (id, qty, section) => (id === "x" ? null : { qty, name: id === "a1" || id === "a2" ? "Alpha" : "Beta", set: "S", number: id, finish: "Foil", price: id === "a1" ? 1.234 : null, section });
  const rows = binderRows([{ name: "One", slots: [{ id: "a1", qty: 2 }, { id: "b", qty: 1 }, { id: "x", qty: 5 }] }, { name: "Two", slots: [{ id: "a2", qty: 1 }, { id: "a1", qty: 1 }] }], row);
  assert.equal(listTxt(rows), "4 Alpha\n1 Beta\n");
  assert.equal(listCsv(rows).split("\r\n")[0], "Quantity,Name,Set,Number,Finish,Price EUR,ID");
  assert.ok(listCsv(rows).includes("3,Alpha,S,a1,Foil,1.23"));
  const all = binderRows([{ name: "One", slots: [{ id: "a1", qty: 2 }] }, { name: "Two", slots: [{ id: "a1", qty: 1 }] }], row, true);
  assert.deepEqual(all.map((r) => [r.section, r.qty]), [["One", 2], ["Two", 1]]);
  assert.ok(listCsv(all).split("\r\n")[0].endsWith(",Section,ID"));
  const d = deckRows([["Leader", { b: 1 }], ["Deck", { a1: 3, x: 1 }], ["Sideboard", {}]], row);
  const j = JSON.parse(listJson({ game: "G", type: "deck", name: "N" }, d));
  assert.equal(j.app, "The Collector");
  assert.deepEqual(j.cards.map((c) => [c.section, c.quantity, c.priceEur]), [["Leader", 1, null], ["Deck", 3, 1.23]]);
});

test("a card's versions list Normal, Foil, Hyperspace, Hyperspace Foil, then the special ones", () => {
  const order = { Normal: 0, Foil: 1, Hyperspace: 2, "Hyperspace Foil": 3 };
  let checked = 0;
  for (const c of db.uniqueCards) {
    const ranks = db.printings(c).map((p) => order[p.variant] ?? 4);
    assert.deepEqual(ranks, [...ranks].sort((a, b) => a - b), c.fullName);
    if (new Set(ranks).size >= 4) checked++;
  }
  assert.ok(checked > 10);
});

test("Cardmarket: a leader's Hyperspace and Showcase products are told apart by their foil prices", async () => {
  const { cmMatch } = await import("../js/logic.js");
  const card = (id, set, number, variant) => ({ id, set, number, variant, identity: "chewbacca, walking carpet" });
  const filler = Array.from({ length: 3 }, (_, i) => ({ id: `F${i}`, set: "SOR", number: String(100 + i), variant: "Normal", identity: `filler ${i}` }));
  const cards = [card("N", "SOR", "003", "Normal"), card("S", "SOR", "255", "Showcase"), card("H", "SOR", "271", "Hyperspace"), ...filler];
  const names = ["Chewbacca, Walking Carpet", "Filler 0", "Filler 1", "Filler 2"];
  const products = [
    ...names.map((name, i) => ({ id: 10 + i, name, expansion: 1, added: "2024-01-01" })),
    ...names.map((name, i) => ({ id: 20 + i, name, expansion: 2, added: "2024-02-01" })),
    { id: 30, name: "Chewbacca, Walking Carpet", expansion: 2, added: "2024-02-01" },
  ];
  // in this set the Showcase product comes first; in others it comes second
  for (const [showcase, hyper] of [[20, 30], [30, 20]]) {
    const prices = new Map([[showcase, { trend: 197, trendFoil: 40 }], [hyper, { trend: 0.09 }]]);
    const m = cmMatch(cards, products, prices);
    assert.equal(m.get("S").productId, showcase);
    assert.equal(m.get("H").productId, hyper);
    assert.equal(m.get("N").productId, 10);
  }
});

test("Cardmarket: a foil sold as its own product, and names spelled a little differently", async () => {
  const { cmMatch, editDistance } = await import("../js/logic.js");
  assert.equal(editDistance("exaltdeness", "exaltedness"), 1); // two letters swapped
  const c = (id, number, variant, identity, foil = false) => ({ id, set: "JTL", number, variant, identity, foil });
  const filler = Array.from({ length: 3 }, (_, i) => c(`F${i}`, String(100 + i), "Normal", `filler ${i}`));
  const cards = [
    c("N", "058", "Normal", "academy graduate"), c("F", "556", "Foil", "academy graduate", true),
    c("TN", "004", "Normal", "grand moff tarkin // the death star, tyrant of the outer rim // icon of tyranny"),
    c("IN", "002", "Normal", "iden versio, infero squad commander"), ...filler,
  ];
  const products = [
    ...["Academy Graduate", "Grand Moff Tarkin, Tyrant of the Outer Rim", "Iden Versio, Inferno Squad Commander", "Filler 0", "Filler 1", "Filler 2"]
      .map((name, i) => ({ id: 10 + i, name, expansion: 1, added: "2025-01-01" })),
    { id: 30, name: "Academy Graduate", expansion: 1, added: "2025-03-06" },
  ];
  const prices = new Map([[10, { trend: 0.04 }], [30, { trend: 0.06, trendFoil: 0.02 }]]);
  const m = cmMatch(cards, products, prices);
  assert.equal(m.get("N").productId, 10);
  assert.equal(m.get("F").productId, 30); // the later product with foil prices is the foil
  assert.equal(m.get("TN").productId, 11); // a double-sided leader is listed under its front side
  assert.equal(m.get("IN").productId, 12); // "Infero" is Cardmarket's "Inferno"
  // older sets: the first product carries both prices, so a later product without foil prices is not the foil
  const old = cmMatch(cards, products, new Map([[10, { trend: 0.4, trendFoil: 0.5 }], [30, { trend: 0.09 }]]));
  assert.equal(old.get("F").productId, 10);
});

test("pictures: a foil number drops its F, a Finalist prize number (2-F) keeps it", () => {
  const img = (s, n) => makeCard({ s, n, nm: "X" }).image.split("/").slice(-2).join("/");
  assert.deepEqual([img("SOR", "059F"), img("SOR", "059"), img("SHDPQ", "2-F"), img("SHDPQ", "2-C")], ["SOR/059.png", "SOR/059.png", "SHDPQ/2-F.png", "SHDPQ/2-C.png"]);
});
