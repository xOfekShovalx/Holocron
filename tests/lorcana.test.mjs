// Disney Lorcana side. Run with: node --test tests/*.test.mjs
// Uses tests/fixtures/lorcana-cards.json, made by: python3 -I tools/build_lorcana.py tests/fixtures/lorcana-source.json
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  LorcanaDb, group, GROUPS, colourHit, cardMatches, sortSlots, layoutSlots, addToBinder, ownedByCard, encodeLorcana, decodeLorcana, checkLorcana,
  importLorcanaCollection, findCard, findPrints, findSet, legalIn, legalLine, inkMark, symbols,
  copyLimit, deckInks, fitsInks, deckCounts, deckIssues, deckNeeds, deckFace, deckText, importLorcanaDeck,
} from "../js/lorcana-logic.js";
import { execFileSync } from "node:child_process";
import { parseCsv, listFile, deckRows } from "../js/logic.js";
import { LORCANA_STARTERS } from "../js/lorcana-starters.js";
import { install } from "../js/lorcana.js";

const db = new LorcanaDb(JSON.parse(readFileSync(new URL("./fixtures/lorcana-cards.json", import.meta.url))), { createdAt: "2026-12-24", p: { "492708~n": 0.8, "492708~f": 3.1, "207~f": 210 }, u: { "492708~n": 1, "42~n": 4 } });
const card = (n) => findCard(db, n);
const names = (l) => l.map((c) => c.name);

test("cards: a normal and a foil copy are separate; the default picture is the newest regular one", () => {
  const st = card("Stitch - Rock Star");
  assert.deepEqual(st.prints.map((p) => p.key), ["492708~n", "492708~f", "1700~n", "1700~f"]);
  assert.equal(st.def, "1700~n");
  assert.equal(card("Elsa - Spirit of Winter").def, "42~n"); // not the Enchanted one
  assert.deepEqual(db.price("492708~f"), [3.1, null]);
  assert.match(db.img(db.printing("492708~n")), /product\/492708_200w\.jpg$/);
  assert.match(db.img(db.printing("492708~n"), true), /492708_in_1000x1000\.jpg$/);
  assert.equal(db.img(db.printing("900~n")), null); // a quest card without a picture
  assert.equal(db.printing("207~n").card.name, "Elsa - Spirit of Winter"); // a finish the data doesn't list still finds its card
  assert.equal(db.printing("99999~n"), null);
  assert.deepEqual(db.types, ["Character", "Action", "Song", "Item", "Location"]);
  assert.equal(db.printing("1376~f").version, "Promo · Store Championship"); assert.equal(db.printing("674~f").number, "1/P1");
  assert.equal(card("Stitch - Covert Agent"), null); // oversized display cards are left out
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
  for (const [id, n] of [["900~n", 1], ["3070~n", 1], ["195~f", 2], ["42~n", 1], ["32~n", 3], ["492708~f", 1]]) u = addToBinder(u, 1, id, n, db);
  const cells = layoutSlots(sortSlots(u.binders[0].slots, "INK", db), "INK", db);
  assert.deepEqual([0, 9, 18, 27, 36].map((i) => cells[i] && group(db.cardOf(cells[i].id))), ["Amber", "Amethyst", "Steel", "Two inks", "No ink"]);
  assert.equal(cells[0].id, "32~n"); assert.equal(cells[1].id, "492708~f");
  assert.equal(ownedByCard(u, db).get(card("Dinglehopper").i), 3);
  const back = decodeLorcana(encodeLorcana(u));
  assert.deepEqual(back.binders[0].slots, u.binders[0].slots);
  assert.equal(checkLorcana(back, db).cards, 9);
  assert.throws(() => decodeLorcana(JSON.stringify({ format: "collector-cyberpunk", binders: [] })), /Not Lorcana data/);
});

test("legality: Core is Fabled and later, reprints included; the two banned cards; quest cards are in neither", () => {
  const day = "2026-12-24", core = (n, d = day) => legalIn(card(n), "core", d).ok;
  assert.ok(core("Stitch - Rock Star")); // out with its first set, back with a reprint
  assert.ok(!core("Dinglehopper"));
  assert.equal(legalLine(card("Dinglehopper"), day), "Not legal in Core, legal in Infinity");
  assert.deepEqual(legalIn(card("My Adventure Book"), "core", day), { ok: false, why: "banned in Core" });
  assert.ok(core("My Adventure Book", "2026-11-02")); assert.ok(legalIn(card("My Adventure Book"), "infinity", day).ok);
  assert.equal(legalLine(card("Hiram Flaversham - Toymaker"), day), "Not legal in Core, banned in Infinity");
  assert.ok(!core("Te Kā - The Burning One", "2026-10-01")); // not out yet
  assert.equal(legalLine(card("Ursula - Quest Sorceress"), day), "Not legal in Core, not legal in Infinity");
  assert.ok(legalIn(card("Mickey Mouse - Playful Sorcerer"), "infinity", day).ok); // an ordinary card from a quest box
});

