import { wantsIn, wantsOut } from "./wants.js";
import { ourList, ourGroups } from "./logic.js";
import { withCover } from "./covers.js";
import { slotOut, slotIn, fitGraded } from "./graded.js";
import { fieldHit } from "./search.js";
import { menusFit } from "./controls.js";
import { slotValue } from "./price-sort.js";
// The Collector, Disney Lorcana side: card data, owned cards, binder sorting and layout, imports, deck rules.
// No DOM here, so it runs under node for tests.

export const COLOURS = { A: "Amber", M: "Amethyst", E: "Emerald", R: "Ruby", S: "Sapphire", T: "Steel" };
export const COLOUR_ORDER = ["A", "M", "E", "R", "S", "T"]; // the order the sets number their cards in
export const TYPES = ["Character", "Action", "Song", "Item", "Location"];
export const RARITY_ORDER = ["C", "U", "R", "SR", "L", "E", "EN", "I", "P", "Q"];
export const RARITY_NAMES = { C: "Common", U: "Uncommon", R: "Rare", SR: "Super Rare", L: "Legendary", E: "Epic", EN: "Enchanted", I: "Iconic", P: "Promo", Q: "Quest" };
/** Rarities that are other looks of a card; their name is the printing's version. */
const LOOKS = { E: "Epic", EN: "Enchanted", I: "Iconic", P: "Promo" };
export const SORT_MODES = { INK: "Ink", SET: "Set and number", NUMBER: "Card number", NAME: "Name", COST: "Cost, low first", VALUE: "Price, high first", MANUAL: "My own order" };
/** Binder groups, in page order: one per ink, then the cards of two inks, then the ones without (quest cards). */
export const GROUPS = ["Amber", "Amethyst", "Emerald", "Ruby", "Sapphire", "Steel", "Two inks", "No ink"];

