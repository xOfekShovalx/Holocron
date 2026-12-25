// Cyberpunk TCG side. Run with: node --test tests/*.test.mjs
// Uses tests/fixtures/cyberpunk-cards.json, made by: python3 -I tools/build_cyberpunk.py tests/fixtures/cyberpunk-groups.json
// (cards as TCGplayer lists them; product numbers from 900000 to 939999 are made up).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import {
  CyberpunkDb, group, colourHit, noneText, cardMatches, sortSlots, layoutSlots, addToBinder, ownedByCard, encodeCyberpunk, decodeCyberpunk, checkCyberpunk,
  importCyberpunkCollection, findCard, findPrint, findSet, ramChip, RARITY_NAMES,
  sameLegend, ramLimits, fitsRam, copiesIn, deckCounts, deckIssues, deckNeeds, deckText, importCyberpunkDeck, legalProblem,
} from "../js/cyberpunk-logic.js";
import { CYBERPUNK_STARTERS } from "../js/cyberpunk-starters.js";
import { parseCsv, deckRows, listFile } from "../js/logic.js";
import { install } from "../js/cyberpunk.js";

const db = new CyberpunkDb(JSON.parse(readFileSync(new URL("./fixtures/cyberpunk-cards.json", import.meta.url))), { createdAt: "2026-12-24", p: { 715007: 9.5 }, u: { 715007: 12, 910003: 40 } });
const card = (name) => db.cards.find((c) => c.name === name);

test("card data: one card across all its sets, with the retail main set's printing as its picture", () => {
  const a = card("Adam Smasher - Ender of Legends");
  assert.equal(a.def, "715007");
  assert.equal(a.base, "Adam Smasher");
  assert.ok(a.legend && a.sell);
  assert.equal(a.ram, 2);
  assert.deepEqual(a.tags, ["Arasaka", "Merc"]);
  assert.equal(db.printing("900001").version, "Iconic"); // TCGplayer writes "(ILegend)"
  assert.ok(db.rarities.every((r) => RARITY_NAMES[r]), "every rarity has a name");
  assert.ok(db.printing("715007").foil && !db.printing("910003").foil);
  assert.equal(db.img(db.printing("715007")), "https://tcgplayer-cdn.tcgplayer.com/product/715007_200w.jpg");
  assert.deepEqual(db.price("715007"), [9.5, 12]);
  // "V - StreetKid" (promo) and "V - Streetkid (a)" and "(b)" are one card, and its picture is the main set's first art
  assert.equal(card("V - Streetkid").prints.length, 6);
  assert.equal(card("V - Streetkid").def, "900002");
  assert.equal(db.printing("900003").version, "Art B");
  assert.equal(card("Floor It").prints.length, 3);
  assert.equal(card("(Don't Fear) The Reaper").colours, "G");
  assert.equal(card("El Sombreron - La Venganza Lenta").power, "4+");
  assert.equal(card("V - Streetkid").cost, null); // a Legend without GO SOLO has no cost or power
  assert.deepEqual(db.types, ["Legend", "Unit", "Gear", "Program"]);
});

test("filters and search", () => {
  const f = card("Floor It"), own = new Map();
  assert.ok(colourHit(f, ["B"]) && !colourHit(f, ["R"]) && colourHit(f, []));
  assert.ok(!colourHit(f, ["B", "R"]) && colourHit({ colours: "BR" }, ["R", "B"]) && !colourHit({ colours: "BR" }, ["B"])); // several colours: only a card with exactly those
  assert.match(noneText(["B", "R"], "x"), /all the colours/);
  assert.equal(noneText(["B"], "No cards match."), "No cards match.");
  assert.equal(group(f), "Blue");
  for (const q of ["floor", "wnc-132", "132", "quickhack", "draw 1"]) assert.ok(cardMatches(f, { q }, own), q);
  assert.ok(cardMatches(card("Judy Alvarez - Braindance Maestro"), { q: "álvarez" }, own));
  assert.ok(cardMatches(f, { set: "HEI" }, own) && !cardMatches(f, { set: "BOX" }, own));
  assert.ok(!cardMatches(f, { type: "Unit" }, own));
  assert.match(ramChip("R"), /chR/);
  assert.match(ramChip("x"), /chN/);
});

