// The Collector: the Cards screen's price filter (highest and lowest price), the same in all eight games.
// It compares the price on a card's tile, in the picked source only (Cardmarket euros or TCGplayer dollars): a dollar price is
// never held against a euro limit. A card without a price in that source is left out while a limit is set, and counted.

/** A typed price in cents, or null when there is no usable number. "1,50" and "1.50" are 1.5; "1,000" and "1.000" are a thousand. */
export function cents(text) {
  let t = String(text ?? "").replace(/[^\d.,]/g, "");
  if (!/\d/.test(t)) return null;
  if (/^[1-9]\d{0,2}([.,]\d{3})+$/.test(t)) t = t.replace(/[.,]/g, "");
  else {
    const at = Math.max(t.lastIndexOf("."), t.lastIndexOf(","));
    if (at >= 0) t = `${t.slice(0, at).replace(/[.,]/g, "") || "0"}.${t.slice(at + 1)}`;
  }
  const v = Math.round(Number(t) * 100);
  return Number.isFinite(v) ? v : null;
}

/** The limits in use as { lo, hi } in cents, or null: nothing typed, or prices are off. Typed the wrong way round, they swap. */
export function priceLimits(f, src) {
  if (src !== "cm" && src !== "tcg") return null;
  const lo = cents(f.lo), hi = cents(f.hi);
  if (lo == null && hi == null) return null;
  return lo != null && hi != null && lo > hi ? { lo: hi, hi: lo } : { lo, hi };
}

/**
 * Cards within the limits, most expensive first (cards at the same price keep their order). priceOf(card) -> [eur, usd].
 * on: a limit is in use; without one the list comes back as it was. unpriced: cards left out for having no price in this source.
 */
export function filterByPrice(list, f, src, priceOf) {
  const lim = priceLimits(f, src);
  if (!lim) return { on: false, list, unpriced: 0 };
  const hits = [];
  let unpriced = 0;
  for (const c of list) {
    const p = priceOf(c)[src === "tcg" ? 1 : 0];
    if (p == null) { unpriced++; continue; }
    const v = Math.round(p * 100);
    if ((lim.lo == null || v >= lim.lo) && (lim.hi == null || v <= lim.hi)) hits.push([v, c]);
  }
  return { on: true, list: hits.sort((a, b) => b[0] - a[0]).map((x) => x[1]), unpriced };
}

/** Whether any search or filter is set on a Cards screen. Prices typed while prices are off don't count: they do nothing. */
export function anyFilter(f, src) {
  return Object.entries(f).some(([k, v]) => {
    if (k === "limit" || ((k === "lo" || k === "hi") && src === "off")) return false;
    return v instanceof Set ? v.size > 0 : Array.isArray(v) ? v.length > 0 : !!v;
  });
}

const escAttr = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
/** The row above "Owned only": the two price boxes (gone while prices are off) and, with any filter set, "Clear filters". */
export function priceRow(f, src) {
  const any = anyFilter(f, src), sign = src === "tcg" ? "$" : "€";
  const box = (k, act, name) => `<label class="pbox"><span aria-hidden="true">${sign}</span><input type="text" inputmode="decimal" maxlength="10" placeholder="${name}" aria-label="${name} price" value="${escAttr(f[k])}" data-input="${act}" autocomplete="off"></label>`;
  if (src === "off" && !any) return "";
  return `<div class="row mt6 pfilter">${src === "off" ? `<span class="grow"></span>` : `${box("hi", "cardsHi", "Highest")}<span class="muted">to</span>${box("lo", "cardsLo", "Lowest")}`}${any ? `<button class="txt" data-act="cardsClear">Clear filters</button>` : ""}</div>`;
}
/** What the card count adds while a limit is set: how many cards were left out for having no price. */
export function unpricedNote(r, src) {
  return r.unpriced ? ` · ${r.unpriced.toLocaleString("en")} without a ${src === "tcg" ? "$" : "€"} price` : "";
}
