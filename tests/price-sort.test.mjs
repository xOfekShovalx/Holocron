// The Cards screen's price order. Run with: node --test tests/*.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { priceOrder, sortByPrice, anyFilter, sortRow } from "../js/price-sort.js";
import { MtgDb } from "../js/mtg-logic.js";

const cards = [["a", 5, 7], ["b", 20, null], ["c", null, 6], ["d", 0.1, 0.2], ["e", 12.5, 30], ["f", 5, 1], ["g", null, 0]].map(([n, eur, usd]) => ({ n, p: [eur, usd] }));
const run = (sort, src = "cm") => { const r = sortByPrice(cards, { sort }, src, (c) => c.p); return [r.list.map((c) => c.n).join(""), r.on]; };

test("high to low and low to high: ties keep their order, cards without a price go last both ways", () => {
  assert.deepEqual(run("high"), ["beafdcg", true]);
  assert.deepEqual(run("low"), ["dafebcg", true]);
});

test("only the picked source counts, and a price of 0 is a price", () => {
  assert.deepEqual(run("high", "tcg"), ["eacfdgb", true]);
  assert.deepEqual(run("low", "tcg"), ["gdfcaeb", true]);
});

test("prices off, the default order or an unknown one: the list stays as it was", () => {
  for (const [sort, src] of [["high", "off"], ["", "cm"], [undefined, "cm"], ["x", "tcg"]]) assert.deepEqual(run(sort, src), ["abcdefg", false]);
  assert.equal(priceOrder({ sort: "low" }, "off"), null);
  assert.equal(sortRow({ q: "", sort: "high", limit: 60 }, "off"), "");
});

test("Clear filters shows with any filter, but not for an order alone", () => {
  const none = { q: "", cols: [], colors: new Set(), owned: false, sort: "", limit: 180 };
  assert.ok(!anyFilter(none) && !anyFilter({ ...none, sort: "high" }));
  for (const x of [{ q: "a" }, { cols: ["R"] }, { colors: new Set("R") }, { owned: true }, { in: "name" }]) assert.ok(anyFilter({ ...none, ...x }));
  assert.ok(!sortRow({ ...none, sort: "high" }, "cm").includes("cardsClear"));
  const html = sortRow({ ...none, q: "a", sort: "low" }, "tcg");
  assert.ok(html.includes("cardsClear") && html.includes('value="low" selected') && !html.includes("style="));
});

test("every game's Cards screen has the Sort menu, and starts in the default order", () => {
  for (const g of ["app", "mtg", "fab", "sorcery", "onepiece", "pokemon", "cyberpunk", "lorcana"]) {
    const s = readFileSync(new URL(`../js/${g}.js`, import.meta.url), "utf8");
    assert.ok(s.includes("${sortRow(f, S.prefs.priceSrc)}") && s.includes("sortByPrice(list, f, S.prefs.priceSrc") && s.includes('sort: ""'), g);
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
