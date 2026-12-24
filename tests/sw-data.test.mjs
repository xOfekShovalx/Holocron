import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Site, Device, print } from "./fixtures/sw-sim.mjs";

const SW = readFileSync(new URL("../sw.js", import.meta.url), "utf8");
const next = (n) => SW.replaceAll("holocron-v1", `holocron-${n}`); // what the deploy does
const GAMES = {
  data: ["data/cards.json", "data/cm_products.json", "data/cm_prices.json", "data/decks.json"],
  mtg: ["mtg/cards.json", "mtg/sets.json", "mtg/sets/blb.json"],
  fab: ["fab/cards.json", "fab/prices.json"], sorcery: ["sorcery/cards.json", "sorcery/prices.json"],
  onepiece: ["onepiece/cards.json", "onepiece/prices.json"], pokemon: ["pokemon/cards.json", "pokemon/prices.json", "pokemon/text.json"],
};
const ALL = Object.values(GAMES).flat();
const body = (p, v = 1) => ({ file: p, v, text: "é✓ ".repeat(50) });
const shell = Object.fromEntries([...SW.match(/const SHELL = \[([\s\S]*?)\];/)[1].matchAll(/"([^"]+)"/g)].map((m) => [m[1] === "./" ? "" : m[1], "x"]));
const site = () => { const s = new Site(); s.deploy({ ...shell, ...Object.fromEntries(ALL.map((p) => [p, body(p)])) }); return s; };
/** A device that has every game saved and nothing left to do. */
async function ready(s) { const d = new Device(s); await d.install(next("a")); await d.open(ALL); s.now += 864e5; await d.open(ALL); s.taken(); d.news(); return d; }

test("a push with no card change downloads no card data, in any game", async () => {
  const s = site(), d = await ready(s);
  s.deploy(); s.now += 864e5;
  await d.open(ALL);               // the app opens with the old worker
  await d.install(next("b"));      // the new version installs, and the page reloads
  await d.open(ALL);
  const got = s.taken();
  assert.deepEqual(got, {});
  assert.deepEqual(d.news(), []);
});

for (const [g, files] of Object.entries(GAMES)) test(`${g}: only a changed file downloads, once, and the page is told`, async () => {
  const s = site(), d = await ready(s), p = files[1];
  s.deploy({ [p]: body(p, 2) }); s.now += 864e5;
  const first = await d.open(ALL);
  assert.equal(first[ALL.indexOf(p)].v, 1, "opens from the saved copy");
  assert.deepEqual(s.taken(), { [p]: 1 });
  assert.deepEqual(d.news(), [p]);
  assert.equal((await d.open([p]))[0].v, 2);
  await d.install(next("b")); await d.open(ALL);
  assert.deepEqual(s.taken(), {});
});

test("copies saved by the earlier app version are recognised, not downloaded again", async () => {
  const s = site(), d = await ready(s);
  const saved = d.stores.get("collector-data-v1");
  for (const [k, v] of saved) v.headers = v.headers.filter(([h]) => h !== "x-hash" && (h !== "x-tag" || !k.includes("/data/")));
  s.deploy({ "fab/prices.json": body("fab/prices.json", 2) }); s.now += 864e5;
  await d.install(next("b")); await d.open(ALL);
  assert.deepEqual(s.taken(), { "fab/prices.json": 1 });
  assert.equal(new Headers(d.saved("mtg/cards.json").headers).get("x-hash"), print(body("mtg/cards.json")));
  assert.ok(new Headers(d.saved("mtg/cards.json").headers).get("x-tag"), "an earlier app version can still read the copy");
});

test("first visit: Star Wars is saved for offline use though the page loaded before the worker", async () => {
  const s = site(), d = new Device(s);
  await Promise.all(GAMES.data.map((p) => d.read(p)));
  await d.install(next("a"));
  assert.equal(Object.values(s.taken()).every((n) => n === 1), true, "not downloaded twice");
  s.offline = true;
  assert.equal((await d.open(GAMES.data))[0].file, "data/cards.json");
  await assert.rejects(d.read("mtg/cards.json"));
});

test("offline: every saved game opens, and nothing saved is lost", async () => {
  const s = site(), d = await ready(s);
  s.offline = true; s.now += 864e5;
  assert.deepEqual((await d.open(ALL)).map((x) => x.v), ALL.map(() => 1));
  s.offline = false; s.deploy({ "data/cm_prices.json": body("data/cm_prices.json", 2) });
  await d.open(ALL); // back online: the check runs right away
  assert.deepEqual(s.taken(), { "data/cm_prices.json": 1 });
});

for (const [what, list] of [["missing", null], ["unreadable", "<html>"], ["empty", "{}"], ["null", "null"]]) test(`fingerprint list ${what}: files are asked for one by one, as before`, async () => {
  const s = site(), d = await ready(s);
  s.withList = false; s.deploy({ "sorcery/prices.json": body("sorcery/prices.json", 2) });
  if (list) s.files.set("data-versions.json", Buffer.from(list));
  s.now += 864e5; await d.open(ALL);
  assert.equal((await d.open(["sorcery/prices.json"]))[0].v, 2);
  assert.deepEqual(d.news(), ["sorcery/prices.json"], "files with the same content don't trigger a redraw");
  s.taken(); s.now += 864e5; await d.open(ALL);
  assert.deepEqual(Object.keys(s.taken()).filter((p) => p === "sorcery/prices.json"), []);
});

test("a file missing from the site (a failed build) keeps its saved copy", async () => {
  const s = site(), d = await ready(s);
  s.deploy({ "fab/cards.json": null, "fab/prices.json": null }); s.now += 864e5;
  assert.equal((await d.open(GAMES.fab))[0].v, 1);
  assert.ok(d.saved("fab/cards.json"));
  assert.deepEqual(s.taken(), {});
});

test("a download cut off halfway keeps the old copy and is tried again next time", async () => {
  const s = site(), d = await ready(s), p = "mtg/cards.json";
  s.deploy({ [p]: body(p, 2) }); s.now += 864e5; s.cut.add(p);
  assert.equal((await d.open([p]))[0].v, 1);
  assert.deepEqual(d.news(), []);
  s.cut.clear();
  assert.equal((await d.open([p]))[0].v, 1);
  assert.equal((await d.open([p]))[0].v, 2);
  assert.deepEqual(d.news(), [p]);
  // and on a first visit: nothing half is saved
  const f = new Device(s); await f.install(next("a")); s.cut.add(p);
  await assert.rejects(f.read(p)); await f.settle();
  assert.equal(f.saved(p), undefined);
});

test("a list that doesn't match the file: whole content is taken, damaged content is not", async () => {
  const s = site(), d = await ready(s), p = "onepiece/prices.json";
  s.deploy({ [p]: body(p, 2) }); s.files.set(p, Buffer.from(JSON.stringify(body(p, 3)))); s.now += 864e5;
  await d.open([p]); assert.equal((await d.open([p]))[0].v, 3);
  s.files.set(p, Buffer.from('{"file": "onepi')); s.now += 864e5;
  await d.open([p]); assert.equal((await d.open([p]))[0].v, 3);
});

test("a new app version installs even when card data can't be downloaded", async () => {
  const s = site(), d = new Device(s);
  for (const p of GAMES.data) s.cut.add(p);
  await d.install(next("a"));
  assert.ok(d.worker);
  s.cut.clear(); await d.open(GAMES.data);
  assert.ok(d.saved("data/cards.json"));
});

test("tools/data_versions.py lists the same fingerprints the app works out", (t) => {
  if (spawnSync("python3", ["--version"]).status !== 0) return t.skip("python3 not here");
  const dir = mkdtempSync(path.join(tmpdir(), "site-"));
  for (const p of ALL) { mkdirSync(path.dirname(path.join(dir, p)), { recursive: true }); writeFileSync(path.join(dir, p), JSON.stringify(body(p))); }
  writeFileSync(path.join(dir, "manifest.json"), "{}");
  const run = spawnSync("python3", ["-I", fileURLToPath(new URL("../tools/data_versions.py", import.meta.url)), dir], { encoding: "utf8" });
  assert.equal(run.status, 0, run.stderr);
  const out = JSON.parse(readFileSync(path.join(dir, "data-versions.json"), "utf8"));
  assert.deepEqual(out.files, Object.fromEntries([...ALL].sort().map((p) => [p, print(body(p))])));
  assert.ok(out.sizes["mtg/sets/"] > 0 && !("mtg/sets/blb.json" in out.sizes));
});
