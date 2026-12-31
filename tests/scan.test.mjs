import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { hashGray, fromB64, Matcher, confidence, findCard, guideBoxes, W, H, findGrid, findCards, findOutlines, AutoPicker, pitchColour, greys, cutOut } from "../js/scan-core.js";
import { versionOf, cameraNames } from "../js/scanner.js";
import { pictureGame, pickFoil } from "../js/scan-game.js";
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

test("findGrid finds a 3 x 3 page of cards, with empty pockets, on a plain page", () => {
  const w = 240, h = 320, px = new Uint8ClampedArray(w * h * 4);
  let seed = 7; const rnd = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 2 ** 32);
  for (let i = 0; i < w * h; i++) px.set([200, 200, 205, 255], i * 4); // a light page
  const cw = 60, ch = Math.round(cw / 0.716), gap = 3, X = 22, Y = 30;
  const empty = new Set([2, 4]);
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) {
    if (empty.has(r * 3 + c)) continue;
    const x0 = X + c * (cw + gap), y0 = Y + r * (ch + gap);
    for (let y = y0; y < y0 + ch; y++) for (let x = x0; x < x0 + cw; x++) {
      const edge = x < x0 + 3 || x >= x0 + cw - 3 || y < y0 + 3 || y >= y0 + ch - 3; // a dark border, busy art inside
      const v = edge ? 20 : Math.floor(rnd() * 255);
      px.set([v, edge ? 20 : Math.floor(rnd() * 255), edge ? 20 : Math.floor(rnd() * 255), 255], (y * w + x) * 4);
    }
  }
  const f = findGrid(px, w, h);
  assert.ok(f);
  assert.ok(Math.abs(f.cells[0].x - X) <= 3 && Math.abs(f.cells[0].y - Y) <= 3, JSON.stringify(f.cells[0]));
  assert.ok(Math.abs(f.cells[0].w - cw) <= 3, "card width " + f.cells[0].w);
  assert.ok(Math.abs(f.cells[8].x - (X + 2 * (cw + gap))) <= 4 && Math.abs(f.cells[8].y - (Y + 2 * (ch + gap))) <= 4, JSON.stringify(f.cells[8]));
});

// ---- table photos: loose cards anywhere, turned any way
function tablePhoto(cards, { w = 400, h = 300, table = (x) => 90 + x / 10, border = 15 } = {}) {
  const px = new Uint8ClampedArray(w * h * 4);
  let seed = 7; const rnd = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 2 ** 32);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let v = table(x, y) + (rnd() - 0.5) * 8, c = null;
    for (const [cx, cy, cw, deg] of cards) {
      const t = (deg * Math.PI) / 180, u = (x - cx) * Math.cos(t) + (y - cy) * Math.sin(t), q = (y - cy) * Math.cos(t) - (x - cx) * Math.sin(t), ch = cw / 0.716;
      if (Math.abs(u) <= cw / 2 && Math.abs(q) <= ch / 2) c = Math.abs(u) > cw / 2 - 3 || Math.abs(q) > ch / 2 - 3 ? border : 110 + rnd() * 140;
    }
    px.set([c ?? v, c ?? v, c ?? v, 255], (y * w + x) * 4);
  }
  return [px, w, h];
}

test("findCards finds loose cards turned any way, row by row, under uneven light", () => {
  const want = [[60, 70, 50, 0], [170, 75, 50, 20], [300, 68, 50, -35], [80, 210, 50, 90], [230, 215, 50, 170]];
  const got = findCards(...tablePhoto(want));
  assert.equal(got.length, 5);
  want.forEach(([x, y, cw, deg], i) => {
    const g = got[i], off = Math.abs((((g.deg - deg) % 180) + 270) % 180 - 90); // either end up
    assert.ok(Math.abs(g.x - x) < 3 && Math.abs(g.y - y) < 3 && Math.abs(g.w - cw) < 4 && off < 4, JSON.stringify([want[i], g]));
  });
});

