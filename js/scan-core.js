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

/** A photo in grey at its own size, then at half of it, a quarter and so on: cutOut takes the one that fits, so shrinking stays smooth.
 *  z: the photo's size here, when it was made smaller first (1: as it was). */
export function greys(rgba, w, h, z = 1) {
  let g = new Uint8Array(w * h); for (let i = 0; i < g.length; i++) g[i] = (299 * rgba[i * 4] + 587 * rgba[i * 4 + 1] + 114 * rgba[i * 4 + 2]) / 1000;
  const out = [{ g, w, h, z }];
  while (Math.min(w, h) > 120) {
    const w2 = w >> 1, h2 = h >> 1, b = new Uint8Array(w2 * h2);
    for (let y = 0, o = 0; y < h2; y++) for (let x = 0, i = y * 2 * w; x < w2; x++, i += 2, o++) b[o] = (g[i] + g[i + 1] + g[i + w] + g[i + w + 1] + 2) >> 2;
    out.push({ g: (g = b), w: (w = w2), h: (h = h2), z: (z /= 2) });
  }
  return out;
}
/** The grey rows hashGray takes, cut out of a photo (greys) where a card lies, {x, y, w, h, deg}: upright, black outside the photo.
 *  skew: how many degrees its long sides lean more than its short ones, as they do when the phone was held at a slant. */
export function cutOut(levels, { x: mx, y: my, w: cw, h: ch, deg, skew = 0 }) {
  const { g, w, h, z } = levels[Math.max(0, Math.min(levels.length - 1, Math.round(Math.log2((cw * levels[0].z) / W))))];
  const t = (deg * Math.PI) / 180, t2 = t + (skew * Math.PI) / 180, ux = (Math.cos(t) * cw * z) / W, uy = (Math.sin(t) * cw * z) / W, vx = (-Math.sin(t2) * ch * z) / H, vy = (Math.cos(t2) * ch * z) / H, out = [];
  for (let r = 0; r < H; r++) {
    const row = new Array(W); let x = mx * z - 0.5 + ux * (0.5 - W / 2) + vx * (r + 0.5 - H / 2), y = my * z - 0.5 + uy * (0.5 - W / 2) + vy * (r + 0.5 - H / 2);
    for (let c = 0; c < W; c++, x += ux, y += uy) {
      const X = Math.floor(x), Y = Math.floor(y); if (X < 0 || Y < 0 || X >= w - 1 || Y >= h - 1) { row[c] = 0; continue; }
      const i = Y * w + X, a = x - X, b = y - Y; row[c] = (g[i] * (1 - a) + g[i + 1] * a) * (1 - b) + (g[i + w] * (1 - a) + g[i + w + 1] * a) * b;
    }
    out.push(row);
  }
  return out;
}

export function fromB64(s, n = 16) {
  const bin = typeof atob === "function" ? atob(s) : Buffer.from(s, "base64").toString("binary");
  const w = new Uint32Array(n);
  for (let i = 0; i < n; i++) w[i] = ((bin.charCodeAt(i * 4) << 24) | (bin.charCodeAt(i * 4 + 1) << 16) | (bin.charCodeAt(i * 4 + 2) << 8) | bin.charCodeAt(i * 4 + 3)) >>> 0;
  return w;
}

