// Holocron web app: UI. State lives in S; every change calls render().
import {
  CardDb, toCsv, fileName, binderRows, deckRows, listFile, downloadItems, deckNeeds, SWU_FORMATS, swuFormat, leaderPool, ASPECTS, COLOR_NAMES, SORT_MODES, FITS, filterMenus, swuFits, realCost, deckIssues, curve, sum, merged, sortSlots, layoutSlots, moveSlot,
  aspectLabel, importSwuCollection, ownedMap, missingFor, toAdd, blingUp, blingNeeds, shownCards, wantsList, deckExport, deckImport, deckImportAny, decodeUser,
} from "./logic.js";
import * as store from "./store.js";
import { ICON } from "./icons.js";
import { coverClass, coverOf, coverPicker } from "./covers.js";
import { redraw, steady, patchHome, swap } from "./redraw.js";
import { installWish } from "./wish.js";
import { keepWants } from "./wants.js";
import { rowTools, listTip, edgeScroll } from "./binder-list.js";
import { dropIndex, pullLimits } from "./row-drag.js";
import { completion, mostValuable, allSlots, byProgress } from "./collection.js";
import { fieldHit, SWU_SEARCH_FIELDS } from "./search.js";
import { listByPrice, versionTile } from "./price-sort.js";
import { blingPanel, bothTotals, cardLinks, priceCell, shopPanel } from "./shop.js";
import { byFormat } from "./starters.js";
import { wholeDeck } from "./bling.js";
import { binderControls, cardsControls, filtersPanel, dropFilter, addCardsModal, formatChips, menusFor, menusOn } from "./controls.js";
import { GRADERS, GRADES, gradedOf, gradeBadge, gradeLabel, fitGraded, cleanGrade, gradeTag } from "./graded.js";
import { install as installMtg } from "./mtg.js";
import { install as installFab } from "./fab.js";
import { install as installSorcery } from "./sorcery.js";
import { install as installOnePiece } from "./onepiece.js";
import { install as installPokemon } from "./pokemon.js";
import { install as installCyberpunk } from "./cyberpunk.js";
import { install as installLorcana } from "./lorcana.js";
import { install as installOffline } from "./offline.js";
import { install as installScanner, pickId, versionOf } from "./scanner.js";
import { install as installSync } from "./sync.js";
import { linkPlan, linkText, asCollection, GAME_NAMES as LINK_GAMES } from "./links.js";
import { backSteps, depth, topLayer } from "./back.js";
import { importName, nameFromText, nameImport } from "./binder-name.js";

// Clickjacking guard: GitHub Pages can't send a frame-ancestors header, and a meta CSP can't carry it,
// so when another site loads The Collector inside a frame the app hides itself and offers a link instead.
if (window.top !== window.self) {
  document.documentElement.classList.add("framed");
  const a = document.createElement("a");
  a.href = location.href; a.target = "_top"; a.rel = "noopener"; a.className = "framed-msg";
  a.textContent = "Open The Collector in its own window";
  document.body.appendChild(a);
}

// The opening video lives in js/intro.js, a plain script that runs before this module (so it shows at once).

const $ = (s, r = document) => r.querySelector(s);
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const money = (v, cur) => (v == null ? "–" : (cur === "EUR" ? "€" : "$") + v.toFixed(2));
const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
const newId = () => Date.now() * 1000 + Math.floor(Math.random() * 1000);

// a fresh Star Wars Cards-tab search and filters and deck list search (switching games starts from these)
function newSwuCards() { return { q: "", set: "", cols: [], type: "", rarity: "", owned: false, sort: "", limit: 60 }; }
function newSwuDecks() { return { q: "", aspects: new Set(), status: null, filters: false }; }
const S = {
  db: null, user: { binders: [], decks: [] }, needsSetup: false,
  tab: "cards", view: null, modal: null, menu: null,
  cards: newSwuCards(),
  decks: newSwuDecks(),
  shop: null, prefs: { deckVisual: false, prices: true, priceSrc: "cm", tipHidden: false, target: null, mtarget: null, mset: "" },
  game: "swu",
};
const isMtg = () => S.game === "mtg";
/** Picking another game clears every game's search and filters, so nothing from before carries over. */
function resetFilters() {
  S.cards = newSwuCards(); S.decks = newSwuDecks();
  for (const g of [M, FB, SO, OP, PK, CY, LO]) g?.resetFilters?.();
}
/** The other games' modules (Star Wars is built into this file). */
const side = () => (S.game === "mtg" ? M : S.game === "fab" ? FB : S.game === "sorcery" ? SO : S.game === "onepiece" ? OP : S.game === "pokemon" ? PK : S.game === "cyberpunk" ? CY : S.game === "lorcana" ? LO : null);
/** The search and filters of the Cards screen that's open. */
const cardFilters = () => side()?.cards() || S.cards;
const GAME_NAMES = { swu: "Star Wars", mtg: "Magic", fab: "Flesh and Blood", sorcery: "Sorcery", onepiece: "One Piece", pokemon: "Pokémon", cyberpunk: "Cyberpunk", lorcana: "Lorcana" };
const GAME_FULL = { swu: "Star Wars: Unlimited", mtg: "Magic: The Gathering", fab: "Flesh and Blood", sorcery: "Sorcery: Contested Realm", onepiece: "One Piece Card Game", pokemon: "Pokémon Trading Card Game", cyberpunk: "Cyberpunk TCG", lorcana: "Disney Lorcana TCG" };
/** The welcome screen: one tile per game, with a well-known card picture and the game's official logo (logos/, Ofek's
 * choice; the written name shows until a logo has loaded, and if it can't). */
const HOME_GAMES = [
  { g: "swu", name: "Star Wars", sub: "Unlimited", key: "user", pic: "https://cdn.swu-db.com/images/cards/SOR/087.png", alt: "Darth Vader" },
  { g: "mtg", name: "Magic", sub: "The Gathering", key: "mtg-user", pic: "https://cards.scryfall.io/normal/front/c/4/c4300d24-1cae-4dd5-be7e-38cc677cf5bd.jpg?1783948661", alt: "Sol Ring" },
  { g: "fab", name: "Flesh and Blood", sub: "", key: "fab-user", pic: "https://legendstory-production-s3-public.s3.amazonaws.com/media/cards/large/1HP138.webp", alt: "Dorinthea Ironsong" },
  { g: "sorcery", name: "Sorcery", sub: "Contested Realm", key: "sorcery-user", pic: "https://xofekshovalx.github.io/collector-sorcery-images/img/005-adtonitum-b-s.webp", alt: "Adtonitum" },
  { g: "onepiece", name: "One Piece", sub: "Card Game", key: "onepiece-user", pic: "https://tcgplayer-cdn.tcgplayer.com/product/453505_in_1000x1000.jpg", alt: "Trafalgar Law" },
  { g: "pokemon", name: "Pokémon", sub: "Trading Card Game", key: "pokemon-user", pic: "https://assets.tcgdex.net/en/base/base1/4/high.webp", alt: "Charizard" },
  { g: "cyberpunk", name: "Cyberpunk", sub: "Trading Card Game", key: "cyberpunk-user", pic: "https://tcgplayer-cdn.tcgplayer.com/product/715055_in_1000x1000.jpg", alt: "Johnny Silverhand" },
  { g: "lorcana", name: "Lorcana", sub: "Trading Card Game", key: "lorcana-user", pic: "https://tcgplayer-cdn.tcgplayer.com/product/492708_in_1000x1000.jpg", alt: "Stitch - Rock Star" },
];
const HOME_ON = true;
/** Each game's logo file in logos/ (One Piece's and Cyberpunk's come from their publishers as WebP pictures;
 * Lorcana's is our own lettering of the name, not the game's logo). */
const logoSrc = (g) => `logos/${g}.${{ onepiece: "webp", cyberpunk: "webp", lorcana: "svg" }[g] || "png"}`;
const GAME_COLOURS = { swu: "#0b1220", mtg: "#1a120c", fab: "#160d0e", sorcery: "#14110b", onepiece: "#0e1420", pokemon: "#0f1a33", cyberpunk: "#0d0d10", lorcana: "#160b2e" };
const owned = () => ownedMap(S.user);
const ownedOfIdentity = (c, o = owned()) => S.db.printings(c).reduce((a, p) => a + (o[p.id] || 0), 0);

// ------------------------------------------------------------ saving

async function commit(user, snapReason, draw = true) {
  if (snapReason) await store.snapshot(S.user, snapReason);
  S.user = user;
  if (draw) render();
  try { await store.saveUser(user); SY.changed("swu"); } catch (e) { toast(store.notSaved(e)); }
}
const resort = (b) => (b.sort === "MANUAL" ? b : { ...b, slots: sortSlots(b.slots, b.sort, S.db) });
const editBinder = (id, fn) => commit({ ...S.user, binders: S.user.binders.map((b) => (b.id === id ? resort(fn(b)) : b)) });
const editDeck = (id, fn) => commit({ ...S.user, decks: S.user.decks.map((d) => (d.id === id ? fn(d) : d)) });

function addToBinder(binderId, cardId, delta, user = S.user) {
  return {
    ...user, binders: user.binders.map((b) => {
      if (b.id !== binderId) return b;
      const ex = b.slots.find((s) => s.id === cardId);
      let slots = b.slots;
      if (!ex && delta > 0) slots = [...slots, { id: cardId, qty: delta, pos: Math.max(-1, ...slots.map((s) => s.pos)) + 1 }];
      else if (ex && ex.qty + delta <= 0) slots = slots.filter((s) => s.id !== cardId);
      else if (ex) slots = slots.map((s) => (s.id === cardId ? fitGraded({ ...s, qty: s.qty + delta }) : s));
      return resort({ ...b, slots });
    }),
  };
}

function targetBinder() {
  const bs = S.user.binders;
  return bs.find((b) => b.id === S.prefs.target) || bs.find((b) => !b.trade) || bs[0] || null;
}
function ensureBinder() {
  let b = targetBinder();
  if (!b) { b = { id: newId(), name: "My collection", trade: false, sort: "SET", slots: [] }; S.user = { ...S.user, binders: [b] }; }
  return b;
}

// ------------------------------------------------------------ small UI helpers

let toastT;
function toast(msg) { const t = $("#toast"); t.textContent = msg; t.classList.add("on"); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove("on"), Math.max(2600, msg.length * 60)); }

function cardImg(c, { play = false, effects = true, cls = "" } = {}) {
  if (!c) return `<div class="cimg ${cls}"></div>`;
  const foil = effects && c.foil ? "foil" : "";
  return `<div class="cimg ${c.landscape ? "land" : ""} ${foil} ${play ? "play" : ""} ${cls}"><img loading="lazy" decoding="async" ${picSrc(c.image, play)} alt="${esc(c.fullName)}"><span class="alt">${esc(c.fullName)}</span></div>`;
}
// official aspect icons (fetched into aspects/ when the site deploys); the coloured dot shows if one is missing
const aspectIcon = (a) => (ASPECTS.includes(a) ? `<span class="aic"><img src="aspects/${a.toLowerCase()}.png" alt="${a}" title="${a}"><i class="dot d-${a}"></i></span>` : `<i class="dot d-${esc(a)}" title="${esc(a)}"></i>`);
const dots = (as) => `<span class="dots">${as.map(aspectIcon).join("")}</span>`;
const cardSort = (a, b) => S.db.order(a, b);
/** "Show prices" switch on deck pages (both games; off by default, remembered on this device). */
const PRICE_SOURCES = [["off", "Prices off"], ["cm", "Cardmarket €"], ["tcg", "TCGplayer $"]];
// euroOnly: a game whose prices come from Cardmarket alone would offer no TCGplayer choice (every game has both now)
const priceSwitch = (euroOnly = false) => {
  const cur = euroOnly && S.prefs.priceSrc === "tcg" ? "cm" : S.prefs.priceSrc;
  const list = euroOnly ? PRICE_SOURCES.filter(([k]) => k !== "tcg") : PRICE_SOURCES;
  return `<select class="psrc" data-change="priceSrc" aria-label="Prices">${list.map(([k, n]) => `<option value="${k}" ${cur === k ? "selected" : ""}>${n}</option>`).join("")}</select>`;
};
/** A total in the chosen price source (both when prices are off). */
const totalText = (eur, usd, approx = "") => (S.prefs.priceSrc === "tcg" ? approx + money(usd, "USD") : S.prefs.priceSrc === "cm" ? approx + money(eur, "EUR") : `${approx}${money(eur, "EUR")} · ${money(usd, "USD")}`);
/** One copy's price for a deck line: Cardmarket EUR (≈ when the Cardmarket match is an estimate), else TCGplayer USD. */
/** One copy's price in the chosen source; when that source has none, the other one's (≈ marks an estimated Cardmarket price). */
const priceTag = (eur, usd, approx = false) => {
  const e = eur != null ? (approx ? "≈" : "") + money(eur, "EUR") : null, u = usd != null ? money(usd, "USD") : null;
  return (S.prefs.priceSrc === "tcg" ? u ?? e : e ?? u) ?? "–";
};
// ------------------------------------------------------------ binder value history (kept on this device, one entry a day)
S.hist = { swu: {}, mtg: {}, fab: {}, sorcery: {}, onepiece: {}, pokemon: {}, cyberpunk: {}, lorcana: {} };
const today = () => new Date().toLocaleDateString("en-CA");
function recordValue(game, id, eur, usd) {
  const h = (S.hist[game] ||= {}), list = (h[id] ||= []), d = today(), e = Math.round(eur * 100) / 100, u = Math.round(usd * 100) / 100;
  const last = list[list.length - 1];
  if (last && last[0] === d) { if (last[1] === e && last[2] === u) return; last[1] = e; last[2] = u; } else list.push([d, e, u]);
  if (list.length > 400) list.splice(0, list.length - 400);
  store.setPref("hist:" + game, h).catch(() => {});
}
/** A small line of a binder's value over time, in the chosen price source (€ when prices are off). */
function valueChart(game, id) {
  const pts = S.hist[game]?.[id] || [];
  if (pts.length < 2) return `<p class="small m4">Value history starts today; the chart fills in from tomorrow.</p>`;
  const k = S.prefs.priceSrc === "tcg" ? 2 : 1, cur = k === 2 ? "USD" : "EUR", vs = pts.map((p) => p[k] || 0);
  const lo = Math.min(...vs), hi = Math.max(...vs), W = 300, H = 56, span = hi - lo || 1;
  const xy = vs.map((v, i) => `${((i / (vs.length - 1)) * W).toFixed(1)},${(H - 4 - ((v - lo) / span) * (H - 8)).toFixed(1)}`).join(" ");
  const diff = vs[vs.length - 1] - vs[0];
  return `<div class="vhist"><svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Binder value from ${esc(pts[0][0])} to today"><polyline class="vline" points="${xy}"/></svg>
    <div class="row small"><span>${esc(pts[0][0])}</span><span class="grow"></span><span class="${diff >= 0 ? "ok" : "bad"}">${diff >= 0 ? "+" : "−"}${money(Math.abs(diff), cur)}</span><span>now ${money(vs[vs.length - 1], cur)}</span></div></div>`;
}
const swuUsd = (c) => (c.foil ? c.usdFoil ?? c.usd : c.usd ?? c.usdFoil);
const swuPrice = (c) => { const e = S.db.eur(c); return priceTag(e, swuUsd(c), e != null && !S.db.eurExact(c)); };
/** The price badge centred at the bottom of a card picture (inside a positioned box), when Show prices is on. */
const priceBadge = (text) => (S.prefs.prices ? `<span class="pbadge">${text}</span>` : "");

// images fade in when loaded; foil sweeps start only then
document.addEventListener("load", (e) => { if (e.target.tagName === "IMG") e.target.parentElement?.classList.add("ready"); }, true);

// ------------------------------------------------------------ lighter pictures on a slow connection (every game)

/** The light version of a card picture: Scryfall's own small picture for Magic, otherwise a ~300 px WebP made by wsrv.nl
 * (the image service offline saving already uses). */
const liteUrl = (u) => (u.includes("cards.scryfall.io/normal/") ? u.replace("/normal/", "/small/") : u.includes("assets.tcgdex.net/") ? u.replace("/high.webp", "/low.webp") : `https://wsrv.nl/?url=${encodeURIComponent(u)}&w=300&h=300&fit=inside&output=webp&q=70`);
/** The src attribute(s) for a tile picture: with Lighter pictures on, only the light picture (Ofek's pick: downloading both was
 * slower on a hotspot); data-full is the fallback if the light one fails. Card pages (play) and One Piece's 200 px tiles stay full. */
function picSrc(u, play = false) {
  return S.lite && !play && u && !u.includes("_200w") ? `src="${esc(liteUrl(u))}" data-full="${esc(u)}"` : `src="${esc(u)}"`;
}
/** The gear menu item that turns Lighter pictures first on or off (same in every game). */
const liteItem = () => [S.lite ? "Lighter pictures: on" : "Lighter pictures: off", "liteToggle"];

let liteTimer = null;
/** Switch to lighter pictures for this visit, with a short notice (Ofek's pick; pictures already loaded in full are reused). */
function liteSwitch() {
  if (S.lite != null || S.liteAsked) return;
  S.liteAsked = true; S.lite = true; rerenderKeepFocus();
  toast("Slow connection: showing lighter pictures. Open a card for its full picture, or switch back in the gear menu.");
}
// "Keep watching" (Ofek's pick, Dec 22): the browser's guess at the connection type is ignored (Chrome on Android calls mobile data
// "3G" even when it is fine). Instead the time each card picture actually takes is measured, on the first screen and while
// scrolling: when the middle one of the last 8 took more than 3 seconds, pictures really are slow. Data Saver still switches at once.
const LITE_SAMPLES = 8, LITE_SLOW_MS = 3000;
const picTimes = [];
const isCardPicture = (u) => !/\/(logos|icons|aspects|media)\//.test(u) && !/\.(svg|mp4)(\?|$)/.test(u);
function notePictureTime(ms) {
  if (S.home || S.lite != null || S.liteAsked) return;
  picTimes.push(ms);
  if (picTimes.length > LITE_SAMPLES) picTimes.shift();
  if (picTimes.length === LITE_SAMPLES && [...picTimes].sort((a, b) => a - b)[LITE_SAMPLES / 2] > LITE_SLOW_MS) liteSwitch();
}
try {
  new PerformanceObserver((list) => {
    for (const e of list.getEntries()) if (e.initiatorType === "img" && isCardPicture(e.name)) notePictureTime(e.duration);
  }).observe({ type: "resource" });
  performance.addEventListener?.("resourcetimingbufferfull", () => performance.clearResourceTimings());
} catch { /* an old browser: only the stall check below */ }
/** Data Saver switches at once; otherwise pictures that never arrive (a stalled connection gives no timings) are caught here:
 * half or more of the pictures on screen, at least 4, still missing 10 seconds after the screen was drawn. */
function watchSlowPictures() {
  if (S.home || S.lite != null || S.liteAsked) return;
  if (navigator.connection?.saveData) { liteSwitch(); return; }
  clearTimeout(liteTimer);
  liteTimer = setTimeout(() => {
    if (S.home || S.lite != null || S.liteAsked || S.modal) return;
    const vh = innerHeight;
    const seen = [...document.querySelectorAll("#main .mimg img, #main .cimg img")].filter((im) => { const r = im.getBoundingClientRect(); return r.bottom > 0 && r.top < vh; });
    const waiting = seen.filter((im) => !im.complete).length;
    if (waiting >= 4 && waiting * 2 >= seen.length) liteSwitch();
  }, 10000);
}
const LITE_ACTIONS = {
  // for this visit only (Ofek: a good connection shouldn't keep getting lighter pictures); the next start is full again
  liteToggle: () => { closeMenu(); S.lite = !S.lite; S.liteAsked = true; render(); toast(S.lite ? "Lighter pictures for this visit. Open a card to see its full picture." : "Full pictures"); },
};
document.addEventListener("error", (e) => {
  const im = e.target; if (im.tagName !== "IMG") return;
  if (im.dataset.full) { const full = im.dataset.full; delete im.dataset.full; im.src = full; return; } // light picture failed: load the full one
  im.parentElement?.classList.add("noimg");
}, true);

// ------------------------------------------------------------ render

let BACK = null; // the Back button's steps, set up at the end of this file
function render() {
  BACK?.changed();
  if (dragging) { drawAfter = true; return; } // prices or a sync arriving mid-drag wait until the finger lets go
  const main = $("#main");
  // the fade is for a new page only, which puts the class back below. Left on, every redraw of the same page (prices or a sync
  // arriving) made new elements that started the fade again: the page went black for a moment.
  main.classList.remove("pagein");
  document.body.classList.toggle("home", !!S.home);
  if (S.home) {
    const tg = S.home === "tree" ? S.tree?.g : null; // inside a game's main binder: that game's colours, as on its Binders tab
    for (const [c, gg] of [["mtg", "mtg"], ["fnb", "fab"], ["sor", "sorcery"], ["opc", "onepiece"], ["pkm", "pokemon"], ["cyb", "cyberpunk"], ["lor", "lorcana"]]) document.body.classList.toggle(c, tg === gg);
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", GAME_COLOURS.swu);
    $("#nav").hidden = true;
    const k = S.home === "tree" ? "tree" : "home", keep = main.dataset.key === k ? main.scrollTop : 0;
    if (k === "tree") main.innerHTML = viewTree(); else drawHome(main);
    main.dataset.key = k; main.scrollTop = keep; freeBar();
    renderModal(); renderMenu();
    return;
  }
  const other = side(), g = S.game;
  document.body.classList.toggle("mtg", g === "mtg");
  document.body.classList.toggle("fnb", g === "fab");
  document.body.classList.toggle("sor", g === "sorcery");
  document.body.classList.toggle("opc", g === "onepiece");
  document.body.classList.toggle("pkm", g === "pokemon");
  document.body.classList.toggle("cyb", g === "cyberpunk");
  document.body.classList.toggle("lor", g === "lorcana");
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", GAME_COLOURS[g]);
  const gb = $("#gname"); if (gb && gb.dataset.g !== g) { gb.dataset.g = g; setGameButton(gb, g); }
  $("#nav").hidden = g === "mtg" ? !S.m.db : g === "fab" ? !S.f.db : g === "sorcery" ? !S.r.db : g === "onepiece" ? !S.o.db : g === "pokemon" ? !S.pk.db : g === "cyberpunk" ? !S.cy.db : g === "lorcana" ? !S.lc.db : S.needsSetup || !S.db;
  document.querySelectorAll("#nav button").forEach((b) => {
    b.classList.toggle("on", b.dataset.tab === S.tab && !S.view);
    b.hidden = !!other?.tabs && !other.tabs.includes(b.dataset.tab);
  });
  if (!other && !S.db) { // Star Wars data still loading (the welcome screen shows first)
    if (main.dataset.key !== "loading") { main.innerHTML = S.swuErr ? `<div class="loading"><p>Couldn't load the card data. Check your connection and try again. (${esc(S.swuErr)})</p><button class="btn" data-act="retryLoad">Try again</button></div>` : `<p class="loading" id="loading">Loading cards…</p>`; main.dataset.key = "loading"; }
    return;
  }
  const scroll = main.scrollTop;
  if (S.view?.type === "sync") { swap(main, viewSync(), main.dataset.key === "sync"); main.dataset.key = "sync"; applySizes?.(main); renderMenu(); return renderModal(); }
  if (S.view?.type === "collection") {
    const k = g + ":collection";
    main.innerHTML = viewCollection();
    if (main.dataset.key === k) main.scrollTop = scroll; else { main.scrollTop = 0; showBar(true); main.classList.remove("pagein"); void main.offsetWidth; main.classList.add("pagein"); }
    main.dataset.key = k; applySizes(main); renderModal(); renderMenu();
    return;
  }
  const wishPage = S.view?.type === "wish" && (!other || $("#nav").hidden === false) ? WISH.view() : null; // every game
  if (S.view?.type === "wish" && !wishPage) S.view = null; // deleted, here or on another device
  const key = other ? g + ":" + other.key() : S.needsSetup ? "welcome" : S.view ? `${S.view.type}:${S.view.id ?? ""}` : S.tab;
  // Style A: a big page title on the main tabs (the Shop has its own heading)
  // (Binders tabs and the other games' Decks tabs have their own heading, styled the same way in app.css)
  const ptitle = !S.view && (other || !S.needsSetup) && (S.tab === "cards" || (S.tab === "decks" && !other))
    ? `<div class="row ptrow"><h1 class="ptitle grow">${PAGE_TITLES[S.tab]}</h1>${S.tab === "cards" && scanGame() ? SCAN_BTN : ""}</div>` : "";
  redraw(main, ptitle + (wishPage ?? (other ? other.main() : S.needsSetup ? viewWelcome() : S.view ? VIEWS[S.view.type]() : TABS[S.tab]())), main.dataset.key === key);
  if (main.dataset.key === key) main.scrollTop = scroll; else { main.scrollTop = 0; showBar(true); main.classList.remove("pagein"); void main.offsetWidth; main.classList.add("pagein"); }
  main.dataset.key = key;
  applySizes(main);
  freeBar(); // a page that got shorter (a deleted binder) may have nothing left to scroll
  renderModal();
  renderMenu();
  watchSlowPictures();
}
let homePage = null; // the home screen's elements, kept while another page shows, so its pictures are there at once on the way back
/** Draws the home screen without touching the pictures it already has (index.html carries the first copy of it). */
function drawHome(main) {
  const html = viewHome();
  if (main.dataset.key !== "home") {
    if (homePage) { steady(homePage); main.replaceChildren(homePage); } else main.innerHTML = html;
  }
  if (!patchHome(main, html)) main.innerHTML = html;
  homePage = main.querySelector(".home-wrap");
}
/** The header's game button shows the game's own logo; if the logo file can't load, its name shows instead. */
function setGameButton(gb, g) {
  gb.classList.remove("nologo");
  gb.setAttribute("aria-label", `Choose game, now ${GAME_NAMES[g]}`);
  gb.innerHTML = `<img class="glogo" src="${logoSrc(g)}" alt="" decoding="async"><span class="gtext">${esc(GAME_NAMES[g])}</span> <span class="gdown">${ICON.down}</span>`;
  gb.querySelector("img").addEventListener("error", () => gb.classList.add("nologo"), { once: true });
}
// CSP forbids inline style attributes, so sizes are set through the DOM
/** What "Save for offline" keeps for Star Wars cards: front and back pictures (the card data is always kept). */
function swuSpec(key, name, ids) {
  const pics = new Set();
  for (const id of ids) { const c = id && S.db.byId.get(id); if (!c) continue; pics.add(c.image); if (c.backImage) pics.add(c.backImage); }
  return { key, name, pics: [...pics], data: [] };
}
function applySizes(root) {
  root.querySelectorAll("[data-h]").forEach((e) => { e.style.height = e.dataset.h + "%"; });
  root.querySelectorAll("[data-w]").forEach((e) => { e.style.width = e.dataset.w + "%"; });
}