test("import: Dreamborn's export, text lists, JSON and our own downloads", () => {
  const dream = "Set Number,Card Number,Variant,Count,Name,Color,Rarity\n001,23,normal,2,Stitch - Rock Star,Amber,Super Rare\n001,23,foil,1,Stitch - Rock Star,Amber,Super Rare\n001,207,foil,1,Elsa - Spirit of Winter,Amethyst,Enchanted\n003,4a,normal,3,Dalmatian Puppy - Tail Wagger,Amber,Common\n001,1,foil,1,Mickey Mouse - Brave Little Tailor,Ruby,Promo\n014,61,normal,0,Nobody,,\n014,9,normal,1,Not A Card,,";
  const want = { "492708~n": 2, "492708~f": 1, "207~f": 1, "436~n": 3, "674~f": 1 };
  const d = importLorcanaCollection(dream, db, parseCsv);
  assert.deepEqual(d.add, want); assert.deepEqual(d.unmatched, [{ label: "Not A Card", count: 1 }]);
  assert.deepEqual(importLorcanaCollection(dream.replaceAll(",", "\t"), db, parseCsv).add, want);
  const t = importLorcanaCollection("Characters (3)\n3 Dinglehopper\n2x Elsa: Spirit of Winter (Enchanted) [1]\n1 Stitch - Rock Star (Foil) [Fabled]\n1 14-90\n1 te ka - the burning one\n1 Bogus Name", db, parseCsv);
  assert.deepEqual(t.add, { "32~n": 3, "207~f": 2, "1700~f": 1, "3100~n": 2 });
  assert.equal(t.unmatched.length, 1);
  assert.deepEqual(importLorcanaCollection(JSON.stringify([{ id: "492708~f", quantity: 2 }, { name: "Microbots", qty: 1 }]), db, parseCsv).add, { "492708~f": 2, "1366~n": 1 });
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
  assert.deepEqual(m.tabs, ["cards", "binders", "decks", "shop"]);
  for (const k of ["resetFilters", "grading", "binderList", "collection", "reload", "refreshDb", "retry", "dragCtx", "listDragCtx", "main", "load"]) assert.equal(typeof m[k], "function", k);
  assert.ok(S.lc);
  const { FAN_NOTICE } = await import("../js/lorcana.js");
  for (const w of ["Community Code Policy", "prohibited from charging", "not published, endorsed, or specifically approved by Disney or Ravensburger"]) assert.ok(FAN_NOTICE.includes(w), w);
});

// ---------------------------------------------------------------- decks

const dk = (n, v = "n") => card(n).prints.find((p) => !p.look && p.foil === (v === "f")).key;
const deck = (o, format = "infinity") => ({ id: 1, name: "D", format, cards: Object.fromEntries(Object.entries(o).map(([n, q]) => [dk(n), q])) });

test("deck rules: 60 cards, two inks with dual-ink cards counting as both, 4 copies unless the card says otherwise, the format's cards", () => {
  const day = "2026-12-24", ok = deck({ Microbots: 52, "A Whole New World": 4, "Elsa - Spirit of Winter": 2, "Mickey Mouse & Minnie Mouse - Adventuring Duo": 2 });
  assert.deepEqual(deckIssues(ok, db, day), []);
  assert.deepEqual(deckInks(ok, db), ["M", "T"]);
  assert.deepEqual(deckIssues({ ...ok, format: "core" }, db, day).length, 3); // only the duo is in Core
  assert.match(deckIssues(deck({ Microbots: 60, "Mickey Mouse & Minnie Mouse - Adventuring Duo": 1, "Dinglehopper": 1 }), db, day)[0], /3 inks/);
  assert.match(deckIssues(deck({ Microbots: 55, "A Whole New World": 5 }), db, day)[0], /5 copies, at most 4/);
  assert.match(deckIssues(deck({ Microbots: 10 }), db, day)[0], /10 cards; it needs at least 60/);
  assert.match(deckIssues(deck({ Microbots: 56, "Hiram Flaversham - Toymaker": 4 }), db, day)[0], /banned in Infinity/);
  assert.deepEqual(deckIssues(deck({ "Dalmatian Puppy - Tail Wagger": 99 }), db, day), []);
  assert.equal(copyLimit(card("Microbots")), Infinity); assert.equal(copyLimit(card("Dinglehopper")), 4);
  assert.ok(fitsInks(card("Mickey Mouse & Minnie Mouse - Adventuring Duo"), ["T"])); assert.ok(!fitsInks(card("Mickey Mouse & Minnie Mouse - Adventuring Duo"), ["A"]));
  const n = deckCounts(ok, db); assert.deepEqual([n.total, n.inkable, n.Character, n.Song, n.Action, n.Item], [60, 54, 4, 4, 0, 52]);
  assert.equal(deckFace(ok, db), dk("Elsa - Spirit of Winter"));
  const needs = deckNeeds(ok, db, new Map([[card("Microbots").i, 50]])); assert.equal(needs.reduce((a, y) => a + y.missing, 0), 10);
});

