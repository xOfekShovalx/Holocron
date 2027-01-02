import { wantsIn, wantsOut } from "./wants.js";
import { withCover } from "./covers.js";
import { slotOut, slotIn, fitGraded } from "./graded.js";
import { fieldHit } from "./search.js";
import { menusFit } from "./controls.js";
import { slotValue } from "./price-sort.js";
import { tcgTag } from "./logic.js";
// The Collector, One Piece Card Game side: card data, owned cards, binder sorting and layout, collection import.
// No DOM here, so it runs under node for tests.

export const COLOURS = { R: "Red", G: "Green", B: "Blue", P: "Purple", K: "Black", Y: "Yellow" };
export const COLOUR_ORDER = ["R", "G", "B", "P", "K", "Y"];
export const TYPES = ["Leader", "Character", "Event", "Stage", "DON!!"];
export const RARITY_ORDER = ["L", "C", "UC", "R", "SR", "SEC", "SP", "TR", "P", "DON!!"];
export const RARITY_NAMES = { L: "Leader", C: "Common", UC: "Uncommon", R: "Rare", SR: "Super Rare", SEC: "Secret Rare", SP: "Special", TR: "Treasure Rare", P: "Promo" };
export const SORT_MODES = { COLOUR: "Colour", SET: "Set and number", NUMBER: "Card number", NAME: "Name", COST: "Cost, low first", VALUE: "Price, high first", MANUAL: "My own order" };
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
    const foils = new Set((json.foil || []).map(String)); // printings TCGplayer sells only as foil
    const types = new Set(), rarities = new Set();
    this.cards = json.cards.map((a, i) => {
      const [number, name, type, colours, cost, power, counter, life, attribute, subtypes, text, rarity, rows] = a;
      const prints = rows.map(([key, set, version, prarity, pic, tname]) => ({ key: String(key), set, version: version || "", rarity: prarity || "", pic: !!pic, tname: tname || "", foil: foils.has(String(key)) }));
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
/** What the filter menus go by, for a card and for one printing (controls.js). */
export const FITS = {
  card: { type: (c, v) => c.type === v, format: (c, v) => !!FORMATS[v] && legalIn(c, v) },
  print: { set: (p, v) => p.set === v, rarity: (p, v) => p.rarity === v },
};
export const filterMenus = (db) => [
  { k: "set", label: "Set", all: "All sets", opts: db.sets.map((s) => [s.code, s.name]) },
  { k: "type", label: "Type", all: "All types", opts: db.types.map((k) => [k, k]) },
  { k: "rarity", label: "Rarity", all: "All rarities", opts: db.rarities.map((k) => [k, RARITY_NAMES[k] ? `${RARITY_NAMES[k]} (${k})` : k]) },
  { k: "format", label: "Format", all: "Any format", opts: Object.entries(FORMATS).map(([k, F]) => [k, `Legal in ${F.short || F.name}`]) },
];
export function cardMatches(c, f, owned, db) {
  if (f.cols?.length && !coloursExactly(c, f.cols)) return false;
  if (f.attrs?.length && !c.attribute.split("/").some((a) => f.attrs.includes(a.trim()))) return false;
  if (!menusFit(FITS, f, c, c.prints)) return false;
  if (f.owned && !owned.get(c.i)) return false;
  const q = (f.q || "").trim().toLowerCase();
  if (q && !fieldHit(f.in, q, { name: [c.lname], type: [c.ltype], text: [c.ltext], other: [c.lnum] })) return false;
  return true;
}

const COST = (c) => (c?.leader ? -1 : c?.cost ?? 99);
/** A card number that sorts well ("ST1-001" style numbers padded); cards with none (DON!!) go last. */
const numKey = (c) => (c?.number ? "0" + c.number.replace(/^([A-Z]+)(\d?)-/, (_, a, b) => `${a}${b ? b.padStart(2, "0") : "00"}-`) : "1");
export function sortSlots(slots, mode, db) {
  if (mode === "MANUAL") return slots;
  const info = (s) => { const p = db.printing(s.id), c = p?.card || null; return { s, p, c, g: GROUPS.indexOf(group(c)), so: p ? db.set.get(p.set)?.order || 0 : 0, v: slotValue(db, s.id) }; };
  const together = (a, b) => (a.c?.name || "").localeCompare(b.c?.name || "") || numKey(a.c).localeCompare(numKey(b.c)) || (a.s.id < b.s.id ? -1 : a.s.id > b.s.id ? 1 : 0);
  const cmp = {
    // each colour's leaders open its pages, the way Star Wars leaders and bases open an aspect's pages
    COLOUR: (a, b) => a.g - b.g || COST(a.c) - COST(b.c) || together(a, b),
    NUMBER: (a, b) => numKey(a.c).localeCompare(numKey(b.c)) || (a.p?.version || "").localeCompare(b.p?.version || "") || together(a, b),
    SET: (a, b) => a.so - b.so || numKey(a.c).localeCompare(numKey(b.c)) || together(a, b),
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
// {"format":"collector-onepiece","version":1,"binders":[{id,name,trade,sort,slots}],"decks":[{id,name,format,leader,cards}]}
const clip = (s, n) => String(s ?? "").slice(0, n);
const okKey = (k) => typeof k === "string" && k.length > 0 && k.length < 100;
export function encodeOnePiece(u) {
  return JSON.stringify({
    format: "collector-onepiece", version: 1,
    binders: u.binders.map((b) => withCover({ id: b.id, name: b.name, trade: b.trade, sort: b.sort, slots: b.slots.map(slotOut) }, b)),
    decks: (u.decks || []).map((d) => ({ id: d.id, name: d.name, format: d.format, leader: d.leader, cards: d.cards })),
    ...wantsOut(u),
  });
}
export function decodeOnePiece(text) {
  const o = JSON.parse(text);
  if (o?.format !== "collector-onepiece" || !Array.isArray(o.binders)) throw new Error("Not One Piece data from The Collector");
  if (o.version > 1) throw new Error("This data is from a newer version of The Collector");
  return {
    binders: o.binders.map((b, i) => withCover({
      id: Number(b.id) || i + 1, name: clip(b.name, 60) || "Binder", trade: !!b.trade, sort: SORT_MODES[b.sort] ? b.sort : "COLOUR",
      slots: (b.slots || []).filter((s) => okKey(s?.id)).map((s, j) => slotIn({ id: s.id, qty: Math.max(1, Math.min(999, parseInt(s.qty, 10) || 1)), pos: Number.isInteger(s.pos) ? s.pos : j }, s)),
    }, b)),
    decks: (Array.isArray(o.decks) ? o.decks : []).filter((d) => d && typeof d === "object").slice(0, 500).map((d, i) => ({
      id: Number(d.id) || i + 1, name: clip(d.name, 60) || "Deck", format: typeof d.format === "string" ? clip(d.format, 20) : "standard",
      leader: okKey(d.leader) ? d.leader : null,
      cards: Object.fromEntries(Object.entries(d.cards && typeof d.cards === "object" ? d.cards : {}).filter(([k, n]) => k.length < 100 && Number(n) > 0).slice(0, 400).map(([k, n]) => [k, Math.min(99, parseInt(n, 10) || 1)])),
    })),
    ...wantsIn(o),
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


// ---------------------------------------------------------------- decks
// Comprehensive Rules v1.2.1 (August 28, 2026), 5-1-2: exactly 1 Leader, a 50-card deck of Characters, Events and
// Stages, and a 10-card DON!! deck; at most 4 cards with the same card number (5-1-2-3); only cards of the Leader's
// colours (5-1-2-2). Leader effects that change these rules (5-1-2-4) aren't checked.
export const DECK_SIZE = 50, COPIES = 4, DON_DECK = 10;
// Banned and banned pairs, effective November 27, 2026 (en.onepiece-cardgame.com/rules/restriction, read December 2026).
export const BANNED = ["OP06-047", "OP03-040", "OP06-086", "ST10-001", "OP06-116", "OP14-020"];
export const BANNED_PAIRS = [["OP07-115", "EB04-058"], ["OP11-040", "OP11-067"], ["OP11-040", "OP08-069"], ["EB05-001", "OP13-001"], ["EB05-001", "OP01-002"]];
// Standard: the block number printed on each card. Block 1 (booster sets 1 to 4) left on April 1, 2026; Block 2 (sets 5
// to 8) leaves on April 1, 2027 (en.onepiece-cardgame.com/topics/013.php and /rules/blockicon-card/, read December 2026).
export const ROTATION = [["2026-04-01", 1], ["2027-04-01", 2]];
// Cards Bandai keeps legal in Standard whatever their block (updated November 20, 2026), and cards treated as Block 4
// (July 23, 2025) or given a newer block when reprinted (August 21, 2026): all legal in Standard until 2029.
export const ALWAYS_STANDARD = new Set(("EB01-006 EB02-061 EB03-061 EB04-044 EB05-014 OP01-016 OP01-120 OP02-013 OP03-122 OP04-083 OP05-069 OP05-074 OP05-119 OP06-118 OP06-119 OP07-051 OP08-118 OP09-004 OP09-051 OP09-093 OP09-118 OP09-119 OP10-119 OP11-118 OP12-118 OP13-118 OP13-119 OP13-120 OP14-119 OP15-118 OP16-063 OP16-065 OP16-073 OP17-005 OP17-022 OP17-062 OP17-112 OP17-118 OP18-031 OP18-065 "
  + "OP01-039 OP01-055 OP02-005 OP02-068 OP03-008 OP03-044 OP03-048 OP03-072 OP03-097 OP04-016 OP04-077 OP04-096 ST01-011 ST02-007 ST06-008 EB04-061").split(" "));
export const FORMATS = {
  standard: { name: "Standard", rotation: true },
  extra: { name: "Extra Regulation (all blocks)", short: "Extra Regulation", rotation: false },
};
export const formatOf = (d) => (FORMATS[d?.format] ? d.format : "standard");
/** A booster card's block from its number (OP01 to OP04 = 1, OP05 to OP08 = 2 ...); null for starter deck, extra
 * booster, premium booster and promo numbers, whose block can't be told from the number. */
export function blockOf(number) {
  const m = /^OP(\d{2})-/.exec(number || "");
  return m ? Math.ceil(Number(m[1]) / 4) : null;
}
/** The blocks that have left Standard on a day ("YYYY-MM-DD"). */
export const rotatedBlocks = (day) => ROTATION.filter(([from]) => day >= from).map(([, b]) => b);
/** Why a card can't be played in Standard on that day, or "". */
export function standardProblem(c, day) {
  if (!c?.number || ALWAYS_STANDARD.has(c.number)) return "";
  const b = blockOf(c.number);
  if (b == null || !rotatedBlocks(day).includes(b)) return "";
  const when = ROTATION.find(([, x]) => x === b)?.[0];
  const [y, mo, dd] = when.split("-").map(Number);
  const nice = `${["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"][mo - 1]} ${dd}, ${y}`;
  return `${c.name} (${c.number}) is Block ${b}, out of Standard since ${nice}`;
}
/** Whether a card may be played in a format on a day: not banned and, in Standard, not rotated out. */
export const legalIn = (c, f, day = new Date().toISOString().slice(0, 10)) => !BANNED.includes(c.number) && !(FORMATS[f].rotation && standardProblem(c, day));
/** Can this card go in a deck with this leader (colours only; type is checked separately)? */
export const fitsLeader = (c, leader) => !!leader && !!c.colours && [...c.colours].every((k) => leader.colours.includes(k));
export function deckCounts(d, db) {
  const by = { Character: 0, Event: 0, Stage: 0, Other: 0 };
  let total = 0;
  for (const [k, n] of Object.entries(d.cards)) { const c = db.cardOf(k); if (!c || c.leader || c.don) continue; total += n; by[by[c.type] != null ? c.type : "Other"] += n; }
  return { total, ...by };
}
/** Copies of each card number in the deck (any printing counts). */
function perNumber(d, db) {
  const per = new Map();
  for (const [k, n] of Object.entries(d.cards)) { const c = db.cardOf(k); if (c) per.set(c, (per.get(c) || 0) + n); }
  return per;
}
export function deckIssues(d, db, day = new Date().toISOString().slice(0, 10)) {
  const out = [], fmt = formatOf(d), leader = d.leader && db.cardOf(d.leader);
  if (!leader) out.push("No leader chosen yet");
  else if (!leader.leader) out.push(`${leader.name} isn't a leader card`);
  const per = perNumber(d, db), numbers = new Set([...per.keys()].map((c) => c.number));
  if (leader?.number) numbers.add(leader.number);
  for (const [c, n] of per) {
    if (c.leader) out.push(`${c.name} is a leader; a deck has one, chosen at the top`);
    else if (c.don) out.push(`${c.name} is a DON!! card; it goes in the DON!! deck, not the 50 cards`);
    else {
      if (n > COPIES) out.push(`${c.name} (${c.number}): ${n} copies, at most ${COPIES}`);
      if (leader?.leader && !fitsLeader(c, leader)) out.push(`${c.name} (${c.number}) isn't in the leader's colours`);
    }
  }
  const { total } = deckCounts(d, db);
  if (total !== DECK_SIZE) out.push(`The deck has ${total} card${total === 1 ? "" : "s"}; it needs exactly ${DECK_SIZE}`);
  for (const num of BANNED) if (numbers.has(num)) out.push(`${num} is banned`);
  for (const [a, b] of BANNED_PAIRS) if (numbers.has(a) && numbers.has(b)) out.push(`${a} and ${b} can't be in the same deck`);
  if (FORMATS[fmt].rotation) {
    if (leader) { const p = standardProblem(leader, day); if (p) out.push(p); }
    for (const c of per.keys()) { const p = standardProblem(c, day); if (p) out.push(p); }
  }
  return out;
}
/** Cards whose Standard block the app can't tell (starter decks, extra and premium boosters, promos). */
export function uncheckedBlocks(d, db) {
  const cs = [d.leader, ...Object.keys(d.cards)].map((k) => k && db.cardOf(k)).filter(Boolean);
  return new Set(cs.filter((c) => c.number && !ALWAYS_STANDARD.has(c.number) && blockOf(c.number) == null).map((c) => c.number)).size;
}
export function deckNeeds(d, db, own) {
  const by = new Map();
  for (const [k, n] of [...(d.leader ? [[d.leader, 1]] : []), ...Object.entries(d.cards)]) {
    const c = db.cardOf(k); if (!c) continue;
    const y = by.get(c.i) || { c, key: k, n: 0 }; y.n += n; by.set(c.i, y);
  }
  return [...by.values()].map((y) => { const o = own.get(y.c.i) || 0; return { ...y, owned: o, missing: Math.max(0, y.n - o) }; });
}
/** Deck list in the "4xOP01-016" lines most One Piece deck builders and simulators copy and paste, leader first. */
export function deckText(d, db) {
  const lines = [];
  const lead = d.leader && db.cardOf(d.leader);
  if (lead) lines.push(`1x${lead.number}`);
  const per = [...perNumber(d, db)].filter(([c]) => !c.leader).sort((a, b) => numKey(a[0]).localeCompare(numKey(b[0])));
  for (const [c, n] of per) lines.push(`${n}x${c.number || c.name}`);
  return lines.join("\n");
}
/** Reads "4xOP01-016", "4 OP01-016 Nami", "4 Nami" and The Collector's own downloads; the leader is found by its card type. */
export function importOnePieceDeck(text, db, parseCsv = null) {
  const out = { leader: null, name: null, format: null, cards: {}, unmatched: [] };
  const t = String(text || "").trim();
  if (!t) throw new Error("The list is empty");
  const take = (add) => {
    for (const [k, n] of Object.entries(add)) {
      const c = db.cardOf(k);
      if (c?.leader && !out.leader) { out.leader = k; continue; }
      out.cards[k] = Math.min(99, (out.cards[k] || 0) + n);
    }
  };
  if (t[0] === "{") {
    try {
      const o = JSON.parse(t);
      if (o?.app === "The Collector") {
        out.name = typeof o.name === "string" ? o.name.slice(0, 60) : null;
        out.format = Object.entries(FORMATS).find(([, f]) => f.name.toLowerCase() === String(o.format || "").toLowerCase())?.[0] || null;
      }
    } catch { /* read below */ }
  }
  const lines = t.split(/\r?\n/), named = lines.find((l) => /^name\s*:/i.test(l.trim()));
  if (named) out.name = named.split(":").slice(1).join(":").trim().slice(0, 60);
  const r = importOnePieceCollection(named ? lines.filter((l) => l !== named).join("\n") : t, db, parseCsv || (() => { throw new Error("No CSV reader"); }));
  out.unmatched = r.unmatched;
  take(r.add);
  return out;
}

/** The five attributes, in Bandai's own order (its icon files ico_type01 to 05). A card can have two ("Slash/Strike"). */
export const ATTRIBUTES = ["Strike", "Slash", "Special", "Ranged", "Wisdom"];

// ------------------------------------------------------------ colour hexagons

/** A One Piece card shows its colours as a hexagon in its lower-left corner, split into a slice per colour. This draws
 * that mark as a small SVG (no official icon files exist): one slice per colour, the first colour on the left. */
const HEX_CACHE = new Map();
export function hex(colours) {
  const ks = [...(colours || "")].filter((k) => "RGBPKY".includes(k));
  const id = ks.join("");
  if (HEX_CACHE.has(id)) return HEX_CACHE.get(id);
  const cx = 10, cy = 11, R = 10, ap = R * Math.cos(Math.PI / 6);
  // a point on the hexagon's edge in a direction (degrees, 0 = right, clockwise on screen); flat sides face left and right
  const at = (deg) => {
    const phi = (((((deg + 30) % 60) + 60) % 60) - 30) * Math.PI / 180, t = deg * Math.PI / 180, r = ap / Math.cos(phi);
    return [cx + r * Math.cos(t), cy + r * Math.sin(t)];
  };
  const pts = (list) => list.map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`).join(" ");
  const corners = [-90, -30, 30, 90, 150, 210].map(at);
  let body;
  if (ks.length <= 1) body = `<polygon class="h${ks[0] || "N"}" points="${pts(corners)}"/>`;
  else {
    const step = 360 / ks.length, start = 90; // two colours: left half, then right half
    body = ks.map((k, i) => {
      const a0 = start + i * step, a1 = a0 + step, mid = [];
      for (let v = -90; v < 720; v += 60) if (v > a0 && v < a1) mid.push(at(v));
      return `<polygon class="h${k}" points="${pts([[cx, cy], at(a0), ...mid, at(a1)])}"/>`;
    }).join("");
  }
  const svg = `<svg class="ohex" viewBox="-1 0 22 22" aria-hidden="true" focusable="false">${body}<polygon class="hedge" points="${pts(corners)}"/></svg>`;
  HEX_CACHE.set(id, svg);
  return svg;
}