// ------------------------------------------------------------ home (choose a game)

/** How many cards each game's binders hold, read from this device's saved data without loading any card data. */
async function loadHomeCounts() {
  const out = {};
  for (const h of HOME_GAMES) {
    try { const o = JSON.parse((await store.loadText(h.key)) || "null"); out[h.g] = (o?.binders || []).reduce((a, b) => a + (b.slots || []).reduce((x, s) => x + (Number(s.qty) || 0), 0), 0); }
    catch { out[h.g] = null; }
  }
  S.homeCounts = out;
  if (S.home) render();
  window.dispatchEvent(new Event("collector-home")); // the opening (js/intro.js) may uncover the home screen now
}
function viewHome() {
  const n = S.homeCounts || {};
  return `<div class="home-wrap"><p class="home-q">Which game today?</p><div class="home-grid">${HOME_GAMES.map((h) => {
    const last = h.g === S.game, c = n[h.g];
    return `<button class="home-tile ht-${h.g} ${last ? "last" : ""}" data-act="pickGame" data-g="${h.g}" aria-label="${esc(h.name)}${last ? ", last used" : ""}">
      <span class="home-pic"><img src="${esc(h.pic)}" alt="" decoding="async"></span>
      <span class="home-cap"><span class="home-logo"><img src="${logoSrc(h.g)}" alt="${esc(h.name)}" decoding="async"></span><b>${esc(h.name)}</b>${h.sub ? `<span class="home-sub">${esc(h.sub)}</span>` : ""}
        <span class="home-foot">${last ? `<span class="home-last">Last used</span>` : ""}<span class="home-n">${c == null ? "" : c ? plural(c, "card") : "No cards yet"}</span></span></span></button>`;
  }).join("")}</div>
  <button class="btn sec home-all" data-act="openTree">All my binders</button>
  <p class="small home-note">Card pictures and logos belong to their publishers. Tap "The Collector" at the top to come back here.</p></div>`;
}

// ------------------------------------------------------------ All my binders: every game, then its binders, then their cards

/** Each game's module (Star Wars lives in this file). */
const MODS = () => ({ mtg: M, fab: FB, sorcery: SO, onepiece: OP, pokemon: PK, cyberpunk: CY, lorcana: LO });
/** A game's card data and binders in the Collection page's shape, or null while they load (loading starts here). */
function treeGame(g) {
  if (g === "swu") return S.db ? swuCollection() : null;
  const m = MODS()[g];
  const a = m?.collection?.();
  if (!a && m?.load) m.load().then(() => { if (S.home === "tree") render(); });
  return a || null;
}
/** Binders saved for each game, read straight from this device's saved data (no card data needed). */
async function loadTreeSaved() {
  const out = {};
  for (const h of HOME_GAMES) {
    try { const o = JSON.parse((await store.loadText(h.key)) || "null"); out[h.g] = (o?.binders || []).map((b) => ({ id: Number(b.id), name: String(b.name || "Binder").slice(0, 60), trade: !!b.trade, n: (b.slots || []).reduce((x, y) => x + (Number(y.qty) || 0), 0) })); }
    catch { out[h.g] = []; }
  }
  S.treeSaved = out;
  if (S.home === "tree") render();
  // a new person: nothing in any game yet, so ask which game to start with (Ofek's idea), once per visit
  if (S.home === "tree" && !S.treeAsked && !S.modal && HOME_GAMES.every((h) => !(out[h.g] || []).some((b) => b.n))) {
    S.treeAsked = true; S.modal = { kind: "treePick" }; renderModal();
  }
}
/** Value of some binder slots in the chosen currency, or "" with prices off or while they load. */
function treeValue(a, slots) {
  if (S.prefs.priceSrc === "off" || !a) return "";
  const ready = a.need(slots.map((x) => x.id));
  let eur = 0, usd = 0;
  for (const x of slots) { const [e, u] = a.price(x.id); eur += (e || 0) * x.qty; usd += (u || 0) * x.qty; }
  return ready ? totalText(eur, usd) : "";
}
/** All my binders: one main binder per game (its cover is the game's picture and logo); inside, that game's whole collection,
 * binder by binder, as list rows (Ofek's choice). */
function viewTree() {
  const t = S.tree ||= { g: null }, saved = S.treeSaved;
  const back = (act, label) => `<button class="icon" data-act="${act}" aria-label="${label}">${ICON_BACK.match(/<svg[\s\S]*<\/svg>/)[0]}</button>`;
  if (!saved) return `<div class="home-wrap tree"><div class="row mt6">${back("treeBack", "Back to games")}<h2 class="m0 grow">All my binders</h2></div><p class="muted">Loading…</p></div>`;
  if (!t.g) {
    const total = HOME_GAMES.reduce((x, h) => x + saved[h.g].reduce((y, b) => y + b.n, 0), 0);
    return `<div class="home-wrap tree"><div class="row mt6">${back("treeBack", "Back to games")}<h2 class="m0 grow">All my binders</h2></div>
      <p class="muted">${plural(total, "card")} across every game. Each game's binder holds its whole collection.</p>
      <div class="gb-grid">${HOME_GAMES.map((h) => {
        const n = saved[h.g].reduce((y, b) => y + b.n, 0);
        return `<button class="gbinder ht-${h.g}" data-act="treeGame" data-g="${h.g}" aria-label="${esc(GAME_FULL[h.g])}, ${n ? plural(n, "card") : "no cards yet"}">
          <span class="gb-spine" aria-hidden="true"><i></i><i></i><i></i></span>
          <span class="gb-cover"><span class="home-pic"><img src="${esc(h.pic)}" alt="" decoding="async"></span>
          <span class="home-cap"><span class="home-logo"><img src="${logoSrc(h.g)}" alt="${esc(h.name)}" decoding="async"></span><b>${esc(h.name)}</b>
            <span class="home-n">${n ? plural(n, "card") : "No cards yet"} · ${plural(saved[h.g].length, "binder")}</span></span></span></button>`;
      }).join("")}</div></div>`;
  }
  const g = t.g, h = HOME_GAMES.find((x) => x.g === g), n = saved[g].reduce((y, b) => y + b.n, 0);
  const a = n ? treeGame(g) : null;
  let html = `<div class="home-wrap tree"><div class="row mt6">${back("treeAll", "Back to all binders")}<span class="tlogo"><img src="${logoSrc(g)}" alt="" decoding="async"></span><h2 class="m0 grow">${esc(GAME_FULL[g])}</h2>${priceSwitch()}</div>`;
  if (!n) return html + `<p class="muted">No cards in ${esc(GAME_NAMES[g])} binders yet.</p><button class="btn sec" data-act="pickGame" data-g="${g}">Open ${esc(GAME_NAMES[g])}</button></div>`;
  if (!a) return html + `<p class="muted">Loading ${esc(GAME_NAMES[g])} cards…</p></div>`;
  const all = a.user.binders.flatMap((b) => b.slots);
  const tv = treeValue(a, all), list = S.prefs.treeView === "list";
  html += `<div class="row wrap tbar"><p class="muted grow m0">${plural(all.reduce((x, y) => x + y.qty, 0), "card")} in ${plural(a.user.binders.length, "binder")}${tv ? ` · <span class="ok">${tv}</span>` : ""}</p>
    <div class="seg" role="group" aria-label="Show as"><button class="chip ${list ? "" : "on"}" data-act="treeView" data-v="binders" aria-pressed="${!list}">Binders</button><button class="chip ${list ? "on" : ""}" data-act="treeView" data-v="list" aria-pressed="${list}">Card list</button></div></div>`;
  if (!list) {
    // the same binder covers as the game's own Binders tab (Ofek's ask); a tap opens that binder in its game
    const attrs = ` data-g="${g}"`;
    return html + (g === "swu" ? swuBinderList("treeOpenBinder", attrs) : MODS()[g].binderList("treeOpenBinder", attrs)) + `</div>`;
  }
  for (const b of a.user.binders) {
    const rows = [...b.slots].sort((x, y) => x.pos - y.pos), bv = treeValue(a, rows), lim = t.lim?.[b.id] || 200;
    html += `<section class="tbinder"><div class="row tbhead"><div class="grow"><b>${esc(b.name)}</b>${b.trade ? ` <span class="chip">Trade</span>` : ""}<div class="small muted">${plural(rows.reduce((x, y) => x + y.qty, 0), "card")}${bv ? ` · <span class="ok">${bv}</span>` : ""}</div></div>
      <button class="btn sec" data-act="treeOpenBinder" data-g="${g}" data-id="${b.id}">Open binder</button></div>
      <div class="tcards">${rows.slice(0, lim).map((r) => {
        const [e, u] = a.price(r.id), price = S.prefs.priceSrc === "off" ? "" : S.prefs.priceSrc === "tcg" ? money(u, "USD") : money(e, "EUR"), gb = gradeBadge(r);
        return `<button class="tcard" data-act="treeOpenCard" data-g="${g}" data-b="${b.id}" data-id="${esc(r.id)}"><span class="grow tname">${esc(a.name(r.id))}<span class="small muted"> ${esc(treeSet(g, a, r.id))}</span></span>${gb ? `<span class="gbadge">${esc(gb)}</span>` : ""}<span class="tq">×${r.qty}</span><span class="tp small">${price}</span></button>`;
      }).join("") || `<p class="small muted tpad">This binder is empty.</p>`}</div>
      ${rows.length > lim ? `<button class="btn sec mt8" data-act="treeMore" data-id="${b.id}">Show more (${rows.length - lim} left)</button>` : ""}</section>`;
  }
  return html + `<p class="small muted home-note">Tap a card to open it in its binder.</p></div>`;
}
/** The short set and number shown after a card's name in the tree. */
function treeSet(g, a, id) {
  if (g === "swu") { const c = S.db.byId.get(id); return c ? `${c.set} ${c.number}${c.variant && c.variant !== "Normal" ? " · " + c.variant : ""}` : ""; }
  const code = a.setOf(id) || "";
  return /^\d+$/.test(code) ? a.db.set?.get?.(code)?.name || code : code.toUpperCase(); // Sorcery numbers its sets, so its set names read better
}
/** Each game's ready-made decks dialog (the same one its start panel opens). */
const STARTER_KIND = { swu: "swu", mtg: "mWelcome", fab: "fWelcome", sorcery: "soWelcome", onepiece: "opWelcome", pokemon: "pkWelcome", cyberpunk: "cpWelcome", lorcana: "lcWelcome" };
const TREE_ACTIONS = {
  /** The empty All my binders popup: open the chosen game with its starter decks, once its data has loaded. */
  treePickGo: async (el) => {
    const g = el.dataset.g;
    if (!GAME_NAMES[g]) return;
    closeModal();
    S.backToTree = null; S.tab = "cards";
    A.pickGame(el);
    if (!STARTER_KIND[g]) return; // a game with no starter decks yet opens on its Cards tab
    // other games: the dialog opens straight away and fills in once the cards are here (startersLoading)
    if (g !== "swu") { if (!S.modal) START_ACTIONS.startersOpen({ dataset: { kind: STARTER_KIND[g] } }); return; }
    for (let i = 0; i < 120 && !S.db; i++) await new Promise((r) => setTimeout(r, 250));
    if (!S.db || S.game !== g || S.home || S.modal) return;
    START_ACTIONS.startersOpen({ dataset: { kind: "swu" } });
  },
  openTree: () => { closeMenu(); S.home = "tree"; S.tree = { g: null }; S.treeSaved = null; render(); loadTreeSaved(); },
  treeBack: () => { S.home = true; render(); loadHomeCounts(); },
  treeGame: (el) => { S.tree = { g: el.dataset.g }; render(); },
  treeAll: () => { S.tree = { g: null }; render(); },
  treeView: (el) => { S.prefs.treeView = el.dataset.v === "list" ? "list" : "binders"; store.setPref("treeView", S.prefs.treeView); render(); },
  treeMore: (el) => { const t = S.tree; t.lim = { ...(t.lim || {}), [el.dataset.id]: (t.lim?.[el.dataset.id] || 200) + 400 }; render(); },
  treeOpenBinder: (el) => { A.pickGame(el); S.view = { type: "binder", id: Number(el.dataset.id), page: 0 }; S.backToTree = el.dataset.g; render(); },
  treeOpenCard: (el) => {
    const g = el.dataset.g, id = el.dataset.id;
    A.pickGame(el); S.view = { type: "binder", id: Number(el.dataset.b), page: 0 }; S.backToTree = g; render();
    if (g === "swu") A.openCard({ dataset: { id, binder: el.dataset.b } });
    else { const a = MODS()[g]?.collection?.(); if (a) A[a.open]?.({ dataset: { id } }); }
  },
};

// ------------------------------------------------------------ the start panel: an empty game offers its starter decks again

/** True when a game's saved data has no card in any binder and no deck. */
const isEmptyGame = (u) => !!u && !(u.decks || []).length && !(u.binders || []).some((b) => b.slots.length);
/** Shown at the top of an empty game's Cards and Binders tabs (Ofek's pick): its ready-made decks, any time, not only on the first visit. */
function startPanel(u, kind) {
  if (!isEmptyGame(u)) return "";
  return `<div class="panel startp"><b>New to ${esc(GAME_NAMES[S.game])}? Start with a ready-made deck</b>
    <p class="small m4">Pick a starter deck and say whether you own its cards. Or search for cards and add them with +.</p>
    <button class="btn" data-act="startersOpen" data-kind="${esc(kind)}">Choose starter decks</button></div>`;
}
/** A game's starting-decks dialog while its cards are still downloading (Ofek's idea: something to do while a slow connection
 * loads). The decks can already be ticked; Add waits until the cards are here, then the game redraws the dialog in full. */
function startersLoading(m, decks, pre, game, err, formats = null) {
  return `<h2>Starting decks</h2>
    <p class="muted">Want to begin with some ready-made ${esc(game)} decks? Tick the ones you like while the cards download.</p>
    ${byFormat(decks, formats, (d) => `<label class="pick"><input type="checkbox" data-act="${pre}WelcomePick" data-id="${esc(d.id)}" ${m.chosen.has(d.id) ? "checked" : ""}>
      <div class="lead"></div><div class="grow"><b>${esc(d.name)}</b></div></label>`)}
    <label class="switch"><input type="checkbox" data-act="${pre}WelcomeOwned" ${m.owned && m.chosen.size ? "checked" : ""} ${m.chosen.size ? "" : "disabled"}>
      <span><b>I own these cards</b><br><span class="muted">Adds the chosen decks' cards to your collection. Leave off to see what's missing.</span></span></label>
    ${err ? `<p class="warn">${esc(err)}</p>` : ""}
    <div class="actions"><button class="btn sec" data-act="closeModal">Not now</button><button class="btn" disabled>${err ? "Cards didn't load" : "Getting the cards ready…"}</button></div>`;
}
const RETRY_ACTIONS = {
  // a game's cards didn't load: try that game again; Star Wars loads at start, so the page starts again
  retryLoad: () => { const m = MODS()[S.game]; if (m?.retry) m.retry(); else location.reload(); },
};
const START_ACTIONS = {
  startersOpen: (el) => {
    const k = el.dataset.kind;
    if (k === "swu") { S.welcome = { chosen: new Set(), owned: false }; S.view = { type: "starters" }; render(); return; }
    if (!MODALS[k]) return;
    S.modal = { kind: k, chosen: new Set(), owned: false }; renderModal();
  },
};

// ------------------------------------------------------------ welcome

function viewWelcome() {
  const decks = S.starterDecks;
  const w = S.welcome ||= { chosen: new Set(), owned: false };
  const again = S.view?.type === "starters"; // opened from an empty collection's start panel, not the first start
  return `<div class="welcome">
    ${again ? `<div class="row mt6">${ICON_BACK}<h2 class="m0 grow">Starting decks</h2></div>
    <p>Add some ready-made Star Wars: Unlimited decks to begin with.</p>` : `<h2>Welcome to The Collector</h2>
    <p>Track your Star Wars: Unlimited collection, binders and decks. Start empty, or add some ready-made decks to begin with.</p>`}
    <h3>Ready-made decks</h3>
    ${byFormat(decks, SWU_FORMATS, (d) => { const l = S.db.byId.get(d.leader), b = S.db.byId.get(d.base); return `
      <label class="pick"><input type="checkbox" data-act="welcomePick" data-id="${d.id}" ${w.chosen.has(d.id) ? "checked" : ""}>
        <div class="lead">${cardImg(l, { effects: false })}</div>
        <div class="grow"><b>${esc(d.name)}</b><div class="muted">${plural(sum(d.cards), "card")}${sum(d.side) ? ` + ${sum(d.side)} side` : ""} · ${esc(b?.name || "")}</div></div></label>`; }, (d) => ({ format: swuFormat(d) }))}
    <label class="switch"><input type="checkbox" data-act="welcomeOwned" ${w.owned && w.chosen.size ? "checked" : ""} ${w.chosen.size ? "" : "disabled"}>
      <span><b>I own these cards</b><br><span class="muted">Adds the chosen decks' cards to your collection. Leave off to see what's missing and build a shopping list.</span></span></label>
    ${again ? `<button class="btn" data-act="welcomeStart" ${w.chosen.size ? "" : "disabled"}>${w.chosen.size ? `Add ${plural(w.chosen.size, "deck")}` : "Pick decks above"}</button>`
    : `<button class="btn" data-act="welcomeStart">${w.chosen.size ? `Start with ${plural(w.chosen.size, "deck")}` : "Start empty"}</button>
    <button class="btn sec mt8" data-act="openSync">I have an account: sign in and sync</button>`}
    <p class="muted">You can add, import and delete decks any time. Already use the Android app? Start empty, then import its backup file from the settings menu (the gear, top right).</p>
    <p class="small">Unofficial fan-made app. Not affiliated with Lucasfilm, Disney or Fantasy Flight Games. Card data and images: SWU-DB. Prices: Cardmarket and TCGplayer.</p>
  </div>`;
}

async function startWith(chosen, own) {
  const decks = chosen.map((d) => ({ ...d, id: newId() }));
  const have = {};
  if (own) for (const d of decks) for (const [k, v] of [[d.leader, 1], [d.leader2, 1], [d.base, 1], ...Object.entries(d.cards), ...Object.entries(d.side)]) if (k) have[k] = (have[k] || 0) + v;
  if (!S.needsSetup) { // from the start panel: add to what's there, keeping its binders
    if (!decks.length) return;
    let user = { ...S.user, decks: [...S.user.decks, ...decks] };
    if (Object.keys(have).length) {
      if (!user.binders.length) user = { ...user, binders: [{ id: newId(), name: "My collection", trade: false, sort: "SET", slots: [] }] };
      const bid = (user.binders.find((b) => b.id === targetBinder()?.id) || user.binders.find((b) => !b.trade) || user.binders[0]).id;
      for (const [id, qty] of Object.entries(have)) user = addToBinder(bid, id, qty, user);
    }
    S.view = null; S.tab = "decks";
    await commit(user, "add starting decks");
    toast(`Added ${plural(decks.length, "deck")}${own ? " and their cards" : ""}.`);
    return;
  }
  const binder = resort({ id: newId(), name: "My collection", trade: false, sort: "SET", slots: Object.entries(have).map(([id, qty], i) => ({ id, qty, pos: i })) });
  S.needsSetup = false;
  await commit({ binders: [binder], decks });
  store.snapshot(S.user, "first start");
}

/** What Star Wars lists in "+ Add cards"; the other games give the same from their own module. */
const swuAdding = () => ({
  hint: "Search name, trait or SET 123",
  rows: (text) => {
    const q = text.trim().toLowerCase(), o = owned(), num = (c) => `${c.set} ${c.number}`.toLowerCase() === q;
    const exact = q && S.db.cards.find(num), found = S.db.uniqueCards.filter((c) => !q || c.identity.includes(q) || c.traits.some((t) => t.toLowerCase().includes(q)));
    const rank = (c) => (c.identity.startsWith(q) ? 0 : c.identity.includes(q) ? 1 : 2);
    return [...(exact ? [exact] : []), ...found.map((c, i) => [rank(c), i, c]).sort((x, y) => x[0] - y[0] || x[1] - y[1]).slice(0, 60).map((y) => y[2])]
      .map((c) => ({ act: "openCard", attrs: `data-id="${esc(c.id)}" data-binder="${S.view?.id ?? ""}"`, name: `${esc(c.fullName)} ${dots(c.aspects)}`, line: [c.type, c === exact ? c.variant : ""].filter(Boolean).join(" · "), own: ownedOfIdentity(c, o) }));
  },
});

// ------------------------------------------------------------ cards tab

function cardMatches(c, f, o) {
  if (!swuFits(c, f)) return false;
  if (f.cols?.length && !aspectsExactly(c, f.cols)) return false;
  if (f.owned && !ownedOfIdentity(c, o)) return false;
  if (f.q) {
    const q = f.q.toLowerCase();
    const hit = fieldHit(f.in, q, { name: [c.identity], traits: c.traits.map((t) => t.toLowerCase()), text: [(c.text || "").toLowerCase(), (c.backText || "").toLowerCase()], type: [(c.type || "").toLowerCase(), ...c.arenas.map((a) => a.toLowerCase())] });
    if (!(hit || (!f.in || f.in === "name") && `${c.set} ${c.number}`.toLowerCase() === q)) return false;
  }
  return true;
}

/** One card per name for a chosen set, in that set's own version (its Normal one when it has one).
 * Promo and event sets only hold extra versions of cards from the main sets, so the one-per-name list
 * (main-set Normal versions) never matched them and those sets showed no cards. */
const setCardsCache = new Map();
function setCards(set) {
  if (setCardsCache.has(set)) return setCardsCache.get(set);
  const by = new Map();
  for (const c of S.db.cards) {
    if (c.set !== set) continue;
    const have = by.get(c.identity);
    if (!have || (have.variant !== "Normal" && c.variant === "Normal")) by.set(c.identity, c);
  }
  const list = [...by.values()].sort(S.db.order);
  setCardsCache.set(set, list);
  return list;
}

function tabCards() {
  const f = S.cards, o = owned();
  let list = (f.set ? setCards(f.set) : S.db.uniqueCards).filter((c) => cardMatches(c, f, o));
  // with aspect circles on, leaders first, then bases, then the rest (each in set order), so leaders and bases keep their own rows
  // with aspect circles on or a search typed: leaders, then bases, then the rest (each in set order); the rest starts a fresh row
  // with a price order from the Sort menu: every version of these cards in that order instead
  const any = { ...f, owned: false };
  const byPrice = listByPrice(list, f, S.prefs.priceSrc, { db: S.db, all: () => S.db.cards.map((c) => ({ c, k: c.id, p: [S.db.eur(c), swuUsd(c)] })),
    keep: ({ c, k }) => (!f.owned || o[k]) && cardMatches(c, any, o) });
  const verTile = ({ c, k }) => versionTile({ act: "openCard", id: k, pic: cardImg(c), badge: priceBadge(swuPrice(c)), name: c.fullName, own: o[k], line: [c.variant, `${c.set} ${c.number}`] });
  list = byPrice.list;
  const side = (f.cols.length > 0 || !!f.q.trim()) && !byPrice.on, grp = (c) => (c.type === "Leader" ? 0 : c.type === "Base" ? 1 : 2);
  if (side) list = list.map((c, i) => [c, i]).sort((a, b) => grp(a[0]) - grp(b[0]) || a[1] - b[1]).map((x) => x[0]);
  const shownList = list.slice(0, f.limit);
  return `${startPanel(S.user, "swu")}${cardsControls({ f, src: S.prefs.priceSrc, price: priceSwitch(), menus: filterMenus(S.db), circles: aspectFilter(f.cols, "cardsCol", true),
      hint: "Search name, trait, text or SET 123", qAct: "cardsQ", fields: SWU_SEARCH_FIELDS,
      count: plural(list.length, byPrice.on ? "version" : "card") })}
    <div class="grid">${(byPrice.on ? shownList.map(verTile) : shownList.map((c, i) => {
      const n = ownedOfIdentity(c, o);
      const first = side && i > 0 && c.landscape !== shownList[i - 1].landscape; // the rest starts a fresh row after leaders and bases
      return `<div class="tile ${first ? "gstart" : ""}" data-act="openCard" data-id="${esc(c.id)}"><div class="rel">${cardImg(c, { effects: false })}${priceBadge(swuPrice(c))}</div><div class="nm">${esc(c.fullName)}${n ? ` · <span class="ok">own ${n}</span>` : ""}</div></div>`;
    })).join("")}</div>
    ${list.length > f.limit ? `<button class="btn sec more" data-act="cardsMore">Show more (${list.length - f.limit} left)</button>` : ""}`;
}

// ------------------------------------------------------------ card detail

