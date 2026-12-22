import { withCover } from "./covers.js";
import { tcgTag } from "./logic.js";
// The Collector, One Piece Card Game side: card data, owned cards, binder sorting and layout, collection import.
// No DOM here, so it runs under node for tests.

export const COLOURS = { R: "Red", G: "Green", B: "Blue", P: "Purple", K: "Black", Y: "Yellow" };
export const COLOUR_ORDER = ["R", "G", "B", "P", "K", "Y"];
export const TYPES = ["Leader", "Character", "Event", "Stage", "DON!!"];
export const RARITY_ORDER = ["L", "C", "UC", "R", "SR", "SEC", "SP", "TR", "P", "DON!!"];
export const RARITY_NAMES = { L: "Leader", C: "Common", UC: "Uncommon", R: "Rare", SR: "Super Rare", SEC: "Secret Rare", SP: "Special", TR: "Treasure Rare", P: "Promo" };
export const SORT_MODES = { COLOUR: "Colour (each on new pages)", NUMBER: "Card number", SET: "Set", NAME: "Name", VALUE: "Price, high first", MANUAL: "My own order (drag cards)" };
/** Binder groups, in page order: one per colour, then cards with two or more colours, then DON!! cards. */
export const GROUPS = ["Red", "Green", "Blue", "Purple", "Black", "Yellow", "Several colours", "DON!!", "Other"];

export class OnePieceDb {
  constructor(json, prices = null) {
    this.base = json.img || "";
    this.sets = json.sets.map(([code, name, date]) => ({ code, name, date }));
    this.set = new Map(this.sets.map((s, i) => [s.code, { ...s, order: this.sets.length - i }]));
    this.prices = prices?.p || {}; // Cardmarket trend, regular printings (euros)
    this.usd = prices?.u || {}; // TCGplayer market price per printing (dollars)
    this.priceDate = prices?.createdAt || "";
    this.keyCard = new Map();
    const types = new Set(), rarities = new Set();
    this.cards = json.cards.map((a, i) => {
      const [number, name, type, colours, cost, power, counter, life, attribute, subtypes, text, rarity, rows] = a;
      const prints = rows.map(([key, set, version, prarity, pic, tname]) => ({ key: String(key), set, version: version || "", rarity: prarity || "", pic: !!pic, tname: tname || "" }));
      const c = {
        i, number: number || "", name, type: type || "", colours: colours || "", cost, power, counter, life, attribute: attribute || "",
        subtypes: subtypes ? subtypes.split("/") : [], text: text || "", rarity: rarity || "", prints,
        lname: name.toLowerCase(), lnum: (number || "").toLowerCase(), ltype: `${type || ""} ${subtypes || ""} ${attribute || ""}`.toLowerCase(), ltext: (text || "").toLowerCase(),
        leader: type === "Leader", don: /^DON/i.test(type || ""),
      };
      for (const p of prints) { p.card = c; this.keyCard.set(p.key, p); rarities.add(p.rarity); }
      if (type) types.add(type);
      const best = [...prints].sort((x, y) => this.score(y) - this.score(x))[0];
      c.def = best?.key;
      return c;
    });
    this.types = [...TYPES.filter((t) => types.has(t)), ...[...types].filter((t) => !TYPES.includes(t)).sort()];
    this.rarities = [...RARITY_ORDER.filter((r) => rarities.has(r)), ...[...rarities].filter((r) => r && !RARITY_ORDER.includes(r)).sort()];
  }
  /** Higher is a better default picture: has a picture, regular printing, from the set its number names, oldest set. */
  score(p) {
    const home = p.card.number && p.set.replace(/-/g, "").toUpperCase() === p.card.number.split("-")[0].replace(/-/g, "").toUpperCase();
    return (p.pic ? 16 : 0) + (p.version ? 0 : 8) + (home ? 4 : 0) - (this.set.get(p.set)?.order || 0) / 1000;
  }
  /** TCGplayer's picture server: a small one for grids and binders, the large one for the card page. */
  img(p, big = false) { return p?.pic ? `${this.base}${p.key}_${big ? "in_1000x1000" : "200w"}.jpg` : null; }
  printing(key) { return this.keyCard.get(String(key)) || null; }
  cardOf(key) { return this.printing(key)?.card || null; }
  /** [eur, usd] for one copy: Cardmarket trend (regular printings), TCGplayer market price per printing. */
  price(key) { return [this.prices[key] ?? null, this.usd[key] ?? null]; }
  printingKeys(c) {
    return [...c.prints].sort((a, b) => (a.version !== "") - (b.version !== "") || (this.set.get(a.set)?.order || 0) - (this.set.get(b.set)?.order || 0) || a.version.localeCompare(b.version) || a.key.localeCompare(b.key)).map((p) => p.key);
  }
}

