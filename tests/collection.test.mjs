import { test } from "node:test";
import assert from "node:assert/strict";
import { completion, mostValuable } from "../js/collection.js";

const sets = [{ code: "B", name: "Newer" }, { code: "A", name: "Older" }, { code: "C", name: "Unowned" }];
const prints = [
  { id: "A_1", set: "A", card: "luke", main: true }, { id: "A_301", set: "A", card: "luke" },
  { id: "A_2", set: "A", card: "vader", main: true }, { id: "A_3", set: "A", card: "yoda", main: true },
  { id: "B_302", set: "B", card: "han" }, { id: "B_5", set: "B", card: "han", main: true }, { id: "B_9", set: "B", card: "luke", main: true },
  { id: "C_1", set: "C", card: "leia", main: true },
];

test("set completion: any printing in the set counts, reprints elsewhere don't, unowned sets are left out", () => {
  const r = completion(sets, prints, new Set(["A_301", "B_302"]));
  assert.deepEqual(r.map((s) => [s.code, s.have, s.total]), [["B", 1, 2], ["A", 1, 3]]);
  assert.deepEqual(r[0].missing, ["B_9"]); // owning Luke in set A doesn't fill set B
  assert.deepEqual(r[1].missing, ["A_2", "A_3"]);
});

test("set completion: a missing card shows its main printing even when a variant comes first", () => {
  const r = completion(sets, prints, new Set(["B_9"]));
  assert.deepEqual(r[0].missing, ["B_5"]);
});

test("most valuable: one copy's price, all binders together, no prices left out", () => {
  const binders = [{ slots: [{ id: "x", qty: 1 }, { id: "y", qty: 4 }] }, { slots: [{ id: "x", qty: 2 }, { id: "z", qty: 1 }] }];
  const price = { x: 10, y: 3, z: null };
  const r = mostValuable(binders, (id) => price[id], 10);
  assert.deepEqual(r, [{ id: "x", qty: 3, v: 10 }, { id: "y", qty: 4, v: 3 }]);
  assert.equal(mostValuable(binders, (id) => price[id], 1).length, 1);
});