const pop = (x) => { x -= (x >>> 1) & 0x55555555; x = (x & 0x33333333) + ((x >>> 2) & 0x33333333); return (((x + (x >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24; };

/** Above this many pictures the matcher makes a shortlist first. */
const MANY = 40000;
/** The fingerprints of every card, ready to search. entries: [[base64, [ids]]] from data/swu-hashes.json. */
export class Matcher {
  /** sets: the compact way, for games with many cards (Magic): { set: [[number, ...], all their fingerprints in one base64 text] },
   *  where a card's id is set:number. Several of those can be given, one for each file. */
  constructor(entries = [], sets = []) {
    const packs = sets.flatMap((o) => Object.entries(o));
    this.n = entries.length + packs.reduce((a, [, [nums]]) => a + nums.length, 0);
    this.h = new Uint32Array(this.n * 16);
    this.ids = new Array(this.n);
    entries.forEach(([b64, ids], i) => { this.h.set(fromB64(b64), i * 16); this.ids[i] = ids; });
    /** The more pictures, the more likely that one looks a little like anything: every limit on how far a match may be is this much
     *  lower. The limits were measured with about 10,000 pictures; 3 for Pokémon's 20,000, 13 for Magic's 100,000. */
    this.less = Math.max(0, Math.round(4 * Math.log2(this.n / 11000)));
    let i = entries.length;
    for (const [set, [nums, b64]] of packs) { this.h.set(fromB64(b64, nums.length * 16), i * 16); for (const n of nums) this.ids[i++] = [`${set}:${n}`]; }
  }
  /** Like best, for several fingerprints of the same card (crops a little apart): each picture counts its closest one.
   *  limit: further than this is of no interest, which makes it three times as quick. */
  bestOf(list, k = 3, limit = 513) {
    const h = this.h, top = [], some = this.n > MANY && list.length > 4 ? this.shortlist(list, Math.max(400, k * 4)) : null;
    for (let x = 0, n = some ? some.length : this.n; x < n; x++) {
      const i = some ? some[x] : x;
      const o = i * 16; let d = top.length < k * 2 ? limit : top[top.length - 1].dist; // further than the last one kept doesn't count
      const most = d; for (const words of list) {
        let e = 0;
        if (limit < 513) {
          e = pop((h[o + 1] ^ words[1]) >>> 0) + pop((h[o + 6] ^ words[6]) >>> 0) + pop((h[o + 11] ^ words[11]) >>> 0) + pop((h[o + 12] ^ words[12]) >>> 0);
          if (e > 56) continue;
          for (let w = 0; w < 16 && e < d; w++) if (w !== 1 && w !== 6 && w !== 11 && w !== 12) e += pop((h[o + w] ^ words[w]) >>> 0);
        } else for (let w = 0; w < 16 && e < d; w++) e += pop((h[o + w] ^ words[w]) >>> 0);
        if (e < d) d = e;
      }
      if (limit < 513 && d >= most) continue;
      if (top.length < k * 2 || d < top[top.length - 1].dist) {
        top.push({ i, dist: d }); top.sort((a, b) => a.dist - b.dist); if (top.length > k * 2) top.pop();
      }
    }
    const seen = new Set(), out = [];
    for (const t of top) { const key = this.ids[t.i].join(); if (seen.has(key)) continue; seen.add(key); out.push({ ids: this.ids[t.i], dist: t.dist, i: t.i }); if (out.length === k) break; }
    return out;
  }
  /** For a very long list (Magic: 100,000 pictures), the pictures worth a full look: every third crop is compared, and a quarter of
   *  the bits (spread over the card) already rules most pictures out. Found the same cards as a full look on 400 simulated photos. */
  shortlist(list, most) {
    const h = this.h, crops = list.filter((_, j) => j % 3 === 1), count = new Int32Array(513), dist = new Uint16Array(this.n).fill(513);
    let limit = 512, kept = 0; // limit: at least "most" pictures are this close or closer
    for (let i = 0; i < this.n; i++) {
      const o = i * 16; let d = limit;
      for (const q of crops) {
        let e = pop((h[o + 1] ^ q[1]) >>> 0) + pop((h[o + 6] ^ q[6]) >>> 0) + pop((h[o + 11] ^ q[11]) >>> 0) + pop((h[o + 12] ^ q[12]) >>> 0);
        if (e > 56) continue;
        for (let w = 0; w < 16 && e < d; w++) if (w !== 1 && w !== 6 && w !== 11 && w !== 12) e += pop((h[o + w] ^ q[w]) >>> 0);
        if (e < d) d = e;
      }
      if (d >= limit) continue;
      dist[i] = d; count[d]++; kept++;
      while (kept - count[limit] >= most) { kept -= count[limit]; limit--; }
    }
    const out = [];
    for (let i = 0; i < this.n; i++) if (dist[i] <= limit) out.push(i);
    return out;
  }
  /** How far one fingerprint is from picture i (bestOf gives i). */
  distTo(i, words) { let d = 0; for (let w = 0; w < 16; w++) d += pop((this.h[i * 16 + w] ^ words[w]) >>> 0); return d; }
  /** How far picture i is from picture j. */
  apart(i, j) { let d = 0; for (let w = 0; w < 16; w++) d += pop((this.h[i * 16 + w] ^ this.h[j * 16 + w]) >>> 0); return d; }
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
 * less: the matcher's.
 */
export function confidence(best, same = () => false, less = 0) {
  if (!best.length) return "unsure";
  const d = best[0].dist, other = best.slice(1).find((b) => !same(best[0], b));
  const gap = (other?.dist ?? 512) - d;
  if (d <= 150 - less && gap >= 10) return "good";
  if (d <= 170 - less && gap >= 5) return "check";
  return "unsure";
}

/**
 * The colour of a Flesh and Blood card's pitch: 1 red, 2 yellow, 3 blue, or 0 when it can't be told. The same card comes in
 * three colours with one picture, and what tells them apart in a photo is a thin coloured line between the card's border and its
 * name. rgba: w x h pixels, the top fifth of an upright card, its full width. The cream name bar is the measure of white, so
 * warm or dim light doesn't matter. Pure, for tests.
 */
export function pitchColour(rgba, w, h) {
  const H5 = h * 5, SLICES = 9, x0 = 0.24 * w, x1 = 0.76 * w, votes = [0, 0, 0, 0];
  for (let s = 0; s < SLICES; s++) { // in slices, so a card lying a little crooked still has a sharp line
    const a = Math.round(x0 + ((x1 - x0) * s) / SLICES), b = Math.round(x0 + ((x1 - x0) * (s + 1)) / SLICES), rows = [];
    for (let y = 0; y < h; y++) {
      let r = 0, g = 0, l = 0; for (let x = a; x < b; x++) { const i = (y * w + x) * 4; r += rgba[i]; g += rgba[i + 1]; l += rgba[i + 2]; }
      rows.push([r / (b - a), g / (b - a), l / (b - a)]);
    }
    const lum = rows.map((c) => (c[0] * 3 + c[1] * 6 + c[2]) / 10);
    // the name bar: the bright band closest to where it belongs
    const zone = lum.slice(Math.round(H5 * 0.05), Math.round(H5 * 0.13)).sort((p, q) => q - p), top = zone[Math.floor(zone.length * 0.15)], cut = top * 0.62;
    let bar = null;
    for (let y = 0, from = -1; y <= h; y++) {
      if (y < h && lum[y] >= cut) { if (from < 0) from = y; continue; }
      if (from >= 0 && y - from >= H5 * 0.02) { const off = Math.abs((from + y) / 2 / H5 - 0.085); if (!bar || off < bar.off) bar = { from, to: y, off }; }
      from = -1;
    }
    if (!bar || top < 40) continue;
    let white = [0, 0, 0], n = 0; for (let y = bar.from; y < bar.to; y++) if (lum[y] >= top * 0.85) { n++; for (let c = 0; c < 3; c++) white[c] += rows[y][c]; }
    white = white.map((v) => Math.max(1, v / n));
    let red = 0, yellow = 0, blue = 0;
    for (let y = Math.max(0, Math.round(bar.from - H5 * 0.032)); y < Math.max(bar.from + 1, bar.to - H5 * 0.045); y++) {
      const [r, g, l] = rows[y].map((v, c) => v / white[c]);
      red = Math.max(red, r - Math.max(g, l)); yellow = Math.max(yellow, Math.min(r, g) - l - Math.abs(r - g) * 0.6); blue = Math.max(blue, l - r);
    }
    const best = [0, red, yellow, blue], k = best.indexOf(Math.max(...best)), next = Math.max(...best.filter((_, i) => i !== k));
    if (best[k] > 0.06) votes[k] += Math.min(0.4, best[k] - next);
  }
  const k = votes.indexOf(Math.max(...votes)), rest = votes.reduce((p, q) => p + q, 0) - votes[k];
  return k && votes[k] > 0.12 && votes[k] > rest * 2 ? k : 0;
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

/** The guide boxes on the camera picture for a mode: one card (also in auto), a 3 x 3 grid, or none for a table photo. Each is
    {x, y, w, h} in 0..1 units of the view. */
export function guideBoxes(mode, viewW, viewH, top = 0, bottom = 0) {
  if (mode === "table") return [];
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
  const most = mode === "auto" ? 0.94 : 0.8; // Auto has more buttons, so its frame uses the room between them
  if (ch > most) { ch = most; cw = (ch * viewH * cardRatio) / viewW; }
  return [{ x: (1 - cw) / 2, y: (1 - ch) / 2, w: cw, h: ch }];
}

/**
 * Finds a 3 x 3 page of cards in a photo (a binder page, or cards laid out on a table) without guides. It tries every grid
 * of 9 card-shaped boxes (size, gap and place) and keeps the one whose box edges sit on the straightest lines of the photo
 * (card edges) and whose gaps are quiet while the cards are busy. Empty pockets don't matter: the other cards fix the grid.
 * rgba is a small copy (about 240 px on its long side). Returns {cells: 9 boxes row by row, in that copy's pixels, score}
 * or null. Pure, for tests.
 */
export function findGrid(rgba, w, h) {
  const n = w * h, g = new Float32Array(n);
  for (let i = 0, p = 0; i < n; i++, p += 4) g[i] = luma(rgba[p], rgba[p + 1], rgba[p + 2]);
  const W1 = w + 1, E = new Float64Array(W1 * (h + 1)), IX = new Float64Array(W1 * (h + 1)), IY = new Float64Array(W1 * (h + 1));
  const ex = new Float32Array(n), ey = new Float32Array(n), e = new Float32Array(n);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, p = i * 4;
    if (x > 0) ex[i] = Math.abs(g[i] - g[i - 1]);
    if (y > 0) ey[i] = Math.abs(g[i] - g[i - w]);
    if (x < w - 1 && y < h - 1) {
      const sat = Math.max(rgba[p], rgba[p + 1], rgba[p + 2]) - Math.min(rgba[p], rgba[p + 1], rgba[p + 2]);
      e[i] = Math.abs(g[i + 1] - g[i]) + Math.abs(g[i + w] - g[i]) + 0.25 * sat;
    }
  }
  // edges blurred a pixel across their line, so a slightly tilted card still counts
  const bx = new Float32Array(n), by = new Float32Array(n);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    bx[i] = (ex[i] + (x > 0 ? ex[i - 1] : ex[i]) + (x < w - 1 ? ex[i + 1] : ex[i])) / 3;
    by[i] = (ey[i] + (y > 0 ? ey[i - w] : ey[i]) + (y < h - 1 ? ey[i + w] : ey[i])) / 3;
  }
  const integ = (src, I) => { for (let y = 0; y < h; y++) { let r = 0; for (let x = 0; x < w; x++) { r += src[y * w + x]; I[(y + 1) * W1 + x + 1] = I[y * W1 + x + 1] + r; } } };
  integ(e, E); integ(bx, IX); integ(by, IY);
  const rs = (I, x0, y0, x1, y1) => I[y1 * W1 + x1] - I[y0 * W1 + x1] - I[y1 * W1 + x0] + I[y0 * W1 + x0];
  const R = 0.716;
  // the score of one grid: card edges on lines, busy cards, quiet gaps
  const score = (X, Y, cw, pf) => {
    const ch = Math.round(cw / R), m = Math.max(1, Math.floor(cw / 10));
    const px = Math.round(cw * pf), gp = px - cw, py = ch + gp, bw = 2 * px + cw, bh = 2 * py + ch, gs = Math.max(1, gp);
    if (X < 0 || Y < 0 || X + bw >= w || Y + bh >= h) return null;
    let cin = 0, es = 0, gsum = 0;
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) {
      const x0 = X + c * px, y0 = Y + r * py;
      cin += rs(E, x0 + m, y0 + m, x0 + cw - m, y0 + ch - m);
      es += rs(IX, x0, y0, x0 + 1, y0 + ch) + rs(IX, x0 + cw - 1, y0, x0 + cw, y0 + ch) + rs(IY, x0, y0, x0 + cw, y0 + 1) + rs(IY, x0, y0 + ch - 1, x0 + cw, y0 + ch);
    }
    for (const k of [1, 2]) {
      const gx = Math.max(0, X + k * px - gs - 1), gy = Math.max(0, Y + k * py - gs - 1);
      gsum += rs(E, gx, Y, Math.min(w, gx + gs + 2), Y + bh) + rs(E, X, gy, X + bw, Math.min(h, gy + gs + 2));
    }
    const cn = 9 * (cw - 2 * m) * (ch - 2 * m), gn = 2 * (gs + 2) * bh + 2 * (gs + 2) * bw, en = 18 * ch + 18 * cw;
    return { score: es / en + 0.5 * (cin / cn - gsum / gn), X, Y, cw, ch, px, py };
  };
  const PF = [1.02, 1.05, 1.08, 1.12];
  let best = null;
  const take = (v) => { if (v && (!best || v.score > best.score)) best = v; };
  // every 2nd size and place first, then every one close to the best
  for (let cw = Math.floor(w * 0.16); cw <= Math.floor(w * 0.34); cw += 2) for (const pf of PF)
    for (let Y = 0; Y < h; Y += 2) for (let X = 0; X < w; X += 2) take(score(X, Y, cw, pf));
  if (best) {
    const b0 = best;
    for (let cw = b0.cw - 2; cw <= b0.cw + 2; cw++) for (const pf of PF)
      for (let Y = b0.Y - 3; Y <= b0.Y + 3; Y++) for (let X = b0.X - 3; X <= b0.X + 3; X++) take(score(X, Y, cw, pf));
  }
  if (!best) return null;
  const cells = [];
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) cells.push({ x: best.X + c * best.px, y: best.Y + r * best.py, w: best.cw, h: best.ch });
  return { cells, score: best.score };
}

/**
 * Finds loose cards anywhere in a photo, turned any way, as long as they don't touch and the table is fairly plain.
 * The table's colour is a smooth slope fitted to the photo's edge (light falls off across a table); whatever differs from it
 * and has a card's shape is a card. rgba is a small copy (about 400 px on its long side). Returns [{x, y, w, h, deg}]: the
 * card's middle, its short and long side, and how far it's turned, row by row. Which end is up isn't known. Pure, for tests.
 */
export function findCards(rgba, w, h) {
  const n = w * h, diff = new Float32Array(n);
  const edge = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (x < 4 || y < 4 || x >= w - 4 || y >= h - 4) edge.push([x / w - 0.5, y / h - 0.5, y * w + x]);
  for (let c = 0; c < 3; c++) {
    let keep = edge, p = [0, 0, 0];
    { const v = edge.map((e) => rgba[e[2] * 4 + c]).sort((a, b) => a - b); p = [v[v.length >> 1], 0, 0]; }
    // fit, leaving out what isn't table (a card or a hand at the photo's edge), three times
    for (let k = 0; k < 3; k++) {
      const near = edge.filter((e) => Math.abs(rgba[e[2] * 4 + c] - (p[0] + p[1] * e[0] + p[2] * e[1])) < (k ? 25 : 45));
      if (near.length < edge.length * 0.3) break;
      keep = near;
      p = fitPlane(keep, (e) => rgba[e[2] * 4 + c]) || p;
    }
    for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) {
      const d = Math.abs(rgba[i * 4 + c] - (p[0] + p[1] * (x / w - 0.5) + p[2] * (y / h - 0.5)));
      if (d > diff[i]) diff[i] = d;
    }
  }
  // how rough the table itself is (wood grain): its own differences don't count as card
  const rough = edge.map((e) => diff[e[2]]).sort((a, b) => a - b), cut = Math.min(40, Math.max(20, rough[Math.floor(rough.length * 0.8)] * 1.6));
  // One look rarely suits every card: a fold in a cloth or a shadow runs into one card, pale art fades into the table on another.
  // So look several times, stricter and looser about colour, and with thin lines rubbed out, and keep the best shape in each place.
  const seen = []; let lying = null;
  for (const k of [1, 0.65, 1.6]) {
    let solid = notTable(diff, cut * k, w, h, edge);
    for (const rub of [0, 1, 1, 2]) {
      if (rub) solid = rubbed(solid, w, h, rub);
      for (const b of shapes(solid, w, h)) seen.push(b);
      if (k === 1 && rub === 1) lying = solid;
    }
  }
  seen.sort((a, b) => b.like - a.like);
  const out = [];
  for (const b of seen) if (!out.some((o) => Math.hypot(o.x - b.x, o.y - b.y) < Math.max(o.w, b.w) * 0.6)) out.push(b);
  // cards in one photo are one size: a much smaller or bigger shape is something else
  if (out.length > 2) {
    const mid = out.map((b) => b.h).sort((a, b) => a - b)[out.length >> 1];
    for (let i = out.length - 1; i >= 0; i--) if (out[i].h < mid * 0.65 || out[i].h > mid * 1.5) out.splice(i, 1);
  }
  // top to bottom, left to right
  const row = out.length ? Math.max(...out.map((b) => b.h)) * 0.5 : 1;
  out.sort((a, b) => a.y - b.y);
  let line = 0;
  out.forEach((b, i) => { if (i && b.y - out[i - 1].y > row) line++; b.line = line; });
  const cards = out.sort((a, b) => a.line - b.line || a.x - b.x).map(({ x, y, w, h, deg }) => ({ x, y, w, h, deg }));
  // more: the table isn't plain, something as big as a card lies outside the cards found, or nothing was found: then findOutlines is worth its time
  const inside = (x, y) => cards.some((b) => { const t = (b.deg * Math.PI) / 180, X = x - b.x, Y = y - b.y; return Math.abs(X * Math.cos(t) + Y * Math.sin(t)) < b.w * 0.56 && Math.abs(Y * Math.cos(t) - X * Math.sin(t)) < b.h * 0.56; });
  let left = 0; for (let i = 0; i < n; i++) if (lying[i] && !inside(i % w, Math.floor(i / w))) left++;
  cards.more = !cards.length || rough[rough.length >> 1] > 20 || left > 0.5 * cards[0].w * cards[0].h;
  return cards;
}

/**
 * The second way to find cards, for a table that isn't plain (a playmat, a carpet) and cards that lie over each other: by their
 * outline. Every spot, size and angle is tried for a box of a card's shape whose four sides are edges from dark (a card's border)
 * to lighter (what's around it). Such boxes turn up in patterns too, so each one still has to be read as a card (identifyOutline).
 * A generator that rests between angles, so the screen stays alive; it returns [{x, y, w, h, deg, s}], the likeliest first.
 * h0: how tall the cards already found are, when known. any: each side may also go from light to dark: a light border, a sleeve's
 * shiny rim, a dark card on a dark patch. taken: cards already read, [{x, y, w}]; nothing is looked for there. near: only at about these angles.
 * ratio: a card's height for its width, less when the phone was held at a slant.
 * Pure, for tests.
 */
export function* findOutlines(rgba, w, h, { h0 = 0, top = 120, least = 0.5, any = false, taken = [], near = null, ratio = 1.39 } = {}) {
  const n = w * h, g = new Float32Array(n), b = new Float32Array(n), RATIO = ratio, TURN = Math.PI / 180;
  for (let i = 0; i < n; i++) g[i] = (rgba[i * 4] * 3 + rgba[i * 4 + 1] * 6 + rgba[i * 4 + 2]) / 10;
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const i = y * w + x; b[i] = (4 * g[i] + 2 * (g[i - 1] + g[i + 1] + g[i - w] + g[i + w]) + g[i - w - 1] + g[i - w + 1] + g[i + w - 1] + g[i + w + 1]) / 16; }
  // the edges, one pixel wide, each with the way it gets lighter
  const gx = new Float32Array(n), gy = new Float32Array(n), mag = new Float32Array(n), ex = [], ey = [], ea = [];
  for (let y = 2; y < h - 2; y++) for (let x = 2; x < w - 2; x++) { const i = y * w + x; gx[i] = (b[i + 1] - b[i - 1]) / 2; gy[i] = (b[i + w] - b[i - w]) / 2; mag[i] = Math.hypot(gx[i], gy[i]); }
  for (let y = 3; y < h - 3; y++) for (let x = 3; x < w - 3; x++) {
    const i = y * w + x, d = Math.abs(gx[i]) > Math.abs(gy[i]) ? 1 : w;
    if (mag[i] >= 6 && mag[i] >= mag[i - d] && mag[i] >= mag[i + d]) { ex.push(x); ey.push(y); ea.push(Math.atan2(gy[i], gx[i]) / TURN); }
  }
  const long = Math.max(w, h), sizes = [];
  for (let s = h0 ? (h0 / RATIO) * 0.78 : long * 0.07; s <= (h0 ? (h0 / RATIO) * 1.28 : long * 0.5) && s * RATIO < long; s *= 1.045) sizes.push(s);
  const D = Math.ceil(Math.hypot(w, h)) + 6, R = D + 1, mid = D / 2, maps = [0, 1, 2, 3].map(() => new Uint16Array(R * R));
  const full = new Uint8Array(n); // 1 where a card's middle can't be any more
  for (const t of taken) { const r = t.w * 0.6; for (let y = Math.max(0, Math.ceil(t.y - r)); y < Math.min(h, t.y + r); y++) for (let x = Math.max(0, Math.ceil(t.x - r)); x < Math.min(w, t.x + r); x++) if (Math.hypot(x - t.x, y - t.y) < r) full[y * w + x] = 1; }
  let found = [];
  for (let deg = 0; deg < 180; deg += 3) {
    if (near && !near.some((a) => Math.abs(((((deg - a) % 90) + 135) % 90) - 45) <= 7)) continue;
    const c = Math.cos(deg * TURN), s = Math.sin(deg * TURN), [A, B, C, E] = maps; for (const m of maps) m.fill(0);
    // in a frame turned by deg: edges getting lighter to the left, right, up and down, then summed along their side
    for (let e = 0; e < ex.length; e++) {
      const a = ((((ea[e] - deg) % 360) + 540) % 360) - 180, k = Math.abs(a) > 168 ? 0 : Math.abs(a) < 12 ? 1 : Math.abs(a + 90) < 12 ? 2 : Math.abs(a - 90) < 12 ? 3 : -1;
      if (k < 0) continue;
      const X = ex[e] - w / 2, Y = ey[e] - h / 2, u = Math.round(X * c + Y * s + mid), v = Math.round(Y * c - X * s + mid);
      for (let d = -1; d <= 1; d++) { const i = k < 2 ? (v + 1) * R + u + d : (v + d) * R + u + 1; maps[k][i] = 1; if (any) maps[k ^ 1][i] = 1; }
    }
    for (let i = R; i < R * R; i++) { A[i] += A[i - R]; B[i] += B[i - R]; }
    for (let v = 0; v < R; v++) for (let i = v * R + 1; i < (v + 1) * R; i++) { C[i] += C[i - 1]; E[i] += E[i - 1]; }
    for (const cw of sizes) {
      const a = Math.round(cw), q = Math.round(cw * RATIO), m = Math.max(1, Math.round(cw * 0.05)), la = a - 2 * m, lq = q - 2 * m;
      for (let v = 2; v + q < D - 2; v++) {
        const r0 = (v + m) * R, r1 = (v + q - m) * R, t0 = v * R, t1 = (v + q) * R;
        for (let u = 2; u + a < D - 2; u++) {
          const sides = A[r1 + u] - A[r0 + u] + B[r1 + u + a] - B[r0 + u + a]; if (sides < lq * (least + 0.1)) continue;
          const ends = C[t0 + u + a - m] - C[t0 + u + m] + E[t1 + u + a - m] - E[t1 + u + m]; if (ends < la * least) continue;
          const like = (sides / lq + ends / la) / 4; if (like < least) continue;
          const U = u + a / 2 - mid, V = v + q / 2 - mid, x = w / 2 + U * c - V * s, y = h / 2 + U * s + V * c;
          if (x < 0 || y < 0 || x >= w || y >= h || full[Math.floor(y) * w + Math.floor(x)]) continue;
          found.push({ x, y, w: cw, h: cw * RATIO, deg, s: like });
        }
      }
    }
    if (found.length > 9000) found = found.sort((x, y) => y.s - x.s).slice(0, 3000);
    yield;
  }
  const out = [];
  for (const f of found.sort((x, y) => y.s - x.s)) {
    if (out.length >= top) break;
    if (!out.some((o) => Math.hypot(o.x - f.x, o.y - f.y) < f.w * 0.15 && Math.abs(o.w / f.w - 1) < 0.1 && Math.abs(((o.deg - f.deg + 270) % 180) - 90) < 7)) out.push(f);
  }
  return out;
}

