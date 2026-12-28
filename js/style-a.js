// Style A ("Calm") pieces every game's deck page uses, so the eight games look alike: the deck's name as a big title with
// what follows " - " under it, and a row of stat tiles. Colours come from each game's own theme (app.css).

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));

/** Splits "Leader - Subtitle (notes)" into a title and the rest, as deck files name decks. Pure, for tests. */
export function splitDeckName(name) {
  const s = String(name || ""), cut = s.indexOf(" - ");
  return cut > 0 ? [s.slice(0, cut), s.slice(cut + 3)] : [s, ""];
}

/** The deck page's heading: an optional small line above (format), the title, and the subtitle. */
export function deckHead(name, meta = "") {
  const [title, sub] = splitDeckName(name);
  return `<div class="dhead">${meta ? `<div class="muted">${esc(meta)}</div>` : ""}<h1 class="dtitle">${esc(title)}</h1>${sub ? `<div class="dsub">${esc(sub)}</div>` : ""}</div>`;
}

/** Stat tiles: [{label, value (HTML), cls, act}] — a tile with act is a button (e.g. Missing ›). */
export function tiles(list) {
  return `<div class="tiles">${list.filter(Boolean).map((t) => t.act
    ? `<button class="tile" data-act="${esc(t.act)}"><span>${esc(t.label)}</span><b class="${esc(t.cls || "")}">${t.value}</b></button>`
    : `<div class="tile${t.wide ? " dvalue" : ""}"><span>${esc(t.label)}</span><b class="${esc(t.cls || "")}">${t.value}</b></div>`).join("")}</div>`;
}
