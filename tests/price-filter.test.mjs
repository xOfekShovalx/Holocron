// The Cards screen's price filter. Run with: node --test tests/*.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { cents, priceLimits, filterByPrice, anyFilter, priceRow, unpricedNote } from "../js/price-filter.js";
import { MtgDb } from "../js/mtg-logic.js";

const cards = [["a", 5, 7], ["b", 20, null], ["c", null, 6], ["d", 0.1, 0.2], ["e", 12.5, 30], ["f", 5, 1]].map(([n, eur, usd]) => ({ n, p: [eur, usd] }));
const run = (f, src = "cm") => { const r = filterByPrice(cards, f, src, (c) => c.p); return [r.list.map((c) => c.n).join(""), r.unpriced, r.on]; };

test("typed prices: decimal comma or point, thousands, signs and nonsense", () => {
  for (const [t, v] of [["5", 500], ["1,50", 150], ["1.5", 150], [".5", 50], ["5.", 500], ["0", 0], ["€ 20", 2000], ["1,000", 100000], ["1.000", 100000], ["1.234,50", 123450], ["1,234.50", 123450], ["0.29", 29], ["", null], ["abc", null], [".", null], [undefined, null]])
    assert.equal(cents(t), v, String(t));
});

test("both ends count, most expensive first, ties keep their order", () => {
  assert.deepEqual(run({ hi: "20", lo: "5" }), ["beaf", 1, true]);
  assert.deepEqual(run({ hi: "", lo: "10" }), ["be", 1, true]);
  assert.deepEqual(run({ hi: "5", lo: "" }), ["afd", 1, true]);
  assert.deepEqual(run({ hi: "0.1", lo: "" }), ["d", 1, true]);
});

test("limits typed the wrong way round swap", () => {
  assert.deepEqual(priceLimits({ hi: "5", lo: "20" }, "cm"), { lo: 500, hi: 2000 });
  assert.deepEqual(run({ hi: "5", lo: "20" }), run({ hi: "20", lo: "5" }));
});

test("only the picked source counts: a card without that price is left out, never compared in the other currency", () => {
  assert.deepEqual(run({ hi: "", lo: "5" }, "tcg"), ["eac", 1, true]);
  assert.equal(unpricedNote({ unpriced: 1421 }, "cm"), " · 1,421 without a € price");
  assert.equal(unpricedNote({ unpriced: 0 }, "tcg"), "");
});

test("prices off, or no limit: the list stays as it was", () => {
  assert.deepEqual(run({ hi: "20", lo: "5" }, "off"), ["abcdef", 0, false]);
  assert.deepEqual(run({ hi: "", lo: "" }), ["abcdef", 0, false]);
  assert.equal(priceRow({ q: "", hi: "20", lo: "", limit: 60 }, "off"), "");
});

test("Clear filters shows with any filter, and typed text is escaped", () => {
  const none = { q: "", cols: [], colors: new Set(), owned: false, hi: "", lo: "", limit: 180 };
  assert.ok(!anyFilter(none, "cm"));
  for (const x of [{ q: "a" }, { cols: ["R"] }, { colors: new Set("R") }, { owned: true }, { hi: "3" }, { in: "name" }]) assert.ok(anyFilter({ ...none, ...x }, "cm"));
  assert.ok(!priceRow(none, "cm").includes("cardsClear"));
  const html = priceRow({ ...none, hi: '"><b>' }, "tcg");
  assert.ok(html.includes("cardsClear") && html.includes("&quot;&gt;&lt;b&gt;") && html.includes("$") && !html.includes("style="));
  assert.ok(html.indexOf("cardsHi") < html.indexOf("cardsLo"), "the highest price comes first");
});

test("every game's Cards screen has the price row, and its filters start with both limits empty", () => {
  for (const g of ["app", "mtg", "fab", "sorcery", "onepiece", "pokemon", "cyberpunk", "lorcana"]) {
    const s = readFileSync(new URL(`../js/${g}.js`, import.meta.url), "utf8");
    assert.ok(s.includes("${priceRow(f, S.prefs.priceSrc)}") && s.includes("filterByPrice(list, f, S.prefs.priceSrc") && s.includes('hi: "", lo: ""'), g);
    if (g !== "app") assert.ok(s.includes("clearCards, cards: () =>"), g);
  }
});

test("Magic: a tile's price comes from the price list until its set file is loaded", async () => {
  const card = (name, keys, def) => [name, "", 1, "Creature", "", "", "", "", 0, keys, "img", def];
  const db = new MtgDb({ formats: [], cards: [card("One", ["aaa:1", "bbb:1"], "bbb:1"), card("Two", ["aaa:2"], null)] }, [["bbb", "B", "2026-01-01", "core", 1], ["aaa", "A", "2025-01-01", "core", 2]]);
  const [one, two] = db.cards;
  assert.deepEqual(db.defPrice(one), [null, null]);
  db.setDefPrices({ p: { "bbb:1": [1.5, null], "aaa:2": [3, 4] } });
  assert.deepEqual([db.defPrice(one), db.defPrice(two)], [[1.5, null], [3, 4]]);
  await db.load("bbb", async () => [["1", 0, "c", "n", 9, null, null, 8, null, "img", null, "", ""]]);
  assert.deepEqual(db.defPrice(one), [8, 9]);
});

test("Magic build: one price per card, for the printing its tile shows", () => {
  const py = `import sys,json; sys.path.insert(0, sys.argv[1]); import build_mtg as b
c = lambda keys, d: [0]*9 + [keys, None, d]
r = lambda n, usd, eur: [n, 0, "c", "n", usd, 99, 99, eur, 99]
print(json.dumps(b.default_prices([c(["a:1","b:1"],"b:1"), c(["a:2"],None), c(["a:3"],"a:3")], {"a":[r("1",1,2),r("2",None,4),r("3",None,None)],"b":[r("1",5,6)]})))`;
  const out = execFileSync("python3", ["-B", "-c", py, new URL("../tools", import.meta.url).pathname], { encoding: "utf8" });
  assert.deepEqual(JSON.parse(out), { "b:1": [6, 5], "a:2": [4, null] });
});
