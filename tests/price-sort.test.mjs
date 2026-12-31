// The Cards screen's price order. Run with: node --test tests/*.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { priceOrder, sortVersions, listByPrice, versionTile, anyFilter, sortRow } from "../js/price-sort.js";
import { MtgDb } from "../js/mtg-logic.js";

const cards = [["a", 5, 7], ["b", 20, null], ["c", null, 6], ["d", 0.1, 0.2], ["e", 12.5, 30], ["f", 5, 1], ["g", null, 0]].map(([n, eur, usd]) => ({ n, p: [eur, usd] }));
const db = {};
const run = (sort, src = "cm") => { const r = listByPrice(cards, { sort }, src, { db, all: () => cards, keep: () => true }); return [r.list.map((c) => c.n).join(""), r.on]; };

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
  assert.ok(!sortRow({ q: "", sort: "high", limit: 60 }, "off").sort.includes("<select"));
});

test("Clear filters shows with any filter, but not for an order alone", () => {
  const none = { q: "", cols: [], colors: new Set(), owned: false, sort: "", limit: 180 };
  assert.ok(!anyFilter(none) && !anyFilter({ ...none, sort: "high" }));
  for (const x of [{ q: "a" }, { cols: ["R"] }, { colors: new Set("R") }, { owned: true }, { in: "name" }]) assert.ok(anyFilter({ ...none, ...x }));
  assert.equal(sortRow({ ...none, sort: "high" }, "cm").clear, "");
  const { sort, clear } = sortRow({ ...none, q: "a", sort: "low" }, "tcg"), html = sort + clear;
  assert.ok(html.includes("cardsClear") && html.includes('value="low" selected') && !html.includes("style="));
});

test("every game's Cards screen has the Sort menu, and starts in the default order", () => {
  for (const g of ["app", "mtg", "fab", "sorcery", "onepiece", "pokemon", "cyberpunk", "lorcana"]) {
    const s = readFileSync(new URL(`../js/${g}.js`, import.meta.url), "utf8");
    assert.ok(s.includes("${cardsControls({ f, src: S.prefs.priceSrc") && s.includes("listByPrice(list, f, S.prefs.priceSrc") && s.includes("shown.map(verTile)".replace("shown", g === "app" ? "shownList" : "shown")) && s.includes('sort: ""'), g);
    if (g !== "app") assert.ok(s.includes("clearCards, cards: () =>"), g);
  }
});

test("the filters pick from the sorted versions, which are read and sorted once per game data", () => {
  let reads = 0; const mine = {}, all = () => { reads++; return cards; };
  const get = (sort, keep, token) => listByPrice([], { sort }, "cm", { db: mine, token, all, keep }).list.map((c) => c.n).join("");
  assert.equal(get("high", (v) => "ade".includes(v.n)), "ead");
  assert.equal(get("low", (v) => "ade".includes(v.n)), "dae");
  assert.equal(reads, 1);
  get("low", () => true, {}); assert.equal(reads, 2, "new prices are read again");
  assert.equal(sortVersions(cards, "high", "cm").length, cards.length);
});

test("a version's tile opens that version, and its texts are escaped", () => {
  const html = versionTile({ act: "openCard", id: 'a"b', pic: "<i></i>", badge: "", name: "<b>", line: ["Hyperspace", "", "ASH 317"], own: 2 });
  assert.ok(html.includes('data-act="openCard" data-id="a&quot;b"') && html.includes("&lt;b&gt;") && html.includes("own 2") && html.includes("Hyperspace · ASH 317"));
});

test("Magic: every printing and finish is a version, with its own price", () => {
  const card = (name, keys, def) => [name, "", 1, "Creature", "", "", "", "", 0, keys, "img", def];
  const m = new MtgDb({ formats: [], cards: [card("One", ["aaa:1", "bbb:1"], "bbb:1"), card("Two", ["aaa:2"], null)] }, [["bbb", "B", "2026-01-01", "core", 1], ["aaa", "A", "2025-01-01", "core", 2]]);
  m.setVerPrices({ v: { aaa: { 1: ["nfe", 1, 2, 3, 4, 5] }, bbb: { 1: ["f", null, null, null, 9] } } });
  assert.deepEqual(m.allVersions().map((v) => [v.c.name, v.k, ...v.p]), [["One", "aaa:1", 1, 2], ["One", "aaa:1:f", 3, 4], ["One", "aaa:1:e", null, 5], ["One", "bbb:1:f", null, 9], ["Two", "aaa:2", null, null]]);
});

test("Magic build: every printing's prices, empty ends left off", () => {
  const py = `import sys,json; sys.path.insert(0, sys.argv[1]); import build_mtg as b
r = lambda n, fin, usd, uf, ue, eur, ef: [n, 0, "c", fin, usd, uf, ue, eur, ef]
print(json.dumps(b.version_prices({"a":[r("1","nf",1,2,None,3,4),r("2","n",None,None,None,5,None),r("3","f",None,None,None,None,None)],"b":[r("1","e",None,None,7,None,None)]})))`;
  const out = execFileSync("python3", ["-B", "-c", py, new URL("../tools", import.meta.url).pathname], { encoding: "utf8" });
  assert.deepEqual(JSON.parse(out), { a: { 1: ["nf", 3, 1, 4, 2], 2: ["n", 5], 3: ["f"] }, b: { 1: ["e", null, null, null, null, 7] } });
});
