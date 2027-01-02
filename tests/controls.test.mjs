// The rows, menus and sorting that all eight games share (js/controls.js and each game's FITS, filterMenus and SORT_MODES).
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { menusFit, menusFor, menusOn, menuGrid, binderControls, cardsControls, filtersPanel, pickedFilters, dropFilter, findCards, addCardsModal, formatChips } from "../js/controls.js";
import { slotValue } from "../js/price-sort.js";
import * as SW from "../js/logic.js";
import * as MT from "../js/mtg-logic.js";
import * as FA from "../js/fab-logic.js";
import * as SO from "../js/sorcery-logic.js";
import * as OP from "../js/onepiece-logic.js";
import * as PK from "../js/pokemon-logic.js";
import * as CY from "../js/cyberpunk-logic.js";
import * as LO from "../js/lorcana-logic.js";

const J = (f) => JSON.parse(readFileSync(new URL(`./fixtures/${f}-cards.json`, import.meta.url)));
const read = (f) => readFileSync(new URL(`../js/${f}.js`, import.meta.url), "utf8");
const GAMES = { mtg: MT, fab: FA, sorcery: SO, onepiece: OP, pokemon: PK, cyberpunk: CY, lorcana: LO };
const mtg = new MT.MtgDb({ formats: ["standard"], cards: [
  ["Bolt", "{R}", 1, "Instant", "", "R", "R", "l", 0, ["new:1", "old:5"], "a", "new:1", "cu"],
  ["Legend", "{4}{R}", 5, "Legendary Creature", "", "R", "R", "n", 0, ["new:2"], "b", "new:2", "m"]] },
  [["new", "New", "2026-01-01", "expansion", 2], ["old", "Old", "1999-01-01", "expansion", 1]]);
const DBS = { mtg, sorcery: new SO.SorceryDb(J("sorcery")), onepiece: new OP.OnePieceDb(J("onepiece")), pokemon: new PK.PokemonDb(J("pokemon").cards),
  cyberpunk: new CY.CyberpunkDb(J("cyberpunk")), lorcana: new LO.LorcanaDb(J("lorcana")),
  fab: new FA.FabDb({ sets: [["TST", "Test", "2026"], ["OLD", "Old", "2020"]], cards: [
    ["Swing", 1, "1", "4", "3", null, null, "Warrior Action", "", "Warrior", "", 0, [["TST002.NS", "C", "b", null, "x"], ["OLD010.NC", "L", "c", null, "x"]], "llll", ""],
    ["Block", 3, "0", null, "4", null, null, "Generic Defense Reaction", "", "Generic", "", 0, [["TST003.NS", "R", "d", null, "x"]], "bnll", ""]] }) };

test("set and rarity have to fit the same printing of a card", () => {
  const tests = { card: { type: (c, v) => c.type === v }, print: { set: (p, v) => p.set === v, rarity: (p, v) => p.rarity === v } };
  const card = { type: "Unit" }, prints = [{ set: "A", rarity: "C" }, { set: "B", rarity: "R" }];
  assert.ok(menusFit(tests, { set: "A", rarity: "C", type: "Unit" }, card, prints));
  assert.ok(!menusFit(tests, { set: "A", rarity: "R" }, card, prints));
  assert.ok(!menusFit(tests, { type: "Event" }, card, prints));
  assert.ok(menusFit(tests, {}, card, []) && menusFit(tests, undefined, card, []));
  assert.equal(menusOn({ set: "A", rarity: "" }), 1);
  assert.ok(!MT.cardMatches(mtg.cards[0], { q: "", colors: new Set(), set: "old", rarity: "c" }, new Map(), mtg));
  assert.ok(MT.cardMatches(mtg.cards[0], { q: "", colors: new Set(), set: "old", rarity: "u" }, new Map(), mtg));
});

test("a binder's menus offer only what it holds, and keep what is picked", () => {
  const tests = { card: {}, print: { set: (p, v) => p.set === v } }, menus = [{ k: "set", label: "Set", all: "All sets", opts: [["A", "a"], ["B", "b"], ["C", "c"]] }];
  assert.deepEqual(menusFor(menus, tests, [{ card: {}, print: { set: "B" } }], { set: "C" })[0].opts.map((o) => o[0]), ["B", "C"]);
  const g = menusFor([{ k: "set", label: "Set", all: "All", groups: [{ label: "2026", opts: [["A", "a"]] }, { label: "2025", opts: [["B", "b"]] }] }], tests, [{ card: {}, print: { set: "B" } }], {});
  assert.deepEqual(g[0].groups.map((y) => y.label), ["2025"]);
});

