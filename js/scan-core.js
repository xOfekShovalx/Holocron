// Scanner maths, kept free of the page so node tests can run it. Finding a card in a picture, its fingerprint (the same bits
// as tools/scanhash.py makes for every card picture), and the closest cards in data/swu-hashes.json.

export const W = 96, H = 134, EDGE = 4;
const IW = W - 2 * EDGE, IH = H - 2 * EDGE;

export const luma = (r, g, b) => Math.floor((299 * r + 587 * g + 114 * b) / 1000);

function means(gray, cols, rows) {
  const out = [];
  for (let j = 0; j < rows; j++) {
    const y0 = EDGE + Math.floor((j * IH) / rows), y1 = EDGE + Math.floor(((j + 1) * IH) / rows), row = [];
    for (let i = 0; i < cols; i++) {
      const x0 = EDGE + Math.floor((i * IW) / cols), x1 = EDGE + Math.floor(((i + 1) * IW) / cols);
      let s = 0;
      for (let y = y0; y < y1; y++) { const line = gray[y]; for (let x = x0; x < x1; x++) s += line[x]; }
      row.push(s / ((y1 - y0) * (x1 - x0)));
    }
    out.push(row);
  }
  return out;
}

/** gray: H rows of W ints (0-255) -> 16 unsigned 32-bit words (512 bits). Same bits as tools/scanhash.py hash_gray. */
export function hashGray(gray) {
  const bits = [];
  const a = means(gray, 17, 16);
  for (let r = 0; r < 16; r++) for (let c = 0; c < 16; c++) bits.push(a[r][c] < a[r][c + 1] ? 1 : 0);
  const b = means(gray, 16, 17);
  for (let r = 0; r < 16; r++) for (let c = 0; c < 16; c++) bits.push(b[r][c] < b[r + 1][c] ? 1 : 0);
  const words = new Uint32Array(16);
  for (let w = 0; w < 16; w++) { let v = 0; for (let k = 0; k < 32; k++) v = ((v << 1) | bits[w * 32 + k]) >>> 0; words[w] = v; }
  return words;
}

/** RGBA pixels of exactly W x H -> the grey rows hashGray takes. */
export function grayOf(rgba) {
  const g = [];
  for (let y = 0; y < H; y++) { const row = new Array(W); for (let x = 0; x < W; x++) { const i = (y * W + x) * 4; row[x] = luma(rgba[i], rgba[i + 1], rgba[i + 2]); } g.push(row); }
  return g;
}

export function fromB64(s) {
  const bin = typeof atob === "function" ? atob(s) : Buffer.from(s, "base64").toString("binary");
  const w = new Uint32Array(16);
  for (let i = 0; i < 16; i++) w[i] = ((bin.charCodeAt(i * 4) << 24) | (bin.charCodeAt(i * 4 + 1) << 16) | (bin.charCodeAt(i * 4 + 2) << 8) | bin.charCodeAt(i * 4 + 3)) >>> 0;
  return w;
}

