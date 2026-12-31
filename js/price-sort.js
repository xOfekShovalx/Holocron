// The Collector: the Cards screen's price order (high to low, low to high), the same in all eight games.
// In a price order every version (printing and finish) of a card is its own tile, so an expensive special version is never hidden
// behind its card's cheap one. It goes by that version's price in the picked source only (Cardmarket euros or TCGplayer dollars)
// and works together with every filter. A version without a price in that source goes to the end, in both directions.

/** The order in use, "high" or "low", or null: the default order, or prices are off. */
export function priceOrder(f, src) {
  return (src === "cm" || src === "tcg") && (f.sort === "high" || f.sort === "low") ? f.sort : null;
}

/** A game's versions in price order; versions at the same price keep their order. Each is { c: card, k: id, p: [eur, usd], .. }. */
export function sortVersions(all, order, src) {
  const at = src === "tcg" ? 1 : 0, priced = all.filter((v) => v.p[at] != null);
  priced.sort(order === "high" ? (a, b) => b.p[at] - a.p[at] : (a, b) => a.p[at] - b.p[at]);
  return priced.concat(all.filter((v) => v.p[at] == null));
}

const sorted = new WeakMap(); // game data -> its last sorted list: sorting (Magic has over 100,000) happens once, not on every redraw
/**
 * What a Cards screen lists. In a price order: { on: true, list: versions }, from all() (the game's every version, read once per db
 * and token), kept when keep(version) says so. Otherwise { on: false, list: cards } as they came.
 */
export function listByPrice(cards, f, src, { db, token = null, all, keep }) {
  const order = priceOrder(f, src);
  if (!order) return { on: false, list: cards };
  let m = sorted.get(db);
  if (!m || m.token !== token) sorted.set(db, m = { token, all: all(), key: "", list: null });
  const key = `${src}:${order}`;
  if (m.key !== key) { m.key = key; m.list = sortVersions(m.all, order, src); }
  return { on: true, list: m.list.filter(keep) };
}

/** One version's tile: its own picture and price, the card's name, and a line saying which version it is. The name and line are
 * plain text; pic, badge and marks are ready-made HTML. */
export function versionTile({ act, id, pic, badge, name, marks = "", line, own }) {
  return `<div class="tile" data-act="${act}" data-id="${escHtml(id)}"><div class="rel">${pic}${badge}</div><div class="nm">${escHtml(name)}${marks}</div><div class="nm vline">${own ? `<span class="ok">own ${own}</span> · ` : ""}${escHtml(line.filter(Boolean).join(" · "))}</div></div>`;
}
const escHtml = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

/** Whether any search or filter is set on a Cards screen. The order is not a filter: "Clear filters" leaves it as it is. */
export function anyFilter(f) {
  return Object.entries(f).some(([k, v]) => k !== "limit" && k !== "sort" && (v instanceof Set ? v.size > 0 : Array.isArray(v) ? v.length > 0 : !!v));
}

const ORDERS = [["", "Sort: default"], ["high", "Price: high to low"], ["low", "Price: low to high"]];
/** The Cards screen's Sort menu (gone while prices are off: every order but the default goes by price) and, with any filter set,
 * "Clear filters". */
export function sortRow(f, src) {
  return {
    sort: src === "off" ? `<span class="grow"></span>` : `<select data-change="cardsSort" aria-label="Sort cards">${ORDERS.map(([k, n]) => `<option value="${k}" ${(f.sort || "") === k ? "selected" : ""}>${n}</option>`).join("")}</select>`,
    clear: anyFilter(f) ? `<button class="txt" data-act="cardsClear">Clear filters</button>` : "",
  };
}

/** One copy's price for a binder in price order: the chosen source's (db.priceSrc, set by the app), else the other one's; no price: -1, last. */
export function slotValue(db, id) {
  const [e, u] = db.price(id);
  return (db.priceSrc === "tcg" ? u ?? e : e ?? u) ?? -1;
}
