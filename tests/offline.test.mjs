import { test } from "node:test";
import assert from "node:assert/strict";
import { estimate, sizeText, toRemove, smallUrl } from "../js/offline.js";

test("offline size estimate uses each picture server's average", () => {
  const swu = "https://cdn.swu-db.com/images/cards/LOF/003.png", mtg = "https://cards.scryfall.io/normal/front/b/0/x.jpg";
  assert.equal(estimate([swu, mtg]), 54e3 + 71e3);
  assert.equal(estimate([], ["mtg/cards.json", "mtg/sets/blb.json"]), 3.8e6 + 8e3);
  assert.equal(smallUrl(swu), "https://wsrv.nl/?url=https%3A%2F%2Fcdn.swu-db.com%2Fimages%2Fcards%2FLOF%2F003.png&w=680&h=680&fit=inside&output=webp&q=80");
  assert.equal(sizeText(35e6), "35 MB");
  assert.equal(sizeText(3.4e6), "3.4 MB");
  assert.equal(sizeText(2.8e9), "2.8 GB");
  assert.equal(sizeText(400), "1 KB");
});

test("removing an offline copy keeps pictures another saved item uses", () => {
  assert.deepEqual(toRemove(["a", "b", "c"], [["b"], ["x", "c"]]), ["a"]);
  assert.deepEqual(toRemove(["a"], []), ["a"]);
});