export function group(c) {
  if (!c) return "Other";
  if (c.don) return "DON!!";
  if (!c.colours) return "Other";
  if (c.colours.length > 1) return "Several colours";
  return COLOURS[c.colours];
}
/** Colour circles: the picked colours are exactly the card's. */
export function coloursExactly(c, picked) {
  if (!picked.length) return true;
  return c.colours.length === picked.length && picked.every((k) => c.colours.includes(k));
}
export function cardMatches(c, f, owned, db) {
  if (f.cols?.length && !coloursExactly(c, f.cols)) return false;
  if (f.type && c.type !== f.type) return false;
  if (f.rarity && !c.prints.some((p) => p.rarity === f.rarity)) return false;
  if (f.set && !c.prints.some((p) => p.set === f.set)) return false;
  if (f.owned && !owned.get(c.i)) return false;
  const q = (f.q || "").trim().toLowerCase();
  if (q && !(c.lname.includes(q) || c.lnum.includes(q) || c.ltype.includes(q) || c.ltext.includes(q))) return false;
  return true;
}

const COST = (c) => (c?.leader ? -1 : c?.cost ?? 99);
/** A card number that sorts well ("ST1-001" style numbers padded); cards with none (DON!!) go last. */
const numKey = (c) => (c?.number ? "0" + c.number.replace(/^([A-Z]+)(\d?)-/, (_, a, b) => `${a}${b ? b.padStart(2, "0") : "00"}-`) : "1");
export function sortSlots(slots, mode, db) {
  if (mode === "MANUAL") return slots;
  const info = (s) => { const p = db.printing(s.id), c = p?.card || null; return { s, p, c, g: GROUPS.indexOf(group(c)), so: p ? db.set.get(p.set)?.order || 0 : 0, v: db.price(s.id)[0] ?? db.price(s.id)[1] ?? -1 }; };
  const together = (a, b) => (a.c?.name || "").localeCompare(b.c?.name || "") || numKey(a.c).localeCompare(numKey(b.c)) || (a.s.id < b.s.id ? -1 : a.s.id > b.s.id ? 1 : 0);
  const cmp = {
    // each colour's leaders open its pages, the way Star Wars leaders and bases open an aspect's pages
    COLOUR: (a, b) => a.g - b.g || COST(a.c) - COST(b.c) || together(a, b),
    NUMBER: (a, b) => numKey(a.c).localeCompare(numKey(b.c)) || (a.p?.version || "").localeCompare(b.p?.version || "") || together(a, b),
    SET: (a, b) => a.so - b.so || numKey(a.c).localeCompare(numKey(b.c)) || together(a, b),
    NAME: together,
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
      else if (ex) slots = slots.map((s) => (s.id === id ? { ...s, qty: Math.min(999, s.qty + delta) } : s));
      return { ...b, slots: sortSlots(slots, b.sort, db) };
    }),
  };
}

