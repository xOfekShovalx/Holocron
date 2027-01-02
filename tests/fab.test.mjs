// Flesh and Blood side. Run with: node --test tests/*.test.mjs  (needs fab/ from tools/build_fab.py)
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, existsSync } from "node:fs";
import { FabDb, parseKey, versionLabel, IMG, sortSlots, layoutSlots, addToBinder, cardMatches, ownedByCard, encodeFab, decodeFab, classGroup, pitchOk, scanPick, scanGroup, scanOrder, scanTidy } from "../js/fab-logic.js";
import { confidence } from "../js/scan-core.js";

const file = new URL("../fab/cards.json", import.meta.url);
const have = existsSync(file);

test("printing keys and labels", () => {
  assert.deepEqual(parseKey("MST095.NCFA"), { key: "MST095.NCFA", id: "MST095", set: "MST", num: "095", edition: "N", foil: "C", arts: ["FA"] });
  assert.equal(parseKey("1HB001.NS").set, "1HB");
  assert.equal(versionLabel("WTR001.FR"), "1st Edition · Rainbow Foil");
  assert.equal(versionLabel("MST131.NS"), "");
  assert.equal(IMG("MST131.webp"), "https://legendstory-production-s3-public.s3.amazonaws.com/media/cards/large/MST131.webp");
  assert.equal(IMG("/cardfaces/x.png"), "https://legendstory-production-s3-public.s3.amazonaws.com/media/cardfaces/x.png");
  // a printing filled from TCGplayer's list until the card data has it
  assert.equal(IMG("@706910"), "https://tcgplayer-cdn.tcgplayer.com/product/706910_in_1000x1000.jpg");
  assert.equal(IMG("@70x"), null, "only a product number");
});

test("save format round trip", () => {
  const u = { binders: [{ id: 7, name: "Ninja", trade: false, sort: "CLASS", slots: [{ id: "WTR001.FR", qty: 2, pos: 0 }] }], decks: [] };
  assert.deepEqual(decodeFab(encodeFab(u)), u);
  assert.throws(() => decodeFab('{"format":"holocron-mtg","binders":[]}'));
});

test("card data, filters, sorting", { skip: !have }, () => {
  const db = new FabDb(JSON.parse(readFileSync(file)));
  assert.ok(db.cards.length > 4000);
  const snatch = db.cards.filter((c) => c.name === "Snatch");
  assert.deepEqual(snatch.map((c) => c.pitch).sort(), [1, 2, 3]);
  assert.equal(classGroup(snatch[0]), "Generic");
  assert.ok(pitchOk(snatch[0], [snatch[0].pitch]) && !pitchOk(snatch[0], [0]));
  const dorinthea = db.cards.find((c) => c.name.startsWith("Dorinthea Ironsong"));
  assert.equal(dorinthea.pitch, 0);
  assert.ok(cardMatches(dorinthea, { q: "", pitch: [0], cls: "Warrior", type: "Hero" }, new Map()));
  assert.ok(!cardMatches(dorinthea, { q: "", pitch: [1], cls: "", type: "" }, new Map()));
  assert.equal(db.classes.at(-1), "Generic");
  // a binder: class sorting starts every class on a new page
  const ninja = db.cards.find((c) => c.classes[0] === "Ninja" && c.pitch === 1);
  let u = { binders: [{ id: 1, name: "B", trade: false, sort: "CLASS", slots: [] }] };
  u = addToBinder(u, 1, snatch[0].def, 2, db);
  u = addToBinder(u, 1, ninja.def, 1, db);
  const slots = u.binders[0].slots;
  assert.equal(db.cardOf(slots[0].id).name, ninja.name); // Ninja before Generic
  assert.equal(layoutSlots(slots, "CLASS", db).length, 10);
  assert.equal(ownedByCard(u, db).get(snatch[0].i), 2);
  assert.equal(sortSlots(slots, "NAME", db)[0].id, [snatch[0], ninja].sort((a, b) => a.name.localeCompare(b.name))[0].def);
  // double-sided cards keep their back picture on the front printing
  assert.ok(db.cards.some((c) => c.prints.some((p) => p.back)));
});

