import { wantsIn, wantsOut } from "./wants.js";
import { withCover } from "./covers.js";
import { slotOut, slotIn, fitGraded } from "./graded.js";
import { fieldHit } from "./search.js";
import { menusFit } from "./controls.js";
import { slotValue } from "./price-sort.js";
import { tcgTag, ourList, ourGroups } from "./logic.js";
// The Collector, Cyberpunk TCG side: card data, owned cards, binder sorting and layout, collection import.
// No DOM here, so it runs under node for tests.

export const COLOURS = { R: "Red", Y: "Yellow", G: "Green", B: "Blue" };
export const COLOUR_ORDER = ["R", "Y", "G", "B"]; // the order the sets number their cards in
export const TYPES = ["Legend", "Unit", "Gear", "Program"];
export const RARITY_ORDER = ["C", "UC", "R", "E", "S", "IR", "IO", "IL", "IS", "NR"];
export const RARITY_NAMES = { C: "Common", UC: "Uncommon", R: "Rare", E: "Epic", S: "Secret", IR: "Iconic Rare", IO: "Iconic", IL: "Iconic Legend", IS: "Iconic Secret", NR: "Nova Rare" };
export const SORT_MODES = { COLOUR: "Colour", SET: "Set and number", NUMBER: "Card number", NAME: "Name", COST: "Cost, low first", VALUE: "Price, high first", MANUAL: "My own order" };
/** Binder groups, in page order: one per colour. */
export const GROUPS = ["Red", "Yellow", "Green", "Blue", "Other"];
/** The retail main set: its printing is a card's default picture. */
const MAIN = "WNC";

