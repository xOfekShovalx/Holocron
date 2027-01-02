import { wantsIn, wantsOut } from "./wants.js";
import { withCover } from "./covers.js";
import { slotOut, slotIn, fitGraded } from "./graded.js";
import { fieldHit } from "./search.js";
import { menusFit } from "./controls.js";
import { slotValue } from "./price-sort.js";
import { ourList, ourGroups, plural, tcgTag } from "./logic.js";
// The Collector, Flesh and Blood side: card data, owned cards, binder sorting and layout.
// No DOM here, so it runs under node for tests.

const PIC = "https://legendstory-production-s3-public.s3.amazonaws.com/media/";
/** Picture address from the stored path ("MST131.webp" under cards/large/, "/…" under media/, or "@" and a TCGplayer
 * product number for a printing filled from TCGplayer's list until the card data has it). */
export const IMG = (p) => (!p ? null : p[0] === "@" ? (/^@\d+$/.test(p) ? `https://tcgplayer-cdn.tcgplayer.com/product/${p.slice(1)}_in_1000x1000.jpg` : null) : PIC + (p[0] === "/" ? p.slice(1) : "cards/large/" + p));

export const PITCH_NAMES = { 1: "Red", 2: "Yellow", 3: "Blue", 0: "No pitch" };
export const EDITIONS = { A: "Alpha", F: "1st Edition", U: "Unlimited", N: "" };
export const FOILS = { S: "Standard", R: "Rainbow Foil", C: "Cold Foil", G: "Gold Cold Foil" };
export const ARTS = { EA: "Extended Art", FA: "Full Art", AA: "Alternate Art", AB: "Alternate Border", AT: "Alternate Text", HS: "Half Size" };
export const RARITY = { C: "Common", R: "Rare", S: "Super Rare", M: "Majestic", L: "Legendary", F: "Fabled", T: "Token", P: "Promo", V: "Marvel", B: "Basic" };
export const SORT_MODES = { CLASS: "Class", SET: "Set and number", NAME: "Name", COST: "Cost, low first", VALUE: "Price, high first", MANUAL: "My own order" };
/** Type menu on the Cards tab: label -> test on the lowercased type line. */
export const TYPES = {
  Hero: (t) => /\bhero\b/.test(t),
  "Attack action": (t) => /\baction\b/.test(t) && /\battack\b/.test(t.split(" - ")[1] || ""),
  "Non-attack action": (t) => /\baction\b/.test(t) && !/\battack\b/.test(t.split(" - ")[1] || ""),
  "Attack reaction": (t) => /attack reaction/.test(t),
  "Defense reaction": (t) => /defense reaction/.test(t),
  Instant: (t) => /\binstant\b/.test(t),
  Equipment: (t) => /\bequipment\b/.test(t),
  Weapon: (t) => /\bweapon\b/.test(t),
  Token: (t) => /\btoken\b/.test(t),
};

/** Printing key: "MST131.NS" = id MST131, no edition (N), standard foiling (S); art variations follow ("…CFA"). */
export function parseKey(key) {
  const [id, v = "NS"] = String(key).split("~")[0].split(".");
  const m = /^(.*?)(\d+)$/.exec(id) || [id, id, ""];
  return { key: String(key), id, set: m[1], num: m[2], edition: v[0] || "N", foil: v[1] || "S", arts: (v.slice(2).match(/../g) || []) };
}
/** "1st Edition · Rainbow Foil · Extended Art" (empty for a plain standard printing). */
export function versionLabel(key) {
  const p = parseKey(key);
  return [EDITIONS[p.edition], p.foil !== "S" ? FOILS[p.foil] : "", ...p.arts.map((a) => ARTS[a] || a)].filter(Boolean).join(" · ");
}

const KIND = (t) => (/\bhero\b/.test(t) ? 0 : /\bweapon\b/.test(t) ? 1 : /\bequipment\b/.test(t) ? 2 : 3);

