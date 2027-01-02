import { wantsIn, wantsOut } from "./wants.js";
import { withCover } from "./covers.js";
import { slotOut, slotIn, fitGraded } from "./graded.js";
import { fieldHit } from "./search.js";
import { menusFit } from "./controls.js";
import { slotValue } from "./price-sort.js";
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
export const SORT_MODES = { TYPE: "Type", NUMBER: "Set and number", SET: "Set, newest first", NAME: "Name", VALUE: "Price, high first", MANUAL: "My own order" };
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
    this.legal = json.legal || null; // Standard and Expanded lists (TCGdex, from pokemon.com)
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
/** What the filter menus go by, for a card and for one printing (controls.js). */
export const FITS = {
  card: { kind: (c, v) => c.kind === v, sub: (c, v) => c.sub === v, format: (c, v, db) => legalIn(db, c, v) === true },
  print: { set: (p, v) => p.set === v, rarity: (p, v) => p.rarity === v, mark: (p, v) => p.mark === v },
};
export function filterMenus(db) {
  const series = [];
  for (const s of db.sets) { const last = series.at(-1), o = [s.code, s.name + (s.date ? ` (${s.date.slice(0, 4)})` : "")]; if (last?.serie === s.serie) last.opts.push(o); else series.push({ serie: s.serie, label: serieName(s.serie), opts: [o] }); }
  return [
    { k: "set", label: "Set", all: "All sets", groups: series },
    { k: "kind", label: "Card kind", all: "All kinds", opts: Object.entries(KINDS) },
    { k: "rarity", label: "Rarity", all: "All rarities", opts: db.rarities.map((k) => [k, k]) },
    ...(db.legal ? [{ k: "format", label: "Format", all: "Any format", opts: Object.entries(FORMATS).map(([k, F]) => [k, `Legal in ${F.name}`]) }] : []),
    { k: "sub", label: "Stage or kind", all: "All stages", opts: db.subs.map((k) => [k, subName(k)]) },
    { k: "mark", label: "Regulation mark", all: "All marks", opts: db.marks.map((k) => [k, `Mark ${k}`]) },
  ];
}
export function cardMatches(c, f, owned, db) {
  if (f.types?.length && !hasTypes(c, f.types)) return false;
  if (!menusFit(FITS, f, c, c.printings, db)) return false;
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
  const info = (s) => { const p = db.printing(s.id), c = p?.card || null; return { s, p, c, g: GROUPS.indexOf(group(c)), so: p ? db.set.get(p.set)?.order || 0 : 0, v: slotValue(db, s.id) }; };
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

// ---------------------------------------------------------------- the scanner (js/scanner.js)

/** Which copy of a scanned picture to add: Normal, Holo and Reverse Holo share one. Plain copies before stamped and 1st edition ones.
 * foil turns Normal into Holo (else Reverse Holo), and Holo into Reverse Holo where there is no Normal one. */
export function scanPick(ids, foil) {
  const code = (id) => id.split("~").pop(), normal = ids.some((id) => code(id)[0] === "n");
  const order = foil ? (normal ? "hrlmn" : "rlmhn") : "nhrlm";
  const rank = (id) => { const c = code(id), at = order.indexOf(c[0]); return (at < 0 ? 9 : at) + (/^.(\.(u|c99))*$/.test(c) ? 0 : 20); };
  return [...ids].sort((a, b) => rank(a) - rank(b))[0];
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
    ...wantsOut(u),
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
    ...wantsIn(o),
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

// ---------------------------------------------------------------- import (collection lists)
const normNum = (n) => String(n || "").trim().toLowerCase().replace(/^([a-z]*)0+(?=\d)/, "$1");
function index(db) {
  if (db._idx) return db._idx;
  const nums = new Map(), names = new Map();
  for (const c of db.cards) {
    for (const pr of c.printings) {
      const s = db.set.get(pr.set), n = normNum(pr.local);
      nums.set(`${pr.set.toLowerCase()} ${n}`, pr);
      if (s?.abbr) { const k = `${s.abbr.toLowerCase()} ${n}`; if (!nums.has(k)) nums.set(k, pr); }
    }
    // a name several cards share (60 Charizards) names the newest of them
    const prev = names.get(c.lname);
    const newest = (x) => Math.max(...x.printings.map((p) => db.set.get(p.set)?.order || 0));
    if (!prev || newest(c) > newest(prev)) names.set(c.lname, c);
  }
  return (db._idx = { nums, names });
}
/** The printing a set code (or TCGdex set id) and card number name, e.g. ("SVI", "63") or ("sv01", "063"). */
export function findPrinting(db, set, number) {
  if (!set || !number) return null;
  return index(db).nums.get(`${String(set).trim().toLowerCase()} ${normNum(number)}`) || null;
}
/** The card a name names: the newest card with that name, or null. */
export function findCard(db, name) {
  const n = String(name || "").replace(/\{([A-Z])\}/g, (_, t) => TYPES[t] || t).replace(/\s+/g, " ").trim().toLowerCase();
  if (!n) return null;
  const names = index(db).names, e = /^(basic )?(\w+) energy$/.exec(n);
  return names.get(n) || (e && names.get(e[1] ? `${e[2]} energy` : `basic ${e[2]} energy`)) || null;
}
/** A copy's key in a printing: the named version (Reverse Holo, 1st Edition…) or the plain one. */
function versionKey(db, pr, version) {
  const v = String(version || "").trim().toLowerCase();
  const ps = pr.keys.map((k) => db.printing(k));
  if (v) {
    const hit = ps.find((p) => p.version.toLowerCase() === v) || ps.find((p) => p.vcode === v) ||
      (/reverse/.test(v) && ps.find((p) => p.vcode.startsWith("r"))) || (/1st/.test(v) && ps.find((p) => /(^|\.)1(\.|$)/.test(p.vcode))) ||
      (/holo/.test(v) && !/reverse/.test(v) && ps.find((p) => p.vcode.startsWith("h"))) || (/normal|regular|non/.test(v) && ps.find((p) => p.vcode.startsWith("n")));
    if (hit) return hit.key;
  }
  return (ps.find((p) => /^(n|h)(\.(u|c99))*$/.test(p.vcode)) || ps[0]).key;
}
const PROMO_ALIASES = { "pr-sv": "svp", "pr-sw": "swshp", "pr-sm": "smp", "pr-xy": "xyp", "pr-bw": "bwp", "pr-hs": "hgssp", "pr-dpp": "dpp", "pr-np": "np", "pr-mep": "mep", "pr-me": "mep" };
/** One text line: "4 Pikachu ex SSP 57" (Pokémon TCG Live, Limitless), "4 Pikachu ex (SVI 63)", "4x sv01-063", "4 Pikachu ex [SVI]",
 * "1 Charizard BS 4 (1st Edition Holo)" or a name alone. */
export function parsePokemonLine(line, db) {
  const m = /^(\d+)\s*x?\s+(.+)$/i.exec(line) || /^(\d+)x(.+)$/i.exec(line) || [null, "1", line];
  let rest = m[2].trim().replace(/\{([A-Z])\}/g, (_, t) => TYPES[t] || t), version = "";
  const vm = /\s*\(([^()]*(?:holo|edition|normal|reverse|shadowless|unlimited|stamp|staff|prerelease|jumbo)[^()]*)\)\s*$/i.exec(rest);
  if (vm) { version = vm[1]; rest = rest.slice(0, vm.index).trim(); }
  const n = Math.max(1, Math.min(999, parseInt(m[1], 10) || 1));
  const id = /^([a-z0-9.-]+?)-([a-z]*\d+[a-z]*)$/i.exec(rest);
  let pr = id && findPrinting(db, id[1], id[2]);
  if (pr) return { n, pr, version, label: m[2] };
  const tail = /^(.*?)\s*[([]?\s*([A-Za-z][A-Za-z0-9.-]{1,9})\s+([A-Za-z]*\d+[A-Za-z]*)\s*[)\]]?$/.exec(rest);
  if (tail) {
    const code = tail[2].toLowerCase();
    pr = findPrinting(db, PROMO_ALIASES[code] || code, tail[3]);
    const nm = (y) => y.toLowerCase().trim().replace(/^basic (?=\w+ energy$)/, "");
    if (pr && (!tail[1] || nm(pr.card.lname) === nm(tail[1]) || pr.card.lname.startsWith(tail[1].toLowerCase().trim().slice(0, 4)))) return { n, pr, version, label: m[2] };
    // a set and number that name another card: go by the name
    const c = tail[1] && findCard(db, tail[1]);
    if (c) return { n, pr: newestPrinting(db, c), version, label: m[2] };
  }
  const bare = rest.replace(/\s*\[[A-Za-z0-9-]{1,8}\]\s*$/, "").trim();
  const c = findCard(db, bare);
  return { n, pr: c ? newestPrinting(db, c) : null, version, label: m[2] };
}
const newestPrinting = (db, c) => [...c.printings].sort((a, b) => (db.set.get(b.set)?.order || 0) - (db.set.get(a.set)?.order || 0))[0];
export function importPokemonCollection(text, db, parseCsv) {
  const out = { add: {}, unmatched: [], lines: 0, cards: 0 };
  const t = String(text || "").replace(/^\uFEFF/, "").trim();
  if (!t) throw new Error("The list is empty");
  const put = (n, key, label) => { out.lines++; out.cards += n; if (key) out.add[key] = (out.add[key] || 0) + n; else out.unmatched.push({ label, count: n }); };
  const fromRow = (n, { id, name, set, number, version }) => {
    const own = id && db.printing(id);
    if (own) return put(n, own.key, name || id);
    let pr = findPrinting(db, set, number);
    if (!pr && number) { const [a, b] = String(number).split(/\s+/); if (b) pr = findPrinting(db, a, b); } // our own "SVI 63" numbers
    if (!pr && set) { const s = db.sets.find((x) => x.name.toLowerCase() === String(set).trim().toLowerCase()); if (s) pr = findPrinting(db, s.code, number); }
    if (!pr) { const c = findCard(db, name); pr = c && newestPrinting(db, c); }
    put(n, pr ? versionKey(db, pr, version) : null, name || `${set || ""} ${number || ""}`.trim() || "?");
  };
  if (t[0] === "[" || t[0] === "{") {
    let o; try { o = JSON.parse(t); } catch { throw new Error("That JSON couldn't be read"); }
    const list = Array.isArray(o) ? o : Array.isArray(o.cards) ? o.cards : null;
    if (!list) throw new Error("This JSON has no cards in a format The Collector knows");
    for (const r of list.slice(0, 20000)) {
      if (!r || typeof r !== "object") continue;
      fromRow(Math.max(1, Math.min(999, parseInt(r.quantity ?? r.qty ?? r.count, 10) || 1)), { id: typeof r.id === "string" ? r.id : "", name: String(r.name ?? "").trim(), set: r.set, number: r.number, version: r.version ?? r.finish });
    }
    return out;
  }
  const first = t.split(/\r?\n/)[0].toLowerCase();
  if (/[,;\t]/.test(first) && /(name|quantity|qty|count|number)/.test(first)) {
    const rows = parseCsv(t), head = rows[0].map((h) => h.trim().toLowerCase());
    const col = (...ns) => head.findIndex((h) => ns.includes(h));
    const ci = { n: col("quantity", "qty", "count", "amount"), name: col("name", "card name", "card", "product name"), num: col("number", "card number", "collector number", "no."),
      set: col("set", "set name", "set code", "edition", "expansion"), ver: col("version", "finish", "variant", "printing", "foil"), key: col("id") };
    if (ci.name < 0 && ci.num < 0) throw new Error("The file needs a name or card number column");
    for (const r of rows.slice(1, 20001)) {
      const g = (i) => (i >= 0 ? (r[i] || "").trim() : "");
      if (!g(ci.name) && !g(ci.num)) continue;
      fromRow(Math.max(1, parseInt(g(ci.n), 10) || 1), { id: g(ci.key), name: g(ci.name), set: g(ci.set), number: g(ci.num), version: g(ci.ver) });
    }
    return out;
  }
  for (const raw of t.split(/\r?\n/).slice(0, 20000)) {
    const line = raw.trim();
    // Pokémon TCG Live and Limitless headers ("Pokémon: 12", "Trainer: 30", "Total Cards: 60")
    if (!line || /^(pok[eé]mon|trainer|energy|total cards)\s*(\(\d+\))?:?\s*\d*$/i.test(line)) continue;
    const x = parsePokemonLine(line, db);
    put(x.n, x.pr ? versionKey(db, x.pr, x.version) : null, x.label);
  }
  return out;
}
/** A version as a Pokémon TCG Live / Limitless line: "4 Pikachu ex SSP 57". */
export function liveLine(db, key, n) {
  const p = db.printing(key); if (!p) return null;
  const s = db.set.get(p.set);
  return `${n} ${p.card.name} ${(s?.abbr || p.set).toUpperCase().replace(/\s+/g, "")} ${normNum(p.local).toUpperCase()}`;
}

// ---------------------------------------------------------------- decks
// A deck is 60 cards, at most 4 with the same name (basic Energy any number), at most 1 ACE SPEC and 1 Radiant Pokémon,
// one of each Prism Star (◇) card, and at least one Basic Pokémon. Standard and Expanded follow the lists TCGdex keeps
// from pokemon.com (regulation marks for Standard; series and the banned card list for Expanded), sent in cards.json.
export const DECK_SIZE = 60, COPIES = 4;
/** The sets' series, by TCGdex's code. */
const SERIES = { base: "Original series", gym: "Gym", neo: "Neo", lc: "Legendary Collection", ecard: "e-Card", ex: "EX", pop: "POP", dp: "Diamond & Pearl", pl: "Platinum", hgss: "HeartGold & SoulSilver", col: "Call of Legends",
  bw: "Black & White", xy: "XY", sm: "Sun & Moon", swsh: "Sword & Shield", sv: "Scarlet & Violet", me: "Mega Evolution", tk: "Trainer kits", mc: "McDonald's", misc: "Other products" };
export const serieName = (k) => SERIES[k] || k.toUpperCase();
export const FORMATS = { standard: { name: "Standard" }, expanded: { name: "Expanded" } };
export const formatOf = (d) => (FORMATS[d?.format] ? d.format : "standard");
/** The Black & White ACE SPEC cards, whose rarity line doesn't say so (newer ones have the rarity "ACE SPEC Rare"). */
const BW_ACE = new Set(["Computer Search", "Crystal Edge", "Crystal Wall", "Gold Potion", "Dowsing Machine", "Scramble Switch", "G Booster", "G Scope", "Master Ball", "Rock Guard", "Victory Piece", "Life Dew", "Scoop Up Cyclone"]);
export const isBasicEnergy = (c) => c.kind === "E" && c.sub === "Normal";
export const isAceSpec = (c, db) => c.kind === "T" && (c.printings.some((p) => /ACE SPEC/i.test(p.rarity)) || (BW_ACE.has(c.name) && c.printings.some((p) => db.set.get(p.set)?.serie === "bw")));
export const isRadiant = (c) => c.kind === "P" && /^Radiant /.test(c.name);
export const isPrism = (c) => /◇|Prism Star/.test(c.name) || /Prism/.test(c.suffix);
export const isBasicPokemon = (c) => c.kind === "P" && c.sub === "Basic";
/** The name the 4-copy rule goes by: "Professor's Research (Professor Oak)" counts with "Professor's Research". */
export const ruleName = (c) => c.name.replace(/\s*\([^()]*\)\s*$/, "").replace(/[’`]/g, "'").replace(/-(?=(GX|EX|ex|V|VMAX|VSTAR)\b)/, " ").replace(/\s+/g, " ").trim().toLowerCase();

/** The format lists, as sets for quick lookups (from cards.json's "legal"). */
function rules(db, f) {
  const L = db.legal?.[f]; if (!L) return null;
  if (!L._ban) Object.defineProperties(L, { _ban: { value: new Set(L.banCards || []) }, _banSets: { value: new Set(L.banSets || []) } });
  return L;
}
/** true, false or "banned" for one card in a format; null when the data has no lists yet. A Trainer or special Energy
 * also counts when a card of the same name is legal (older wordings of Ultra Ball and the like), as the reprint rule allows. */
export function legalIn(db, c, f) {
  if (isBasicEnergy(c)) return true;
  const L = rules(db, f); if (!L) return null;
  const own = (y) => {
    if (y.printings.some((p) => L._ban.has(`${p.set}-${p.local}`))) return "banned";
    return y.printings.some((p) => !L._banSets.has(p.set) && ((L.series || []).includes(db.set.get(p.set)?.serie) || (L.sets || []).includes(p.set) || (p.mark && (L.marks || []).includes(p.mark))));
  };
  if (c.kind === "P") return own(c);
  if (!L._names) {
    const names = new Map(); // rule name -> "banned" or true, over every Trainer and Energy card
    for (const y of db.cards) if (y.kind !== "P") { const v = own(y); if (v) { const k = y.kind + ruleName(y); if (names.get(k) !== "banned") names.set(k, v); } }
    Object.defineProperty(L, "_names", { value: names });
  }
  return L._names.get(c.kind + ruleName(c)) || false;
}
/** A short line on what a format allows, from the data: "Regulation marks H, I and J" or "Black & White series onwards…". */
export function formatRule(db, f) {
  const L = db.legal?.[f]; if (!L) return "";
  const and = (a) => (a.length > 1 ? `${a.slice(0, -1).join(", ")} and ${a[a.length - 1]}` : a[0] || "");
  if (L.marks?.length) return `Cards with regulation mark ${and(L.marks)} (or a reprint of the same card with one), and basic Energy.`;
  return `Cards from the ${and((L.series || []).map((s) => s.toUpperCase()))} series, minus ${(L.banCards || []).length} banned cards, and basic Energy.`;
}
export function deckCounts(d, db) {
  const out = { P: 0, T: 0, E: 0, total: 0, unknown: 0 };
  for (const [k, n] of Object.entries(d.cards || {})) { const c = db.cardOf(k); out.total += n; if (c) out[c.kind] = (out[c.kind] || 0) + n; else out.unknown += n; }
  return out;
}
/** Plain-language problems with a deck, for the deck page. */
export function deckIssues(d, db) {
  const f = formatOf(d), F = FORMATS[f], issues = [];
  const rows = Object.entries(d.cards || {}).map(([k, n]) => ({ k, n, c: db.cardOf(k) }));
  const cnt = deckCounts(d, db);
  if (cnt.total !== DECK_SIZE) issues.push(`The deck has ${cnt.total} cards; it needs exactly ${DECK_SIZE}.`);
  if (cnt.unknown) issues.push(`${cnt.unknown} cards aren't in the card data, so they can't be checked.`);
  const byName = new Map(), prism = new Map();
  let ace = 0, radiant = 0, basics = 0;
  const bad = new Map();
  for (const { n, c } of rows) {
    if (!c) continue;
    if (!isBasicEnergy(c)) { const k = ruleName(c); const e = byName.get(k) || { name: c.name.replace(/\s*\([^()]*\)\s*$/, ""), n: 0 }; e.n += n; byName.set(k, e); }
    if (isAceSpec(c, db)) ace += n;
    if (isRadiant(c)) radiant += n;
    if (isPrism(c)) prism.set(c.name, (prism.get(c.name) || 0) + n);
    if (isBasicPokemon(c)) basics += n;
    const L = legalIn(db, c, f);
    if (L === "banned") bad.set(c.name, `${c.name} is banned in ${F.name}.`);
    else if (L === false && !bad.has(c.name)) bad.set(c.name, `${c.name} isn't legal in ${F.name}.`);
  }
  for (const e of byName.values()) if (e.n > COPIES) issues.push(`${e.name}: ${e.n} copies (at most ${COPIES} with the same name).`);
  if (ace > 1) issues.push(`${ace} ACE SPEC cards (at most 1 in a deck).`);
  if (radiant > 1) issues.push(`${radiant} Radiant Pokémon (at most 1 in a deck).`);
  for (const [name, n] of prism) if (n > 1) issues.push(`${name}: ${n} copies (Prism Star cards: 1 of each).`);
  if (rows.length && !basics) issues.push("The deck needs at least one Basic Pokémon.");
  issues.push(...bad.values());
  return issues;
}
/** What a deck needs and how many of each you own (any version of the same card counts), by card. */
export function deckNeeds(d, db, own) {
  const by = new Map();
  for (const [k, n] of Object.entries(d.cards || {})) { const c = db.cardOf(k); if (!c) continue; const e = by.get(c.i) || { c, key: k, n: 0 }; e.n += n; by.set(c.i, e); }
  return [...by.values()].map((e) => { const o = Math.min(e.n, own.get(e.c.i) || 0); return { ...e, owned: o, missing: e.n - o }; });
}
const REGULAR = new Set(["Common", "Uncommon", "Rare", "Holo Rare", "Rare Holo", "Double rare", "ACE SPEC Rare", "Radiant Rare", "Holo Rare V", "Holo Rare VMAX", "Holo Rare VSTAR", "Rare Holo EX", "Rare Holo GX", "Rare Holo LV.X", "Rare BREAK", "Rare Prime", "Rare Holo Star", "Rare PRISM", ""]);
/** The version a new deck card uses: the newest regular printing (not a full-art or secret one), plain finish. */
export function deckKey(db, c) {
  const rank = (pr) => (REGULAR.has(pr.rarity) ? 0 : pr.rarity === "Promo" ? 1 : 2);
  const pr = [...c.printings].filter((p) => p.keys.length).sort((a, b) => rank(a) - rank(b) || (db.set.get(b.set)?.order || 0) - (db.set.get(a.set)?.order || 0))[0];
  if (!pr) return c.def;
  return (pr.keys.map((k) => db.printing(k)).find((p) => /^(n|h)(\.(u|c99))*$/.test(p.vcode)) || db.printing(pr.keys[0])).key;
}
const KIND_HEAD = { P: "Pokémon", T: "Trainer", E: "Energy" };
/** The deck as Pokémon TCG Live and Limitless write it: "Pokémon: 12", "4 Pikachu ex SSP 57", …, "Total Cards: 60". */
export function deckText(d, db) {
  const rows = Object.entries(d.cards || {}).map(([k, n]) => ({ k, n, c: db.cardOf(k) })).filter((y) => y.c);
  const parts = ["P", "T", "E"].map((kind) => {
    const r = rows.filter((y) => y.c.kind === kind).sort((a, b) => b.n - a.n || a.c.name.localeCompare(b.c.name));
    return r.length ? `${KIND_HEAD[kind]}: ${r.reduce((a, y) => a + y.n, 0)}\n${r.map((y) => liveLine(db, y.k, y.n)).join("\n")}` : "";
  }).filter(Boolean);
  return `${parts.join("\n\n")}\n\nTotal Cards: ${rows.reduce((a, y) => a + y.n, 0)}`;
}
/** A deck list (Pokémon TCG Live, Limitless, set numbers, or The Collector's own downloads) as deck cards. */
export function importPokemonDeck(text, db, parseCsv) {
  const r = importPokemonCollection(text, db, parseCsv);
  if (!Object.keys(r.add).length) throw new Error("No cards were found in the list");
  return { cards: r.add, unmatched: r.unmatched };
}
