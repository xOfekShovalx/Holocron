// The Collector: "Bling up" for the seven games besides Star Wars (which has its own ranks in logic.js): a deck's cards in their
// best-looking versions. How special a version looks goes by its game's own names for special art and foils, never by price alone.

const has = (v, re) => re.test(String(v || ""));
// Versions nobody can simply buy to dress up a deck (numbered cards, prizes, event and staff stamps): used only where you own one.
const PRIZE = /serial|numbered|champ|winner|finalist|top \d|top players|regional|judge|staff|challenge|cruise|exclusive|celebration pack|event pack|treasure cup|tournament pack|participant|\bCS \d/i;

const MTG_TAGS = { Z: "Serialized", B: "Borderless", W: "Showcase", E: "Extended art", F: "Full art", R: "Retro frame", T: "Textured", G: "Galaxy foil", S: "Surge foil", H: "Halo foil", C: "Confetti foil", N: "Rainbow foil", P: "Promo" };
/** Magic's look codes in version-prices.json (tools/build_mtg.py LOOKS) as the label the set files have. */
export const mtgLook = (codes) => [...String(codes || "")].map((k) => MTG_TAGS[k]).filter(Boolean).join(" ");

const POKE = [[/^(special illustration|hyper|mega hyper|black white|rgb|futuristic)/i, 9], [/^illustration|^pikachu rare|^mega attack/i, 8], [/secret|shiny ultra|shiny rare v/i, 7], [/^ultra rare|full art trainer|^shiny rare|amazing|radiant|legend|prime|lv\.x|classic collection/i, 6]];
/** look: higher looks more special, 0 is a plain version. prize: never suggested unless owned. p is the version as its game's data has it. */
export const LOOKS = {
  mtg: ({ version = "", finish }) => {
    const art = has(version, /borderless|showcase/i) ? 5 : has(version, /extended|full art/i) ? 4 : has(version, /retro/i) ? 3 : 0;
    const shine = finish === "n" || !finish ? 0 : has(version, /textured|galaxy|surge|halo|confetti|rainbow/i) ? 3 : 2;
    return { look: art + shine, prize: has(version, /serialized/i) };
  },
  fab: ({ foil, arts = [] }) => ({ look: ({ G: 8, C: 6, R: 3 }[foil] || 0) + (arts.some((a) => a === "FA" || a === "EA" || a === "AA") ? 1 : 0), prize: false }),
  sorcery: ({ finish, product = "" }) => ({ look: (finish === "f" ? 4 : 0) + (product === "BoxTopper" ? 3 : 0), prize: has(product, /OrganizedPlay|AlphaInvestments|TeamCovenant|StarCityGames|Kickstarter/) }),
  onepiece: ({ version = "", foil }) => ({
    look: has(version, /manga/i) ? 9 : has(version, /\bSP\b|wanted poster/i) ? 8 : has(version, /alternate art/i) ? 7 : has(version, /full art|box topper/i) ? 6 : has(version, /parallel|textured|pirate foil|jolly roger/i) ? 5 : foil ? 2 : 0,
    prize: has(version, PRIZE),
  }),
  // a name in brackets is a stamp: prerelease, staff, a champion's deck, a shop's promo, the oversized cards
  pokemon: ({ version = "", rarity = "", foil }) => ({ look: (POKE.find(([re]) => re.test(rarity))?.[1] || 0) + (foil ? (has(version, /reverse/i) ? 1 : 2) : 0), prize: has(version, /\((?!shadowless|unlimited)/i) }),
  cyberpunk: ({ version = "", foil }) => ({ look: has(version, /iconic/i) ? 9 : has(version, /alternate|art b/i) ? 6 : foil ? 2 : 0, prize: has(version, PRIZE) }),
  lorcana: ({ version = "", foil }) => ({ look: has(version, /iconic/i) ? 10 : has(version, /enchanted/i) ? 9 : has(version, /epic/i) ? 8 : has(version, /alternate art|extended art/i) ? 6 : foil ? 2 : 0, prize: has(version, PRIZE) }),
};
/** What the Bling up window says about each game's order. */
export const LOOK_TEXT = {
  mtg: "borderless and showcase art, then extended and full art, special foils before plain foils (never the numbered Serialized ones)",
  fab: "Gold Foil, then Cold Foil, Rainbow Foil and regular, with full and extended art first",
  sorcery: "foils and box toppers first",
  onepiece: "Manga, then SP, Alternate Art, Full Art, Parallel and foil (never prize cards)",
  pokemon: "special illustrations and hyper rares, then illustration, secret and ultra rares, then holo and reverse holo (never stamped or jumbo cards)",
  cyberpunk: "Iconic, then alternate art and foil (never prize cards)",
  lorcana: "Iconic, then Enchanted, Epic, alternate art and foil (never prize cards)",
};

/**
 * A card's versions for a deck, best-looking first. all: [{key, set, price, look, prize}], now: the version the deck uses. Among
 * equals: the one in use, then the same set, then the cheapest known price, so a suggestion stays within reach.
 */
export function bestFirst(all, now, owned = {}) {
  const at = all.find((v) => v.key === now), cost = (v) => v.price ?? Infinity;
  return all.filter((v) => v.key === now || !v.prize || owned[v.key] > 0).sort((a, b) => b.look - a.look || (b.key === now) - (a.key === now)
    || (b.set === at?.set) - (a.set === at?.set) || (cost(a) === cost(b) ? 0 : cost(a) - cost(b)) || (a.key < b.key ? -1 : 1));
}

/** Where each game's decks keep their cards: one version, lists of versions, and {version: copies}. */
export const PARTS = {
  mtg: { lists: ["commanders"], maps: ["cards", "side"] }, fab: { ones: ["hero"], maps: ["cards", "side"] }, sorcery: { ones: ["avatar"], maps: ["cards"] },
  onepiece: { ones: ["leader"], maps: ["cards"] }, pokemon: { maps: ["cards"] }, cyberpunk: { lists: ["legends"], maps: ["cards", "side"] }, lorcana: { maps: ["cards"] },
};
/** Every version a deck uses with its copies: [[key, n]]. */
export function deckEntries(deck, { ones = [], lists = [], maps = [] }) {
  return [...ones.filter((f) => deck[f]).map((f) => [deck[f], 1]), ...lists.flatMap((f) => (deck[f] || []).map((k) => [k, 1])), ...maps.flatMap((f) => Object.entries(deck[f] || {}))];
}

/**
 * The deck in its best-looking versions. ad: { cardId(key), name(key), versions(key, owned) -> keys, best first }. ownedOnly: the best
 * versions owned go first (copies are shared out across the deck), and cards not owned in any version stay as they were; otherwise the
 * best of all. Returns { deck, changes: [{ name, from: [key], to: [[key, n]] }] }; the deck given isn't touched.
 */
export function blingDeck(deck, parts, ad, owned = {}, ownedOnly = false) {
  const left = { ...owned }, changes = [], res = { ...deck };
  const pick = (key, n) => {
    const vs = ad.versions(key, owned);
    if (!ownedOnly) return [[vs[0] ?? key, n]];
    const got = []; let r = n;
    for (const v of vs) { const k = Math.min(left[v] || 0, r); if (k > 0) { got.push([v, k]); left[v] -= k; r -= k; } if (!r) break; }
    if (r) { const same = got.find((g) => g[0] === key); if (same) same[1] += r; else got.push([key, r]); }
    return got;
  };
  const note = (key, from, to) => {
    const flat = (l) => l.map(([k, n]) => `${k},${n}`).sort().join();
    if (flat(Object.entries(from)) !== flat(to)) changes.push({ name: ad.name(key), from: Object.keys(from), to });
  };
  const one = (key) => { if (!key || ad.cardId(key) == null) return key; const to = pick(key, 1); note(key, { [key]: 1 }, to); return to[0][0]; };
  for (const f of parts.ones || []) if (deck[f]) res[f] = one(deck[f]);
  for (const f of parts.lists || []) if (deck[f]) res[f] = deck[f].map(one);
  for (const f of parts.maps || []) {
    if (!deck[f]) continue;
    const groups = new Map(), now = {};
    for (const [k, n] of Object.entries(deck[f])) {
      const id = ad.cardId(k);
      if (id == null) { now[k] = n; continue; }
      const g = groups.get(id) || { key: k, n: 0, from: {} }; g.n += n; g.from[k] = n; groups.set(id, g);
    }
    for (const g of groups.values()) { const to = pick(g.key, g.n); note(g.key, g.from, to); for (const [k, n] of to) now[k] = (now[k] || 0) + n; }
    res[f] = now;
  }
  return { deck: res, changes };
}

/** "Bling to get": special versions the decks use that you don't own, of cards you do own enough of in some version. entries: deckEntries
 * of all the decks; ad also has look(key). [{ key, n }], by name. */
export function blingToGet(entries, ad, owned = {}) {
  const need = new Map(), perCard = new Map(), have = new Map();
  for (const [k, n] of entries) { const id = ad.cardId(k); if (id == null) continue; need.set(k, (need.get(k) || 0) + n); perCard.set(id, (perCard.get(id) || 0) + n); }
  for (const [k, n] of Object.entries(owned)) { const id = ad.cardId(k); if (id != null) have.set(id, (have.get(id) || 0) + n); }
  return [...need].filter(([k]) => ad.look(k) > 0 && (have.get(ad.cardId(k)) || 0) >= perCard.get(ad.cardId(k)))
    .map(([key, n]) => ({ key, n: n - (owned[key] || 0) })).filter((x) => x.n > 0).sort((a, b) => ad.name(a.key).localeCompare(ad.name(b.key)));
}

/** Every version a deck uses with its copies added up: [{ key, n }], for putting the whole deck in a binder. */
export function wholeDeck(deck, parts) {
  const by = new Map();
  for (const [k, n] of deckEntries(deck, parts)) by.set(k, (by.get(k) || 0) + n);
  return [...by].map(([key, n]) => ({ key, n }));
}

/**
 * One game's side of Bling up, for the window (app.js) and its Shop. db, user, parts are functions, as the data arrives later.
 * versions(card): [{ key, set, price, ...what LOOKS reads }]; about(key): the same for one version, or null.
 */
export function blingSide({ game, db, user, versions, about, short, where, pic, ready = () => true, parts = () => PARTS[game], own, save, deck: current, title = (c) => c.name }) {
  const look = (v) => LOOKS[game](v);
  const list = new Map(); // a card's versions with their looks, kept while the window is open
  const all = (c) => { if (!list.has(c.i)) list.set(c.i, versions(c).map((v) => ({ key: v.key, set: v.set, price: v.price, ...look(v) }))); return list.get(c.i); };
  const ad = {
    cardId: (k) => db().cardOf(k)?.i ?? null, name: (k) => { const c = db().cardOf(k); return c ? title(c) : k; },
    versions: (k, o) => bestFirst(all(db().cardOf(k)), k, o).map((v) => v.key),
    look: (k) => { const v = about(k); return v ? look(v).look : 0; },
  };
  return {
    text: LOOK_TEXT[game], ready, short, where, pic, own, save, deck: current,
    plan: (deck, ownedOnly) => { list.clear(); return blingDeck(deck, parts(deck), ad, own(), ownedOnly); },
    toGet: (decks) => blingToGet(decks.flatMap((d) => deckEntries(d, parts(d))), ad, own()),
    all: (deck) => wholeDeck(deck, parts(deck)),
  };
}
