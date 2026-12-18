// Magic side. Run with: node --test tests/*.test.mjs  (needs mtg/ from tools/build_mtg.py)
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { MtgDb, parseSlot, slotId, colorGroup, sortSlots, layoutSlots, addToBinder, cardMatches, ownedByCard, isCommander, encodeMtg, decodeMtg, GROUPS, IMG } from "../js/mtg-logic.js";

const dir = new URL("../mtg/", import.meta.url);
const have = existsSync(new URL("cards.json", dir));
const read = (f) => JSON.parse(readFileSync(new URL(f, dir)));
const fetcher = async (p) => read(p.replace(/^mtg\//, ""));

test("slot ids keep finish apart", () => {
  assert.deepEqual(parseSlot("ecc:12:f"), { key: "ecc:12", set: "ecc", num: "12", finish: "f" });
  assert.deepEqual(parseSlot("ecc:12"), { key: "ecc:12", set: "ecc", num: "12", finish: "n" });
  assert.equal(slotId("ecc:12", "e"), "ecc:12:e");
  assert.equal(IMG("fc817e07-c1f3"), "https://cards.scryfall.io/normal/front/f/c/fc817e07-c1f3.jpg");
});

test("card data, colour groups, commanders", { skip: !have }, async () => {
  const db = new MtgDb(read("cards.json"), read("sets.json"));
  assert.ok(db.cards.length > 25000);
  const by = (n) => db.cards.find((c) => c.name === n);
  assert.equal(colorGroup(by("Sol Ring")), "C");
  assert.equal(colorGroup(by("Lightning Bolt")), "R");
  assert.equal(colorGroup(by("Counterspell")), "U");
  assert.equal(colorGroup(by("Lightning Helix")), "WR");
  assert.equal(colorGroup(by("Command Tower")), "L");
  assert.equal(colorGroup(by("Atraxa, Praetors' Voice")), "M");
  assert.ok(isCommander(by("Atraxa, Praetors' Voice")));
  assert.ok(!isCommander(by("Sol Ring")));
  assert.equal(db.legality(by("Sol Ring"), "commander"), "Legal");
  assert.equal(db.legality(by("Sol Ring"), "vintage"), "Restricted");
  const key = by("Sol Ring").def;
  await db.load(parseSlot(key).set, fetcher);
  const p = db.printing(key);
  assert.equal(p.card.name, "Sol Ring");
  assert.ok(p.img && p.finishes.length);
});

test("binder sorting: colour pages, mana value, same card together", { skip: !have }, async () => {
  const db = new MtgDb(read("cards.json"), read("sets.json"));
  const by = (n) => db.cards.find((c) => c.name === n);
  const ids = [by("Command Tower").def, by("Sol Ring").def, by("Lightning Bolt").def, slotId(by("Lightning Bolt").def, "f"), by("Serra Angel").def, by("Swords to Plowshares").def, by("Shock").def];
  for (const s of db.missingSets(ids)) await db.load(s, fetcher);
  let u = { binders: [{ id: 1, name: "b", trade: false, sort: "COLOR", slots: [] }], decks: [] };
  for (const id of ids) u = addToBinder(u, 1, id, 1, db);
  const order = [...u.binders[0].slots].sort((a, b) => a.pos - b.pos).map((s) => db.cardOf(s.id).name + (parseSlot(s.id).finish === "f" ? " (foil)" : ""));
  assert.deepEqual(order, ["Swords to Plowshares", "Serra Angel", "Lightning Bolt (foil)", "Lightning Bolt", "Shock", "Sol Ring", "Command Tower"]);
  const cells = layoutSlots(u.binders[0].slots, "COLOR", db);
  assert.equal(cells.indexOf(u.binders[0].slots.find((s) => db.cardOf(s.id).name === "Lightning Bolt")) % 9, 0, "red starts a new page");
  assert.equal(cells.length, 9 * 3 + 1, "white, red, colourless pages, then the land on page 4");
  const own = ownedByCard(u, db);
  assert.equal(own.get(by("Lightning Bolt").i), 2);
  const f = (x) => db.byName.filter((c) => cardMatches(c, { q: "", colors: new Set(), type: "", format: "", owned: false, ...x }, own));
  assert.equal(f({ owned: true }).length, 6);
  assert.ok(f({ format: "commander-cmd", colors: new Set(["W", "U", "B", "G"]) }).some((c) => c.name.startsWith("Atraxa")));
  assert.ok(f({ q: "sol ring" }).length >= 1);
  assert.equal(GROUPS.length, 18);
});

test("saved data round trip", () => {
  const u = { binders: [{ id: 5, name: "Mine", trade: true, sort: "SET", slots: [{ id: "lea:161:f", qty: 2, pos: 0 }] }], decks: [] };
  assert.deepEqual(decodeMtg(encodeMtg(u)), u);
  assert.throws(() => decodeMtg('{"binders":[],"decks":[]}'));
});
