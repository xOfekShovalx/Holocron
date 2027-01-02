// The start of the app through sw.js: every app file from its own saved copy, without searching the saved card pictures, and the
// opening video from its saved copy too, in the parts browsers ask for.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, mkdirSync, cpSync, writeFileSync, appendFileSync, rmSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Site, Device, SCOPE, print } from "./fixtures/sw-sim.mjs";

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
  await d.settle();
  assert.equal(s.log.length, 0, "app files are never downloaded one by one");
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

test("changed app files show only with the new version, all together; a changed logo shows the next time", async () => {
  const { s, d } = await device();
  s.deploy({ "js/app.js": "newer", "css/app.css": "newer", "logos/swu.png": "new logo" });
  for (let i = 0; i < 2; i++) {
    for (const p of ["js/app.js", "css/app.css"]) assert.equal(await (await d.ask(p)).text(), "file " + p, "no mix of new styles and old code");
    await d.settle();
  }
  assert.equal(await (await d.ask("logos/swu.png")).text(), "logo");
  await d.settle();
  assert.equal(await (await d.ask("logos/swu.png")).text(), "new logo");
  await d.install(next("b"));
  for (const p of ["js/app.js", "css/app.css"]) assert.equal(await (await d.ask(p)).text(), "newer");
});

const stamped = (n, now) => next(n).replace("const PRINTS = {};", `const PRINTS = ${JSON.stringify(Object.fromEntries(shell.map((p) => [p, print(now[p === "./" ? "" : p])])))};`);

test("an install with a file of the version before fails as a whole: nothing of it is used, and the next try works", async () => {
  const { s, d } = await device(), want = { ...files(), "js/app.js": "newer", "css/app.css": "newer" }, before = d.worker;
  s.deploy({ "css/app.css": "newer" }); // js/app.js is still the old one somewhere on the way
  await assert.rejects(d.install(stamped("b", want)), /js\/app\.js: not this version's file/);
  assert.equal(s.log.filter((x) => x.path === "js/app.js").length, 3, "three tries");
  assert.equal(d.worker, before);
  assert.ok(!d.stores.has("holocron-b"));
  assert.equal(await (await d.ask("css/app.css")).text(), "file css/app.css");
  s.deploy({ "js/app.js": "newer" });
  await d.install(stamped("b", want));
  for (const p of ["js/app.js", "css/app.css"]) assert.equal(await (await d.ask(p)).text(), "newer");
  assert.ok(!d.stores.has("holocron-a"));
});

test("an app file that went missing is fetched, and kept only if it belongs to this version", async () => {
  const s = new Site(), now = files(); s.deploy(now);
  const d = new Device(s); await d.install(stamped("a", now));
  const lost = d.stores.get("holocron-a"); lost.delete(SCOPE + "js/logic.js");
  s.deploy({ "js/logic.js": "newer" });
  assert.equal(await (await d.ask("js/logic.js")).text(), "newer"); await d.settle();
  assert.ok(!lost.has(SCOPE + "js/logic.js"));
  s.deploy({ "js/logic.js": now["js/logic.js"] }); await d.ask("js/logic.js"); await d.settle();
  assert.ok(lost.has(SCOPE + "js/logic.js"));
});

test("the page can ask which version is saved", async () => {
  const { d } = await device(), got = [];
  d.worker.on.message({ data: { type: "version" }, ports: [{ postMessage: (v) => got.push(v) }] });
  d.worker.on.message({ data: null, ports: [] });
  assert.deepEqual(got, ["holocron-a"]);
});

test("the deploy stamps one version into sw.js and app.js, and a new one only when an app file changed", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "stamp-")), root = fileURLToPath(new URL("..", import.meta.url));
  const stamp = (name, change) => {
    const to = path.join(dir, name); mkdirSync(to);
    for (const f of ["index.html", "sw.js", "js", "css", "icons", "manifest.webmanifest"]) cpSync(path.join(root, f), path.join(to, f), { recursive: true });
    change?.(to);
    const r = spawnSync("python3", ["-I", path.join(root, "tools/stamp_version.py"), to], { encoding: "utf8" });
    if (r.status) return r.stderr;
    const sw = readFileSync(path.join(to, "sw.js"), "utf8"), app = readFileSync(path.join(to, "js/app.js"), "utf8");
    const v = sw.match(/const VERSION = "(holocron-[0-9a-f]{12})"/)[1];
    assert.ok(app.includes(`const BUILD = "${v}"`));
    const prints = JSON.parse(sw.match(/const PRINTS = (\{.*\});/)[1]);
    assert.deepEqual(Object.keys(prints), shell);
    for (const p of shell) assert.equal(prints[p], print(readFileSync(path.join(to, p === "./" ? "index.html" : p))), p);
    return v;
  };
  const a = stamp("a");
  assert.equal(stamp("b", (to) => writeFileSync(path.join(to, "changes.json"), "[]")), a);
  assert.notEqual(stamp("c", (to) => appendFileSync(path.join(to, "css/app.css"), "\n")), a);
  assert.match(stamp("d", (to) => rmSync(path.join(to, "js/logic.js"))), /js\/logic\.js/);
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
