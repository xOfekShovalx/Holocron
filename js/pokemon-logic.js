import { withCover } from "./covers.js";
import { slotOut, slotIn, fitGraded } from "./graded.js";
import { fieldHit } from "./search.js";
// The Collector, Pokémon TCG side: card data, owned cards, binder sorting and layout.
// No DOM here, so it runs under node for tests.

/** The energy types, by the letter the card data uses, in the order the Cards filter and binders show them. */
export const TYPES = { G: "Grass", R: "Fire", W: "Water", L: "Lightning", P: "Psychic", F: "Fighting", D: "Darkness", M: "Metal", Y: "Fairy", N: "Dragon", C: "Colorless" };
export const TYPE_ORDER = ["G", "R", "W", "L", "P", "F", "D", "M", "Y", "N", "C"];
export const KINDS = { P: "Pokémon", T: "Trainer", E: "Energy" };
const SUB_NAMES = { Stage1: "Stage 1", Stage2: "Stage 2", BREAK: "BREAK", VMAX: "VMAX", VSTAR: "VSTAR", VUNION: "V-UNION", "LEGEND": "LEGEND", "LV.X": "LV.X", Normal: "Basic Energy", Special: "Special Energy" };
export const subName = (s) => SUB_NAMES[s] || s;
const SUB_ORDER = ["Basic", "Stage1", "Stage2", "Restored", "BREAK", "MEGA", "VMAX", "VSTAR", "VUNION", "LEGEND", "LV.X", "Item", "Supporter", "Stadium", "Tool", "Technical Machine", "Goldenrod Game Corner", "Rocket's Secret Machine", "Normal", "Special"];
export const RARITY_ORDER = ["Common", "Uncommon", "Rare", "Holo Rare", "Rare Holo", "Double rare", "Ultra Rare", "Illustration rare", "Special illustration rare", "Hyper rare", "Secret Rare",
  "ACE SPEC Rare", "Shiny rare", "Shiny Ultra Rare", "Radiant Rare", "Amazing Rare", "Holo Rare V", "Holo Rare VMAX", "Holo Rare VSTAR", "Mega Hyper Rare", "Mega Attack Rare", "Promo"];
export const SORT_MODES = { TYPE: "Type (each on new pages)", NUMBER: "Set and number", SET: "Set, newest first", NAME: "Name", VALUE: "Price, high first", MANUAL: "My own order (drag cards)" };
/** Binder groups, in page order: one per energy type, then Trainers and Energy cards. */
export const GROUPS = [...TYPE_ORDER.map((k) => TYPES[k]), "Trainer", "Energy", "Other"];
/** Versions with a holographic finish get the same rainbow shine as the other games' foils. */
const SHINY = /^(h|r|l|m)(\.|$)/;

