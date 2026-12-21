import test from "node:test";
import assert from "node:assert/strict";
import { withCover, coverClass, coverPicker } from "../js/covers.js";

test("binder cover colours keep only the known leather keys", () => {
  assert.deepEqual(withCover({ id: 1 }, { colour: "red" }), { id: 1, colour: "red" });
  assert.deepEqual(withCover({ id: 1 }, { colour: "x\" onclick=alert(1)" }), { id: 1 });
  assert.deepEqual(withCover({ id: 1 }, {}), { id: 1 });
  assert.equal(coverClass({ colour: "navy" }), " cov-navy");
  assert.equal(coverClass({ colour: "pink" }), "");
});

test("the cover picker marks the current colour and offers the game colour", () => {
  const html = coverPicker("setCover", "teal");
  assert.match(html, /data-c="teal" aria-pressed="true"/);
  assert.match(html, /data-c="" aria-pressed="false">Game colour/);
  assert.equal((html.match(/<button/g) || []).length, 9);
});