test("findCards leaves out what isn't a card, and an empty table", () => {
  assert.equal(findCards(...tablePhoto([])).length, 0);
  const [px, w, h] = tablePhoto([[80, 80, 50, 5], [200, 90, 50, 0], [320, 80, 50, 12]]);
  for (let y = 220; y < 236; y++) for (let x = 100; x < 260; x++) px.set([250, 250, 250, 255], (y * w + x) * 4); // a pen
  assert.equal(findCards(px, w, h).length, 3);
});

test("findCards isn't thrown by folds in a cloth that run into the cards", () => {
  const [px, w, h] = tablePhoto([[80, 80, 50, 5], [200, 90, 50, 0], [320, 80, 50, 12]]);
  // dark lines 2 px wide, from the photo's edge to the first and second card, and between the second and third
  const line = (x0, y0, x1, y1) => { for (let k = 0; k <= 600; k++) for (const d of [0, 1]) { const x = Math.round(x0 + ((x1 - x0) * k) / 600), i = ((Math.round(y0 + ((y1 - y0) * k) / 600) + d) * w + x) * 4; px.set([250, 250, 250, 255], i); } };
  line(10, 200, 80, 90); line(200, 95, 180, 290); line(200, 100, 320, 70);
  const got = findCards(px, w, h);
  assert.deepEqual(got.map((c) => [80, 200, 320].findIndex((x) => Math.abs(c.x - x) < 3)), [0, 1, 2]);
  for (const c of got) assert.ok(Math.abs(c.w - 50) < 4, JSON.stringify(c));
});

test("findOutlines finds cards on a patterned mat, also one lying over another", () => {
  // big light and dark blotches, so no single colour is the table's
  const mat = (x, y) => 135 + 45 * Math.sin(x / 17 + Math.sin(y / 23) * 2) * Math.cos(y / 19);
  const want = [[80, 90, 50, 0], [200, 100, 50, 24], [320, 90, 50, -12], [320, 205, 50, 90]];
  const under = [80, 78, 50, 0]; // shows only its top edge
  const [px, w, h] = tablePhoto([want[0], ...want.slice(1), under].reverse(), { table: mat, border: 20 });
  assert.equal(findCards(px, w, h).more, true);
  assert.equal(findCards(...tablePhoto([[80, 80, 50, 5], [200, 90, 50, 0], [320, 80, 50, 12]])).more, false);
  const search = findOutlines(px, w, h); let r; while (!(r = search.next()).done);
  for (const [x, y, cw, deg] of want) assert.ok(r.value.slice(0, 60).some((c) => Math.hypot(c.x - x, c.y - y) < 5 && Math.abs(c.w - cw) < 6 && Math.abs((((c.deg - deg) % 180) + 270) % 180 - 90) < 7), JSON.stringify([x, y]));
});

test("findOutlines finds cards with a light border on a darker mat when any edge counts", () => {
  const mat = (x, y) => 75 + 45 * Math.sin(x / 17 + Math.sin(y / 23) * 2) * Math.cos(y / 19), want = [[80, 90, 50, 0], [200, 100, 50, 24], [320, 90, 50, -12]];
  const [px, w, h] = tablePhoto(want, { table: mat, border: 235 }), hits = (any) => { const s = findOutlines(px, w, h, { any }); let r; while (!(r = s.next()).done); return want.filter(([x, y, cw]) => r.value.slice(0, 60).some((c) => Math.hypot(c.x - x, c.y - y) < 5 && Math.abs(c.w - cw) < 6)).length; };
  assert.equal(hits(true), 3);
});

test("findOutlines keeps off the cards already read, and looks only at the angles asked for", () => {
  const mat = (x, y) => 175 + 35 * Math.sin(x / 17 + Math.sin(y / 23) * 2) * Math.cos(y / 19), want = [[80, 90, 50, 0], [200, 100, 50, 24], [320, 90, 50, 0]];
  const [px, w, h] = tablePhoto(want, { table: mat }), run = (o) => { const s = findOutlines(px, w, h, { h0: 70, any: true, ...o }); let r; while (!(r = s.next()).done); return r.value; };
  const at = (l, i) => l.some((c) => Math.hypot(c.x - want[i][0], c.y - want[i][1]) < 5);
  const all = run({}); assert.ok(at(all, 0) && at(all, 1) && at(all, 2));
  const left = run({ taken: [{ x: 80, y: 90, w: 50 }], near: [0] }); assert.ok(!left.some((c) => Math.hypot(c.x - 80, c.y - 90) < 25)); assert.ok(at(left, 2)); assert.ok(left.every((c) => Math.min(c.deg % 90, 90 - (c.deg % 90)) <= 7));
});

