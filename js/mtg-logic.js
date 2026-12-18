// Holocron, Magic: The Gathering side: card data, owned cards, binder sorting and layout.
// No DOM here, so it runs under node for tests.

export const IMG = (id, back = false) => `https://cards.scryfall.io/normal/${back ? "back" : "front"}/${id[0]}/${id[1]}/${id}.jpg`;

export const FORMAT_NAMES = {
  commander: "Commander", standard: "Standard", pioneer: "Pioneer", modern: "Modern", legacy: "Legacy", vintage: "Vintage",
  pauper: "Pauper", brawl: "Brawl", standardbrawl: "Standard Brawl", oathbreaker: "Oathbreaker", paupercommander: "Pauper Commander",
  duel: "Duel Commander", predh: "PreDH", premodern: "Premodern", oldschool: "Old School", penny: "Penny Dreadful", historic: "Historic", timeless: "Timeless",
};
const LEGAL = { l: "Legal", n: "Not legal", b: "Banned", r: "Restricted" };
export const FINISH_NAMES = { n: "Normal", f: "Foil", e: "Etched" };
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

export const SORT_MODES = { COLOR: "Colour (each colour on new pages)", SET: "Set and number", NAME: "Name", VALUE: "Price, high first" };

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
      const [name, cost, mv, type, text, colors, ci, legal, gc, keys, img, def] = a;
      const front = type.split(" // ")[0];
      return { i, name, cost, mv, type, text, colors, ci, legal, gc: !!gc, keys, img, def, lname: name.toLowerCase(), ltype: type.toLowerCase(), ltext: text.toLowerCase(), land: /\bLand\b/.test(front) };
    });
    this.byName = [...this.cards].sort((a, b) => a.name.localeCompare(b.name));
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
    return { s, p, c, g: GROUPS.indexOf(colorGroup(c)), so: db.set.get(p.set)?.order || 0, v: (() => { const [e, u] = db.price(s.id); return e ?? u ?? -1; })() };
  };
  const together = (a, b) => (a.c?.name || "").localeCompare(b.c?.name || "") || FIN_RANK[a.p.finish] - FIN_RANK[b.p.finish] || b.so - a.so || cmpNum(a.p.num, b.p.num);
  const cmp = {
    COLOR: (a, b) => a.g - b.g || (a.c?.mv ?? 99) - (b.c?.mv ?? 99) || together(a, b),
    SET: (a, b) => a.so - b.so || cmpNum(a.p.num, b.p.num) || FIN_RANK[a.p.finish] - FIN_RANK[b.p.finish],
    NAME: together,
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
      else if (ex) slots = slots.map((s) => (s.id === id ? { ...s, qty: Math.min(999, s.qty + delta) } : s));
      return { ...b, slots: sortSlots(slots, b.sort, db) };
    }),
  };
}

/** Card browser filters. f: {q, colors:Set, type, format, owned}; colors: W U B R G, C (colourless), M (multicolour). */
export function cardMatches(c, f, owned) {
  if (f.format === "commander-cmd") { if (!isCommander(c) || !legalAt(c, "commander")) return false; }
  else if (f.format && !legalAt(c, f.format)) return false;
  if (f.type && !c.ltype.includes(f.type.toLowerCase())) return false;
  if (f.colors?.size) {
    const cs = c.colors;
    for (const k of f.colors) {
      if (k === "C" ? cs !== "" : k === "M" ? cs.length < 2 : !cs.includes(k)) return false;
    }
  }
  if (f.owned && !owned.get(c.i)) return false;
  if (f.q) {
    const q = f.q.trim().toLowerCase();
    if (q && !(c.lname.includes(q) || c.ltype.includes(q) || c.ltext.includes(q) || c.keys.some((k) => k.replace(":", " ") === q))) return false;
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
    binders: u.binders.map((b) => ({ id: b.id, name: b.name, trade: b.trade, sort: b.sort, slots: b.slots.map((s) => ({ id: s.id, qty: s.qty, pos: s.pos })) })),
    decks: u.decks || [],
  });
}
export function decodeMtg(text) {
  const o = JSON.parse(text);
  if (o?.format !== "holocron-mtg" || !Array.isArray(o.binders)) throw new Error("Not Holocron Magic data");
  if (o.version > 1) throw new Error("This data is from a newer version of Holocron");
  return {
    binders: o.binders.map((b, i) => ({
      id: Number(b.id) || i + 1, name: clip(b.name, 60) || "Binder", trade: !!b.trade, sort: SORT_MODES[b.sort] || b.sort === "MANUAL" ? b.sort : "COLOR",
      slots: (b.slots || []).filter((s) => typeof s?.id === "string" && s.id.length < 40).map((s, j) => ({ id: s.id, qty: Math.max(1, Math.min(999, parseInt(s.qty, 10) || 1)), pos: Number.isInteger(s.pos) ? s.pos : j })),
    })),
    decks: Array.isArray(o.decks) ? o.decks : [],
  };
}
export function checkMtg(u, db) {
  if (u.binders.length > 500) throw new Error("The backup has too many binders");
  if (u.binders.reduce((a, b) => a + b.slots.length, 0) > 200000) throw new Error("The backup has too many cards");
  const ids = u.binders.flatMap((b) => b.slots.map((s) => s.id));
  return { binders: u.binders.length, cards: u.binders.reduce((a, b) => a + b.slots.reduce((x, s) => x + s.qty, 0), 0), decks: u.decks.length, unknown: ids.filter((i) => !db.cardOf(i)).length };
}