/** A name without case, accents and punctuation, so "Te Kā - The Burning One" and "te ka: the burning one" are the same card. */
export const plainName = (s) => String(s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
/** Search text without accents ("te ka" finds Te Kā). */
const fold = (s) => String(s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

export class LorcanaDb {
  constructor(json, prices = null) {
    this.base = json.img || "";
    this.sets = json.sets.map(([code, name, date, total]) => ({ code, name, date, total: total || 0 }));
    this.set = new Map(this.sets.map((s, i) => [s.code, { ...s, order: this.sets.length - i }]));
    this.prices = prices?.p || {}; // Cardmarket trend (euros)
    this.usd = prices?.u || {}; // TCGplayer market price per printing (dollars)
    this.priceDate = prices?.createdAt || "";
    this.keyCard = new Map();
    const types = new Set(), rarities = new Set();
    this.cards = json.cards.map((a, i) => {
      const [name, type, inks, cost, inkwell, strength, willpower, lore, move, subs, text, story, copies, core, infinity, rows] = a;
      const subtypes = subs ? subs.split("/") : [], song = subtypes.includes("Song");
      const c = {
        i, name, base: name.split(" - ")[0], type: type || "", song, colours: inks || "", cost, inkwell: !!inkwell, strength, willpower, lore, move, tags: subtypes,
        text: text || "", story: story || "", copies: copies === undefined ? null : copies, core: core || null, infinity: infinity || null,
        lname: fold(name), ltype: fold(`${type || ""} ${subtypes.join(" ")}`), ltext: fold(text),
      };
      // a printing has a normal and a foil copy, or one of the two: each is a card you can own
      const prints = rows.flatMap(([id, set, number, rarity, pic, vers, note]) => [...(vers || "n")].map((v) => ({
        key: `${id}~${v}`, id, set, number: String(number || ""), rarity: rarity || "", pic: pic || 0, note: note || "", foil: v === "f", look: LOOKS[rarity] || "", version: [LOOKS[rarity], note].filter(Boolean).join(" · "), card: c })));
      c.prints = prints;
      for (const p of prints) { this.keyCard.set(p.key, p); rarities.add(p.rarity); }
      if (type) types.add(type);
      if (song) types.add("Song");
      const best = [...prints].sort((x, y) => this.score(y) - this.score(x))[0];
      c.def = best?.key; c.number = best?.number || ""; c.set = best?.set || ""; c.rarity = best?.rarity || "";
      c.lnum = prints.map((p) => `${p.set}-${p.number} ${p.number}${this.set.get(p.set)?.total ? `/${this.set.get(p.set).total}` : ""} ${fold(p.note)}`).join(" ").toLowerCase();
      return c;
    });
    this.types = [...TYPES.filter((t) => types.has(t)), ...[...types].filter((t) => !TYPES.includes(t)).sort()];
    this.rarities = [...RARITY_ORDER.filter((r) => rarities.has(r)), ...[...rarities].filter((r) => r && !RARITY_ORDER.includes(r)).sort()];
  }
  /** Higher is a better default picture: has a picture, regular art, not foil, the newest set. */
  score(p) {
    return (p.pic ? 32 : 0) + (p.version ? 0 : 16) + (p.foil ? 0 : 8) + (this.set.get(p.set)?.order || 0) / 1000;
  }
  /** TCGplayer's picture server: a small one for grids and binders, the large one for the card page. */
  img(p, big = false) { return p?.pic ? `${this.base}${p.pic}_${big ? "in_1000x1000" : "200w"}.jpg` : null; }
  /** A copy by its key. A key whose finish left the data still finds its card (the other finish's picture and name). */
  printing(key) {
    const k = String(key), p = this.keyCard.get(k);
    if (p || !/^\d+~[nf]$/.test(k)) return p || null;
    const other = this.keyCard.get(k.slice(0, -1) + (k.endsWith("n") ? "f" : "n"));
    return other ? { ...other, key: k, foil: k.endsWith("f") } : null;
  }
  cardOf(key) { return this.printing(key)?.card || null; }
  /** [eur, usd] for one copy: Cardmarket trend, TCGplayer market price per printing. */
  price(key) { return [this.prices[key] ?? null, this.usd[key] ?? null]; }
  printingKeys(c) {
    return [...c.prints].sort((a, b) => (a.version !== "") - (b.version !== "") || (this.set.get(a.set)?.order || 0) - (this.set.get(b.set)?.order || 0) || a.id - b.id || a.foil - b.foil).map((p) => p.key);
  }
}

export const group = (c) => (!c?.colours ? "No ink" : c.colours.length > 1 ? "Two inks" : COLOURS[c.colours]);
/** Ink marks: the picked inks are exactly the card's, so two of them find that pair's dual-ink cards. */
export const colourHit = (c, picked) => !picked.length || (c.colours.length === picked.length && picked.every((k) => c.colours.includes(k)));
/** What the filter menus go by, for a card and for one printing (controls.js). */
export const FITS = {
  card: { type: (c, v) => (v === "Song" ? c.song : c.type === v), format: (c, v) => !!FORMATS[v] && legalIn(c, v, new Date().toISOString().slice(0, 10)).ok },
  print: { set: (p, v) => p.set === v, rarity: (p, v) => p.rarity === v },
};
export const filterMenus = (db) => [
  { k: "set", label: "Set", all: "All sets", opts: db.sets.map((s) => [s.code, s.name]) },
  { k: "type", label: "Type", all: "All types", opts: db.types.map((k) => [k, k]) },
  { k: "rarity", label: "Rarity", all: "All rarities", opts: db.rarities.map((k) => [k, RARITY_NAMES[k] || k]) },
  { k: "format", label: "Format", all: "Any format", opts: Object.entries(FORMATS).map(([k, n]) => [k, `Legal in ${n}`]) },
];
export function cardMatches(c, f, owned, db) {
  if (f.cols?.length && !colourHit(c, f.cols)) return false;
  if (!menusFit(FITS, f, c, c.prints)) return false;
  if (f.owned && !owned.get(c.i)) return false;
  const q = fold(f.q).trim();
  if (q && !fieldHit(f.in, q, { name: [c.lname], type: [c.ltype], text: [c.ltext], other: [c.lnum, fold(c.story)] })) return false;
  return true;
}

const COST = (c) => c?.cost ?? 99;
/** A printed number that sorts well: "4a" -> "0004a". */
const numKey = (p) => { const m = /(\d+)([a-z]?)/i.exec(p?.number || ""); return m ? m[1].padStart(4, "0") + m[2] : "9999"; };
export function sortSlots(slots, mode, db) {
  if (mode === "MANUAL") return slots;
  const info = (s) => { const p = db.printing(s.id), c = p?.card || null; return { s, p, c, g: GROUPS.indexOf(group(c)), so: p ? db.set.get(p.set)?.order || 0 : 0, v: slotValue(db, s.id) }; };
  const together = (a, b) => (a.c?.name || "").localeCompare(b.c?.name || "") || numKey(a.p).localeCompare(numKey(b.p)) || (a.s.id < b.s.id ? -1 : a.s.id > b.s.id ? 1 : 0);
  const cmp = {
    INK: (a, b) => a.g - b.g || COST(a.c) - COST(b.c) || together(a, b),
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
  if (mode !== "INK") return ordered;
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
// {"format":"collector-lorcana","version":1,"binders":[{id,name,trade,sort,slots}],"decks":[{id,name,format,cards}]}
const clip = (s, n) => String(s ?? "").slice(0, n);
const okKey = (k) => typeof k === "string" && k.length > 0 && k.length < 100;
export function encodeLorcana(u) {
  return JSON.stringify({
    format: "collector-lorcana", version: 1,
    binders: u.binders.map((b) => withCover({ id: b.id, name: b.name, trade: b.trade, sort: b.sort, slots: b.slots.map(slotOut) }, b)),
    decks: (u.decks || []).map((d) => ({ id: d.id, name: d.name, format: d.format, cards: d.cards })),
    ...wantsOut(u),
  });
}
const counts = (o) => Object.fromEntries(Object.entries(o && typeof o === "object" ? o : {}).filter(([k, n]) => k.length < 100 && Number(n) > 0).slice(0, 400).map(([k, n]) => [k, Math.min(99, parseInt(n, 10) || 1)]));
export function decodeLorcana(text) {
  const o = JSON.parse(text);
  if (o?.format !== "collector-lorcana" || !Array.isArray(o.binders)) throw new Error("Not Lorcana data from The Collector");
  if (o.version > 1) throw new Error("This data is from a newer version of The Collector");
  return {
    binders: o.binders.map((b, i) => withCover({
      id: Number(b.id) || i + 1, name: clip(b.name, 60) || "Binder", trade: !!b.trade, sort: SORT_MODES[b.sort] ? b.sort : "INK",
      slots: (b.slots || []).filter((s) => okKey(s?.id)).map((s, j) => slotIn({ id: s.id, qty: Math.max(1, Math.min(999, parseInt(s.qty, 10) || 1)), pos: Number.isInteger(s.pos) ? s.pos : j }, s)),
    }, b)),
    decks: (Array.isArray(o.decks) ? o.decks : []).filter((d) => d && typeof d === "object").slice(0, 500).map((d, i) => ({
      id: Number(d.id) || i + 1, name: clip(d.name, 60) || "Deck", format: typeof d.format === "string" ? clip(d.format, 20) : "core", cards: counts(d.cards),
    })),
    ...wantsIn(o),
  };
}
export function checkLorcana(u, db) {
  if (u.binders.length > 500) throw new Error("The backup has too many binders");
  if (u.binders.reduce((a, b) => a + b.slots.length, 0) > 200000) throw new Error("The backup has too many cards");
  const ids = u.binders.flatMap((b) => b.slots.map((s) => s.id));
  return { binders: u.binders.length, cards: u.binders.reduce((a, b) => a + b.slots.reduce((x, s) => x + s.qty, 0), 0), decks: (u.decks || []).length, unknown: ids.filter((i) => !db.cardOf(i)).length };
}

// ---------------------------------------------------------------- import (collection lists)
/** The set a list names: "14", "014", "Hyperia City", "Set 14", "Q1". */
export function findSet(db, text) {
  const t = String(text || "").trim().toLowerCase().replace(/^set\s+/, "").replace(/^0+(?=\d)/, "");
  if (!t) return "";
  const p = t.replace(/[^a-z0-9]+/g, "");
  return db.sets.find((s) => s.code.toLowerCase() === t || fold(s.name).replace(/[^a-z0-9]+/g, "") === p)?.code || "";
}
function index(db) {
  if (db._idx) return db._idx;
  const names = new Map(), nums = new Map(), bases = new Map(), add = (k, p) => { if (!nums.has(k)) nums.set(k, []); nums.get(k).push(p); };
  for (const c of db.cards) {
    names.set(plainName(c.name), c);
    // "Stitch" alone can't name one card when several share it
    bases.set(plainName(c.base), bases.has(plainName(c.base)) ? null : c);
    for (const p of c.prints) { add(`${p.set}|${p.number.toLowerCase()}`, p); const m = /^(\d+)\/([A-Z]+\d*)$/.exec(p.number); if (m) add(`${m[2].toLowerCase()}|${m[1]}`, p); }
  }
  return (db._idx = { names, nums, bases });
}
/** The printings a set (or promo group) and a printed number name. A promo can share its number with a regular card. */
export function findPrints(db, set, number) {
  const n = String(number || "").trim().toLowerCase().replace(/^#/, "").replace(/\/.*$/, "").replace(/^0+(?=\d)/, "");
  return (set && n && index(db).nums.get(`${findSet(db, set) || String(set).trim().toLowerCase()}|${n}`)) || [];
}
/** The card a name names, with or without its subtitle's dash ("Elsa - Spirit of Winter", "Elsa: Spirit of Winter"). */
export function findCard(db, name) {
  const ix = index(db), n = plainName(name);
  return (n && (ix.names.get(n) || ix.bases.get(n))) || null;
}
const isFoil = (v) => /foil|holo/i.test(v) && !/non-?\s?foil/i.test(v);
/** The copy an import row means: its own key when the file has one, else the numbered printing, else the named set and look,
 * else the look from any set (lists give a promo its card's set), else the card's regular one; foil when the row says so, or when the printing comes only as foil. */
function printFor(db, c, set, version, key, number) {
  const p = key && db.printing(key);
  if (p && p.card === c) return p.key;
  const v = String(version || "").toLowerCase(), foil = isFoil(v), look = Object.values(LOOKS).find((l) => v.includes(l.toLowerCase())) || "";
  const code = findSet(db, set), numbered = findPrints(db, set, number).filter((y) => y.card === c);
  let pool = numbered.length ? numbered : c.prints.filter((y) => (!code || y.set === code) && y.look === look);
  if (!pool.length && look) pool = c.prints.filter((y) => y.look === look);
  if (!pool.length) pool = c.prints.filter((y) => !code || y.set === code);
  if (!pool.length) pool = c.prints;
  const best = [...pool].sort((a, b) => (a.look !== look) - (b.look !== look) || (a.note !== "") - (b.note !== "") || (b.foil === foil) - (a.foil === foil) || db.score(b) - db.score(a))[0];
  return best.key;
}
const VERSION_WORDS = /\s*[([]((?:cold |holo)?foil|non-?foil|normal|enchanted|epic|iconic|promo)[)\]]\s*$/i;
/** "3 Dinglehopper", "2x Elsa - Spirit of Winter (Enchanted) [1]", "4 Stitch - Rock Star (Foil)" -> {n, c, version, set, number, label}. */
function parseLine(line, db) {
  const m = /^(\d+)\s*x?\s+(.+)$/i.exec(line) || /^(\d+)x(.+)$/i.exec(line) || [null, "1", line];
  let rest = m[2].trim(), version = "", set = "", number = "";
  for (let i = 0; i < 3; i++) {
    const vm = VERSION_WORDS.exec(rest), tm = !vm && /\s*\[([A-Za-z0-9 .'’!:-]{1,40})\]\s*$/.exec(rest);
    if (vm) { version = `${vm[1]} ${version}`; rest = rest.slice(0, vm.index).trim(); }
    else if (tm && findSet(db, tm[1])) { set = tm[1]; rest = rest.slice(0, tm.index).trim(); }
    else break;
  }
  let c = findCard(db, rest);
  // "14-61", "1-23 Stitch": a set and number instead of, or before, the name
  const nm = !c && /^(Q?\d{1,3}|P\d|C\d|D\d+)[-/ ](\d{1,3}[a-e]?)(?:\s+(.*))?$/i.exec(rest);
  if (nm) { const p = findPrints(db, nm[1], nm[2]).find((y) => !nm[3] || findCard(db, nm[3]) === y.card || !findCard(db, nm[3])); if (p) { c = p.card; set = nm[1]; number = p.number; } }
  return { n: Math.max(1, Math.min(999, parseInt(m[1], 10))), c, version, number, set, label: m[2] };
}
export function importLorcanaCollection(text, db, parseCsv) {
  const out = { add: {}, unmatched: [], lines: 0, cards: 0 };
  const t = String(text || "").trim();
  if (!t) throw new Error("The list is empty");
  const take = (n, c, label, set, version, key, number) => { out.lines++; out.cards += n; if (c) { const k = printFor(db, c, set, version, key, number); out.add[k] = (out.add[k] || 0) + n; } else out.unmatched.push({ label, count: n }); };
  const cardFor = (name, set, number) => findCard(db, name) || findPrints(db, set, number)[0]?.card || null;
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
    // Dreamborn's bulk text separates its columns with tabs
    const csv = first.includes("\t") && !first.includes(",") ? t.split(/\r?\n/).map((l) => l.split("\t").map((x) => `"${x.replace(/^"|"$/g, "").replace(/"/g, '""')}"`).join(",")).join("\n") : t;
    const rows = parseCsv(csv), head = rows[0].map((h) => h.trim().toLowerCase());
    const col = (...ns) => head.findIndex((h) => ns.includes(h));
    const ci = { n: col("quantity", "qty", "count", "amount", "owned"), nor: col("normal", "normal quantity"), foi: col("foil", "foil quantity"), name: col("name", "card name", "card"), sub: col("subtitle", "title", "version name"), rar: col("rarity"), num: col("number", "card number", "collector number", "code"), set: col("set number", "set code", "set", "set name", "edition", "expansion"), ver: col("version", "variant", "finish"), key: col("id", "card key") };
    if (ci.name < 0 && ci.num < 0) throw new Error("The file needs a name or card number column");
    for (const r of rows.slice(1)) {
      const g = (i) => (i >= 0 ? (r[i] || "").trim() : "");
      const name = [g(ci.name), g(ci.sub)].filter(Boolean).join(" - "), number = g(ci.num);
      if (!name && !number) continue;
      // Dreamborn's older export counts normal and foil copies in two columns
      if (ci.n < 0 && (ci.nor >= 0 || ci.foi >= 0)) {
        for (const [i, v] of [[ci.nor, ""], [ci.foi, "foil"]]) { const q = parseInt(g(i), 10) || 0; if (q > 0) take(Math.min(999, q), cardFor(name, g(ci.set), number), name || number, g(ci.set), v, "", number); }
        continue;
      }
      const n = parseInt(r[ci.n], 10);
      if (ci.n >= 0 && n === 0) continue; // a checklist's rows of cards not owned
      take(Math.max(1, Math.min(999, n || 1)), cardFor(name, g(ci.set), number), name || number, g(ci.set), `${g(ci.ver)} ${Object.values(LOOKS).includes(g(ci.rar)) ? g(ci.rar) : ""}`, g(ci.key), number);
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

// ---------------------------------------------------------------- legality

/** A card's place in a format on a day ("YYYY-MM-DD"): {ok, why}. Dates and bans are set in tools/build_lorcana.py. */
export function legalIn(c, format, day) {
  const f = c[format], F = FORMATS[format];
  if (!f) return { ok: false, why: `not legal in ${F}` };
  const [from, until, ban] = f;
  if (ban && ban <= day) return { ok: false, why: `banned in ${F}` };
  if (from && from > day) return { ok: false, why: `legal in ${F} from ${from}` };
  if (until && until < day) return { ok: false, why: `out of ${F} since ${until}` };
  return { ok: true, why: until || ban ? `legal in ${F} until ${ban || until}` : `legal in ${F}` };
}
export function legalLine(c, day = new Date().toISOString().slice(0, 10)) {
  const s = [legalIn(c, "core", day).why, legalIn(c, "infinity", day).why].join(", ");
  return s[0].toUpperCase() + s.slice(1);
}

// ---------------------------------------------------------------- decks
// At least 60 cards; cards of one or two inks, where a dual-ink card brings both of its inks; at most 4 copies of a full
// name (any printing), unless the card itself says otherwise. No sideboard. A format decides which cards are allowed.
export const DECK_MIN = 60, COPIES = 4, MAX_INKS = 2;
export const FORMATS = { core: "Core", infinity: "Infinity" };
export const formatOf = (d) => (FORMATS[d?.format] ? d.format : "core");
/** How many copies a deck may hold: 4, or what the card says (Infinity: any number). */
export const copyLimit = (c) => (c.copies === 0 ? Infinity : c.copies || COPIES);
/** The inks of a deck, in the sets' order, from every card in it. */
export function deckInks(d, db) {
  const s = new Set();
  for (const k of Object.keys(d?.cards || {})) for (const i of db.cardOf(k)?.colours || "") s.add(i);
  return COLOUR_ORDER.filter((i) => s.has(i));
}
/** Can this card join a deck of these inks without a third ink? */
export const fitsInks = (c, inks) => new Set([...inks, ...c.colours]).size <= MAX_INKS;
function perCard(d, db) {
  const per = new Map();
  for (const [k, n] of Object.entries(d?.cards || {})) { const c = db.cardOf(k); if (c) per.set(c, (per.get(c) || 0) + n); }
  return per;
}
export const copiesIn = (d, c, db) => perCard(d, db).get(c) || 0;
/** Songs are Actions, counted on their own. */
export const kindOf = (c) => (c.song ? "Song" : c.type);
export function deckCounts(d, db) {
  const by = { Character: 0, Action: 0, Song: 0, Item: 0, Location: 0, Other: 0 };
  let total = 0, inkable = 0;
  for (const [c, n] of perCard(d, db)) { total += n; if (c.inkwell) inkable += n; by[by[kindOf(c)] != null ? kindOf(c) : "Other"] += n; }
  return { total, inkable, ...by };
}
export function deckIssues(d, db, day = new Date().toISOString().slice(0, 10)) {
  const out = [], per = perCard(d, db), { total } = deckCounts(d, db), inks = deckInks(d, db), f = formatOf(d);
  if (total < DECK_MIN) out.push(`The deck has ${total} card${total === 1 ? "" : "s"}; it needs at least ${DECK_MIN}`);
  if (inks.length > MAX_INKS) out.push(`${inks.length} inks (${inks.map((i) => COLOURS[i]).join(", ")}); a deck has one or two`);
  for (const [c, n] of per) {
    if (n > copyLimit(c)) out.push(`${c.name}: ${n} copies, at most ${copyLimit(c)}`);
    const l = legalIn(c, f, day);
    if (!l.ok) out.push(`${c.name}: ${l.why}`);
  }
  return out;
}
export function deckNeeds(d, db, own) {
  const by = new Map();
  for (const [k, n] of Object.entries(d?.cards || {})) {
    const c = db.cardOf(k); if (!c) continue;
    const y = by.get(c.i) || { c, key: k, n: 0 }; y.n += n; by.set(c.i, y);
  }
  return [...by.values()].map((y) => { const o = own.get(y.c.i) || 0; return { ...y, owned: o, missing: Math.max(0, y.n - o) }; });
}
/** The card a deck shows itself by: its dearest character by cost, else its dearest card. */
export function deckFace(d, db) {
  const cs = Object.keys(d?.cards || {}).map((k) => [k, db.cardOf(k)]).filter(([, c]) => c);
  return cs.sort((a, b) => (b[1].type === "Character") - (a[1].type === "Character") || (b[1].cost ?? 0) - (a[1].cost ?? 0) || a[1].name.localeCompare(b[1].name))[0]?.[0] || null;
}
/** "4 Stitch - Rock Star" lines, which Dreamborn and other deck builders read. */
export const deckText = (d, db) => [...perCard(d, db)].sort((a, b) => COST(a[0]) - COST(b[0]) || a[0].name.localeCompare(b[0].name)).map(([c, n]) => `${n} ${c.name}`).join("\n");
/** Reads "4 Stitch - Rock Star" lines, with or without headings, and The Collector's own downloads. */
export function importLorcanaDeck(text, db, parseCsv = null) {
  const out = { name: null, format: null, cards: {}, unmatched: [] };
  const t = String(text || "").trim();
  if (!t) throw new Error("The list is empty");
  const csv = parseCsv || (() => { throw new Error("No CSV reader"); });
  const take = (body) => {
    if (!body.trim()) return;
    const r = importLorcanaCollection(body, db, csv);
    out.unmatched.push(...r.unmatched);
    for (const [k, n] of Object.entries(r.add)) out.cards[k] = Math.min(99, (out.cards[k] || 0) + n);
  };
  const ours = ourList(t);
  if (ours) {
    out.name = ours.meta.name ? ours.meta.name.slice(0, 60) : null;
    out.format = Object.keys(FORMATS).find((f) => FORMATS[f].toLowerCase() === String(ours.meta.format || "").toLowerCase()) || null;
    for (const [, body] of ourGroups(ours.rows)) take(body);
    return out;
  }
  if (t[0] === "{" || t[0] === "[" || /^(quantity|qty|count|number|name|set number)[,;\t]/i.test(t)) { take(t); return out; }
  const lines = [];
  for (const raw of t.split(/\r?\n/)) {
    const l = raw.trim().replace(/^\/\/\s*/, "").replace(/^#+\s*/, "");
    if (/^(name|deck name|deck)\s*:/i.test(l)) { out.name = l.split(":").slice(1).join(":").trim().slice(0, 60) || null; continue; }
    if (/^format\s*:/i.test(l)) { out.format = /infinity/i.test(l) ? "infinity" : "core"; continue; }
    if (l) lines.push(l);
  }
  take(lines.join("\n"));
  return out;
}

// ---------------------------------------------------------------- ink marks and symbols

/** One ink drop, in the card's ink; a dual-ink card's drop is split in two. Drawn here, not the publisher's symbol. */
export function inkMark(inks) {
  const [a, b] = [...(inks || "")].filter((k) => COLOURS[k]), d = "M11 2.2C14.8 6.9 18 10.4 18 14a7 7 0 0 1-14 0C4 10.4 7.2 6.9 11 2.2z";
  return `<svg class="ldrop" viewBox="0 0 22 22" aria-hidden="true" focusable="false">${b ? `<path class="li${a}" d="M11 2.2V21a7 7 0 0 1-7-7C4 10.4 7.2 6.9 11 2.2z"/><path class="li${b}" d="M11 2.2C14.8 6.9 18 10.4 18 14a7 7 0 0 1-7 7z"/>` : `<path class="li${a || "N"}" d="${d}"/>`}<path class="ledge" d="${d}"/></svg>`;
}
/** The cards' symbols, where a text has them as rare Unicode signs many phones can't show: each becomes a small drawing with a name. */
const SYMBOLS = {
  "⟳": ["exert", '<path d="M16.5 7.5A7 7 0 1 0 18 11.6" fill="none" stroke="currentColor" stroke-width="2"/><path d="M18.6 3.6v5.2h-5.2z" fill="currentColor"/>'],
  "⬡": ["ink", '<path d="M11 1.8l8 4.6v9.2l-8 4.6-8-4.6V6.4z" fill="none" stroke="currentColor" stroke-width="2"/>'],
  "◊": ["lore", '<path d="M11 1.5L17.5 11 11 20.5 4.5 11z" fill="currentColor"/>'],
  "¤": ["strength", '<path d="M11 1.5l2.6 5.6 6.1-1.3-3.2 5.2 3.2 5.2-6.1-1.3L11 20.5l-2.6-5.6-6.1 1.3L5.5 11 2.3 5.8l6.1 1.3z" fill="currentColor"/>'],
  "⛉": ["willpower", '<path d="M3.5 3h15v8.5c0 4.2-3.4 7-7.5 8.7-4.1-1.7-7.5-4.5-7.5-8.7z" fill="currentColor"/>'],
  "◉": ["inkwell", '<circle cx="11" cy="11" r="8.4" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="11" cy="11" r="4" fill="currentColor"/>'],
};
/** Rules text for the page: escaped by the caller's esc first, then the symbols drawn. */
export const symbols = (html) => String(html || "").replace(/[⟳⬡◊¤⛉◉]/g, (k) => `<svg class="lsym" viewBox="0 0 22 22" role="img" aria-label="${SYMBOLS[k][0]}" focusable="false">${SYMBOLS[k][1]}</svg>`);