test("cutOut stands a turned, leaning card upright, from a photo of any size", () => {
  // a card with four grey quarters, lying at 30 degrees with sides that lean 5 more
  const w = 700, h = 700, card = { x: 330, y: 360, w: 280, h: 390, deg: 30, skew: 5 }, px = new Uint8ClampedArray(w * h * 4), t = Math.PI / 6, t2 = t + (5 * Math.PI) / 180, det = Math.cos(t) * Math.cos(t2) + Math.sin(t) * Math.sin(t2);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const X = x + 0.5 - card.x, Y = y + 0.5 - card.y, u = (X * Math.cos(t2) + Y * Math.sin(t2)) / det / card.w, v = (Y * Math.cos(t) - X * Math.sin(t)) / det / card.h;
    px.fill(Math.abs(u) < 0.5 && Math.abs(v) < 0.5 ? (u < 0 ? 60 : 120) + (v < 0 ? 0 : 100) : 10, (y * w + x) * 4, (y * w + x) * 4 + 3);
  }
  const spot = (g) => [g[30][24], g[30][72], g[100][24], g[100][72]].map(Math.round), levels = greys(px, w, h);
  assert.ok(levels.length > 2); assert.deepEqual(spot(cutOut(levels, card)), [60, 120, 160, 220]);
  assert.deepEqual(spot(cutOut(greys(px, w, h, 0.5), { ...card, x: 660, y: 720, w: 560, h: 780 })), [60, 120, 160, 220]); // the photo was made half as big first
  assert.equal(cutOut(levels, { ...card, x: -400 })[60][40], 0);
});

test("the camera list has names people can tell apart", () => {
  const n = (...labels) => cameraNames(labels.map((label, i) => ({ deviceId: "d" + i, label }))).map((c) => c.name);
  assert.deepEqual(n("camera2 1, facing front", "camera2 0, facing back", "camera2 2, facing back"), ["Front camera", "Back camera 1", "Back camera 2"]);
  assert.deepEqual(n("Front Camera", "Back Camera", "Back Ultra Wide Camera"), ["Front Camera", "Back Camera", "Back Ultra Wide Camera"]);
  assert.deepEqual(n("Logitech HD Webcam (046d:0825)", ""), ["Logitech HD Webcam", "Camera 2"]);
});

const bits = (seed) => { let s = seed; const w = new Uint32Array(16); for (let i = 0; i < 16; i++) { s = (s * 1103515245 + 12345) >>> 0; w[i] = (s ^ (s >>> 13) ^ (s << 9)) >>> 0; } return w; };
const flip = (w, n, from = 0) => { const o = w.slice(); for (let k = 0; k < n; k++) { const b = (from + k * 37) % 512; o[b >> 5] ^= 1 << (b & 31); } return o; };

test("the matcher reads Magic's compact files, and its shortlist finds the same pictures as a full look", () => {
  const N = 45000, sets = {}; let raw = [], nums = [];
  for (let i = 0; i < N; i++) { nums.push(String(i % 15000)); raw.push(...bits(i * 7919 + 3)); if (nums.length === 15000) { sets["s" + Object.keys(sets).length] = [nums, toB64(raw)]; nums = []; raw = []; } }
  const m = new Matcher([], [sets]), some = new Matcher([], [{ s1: sets.s1 }]);
  assert.equal(m.n, N); assert.deepEqual(m.ids[15002], ["s1:2"]); assert.deepEqual([...m.h.subarray(15002 * 16, 15002 * 16 + 16)], [...bits(15002 * 7919 + 3)]);
  for (const i of [15002, 20011, 29999]) {
    const crops = [90, 70, 100, 95, 60, 88].map((n, k) => flip(bits(i * 7919 + 3), n, k * 11)), best = m.bestOf(crops, 4);
    assert.equal(best[0].ids[0], `s1:${i - 15000}`); assert.equal(best[0].dist, some.bestOf(crops, 4)[0].dist);
  }
});

