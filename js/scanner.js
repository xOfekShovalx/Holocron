// The card scanner: the camera with four modes (one card, a 3 x 3 binder page, Auto for a stack shown card after card, Table for
// one photo of loose cards), and a review list before anything is added. Cards are recognised on the device by their picture,
// against the game's fingerprints (data/swu-hashes.json from tools/build_hashes.py, <game>/hashes.json from
// tools/build_game_hashes.py); nothing leaves the phone. scan-core.js has the maths; what differs between the games is in the
// adapter each of them gives (see install).
import { Matcher, hashGray, grayOf, findCard, findGrid, findCards, findOutlines, guideBoxes, confidence, AutoPicker, greys, cutOut, W, H } from "./scan-core.js";

const matchers = new Map(); // fingerprint file -> its Matcher (a promise)
/** Closest-picture distance (bits of 512) above which an unsure match counts as "no card here". */
export const NO_CARD = 160;
/** A game's fingerprints, loaded once on first use. */
export function loadMatcher(fetchJson, file) {
  // Magic's are split into one file for each year (parts), so a new card brings back only the files it's in
  const read = async (d) => new Matcher(d.entries, d.parts ? (await Promise.all(d.parts.map((p) => fetchJson(p)))).map((p) => p.sets) : []);
  if (!matchers.has(file)) matchers.set(file, fetchJson(file).then(read).catch((e) => { matchers.delete(file); throw e; }));
  return matchers.get(file);
}
/**
 * The closest pictures for the fingerprints of one card's crops, and how sure that is. A game whose cards can't all be told apart by
 * their picture gives refine: it gets the closest pictures and a look at the card itself (top: the pixels of its top fifth), and
 * answers with the list in its own order. where(i): where the card lies when it's picture i, called only when needed.
 */
function answer(matcher, v, { same, refine, tidy, reach = 12 }, where) {
  let best = matcher.bestOf(v, refine ? reach : 4), vague = false, mark = false;
  if (refine && best.length && best[0].dist <= NO_CARD - matcher.less) {
    const r = refine(best, { matcher, dist: (i) => Math.min(...v.map((w) => matcher.distTo(i, w))), top: () => where(best[0].i) });
    best = r.best; vague = !!r.vague; mark = !!r.mark;
  }
  const conf = confidence(best, same, matcher.less);
  return { best: tidy ? tidy(best) : best, conf: mark && conf === "good" ? "check" : conf, ...(vague ? { vague } : {}), ...(mark ? { mark } : {}), ...(matcher.less ? { less: matcher.less } : {}) };
}
/** The top fifth of a card, upright, 300 pixels wide. card: its middle, size and turn in src's pixels. */
function topOf(src, card) {
  const w = 300, h = w / 0.716, c = document.createElement("canvas"); c.width = w; c.height = Math.round(h / 5);
  const x = c.getContext("2d", { willReadFrequently: true }); x.imageSmoothingEnabled = true; x.imageSmoothingQuality = "high";
  x.fillStyle = "#000"; x.fillRect(0, 0, c.width, c.height);
  x.translate(w / 2, h / 2); x.scale(w / card.w, h / card.h); x.rotate((-card.deg * Math.PI) / 180); x.translate(-card.x, -card.y); x.drawImage(src, 0, 0);
  return { px: x.getImageData(0, 0, c.width, c.height).data, w: c.width, h: c.height };
}
/** A card's box after moving, turning and sizing it by at: [size, dx, dy, tilt, tall, skew], as crop() of upright takes them (that one without skew, see cutOut). */
function moved(card, [k, dx, dy, tilt = 0, tall = 1, skew = 0], flip = false) {
  const t = (card.deg * Math.PI) / 180, X = dx * card.w, Y = dy * card.h;
  return { x: card.x + X * Math.cos(t) - Y * Math.sin(t), y: card.y + X * Math.sin(t) + Y * Math.cos(t), w: card.w * k, h: card.h * k * tall, deg: card.deg + tilt + (flip ? 180 : 0), skew };
}
/** Moves, turns and sizes a crop until it fits picture i best. hash(at): the fingerprint there. Returns {at, d}: the place, and how far it still is. */
function fitTo(matcher, i, hash, at = [1, 0, 0, 0, 1], steps = [[0.04, 0.04, 0.03, 2, 0.04], [0.02, 0.02, 0.015, 1, 0.02]]) {
  let d = matcher.distTo(i, hash(at));
  for (const step of steps) for (let round = 0; round < 3; round++) {
    let better = false;
    for (let j = 0; j < step.length; j++) for (const way of [-1, 1]) { const p = [...at]; p[j] += way * step[j]; const e = matcher.distTo(i, hash(p)); if (e < d) { d = e; at = p; better = true; } }
    if (!better) break;
    if (d > FAR + 15) return { at, d }; // still nothing like it
  }
  return { at, d };
}
/** The top of a card that was matched with rough crops: the closest crop, fitted a little better first. crops: [at] in v's order. */
function fittedTop(src, card, matcher, i, v, crops, crop, flip) {
  let n = 0, d = 513; v.forEach((w, j) => { const e = matcher.distTo(i, w); if (e < d) { d = e; n = j; } });
  const hash = (p) => { const g = crop(...p); return hashGray(flip ? turn(g) : g); };
  const at = [...crops[n], 0, 1].slice(0, 5);
  return topOf(src, moved(card, fitTo(matcher, i, hash, at, [[0.02, 0.015, 0.012, 1, 0.015], [0.01, 0.008, 0.006, 0.5, 0.008]]).at, flip));
}

/**
 * Recognises the card inside box (pixels of the source canvas): finds the card's edges, turns it upright and compares it.
 * Returns {best: [{ids, dist}], conf} or null for an empty box (grid mode).
 */
export function identify(src, box, matcher, { mustHaveCard = false, same, refine, tidy, reach, light = false } = {}) {
  // a little room around the guide, as cards are rarely laid exactly on it
  const mx = box.w * 0.08, my = box.h * 0.06;
  const bx = Math.max(0, Math.round(box.x - mx)), by = Math.max(0, Math.round(box.y - my));
  const bw = Math.min(src.width - bx, Math.round(box.w + 2 * mx)), bh = Math.min(src.height - by, Math.round(box.h + 2 * my));
  // find the card on a small copy
  const s = Math.min(1, 320 / Math.max(bw, bh)), sw = Math.max(8, Math.round(bw * s)), sh = Math.max(8, Math.round(bh * s));
  const small = document.createElement("canvas"); small.width = sw; small.height = sh;
  const sc = small.getContext("2d", { willReadFrequently: true });
  sc.drawImage(src, bx, by, bw, bh, 0, 0, sw, sh);
  const f = findCard(sc.getImageData(0, 0, sw, sh).data, sw, sh);
  if (!f && !mustHaveCard) return null; // an empty square of the grid
  // Where the card is: first the guide itself (people line the card up with it), then the edges found, if they have a
  // card's shape. A card is 63 x 88 mm (0.716); a box found sideways is a leader or base lying across.
  const bases = [], R = 0.716;
  { let w = box.w, h = box.h; if (w / h > R) w = h * R; else h = w / R; bases.push([box.x + (box.w - w) / 2, box.y + (box.h - h) / 2, w, h, false]); }
  if (f) {
    const fx = bx + f.x / s, fy = by + f.y / s, fw = f.w / s, fh = f.h / s, a = fw / fh;
    if (a > R * 0.85 && a < R * 1.15) bases.push([fx, fy, fw, fh, false]);
    else if (a > (1 / R) * 0.85 && a < (1 / R) * 1.15) bases.push([fx, fy, fw, fh, true]);
  }
  // the box is never exact: compare crops a little bigger, smaller and to each side; the closest picture wins
  const out = document.createElement("canvas"); out.width = W; out.height = H;
  const oc = out.getContext("2d", { willReadFrequently: true });
  oc.imageSmoothingEnabled = true; oc.imageSmoothingQuality = "high";
  const variants = [], places = [];
  for (const [cx, cy, cw, ch, land] of bases) {
    for (const k of light ? [0.94, 1.02] : [0.88, 0.94, 1, 1.06]) for (const dy of [-0.04, 0, 0.04]) for (const dx of [-0.04, 0, 0.04]) {
      const vw = cw * k, vh = ch * k, vx = cx + (cw - vw) / 2 + dx * cw, vy = cy + (ch - vh) / 2 + dy * ch;
      oc.setTransform(1, 0, 0, 1, 0, 0); oc.clearRect(0, 0, W, H);
      if (land) { oc.translate(W, 0); oc.rotate(Math.PI / 2); oc.drawImage(src, vx, vy, vw, vh, 0, 0, H, W); }
      else oc.drawImage(src, vx, vy, vw, vh, 0, 0, W, H);
      variants.push(hashGray(grayOf(oc.getImageData(0, 0, W, H).data)));
      places.push({ x: vx + vw / 2, y: vy + vh / 2, w: land ? vh : vw, h: land ? vw : vh, deg: land ? -90 : 0 });
    }
  }
  const r = answer(matcher, variants, { same, refine, tidy, reach }, (i) => {
    const d = variants.map((w) => matcher.distTo(i, w)), card = places[d.indexOf(Math.min(...d))], crop = upright(src, card);
    return fittedTop(src, card, matcher, i, [variants[0]], [[1, 0, 0]], crop, false);
  }), { best, conf } = r;
  // No card at all (a leg, a table): measured on simulated photos, a real card's closest picture differs in at most 150 of the
  // 512 bits, while photos without a card never came closer than 166, and were never sure of their answer.
  if (!best.length || (best[0].dist > NO_CARD - matcher.less && conf === "unsure")) return null;
  return r;
}

