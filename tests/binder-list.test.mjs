import test from "node:test";
import assert from "node:assert/strict";
import { rowTools, listTip, dragStep, edgeScroll } from "../js/binder-list.js";

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

test("a binder's row gets Delete and dots only where it can be deleted", () => {
  assert.deepEqual(rowTools({ id: 7, name: "A" }, "", esc), { cls: "", del: "", dots: "" });
  const t = rowTools({ id: 7, name: `<b onclick="x">בדיקה</b>` }, "mBinderDelete", esc);
  assert.equal(t.cls, " swipe-row");
  assert.match(t.del, /data-act="mBinderDelete" data-id="7"/);
  assert.match(t.del, /בדיקה/);
  assert.doesNotMatch(t.del, /<b |onclick="x"/);
  assert.match(t.dots, /data-drag="7"/);
});

test("the tip names the list and stays away once closed", () => {
  assert.match(listTip("binder", { prefs: {} }), /Swipe a binder to the right/);
  assert.equal(listTip("deck", { prefs: { tipHidden: true } }), "");
});

test("a dragged row moves one place per half step passed, and stops at the ends", () => {
  assert.deepEqual(dragStep(40, 100, 1, 1), { by: 0, shift: 40 });
  assert.deepEqual(dragStep(60, 100, 1, 1), { by: 1, shift: -40 });
  assert.deepEqual(dragStep(-60, 100, 1, 1), { by: -1, shift: 40 });
  assert.deepEqual(dragStep(270, 100, 0, 5), { by: 3, shift: -30 });
  assert.deepEqual(dragStep(500, 100, 2, 1), { by: 1, shift: 400 });
  assert.deepEqual(dragStep(-500, 100, 0, 3), { by: 0, shift: -500 });
});

test("the list scrolls only near its edges, faster closer to them", () => {
  assert.equal(edgeScroll(400, 60, 740), 0);
  assert.ok(edgeScroll(130, 60, 740) < 0 && edgeScroll(130, 60, 740) > edgeScroll(70, 60, 740));
  assert.ok(edgeScroll(735, 60, 740) > 0);
  assert.equal(edgeScroll(-50, 60, 740), -12);
  assert.equal(edgeScroll(2000, 60, 740), 12);
});