export class PokemonDb {
  constructor(json, prices = null) {
    this.base = json.img || "";
    this.sets = json.sets.map(([code, name, date, serie, abbr, total]) => ({ code, name, date: date || "", serie: serie || "", abbr: abbr || "", total: total || 0 }));
    this.set = new Map(this.sets.map((s, i) => [s.code, { ...s, order: this.sets.length - i }]));
    this.prices = prices?.p || {}; // Cardmarket trend per version (euros)
    this.usd = prices?.u || {}; // TCGplayer market price per version (dollars)
    this.priceDate = prices?.createdAt || "";
    this.keyCard = new Map();
    this.hasText = false;
    const rarities = new Set(), subs = new Set(), marks = new Set();
    this.cards = json.cards.map((a, i) => {
      const [name, kind, types, hp, sub, suffix, evolves, rows] = a;
      const c = {
        i, name, kind: kind || "P", types: types || "", hp: hp ?? null, sub: sub || "", suffix: suffix || "", evolves: evolves || "", prints: [], printings: [],
        lname: name.toLowerCase(), ltext: "",
        ltype: [KINDS[kind] || "", [...(types || "")].map((t) => TYPES[t]).join(" "), subName(sub || ""), suffix || "", evolves ? "evolves from " + evolves : ""].join(" ").toLowerCase(),
      };
      c.lnums = [];
      for (const [set, local, rarity, mark, pic, versions] of rows) {
        const s = this.set.get(set);
        const pr = { set, local, rarity: rarity || "", mark: /^[A-Z]$/i.test(mark || "") ? mark.toUpperCase() : "", pic: !!pic, card: c, keys: [] };
        c.printings.push(pr);
        c.lnums.push(`${set}-${local}`.toLowerCase(), `${s?.abbr || ""} ${local}`.toLowerCase().trim());
        for (const [code, vname] of versions) {
          const p = { key: `${set}-${local}~${code}`, set, local, vcode: code, version: vname, rarity: pr.rarity, mark: pr.mark, pic: pr.pic, foil: SHINY.test(code), card: c, printing: pr };
          pr.keys.push(p.key);
          c.prints.push(p);
          this.keyCard.set(p.key, p);
        }
        if (rarity) rarities.add(rarity);
        if (pr.mark) marks.add(pr.mark);
      }
      if (sub) subs.add(sub);
      c.lother = c.lnums.join(" ");
      const best = [...c.prints].sort((x, y) => this.score(y) - this.score(x))[0];
      c.def = best?.key;
      return c;
    });
    this.rarities = [...RARITY_ORDER.filter((r) => rarities.has(r)), ...[...rarities].filter((r) => !RARITY_ORDER.includes(r)).sort()];
    this.subs = [...SUB_ORDER.filter((r) => subs.has(r)), ...[...subs].filter((r) => !SUB_ORDER.includes(r)).sort()];
    this.marks = [...marks].sort();
  }
  /** The background download's rules text (text.json), in the order of the cards. Search by text works from then on. */
  setText(rows) {
    if (!Array.isArray(rows)) return;
    rows.forEach((t, i) => {
      const c = this.cards[i]; if (!c || !Array.isArray(t)) return;
      const [abil, atk, effect, weak, resist, retreat, ill] = t;
      Object.assign(c, { abil: abil || [], atk: atk || [], effect: effect || "", weak: weak || [], resist: resist || [], retreat: retreat ?? null });
      (ill || []).forEach((n, j) => { if (c.printings[j]) c.printings[j].ill = n || ""; });
      c.ltext = [...c.abil.flatMap((a) => [a[1], a[2]]), ...c.atk.flatMap((a) => [a[0], a[3]]), c.effect].join(" ").toLowerCase();
    });
    this.hasText = true;
  }
  /** Higher is a better default picture: has a picture, not a reverse holo or stamped copy, its first printing. */
  score(p) {
    // plain Normal or Holo copies first ("Unlimited" and copyright-line copies count as plain), then stamped ones
    const plain = /^(n|h)(\.(u|c99))*$/.test(p.vcode) ? 8 : /^(n|h)\./.test(p.vcode) ? 4 : 0;
    return (p.pic ? 32 : 0) + plain + (p.rarity === "Promo" ? 0 : 2) - (this.set.get(p.set)?.order || 0) / 1000;
  }
  /** TCGdex's picture server: the 600 px picture (Lighter pictures asks for the 245 px one instead). */
  img(p, big = false) {
    if (!p?.pic) return null;
    const s = this.set.get(p.set);
    return `${this.base}${encodeURIComponent(s?.serie || "")}/${encodeURIComponent(p.set)}/${encodeURIComponent(p.local)}/high.webp`;
  }
  printing(key) { return this.keyCard.get(String(key)) || null; }
  cardOf(key) { return this.printing(key)?.card || null; }
  /** [eur, usd] for one copy: Cardmarket trend and TCGplayer market price of that version. */
  price(key) { return [this.prices[key] ?? null, this.usd[key] ?? null]; }
  /** Every version of a card: oldest set first, then by number and as printed. */
  printingKeys(c) {
    return c.prints.map((p, i) => [p, i]).sort((a, b) => (this.set.get(a[0].set)?.order || 0) - (this.set.get(b[0].set)?.order || 0) || numCmp(a[0].local, b[0].local) || a[1] - b[1]).map(([p]) => p.key);
  }
}
const numCmp = (a, b) => String(a).localeCompare(String(b), "en", { numeric: true });

