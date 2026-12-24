import test from "node:test";
import assert from "node:assert/strict";
import { rowTools, listTip, edgeScroll } from "../js/binder-list.js";
import { dropIndex, pullLimits } from "../js/row-drag.js";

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

test("a dragged row passes a neighbour at its middle, rows of any height, and stops at the ends", () => {
  const rows = [100, 100, 160, 100].reduce((a, height) => [...a, { top: a.length ? a.at(-1).top + a.at(-1).height + 10 : 0, height }], []);
  assert.equal(dropIndex(rows, 0, 40), 0);
  assert.equal(dropIndex(rows, 0, 70), 1);
  assert.equal(dropIndex(rows, 0, 180), 1);
  assert.equal(dropIndex(rows, 0, 210), 2);
  assert.equal(dropIndex(rows, 0, 5000), 3);
  assert.equal(dropIndex(rows, 3, -40), 3);
  assert.equal(dropIndex(rows, 3, -100), 2);
  assert.equal(dropIndex(rows, 3, -5000), 0);
  assert.deepEqual(pullLimits(rows, 1), [-134, 304]);
});

test("the list scrolls only near its edges, faster closer to them", () => {
  assert.equal(edgeScroll(400, 60, 740), 0);
  assert.ok(edgeScroll(130, 60, 740) < 0 && edgeScroll(130, 60, 740) > edgeScroll(70, 60, 740));
  assert.ok(edgeScroll(735, 60, 740) > 0);
  assert.equal(edgeScroll(-50, 60, 740), -12);
  assert.equal(edgeScroll(2000, 60, 740), 12);
});