/** One card in a photo: as identify, and when that isn't sure (uneven light, a card off the frame) by its shape on the table, and in a
 *  photo from the gallery (photo: true), where nobody lined it up, in the middle and by its outline too. */
export function identifyOne(src, box, matcher, { photo = false, ...opts } = {}) {
  let r = identify(src, box, matcher, { ...opts, mustHaveCard: true });
  if (r && r.conf !== "unsure") return r;
  for (const card of looseCards(src).sort((a, b) => b.h - a.h).slice(0, 2)) {
    const r2 = identifyLoose(src, card, matcher, opts);
    if (r2 && (!r || r2.best[0].dist < r.best[0].dist)) r = r2;
  }
  if (!photo || (r && r.conf !== "unsure")) return r;
  for (const k of [0.72, 0.86]) { // in the middle, with table around it
    const r2 = identify(src, { x: box.x + (box.w * (1 - k)) / 2, y: box.y + (box.h * (1 - k)) / 2, w: box.w * k, h: box.h * k }, matcher, { ...opts, mustHaveCard: true });
    if (r2 && (!r || r2.best[0].dist < r.best[0].dist)) r = r2;
  }
  if (r && r.conf !== "unsure") return r;
  const look = tableCards(src, matcher, { ...opts, budget: 3000 }); let step; while (!(step = look.next()).done);
  for (const c of step.value) if (c.r && (!r || c.r.best[0].dist < r.best[0].dist)) r = c.r;
  return r;
}
/**
 * A photo of a 3 x 3 page (from the gallery, or the camera with no frames lined up): finds the 9 pockets, then each card in
 * them. Returns {box: the page found or null, grid: the 9 pockets, cells: 9 results (null for an empty pocket)}.
 * The page may be turned a little: the grid is looked for at -4, -2, 0, 2 and 4 degrees.
 */
export function scanPhoto(src, matcher, opts = {}) {
  const s = Math.min(1, 240 / Math.max(src.width, src.height)), sw = Math.round(src.width * s), sh = Math.round(src.height * s);
  const small = document.createElement("canvas"); small.width = sw; small.height = sh;
  const sc = small.getContext("2d", { willReadFrequently: true });
  let found = null;
  for (const deg of [0, -2, 2, -4, 4]) {
    sc.setTransform(1, 0, 0, 1, 0, 0); sc.fillStyle = "#000"; sc.fillRect(0, 0, sw, sh);
    sc.translate(sw / 2, sh / 2); sc.rotate((deg * Math.PI) / 180); sc.translate(-sw / 2, -sh / 2); sc.drawImage(src, 0, 0, sw, sh);
    const f = findGrid(sc.getImageData(0, 0, sw, sh).data, sw, sh);
    if (f && (!found || f.score > found.score)) found = { ...f, deg };
  }
  if (!found) return { box: null, grid: null, cells: Array(9).fill(null) };
  // the photo turned the same way, at full size
  let img = src;
  if (found.deg) {
    img = document.createElement("canvas"); img.width = src.width; img.height = src.height;
    const c = img.getContext("2d"); c.fillStyle = "#000"; c.fillRect(0, 0, img.width, img.height);
    c.translate(img.width / 2, img.height / 2); c.rotate((found.deg * Math.PI) / 180); c.translate(-img.width / 2, -img.height / 2); c.drawImage(src, 0, 0);
  }
  let grid = found.cells.map((b) => ({ x: b.x / s, y: b.y / s, w: b.w / s, h: b.h / s }));
  // a page with an empty row or column can fit one pocket off: try the grid moved one pocket each way, keep what matches most
  const px = grid[1].x - grid[0].x, py = grid[3].y - grid[0].y;
  const one = document.createElement("canvas"); one.width = W; one.height = H;
  const oc = one.getContext("2d", { willReadFrequently: true });
  const quick = (b) => { oc.drawImage(img, b.x, b.y, b.w, b.h, 0, 0, W, H); return matcher.best(hashGray(grayOf(oc.getImageData(0, 0, W, H).data)), 1)[0]?.dist ?? 512; };
  let bestShift = null;
  for (const dy of [0, -1, 1]) for (const dx of [0, -1, 1]) {
    const g2 = grid.map((b) => ({ ...b, x: b.x + dx * px, y: b.y + dy * py }));
    const x0 = g2[0].x, y0 = g2[0].y, x1 = g2[8].x + g2[8].w, y1 = g2[8].y + g2[8].h;
    if (x0 < -px * 0.3 || y0 < -py * 0.3 || x1 > img.width + px * 0.3 || y1 > img.height + py * 0.3) continue;
    const score = g2.reduce((a, b) => a + Math.max(0, 170 - quick(b)), 0);
    if (!bestShift || score > bestShift.score) bestShift = { score, g2 };
  }
  if (bestShift) grid = bestShift.g2;
  const box = { x: grid[0].x, y: grid[0].y, w: grid[8].x + grid[8].w - grid[0].x, h: grid[8].y + grid[8].h - grid[0].y };
  // a photo taken at an angle bends the grid: a pocket that comes back empty or unsure is looked at again a little to each side
  const cells = grid.map((b) => {
    let r = identify(img, b, matcher, opts);
    if (r && r.conf !== "unsure") return r;
    for (const [dx, dy] of [[0, -0.1], [0, 0.1], [-0.1, 0], [0.1, 0], [-0.08, -0.08], [0.08, -0.08], [-0.08, 0.08], [0.08, 0.08]]) {
      const r2 = identify(img, { ...b, x: b.x + dx * b.w, y: b.y + dy * b.h }, matcher, { ...opts, light: true });
      if (r2 && (!r || r2.best[0].dist < r.best[0].dist)) r = r2;
      if (r && r.conf === "good") break;
    }
    return r;
  });
  return { box, grid, deg: found.deg, cells };
}

/**
 * A photo of loose cards: where they are (findCards on a small copy), in the photo's own pixels, row by row.
 */
export function looseCards(src) {
  const { px, w, h, s } = smallCopy(src), cards = findCards(px, w, h);
  return Object.assign(cards.map((b) => ({ x: b.x / s, y: b.y / s, w: b.w / s, h: b.h / s, deg: b.deg })), { more: cards.more });
}
/**
 * Finds and reads every card in a photo of a table. A generator that rests between steps, so the screen can show how far it is:
 * it yields {cards, note} and returns the cards, [{box, r}] (r null: looks like a card, but can't be read).
 * First by the table's plain colour (looseCards). When something card-sized is left over, or nothing was found, the table isn't
 * plain or cards lie over each other: then by outline, twice, the second time less strict and only for the size of the cards found.
 */