test("binder sorting by colour: Legends open their colour, new pages per colour", () => {
  let u = { binders: [{ id: 1, name: "B", sort: "COLOUR", slots: [] }], decks: [] };
  for (const k of ["900004", "715006", "715007", "715005"]) u = addToBinder(u, 1, k, 1, db);
  const names = [...u.binders[0].slots].sort((a, b) => a.pos - b.pos).map((s) => db.cardOf(s.id).name);
  assert.deepEqual(names, ["Adam Smasher - Ender of Legends", "6th Street Recruits", "(Don't Fear) The Reaper", "Floor It"]);
  assert.equal(layoutSlots(u.binders[0].slots, "COLOUR", db).length, 19);
  const num = sortSlots(u.binders[0].slots, "NUMBER", db).sort((a, b) => a.pos - b.pos).map((s) => db.printing(s.id).number);
  assert.deepEqual(num, ["001", "006", "098", "132"]);
  assert.equal(ownedByCard(u, db).get(card("Floor It").i), 1);
});

test("saved data round trip keeps decks for later", () => {
  const u = { binders: [{ id: 5, name: "Mine", trade: true, sort: "SET", slots: [{ id: "715007", qty: 2, pos: 0 }] }], decks: [{ id: 7, name: "D", format: "constructed", legends: ["715007"], cards: { 900004: 3 }, side: { 715005: 1 } }] };
  const back = decodeCyberpunk(encodeCyberpunk(u));
  assert.deepEqual(back.decks, u.decks);
  assert.equal(back.binders[0].slots[0].qty, 2);
  assert.deepEqual(checkCyberpunk(back, db), { binders: 1, cards: 2, decks: 1, unknown: 0 });
  assert.throws(() => decodeCyberpunk(JSON.stringify({ format: "collector-onepiece", binders: [] })), /Not Cyberpunk data/);
});

test("sets and numbers", () => {
  assert.equal(findSet(db, "Welcome to Night City"), "WNC");
  assert.equal(findSet(db, "Welcome to Night City - Beta"), "WNCB");
  assert.equal(findSet(db, "The Heist"), "HEI");
  assert.equal(findSet(db, "nothing"), "");
  assert.equal(findPrint(db, "WNC", "98").key, "715005");
  assert.equal(findPrint(db, "WNCB", "β098").key, "910001");
  assert.equal(findCard(db, "Adam Smasher: Ender of Legends").def, "715007");
  assert.equal(findCard(db, "Adam Smasher"), null); // two cards share the name
  assert.equal(findCard(db, "Judy Álvarez").name, "Judy Alvarez - Braindance Maestro");
});

test("collection import: text, CSV, JSON", () => {
  assert.deepEqual(importCyberpunkCollection("1 Adam Smasher - Ender of Legends (ILegend) [WNC]", db, parseCsv).add, { 900001: 1 });
  const t = importCyberpunkCollection("Legends (1)\n1 Adam Smasher: Ender of Legends (Iconic) [WNC]\n3x Floor It\n2 WNCB-098\n1 Psycho Squad [HEI]\n4 Nobody", db, parseCsv);
  assert.deepEqual(t.add, { 900001: 1, 900004: 3, 910001: 2, 920003: 1 });
  assert.deepEqual(t.unmatched, [{ label: "Nobody", count: 4 }]);
  const c = importCyberpunkCollection("Quantity,Name,Set,Card number,Version\n2,Floor It,The Heist,019,Regular\n0,Psycho Squad,The Heist,016,\n1,,Welcome to Night City,141,\n1,Judy Álvarez: Braindance Maestro,,,", db, parseCsv);
  assert.deepEqual(c.add, { 920002: 2, 900001: 1, 900006: 1 });
  const j = importCyberpunkCollection(JSON.stringify([{ id: "715007", quantity: 2 }, { name: "Floor It", qty: 1 }]), db, parseCsv);
  assert.deepEqual(j.add, { 715007: 2, 900004: 1 });
});

test("the build script: euro prices only where Cardmarket's sets can be told apart", () => {
  const code = `
import importlib.util, json, sys
s = importlib.util.spec_from_file_location("b", sys.argv[1]); b = importlib.util.module_from_spec(s); s.loader.exec_module(b)
d = json.load(open(sys.argv[2])); sets, cards = d["sets"], d["cards"]
def products(code, first, exp):
    out = []
    for c in cards:
        for r in c[10]:
            if r[1] == code: out.append({"idProduct": first + len(out), "idExpansion": exp, "name": c[0].replace("Alvarez", "Álvarez") + (" (V.2)" if r[2] else "")})
    return out
beta, retail = products("WNCB", 100, 1), products("WNC", 500, 2)
guide = {"priceGuides": [{"idProduct": p["idProduct"], "trend": 0 if p["idProduct"] % 2 else p["idProduct"] / 10, "trend-foil": p["idProduct"] / 10 if p["idProduct"] % 2 else 0} for p in beta + retail]}  # odd ones are sold only as foil
both, n = b.cm_prices(sets, cards, retail + beta, guide)
one, m = b.cm_prices(sets, cards, beta, guide)
print(json.dumps([both, n, one, m]))`;
  const out = execFileSync("python3", ["-I", "-c", code, new URL("../tools/build_cyberpunk.py", import.meta.url).pathname, new URL("./fixtures/cyberpunk-cards.json", import.meta.url).pathname], { encoding: "utf8" });
  const [both, n, one, m] = JSON.parse(out.trim().split("\n").pop());
  assert.equal(n, 24);
  assert.ok(both["715007"] >= 50 && both["910003"] < 50); // retail and beta prices aren't mixed up
  assert.deepEqual([one, m], [{}, 0]); // one Cardmarket set for two of ours: no guess
});