function modalDetail(m) {
  const c = S.db.byId.get(m.id);
  const o = owned();
  const binders = S.user.binders;
  const target = binders.find((b) => b.id === m.binderId) || targetBinder();
  const prints = S.db.printings(c);
  const stats = [c.type, c.cost != null ? `Cost ${c.cost}` : null, c.power != null ? `${c.power}/${c.hp}` : c.hp != null ? `HP ${c.hp}` : null, c.arenas.join(", ") || null].filter(Boolean).join(" · ");
  const back = !!(m.back && c.backImage);
  const img = back
    ? `<div class="cimg ${c.foil ? "foil" : ""} play"><img decoding="async" src="${esc(c.backImage)}" alt="${esc(c.fullName)} (other side)"><span class="alt">${esc(c.fullName)}</span></div>`
    : cardImg(c, { play: true });
  const sideName = c.type === "Leader" ? ["leader side", "unit side"] : ["front", "back"];
  return `<div class="detail-img ${back ? "portrait" : ""}" ${c.backImage ? `data-act="flipCard"` : ""}>${img}</div>
    <div class="dname"><h2>${esc(c.name)}</h2>${c.subtitle ? `<div class="dsub">${esc(c.subtitle)}</div>` : ""}
      <div class="muted">${esc(c.set)} ${esc(c.number)} · ${esc(c.rarity)}${c.variant !== "Normal" ? " · " + esc(c.variant) : ""}</div></div>
    ${c.backImage ? `<div class="row"><span class="muted grow">Showing the ${sideName[back ? 1 : 0]}</span><button class="btn sec" data-act="flipCard">↻ Flip to ${sideName[back ? 0 : 1]}</button></div>` : ""}
    <div class="prices"><div><span>Cardmarket</span><b>${S.db.eur(c) != null && !S.db.eurExact(c) ? "≈" : ""}${money(S.db.eur(c), "EUR")}</b></div>
      <div><span>TCGplayer</span><b>${money(c.foil ? c.usdFoil ?? c.usd : c.usd ?? c.usdFoil, "USD")}</b></div></div>
    ${WISH.row(c.id)}
    <div class="row">${dots(c.aspects)}<span>${esc(stats)}</span></div>
    ${c.traits.length ? `<p class="warn my6">${esc(c.traits.join(", "))}</p>` : ""}
    ${back ? (c.backText ? `<p>${esc(c.backText)}</p>` : "") : c.text ? `<p>${esc(c.text)}</p>` : ""}
    <h3>Versions in your collection</h3>
    <p class="muted">These buttons change what you own. Decks show the versions you own.</p>
    ${prints.map((p) => { const eur = S.db.eur(p); return `<div class="ver ${p.id === c.id ? "on" : ""}">
      <div class="grow" data-act="openCard" data-id="${esc(p.id)}" data-binder="${target?.id ?? ""}"><b>${esc(p.variant)}</b><div class="muted">${esc(p.set)} ${esc(p.number)} · ${esc(p.rarity)}</div></div>
      <div class="p"><b>${eur != null && !S.db.eurExact(p) ? "≈" : ""}${money(eur, "EUR")}</b><div class="muted">${money(p.foil ? p.usdFoil ?? p.usd : p.usd ?? p.usdFoil, "USD")}</div></div>
      <div class="step"><button data-act="own" data-id="${esc(p.id)}" data-d="-1" aria-label="Remove one">${ICON.minus}</button><b>${o[p.id] || 0}</b><button data-act="own" data-id="${esc(p.id)}" data-d="1" aria-label="Add one">${ICON.plus}</button></div></div>`; }).join("")}
    ${gradedPanel()}
    <div class="row wrap mt10"><span class="muted">Add and remove in:</span>
      <select data-change="detailBinder" aria-label="Binder">${binders.length ? binders.map((b) => `<option value="${b.id}" ${b.id === target?.id ? "selected" : ""}>${esc(b.name)}</option>`).join("") : `<option>My collection (new)</option>`}</select></div>
    ${m.deckAdd ? `<div class="actions"><button class="btn" data-act="deckAddCard" data-id="${esc(c.id)}">Add to ${esc(m.deckAdd.side ? "sideboard" : "deck")}</button></div>` : ""}
    <div class="actions">${cardLinks("swu", c.name, null, [c.name, c.subtitle].filter(Boolean).join(" "))}<button class="btn" data-act="closeModal">Close</button></div>`;
}

// ------------------------------------------------------------ graded copies (every game's card page)

/** What the card page in front of you gives the graded panel: the binder, which of its slots are this card, a name for each
 * printing and finish, and how to change the binder. Each game's module gives the same shape from grading(). */
function swuGrading() {
  const m = S.modal; if (m?.kind !== "detail") return null;
  const c = S.db.byId.get(m.id); if (!c) return null;
  const b = S.user.binders.find((x) => x.id === m.binderId) || targetBinder(); if (!b) return null;
  return { binder: b, belongs: (id) => S.db.byId.get(id)?.identity === c.identity, label: (id) => { const p = S.db.byId.get(id); return p ? `${p.variant} · ${p.set} ${p.number}` : id; }, edit: editBinder };
}
const gradeCtx = () => (side() ? side().grading?.() : swuGrading());
/** The card page's "Graded copies" panel: graded copies of this card in the chosen binder, and a form to mark another. */
function gradedPanel() {
  const x = gradeCtx(), m = S.modal;
  if (!x) return "";
  const mine = x.binder.slots.filter((s) => x.belongs(s.id));
  if (!mine.length) return "";
  const graded = mine.flatMap((s) => gradedOf(s).map((g, i) => ({ s, g, i })));
  const free = mine.filter((s) => gradedOf(s).length < s.qty);
  const f = m.grade;
  let html = `<div class="panel graded"><div class="row"><b class="grow">Graded in ${esc(x.binder.name)}</b>${free.length && !f ? `<button class="txt" data-act="gradeOpen">+ Mark a copy graded</button>` : ""}</div>`;
  html += graded.length ? graded.map(({ s, g, i }) => `<div class="row"><span class="gbadge">${esc(gradeLabel(g))}</span><span class="grow small">${esc(x.label(s.id))}${g.cert ? ` · cert ${esc(g.cert)}` : ""}</span><button class="txt" data-act="gradeDel" data-id="${esc(s.id)}" data-i="${i}" aria-label="Remove the ${esc(gradeLabel(g))} grade">Remove</button></div>`).join("")
    : f ? "" : `<p class="small muted m4">None yet. Mark a copy in this binder as graded, with who graded it and the grade.</p>`;
  if (f) {
    const ids = free.map((s) => s.id), cur = ids.includes(f.id) ? f.id : ids[0];
    html += `<div class="gform">
      ${ids.length > 1 ? `<label class="small muted">Which copy<select data-change="gradeId">${ids.map((id) => `<option value="${esc(id)}" ${id === cur ? "selected" : ""}>${esc(x.label(id))}</option>`).join("")}</select></label>` : `<p class="small m4">${esc(x.label(cur))}</p>`}
      <div class="row"><label class="small muted grow">Company<select data-change="gradeCo">${GRADERS.map((k) => `<option ${k === f.co ? "selected" : ""}>${k}</option>`).join("")}</select></label>
        <label class="small muted grow">Grade<select data-change="gradeGrade">${GRADES.map((k) => `<option ${k === f.grade ? "selected" : ""}>${k}</option>`).join("")}</select></label></div>
      <label class="small muted">Certificate number (optional)<input type="text" inputmode="numeric" maxlength="30" value="${esc(f.cert || "")}" data-input="gradeCert" autocomplete="off"></label>
      <div class="actions"><button class="btn sec" data-act="gradeCancel">Cancel</button><button class="btn" data-act="gradeSave">Save</button></div></div>`;
  }
  return html + `</div>`;
}
const GRADE_ACTIONS = {
  gradeOpen: () => { const x = gradeCtx(); if (!x) return; const s = x.binder.slots.find((y) => x.belongs(y.id) && gradedOf(y).length < y.qty); if (!s) return; S.modal.grade = { id: s.id, co: "PSA", grade: "10", cert: "" }; renderModal(); },
  gradeCancel: () => { S.modal.grade = null; renderModal(); },
  gradeSave: async () => {
    const x = gradeCtx(), f = S.modal?.grade; if (!x || !f) return;
    const s = x.binder.slots.find((y) => y.id === f.id && x.belongs(y.id)) || x.binder.slots.find((y) => x.belongs(y.id) && gradedOf(y).length < y.qty);
    const g = cleanGrade(f);
    if (!s || !g) return;
    if (gradedOf(s).length >= s.qty) { toast("Every copy of that version in this binder is already graded"); return; }
    S.modal.grade = null;
    await x.edit(x.binder.id, (b) => ({ ...b, slots: b.slots.map((y) => (y.id === s.id ? { ...y, graded: [...gradedOf(y), g] } : y)) }));
    toast(`Marked as ${gradeLabel(g)}`);
  },
  gradeDel: async (el) => {
    const x = gradeCtx(); if (!x) return;
    const id = el.dataset.id, i = Number(el.dataset.i);
    await x.edit(x.binder.id, (b) => ({ ...b, slots: b.slots.map((y) => { if (y.id !== id) return y; const g = gradedOf(y).filter((_, j) => j !== i); return fitGraded(g.length ? { ...y, graded: g } : (({ graded, ...r }) => r)(y)); }) }));
  },
};

// ------------------------------------------------------------ binders

function binderValue(b) {
  let eur = 0, usd = 0;
  for (const s of b.slots) { const c = S.db.byId.get(s.id); if (!c) continue; eur += (S.db.eur(c) || 0) * s.qty; usd += (c.usdPrice || 0) * s.qty; }
  return [eur, usd];
}

/** The Binders tab's binder covers; All my binders shows the same ones (act and attrs say what a tap does there). */
function swuBinderList(act = "openBinder", attrs = "", del = "") {
  return S.user.binders.map((b) => {
    const [eur, usd] = binderValue(b);
    recordValue("swu", b.id, eur, usd);
    const pages = Math.max(1, Math.ceil(layoutSlots(b.slots, b.sort, S.db).length / 9));
    const first = [...b.slots].sort((x, y) => x.pos - y.pos).slice(0, 3).map((s) => S.db.byId.get(s.id));
    const t = rowTools(b, del, esc);
    return `<div class="list-item binder-item${coverClass(b)}${t.cls}" data-act="${act}" data-id="${b.id}"${attrs}>${t.del}
      <div class="row w120 bfan">${first.map((c) => `<div class="grow">${cardImg(c, { effects: false })}</div>`).join("")}</div>
      <div class="grow"><div class="t">${esc(b.name)}${b.trade ? ` <span class="chip">Trade</span>` : ""}</div>
      <div class="muted">${plural(b.slots.reduce((a, s) => a + s.qty, 0), "card")} · ${plural(pages, "page")}</div><div class="ok stat">${totalText(eur, usd)}</div></div>${t.dots}</div>`;
  }).join("") || `<p class="muted">No binders yet.</p>`;
}
function tabBinders() {
  return `${startPanel(S.user, "swu")}${bindersHead()}${S.user.binders.length ? listTip("binder", S) : ""}<div id="binderlist">${swuBinderList("openBinder", "", "binderDelete")}</div>${WISH.section()}
  <button class="fab" data-act="newBinderMenu">+ New binder</button>`;
}

/** One row of aspect circles for filtering a binder; pick several to find cards with exactly those aspects. */
function aspectFilter(cols, act = "binderCol", neutral = false) {
  const short = { Vigilance: "V", Command: "C", Aggression: "A", Cunning: "U", Heroism: "H", Villainy: "I" };
  const btn = (k, cls, label) => `<button class="mcol ${cls} ${cols.includes(k) ? "on" : ""}" data-act="${act}" data-k="${k}" title="${label}" aria-label="${label}" aria-pressed="${cols.includes(k)}">${ASPECTS.includes(k) ? `<img src="aspects/${k.toLowerCase()}.png" alt="">` : ""}</button>`;
  return `<div class="manas my6" role="group" aria-label="Aspects">${ASPECTS.map((a) => btn(a, "s" + short[a], `${a} (${COLOR_NAMES[a]})`)).join("")}${neutral ? btn("none", "sN", "Neutral (no aspect)") : ""}</div>`;
}
/** The tip above a binder's pages, in every game, until it is closed. */
const dragTip = () => (S.prefs.dragTipHidden ? "" : `<div class="banner btip"><span class="grow">Press and hold a card, then drag it to another pocket. The binder then keeps your own order.</span><button class="icon" data-act="hideDragTip" aria-label="Hide tip">${ICON.close}</button></div>`);
/** Aspect filter: the picked aspects are exactly the card's aspects ("none" alone = neutral cards). */
function aspectsExactly(c, cols) {
  const a = new Set(c.aspects);
  if (cols.includes("none")) return cols.length === 1 && a.size === 0;
  return a.size === cols.length && cols.every((x) => a.has(x));
}

function viewBinder() {
  const b = S.user.binders.find((x) => x.id === S.view.id);
  if (!b) { S.view = null; return TABS[S.tab](); }
  const [eur, usd] = binderValue(b);
  recordValue("swu", b.id, eur, usd);
  const cells = layoutSlots(b.slots, b.sort, S.db);
  const pages = Math.max(1, Math.ceil(cells.length / 9));
  S.view.pages = pages;
  const page = Math.min(S.view.page || 0, pages - 1);
  let html = `<div class="row mt6"><button class="icon" data-act="back" aria-label="Back"><svg class="ic" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 12H5"/><path d="M11.5 18.5L5 12l6.5-6.5"/></svg></button>
      <div class="grow"><h2 class="m0">${esc(b.name)}</h2><div class="muted">${plural(b.slots.reduce((a, s) => a + s.qty, 0), "card")} · ${totalText(eur, usd)}</div></div>
      <button class="icon" data-act="binderMenu" aria-label="Binder options">${ICON.more}</button></div>
    ${valueChart("swu", b.id)}
    ${binderControls({ p: "", view: S.view, sorts: SORT_MODES, sort: b.sort, price: priceSwitch(), circles: aspectFilter(S.view.cols || [], "binderCol", true), scan: SCAN_ICON,
      menus: () => menusFor(filterMenus(S.db), FITS, b.slots.map((s) => S.db.byId.get(s.id)).filter(Boolean).map((c) => ({ card: c, print: c })), S.view.f, S.db) })}`;
  const q = (S.view.q || "").trim().toLowerCase(), cols = S.view.cols || [];
  if (q || cols.length || menusOn(S.view.f)) {
    // text search and aspect circles together; the picked aspects must be exactly the card's aspects (White alone shows only white cards)
    const hits = [...b.slots].sort((x, y) => x.pos - y.pos).filter((s) => { const c = S.db.byId.get(s.id); return c && swuFits(c, S.view.f) && (!cols.length || aspectsExactly(c, cols)) && (!q || c.identity.includes(q) || c.traits.some((t) => t.toLowerCase().includes(q)) || `${c.set} ${c.number}`.toLowerCase().includes(q) || c.variant.toLowerCase().includes(q)); });
    const pageOf = (s) => Math.floor(cells.indexOf(s) / 9) + 1;
    return html + `<p class="muted">${plural(hits.reduce((a, s) => a + s.qty, 0), "card")} found</p><div class="grid">${hits.map((s) => { const c = S.db.byId.get(s.id); return `<div class="tile" data-act="openCard" data-id="${esc(c.id)}" data-binder="${b.id}"><div class="rel ${c.landscape ? "side" : ""}">${cardImg(c)}${s.qty > 1 ? `<span class="qty">x${s.qty}</span>` : ""}${gradeTag(s)}${priceBadge(swuPrice(c))}</div><div class="nm">${esc(c.fullName)} · page ${pageOf(s)}</div></div>`; }).join("") || `<p class="muted">No cards in this binder match.</p>`}</div>`;
  }
  html += `${dragTip()}<div class="pager" id="pager">`;
  for (let p = 0; p < pages; p++) {
    const pc = cells.slice(p * 9, p * 9 + 9);
    const first = pc.find(Boolean);
    html += `<div class="page">${b.sort === "ASPECT" && first ? `<div class="group-label">${esc(aspectLabel(S.db.byId.get(first.id) || { aspects: [] }))}</div>` : ""}<div class="pocket-grid">`;
    for (let i = 0; i < 9; i++) {
      const s = pc[i], idx = p * 9 + i, c = s && S.db.byId.get(s.id);
      html += `<div class="pocket" data-cell="${idx}">${c ? `<div data-act="openCard" data-id="${esc(c.id)}" data-binder="${b.id}">${cardImg(c, { play: true })}${s.qty > 1 ? `<span class="qty">x${s.qty}</span>` : ""}${gradeTag(s)}${priceBadge(swuPrice(c))}</div>` : ""}</div>`;
    }
    html += `</div></div>`;
  }
  html += `</div><div class="pdots">${Array.from({ length: pages }, (_, i) => `<i class="${i === page ? "on" : ""}"></i>`).join("")}</div>`;
  queueMicrotask(() => showPage(page));
  return html;
}

// ------------------------------------------------------------ decks

function deckStats(d, o) {
  const m = deckNeeds(d);
  const need = missingFor([m], o, S.db.byId);
  const total = sum(m);
  const miss = need.reduce((a, n) => a + n.missing, 0);
  return { main: sum(d.cards), side: sum(d.side), owned: total - miss, missing: miss, need };
}
/** Re-applies every binder's sort (after an import or restore, whose order may come from an older app version). */
function resortAll(u) {
  return { ...u, binders: u.binders.map(resort) };
}

function tabDecks() {
  const f = S.decks, o = owned();
  const filtering = f.q.trim() || f.aspects.size || f.status || f.fmt;
  const shown = S.user.decks.filter((d) => {
    const l = S.db.byId.get(d.leader), b = S.db.byId.get(d.base);
    const q = f.q.trim().toLowerCase();
    if (q && ![d.name, l?.fullName, b?.name].some((x) => x && x.toLowerCase().includes(q))) return false;
    const as = new Set([...(l?.aspects || []), ...(b?.aspects || [])]);
    if ([...f.aspects].some((a) => !as.has(a))) return false;
    if (f.fmt && swuFormat(d) !== f.fmt) return false;
    if (f.status) { const s = deckStats(d, o); if (f.status === "complete" ? s.missing : !s.missing) return false; }
    return true;
  });
  return `${listTip("deck", S)}
    <div class="row my8"><input type="search" placeholder="Search decks, leaders, bases" value="${esc(f.q)}" data-input="decksQ" autocomplete="off"><button class="txt" data-act="deckFilters">${f.aspects.size || f.status || f.fmt ? "Filters •" : "Filters"}</button></div>
    ${f.filters ? `<div class="chips">${[["complete", "Complete"], ["missing", "Missing cards"]].map(([k, v]) => `<button class="chip ${f.status === k ? "on" : ""}" data-act="deckStatus" data-k="${k}">${v}</button>`).join("")}${formatChips(SWU_FORMATS, f)}${ASPECTS.map((a) => `<button class="chip ${f.aspects.has(a) ? "on" : ""}" data-act="deckAspect" data-k="${a}">${aspectIcon(a)} ${a}</button>`).join("")}</div>` : ""}
    ${filtering ? `<p class="muted">${shown.length} of ${S.user.decks.length} ${S.user.decks.length === 1 ? "deck" : "decks"}. Clear the filters to move decks.</p>` : ""}
    <div id="decklist">${shown.map((d) => {
      const s = deckStats(d, o), l = S.db.byId.get(d.leader), b = S.db.byId.get(d.base);
      return `<div class="list-item deck-item swipe-row" data-act="openDeck" data-id="${d.id}"><button class="swipe-del" data-act="deleteDeckNow" data-id="${d.id}" aria-label="Delete ${esc(d.name)}">Delete</button>
        ${l ? deckBg(l) : ""}<div class="lead">${cardImg(l, { effects: false })}</div>
        <div class="grow"><div class="t">${esc(d.name)}</div><div class="muted">${esc(SWU_FORMATS[swuFormat(d)].name)} · ${plural(s.main, "card")}${s.side ? ` + ${s.side} side` : ""} · ${esc(b?.name || "no base")}</div>
        <div class="stat"><span class="ok">Owned ${s.owned}</span>${s.missing ? ` · <span class="bad">Missing ${s.missing}</span>` : ""}${d.check.size ? ` · <span class="warn">Check ${d.check.size}</span>` : ""}</div></div>
        ${filtering ? "" : `<div class="handle" data-drag="${d.id}" aria-label="Move deck">${ICON.grip}</div>`}</div>`;
    }).join("") || `<p class="muted">${S.user.decks.length ? "No decks match these filters." : "No decks yet."}</p>`}</div>
    <button class="fab" data-act="newDeckMenu">+ New deck</button>`;
}

function viewDeck() {
  const d = S.user.decks.find((x) => x.id === S.view.id);
  if (!d) { S.view = null; return TABS[S.tab](); }
  const o = owned();
  const base = S.db.byId.get(d.base), fmt = swuFormat(d), F = SWU_FORMATS[fmt];
  const leader1 = S.db.byId.get(d.leader), leader2 = F.leaders === 2 ? S.db.byId.get(d.leader2) : null;
  const leader = leaderPool(leader1, leader2); // both leaders' aspect icons count toward costs
  const st = deckStats(d, o);
  const issues = deckIssues(d, S.db.byId);
  const cv = curve(d.cards, S.db.byId, leader, base);
  const max = Math.max(1, ...cv);
  const kinds = { units: 0, ground: 0, space: 0, events: 0, upgrades: 0 };
  for (const [id, n] of Object.entries(d.cards)) {
    const c = S.db.byId.get(id); if (!c) continue;
    if (c.type === "Unit") { kinds.units += n; if (c.arenas.includes("Space")) kinds.space += n; else kinds.ground += n; }
    else if (c.type === "Event") kinds.events += n; else if (c.type === "Upgrade") kinds.upgrades += n;
  }
  const visual = S.prefs.deckVisual, prices = S.prefs.prices;
  // deck value: leader, base, deck and sideboard, in the versions shown below; one copy each times its count
  let tEur = 0, tUsd = 0;
  const addValue = (c, n) => { if (!c) return; tEur += (S.db.eur(c) || 0) * n; tUsd += (swuUsd(c) || 0) * n; };
  addValue(leader1, 1); addValue(leader2, 1); addValue(base, 1);
  for (const m of [d.cards, d.side]) for (const [id, s] of shownCards(m, o, S.db)) addValue(S.db.byId.get(id), s.count);
  const part = (side) => {
    const m = side ? d.side : d.cards;
    const shown = shownCards(m, o, S.db);
    const rows = [...shown].map(([id, s]) => [S.db.byId.get(id), s]).filter((x) => x[0]);
    const groups = side ? [["Sideboard", rows]] : [
      ["Ground units", rows.filter(([c]) => c.type === "Unit" && !c.arenas.includes("Space"))],
      ["Space units", rows.filter(([c]) => c.type === "Unit" && c.arenas.includes("Space"))],
      ["Events", rows.filter(([c]) => c.type === "Event")],
      ["Upgrades", rows.filter(([c]) => c.type === "Upgrade")],
      ["Other", rows.filter(([c]) => !["Unit", "Event", "Upgrade"].includes(c.type))],
    ];
    return groups.filter(([, r]) => r.length).map(([title, r]) => {
      r.sort(([a], [b]) => (realCost(a, leader, base) ?? 99) - (realCost(b, leader, base) ?? 99) || a.name.localeCompare(b.name));
      const count = r.reduce((x, [, s]) => x + s.count, 0);
      const body = visual
        ? `<div class="spoiler">${r.map(([c, s]) => `<div><div class="fan" data-act="openCard" data-hold="deckCardMenu" data-id="${esc(c.id)}" data-side="${side ? 1 : 0}">
            ${Array.from({ length: Math.min(3, s.count) }, (_, i) => cardImg(c, { cls: i === 0 ? "front" : `c${i + 1}` })).reverse().join("")}
            <span class="qty">x${s.count}</span>${s.missing ? `<span class="miss">missing ${s.missing}</span>` : ""}${priceBadge(swuPrice(c))}</div></div>`).join("")}</div>`
        : r.map(([c, s]) => { const rc = realCost(c, leader, base); return `<div class="drow">
            <span class="cost ${rc != null && rc > (c.cost ?? 0) ? "up" : ""}">${rc ?? "–"}</span>
            <span class="nm" data-act="openCard" data-hold="deckCardMenu" data-id="${esc(c.id)}" data-side="${side ? 1 : 0}">${esc(c.fullName)} <span class="set">${esc(c.set)} ${esc(c.number)}${c.variant !== "Normal" ? " · " + esc(c.variant) : ""}</span>${s.missing ? ` <span class="bad stat">missing ${s.missing}</span>` : ""}</span>
            ${prices ? `<span class="rprice">${swuPrice(c)}</span>` : ""}
            <button class="icon" data-act="deckCount" data-id="${esc(c.id)}" data-side="${side ? 1 : 0}" data-d="-1" aria-label="One less">${ICON.minus}</button><b>${s.count}</b>
            <button class="icon" data-act="deckCount" data-id="${esc(c.id)}" data-side="${side ? 1 : 0}" data-d="1" aria-label="One more">${ICON.plus}</button></div>`; }).join("");
      return side ? body : `<h3>${title} (${count})</h3>${body}`; // the sideboard's heading is drawn above, with its + Add
    }).join("");
  };
  // Style A header: the name as a big title, what follows " - " under it (deck files name decks "Leader - Subtitle (notes)")
  const nm = String(d.name || ""), cut = nm.indexOf(" - ");
  const title = cut > 0 ? nm.slice(0, cut) : nm, sub = cut > 0 ? nm.slice(cut + 3) : "";
  return `<div class="row mt6"><button class="icon" data-act="back" aria-label="Back"><svg class="ic" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 12H5"/><path d="M11.5 18.5L5 12l6.5-6.5"/></svg></button>
      <span class="grow"></span>
      <button class="icon" data-act="deckMenu" aria-label="Deck options">${ICON.more}</button></div>
    <div class="dhead"><div class="muted">${esc(F.name)}</div><h1 class="dtitle">${esc(title)}</h1>${sub ? `<div class="dsub">${esc(sub)}</div>` : ""}</div>
    <div class="lb mt8${F.leaders === 2 ? " lb3" : ""}">
      <div data-act="pickLeader" data-hold="leaderVersion" data-k="leader">${leader1 ? cardImg(leader1, { effects: false }) : `<div class="panel">Choose a leader</div>`}</div>
      ${F.leaders === 2 ? `<div data-act="pickLeader2" data-hold="leaderVersion" data-k="leader2">${leader2 ? cardImg(leader2, { effects: false }) : `<div class="panel">Choose a second leader</div>`}</div>` : ""}
      <div data-act="pickBase" data-hold="leaderVersion" data-k="base">${base ? cardImg(base, { effects: false }) : `<div class="panel">Choose a base</div>`}</div></div>
    <p class="muted">${esc(F.name)} · Tap a leader or the base to change it; press and hold to change its version.</p>
    <div class="tiles"><div class="tile"><span>Cards</span><b class="${st.main >= F.min ? "" : "warn"}">${st.main}/${F.min}</b></div>
      ${st.missing ? `<button class="tile" data-act="showMissing"><span>Missing ›</span><b class="bad">${st.missing}</b></button>` : `<div class="tile"><span>Owned</span><b class="ok">${st.owned}</b></div>`}
      <div class="tile dvalue"><span>Value</span><b>${totalText(tEur, tUsd, "~")}</b></div></div>
    <div class="row wrap mt6"><span class="grow"></span><button class="btn sec" data-act="addMissing">+ Add to collection</button></div>
    ${issues.length ? `<div class="issues">${issues.map((i) => "⚠ " + esc(i)).join("<br>")}</div>` : ""}
    <p class="stat">Units ${kinds.units} (ground ${kinds.ground}, space ${kinds.space}) · Events ${kinds.events} · Upgrades ${kinds.upgrades}</p>
    <div class="muted">Cost curve (real costs in this deck)</div>
    <div class="curve">${cv.map((n, i) => `<div>${n || ""}<div class="bar" data-h="${Math.round((n / max) * 80)}"></div>${i === 7 ? "7+" : i}</div>`).join("")}</div>
    <div class="row wrap mseg"><div class="seg"><button class="${visual ? "" : "on"}" data-act="deckVisual" data-v="0">List</button><button class="${visual ? "on" : ""}" data-act="deckVisual" data-v="1">Visual</button></div>
      ${ICON.bling}
      ${priceSwitch()}<span class="grow"></span><button class="txt" data-act="deckAdd" data-side="0">+ Add</button></div>
    ${part(false) || `<p class="muted">No cards yet.</p>`}
    ${F.side || st.side ? `<div class="row mt10"><h3 class="grow">Sideboard (${st.side})</h3>${F.side ? `<button class="txt" data-act="deckAdd" data-side="1">+ Add</button>` : ""}</div>
    ${part(true)}` : ""}`;
}