// ---------------------------------------------------------------- saved data
// {"format":"collector-onepiece","version":1,"binders":[{id,name,trade,sort,slots}],"decks":[{id,name,format,leader,cards}]}
const clip = (s, n) => String(s ?? "").slice(0, n);
const okKey = (k) => typeof k === "string" && k.length > 0 && k.length < 100;
export function encodeOnePiece(u) {
  return JSON.stringify({
    format: "collector-onepiece", version: 1,
    binders: u.binders.map((b) => withCover({ id: b.id, name: b.name, trade: b.trade, sort: b.sort, slots: b.slots.map((s) => ({ id: s.id, qty: s.qty, pos: s.pos })) }, b)),
    decks: (u.decks || []).map((d) => ({ id: d.id, name: d.name, format: d.format, leader: d.leader, cards: d.cards })),
  });
}
export function decodeOnePiece(text) {
  const o = JSON.parse(text);
  if (o?.format !== "collector-onepiece" || !Array.isArray(o.binders)) throw new Error("Not One Piece data from The Collector");
  if (o.version > 1) throw new Error("This data is from a newer version of The Collector");
  return {
    binders: o.binders.map((b, i) => withCover({
      id: Number(b.id) || i + 1, name: clip(b.name, 60) || "Binder", trade: !!b.trade, sort: SORT_MODES[b.sort] ? b.sort : "COLOUR",
      slots: (b.slots || []).filter((s) => okKey(s?.id)).map((s, j) => ({ id: s.id, qty: Math.max(1, Math.min(999, parseInt(s.qty, 10) || 1)), pos: Number.isInteger(s.pos) ? s.pos : j })),
    }, b)),
    decks: (Array.isArray(o.decks) ? o.decks : []).filter((d) => d && typeof d === "object").slice(0, 500).map((d, i) => ({
      id: Number(d.id) || i + 1, name: clip(d.name, 60) || "Deck", format: typeof d.format === "string" ? clip(d.format, 20) : "standard",
      leader: okKey(d.leader) ? d.leader : null,
      cards: Object.fromEntries(Object.entries(d.cards && typeof d.cards === "object" ? d.cards : {}).filter(([k, n]) => k.length < 100 && Number(n) > 0).slice(0, 400).map(([k, n]) => [k, Math.min(99, parseInt(n, 10) || 1)])),
    })),
  };
}
export function checkOnePiece(u, db) {
  if (u.binders.length > 500) throw new Error("The backup has too many binders");
  if (u.binders.reduce((a, b) => a + b.slots.length, 0) > 200000) throw new Error("The backup has too many cards");
  const ids = u.binders.flatMap((b) => b.slots.map((s) => s.id));
  return { binders: u.binders.length, cards: u.binders.reduce((a, b) => a + b.slots.reduce((x, s) => x + s.qty, 0), 0), decks: (u.decks || []).length, unknown: ids.filter((i) => !db.cardOf(i)).length };
}

