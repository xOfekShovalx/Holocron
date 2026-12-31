// Layout rules that broke once and don't show up in any other test.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const css = readFileSync(new URL("../css/app.css", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
/** The declarations of every rule with exactly this selector, later rules last. */
const rules = (sel) => [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => m[1].split(",").some((x) => x.trim() === sel)).map((m) => m[2]).join(";");

test("search and filters stay in their place above the first card: never pinned over the cards, whether the title bar shows or not", () => {
  const all = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => m[1].split(",").some((x) => /\.filters$/.test(x.trim()))).map((m) => m[2]).join(";");
  assert.match(all, /padding/);
  assert.doesNotMatch(all, /sticky|fixed|absolute|transform|display:none/);
});

test("the to-top button leaves the title bar away: only the scroll handler brings it back, at the top of the list", () => {
  const js = readFileSync(new URL("../js/app.js", import.meta.url), "utf8");
  const click = js.slice(js.indexOf("function toTop()"), js.indexOf("function keyboardOpen()"));
  assert.match(click, /scrollTo\(\{ top: 0/);
  assert.doesNotMatch(click, /showBar\(true\)/);
});

test("card tiles fill their width, so sideways leaders keep their size and long names are cut inside the tile", () => {
  assert.match(rules(".grid .tile"), /align-items:stretch/);
  assert.match(rules(".rel.side"), /container-type:size/);
});
