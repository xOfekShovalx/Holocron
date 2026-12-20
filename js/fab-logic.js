// The Collector, Flesh and Blood side: card data, owned cards, binder sorting and layout.
// No DOM here, so it runs under node for tests.

const PIC = "https://legendstory-production-s3-public.s3.amazonaws.com/media/";
/** Picture address from the stored path ("MST131.webp" under cards/large/, or "/…" under media/). */
export const IMG = (p) => (p ? PIC + (p[0] === "/" ? p.slice(1) : "cards/large/" + p) : null);

export const PITCH_NAMES = { 1: "Red", 2: "Yellow", 3: "Blue", 0: "No pitch" };
export const EDITIONS = { A: "Alpha", F: "1st Edition", U: "Unlimited", N: "" };
export const FOILS = { S: "Standard", R: "Rainbow Foil", C: "Cold Foil", G: "Gold Cold Foil" };
export const ARTS = { EA: "Extended Art", FA: "Full Art", AA: "Alternate Art", AB: "Alternate Border", AT: "Alternate Text", HS: "Half Size" };
export const RARITY = { C: "Common", R: "Rare", S: "Super Rare", M: "Majestic", L: "Legendary", F: "Fabled", T: "Token", P: "Promo", V: "Marvel", B: "Basic" };
export const SORT_MODES = { CLASS: "Class (each class on new pages)", SET: "Set and number", NAME: "Name", VALUE: "Price, high first", MANUAL: "My own order (drag cards)" };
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
    this.priceDate = prices?.createdAt || "";
    this.cards = json.cards.map((a, i) => {
      const [name, pitch, cost, power, defense, life, intellect, type, text, classes, talents, side, rows] = a;
      const prints = rows.map(([key, rarity, img, back, artist, tcg]) => ({ key, rarity, img, back, artist, tcg, ...parseKey(key) }));
      const c = {
        i, name, pitch, cost, power, defense, life, intellect, type, text, classes: classes.split("/"), talents: talents ? talents.split("/") : [],
        side: !!side, prints, lname: name.toLowerCase(), ltype: type.toLowerCase(), ltext: text.toLowerCase(), kind: KIND(type.toLowerCase()),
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
  price(key) { const e = this.prices[key]; return [e ?? null, null]; }
  /** Printings of a card: newest set first, then number, standard before foils. */
  printingKeys(c) {
    const fo = { S: 0, R: 1, C: 2, G: 3 };
    return [...c.prints].sort((a, b) => (this.set.get(b.set)?.order || 0) - (this.set.get(a.set)?.order || 0) || a.id.localeCompare(b.id) || fo[a.foil] - fo[b.foil] || a.key.localeCompare(b.key)).map((p) => p.key);
  }
}

/** Binder group of a card: its first class (Generic last). */
export const classGroup = (c) => (c ? c.classes[0] : "Unknown");

const cmpName = (a, b) => (a.c?.name || "").localeCompare(b.c?.name || "") || (a.c?.pitch ?? 9) - (b.c?.pitch ?? 9);
export function sortSlots(slots, mode, db) {
  if (mode === "MANUAL") return slots;
  const info = (s) => {
    const p = db.printing(s.id), c = p?.card || null;
    const g = c ? db.classes.indexOf(classGroup(c)) : 999;
    return { s, p, c, g, so: p ? db.set.get(p.set)?.order || 0 : 0, v: db.price(s.id)[0] ?? -1 };
  };
  const together = (a, b) => cmpName(a, b) || (a.s.id < b.s.id ? -1 : a.s.id > b.s.id ? 1 : 0);
  const cmp = {
    CLASS: (a, b) => a.g - b.g || (a.c?.kind ?? 9) - (b.c?.kind ?? 9) || together(a, b),
    SET: (a, b) => a.so - b.so || (a.p?.id || "").localeCompare(b.p?.id || "") || together(a, b),
    NAME: together,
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
      else if (ex) slots = slots.map((s) => (s.id === id ? { ...s, qty: Math.min(999, s.qty + delta) } : s));
      return { ...b, slots: sortSlots(slots, b.sort, db) };
    }),
  };
}

/** Pitch circles: a card matches when its pitch is one of those picked (0 = no pitch, like heroes and equipment). */
export const pitchOk = (c, picked) => !picked.length || picked.includes(c.pitch);
/** Cards tab filters. f: {q, pitch:[], cls, type, owned}. */
export function cardMatches(c, f, owned) {
  if (f.pitch?.length && !pitchOk(c, f.pitch)) return false;
  if (f.cls && !c.classes.includes(f.cls)) return false;
  if (f.type && TYPES[f.type] && !TYPES[f.type](c.ltype)) return false;
  if (f.owned && !owned.get(c.i)) return false;
  const q = (f.q || "").trim().toLowerCase();
  if (q && !(c.lname.includes(q) || c.ltype.includes(q) || c.ltext.includes(q) || c.prints.some((p) => p.id.toLowerCase() === q.replace(/\s+/g, "")))) return false;
  return true;
}

// ---------------------------------------------------------------- saved data
// {"format":"collector-fab","version":1,"binders":[{id,name,trade,sort,slots:[{id,qty,pos}]}],"decks":[]}