// ---------------------------------------------------------------- import (collection lists)
function index(db) {
  if (db._idx) return db._idx;
  const names = new Map(), nums = new Map();
  for (const c of db.cards) {
    if (c.number) nums.set(c.lnum, c);
    // a name that several cards share (many Luffys) can't name one card by itself
    names.set(c.lname, names.has(c.lname) ? null : c);
    for (const p of c.prints) if (p.tname) { const t = p.tname.toLowerCase().replace(/\s*\((parallel|alternate art|manga|sp|box topper|pre-release|reprint)[^)]*\)/g, "").trim(); if (!names.has(t)) names.set(t, c); }
  }
  return (db._idx = { names, nums });
}
const NUM = /\b((?:OP|ST|EB|PRB|P)\d{0,2}-\d{3})\b/i;
/** The card a name or card number names: the number wins; a name only when one card has it. */
export function findCard(db, name, number) {
  const ix = index(db);
  const n = String(number || "").trim().toLowerCase() || (NUM.exec(String(name || ""))?.[1] || "").toLowerCase();
  if (n && ix.nums.get(n)) return ix.nums.get(n);
  const clean = String(name || "").replace(NUM, "").replace(/\s*\((?:\d{3})\)/, "").replace(/\s+/g, " ").trim().toLowerCase();
  return ix.names.get(clean) || null;
}
/** The printing for an import row: its own key when the file has one, else the named set and version, else the default. */
function printFor(db, c, set, version, key) {
  const p = key && db.printing(key);
  if (p && p.card === c) return p.key;
  const s = String(set || "").trim().toLowerCase(), v = String(version || "").trim().toLowerCase();
  const hit = c.prints.filter((x) => (!s || x.set.toLowerCase() === s || (db.set.get(x.set)?.name || "").toLowerCase() === s) && (!v ? !x.version : x.version.toLowerCase() === v))
    .sort((a, b) => db.score(b) - db.score(a))[0];
  return hit?.key || c.def;
}
/** "4 Nami", "4x OP01-016", "4xOP01-016 Nami", "1 Monkey.D.Luffy (003) (Parallel) [OP01]" -> {n, c, version, set, label}. */
function parseLine(line, db) {
  const m = /^(\d+)\s*x?\s*(.+)$/i.exec(line) || [null, "1", line];
  const [rest, tag] = tcgTag(m[2].trim());
  let version = "";
  const vm = /\((parallel|alternate art|manga|sp|box topper|pre-release|reprint|full art|[^()]*foil[^()]*)\)\s*$/i.exec(rest);
  if (vm) version = vm[1];
  const c = findCard(db, vm ? rest.slice(0, vm.index) : rest, "");
  return { n: Math.max(1, Math.min(999, parseInt(m[1], 10))), c, version, set: tag || "", label: m[2] };
}
export function importOnePieceCollection(text, db, parseCsv) {
  const out = { add: {}, unmatched: [], lines: 0, cards: 0 };
  const t = String(text || "").trim();
  if (!t) throw new Error("The list is empty");
  const take = (n, c, label, set, version, key) => { out.lines++; out.cards += n; if (c) { const k = printFor(db, c, set, version, key); out.add[k] = (out.add[k] || 0) + n; } else out.unmatched.push({ label, count: n }); };
  if (t[0] === "[" || t[0] === "{") {
    let o; try { o = JSON.parse(t); } catch { throw new Error("That JSON couldn't be read"); }
    const list = Array.isArray(o) ? o : Array.isArray(o.cards) ? o.cards : null;
    if (!list) throw new Error("This JSON has no cards in a format The Collector knows");
    for (const r of list) {
      if (!r || typeof r !== "object") continue;
      const key = typeof r.id === "string" || typeof r.id === "number" ? String(r.id) : null, byKey = key && db.printing(key);
      const name = String(r.name ?? byKey?.card.name ?? "").trim();
      take(Math.max(1, Math.min(999, parseInt(r.quantity ?? r.qty ?? r.count, 10) || 1)), byKey?.card || findCard(db, name, r.number), name || key || "?", r.set, r.version ?? r.finish, key);
    }
    return out;
  }
  const first = t.split(/\r?\n/)[0].toLowerCase();
  if (/[,;\t]/.test(first) && /(name|quantity|qty|count|number)/.test(first)) {
    const rows = parseCsv(t), head = rows[0].map((h) => h.trim().toLowerCase());
    const col = (...ns) => head.findIndex((h) => ns.includes(h));
    const ci = { n: col("quantity", "qty", "count", "amount"), name: col("name", "card name", "card"), num: col("number", "card number", "card id", "code"), set: col("set", "set name", "edition"), ver: col("version", "finish", "variant"), key: col("id", "product id", "tcgplayer id") };
    if (ci.name < 0 && ci.num < 0) throw new Error("The file needs a name or card number column");
    for (const r of rows.slice(1)) {
      const name = ci.name >= 0 ? (r[ci.name] || "").trim() : "", number = ci.num >= 0 ? (r[ci.num] || "").trim() : "";
      if (!name && !number) continue;
      const g = (i) => (i >= 0 ? (r[i] || "").trim() : "");
      take(Math.max(1, parseInt(r[ci.n], 10) || 1), findCard(db, name, number), name || number, g(ci.set), g(ci.ver), g(ci.key));
    }
    return out;
  }
  for (const raw of t.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || (/^[A-Za-z !]+\s*(\(\d+\))?:?$/.test(line) && !findCard(db, line, ""))) continue; // section headers
    const x = parseLine(line, db);
    take(x.n, x.c, x.label, x.set, x.version);
  }
  return out;
}

