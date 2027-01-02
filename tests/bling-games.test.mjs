// "Bling up", "Bling to get" and "+ Add to collection" in the seven games besides Star Wars, and the Shop's two shops.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { LOOKS, LOOK_TEXT, PARTS, bestFirst, blingDeck, blingToGet, deckEntries, mtgLook, wholeDeck } from "../js/bling.js";
import { blingPanel, bothTotals, cardLinks, shopPanel, tcgplayerUrl } from "../js/shop.js";

const GAMES = ["mtg", "fab", "sorcery", "onepiece", "pokemon", "cyberpunk", "lorcana"];
// one made-up game: card A has a plain, a foil and a special version, B a plain and a foil, C only a plain one
const V = { a1: ["A", 0, 1, "s1"], a2: ["A", 2, 3, "s1"], a3: ["A", 9, 50, "s2"], ax: ["A", 12, 900, "s2", true], b1: ["B", 0, 1, "s1"], b2: ["B", 2, 2, "s2"], b3: ["B", 2, 1, "s2"], c1: ["C", 0, 1, "s1"] };
const ad = {
  cardId: (k) => V[k]?.[0] ?? null, name: (k) => V[k]?.[0] || k, look: (k) => V[k][1],
  versions: (k, own) => bestFirst(Object.entries(V).filter(([, v]) => v[0] === V[k][0]).map(([key, [, look, price, set, prize]]) => ({ key, look, price, set, prize: !!prize })), k, own).map((v) => v.key),
};
const parts = { ones: ["leader"], lists: ["two"], maps: ["cards", "side"] };

test("the best version of all, never a prize card, the cheapest among equals", () => {
  const d = { id: 7, leader: "a1", two: ["b1"], cards: { a1: 2, a2: 1, c1: 3, gone: 1 }, side: { b2: 1 } };
  const { deck, changes } = blingDeck(d, parts, ad);
  assert.deepEqual(deck, { id: 7, leader: "a3", two: ["b3"], cards: { a3: 3, c1: 3, gone: 1 }, side: { b2: 1 } }); // b2 looks as good as b3 and stays
  assert.deepEqual(changes, [{ name: "A", from: ["a1"], to: [["a3", 1]] }, { name: "B", from: ["b1"], to: [["b3", 1]] }, { name: "A", from: ["a1", "a2"], to: [["a3", 3]] }]);
  assert.equal(d.leader, "a1"); // the deck given isn't touched
});

test("only owned: the best copies go first, each copy is used once, the rest stays", () => {
  const { deck } = blingDeck({ leader: "a1", cards: { a1: 3 }, side: { b1: 2 } }, parts, ad, { a3: 1, a2: 1, b2: 1 }, true);
  assert.deepEqual(deck, { leader: "a3", cards: { a2: 1, a1: 2 }, side: { b2: 1, b1: 1 } });
  assert.deepEqual(blingDeck({ leader: "a1", cards: {} }, parts, ad, { ax: 1 }, true).deck.leader, "ax"); // a prize card you own counts
  assert.deepEqual(blingDeck({ cards: { a1: 3, b1: 1 } }, parts, ad, {}, true).changes, []);
});

test("bling to get: special versions in the decks that aren't owned, of cards owned in another version", () => {
  const entries = deckEntries({ leader: "a3", cards: { b2: 2, c1: 1 } }, parts);
  assert.deepEqual(blingToGet(entries, ad, { a1: 1, b1: 2 }), [{ key: "a3", n: 1 }, { key: "b2", n: 2 }]);
  assert.deepEqual(blingToGet(entries, ad, { a1: 1, b1: 1, b2: 1 }), [{ key: "a3", n: 1 }, { key: "b2", n: 1 }]);
  assert.deepEqual(blingToGet(entries, ad, { b1: 1 }), []); // missing cards belong to the shopping list
});

test("the whole deck, every part of it, copies added up", () => {
  assert.deepEqual(wholeDeck({ leader: "a1", two: ["b1"], cards: { a1: 2, c1: 1 }, side: { c1: 1 } }, parts), [{ key: "a1", n: 3 }, { key: "b1", n: 1 }, { key: "c1", n: 2 }]);
});

