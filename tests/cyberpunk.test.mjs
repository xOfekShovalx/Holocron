// Cyberpunk TCG side. Run with: node --test tests/*.test.mjs
// Uses tests/fixtures/cyberpunk-cards.json, made by: python3 -I tools/build_cyberpunk.py tests/fixtures/cyberpunk-groups.json
// (cards as TCGplayer lists them; product numbers from 900000 to 939999 are made up).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import {
  CyberpunkDb, group, colourHit, cardMatches, sortSlots, layoutSlots, addToBinder, ownedByCard, encodeCyberpunk, decodeCyberpunk, checkCyberpunk,
  importCyberpunkCollection, findCard, findPrint, findSet, ramChip, RARITY_NAMES,
} from "../js/cyberpunk-logic.js";
import { parseCsv } from "../js/logic.js";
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
  assert.ok(colourHit(f, ["B", "R"]) && !colourHit(f, ["R"]) && colourHit(f, []));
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
  assert.deepEqual(m.tabs, ["cards", "binders"]);
  for (const k of ["resetFilters", "grading", "binderList", "collection", "reload", "refreshDb", "retry", "dragCtx", "listDragCtx", "main", "load"]) assert.equal(typeof m[k], "function", k);
  assert.ok(S.cy);
});