test("the module starts, and has the same shape as the other games'", () => {
  const S = { prefs: {}, game: "cyberpunk", tab: "cards" };
  const m = install(new Proxy({ S, esc: String, store: {} }, { get: (t, k) => (k in t ? t[k] : () => "") }));
  assert.deepEqual(m.tabs, ["cards", "binders", "decks", "shop"]);
  for (const k of ["resetFilters", "grading", "binderList", "collection", "reload", "refreshDb", "retry", "dragCtx", "listDragCtx", "main", "load"]) assert.equal(typeof m[k], "function", k);
  assert.ok(S.cy);
});

// ---------------------------------------------------------------- decks
// The cards of the two starter decks and a few around them, as the site's data has them (December 24, 2026); ids made up.
const DECK_CARDS = `V - Corporate Exile|Legend|B|5|2|HEI WNC
V - Streetkid|Legend|R|5|2|WNC
Jackie Welles - Pour One Out For Me|Legend|B||2|HEI
Viktor Vektor - Sit Down and Relax|Legend|Y||2|HEI
Goro Takemura - Hands Unclean|Legend|G|5|2|EBP
Saburo Arasaka - Stubborn Patriarch|Legend|G||2|EBP
Yorinobu Arasaka - Embracing Destruction|Legend|R||2|EBP
Pilar & Rebecca - Test Duo|Legend|R||2|WNC
Rebecca - Having A Moment|Legend|R|||PROMO
Secondhand Bombus|Unit|Y|2|2|WNC HEI
Dexter DeShawn - One Last Chance|Unit|Y|3|2|HEI
Offduty Malfini|Unit|Y|4|2|WNC HEI
T-Bug - Amateur Philosopher|Unit|Y|4|2|WNC HEI
Heywood Ripperdoc|Unit|Y|6|1|WNC HEI
Kiroshi Optics|Gear|Y|1|1|WNC HEI
Mandibular Upgrade|Gear|Y|1|2|WNC HEI
Zetatech Faceplate|Gear|Y|2|2|WNC HEI
Afterparty at Lizzie's|Program|Y|1|1|WNC HEI
Evelyn Parker - Scheming Siren|Unit|B|2|3|WNC HEI
Delamain Cab|Unit|B|4|2|WNC HEI
Psycho Squad|Unit|B|4|1|WNC HEI
MT0D12 Flathead|Unit|B|5|3|HEI
Tetratronic Rippler|Gear|B|1|2|WNC HEI
Dying Night - V's Pistol|Gear|B|2|2|WNC HEI
Floor It|Program|B|1|1|WNC HEI
Reboot Optics|Program|B|2|2|WNC HEI
Judy Alvarez - Nothing to Doubt|Unit|B|6|5|WNC
Ruthless Lowlife|Unit|R|2|1|WNC EBP
Swordwise Huscle|Unit|R|3|2|WNC EBP
Chrome Fang|Unit|R|5|1|WNC EBP
Minotaur|Unit|R|7|2|EBP
Mantis Blades|Gear|R|1|1|WNC EBP
Arasaka Emergency Radioport|Gear|R|2|2|WNC EBP
Satori - Sword of Saburo|Gear|R|2|1|WNC EBP
Industrial Assembly|Program|R|1|1|WNC EBP
Over the Edge|Program|R|3|2|WNC EBP
Shattered Memories|Program|R|4|2|WNC EBP
Corpo Security|Unit|G|2|1|WNC EBP
Emergency Atlus|Unit|G|3|1|WNC EBP
Field Operator|Unit|G|3|2|WNC EBP
Goro Takemura - Losing His Way|Unit|G|5|2|EBP
MaxTac AV|Unit|G|5|2|WNC EBP
Sandevistan|Gear|G|3|3|WNC EBP
Corporate Surveillance|Program|G|2|1|WNC EBP
Wired Reaver|Unit|Y|4|3|EBB`.split("\n");
const num = (v) => (v === "" ? null : Number(v));
let nextId = 1000;
const ddb = new CyberpunkDb({
  img: "", foil: [], sets: [["EBB", "Edgerunners: Burn Bright", "2027-06-30"], ["WNC", "Welcome to Night City - Retail", "2026-11-06"], ["EBP", "Embracing Power - Retail Starter Deck", "2026-11-06"], ["HEI", "The Heist - Retail Starter Deck", "2026-11-06"], ["PROMO", "Set 1 Promos", "2026-11-06"]],
  cards: DECK_CARDS.map((l) => { const [name, type, col, cost, ram, sets] = l.split("|"); return [name, type, col, num(cost), 1, num(ram), 1, "", "", "C", sets.split(" ").map((s) => [String(nextId++), s, "", "C", 1, String(nextId % 900)])]; }),
});
const DAY = "2026-12-24", dc = (name) => ddb.cards.find((c) => c.name === name), dk = (name) => dc(name).def;
const deckOf = (r) => ({ id: 1, name: "x", format: "constructed", legends: r.legends, cards: r.cards, side: r.side });