// ------------------------------------------------------------ shop

function tabShop() {
  if (!S.shop) S.shop = new Set(S.user.decks.filter((d) => !d.starter).map((d) => d.id));
  const decks = S.user.decks.filter((d) => S.shop.has(d.id));
  const needs = missingFor(decks.map(deckNeeds), owned(), S.db.byId);
  const eurOf = (n) => { for (const p of S.db.printings(n.sample)) if (p.variant === "Normal") { const v = S.db.eur(p); if (v != null) return v; } return null; };
  const price = (n) => [eurOf(n), n.sample.usdPrice];
  const bl = blingNeeds(decks.map(deckNeeds), owned(), S.db.byId).map(({ n, card: c }) => ({ n, name: c.fullName, line: `${c.variant} · ${c.set} ${c.number}`, price: [S.db.eur(c), c.usdPrice], attrs: `data-act="openCard" data-id="${esc(c.id)}"` }));
  return `<h2>Shopping list</h2><p class="muted">Cards missing to build all selected decks at the same time.</p>
    <div class="chips">${S.user.decks.map((d) => `<button class="chip ${S.shop.has(d.id) ? "on" : ""}" data-act="shopDeck" data-id="${d.id}">${esc(d.name)}</button>`).join("")}</div>
    ${shopPanel("swu", { count: plural(needs.reduce((a, n) => a + n.missing, 0), "card"), total: bothTotals(needs.map((n) => ({ n: n.missing, price: price(n) })), money), prices: "Prices of the Normal versions (Cardmarket € and TCGplayer $).", copy: "copyWants", none: !needs.length })}
    ${needs.map((n) => `<div class="drow"><b class="bad">${n.missing}x</b><span class="nm" data-act="openCard" data-id="${esc(n.sample.id)}">${esc(n.sample.fullName)}<br><span class="set">${dots(n.sample.aspects)} own ${n.owned} of ${n.needed}</span></span>${priceCell(price(n), money)}</div>`).join("") || `<p class="muted">You own everything these decks need.</p>`}
    ${blingPanel(bl, { esc, money, plural })}`;
}

// ------------------------------------------------------------ backup page

function viewBackup() {
  const v = S.view;
  return `<div class="row mt6"><button class="icon" data-act="back" aria-label="Back"><svg class="ic" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 12H5"/><path d="M11.5 18.5L5 12l6.5-6.5"/></svg></button><h2 class="m0">Backup &amp; restore</h2></div>
    <div class="panel"><h3 class="mt0">Export backup</h3>
      <p class="muted">Saves all binders and decks to one file. Add a password to encrypt it (AES-256). Without the password the file can't be opened, so keep it safe. The same file works in the Android app.</p>
      <input type="password" id="pw1" placeholder="Password (optional)" autocomplete="new-password" data-input="pw">
      <input type="password" id="pw2" placeholder="Password again" autocomplete="new-password" data-input="pw" class="mt6">
      <p class="muted" id="pwmsg"></p>
      <button class="btn" data-act="exportBackup" id="expbtn">Export backup</button></div>
    <div class="panel"><h3 class="mt0">Import backup</h3>
      <p class="muted">Replaces your binders and decks with the backup (from here or from the Android app). Your current data is kept as an earlier version first.</p>
      <label class="btn sec u-if">Choose backup file<input type="file" id="bkfile" accept=".json,application/json,text/plain" hidden data-change="backupFile"></label>
      ${v.opened ? `<p>Encrypted backup from ${esc(store.fmtTime(v.opened.created))}. Enter its password.</p>
        <input type="password" id="bkpw" placeholder="Backup password" autocomplete="current-password">
        <div class="row mt8"><button class="btn" data-act="openEncrypted">Open</button><button class="txt" data-act="cancelOpen">Cancel</button></div>` : ""}</div>
    <div class="panel"><h3 class="mt0">Earlier versions</h3>
      <p class="muted">Kept automatically once a day and before deleting, importing or adding many cards. The last 10 are kept.</p>
      <div id="snaps"><p class="muted">Loading…</p></div></div>
    <p class="small">Your data stays in this browser on this device. Add The Collector to your Home Screen so the browser keeps it, and export a backup now and then.</p>`;
}

async function fillSnapshots() {
  const el = $("#snaps"); if (!el) return;
  const list = await store.listSnapshots();
  S.snaps = list;
  el.innerHTML = list.length ? list.map((s, i) => `<div class="drow"><span class="grow">${esc(store.fmtTime(s.time))}<br><span class="set">${esc(s.reason)}</span></span><button class="txt" data-act="restoreSnap" data-i="${i}">Restore</button></div>`).join("") : `<p class="muted">None yet.</p>`;
}

const TABS = { cards: tabCards, binders: tabBinders, decks: tabDecks, shop: tabShop };
const PAGE_TITLES = { cards: "Cards", binders: "Binders", decks: "Decks" };
const SCAN_BTN = `<button class="scanbtn" data-act="scanOpen"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2M7 12h10"/></svg>Scan</button>`;
/** The scanner's button in a binder, beside the search box. */
const SCAN_ICON = `<button class="icon scanic" data-act="scanOpen" aria-label="Scan cards"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2M7 12h10"/></svg></button>`;
const VIEWS = { binder: viewBinder, deck: viewDeck, backup: viewBackup, starters: viewWelcome };

// ------------------------------------------------------------ modals

let shown = null; // the dialog on screen
function renderModal() {
  BACK?.changed();
  const root = $("#modal");
  const m = S.modal;
  if (!m) { root.innerHTML = ""; shown = null; return; }
  const body = MODALS[m.kind](m);
  const keepScroll = root.querySelector(".sheet")?.scrollTop || 0;
  // a dialog redrawn while someone types in it (prices arriving behind it) keeps the box, the keyboard and what was typed
  swap(root, `<div class="shade"></div><div class="back" data-act="backdrop"><div class="sheet" role="dialog" aria-modal="true">${body}</div></div>`, shown === m);
  shown = m;
  root.querySelector(".sheet").scrollTop = keepScroll;
  applySizes(root);
  // pictures the browser already has show at once, without the loading fade (a redrawn or turned card never blinks)
  root.querySelectorAll(".cimg img, .mimg img").forEach((i) => { if (i.complete && i.naturalWidth) i.parentElement.classList.add("ready"); });
  // later, so the work never lands in the middle of the card growing into its page
  setTimeout(() => { if (S.modal === m) prefetchOtherSide(m); }, 600);
}
const closeModal = () => {
  const shrink = S.modal ? fadeOut() : false;
  S.modal = null;
  if (!shrink) { faded = null; renderModal(); return; }
  const end = () => { $("#modal").classList.remove("closing"); if (!S.modal) renderModal(); };
  shrink.then(end, end);
};

/** Close and Back: a card opened from "+ Add cards" goes back to that search, anything else closes. */
const stepBack = () => { const again = S.modal?.again; if (!again) { closeModal(); return; } S.modal = again; renderModal(); };

/** A deck's cards for "+ Add to collection" in the open game: { user, target, name, need: [{ key, n, name, line }] }. all: every card, not only what's missing. */
const deckToAdd = (id, all) => (side() ? side().missing(id, all) : swuMissing(id, all));
function swuMissing(id, all) {
  const d = S.user.decks.find((x) => x.id === id);
  const list = all ? wholeDeck(d, { ones: ["leader", "leader2", "base"], maps: ["cards", "side"] }) : Object.entries(toAdd(deckNeeds(d), owned(), S.db.byId)).map(([key, n]) => ({ key, n }));
  return { user: S.user, target: targetBinder, name: d.name, need: list.filter((y) => S.db.byId.has(y.key)).map(({ key, n }) => { const c = S.db.byId.get(key); return { key, n, name: c.fullName, line: `${c.set} ${c.number}${c.variant !== "Normal" ? " " + c.variant : ""}` }; }) };
}
async function swuAddMissing(id, bid, all) {
  const w = swuMissing(id, all), made = bid === "new" && { id: newId(), name: w.name, trade: false, sort: "SET", slots: [] };
  if (!made && !S.user.binders.length) ensureBinder();
  let user = made ? { ...S.user, binders: [...S.user.binders, made] } : S.user;
  const b = made || user.binders.find((y) => y.id === bid) || targetBinder();
  for (const y of w.need) user = addToBinder(b.id, y.key, y.n, user);
  await commit(user, "add cards");
  return b;
}
/** Where "+ Add to collection" puts the cards: the picked binder, the usual one, or a new one. */
const addTarget = (m, w) => m.target ?? w.target()?.id ?? "new";
/** Bling up in the open game (the other seven games' side comes from js/bling.js). */
const SWU_BLING = {
  text: "Showcase and Prestige first, then Hyperspace Foil, Foil, Hyperspace, Normal (never the numbered Serialized ones)",
  ready: () => true, own: () => owned(), deck: () => curDeck(),
  plan: (d, only) => blingUp(d, S.db.byId, (c) => S.db.printings(c), owned(), only),
  short: (id) => S.db.byId.get(id)?.variant || id, where: () => "",
  pic: (id) => { const c = S.db.byId.get(id); return c ? cardImg(c, { effects: false }) : ""; },
  save: (d) => commit({ ...S.user, decks: S.user.decks.map((x) => (x.id === d.id ? d : x)) }, "bling up"),
};
const blingOf = () => side()?.bling || SWU_BLING;

