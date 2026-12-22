// Graded copies in binders. Run with: node --test tests/*.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { cleanGrade, gradedOf, slotOut, slotIn, fitGraded, gradeBadge, GRADES } from "../js/graded.js";
import { encodeUser, decodeUser } from "../js/logic.js";
import { encodeMtg, decodeMtg } from "../js/mtg-logic.js";
import { encodeFab, decodeFab } from "../js/fab-logic.js";
import { encodeSorcery, decodeSorcery } from "../js/sorcery-logic.js";
import { encodeOnePiece, decodeOnePiece } from "../js/onepiece-logic.js";

test("grades are read safely", () => {
  assert.deepEqual(cleanGrade({ co: "PSA", grade: 10 }), { co: "PSA", grade: "10" });
  assert.deepEqual(cleanGrade({ co: "BGS", grade: "9.5", cert: " 0012345678 " }), { co: "BGS", grade: "9.5", cert: "0012345678" });
  assert.deepEqual(cleanGrade({ co: "Beckett Vintage", grade: "8" }), { co: "Other", grade: "8" });
  assert.equal(cleanGrade({ co: "PSA", grade: "11" }), null);
  assert.equal(cleanGrade({ co: "", grade: "10" }), null);
  assert.equal(cleanGrade("PSA 10"), null);
  assert.equal(GRADES[0], "10");
  assert.ok(GRADES.includes("1") && GRADES.includes("Authentic"));
  assert.equal(gradedOf({ qty: 1, graded: [{ co: "PSA", grade: "10" }, { co: "CGC", grade: "9" }] }).length, 1, "never more graded copies than copies");
});

test("saving: plain slots stay as they were, graded ones keep their grades", () => {
  assert.deepEqual(slotOut({ id: "a", qty: 2, pos: 0, graded: [] }), { id: "a", qty: 2, pos: 0 });
  assert.deepEqual(slotOut({ id: "a", qty: 2, pos: 0, graded: [{ co: "PSA", grade: "9" }] }), { id: "a", qty: 2, pos: 0, graded: [{ co: "PSA", grade: "9" }] });
  assert.deepEqual(slotIn({ id: "a", qty: 1, pos: 0 }, { graded: "junk" }), { id: "a", qty: 1, pos: 0 });
});

test("removing copies takes raw ones first", () => {
  const s = { id: "a", qty: 3, pos: 0, graded: [{ co: "PSA", grade: "10" }, { co: "BGS", grade: "9.5" }] };
  assert.equal(fitGraded({ ...s, qty: 2 }).graded.length, 2);
  assert.deepEqual(fitGraded({ ...s, qty: 1 }).graded, [{ co: "PSA", grade: "10" }]);
  assert.equal("graded" in fitGraded({ ...s, qty: 0 }), false);
  assert.equal(gradeBadge(s), "PSA 10 +1");
  assert.equal(gradeBadge({ qty: 1, graded: [{ co: "CGC", grade: "Authentic" }] }), "CGC Authentic");
  assert.equal(gradeBadge({ qty: 1 }), "");
});

test("every game's saved data keeps graded copies (sync and backups use the same text)", () => {
  const slot = (id) => ({ id, qty: 2, pos: 0, graded: [{ co: "PSA", grade: "10", cert: "123" }] });
  const u = (id, extra = {}) => ({ binders: [{ id: 1, name: "Mine", trade: false, sort: "MANUAL", slots: [slot(id)] }], decks: [], ...extra });
  const games = [
    ["Star Wars", encodeUser, decodeUser, "SOR_010"],
    ["Magic", encodeMtg, decodeMtg, "lea:161:n"],
    ["Flesh and Blood", encodeFab, decodeFab, "WTR001-n"],
    ["Sorcery", encodeSorcery, decodeSorcery, "001-fireball-b-s"],
    ["One Piece", encodeOnePiece, decodeOnePiece, "OP01-016"],
  ];
  for (const [name, enc, dec, id] of games) {
    const back = dec(enc(u(id)));
    assert.deepEqual(back.binders[0].slots[0].graded, [{ co: "PSA", grade: "10", cert: "123" }], name);
    assert.ok(!enc({ binders: [{ id: 1, name: "M", trade: false, sort: "MANUAL", slots: [{ id, qty: 1, pos: 0 }] }], decks: [] }).includes("graded"), name + ": no graded field when none");
  }
});
