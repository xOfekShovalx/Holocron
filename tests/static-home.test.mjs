// index.html carries a copy of the home screen so it shows before the app starts; it must stay in step with HOME_GAMES in js/app.js.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const app = readFileSync(new URL("../js/app.js", import.meta.url), "utf8");

test("the home screen in index.html has every game from HOME_GAMES, with the same picture", () => {
  const block = app.slice(app.indexOf("const HOME_GAMES = ["), app.indexOf("];", app.indexOf("const HOME_GAMES = [")));
  const games = [...block.matchAll(/\{ g: "([a-z]+)", name: "([^"]+)".*?pic: "([^"]+)"/g)];
  assert.ok(games.length >= 5);
  for (const [, g, name, pic] of games) {
    assert.ok(html.includes(`data-g="${g}"`), `${g} tile missing from index.html`);
    assert.ok(html.includes(pic.replace(/&/g, "&amp;")), `${g} picture differs in index.html`);
    assert.ok(html.includes(`aria-label="${name}"`), `${g} name differs in index.html`);
  }
});

test("the opening video runs as a plain script before the app", () => {
  assert.ok(html.indexOf('src="js/intro.js"') > 0 && html.indexOf('src="js/intro.js"') < html.indexOf('src="js/app.js"'));
  assert.ok(!app.includes("(function intro()"));
});
