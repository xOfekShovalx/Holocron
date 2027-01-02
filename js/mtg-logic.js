import { wantsIn, wantsOut } from "./wants.js";
import { withCover } from "./covers.js";
import { slotOut, slotIn, fitGraded } from "./graded.js";
import { fieldHit } from "./search.js";
import { menusFit } from "./controls.js";
import { slotValue } from "./price-sort.js";
import { mtgLook } from "./bling.js";
import { ourList, ourGroups, plural, tcgTag } from "./logic.js";
// Holocron, Magic: The Gathering side: card data, owned cards, binder sorting and layout.
// No DOM here, so it runs under node for tests.

/** Scryfall picture: "normal" (488 px, the usual one) or "small" (146 px, about a tenth of the size, for slow connections).
 * Nothing while the card's set is still loading: an error here used to stop a new deck from being saved. */
export const IMG = (id, back = false, size = "normal") => !id ? "" : `https://cards.scryfall.io/${size === "small" ? "small" : "normal"}/${back ? "back" : "front"}/${id[0]}/${id[1]}/${id}.jpg`;

export const FORMAT_NAMES = {
  commander: "Commander", standard: "Standard", pioneer: "Pioneer", modern: "Modern", legacy: "Legacy", vintage: "Vintage",
  pauper: "Pauper", brawl: "Brawl", standardbrawl: "Standard Brawl", oathbreaker: "Oathbreaker", paupercommander: "Pauper Commander",
  duel: "Duel Commander", predh: "PreDH", premodern: "Premodern", oldschool: "Old School", penny: "Penny Dreadful", historic: "Historic", timeless: "Timeless",
};
const LEGAL = { l: "Legal", n: "Not legal", b: "Banned", r: "Restricted" };
export const FINISH_NAMES = { n: "Normal", f: "Foil", e: "Etched" };
export const TYPES = ["Creature", "Instant", "Sorcery", "Artifact", "Enchantment", "Planeswalker", "Land", "Battle", "Legendary"];
export const RARITY = { c: "Common", u: "Uncommon", r: "Rare", m: "Mythic", s: "Special", b: "Bonus" };

export const COLOR_NAMES = { W: "White", U: "Blue", B: "Black", R: "Red", G: "Green" };
const PAIRS = { WU: "Azorius", UB: "Dimir", BR: "Rakdos", RG: "Gruul", WG: "Selesnya", WB: "Orzhov", UR: "Izzet", BG: "Golgari", WR: "Boros", UG: "Simic" };
/** Binder colour groups, in page order. */
export const GROUPS = ["W", "U", "B", "R", "G", ...Object.keys(PAIRS), "M", "C", "L"];
export function groupLabel(g) {
  if (COLOR_NAMES[g]) return COLOR_NAMES[g];
  if (PAIRS[g]) return `${COLOR_NAMES[g[0]]}-${COLOR_NAMES[g[1]]} (${PAIRS[g]})`;
  return { M: "Multicolour (3+)", C: "Colourless", L: "Lands" }[g];
}

export const SORT_MODES = { COLOR: "Colour", SET: "Set and number", NAME: "Name", COST: "Cost, low first", VALUE: "Price, high first", MANUAL: "My own order" };

/** Slot ids: "set:number" for a normal card, "set:number:f" for foil, "set:number:e" for etched. */
export function slotId(key, finish = "n") { return finish === "n" ? key : `${key}:${finish}`; }
export function parseSlot(id) {
  const parts = String(id).split(":");
  const finish = parts.length > 2 && FINISH_NAMES[parts.at(-1)] ? parts.pop() : "n";
  return { key: parts.join(":"), set: parts[0], num: parts.slice(1).join(":"), finish };
}

const numKey = (n) => { const m = /^(\d*)(.*)$/.exec(n); return [m[1] === "" ? 1e9 : Number(m[1]), m[2]]; };

export class MtgDb {
  constructor(cardsJson, setsJson) {
    this.formats = cardsJson.formats;
    setFormats(this.formats);
    this.cards = cardsJson.cards.map((a, i) => {
      const [name, cost, mv, type, text, colors, ci, legal, gc, keys, img, def, rar = ""] = a;
      const front = type.split(" // ")[0];
      return { i, name, cost, mv, type, text, colors, ci, legal, gc: !!gc, keys, img, def, rar, lname: name.toLowerCase(), ltype: type.toLowerCase(), ltext: text.toLowerCase(), land: /\bLand\b/.test(front) };
    });
    // real cards first; joke and playtest cards (legal nowhere) at the end; leading quotes and blanks don't count
    const sortName = (c) => c.name.replace(/^[^A-Za-z0-9]+/, "");
    this.byName = this.cards.map((c) => [/^n+$/.test(c.legal) ? 1 : 0, sortName(c), c]).sort((a, b) => a[0] - b[0] || a[1].localeCompare(b[1])).map((x) => x[2]);
    // newest set first, as Scryfall lists them
    this.sets = setsJson.map(([code, name, date, type, count]) => ({ code, name, date, type, count }));
    this.set = new Map(this.sets.map((s, i) => [s.code, { ...s, order: this.sets.length - i }]));
    this.keyCard = new Map();
    for (const c of this.cards) for (const k of c.keys) this.keyCard.set(k, c);
    this.rows = new Map(); // set code -> printing rows, once loaded
    this.loading = new Map();
  }

