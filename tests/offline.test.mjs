import { test } from "node:test";
import assert from "node:assert/strict";
import { estimate, sizeText, toRemove } from "../js/offline.js";

test("offline size estimate uses each picture server's average", () => {
  const swu = "https://cdn.swu-db.com/images/cards/LOF/003.png", mtg = "https://cards.scryfall.io/normal/front/b/0/x.jpg";
  assert.equal(estimate([swu, mtg]), 260e3 + 92e3);
  assert.equal(estimate([], ["mtg/cards.json", "mtg/sets/blb.json"]), 11.8e6 + 20e3);
  assert.equal(sizeText(35e6), "35 MB");
  assert.equal(sizeText(3.4e6), "3.4 MB");
  assert.equal(sizeText(2.8e9), "2.8 GB");
  assert.equal(sizeText(400), "1 KB");
});

test("removing an offline copy keeps pictures another saved item uses", () => {
  assert.deepEqual(toRemove(["a", "b", "c"], [["b"], ["x", "c"]]), ["a"]);
  assert.deepEqual(toRemove(["a"], []), ["a"]);
});
