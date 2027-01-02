import { wantsIn, wantsOut } from "./wants.js";
import { withCover } from "./covers.js";
import { slotOut, slotIn, fitGraded } from "./graded.js";
import { fieldHit } from "./search.js";
import { menusFit } from "./controls.js";
import { slotValue } from "./price-sort.js";
import { ourList, ourGroups, tcgTag, fromTcgSet } from "./logic.js";
// The Collector, Sorcery: Contested Realm side: card data, owned cards, binder sorting and layout, decks.
// No DOM here, so it runs under node for tests.

export const ELEMENTS = { A: "Air", E: "Earth", F: "Fire", W: "Water", N: "No element" };
export const RARITIES = ["Ordinary", "Exceptional", "Elite", "Unique"];
export const TYPES = ["Avatar", "Minion", "Magic", "Aura", "Artifact", "Site"];
export const FINISH = { s: "Standard", f: "Foil" };
export const SORT_MODES = { ELEMENT: "Element", SET: "Set", NAME: "Name", COST: "Cost, low first", VALUE: "Price, high first", MANUAL: "My own order" };
/** Binder groups, in page order. */
export const GROUPS = ["Avatars", "Air", "Earth", "Fire", "Water", "Several elements", "No element"];

/** Printing key (the API's slug): "006-apply_alkahest-b-f" = set 006, product b (booster), foil. */
export function parseKey(key) {
  const parts = String(key).split("-");
  return { key: String(key), set: parts[0], finish: parts.at(-1) === "f" ? "f" : "s", product: parts.length > 3 ? parts.at(-2) : "" };
}

export class SorceryDb {
  constructor(json, prices = null) {
    this.base = json.img || "";
    this.sets = json.sets.map(([code, name, date]) => ({ code, name, date }));
    this.set = new Map(this.sets.map((s, i) => [s.code, { ...s, order: this.sets.length - i }]));
    this.prices = prices?.p || {};
    this.usd = prices?.u || {}; // TCGplayer market prices per printing (dollars)
    this.priceDate = prices?.createdAt || "";
    this.keyCard = new Map();
    const types = new Set();
    this.cards = json.cards.map((a, i) => {
      const [name, type, rarity, cost, attack, defense, life, thr, elements, subtypes, rules, keywords, rows] = a;
      const prints = rows.map(([key, finish, product, artist, pic]) => ({ key, finish, product, artist, pic, set: parseKey(key).set }));
      const c = {
        i, name, type, rarity: rarity || "", cost, attack, defense, life, thr: thr || [0, 0, 0, 0], elements: elements || "", subtypes: subtypes ? subtypes.split("/") : [],
        rules: rules || "", keywords: keywords ? keywords.split("/") : [], prints,
        lname: name.toLowerCase(), ltype: `${type} ${subtypes || ""}`.toLowerCase(), ltext: (rules || "").toLowerCase(),
        avatar: type === "Avatar", site: type === "Site",
      };
      for (const p of prints) { p.card = c; this.keyCard.set(p.key, p); }
      if (type) types.add(type);
      const best = [...prints].sort((x, y) => this.score(y) - this.score(x))[0];
      c.def = best?.key; c.pic = best?.pic;
      return c;
    });
    this.types = [...TYPES.filter((t) => types.has(t)), ...[...types].filter((t) => !TYPES.includes(t)).sort()];
  }
  /** Higher is a better default picture: has a picture, standard finish, from a booster, newest set. */
  score(p) { return (p.pic ? 8 : 0) + (p.finish === "s" ? 4 : 0) + (p.product === "Booster" ? 2 : 0) + (this.set.get(p.set)?.order || 0) / 1000; }
  img(p) { return p?.pic ? `${this.base}${p.pic}.webp` : null; }
  printing(key) { return this.keyCard.get(String(key)) || null; }
  cardOf(key) { return this.printing(key)?.card || null; }
  /** [eur, usd] for one copy: Cardmarket trend per card, TCGplayer market price per printing. */
  price(key) { return [this.prices[key] ?? null, this.usd[key] ?? null]; }
  printingKeys(c) {
    return [...c.prints].sort((a, b) => (this.set.get(b.set)?.order || 0) - (this.set.get(a.set)?.order || 0) || (a.finish === "f") - (b.finish === "f") || a.product.localeCompare(b.product) || a.key.localeCompare(b.key)).map((p) => p.key);
  }
}