const MODALS = {
  filters: filtersPanel,
  detail: modalDetail,
  confirm: (m) => `<h2>${esc(m.title)}</h2><p>${esc(m.text)}</p><div class="actions"><button class="btn sec" data-act="closeModal">Cancel</button><button class="btn ${m.danger ? "danger" : ""}" data-act="confirmYes">${esc(m.yes)}</button></div>`,
  info: (m) => `<h2>${esc(m.title)}</h2>${m.html}<div class="actions"><button class="btn" data-act="closeModal">OK</button></div>`,
  prompt: (m) => `<h2>${esc(m.title)}</h2><input type="text" id="promptIn" value="${esc(m.value || "")}" maxlength="60" autocomplete="off">
    ${m.trade !== undefined ? `<label class="switch"><input type="checkbox" id="promptTrade" ${m.trade ? "checked" : ""}> Trade binder</label>` : ""}
    <div class="actions"><button class="btn sec" data-act="closeModal">Cancel</button><button class="btn" data-act="promptOk">${esc(m.yes || "Save")}</button></div>`,
  addCards: (m) => {
    const a = side() ? side().adding() : swuAdding();
    return addCardsModal({ q: m.q, hint: a.hint, rows: a.rows(m.q || ""), more: a.more, wish: S.view?.type === "wish" });
  },
  picker: (m) => {
    const q = (m.q || "").toLowerCase();
    const list = S.db.uniqueCards.filter((c) => (!m.types || m.types.includes(c.type)) && (!q || c.identity.includes(q) || `${c.set} ${c.number}`.toLowerCase() === q)).slice(0, 80);
    return `<h2>${esc(m.title)}</h2><input type="search" id="pickQ" placeholder="Search" value="${esc(m.q || "")}" data-input="pickQ" autocomplete="off">
      <div class="mt8">${list.map((c) => `<div class="drow" data-act="pick" data-id="${esc(c.id)}"><span class="cost">${c.cost ?? "–"}</span><span class="nm">${esc(c.fullName)} <span class="set">${dots(c.aspects)} ${esc(c.type)}</span></span></div>`).join("") || `<p class="muted">No cards found.</p>`}</div>
      <div class="actions"><button class="btn sec" data-act="closeModal">Close</button></div>`;
  },
  bling: (m) => {
    const B = blingOf(), d = B.deck(), ready = B.ready();
    const head = `<h2>Bling up</h2><p class="muted">Swaps each card for its best-looking version: ${esc(B.text)}.</p>`;
    if (!d || ready !== true) return `${head}<p class="muted">${ready === "failed" ? "The list of versions couldn't load. Check the connection and try again." : "Looking up every version…"}</p><div class="actions"><button class="btn" data-act="closeModal">Close</button></div>`;
    const o = B.own(), { changes } = B.plan(d, m.ownedOnly);
    const rows = changes.map((ch) => `<div class="drow bl-row"><span class="nm grow"><b>${esc(ch.name)}</b><br><span class="set">${esc([...new Set(ch.from.map(B.short))].join(", "))} → ${ch.to.map(([id, n]) => {
      const own = (o[id] || 0) >= n, at = B.where(id);
      return `${n > 1 ? `${n}× ` : ""}<span class="${own ? "ok" : "warn"}">${esc(B.short(id))}${own ? "" : " (to get)"}</span>${at ? ` · ${esc(at)}` : ""}`; }).join(", ")}</span></span>
      <span class="w56">${B.pic(ch.to[0][0])}</span></div>`).join("");
    const toGet = m.ownedOnly ? 0 : changes.reduce((a, ch) => a + ch.to.filter(([id, n]) => (o[id] || 0) < n).length, 0);
    return `${head}
      <label class="switch"><input type="checkbox" data-act="blingOwned" ${m.ownedOnly ? "checked" : ""}><span><b>Only versions I own</b><br><span class="muted">${m.ownedOnly ? "Uses your best copies first; cards you don't own in a better version stay as they are." : "Picks the best version of all. The ones you don't own show in the Shop under Bling to get."}</span></span></label>
      ${changes.length ? `<p><b>${plural(changes.length, "card")} to change</b>${toGet ? ` · <span class="warn">${toGet} to get</span>` : ""}</p>${rows}` : `<p class="ok">${m.ownedOnly ? "Every card already uses the best version you own." : "Every card already uses its best version."}</p>`}
      <div class="actions"><button class="btn sec" data-act="closeModal">Cancel</button>${changes.length ? `<button class="btn" data-act="blingGo">Bling up ${plural(changes.length, "card")}</button>` : ""}</div>`;
  },
  versions: (m) => {
    const c = S.db.byId.get(m.id), o = owned();
    return `<h2>${esc(c.type)} version</h2><p><b>${esc(c.fullName)}</b></p>${S.db.printings(c).map((p) => `<div class="ver ${p.id === c.id ? "on" : ""}" data-act="pickVersion" data-id="${esc(p.id)}">
      <div class="w120">${cardImg(p, { effects: false })}</div><div class="grow"><b>${esc(p.variant)}${p.id === c.id ? " ✓" : ""}</b><div class="muted">${esc(p.set)} ${esc(p.number)} · own ${o[p.id] || 0}</div></div></div>`).join("")}
      <div class="actions"><button class="btn sec" data-act="closeModal">Cancel</button></div>`;
  },
  missing: (m) => {
    const d = S.user.decks.find((x) => x.id === m.deckId);
    const need = deckStats(d, owned()).need;
    return `<h2>Missing cards</h2>${need.map((n) => `<div class="drow"><b class="bad">${n.missing}x</b><span class="nm" data-act="openCard" data-id="${esc(n.sample.id)}">${esc(n.sample.fullName)}</span><span class="set">own ${n.owned} of ${n.needed}</span></div>`).join("")}
      <div class="actions"><button class="btn sec" data-act="closeModal">Close</button><button class="btn" data-act="addMissing">Add to collection</button></div>`;
  },
  addMissing: (m) => {
    const w = deckToAdd(m.deckId, m.all), total = w.need.reduce((a, y) => a + y.n, 0), bs = w.user.binders, target = addTarget(m, w);
    return `<h2>Add ${esc(w.name)} to your collection</h2>
      <p class="muted">Adds the cards in the versions the deck uses. Your current data is kept as an earlier version first.</p>
      <div class="seg"><button class="${m.all ? "" : "on"}" data-act="addMissingAll" data-v="0">Only missing cards</button><button class="${m.all ? "on" : ""}" data-act="addMissingAll" data-v="1">All cards</button></div>
      <p class="mt8">${total ? `<b>${plural(total, "card")}</b> will be added${m.all ? "" : " (cards you already own in any version are skipped)"}.` : `<span class="ok">You already own every card in this deck.</span>`}</p>
      <label class="muted">Add to</label>
      <select data-change="addMissingTarget" aria-label="Binder"><option value="new" ${target === "new" ? "selected" : ""}>A new binder "${esc(w.name)}"</option>${bs.map((b) => `<option value="${b.id}" ${b.id === target ? "selected" : ""}>${esc(b.name)}${b.trade ? " (trade)" : ""}</option>`).join("")}</select>
      <div class="actions"><button class="btn sec" data-act="closeModal">Cancel</button><button class="btn" data-act="addMissingGo" ${total ? "" : "disabled"}>Add ${plural(total, "card")}</button></div>
      ${w.need.map((y) => `<div class="small">${y.n} × ${esc(y.name)}${y.line ? ` · ${esc(y.line)}` : ""}</div>`).join("")}`;
  },
  importDeck: (m) => `<h2>Import a deck</h2>
    ${importTiles(m, "deckFile", ".json,.csv,.txt,application/json,text/csv,text/plain", true, "text")}
    ${pasteOpen(m, true, "text") ? `<div class="mt8"><textarea id="deckJson" placeholder='{"metadata":{"name":"…"},"leader":{"id":"LOF_003"},…}'>${esc(m.text || "")}</textarea>
      <p class="small muted mt6">SWUDB or Karabast deck JSON, or The Collector's own .txt, .csv or .json download. In a text list, leaders and the base are found by card type.</p></div>` : ""}
    ${linkBox(m, "swu", "deckJson", "")}
    <div class="actions"><button class="btn sec" data-act="closeModal">Cancel</button><button class="btn" data-act="importDeckGo">Import</button></div>`,
  quickAdd: (m) => {
    const c = m.set && m.num ? S.db.byId.get(`${m.set}_${String(m.num).padStart(3, "0")}`) : null;
    return `<h2>Quick add</h2><p class="muted">Type the set and the number printed at the bottom of the card.</p>
      <div class="row"><select id="qaSet" data-change="qaSet">${S.db.sets.map(([id, n]) => `<option value="${esc(id)}" ${m.set === id ? "selected" : ""}>${esc(id)} · ${esc(n)}</option>`).join("")}</select>
      <input type="text" id="qaNum" inputmode="numeric" pattern="[0-9]*" placeholder="No." value="${esc(m.num || "")}" data-input="qaNum" class="w110i"></div>
      ${c ? `<div class="row mt10"><div class="w110">${cardImg(c)}</div><div class="grow"><b>${esc(c.fullName)}</b><div class="muted">${esc(c.variant)} · own ${owned()[c.id] || 0}</div>
        <div class="muted">Adds to ${esc(targetBinder()?.name || "My collection (new)")}</div></div></div>` : m.num ? `<p class="bad">No card ${esc(m.set)} ${esc(m.num)}.</p>` : ""}
      <div class="actions"><button class="btn sec" data-act="closeModal">Close</button><button class="btn" data-act="qaAdd" ${c ? "" : "disabled"}>Add 1</button></div>`;
  },
  csv: (m) => importModal(m, "Star Wars: Unlimited", "csvFile", "csvPaste", "csvTarget", "csvGo", S.user.binders,
    "CSV (Set, CardNumber, Count, IsFoil, for example from HoloScan), JSON (SWUDB or Karabast deck, or a list of id and count), The Collector's own .txt, .csv and .json downloads, or a text list like \"3 Luke Skywalker, Faithful Friend\" or \"3x SOR 5\"."),
  backupPreview: (m) => `<h2>Replace your data?</h2><p>The backup has ${m.s.binders} binders with ${plural(m.s.cards, "card")}, and ${m.s.decks} decks.</p>
    <p class="muted">Now you have ${S.user.binders.length} binders and ${S.user.decks.length} decks. They'll be kept as an earlier version you can restore.</p>
    ${m.s.unknown ? `<p class="warn">${m.s.unknown} card ids aren't in the card data yet; they'll show once the data has them.</p>` : ""}
    <div class="actions"><button class="btn sec" data-act="closeModal">Cancel</button><button class="btn" data-act="backupReplace">Replace</button></div>`,
};

/** Shared import window: choose a file or paste a list, check what matched, pick the binder. */
// ------------------------------------------------------------ import from a link (js/links.js; pages are read by the read-link function)

const GAME_CODE = Object.fromEntries(Object.entries(LINK_GAMES).map(([k, v]) => [v, k]));
/** Which part of an import dialog is open: the pasted list or the link box (Ofek's pick: File, Paste and Link as three tiles in one row).
 * Deck dialogs open on the list (def); key is the dialog's list field. */
const pasteOpen = (m, def = false, key = "paste") => m.imp === "paste" || !!m[key] || (def && !m.imp && !linkOpen(m));
const linkOpen = (m) => m.imp === "link" || !!m.link || !!m.linkUrl;
/** The three tiles: File opens the file picker at once; Paste and Link open their part below. */
function importTiles(m, fileAct, accept, def = false, key = "paste") {
  const p = pasteOpen(m, def, key), l = linkOpen(m);
  return `<div class="imptiles" role="group" aria-label="How to import">
      <label class="imptile">${ICON.fileIn}<span>File</span><input type="file" accept="${esc(accept)}" hidden data-change="${fileAct}"></label>
      <button class="imptile ${p ? "on" : ""}" data-act="importMode" data-mode="paste" aria-pressed="${p}">${ICON.paste}<span>Paste</span></button>
      <button class="imptile ${l ? "on" : ""}" data-act="importMode" data-mode="link" aria-pressed="${l}">${ICON.link}<span>Link</span></button></div>`;
}
/** The link box, shown once its button is pressed. target is the list box it fills, then the button that reads that list. */
function linkBox(m, game, target, then) {
  if (!linkOpen(m)) return "";
  const l = m.link || {};
  return `<div class="panel mt8"><div class="row"><input type="url" id="linkUrl" class="grow" inputmode="url" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="https://…" value="${esc(m.linkUrl || "")}">
        <button class="btn sec" data-act="linkRead" data-game="${game}" data-target="${target}" data-then="${then}" ${l.busy ? "disabled" : ""}>${l.busy ? "Reading…" : "Read the link"}</button></div>
      <p class="small muted">Archidekt, SWUDB and Curiosa decks, a DotGG export link, or any page that lists cards as text. Moxfield and private pages can't be read.${SY.st.session ? "" : " Sign in under Account & sync to use links."}</p>
      ${l.moxfield ? `<p class="mt6"><b>Moxfield doesn't let other sites read its decks.</b> Copy the list from Moxfield instead:</p>
        <ol class="small cmsteps"><li>Open the deck on Moxfield and choose <b>Export</b>.</li><li>Copy the list as text.</li><li>Tap <b>Paste the list</b> and paste it in.</li></ol>
        <div class="row"><button class="btn" data-act="linkToPaste">Paste the list</button></div>`
      : l.error ? `<p class="bad">${esc(l.error)}</p>` : l.note ? `<p class="ok small">${esc(l.note)}</p>` : ""}
      ${l.other ? `<p class="mt6">That link is ${/^[AEIOU]/.test(l.label) ? "an" : "a"} ${esc(l.label)}.</p>
        <div class="row wrap"><button class="btn" data-act="linkSwitch">Import as a ${esc(l.other)}</button>
        <button class="btn sec" data-act="linkHere">${l.other === "deck" ? "Add its cards to a binder" : "Make it one deck"}</button></div>` : ""}</div>`;
}
/** Each game's two import dialogs: [modal kind, list field, button that reads the list]. */
const IMPORT_DIALOGS = {
  swu: { deck: ["importDeck", "deckJson", ""], collection: ["csv", "importText", "csvPaste"] },
  mtg: { deck: ["mDeckImport", "importText", "mDeckRead"], collection: ["mImport", "importText", "mImportPaste"] },
  fab: { deck: ["fDeckImport", "importText", "fDeckRead"], collection: ["fImport", "importText", "fImportPaste"] },
  sorcery: { deck: ["soDeckImport", "importText", "soDeckRead"], collection: ["soImport", "importText", "soImportPaste"] },
  onepiece: { deck: ["opDeckImport", "importText", "opDeckRead"], collection: ["opImport", "importText", "opImportPaste"] },
  cyberpunk: { deck: ["cpDeckImport", "importText", "cpDeckRead"], collection: ["cpImport", "importText", "cpImportPaste"] },
  lorcana: { deck: ["lcDeckImport", "importText", "lcDeckRead"], collection: ["lcImport", "importText", "lcImportPaste"] },
  pokemon: { deck: ["pkDeckImport", "importText", "pkDeckRead"], collection: ["pkImport", "importText", "pkImportPaste"] },
};
/** Puts the text read from a link into a dialog's list and reads it, as if it had been pasted. */
function linkFill(m, text, target, then, deckToBinder = false, label = "") {
  const t = deckToBinder ? asCollection(text) : text; // a deck's cards into a binder: only its card lines
  m.linked = { text: t, name: nameFromText(text) || label }; // the new binder starts with the deck's own name
  if (target === "deckJson") m.text = t; else m.paste = t;
  renderModal();
  if (then) document.querySelector(`#modal [data-act="${then}"]`)?.click();
}
const LINK_ACTIONS = {
  /** From the import screen's name note: adds the cards to the binder that already has the name. */
  impInstead(el) { const m = S.modal; if (!m?.result) return; m.target = el.dataset.id; renderModal(); },
  /** Opens the game's other import dialog with the link already read. */
  linkSwitch() {
    const l = S.modal?.link; if (!l?.other) return;
    const [kind, target, then] = IMPORT_DIALOGS[l.game][l.other];
    const m = S.modal = { kind, imp: "paste", link: { note: `Read the ${l.label}. Check the list below before importing.` } };
    if (kind === "importDeck") m.text = "";
    linkFill(m, l.text, target, then, false, l.other === "collection" ? l.label : "");
  },
  /** Keeps the link in this dialog anyway: a deck's cards into a binder, or a whole collection as one deck. */
  linkHere() {
    const m = S.modal, l = m?.link; if (!l?.other) return;
    m.link = { note: `Read the ${l.label}. Check the list below before importing.` };
    linkFill(m, l.text, l.target, l.then, l.other === "deck");
  },
  /** From the Moxfield note: closes the link box and opens Paste, ready for the exported list. */
  linkToPaste() {
    const m = S.modal; if (!m) return;
    delete m.link; delete m.linkUrl; m.imp = "paste"; renderModal();
    $("#importText")?.focus();
  },
  importMode(el) {
    const m = S.modal; if (!m) return;
    const k = el.dataset.mode;
    if (m.imp !== k) { m.imp = k; renderModal(); }
    document.querySelector(k === "link" ? "#linkUrl" : "#importText")?.focus();
  },
  async linkRead(el) {
    const m = S.modal; if (!m) return;
    const url = ($("#linkUrl")?.value || "").trim(), game = el.dataset.game, target = el.dataset.target, then = el.dataset.then;
    m.linkUrl = url;
    if (/^https:\/\/(www\.)?moxfield\.com\//i.test(url)) { m.link = { moxfield: true }; renderModal(); return; } // needs no sign-in to explain
    if (!SY.st.session) { m.link = { error: "Sign in under Account & sync first. Links are read through your account, so the reader can't be misused by others." }; renderModal(); return; }
    let plan;
    try { plan = linkPlan(url, game); } catch (e) { m.link = e.site === "moxfield" ? { moxfield: true } : { error: e.message }; renderModal(); return; }
    m.link = { busy: true }; renderModal();
    try {
      const r = await SY.readLink(plan.fetch);
      if (S.modal !== m) return; // the dialog was closed meanwhile
      if (!r?.ok) throw new Error(r?.error || "That link couldn't be read");
      const text = linkText(plan, r.text, r.type, game);
      const d = IMPORT_DIALOGS[game], here = d?.deck[0] === m.kind ? "deck" : "collection";
      // a deck link in collection import, or a collection link in deck import: ask, leaning to the link's own kind (Ofek's pick)
      if (d && plan.kind && plan.kind !== here) { m.link = { other: plan.kind, label: plan.label, text, game, target, then }; renderModal(); return; }
      m.link = { note: `Read the ${plan.label}. Check the list below before importing.` };
      linkFill(m, text, target, then, false, plan.kind === "collection" ? plan.label : "");
    } catch (e) {
      if (S.modal !== m) return;
      m.link = { error: e.message || "That link couldn't be read" }; renderModal();
    }
  },
};

/** The note under the new binder's name box. */
function importNote(m, binders) {
  const n = importName(m, binders);
  const q = (s) => `"<bdi>${esc(s)}</bdi>"`;
  if (!n.clash) return n.empty ? `<p class="small muted">Left empty, it will be called ${q(n.used)}.</p>` : "";
  return `<p class="small muted">You already have a binder called ${q(n.clash.name)}${n.renamed ? ", so this one gets a number" : ", so this makes a second one"}.</p>
    <button class="btn sec" data-act="impInstead" data-id="${esc(n.clash.id)}">Add to it instead</button>`;
}
function importModal(m, game, fileAct, pasteAct, targetAct, goAct, binders, formats) {
  const r = m.result, target = m.target ?? "new";
  m.binders = binders; // for the name box's note while typing
  const matched = r ? Object.values(r.add).reduce((a, n) => a + n, 0) : 0;
  return `<h2>Import collection</h2>
    <p class="muted">Adds ${esc(game)} cards to a binder. Your current data is kept as an earlier version first.</p>
    ${importTiles(m, fileAct, ".csv,.json,.txt,text/csv,application/json,text/plain")}
    ${pasteOpen(m) ? `<div class="mt8"><textarea id="importText" placeholder="One card per line">${esc(m.paste || "")}</textarea>
      <p class="small muted mt6">Accepts ${esc(formats)}</p>
      <button class="btn sec mt6" data-act="${pasteAct}">Read the list</button></div>` : ""}
    ${linkBox(m, GAME_CODE[game] || "swu", "importText", pasteAct)}
    ${m.error ? `<p class="bad">${esc(m.error)}</p>` : ""}
    ${r ? `<div class="panel mt8"><b>${r.lines} lines · ${plural(r.cards, "card")}</b><br><span class="ok">${plural(matched, "card")} matched</span>${r.unmatched.length ? ` · <span class="bad">${r.unmatched.reduce((a, u) => a + u.count, 0)} not found</span>` : ""}
        ${r.unmatched.length ? `<div class="small mt6">Not found (skipped): ${r.unmatched.slice(0, 60).map((u) => `${esc(u.label)}${u.count > 1 ? ` ×${u.count}` : ""}`).join(", ")}${r.unmatched.length > 60 ? ", …" : ""}</div>` : ""}</div>
      <p><b>Add to:</b></p>
      <label class="switch"><input type="radio" name="impb" data-act="${targetAct}" data-id="new" ${target === "new" ? "checked" : ""}> A new binder called</label>
      <div class="impname"><input type="text" id="impName" data-input="impName" dir="auto" maxlength="60" autocomplete="off" aria-label="New binder's name" aria-describedby="impNote" value="${esc(importName(m, binders).shown)}">
        <div id="impNote" aria-live="polite">${importNote(m, binders)}</div></div>
      ${binders.map((b) => `<label class="switch"><input type="radio" name="impb" data-act="${targetAct}" data-id="${b.id}" ${String(b.id) === String(target) ? "checked" : ""}> <bdi>${esc(b.name)}</bdi></label>`).join("")}
      <div class="actions"><button class="btn sec" data-act="closeModal">Cancel</button><button class="btn" data-act="${goAct}" ${matched ? "" : "disabled"}>Import ${plural(matched, "card")}</button></div>`
    : `<div class="actions"><button class="btn sec" data-act="closeModal">Cancel</button></div>`}`;
}

// ------------------------------------------------------------ popup menus

function renderMenu() {
  BACK?.changed();
  document.querySelector(".menu")?.remove();
  const m = S.menu; if (!m) return;
  const el = document.createElement("div");
  el.className = "menu";
  el.innerHTML = m.items.map(([label, act, extra]) => `<button data-act="${act}" ${extra || ""}>${esc(label)}</button>`).join("");
  document.body.appendChild(el);
  const r = m.anchor.getBoundingClientRect();
  const w = el.offsetWidth, h = el.offsetHeight;
  el.style.left = Math.max(8, Math.min(innerWidth - w - 8, r.right - w)) + "px";
  el.style.top = (r.bottom + h + 8 > innerHeight ? Math.max(8, r.top - h - 4) : r.bottom + 4) + "px";
}
function openMenu(anchor, items) {
  if (anchor.dataset.act === "menu") items = [...items.slice(0, -1), openingItem(), ["What's new", "whatsNew"], [S.updateReady ? "Update now" : "Check for updates", "appUpdate"], ...items.slice(-1)]; // the gear menu, in every game
  S.menu = { anchor, items }; renderMenu();
}
/** The formats of a deck. From the deck's ⋮ menu it takes that menu's place and has a way back; from the deck page's button it opens there. */
function formatMenu(el, back, items) { el.dataset.from === "menu" && S.menu ? openMenu(S.menu.anchor, [["‹ Back", back], ...items]) : openMenu(el, items); }
function closeMenu() { if (S.menu) { S.menu = null; renderMenu(); } }

// ------------------------------------------------------------ the opening on or off (kept on this device; js/intro.js reads it before the app starts)

const openingOff = () => { try { return localStorage.getItem("collector-opening") === "off"; } catch { return false; } };
/** "What's new": the recent updates (changes.json, written at deploy by tools/changes.py), grouped by day. */
function whatsNewHtml(list) {
  const days = new Map();
  for (const e of list) if (e && typeof e.d === "string" && typeof e.t === "string") (days.get(e.d) || days.set(e.d, []).get(e.d)).push(e.t);
  const label = (d) => { const t = new Date(d + "T12:00:00"); return isNaN(t) ? d : t.toLocaleDateString(undefined, { day: "numeric", month: "short", year: t.getFullYear() === new Date().getFullYear() ? undefined : "numeric" }); };
  return [...days].map(([d, ts]) => `<h3 class="wn-day">${esc(label(d))}</h3><ul class="wn">${ts.map((t) => `<li>${esc(t)}</li>`).join("")}</ul>`).join("");
}
const openingItem = () => [openingOff() ? "Opening video: off" : "Opening video: on", "openingToggle"];
const openingNote = () => toast("The opening won't show again. You can turn it back on in any game's gear menu.");
if (window.__openingOff) openingNote(); // "Don't show again" was tapped before the app had started
window.addEventListener("collector-opening-off", openingNote);

// ------------------------------------------------------------ actions

const curDeck = () => S.user.decks.find((d) => d.id === S.view?.id);

const A = {
  tab: (el) => { S.backToTree = null; S.tab = el.dataset.tab; S.view = null; render(); },
  // a binder opened from All my binders goes back there
  back: () => {
    const from = S.view?.type === "sync" ? S.syncFrom : null; S.syncFrom = null;
    if (from) { S.view = null; S.home = from.home; if (from.home === "tree") S.tree = { g: from.g }; render(); if (from.home === "tree") loadTreeSaved(); else loadHomeCounts(); return; }
    const g = S.view?.type === "binder" ? S.backToTree : null; S.backToTree = null; S.view = null; if (g) { S.home = "tree"; S.tree = { g }; } render();
  },
  openCollection: () => { S.view = { type: "collection", open: null, lim: 60, anim: true }; render(); },
  collSet: (el) => { const v = S.view; v.open = v.open === el.dataset.s ? null : el.dataset.s; v.lim = 60; render(); },
  collMore: () => { S.view.lim += 120; render(); },
  backdrop: (el, e) => { if (e.target === el) closeModal(); },
  closeModal: () => stepBack(),
  menu: (el) => { (isMtg() ? A.mMenu(el) : S.game === "fab" ? A.fMenu(el) : S.game === "sorcery" ? A.soMenu(el) : S.game === "onepiece" ? A.opMenu(el) : S.game === "pokemon" ? A.pkMenu(el) : S.game === "cyberpunk" ? A.cpMenu(el) : S.game === "lorcana" ? A.lcMenu(el) : openMenu(el, [["Account & sync", "openSync"], ["Backup & restore", "openBackup"], liteItem(), ["About and data", "about"]])); },
  openingToggle: () => {
    closeMenu();
    const off = !openingOff();
    try { if (off) localStorage.setItem("collector-opening", "off"); else localStorage.removeItem("collector-opening"); } catch { toast("This browser blocked storage, so the choice can't be kept"); return; }
    toast(off ? "The opening video is off on this device" : "The opening video plays the next time you open the app");
  },
  flipCard: () => { S.modal.back = !S.modal.back; renderModal(); },
  // the sign-in page is a game page, so it has to leave the home page (and All my binders) first; Back returns there
  syncAskGo: () => { closeModal(); A.openSync(); setTimeout(() => $("#syEmail")?.focus(), 50); },
  syncAskLater: () => closeModal(),
  syncAskNever: () => { closeModal(); store.setPref("noAccount", true); toast("You can sign in any time from the gear → Account & sync"); },
  openSync: () => { closeMenu(); S.syncFrom = S.home ? { home: S.home, g: S.tree?.g ?? null } : null; S.home = false; S.view = { type: "sync" }; render(); },
  syncIn: async (el) => {
    const email = $("#syEmail").value.trim(), pw = $("#syPw").value;
    if (!email || pw.length < 8) { S.syncMsg = "Enter your email and a password of at least 8 characters."; render(); return; }
    el.disabled = true;
    try {
      if (el.dataset.mode === "up") { const r = await SY.signUp(email, pw); S.syncMsg = r === "confirm" ? "Account created. Open the confirmation email, tap the link, then come back and sign in." : null; }
      else { await SY.signIn(email, pw); S.syncMsg = null; }
    } catch (e) { S.syncMsg = e.message; }
    render();
  },
  syncPass: async (el) => {
    const p1 = $("#syP1").value, p2 = $("#syP2")?.value;
    if (p1.length < 10) { S.syncMsg = "Use a sync passphrase of at least 10 characters."; render(); return; }
    if (p2 !== undefined && p1 !== p2) { S.syncMsg = "The two passphrases don't match."; render(); return; }
    el.disabled = true; el.textContent = "Working…";
    try { await SY.setPassphrase(p1); S.syncMsg = null; toast("Sync is on"); } catch (e) { S.syncMsg = e.message; }
    render();
  },
  syncNow: async () => { await SY.syncAll(); toast(SY.st.error ? "Sync failed: " + SY.st.error : "Synced"); render(); },
  syncOut: () => { S.modal = { kind: "confirm", title: "Sign out of sync?", text: "Your data stays on this device. It just stops syncing until you sign in again.", yes: "Sign out", then: "syncOutGo" }; renderModal(); },
  home: () => { if (!HOME_ON) return; S.backToTree = null; closeMenu(); S.modal = null; S.view = null; S.home = true; render(); loadHomeCounts(); },
  pickGame: (el) => {
    const g = el.dataset.g;
    if (!GAME_NAMES[g]) return;
    S.home = false;
    if (g !== S.game) {
      S.game = g; S.view = null; resetFilters();
      if (!Object.keys(TABS).includes(S.tab) || (side()?.tabs && !side().tabs.includes(S.tab))) S.tab = "cards";
      store.setPref("game", g);
    }
    render();
  },
  gameMenu: (el) => openMenu(el, Object.entries(GAME_NAMES).map(([k]) => [(k === S.game ? "✓ " : "") + GAME_FULL[k], "game", `data-g="${k}"`])),
  game: (el) => {
    const g = el.dataset.g;
    closeMenu();
    if (g === S.game || !GAME_NAMES[g]) return;
    S.game = g; S.view = null; resetFilters(); S.modal = null;
    if (!Object.keys(TABS).includes(S.tab) || (side()?.tabs && !side().tabs.includes(S.tab))) S.tab = "cards";
    store.setPref("game", g);
    render();
  },
  csvImport: () => { closeMenu(); S.modal = { kind: "csv" }; renderModal(); },
  csvPaste: () => { const t = $("#importText").value; S.modal.paste = t; readImport(t); },
  csvTarget: (el) => { S.modal.target = el.dataset.id; },
  csvGo: async () => {
    const m = S.modal, r = m.result;
    let user = S.user, bid;
    const target = m.target ?? "new";
    if (target === "new" || !user.binders.some((b) => String(b.id) === String(target))) {
      const b = { id: newId(), name: importName(m, user.binders).used, trade: false, sort: "SET", slots: [] };
      user = { ...user, binders: [...user.binders, b] }; bid = b.id;
    } else bid = Number(target);
    for (const [id, n] of Object.entries(r.add)) user = addToBinder(bid, id, n, user);
    closeModal();
    await commit(user, "import collection");
    SC.added(m);
    toast(`Imported ${plural(sum(r.add), "card")} into ${user.binders.find((b) => b.id === bid)?.name || "your binder"}`);
  },
  openBackup: () => { closeMenu(); S.view = { type: "backup" }; render(); fillSnapshots(); },
  whatsNew: async () => {
    closeMenu();
    S.modal = { kind: "info", title: "What's new", html: `<p class="muted">Loading…</p>` }; renderModal();
    let list;
    try { list = await fetchJson("changes.json"); } catch { list = null; }
    if (S.modal?.title !== "What's new") return;
    S.modal.html = Array.isArray(list) && list.length ? whatsNewHtml(list) : `<p class="muted">The list of updates couldn't load. Check your connection and try again.</p>`;
    renderModal();
  },
  about: () => { closeMenu(); S.modal = { kind: "info", title: "About The Collector", html: `<p>Unofficial fan-made tracker for Star Wars: Unlimited. Not affiliated with Lucasfilm, Disney or Fantasy Flight Games.</p>
    <p class="muted">${S.db.cards.length} printings in ${S.db.sets.length} sets. Card data and images: SWU-DB. Cardmarket prices from ${esc((S.db.pricesDate || "").slice(0, 10))}; TCGplayer prices via SWU-DB. Data refreshes daily.</p>
    <p class="muted">Your binders and decks are stored only in this browser on this device. Nothing is sent anywhere.</p>` }; renderModal(); },

  // welcome
  welcomePick: (el) => { const w = S.welcome, id = Number(el.dataset.id); w.chosen.has(id) ? w.chosen.delete(id) : w.chosen.add(id); render(); },
  welcomeOwned: () => { S.welcome.owned = !S.welcome.owned; render(); },
  welcomeStart: () => startWith(S.starterDecks.filter((d) => S.welcome.chosen.has(d.id)), S.welcome.owned && S.welcome.chosen.size > 0),

  // cards
  // the price row is the same in every game, so its handlers are too
  cardsClear: () => { const { sort } = cardFilters(); if (side()) side().clearCards(); else S.cards = newSwuCards(); cardFilters().sort = sort; render(); },
  // the Filters panel of the Cards screen and the picks shown under its search box, in every game (controls.js)
  cardsFilters: () => { closeMenu(); S.modal = { kind: "filters" }; renderModal(); },
  cardsDrop: (el) => { const f = cardFilters(); dropFilter(f, el.dataset.k, el.dataset.v); f.limit = 60; render(); },
  cardsMore: () => { S.cards.limit += 120; render(); },
  openCard: (el) => {
    const keep = S.modal?.kind === "detail" ? S.modal : null;
    S.modal = { kind: "detail", id: el.dataset.id, binderId: Number(el.dataset.binder) || keep?.binderId || targetBinder()?.id, deckAdd: keep?.deckAdd, again: keep?.again };
    renderModal();
  },
  own: async (el) => {
    let user = S.user;
    if (!user.binders.length) { ensureBinder(); user = S.user; }
    const bid = S.modal.binderId && user.binders.some((b) => b.id === S.modal.binderId) ? S.modal.binderId : targetBinder().id;
    S.modal.binderId = bid;
    const id = el.dataset.id, d = Number(el.dataset.d);
    // the copy to take away may be in another binder than the one picked under "Add and remove in": take it from there
    const has = (b) => b.slots.some((x) => x.id === id);
    let from = bid;
    if (d < 0 && !has(user.binders.find((b) => b.id === bid))) {
      const other = user.binders.find((b) => has(b) && !b.trade) || user.binders.find(has);
      if (!other) return;
      from = other.id; toast(`Removed one from ${other.name}`);
    }
    await commit(addToBinder(from, id, d, user));
  },

  // binders
  newBinderMenu: (el) => openMenu(S.menu?.anchor || el, [["New binder", "newBinder"], ["New wish list", "wishNew"], ["Import collection (CSV, JSON, TXT)", "csvImport"], ["Export whole collection ›", "collectionDlMenu"]]),
  collectionDlMenu: () => openMenu(S.menu.anchor, [["‹ Back", "newBinderMenu"], ...downloadItems("swuDl", 'data-w="all"', [["SWUDB collection (.csv)", "collectionCsv"]])]),
  binderDlMenu: () => openMenu(S.menu.anchor, [["‹ Back", "binderMenu"], ...downloadItems("swuDl", 'data-w="binder"', [["SWUDB collection (.csv)", "binderCsv"]])]),
  deckDlMenu: () => openMenu(S.menu.anchor, [["‹ Back", "deckMenu"], ...downloadItems("swuDl", 'data-w="deck"', [["SWUDB or Karabast deck (.json)", "deckDownload"]])]),
  swuDl: (el) => {
    closeMenu();
    const f = el.dataset.f, w = el.dataset.w, date = new Date().toLocaleDateString("en-CA");
    if (w === "deck") {
      const d = curDeck();
      return download(...listFile(f, d.name, { game: "Star Wars: Unlimited", type: "deck", name: d.name, format: SWU_FORMATS[swuFormat(d)].name },
        deckRows([["Leader", Object.fromEntries([d.leader, d.leader2].filter(Boolean).map((k) => [k, 1]))], ["Base", d.base ? { [d.base]: 1 } : {}], ["Deck", d.cards], ["Sideboard", d.side]], swuRow)));
    }
    const bs = w === "all" ? S.user.binders : [S.user.binders.find((x) => x.id === S.view.id)];
    const name = w === "all" ? `star-wars-collection-${date}` : bs[0].name;
    download(...listFile(f, name, { game: "Star Wars: Unlimited", type: w === "all" ? "collection" : "binder", name: w === "all" ? "Whole collection" : bs[0].name }, binderRows(bs, swuRow, w === "all")));
  },
  collectionCsv: () => { closeMenu(); download(fileName(`star-wars-collection-${new Date().toLocaleDateString("en-CA")}`, "csv"), swuCsv(S.user.binders), "text/csv"); },
  binderCsv: () => { closeMenu(); const b = S.user.binders.find((x) => x.id === S.view.id); download(fileName(b.name, "csv"), swuCsv([b]), "text/csv"); },
  newBinder: () => { closeMenu(); S.modal = { kind: "prompt", title: "New binder", value: "", trade: false, yes: "Create", then: "createBinder" }; renderModal(); $("#promptIn")?.focus(); },
  cardsCol: (el) => { const c = S.cards.cols, k = el.dataset.k, i = c.indexOf(k); i < 0 ? c.push(k) : c.splice(i, 1); S.cards.limit = 60; render(); },
  binderCol: (el) => { const c = S.view.cols || (S.view.cols = []), k = el.dataset.k, i = c.indexOf(k); i < 0 ? c.push(k) : c.splice(i, 1); render(); },
  openBinder: (el) => { S.view = { type: "binder", id: Number(el.dataset.id), page: 0 }; render(); },
  binderMenu: (el) => { const b = S.user.binders.find((x) => x.id === S.view.id); openMenu(S.menu?.anchor || el, [[b.trade ? "Unmark trade binder" : "Mark as trade binder", "binderTrade"], ["Copy card list", "binderShare"], ["Download ›", "binderDlMenu"], ["Save for offline", "binderOffline"], ["Cover colour", "binderCover"], ["Rename", "binderRename"], ["Delete binder", "binderDelete"]]); },
  binderTrade: () => { closeMenu(); editBinder(S.view.id, (b) => ({ ...b, trade: !b.trade })); },
  binderShare: async () => {
    closeMenu();
    const b = S.user.binders.find((x) => x.id === S.view.id);
    const [eur] = binderValue(b);
    const lines = [...b.slots].sort((x, y) => x.pos - y.pos).map((s) => { const c = S.db.byId.get(s.id); if (!c) return null; const e = S.db.eur(c); return `${s.qty}x ${c.fullName} (${c.set} ${c.number}, ${c.variant})${e != null ? ` ~€${e.toFixed(2)}` : ""}`; }).filter(Boolean);
    await copy(`${b.trade ? "Trade binder" : "Binder"}: ${b.name}\n${lines.join("\n")}\nTotal ~€${eur.toFixed(2)}`, "Card list copied");
  },
  binderCover: () => { closeMenu(); const b = S.user.binders.find((x) => x.id === S.view.id); S.modal = { kind: "info", title: "Cover colour", html: coverPicker("setCover", coverOf(b)) }; renderModal(); },
  setCover: (el) => { const c = el.dataset.c; editBinder(S.view.id, (x) => { const n = { ...x }; if (c) n.colour = c; else delete n.colour; return n; }); S.modal = null; renderModal(); },
  binderRename: () => { closeMenu(); const b = S.user.binders.find((x) => x.id === S.view.id); S.modal = { kind: "prompt", title: "Rename binder", value: b.name, then: "renameBinder" }; renderModal(); },
  binderDelete: (el) => { closeMenu(); const id = Number(el?.dataset?.id) || S.view?.id, b = S.user.binders.find((x) => x.id === id); if (!b) return; S.modal = { id, kind: "confirm", title: `Delete ${b.name}?`, text: `The ${plural(b.slots.reduce((a, s) => a + s.qty, 0), "card")} in it will no longer count as owned. You can undo it from Backup & restore, Earlier versions.`, yes: "Delete", danger: true, then: "deleteBinderGo" }; renderModal(); },
  // a binder's "+ Add cards", in every game: search, open a card, add the version you have, and Close goes back to the search
  addCards: () => { S.modal = { kind: "addCards", q: "" }; renderModal(); $("#addQ")?.focus(); },
  addOpen: (el) => { const again = S.modal; A[el.dataset.go]?.(el); if (S.modal && S.modal !== again) S.modal.again = again; },
  binderFilters: () => { S.view.fopen = !S.view.fopen; render(); },
  binderClear: () => { S.view.f = {}; render(); },

  // decks
  hideDragTip: () => { S.prefs.dragTipHidden = true; store.setPref("dragTipHidden", true); render(); },
  hideTip: () => { S.prefs.tipHidden = true; store.setPref("tipHidden", true); render(); },
  deckFilters: () => { S.decks.filters = !S.decks.filters; render(); },
  deckStatus: (el) => { S.decks.status = S.decks.status === el.dataset.k ? null : el.dataset.k; render(); },
  deckFmt: (el) => { const f = side() ? side().deckFilter() : S.decks, k = el.dataset.k; f.fmt = f.fmt === k ? null : k; render(); }, // every game
  deckAspect: (el) => { const s = S.decks.aspects, k = el.dataset.k; s.has(k) ? s.delete(k) : s.add(k); render(); },
  newDeckMenu: (el) => openMenu(S.menu?.anchor || el, [["New Premier deck", "newDeck", 'data-f="premier"'], ["New Twin Suns deck", "newDeck", 'data-f="twinsuns"'], ["Starting decks ›", "starterMenu"], ["Import a deck", "importDeck"]]),
  starterMenu: () => openMenu(S.menu.anchor, [["‹ Back", "newDeckMenu"], ...S.starterDecks.map((d) => [d.name, "addStarter", `data-id="${d.id}"`])]),
  addStarter: (el) => {
    closeMenu();
    const s = S.starterDecks.find((d) => d.id === Number(el.dataset.id)); if (!s) return;
    // the same starting deck again: ask first, so a double tap doesn't make a second copy
    if (S.user.decks.some((d) => d.name === s.name)) { S.modal = { kind: "confirm", title: `Add ${s.name} again?`, text: "You already have this deck. Adding it again makes a second copy.", yes: "Add again", then: "addStarterGo", sid: s.id }; renderModal(); return; }
    CONFIRM.addStarterGo({ sid: s.id });
  },
  newDeck: (el) => { closeMenu(); const f = SWU_FORMATS[el?.dataset?.f] ? el.dataset.f : "premier"; S.modal = { kind: "picker", title: f === "twinsuns" ? "New Twin Suns deck: choose the first leader" : "New deck: choose a leader", types: ["Leader"], q: "", then: "createDeck", format: f }; renderModal(); },
  importDeck: () => { closeMenu(); S.modal = { kind: "importDeck", text: "" }; renderModal(); },
  importDeckGo: async () => {
    const text = $("#deckJson")?.value ?? S.modal?.text ?? "";
    let d;
    let missed = 0;
    try { const r = deckImportAny(text, newId(), S.db); d = r.deck; missed = r.unmatched.reduce((a, u) => a + u.count, 0); } catch (e) { toast(e.message || "That deck couldn't be read"); return; }
    if (!d.leader && !sum(d.cards)) { toast(missed ? `None of the ${plural(missed, "card")} were found` : "The deck has no leader and no cards"); return; }
    const unknown = [d.leader, d.base, ...Object.keys(d.cards), ...Object.keys(d.side)].filter((x) => x && !S.db.byId.has(x));
    closeModal();
    await commit({ ...S.user, decks: [d, ...S.user.decks] }, "import deck");
    S.view = { type: "deck", id: d.id }; render();
    if (unknown.length) toast(`${unknown.length} card ids weren't found (for example promo cards)`);
    else if (missed) toast(`${plural(missed, "card")} weren't found and were left out`);
  },
  openDeck: (el) => { S.view = { type: "deck", id: Number(el.dataset.id) }; render(); },
  deleteDeckNow: (el) => { const d = S.user.decks.find((x) => x.id === Number(el.dataset.id)); if (!d) return; CONFIRM.deleteDeckGo({ id: d.id }); toast(`Deleted ${d.name}. You can undo it from Backup & restore, Earlier versions.`); },
  deleteDeck: (el) => { const d = S.user.decks.find((x) => x.id === Number(el.dataset.id)); S.modal = { kind: "confirm", title: `Delete ${d.name}?`, text: "You can undo it from Backup & restore, Earlier versions.", yes: "Delete", danger: true, then: "deleteDeckGo", id: d.id }; renderModal(); },
  deckMenu: (el) => openMenu(S.menu?.anchor || el, [["Change format", "deckFormatMenu", 'data-from="menu"'], ["Copy deck JSON", "deckCopy"], ["Download ›", "deckDlMenu"], ["Bling up", "blingOpen"], ["Add cards to collection", "addMissing"], ["Save for offline", "deckOffline"], ["Rename", "deckRename"], ["Delete deck", "deleteDeck", `data-id="${S.view.id}"`]]),
  // Bling up: every card in its best-looking version; "Only versions I own" (on at first) or the best of all versions
  blingOpen: () => { closeMenu(); S.modal = { kind: "bling", ownedOnly: S.prefs.blingOwned !== false }; renderModal(); },
  blingOwned: (el) => { S.modal.ownedOnly = el.checked; S.prefs.blingOwned = el.checked; store.setPref("blingOwned", el.checked); renderModal(); },
  blingGo: async () => {
    const B = blingOf(), d = B.deck(); if (!d || B.ready() !== true) return;
    const { deck, changes } = B.plan(d, S.modal.ownedOnly);
    closeModal();
    if (!changes.length) return;
    await B.save(deck);
    toast(`Blinged up ${plural(changes.length, "card")}. Undo from Backup & restore, Earlier versions.`);
  },
  binderOffline: () => { closeMenu(); const b = S.user.binders.find((x) => x.id === S.view.id); OFF.open(swuSpec(`swu:binder:${b.id}`, b.name, b.slots.map((s) => s.id))); },
  deckOffline: () => { closeMenu(); const d = curDeck(); OFF.open(swuSpec(`swu:deck:${d.id}`, d.name, [d.leader, d.leader2, d.base, ...Object.keys(d.cards), ...Object.keys(d.side)])); },
  deckCopy: () => { closeMenu(); copy(deckExport(curDeck()), "Deck JSON copied"); },
  deckDownload: () => { closeMenu(); const d = curDeck(); download(`${d.name.replace(/[^\w -]+/g, "").trim() || "deck"}.json`, deckExport(d)); },
  deckRename: () => { closeMenu(); S.modal = { kind: "prompt", title: "Rename deck", value: curDeck().name, then: "renameDeck" }; renderModal(); },
  deckVisual: (el) => { S.prefs.deckVisual = el.dataset.v === "1"; store.setPref("deckVisual", S.prefs.deckVisual); render(); },
  deckCount: (el) => changeDeckCount(el.dataset.id, el.dataset.side === "1", Number(el.dataset.d)),
  deckCardMenu: (el) => openMenu(el, [["+1 copy", "deckMenuCount", `data-id="${esc(el.dataset.id)}" data-side="${el.dataset.side}" data-d="1"`], ["−1 copy", "deckMenuCount", `data-id="${esc(el.dataset.id)}" data-side="${el.dataset.side}" data-d="-1"`], ["Open card", "openCard", `data-id="${esc(el.dataset.id)}"`]]),
  deckMenuCount: (el) => { closeMenu(); changeDeckCount(el.dataset.id, el.dataset.side === "1", Number(el.dataset.d)); },
  deckAdd: (el) => { S.modal = { kind: "picker", title: el.dataset.side === "1" ? "Add to sideboard" : "Add to deck", q: "", then: "pickToDeck", side: el.dataset.side === "1" }; renderModal(); },
  deckAddCard: (el) => { const side = S.modal.deckAdd.side; changeDeckCount(el.dataset.id, side, 1); toast("Added"); },
  deckFormatMenu: (el) => formatMenu(el, "deckMenu", Object.entries(SWU_FORMATS).map(([k, f]) => [(swuFormat(curDeck()) === k ? "✓ " : "") + f.name, "deckSetFormat", `data-f="${k}"`])),
  deckSetFormat: (el) => { closeMenu(); if (SWU_FORMATS[el.dataset.f]) editDeck(S.view.id, (d) => ({ ...d, format: el.dataset.f })); },
  pickLeader2: () => { S.modal = { kind: "picker", title: "Choose the second leader", types: ["Leader"], q: "", then: "setLeader2" }; renderModal(); },
  pickLeader: () => { S.modal = { kind: "picker", title: "Choose a leader", types: ["Leader"], q: "", then: "setLeader" }; renderModal(); },
  pickBase: () => { S.modal = { kind: "picker", title: "Choose a base", types: ["Base"], q: "", then: "setBase" }; renderModal(); },
  leaderVersion: (el) => { const d = curDeck(); const id = d[el.dataset.k]; if (!id) return; S.modal = { kind: "versions", id, field: el.dataset.k }; renderModal(); },
  pickVersion: (el) => { const f = S.modal.field; closeModal(); editDeck(S.view.id, (d) => ({ ...d, [f]: el.dataset.id })); },
  showMissing: () => { S.modal = { kind: "missing", deckId: S.view.id }; renderModal(); },
  addMissing: () => { closeMenu(); S.modal = { kind: "addMissing", deckId: S.modal?.deckId ?? S.view.id, all: false }; renderModal(); },
  addMissingAll: (el) => { S.modal.all = el.dataset.v === "1"; renderModal(); },
  addMissingGo: async () => {
    const m = S.modal, w = deckToAdd(m.deckId, m.all), n = w.need.reduce((a, y) => a + y.n, 0), bid = addTarget(m, w);
    closeModal();
    const b = await (side() || { addMissing: swuAddMissing }).addMissing(m.deckId, bid, m.all);
    toast(`Added ${plural(n, "card")} to ${b.name}`);
  },

  // shop
  shopDeck: (el) => { const id = Number(el.dataset.id); S.shop.has(id) ? S.shop.delete(id) : S.shop.add(id); render(); },
  copyWants: () => {
    const decks = S.user.decks.filter((d) => S.shop.has(d.id));
    copy(wantsList(missingFor(decks.map(deckNeeds), owned(), S.db.byId)), "Wants list copied. The steps are under the buttons.");
  },

  // quick add
  quickAdd: () => { if (isMtg()) { if (S.m.db && S.m.user) A.mQuick(); return; } if (!S.db || S.needsSetup) return; S.modal = { kind: "quickAdd", set: S.modal?.set || S.db.setOrder.at(-1), num: "" }; renderModal(); $("#qaNum")?.focus(); },
  qaAdd: async () => {
    const m = S.modal;
    const id = `${m.set}_${String(m.num).padStart(3, "0")}`;
    if (!S.user.binders.length) ensureBinder();
    await commit(addToBinder(targetBinder().id, id, 1));
    toast(`Added ${S.db.byId.get(id).fullName}`);
    m.num = ""; renderModal(); $("#qaNum")?.focus();
  },

  // generic modal answers
  pick: (el) => PICK[S.modal.then](el.dataset.id),
  promptOk: () => { const v = $("#promptIn").value.trim(); if (!v) return; const m = S.modal; closeModal(); PROMPT[m.then](v, m); },
  confirmYes: () => { const m = S.modal; closeModal(); CONFIRM[m.then](m); },

  // backup page
  exportBackup: async () => {
    const p1 = $("#pw1").value, p2 = $("#pw2").value;
    if (p1 && (p1.length < 8 || p1 !== p2)) return;
    $("#expbtn").disabled = true; $("#expbtn").textContent = "Working…";
    try {
      const text = await store.writeBackup(S.user, p1 || null);
      $("#pw1").value = ""; $("#pw2").value = "";
      download(`the-collector-backup-${new Date().toLocaleDateString("en-CA")}.json`, text);
    } catch (e) { toast("Couldn't export: " + e.message); }
    $("#expbtn").disabled = false; $("#expbtn").textContent = "Export backup";
  },
  openEncrypted: async () => {
    const pw = $("#bkpw").value; if (!pw) return;
    try { previewBackup(await store.readBackup(S.view.opened, pw)); S.view.opened = null; }
    catch (e) { toast(e.message); }
  },
  cancelOpen: () => { S.view.opened = null; render(); },
  backupReplace: async () => { const u = resortAll(S.modal.user); closeModal(); S.view = null; await commit(keepWants(u, S.user), "before import backup"); toast("Backup imported"); },
  restoreSnap: (el) => { const s = S.snaps[Number(el.dataset.i)]; S.modal = { kind: "confirm", title: "Restore this version?", text: `Your binders and decks go back to ${store.fmtTime(s.time)}. Your current data is kept as an earlier version first.`, yes: "Restore", then: "restoreGo", snap: s }; renderModal(); },
};

const PICK = {
  createDeck: async (id) => {
    const c = S.db.byId.get(id);
    const d = { id: newId(), name: c.name, format: S.modal.format || "premier", leader: id, leader2: null, base: null, cards: {}, side: {}, check: new Set(), starter: false };
    closeModal(); await commit({ ...S.user, decks: [d, ...S.user.decks] });
    S.view = { type: "deck", id: d.id }; render();
  },
  setLeader: (id) => { closeModal(); editDeck(S.view.id, (d) => ({ ...d, leader: id })); },
  setLeader2: (id) => { closeModal(); editDeck(S.view.id, (d) => ({ ...d, leader2: id })); },
  setBase: (id) => { closeModal(); editDeck(S.view.id, (d) => ({ ...d, base: id })); },
  pickToDeck: (id) => { const side = S.modal.side; S.modal = { kind: "detail", id, deckAdd: { side } }; renderModal(); },
};
const PROMPT = {
  createBinder: (name) => { const b = { id: newId(), name, trade: $("#promptTrade")?.checked || false, sort: "SET", slots: [] }; commit({ ...S.user, binders: [...S.user.binders, b] }); },
  renameBinder: (name) => editBinder(S.view.id, (b) => ({ ...b, name })),
  renameDeck: (name) => editDeck(S.view.id, (d) => ({ ...d, name })),
};
MODALS.treePick = () => `<h2>Which game do you play?</h2>
  <p>Pick one to start with a ready-made deck. You can add the other games any time.</p>
  <div class="gpick">${HOME_GAMES.map((h) => `<button class="btn sec" data-act="treePickGo" data-g="${h.g}">${esc(GAME_FULL[h.g])}</button>`).join("")}</div>
  <div class="actions"><button class="btn sec" data-act="closeModal">Not now</button></div>`;
MODALS.syncAsk = () => SY.st.ended ? `<h2>Sign in again to keep syncing</h2>
  <p>Your sign-in on this device has ended, so changes made here aren't syncing. Your cards are still on this device, and they sync as soon as you sign in again.</p>
  <div class="actions"><button class="btn sec" data-act="syncAskLater">Not now</button><button class="btn" data-act="syncAskGo">Sign in again</button></div>` : `<h2>Sign in to sync</h2>
  <p>Sign in to keep your Star Wars, Magic, Flesh and Blood, Sorcery, One Piece, Pokémon, Cyberpunk and Lorcana collections the same on all your devices. Your cards are encrypted on your device before upload.</p>
  <div class="actions"><button class="btn sec" data-act="syncAskLater">Not now</button><button class="btn" data-act="syncAskGo">Sign in / Create account</button></div>
  <p class="center mt8"><button class="txt small" data-act="syncAskNever">Use without an account</button></p>`;
const CONFIRM = {
  addStarterGo: async (m) => {
    const s = S.starterDecks.find((d) => d.id === m.sid); if (!s) return;
    const d = { ...s, id: newId(), cards: { ...s.cards }, side: { ...s.side }, check: new Set(), starter: false };
    await commit({ ...S.user, decks: [d, ...S.user.decks] }, "add starting deck");
    S.view = { type: "deck", id: d.id }; render();
    toast(`${d.name} added`);
  },
  syncOutGo: async () => { await SY.signOut(); render(); },
  deleteBinderGo: async (m) => { const id = m.id; if (S.view?.id === id) S.view = null; await commit({ ...S.user, binders: S.user.binders.filter((b) => b.id !== id) }, "delete binder"); },
  deleteDeckGo: async (m) => { if (S.view?.id === m.id) S.view = null; await commit({ ...S.user, decks: S.user.decks.filter((d) => d.id !== m.id) }, "delete deck"); },
  restoreGo: async (m) => { try { const u = resortAll(decodeUser(m.snap.data)); await commit(keepWants(u, S.user), "before restore"); toast("Restored"); fillSnapshots(); } catch { toast("That version couldn't be read"); } },
};

function changeDeckCount(id, side, delta) {
  editDeck(S.view.id, (d) => {
    const key = side ? "side" : "cards";
    const m = { ...d[key] };
    // the shown printing may be one you own; edit the deck's own printing of that card
    if (!(id in m)) { const c = S.db.byId.get(id); const own = Object.keys(m).find((k) => S.db.byId.get(k)?.identity === c?.identity); if (own) id = own; }
    const n = (m[id] || 0) + delta;
    if (n <= 0) delete m[id]; else m[id] = Math.min(99, n);
    return { ...d, [key]: m };
  });
}

function previewBackup(u) {
  try { S.modal = { kind: "backupPreview", user: u, s: store.checkBackup(u, S.db.byId) }; renderModal(); }
  catch (e) { toast(e.message); }
}

async function copy(text, msg) {
  try { await navigator.clipboard.writeText(text); toast(msg); }
  catch { S.modal = { kind: "info", title: "Copy this", html: `<textarea readonly>${esc(text)}</textarea>` }; renderModal(); }
}
/** Star Wars cards as SWUDB's collection CSV (Set,CardNumber,Count,IsFoil, True/False), which this app imports too. Same cards are added up. */
function swuCsv(binders) {
  const n = new Map();
  for (const b of binders) for (const s of b.slots) if (S.db.byId.has(s.id)) n.set(s.id, (n.get(s.id) || 0) + s.qty);
  const rows = [...n].map(([id, q]) => { const c = S.db.byId.get(id), num = parseInt(c.number, 10); return [c.set, Number.isFinite(num) ? num : c.number, q, c.foil ? "True" : "False"]; })
    .sort((x, y) => String(x[0]).localeCompare(String(y[0])) || x[1] - y[1]);
  return toCsv(["Set", "CardNumber", "Count", "IsFoil"], rows);
}
/** One Star Wars printing as a download row (full name with subtitle, set, number, variant, Cardmarket EUR); TCGplayer writes "Name - Subtitle". */
function swuRow(id, qty, section) {
  const c = S.db.byId.get(id);
  return c ? { qty, name: c.fullName, tcgName: c.subtitle ? `${c.name} - ${c.subtitle}` : c.name, set: c.set, number: c.number, finish: c.variant, price: S.db.eur(c), section } : null;
}
function download(name, text, type = "application/json") {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement("a"); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
  toast(`Saved ${name}`);
}

// ------------------------------------------------------------ inputs

const INPUT = {
  // typing keeps the box as it is (no redraw), picks "A new binder" and updates the note under it
  impName: (v) => {
    const m = S.modal; if (!m?.result) return;
    m.newName = v; m.target = "new";
    const r = document.querySelector('#modal [name="impb"][data-id="new"]'); if (r) r.checked = true;
    const note = $("#impNote"), html = importNote(m, m.binders); if (note && note.innerHTML !== html) note.innerHTML = html;
  },
  cardsQ: (v) => { S.cards.q = v; S.cards.limit = 60; rerenderKeepFocus(); },
  decksQ: (v) => { S.decks.q = v; rerenderKeepFocus(); },
  binderQ: (v) => { S.view.q = v; rerenderKeepFocus(); },
  gradeCert: (v) => { if (S.modal?.grade) S.modal.grade.cert = v; },
  addQ: (v) => { S.modal.q = v; renderModal(); },
  pickQ: (v) => { S.modal.q = v; renderModal(); },
  qaNum: (v) => { S.modal.num = v.replace(/\D/g, "").slice(0, 4); renderModal(); },
  pw: () => {
    const p1 = $("#pw1").value, p2 = $("#pw2").value, msg = $("#pwmsg"), b = $("#expbtn");
    msg.textContent = p1 && p1.length < 8 ? "Use at least 8 characters." : p1 && p2 && p1 !== p2 ? "The passwords don't match." : "";
    b.disabled = !!p1 && (p1.length < 8 || p1 !== p2);
  },
};
const CHANGE = {
  addMissingTarget: (v) => { S.modal.target = v === "new" ? "new" : Number(v); },
  cardsSort: (v) => { const f = cardFilters(); f.sort = v; f.limit = 60; render(); },
  // the filter menus of the Cards screen and of a binder, in every game: data-k says which one (controls.js)
  cardsMenu: (v, el) => { const f = cardFilters(); f[el.dataset.k] = v; f.limit = 60; render(); },
  binderMenu: (v, el) => { if (S.view?.type !== "binder") return; S.view.f = { ...S.view.f, [el.dataset.k]: v }; render(); },
  cardsOwned: (_v, el) => { const f = cardFilters(); f.owned = el.checked; f.limit = 60; render(); },
  gradeId: (v) => { if (S.modal?.grade) S.modal.grade.id = v; },
  gradeCo: (v) => { if (S.modal?.grade) S.modal.grade.co = v; },
  gradeGrade: (v) => { if (S.modal?.grade) S.modal.grade.grade = v; },

  priceSrc: (v) => {
    S.prefs.priceSrc = ["off", "cm", "tcg"].includes(v) ? v : "cm"; S.prefs.prices = S.prefs.priceSrc !== "off";
    store.setPref("priceSrc", S.prefs.priceSrc);
    // binders sorted by price follow the chosen source (the new order is saved with the next change)
    if (S.db) { S.db.priceSrc = S.prefs.priceSrc; S.user = resortAll(S.user); }
    for (const g of [M, FB, SO, OP, PK, CY, LO]) g.priceChanged();
    render();
  },
  detailBinder: (v) => { S.modal.binderId = Number(v); S.prefs.target = Number(v); store.setPref("target", Number(v)); renderModal(); },
  binderSort: (v) => editBinder(S.view.id, (b) => ({ ...b, sort: v })),
  qaSet: (v) => { S.modal.set = v; renderModal(); },
  deckFile: async (_v, el) => { const f = el.files[0]; if (!f || f.size > 2e6) return; S.modal.text = await f.text(); renderModal(); },
  csvFile: async (_v, el) => {
    const f = el.files[0]; el.value = "";
    if (!f) return;
    if (f.size > 5e6) { S.modal.error = "That file is too big for a collection export"; renderModal(); return; }
    readImport(await f.text(), f.name);
  },
  backupFile: async (_v, el) => {
    const f = el.files[0]; el.value = "";
    if (!f) return;
    if (f.size > store.MAX_BACKUP) { toast("That file is too big to be a backup from The Collector"); return; }
    try {
      const o = store.openBackup(await f.text());
      if (o.encrypted) { S.view.opened = o; render(); $("#bkpw")?.focus(); } else previewBackup(await store.readBackup(o, null));
    } catch (e) { toast(e.message); }
  },
};
function readImport(text, file) {
  nameImport(S.modal, text, file);
  try { S.modal.result = importSwuCollection(text, S.db); S.modal.error = null; }
  catch (e) { S.modal.result = null; S.modal.error = e.message; }
  renderModal();
}
function rerenderKeepFocus() {
  const a = document.activeElement, id = a?.dataset?.input, pos = a?.selectionStart;
  render();
  const e = id && document.querySelector(`[data-input="${id}"]`);
  if (e && e !== document.activeElement) { e.focus(); try { e.setSelectionRange(pos, pos); } catch { /* search inputs */ } }
}

document.addEventListener("input", (e) => { const k = e.target.dataset?.input; if (k && INPUT[k]) INPUT[k](e.target.value, e.target); });
document.addEventListener("change", (e) => { const k = e.target.dataset?.change; if (k && CHANGE[k]) CHANGE[k](e.target.value, e.target); });

// ------------------------------------------------------------ taps, holds and drags

let hold = null, suppressClick = false, drawAfter = false;
var dragging = false; // var: render() asks for it from the first draw on
let stopDrag = null; // ends the drag under way
function dragDone() { dragging = false; stopDrag = null; if (drawAfter) { drawAfter = false; render(); } }
// while a card is being dragged the finger must not scroll the page (touch-action lets swipes on cards scroll)
document.addEventListener("touchmove", (e) => { if (dragging && e.cancelable) e.preventDefault(); }, { passive: false });
document.addEventListener("click", (e) => {
  if (suppressClick) { suppressClick = false; e.preventDefault(); return; }
  // a tap outside an open menu closes it; a second tap on the button that opened it (the gear, the game button) only closes it
  if (S.menu && !e.target.closest(".menu")) { const opener = S.menu.anchor; closeMenu(); if (!e.target.closest("[data-act]") || opener?.contains?.(e.target)) return; }
  const el = e.target.closest("[data-act]");
  if (!el || el.disabled) return;
  // taps inside a dialog reach the backdrop's handler too; only a tap on the backdrop itself closes it,
  // and nothing else in the dialog (expandable sections, links, fields) is blocked
  if (el.dataset.act === "backdrop") { if (e.target === el) closeModal(); return; }
  if (el.matches("input[type=checkbox][data-act], input[type=radio][data-act]")) { A[el.dataset.act]?.(el, e); return; }
  if (el.tagName === "LABEL") return;
  const fn = A[el.dataset.act];
  if (!fn || el.tagName === "A") return;
  e.preventDefault();
  if (FLIPS.has(el.dataset.act)) { flipTurn(() => fn(el, e)); return; }
  // a card picture tapped with no dialog open: the picture grows into the card's page
  const pic = S.modal ? null : el.tagName === "IMG" ? el : el.querySelector("img");
  const picking = S.modal && PICKS.has(el.dataset.act);
  fn(el, e);
  if (pic && S.modal) fadeIn();
  // choosing another version on a card's page goes back up to the picture, so the chosen version shows
  if (picking && S.modal) $("#modal .sheet")?.scrollTo({ top: 0, behavior: still() ? "auto" : "smooth" });
});

const ICON_BACK = `<button class="icon" data-act="back" aria-label="Back"><svg class="ic" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 12H5"/><path d="M11.5 18.5L5 12l6.5-6.5"/></svg></button>`;
// ------------------------------------------------------------ the Collection page: most valuable cards and set completion

/** The Binders tab's heading, with the button to the game's Collection page (every game uses it). */
function bindersHead() {
  return `<div class="row bhead"><h2 class="grow">Binders</h2><button class="btn sec" data-act="openCollection">Collection</button></div>`;
}
/** Star Wars, in the shape the Collection page reads; the other games give the same shape from their own module. */
let swuPrints = null;
function swuCollection() {
  if (!S.db || !S.user) return null;
  const card = (id) => S.db.byId.get(id);
  const core = S.db.setOrder.filter((s) => !S.db.promo.has(s)).reverse(), promo = S.db.setOrder.filter((s) => S.db.promo.has(s));
  const names = new Map(S.db.sets);
  return {
    db: S.db, user: S.user, open: "openCard", need: () => true, keyOf: (id) => id,
    sets: [...core, ...promo].map((code) => ({ code, name: names.get(code) || code })),
    prints: () => (swuPrints?.db === S.db ? swuPrints.list : (swuPrints = { db: S.db, list: S.db.cards.map((c) => ({ id: c.id, set: c.set, card: c.identity, main: c.variant === "Normal" })) }).list),
    img: (id) => { const c = card(id); return c ? cardImg(c, { effects: false }) : ""; },
    setOf: (id) => card(id)?.set || "", name: (id) => card(id)?.fullName || id,
    price: (id) => { const c = card(id); return c ? [S.db.eur(c), swuUsd(c)] : [null, null]; },
    tag: (id) => { const c = card(id); return c ? swuPrice(c) : "–"; },
  };
}
let collMemo = null;
function viewCollection() {
  const a = side() ? side().collection?.() : swuCollection();
  const head = `<div class="row mt6">${ICON_BACK}<h2 class="m0 grow">Collection</h2>${priceSwitch()}</div>`;
  if (!a) return head + `<p class="muted">Loading cards…</p>`;
  const v = S.view, slots = allSlots(a.user.binders), k = S.prefs.priceSrc === "tcg" ? 1 : 0;
  const ready = a.need(slots.map(([id]) => id)); // Magic loads each set's prices and pictures as needed
  if (collMemo?.user !== a.user || collMemo.db !== a.db) {
    const owned = new Set(slots.map(([id]) => a.keyOf(id)));
    collMemo = { user: a.user, db: a.db, sets: completion(a.sets, a.prints(), owned) };
  }
  const sets = byProgress(collMemo.sets);
  let eur = 0, usd = 0, copies = 0;
  for (const [id, q] of slots) { const [e, u] = a.price(id); eur += (e || 0) * q; usd += (u || 0) * q; copies += q; }
  const one = (id) => a.price(id)[k]; // one currency only: cards without a price in it are left out of the ranking
  const tag = a.tag || ((id) => priceTag(...a.price(id)));
  const top = mostValuable(a.user.binders, one, 10);
  const tile = (id, extra, line) => `<div class="tile" data-act="${a.open}" data-id="${esc(id)}"><div class="rel">${a.img(id)}${extra}</div><div class="nm">${line}</div></div>`;
  let html = head + `<p class="muted">${plural(copies, "card")} · ${plural(slots.length, "printing")}${S.prefs.priceSrc === "off" ? "" : ` · <span class="ok">${totalText(eur, usd)}</span>`}</p>`;
  html += `<h3>Most valuable</h3>` + (top.length
    ? `<div class="grid g3">${top.map((x, i) => tile(x.id, `${x.qty > 1 ? `<span class="qty">x${x.qty}</span>` : ""}<span class="pbadge">${tag(x.id)}</span>`, `${i + 1}. ${esc(a.name(x.id))}`)).join("")}</div>${ready ? "" : `<p class="small muted">Loading prices…</p>`}`
    : `<p class="muted">${ready ? "No priced cards in your binders yet." : "Loading prices…"}</p>`);
  html += `<h3>Sets</h3><p class="small muted">Different cards you own from each set, most complete first. Any version counts: normal, foil and special art.</p>`;
  html += `<div class="csets ${v.anim ? "anim" : ""}">` + sets.map((s) => {
    const p = (s.have / s.total) * 100, pct = p < 1 ? "under 1" : Math.floor(p), on = v.open === s.code, done = s.have === s.total;
    let out = `<button class="cset ${done ? "done" : ""} ${on ? "on" : ""}" data-act="collSet" data-s="${esc(s.code)}" aria-expanded="${on}">
      <span class="row"><span class="grow t">${esc(s.name)}</span><span class="stat"><b>${s.have}</b> / ${s.total}</span></span>
      <span class="cbar"><span data-w="${s.have ? Math.max(1, (s.have / s.total) * 100).toFixed(1) : 0}"></span></span>
      <span class="small muted">${done ? `<span class="ok">Complete</span>` : `${pct}% · ${s.missing.length} missing · tap to ${on ? "hide" : "see"} them`}</span></button>`;
    if (on && !done) {
      const shown = s.missing.slice(0, v.lim);
      a.need(shown);
      out += `<div class="grid g3 cmiss">${shown.map((id) => tile(id, "", esc(a.name(id)))).join("")}</div>${s.missing.length > shown.length ? `<button class="btn sec mt8" data-act="collMore">Show more (${s.missing.length - shown.length} left)</button>` : ""}`;
    }
    return out;
  }).join("") + `</div>` + (sets.length ? "" : `<p class="muted">Add cards to a binder and their sets show here.</p>`);
  if (ready) v.anim = false; // the bars fill once, when the page opens
  return html;
}

// ------------------------------------------------------------ card animations (off when the phone asks for less motion)

const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
/** The picture box at the top of a card's page, in every game. */
const detailPic = () => $("#modal .detail-img .cimg, #modal .mdetail > *");
let faded = null; // the card page that faded in, so closing fades it out again
/** A card's page opened from a card picture fades in, growing a touch (Ofek's pick over the flying picture). */
function fadeIn() {
  faded = null;
  const sheet = $("#modal .sheet");
  if (still() || !sheet) return;
  faded = S.modal.kind;
  sheet.animate([{ opacity: 0, transform: "scale(.96)" }, { opacity: 1, transform: "none" }], { duration: 200, easing: "ease-out" });
  $("#modal .shade")?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200, easing: "ease-out" });
}
/** Closing a card's page that faded in: it fades out the same way. Returns false when it can't. */
function fadeOut() {
  const kind = faded; faded = null;
  const sheet = $("#modal .sheet");
  if (still() || !sheet || S.modal?.kind !== kind) return false;
  $("#modal").classList.add("closing");
  $("#modal .shade")?.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 160, easing: "ease-in", fill: "forwards" });
  return sheet.animate([{ opacity: 1, transform: "none" }, { opacity: 0, transform: "scale(.96)" }], { duration: 160, easing: "ease-in", fill: "forwards" }).finished;
}
const EASE_OUT = "cubic-bezier(.22,1,.36,1)";
/** Waits until the picture now on the card's page has loaded and decoded (the page can redraw meanwhile), at most ms. */
async function picReady(ms) {
  const end = performance.now() + ms;
  for (;;) {
    const img = detailPic()?.querySelector("img");
    if (img?.complete && img.naturalWidth) { img.parentElement.classList.add("ready"); await img.decode?.().catch(() => {}); return; }
    if (!img || performance.now() > end) return;
    await new Promise((r) => setTimeout(r, 40));
  }
}
/** Switching a card to its other side turns it over: a quarter turn, the other side loads, then it turns back in. */
const FLIPS = new Set(["flipCard", "mFlip", "fFlip"]);
/** Choosing another version on an open card page, in every game. */
const PICKS = new Set(["openCard", "mPrint", "fPrint", "soPrint"]);
let flipping = false;
async function flipTurn(swap) {
  const a = detailPic();
  if (still() || !a || flipping) { swap(); return; }
  flipping = true;
  const turn = (x, y) => [{ transform: `perspective(1400px) rotateY(${x}deg)` }, { transform: `perspective(1400px) rotateY(${y}deg)` }];
  try {
    await a.animate(turn(0, 90), { duration: 200, easing: "cubic-bezier(.55,0,.75,.3)", fill: "forwards" }).finished;
    swap();
    const b = detailPic();
    if (!b) return;
    const back = b.animate(turn(-90, 0), { duration: 280, easing: EASE_OUT, fill: "backwards" });
    back.pause();
    await picReady(1500); // the other side was fetched when the card opened, so this is usually at once
    back.play();
    await back.finished;
  } catch { /* the dialog closed mid-turn */ } finally { flipping = false; }
}
/** Fetches the other side of the card on an open card page in the background, so turning it over never waits. */
const prefetched = new Set();
function prefetchOtherSide(m) {
  if (!$("#modal [data-act=flipCard], #modal [data-act=mFlip], #modal [data-act=fFlip]")) return;
  let html;
  try { html = MODALS[m.kind]({ ...m, back: !m.back }); } catch { return; }
  const src = new DOMParser().parseFromString(html, "text/html").querySelector(".detail-img img, .mdetail img")?.getAttribute("src");
  if (!src || prefetched.has(src)) return;
  prefetched.add(src);
  const i = new Image(); i.decoding = "async"; i.src = src;
}

