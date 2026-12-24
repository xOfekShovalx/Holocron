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

const read = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8");
const intro = read("js/intro.js"), sw = read("sw.js"), cover = read("css/opening.css");

test("the cover comes first on the page, and the opening runs as a plain script before the app", () => {
  const at = ['id="intro"', 'src="js/intro.js"', 'id="main"', 'src="js/app.js"'].map((x) => html.indexOf(x));
  assert.ok(at.every((x) => x > 0) && at.join() === [...at].sort((a, b) => a - b).join(), at.join());
  assert.ok(html.indexOf('href="css/opening.css"') < html.indexOf("</head>"));
  assert.ok(!app.includes("(function intro()"));
});

test("the cover starts in the colour of the phone's own start screen, with its picture inside the style sheet", () => {
  const { background_color } = JSON.parse(read("manifest.webmanifest"));
  assert.ok(cover.includes(`z-index:1000;background:${background_color}`));
  assert.match(cover, /url\("data:image\/webp;base64,[A-Za-z0-9+/=]{1000,}"\)/);
});

test("the opening video is the one the service worker saves", () => {
  const src = intro.match(/v\.src = "(media\/[^"]+)"/)[1];
  assert.ok(sw.includes(`const VIDEO = "${src}"`));
  assert.ok(readFileSync(new URL("../" + src, import.meta.url)).length > 1e5);
});

test("index.html asks at once for every module the app needs, and the service worker saves them", () => {
  const need = new Set();
  const walk = (f) => { if (need.has(f)) return; need.add(f); for (const m of read("js/" + f).matchAll(/(?:from|import)\s+"\.\/([\w-]+\.js)"/g)) walk(m[1]); };
  walk("app.js");
  assert.deepEqual([...html.matchAll(/rel="modulepreload" href="js\/([\w-]+\.js)"/g)].map((m) => m[1]).sort(), [...need].sort());
  for (const f of need) assert.ok(sw.includes(`"js/${f}"`), f);
});

test("only a new page fades in: a redraw of the same page takes the fade's class off before it draws", () => {
  const draw = app.slice(app.indexOf("\nfunction render() {"), app.indexOf("let homePage"));
  const off = draw.indexOf('main.classList.remove("pagein")');
  assert.ok(off > 0 && off < draw.indexOf("viewTree()") && off < draw.indexOf("redraw(main"));
});

test("a redraw of the same page or dialog keeps the box being typed in, so the phone's keyboard stays open", () => {
  const page = app.slice(app.indexOf("function render() {"), app.indexOf("let homePage"));
  assert.match(page, /redraw\(main, .*main\.dataset\.key === key\);/);
  assert.match(page, /swap\(main, viewSync\(\)/);
  const dialog = app.slice(app.indexOf("function renderModal() {"), app.indexOf("const closeModal"));
  assert.match(dialog, /swap\(root, .*shown === m\);/);
  assert.ok(!/innerHTML = `/.test(dialog), "a dialog is never written over its own text box");
});