test("every game has the same menus first, in the same order, and each offers something that fits a card", () => {
  for (const [g, L] of Object.entries(GAMES)) {
    const db = DBS[g], menus = L.filterMenus(db), keys = menus.map((m) => m.k);
    const common = ["set", "type", "kind", "rarity", "format"].filter((k) => keys.includes(k));
    assert.equal(keys[0], "set", g); assert.ok(keys.includes("rarity"), g);
    assert.ok(common.every((k, i) => !i || keys.indexOf(common[i - 1]) < keys.indexOf(k)), `${g}: ${keys}`);
    for (const m of menus) { assert.ok(L.FITS.card[m.k] || L.FITS.print[m.k], `${g} ${m.k} has a rule`); assert.ok((m.opts || m.groups.flatMap((y) => y.opts)).length, `${g} ${m.k} has choices`); }
  }
  assert.ok(!MT.filterMenus(new MT.MtgDb({ formats: [], cards: [["Bolt", "{R}", 1, "Instant", "", "R", "R", "", 0, ["new:1"], "a", "new:1"]] }, [["new", "New", "2026-01-01", "x", 1]])).some((m) => m.k === "rarity"), "Magic data without rarities: no rarity menu");
});

test("every game sorts a binder by the same choices in the same words", () => {
  for (const [g, L] of Object.entries({ swu: SW, ...GAMES })) {
    const m = L.SORT_MODES;
    assert.equal(m.NAME, "Name", g); assert.equal(m.VALUE, "Price, high first", g); assert.equal(m.MANUAL, "My own order", g);
    assert.equal(m.COST, g === "pokemon" ? undefined : "Cost, low first", g);
  }
  const ids = (L, db, mode) => L.sortSlots(db.cards.map((c, i) => ({ id: c.def, pos: i })), mode, db).map((s) => db.cardOf(s.id).name);
  assert.deepEqual(ids(MT, mtg, "COST"), ["Bolt", "Legend"]);
  assert.deepEqual(ids(FA, DBS.fab, "COST"), ["Block", "Swing"]);
  const lo = ids(LO, DBS.lorcana, "COST").map((n) => DBS.lorcana.cards.find((c) => c.name === n).cost ?? 0);
  assert.deepEqual(lo, [...lo].sort((a, b) => a - b));
});

test("Price, high first goes by the picked source, then the other one, then last", () => {
  const p = { a: [5, 1], b: [null, 9], c: [null, null], d: [2, null] }, db = (priceSrc) => ({ priceSrc, price: (id) => p[id] });
  const order = (d) => Object.keys(p).sort((x, y) => slotValue(d, y) - slotValue(d, x)).join("");
  assert.equal(order(db("cm")), "badc"); assert.equal(order(db("tcg")), "bdac");
  assert.equal(slotValue(db("tcg"), "c"), -1);
});

