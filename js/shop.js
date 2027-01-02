// The Collector: the Shop's top panel and the shop links on a card's page, the same in all eight games: Cardmarket and TCGplayer.

const CM = { swu: "StarWarsUnlimited", mtg: "Magic", fab: "FleshAndBlood", sorcery: "Sorcery", onepiece: "OnePiece", pokemon: "Pokemon", cyberpunk: "Cyberpunk", lorcana: "Lorcana" };
// TCGplayer's own names for the games in its search address; a game without one is searched among all of them
const TCG_LINE = { swu: "star-wars-unlimited", mtg: "magic", sorcery: "sorcery-contested-realm", pokemon: "pokemon" };
export const TCG_NAME = { swu: "Star Wars: Unlimited", mtg: "Magic: The Gathering", fab: "Flesh and Blood TCG", sorcery: "Sorcery: Contested Realm", onepiece: "One Piece Card Game", pokemon: "Pokemon", cyberpunk: "Cyberpunk TCG", lorcana: "Disney Lorcana" };
const escAttr = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const out = (href, label, cls = "") => `<a class="btn sec${cls}" href="${escAttr(href)}" target="_blank" rel="noopener noreferrer">${label}</a>`;

/** The game's wants lists on Cardmarket, and TCGplayer's page for a pasted list. */
export const cmWantsUrl = (game) => `https://www.cardmarket.com/en/${CM[game]}/Wants`;
export const TCG_ENTRY = "https://www.tcgplayer.com/massentry";
export const cardmarketUrl = (game, name) => `https://www.cardmarket.com/en/${CM[game]}/Products/Search?searchString=${encodeURIComponent(name)}`;
/** A card on TCGplayer: its own product page when its number there is known, otherwise a search for the name in that game. */
export function tcgplayerUrl(game, name, product) {
  if (/^\d+$/.test(String(product ?? ""))) return `https://www.tcgplayer.com/product/${product}`;
  return `https://www.tcgplayer.com/search/all/product?q=${encodeURIComponent(name)}${TCG_LINE[game] ? `&productLineName=${TCG_LINE[game]}` : ""}`;
}
/** The two shop buttons of a card's page. product: the version's TCGplayer number, if the data has it; tcgName: its name there, if it's another. */
export const cardLinks = (game, name, product, tcgName = name) => out(cardmarketUrl(game, name), "Cardmarket") + out(tcgplayerUrl(game, tcgName, product), "TCGplayer");

/** The Shop's panel: how many cards, both totals (ready-made text), the list to copy and where to paste it. copyTcg: a game whose
 * Cardmarket lines TCGplayer can't read (Pokémon, One Piece) has its own list for TCGplayer. */
export const shopPanel = (game, { count, total, prices, copy, copyTcg, none }) => `<div class="panel"><b>${count} · ${total}</b>
      <div class="small">${prices} Shipping not included.</div>
      <button class="btn mt10" data-act="${copy}" ${none ? "disabled" : ""}>Copy wants list</button>
      <div class="row mt8">${out(cmWantsUrl(game), "Cardmarket", " grow")}${out(TCG_ENTRY, "TCGplayer", " grow")}</div>
      <ol class="small cmsteps"><li>Cardmarket: type a short list name and tap Add list. Open the new list, tap Add Deck List and paste.</li><li>TCGplayer: ${copyTcg ? `<button class="txt inl" data-act="${copyTcg}" ${none ? "disabled" : ""}>copy its own list</button>, ` : ""}pick ${TCG_NAME[game]} under Select Product Line and paste under Items.</li></ol></div>`;

/** One card's price in the Shop, euros over dollars, as in every game. money: the app's own way to write an amount. */
export const priceCell = ([eur, usd], money) => `<span class="p"><b>${money(eur, "EUR")}</b><div class="small">${money(usd, "USD")}</div></span>`;
/** Both shops' totals for cards with copies: list [{ n, price: [eur, usd] }]. A card without a price in one of them counts as nothing there. */
export function bothTotals(list, money) {
  const sum = (i) => list.reduce((a, y) => a + (y.price[i] || 0) * y.n, 0);
  return `~${money(sum(0), "EUR")} · ${money(sum(1), "USD")}`;
}
/** "Bling to get" under the shopping list: rows [{ n, name, line, price, attrs }], nothing when there is none. */
export function blingPanel(rows, { esc, money, plural }) {
  if (!rows.length) return "";
  return `<h3 class="mt10">Bling to get</h3><p class="muted small">Fancy versions your decks use that you don't own yet (you have the card in another version). ${plural(rows.reduce((a, y) => a + y.n, 0), "card")} · ${bothTotals(rows, money)}</p>
      ${rows.map((y) => `<div class="drow"><b class="warn">${y.n}x</b><span class="nm" ${y.attrs}>${esc(y.name)}<br><span class="set">${esc(y.line)}</span></span>${priceCell(y.price, money)}</div>`).join("")}`;
}