test("games told apart by picture: the likelier printing wins a toss-up, look-alike versions are marked, other cards stay in reach", () => {
  const art = bits(1), art2 = bits(2), other = bits(3);
  const list = [["reg", art, "Zoro", ""], ["promo", flip(art, 2), "Zoro", "Promo"], ["reprint", flip(art, 30, 5), "Zoro", ""], ["alt", art2, "Zoro", "Parallel"], ["nami", other, "Nami", ""]];
  const of = new Map(list.map(([k, , name, version]) => [k, { name, version }])), db = {}, m = new Matcher(list.map(([k, w]) => [toB64(w), [k]]));
  const g = pictureGame({ db: () => db, name: (id) => of.get(id)?.name || "", version: (id) => of.get(id).version, rank: (id) => (of.get(id).version ? 0 : 1) });
  const read = (w) => { const r = g.refine(m.bestOf([w], 12), { matcher: m, dist: (i) => m.distTo(i, w) }); return { ...r, order: g.tidy(r.best).map((e) => e.ids[0]) }; };
  const a = read(flip(art, 2)); // the promo's own picture, two bits from the regular one
  assert.equal(a.order[0], "reg"); assert.equal(a.mark, true); assert.deepEqual(a.order, ["reg", "promo", "reprint", "alt", "nami"]);
  const b = read(flip(art2, 20, 3)); assert.equal(b.order[0], "alt"); assert.equal(b.mark, false);
  assert.equal(g.group(["reg"]), g.group(["reprint"])); assert.notEqual(g.group(["reg"]), g.group(["alt"])); assert.equal(g.near(["alt"]), "Zoro");
  assert.equal(pickFoil((id) => id.endsWith("f"))(["1n", "1f"], true), "1f"); assert.equal(pickFoil((id) => id.endsWith("f"))(["1f"], false), "1f");
  // Auto adds such a card marked, not as sure
  const p = new AutoPicker(g.key, (x, y) => g.group(x.ids) === g.group(y.ids), g.near), feed = () => p.feed({ best: a.best, conf: "check", mark: true });
  feed(); assert.equal(feed().add.conf, "check");
});

test("the first full run of fingerprints is there for every game", () => {
  for (const [g, n] of [["fab", 10000], ["onepiece", 7000], ["pokemon", 19000], ["lorcana", 3500], ["sorcery", 3000], ["cyberpunk", 500]]) {
    const d = JSON.parse(readFileSync(new URL(`../tools/hashes/${g}.json`, import.meta.url))); assert.ok(d.entries.length > n, g); assert.equal(Buffer.from(d.entries[0][0], "base64").length, 64);
  }
  const b = readFileSync(new URL("../tools/hashes/mtg.bin", import.meta.url)); assert.equal(b.length % 70, 0); assert.ok(b.length / 70 > 95000);
});

test("auto scan adds each new card once, after two reads that agree", () => {
  const read = (id, dist = 60, other = 120) => ({ best: [{ ids: [id], dist }, { ids: ["Z"], dist: other }], conf: "good" });
  const p = new AutoPicker((ids) => ids[0], () => false), added = [];
  const show = (...reads) => reads.map((r) => { const o = p.feed(r); if (o.add) added.push(o.add.best[0].ids[0]); return o.add ? "add" : o.wait; });
  assert.deepEqual(show(null, read("A"), read("A"), read("A")), ["look", "hold", "add", "same"]);
  // one wrong read, a hand, or an empty frame doesn't add the same card again
  assert.deepEqual(show(read("B"), read("A"), null, null, null, read("A"), read("A")), ["hold", "same", "look", "look", "look", "same", "same"]);
  show(read("B"), read("B"), read("C"), read("C"), read("A"), read("A"));
  assert.deepEqual(added, ["A", "B", "C", "A"]);
});