test("decks: both starter decks read in full, follow the rules, and can use their own set's printings", () => {
  for (const st of CYBERPUNK_STARTERS) {
    const r = importCyberpunkDeck(st.list, ddb, parseCsv), d = deckOf(r);
    assert.deepEqual(r.unmatched, [], st.name);
    assert.deepEqual(r.legends.map((k) => `1 ${ddb.cardOf(k).name}`), st.list.split("\n").slice(1, 4)); // in the list's own order
    assert.equal(deckCounts(d, ddb).total, 40);
    assert.deepEqual(deckIssues(d, ddb, DAY), [], st.name);
    const own = importCyberpunkDeck(st.list.split("\n").map((l) => (/^\d/.test(l) ? `${l} [${st.set}]` : l)).join("\n"), ddb, parseCsv);
    assert.ok([...own.legends, ...Object.keys(own.cards)].every((k) => ddb.printing(k).set === st.set), st.name);
    assert.equal(deckCounts(deckOf(own), ddb).total, 40);
  }
});

test("decks: RAM limits, Legend names, copies, size and sideboard are checked", () => {
  const heist = deckOf(importCyberpunkDeck(CYBERPUNK_STARTERS[0].list, ddb));
  assert.deepEqual(ramLimits(heist, ddb), { B: 4, Y: 2 });
  assert.ok(fitsRam(dc("MT0D12 Flathead"), { B: 4 }) && !fitsRam(dc("Judy Alvarez - Nothing to Doubt"), { B: 4 }) && !fitsRam(dc("Minotaur"), { B: 4 }));
  const has = (d, re, day = DAY) => assert.ok(deckIssues(d, ddb, day).some((i) => re.test(i)), `${re} not in ${JSON.stringify(deckIssues(d, ddb, day))}`);
  has({ ...heist, cards: { ...heist.cards, [dk("Judy Alvarez - Nothing to Doubt")]: 1 } }, /Judy Alvarez.* needs 5 Blue RAM; your Legends give 4/);
  has({ ...heist, cards: { ...heist.cards, [dk("Minotaur")]: 1 } }, /Minotaur needs 2 Red RAM; your Legends give 0/);
  // two cards of one character, and a joined name, can't be together
  assert.ok(sameLegend(dc("V - Streetkid"), dc("V - Corporate Exile")) && sameLegend(dc("Pilar & Rebecca - Test Duo"), dc("Rebecca - Having A Moment")));
  assert.ok(!sameLegend(dc("V - Streetkid"), dc("Viktor Vektor - Sit Down and Relax")));
  has({ ...heist, legends: [dk("V - Streetkid"), dk("V - Corporate Exile"), heist.legends[2]] }, /share a name/);
  has({ ...heist, legends: heist.legends.slice(0, 2) }, /2 of 3 Legends chosen/);
  has({ ...heist, legends: [] }, /No Legends chosen yet/);
  has({ ...heist, cards: { ...heist.cards, [dk("V - Streetkid")]: 1 } }, /is a Legend; it goes with the 3 Legends/);
  // three copies count deck and sideboard, and every printing, together
  const fl = Object.keys(heist.cards).find((k) => ddb.cardOf(k).name === "Floor It"), other = dc("Floor It").prints.find((p) => p.key !== fl).key;
  const over = { ...heist, side: { [other]: 1 } };
  assert.equal(copiesIn(over, dc("Floor It"), ddb), 4);
  has(over, /Floor It: 4 copies, at most 3 in the deck and sideboard together/);
  has(over, /sideboard has 1 card; it needs exactly 7, or none/);
  has({ ...heist, cards: { [fl]: 3 } }, /The deck has 3 cards; it needs 40 to 50/);
  assert.deepEqual(deckIssues({ ...heist, side: { [dk("Delamain Cab")]: 0 } }, ddb, DAY), []);
  // a set that isn't out yet, and the promo without rules text
  has({ ...heist, cards: { ...heist.cards, [dk("Wired Reaver")]: 1 } }, /Wired Reaver isn't released yet/);
  assert.equal(legalProblem(dc("Wired Reaver"), ddb, "2027-07-01"), "");
  assert.match(legalProblem(dc("Rebecca - Having A Moment"), ddb, DAY), /promo without rules text/);
  const need = deckNeeds(over, ddb, new Map([[dc("Floor It").i, 1]])).find((y) => y.c.name === "Floor It");
  assert.deepEqual([need.n, need.owned, need.missing], [4, 1, 3]);
});

test("decks: the copied list, the downloads and other sites' lists read back the same", () => {
  const d = { ...deckOf(importCyberpunkDeck(CYBERPUNK_STARTERS[0].list, ddb)), name: "Heist test", side: { [dk("Psycho Squad")]: 1, [dk("Dying Night - V's Pistol")]: 1 } };
  const back = (t) => { const r = importCyberpunkDeck(t, ddb, parseCsv); assert.deepEqual(r.unmatched, []); return r; };
  const same = (r, printings = true) => {
    const n = (m) => Object.fromEntries(Object.entries(m).map(([k, v]) => [printings ? k : ddb.cardOf(k).name, v]).sort());
    assert.deepEqual([[...r.legends].sort(), n(r.cards), n(r.side)], [[...d.legends].sort(), n(d.cards), n(d.side)]);
  };
  const text = deckText(d, ddb);
  assert.match(text, /^Legends\n1 V - Corporate Exile\n[\s\S]*\n\nMain deck\n[\s\S]*\n\nSideboard\n/);
  same(back(text));
  const row = (id, qty, section) => { const p = ddb.printing(id); return { qty, name: p.card.name, tcgName: "", set: ddb.set.get(p.set).name, number: p.number, finish: "Regular", price: null, section }; };
  const rows = deckRows([["Legends", Object.fromEntries(d.legends.map((k) => [k, 1]))], ["Deck", d.cards], ["Sideboard", d.side]], row);
  for (const f of ["json", "csv"]) { const r = back(listFile(f, d.name, { game: "Cyberpunk TCG", type: "deck", name: d.name, format: "Constructed" }, rows)[1]); same(r, false); if (f === "json") assert.equal(r.name, "Heist test"); }
  const r = back("Name: My deck\nLegends (3)\n1x V: Corporate Exile\nUnits (2)\n2x Evelyn Parker: Scheming Siren\nSideboard (1)\n1 Floor It");
  assert.deepEqual([r.name, r.legends.length, deckCounts(deckOf(r), ddb).total, Object.values(r.side)], ["My deck", 1, 2, [1]]);
  assert.throws(() => importCyberpunkDeck("  ", ddb), /empty/);
  // saved data keeps decks as they are
  const u = { binders: [], decks: [d] };
  assert.deepEqual(decodeCyberpunk(encodeCyberpunk(u)).decks[0], d);
});

test("the build script: a card TCGplayer misspells in one set stays one card", () => {
  const code = `
import importlib.util, json, sys
s = importlib.util.spec_from_file_location("b", sys.argv[1]); b = importlib.util.module_from_spec(s); s.loader.exec_module(b)
p = lambda i, n: {"productId": i, "name": n, "imageCount": 1, "extendedData": [{"name": "Number", "value": "1"}, {"name": "Card Type", "value": "Gear"}, {"name": "Color", "value": "Blue"}]}
sets, cards = b.build([({"groupId": 24859, "name": "Heist", "publishedOn": "2026-11-06"}, [p(1, "Tetratonic Rippler")]), ({"groupId": 24855, "name": "Main", "publishedOn": "2026-11-06"}, [p(2, "Tetratronic Rippler")])])
print(json.dumps([[c[0], len(c[10])] for c in cards]))`;
  const out = execFileSync("python3", ["-I", "-c", code, new URL("../tools/build_cyberpunk.py", import.meta.url).pathname], { encoding: "utf8" });
  assert.deepEqual(JSON.parse(out.trim().split("\n").pop()), [["Tetratronic Rippler", 2]]);
});