test("collection import: text, CSV and JSON", { skip: !have }, async () => {
  const { importFabCollection, fabFind } = await import("../js/fab-logic.js");
  const { parseCsv } = await import("../js/logic.js");
  const db = new FabDb(JSON.parse(readFileSync(file)));
  const snatchRed = db.cards.find((c) => c.name === "Snatch" && c.pitch === 1);
  const r = importFabCollection("3x Snatch (Red)\n1 Snatch\n2 Not a real card (Blue)", db, parseCsv);
  assert.equal(r.add[snatchRed.def], 3);
  assert.equal(r.unmatched.length, 2); // "Snatch" alone is red, yellow or blue
  const p = snatchRed.prints.find((x) => x.foil === "R");
  if (p) assert.equal(fabFind(db, { name: "Snatch", pitch: "red", id: p.id, foil: "R" }), importFabCollection(`1 Snatch (Red) ${p.id} Rainbow Foil`, db, parseCsv) && Object.keys(importFabCollection(`1 Snatch (Red) ${p.id} Rainbow Foil`, db, parseCsv).add)[0]);
  const csv = importFabCollection(`Quantity,Name,Pitch\n2,Snatch,1\n1,"Snatch (Blue)",`, db, parseCsv);
  assert.equal(Object.values(csv.add).reduce((a, n) => a + n, 0), 3);
  const js = importFabCollection(JSON.stringify([{ name: "Snatch", pitch: "yellow", quantity: 4 }]), db, parseCsv);
  assert.equal(Object.values(js.add)[0], 4);
});

test("decks: hero, class, copies, size and pool rules", { skip: !have }, async () => {
  const L = await import("../js/fab-logic.js");
  const db = new FabDb(JSON.parse(readFileSync(file)));
  const adult = db.cards.find((c) => c.hero && !c.young && c.classes.includes("Warrior") && L.legalIn(c, "cc"));
  const young = db.cards.find((c) => c.hero && c.young && c.classes.includes("Warrior") && L.legalIn(c, "blitz"));
  const ninjaCard = db.cards.find((c) => c.classes.join() === "Ninja" && !c.talents.length && !c.hero && L.legalIn(c, "cc"));
  const generic = db.cards.filter((c) => c.classes.join() === "Generic" && !c.talents.length && !c.hero && !L.isArena(c) && !/token/.test(c.ltype) && L.legalIn(c, "cc") && L.legalIn(c, "blitz") && L.copiesAllowed(c, "cc") === 3);
  const hybrid = db.cards.find((c) => c.hybrid && c.classes.includes("Warrior") && !c.talents.length);
  assert.ok(L.fitsHero(adult, generic[0]) && !L.fitsHero(adult, ninjaCard));
  if (hybrid) assert.ok(L.fitsHero(adult, hybrid));
  let d = { id: 1, name: "T", format: "cc", hero: adult.def, cards: {} };
  for (const c of generic.slice(0, 20)) d.cards[c.def] = 3;
  assert.deepEqual(L.deckIssues(d, db), []);
  assert.equal(L.deckCounts(d, db).deck, 60);
  d.cards[generic[0].def] = 4;
  assert.ok(L.deckIssues(d, db).some((i) => /4 copies, at most 3/.test(i)));
  d.cards[ninjaCard.def] = 1;
  assert.ok(L.deckIssues(d, db).some((i) => /class or talent/.test(i)));
  const b = { ...d, format: "blitz" };
  assert.ok(L.deckIssues(b, db).some((i) => /young hero/.test(i)));
  assert.ok(L.deckIssues({ ...b, hero: young.def }, db).some((i) => /allows at most 52/.test(i))); // more than 40 is a card pool, up to 52
  assert.ok(L.deckIssues({ ...b, hero: young.def, cards: { [generic[0].def]: 2 } }, db).some((i) => /needs 40 each game/.test(i)));
  // "Essence of Earth and Ice" lets Jarl use Earth and Ice cards
  const jarl = db.cards.find((c) => c.name === "Jarl Vetreiði"), earth = db.cards.find((c) => c.name === "Earth Form");
  if (jarl && earth) assert.ok(L.fitsHero(jarl, earth));
  // text round trip and save format
  const back = L.importFabDeck(L.deckText(d, db), db);
  assert.equal(back.hero, adult.def); assert.equal(back.format, "cc");
  assert.equal(Object.values(back.cards).reduce((a, n) => a + n, 0), 62);
  assert.deepEqual(decodeFab(encodeFab({ binders: [], decks: [d] })).decks[0], { ...d, side: {} });
  // sideboard: counts in the card pool and in copy limits, survives saving and the text list
  const sb = Object.entries(d.cards).find(([k]) => !L.isArena(db.cardOf(k)));
  const ds = { ...d, side: { [sb[0]]: 1 } };
  assert.equal(L.deckCounts(ds, db).pool, L.deckCounts(d, db).pool + 1);
  assert.deepEqual(decodeFab(encodeFab({ binders: [], decks: [ds] })).decks[0], ds);
  const back2 = L.importFabDeck(L.deckText(ds, db), db);
  assert.equal(Object.values(back2.side).reduce((a, n) => a + n, 0), 1);
  assert.equal(Object.values(back2.cards).reduce((a, n) => a + n, 0), 62);
  if (d.cards[sb[0]] >= 3) assert.ok(L.deckIssues(ds, db).some((i) => /copies/.test(i)), "sideboard copies count toward the limit");
});