  cardOf(key) { return this.keyCard.get(parseSlot(key).key) || null; }
  legality(c, format) { return LEGAL[c.legal[this.formats.indexOf(format)]] || "Not legal"; }
  legalIn(c, format) { const x = c.legal[this.formats.indexOf(format)]; return x === "l" || x === "r"; }

  /** Loads a set's printings (prices, images, finishes). fetcher(path) -> parsed JSON. */
  load(code, fetcher) {
    if (this.rows.has(code)) return Promise.resolve(this.rows.get(code));
    if (!this.set.has(code)) return Promise.resolve(null);
    if (!this.loading.has(code)) {
      this.loading.set(code, fetcher(`mtg/sets/${code}.json`).then((rows) => {
        const m = new Map(rows.map((r) => [r[0], r]));
        this.rows.set(code, m); this.loading.delete(code); return m;
      }).catch((e) => { this.loading.delete(code); throw e; }));
    }
    return this.loading.get(code);
  }
  missingSets(keys) { return [...new Set(keys.map((k) => parseSlot(k).set))].filter((s) => !this.rows.has(s) && this.set.has(s)); }

  /** Full printing info, or null while its set isn't loaded yet. */
  printing(key) {
    const { set, num } = parseSlot(key);
    const r = this.rows.get(set)?.get(num);
    if (!r) return null;
    const [, ci, rarity, finishes, usd, usdFoil, usdEtched, eur, eurFoil, img, back, version, artist] = r;
    return { key: `${set}:${num}`, set, num, card: this.cards[ci], rarity, finishes, usd, usdFoil, usdEtched, eur, eurFoil, img, back, version, artist, setName: this.set.get(set)?.name || set };
  }
  /** [eur, usd] for one copy of a slot's printing and finish. */
  price(id) {
    const { key, finish } = parseSlot(id);
    const p = this.printing(key);
    if (!p) return [null, null];
    if (finish === "f") return [p.eurFoil, p.usdFoil];
    if (finish === "e") return [null, p.usdEtched];
    return [p.eur, p.usd];
  }
  /** The daily build's list of every version's price: { set: { number: [finishes, eur, usd, eur foil, usd foil, usd etched] } }. */
  setVerPrices(json) { this.verPrices = json?.v && typeof json.v === "object" ? json.v : {}; }
  /** Every printing and finish of every card, by card name, with its price from the list above: [{ c, k: slot id, p: [eur, usd] }]. */
  allVersions() {
    const out = [];
    for (const c of this.byName) for (const key of c.keys) {
      const [fins = "n", eur = null, usd = null, eurFoil = null, usdFoil = null, usdEtched = null] = this.verRow(key);
      for (const x of fins) out.push({ c, k: slotId(key, x), p: x === "f" ? [eurFoil, usdFoil] : x === "e" ? [null, usdEtched] : [eur, usd] });
    }
    return out;
  }
  /** A printing's row in that list, [] when it has none. The seventh value says what its art and foil look like (see lookOf). */
  verRow(key) {
    const own = Object.hasOwn, at = key.indexOf(":"), set = key.slice(0, at), num = key.slice(at + 1), rows = this.verPrices && own(this.verPrices, set) ? this.verPrices[set] : null;
    return rows && own(rows, num) ? rows[num] : [];
  }
  /** How a printing looks, as its set file says ("Borderless Showcase", "" for a regular one); by the price list until that file is loaded. */
  lookOf(id) { const { key } = parseSlot(id), p = this.printing(key); return (p ? p.version : mtgLook(this.verRow(key)[6])) || ""; }
  /** One card's printings and finishes, for Bling up: [{ key: slot id, set, finish, version, price }]. */
  versionsOf(c) {
    return c.keys.flatMap((key) => {
      const [fins = "n", eur = null, usd = null, eurFoil = null, usdFoil = null, usdEtched = null] = this.verRow(key), version = this.lookOf(key), set = key.slice(0, key.indexOf(":"));
      return [...fins].map((x) => ({ key: slotId(key, x), set, finish: x, version, price: x === "f" ? eurFoil ?? usdFoil : x === "e" ? usdEtched : eur ?? usd }));
    });
  }
  /** Printings of a card, newest set first. */
  printingKeys(c) {
    return [...c.keys].sort((a, b) => {
      const pa = parseSlot(a), pb = parseSlot(b);
      return (this.set.get(pb.set)?.order || 0) - (this.set.get(pa.set)?.order || 0) || cmpNum(pa.num, pb.num);
    });
  }
}

function cmpNum(a, b) { const [x, xs] = numKey(a), [y, ys] = numKey(b); return x - y || xs.localeCompare(ys); }

export function colorGroup(c) {
  if (!c) return "C";
  if (c.land) return "L";
  if (!c.colors) return "C";
  if (c.colors.length === 1) return c.colors;
  if (c.colors.length === 2) return c.colors;
  return "M";
}