/** 1 where the photo isn't table: everything the table's colour reaches from the photo's edge is table, so a plain patch inside a card stays card. */
function notTable(diff, cut, w, h, edge) {
  const n = w * h, solid = new Uint8Array(n).fill(1), stack = [];
  const seep = (i) => { if (solid[i] && diff[i] <= cut) { solid[i] = 0; stack.push(i); } };
  for (const e of edge) seep(e[2]);
  while (stack.length) { const i = stack.pop(), x = i % w; if (x) seep(i - 1); if (x < w - 1) seep(i + 1); if (i >= w) seep(i - w); if (i < n - w) seep(i + w); }
  return solid;
}
/** Without lines thinner than about 2 r + 1 pixels: r pixels off every side, then back on. */
function rubbed(a, w, h, r) {
  const pass = (src, want) => { // a pixel turns to want when it or a neighbour is want
    const mid = new Uint8Array(src), out = new Uint8Array(w * h);
    for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) if ((x && src[i - 1] === want) || (x < w - 1 && src[i + 1] === want)) mid[i] = want;
    for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) out[i] = (y && mid[i - w] === want) || (y < h - 1 && mid[i + w] === want) ? want : mid[i];
    return out;
  };
  for (let k = 0; k < r; k++) a = pass(a, 0);
  for (let k = 0; k < r; k++) a = pass(a, 1);
  return a;
}
/** The card-shaped blobs of a mask, each with like: how much it looks like a whole card. */
function shapes(solid, w, h) {
  const n = w * h, seen = new Uint8Array(n), stack = [], out = [];
  for (let s = 0; s < n; s++) {
    if (!solid[s] || seen[s]) continue;
    const blob = []; seen[s] = 1; stack.push(s);
    const grow = (i) => { if (solid[i] && !seen[i]) { seen[i] = 1; stack.push(i); } };
    while (stack.length) { const i = stack.pop(), x = i % w; blob.push(i); if (x) grow(i - 1); if (x < w - 1) grow(i + 1); if (i >= w) grow(i - w); if (i < n - w) grow(i + w); }
    if (blob.length < n * 0.0025) continue;
    const box = tightBox(outline(blob, solid, w, h));
    const fill = blob.length / (box.w * box.h), ratio = box.w / box.h;
    if (ratio > 0.6 && ratio < 0.85 && fill > 0.82) out.push({ ...box, like: fill - 2 * Math.abs(ratio - 0.716) });
  }
  return out;
}
/** Least squares v = a + b x + c y over [[x, y, ...]]. */
function fitPlane(pts, val) {
  let n = 0, sx = 0, sy = 0, xx = 0, xy = 0, yy = 0, v0 = 0, vx = 0, vy = 0;
  for (const p of pts) { const [x, y] = p, v = val(p); n++; sx += x; sy += y; xx += x * x; xy += x * y; yy += y * y; v0 += v; vx += v * x; vy += v * y; }
  const det = n * (xx * yy - xy * xy) - sx * (sx * yy - xy * sy) + sy * (sx * xy - xx * sy);
  if (Math.abs(det) < 1e-9) return null;
  return [
    (v0 * (xx * yy - xy * xy) - sx * (vx * yy - xy * vy) + sy * (vx * xy - xx * vy)) / det,
    (n * (vx * yy - vy * xy) - v0 * (sx * yy - xy * sy) + sy * (sx * vy - vx * sy)) / det,
    (n * (xx * vy - xy * vx) - sx * (sx * vy - vx * sy) + v0 * (sx * xy - xx * sy)) / det,
  ];
}
function outline(blob, solid, w, h) {
  const pts = [];
  for (const i of blob) { const x = i % w, y = (i - x) / w; if (!x || !y || x === w - 1 || y === h - 1 || !solid[i - 1] || !solid[i + 1] || !solid[i - w] || !solid[i + w]) pts.push([x, y]); }
  return pts;
}
/** The smallest box around the points, turned as needed, standing up (w <= h, deg -45 to 135). */
function tightBox(pts) {
  let best = null;
  const at = (deg) => {
    const t = (deg * Math.PI) / 180, c = Math.cos(t), s = Math.sin(t);
    let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9;
    for (const [x, y] of pts) { const u = x * c + y * s, v = y * c - x * s; if (u < u0) u0 = u; if (u > u1) u1 = u; if (v < v0) v0 = v; if (v > v1) v1 = v; }
    const bw = u1 - u0 + 1, bh = v1 - v0 + 1;
    if (!best || bw * bh < best.area) { const u = (u0 + u1) / 2, v = (v0 + v1) / 2; best = { area: bw * bh, deg, w: bw, h: bh, x: u * c - v * s + 0.5, y: u * s + v * c + 0.5 }; }
  };
  for (let d = -45; d < 45; d += 3) at(d);
  const d0 = best.deg; for (let d = d0 - 2; d <= d0 + 2; d++) at(d);
  const { area: _, ...b } = best;
  return b.w <= b.h ? b : { ...b, w: b.h, h: b.w, deg: b.deg + 90 };
}