test("starting decks follow their format's rules", { skip: !have }, async () => {
  const L = await import("../js/fab-logic.js");
  const { FAB_STARTERS } = await import("../js/fab-starters.js");
  const db = new FabDb(JSON.parse(readFileSync(file)));
  for (const s of FAB_STARTERS) {
    const r = L.importFabDeck(s.list, db);
    assert.deepEqual(r.unmatched, [], s.name);
    assert.ok(r.hero, s.name);
    assert.deepEqual(L.deckIssues({ id: 1, name: s.name, format: r.format, hero: r.hero, cards: r.cards }, db), [], s.name);
  }
});

test("Living Legend: restricted is 1 copy, living legends are legal, old data falls back to Classic", async () => {
  const L = await import("../js/fab-logic.js");
  const card = (legal) => ({ legal, ltext: "" });
  assert.equal(L.legalIn(card("xlnl"), "ll"), true);
  assert.equal(L.legalIn(card("xlnl"), "cc"), false);
  assert.equal(L.legalIn(card("lllb"), "ll"), false);
  assert.equal(L.legality(card("lllb"), "ll"), "Banned");
  assert.equal(L.copiesAllowed(card("lllr"), "ll"), 1);
  assert.equal(L.copiesAllowed(card("llll"), "ll"), 3);
  assert.equal(L.legalIn(card("xln"), "ll"), true); // data without the fourth letter
  assert.equal(L.legalIn(card("bln"), "ll"), false);
});

test("scanner: which printing a picture stands for, and colours put in order", () => {
  assert.equal(scanPick(["ARC123.FS", "ARC123.US", "ARC123.UR"], false), "ARC123.US");
  assert.equal(scanPick(["ARC123.FS", "ARC123.US", "ARC123.UR", "ARC123.FR"], true), "ARC123.UR");
  assert.equal(scanPick(["MST131.NS", "MST131.NC"], true), "MST131.NC");
  assert.equal(scanPick(["GEM001.NC"], false), "GEM001.NC");
  const row = (name, pitch, ...keys) => [name, pitch, "1", "4", "3", null, null, "Generic Action - Attack", "", "Generic", "", 0, keys.map((k) => [k, "C", k + ".webp", null, "x"])];
  const db = new FabDb({ sets: [["TST", "Test", "2026-01-01"]], cards: [row("Leap", 1, "TST001.NS", "OLD001.NS"), row("Leap", 2, "TST002.NS"), row("Leap", 3, "TST003.NS"), row("Hop", 1, "TST004.NS"), row("Lone", 1, "TST005.NS")] });
  const e = (id, dist) => ({ ids: [id], dist, i: 0 }), leap = [e("TST001.NS", 50), e("TST002.NS", 48), e("TST003.NS", 49), e("OLD001.NS", 60)], ids = (l) => l.map((x) => x.ids[0]);
  const alike = (name) => (name === "Leap" ? leap : [e("TST005.NS", 40)]), found = [leap[1], leap[2], leap[0], e("TST004.NS", 80)];
  const red = scanOrder(found, db, alike, () => 1);
  assert.deepEqual(ids(red.best), ["TST001.NS", "OLD001.NS", "TST004.NS", "TST002.NS", "TST003.NS"]); assert.equal(red.vague, false);
  assert.deepEqual(ids(scanTidy(red.best, db)), ["TST001.NS", "OLD001.NS", "TST002.NS", "TST003.NS", "TST004.NS"]);
  const same = (a, b) => scanGroup(a.ids[0], db) === scanGroup(b.ids[0], db);
  assert.equal(confidence(red.best, same), "good");
  // the colour can't be read: the closest first, and marked
  const dark = scanOrder(found, db, alike, () => 0);
  assert.equal(dark.vague, true); assert.equal(dark.best[0].ids[0], "TST002.NS"); assert.equal(confidence(dark.best, same), "unsure");
  // one colour only: nobody looks for the line
  assert.equal(scanOrder([e("TST005.NS", 40)], db, alike, () => assert.fail("read the colour")).vague, false);
});

