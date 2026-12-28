import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { hashGray, fromB64, Matcher, confidence, findCard, guideBoxes, W, H } from "../js/scan-core.js";
import { splitDeckName } from "../js/style-a.js";

const toB64 = (w) => Buffer.from(Uint8Array.from([...w].flatMap((v) => [v >>> 24, (v >>> 16) & 255, (v >>> 8) & 255, v & 255]))).toString("base64");

test("the phone and the build tool make the same fingerprint bits", () => {
  const cases = JSON.parse(readFileSync(new URL("./fixtures/scanhash.json", import.meta.url)));
  for (const c of cases) {
    assert.equal(c.gray.length, H); assert.equal(c.gray[0].length, W);
    assert.equal(toB64(hashGray(c.gray)), c.b64);
  }
});

test("every fingerprint in data/swu-hashes.json is 512 bits and names cards", () => {
  const d = JSON.parse(readFileSync(new URL("../data/swu-hashes.json", import.meta.url)));
  assert.equal(d.bits, 512);
  assert.ok(d.entries.length > 9000);
  for (const [b64, ids] of d.entries.slice(0, 200)) { assert.equal(Buffer.from(b64, "base64").length, 64); assert.ok(ids.length >= 1); }
});

test("the matcher finds an exact fingerprint first, then the nearest", () => {
  const a = new Uint32Array(16), b = new Uint32Array(16).fill(0xffffffff), c = new Uint32Array(16); c[0] = 0xff;
  const m = new Matcher([[toB64(a), ["A"]], [toB64(b), ["B"]], [toB64(c), ["C", "CF"]]]);
  const best = m.best(fromB64(toB64(c)), 3);
  assert.deepEqual(best.map((x) => [x.ids.join(), x.dist]), [["C,CF", 0], ["A", 8], ["B", 504]]);
  assert.equal(confidence([{ ids: ["A"], dist: 60 }, { ids: ["B"], dist: 75 }]), "good");
  assert.equal(confidence([{ ids: ["A"], dist: 140 }, { ids: ["B"], dist: 146 }]), "check");
  assert.equal(confidence([{ ids: ["A"], dist: 100 }, { ids: ["B"], dist: 103 }]), "unsure");
  assert.equal(confidence([{ ids: ["A"], dist: 200 }]), "unsure");
  // a foil twin of the same card is not a rival: the gap is measured to the next different card
  const same = (a, b) => a.ids[0].replace(/F$/, "") === b.ids[0].replace(/F$/, "");
  assert.equal(confidence([{ ids: ["A1"], dist: 90 }, { ids: ["A1F"], dist: 91 }, { ids: ["B"], dist: 120 }], same), "good");
});

test("findCard finds a card on a plain background", () => {
  const w = 200, h = 240, px = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4, inCard = x >= 40 && x < 150 && y >= 30 && y < 184;
    px[i] = inCard ? 200 : 20; px[i + 1] = inCard ? 180 : 22; px[i + 2] = inCard ? 90 : 30; px[i + 3] = 255;
  }
  assert.deepEqual(findCard(px, w, h), { x: 40, y: 30, w: 110, h: 154 });
  assert.equal(findCard(new Uint8ClampedArray(w * h * 4), w, h), null);
});

test("the camera guide: one card frame, or a 3x3 grid that fits", () => {
  const one = guideBoxes("one", 390, 700);
  assert.equal(one.length, 1);
  const g = guideBoxes("grid", 390, 700);
  assert.equal(g.length, 9);
  for (const b of g) { assert.ok(b.x >= 0 && b.y >= 0 && b.x + b.w <= 1.0001 && b.y + b.h <= 1.0001); }
});

test("deck names split into title and subtitle", () => {
  assert.deepEqual(splitDeckName("Ahsoka Tano - Fighting for Peace (Upgraded + Bling)"), ["Ahsoka Tano", "Fighting for Peace (Upgraded + Bling)"]);
  assert.deepEqual(splitDeckName("Otters"), ["Otters", ""]);
});
