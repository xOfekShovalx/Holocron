// Flesh and Blood side. Run with: node --test tests/*.test.mjs  (needs fab/ from tools/build_fab.py)
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { FabDb, parseKey, versionLabel, IMG, sortSlots, layoutSlots, addToBinder, cardMatches, ownedByCard, encodeFab, decodeFab, classGroup, pitchOk } from "../js/fab-logic.js";

const file = new URL("../fab/cards.json", import.meta.url);
const have = existsSync(file);

test("printing keys and labels", () => {
  assert.deepEqual(parseKey("MST095.NCFA"), { key: "MST095.NCFA", id: "MST095", set: "MST", num: "095", edition: "N", foil: "C", arts: ["FA"] });
  assert.equal(parseKey("1HB001.NS").set, "1HB");
  assert.equal(versionLabel("WTR001.FR"), "1st Edition · Rainbow Foil");
  assert.equal(versionLabel("MST131.NS"), "");
  assert.equal(IMG("MST131.webp"), "https://legendstory-production-s3-public.s3.amazonaws.com/media/cards/large/MST131.webp");
  assert.equal(IMG("/cardfaces/x.png"), "https://legendstory-production-s3-public.s3.amazonaws.com/media/cardfaces/x.png");
});

test("save format round trip", () => {
  const u = { binders: [{ id: 7, name: "Ninja", trade: false, sort: "CLASS", slots: [{ id: "WTR001.FR", qty: 2, pos: 0 }] }], decks: [] };
  assert.deepEqual(decodeFab(encodeFab(u)), u);
  assert.throws(() => decodeFab('{"format":"holocron-mtg","binders":[]}'));
});

test("card data, filters, sorting", { skip: !have }, () => {
  const db = new FabDb(JSON.parse(readFileSync(file)));
  assert.ok(db.cards.length > 4000);
  const snatch = db.cards.filter((c) => c.name === "Snatch");
  assert.deepEqual(snatch.map((c) => c.pitch).sort(), [1, 2, 3]);
  assert.equal(classGroup(snatch[0]), "Generic");
  assert.ok(pitchOk(snatch[0], [snatch[0].pitch]) && !pitchOk(snatch[0], [0]));
  const dorinthea = db.cards.find((c) => c.name.startsWith("Dorinthea Ironsong"));
  assert.equal(dorinthea.pitch, 0);
  assert.ok(cardMatches(dorinthea, { q: "", pitch: [0], cls: "Warrior", type: "Hero" }, new Map()));
  assert.ok(!cardMatches(dorinthea, { q: "", pitch: [1], cls: "", type: "" }, new Map()));
  assert.equal(db.classes.at(-1), "Generic");
  // a binder: class sorting starts every class on a new page
  const ninja = db.cards.find((c) => c.classes[0] === "Ninja" && c.pitch === 1);
  let u = { binders: [{ id: 1, name: "B", trade: false, sort: "CLASS", slots: [] }] };
  u = addToBinder(u, 1, snatch[0].def, 2, db);
  u = addToBinder(u, 1, ninja.def, 1, db);
  const slots = u.binders[0].slots;
  assert.equal(db.cardOf(slots[0].id).name, ninja.name); // Ninja before Generic
  assert.equal(layoutSlots(slots, "CLASS", db).length, 10);
  assert.equal(ownedByCard(u, db).get(snatch[0].i), 2);
  assert.equal(sortSlots(slots, "NAME", db)[0].id, [snatch[0], ninja].sort((a, b) => a.name.localeCompare(b.name))[0].def);
  // double-sided cards keep their back picture on the front printing
  assert.ok(db.cards.some((c) => c.prints.some((p) => p.back)));
});

test("collection import: text, CSV and JSON", { skip: !have }, async () => {
  const { importFabCollection, fabFind } = await import("../js/fab-logic.js");
  const { parseCsv } = await import("../js/logic.js");
  const db = new FabDb(JSON.parse(readFileSync(file)));
  const snatchRed = db.cards.find((c) => c.name === "Snatch" && c.pitch === 1);
  const r = importFabCollection("3x Snatch (Red)\n1 Snatch\n2 Not a real card (Blue)", db, parseCsv);
  assert.equal(r.add[snatchRed.def], 3);
  assert.equal(r.unmatched.length, 2); // "Snatch" alone is red, yellow or blue
  const p = snatchRed.prints.find((x) => x.foil === "R");
  if (p) assert.equal(fabFind(db, { name: "Snatch", pitch: "red", id: p.id, foil: "R" }), importFabCollection(`1 Snatch (Red) ${p.id} Rainbow Foil`, db, parseCsv) && Object.keys(importFabCollection(`1 Snatch (Red) ${p.id} Rainbow Foil`, db, parseCsv).add)[0]);
  const csv = importFabCollection(`Quantity,Name,Pitch\n2,Snatch,1\n1,"Snatch (Blue)",`, db, parseCsv);
  assert.equal(Object.values(csv.add).reduce((a, n) => a + n, 0), 3);
  const js = importFabCollection(JSON.stringify([{ name: "Snatch", pitch: "yellow", quantity: 4 }]), db, parseCsv);
  assert.equal(Object.values(js.add)[0], 4);
});
