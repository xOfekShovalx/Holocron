// Card search by field (name, rules text, type). Run with: node --test tests/*.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { fieldHit, SEARCH_FIELDS, SWU_SEARCH_FIELDS } from "../js/search.js";
import { cardMatches as mtgMatches } from "../js/mtg-logic.js";
import { cardMatches as fabMatches } from "../js/fab-logic.js";
import { cardMatches as sorMatches } from "../js/sorcery-logic.js";
import { cardMatches as opMatches } from "../js/onepiece-logic.js";

test("fieldHit: everything, one field, unknown field", () => {
  const parts = { name: ["tapestry warden"], text: ["{t}: tap target creature."], type: ["creature — elf"], other: ["op01-016"] };
  assert.ok(fieldHit("", "tap", parts));
  assert.ok(fieldHit("name", "tap", parts));
  assert.ok(fieldHit("text", "tap", parts));
  assert.ok(!fieldHit("type", "tap", parts));
  assert.ok(fieldHit("type", "elf", parts));
  assert.ok(!fieldHit("name", "op01", parts), "card numbers only with every field");
  assert.ok(fieldHit("", "op01", parts));
  assert.ok(fieldHit("traits", "elf", parts), "a field the game doesn't have searches everything");
  assert.ok(fieldHit("text", "", parts), "no search text matches");
  assert.deepEqual(SEARCH_FIELDS.map((x) => x[0]), ["", "name", "text", "type"]);
  assert.ok(SWU_SEARCH_FIELDS.some((x) => x[0] === "traits"));
});

test("each game's Cards filter honours the field", () => {
  const base = { lname: "tapestry warden", ltype: "creature — elf", ltext: "hexproof", lnum: "", keys: ["m10:1"], prints: [{ id: "WTR001" }], colours: [], attribute: "" };
  const other = { ...base, lname: "llanowar elves", ltext: "{t}: add {g}. tap an untapped elf." };
  const own = new Map();
  for (const [name, m] of [["Magic", (c, f) => mtgMatches(c, { colors: new Set(), ...f }, own)], ["Flesh and Blood", (c, f) => fabMatches(c, f, own)],
    ["Sorcery", (c, f) => sorMatches(c, f, own)], ["One Piece", (c, f) => opMatches(c, f, own)]]) {
    assert.ok(m(base, { q: "tap" }) && m(other, { q: "tap" }), name + ": all fields");
    assert.ok(m(base, { q: "tap", in: "name" }) && !m(other, { q: "tap", in: "name" }), name + ": name only");
    assert.ok(!m(base, { q: "tap", in: "text" }) && m(other, { q: "tap", in: "text" }), name + ": rules text only");
    assert.ok(m(base, { q: "elf", in: "type" }) && !m(base, { q: "warden", in: "type" }), name + ": type only");
  }
  assert.ok(mtgMatches(base, { q: "m10 1", colors: new Set() }, own), "Magic set and number with every field");
  assert.ok(!mtgMatches(base, { q: "m10 1", in: "text", colors: new Set() }, own));
  assert.ok(fabMatches(base, { q: "wtr001" }, own) && !fabMatches(base, { q: "wtr001", in: "type" }, own));
});