export function group(c) {
  if (!c) return "No element";
  if (c.avatar) return "Avatars";
  // a site goes with its element, like a Star Wars base with its aspect
  if (!c.elements) return "No element";
  if (c.elements.length > 1) return "Several elements";
  return ELEMENTS[c.elements];
}
/** Element circles: the picked elements are exactly the card's (N alone = no element). */
export function elementsExactly(c, picked) {
  if (!picked.length) return true;
  if (picked.includes("N")) return picked.length === 1 && !c.elements;
  return c.elements.length === picked.length && picked.every((k) => c.elements.includes(k));
}
/** What the filter menus go by, for a card and for one printing (controls.js). A Sorcery card has one rarity in every set. */
export const FITS = { card: { type: (c, v) => c.type === v, rarity: (c, v) => c.rarity === v }, print: { set: (p, v) => p.set === v } };
export const filterMenus = (db) => [
  { k: "set", label: "Set", all: "All sets", opts: db.sets.map((s) => [s.code, s.name]) },
  { k: "type", label: "Type", all: "All types", opts: db.types.map((k) => [k, k]) },
  { k: "rarity", label: "Rarity", all: "All rarities", opts: RARITIES.map((k) => [k, k]) },
];
export function cardMatches(c, f, owned) {
  if (f.els?.length && !elementsExactly(c, f.els)) return false;
  if (!menusFit(FITS, f, c, c.prints)) return false;
  if (f.owned && !owned.get(c.i)) return false;
  const q = (f.q || "").trim().toLowerCase();
  if (q && !fieldHit(f.in, q, { name: [c.lname], type: [c.ltype], text: [c.ltext] })) return false;
  return true;
}