export function* tableCards(src, matcher, { budget = 7000, ...opts } = {}) {
  const boxes = looseCards(src), cards = [];
  for (const [i, box] of boxes.entries()) { yield { cards, note: `Reading card ${i + 1} of ${boxes.length}…` }; cards.push({ box, r: identifyLoose(src, box, matcher, opts) }); }
  if (!boxes.more) return cards;
  const { px, w, h, s } = smallCopy(src), tried = [], start = performance.now(), grey = photoGreys(src);
  let end = start + budget; // while cards keep turning up it goes on a little longer
  // a busy table blurs the shapes found so far too: fit them, so the size to look for is right
  for (const [i, c] of cards.entries()) { yield { cards, note: "Looking for more cards…" }; const r = c.r && identifyOutline(src, c.box, matcher, { ...opts, grey }); if (r && r.best[0].dist < c.r.best[0].dist) cards[i] = { box: r.box, r }; }
  const sure = () => cards.filter((c) => c.r && c.r.conf !== "unsure"), late = () => performance.now() > end;
  // reads the places given, the likeliest first, until there's no time or enough() says so; true when a card was read
  function* tryAll(places, enough = () => false) {
    let any = false;
    for (const box of places) {
      const i = cards.findIndex((c) => Math.hypot(c.box.x - box.x, c.box.y - box.y) < Math.max(c.box.w, box.w) * 0.5);
      if (cards[i]?.r && cards[i].r.conf !== "unsure" || tried.some((t) => Math.hypot(t.x - box.x, t.y - box.y) < box.w * 0.05 && Math.abs(t.w / box.w - 1) < 0.05 && Math.abs(t.deg - box.deg) < 4)) continue;
      if (late() || enough()) break;
      if (!within(box, src)) continue;
      tried.push(box); yield { cards, note: "Looking for more cards…" };
      const r = identifyOutline(src, box, matcher, { ...opts, grey, wide: box.wide }); if (!r || (cards[i]?.r && cards[i].r.best[0].dist <= r.best[0].dist)) continue;
      cards.splice(i < 0 ? cards.length : i, i < 0 ? 0 : 1, { box: r.box, r }); any = true; end = Math.max(end, Math.min(start + 2 * budget, performance.now() + budget / 2));
    }
    return any;
  }
  function* outlines(o) {
    const search = findOutlines(px, w, h, o); let step, n = 0;
    while (!(step = search.next()).done) { if (!(n++ % 6)) yield { cards, note: "Looking for more cards…" }; if (late()) return []; }
    return step.value.map((b) => ({ x: b.x / s, y: b.y / s, w: b.w / s, h: b.h / s, deg: b.deg }));
  }
  // the cards in one photo are about one size, so a few that were read are enough to look for the rest in a narrower, quicker way
  const enough = () => sure().length > 2;
  // a phone held at a slant makes them look shorter: that's tried when the usual shape gave too little
  for (const ratio of [1.39, 1.24]) if (!enough() && !late()) yield* tryAll(yield* outlines({ least: 0.38, top: 240, any: true, ratio }), enough);
  // first at the angles of the cards found, as people lay them alike, then at every other one
  for (let round = 0, crooked = false; round < 5 && sure().length > 1 && !late(); round++) {
    while (yield* tryAll(beside(sure().map((c) => c.box), src)));
    const got = sure().map((c) => c.box), middle = (f) => got.map(f).sort((x, y) => x - y)[got.length >> 1];
    const more = yield* tryAll(yield* outlines({ h0: middle((c) => c.h) * s, least: 0.4, any: true, top: 160, ratio: Math.min(1.42, Math.max(1.2, middle((c) => c.h / c.w))), near: crooked ? null : got.map((c) => c.deg), taken: got.map((c) => ({ x: c.x * s, y: c.y * s, w: c.w * s })) }));
    if (!more && crooked) break;
    crooked = !more;
  }
  return cards;
}
/** Where more cards may lie when some are found: people lay them in rows, so a step on from each card, as far as its neighbours are apart. */
function beside(boxes, src) {
  const steps = [], out = [], at = (c, x, y) => { const t = (c.deg * Math.PI) / 180, cs = Math.cos(t), sn = Math.sin(t); return [(x * cs + y * sn) / c.w, (y * cs - x * sn) / c.h]; };
  for (const c of boxes) for (const o of boxes) { const [u, v] = c === o ? [0, 0] : at(c, o.x - c.x, o.y - c.y); if (Math.hypot(u, v) > 0.8 && ((Math.abs(u) < 1.6 && Math.abs(v) < 0.25) || (Math.abs(u) < 0.25 && Math.abs(v) < 1.6))) steps.push([o.x - c.x, o.y - c.y]); }
  // several cards often point to the same place, each a little off: take the middle of what they say, the most agreed on first
  for (const c of boxes) for (const [x, y] of steps) for (const way of [1, -1]) {
    const p = { x: c.x + way * x, y: c.y + way * y, c };
    if (p.x < 0 || p.y < 0 || p.x > src.width || p.y > src.height || boxes.some((o) => Math.hypot(o.x - p.x, o.y - p.y) < c.w * 0.6)) continue;
    const g = out.find((o) => Math.hypot(o[0].x - p.x, o[0].y - p.y) < c.w * 0.4); if (g) g.push(p); else out.push([p]);
  }
  const mean = (g, f) => g.reduce((a, p) => a + f(p), 0) / g.length;
  return out.sort((a, b) => b.length - a.length).map((g) => ({ x: mean(g, (p) => p.x), y: mean(g, (p) => p.y), w: mean(g, (p) => p.c.w), h: mean(g, (p) => p.c.h), deg: g[0].c.deg, wide: true }));
}
/** Whether nearly all of a box is in the photo: what's cut off can't be read, and the empty part looks like plain cards. */
function within(box, src) {
  let n = 0;
  for (let x = -0.45; x < 0.5; x += 0.15) for (let y = -0.45; y < 0.5; y += 0.15) { const p = moved(box, [1, x, y]); if (p.x > 0 && p.y > 0 && p.x < src.width && p.y < src.height) n++; }
  return n >= 42; // of 49
}
const photoGreys = (src) => { const { px, w, h, s } = smallCopy(src, 1400); return greys(px, w, h, s); }; // plenty: a card is compared 96 pixels wide
function smallCopy(src, long = 400) {
  const s = Math.min(1, long / Math.max(src.width, src.height)), w = Math.round(src.width * s), h = Math.round(src.height * s);
  const small = document.createElement("canvas"); small.width = w; small.height = h;
  const sc = small.getContext("2d", { willReadFrequently: true });
  sc.imageSmoothingEnabled = true; sc.imageSmoothingQuality = "high"; sc.drawImage(src, 0, 0, w, h);
  return { px: sc.getImageData(0, 0, w, h).data, w, h, s };
}
const turn = (g) => g.map((row) => [...row].reverse()).reverse();
/** One loose card turned upright on a small patch, with room around it; crop(k, dx, dy, tilt, tall) cuts it out a little bigger, aside or turned. */
function upright(src, card) {
  const cw = W * 1.5, ch = cw / 0.716, pw = Math.round(cw * 1.5), ph = Math.round(ch * 1.5);
  const patch = document.createElement("canvas"); patch.width = pw; patch.height = ph;
  const pc = patch.getContext("2d", { willReadFrequently: true });
  pc.fillStyle = "#000"; pc.fillRect(0, 0, pw, ph); pc.imageSmoothingEnabled = true; pc.imageSmoothingQuality = "high";
  pc.translate(pw / 2, ph / 2); pc.scale(cw / card.w, ch / card.h); pc.rotate((-card.deg * Math.PI) / 180); pc.translate(-card.x, -card.y);
  pc.drawImage(src, 0, 0);
  const out = document.createElement("canvas"); out.width = W; out.height = H;
  const oc = out.getContext("2d", { willReadFrequently: true });
  oc.imageSmoothingEnabled = true; oc.imageSmoothingQuality = "high";
  return (k, dx, dy, tilt = 0, tall = 1) => {
    const w = cw * k, h = ch * k * tall;
    oc.setTransform(1, 0, 0, 1, 0, 0);
    if (tilt) { oc.translate(W / 2, H / 2); oc.scale(W / w, H / h); oc.rotate((-tilt * Math.PI) / 180); oc.translate(-pw / 2 - dx * cw, -ph / 2 - dy * ch); oc.drawImage(patch, 0, 0); }
    else oc.drawImage(patch, (pw - w) / 2 + dx * cw, (ph - h) / 2 + dy * ch, w, h, 0, 0, W, H);
    return grayOf(oc.getImageData(0, 0, W, H).data);
  };
}
/** Recognises one loose card from looseCards, whichever end is up. Returns {best, conf} or null when it can't be read. */
export function identifyLoose(src, card, matcher, opts = {}) {
  const crop = upright(src, card);
  // which end is up, from a quick look
  const quick = [0.95, 1, 1.05].map((k) => crop(k, 0, 0));
  const up = matcher.bestOf(quick.map(hashGray), 1)[0].dist, down = matcher.bestOf(quick.map((g) => hashGray(turn(g))), 1)[0].dist;
  const flip = down < up, hash = flip ? (g) => hashGray(turn(g)) : hashGray, crops = [];
  const around = (ks) => { const v = []; for (const k of ks) for (const dy of [-0.025, 0, 0.025]) for (const dx of [-0.025, 0, 0.025]) { crops.push([k, dx, dy]); v.push(hash(crop(k, dx, dy))); } return v; };
  let v = around([0.96, 1, 1.04]);
  // a black border on a dark table disappears, and the shape found is only the inside of the card: look a little wider
  if (matcher.bestOf(v, 1)[0].dist > 100) v = v.concat(around([0.91, 1.09, 1.14]));
  const r = answer(matcher, v, opts, (i) => fittedTop(src, card, matcher, i, v, crops, crop, flip));
  return r.best[0].dist > NO_CARD - matcher.less && r.conf === "unsure" ? null : r;
}
/**
 * Recognises a card from its outline (findOutlines), or says it isn't one: null. The outline is only roughly right, so the box is
 * moved, turned and sized until it fits the closest picture best. A real card then comes much closer than a piece of a playmat.
 * Returns {best, conf, box}, box being where it fits. wide: the place is a guess, so look further around it.
 * grey: photoGreys(src), made once when many places in one photo are tried.
 */