// press and hold (500 ms) runs data-hold; the dots on binders and decks, and binder pockets, drag
document.addEventListener("pointerdown", (e) => {
  if (dragging && e.isPrimary) stopDrag?.(); // a first finger down means the last one is gone, whatever the browser told us
  // a tap anywhere but on a swiped binder or deck closes it again
  for (const r of document.querySelectorAll(".swipe-row.open")) if (!r.contains(e.target)) r.classList.remove("open");
  if (side() && !e.target.closest(".pocket, [data-drag], [data-hold], .swipe-row")) return; // the other games: binder pockets, and the rows of the binder and deck lists
  const handle = e.target.closest("[data-drag]");
  if (handle) { startRowDrag(e, handle); return; }
  const row = e.target.closest(".swipe-row");
  if (row && !e.target.closest(".swipe-del")) { startRowSwipe(e, row); return; }
  const pocket = e.target.closest(".pocket");
  const holdEl = e.target.closest("[data-hold]");
  if (!pocket && !holdEl) return;
  const x0 = e.clientX, y0 = e.clientY;
  hold = { el: holdEl, pocket, x0, y0, t: setTimeout(() => {
    hold.fired = true;
    navigator.vibrate?.(20);
    if (pocket && pocket.querySelector("[data-act]")) startBinderDrag(e, pocket);
    else if (holdEl) A[holdEl.dataset.hold]?.(holdEl);
    suppressClick = true;
  }, 500) };
});
document.addEventListener("pointermove", (e) => { if (hold && !hold.fired && Math.hypot(e.clientX - hold.x0, e.clientY - hold.y0) > 10) { clearTimeout(hold.t); hold = null; } });
document.addEventListener("pointerup", () => { if (hold) { clearTimeout(hold.t); if (!hold.fired) suppressClick = false; hold = null; } });
document.addEventListener("pointercancel", () => { if (hold) { clearTimeout(hold.t); hold = null; } });
// a hold only counts while nothing scrolls: a swipe that moved the page or turned a binder page is not a hold
document.addEventListener("scroll", () => { if (hold && !hold.fired) { clearTimeout(hold.t); hold = null; } }, true);
document.addEventListener("contextmenu", (e) => { if (e.target.closest("[data-hold], .pocket, .swipe-row")) e.preventDefault(); });