const COST = (c) => (c?.cost ?? 99);
export function sortSlots(slots, mode, db) {
  if (mode === "MANUAL") return slots;
  const info = (s) => { const p = db.printing(s.id), c = p?.card || null; return { s, p, c, g: GROUPS.indexOf(group(c)), so: p ? db.set.get(p.set)?.order || 0 : 0, v: slotValue(db, s.id) }; };
  const together = (a, b) => (a.c?.name || "").localeCompare(b.c?.name || "") || (a.s.id < b.s.id ? -1 : a.s.id > b.s.id ? 1 : 0);
  const cmp = {
    // each element's sites open its pages, the way Star Wars leaders and bases open an aspect's pages
    ELEMENT: (a, b) => a.g - b.g || !!b.c?.site - !!a.c?.site || COST(a.c) - COST(b.c) || together(a, b),
    SET: (a, b) => a.so - b.so || together(a, b),
    NAME: together,
    COST: (a, b) => COST(a.c) - COST(b.c) || together(a, b),
    VALUE: (a, b) => b.v - a.v || together(a, b),
  }[mode] || ((a, b) => a.s.pos - b.s.pos);
  return slots.map(info).sort(cmp).map((x, i) => ({ ...x.s, pos: i }));
}
export function layoutSlots(slots, mode, db) {
  const ordered = [...slots].sort((a, b) => a.pos - b.pos);
  if (mode !== "ELEMENT") return ordered;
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
// {"format":"collector-sorcery","version":1,"binders":[{id,name,trade,sort,slots}],"decks":[{id,name,format,pf,avatar,cards}]} (pf: saved since the Precon format)
const clip = (s, n) => String(s ?? "").slice(0, n);
export function encodeSorcery(u) {
  return JSON.stringify({
    format: "collector-sorcery", version: 1,
    binders: u.binders.map((b) => withCover({ id: b.id, name: b.name, trade: b.trade, sort: b.sort, slots: b.slots.map(slotOut) }, b)),
    decks: (u.decks || []).map((d) => ({ id: d.id, name: d.name, format: formatOf(d), pf: 1, avatar: d.avatar, cards: d.cards })),
    ...wantsOut(u),
  });
}
export function decodeSorcery(text) {
  const o = JSON.parse(text);
  if (o?.format !== "collector-sorcery" || !Array.isArray(o.binders)) throw new Error("Not Sorcery data from The Collector");
  if (o.version > 1) throw new Error("This data is from a newer version of The Collector");
  return {
    binders: o.binders.map((b, i) => withCover({
      id: Number(b.id) || i + 1, name: clip(b.name, 60) || "Binder", trade: !!b.trade, sort: SORT_MODES[b.sort] ? b.sort : "ELEMENT",
      slots: (b.slots || []).filter((s) => typeof s?.id === "string" && s.id.length < 100).map((s, j) => slotIn({ id: s.id, qty: Math.max(1, Math.min(999, parseInt(s.qty, 10) || 1)), pos: Number.isInteger(s.pos) ? s.pos : j }, s)),
    }, b)),
    decks: (Array.isArray(o.decks) ? o.decks : []).filter((d) => d && typeof d === "object").slice(0, 500).map((d, i) => ({
      id: Number(d.id) || i + 1, name: clip(d.name, 60) || "Deck",
      // Saved before the Precon format existed (no pf): a starting deck was stored as Constructed, so it becomes Precon.
      format: !d.pf && d.format !== "limited" && PRECON_NAME.test(String(d.name || "")) ? "precon" : formatOf(d), avatar: typeof d.avatar === "string" && d.avatar.length < 100 ? d.avatar : null,
      cards: Object.fromEntries(Object.entries(d.cards && typeof d.cards === "object" ? d.cards : {}).filter(([k, n]) => k.length < 100 && Number(n) > 0).slice(0, 400).map(([k, n]) => [k, Math.min(99, parseInt(n, 10) || 1)])),
    })),
    ...wantsIn(o),
  };
}
export function checkSorcery(u, db) {
  if (u.binders.length > 500) throw new Error("The backup has too many binders");
  if (u.binders.reduce((a, b) => a + b.slots.length, 0) > 200000) throw new Error("The backup has too many cards");
  const ids = u.binders.flatMap((b) => b.slots.map((s) => s.id));
  return { binders: u.binders.length, cards: u.binders.reduce((a, b) => a + b.slots.reduce((x, s) => x + s.qty, 0), 0), decks: (u.decks || []).length, unknown: ids.filter((i) => !db.cardOf(i)).length };
}

// ---------------------------------------------------------------- import (collection and deck lists)
function names(db) {
  if (db._names) return db._names;
  const m = new Map();
  for (const c of db.cards) m.set(c.lname, c);
  return (db._names = m);
}
/** "3 Apprentice Wizard", "3x Apprentice Wizard (foil)", "Apprentice Wizard" -> {n, card, foil}. */
function parseLine(line, db) {
  const m = /^(\d+)\s*x?\s+(.+)$/i.exec(line) || [null, "1", line];
  let [name, tag] = tcgTag(m[2].trim()), foil = false; // TCGplayer's "[B]" names the set (Beta)
  name = name.replace(/\s*[([]?\b(foil)\b[)\]]?\s*$/i, () => { foil = true; return ""; }).replace(/\s*\([^)]*\)\s*$/, "").trim();
  return { n: Math.max(1, Math.min(999, parseInt(m[1], 10))), c: names(db).get(name.toLowerCase()) || null, foil, label: m[2], set: tag ? fromTcgSet(tag) : "" };
}
const keyFor = (c, foil) => (foil ? c.prints.find((p) => p.finish === "f")?.key : null) || c.def;

