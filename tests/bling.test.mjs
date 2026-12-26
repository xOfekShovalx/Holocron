import { test } from "node:test";
import assert from "node:assert/strict";
import { blingUp, blingNeeds } from "../js/logic.js";

// two cards, each in several versions; identity = name
const C = (id, name, variant, set = "LOF") => ({ id, set, fullName: name, identity: name.toLowerCase(), variant });
const cards = [
  C("L1", "Ahsoka", "Normal"), C("L1H", "Ahsoka", "Hyperspace"), C("L1S", "Ahsoka", "Showcase"),
  C("A1", "Loth-Wolf", "Normal"), C("A1F", "Loth-Wolf", "Foil"), C("A1H", "Loth-Wolf", "Hyperspace"), C("A1HF", "Loth-Wolf", "Hyperspace Foil"),
  C("B1", "Temple", "Normal"),
  C("Y1", "Yaddle", "Normal"), C("Y1P", "Yaddle", "Prestige"), C("Y1PS", "Yaddle", "Prestige Serialized"),
];
const byId = new Map(cards.map((c) => [c.id, c]));
const printings = (c) => cards.filter((x) => x.identity === c.identity);
const deck = { id: 1, name: "D", leader: "L1", base: "B1", cards: { A1: 3 }, side: {} };

test("bling up picks the best version of all: Showcase leader, Hyperspace Foil copies", () => {
  const { deck: d, changes } = blingUp(deck, byId, printings, {}, false);
  assert.equal(d.leader, "L1S");
  assert.equal(d.base, "B1"); // only a Normal exists: unchanged
  assert.deepEqual(d.cards, { A1HF: 3 });
  assert.equal(changes.length, 2);
});

test("only owned: best owned copies first, the rest stays as it was", () => {
  const owned = { A1F: 1, A1H: 1, L1H: 1 };
  const { deck: d } = blingUp(deck, byId, printings, owned, true);
  assert.equal(d.leader, "L1H");
  assert.deepEqual(d.cards, { A1F: 1, A1H: 1, A1: 1 }); // Foil ranks above Hyperspace; the third copy isn't owned in any version
});

test("only owned shares copies between main deck and sideboard", () => {
  const d0 = { ...deck, cards: { A1: 1 }, side: { A1: 1 } };
  const { deck: d } = blingUp(d0, byId, printings, { A1HF: 1 }, true);
  assert.deepEqual(d.cards, { A1HF: 1 });
  assert.deepEqual(d.side, { A1: 1 });
});

test("nothing to bling: no changes, unknown ids kept", () => {
  const d0 = { ...deck, leader: "L1S", cards: { A1HF: 2, ZZZ: 1 } };
  const { deck: d, changes } = blingUp(d0, byId, printings, {}, false);
  assert.deepEqual(d.cards, { A1HF: 2, ZZZ: 1 });
  assert.equal(changes.length, 0);
});

test("bling to get: fancy versions not owned, only for cards owned in another version", () => {
  const owned = { A1: 3, L1: 1 };
  const needs = blingNeeds([{ A1HF: 2, A1: 1, L1S: 1, B1: 1 }], owned, byId);
  assert.deepEqual(needs.map((n) => [n.card.id, n.n]), [["L1S", 1], ["A1HF", 2]]);
  // a card not owned at all stays in the normal shopping list, not here
  assert.deepEqual(blingNeeds([{ A1HF: 2 }], {}, byId), []);
});

test("numbered Serialized versions are never suggested, but kept when the deck has one", () => {
  assert.deepEqual(blingUp({ ...deck, cards: { Y1: 1 } }, byId, printings, {}, false).deck.cards, { Y1P: 1 });
  assert.deepEqual(blingUp({ ...deck, cards: { Y1PS: 1 } }, byId, printings, {}, false).deck.cards, { Y1PS: 1 });
});