function startBinderDrag(e, pocket) {
  // both games: the binder's cards, its pocket layout, and how to save a move
  const ctx = side() ? side().dragCtx() : (() => {
    const b = S.user.binders.find((x) => x.id === S.view.id);
    return { slots: b.slots, cells: layoutSlots(b.slots, b.sort, S.db),
      apply: (f, t) => commit({ ...S.user, binders: S.user.binders.map((x) => (x.id === b.id ? { ...x, sort: "MANUAL", slots: moveSlot(x.slots, f, t) } : x)) }) };
  })();
  if (!ctx) return;
  const cells = ctx.cells;
  const from = Number(pocket.dataset.cell);
  const ghost = document.createElement("div");
  ghost.className = "ghost"; ghost.innerHTML = pocket.querySelector(".cimg, .mimg").outerHTML;
  ghost.firstElementChild.classList.add("ready");
  document.body.appendChild(ghost);
  pocket.classList.add("dragging");
  dragging = true;
  $("#pager").style.overflowX = "hidden";
  let over = null;
  const move = (ev) => {
    ghost.style.left = ev.clientX + "px"; ghost.style.top = ev.clientY + "px";
    const t = document.elementFromPoint(ev.clientX, ev.clientY)?.closest(".pocket");
    if (over && over !== t) over.classList.remove("drop");
    over = t; over?.classList.add("drop");
    ev.preventDefault();
  };
  const end = () => {
    removeEventListener("pointermove", move); removeEventListener("pointerup", end); removeEventListener("pointercancel", end);
    ghost.remove(); pocket.classList.remove("dragging"); over?.classList.remove("drop");
    setTimeout(() => (suppressClick = false), 50); // the drag's own release may not produce a click; don't eat the next tap
    const pg = $("#pager"); if (pg) pg.style.overflowX = "";
    dragDone();
    if (!over?.isConnected) return;
    const to = Number(over.dataset.cell);
    if (to === from) return;
    // pocket index -> card index (empty pockets don't count)
    const idx = (cell) => Math.min(cells.slice(0, cell).filter(Boolean).length, ctx.slots.length - 1);
    S.view.page = Math.floor(to / 9);
    ctx.apply(idx(from), idx(to));
  };
  move(e);
  stopDrag = end;
  addEventListener("pointermove", move, { passive: false }); addEventListener("pointerup", end); addEventListener("pointercancel", end);
}

/** Swiping a binder or deck to the right shows its Delete button; a swipe back, or a tap, hides it. Up and down still scroll. */
const SWIPE_OPEN = 104;
/** The banner behind a Star Wars deck row: the art side of the leader's front, without its rules text or aspect icons. */
function deckBg(l) {
  return `<span class="dbg wide" aria-hidden="true"><img loading="lazy" decoding="async" src="${esc(l.image)}" alt=""></span>`;
}

function startRowSwipe(e, row) {
  const x0 = e.clientX, y0 = e.clientY, pid = e.pointerId, base = row.classList.contains("open") ? SWIPE_OPEN : 0;
  let mode = null, dx = base;
  const move = (ev) => {
    if (ev.pointerId !== pid) return;
    const mx = ev.clientX - x0, my = ev.clientY - y0;
    if (!mode) { if (Math.abs(mx) < 8 && Math.abs(my) < 8) return; mode = Math.abs(mx) > Math.abs(my) ? "x" : "y"; if (mode === "x") row.classList.add("swiping"); }
    if (mode !== "x") return;
    dx = Math.max(0, Math.min(SWIPE_OPEN + 24, base + mx));
    row.style.transform = `translateX(${dx}px)`;
    ev.preventDefault();
  };
  const end = (ev) => {
    if (ev.pointerId !== pid) return;
    removeEventListener("pointermove", move); removeEventListener("pointerup", end); removeEventListener("pointercancel", end);
    if (mode === "x") {
      row.classList.remove("swiping"); row.style.transform = "";
      row.classList.toggle("open", dx > SWIPE_OPEN / 2);
    } else if (!mode && base && ev.type === "pointerup") row.classList.remove("open"); // a tap on a swiped row closes it, not opens it
    else return;
    suppressClick = true; setTimeout(() => (suppressClick = false), 50);
  };
  addEventListener("pointermove", move, { passive: false }); addEventListener("pointerup", end); addEventListener("pointercancel", end);
}

/**
 * Dragging a binder or deck by its dots moves it in its list; held near the top or bottom of the screen, the list scrolls along.
 * While it moves the other rows only slide aside; the page itself changes once, when the row is let go, and is not redrawn.
 */
function startRowDrag(e, handle) {
  if (dragging) return;
  e.preventDefault();
  const item = handle.closest(".list-item"), list = item.parentElement, main = $("#main"), pid = e.pointerId;
  const kind = item.dataset.list || (item.classList.contains("binder-item") ? "binders" : "decks"); // "wants": the wish lists
  // the list of the game on screen, and how to save its new order (asked for again at the end: a sync may have come in)
  const ctx = () => side()?.listDragCtx?.(kind) || { rows: S.user[kind], save: (rows) => commit({ ...S.user, [kind]: rows }, null, false) };
  const els = [...list.children], from = els.indexOf(item);
  const rows = els.map((r) => ({ top: r.offsetTop, height: r.offsetHeight }));
  const step = item.offsetHeight + (parseFloat(getComputedStyle(item).marginTop) || 10);
  const [least, most] = pullLimits(rows, from);
  dragging = true;
  item.classList.remove("open");
  item.classList.add("lifted");
  const grab = e.clientY - item.getBoundingClientRect().top;
  let y = e.clientY, shift = 0, to = from, frame = 0;
  const slide = (el, d) => { el.style.transform = d ? `translateY(${d}px)` : ""; };
  // where the finger wants the row, from where the row really is: right also after the list scrolled or the title bar moved
  const place = () => {
    shift = Math.max(least, Math.min(most, y - grab - (item.getBoundingClientRect().top - shift)));
    slide(item, shift);
    const at = dropIndex(rows, from, shift);
    if (at === to) return;
    to = at;
    els.forEach((el, i) => { if (i !== from) slide(el, i > from && i <= to ? -step : i < from && i >= to ? step : 0); });
  };
  const scroll = () => {
    const r = main.getBoundingClientRect(), v = edgeScroll(y, r.top, r.bottom), at = main.scrollTop;
    if (v) main.scrollTop = at + v;
    if (main.scrollTop !== at) place();
    frame = requestAnimationFrame(scroll);
  };
  const move = (ev) => { if (ev.pointerId !== pid) return; y = ev.clientY; place(); };
  const end = (ev) => {
    if (ev.pointerId !== pid) return;
    removeEventListener("pointermove", move); removeEventListener("pointerup", end); removeEventListener("pointercancel", end);
    cancelAnimationFrame(frame);
    suppressClick = true; setTimeout(() => (suppressClick = false), 50);
    // in one go: every row takes its new place where it is already seen, and the held one settles into its own
    list.classList.add("settling");
    const seen = item.getBoundingClientRect().top;
    if (to !== from) { steady(item); if (to > from) els[to].after(item); else els[to].before(item); }
    els.forEach((el) => slide(el, 0));
    slide(item, seen - item.getBoundingClientRect().top);
    void list.offsetHeight;
    list.classList.remove("settling");
    item.classList.remove("lifted");
    slide(item, 0);
    if (to !== from) {
      const at = new Map([...list.children].map((r, i) => [Number(r.dataset.id), i])), c = ctx(), pos = (x) => at.get(x.id) ?? Infinity;
      c.save([...c.rows].sort((a, b) => (pos(a) === pos(b) ? 0 : pos(a) - pos(b))));
    }
    dragDone();
  };
  frame = requestAnimationFrame(scroll);
  stopDrag = () => end({ pointerId: pid });
  addEventListener("pointermove", move); addEventListener("pointerup", end); addEventListener("pointercancel", end);
}

/** Binder pages visible at once: 2 on sideways screens (an open binder), otherwise 1. */
function pagesPerView(pg) { const first = pg?.firstElementChild; return first ? Math.max(1, Math.round(pg.clientWidth / first.clientWidth)) : 1; }
function markDots(p, per) { document.querySelectorAll(".pdots i").forEach((d, i) => d.classList.toggle("on", i >= p && i < p + per)); }
/** Shows the spread that holds page `page` (used after drawing a binder). */
export function showPage(page) {
  const pg = $("#pager"); if (!pg) return;
  const per = pagesPerView(pg), start = Math.floor(page / per) * per;
  pg.scrollLeft = start * (pg.clientWidth / per); markDots(start, per);
}
// the spread stays put when the iPad is turned
addEventListener("resize", () => { if (S.view?.type === "binder") showPage(S.view.page || 0); });

// the title bar hides while the list scrolls down and is back at the top of the list; search and filters are part of the list
var barLastY = 0;
/** --toph: the title bar's height, the room kept free above the list. Its height doesn't change when it slides away. */
function setTopHeight() { const t = $("#top"); if (t && t.offsetHeight) document.documentElement.style.setProperty("--toph", t.offsetHeight + "px"); }
function showBar(on) {
  const hidden = document.body.classList.contains("hidebar");
  if (on === !hidden) return;
  document.body.classList.toggle("hidebar", !on);
  toTop().hidden = on;
}
/** The round "back to the top" button, shown while the bar is away. */
function toTop() {
  let b = $("#totop");
  if (!b) {
    b = document.createElement("button");
    b.id = "totop"; b.type = "button"; b.hidden = true; b.setAttribute("aria-label", "Back to the top");
    b.innerHTML = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M12 5l-7 7m7-7l7 7M12 5v14" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    b.addEventListener("click", () => {
      // the bar stays away until the list gets there (the scroll handler below), also when a finger stops the list on its way up
      $("#main").scrollTo({ top: 0, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    });
    document.body.append(b);
  }
  const nav = $("#nav");
  document.documentElement.style.setProperty("--navh", (nav && !nav.hidden ? nav.offsetHeight : 0) + "px");
  return b;
}
/** The on-screen keyboard is open: the visible area is much shorter than the tallest it has been at this width. */
var vpTall = { w: 0, h: 0 };
function keyboardOpen() {
  const h = window.visualViewport?.height ?? innerHeight, w = innerWidth;
  if (w !== vpTall.w) vpTall = { w, h: 0 };
  vpTall.h = Math.max(vpTall.h, h, innerHeight);
  return h < vpTall.h * 0.8;
}
/** The bar hides only on pages with a real scroll, and returns at the top of the list. */
const barCanHide = () => { const m = $("#main"); return m.scrollHeight - m.clientHeight > $("#top").offsetHeight + 60; };
function freeBar() { if (document.body.classList.contains("hidebar") && $("#main").scrollTop < 40) { showBar(true); barLastY = $("#main").scrollTop; } }
$("#main").addEventListener("scroll", () => {
  const y = $("#main").scrollTop, d = y - barLastY;
  document.body.classList.toggle("scrolled", y > 4);
  if (y < 40) { showBar(true); barLastY = y; return; }
  if (Math.abs(d) < 8) return;
  // typing: the keyboard is open. A search box keeps its cursor after the keyboard closes (Android), so on a scroll down with
  // the keyboard gone it lets go of the box and the bar hides as usual. The same once the search box itself has scrolled off:
  // nobody types in a box they can't see, and the keyboard would cover the to-top button.
  const field = document.activeElement?.matches?.("input, select, textarea") ? document.activeElement : null;
  const scrolledOff = field?.closest(".filters") && field.getBoundingClientRect().bottom < $("#top").offsetHeight;
  const typing = field && !scrolledOff && keyboardOpen();
  // scrolling back up leaves the bar away: it comes back only at the top of the list
  if (d < 0) return void (barLastY = y);
  else if (!typing && !dragging && barCanHide()) { if (field?.closest(".filters")) field.blur(); showBar(false); }
  barLastY = y;
}, { passive: true });
addEventListener("resize", () => { setTopHeight(); freeBar(); });
// the bar's height changes with the game (logo, game button) and the screen; keep --toph in step
if (typeof ResizeObserver === "function") new ResizeObserver(setTopHeight).observe($("#top")); else setTopHeight();

// binder page dots follow the scroll position
document.addEventListener("scroll", (e) => {
  if (e.target.id !== "pager" || !S.view || S.view.type !== "binder") return;
  const pg = e.target, per = pagesPerView(pg), p = Math.round(pg.scrollLeft / (pg.clientWidth / per)) ;
  if (p !== S.view.page) { S.view.page = p; markDots(p, per); }
}, true);

// ------------------------------------------------------------ accounts and sync

function viewSync() {
  const st = SY.st, s = st.session;
  const head = `<div class="row mt6"><button class="icon" data-act="back" aria-label="Back"><svg class="ic" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 12H5"/><path d="M11.5 18.5L5 12l6.5-6.5"/></svg></button><h2 class="m0">Account &amp; sync</h2></div>`;
  const msg = S.syncMsg ? `<p class="warn">${esc(S.syncMsg)}</p>` : "";
  if (!s) return head + `<div class="panel" id="syncView"><p>Sign in to keep your Star Wars, Magic, Flesh and Blood, Sorcery, One Piece, Pokémon, Cyberpunk and Lorcana collections in sync between your devices (for example iPad and phone). Each person uses their own account.</p>
      <input type="email" id="syEmail" placeholder="Email" autocomplete="username">
      <input type="password" id="syPw" placeholder="Password (at least 8 characters)" autocomplete="current-password" class="mt6">
      ${msg}<div class="row mt8"><button class="btn" data-act="syncIn" data-mode="in">Sign in</button><button class="btn sec" data-act="syncIn" data-mode="up">Create account</button></div></div>
    <p class="small">Your cards are encrypted on this device with a sync passphrase before they're uploaded, so the server only stores data it can't read.</p>`;
  if (!st.key) {
    const first = st.hasRemote === false;
    return head + `<div class="panel" id="syncView"><p>Signed in as <b>${esc(s.user.email)}</b>.</p>
      <p>${st.upgrade ? "Security update: please enter your sync passphrase once more. It moves your synced data to stronger encryption. Your cards on this device are safe meanwhile." : first ? "Choose a sync passphrase. It encrypts your data before upload, and you'll type the same passphrase on your other devices. <b>If you lose it, synced data can't be recovered</b> (your device copies and backup files are unaffected)." : "Enter your sync passphrase (the one you chose on your first device)."}</p>
      <input type="password" id="syP1" placeholder="Sync passphrase" autocomplete="new-password">
      ${first ? `<input type="password" id="syP2" placeholder="Passphrase again" autocomplete="new-password" class="mt6">` : ""}
      ${msg}<div class="row mt8"><button class="btn" data-act="syncPass">Turn on sync</button><button class="txt" data-act="syncOut">Sign out</button></div></div>`;
  }
  return head + `<div class="panel" id="syncView"><p>Signed in as <b>${esc(s.user.email)}</b>. Sync is on.</p>
      <p class="muted">${st.busy ? "Syncing…" : st.error ? `<span class="bad">Last sync failed: ${esc(st.error)}</span>` : st.last ? `Last synced ${esc(store.fmtTime(st.last))}` : "Not synced yet"}</p>
      <p class="small">Star Wars: ${st.state.swu.dirty ? "changes waiting" : "up to date"} · Magic: ${st.state.mtg.dirty ? "changes waiting" : "up to date"} · Flesh and Blood: ${st.state.fab?.dirty ? "changes waiting" : "up to date"} · Sorcery: ${st.state.sorcery?.dirty ? "changes waiting" : "up to date"} · One Piece: ${st.state.onepiece?.dirty ? "changes waiting" : "up to date"} · Pokémon: ${st.state.pokemon?.dirty ? "changes waiting" : "up to date"} · Cyberpunk: ${st.state.cyberpunk?.dirty ? "changes waiting" : "up to date"} · Lorcana: ${st.state.lorcana?.dirty ? "changes waiting" : "up to date"}</p>
      ${msg}<div class="row mt8"><button class="btn" data-act="syncNow">Sync now</button><button class="txt" data-act="syncOut">Sign out</button></div></div>
    <p class="small">Changes sync a few seconds after you make them, and when you open the app. If two devices change the same binder or deck while apart, the one syncing last keeps its version, and the other is kept under Backup &amp; restore → Earlier versions.</p>`;
}

