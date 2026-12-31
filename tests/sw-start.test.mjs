// The start of the app through sw.js: every app file from its own saved copy, without searching the saved card pictures, and the
// opening video from its saved copy too, in the parts browsers ask for.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Site, Device, SCOPE } from "./fixtures/sw-sim.mjs";

const SW = readFileSync(new URL("../sw.js", import.meta.url), "utf8");
const next = (n) => SW.replaceAll("holocron-v1", `holocron-${n}`);
const names = (block) => [...SW.match(new RegExp(`const ${block} = \\[([\\s\\S]*?)\\];`))[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]);
const shell = names("SHELL"), VIDEO = SW.match(/const VIDEO = "([^"]+)"/)[1];
const logos = names("START").filter((f) => f !== "logos/").map((f) => "logos/" + f);
const video = Buffer.from(Array.from({ length: 1000 }, (_, i) => i % 251));
const files = () => ({ ...Object.fromEntries(shell.map((p) => [p === "./" ? "" : p, "file " + p])), ...Object.fromEntries(logos.map((p) => [p, "logo"])), [VIDEO]: video, ...Object.fromEntries(names("DATA").map((p) => [p, { p }])) });
const PICTURE = "https://cards.scryfall.io/normal/front/a/b/ab.jpg?17";
async function device() {
  const s = new Site(); s.deploy(files());
  const d = new Device(s); await d.install(next("a")); await d.settle();
  // thousands of saved card pictures, as on a phone in daily use
  const c = await d.caches.open("collector-img-v1");
  for (let i = 0; i < 50; i++) await c.put(`https://cdn.swu-db.com/images/cards/X/${i}.png`, new Response("p" + i));
  await c.put(PICTURE, new Response("full"));
  s.log = []; d.looked = [];
  return { s, d };
}

test("app files come from this version's saved copy: no other cache is searched, and nothing is read entry by entry", async () => {
  const { s, d } = await device();
  for (const p of shell) assert.equal(await (await d.ask(p + (p === "./" ? "?home" : ""), { mode: p === "./" ? "navigate" : "cors" })).text(), "file " + p);
  assert.deepEqual([...new Set(d.looked.map((x) => x[0]))], ["holocron-a"]);
  assert.ok(!d.looked.some((x) => x[1] === "every entry"));
  assert.equal(s.log.length, 0, "the check for newer files waits until after the start");
  await d.settle();
  assert.ok(s.log.length >= shell.length - 1);
});

test("the whole start works offline: app files, logos and the opening video", async () => {
  const { s, d } = await device();
  s.offline = true;
  for (const p of [...shell, ...logos]) assert.ok((await d.ask(p)).ok, p);
  assert.equal((await d.ask(VIDEO, { range: "bytes=0-" })).status, 206);
  await d.settle();
});

test("the video is answered in the parts asked for", async () => {
  const { d } = await device();
  for (const [range, from, to] of [["bytes=0-1", 0, 1], ["bytes=0-", 0, 999], ["bytes=990-5000", 990, 999], ["bytes=-10", 990, 999]]) {
    const r = await d.ask(VIDEO, { range });
    assert.equal(r.status, 206); assert.equal(r.headers.get("content-range"), `bytes ${from}-${to}/1000`);
    assert.deepEqual(Buffer.from(await r.arrayBuffer()), video.subarray(from, to + 1));
  }
  assert.equal((await d.ask(VIDEO, { range: "bytes=2000-" })).status, 416);
  const all = await d.ask(VIDEO); assert.equal(all.status, 200); assert.equal((await all.arrayBuffer()).byteLength, 1000);
});

test("a new app version keeps the video, the logos and the pictures, and drops the video of an earlier version", async () => {
  const { s, d } = await device();
  await (await d.caches.open("collector-art-v1")).put("media/intro-v1.mp4", new Response("old"));
  s.deploy(); s.log = [];
  await d.install(next("b"));
  assert.deepEqual(s.log.filter((x) => /^(media|logos)/.test(x.path)), []);
  const art = [...d.stores.get("collector-art-v1").keys()];
  assert.ok(art.includes(SCOPE + VIDEO) && !art.some((k) => k.endsWith("intro-v1.mp4")));
  assert.equal(d.stores.get("collector-img-v1").size, 51);
  assert.ok(!d.stores.has("holocron-a"));
});

test("a changed app file is picked up after the start and shows the next time", async () => {
  const { s, d } = await device();
  s.deploy({ "js/app.js": "newer", "logos/swu.png": "new logo" });
  assert.equal(await (await d.ask("js/app.js")).text(), "file js/app.js");
  assert.equal(await (await d.ask("logos/swu.png")).text(), "logo");
  await d.settle();
  assert.equal(await (await d.ask("js/app.js")).text(), "newer");
  assert.equal(await (await d.ask("logos/swu.png")).text(), "new logo");
});

test("a light picture whose full one is saved shows the full one, found by its exact address", async () => {
  const { d } = await device();
  assert.equal(await (await d.ask(PICTURE.replace("/normal/", "/small/"))).text(), "full");
  assert.equal(await (await d.ask(`https://wsrv.nl/?url=${encodeURIComponent("https://cdn.swu-db.com/images/cards/X/7.png")}&w=300`)).text(), "p7");
  assert.ok(!d.looked.some((x) => x[1] === "every entry"));
});

test("no space left for a new picture: the oldest quarter of the kept pictures goes", async () => {
  const { s, d } = await device(), url = "https://cdn.swu-db.com/images/cards/NEW/1.png";
  s.deploy({ [url.slice(SCOPE.length)]: "a new picture" });
  const kept = async () => (await (await d.caches.open("collector-img-v1")).keys()).map((k) => k.url), before = await kept(), open = d.caches.open;
  d.caches.open = async (n) => { const c = await open(n); if (n === "collector-img-v1") c.put = async () => { throw new Error("QuotaExceededError"); }; return c; };
  assert.equal(await (await d.ask(url)).text(), "a new picture", "the picture still shows");
  await d.settle();
  d.caches.open = open;
  assert.deepEqual(await kept(), before.slice(Math.ceil(before.length / 4)));
});