export function identifyOutline(src, card, matcher, opts = {}) {
  const sides = opts.wide ? [-0.1, -0.05, 0, 0.05, 0.1].flatMap((y) => [-0.1, -0.05, 0, 0.05, 0.1].map((x) => [x, y * 0.72])) : [[0, 0], [0.035, 0], [-0.035, 0], [0, 0.025], [0, -0.025]];
  const grey = opts.grey || photoGreys(src), crop = (...at) => cutOut(grey, moved(card, at)), spots = (opts.wide ? [0.9, 1] : [0.93, 0.98, 1.03]).flatMap((k) => sides.map((d) => [k, ...d, 0, 1, 0])), quick = spots.map((p) => crop(...p));
  // the closest pictures, either end up; where a card is likely (wide) the next ones get a try too, as a rough crop can favour a wrong one
  const ways = [quick.map(hashGray), quick.map((g) => hashGray(turn(g)))], near = ways.flatMap((v, k) => matcher.bestOf(v, 8, 200).map((e) => ({ ...e, flip: !!k }))).sort((x, y) => x.dist - y.dist);
  if (!near.length) return null;
  let flip, hash, at, d = 513;
  for (const e of near.slice(0, opts.wide ? 4 : 1)) {
    if (e.dist > 172 - matcher.less) break;
    const h = (p) => { const g = crop(...p); return hashGray(e.flip ? turn(g) : g); }, far = ways[+e.flip].map((v) => matcher.distTo(e.i, v));
    const f = fitTo(matcher, e.i, h, spots[far.indexOf(Math.min(...far))], [[0.04, 0.04, 0.03, 2, 0.04, 3], [0.02, 0.02, 0.015, 1, 0.02, 1.5]]);
    if (f.d < d) { ({ at, d } = f); flip = e.flip; hash = h; }
    if (d <= FIT - matcher.less) break;
  }
  // Bent, faded or shiny: further off, but no other card comes anywhere near it. By chance the second closest is always close behind.
  const alone = () => { const all = matcher.bestOf(ways[+flip], 8), other = all.find((e) => !opts.same?.(all[0], e) && e !== all[0]); return !!other && other.dist - all[0].dist >= ALONE; };
  if (d > FAR || (d > FIT - matcher.less && !alone()) || !within(moved(card, at), src)) return null;
  const v = [at, ...[[0.015, 0, 0], [-0.015, 0, 0], [0, 0.012, 0], [0, -0.012, 0], [0, 0, 0.012], [0, 0, -0.012]].map((o) => at.map((x, j) => x + (o[j] || 0)))].map(hash);
  return { ...answer(matcher, v, opts, () => topOf(src, moved(card, at, flip))), box: moved(card, at) };
}
/** How far a fitted outline may still be from its card's picture. */
const FIT = 135;
/** The same when the next card is at least ALONE bits further off. */
const FAR = 145, ALONE = 28;

/** A version's name without its foil: "Hyperspace Foil" and "Hyperspace" are one version, and so are "Foil" and "Normal". */
export const versionOf = (variant) => (variant || "").replace(/\s*Foil/, "").trim() || "Normal";

/** Names people can tell apart for the phone's cameras: Android's are "camera2 0, facing back", an iPhone's are fine as they are. */
export function cameraNames(list) {
  const side = list.map((d) => (/facing back|\bback\b|rear|environment/i.test(d.label) ? "Back" : /facing front|\bfront\b|user/i.test(d.label) ? "Front" : ""));
  return list.map((d, i) => {
    const same = side.filter((s) => s === side[i]).length, n = side.slice(0, i + 1).filter((s) => s === side[i]).length;
    const plain = !d.label || /^camera\d? \d+, facing/i.test(d.label);
    return { id: d.deviceId, name: plain ? `${side[i] || "Camera"}${side[i] ? " camera" : ""}${same > 1 ? " " + n : ""}` : d.label.replace(/\s*\([0-9a-f:]+\)$/i, "") };
  });
}

export function pickId(ids, foil) {
  const f = ids.find((id) => /\dF$/.test(id)), plain = ids.find((id) => !/\dF$/.test(id));
  return (foil ? f || plain : plain || f) || ids[0];
}

/**
 * Sets up the scanner on the page. x: { S, esc, toast, renderModal, fetchJson, plural, changed, prefs: {get, set}, game }.
 * game() gives the open game's adapter (null: it has no scanner):
 *   file          its fingerprints
 *   list          the name its list of scanned cards is kept under
 *   group(ids)    the card and version a picture shows; two answers with the same group aren't rivals
 *   key(ids)      the card alone, for Auto: the same for all its versions
 *   near(ids)     looser still, when the picture can't always tell cards apart (else left out)
 *   pick(ids, foil)  which of a picture's cards to add
 *   show(id)      { pic, name (HTML), line (text) }, or null when the card isn't there any more
 *   refine        see answer(); left out when pictures are enough
 *   tidy(best)    the order "Other match" goes through them, when closest first isn't the best one (the first stays first)
 *   detail        how wide Auto reads a card, in pixels (240 when left out)
 *   foils         false: no picture has a foil and a normal copy, so there is no Foil button; true: only on cards that have both
 *   reach         how many of the closest pictures refine gets (12 when left out)
 *   review        the kind of the game's import screen, which gets { result: { lines, cards, add: {id: copies}, unmatched }, scan, newName }
 */