/** The printing for an import row: its own key when the file has one, else the named set (by name or code) and finish, else the usual default. */
function printFor(db, c, foil, set, key) {
  const p = key && db.printing(key);
  if (p && p.card === c) return p.key;
  const s = String(set || "").trim().toLowerCase();
  if (s) {
    const hit = c.prints.filter((x) => (x.finish === "f") === foil && (x.set.toLowerCase() === s || (db.set.get(x.set)?.name || "").toLowerCase() === s)).sort((a, b) => db.score(b) - db.score(a))[0];
    if (hit) return hit.key;
  }
  return keyFor(c, foil);
}
export function importSorceryCollection(text, db, parseCsv) {
  const out = { add: {}, unmatched: [], lines: 0, cards: 0 };
  const t = String(text || "").trim();
  if (!t) throw new Error("The list is empty");
  const take = (n, c, foil, label, set, key) => { out.lines++; out.cards += n; if (c) { const k = printFor(db, c, foil, set, key); out.add[k] = (out.add[k] || 0) + n; } else out.unmatched.push({ label, count: n }); };
  const foilish = (v) => /foil|true|yes/i.test(String(v ?? ""));
  if (t[0] === "[" || t[0] === "{") {
    let o; try { o = JSON.parse(t); } catch { throw new Error("That JSON couldn't be read"); }
    const list = Array.isArray(o) ? o : Array.isArray(o.cards) ? o.cards : null;
    if (!list) throw new Error("This JSON has no cards in a format The Collector knows");
    for (const r of list) {
      if (!r || typeof r !== "object") continue;
      const key = typeof r.id === "string" ? r.id : null, byKey = key && db.printing(key);
      const name = String(r.name ?? byKey?.card.name ?? "").trim();
      take(Math.max(1, Math.min(999, parseInt(r.quantity ?? r.qty ?? r.count, 10) || 1)), byKey?.card || names(db).get(name.toLowerCase()) || null,
        r.foil === true || foilish(r.finish ?? r.foil), name || key || "?", r.set, key);
    }
    return out;
  }
  const first = t.split(/\r?\n/)[0].toLowerCase();
  if (/[,;\t]/.test(first) && /(name|quantity|qty|count)/.test(first)) {
    const rows = parseCsv(t), head = rows[0].map((h) => h.trim().toLowerCase());
    const col = (...ns) => head.findIndex((h) => ns.includes(h));
    const ci = { n: col("quantity", "qty", "count", "amount"), name: col("name", "card name", "card"), foil: col("foil", "finish", "printing"), set: col("set", "set name", "edition"), key: col("id") };
    if (ci.name < 0) throw new Error("The file needs a name column");
    for (const r of rows.slice(1)) {
      const name = (r[ci.name] || "").trim(); if (!name) continue;
      take(Math.max(1, parseInt(r[ci.n], 10) || 1), names(db).get(name.toLowerCase()) || null, foilish(r[ci.foil]), name, ci.set >= 0 ? r[ci.set] : "", ci.key >= 0 ? (r[ci.key] || "").trim() : "");
    }
    return out;
  }
  for (const raw of t.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || /^[A-Za-z ]+\s*(\(\d+\))?:?$/.test(line) && !names(db).get(line.toLowerCase())) continue; // section headers
    const x = parseLine(line, db);
    take(x.n, x.c, x.foil, x.label, x.set);
  }
  return out;
}