const clip = (s, n) => String(s ?? "").slice(0, n);
export function encodeFab(u) {
  return JSON.stringify({
    format: "collector-fab", version: 1,
    binders: u.binders.map((b) => ({ id: b.id, name: b.name, trade: b.trade, sort: b.sort, slots: b.slots.map((s) => ({ id: s.id, qty: s.qty, pos: s.pos })) })),
    decks: [],
  });
}
export function decodeFab(text) {
  const o = JSON.parse(text);
  if (o?.format !== "collector-fab" || !Array.isArray(o.binders)) throw new Error("Not Flesh and Blood data from The Collector");
  if (o.version > 1) throw new Error("This data is from a newer version of The Collector");
  return {
    binders: o.binders.map((b, i) => ({
      id: Number(b.id) || i + 1, name: clip(b.name, 60) || "Binder", trade: !!b.trade, sort: SORT_MODES[b.sort] ? b.sort : "CLASS",
      slots: (b.slots || []).filter((s) => typeof s?.id === "string" && s.id.length < 40).map((s, j) => ({ id: s.id, qty: Math.max(1, Math.min(999, parseInt(s.qty, 10) || 1)), pos: Number.isInteger(s.pos) ? s.pos : j })),
    })),
    decks: [],
  };
}
export function checkFab(u, db) {
  if (u.binders.length > 500) throw new Error("The backup has too many binders");
  if (u.binders.reduce((a, b) => a + b.slots.length, 0) > 200000) throw new Error("The backup has too many cards");
  const ids = u.binders.flatMap((b) => b.slots.map((s) => s.id));
  return { binders: u.binders.length, cards: u.binders.reduce((a, b) => a + b.slots.reduce((x, s) => x + s.qty, 0), 0), unknown: ids.filter((i) => !db.cardOf(i)).length };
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
export function fabFind(db, { name, pitch, id, foil = "S", edition = "" }) {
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
  if (foil === "S" && !edition) return c.def;
  return pick(c.prints);
}

export function importFabCollection(text, db, parseCsv) {
  const out = { add: {}, unmatched: [], lines: 0, cards: 0 };
  const take = (o, label) => {
    const n = Math.max(1, Math.min(999, parseInt(o.qty, 10) || 1));
    out.lines++; out.cards += n;
    const k = fabFind(db, o);
    if (k) out.add[k] = (out.add[k] || 0) + n;
    else out.unmatched.push({ label, count: n });
  };
  const t = String(text || "").trim();
  if (!t) throw new Error("The list is empty");
  if (t[0] === "[" || t[0] === "{") {
    let o; try { o = JSON.parse(t); } catch { throw new Error("That JSON couldn't be read"); }
    const list = Array.isArray(o) ? o : o.cards || [];
    for (const r of list) take({ name: r.name, pitch: r.pitch ?? r.color, id: r.id ?? r.cardId ?? r.number, qty: r.quantity ?? r.qty ?? r.count, foil: foilOf(r.foiling ?? r.foil ?? r.printing), edition: editionOf(r.edition) }, r.name || r.id || "?");
    return out;
  }
  const first = t.split(/\r?\n/)[0].toLowerCase();
  if (/[,;\t]/.test(first) && /(name|quantity|qty|count|card)/.test(first)) {
    const rows = parseCsv(t);
    const head = rows[0].map((h) => h.trim().toLowerCase());
    const col = (...names) => head.findIndex((h) => names.some((n) => h === n || h.replace(/[^a-z]/g, "") === n.replace(/[^a-z]/g, "")));
    const ci = { qty: col("quantity", "qty", "count", "amount", "total quantity"), name: col("name", "card name", "product name", "card"), pitch: col("pitch", "color", "colour"),
      id: col("id", "card id", "identifier", "number", "collector number", "card number"), set: col("set", "set code", "set id"), foil: col("foiling", "foil", "printing", "finish"), ed: col("edition") };
    if (ci.name < 0 && ci.id < 0) throw new Error("The file needs a name or card id column");
    for (const r of rows.slice(1)) {
      if (!r.some((x) => x && x.trim())) continue;
      const get = (i) => (i >= 0 ? (r[i] || "").trim() : "");
      let name = get(ci.name), pitch = get(ci.pitch), id = get(ci.id);
      const m = /^(.*?)\s*\((red|yellow|blue)\)\s*$/i.exec(name);
      if (m) { name = m[1]; pitch ||= m[2]; }
      if (id && /^\d+$/.test(id) && ci.set >= 0) id = get(ci.set) + id.padStart(3, "0");
      take({ name, pitch, id, qty: get(ci.qty), foil: foilOf(get(ci.foil)), edition: editionOf(get(ci.ed)) }, name || id);
    }
    return out;
  }
  for (const raw of t.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || /^(\/\/|#)/.test(line)) continue;
    const m = /^(\d+)\s*x?\s+(.+)$/i.exec(line) || [null, "1", line];
    let rest = m[2], foil = "S", edition = "", pitch = null, id = null;
    rest = rest.replace(/\b(gold cold foil|cold foil|rainbow foil|rainbow|foil)\b/i, (w) => { foil = foilOf(w); return ""; });
    rest = rest.replace(/\b(1st edition|first edition|unlimited|alpha)\b/i, (w) => { edition = editionOf(w); return ""; });
    rest = rest.replace(/\b([A-Z0-9]{3}\d{3})\b/, (w) => { id = w; return ""; });
    rest = rest.replace(/\(?\b(red|yellow|blue)\b\)?\s*$/i, (_, w) => { pitch = w; return ""; }).replace(/[\[\]()]/g, " ").replace(/\s+/g, " ").trim();
    take({ name: rest, pitch, id, qty: m[1], foil, edition }, line.replace(/^\d+\s*x?\s+/i, ""));
  }
  return out;
}