export function install(x) {
  const { S, esc, toast, renderModal, fetchJson, plural } = x;
  let stream = null, root = null;
  let auto = null; // auto scan while it's on: {picker, paused, mine: the copies of the last card, note, kind, run}
  let still = null; // the table photo on screen: {canvas, cards: [{box, r, pick, foil, out}], sel, left: files still to read, busy}
  let awake = null, drawnFor = "", loading = false; // loading: the fingerprints are on their way (a few seconds the first time, 6 MB for Magic)

  // each game has its own list of scanned cards
  const G = () => x.game();
  const state = () => ((S.scan ||= {})[G().list] ||= { mode: "one", foil: false, items: [], kept: null });
  // The list is kept on the device, so a long stack isn't lost when the app closes. It's read once, before anything is written.
  const loadKept = () => { const st = state(), name = G().list; return st.kept || (st.kept = Promise.resolve(x.prefs?.get(name)).catch(() => null).then((v) => {
    const old = (Array.isArray(v) ? v : []).filter((it) => it?.best?.[it.pick]?.ids?.length);
    st.items = [...old, ...st.items]; return old.length;
  })); };
  const save = () => { const st = state(), name = G().list; st.sure = false; return loadKept().then(() => x.prefs?.set(name, st.items)).catch(() => {}); };
  const put = (items) => { state().items.push(...items); save(); };

  const sameCard = (a, b) => G().group(a.ids) === G().group(b.ids);
  const how = () => ({ same: sameCard, refine: G().refine, tidy: G().tidy, reach: G().reach });
  const idOf = (it) => G().pick(it.best[it.pick].ids, it.foil);
  const cardOf = (it) => G().show(idOf(it));
  /** Whether Foil changes anything for this card. */
  const foilable = (it) => { const g = G(), ids = it.best[it.pick].ids; return g.foils === undefined || (g.foils && g.pick(ids, true) !== g.pick(ids, false)); };
  const matcherOf = () => loadMatcher(fetchJson, G().file);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  // a breath between cards: the screen draws, and X, Back and the mode switch still answer while cards are read
  const breathe = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
  const $ = (q) => root?.querySelector(q);

  // room kept clear of the frames for the top buttons and the shutter bar
  const insets = () => [$(".scan-top")?.offsetHeight || 0, $(".scan-bar")?.offsetHeight || 0];

  // how the video sits on the screen: it fills it, cropped like object-fit: cover
  function videoFit(video) {
    const r = video.getBoundingClientRect(), vw = video.videoWidth, vh = video.videoHeight, k = Math.max(r.width / vw, r.height / vh);
    return { r, k, ox: (r.width - vw * k) / 2, oy: (r.height - vh * k) / 2 };
  }
  function boxesOnVideo(video) {
    // the guide boxes in the video's own pixels
    const { r, k, ox, oy } = videoFit(video);
    return guideBoxes(state().mode, r.width, r.height, ...insets()).map((b) => ({ x: (b.x * r.width - ox) / k, y: (b.y * r.height - oy) / k, w: (b.w * r.width) / k, h: (b.h * r.height) / k }));
  }

  function drawGuides() {
    const g = $(".scan-guides"); if (!g) return;
    const r = g.getBoundingClientRect(), [top, bottom] = insets(); drawnFor = [top, bottom].join();
    g.innerHTML = guideBoxes(state().mode, r.width, r.height, top, bottom).map((b) => `<div class="scan-box" data-x="${b.x}" data-y="${b.y}" data-w="${b.w}" data-h="${b.h}"></div>`).join("");
    g.querySelectorAll(".scan-box").forEach((el) => {
      el.style.left = el.dataset.x * 100 + "%"; el.style.top = el.dataset.y * 100 + "%";
      el.style.width = el.dataset.w * 100 + "%"; el.style.height = el.dataset.h * 100 + "%";
    });
    const s = $(".scan-still"); if (s) { s.style.top = top + "px"; s.style.bottom = bottom + "px"; }
  }

  // ---- the bar at the bottom: a panel (Auto and Table), the modes, the list so far, the button, Review
  const btn = (k, text, cls = "") => `<button class="${cls}" data-scan="${k}">${text}</button>`;
  const cardPanel = (it, title, btns) => { const c = cardOf(it); return `<span class="scan-pic">${c?.pic || ""}</span>
      <div class="grow"><b>${title || c?.name || ""}</b><span class="scan-sub">${esc(c?.line || "")}</span><div class="scan-btns">${btns}</div></div>`; };
  function panelHtml() {
    const st = state();
    if (st.mode === "auto") {
      const it = auto?.mine[auto.mine.length - 1];
      if (!it) return "";
      const c = cardOf(it), n = auto.mine.length;
      return cardPanel(it, `${c?.name || ""}${n > 1 ? ` <span class="scan-x">×${n}</span>` : ""}`, btn("plus", "+1 copy") + (foilable(it) ? btn("lastfoil", "Foil", it.foil ? "on" : "") : "") + btn("undo", "Undo"));
    }
    if (st.mode !== "table" || !still) return "";
    if (still.busy) return `<div class="grow"><b>${esc(still.busy)}</b><span class="scan-sub">Keep the app open.</span></div>`;
    const got = still.cards.filter((c) => c.r && !c.out), doubt = got.filter((c) => c.r.conf !== "good").length, sel = still.cards[still.sel];
    if (sel?.r) return cardPanel({ best: sel.r.best, pick: sel.pick, foil: sel.foil }, "", (sel.r.best.length > 1 ? btn("tnext", "Other match") : "") + (foilable({ best: sel.r.best, pick: sel.pick }) ? btn("tfoil", "Foil", sel.foil ? "on" : "") : "") + btn("tout", sel.out ? "Put back" : "Leave out"));
    const missed = still.cards.filter((c) => !c.r).length;
    return `<div class="grow"><b>${plural(got.length, "card")} found${doubt ? `, ${doubt} to check` : ""}</b>
      <span class="scan-sub">${sel ? "This one couldn't be read. Scan it on its own." : missed ? `${missed} couldn't be read (red). Tap a card to fix it.` : got.length ? "Tap a card to fix it or leave it out." : "Use a plain table and leave a gap between the cards."}</span>
      <div class="scan-btns">${btn("retake", still.left.length || still.file ? "Skip" : "Retake")}${got.length ? btn("keep", `Keep ${plural(got.length, "card")}`, "main") : ""}</div></div>`;
  }

  // What a mode is for: shown for a few seconds when the scanner opens and when the mode changes, over the picture, so nothing moves.
  const HINTS = {
    one: ["One card at a time", "Hold it inside the frame, then tap the button."],
    grid: ["A binder page of 9 cards", "Fit the page into the frames, then tap the button."],
    auto: ["Show one card after another", "Each one is added on its own when the app is sure of it. Doubtful ones are marked in Review."],
    table: ["One photo of loose cards", "Lay them side by side, then tap the button. They can lie crooked or upside down."],
  };
  let hintEnd = 0;
  function hint() {
    const el = $(".scan-hint"); if (!el) return;
    const [title, text] = HINTS[state().mode]; el.innerHTML = `<b>${title}</b><span class="scan-sub">${text}</span>`;
    el.classList.add("on"); clearTimeout(hintEnd); hintEnd = setTimeout(hideHint, 4500);
  }
  function hideHint() { clearTimeout(hintEnd); $(".scan-hint")?.classList.remove("on"); }

  function drawBar() {
    const st = state(), b = $(".scan-bar"); if (!b) return;
    const n = st.items.length, check = st.items.filter((it) => it.conf !== "good").length, nocam = root.classList.contains("nocam");
    root.dataset.mode = st.mode;
    $(".scan-count").textContent = n ? plural(n, "card") : loading ? "Loading the card list…" : nocam ? "Tap Photos to pick pictures" : "No cards yet";
    $(".scan-check").textContent = check ? `${check} to check` : "";
    $("[data-scan=done]").disabled = !n && !still;
    root.querySelectorAll("[data-scan=mode]").forEach((el) => { const on = el.dataset.v === st.mode; el.classList.toggle("on", on); el.setAttribute("aria-pressed", on); });
    $("[data-scan=foil]")?.classList.toggle("on", st.foil);
    $(".scan-strip").innerHTML = st.items.slice(-3).reverse().map((it) => { const c = cardOf(it); return `<div class="scan-thumb ${it.conf}">${c?.pic || ""}</div>`; }).join("");
    const shoot = $("[data-scan=shoot]"), running = st.mode === "auto" && auto && !auto.paused;
    shoot.classList.toggle("pause", !!running); shoot.classList.toggle("play", st.mode === "auto" && !running);
    shoot.setAttribute("aria-label", st.mode === "auto" ? (running ? "Pause" : "Start") : "Scan");
    shoot.disabled = nocam || !!still || root.classList.contains("busy");
    const p = $(".scan-panel"), html = panelHtml();
    p.hidden = !html && st.mode !== "auto"; p.classList.toggle("empty", !html); // Auto keeps the room, so the frame doesn't jump at the first card
    if (p.dataset.html !== html) { p.dataset.html = html; p.innerHTML = html; }
    note();
    const room = insets().join(); if (room !== drawnFor) drawGuides(); // the frame fits in the room the bars leave
  }
  // the line above the frame, and the frame's colour (Auto and Table)
  function note() {
    const el = $(".scan-note"); if (!el) return;
    const st = state(), on = st.mode === "auto" && !root.classList.contains("nocam");
    el.hidden = !on; if (!on) { root.dataset.hit = ""; return; }
    const kind = auto?.paused ? "" : auto?.kind || "";
    el.textContent = auto?.paused ? "Paused" : auto?.note || "Starting…"; el.className = "scan-note " + kind; root.dataset.hit = kind;
  }

  // ---- auto scan: reads the frame a few times a second and adds each new card once
  function keepAwake(on) {
    if (on && !awake) { awake = navigator.wakeLock?.request("screen").catch(() => null) || null; awake?.then((l) => l?.addEventListener?.("release", () => { awake = null; })); }
    else if (!on && awake) { awake.then((l) => l?.release()).catch(() => {}); awake = null; }
  }
  function startAuto() {
    if (state().mode !== "auto" || !stream || !root) return;
    auto = { picker: auto?.picker || new AutoPicker(G().key, sameCard, G().near), mine: auto?.mine || [], paused: false, note: "Hold the card inside the frame", kind: "" };
    keepAwake(true); drawBar(); autoLoop(auto, root);
  }
  function stopAuto() { if (auto) auto.paused = true; keepAwake(false); }
  async function autoLoop(me, on) {
    const live = () => auto === me && root === on && !me.paused;
    let matcher;
    try { matcher = await matcherOf(); } catch (e) { if (live()) { stopAuto(); drawBar(); toast("Couldn't read the card list: " + e.message); } return; }
    const video = $("video"), c = document.createElement("canvas"), ctx = c.getContext("2d", { willReadFrequently: true });
    let held = 0;
    const say = (text, kind = "") => { if (me.note !== text || me.kind !== kind) { me.note = text; me.kind = kind; note(); } };
    while (live()) {
      const t = performance.now(), box = video.videoWidth && !document.hidden ? boxesOnVideo(video)[0] : null;
      if (box) {
        keepAwake(true); // the lock is lost when the app was in the background
        // only the frame and a little around it, small enough to read quickly
        const mx = box.w * 0.1, my = box.h * 0.08, k = Math.min(1, (G().detail || 240) / box.w);
        c.width = Math.round((box.w + 2 * mx) * k); c.height = Math.round((box.h + 2 * my) * k);
        ctx.fillStyle = "#000"; ctx.fillRect(0, 0, c.width, c.height);
        ctx.drawImage(video, box.x - mx, box.y - my, box.w + 2 * mx, box.h + 2 * my, 0, 0, c.width, c.height);
        const r = me.picker.feed(identify(c, { x: mx * k, y: my * k, w: box.w * k, h: box.h * k }, matcher, { ...how(), mustHaveCard: true, light: true }));
        if (r.add) {
          const it = { best: G().tidy?.(r.add.best) || r.add.best, pick: 0, conf: r.add.conf, foil: state().foil }, good = it.conf === "good";
          me.mine = [it]; put([it]); held = 0;
          navigator.vibrate?.(good ? 40 : [40, 70, 40]);
          say(good ? "Added. Show the next card" : "Added, marked to check. Next card", good ? "got" : "doubt"); drawBar();
        } else if (r.wait === "look") { if (++held > 2 || !me.mine.length) say(me.mine.length ? "Show the next card" : "Hold the card inside the frame"); }
        else if (r.wait === "same") { if (held > 2) say("Same card. Tap +1 copy for another"); }
        else if (++held > 12) say("Can't read it. Hold it still, avoid glare");
      }
      // as much rest as work, so the picture stays smooth and the phone cool
      await wait(Math.min(700, Math.max(120, performance.now() - t)));
    }
  }
  function autoButton(k) {
    const st = state(), it = auto?.mine[auto.mine.length - 1]; if (!it) return;
    if (k === "plus") { const more = { ...it }; auto.mine.push(more); put([more]); navigator.vibrate?.(20); }
    else if (k === "lastfoil") { it.foil = !it.foil; save(); }
    else { // undo: the last copy; the card itself isn't added again by still being in the frame
      const i = st.items.lastIndexOf(it); if (i >= 0) st.items.splice(i, 1);
      auto.mine.pop(); save(); if (!auto.mine.length) { auto.note = "Removed. Show the next card"; auto.kind = ""; }
    }
    drawBar();
  }

  // ---- table photo: one picture of loose cards, each one outlined before it goes to the list
  function shootTable() {
    const video = $("video"); if (!video.videoWidth || still) return;
    // what the person sees: the part of the video that fills the screen
    const { r, k, ox, oy } = videoFit(video), sw = r.width / k, sh = r.height / k;
    const c = document.createElement("canvas"); c.width = Math.round(sw); c.height = Math.round(sh);
    c.getContext("2d").drawImage(video, -ox / k, -oy / k, sw, sh, 0, 0, c.width, c.height);
    navigator.vibrate?.(20);
    return readTable(c, { left: [] });
  }
  async function readTable(canvas, { left, file = false }) {
    const me = root, st = state(), mine = still = { canvas, cards: [], sel: -1, left, file, busy: "Looking for cards…" };
    const live = () => root === me && still === mine;
    me.classList.add("busy"); drawStill(); drawBar(); drawGuides();
    try {
      const matcher = await matcherOf(); await breathe(); if (!live()) return;
      // each card found shows at once; what the person sees is only drawn again when there's something new
      const search = tableCards(canvas, matcher, how()); let step;
      const show = (cards) => { mine.cards = cards.map((c) => mine.cards.find((o) => o.from === c) || { box: c.box, r: c.r, from: c, pick: 0, foil: st.foil, out: false }); drawStill(); };
      while (!(step = search.next()).done) {
        const { cards, note } = step.value;
        if (cards.length !== mine.cards.length || cards.some((c, i) => mine.cards[i].from !== c)) show(cards);
        if (note !== mine.busy) { mine.busy = note; drawBar(); }
        await breathe(); if (!live()) return;
      }
      show(step.value);
      navigator.vibrate?.(mine.cards.some((c) => c.r) ? 40 : [20, 60, 20]);
    } catch (e) { toast("Couldn't read the card list: " + e.message); if (live()) still = null; }
    finally { mine.busy = ""; if (root === me) { me.classList.remove("busy"); drawStill(); drawBar(); drawGuides(); } }
  }
  function drawStill() {
    let el = $(".scan-still"); if (!root) return;
    if (!still) { el?.remove(); root.classList.remove("still"); return; }
    root.classList.add("still");
    if (!el) { el = document.createElement("div"); el.className = "scan-still"; $(".scan-guides").after(el); }
    if (el.firstChild !== still.canvas) { el.replaceChildren(still.canvas); el.insertAdjacentHTML("beforeend", `<svg viewBox="0 0 ${still.canvas.width} ${still.canvas.height}" preserveAspectRatio="xMidYMid meet"></svg>`); }
    const u = Math.max(still.canvas.width, still.canvas.height) / 100; // the marks keep one size whatever the photo's
    el.querySelector("svg").innerHTML = still.cards.map((c, i) => {
      const t = (c.box.deg * Math.PI) / 180, cs = Math.cos(t), sn = Math.sin(t), a = c.box.w / 2 + u * 0.3, b = c.box.h / 2 + u * 0.3;
      const at = (p, q) => [c.box.x + p * cs - q * sn, c.box.y + p * sn + q * cs], pts = [at(-a, -b), at(a, -b), at(a, b), at(-a, b)];
      const [mx, my] = pts.reduce((m, p) => (p[0] - p[1] > m[0] - m[1] ? p : m)), kind = !c.r ? "bad" : c.out ? "out" : c.r.conf === "good" ? "good" : "check";
      const m = { good: `M${mx - u * 0.75} ${my}l${u * 0.55} ${u * 0.55}l${u * 0.95} ${-u * 1.05}`, bad: `M${mx - u * 0.6} ${my - u * 0.6}l${u * 1.2} ${u * 1.2}m0 ${-u * 1.2}l${-u * 1.2} ${u * 1.2}`, out: `M${mx - u * 0.7} ${my}h${u * 1.4}` }[kind];
      return `<g class="sc-${kind}${i === still.sel ? " sel" : ""}" data-scan="tpick" data-i="${i}"><polygon points="${pts.map((p) => p.map((v) => v.toFixed(1)).join()).join(" ")}"/><circle cx="${mx}" cy="${my}" r="${u * 1.6}"/>${m ? `<path d="${m}"/>` : `<text x="${mx}" y="${my + u * 0.8}" font-size="${u * 2.3}">?</text>`}</g>`;
    }).join("");
  }
  function tableButton(k, el) {
    if (!still || still.busy) return;
    const c = still.cards[still.sel];
    if (k === "tpick") { const i = +el.dataset.i; still.sel = still.sel === i ? -1 : i; }
    else if (k === "tnext" && c?.r) { c.pick = (c.pick + 1) % c.r.best.length; c.r.conf = "good"; }
    else if (k === "tfoil" && c) c.foil = !c.foil;
    else if (k === "tout" && c) { c.out = !c.out; still.sel = -1; }
    else if (k === "keep") { keepTable(); return nextPhoto(); }
    else if (k === "retake") return nextPhoto();
    drawStill(); drawBar(); drawGuides();
  }
  function keepTable() {
    const got = still?.cards.filter((c) => c.r && !c.out) || [];
    put(got.map((c) => ({ best: c.r.best, pick: c.pick, conf: c.r.conf, foil: c.foil })));
    if (got.length) toast(`${plural(got.length, "card")} added to the list`);
  }
  // the next picked photo, or the camera again
  async function nextPhoto() {
    const left = still?.left || []; still = null; drawStill(); drawBar(); drawGuides();
    while (left.length) {
      const c = await photoCanvas(left.shift(), 2000); if (!root) return;
      if (c) return readTable(c, { left, file: true });
      toast("That photo couldn't be opened.");
    }
  }

  async function capture() {
    const video = root.querySelector("video"); if (!video.videoWidth) return;
    const btn = root.querySelector("[data-scan=shoot]"); if (btn.disabled) return;
    const me = root; btn.disabled = true; me.classList.add("busy");
    const count = me.querySelector(".scan-count"); count.textContent = "Reading…";
    try {
      const matcher = await matcherOf();
      // the frame, at most 1600 px on its long side: plenty for 9 cards, and phone cameras can give much more
      const k = Math.min(1, 1600 / Math.max(video.videoWidth, video.videoHeight));
      const c = document.createElement("canvas"); c.width = Math.round(video.videoWidth * k); c.height = Math.round(video.videoHeight * k);
      c.getContext("2d").drawImage(video, 0, 0, c.width, c.height);
      const st = state(), grid = st.mode === "grid";
      let found = 0, unsure = 0, results = [];
      for (const box of boxesOnVideo(video)) {
        await breathe(); if (root !== me) return; // closed meanwhile
        results.push((grid ? identify : identifyOne)(c, { x: box.x * k, y: box.y * k, w: box.w * k, h: box.h * k }, matcher, how()));
      }
      // 3 x 3 with (almost) nothing in the frames: the page may not be lined up with them, so look for the page on its own
      const sure = (rs) => rs.filter((r) => r && r.conf !== "unsure").length;
      if (grid && results.filter(Boolean).length <= 2) {
        await breathe(); if (root !== me) return;
        const p = scanPhoto(c, matcher, how()).cells; if (sure(p) > sure(results)) results = p;
      }
      const add = [];
      for (const r of results) {
        if (!r || !r.best.length) continue;
        add.push({ best: r.best, pick: 0, conf: r.conf, foil: st.foil });
        found++; if (r.conf === "unsure") unsure++;
      }
      put(add);
      navigator.vibrate?.(found ? 30 : [20, 60, 20]);
      toast(found ? `${plural(found, "card")} added to the list${unsure ? ` · ${unsure} to check` : ""}` : "No card found. Use a plain background and keep the cards inside the guide.");
    } catch (e) {
      toast("Couldn't read the card list: " + e.message);
    } finally { btn.disabled = false; me.classList.remove("busy"); if (root === me) drawBar(); }
  }

  // no camera: the screen stays, for photos from the gallery
  function noCamera(text) {
    if (!root) return;
    const m = root.querySelector(".scan-msg"); m.textContent = text; m.hidden = false;
    root.classList.add("nocam"); drawBar(); drawGuides();
  }

  // a photo from the gallery, shrunk to at most max px on its long side; null when it can't be opened
  async function photoCanvas(file, max) {
    let bmp;
    try { bmp = await createImageBitmap(file, { imageOrientation: "from-image" }); } catch { return null; }
    const k = Math.min(1, max / Math.max(bmp.width, bmp.height)), c = document.createElement("canvas");
    c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height); bmp.close?.();
    return c;
  }

  // Photos from the gallery: in 3 x 3 mode each one is a binder page (the pockets are found on their own), in Table mode loose
  // cards, otherwise one card. Big photos are shrunk to 1600 px first: plenty for 9 cards, and quick.
  async function fromPhotos(files) {
    const st = state(), grid = st.mode === "grid", btn = root?.querySelector("[data-scan=photos]");
    if (st.mode === "table") { still = { left: files }; return nextPhoto(); }
    if (btn) btn.disabled = true;
    let found = 0, unsure = 0, empty = 0;
    try {
      const matcher = await matcherOf();
      for (const [n, file] of files.entries()) {
        toast(files.length > 1 ? `Reading photo ${n + 1} of ${files.length}…` : "Reading the photo…");
        await wait(30); // let the message show before the work starts
        const c = await photoCanvas(file, 1600); if (!c) { empty++; continue; }
        const results = grid ? scanPhoto(c, matcher, how()).cells : [identifyOne(c, { x: 0, y: 0, w: c.width, h: c.height }, matcher, { ...how(), photo: true })];
        const add = [];
        for (const r of results) {
          if (!r || !r.best.length) continue;
          add.push({ best: r.best, pick: 0, conf: r.conf, foil: st.foil }); found++; if (r.conf === "unsure") unsure++;
        }
        put(add); if (!add.length) empty++;
      }
      toast(found ? `${plural(found, "card")} added to the list${unsure ? ` · ${unsure} to check` : ""}${empty ? ` · no card found in ${plural(empty, "photo")}` : ""}`
        : grid ? "No cards found. Take the photo from straight above, with the whole page in it." : "No card found. Use 3 × 3 for photos of binder pages, or Table for loose cards.");
      drawBar();
    } catch (e) {
      toast("Couldn't read the card list: " + e.message);
    } finally { if (btn) btn.disabled = false; }
  }

  function close() {
    stopAuto(); hideHint(); auto = null; still = null;
    stream?.getTracks().forEach((t) => t.stop()); stream = null;
    const was = !!root;
    root?.remove(); root = null;
    S.scanOpen = false; if (was) x.changed?.();
    removeEventListener("resize", drawGuides);
  }

  function setMode(v) {
    const st = state(); if (v === st.mode) return;
    if (still) { toast(still.busy ? "Still reading the photo." : "Keep this photo's cards or take it again first."); return; }
    st.mode = v; if (v !== "auto") stopAuto();
    drawBar(); if (v === "auto") startAuto();
    drawGuides(); hint(); cameraList(false);
  }

  async function open() {
    if (!G()) return;
    const list = matcherOf(); // start loading while the camera starts
    close();
    const me = root = document.createElement("div");
    loading = true; list.catch(() => {}).then(() => { if (root === me) { loading = false; drawBar(); } });
    root.className = "scanner"; root.setAttribute("role", "dialog"); root.setAttribute("aria-label", "Card scanner");
    const mode = (v, text) => `<button data-scan="mode" data-v="${v}">${text}</button>`;
    root.innerHTML = `<video playsinline muted autoplay></video><div class="scan-guides" aria-hidden="true"></div>
      <div class="scan-top">
        <button class="scan-ic" data-scan="close" aria-label="Close the scanner">×</button><span class="grow"></span>
        <button class="scan-ic scan-cam" data-scan="cams" aria-label="Choose the camera" aria-expanded="false" hidden><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z"/><path d="M8.6 12.6a3.6 3.6 0 0 1 6.5-1.4M15.4 14.4a3.6 3.6 0 0 1-6.5 1.4M15.3 9.2v2h-2M8.7 17.8v-2h2"/></svg></button>
        ${G().foils === false ? "" : `<button class="scan-pill" data-scan="foil">Foil</button>`}
        <button class="scan-pill" data-scan="photos" aria-label="Scan photos from the gallery">Photos</button>
        <input type="file" accept="image/*" multiple hidden data-scan-file>
        <div class="scan-notes"><p class="scan-note" role="status" hidden></p></div>
      </div>
      <div class="scan-cams" role="group" aria-label="Cameras" hidden></div>
      <p class="scan-msg" hidden></p>
      <div class="scan-bar"><div class="scan-panel" hidden></div>
        <div class="scan-pick"><div class="scan-hint" role="status"></div><div class="seg scan-modes" role="group" aria-label="What to scan">${mode("one", "1 card")}${mode("grid", "3×3")}${mode("auto", "Auto")}${mode("table", "Table")}</div></div>
        <div class="scan-row"><span class="grow scan-left"><span class="scan-strip"></span><span class="scan-count"></span><span class="scan-check"></span></span>
          <button class="scan-shoot" data-scan="shoot" aria-label="Scan"></button>
          <span class="grow scan-right"><button class="btn" data-scan="done">Review</button></span></div></div>`;
    document.body.appendChild(root);
    S.scanOpen = true; x.changed?.(); // Back closes the scanner first
    root.addEventListener("click", (e) => {
      const b = e.target.closest("[data-scan]"), k = b?.dataset.scan;
      if (k !== "cams") cameraList(false); // a tap anywhere else closes the list
      if (!b) return;
      e.stopPropagation();
      const st = state(); if (k !== "mode") hideHint();
      if (k === "close") close();
      else if (k === "mode") setMode(b.dataset.v);
      else if (k === "cams") cameraList($(".scan-cams").hidden);
      else if (k === "cam") pickCamera(b.dataset.id);
      else if (k === "foil") { st.foil = !st.foil; drawBar(); }
      else if (k === "shoot") {
        if (st.mode === "auto") { if (auto && !auto.paused) { stopAuto(); drawBar(); } else startAuto(); }
        else if (st.mode === "table") shootTable();
        else capture();
      } else if (k === "photos") { if (still) toast("Keep this photo's cards or take it again first."); else root.querySelector("[data-scan-file]").click(); }
      else if (k === "done") {
        if (still?.busy) { toast("Still reading the photo."); return; }
        if (still) keepTable();
        close(); state().sure = false; S.modal = { kind: "scanReview" }; renderModal();
      } else if (k === "plus" || k === "lastfoil" || k === "undo") autoButton(k);
      else tableButton(k, b);
    });
    root.querySelector("[data-scan-file]").addEventListener("change", (e) => { const f = [...e.target.files]; e.target.value = ""; if (f.length) fromPhotos(f); });
    addEventListener("resize", drawGuides);
    drawBar(); drawGuides(); hint();
    if (!state().kept) loadKept().then((n) => { if (n && root === me) { drawBar(); drawGuides(); toast(`${plural(n, "card")} from last time ${n === 1 ? "is" : "are"} still in your list`); } });
    if (!navigator.mediaDevices?.getUserMedia) { noCamera("This browser can't use the camera here. You can still scan photos: tap Photos."); return; }
    const last = await Promise.resolve(x.prefs?.get("scanCamera")).catch(() => null); if (root !== me) return;
    await startCamera(last);
    if (root === me && stream) startAuto(); // when Auto was the mode last used
  }

  // ---- the camera: the one picked last time, or the phone's own choice of back camera
  async function startCamera(id) {
    const me = root;
    // resizeMode "none": the camera's own frames, never cropped to the asked-for shape (Chrome crops a portrait camera to a square otherwise)
    const ask = (which) => navigator.mediaDevices.getUserMedia({ video: { ...which, resizeMode: "none", width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false });
    const any = { facingMode: { ideal: "environment" } };
    try {
      let got;
      try { got = await ask(id ? { deviceId: { exact: id } } : any); }
      catch (e) { if (!id || e.name === "NotAllowedError") throw e; got = await ask(any); } // that camera isn't there any more, or is in use
      if (root !== me) { got.getTracks().forEach((t) => t.stop()); return; }
      stream = got;
      const v = $("video"); v.srcObject = stream; await v.play().catch(() => {});
      await findCameras(); if (root === me) drawGuides();
    } catch (e) {
      if (root !== me) return;
      noCamera(e.name === "NotAllowedError" ? "Camera access was turned down. Allow the camera for this site in the browser's settings, or tap Photos to scan pictures you took." : "Couldn't start the camera (" + e.message + "). You can still tap Photos to scan pictures you took.");
    }
  }
  let cams = []; // the cameras the browser lets a page use, [{id, name}]; phones often keep some of their lenses to themselves
  async function findCameras() {
    const all = await navigator.mediaDevices.enumerateDevices?.().catch(() => []) || [];
    cams = cameraNames(all.filter((d) => d.kind === "videoinput" && d.deviceId)).sort((a, b) => /front/i.test(a.name) - /front/i.test(b.name)); // cards are scanned with a back camera
    const b = $(".scan-cam"); if (b) b.hidden = cams.length < 2;
  }
  function cameraList(open) {
    const el = $(".scan-cams"), b = $(".scan-cam"); if (!el || el.hidden === !open) return;
    const now = stream?.getVideoTracks()[0]?.getSettings?.().deviceId;
    el.hidden = !open; b.setAttribute("aria-expanded", open);
    if (open) { hideHint(); el.innerHTML = cams.map((c) => `<button data-scan="cam" data-id="${esc(c.id)}" class="${c.id === now ? "on" : ""}" aria-pressed="${c.id === now}">${esc(c.name)}</button>`).join(""); }
  }
  async function pickCamera(id) {
    if (still?.busy) { toast("Still reading the photo."); return; }
    if (stream?.getVideoTracks()[0]?.getSettings?.().deviceId === id) return;
    const me = root, on = auto && !auto.paused; stopAuto();
    stream?.getTracks().forEach((t) => t.stop()); stream = null; // a phone opens one camera at a time
    await startCamera(id); if (root !== me || !stream) return;
    x.prefs?.set("scanCamera", id)?.catch?.(() => {});
    if (on) startAuto(); else drawBar();
  }

  // ---- review: every card found, with the next guesses, before anything is added
  function reviewModal() {
    const st = state(), items = st.items;
    const rows = items.map((it, i) => {
      const c = cardOf(it);
      const label = { good: "", check: `<span class="warn small">check</span>`, unsure: `<span class="bad small">not sure</span>` }[it.conf] || "";
      return `<div class="drow scan-rev"><span class="w56">${c?.pic || ""}</span>
        <span class="nm grow"><b>${c?.name || esc(idOf(it))}</b><br><span class="set">${esc(c?.line || "")}</span> ${label}</span>
        <span class="scan-acts">${it.best.length > 1 ? `<button class="txt" data-act="scanNext" data-i="${i}">Other match</button>` : ""}
        ${foilable(it) ? `<button class="txt" data-act="scanFoil" data-i="${i}">${it.foil ? "Not foil" : "Foil"}</button>` : ""}
        <button class="icon" data-act="scanDel" data-i="${i}" aria-label="Remove">×</button></span></div>`;
    }).join("");
    return `<h2>Scanned cards</h2>
      <p class="muted">Check each card. "Other match" shows the next closest card; marked ones are worth a second look.</p>
      ${items.length ? rows : `<p class="muted">Nothing scanned yet.</p>`}
      <div class="actions"><button class="btn sec" data-act="scanMore">Scan more</button>${items.length ? `<button class="btn sec" data-act="scanClear">${st.sure ? "Tap again to remove all" : "Remove all"}</button><button class="btn" data-act="scanAdd">Add ${plural(items.length, "card")}…</button>` : ""}</div>`;
  }

  const actions = {
    scanOpen: () => { S.modal = null; renderModal(); open(); },
    scanMore: () => { S.modal = null; renderModal(); open(); },
    scanNext: (el) => { const it = state().items[+el.dataset.i]; it.pick = (it.pick + 1) % it.best.length; it.conf = "good"; save(); renderModal(); },
    scanFoil: (el) => { const it = state().items[+el.dataset.i]; it.foil = !it.foil; save(); renderModal(); },
    scanDel: (el) => { state().items.splice(+el.dataset.i, 1); save(); renderModal(); },
    scanClear: () => { const st = state(); if (st.sure) { st.items = []; st.sure = false; save(); } else st.sure = true; renderModal(); },
    scanAdd: () => {
      // hand the list to the import screen, which picks the binder and adds them (keeping an earlier version first)
      const add = {};
      for (const it of state().items) { const id = idOf(it); add[id] = (add[id] || 0) + 1; }
      const n = state().items.length;
      // the list stays until the import is done, so Cancel there loses nothing
      const result = { lines: n, cards: n, add, unmatched: [] };
      S.modal = { kind: G().review, result, scan: result, newName: "Scanned cards" };
      renderModal();
    },
  };
  /** An import screen's cards are in a binder now: if they came from the scanner, its list starts empty. */
  const added = (m) => { if (m.scan && m.scan === m.result) { state().items = []; save(); } };
  /** Newer fingerprints arrived: read them the next time the scanner is used. */
  const refresh = (path) => { for (const f of [...matchers.keys()]) if (path.replace(/\/\d+\.json$/, ".json").endsWith("/" + f)) matchers.delete(f); };
  /** A card's picture or name just arrived (Magic's sets load when first needed): draw the list again. */
  const redraw = () => { if (root) drawBar(); else if (S.modal?.kind === "scanReview") renderModal(); };
  return { open, close, added, refresh, redraw, actions, modals: { scanReview: reviewModal } };
}