export class FabDb {
  constructor(json, prices = null) {
    this.sets = json.sets.map(([code, name, date]) => ({ code, name, date }));
    this.set = new Map(this.sets.map((s, i) => [s.code, { ...s, order: this.sets.length - i }]));
    this.keyCard = new Map();
    this.prices = prices?.p || {};
    this.usd = prices?.u || {}; // TCGplayer market prices per printing, Cold and Gold Foil included
    this.priceDate = prices?.createdAt || "";
    this.cards = json.cards.map((a, i) => {
      const [name, pitch, cost, power, defense, life, intellect, type, text, classes, talents, side, rows, legal = "lll", flags = ""] = a;
      const prints = rows.map(([key, rarity, img, back, artist, tcg]) => ({ key, rarity, img, back, artist, tcg, ...parseKey(key) }));
      const c = {
        i, name, pitch, cost, power, defense, life, intellect, type, text, classes: classes.split("/"), talents: talents ? talents.split("/") : [],
        side: !!side, prints, lname: name.toLowerCase(), ltype: type.toLowerCase(), ltext: text.toLowerCase(), kind: KIND(type.toLowerCase()),
        legal, young: flags.includes("y"), hybrid: flags.includes("h"), hero: /\bhero\b/i.test(type.split(" - ")[0]) && !/demi-hero/i.test(type),
      };
      for (const p of prints) { p.card = c; this.keyCard.set(p.key, p); }
      const best = [...prints].sort((x, y) => this.score(y) - this.score(x))[0];
      c.def = best?.key; c.img = best?.img;
      return c;
    });
    this.classes = [...new Set(this.cards.flatMap((c) => c.classes))].sort((a, b) => (a === "Generic") - (b === "Generic") || a.localeCompare(b));
  }
  /** Higher is a better default picture: a plain standard printing from a main set, newest first. */
  score(p) {
    return (p.img ? 8 : 0) + (p.foil === "S" ? 4 : 0) + (!p.arts.length ? 2 : 0) + (p.rarity !== "P" ? 1 : 0) + (this.set.get(p.set)?.order || 0) / 1000;
  }
  printing(key) { return this.keyCard.get(String(key)) || null; }
  cardOf(key) { return this.printing(key)?.card || null; }
  /** [eur, usd] for one copy (Cardmarket euros only). */
  /** [Cardmarket euros, TCGplayer dollars] for one printing. */
  price(key) { return [this.prices[key] ?? null, this.usd[key] ?? null]; }
  /** Printings of a card: newest set first, then number, standard before foils. */
  printingKeys(c) {
    const fo = { S: 0, R: 1, C: 2, G: 3 };
    return [...c.prints].sort((a, b) => (this.set.get(b.set)?.order || 0) - (this.set.get(a.set)?.order || 0) || (a.arts.length > 0) - (b.arts.length > 0) || fo[a.foil] - fo[b.foil] || a.id.localeCompare(b.id) || a.key.localeCompare(b.key)).map((p) => p.key); // plain art before special art, regular before foils
  }
}

/** Binder group of a card: its first class (Generic last). */
export const classGroup = (c) => (c ? c.classes[0] : "Unknown");