const FIN_RANK = { e: 0, f: 1, n: 2 };
/** Sorts slots; cards with the same name stay together (foil and etched before normal, then newest set). */
export function sortSlots(slots, mode, db) {
  if (mode === "MANUAL") return slots;
  const info = (s) => {
    const p = parseSlot(s.id), c = db.cardOf(p.key);
    return { s, p, c, g: GROUPS.indexOf(colorGroup(c)), so: db.set.get(p.set)?.order || 0, v: slotValue(db, s.id) };
  };
  const together = (a, b) => (a.c?.name || "").localeCompare(b.c?.name || "") || FIN_RANK[a.p.finish] - FIN_RANK[b.p.finish] || b.so - a.so || cmpNum(a.p.num, b.p.num);
  const cmp = {
    COLOR: (a, b) => a.g - b.g || (a.c?.mv ?? 99) - (b.c?.mv ?? 99) || together(a, b),
    SET: (a, b) => a.so - b.so || cmpNum(a.p.num, b.p.num) || FIN_RANK[a.p.finish] - FIN_RANK[b.p.finish],
    NAME: together,
    COST: (a, b) => !!a.c?.land - !!b.c?.land || (a.c?.mv ?? 99) - (b.c?.mv ?? 99) || together(a, b), // lands after the spells
    VALUE: (a, b) => b.v - a.v || together(a, b),
  }[mode] || ((a, b) => a.s.pos - b.s.pos);
  return slots.map(info).sort(cmp).map((x, i) => ({ ...x.s, pos: i }));
}