test("deck lists: text with headings, our own downloads, and saved decks come back the same", () => {
  const d = deck({ Microbots: 52, "A Whole New World": 4, "Elsa - Spirit of Winter": 2, "Mickey Mouse & Minnie Mouse - Adventuring Duo": 2 });
  const same = (t) => { const r = importLorcanaDeck(t, db, parseCsv); assert.deepEqual(r.unmatched, []); assert.deepEqual(r.cards, d.cards); return r; };
  same(deckText(d, db));
  assert.equal(same("Deck: Robots\nFormat: Infinity\nCharacters (4)\n" + deckText(d, db)).name, "Robots");
  const row = (id, qty, section) => ({ qty, name: db.cardOf(id).name, set: "", number: "", finish: "Regular", price: null, section, id });
  for (const f of ["json", "csv", "txt"]) same(listFile(f, "Robots", { game: "Disney Lorcana TCG", type: "deck", name: "Robots", format: "Infinity" }, deckRows([["Deck", d.cards]], row))[1]);
  assert.equal(same(listFile("json", "Robots", { game: "Disney Lorcana TCG", type: "deck", name: "Robots", format: "Infinity" }, deckRows([["Deck", d.cards]], row))[1]).format, "infinity");
  assert.throws(() => importLorcanaDeck("  ", db), /empty/);
  const u = { binders: [], decks: [d] }; assert.deepEqual(decodeLorcana(encodeLorcana(u)).decks[0], d);
});

test("starting decks: 60 cards or a little more, at most 4 of a card, every line readable", () => {
  assert.equal(LORCANA_STARTERS.length, 4);
  for (const st of LORCANA_STARTERS) {
    const rows = st.list.split("\n").map((l) => /^(\d) (\S.*)$/.exec(l));
    assert.ok(rows.every(Boolean)); const n = rows.reduce((a, r) => a + Number(r[1]), 0); assert.ok(st.format === "core" ? n === 60 : n >= 60 && n <= 62, st.name);
    assert.ok(rows.every((r) => Number(r[1]) <= 4)); assert.equal(new Set(rows.map((r) => r[2])).size, rows.length);
  }
});

test("the builder leaves out a euro price that can't belong to the card, and matches sets by their cards", () => {
  const code = `import importlib.util, json, sys
s = importlib.util.spec_from_file_location("b", sys.argv[1]); b = importlib.util.module_from_spec(s); s.loader.exec_module(b)
cards = json.load(open(sys.argv[2]))["cards"]
prods, guide, pid = [], [], 100
for c in cards:
    for r in c[15]:
        if r[1] == "DLPC": continue
        pid += 1; prods.append({"idProduct": pid, "idExpansion": r[1] + "x", "name": c[0]}); guide.append({"idProduct": pid, "trend": 0 if r[5] == "f" else 1.5, "trend-foil": 3})
out = b.cm_prices(cards, prods, {"priceGuides": guide}, {"42~n": 20, "492708~n": 1})
print(json.dumps(out))`;
  const out = JSON.parse(execFileSync("python3", ["-I", "-c", code, new URL("../tools/build_lorcana.py", import.meta.url).pathname, new URL("./fixtures/lorcana-cards.json", import.meta.url).pathname], { encoding: "utf8" }).trim().split("\n").pop());
  assert.equal(out["492708~n"], 1.5); assert.equal(out["492708~f"], 3); assert.equal(out["207~f"], 3); // an Enchanted card has only the foil field
  assert.equal(out["42~n"], undefined); // 1.50 euro against 20 dollars
  assert.equal(out["674~f"], undefined); // promos that match no set stay without
});