test("the build tells Cardmarket's unlabelled foils apart by price, and leaves out what it can't tell", () => {
  const py = `import sys, json
sys.path.insert(0, sys.argv[1]); import build_fab as b
cards, prods, trend, usd = [], [], {}, {}
def add(name, exp, *prices):
    for p in prices:
        i = len(prods) + 1; prods.append({"idProduct": i, "name": name, "idExpansion": exp}); trend[i] = (p, 0)
row = lambda *keys: [[k, "C", "", None, "", ""] for k in keys]
for i in range(1, 15):  # AAA has two editions, BBB one
    n = f"Card {i}"
    cards.append([n, 1] + [""] * 10 + [row(f"AAA{i:03}.FS", f"AAA{i:03}.FR", f"AAA{i:03}.US", f"AAA{i:03}.UR")])
    usd.update({f"AAA{i:03}.FS": 4, f"AAA{i:03}.FR": 20, f"AAA{i:03}.US": 1, f"AAA{i:03}.UR": 5})
    add(n + " (Red)", 900, 18, 3.5); add(n + " (Red)", 901, 0.9, 4.4)
for i in range(1, 15):
    n = f"Other {i}"
    cards.append([n, 0] + [""] * 10 + [row(f"BBB{i:03}.NS", f"BBB{i:03}.NR", f"BBB{i:03}.NC")])
    add(n, 902, *((40, 1, 6) if i > 2 else (40, 1) if i == 1 else (400, 1, 6)))
usd["BBB002.NC"] = 30
one = b.finish_prices(cards, prods, trend, usd)
two = b.finish_prices(cards, prods, trend, {})  # without dollars the dearer set is still the 1st Edition
recs = {"1st edition normal": 9, "unlimited edition normal": 3, "unlimited edition rainbow foil": 7, "cold foil": 30}
print(json.dumps([one, two, [b.tcg_pick(recs, *x) for x in (("S", "A"), ("S", "U"), ("R", "U"), ("R", "F"), ("C", "F"), ("S", "N"))]]))`;
  const [out, blind, usd] = JSON.parse(execFileSync("python3", ["-B", "-c", py, new URL("../tools", import.meta.url).pathname], { encoding: "utf8" }).split("\n").at(-2));
  assert.deepEqual(["FS", "FR", "US", "UR"].map((v) => out[`AAA005.${v}`]), [3.5, 18, 0.9, 4.4]); // the dearer Cardmarket set is the 1st Edition
  assert.deepEqual(["NS", "NR", "NC"].map((v) => out[`BBB003.${v}`]), [1, 6, 40]);
  assert.deepEqual(["NS", "NR", "NC"].map((v) => out[`BBB001.${v}`]), [1, undefined, undefined]); // three printings, two products: only the plain one is sure
  assert.deepEqual(["NS", "NR", "NC"].map((v) => out[`BBB002.${v}`]), [1, 6, undefined]); // 400 euros for a 30 dollar foil is a wrong match
  assert.deepEqual(["FS", "FR", "US", "UR"].map((v) => blind[`AAA005.${v}`]), [3.5, 18, 0.9, 4.4]);
  assert.deepEqual(usd, [9, 3, 7, null, 30, null]); // TCGplayer keeps both editions' prices under one product
});