/** A name without case, accents and punctuation, so "V: Streetkid", "V - StreetKid" and "v streetkid" are the same card. */
export const plainName = (s) => String(s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
/** Search text without accents ("Judy Álvarez" finds Judy Alvarez). */
const fold = (s) => String(s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

export class CyberpunkDb {
  constructor(json, prices = null) {
    this.base = json.img || "";
    this.sets = json.sets.map(([code, name, date]) => ({ code, name, date }));
    this.set = new Map(this.sets.map((s, i) => [s.code, { ...s, order: this.sets.length - i }]));
    this.prices = prices?.p || {}; // Cardmarket trend (euros)
    this.usd = prices?.u || {}; // TCGplayer market price per printing (dollars)
    this.priceDate = prices?.createdAt || "";
    this.keyCard = new Map();
    const foils = new Set((json.foil || []).map(String)); // printings TCGplayer sells only as foil
    const types = new Set(), rarities = new Set();
    this.cards = json.cards.map((a, i) => {
      const [name, type, colour, cost, power, ram, sell, tags, text, rarity, rows] = a;
      const prints = rows.map(([key, set, version, prarity, pic, number, tname]) => ({ key: String(key), set, version: version || "", rarity: prarity || "", pic: !!pic, number: String(number || ""), tname: tname || "", foil: foils.has(String(key)) }));
      const c = {
        i, name, base: name.split(" - ")[0], type: type || "", colours: colour || "", cost, power, ram, sell: !!sell,
        tags: tags ? tags.split("/") : [], text: text || "", rarity: rarity || "", prints, legend: type === "Legend",
        lname: fold(name), ltype: fold(`${type || ""} ${(tags || "").replace(/\//g, " ")}`), ltext: fold(text),
      };
      for (const p of prints) { p.card = c; this.keyCard.set(p.key, p); rarities.add(p.rarity); }
      if (type) types.add(type);
      const best = [...prints].sort((x, y) => this.score(y) - this.score(x))[0];
      c.def = best?.key; c.number = best?.number || ""; c.set = best?.set || "";
      c.lnum = prints.map((p) => `${p.set} ${p.number} ${p.set}-${p.number}`).join(" ").toLowerCase();
      return c;
    });
    this.types = [...TYPES.filter((t) => types.has(t)), ...[...types].filter((t) => !TYPES.includes(t)).sort()];
    this.rarities = [...RARITY_ORDER.filter((r) => rarities.has(r)), ...[...rarities].filter((r) => r && !RARITY_ORDER.includes(r)).sort()];
  }
  /** Higher is a better default picture: has a picture, regular printing, the retail main set, not a promo, newest set (Retail before Beta). */
  score(p) {
    return (p.pic ? 32 : 0) + (p.version ? 0 : 16) + (p.set === MAIN ? 8 : 0) + (p.rarity === "NR" ? 0 : 4) + (this.set.get(p.set)?.order || 0) / 1000;
  }
  /** TCGplayer's picture server: a small one for grids and binders, the large one for the card page. */
  img(p, big = false) { return p?.pic ? `${this.base}${p.key}_${big ? "in_1000x1000" : "200w"}.jpg` : null; }
  printing(key) { return this.keyCard.get(String(key)) || null; }
  cardOf(key) { return this.printing(key)?.card || null; }
  /** [eur, usd] for one copy: Cardmarket trend, TCGplayer market price per printing. */
  price(key) { return [this.prices[key] ?? null, this.usd[key] ?? null]; }
  printingKeys(c) {
    return [...c.prints].sort((a, b) => (a.version !== "") - (b.version !== "") || (this.set.get(a.set)?.order || 0) - (this.set.get(b.set)?.order || 0) || a.number.localeCompare(b.number) || a.key.localeCompare(b.key)).map((p) => p.key);
  }
}

export const group = (c) => COLOURS[c?.colours] || "Other";
/** Colour marks: the picked colours are exactly the card's, as in the other games. */
export const colourHit = (c, picked) => !picked.length || (c.colours.length === picked.length && picked.every((k) => c.colours.includes(k)));
/** What an empty list says: with several colours picked, the reason is that no card has them all. */
export const noneText = (picked, plain) => (picked?.length > 1 ? "No card here has all the colours you picked. Pick one colour to see its cards." : plain);
/** What the filter menus go by, for a card and for one printing (controls.js). */
export const FITS = { card: { type: (c, v) => c.type === v }, print: { set: (p, v) => p.set === v, rarity: (p, v) => p.rarity === v } };
export const filterMenus = (db) => [
  { k: "set", label: "Set", all: "All sets", opts: db.sets.map((s) => [s.code, s.name]) },
  { k: "type", label: "Type", all: "All types", opts: db.types.map((k) => [k, k]) },
  { k: "rarity", label: "Rarity", all: "All rarities", opts: db.rarities.map((k) => [k, RARITY_NAMES[k] ? `${RARITY_NAMES[k]} (${k})` : k]) },
];
export function cardMatches(c, f, owned, db) {
  if (f.cols?.length && !colourHit(c, f.cols)) return false;
  if (!menusFit(FITS, f, c, c.prints)) return false;
  if (f.owned && !owned.get(c.i)) return false;
  const q = fold(f.q).trim();
  if (q && !fieldHit(f.in, q, { name: [c.lname], type: [c.ltype], text: [c.ltext], other: [c.lnum] })) return false;
  return true;
}

const COST = (c) => (c?.legend ? -1 : c?.cost ?? 99);
/** A printed number that sorts well: "005a" -> "0005a", "B001" -> "0001". */
const numKey = (p) => { const m = /(\d+)([a-z]?)/i.exec(p?.number || ""); return m ? m[1].padStart(4, "0") + m[2] : "9999"; };
export function sortSlots(slots, mode, db) {
  if (mode === "MANUAL") return slots;
  const info = (s) => { const p = db.printing(s.id), c = p?.card || null; return { s, p, c, g: GROUPS.indexOf(group(c)), so: p ? db.set.get(p.set)?.order || 0 : 0, v: slotValue(db, s.id) }; };
  const together = (a, b) => (a.c?.name || "").localeCompare(b.c?.name || "") || numKey(a.p).localeCompare(numKey(b.p)) || (a.s.id < b.s.id ? -1 : a.s.id > b.s.id ? 1 : 0);
  const cmp = {
    // each colour's Legends open its pages, the way Star Wars leaders and bases open an aspect's pages
    COLOUR: (a, b) => a.g - b.g || COST(a.c) - COST(b.c) || together(a, b),
    NUMBER: (a, b) => numKey(a.p).localeCompare(numKey(b.p)) || a.so - b.so || together(a, b),
    SET: (a, b) => a.so - b.so || numKey(a.p).localeCompare(numKey(b.p)) || together(a, b),
    NAME: together,
    COST: (a, b) => COST(a.c) - COST(b.c) || together(a, b),
    VALUE: (a, b) => b.v - a.v || together(a, b),
  }[mode] || ((a, b) => a.s.pos - b.s.pos);
  return slots.map(info).sort(cmp).map((x, i) => ({ ...x.s, pos: i }));
}
export function layoutSlots(slots, mode, db) {
  const ordered = [...slots].sort((a, b) => a.pos - b.pos);
  if (mode !== "COLOUR") return ordered;
  const out = [];
  let last = null;
  for (const s of ordered) {
    const g = group(db.cardOf(s.id));
    if (last !== null && g !== last) while (out.length % 9) out.push(null);
    out.push(s); last = g;
  }
  return out;
}
export function ownedMap(user) {
  const o = {};
  for (const b of user.binders) for (const s of b.slots) o[s.id] = (o[s.id] || 0) + s.qty;
  return o;
}
export function ownedByCard(user, db) {
  const o = new Map();
  for (const b of user.binders) for (const s of b.slots) { const c = db.cardOf(s.id); if (c) o.set(c.i, (o.get(c.i) || 0) + s.qty); }
  return o;
}
export function addToBinder(user, binderId, id, delta, db) {
  return {
    ...user, binders: user.binders.map((b) => {
      if (b.id !== binderId) return b;
      const ex = b.slots.find((s) => s.id === id);
      let slots = b.slots;
      if (!ex && delta > 0) slots = [...slots, { id, qty: Math.min(999, delta), pos: Math.max(-1, ...slots.map((s) => s.pos)) + 1 }];
      else if (ex && ex.qty + delta <= 0) slots = slots.filter((s) => s.id !== id);
      else if (ex) slots = slots.map((s) => (s.id === id ? fitGraded({ ...s, qty: Math.min(999, s.qty + delta) }) : s));
      return { ...b, slots: sortSlots(slots, b.sort, db) };
    }),
  };
}

// ---------------------------------------------------------------- saved data
// {"format":"collector-cyberpunk","version":1,"binders":[{id,name,trade,sort,slots}],"decks":[{id,name,format,legends,cards,side}]}
const clip = (s, n) => String(s ?? "").slice(0, n);
const okKey = (k) => typeof k === "string" && k.length > 0 && k.length < 100;
export function encodeCyberpunk(u) {
  return JSON.stringify({
    format: "collector-cyberpunk", version: 1,
    binders: u.binders.map((b) => withCover({ id: b.id, name: b.name, trade: b.trade, sort: b.sort, slots: b.slots.map(slotOut) }, b)),
    decks: (u.decks || []).map((d) => ({ id: d.id, name: d.name, format: d.format, legends: d.legends, cards: d.cards, side: d.side })),
    ...wantsOut(u),
  });
}
const counts = (o) => Object.fromEntries(Object.entries(o && typeof o === "object" ? o : {}).filter(([k, n]) => k.length < 100 && Number(n) > 0).slice(0, 400).map(([k, n]) => [k, Math.min(99, parseInt(n, 10) || 1)]));
export function decodeCyberpunk(text) {
  const o = JSON.parse(text);
  if (o?.format !== "collector-cyberpunk" || !Array.isArray(o.binders)) throw new Error("Not Cyberpunk data from The Collector");
  if (o.version > 1) throw new Error("This data is from a newer version of The Collector");
  return {
    binders: o.binders.map((b, i) => withCover({
      id: Number(b.id) || i + 1, name: clip(b.name, 60) || "Binder", trade: !!b.trade, sort: SORT_MODES[b.sort] ? b.sort : "COLOUR",
      slots: (b.slots || []).filter((s) => okKey(s?.id)).map((s, j) => slotIn({ id: s.id, qty: Math.max(1, Math.min(999, parseInt(s.qty, 10) || 1)), pos: Number.isInteger(s.pos) ? s.pos : j }, s)),
    }, b)),
    decks: (Array.isArray(o.decks) ? o.decks : []).filter((d) => d && typeof d === "object").slice(0, 500).map((d, i) => ({
      id: Number(d.id) || i + 1, name: clip(d.name, 60) || "Deck", format: typeof d.format === "string" ? clip(d.format, 20) : "constructed",
      legends: (Array.isArray(d.legends) ? d.legends : []).filter(okKey).slice(0, 10), cards: counts(d.cards), side: counts(d.side),
    })),
    ...wantsIn(o),
  };
}
export function checkCyberpunk(u, db) {
  if (u.binders.length > 500) throw new Error("The backup has too many binders");
  if (u.binders.reduce((a, b) => a + b.slots.length, 0) > 200000) throw new Error("The backup has too many cards");
  const ids = u.binders.flatMap((b) => b.slots.map((s) => s.id));
  return { binders: u.binders.length, cards: u.binders.reduce((a, b) => a + b.slots.reduce((x, s) => x + s.qty, 0), 0), decks: (u.decks || []).length, unknown: ids.filter((i) => !db.cardOf(i)).length };
}

// ---------------------------------------------------------------- import (collection lists)
/** Set names as other lists write them: "Welcome to Night City", "MS01", "The Heist". Without "Beta" the Retail set is meant. */
const SET_WORDS = { WNC: ["ms01", "ms01 - wnc", "wnc"], WNCB: ["ms01b", "wncb"], HEI: ["sd01-hei", "sd01"], EBP: ["sd02-ebp", "sd02"] };
const setPlain = (s) => fold(s).replace(/\b(retail|starter|deck|edition|set)\b/g, " ").replace(/[^a-z0-9]+/g, " ").trim();
export function findSet(db, text) {
  const t = String(text || "").trim().toLowerCase();
  if (!t) return "";
  for (const s of db.sets) if (s.code.toLowerCase() === t || s.name.toLowerCase() === t || SET_WORDS[s.code]?.includes(t)) return s.code;
  const p = setPlain(t);
  return (p && db.sets.find((s) => setPlain(s.name) === p)?.code) || "";
}
function index(db) {
  if (db._idx) return db._idx;
  const names = new Map(), nums = new Map(), bases = new Map();
  for (const c of db.cards) {
    names.set(plainName(c.name), c);
    // "V" or "Jackie Welles" alone can't name one card when several share it
    bases.set(plainName(c.base), bases.has(plainName(c.base)) ? null : c);
    for (const p of c.prints) nums.set(`${p.set}|${p.number.toLowerCase()}`, p);
  }
  return (db._idx = { names, nums, bases });
}
/** The printing a set and a printed number name ("WNC", "98" or "098"; "WNCB", "β098" or "B098"). */
export function findPrint(db, set, number) {
  let n = String(number || "").trim().toLowerCase().replace(/^#/, "").replace(/\/.*$/, "").replace(/^β/, "b");
  if (!set || !n) return null;
  const { nums } = index(db), m = /^([a-z]?)(\d+)([a-z]?)$/.exec(n);
  if (m) n = m[1] + m[2].padStart(3, "0") + m[3];
  return nums.get(`${set}|${n}`) || (set === "WNC" && n[0] === "b" ? nums.get(`WNCB|${n}`) : null) || nums.get(`${set}|b${n}`) || null;
}
/** The card a name names, with or without its subtitle ("Floor It", "Adam Smasher: Ender of Legends"). */
export function findCard(db, name) {
  const ix = index(db), n = plainName(name);
  return (n && (ix.names.get(n) || ix.bases.get(n))) || null;
}
/** TCGplayer's own words for Iconic printings. */
const ICONIC = /^(iconic rare|ilegend|isecret|io)$/;
/** The printing for an import row: its own key when the file has one, else set and number, else the named set and version, else the default. */
function printFor(db, c, set, version, key, number) {
  const p = key && db.printing(key);
  if (p && p.card === c) return p.key;
  const code = findSet(db, set), v = String(version || "").trim().toLowerCase().replace(ICONIC, "iconic"), byNum = findPrint(db, code, number);
  if (byNum?.card === c) return byNum.key;
  const plainV = !v || /^(regular|normal|foil|non-?foil|standard|base|retail|beta)$/.test(v);
  const hit = c.prints.filter((x) => (!code || x.set === code) && (plainV ? !x.version : x.version.toLowerCase() === v)).sort((a, b) => db.score(b) - db.score(a))[0];
  return hit?.key || c.def;
}
const VERSION_WORDS = /\((iconic(?: rare)?|ilegend|isecret|io|alternate art|art b|brawl champ|champion|finalist|open regional|serialized|top 4|showdown champ|[^()]*foil[^()]*)\)\s*$/i;
/** "3 Floor It", "3x Floor It", "1 Adam Smasher: Ender of Legends (Iconic) [WNC]" -> {n, c, version, set, label}. */
function parseLine(line, db) {
  const m = /^(\d+)\s*x?\s+(.+)$/i.exec(line) || /^(\d+)x(.+)$/i.exec(line) || [null, "1", line];
  let [rest, tag] = tcgTag(m[2].trim()), version = "", number = "";
  const vm = VERSION_WORDS.exec(rest);
  if (vm) { version = vm[1]; rest = rest.slice(0, vm.index).trim(); }
  let c = findCard(db, rest);
  // "WNC-098", "WNC 098 Floor It": a set and number instead of, or before, the name
  const nm = !c && /^([A-Za-z0-9]+)[- ]([Bbβ]?\d{1,3}[ab]?)(?:\s+(.*))?$/.exec(rest), p = nm && findPrint(db, findSet(db, nm[1]), nm[2]);
  if (p) { c = p.card; tag = p.set; number = p.number; }
  return { n: Math.max(1, Math.min(999, parseInt(m[1], 10))), c, version, number, set: tag || "", label: m[2] };
}
export function importCyberpunkCollection(text, db, parseCsv) {
  const out = { add: {}, order: [], unmatched: [], lines: 0, cards: 0 }; // order: the printings as the list names them
  const t = String(text || "").trim();
  if (!t) throw new Error("The list is empty");
  const take = (n, c, label, set, version, key, number) => { out.lines++; out.cards += n; if (c) { const k = printFor(db, c, set, version, key, number); if (!out.add[k]) out.order.push(k); out.add[k] = (out.add[k] || 0) + n; } else out.unmatched.push({ label, count: n }); };
  const cardFor = (name, set, number) => findCard(db, name) || findPrint(db, findSet(db, set), number)?.card || null;
  if (t[0] === "[" || t[0] === "{") {
    let o; try { o = JSON.parse(t); } catch { throw new Error("That JSON couldn't be read"); }
    const list = Array.isArray(o) ? o : Array.isArray(o.cards) ? o.cards : null;
    if (!list) throw new Error("This JSON has no cards in a format The Collector knows");
    for (const r of list) {
      if (!r || typeof r !== "object") continue;
      const key = typeof r.id === "string" || typeof r.id === "number" ? String(r.id) : null, byKey = key && db.printing(key);
      const name = String(r.name ?? byKey?.card.name ?? "").trim();
      take(Math.max(1, Math.min(999, parseInt(r.quantity ?? r.qty ?? r.count, 10) || 1)), byKey?.card || cardFor(name, r.set, r.number), name || key || "?", r.set, r.version ?? r.finish, key, r.number);
    }
    return out;
  }
  const first = t.split(/\r?\n/)[0].toLowerCase();
  if (/[,;\t]/.test(first) && /(name|quantity|qty|count|number)/.test(first)) {
    const rows = parseCsv(t), head = rows[0].map((h) => h.trim().toLowerCase());
    const col = (...ns) => head.findIndex((h) => ns.includes(h));
    const ci = { n: col("quantity", "qty", "count", "amount", "owned"), name: col("name", "card name", "card"), sub: col("subtitle", "title"), num: col("number", "card number", "collector number", "code"), set: col("set", "set name", "edition", "set code", "expansion"), ver: col("version", "variant", "finish"), key: col("id", "product id", "tcgplayer id") };
    if (ci.name < 0 && ci.num < 0) throw new Error("The file needs a name or card number column");
    for (const r of rows.slice(1)) {
      const g = (i) => (i >= 0 ? (r[i] || "").trim() : "");
      const name = [g(ci.name), g(ci.sub)].filter(Boolean).join(" - "), number = g(ci.num);
      if (!name && !number) continue;
      const n = parseInt(r[ci.n], 10);
      if (ci.n >= 0 && n === 0) continue; // a checklist's rows of cards not owned
      take(Math.max(1, Math.min(999, n || 1)), cardFor(name, g(ci.set), number), name || number, g(ci.set), g(ci.ver), g(ci.key), number);
    }
    return out;
  }
  for (const raw of t.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || (/^[A-Za-z !]+\s*(\(\d+\))?:?$/.test(line) && !findCard(db, line))) continue; // section headers
    const x = parseLine(line, db);
    take(x.n, x.c, x.label, x.set, x.version, null, x.number);
  }
  return out;
}

// ---------------------------------------------------------------- decks
// Comprehensive Rules (October 29, 2026) and Tournament Rules (October 28 and November 25, 2026), as summarised on
// ripperdeck.gg/rules, read December 24, 2026: exactly 3 Legends, no two sharing a name (subtitles don't count, and a name
// joined with "&" is each of its names); a main deck of 40 to 50 other cards; at most 3 copies of a card (name and
// subtitle, any printing), sideboard included; every card's RAM within the sum of the Legends' RAM in its colour; no
// sideboard or one of exactly 7 cards without Legends. No expansion card is banned (December 2026).
export const LEGENDS = 3, DECK_MIN = 40, DECK_MAX = 50, COPIES = 3, SIDE = 7;
export const FORMAT_NAME = "Constructed";
const sum = (o) => Object.values(o || {}).reduce((a, n) => a + n, 0);
/** The names a Legend counts as: "V - Streetkid" -> ["v"], "Pilar & Rebecca - ..." -> ["pilarrebecca", "pilar", "rebecca"]. */
export function legendNames(c) {
  const parts = c.base.split(/\s+&\s+/).map(plainName);
  return [...new Set([plainName(c.base), ...parts])];
}
export const sameLegend = (a, b) => legendNames(a).some((n) => legendNames(b).includes(n));
/** The Legends of a deck as cards (unknown printings left out). */
export const legendsOf = (d, db) => (d?.legends || []).map((k) => db.cardOf(k)).filter(Boolean);
/** RAM limit per colour: {R: 4, Y: 2, ...}, the sum of the Legends' RAM in it. */
export function ramLimits(d, db) {
  const out = {};
  for (const c of legendsOf(d, db)) if (c.colours && Number(c.ram) > 0) out[c.colours] = (out[c.colours] || 0) + Number(c.ram);
  return out;
}
/** Can this card go in a deck with these RAM limits? A card with no RAM value in the data isn't refused. */
export const fitsRam = (c, limits) => c.ram == null || Number(c.ram) <= (limits[c.colours] || 0);
/** Why a card can't be played in tournaments on that day ("YYYY-MM-DD"), or "". Reprints make a card legal again. */
export function legalProblem(c, db, day) {
  const playable = c.prints.filter((p) => !/^N\d/i.test(p.number)); // staff cards carry an N before their number
  if (!playable.length) return `${c.name} is a staff card, not legal in tournaments`;
  if (playable.every((p) => p.set === "ALPHA" && !/^[αa]?0?(29|30|31)$/i.test(p.number))) return `${c.name} is an Alpha Kit card, not legal in tournaments`;
  if (plainName(c.name) === "rebeccahavingamoment" && playable.every((p) => p.set === "PROMO")) return `${c.name} is a promo without rules text, not legal in tournaments until it is printed in a set`;
  const out = playable.some((p) => { const d = db.set.get(p.set)?.date; return !d || d <= day; });
  return out ? "" : `${c.name} isn't released yet`;
}
/** Copies of each card in the main deck and sideboard together (any printing counts). */
function perCard(d, db) {
  const per = new Map();
  for (const m of [d.cards, d.side]) for (const [k, n] of Object.entries(m || {})) { const c = db.cardOf(k); if (c) per.set(c, (per.get(c) || 0) + n); }
  return per;
}
export const copiesIn = (d, c, db) => perCard(d, db).get(c) || 0;
export function deckCounts(d, db) {
  const by = { Unit: 0, Gear: 0, Program: 0, Other: 0 };
  let total = 0, sell = 0;
  for (const [k, n] of Object.entries(d.cards)) { const c = db.cardOf(k); if (!c || c.legend) continue; total += n; if (c.sell) sell += n; by[by[c.type] != null ? c.type : "Other"] += n; }
  return { total, sell, side: sum(d.side), legends: legendsOf(d, db).length, ...by };
}
export const sizeOk = (n) => n >= DECK_MIN && n <= DECK_MAX;
export function deckIssues(d, db, day = new Date().toISOString().slice(0, 10)) {
  const out = [], legends = legendsOf(d, db), per = perCard(d, db), { total, side } = deckCounts(d, db);
  if (legends.length !== LEGENDS) out.push(legends.length ? `${legends.length} of ${LEGENDS} Legends chosen` : "No Legends chosen yet");
  for (const c of legends) if (!c.legend) out.push(`${c.name} isn't a Legend`);
  legends.forEach((a, i) => legends.slice(i + 1).forEach((b) => { if (sameLegend(a, b)) out.push(`${a.name} and ${b.name} share a name; the 3 Legends need different names`); }));
  const limits = ramLimits(d, db);
  for (const [c, n] of per) {
    if (c.legend) { out.push(`${c.name} is a Legend; it goes with the 3 Legends, not in the deck or sideboard`); continue; }
    if (n > COPIES) out.push(`${c.name}: ${n} copies, at most ${COPIES}${side ? " in the deck and sideboard together" : ""}`);
    if (legends.length === LEGENDS && !fitsRam(c, limits)) out.push(`${c.name} needs ${c.ram} ${COLOURS[c.colours] || ""} RAM; your Legends give ${limits[c.colours] || 0}`);
  }
  if (!sizeOk(total)) out.push(`The deck has ${total} card${total === 1 ? "" : "s"}; it needs ${DECK_MIN} to ${DECK_MAX}`);
  if (side && side !== SIDE) out.push(`The sideboard has ${side} card${side === 1 ? "" : "s"}; it needs exactly ${SIDE}, or none`);
  for (const c of new Set([...legends, ...per.keys()])) { const p = legalProblem(c, db, day); if (p) out.push(p); }
  return out;
}
export function deckNeeds(d, db, own) {
  const by = new Map();
  for (const [k, n] of [...d.legends.map((k) => [k, 1]), ...Object.entries(d.cards), ...Object.entries(d.side || {})]) {
    const c = db.cardOf(k); if (!c) continue;
    const y = by.get(c.i) || { c, key: k, n: 0 }; y.n += n; by.set(c.i, y);
  }
  return [...by.values()].map((y) => { const o = own.get(y.c.i) || 0; return { ...y, owned: o, missing: Math.max(0, y.n - o) }; });
}
const listOrder = (a, b) => COST(a) - COST(b) || a.name.localeCompare(b.name);
/** "Legends / 1 V - Streetkid / Main deck / 3 Floor It / Sideboard / ...", which this and other deck builders read back. */
export function deckText(d, db) {
  const part = (m) => { const per = new Map(); for (const [k, n] of Object.entries(m || {})) { const c = db.cardOf(k); if (c) per.set(c, (per.get(c) || 0) + n); } return [...per].sort((a, b) => listOrder(a[0], b[0])).map(([c, n]) => `${n} ${c.name}`); };
  const out = ["Legends", ...legendsOf(d, db).map((c) => `1 ${c.name}`), "", "Main deck", ...part(d.cards)];
  const side = part(d.side);
  if (side.length) out.push("", "Sideboard", ...side);
  return out.join("\n");
}
/** Reads "3 Floor It" and "3x V: Streetkid" lines with or without Legends / Main deck / Sideboard headings, and The
 * Collector's own downloads. Legends are found by their card type. */
export function importCyberpunkDeck(text, db, parseCsv = null) {
  const out = { legends: [], name: null, cards: {}, side: {}, unmatched: [] };
  const t = String(text || "").trim();
  if (!t) throw new Error("The list is empty");
  const csv = parseCsv || (() => { throw new Error("No CSV reader"); });
  const take = (body, side) => {
    if (!body.trim()) return;
    const r = importCyberpunkCollection(body, db, csv);
    out.unmatched.push(...r.unmatched);
    for (const k of r.order) {
      const n = r.add[k], c = db.cardOf(k), to = side ? out.side : out.cards;
      if (c?.legend) { for (let i = 0; i < n && i < 3; i++) if (!out.legends.includes(k)) out.legends.push(k); continue; }
      to[k] = Math.min(99, (to[k] || 0) + n);
    }
  };
  const ours = ourList(t);
  if (ours) {
    out.name = ours.meta.name ? ours.meta.name.slice(0, 60) : null;
    for (const [section, body] of ourGroups(ours.rows)) take(body, /^sideboard$/i.test(section));
    return out;
  }
  if (t[0] === "{" || t[0] === "[" || /^[^\n]*[,;\t][^\n]*(quantity|qty|count|number|name)/i.test(t) || /^(quantity|qty|count|number|name)[,;\t]/i.test(t)) { take(t, false); return out; }
  const main = [], side = [];
  let inSide = false;
  for (const raw of t.split(/\r?\n/)) {
    const l = raw.trim().replace(/^\/\/\s*/, "").replace(/^#+\s*/, "");
    if (/^(name|deck name)\s*:/i.test(l)) { out.name = l.split(":").slice(1).join(":").trim().slice(0, 60) || null; continue; }
    if (/^side\s?(board|deck)?\s*(\(\d+\)|:?\s*\d+)?\s*:?$/i.test(l)) { inSide = true; continue; }
    if (/^(legends?|main\s?(deck|board)?|deck|units?|gears?|programs?)\s*(\(\d+\))?\s*:?$/i.test(l)) { inSide = false; continue; }
    if (l) (inSide ? side : main).push(l);
  }
  take(main.join("\n"), false); take(side.join("\n"), true);
  return out;
}

// ---------------------------------------------------------------- colour marks

/** A Cyberpunk card shows its RAM as a small chip in its colour. This draws that chip as the colour mark: a square with
 * one cut corner and three pins a side (drawn here; the publisher has no icon files). */
export function ramChip(colour) {
  const k = COLOURS[colour] ? colour : "N";
  return `<svg class="cchip" viewBox="0 0 22 22" aria-hidden="true" focusable="false"><path class="cpin" d="M1 6.5h3M1 11h3M1 15.5h3M18 6.5h3M18 11h3M18 15.5h3"/><path class="ch${k}" d="M4 3.5h10.5L18 7v11.5H4z"/></svg>`;
}