/**
 * Auto scan: decides from a run of reads when a new card is in the frame. Feed it every read ({best, conf} or null) and it
 * answers {add: {best, conf}} once per card, or {wait}: "look" (nothing there), "hold" (reading), "same" (the card just added
 * is still there, or is back). keyOf(ids) names a card, the same for all its versions.
 * One read can be wrong (a blurred frame, a hand), so a card counts after two reads in a row that agree, and after four when
 * they're unsure. The card just added never counts again on its own: a second copy laid on the first looks exactly like the
 * first one held still, so copies are added by hand (+1 copy).
 */
export class AutoPicker {
  /** nearOf(ids): the same for cards that look alike but for a detail (Flesh and Blood's red, yellow and blue). A read that couldn't
      make out the detail (vague) of a card like the last one is that card, and one that says the detail changed has to say so 3 times. */
  constructor(keyOf, same, nearOf = keyOf) { this.keyOf = keyOf; this.same = same; this.nearOf = nearOf; this.last = null; this.run = []; }
  feed(r) {
    if (!r || !r.best.length) { this.run = []; return { wait: "look" }; }
    const near = this.nearOf(r.best[0].ids), key = r.vague ? null : this.keyOf(r.best[0].ids), alike = this.last?.near === near;
    if (alike && (!key || !this.last.key || key === this.last.key)) { this.run = []; return { wait: "same" }; }
    if (this.run.some((x) => x.near !== near || (key && x.key && x.key !== key))) this.run = [];
    this.run.push({ key, near, best: r.best, mark: r.mark });
    const clear = this.run.filter((x) => x.key), use = clear.length ? clear : this.run;
    if (clear.length < (alike ? 3 : 2) && this.run.length < 4) return { wait: "hold" };
    // the reads together: each picture counts its closest one
    const by = new Map();
    for (const x of use) for (const b of x.best) { const k = b.ids.join(), was = by.get(k); if (!was || b.dist < was.dist) by.set(k, b); }
    const best = [...by.values()].sort((a, b) => a.dist - b.dist).slice(0, Math.max(4, ...use.map((x) => x.best.length)));
    let conf = confidence(best, this.same, r.less);
    if (conf === "unsure" && this.run.length < 4) return { wait: "hold" };
    if (conf === "good" && (clear.length < 2 || use.some((x) => x.mark))) conf = "check";
    this.last = { key: clear[0]?.key || null, near }; this.run = [];
    return { add: { best, conf } };
  }
}