export function group(c) {
  if (!c) return "Other";
  if (c.kind === "T") return "Trainer";
  if (c.kind === "E") return "Energy";
  return TYPES[c.types[0]] || "Other";
}
/** Energy circles: the card has every type picked (a Fire/Water card shows under Fire). */
export const hasTypes = (c, picked) => !picked.length || picked.every((k) => c.types.includes(k));
export function cardMatches(c, f, owned) {
  if (f.types?.length && !hasTypes(c, f.types)) return false;
  if (f.kind && c.kind !== f.kind) return false;
  if (f.sub && c.sub !== f.sub) return false;
  if (f.rarity && !c.printings.some((p) => p.rarity === f.rarity)) return false;
  if (f.set && !c.printings.some((p) => p.set === f.set)) return false;
  if (f.mark && !c.printings.some((p) => p.mark === f.mark)) return false;
  if (f.owned && !owned.get(c.i)) return false;
  const q = (f.q || "").trim().toLowerCase();
  if (q && !fieldHit(f.in, q, { name: [c.lname], type: [c.ltype], text: [c.ltext], other: [c.lother] })) return false;
  return true;
}

const KIND_RANK = { P: 0, T: 1, E: 2 };
/** Sorts by set (oldest first) and number; a card with no printing goes last. */
const numKey = (db, p) => [p ? db.set.get(p.set)?.order || 0 : 1e9, p?.local || ""];
export function sortSlots(slots, mode, db) {
  if (mode === "MANUAL") return slots;
  const info = (s) => { const p = db.printing(s.id), c = p?.card || null; return { s, p, c, g: GROUPS.indexOf(group(c)), so: p ? db.set.get(p.set)?.order || 0 : 0, v: db.price(s.id)[0] ?? db.price(s.id)[1] ?? -1 }; };
  const byNum = (a, b) => { const [x, y] = [numKey(db, a.p), numKey(db, b.p)]; return x[0] - y[0] || numCmp(x[1], y[1]); };
  const together = (a, b) => (a.c?.name || "").localeCompare(b.c?.name || "") || byNum(a, b) || (a.s.id < b.s.id ? -1 : a.s.id > b.s.id ? 1 : 0);
  const cmp = {
    TYPE: (a, b) => a.g - b.g || (KIND_RANK[a.c?.kind] ?? 3) - (KIND_RANK[b.c?.kind] ?? 3) || together(a, b),
    NUMBER: (a, b) => byNum(a, b) || together(a, b),
    SET: (a, b) => b.so - a.so || byNum(a, b) || together(a, b),
    NAME: together,
    VALUE: (a, b) => b.v - a.v || together(a, b),
  }[mode] || ((a, b) => a.s.pos - b.s.pos);
  return slots.map(info).sort(cmp).map((x, i) => ({ ...x.s, pos: i }));
}
export function layoutSlots(slots, mode, db) {
  const ordered = [...slots].sort((a, b) => a.pos - b.pos);
  if (mode !== "TYPE") return ordered;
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
// {"format":"collector-pokemon","version":1,"binders":[{id,name,trade,sort,slots}],"decks":[{id,name,format,cards}]}
const clip = (s, n) => String(s ?? "").slice(0, n);
const okKey = (k) => typeof k === "string" && k.length > 0 && k.length < 100;
export function encodePokemon(u) {
  return JSON.stringify({
    format: "collector-pokemon", version: 1,
    binders: u.binders.map((b) => withCover({ id: b.id, name: b.name, trade: b.trade, sort: b.sort, slots: b.slots.map(slotOut) }, b)),
    decks: (u.decks || []).map((d) => ({ id: d.id, name: d.name, format: d.format, cards: d.cards })),
  });
}
export function decodePokemon(text) {
  const o = JSON.parse(text);
  if (o?.format !== "collector-pokemon" || !Array.isArray(o.binders)) throw new Error("Not Pokémon data from The Collector");
  if (o.version > 1) throw new Error("This data is from a newer version of The Collector");
  return {
    binders: o.binders.map((b, i) => withCover({
      id: Number(b.id) || i + 1, name: clip(b.name, 60) || "Binder", trade: !!b.trade, sort: SORT_MODES[b.sort] ? b.sort : "TYPE",
      slots: (b.slots || []).filter((s) => okKey(s?.id)).map((s, j) => slotIn({ id: s.id, qty: Math.max(1, Math.min(999, parseInt(s.qty, 10) || 1)), pos: Number.isInteger(s.pos) ? s.pos : j }, s)),
    }, b)),
    decks: (Array.isArray(o.decks) ? o.decks : []).filter((d) => d && typeof d === "object").slice(0, 500).map((d, i) => ({
      id: Number(d.id) || i + 1, name: clip(d.name, 60) || "Deck", format: typeof d.format === "string" ? clip(d.format, 20) : "standard",
      cards: Object.fromEntries(Object.entries(d.cards && typeof d.cards === "object" ? d.cards : {}).filter(([k, n]) => k.length < 100 && Number(n) > 0).slice(0, 400).map(([k, n]) => [k, Math.min(99, parseInt(n, 10) || 1)])),
    })),
  };
}
export function checkPokemon(u, db) {
  if (u.binders.length > 500) throw new Error("The backup has too many binders");
  if (u.binders.reduce((a, b) => a + b.slots.length, 0) > 200000) throw new Error("The backup has too many cards");
  const ids = u.binders.flatMap((b) => b.slots.map((s) => s.id));
  return { binders: u.binders.length, cards: u.binders.reduce((a, b) => a + b.slots.reduce((x, s) => x + s.qty, 0), 0), decks: (u.decks || []).length, unknown: ids.filter((i) => !db.cardOf(i)).length };
}

// ---------------------------------------------------------------- energy symbols
// Drawn for The Collector (not Pokémon's own icons): a coloured disc per type with a simple mark, as inline SVG with
// classes only (the page's security rules allow no inline styles).
const MARKS = {
  G: "M12 5c-4 2-6 6-5 11 5 0 9-3 10-9-2 0-3 1-4 2l-3 5",
  R: "M12 5c1 3 5 5 4 9a4 4 0 0 1-8 0c0-2 1-3 2-4 0 2 1 3 2 3 0-3-1-5 0-8z",
  W: "M12 5c2 4 5 6 5 9a5 5 0 0 1-10 0c0-3 3-5 5-9z",
  L: "M13 4l-6 9h4l-1 7 7-10h-4l1-6z",
  P: "M5 12c2-4 12-4 14 0-2 4-12 4-14 0zm7-2a2 2 0 1 0 0 4 2 2 0 0 0 0-4z",
  F: "M7 10h10v4l-2 4H9l-2-4zm1-3h2v3H8zm3-1h2v4h-2zm3 1h2v3h-2z",
  D: "M15 5a7 7 0 1 0 0 14 6 6 0 0 1 0-14z",
  M: "M12 4l7 4v8l-7 4-7-4V8zm0 4l-3 2v4l3 2 3-2v-4z",
  Y: "M12 4l2 5 5 1-4 3 1 6-4-3-4 3 1-6-4-3 5-1z",
  N: "M6 15c3-1 4-4 4-8 2 2 3 4 3 6 1-1 2-3 2-5 2 3 3 6 1 9-2 2-7 2-10-2z",
  C: "M12 5l1.8 4.6 4.9.4-3.8 3.1 1.2 4.8L12 15.3 7.9 17.9l1.2-4.8L5.3 10l4.9-.4z",
};
/** One energy-type disc, e.g. energy("R") for Fire. */
export function energy(t, cls = "") {
  if (!MARKS[t]) return "";
  return `<svg class="pen ${cls}" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><circle class="pe${t}" cx="12" cy="12" r="11"/><path class="pm" d="${MARKS[t]}"/></svg>`;
}
/** A row of discs for a card's types or an attack's cost ("WCC"). */
export const energies = (s, cls = "") => [...(s || "")].map((t) => energy(t, cls)).join("");