test("auto scan gives an unsure card more reads, then adds it marked", () => {
  const p = new AutoPicker((ids) => ids[0], () => false), r = { best: [{ ids: ["A"], dist: 100 }, { ids: ["B"], dist: 102 }], conf: "unsure" };
  assert.deepEqual([1, 2, 3].map(() => p.feed(r).wait), ["hold", "hold", "hold"]);
  assert.equal(p.feed(r).add.conf, "unsure");
  assert.equal(guideBoxes("table", 390, 700).length, 0);
  assert.equal(guideBoxes("auto", 390, 844, 100, 280).length, 1);
});

test("auto scan with cards that differ only in colour: an unread colour isn't a new card, a changed one takes three reads", () => {
  const near = (ids) => ids[0].slice(0, -1), p = new AutoPicker((ids) => ids[0], (a, b) => a.ids[0] === b.ids[0], near), added = [];
  const show = (...reads) => reads.map(([id, vague]) => { const o = p.feed({ best: [{ ids: [id], dist: 50 }], conf: "good", vague }); if (o.add) added.push(o.add.best[0].ids[0]); return o.add ? "add" : o.wait; });
  assert.deepEqual(show(["snatch1"], ["snatch1"], ["snatch3", true], ["snatch2", true]), ["hold", "add", "same", "same"]);
  assert.deepEqual(show(["snatch3"], ["snatch3"], ["snatch1"], ["snatch3"], ["snatch3"], ["snatch3"]), ["hold", "hold", "same", "hold", "hold", "add"]);
  // never a clear look at its colour: four reads, marked; a later clear read of it isn't another card
  assert.deepEqual(show(["leap1", true], ["leap1", true], ["leap1", true], ["leap1", true], ["leap2"], ["leap2"], ["leap2"]), ["hold", "hold", "hold", "add", "same", "same", "same"]);
  // unclear reads between the clear ones don't start it over
  assert.deepEqual(show(["other2"], ["other1", true], ["other2"]), ["hold", "hold", "add"]);
  assert.deepEqual(added, ["snatch1", "snatch3", "leap1", "other2"]);
});

test("the pitch line above a Flesh and Blood name is read as red, yellow or blue, in warm, dim and cold light", () => {
  const w = 300, h = 84, lines = { 1: [200, 40, 50], 2: [240, 225, 50], 3: [40, 155, 210], 0: [120, 110, 100] };
  // black border, the frame, the coloured line, the frame, the cream name bar with a name in it, art
  const card = (line, light) => { const px = new Uint8ClampedArray(w * h * 4); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const c = y < 14 ? [8, 8, 8] : y < 17 ? [110, 100, 90] : y < 21 ? line : y < 24 ? [90, 80, 70] : y < 48 ? (y > 30 && y < 42 && x % 13 < 4 ? [40, 35, 30] : [240, 232, 218]) : [30, 90, 60];
    for (let k = 0; k < 3; k++) px[(y * w + x) * 4 + k] = c[k] * light[k]; px[(y * w + x) * 4 + 3] = 255; } return px; };
  for (const light of [[1, 1, 1], [1, 0.85, 0.62], [0.4, 0.4, 0.42], [0.8, 0.92, 1]]) for (const p of [1, 2, 3]) assert.equal(pitchColour(card(lines[p], light), w, h), p, `pitch ${p} in light ${light}`);
  assert.equal(pitchColour(new Uint8ClampedArray(w * h * 4), w, h), 0);
  assert.equal(pitchColour(new Uint8ClampedArray(w * h * 4).fill(200), w, h), 0);
});

test("a foil and its normal card are one version, so a plain card isn't marked to check", () => {
  assert.equal(versionOf("Foil"), versionOf("Normal"));
  assert.equal(versionOf("Hyperspace Foil"), "Hyperspace");
  assert.notEqual(versionOf("Hyperspace"), versionOf("Normal"));
});