const SY = installSync({
  store, toast, render: () => render(),
  onRemote: async (game, text) => {
    if (game === "swu") { if (S.db) { S.user = resortAll(decodeUser(text)); S.needsSetup = false; render(); } }
    else if (game === "fab") FB.reload(text);
    else if (game === "sorcery") SO.reload(text);
    else if (game === "onepiece") OP.reload(text);
    else if (game === "pokemon") PK.reload(text);
    else if (game === "cyberpunk") CY.reload(text);
    else if (game === "lorcana") LO.reload(text);
    else M.reload(text);
  },
  // the server ended this device's sign-in: offer to sign in again (cards stay on the device meanwhile)
  onEnded: () => { if (!S.modal && !document.querySelector(".intro")) { S.modal = { kind: "syncAsk" }; renderModal(); } },
});

// ------------------------------------------------------------ Magic side

const OFF = installOffline({ S, store, esc, plural, toast, renderModal });
Object.assign(MODALS, OFF.modals); Object.assign(A, OFF.actions);
// the card scanner: Scan on the Cards tab and in binders, in every game that gives it what it needs (scan() in the game's own file)
const swuFamily = (ids) => { const c = S.db.byId.get(ids[0]); return c ? c.identity + "|" + versionOf(c.variant) : ids[0]; }; // foil twins have their own pictures
const SWU_SCAN = {
  file: "data/swu-hashes.json", list: "scanList", review: "csv", pick: pickId, group: swuFamily, key: (ids) => S.db.byId.get(ids[0])?.identity || ids[0],
  show: (id) => { const c = S.db.byId.get(id); return c && { pic: cardImg(c, { effects: false }), name: esc(c.fullName), line: `${c.set} ${c.number} · ${c.variant}` }; },
};
/** The open game's scanner, or null. */
const scanGame = () => (S.game === "swu" ? S.db && SWU_SCAN : side()?.scan?.()) || null;
/** Star Wars, as the wish lists read a game (js/wish.js); the other games give the same from their own module. */
const SWU_WISH = {
  id: "swu", user: () => S.user, save: commit, pic: (id) => cardImg(S.db.byId.get(id), { effects: false }), price: (id) => { const c = S.db.byId.get(id); return c ? [S.db.eur(c), swuUsd(c)] : [null, null]; },
  row: (id, n) => swuRow(id, n, ""), open: "openCard", tcg: "Star Wars: Unlimited", sort: "SET",
  about: (id) => { const c = S.db.byId.get(id); return { name: c?.name || id, line: c ? [c.subtitle, `${c.set} ${c.number}`, c.variant === "Normal" ? "" : c.variant].filter(Boolean).join(" · ") : "" }; },
  add: (user, bid, id, n) => addToBinder(bid, id, n, user), binder: targetBinder,
};
const WISH = installWish({ S, esc, money, plural, toast, render: () => render(), renderModal: () => renderModal(), closeModal: () => closeModal(), openMenu, closeMenu, copy, newId, store, totalText, priceTag, back: ICON_BACK,
  game: () => (S.game === "swu" ? SWU_WISH : side()?.wish) });
Object.assign(MODALS, WISH.modals); Object.assign(A, WISH.actions); Object.assign(PROMPT, WISH.prompts); Object.assign(CONFIRM, WISH.confirms); Object.assign(CHANGE, WISH.changes);

const SC = installScanner({ S, esc, toast, renderModal, fetchJson, plural, changed: () => BACK?.changed(), game: scanGame, prefs: { get: (k) => store.getPref(k), set: (k, v) => store.setPref(k, v) } });
Object.assign(MODALS, SC.modals); Object.assign(A, SC.actions); Object.assign(A, GRADE_ACTIONS, TREE_ACTIONS, START_ACTIONS, LITE_ACTIONS, RETRY_ACTIONS, LINK_ACTIONS);

const M = installMtg({ S, wishRow: (k, f) => WISH.row(k, f), wishSection: () => WISH.section(), scanIcon: SCAN_ICON, scanned: (m) => SC.added(m), scanDraw: () => SC.redraw(), gradedPanel: () => gradedPanel(), startPanel: (u, kind) => startPanel(u, kind), startersLoading, picSrc, liteItem, signedIn: () => { try { return !!SY.st.session; } catch { return true; } }, priceSwitch, priceTag, priceBadge, totalText, recordValue, valueChart, dragTip, offline: OFF, showPage: (p) => showPage(p), importModal, nameImport, importName, linkBox, importTiles, pasteOpen, syncChanged: (g) => SY.changed(g), $, esc, money, plural, newId, toast, render, renderModal, closeModal, openMenu, formatMenu, closeMenu, copy, download, store, fetchJson, rerenderKeepFocus });
Object.assign(MODALS, M.modals); Object.assign(A, M.actions); Object.assign(PROMPT, M.prompts); Object.assign(CONFIRM, M.confirms);
Object.assign(INPUT, M.inputs); Object.assign(CHANGE, M.changes);

// ------------------------------------------------------------ Flesh and Blood side

const FB = installFab({ S, wishRow: (k, f) => WISH.row(k, f), wishSection: () => WISH.section(), scanIcon: SCAN_ICON, scanned: (m) => SC.added(m), gradedPanel: () => gradedPanel(), startPanel: (u, kind) => startPanel(u, kind), startersLoading, picSrc, liteItem, signedIn: () => { try { return !!SY.st.session; } catch { return true; } }, syncChanged: (g) => SY.changed(g), importModal, nameImport, importName, linkBox, importTiles, pasteOpen, priceSwitch, priceBadge, recordValue, valueChart, dragTip, offline: OFF, showPage: (p) => showPage(p), $, esc, money, plural, newId, toast, render, renderModal, closeModal, openMenu, formatMenu, closeMenu, copy, download, store, fetchJson, rerenderKeepFocus });
Object.assign(MODALS, FB.modals); Object.assign(A, FB.actions); Object.assign(PROMPT, FB.prompts); Object.assign(CONFIRM, FB.confirms);
Object.assign(INPUT, FB.inputs); Object.assign(CHANGE, FB.changes);

// ------------------------------------------------------------ Sorcery side

const SO = installSorcery({ S, wishRow: (k, f) => WISH.row(k, f), wishSection: () => WISH.section(), scanIcon: SCAN_ICON, scanned: (m) => SC.added(m), gradedPanel: () => gradedPanel(), startPanel: (u, kind) => startPanel(u, kind), startersLoading, picSrc, liteItem, signedIn: () => { try { return !!SY.st.session; } catch { return true; } }, syncChanged: (g) => SY.changed(g), importModal, nameImport, importName, linkBox, importTiles, pasteOpen, priceSwitch, priceBadge, recordValue, valueChart, dragTip, offline: OFF, showPage: (p) => showPage(p), $, esc, money, plural, newId, toast, render, renderModal, closeModal, openMenu, formatMenu, closeMenu, copy, download, store, fetchJson, rerenderKeepFocus });
Object.assign(MODALS, SO.modals); Object.assign(A, SO.actions); Object.assign(PROMPT, SO.prompts); Object.assign(CONFIRM, SO.confirms);
Object.assign(INPUT, SO.inputs); Object.assign(CHANGE, SO.changes);

// ------------------------------------------------------------ One Piece side

const OP = installOnePiece({ S, wishRow: (k, f) => WISH.row(k, f), wishSection: () => WISH.section(), scanIcon: SCAN_ICON, scanned: (m) => SC.added(m), gradedPanel: () => gradedPanel(), startPanel: (u, kind) => startPanel(u, kind), startersLoading, picSrc, liteItem, signedIn: () => { try { return !!SY.st.session; } catch { return true; } }, syncChanged: (g) => SY.changed(g), importModal, nameImport, importName, linkBox, importTiles, pasteOpen, priceSwitch, priceBadge, recordValue, valueChart, dragTip, offline: OFF, showPage: (p) => showPage(p), $, esc, money, plural, newId, toast, render, renderModal, closeModal, openMenu, formatMenu, closeMenu, copy, download, store, fetchJson, rerenderKeepFocus });
Object.assign(MODALS, OP.modals); Object.assign(A, OP.actions); Object.assign(PROMPT, OP.prompts); Object.assign(CONFIRM, OP.confirms);
Object.assign(INPUT, OP.inputs); Object.assign(CHANGE, OP.changes);
// ------------------------------------------------------------ Pokémon side

const PK = installPokemon({ S, wishRow: (k, f) => WISH.row(k, f), wishSection: () => WISH.section(), scanIcon: SCAN_ICON, scanned: (m) => SC.added(m), gradedPanel: () => gradedPanel(), startPanel: (u, kind) => startPanel(u, kind), startersLoading, picSrc, liteItem, signedIn: () => { try { return !!SY.st.session; } catch { return true; } }, syncChanged: (g) => SY.changed(g), importModal, nameImport, importName, linkBox, importTiles, pasteOpen, priceSwitch, priceBadge, recordValue, valueChart, dragTip, offline: OFF, showPage: (p) => showPage(p), $, esc, money, plural, newId, toast, render, renderModal, closeModal, openMenu, formatMenu, closeMenu, copy, download, store, fetchJson, rerenderKeepFocus });
Object.assign(MODALS, PK.modals); Object.assign(A, PK.actions); Object.assign(PROMPT, PK.prompts); Object.assign(CONFIRM, PK.confirms);
Object.assign(INPUT, PK.inputs); Object.assign(CHANGE, PK.changes);
// ------------------------------------------------------------ Cyberpunk side

const CY = installCyberpunk({ S, wishRow: (k, f) => WISH.row(k, f), wishSection: () => WISH.section(), scanIcon: SCAN_ICON, scanned: (m) => SC.added(m), gradedPanel: () => gradedPanel(), startPanel: (u, kind) => startPanel(u, kind), startersLoading, picSrc, liteItem, signedIn: () => { try { return !!SY.st.session; } catch { return true; } }, syncChanged: (g) => SY.changed(g), importModal, nameImport, importName, linkBox, importTiles, pasteOpen, priceSwitch, priceBadge, recordValue, valueChart, dragTip, offline: OFF, showPage: (p) => showPage(p), $, esc, money, plural, newId, toast, render, renderModal, closeModal, openMenu, formatMenu, closeMenu, copy, download, store, fetchJson, rerenderKeepFocus });
Object.assign(MODALS, CY.modals); Object.assign(A, CY.actions); Object.assign(PROMPT, CY.prompts); Object.assign(CONFIRM, CY.confirms);
Object.assign(INPUT, CY.inputs); Object.assign(CHANGE, CY.changes);
// ------------------------------------------------------------ Lorcana side

const LO = installLorcana({ S, wishRow: (k, f) => WISH.row(k, f), wishSection: () => WISH.section(), scanIcon: SCAN_ICON, scanned: (m) => SC.added(m), gradedPanel: () => gradedPanel(), startPanel: (u, kind) => startPanel(u, kind), startersLoading, picSrc, liteItem, signedIn: () => { try { return !!SY.st.session; } catch { return true; } }, syncChanged: (g) => SY.changed(g), importModal, nameImport, importName, linkBox, importTiles, pasteOpen, priceSwitch, priceBadge, recordValue, valueChart, dragTip, offline: OFF, showPage: (p) => showPage(p), $, esc, money, plural, newId, toast, render, renderModal, closeModal, openMenu, formatMenu, closeMenu, copy, download, store, fetchJson, rerenderKeepFocus });
Object.assign(MODALS, LO.modals); Object.assign(A, LO.actions); Object.assign(PROMPT, LO.prompts); Object.assign(CONFIRM, LO.confirms);
Object.assign(INPUT, LO.inputs); Object.assign(CHANGE, LO.changes);
// ------------------------------------------------------------ start

/** Card data. A dropped connection (a train hotspot) is tried again up to three more times, a little later each time, before it
 * counts as a failure; a missing file (HTTP error) fails at once. */
async function fetchJson(path) {
  for (let i = 0; ; i++) {
    try {
      const r = await fetch(path, { cache: "no-cache" });
      if (!r.ok) throw Object.assign(new Error(`${path}: HTTP ${r.status}`), { http: true });
      return await r.json();
    } catch (e) {
      if (e.http || i >= 3) throw e;
      await new Promise((res) => setTimeout(res, 1500 * (i + 1)));
    }
  }
}

async function start() {
  window.__collectorStarted = true; // js/boot.js shows start-up errors only until here
  // the site opens on the welcome screen: one tile per game, the last one used marked
  // (for now only with ?home in the address, as a preview, until Ofek has seen it)
  S.home = HOME_ON;
  try { const g = await store.getPref("game"); if (g === "mtg" || g === "fab" || g === "sorcery" || g === "onepiece" || g === "pokemon" || g === "cyberpunk" || g === "lorcana") S.game = g; } catch { /* optional */ }
  render();
  loadHomeCounts();
  try {
    const [cards, products, prices, decks] = await Promise.all(["data/cards.json", "data/cm_products.json", "data/cm_prices.json", "data/decks.json"].map(fetchJson));
    S.db = new CardDb(cards, products, prices); setCardsCache.clear(); S.db.priceSrc = S.prefs.priceSrc;
    S.starterDecks = decks.map((o, i) => deckImport(JSON.stringify({ metadata: { name: o.name }, leader: { id: o.leader }, secondleader: { id: o.secondleader }, base: { id: o.base }, deck: o.deck, sideboard: o.sideboard }), i + 1));
  } catch (e) {
    S.swuErr = e.message;
    const mainEl = $("#main"); if (mainEl) mainEl.dataset.key = ""; // redraw the loading line as the error with its Try again button
    render();
    return;
  }
  let loaded;
  try { loaded = await store.loadUser(); } catch (e) { loaded = { user: null, notice: store.trouble(e) }; }
  try {
    S.prefs.deckVisual = !!(await store.getPref("deckVisual"));
    // price source: Cardmarket unless the person chose otherwise; an earlier "Show prices" off means off
    S.prefs.priceSrc = (await store.getPref("priceSrc")) ?? ((await store.getPref("prices")) === false ? "off" : "cm");
    S.prefs.prices = S.prefs.priceSrc !== "off";
    if (S.db) S.db.priceSrc = S.prefs.priceSrc;
    S.hist = { swu: (await store.getPref("hist:swu")) || {}, mtg: (await store.getPref("hist:mtg")) || {}, fab: (await store.getPref("hist:fab")) || {}, sorcery: (await store.getPref("hist:sorcery")) || {}, onepiece: (await store.getPref("hist:onepiece")) || {}, pokemon: (await store.getPref("hist:pokemon")) || {}, cyberpunk: (await store.getPref("hist:cyberpunk")) || {}, lorcana: (await store.getPref("hist:lorcana")) || {} };
    S.prefs.tipHidden = !!(await store.getPref("tipHidden")); S.prefs.dragTipHidden = !!(await store.getPref("dragTipHidden"));
    S.prefs.target = (await store.getPref("target")) ?? null; S.prefs.wishTo = (await store.getPref("wishTo")) ?? null;
    S.prefs.mset = (await store.getPref("mset")) || "";
    S.prefs.mVisual = !!(await store.getPref("mVisual"));
    S.prefs.fVisual = !!(await store.getPref("fVisual"));
    S.prefs.rVisual = !!(await store.getPref("rVisual"));
    S.prefs.oVisual = !!(await store.getPref("oVisual"));
    S.prefs.pkVisual = !!(await store.getPref("pkVisual"));
    S.prefs.cyVisual = !!(await store.getPref("cyVisual"));
    S.prefs.lcVisual = !!(await store.getPref("lcVisual"));
    S.prefs.treeView = (await store.getPref("treeView")) || "binders";
    store.setPref("litePics", null).catch(() => {}); // lighter pictures no longer carry over to the next visit
    const g = await store.getPref("game"); if (g === "mtg" || g === "fab" || g === "sorcery" || g === "onepiece" || g === "pokemon" || g === "cyberpunk" || g === "lorcana") S.game = g;
  } catch { /* preferences are optional */ }
  if (loaded.user) {
    // re-apply each binder's sort, so a changed sort rule takes effect on saved binders
    S.user = resortAll(loaded.user);
    const snaps = await store.listSnapshots().catch(() => []);
    if (!snaps.length || snaps[0].time < Date.now() - 864e5) store.snapshot(S.user, "daily");
  } else S.needsSetup = true;
  if (loaded.notice) S.modal = { kind: "info", title: "The Collector", html: `<p>${esc(loaded.notice)}</p>` };
  store.askPersistent();
  await SY.start();
  // not signed in: offer sign-in when the app opens (unless they chose to use it without an account)
  // a sign-in the server ended: always offer to sign in again
  if (!SY.st.session && !S.modal && (SY.st.ended || !(await store.getPref("noAccount").catch(() => false)))) S.modal = { kind: "syncAsk" };
  render();
}

// Escape (a keyboard on a tablet or computer) closes the open menu or dialog, as Back does
document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape" || document.querySelector(".intro")) return;
  if (S.menu) closeMenu(); else if (S.modal) closeModal();
});

// Android back button and back gesture (js/back.js): step back inside the app (menu, dialog, page, then the Cards tab, then the
// first screen) instead of leaving it; Back on the first screen leaves as usual
const CLOSE = {
  menu: closeMenu,
  modal: () => stepBack(),
  scanner: () => SC.close(),
  treeGame: () => A.treeAll(),
  tree: () => A.treeBack(),
  view: () => A.back(),
  tab: () => { S.tab = "cards"; render(); },
  game: () => { S.home = true; render(); loadHomeCounts(); },
};
BACK = backSteps({ history, depth: () => depth(S), close: () => CLOSE[topLayer(S)]() });
window.addEventListener("popstate", (e) => BACK.pop(e.state));
// real taps and keys only (a scroll is neither): the browser accepts new history entries after these. Before the app's own
// handlers, so what a tap opens already counts it.
for (const type of ["pointerup", "click", "keydown"]) document.addEventListener(type, (e) => {
  if (e.isTrusted && e.key !== "Escape" && (navigator.userActivation?.isActive ?? true)) BACK.tap();
}, true);

// The site opens from the saved card data; when the service worker has fetched a newer copy it says which file changed, and the
// game it belongs to swaps the new data in (the collection itself is untouched). Several files usually change together, so wait
// a moment and do them in one go; a game still loading is tried again a little later.
const dataPending = new Set();
let dataTimer = null;
function dataUpdated(path) {
  if (/hashes(\/\d+)?\.json$/.test(path)) return SC.refresh(path); // the scanner's fingerprints: no screen shows them
  dataPending.add(path);
  clearTimeout(dataTimer);
  dataTimer = setTimeout(applyDataUpdates, 1500);
}
async function applyDataUpdates(tries = 0) {
  const paths = [...dataPending]; dataPending.clear();
  const again = [];
  let changed = false;
  const games = new Set(); // one swap per game, except Magic's per-set files and price list
  for (const p of paths) {
    const g = /\/mtg\/(sets\/|prices\.json)/.test(p) ? p : (p.match(/\/(data|mtg|fab|sorcery|onepiece|pokemon|cyberpunk|lorcana)\//) || [])[1];
    if (!g || games.has(g)) continue;
    games.add(g);
    try {
      let done;
      if (p.includes("/data/")) done = await refreshSwuDb(p);
      else if (p.includes("/mtg/")) done = await M.refreshDb(p);
      else if (p.includes("/fab/")) done = await FB.refreshDb(p);
      else if (p.includes("/sorcery/")) done = await SO.refreshDb(p);
      else if (p.includes("/onepiece/")) done = await OP.refreshDb(p);
      else if (p.includes("/pokemon/")) done = await PK.refreshDb(p);
      else if (p.includes("/cyberpunk/")) done = await CY.refreshDb();
      else if (p.includes("/lorcana/")) done = await LO.refreshDb();
      else continue;
      if (done) changed = true; else again.push(p);
    } catch { /* keep what's showing */ }
  }
  if (again.length && tries < 5) { again.forEach((p) => dataPending.add(p)); dataTimer = setTimeout(() => applyDataUpdates(tries + 1), 2000); }
  if (changed) { loadHomeCounts(); rerenderKeepFocus(); }
}
/** Star Wars: newer card data or prices arrived; starter decks (decks.json) need no swap. */
async function refreshSwuDb(path) {
  if (path.endsWith("/decks.json")) return true;
  if (!S.db) return false;
  const [cards, products, prices] = await Promise.all(["data/cards.json", "data/cm_products.json", "data/cm_prices.json"].map(fetchJson));
  const db = new CardDb(cards, products, prices);
  db.priceSrc = S.db.priceSrc;
  S.db = db; setCardsCache.clear();
  return true;
}

/** The version of this code; the deploy fills in the same one as in sw.js (tools/stamp_version.py). */
const BUILD = "holocron-v1";
if ("serviceWorker" in navigator && location.protocol === "https:") {
  navigator.serviceWorker.addEventListener("message", (e) => { if (e.data?.type === "data-updated" && typeof e.data.path === "string") dataUpdated(e.data.path); });
  const hadController = !!navigator.serviceWorker.controller;
  let newer = false, reg = null, lastCheck = 0;
  // a new site version installs in the background and is there the next time the app opens. An app left open switches to it while
  // nobody is looking: in the background, on the home screen, without the opening. Never in view: that was a jump right after opening.
  const switchUnseen = () => {
    if (!newer || document.visibilityState !== "hidden" || S.home !== true || S.modal || S.menu) return;
    try {
      if (sessionStorage.getItem("collector-switched") === BUILD) return; // it already reloaded from this version: never again and again
      sessionStorage.setItem("collector-switched", BUILD);
      sessionStorage.setItem("collector-quiet", "1");
    } catch { return; }
    newer = false;
    location.reload();
  };
  // in view, a bar at the bottom offers it instead: "An update is ready" with Update (the opening is skipped)
  const offerReload = () => {
    if (!newer) return;
    S.updateReady = true;
    if (document.visibilityState !== "visible" || $("#updBar")) return;
    const bar = document.createElement("div");
    bar.id = "updBar"; bar.className = "upd-bar"; bar.setAttribute("role", "status");
    bar.innerHTML = `<span class="grow">An update is ready</span><button class="btn" data-upd="go">Update</button><button class="icon" data-upd="no" aria-label="Later">×</button>`;
    bar.addEventListener("click", (e) => {
      const b = e.target.closest("[data-upd]"); if (!b) return;
      e.stopPropagation();
      if (b.dataset.upd === "go") A.appUpdate(); else bar.remove();
    });
    document.body.appendChild(bar);
  };
  /** The version the app would open with now; "" when the saved app is from before it could tell. */
  const askVersion = () => new Promise((res) => {
    const w = navigator.serviceWorker.controller;
    if (!w) { res(""); return; }
    const ch = new MessageChannel(), t = setTimeout(() => res(""), 1500);
    ch.port1.onmessage = (e) => { clearTimeout(t); ch.port1.close(); res(typeof e.data === "string" ? e.data : ""); };
    w.postMessage({ type: "version" }, [ch.port2]);
  });
  const savedVersion = async () => (await askVersion()) || askVersion(); // asked again: the first can go to a version on its way out
  // Compares instead of only waiting for the browser's notice: the switch can happen while this page is still loading, or while it's
  // asleep in the background, and then the notice is gone (an iPad kept the old page that way, and said it had the latest version).
  const compare = async (switched) => {
    const v = await savedVersion();
    if (v ? v === BUILD && !window.__collectorSwitched : !switched) return;
    newer = true; offerReload(); switchUnseen();
  };
  navigator.serviceWorker.addEventListener("controllerchange", () => compare(hadController));
  document.addEventListener("visibilitychange", () => { switchUnseen(); offerReload(); if (document.visibilityState === "visible") compare(); });
  compare(window.__collectorSwitched);
  // look for a new version when the app is opened, when it comes back into view (at most every 10 minutes) and every 30 minutes
  const check = (force) => {
    if (!reg || (!force && Date.now() - lastCheck < 6e5)) return;
    lastCheck = Date.now();
    reg.update().catch(() => {});
  };
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") check(false); });
  setInterval(() => { if (document.visibilityState === "visible") check(true); }, 18e5);
  navigator.serviceWorker.register("sw.js").then((r) => { reg = r; check(true); }).catch(() => {});
  // gear menu: "Check for updates" (or Reload when one is ready)
  A.appUpdate = async () => {
    closeMenu();
    if (S.updateReady) { try { sessionStorage.setItem("collector-quiet", "1"); } catch { /* the opening plays */ } location.reload(); return; }
    if (!reg) { toast("Updates can't be checked here"); return; }
    toast("Checking for a new version…");
    lastCheck = Date.now();
    try { await reg.update(); } catch { toast("Couldn't check for a new version. Try again when you're online."); return; }
    await compare();
    if (S.updateReady) { offerReload(); toast("A new version is ready. Press Update at the bottom."); }
    else if (reg.installing || reg.waiting) toast("Downloading the new version. An Update button shows at the bottom when it's ready.");
    else toast("You have the latest version");
  };
}
start();