/** What a card costs to play; heroes, equipment and others without a cost go last, an X just before them. */
const COST = (c) => (!c || c.cost === "" || c.cost == null ? 99 : Number.isFinite(Number(c.cost)) ? Number(c.cost) : 98);
const cmpName = (a, b) => (a.c?.name || "").localeCompare(b.c?.name || "") || (a.c?.pitch ?? 9) - (b.c?.pitch ?? 9);
export function sortSlots(slots, mode, db) {
  if (mode === "MANUAL") return slots;
  const info = (s) => {
    const p = db.printing(s.id), c = p?.card || null;
    const g = c ? db.classes.indexOf(classGroup(c)) : 999;
    return { s, p, c, g, so: p ? db.set.get(p.set)?.order || 0 : 0, v: slotValue(db, s.id) };
  };
  const together = (a, b) => cmpName(a, b) || (a.s.id < b.s.id ? -1 : a.s.id > b.s.id ? 1 : 0);
  const cmp = {
    CLASS: (a, b) => a.g - b.g || (a.c?.kind ?? 9) - (b.c?.kind ?? 9) || together(a, b),
    SET: (a, b) => a.so - b.so || (a.p?.id || "").localeCompare(b.p?.id || "") || together(a, b),
    NAME: together,
    COST: (a, b) => COST(a.c) - COST(b.c) || together(a, b),
    VALUE: (a, b) => b.v - a.v || together(a, b),
  }[mode] || ((a, b) => a.s.pos - b.s.pos);
  return slots.map(info).sort(cmp).map((x, i) => ({ ...x.s, pos: i }));
}
/** Pocket layout: with class sorting every class starts on a new 9-pocket page (null = empty pocket). */
export function layoutSlots(slots, mode, db) {
  const ordered = [...slots].sort((a, b) => a.pos - b.pos);
  if (mode !== "CLASS") return ordered;
  const out = [];
  let last = null;
  for (const s of ordered) {
    const g = classGroup(db.cardOf(s.id));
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

/** Pitch circles: a card matches when its pitch is one of those picked (0 = no pitch, like heroes and equipment). */
export const pitchOk = (c, picked) => !picked.length || picked.includes(c.pitch);
/** What the filter menus go by, for a card and for one printing (controls.js). */
export const FITS = {
  card: { type: (c, v) => !TYPES[v] || TYPES[v](c.ltype), format: (c, v) => !!FORMATS[v] && legalIn(c, v), cls: (c, v) => c.classes.includes(v) },
  print: { set: (p, v) => p.set === v, rarity: (p, v) => p.rarity === v },
};
export function filterMenus(db) {
  const has = new Set(db.cards.flatMap((c) => c.prints.map((p) => p.rarity)));
  return [
    { k: "set", label: "Set", all: "All sets", opts: db.sets.map((s) => [s.code, s.name]) },
    { k: "type", label: "Type", all: "All types", opts: Object.keys(TYPES).map((k) => [k, k]) },
    { k: "rarity", label: "Rarity", all: "All rarities", opts: Object.entries(RARITY).filter(([k]) => has.has(k)) },
    { k: "format", label: "Format", all: "Any format", opts: Object.entries(FORMATS).map(([k, F]) => [k, `Legal in ${F.name}`]) },
    { k: "cls", label: "Class", all: "All classes", opts: db.classes.map((k) => [k, k]) },
  ];
}
/** Cards tab filters. f: {q, in (the field searched: "", name, text or type), pitch:[], set, type, rarity, format, cls, owned}. */
export function cardMatches(c, f, owned) {
  if (f.pitch?.length && !pitchOk(c, f.pitch)) return false;
  if (!menusFit(FITS, f, c, c.prints)) return false;
  if (f.owned && !owned.get(c.i)) return false;
  const q = (f.q || "").trim().toLowerCase();
  if (q && !(fieldHit(f.in, q, { name: [c.lname], type: [c.ltype], text: [c.ltext] }) || (!f.in && c.prints.some((p) => p.id.toLowerCase() === q.replace(/\s+/g, ""))))) return false;
  return true;
}

// ---------------------------------------------------------------- the scanner (js/scanner.js)

/** Which printing of a scanned picture to add: editions and foils share one picture. foil: Rainbow, else Cold, else Gold; plain
 * otherwise. Of the editions the newest look: no edition, Unlimited, 1st, Alpha. */
export function scanPick(ids, foil) {
  const order = foil ? "RCGS" : "SRCG", ed = "NUFA", rank = (id) => { const p = parseKey(id); return order.indexOf(p.foil) * 10 + ed.indexOf(p.edition); };
  return [...ids].sort((a, b) => rank(a) - rank(b))[0];
}
/** The card and version a scanned picture shows: name, pitch and art, whatever the set. */
export const scanGroup = (id, db) => { const p = db.printing(id); return p ? [p.card.lname, p.card.pitch || 0, ...[...p.arts].sort()].join("|") : id; };
/** How far a card in the wrong pitch colour is put back, in bits: more than any two pictures of one card differ by. */
const WRONG_PITCH = 40;
/**
 * The scanner's answers for one card, put in order. Red, yellow and blue versions of a card have the same picture, so the
 * fingerprints can't tell them apart: the coloured line at the card's top does. found: the closest pictures [{ids, dist, i}];
 * alike(name): every picture of the cards with that name, with how far each is; pitch(): 1, 2, 3, or 0 when it can't be read.
 * Returns {best, vague}: the card's own printings first, then its other colours, then other cards. vague: the colour isn't known.
 */
export function scanOrder(found, db, alike, pitch) {
  const card = (e) => db.cardOf(e.ids[0]), first = card(found[0]);
  if (!first) return { best: found.slice(0, 4) };
  const kin = alike(first.name).filter(card), colours = new Set(kin.map((e) => card(e).pitch));
  let read = 0;
  if (colours.size > 1) { read = pitch(); if (!colours.has(read)) read = 0; }
  const all = [...kin.map((e) => (read && card(e).pitch !== read ? { ...e, dist: e.dist + WRONG_PITCH } : e)), ...found.filter((e) => card(e)?.name !== first.name)].sort((a, b) => a.dist - b.dist);
  const top = scanGroup(all[0].ids[0], db), seen = new Map(), best = [];
  for (const e of all) { // not only reprints of one picture: the other colours and the next cards have to be in reach too
    const g = scanGroup(e.ids[0], db), n = seen.get(g) || 0;
    if (n >= (g === top ? 5 : 1)) continue;
    seen.set(g, n + 1); best.push(e);
    if (best.length === 8) break;
  }
  return { best, vague: colours.size > 1 && !read };
}

/** "Other match": the card's other printings, then its other colours, then other cards. */
export function scanTidy(best, db) {
  const top = scanGroup(best[0].ids[0], db), name = db.cardOf(best[0].ids[0])?.name;
  const far = (e) => (e === best[0] ? 0 : scanGroup(e.ids[0], db) === top ? 1 : name && db.cardOf(e.ids[0])?.name === name ? 2 : 3);
  return best.map((e, i) => [far(e), i, e]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map((x) => x[2]);
}

// ---------------------------------------------------------------- saved data
// {"format":"collector-fab","version":1,"binders":[{id,name,trade,sort,slots:[{id,qty,pos}]}],"decks":[]}

const clip = (s, n) => String(s ?? "").slice(0, n);
/** A deck's main cards or sideboard, read safely from saved data. */
const board = (o) => Object.fromEntries(Object.entries(o && typeof o === "object" ? o : {}).filter(([k, n]) => k.length < 40 && Number(n) > 0).slice(0, 300).map(([k, n]) => [k, Math.min(99, parseInt(n, 10) || 1)]));
export function encodeFab(u) {
  return JSON.stringify({
    format: "collector-fab", version: 1,
    binders: u.binders.map((b) => withCover({ id: b.id, name: b.name, trade: b.trade, sort: b.sort, slots: b.slots.map(slotOut) }, b)),
    decks: (u.decks || []).map((d) => ({ id: d.id, name: d.name, format: d.format, hero: d.hero, cards: d.cards, side: d.side || {} })),
    ...wantsOut(u),
  });
}
export function decodeFab(text) {
  const o = JSON.parse(text);
  if (o?.format !== "collector-fab" || !Array.isArray(o.binders)) throw new Error("Not Flesh and Blood data from The Collector");
  if (o.version > 1) throw new Error("This data is from a newer version of The Collector");
  return {
    binders: o.binders.map((b, i) => withCover({
      id: Number(b.id) || i + 1, name: clip(b.name, 60) || "Binder", trade: !!b.trade, sort: SORT_MODES[b.sort] ? b.sort : "CLASS",
      slots: (b.slots || []).filter((s) => typeof s?.id === "string" && s.id.length < 40).map((s, j) => slotIn({ id: s.id, qty: Math.max(1, Math.min(999, parseInt(s.qty, 10) || 1)), pos: Number.isInteger(s.pos) ? s.pos : j }, s)),
    }, b)),
    decks: (Array.isArray(o.decks) ? o.decks : []).filter((d) => d && typeof d === "object").slice(0, 500).map((d, i) => ({
      id: Number(d.id) || i + 1, name: clip(d.name, 60) || "Deck", format: FORMATS[d.format] ? d.format : "cc",
      hero: typeof d.hero === "string" && d.hero.length < 40 ? d.hero : null,
      cards: board(d.cards), side: board(d.side),
    })),
    ...wantsIn(o),
  };
}
export function checkFab(u, db) {
  if (u.binders.length > 500) throw new Error("The backup has too many binders");
  if (u.binders.reduce((a, b) => a + b.slots.length, 0) > 200000) throw new Error("The backup has too many cards");
  const ids = u.binders.flatMap((b) => b.slots.map((s) => s.id));
  return { binders: u.binders.length, cards: u.binders.reduce((a, b) => a + b.slots.reduce((x, s) => x + s.qty, 0), 0), decks: (u.decks || []).length, unknown: ids.filter((i) => !db.cardOf(i)).length };
}

// ---------------------------------------------------------------- collection import
// CSV with a header (Fabrary, TCGplayer and similar: quantity, name, pitch or colour, card id or set + number,
// foiling and edition columns), JSON (a list of {name, pitch, id, quantity, foiling, edition}, or {cards:[…]}),
// or a text list: "3x Snatch (Red)", "3 Snatch (Red) WTR158", "1 WTR158 Rainbow Foil", "2 Snatch red".

const PITCH_WORDS = { red: 1, yellow: 2, blue: 3, "1": 1, "2": 2, "3": 3 };
const foilOf = (v) => { v = String(v ?? "").toLowerCase(); return /gold/.test(v) ? "G" : /cold/.test(v) ? "C" : /rainbow|^r$|^true$|^yes$|^foil$/.test(v) ? "R" : "S"; };
const editionOf = (v) => { v = String(v ?? "").toLowerCase(); return /alpha|^a$/.test(v) ? "A" : /1st|first|^f$/.test(v) ? "F" : /unlimited|^u$/.test(v) ? "U" : ""; };

function fabNames(db) {
  if (db._names) return db._names;
  const m = new Map(); // "name|pitch" and "name" -> cards
  for (const c of db.cards) for (const k of [`${c.lname}|${c.pitch}`, c.lname]) { if (!m.has(k)) m.set(k, []); m.get(k).push(c); }
  return (db._names = m);
}
/** The printing key for one import line, or null. */
export function fabFind(db, { name, pitch, id, foil = "S", edition = "", set = "" }) {
  const want = String(name || "").trim().toLowerCase();
  const p = PITCH_WORDS[String(pitch ?? "").trim().toLowerCase()] ?? null;
  const pick = (prints) => {
    if (!prints.length) return null;
    const score = (x) => (x.foil === foil ? 4 : 0) + (edition && x.edition === edition ? 2 : 0) + (!x.arts.length ? 1 : 0);
    return [...prints].sort((a, b) => score(b) - score(a))[0].key;
  };
  if (id) {
    const ID = String(id).trim().toUpperCase().replace(/\s+/g, "");
    const prints = db.cards.flatMap((c) => c.prints.filter((x) => x.id === ID));
    // trust the id only when it points at the named card (lists often carry a wrong number)
    const ok = prints.filter((x) => (!want || x.card.lname === want) && (p == null || x.card.pitch === p));
    if (ok.length) return pick(ok);
  }
  if (!want) return null;
  const names = fabNames(db);
  const cards = (p != null ? names.get(`${want}|${p}`) : null) || names.get(want) || [];
  if (p == null && new Set(cards.map((c) => c.pitch)).size > 1) return null; // red, yellow and blue: which one isn't clear
  const c = cards[0];
  if (!c) return null;
  const inSet = set ? c.prints.filter((x) => x.key.toUpperCase().startsWith(String(set).toUpperCase())) : [];
  if (inSet.length) return inSet.some((x) => x.key === c.def) && foil === "S" && !edition ? c.def : pick(inSet);
  if (foil === "S" && !edition) return c.def;
  return pick(c.prints);
}

export function importFabCollection(text, db, parseCsv) {
  const out = { add: {}, unmatched: [], lines: 0, cards: 0 };
  const take = (o, label) => {
    const n = Math.max(1, Math.min(999, parseInt(o.qty, 10) || 1));
    out.lines++; out.cards += n;
    const k = (o.key && db.printing(o.key) ? String(o.key) : null) || fabFind(db, o);
    if (k) out.add[k] = (out.add[k] || 0) + n;
    else out.unmatched.push({ label, count: n });
  };
  const t = String(text || "").trim();
  if (!t) throw new Error("The list is empty");
  if (t[0] === "[" || t[0] === "{") {
    let o; try { o = JSON.parse(t); } catch { throw new Error("That JSON couldn't be read"); }
    const list = Array.isArray(o) ? o : o.cards || [];
    for (const r of list) {
      if (!r || typeof r !== "object") continue;
      // "Aether Dart (Red)" carries the pitch in the name; The Collector's own files put foiling and edition in "finish" and the printing key in "id"
      let name = r.name, pitch = r.pitch ?? r.color;
      const m = /^(.*?)\s*\((red|yellow|blue)\)\s*$/i.exec(String(name ?? ""));
      if (m) { name = m[1]; pitch ??= m[2]; }
      const fin = r.foiling ?? r.foil ?? r.printing ?? r.finish;
      const key = typeof r.id === "string" && r.id.includes(".") ? r.id : null;
      take({ key, name, pitch, id: key ? r.number : r.id ?? r.cardId ?? r.number, qty: r.quantity ?? r.qty ?? r.count, foil: foilOf(fin), edition: editionOf(r.edition ?? r.finish) }, r.name || r.id || "?");
    }
    return out;
  }
  const first = t.split(/\r?\n/)[0].toLowerCase();
  if (/[,;\t]/.test(first) && /(name|quantity|qty|count|card)/.test(first)) {
    const rows = parseCsv(t);
    const head = rows[0].map((h) => h.trim().toLowerCase());
    const col = (...names) => head.findIndex((h) => names.some((n) => h === n || h.replace(/[^a-z]/g, "") === n.replace(/[^a-z]/g, "")));
    const ci = { qty: col("quantity", "qty", "count", "amount", "total quantity"), name: col("name", "card name", "product name", "card"), pitch: col("pitch", "color", "colour"),
      id: col("card id", "identifier", "number", "collector number", "card number", "id"), set: col("set", "set code", "set id"), foil: col("foiling", "foil", "printing", "finish"), ed: col("edition"),
      key: head.indexOf("id") };
    if (ci.name < 0 && ci.id < 0) throw new Error("The file needs a name or card id column");
    for (const r of rows.slice(1)) {
      if (!r.some((x) => x && x.trim())) continue;
      const get = (i) => (i >= 0 ? (r[i] || "").trim() : "");
      let name = get(ci.name), pitch = get(ci.pitch), id = get(ci.id);
      const m = /^(.*?)\s*\((red|yellow|blue)\)\s*$/i.exec(name);
      if (m) { name = m[1]; pitch ||= m[2]; }
      if (id && /^\d+$/.test(id) && ci.set >= 0) id = get(ci.set) + id.padStart(3, "0");
      const key = ci.key >= 0 && get(ci.key).includes(".") ? get(ci.key) : null;
      take({ key, name, pitch, id, qty: get(ci.qty), foil: foilOf(get(ci.foil)), edition: editionOf(ci.ed >= 0 ? get(ci.ed) : get(ci.foil)) }, name || id);
    }
    return out;
  }
  for (const raw of t.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || /^(\/\/|#)/.test(line)) continue;
    const m = /^(\d+)\s*x?\s+(.+)$/i.exec(line) || [null, "1", line];
    let [rest, set] = tcgTag(m[2]), foil = "S", edition = "", pitch = null, id = null;
    rest = rest.replace(/\b(gold cold foil|cold foil|rainbow foil|rainbow|foil)\b/i, (w) => { foil = foilOf(w); return ""; });
    rest = rest.replace(/\b(1st edition|first edition|unlimited|alpha)\b/i, (w) => { edition = editionOf(w); return ""; });
    rest = rest.replace(/\b([A-Z0-9]{3}\d{3})\b/, (w) => { id = w; return ""; });
    rest = rest.replace(/\(?\b(red|yellow|blue)\b\)?\s*$/i, (_, w) => { pitch = w; return ""; }).replace(/[\[\]()]/g, " ").replace(/\s+/g, " ").trim();
    take({ name: rest, pitch, id, qty: m[1], foil, edition, set }, line.replace(/^\d+\s*x?\s+/i, ""));
  }
  return out;
}

// ---------------------------------------------------------------- decks
// Official tournament rules (rules.fabtcg.com, Tournament Rules and Policy section 7, read December 2026).
// Card-pool = deck cards plus arena cards (weapons and equipment); the hero isn't counted.
export const FORMATS = {
  cc: { name: "Classic Constructed", short: "CC", young: false, min: 60, exact: null, pool: 80, copies: 3, li: 0 },
  blitz: { name: "Blitz", short: "Blitz", young: true, min: 40, exact: 40, pool: 52, copies: 1, li: 1, open: true },
  sage: { name: "Silver Age", short: "Silver Age", young: true, min: 40, exact: 40, pool: 55, copies: 2, li: 2 },
  // Living Legend (Tournament Rules and Policy 7.2): Classic Constructed's rules with its own banned and restricted
  // list, and living legend heroes and their signature weapons are legal. Restricted cards: 1 copy.
  ll: { name: "Living Legend", short: "LL", young: false, min: 60, exact: null, pool: 80, copies: 3, li: 3 },
};
const LEGAL_WORDS = { l: "Legal", b: "Banned", x: "Living Legend", r: "Restricted", n: "Not legal" };
// Card data built before Living Legend was added has no fourth letter: go by Classic Constructed, where a living legend is legal.
const letter = (c, f) => { const x = c.legal[FORMATS[f].li]; return x ?? (f === "ll" ? ({ x: "l" }[c.legal[0]] || c.legal[0]) : undefined); };
// Blitz since January 1, 2026: "All cards are legal in Blitz" (special use promos aside), with no banned list and no
// Living Legend (fabtcg.com Blitz page); the card data may still mark old Blitz bans and Living Legends, so they're ignored
const openOk = (c, f) => FORMATS[f].open && c.legal[FORMATS[f].li] !== "n";
export const legality = (c, f) => (openOk(c, f) ? "Legal" : LEGAL_WORDS[letter(c, f)] || "Not legal");
export const legalIn = (c, f) => openOk(c, f) || letter(c, f) === "l" || letter(c, f) === "r";
/** Weapons and equipment start in the arena; they count toward the card-pool but not the deck. */
export const isArena = (c) => c.kind === 1 || c.kind === 2;
/** Cards with Legendary may only have 1 copy. */
export const copiesAllowed = (c, f) => (/(^|\n)legendary\b/.test(c.ltext) || letter(c, f) === "r" ? 1 : FORMATS[f].copies);
/** A hero's "Essence of Earth and Ice" lets its deck hold cards of those talents too (Tales of Aria release notes). */
const essence = (c) => { const m = /essence of ([a-z ,]+)/i.exec(c.text || ""); return m ? m[1].split(/,\s*(?:and\s+)?|\s+and\s+/).map((w) => w.trim()).filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1).toLowerCase()) : []; };
const supers = (c) => [...c.classes.filter((k) => k !== "Generic"), ...c.talents, ...(c.hero ? essence(c) : [])];
/** Can this card go in a deck led by this hero? Its classes and talents must all be the hero's (Generic fits all);
 * a hybrid card ("Brute / Warrior") needs only one of its classes. */
export function fitsHero(hero, c) {
  if (!hero) return true;
  const hs = new Set(supers(hero));
  if (!c.talents.every((t) => hs.has(t))) return false;
  const cls = c.classes.filter((k) => k !== "Generic");
  return c.hybrid ? cls.some((k) => hs.has(k)) : cls.every((k) => hs.has(k));
}
/** The deck, its weapons and equipment, and its sideboard: together they are the card pool, whose size the format limits. */
export function deckCounts(d, db) {
  let deck = 0, arena = 0, side = 0;
  for (const [k, n] of Object.entries(d.cards)) { const c = db.cardOf(k); if (!c) continue; if (isArena(c)) arena += n; else deck += n; }
  for (const [k, n] of Object.entries(d.side || {})) if (db.cardOf(k)) side += n;
  return { deck, arena, side, pool: deck + arena + side };
}
/** Problems that would make the deck illegal in its format, in plain words. */
export function deckIssues(d, db) {
  const f = FORMATS[d.format] || FORMATS.cc, out = [];
  const hero = d.hero && db.cardOf(d.hero);
  if (!hero) out.push("No hero chosen yet");
  else {
    if (f.young && !hero.young) out.push(`${f.name} needs a young hero; ${hero.name} is an adult hero`);
    if (!f.young && hero.young) out.push(`${f.name} needs an adult hero; ${hero.name} is a young hero`);
    if (!legalIn(hero, d.format)) out.push(`${hero.name}: ${legality(hero, d.format).toLowerCase()} in ${f.name}`);
  }
  const per = new Map();
  // copy limits count the whole card pool: deck and sideboard together
  for (const [k, n] of [...Object.entries(d.cards), ...Object.entries(d.side || {})]) { const c = db.cardOf(k); if (c) per.set(c, (per.get(c) || 0) + n); }
  for (const [c, n] of per) {
    const nm = c.name + (c.pitch ? ` (${PITCH_NAMES[c.pitch]})` : "");
    if (!legalIn(c, d.format)) out.push(`${nm}: ${legality(c, d.format).toLowerCase()} in ${f.name}`);
    if (hero && !fitsHero(hero, c)) out.push(`${nm} isn't ${hero.name}'s class or talent`);
    if (n > copiesAllowed(c, d.format)) out.push(`${nm}: ${n} copies, at most ${copiesAllowed(c, d.format)}`);
    if (c.hero || /\btoken\b/.test(c.ltype)) out.push(`${nm} can't be in a deck`);
  }
  const { deck, pool } = deckCounts(d, db);
  // Blitz and Silver Age: you play exactly 40 each game, chosen from a card pool of up to 52 or 55 with weapons and equipment,
  // so more than 40 is fine while the whole pool fits (the official Silver Age decks come as a 55-card pool)
  if (f.exact && deck < f.exact) out.push(`The deck has ${plural(deck, "card")}; ${f.name} needs ${f.exact} each game`);
  if (!f.exact && deck < f.min) out.push(`The deck has ${plural(deck, "card")}; ${f.name} needs at least ${f.min}`);
  if (pool > f.pool) out.push(`${plural(pool, "card")} with weapons, equipment and sideboard; ${f.name} allows at most ${f.pool}`);
  return out;
}
/** [{c, key, n, owned, missing}] for a deck: owned counts any printing of the same card (name and pitch). */
export function deckNeeds(d, db, own) {
  const by = new Map();
  for (const [k, n] of [...(d.hero ? [[d.hero, 1]] : []), ...Object.entries(d.cards), ...Object.entries(d.side || {})]) {
    const c = db.cardOf(k); if (!c) continue;
    const x = by.get(c.i) || { c, key: k, n: 0 }; x.n += n; by.set(c.i, x);
  }
  return [...by.values()].map((x) => { const o = own.get(x.c.i) || 0; return { ...x, owned: o, missing: Math.max(0, x.n - o) }; });
}
/** Deck list as text (Fabrary style), which the importer below reads back. */
export function deckText(d, db) {
  const nm = (c) => c.name + (c.pitch ? ` (${PITCH_NAMES[c.pitch].toLowerCase()})` : "");
  const rows = Object.entries(d.cards).map(([k, n]) => [db.cardOf(k), n]).filter(([c]) => c).sort((a, b) => (a[0].pitch || 9) - (b[0].pitch || 9) || a[0].name.localeCompare(b[0].name));
  const hero = d.hero && db.cardOf(d.hero);
  const side = Object.entries(d.side || {}).map(([k, n]) => [db.cardOf(k), n]).filter(([c]) => c).sort((a, b) => a[0].name.localeCompare(b[0].name));
  return [`Name: ${d.name}`, hero ? `Hero: ${hero.name}` : "", `Format: ${FORMATS[d.format]?.name || ""}`, "",
    "Arena cards", ...rows.filter(([c]) => isArena(c)).map(([c, n]) => `${n}x ${nm(c)}`), "",
    "Deck cards", ...rows.filter(([c]) => !isArena(c)).map(([c, n]) => `${n}x ${nm(c)}`), "",
    ...(side.length ? ["Sideboard", ...side.map(([c, n]) => `${n}x ${nm(c)}`)] : [])].filter((l, i, a) => l !== "" || a[i - 1] !== "").join("\n").trim();
}
/** Reads a deck list: "Hero: …", "Format: …" and "3x Name (red)" lines (Fabrary, FaBDB and plain lists). */
export function importFabDeck(text, db) {
  const out = { hero: null, format: null, name: null, cards: {}, side: {}, unmatched: [] };
  const ours = ourList(text);
  if (ours) {
    // The Collector's own .csv / .json: sections Hero, Deck and Sideboard
    for (const [sec, json] of ourGroups(ours.rows)) {
      const r = importFabCollection(json, db, null);
      out.unmatched.push(...r.unmatched);
      for (const [k, n] of Object.entries(r.add)) {
        if (db.cardOf(k)?.hero && !/^side/i.test(sec) && !out.hero) { out.hero = k; continue; }
        const into = /^side/i.test(sec) ? out.side : out.cards;
        into[k] = Math.min(99, (into[k] || 0) + n);
      }
    }
    out.name = ours.meta.name || null;
    out.format = Object.entries(FORMATS).find(([, f]) => f.name.toLowerCase() === (ours.meta.format || "").toLowerCase())?.[0] || (out.hero ? (db.cardOf(out.hero).young ? "blitz" : "cc") : null);
    return out;
  }
  let inSide = false;
  for (const raw of String(text || "").split(/\r?\n/)) {
    const line = raw.trim(); if (!line) continue;
    if (/^(\/\/\s*)?sideboard\b/i.test(line)) { inSide = true; continue; }
    if (/^(\/\/\s*)?(deck|arena|main|equipment|weapons?)\b[^:]*$/i.test(line) && !/^\d/.test(line)) { inSide = false; continue; }
    let m = /^name\s*:\s*(.+)$/i.exec(line); if (m) { out.name = m[1].trim().slice(0, 60); continue; }
    m = /^format\s*:\s*(.+)$/i.exec(line); if (m) { const v = m[1].toLowerCase(); out.format = /blitz/.test(v) ? "blitz" : /silver/.test(v) ? "sage" : /living|\bll\b/.test(v) ? "ll" : /classic|cc/.test(v) ? "cc" : out.format; continue; }
    m = /^hero\s*:\s*(.+)$/i.exec(line);
    const hm = m ? m[1].trim().toLowerCase() : null;
    if (hm) { const h = db.cards.find((c) => c.hero && c.lname === hm) || db.cards.find((c) => c.hero && c.lname.startsWith(hm)); if (h) out.hero = h.def; else out.unmatched.push({ label: m[1], count: 1 }); continue; }
    m = /^(\d+)\s*x?\s+(.+)$/i.exec(line);
    if (!m) continue;
    const n = Math.min(99, parseInt(m[1], 10));
    let [name, set] = tcgTag(m[2]), pitch = null;
    name = name.replace(/\s*\((red|yellow|blue)\)\s*$/i, (_, w) => { pitch = w; return ""; }).trim();
    const k = fabFind(db, { name, pitch, set });
    const c = k && db.cardOf(k);
    if (!c) { out.unmatched.push({ label: m[2], count: n }); continue; }
    if (c.hero) { out.hero = k; continue; }
    const into = inSide ? out.side : out.cards;
    into[k] = (into[k] || 0) + n;
  }
  if (!out.format && out.hero) out.format = db.cardOf(out.hero).young ? "blitz" : "cc";
  return out;
}