// ---------------------------------------------------------------- decks
// Official constructed rules (sorcerytcg.com/constructed, read December 2026): 1 Avatar, a Spellbook of at least
// 60 cards, an Atlas of at least 30 sites; up to 4 copies of each Ordinary card, 3 Exceptional, 2 Elite, 1 Unique.
// Limited rules (sorcerytcg.com/sealed and /draft, read December 2026): 1 Avatar, a Spellbook of at least 24 cards,
// an Atlas of at least 12 sites, and no limit on copies by rarity.
export const COPIES = { Ordinary: 4, Exceptional: 3, Elite: 2, Unique: 1 };
export const FORMATS = {
  constructed: { name: "Constructed", spell: 60, atlas: 30, rarity: true },
  limited: { name: "Limited (Sealed or Draft)", short: "Limited", spell: 24, atlas: 12, rarity: false },
  // The official Beta precons: 1 avatar, 36 spells and 16 sites, played as they come out of the box.
  precon: { name: "Precon (official starter deck)", short: "Precon", spell: 36, atlas: 16, rarity: true },
};
const PRECON_NAME = /\((Beta (Air|Earth|Fire|Water)|Gothic) precon\)$/;
/** A deck's format; a deck with none and a precon's name counts as Precon. */
export const formatOf = (d) => (FORMATS[d?.format] ? d.format : PRECON_NAME.test(d?.name || "") ? "precon" : "constructed");
export const copiesAllowed = (c, fmt = "constructed") => (FORMATS[fmt]?.rarity === false ? 99 : COPIES[c.rarity] ?? 4);
export function deckCounts(d, db) {
  let spellbook = 0, atlas = 0;
  for (const [k, n] of Object.entries(d.cards)) { const c = db.cardOf(k); if (!c || c.avatar) continue; if (c.site) atlas += n; else spellbook += n; }
  return { spellbook, atlas };
}
export function deckIssues(d, db) {
  const out = [], fmt = formatOf(d), F = FORMATS[fmt];
  if (!d.avatar || !db.cardOf(d.avatar)) out.push("No avatar chosen yet");
  const per = new Map();
  for (const [k, n] of Object.entries(d.cards)) { const c = db.cardOf(k); if (c) per.set(c, (per.get(c) || 0) + n); }
  for (const [c, n] of per) {
    if (c.avatar) out.push(`${c.name} is an avatar; a deck has one, chosen at the top`);
    else if (n > copiesAllowed(c, fmt)) out.push(`${c.name}: ${n} copies, at most ${copiesAllowed(c, fmt)} (${c.rarity})`);
  }
  const { spellbook, atlas } = deckCounts(d, db);
  if (spellbook < F.spell) out.push(`The spellbook has ${spellbook} card${spellbook === 1 ? "" : "s"}; it needs at least ${F.spell}`);
  if (atlas < F.atlas) out.push(`The atlas has ${atlas} site${atlas === 1 ? "" : "s"}; it needs at least ${F.atlas}`);
  return out;
}
export function deckNeeds(d, db, own) {
  const by = new Map();
  for (const [k, n] of [...(d.avatar ? [[d.avatar, 1]] : []), ...Object.entries(d.cards)]) {
    const c = db.cardOf(k); if (!c) continue;
    const x = by.get(c.i) || { c, key: k, n: 0 }; x.n += n; by.set(c.i, x);
  }
  return [...by.values()].map((x) => { const o = own.get(x.c.i) || 0; return { ...x, owned: o, missing: Math.max(0, x.n - o) }; });
}
/** Deck list as text, in the sections Sorcery deck sites use; importSorceryDeck reads it back. */
export function deckText(d, db) {
  const rows = Object.entries(d.cards).map(([k, n]) => [db.cardOf(k), n]).filter(([c]) => c).sort((a, b) => a[0].name.localeCompare(b[0].name));
  const av = d.avatar && db.cardOf(d.avatar);
  const sec = (title, list) => (list.length ? [`${title} (${list.reduce((a, [, n]) => a + n, 0)})`, ...list.map(([c, n]) => `${n} ${c.name}`), ""] : []);
  return [...(av ? ["Avatar (1)", `1 ${av.name}`, ""] : []), ...sec("Spellbook", rows.filter(([c]) => !c.site)), ...sec("Atlas", rows.filter(([c]) => c.site))].join("\n").trim();
}
export function importSorceryDeck(text, db) {
  const out = { avatar: null, name: null, format: null, cards: {}, unmatched: [] };
  const ours = ourList(text);
  if (ours) {
    // The Collector's own .csv / .json: sections Avatar, Spellbook and Atlas
    for (const [, json] of ourGroups(ours.rows)) {
      const r = importSorceryCollection(json, db, null);
      out.unmatched.push(...r.unmatched);
      for (const [k, n] of Object.entries(r.add)) {
        if (db.cardOf(k)?.avatar && !out.avatar) { out.avatar = k; continue; }
        out.cards[k] = Math.min(99, (out.cards[k] || 0) + n);
      }
    }
    out.name = ours.meta.name || null;
    out.format = Object.entries(FORMATS).find(([, f]) => f.name.toLowerCase() === (ours.meta.format || "").toLowerCase())?.[0] || null;
    return out;
  }
  for (const raw of String(text || "").split(/\r?\n/)) {
    const line = raw.trim(); if (!line) continue;
    const nm = /^name\s*:\s*(.+)$/i.exec(line); if (nm) { out.name = nm[1].trim().slice(0, 60); continue; }
    if (/^[A-Za-z ]+\s*(\(\d+\))?:?$/.test(line) && !names(db).get(line.toLowerCase())) continue; // section headers
    const x = parseLine(line, db);
    if (!x.c) { out.unmatched.push({ label: x.label, count: x.n }); continue; }
    if (x.c.avatar) { out.avatar = x.c.def; continue; }
    const k = x.set ? printFor(db, x.c, x.foil, x.set) : keyFor(x.c, x.foil);
    out.cards[k] = Math.min(99, (out.cards[k] || 0) + x.n);
  }
  return out;
}
