// Two layout rules in css/app.css that broke once and don't show up in any other test.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const css = readFileSync(new URL("../css/app.css", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
/** The declarations of every rule with exactly this selector, later rules last. */
const rules = (sel) => [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => m[1].split(",").some((x) => x.trim() === sel)).map((m) => m[2]).join(";");

test("a small scroll leaves no empty space: hidden filters scroll off with the list instead of sliding out of their place", () => {
  const r = rules("body.hidebar .filters");
  assert.match(r, /position:relative/);
  assert.doesNotMatch(r, /transform|display:none/);
});

test("card tiles fill their width, so sideways leaders keep their size and long names are cut inside the tile", () => {
  assert.match(rules(".grid .tile"), /align-items:stretch/);
  assert.match(rules(".rel.side"), /container-type:size/);
});
