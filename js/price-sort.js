// The Collector: the Cards screen's price order (high to low, low to high), the same in all eight games.
// It goes by the price on a card's tile, in the picked source only (Cardmarket euros or TCGplayer dollars), and works together
// with every filter. A card without a price in that source goes to the end, in both directions.

/** The order in use, "high" or "low", or null: the default order, or prices are off. */
export function priceOrder(f, src) {
  return (src === "cm" || src === "tcg") && (f.sort === "high" || f.sort === "low") ? f.sort : null;
}

/** The list in price order (cards at the same price keep their order). priceOf(card) -> [eur, usd]. on: a price order is in use;
 * without one the list comes back as it was. */
export function sortByPrice(list, f, src, priceOf) {
  const order = priceOrder(f, src);
  if (!order) return { on: false, list };
  const at = src === "tcg" ? 1 : 0, priced = [], rest = [];
  for (const c of list) { const p = priceOf(c)[at]; if (p == null) rest.push(c); else priced.push([p, c]); }
  priced.sort(order === "high" ? (a, b) => b[0] - a[0] : (a, b) => a[0] - b[0]);
  return { on: true, list: priced.map((x) => x[1]).concat(rest) };
}

/** Whether any search or filter is set on a Cards screen. The order is not a filter: "Clear filters" leaves it as it is. */
export function anyFilter(f) {
  return Object.entries(f).some(([k, v]) => k !== "limit" && k !== "sort" && (v instanceof Set ? v.size > 0 : Array.isArray(v) ? v.length > 0 : !!v));
}

const ORDERS = [["", "Sort: default"], ["high", "Price: high to low"], ["low", "Price: low to high"]];
/** The row above "Owned only": the Sort menu (gone while prices are off) and, with any filter set, "Clear filters". */
export function sortRow(f, src) {
  const any = anyFilter(f);
  if (src === "off" && !any) return "";
  return `<div class="row mt6 sortrow">${src === "off" ? `<span class="grow"></span>` : `<select data-change="cardsSort" aria-label="Sort cards">${ORDERS.map(([k, n]) => `<option value="${k}" ${(f.sort || "") === k ? "selected" : ""}>${n}</option>`).join("")}</select>`}${any ? `<button class="txt" data-act="cardsClear">Clear filters</button>` : ""}</div>`;
}