const pop = (x) => { x -= (x >>> 1) & 0x55555555; x = (x & 0x33333333) + ((x >>> 2) & 0x33333333); return (((x + (x >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24; };

/** The fingerprints of every card, ready to search. entries: [[base64, [ids]]] from data/swu-hashes.json. */
export class Matcher {
  constructor(entries) {
    this.n = entries.length;
    this.h = new Uint32Array(this.n * 16);
    this.ids = new Array(this.n);
    entries.forEach(([b64, ids], i) => { this.h.set(fromB64(b64), i * 16); this.ids[i] = ids; });
  }
  /** Like best, for several fingerprints of the same card (crops a little apart): each picture counts its closest one. */
  bestOf(list, k = 3) {
    const top = [];
    for (let i = 0; i < this.n; i++) {
      const o = i * 16; let d = 513;
      for (const words of list) {
        let e = 0;
        for (let w = 0; w < 16 && e < d; w++) e += pop((this.h[o + w] ^ words[w]) >>> 0);
        if (e < d) d = e;
      }
      if (top.length < k * 2 || d < top[top.length - 1].dist) {
        top.push({ i, dist: d }); top.sort((a, b) => a.dist - b.dist); if (top.length > k * 2) top.pop();
      }
    }
    const seen = new Set(), out = [];
    for (const t of top) { const key = this.ids[t.i].join(); if (seen.has(key)) continue; seen.add(key); out.push({ ids: this.ids[t.i], dist: t.dist }); if (out.length === k) break; }
    return out;
  }
  /** The k closest pictures: [{ids, dist}] (dist: differing bits out of 512), one per picture. */
  best(words, k = 3) {
    const top = [];
    for (let i = 0; i < this.n; i++) {
      let d = 0; const o = i * 16;
      for (let w = 0; w < 16; w++) d += pop((this.h[o + w] ^ words[w]) >>> 0);
      if (top.length < k * 2 || d < top[top.length - 1].dist) {
        top.push({ i, dist: d }); top.sort((a, b) => a.dist - b.dist); if (top.length > k * 2) top.pop();
      }
    }
    const seen = new Set(), out = [];
    for (const t of top) { const key = this.ids[t.i].join(); if (seen.has(key)) continue; seen.add(key); out.push({ ids: this.ids[t.i], dist: t.dist }); if (out.length === k) break; }
    return out;
  }
}

/**
 * How sure a match is: "good", "check" or "unsure", from how much closer it is than the nearest *different* card.
 * same(a, b) says two answers are the same card (a foil printing with its own picture is the same card). Measured on 357
 * simulated phone photos: a gap of 10+ bits (and at most 150 differing) was never wrong; every mistake had a gap under 8.
 */
export function confidence(best, same = () => false) {
  if (!best.length) return "unsure";
  const d = best[0].dist, other = best.slice(1).find((b) => !same(best[0], b));
  const gap = (other?.dist ?? 512) - d;
  if (d <= 150 && gap >= 10) return "good";
  if (d <= 170 && gap >= 5) return "check";
  return "unsure";
}

/**
 * Where the card is in a picture: the box of pixels that differ from the background (the colour around the edges).
 * rgba: w x h pixels. Returns {x, y, w, h}, or null when nothing stands out. Works best on a plain background.
 */
export function findCard(rgba, w, h) {
  const ring = [], step = Math.max(1, Math.floor(Math.min(w, h) / 60));
  const take = (x, y) => { const i = (y * w + x) * 4; ring.push([rgba[i], rgba[i + 1], rgba[i + 2]]); };
  for (let x = 0; x < w; x += step) { take(x, 0); take(x, 1); take(x, h - 1); take(x, h - 2); }
  for (let y = 0; y < h; y += step) { take(0, y); take(1, y); take(w - 1, y); take(w - 2, y); }
  const med = (k) => ring.map((p) => p[k]).sort((a, b) => a - b)[ring.length >> 1];
  const bg = [med(0), med(1), med(2)];
  const rows = new Uint32Array(h), cols = new Uint32Array(w);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4;
    if (Math.abs(rgba[i] - bg[0]) + Math.abs(rgba[i + 1] - bg[1]) + Math.abs(rgba[i + 2] - bg[2]) > 60) { rows[y]++; cols[x]++; }
  }
  const span = (arr, need) => { // the longest run of rows (or columns) that are mostly card
    let best = null, start = -1;
    for (let i = 0; i <= arr.length; i++) {
      if (i < arr.length && arr[i] >= need) { if (start < 0) start = i; }
      else if (start >= 0) { if (!best || i - start > best[1] - best[0]) best = [start, i]; start = -1; }
    }
    return best;
  };
  const ys = span(rows, w * 0.25), xs = span(cols, h * 0.25);
  if (!ys || !xs || ys[1] - ys[0] < h * 0.2 || xs[1] - xs[0] < w * 0.2) return null;
  return { x: xs[0], y: ys[0], w: xs[1] - xs[0], h: ys[1] - ys[0] };
}

/** The guide boxes on the camera picture for a mode: one card, or a 3 x 3 grid. Each is {x, y, w, h} in 0..1 units of the view. */
export function guideBoxes(mode, viewW, viewH, top = 0, bottom = 0) {
  // top / bottom: pixels kept clear for the scanner's buttons; the frames fit in the band between them
  if (top || bottom) {
    const band = viewH - top - bottom;
    return guideBoxes(mode, viewW, band).map((b) => ({ x: b.x, y: (top + b.y * band) / viewH, w: b.w, h: (b.h * band) / viewH }));
  }
  const cardRatio = 0.716;
  if (mode === "grid") {
    // three columns of cards with small gaps, as large as fits
    const gap = 0.02;
    let cw = (1 - 4 * gap) / 3, ch = (cw * viewW) / cardRatio / viewH;
    if (3 * ch + 4 * gap > 1) { ch = (1 - 4 * gap) / 3; cw = (ch * viewH * cardRatio) / viewW; }
    const ox = (1 - 3 * cw - 2 * gap) / 2, oy = (1 - 3 * ch - 2 * gap) / 2, out = [];
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) out.push({ x: ox + c * (cw + gap), y: oy + r * (ch + gap), w: cw, h: ch });
    return out;
  }
  let cw = 0.72, ch = (cw * viewW) / cardRatio / viewH;
  if (ch > 0.8) { ch = 0.8; cw = (ch * viewH * cardRatio) / viewW; }
  return [{ x: (1 - cw) / 2, y: (1 - ch) / 2, w: cw, h: ch }];
}