test("the rows: + Add cards and Filters in a binder, menus only when open, texts escaped", () => {
  const base = { p: "op", sorts: { NAME: "Name" }, sort: "NAME", price: "", circles: "<i>dots</i>", menus: () => [{ k: "set", label: "Set", all: "All sets", opts: [["A", "<A>"]] }] };
  const shut = binderControls({ ...base, view: {} });
  assert.match(shut, /data-act="addCards"/); assert.match(shut, /data-change="opBinderSort"/); assert.doesNotMatch(shut, /fgrid|Clear filters/);
  const open = binderControls({ ...base, view: { fopen: true, f: { set: "A" }, q: '"><b>' } });
  assert.match(open, /Filters 1/); assert.match(open, /&lt;A&gt;/); assert.match(open, /Clear filters/); assert.doesNotMatch(open, /"><b>/);
  assert.match(menuGrid(base.menus(), { set: "A" }, "cardsMenu"), /value="A" selected/);
  assert.match(formatChips({ a: { name: "Long", short: "S<" }, b: { name: "B" } }, { fmt: "b" }), /data-k="a">S&lt;<[\s\S]*chip on"[^>]*data-k="b">B</);
  assert.match(addCardsModal({ q: "", hint: "h", rows: [] }), /No cards found/);
  assert.match(addCardsModal({ q: "", hint: "h", rows: [] }), /goes in this binder/);
  assert.match(addCardsModal({ q: "", hint: "h", rows: [], wish: true }), /Wish list row/);
});

test("the Cards screen shows one Filters button and what is picked; the panel holds the rest", () => {
  const menus = [{ k: "set", label: "Set", all: "All sets", groups: [{ label: "2026", opts: [["A", "<A>"]] }] }, { k: "type", label: "Type", all: "All types", opts: [["U", "Unit"]] }];
  const base = { src: "cm", price: "<select data-change=\"priceSrc\"></select>", hint: "Search it", qAct: "xQ", circles: "<i>dots</i>", menus, count: "12 cards" };
  const none = { q: "", set: "", type: "", cols: [], owned: false, sort: "" }, plain = cardsControls({ ...base, f: none });
  assert.equal((plain.match(/<select/g) || []).length, 1, "only the order is a menu on the screen itself");
  assert.match(plain, />Filters</); assert.doesNotMatch(plain, /cardsDrop|cardsClear/); assert.match(plain, /dots[\s\S]*12 cards/);
  const f = { ...none, set: "A", owned: true, in: "text", attrs: ["Slash", "Wisdom"], q: '"><b>' }, marks = { k: "attrs", label: "Attribute", row: "<u>marks</u>" };
  const html = cardsControls({ ...base, f, marks });
  assert.match(html, /chip flt on"[\s\S]*Filters 5/); assert.match(html, /&lt;A&gt;/); assert.doesNotMatch(html, /"><b>|<A>/); assert.match(html, /placeholder="Search rules text"/); assert.match(html, /cardsClear/);
  assert.match(html, /data-k="attrs" data-v="Slash"/);
  const panel = filtersPanel();
  for (const x of [/marks/, /data-k="set"/, /data-k="type"/, /data-k="in"[\s\S]*value="text" selected/, /data-change="cardsOwned" checked/, /priceSrc/, /Show 12 cards/, /Clear all/]) assert.match(panel, x);
  assert.doesNotMatch(html + panel, /style=/);
  for (const [k, , one] of pickedFilters({ ...base, f, marks })) dropFilter(f, k, one ? f[k][0] : undefined);
  assert.deepEqual({ ...f, q: "" }, { ...none, in: "", attrs: [] });
  cardsControls({ ...base, f: none, count: "Loading prices…" }); assert.match(filtersPanel(), />Done</);
});

test("every filter a game's Cards screen has is in its menus, its circles or the panel", () => {
  for (const g of ["app", "mtg", "fab", "sorcery", "onepiece", "pokemon", "cyberpunk", "lorcana"]) {
    const s = read(g), call = s.slice(s.indexOf("${cardsControls({ f"), s.indexOf('<div class="grid">', s.indexOf("${cardsControls({ f")));
    for (const part of ["price: priceSwitch()", "menus: ", "circles: ", "hint: ", "qAct: ", "count: "]) assert.ok(call.includes(part), `${g}: ${part}`);
    assert.ok(read(g).includes(call.match(/qAct: "(\w+)"/)[1] + ": (v) =>"), g);
  }
});

test("+ Add cards finds the exact name first, then names that start with it, then the rest", () => {
  const cards = ["great elsa", "elsa's sword", "elsa", "olaf"].map((lname) => ({ lname }));
  assert.deepEqual(findCards(cards, "elsa", { fits: () => false }).map((c) => c.lname), ["elsa", "elsa's sword", "great elsa"]);
  assert.deepEqual(findCards(cards, "7", { fits: () => false, num: (c) => c.lname === "olaf" }).map((c) => c.lname), ["olaf"]);
  assert.equal(findCards(cards, "", { fits: () => true, limit: 2 }).length, 2);
});

test("every game's deck menu has the same entries in the same order", () => {
  for (const [f, act, name] of [["app", "deckMenu"], ["mtg", "mDeckMenu"], ["fab", "fDeckMenu"], ["sorcery", "soDeckMenu"], ["onepiece", "opDeckMenu"], ["pokemon", "pkDeckMenu"], ["cyberpunk", "cpDeckMenu"], ["lorcana", "lcDeckMenu"]]) {
    const line = read(f).split("\n").find((l) => l.trim().startsWith(`${act}: (el) => openMenu`));
    const items = [...line.matchAll(/\["([^"]+)", "\w+"/g)].map((m) => m[1].replace(/^Copy deck.*/, "Copy"));
    assert.deepEqual(items, [...(f === "cyberpunk" ? [] : ["Change format"]), "Copy", "Download ›", "Bling up", "Add cards to collection", "Save for offline", "Rename", "Delete deck"], f);
  }
});

test("the Magic build writes one rarity letter per printing, in the printings' order", () => {
  const dir = mkdtempSync(join(tmpdir(), "mtg-"));
  try {
    // the build refuses a list that looks incomplete, so three printings each of 20,000 made-up cards
    const py = `import sys, json, os
sys.path.insert(0, sys.argv[1]); import build_mtg as b
d = sys.argv[2]; b.OUT = os.path.join(d, "mtg")
card = lambda i, s, r: {"id": f"{s}{i}", "oracle_id": f"o{i}", "name": f"Card {i}", "lang": "en", "set": s, "set_name": s, "set_type": "expansion", "released_at": "2026-01-01", "collector_number": str(i), "rarity": r, "finishes": ["nonfoil"], "prices": {}, "legalities": {}, "colors": [], "color_identity": [], "type_line": "Instant", "cmc": 1, "border_color": "black", "image_uris": {"normal": "https://cards.scryfall.io/normal/front/a/b/x.jpg?1"}}
with open(os.path.join(d, "in.json"), "w") as f:
    for s, r in (("one", "common"), ("two", "mythic"), ("tre", "special")):
        for i in range(20000): f.write(json.dumps(card(i, s, r)) + "\\n")
b.main(os.path.join(d, "in.json"))`;
    execFileSync("python3", ["-B", "-c", py, new URL("../tools", import.meta.url).pathname, dir], { encoding: "utf8" });
    const { cards } = JSON.parse(readFileSync(join(dir, "mtg/cards.json"), "utf8")), of = { one: "c", two: "m", tre: "s" };
    assert.ok(cards.every((c) => c[12] === c[9].map((k) => of[k.split(":")[0]]).join("") && c[12].length === 3));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