test("each game's own order of looks", () => {
  const order = (g, list) => { const v = list.map((p) => LOOKS[g](p).look); assert.ok(v.every((x, i) => !i || v[i - 1] > x), `${g} ${v}`); };
  order("mtg", [{ version: "Borderless Galaxy foil", finish: "f" }, { version: "Showcase", finish: "f" }, { version: "Extended art", finish: "f" }, { version: "Showcase", finish: "n" }, { version: "Full art", finish: "n" }, { version: "", finish: "f" }, { version: "", finish: "n" }]);
  order("fab", [{ foil: "G" }, { foil: "C", arts: ["EA"] }, { foil: "C" }, { foil: "R", arts: ["FA"] }, { foil: "R" }, { foil: "S", arts: ["AA"] }, { foil: "S" }]);
  order("sorcery", [{ finish: "f", product: "Booster" }, { finish: "s", product: "BoxTopper" }, { finish: "s", product: "Booster" }]);
  order("onepiece", ["Manga", "SP", "Alternate Art", "Full Art", "Parallel"].map((version) => ({ version })).concat({ version: "", foil: true }, { version: "Reprint" }));
  order("pokemon", [{ rarity: "Special illustration rare", version: "Holo", foil: true }, { rarity: "Illustration rare", foil: true }, { rarity: "Secret Rare", foil: true }, { rarity: "Ultra Rare", foil: true }, { rarity: "Rare", version: "Holo", foil: true }, { rarity: "Rare", version: "Reverse Holo", foil: true }, { rarity: "Rare", version: "Normal" }]);
  order("cyberpunk", [{ version: "Iconic" }, { version: "Alternate art" }, { version: "", foil: true }, { version: "" }]);
  order("lorcana", ["Iconic", "Enchanted", "Epic", "Promo · Alternate Art"].map((version) => ({ version })).concat({ version: "", foil: true }, { version: "Promo" }));
  for (const [g, p] of [["mtg", { version: "Serialized Borderless", finish: "f" }], ["onepiece", { version: "CS 2024 Event Pack Finalist" }], ["onepiece", { version: "Treasure Cup 2025" }], ["pokemon", { version: "Holo (Set Logo) (Staff)", foil: true }], ["cyberpunk", { version: "Brawl Champ" }], ["lorcana", { version: "Promo · Serial Numbered" }], ["sorcery", { finish: "f", product: "OrganizedPlay" }]]) assert.equal(LOOKS[g](p).prize, true, `${g} ${p.version}`);
  assert.equal(LOOKS.pokemon({ version: "Holo (Shadowless)", foil: true }).prize, false);
});

test("Magic's looks travel in the price list as letters and come back as the same words", () => {
  const py = `import sys, json
sys.path.insert(0, sys.argv[1]); import build_mtg as b
label = b.version_label({"promo_types": ["serialized", "textured"], "border_color": "borderless", "frame_effects": ["showcase", "extendedart"]})
row = lambda v, e: ["1", 0, "r", "nf", 1, 2, e, 3, 4, "img", None, v]
print(json.dumps([label, b.look_codes(label), b.version_prices({"s": [row(label, None)], "t": [row("", None)], "u": [row("", 9)]}), list(b.LOOKS)]))`;
  const [label, codes, prices, names] = JSON.parse(execFileSync("python3", ["-B", "-c", py, new URL("../tools", import.meta.url).pathname], { encoding: "utf8" }));
  assert.equal(mtgLook(codes), label);
  assert.deepEqual(prices, { s: { 1: ["nf", 3, 1, 4, 2, null, codes] }, t: { 1: ["nf", 3, 1, 4, 2] }, u: { 1: ["nf", 3, 1, 4, 2, 9] } });
  assert.equal(names.length, 13);
});

test("every game has Bling up on its deck page, Bling to get in its Shop, and both shops", () => {
  for (const g of GAMES) {
    const s = readFileSync(new URL(`../js/${g}.js`, import.meta.url), "utf8");
    for (const bit of ["${ICON.bling}", 'data-act="addMissing"', "blingSide({", "blingPanel(bling.toGet(", `shopPanel("${g}"`, `cardLinks("${g}"`, "adding, bling, missing, addMissing,"]) assert.ok(s.includes(bit), `${g}: ${bit}`);
    assert.ok(LOOKS[g] && LOOK_TEXT[g] && PARTS[g], g);
  }
});

test("the Shop's panel and the links: this game's pages, names escaped", () => {
  for (const g of ["swu", ...GAMES]) {
    const h = shopPanel(g, { count: "2 cards", total: "~€1.00 · $2.00", prices: "P.", copy: "x", none: false });
    assert.match(h, /cardmarket\.com\/en\/\w+\/Wants/); assert.ok(h.includes("https://www.tcgplayer.com/massentry") && !h.includes("undefined"), g);
    assert.ok(!cardLinks(g, `A & "B" <c>`).includes("<c>"));
  }
  assert.equal(tcgplayerUrl("fab", "Snatch", 123), "https://www.tcgplayer.com/product/123");
  assert.equal(tcgplayerUrl("sorcery", "Ring of Morrigan"), "https://www.tcgplayer.com/search/all/product?q=Ring%20of%20Morrigan&productLineName=sorcery-contested-realm");
  const money = (v, c) => (v == null ? "–" : (c === "EUR" ? "€" : "$") + v.toFixed(2));
  assert.equal(bothTotals([{ n: 2, price: [1, 2] }, { n: 1, price: [null, 5] }], money), "~€2.00 · $9.00");
  assert.equal(blingPanel([], {}), "");
});