/** Pocket layout: with colour sorting every group starts on a new 9-pocket page (null = empty pocket). */
export function layoutSlots(slots, mode, db) {
  const ordered = [...slots].sort((a, b) => a.pos - b.pos);
  if (mode !== "COLOR") return ordered;
  const out = [];
  let last = null;
  for (const s of ordered) {
    const g = colorGroup(db.cardOf(s.id));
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
/** Copies owned of a card in any printing and finish. */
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

/** Colour filter: the picked colours are exactly the card's colours (W alone = mono-white; C = colourless). */
export function colorsExactly(c, picked) {
  const cs = c.colors || "";
  if (picked.includes("C")) return picked.length === 1 && cs === "";
  const want = picked.filter((k) => k !== "M");
  if (picked.includes("M") && !want.length) return cs.length >= 2; // older "Multi" choice
  return cs.length === want.length && want.every((k) => cs.includes(k));
}
/** A card's printings with their set, number and rarity (one letter; the rarity needs the letters in cards.json). */
export const printsOf = (c) => c.keys.map((key, i) => { const at = key.indexOf(":"); return { key, set: key.slice(0, at), num: key.slice(at + 1), rarity: c.rar[i] || "" }; });
/** One printing in the same shape, for a binder's slot. */
export function printOf(c, id) { const { key, set, num } = parseSlot(id); return { key, set, num, rarity: c?.rar[c.keys.indexOf(key)] || "" }; }
/** What the filter menus go by, for a card and for one printing (controls.js). */
export const FITS = {
  card: { type: (c, v) => c.ltype.includes(v.toLowerCase()), format: (c, v) => (v === "commander-cmd" ? isCommander(c) && legalAt(c, "commander") : legalAt(c, v)) },
  print: { set: (p, v) => p.set === v, rarity: (p, v) => p.rarity === v },
};
/** Sets by year, newest first. The rarity menu waits for card data that has the letters. */
export function filterMenus(db) {
  const years = [];
  for (const s of db.sets) { const y = (s.date || "").slice(0, 4) || "No date", last = years.at(-1); if (last?.label === y) last.opts.push([s.code, s.name]); else years.push({ label: y, opts: [[s.code, s.name]] }); }
  return [
    { k: "set", label: "Set", all: "All sets", groups: years },
    { k: "type", label: "Type", all: "All types", opts: TYPES.map((t) => [t, t]) },
    ...(db.cards.some((c) => c.rar) ? [{ k: "rarity", label: "Rarity", all: "All rarities", opts: ["c", "u", "r", "m", "s", "b"].map((k) => [k, RARITY[k]]) }] : []),
    { k: "format", label: "Format", all: "Any format", opts: [["commander-cmd", "Can be a commander"], ...db.formats.map((k) => [k, `Legal in ${FORMAT_NAMES[k] || k}`])] },
  ];
}
/** Card browser filters. f: {q, in (the field searched: "", name, text or type), colors:Set, type, format, owned}; colors: W U B R G, C (colourless), M (multicolour). */
export function cardMatches(c, f, owned) {
  if (!menusFit(FITS, f, c, () => printsOf(c))) return false;
  if (f.colors?.size && !colorsExactly(c, [...f.colors])) return false;
  if (f.owned && !owned.get(c.i)) return false;
  if (f.q) {
    const q = f.q.trim().toLowerCase();
    if (q && !(fieldHit(f.in, q, { name: [c.lname], type: [c.ltype], text: [c.ltext] }) || (!f.in && c.keys.some((k) => k.replace(":", " ") === q)))) return false;
  }
  return true;
}
const FORMAT_INDEX = new Map();
export function setFormats(formats) { FORMAT_INDEX.clear(); formats.forEach((f, i) => FORMAT_INDEX.set(f, i)); }
function legalAt(c, format) { const x = c.legal[FORMAT_INDEX.get(format)]; return x === "l" || x === "r"; }
/** Can lead a Commander deck: legendary creature, a planeswalker or background that says so, or "can be your commander". */
export function isCommander(c) {
  const t = c.type.split(" // ")[0];
  return (/\bLegendary\b/.test(t) && /\bCreature\b/.test(t)) || /can be your commander/i.test(c.text) || (/\bLegendary\b/.test(t) && /\bBackground\b/.test(t));
}

// ---------------------------------------------------------------- saved data
// {"format":"holocron-mtg","version":1,"binders":[{id,name,trade,sort,slots:[{id,qty,pos}]}],"decks":[]}

const clip = (s, n) => String(s ?? "").slice(0, n);
export function encodeMtg(u) {
  return JSON.stringify({
    format: "holocron-mtg", version: 1,
    binders: u.binders.map((b) => withCover({ id: b.id, name: b.name, trade: b.trade, sort: b.sort, slots: b.slots.map(slotOut) }, b)),
    decks: (u.decks || []).map((d) => ({ id: d.id, name: d.name, format: mtgFormat(d), commanders: isSixty(d) ? [] : d.commanders, cards: d.cards, ...(isSixty(d) ? { side: d.side || {} } : {}) })),
    ...wantsOut(u),
  });
}
export function decodeMtg(text) {
  const o = JSON.parse(text);
  if (o?.format !== "holocron-mtg" || !Array.isArray(o.binders)) throw new Error("Not Magic data from The Collector");
  if (o.version > 1) throw new Error("This data is from a newer version of The Collector");
  return {
    binders: o.binders.map((b, i) => withCover({
      id: Number(b.id) || i + 1, name: clip(b.name, 60) || "Binder", trade: !!b.trade, sort: SORT_MODES[b.sort] || b.sort === "MANUAL" ? b.sort : "COLOR",
      slots: (b.slots || []).filter((s) => typeof s?.id === "string" && s.id.length < 40).map((s, j) => slotIn({ id: s.id, qty: Math.max(1, Math.min(999, parseInt(s.qty, 10) || 1)), pos: Number.isInteger(s.pos) ? s.pos : j }, s)),
    }, b)),
    decks: cleanDecks(o.decks),
    ...wantsIn(o),
  };
}
export function checkMtg(u, db) {
  if (u.binders.length > 500) throw new Error("The backup has too many binders");
  if (u.binders.reduce((a, b) => a + b.slots.length, 0) > 200000) throw new Error("The backup has too many cards");
  const ids = u.binders.flatMap((b) => b.slots.map((s) => s.id));
  return { binders: u.binders.length, cards: u.binders.reduce((a, b) => a + b.slots.reduce((x, s) => x + s.qty, 0), 0), decks: u.decks.length, unknown: ids.filter((i) => !db.cardOf(i)).length };
}

// ---------------------------------------------------------------- collection import
// CSV (ManaBox, Deckbox, Moxfield, HoloScan and similar: name / set / collector number / quantity / foil columns),
// JSON (a list of {name, set, collector_number, quantity, foil}, or {cards:[…]}), or a text list in the
// usual "1 Sol Ring", "1 Sol Ring (C21) 263", "1 Sol Ring (C21) 263 *F*" styles. Names alone use the card's default printing.

function nameIndex(db) {
  if (db._names) return db._names;
  const m = new Map();
  for (const c of db.cards) {
    if (!m.has(c.lname)) m.set(c.lname, c);
    const front = c.lname.split(" // ")[0];
    if (!m.has(front)) m.set(front, c);
  }
  return (db._names = m);
}
const finishOf = (v) => { v = String(v ?? "").trim().toLowerCase(); return /etched/.test(v) ? "e" : /^(true|yes|1|foil|f)$/.test(v) || v === "foil" ? "f" : "n"; };

function mtgFind(db, { name, set, num }) {
  set = String(set || "").trim().toLowerCase(); num = String(num || "").trim();
  if (set === "list") set = "plst"; // TCGplayer's code for The List
  const want = name ? String(name).trim().toLowerCase() : "";
  if (set && num) {
    for (const n of [num, num.replace(/^0+(?=\d)/, "")]) {
      const k = `${set}:${n}`, c = db.keyCard.get(k);
      // trust the set and number only when they point at the named card (lists often carry a wrong number)
      if (c && (!want || c.lname === want || c.lname.split(" // ")[0] === want)) return k;
    }
  }
  const c = want ? nameIndex(db).get(want) : null;
  if (!c) return null;
  if (set) { const k = c.keys.find((x) => x.startsWith(set + ":")); if (k) return k; }
  return c.def || c.keys[0];
}

function mtgCollect(items, db) {
  const add = {}, unmatched = [];
  let lines = 0, cards = 0;
  for (const it of items) {
    if (!(it.count > 0)) continue;
    lines++; cards += it.count;
    const key = mtgFind(db, it);
    if (!key) { unmatched.push({ label: it.label, count: it.count }); continue; }
    const id = slotId(key, it.finish || "n");
    add[id] = (add[id] || 0) + it.count;
  }
  return { add, lines, cards, unmatched };
}

export function importMtgCollection(text, db, parseCsv, allowEmpty = false) {
  text = text.replace(/^\uFEFF/, "").trim();
  if (!text && allowEmpty) return { add: {}, lines: 0, cards: 0, unmatched: [] };
  if (!text) throw new Error("The file is empty");
  const n = (v, d = 1) => Math.max(0, Math.min(999, parseInt(v ?? d, 10) || 0));
  if (/^[[{]/.test(text)) {
    let o;
    try { o = JSON.parse(text); } catch { throw new Error("That isn't valid JSON"); }
    const list = Array.isArray(o) ? o : Array.isArray(o.cards) ? o.cards : Array.isArray(o.data) ? o.data : null;
    if (!list) throw new Error("This JSON has no cards in a format The Collector knows");
    const items = list.filter((x) => x && typeof x === "object").map((x) => {
      const num = x.collector_number ?? x.collectorNumber ?? x.number ?? x.cn;
      return { name: x.name ?? x.card?.name, set: x.set ?? x.set_code ?? x.setCode ?? x.card?.set, num: num ?? x.card?.collector_number, count: n(x.quantity ?? x.count ?? x.qty),
        finish: x.finish ? finishOf(x.finish) : finishOf(x.foil ?? x.isFoil), label: `${x.name ?? ""} ${x.set ?? ""} ${num ?? ""}`.trim() || "?" };
    });
    if (!items.length && !allowEmpty) throw new Error("No cards found in this JSON");
    return mtgCollect(items, db);
  }
  const first = text.split(/\r?\n/, 1)[0].toLowerCase();
  if (first.includes(",") && /\b(name|card name|set|set code|edition)\b/.test(first) && /quantity|count|qty|amount|collector|number|name/.test(first) && !/^\d+\s/.test(first)) {
    const rows = parseCsv(text);
    const head = rows[0].map((h) => h.trim().toLowerCase());
    const col = (...names) => head.findIndex((h) => names.includes(h));
    const iName = col("name", "card name", "card"), iSet = col("set code", "set", "edition code", "setcode", "edition");
    const iNum = col("collector number", "collector_number", "card number", "cardnumber", "number", "cn"), iQty = col("quantity", "count", "qty", "amount");
    const iFoil = col("foil", "isfoil", "finish", "printing");
    if (iName < 0 && (iSet < 0 || iNum < 0)) throw new Error("This CSV has no Name column, or Set and Collector number columns");
    const items = rows.slice(1).map((r) => {
      const g = (i) => (i >= 0 ? (r[i] || "").trim() : "");
      return { name: g(iName), set: g(iSet), num: g(iNum), count: iQty < 0 ? 1 : n(g(iQty), 0), finish: finishOf(g(iFoil)), label: [g(iName), g(iSet), g(iNum)].filter(Boolean).join(" ") };
    }).filter((x) => x.name || (x.set && x.num));
    return mtgCollect(items, db);
  }
  const items = [];
  for (let line of text.split(/\r?\n/)) {
    line = line.trim();
    if (!line || /^(\/\/|#)/.test(line) || /^(commander|companion|deck|main ?deck|sideboard|maybeboard|about|name .*)s?:?$/i.test(line)) continue;
    line = line.replace(/\s+~?[€$][\d.,]+$/, "");
    let count = 1, m;
    if ((m = /^(\d+)\s*x?\s+(.+)$/i.exec(line))) { count = Math.min(999, Number(m[1])); line = m[2]; }
    let finish = "n";
    if ((m = /\s+\*(F|E|FOIL|ETCHED)\*\s*$/i.exec(line))) { finish = /^e/i.test(m[1]) ? "e" : "f"; line = line.slice(0, m.index); }
    let set = "", num = "";
    if ((m = /\s+[([]([A-Za-z0-9]{2,6})[)\]](?:\s+([^\s]+))?\s*$/.exec(line))) { set = m[1]; num = m[2] || ""; line = line.slice(0, m.index); }
    items.push({ name: line, set, num, count, finish, label: line + (set ? ` (${set.toUpperCase()})${num ? " " + num : ""}` : "") });
  }
  if (!items.length && !allowEmpty) throw new Error("No cards found in this list");
  return mtgCollect(items, db);
}

// ---------------------------------------------------------------- Commander decks
// deck: {id, name, format: "commander", commanders: [printing key], cards: {printing key: count}}

const NUM_WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
/** Copies of a card allowed in a Commander deck. */
export function copiesAllowed(c) {
  if (/\bBasic\b/.test(c.type.split(" // ")[0]) && /\bLand\b/.test(c.type)) return Infinity;
  if (/a deck can have any number of cards named/i.test(c.text)) return Infinity;
  const m = /a deck can have up to (\w+) cards named/i.exec(c.text);
  if (m) return NUM_WORDS[m[1].toLowerCase()] || Number(m[1]) || 1;
  return 1;
}

const line = (c, re) => c.text.split("\n").some((l) => re.test(l.trim()));
const front = (c) => c.type.split(" // ")[0];
/** Whether two cards can lead a deck together (Partner, Partner with, Friends forever, Background, Doctor's companion). */
export function canPair(a, b) {
  if (!a || !b || a.i === b.i) return false;
  const plain = (c) => line(c, /^Partner(\s*\(|$)/);
  const withName = (c) => { const m = /^Partner with ([^(\n]+?)\s*(\(|$)/m.exec(c.text); return m ? m[1].trim().toLowerCase() : null; };
  if (plain(a) && plain(b)) return true;
  if (withName(a) === b.lname && withName(b) === a.lname) return true;
  if (line(a, /^Friends forever/) && line(b, /^Friends forever/)) return true;
  const bg = (x, y) => /Choose a Background/.test(x.text) && /\bBackground\b/.test(front(y));
  if (bg(a, b) || bg(b, a)) return true;
  const doc = (x, y) => /Doctor's companion/.test(x.text) && /Time Lord Doctor/.test(front(y));
  return doc(a, b) || doc(b, a);
}
/** Can take a second commander at all (shows "Add partner"). */
export function wantsPartner(c) {
  return line(c, /^Partner/) || line(c, /^Friends forever/) || /Choose a Background/.test(c.text) || /Doctor's companion/.test(c.text) || /\bTime Lord Doctor\b/.test(front(c)) || /\bBackground\b/.test(front(c));
}

// ---------------------------------------------------------------- 60-card formats
// wpn.wizards.com/formats (read December 2026): at least 60 cards, a sideboard of up to 15, no more than four of any
// card other than basic lands (deck and sideboard together). Which cards are legal comes from each card's legality.
export const MTG_FORMATS = {
  commander: { name: "Commander" },
  standard: { name: "Standard", sixty: true },
  pioneer: { name: "Pioneer", sixty: true },
  modern: { name: "Modern", sixty: true },
  pauper: { name: "Pauper", sixty: true },
  legacy: { name: "Legacy", sixty: true },
};
export const mtgFormat = (d) => (MTG_FORMATS[d?.format] ? d.format : "commander");
export const isSixty = (d) => !!MTG_FORMATS[mtgFormat(d)].sixty;
/** Copies of a card allowed in a 60-card deck (main deck and sideboard together). */
export function copies60(c) {
  const x = copiesAllowed(c);
  return x === Infinity ? x : /a deck can have up to (\w+) cards named/i.test(c.text) ? x : 4;
}
export const copiesFor = (d, c) => (isSixty(d) ? copies60(c) : copiesAllowed(c));
const sideSum = (d) => Object.values(d.side || {}).reduce((a, n) => a + n, 0);
export function sixtyIssues(d, db) {
  const out = [], f = mtgFormat(d), name = MTG_FORMATS[f].name;
  const size = deckSize(d), side = sideSum(d);
  if (size < 60) out.push(`The deck has ${size} card${size === 1 ? "" : "s"}; ${name} needs at least 60 (${60 - size} more).`);
  if (side > 15) out.push(`The sideboard has ${plural(side, "card")}; at most 15.`);
  const byName = new Map();
  for (const [k, n] of [...Object.entries(d.cards), ...Object.entries(d.side || {})]) { const c = db.cardOf(k); if (c) byName.set(c.i, (byName.get(c.i) || 0) + n); }
  for (const [i, n] of byName) {
    const c = db.cards[i], max = copies60(c);
    if (n > max) out.push(`${c.name}: ${n} copies (up to ${max} allowed).`);
    const lg = db.legality(c, f);
    if (lg === "Banned") out.push(`${c.name} is banned in ${name}.`);
    else if (lg === "Restricted" && n > 1) out.push(`${c.name} is restricted in ${name} (1 copy).`);
    else if (lg === "Not legal") out.push(`${c.name} isn't legal in ${name}.`);
  }
  const unknown = [...Object.keys(d.cards), ...Object.keys(d.side || {})].filter((k) => !db.cardOf(k)).length;
  if (unknown) out.push(`${plural(unknown, "card")} aren't in the card data.`);
  return out;
}
export const deckIssuesMtg = (d, db) => (isSixty(d) ? sixtyIssues(d, db) : commanderIssues(d, db));

export function deckSize(d) { return d.commanders.length + Object.values(d.cards).reduce((a, n) => a + n, 0); }
export function deckIdentity(d, db) { const s = new Set(); for (const k of d.commanders) for (const x of db.cardOf(k)?.ci || "") s.add(x); return s; }

/** Rule problems, as sentences. */
export function commanderIssues(d, db) {
  const out = [];
  const cmd = d.commanders.map((k) => db.cardOf(k)).filter(Boolean);
  if (!cmd.length) out.push("Choose a commander.");
  for (const c of cmd) {
    if (!isCommander(c) && !(cmd.length === 2 && /\bBackground\b/.test(front(c)))) out.push(`${c.name} can't be a commander.`);
    if (db.legality(c, "commander") === "Banned") out.push(`${c.name} is banned in Commander.`);
  }
  if (cmd.length === 2 && !canPair(cmd[0], cmd[1])) out.push(`${cmd[0].name} and ${cmd[1].name} can't be commanders together.`);
  if (cmd.length > 2) out.push("A deck has at most two commanders.");
  const size = deckSize(d);
  if (size !== 100) out.push(`The deck has ${size} card${size === 1 ? "" : "s"}; Commander needs exactly 100 (${size < 100 ? `${100 - size} more` : `${size - 100} too many`}).`);
  const ci = deckIdentity(d, db);
  const byName = new Map();
  for (const [k, n] of Object.entries(d.cards)) { const c = db.cardOf(k); if (c) byName.set(c.i, (byName.get(c.i) || 0) + n); }
  for (const c of cmd) byName.set(c.i, (byName.get(c.i) || 0) + 1);
  for (const [i, n] of byName) {
    const c = db.cards[i];
    const max = copiesAllowed(c);
    if (n > max) out.push(max === 1 ? `${c.name}: ${n} copies (only one allowed).` : `${c.name}: ${n} copies (up to ${max} allowed).`);
    if (cmd.length && [...c.ci].some((x) => !ci.has(x))) out.push(`${c.name} is outside the commander's colours.`);
    const lg = db.legality(c, "commander");
    if (lg === "Banned" && !cmd.includes(c)) out.push(`${c.name} is banned in Commander.`);
    else if (lg === "Not legal") out.push(`${c.name} isn't legal in Commander.`);
  }
  const unknown = Object.keys(d.cards).filter((k) => !db.cardOf(k)).length;
  if (unknown) out.push(`${plural(unknown, "card")} aren't in the card data.`);
  return out;
}

/** Copies the deck needs per card, against copies owned in any printing and finish. */
export function deckNeedsMtg(d, db, ownedCards) {
  const need = new Map();
  const add = (k, n) => { const c = db.cardOf(k); if (c) need.set(c.i, { c, key: need.get(c.i)?.key || k, n: (need.get(c.i)?.n || 0) + n }); };
  d.commanders.forEach((k) => add(k, 1));
  Object.entries(d.cards).forEach(([k, n]) => add(k, n));
  if (isSixty(d)) Object.entries(d.side || {}).forEach(([k, n]) => add(k, n));
  return [...need.values()].map((x) => ({ ...x, owned: Math.min(x.n, ownedCards.get(x.c.i) || 0), missing: Math.max(0, x.n - (ownedCards.get(x.c.i) || 0)) }));
}

const TYPE_ORDER = ["Creature", "Planeswalker", "Battle", "Instant", "Sorcery", "Artifact", "Enchantment", "Land"];
/** Main type for deck grouping (a creature land counts as a creature, an artifact creature as a creature). */
export function mainType(c) { const t = front(c); return TYPE_ORDER.find((x) => new RegExp(`\\b${x}\\b`).test(t)) || "Other"; }
export const DECK_GROUPS = [...TYPE_ORDER, "Other"];

/** A deck list: "Commander" section then "Deck", one "1 Name (SET) 123" line per card. Moxfield and Archidekt read it. */
export function deckText(d, db) {
  const ln = (k, n) => { const c = db.cardOf(k), p = parseSlot(k); return c ? `${n} ${c.name} (${p.set.toUpperCase()}) ${p.num}${p.finish === "f" ? " *F*" : p.finish === "e" ? " *E*" : ""}` : null; };
  if (isSixty(d)) {
    const side = Object.entries(d.side || {});
    return ["Deck", ...Object.entries(d.cards).map(([k, n]) => ln(k, n)), ...(side.length ? ["", "Sideboard", ...side.map(([k, n]) => ln(k, n))] : [])].filter((x) => x !== null).join("\n");
  }
  return ["Commander", ...d.commanders.map((k) => ln(k, 1)), "", "Deck", ...Object.entries(d.cards).map(([k, n]) => ln(k, n))].filter((x) => x !== null).join("\n");
}

/**
 * Reads a deck list: text (Moxfield, Archidekt, MTGO/Arena style, with a "Commander" section or a [Commander] / *CMDR* tag),
 * or JSON ({commanders:[…], cards:[…]} or a list with commander:true). Returns {commanders, cards, unmatched, lines}.
 */
export function importMtgDeck(text, db, parseCsv) {
  text = text.replace(/^\uFEFF/, "").trim();
  if (!text) throw new Error("The list is empty");
  const ours = ourList(text);
  if (ours) {
    // The Collector's own .csv / .json: sections Commander, Deck and Sideboard
    const read = (sec) => importMtgCollection(JSON.stringify(ourGroups(ours.rows).filter(([s]) => sec.test(s)).flatMap(([, j]) => JSON.parse(j))), db, parseCsv, true);
    const r = finishDeck(read(/^commanders?$/i), read(/^(deck|main.*|)$/i)), sr = read(/^side/i);
    r.side = sr.add; r.unmatched.push(...sr.unmatched);
    const f = Object.entries(MTG_FORMATS).find(([, x]) => x.name.toLowerCase() === (ours.meta.format || "").toLowerCase());
    return { ...r, name: ours.meta.name || null, format: f ? f[0] : r.commanders.length ? "commander" : null };
  }
  let cmdText = [], mainText = [];
  if (/^[[{]/.test(text)) {
    let o;
    try { o = JSON.parse(text); } catch { throw new Error("That isn't valid JSON"); }
    const isCmd = (x) => x.commander === true || /^commanders?$/i.test(String(x.board ?? x.section ?? ""));
    const list = Array.isArray(o) ? o : [...(o.commanders || []).map((x) => ({ ...x, commander: true })), ...(o.cards || o.mainboard || [])];
    const isSide = (x) => /^side/i.test(String(x.board ?? x.section ?? ""));
    const a = importMtgCollection(JSON.stringify(list.filter(isCmd)), db, parseCsv, true), b = importMtgCollection(JSON.stringify(list.filter((x) => !isCmd(x) && !isSide(x))), db, parseCsv, true);
    const r = finishDeck(a, b), sl = list.filter(isSide);
    if (sl.length) { const sr = importMtgCollection(JSON.stringify(sl), db, parseCsv, true); r.side = sr.add; r.unmatched.push(...sr.unmatched); }
    return r;
  }
  let section = "main";
  const side = [], blocks = [[]];
  for (const raw of text.split(/\r?\n/)) {
    // Moxfield writes section headings as comments: "// COMMANDER", "// MAINBOARD", "// SIDEBOARD"
    const l = raw.trim().replace(/^\/\/\s*([A-Za-z][A-Za-z ]*?)\s*(\(\d+\))?\s*:?$/, "$1");
    if (!l) { if (section === "cmd") section = "main"; if (blocks.at(-1).length) blocks.push([]); continue; }
    if (/^commanders?:?$/i.test(l)) { section = "cmd"; continue; }
    if (/^\/\//.test(l)) continue; // other comments
    if (/^(deck|main ?deck|mainboard|creatures?|lands?|instants?|sorcery|sorceries|artifacts?|enchantments?|planeswalkers?|battles?|other)( \(\d+\))?:?$/i.test(l)) { section = "main"; continue; }
    if (/^sideboard( \(\d+\))?:?$/i.test(l)) { section = "side"; continue; }
    if (/^(maybeboard|considering|tokens?|attractions?|stickers?)( \(\d+\))?:?$/i.test(l)) { section = "skip"; continue; }
    if (section === "skip") continue;
    const tagged = /\[[^\]]*commander[^\]]*\]|\*CMDR\*/i.test(l);
    // a TCGplayer list's set tag, "4 Lightning Bolt [M10]", is kept as the set; other [tags] are categories and go
    const [bare, code] = tcgTag(l), isSet = code && !/[([]/.test(bare) && (db.set.has(code.toLowerCase()) || code === "LIST");
    const clean = (isSet ? `${bare} (${code})` : l).replace(/\s*\[[^\]]*\]\s*/g, " ").replace(/\s*\*CMDR\*\s*/i, " ").replace(/\s*\^[^^]*\^\s*/g, " ").trim();
    if (tagged || section === "cmd") cmdText.push(clean);
    else if (section === "side") side.push(clean);
    else { mainText.push(clean); blocks.at(-1).push(clean); }
  }
  const read = (lines) => importMtgCollection(lines.join("\n") || "\n", db, parseCsv, true);
  // lists that don't label the commander: MTGO puts it in the sideboard, others in a last block or on the first line
  const leaders = (r) => { const cs = Object.keys(r.add).map((id) => db.cardOf(id)); const n = Object.values(r.add).reduce((a, x) => a + x, 0);
    return n >= 1 && n <= 2 && !r.unmatched.length && cs.every((c) => c && (isCommander(c) || /\bBackground\b/.test(front(c)))) && (cs.length === 1 || canPair(cs[0], cs[1])); };
  if (!cmdText.length) {
    const last = blocks.filter((b) => b.length).at(-1);
    if (side.length && leaders(read(side))) cmdText = [...side];
    else if (blocks.filter((b) => b.length).length > 1 && last && leaders(read(last))) { cmdText = last; mainText = mainText.slice(0, mainText.length - last.length); }
    else if (mainText.length) {
      const all = read(mainText), first = read([mainText[0]]);
      if (all.cards === 100 && first.cards === 1 && leaders(first)) { cmdText = [mainText[0]]; mainText = mainText.slice(1); }
    }
  }
  const r = finishDeck(read(cmdText), read(mainText));
  if (side.length && !(cmdText.length && cmdText.every((x, i) => x === side[i]))) { const sr = read(side); r.side = sr.add; r.unmatched.push(...sr.unmatched); }
  return r;
}
function finishDeck(a, b) {
  // deck entries keep their finish ("set:num:f" for foil), so a foil commander shows as foil
  const cmd = Object.keys(a.add);
  const cards = { ...b.add };
  if (!cmd.length && !Object.keys(cards).length) throw new Error("No cards found in this list");
  return { commanders: cmd.slice(0, 2), cards, side: {}, unmatched: [...a.unmatched, ...b.unmatched], lines: a.lines + b.lines };
}

const counts = (m, max) => Object.fromEntries(Object.entries(m && typeof m === "object" ? m : {}).filter(([k, n]) => k.length < 30 && Number.isFinite(Number(n)) && n > 0).slice(0, max).map(([k, n]) => [k, Math.min(99, Math.floor(Number(n)))]));
export function cleanDecks(list) {
  if (!Array.isArray(list)) return [];
  return list.filter((d) => d && typeof d === "object").slice(0, 2000).map((d, i) => ({
    id: Number(d.id) || i + 1, name: clip(d.name, 60) || "Deck", format: mtgFormat(d),
    commanders: isSixty(d) ? [] : (Array.isArray(d.commanders) ? d.commanders : []).filter((k) => typeof k === "string" && k.length < 30).slice(0, 2),
    cards: counts(d.cards, 500),
    ...(isSixty(d) ? { side: counts(d.side, 100) } : {}),
  }));
}

/** Cards missing to build all the given decks at the same time (each deck needs its own copies). */
export function shopNeeds(decks, db, ownedCards) {
  const need = new Map();
  for (const d of decks) for (const x of deckNeedsMtg(d, db, new Map())) {
    const e = need.get(x.c.i) || { c: x.c, key: x.key, n: 0 };
    e.n += x.n; need.set(x.c.i, e);
  }
  return [...need.values()].map((e) => ({ ...e, owned: Math.min(e.n, ownedCards.get(e.c.i) || 0), missing: Math.max(0, e.n - (ownedCards.get(e.c.i) || 0)) }))
    .filter((e) => e.missing).sort((a, b) => a.c.name.localeCompare(b.c.name));
}
