// The Collector: the One Piece Card Game side (cards, binders, decks, shopping list, backups).
// app.js passes in its shared helpers; everything One Piece-specific lives here and in onepiece-logic.js.
import { keepWants, onePieceLine } from "./wants.js";
import { listByPrice, versionTile } from "./price-sort.js";
import { binderControls, cardsControls, menusFit, menusFor, menusOn, findCards, formatChips } from "./controls.js";
import { gradeTag } from "./graded.js";
import { ICON } from "./icons.js";
import { blingPanel, bothTotals, cardLinks, priceCell, shopPanel } from "./shop.js";
import { blingSide } from "./bling.js";
import { pictureGame } from "./scan-game.js";
import { deckHead, tiles } from "./style-a.js";
import { coverClass, coverOf, coverPicker } from "./covers.js";
import { rowTools, listTip } from "./binder-list.js";
import {
  OnePieceDb, COLOURS, COLOUR_ORDER, ATTRIBUTES, hex, RARITY_NAMES, SORT_MODES, group, coloursExactly, sortSlots, layoutSlots, ownedMap, ownedByCard, addToBinder,
  cardMatches, encodeOnePiece, decodeOnePiece, checkOnePiece, importOnePieceCollection,
  DECK_SIZE, COPIES, DON_DECK, FORMATS, formatOf, fitsLeader, deckCounts, deckIssues, uncheckedBlocks, deckNeeds, deckText, importOnePieceDeck,
  FITS, filterMenus,
} from "./onepiece-logic.js";
import { ONEPIECE_STARTERS as LISTED } from "./onepiece-starters.js";
import { byFormat, inFormatOrder } from "./starters.js";
import { moveSlot, parseCsv, toCsv, fileName, binderRows, deckRows, listFile, downloadItems, tcgTxt } from "./logic.js";

/** The starting decks, format by format. */
const ONEPIECE_STARTERS = inFormatOrder(LISTED, FORMATS);

const KEY = "onepiece-user", GAME = "onepiece", BACKUP = "collector-onepiece-backup";
export const FAN_NOTICE = "Unofficial fan-made tracker, not affiliated with or endorsed by Bandai. ONE PIECE and the ONE PIECE Card Game, their card names and images are property of Eiichiro Oda/Shueisha, Toei Animation and Bandai. Card data and pictures: TCGplayer (via tcgcsv.com). Prices: Cardmarket and TCGplayer.";
const BACK = `<svg class="ic" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 12H5"/><path d="M11.5 18.5L5 12l6.5-6.5"/></svg>`;

export function install(x) {
  const { S, priceSwitch, priceBadge, recordValue, valueChart, offline, $, esc, money, plural, newId, toast, render, renderModal, closeModal, openMenu, formatMenu, closeMenu, copy, download, store, fetchJson } = x;
  // a fresh Cards-tab search and filters; switching games starts the next game from these
  const newCards = () => ({ q: "", cols: [], attrs: [], type: "", rarity: "", set: "", format: "", owned: false, sort: "", limit: 60 });
  const O = (S.o = { db: null, user: null, err: null, loading: false, cards: newCards() });

  /** One row of colour circles; several can be picked, and a card has to have exactly those colours. */
  /** Bandai's attribute icons (fetched into opattr/ when the site deploys); the name shows if a picture is missing. */
  const attrFilter = (on, act, cls = "my6") => `<div class="manas oattrs ${cls}" role="group" aria-label="Attributes">${ATTRIBUTES.map((a) => `<button class="mcol oat ${on.includes(a) ? "on" : ""}" data-act="${act}" data-k="${a}" title="${a}" aria-label="${a}" aria-pressed="${on.includes(a)}"><img src="opattr/${a.toLowerCase()}.png" alt=""><span class="mk">${a}</span></button>`).join("")}</div>`;
  const colourFilter = (on, act, cls = "my6") => `<div class="manas ${cls}" role="group" aria-label="Colours">${COLOUR_ORDER.map((k) => `<button class="mcol o${k} ${on.includes(k) ? "on" : ""}" data-act="${act}" data-k="${k}" title="${COLOURS[k]}" aria-label="${COLOURS[k]}" aria-pressed="${on.includes(k)}">${hex(k)}</button>`).join("")}</div>`;
  const toggle = (a, k) => { const i = a.indexOf(k); i < 0 ? a.push(k) : a.splice(i, 1); };

  // ---------------------------------------------------------- data

  async function load() {
    if (O.db || O.loading) return;
    O.loading = true;
    try {
      const [cards, prices] = await Promise.all([fetchJson("onepiece/cards.json"), fetchJson("onepiece/prices.json").catch(() => null)]);
      O.db = new OnePieceDb(cards, prices); O.db.priceSrc = S.prefs.priceSrc;
    } catch (e) { O.err = "Couldn't load the One Piece card data. Check your connection and try again. (" + e.message + ")"; O.loading = false; render(); if (S.modal?.kind === "opWelcome") renderModal(); return; }
    O.user = await loadUser().catch((e) => { O.notice = store.trouble(e); return fresh(); });
    O.user = resortAll(O.user);
    O.loading = false;
    if (O.notice) S.modal = { kind: "info", title: "The Collector", html: `<p>${esc(O.notice)}</p>` };
    // the first visit to this game (nothing saved yet, not syncing from another device): offer the starting decks once
    else if (!O.user.decks.length && !O.user.binders.some((b) => b.slots.length) && !x.signedIn?.() && !(await store.getPref(GAME + "-starters-offered").catch(() => true))) {
      await store.setPref(GAME + "-starters-offered", true);
      if (S.modal?.kind !== "opWelcome") S.modal = { kind: "opWelcome", chosen: new Set(), owned: false };
    }
    if (S.game === GAME) render();
    if (S.modal?.kind === "opWelcome") renderModal(); // an early starting-decks dialog fills in now
  }
  const fresh = () => ({ binders: [{ id: newId(), name: "My collection", trade: false, sort: "COLOUR", slots: [] }], decks: [] });
  async function loadUser() {
    const text = await store.openText(KEY);
    if (text == null) { const u = fresh(); await store.saveText(KEY, encodeOnePiece(u)); return u; }
    try {
      const u = decodeOnePiece(text);
      const snaps = await store.listSnapshots(GAME).catch(() => []);
      if (!snaps.length || snaps[0].time < Date.now() - 864e5) store.snapshotText(text, "daily", GAME);
      return u;
    } catch {
      await store.keepBroken(text, KEY);
      for (const snap of await store.listSnapshots(GAME)) {
        try { const u = decodeOnePiece(snap.data); await store.saveText(KEY, snap.data); O.notice = `Your One Piece data couldn't be read, so The Collector restored the version from ${store.fmtTime(snap.time)}. The damaged copy was kept.`; return u; } catch { /* next */ }
      }
      O.notice = "Your One Piece data couldn't be read and no earlier version was found. The damaged copy was kept; you can import a backup.";
      return fresh();
    }
  }
  async function commit(user, reason, draw = true) {
    if (reason) await store.snapshotText(encodeOnePiece(O.user), reason, GAME);
    O.user = user;
    if (draw) render();
    try { await store.saveText(KEY, encodeOnePiece(user)); x.syncChanged?.(GAME); } catch (e) { toast(store.notSaved(e)); }
  }
  /** Data that arrived from another device (sync). */
  /** Newer card data arrived in the background (the saved copy opened first): swap it in. */
  async function refreshDb() {
    if (!O.db) return !O.loading;
    const [cards, prices] = await Promise.all([fetchJson("onepiece/cards.json"), fetchJson("onepiece/prices.json").catch(() => null)]);
    O.db = new OnePieceDb(cards, prices); O.db.priceSrc = S.prefs.priceSrc;
    return true;
  }
  /** Try again after the cards didn't load: main() starts the download again. */
  function retry() { O.err = null; render(); }
  function reload(text) { if (O.db) { O.user = resortAll(decodeOnePiece(text)); render(); } else O.user = null; }
  /** The price source changed: binders in price order follow it (the new order is saved with the next change). */
  function priceChanged() { if (O.db) { O.db.priceSrc = S.prefs.priceSrc; if (O.user) O.user = resortAll(O.user); } }
  const resortAll = (u) => ({ ...u, binders: u.binders.map((b) => ({ ...b, slots: sortSlots(b.slots, b.sort, O.db) })) });
  const target = () => O.user.binders.find((b) => b.id === S.prefs.otarget) || O.user.binders.find((b) => !b.trade) || O.user.binders[0] || null;
  function ensureBinder() {
    if (!O.user.binders.length) O.user = { ...O.user, binders: fresh().binders }; // the decks and wish lists stay
    return target();
  }

  // ---------------------------------------------------------- pieces

  /** A card picture from TCGplayer's picture server; the card page asks for the large one and plays the foil shine
   * once. Foil printings get the same rainbow finish as the other games' foils; the picture itself is never changed. */
  function img(p, name, { cls = "", big = false } = {}) {
    const src = O.db.img(p, big);
    const f = p?.foil ? `mfx ${big ? "play" : ""}` : "";
    const tag = p?.version ? shortVer(p.version) : p?.foil ? "Foil" : "";
    return `<div class="mimg ${f} ${cls}">${src ? `<img loading="lazy" decoding="async" ${x.picSrc(src, big)} alt="${esc(name)}">` : ""}<span class="alt">${esc(name)}</span>${tag ? `<span class="ftag">${esc(tag)}</span>` : ""}</div>`;
  }
  const shortVer = (v) => (v.length > 14 ? v.slice(0, 13) + "…" : v);
  const slotImg = (id) => { const p = O.db.printing(id); return img(p, p?.card.name || id); };
  const cardImg = (c) => img(O.db.printing(c.def), c.name);
  // the price source chosen in the menu: Cardmarket euros, or TCGplayer dollars; one copy shows the other source when its own has none
  const usd = () => S.prefs.priceSrc === "tcg";
  const pv = (k) => O.db.price(k)[usd() ? 1 : 0];
  const fmt = (v) => money(v, usd() ? "USD" : "EUR");
  const one = (k) => { const [e, u] = O.db.price(k); return usd() ? (u != null ? money(u, "USD") : e != null ? money(e, "EUR") : money(null, "USD")) : (e != null ? money(e, "EUR") : u != null ? money(u, "USD") : money(null, "EUR")); };
  const badge = (id) => (S.prefs.prices ? priceBadge(one(id)) : "");
  /** Value in one currency (0 euros, 1 dollars), for the value history, which keeps both. */
  const valueIn = (slots, i) => slots.reduce((a, s) => a + (O.db.price(s.id)[i] || 0) * s.qty, 0);
  const value = (slots) => slots.reduce((a, s) => a + (pv(s.id) || 0) * s.qty, 0);
  /** The card's colours as one hexagon, like the mark in a card's lower-left corner: split into a slice per colour. */
  const dots = (c) => (c?.colours ? ` <span class="ohw" title="${[...c.colours].map((k) => COLOURS[k]).join(" / ")}">${hex(c.colours)}</span>` : "");
  const setName = (p) => O.db.set.get(p.set)?.name || p.set;
  const label = (p) => [setName(p), p.version || "Regular", p.foil ? "Foil" : "", p.rarity].filter(Boolean).join(" · ");
  const stats = (c) => [c.leader && c.life != null ? `life ${c.life}` : "", c.cost != null && !c.leader ? `cost ${c.cost}` : "", c.power != null ? `power ${c.power}` : "", c.counter ? `counter +${c.counter}` : "", c.attribute].filter(Boolean).join(" · ");
  /** What "Save for offline" keeps for these cards: the card data and their pictures. */
  function opSpec(key, name, ids) {
    const pics = new Set();
    // the picture size binders and grids show
    for (const id of ids) { const u = O.db.img(O.db.printing(id)); if (u) pics.add(u); }
    return { key, name, pics: [...pics], data: ["onepiece/cards.json", "onepiece/prices.json"] };
  }

  // ---------------------------------------------------------- cards tab

  const menus = () => filterMenus(O.db);
  /** With a set or rarity picked: the card's first printing that fits, to show in place of its usual picture. */
  const pickedPrint = (c, f) => (!f.set && !f.rarity ? "" : O.db.printingKeys(c).find((k) => menusFit({ card: {}, print: FITS.print }, f, c, [O.db.printing(k)])) || "");

  function tabCards() {
    const f = O.cards, own = ownedByCard(O.user, O.db);
    let list = O.db.cards.filter((c) => cardMatches(c, f, own, O.db));
    // while filtering: leaders first (like Star Wars leaders and bases), then cheapest first; a search keeps its name ranking first
    const byCost = !!(f.cols.length || f.attrs.length || f.type || f.rarity || f.set || f.format || f.owned), costKey = (c) => [c.leader ? 0 : c.don ? 2 : 1, c.leader ? 0 : c.cost ?? 99];
    const q = f.q.trim().toLowerCase();
    if (q || byCost) {
      const rank = (c) => !q ? 0 : (c.lname === q || c.lnum === q ? 0 : c.lname.startsWith(q) || c.lnum.startsWith(q) ? 1 : c.lname.includes(q) ? 2 : 3);
      list = list.map((c, i) => [rank(c), ...(byCost ? costKey(c) : [0, 0]), i, c]).sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2] || a[3] - b[3]).map((y) => y[4]);
    }
    // a price order from the Sort menu goes over all of the above, and lists every version of these cards
    const hit = new Set(list), have = ownedMap(O.user);
    const byPrice = listByPrice(list, f, S.prefs.priceSrc, { db: O.db, all: () => O.db.cards.flatMap((c) => c.prints.map((pr) => ({ c, k: pr.key, pr, p: O.db.price(pr.key) }))),
      keep: ({ c, k, pr }) => hit.has(c) && (!f.owned || have[k]) && menusFit({ card: {}, print: FITS.print }, f, c, [pr]) });
    const verTile = ({ c, k, pr }) => versionTile({ act: "opOpenSlot", id: k, pic: slotImg(k), badge: badge(k), name: c.name, marks: dots(c), own: have[k], line: [pr.version || "Regular", pr.foil ? "Foil" : "", c.number, setName(pr)] });
    list = byPrice.list;
    const shown = list.slice(0, f.limit);
    return `${x.startPanel(O.user, "opWelcome")}${cardsControls({ f, src: S.prefs.priceSrc, price: priceSwitch(), menus: menus(), circles: colourFilter(f.cols, "opCol", "mt6"), marks: { k: "attrs", label: "Attribute", row: attrFilter(f.attrs, "opAttr", "") },
        hint: "Search name, number, type or text", qAct: "opCardsQ",
        count: `${plural(list.length, byPrice.on ? "version" : "card")}` })}
      <div class="grid">${(byPrice.on ? shown.map(verTile) : shown.map((c, i) => {
        const n = own.get(c.i), k = pickedPrint(c, f);
        const first = byCost && !byPrice.on && i > 0 && !c.leader && shown[i - 1].leader; // the rest starts a fresh row after the leaders
        return `<div class="tile ${first ? "gstart" : ""}" ${k ? `data-act="opOpenSlot" data-id="${esc(k)}"` : `data-act="opOpen" data-c="${c.i}"`}><div class="rel">${k ? slotImg(k) : cardImg(c)}${badge(k || c.def)}</div><div class="nm">${esc(c.name)}${dots(c)}${n ? ` · <span class="ok">own ${n}</span>` : ""}</div></div>`;
      })).join("") || `<p class="muted">No cards match.</p>`}</div>
      ${list.length > f.limit ? `<button class="btn sec more" data-act="opMore">Show more (${list.length - f.limit} left)</button>` : ""}
      <p class="fan-notice">${esc(FAN_NOTICE)}</p>`;
  }

  /** What the binder's "+ Add cards" dialog lists for a search (app.js). */
  /** What a deck still needs, for the "Add missing cards" dialog the games share. */
  /** "Bling up" and the Shop's "Bling to get" (js/bling.js). */
  const bling = blingSide({
    game: "onepiece", db: () => O.db, own: () => ownedMap(O.user), pic: (k) => slotImg(k),
    versions: (c) => c.prints.map((p) => ({ ...p, price: O.db.price(p.key)[0] ?? O.db.price(p.key)[1] })), about: (k) => O.db.printing(k),
    short: (k) => { const p = O.db.printing(k); return [p.version || (p.foil ? "" : "Regular"), p.foil ? "Foil" : ""].filter(Boolean).join(" · "); }, where: (k) => setName(O.db.printing(k)),
    save: (d) => commit({ ...O.user, decks: O.user.decks.map((y) => (y.id === d.id ? d : y)) }, "bling up"), deck: () => deck(),
  });
  /** A deck's cards for "+ Add to collection": what you don't own yet, or every card in the versions the deck uses. */
  const missing = (id, all) => {
    const d = O.user.decks.find((y) => y.id === id), list = all ? bling.all(d) : deckNeeds(d, O.db, ownedByCard(O.user, O.db)).filter((y) => y.missing).map((y) => ({ key: y.key, n: y.missing }));
    return { user: O.user, target, name: d.name, need: list.map(({ key, n }) => { const c = O.db.cardOf(key); return { key, n, name: c?.name || key, line: c?.number || "" }; }) };
  };
  async function addMissing(id, bid, all) {
    const w = missing(id, all), made = bid === "new" && { id: newId(), name: w.name, trade: false, sort: "COLOUR", slots: [] }, own = made || ensureBinder();
    let user = made ? { ...O.user, binders: [...O.user.binders, made] } : O.user;
    const b = made || user.binders.find((y) => y.id === bid) || own;
    for (const y of w.need) user = addToBinder(user, b.id, y.key, y.n, O.db);
    await commit(user, "add deck to collection");
    return b;
  }
  const adding = () => ({
    hint: "Search name, number or type",
    rows: (text) => {
      const q = text.trim().toLowerCase(), own = ownedByCard(O.user, O.db);
      return findCards(O.db.cards, q, { num: (c) => c.lnum === q, fits: (c) => c.ltype.includes(q) || c.lnum.includes(q) }).map((c) => {
        return { act: "opOpen", attrs: `data-c="${c.i}"`, name: esc(c.name) + dots(c), line: [c.number, c.type].filter(Boolean).join(" · "), own: own.get(c.i) || 0 };
      });
    },
  });

  // ---------------------------------------------------------- card detail

  function modalDetail(m) {
    const c = O.db.cards[m.c];
    const keys = O.db.printingKeys(c);
    const pq = (m.pq || "").trim().toLowerCase(), o = ownedMap(O.user);
    const match = (k) => {
      const p = O.db.printing(k);
      if (m.pown && !o[k]) return false;
      return !pq || [label(p), p.key].some((y) => y && String(y).toLowerCase().includes(pq));
    };
    const filtered = keys.filter(match);
    const lim = m.lim || (pq || m.pown ? 60 : 12);
    const shown = filtered.slice(0, lim);
    const sel = m.key || c.def;
    const p = O.db.printing(sel);
    const bs = O.user.binders, tb = bs.find((b) => b.id === m.binderId) || target();
    return `<div class="mdetail">${img(p, c.name, { big: true })}</div>
      <div class="dname"><h2 class="m0">${esc(c.name)}${dots(c)}</h2>
      <div class="muted">${esc([c.number, c.rarity, c.type, c.subtypes.join(" / ")].filter(Boolean).join(" · "))}${stats(c) ? " · " + esc(stats(c)) : ""}</div></div>
      ${c.text ? `<p class="otext">${esc(c.text)}</p>` : ""}
      ${c.leader ? `<p class="small">A deck has one leader and 50 cards in its colours.</p>` : c.don ? "" : `<p class="small">Up to 4 copies of ${esc(c.number || "this card")} in a deck.</p>`}
      ${x.wishRow(sel)}
      <h3>Printings (${keys.length})</h3>
      ${keys.length > 6 ? `<input type="search" id="opPrintQ" placeholder="Search set or version" value="${esc(m.pq || "")}" data-input="opPrintQ" autocomplete="off">
        <div class="row mt6"><button class="chip ${m.pown ? "on" : ""}" data-act="opPrintOwned">Owned only</button><span class="muted grow">${shown.length} shown</span></div>` : ""}
      <div class="prints">${shown.map((k) => {
        const q = O.db.printing(k), set = O.db.set.get(q.set);
        return `<div class="prow ${k === sel ? "on" : ""}">
          <div class="pthumb" data-act="opPrint" data-k="${esc(k)}">${img(q, c.name)}</div>
          <div class="pinfo"><div data-act="opPrint" data-k="${esc(k)}"><b>${esc(setName(q))}</b>
            <div class="set">${esc([q.version || "Regular", q.rarity, set?.date?.slice(0, 4)].filter(Boolean).join(" · "))}</div></div>
            <div class="fin"><span class="small grow">${S.prefs.prices ? one(k) : ""}</span>
              <span class="step"><button data-act="opOwn" data-id="${esc(k)}" data-d="-1" aria-label="Remove one">${ICON.minus}</button><b>${o[k] || 0}</b><button data-act="opOwn" data-id="${esc(k)}" data-d="1" aria-label="Add one">${ICON.plus}</button></span></div>
          </div></div>`;
      }).join("") || `<p class="muted">No printings match.</p>`}</div>
      ${filtered.length > shown.length ? `<button class="btn sec" data-act="opAll">Show more (${filtered.length - shown.length} left)</button>` : ""}
      ${m.deckKey && deck() ? (() => {
        const cur = O.db.printing(m.deckKey), isLeader = deck().leader === m.deckKey;
        return `<div class="panel"><b>In this deck${isLeader ? " (leader)" : ""}:</b> ${esc(label(cur))}
          <div class="row wrap mt6">${sel !== m.deckKey ? `<button class="btn sec" data-act="opDeckUsePrint" data-k="${esc(sel)}">Use the printing shown</button>` : ""}
          ${isLeader ? "" : `<button class="btn sec" data-act="opDeckRemove">Remove from deck</button>`}</div>
          <p class="small m4">Tap another printing above to pick it, then "Use the printing shown".</p></div>`;
      })() : ""}
      ${x.gradedPanel()}
      <div class="row wrap mt10"><span class="muted">Add and remove in:</span>
        <select data-change="opDetailBinder" aria-label="Binder">${bs.map((b) => `<option value="${b.id}" ${b.id === tb?.id ? "selected" : ""}>${esc(b.name)}</option>`).join("") || `<option>My collection (new)</option>`}</select></div>
      <div class="actions">${cardLinks("onepiece", c.number || c.name, sel)}
        <button class="btn" data-act="closeModal">Close</button></div>`;
  }

  // ---------------------------------------------------------- binders

  /** The binder covers of the Binders tab; All my binders shows the same ones (act and attrs say what a tap does there). */
  function binderList(act = "opOpenBinder", attrs = "", del = "") {
    return O.user.binders.map((b) => {
      const v = value(b.slots);
      recordValue(GAME, b.id, valueIn(b.slots, 0), valueIn(b.slots, 1));
      const pages = Math.max(1, Math.ceil(layoutSlots(b.slots, b.sort, O.db).length / 9));
      const first = [...b.slots].sort((p, q) => p.pos - q.pos).slice(0, 3);
      const t = rowTools(b, del, esc);
      return `<div class="list-item binder-item${coverClass(b)}${t.cls}" data-act="${act}" data-id="${b.id}"${attrs}>${t.del}
        <div class="row w120 bfan">${first.map((s) => `<div class="grow">${slotImg(s.id)}</div>`).join("")}</div>
        <div class="grow"><div class="t">${esc(b.name)}${b.trade ? ` <span class="chip">Trade</span>` : ""}</div>
        <div class="muted">${plural(b.slots.reduce((a, s) => a + s.qty, 0), "card")} · ${plural(pages, "page")}</div><div class="ok stat">~${fmt(v)}</div></div>${t.dots}</div>`;
    }).join("") || `<p class="muted">No binders yet.</p>`;
  }
  function tabBinders() {
    return `${x.startPanel(O.user, "opWelcome")}<div class="row bhead"><h2 class="grow">Binders</h2><button class="btn sec" data-act="openCollection">Collection</button></div>${O.user.binders.length ? listTip("binder", S) : ""}<div id="binderlist">${binderList("opOpenBinder", "", "opBinderDelete")}</div>${x.wishSection()}
    <button class="fab" data-act="opNewBinderMenu">+ New binder</button>`;
  }


  function viewBinder() {
    const b = O.user.binders.find((y) => y.id === S.view.id);
    if (!b) { S.view = null; return tabBinders(); }
    const v = value(b.slots);
    recordValue(GAME, b.id, valueIn(b.slots, 0), valueIn(b.slots, 1));
    const cells = layoutSlots(b.slots, b.sort, O.db);
    const pages = Math.max(1, Math.ceil(cells.length / 9));
    S.view.pages = pages;
    const page = Math.min(S.view.page || 0, pages - 1);
    const cols = S.view.cols || [];
    let html = `<div class="row mt6"><button class="icon" data-act="back" aria-label="Back">${BACK}</button>
        <div class="grow"><h2 class="m0">${esc(b.name)}</h2><div class="muted">${plural(b.slots.reduce((a, s) => a + s.qty, 0), "card")} · ~${fmt(v)}</div></div>
        <button class="icon" data-act="opBinderMenu" aria-label="Binder options">${ICON.more}</button></div>
      ${valueChart(GAME, b.id)}
      ${binderControls({ p: "op", view: S.view, sorts: SORT_MODES, sort: b.sort, price: priceSwitch(), circles: colourFilter(cols, "opBinderCol"), scan: x.scanIcon,
        menus: () => menusFor(menus(), FITS, b.slots.map((s) => ({ card: O.db.cardOf(s.id), print: O.db.printing(s.id) })).filter((y) => y.card), S.view.f, O.db) })}`;
    const q = (S.view.q || "").trim().toLowerCase();
    if (q || cols.length || menusOn(S.view.f)) {
      const hits = [...b.slots].sort((p, r) => p.pos - r.pos).filter((s) => { const c = O.db.cardOf(s.id); return c && menusFit(FITS, S.view.f, c, [O.db.printing(s.id)], O.db) && coloursExactly(c, cols) && (!q || c.lname.includes(q) || c.lnum.includes(q) || c.ltype.includes(q)); });
      const pageOf = (s) => Math.floor(cells.indexOf(s) / 9) + 1;
      return html + `<p class="muted">${plural(hits.reduce((a, s) => a + s.qty, 0), "card")} found</p><div class="grid">${hits.map((s) => {
        const c = O.db.cardOf(s.id);
        return `<div class="tile" data-act="opOpenSlot" data-id="${esc(s.id)}"><div class="rel">${slotImg(s.id)}${s.qty > 1 ? `<span class="mqty">x${s.qty}</span>` : ""}${gradeTag(s)}${badge(s.id)}</div><div class="nm">${esc(c.name)}${dots(c)} · page ${pageOf(s)}</div></div>`;
      }).join("") || `<p class="muted">No cards in this binder match.</p>`}</div>`;
    }
    if (!b.slots.length) return html + `<p class="muted">This binder is empty. Tap + Add cards at the top to fill it.</p>`;
    html += `${x.dragTip()}<div class="pager" id="pager">`;
    for (let p = 0; p < pages; p++) {
      const pc = cells.slice(p * 9, p * 9 + 9);
      const first = pc.find(Boolean);
      html += `<div class="page">${b.sort === "COLOUR" && first ? `<div class="group-label">${esc(group(O.db.cardOf(first.id)))}</div>` : ""}<div class="pocket-grid">`;
      for (let i = 0; i < 9; i++) {
        const s = pc[i];
        html += `<div class="pocket" data-cell="${p * 9 + i}">${s ? `<div data-act="opOpenSlot" data-id="${esc(s.id)}">${slotImg(s.id)}${s.qty > 1 ? `<span class="mqty">x${s.qty}</span>` : ""}${gradeTag(s)}${badge(s.id)}</div>` : ""}</div>`;
      }
      html += `</div></div>`;
    }
    html += `</div><div class="pdots">${Array.from({ length: pages }, (_, i) => `<i class="${i === page ? "on" : ""}"></i>`).join("")}</div>`;
    queueMicrotask(() => x.showPage(page));
    return html;
  }


  // ---------------------------------------------------------- decks (a leader, 50 cards in its colours)

  const deck = () => O.user.decks.find((d) => d.id === S.view?.id);
  const editDeck = (id, fn) => commit({ ...O.user, decks: O.user.decks.map((d) => (d.id === id ? fn(d) : d)) });
  const leaderOf = (d) => (d?.leader && O.db.cardOf(d.leader)) || null;
  const fan = (k, n) => (n > 1 ? `<div class="fan mfan">${Array.from({ length: Math.min(3, n) }, (_, i) => `<div class="${i === 0 ? "front" : `c${i + 1}`}">${slotImg(k)}</div>`).reverse().join("")}</div>` : slotImg(k));
  /** A deck's leader in the deck list: always the card's regular printing. */
  const plainOf = (id) => { const q = O.db.printing(id); return (q && O.db.printing(q.card.def)) || q; };
  const plainImg = (id) => { const p = plainOf(id); return img(p ? { ...p, version: "", foil: false } : p, p?.card.name || id); };
  const plainBg = (id) => { const src = O.db.img(plainOf(id)); return src ? `<span class="dbg" aria-hidden="true"><img loading="lazy" decoding="async" src="${esc(src)}" alt=""></span>` : ""; };
  const TYPE_GROUPS = [["Character", "Characters"], ["Event", "Events"], ["Stage", "Stages"]];

  function tabDecks() {
    const tip = O.user.decks.length ? listTip("deck", S) : "";
    const own = ownedByCard(O.user, O.db);
    const f = O.dq ||= { q: "", tags: new Set(), status: null, filters: false };
    const tagsOf = (d) => new Set([...(leaderOf(d)?.colours || "")]), missOf = (d) => deckNeeds(d, O.db, own).reduce((a, y) => a + y.missing, 0), q = f.q.trim().toLowerCase();
    const filtering = !!(q || f.tags.size || f.status || f.fmt);
    const shown = O.user.decks.filter((d) => {
      if (q && ![d.name, leaderOf(d)?.name].some((n) => n && n.toLowerCase().includes(q))) return false;
      if (f.tags.size) { const t = tagsOf(d); if ([...f.tags].some((k) => !t.has(k))) return false; }
      if (f.fmt && formatOf(d) !== f.fmt) return false;
      if (f.status) { const m = missOf(d); if (f.status === "complete" ? m : !m) return false; }
      return true;
    });
    const search = O.user.decks.length ? `<div class="row my8"><input type="search" placeholder="Search decks and leaders" value="${esc(f.q)}" data-input="opDecksQ" autocomplete="off"><button class="txt" data-act="opDeckFilters">${f.tags.size || f.status || f.fmt ? "Filters •" : "Filters"}</button></div>
    ${f.filters ? `<div class="chips">${[["complete", "Complete"], ["missing", "Missing cards"]].map(([k, v]) => `<button class="chip ${f.status === k ? "on" : ""}" data-act="opDeckStatus" data-k="${k}">${v}</button>`).join("")}${formatChips(FORMATS, f)}${COLOUR_ORDER.map((k) => `<button class="chip ${f.tags.has(k) ? "on" : ""}" data-act="opDeckTag" data-k="${k}">${hex(k)} ${COLOURS[k]}</button>`).join("")}</div>` : ""}
    ${filtering ? `<p class="muted">${shown.length} of ${O.user.decks.length} ${O.user.decks.length === 1 ? "deck" : "decks"}. Clear the filters to move decks.</p>` : ""}` : "";
    return `<h2>Decks</h2>${tip}${search}<div id="decklist">${shown.map((d) => {
      const ld = leaderOf(d), issues = deckIssues(d, O.db).length, miss = missOf(d), { total } = deckCounts(d, O.db);
      return `<div class="list-item deck-item swipe-row" data-act="opOpenDeck" data-id="${d.id}"><button class="swipe-del" data-act="opDeleteDeckNow" data-id="${d.id}" aria-label="Delete ${esc(d.name)}">Delete</button>
        ${ld ? plainBg(d.leader) : ""}<div class="lead">${ld ? plainImg(d.leader) : `<div class="mimg"><span class="alt">No leader</span></div>`}</div>
        <div class="grow"><div class="t">${esc(d.name)}</div><div class="muted">${esc(FORMATS[formatOf(d)].short || FORMATS[formatOf(d)].name)} · ${esc(ld?.name || "No leader yet")}${dots(ld)}</div>
        <div class="stat">${total}/${DECK_SIZE}${miss ? ` · <span class="bad">Missing ${miss}</span>` : ` · <span class="ok">All owned</span>`}${issues ? ` · <span class="warn">${plural(issues, "issue")}</span>` : ""}</div></div>${filtering ? "" : `<div class="handle" data-drag="${d.id}" aria-label="Move deck">${ICON.grip}</div>`}</div>`;
    }).join("") || (filtering ? `<p class="muted">No decks match these filters.</p>` : `<p class="muted">No decks yet. Make one by choosing a leader, or import a deck list ("4xOP01-016" lines, as most One Piece deck builders copy them).</p>`)}</div>
    <button class="fab" data-act="opNewDeckMenu">+ New deck</button>`;
  }

  function viewDeck() {
    const d = deck();
    if (!d) { S.view = null; return tabDecks(); }
    const ld = leaderOf(d), own = ownedByCard(O.user, O.db);
    const needs = deckNeeds(d, O.db, own), missOf = new Map(needs.map((y) => [y.c.i, y.missing]));
    const miss = needs.reduce((a, y) => a + y.missing, 0), issues = deckIssues(d, O.db), unchecked = formatOf(d) === "standard" ? uncheckedBlocks(d, O.db) : 0;
    const rows = Object.entries(d.cards).map(([k, n]) => ({ k, n, c: O.db.cardOf(k) })).filter((y) => y.c).sort((a, b) => (a.c.cost ?? 99) - (b.c.cost ?? 99) || a.c.name.localeCompare(b.c.name) || a.c.number.localeCompare(b.c.number));
    const groups = [...TYPE_GROUPS.map(([t, g]) => [g, rows.filter((y) => y.c.type === t)]), ["Other", rows.filter((y) => !TYPE_GROUPS.some(([t]) => t === y.c.type))]].filter(([, r]) => r.length);
    const val = value([...(d.leader ? [{ id: d.leader, qty: 1 }] : []), ...rows.map((y) => ({ id: y.k, qty: y.n }))]);
    const vis = S.prefs.oVisual, F = FORMATS[formatOf(d)], cnt = deckCounts(d, O.db);
    const kindLine = TYPE_GROUPS.map(([t, g]) => [g, cnt[t]]).filter(([, n]) => n).map(([g, n]) => `${g} ${n}`).join(" · ");
    // cost curve (0 to 10+) and the counter values in the deck
    const curve = Array(11).fill(0), counters = { 1000: 0, 2000: 0 };
    for (const { c, n } of rows) {
      if (c.cost != null && Number.isFinite(Number(c.cost))) curve[Math.min(10, Math.max(0, Math.floor(Number(c.cost))))] += n;
      if (counters[c.counter] != null) counters[c.counter] += n;
    }
    const cmax = Math.max(1, ...curve);
    return `<div class="row mt6"><button class="icon" data-act="back" aria-label="Back">${BACK}</button>
        <span class="grow"></span><button class="icon" data-act="opDeckMenu" aria-label="Deck options">${ICON.more}</button></div>
      ${deckHead(d.name)}
      <div class="row mt8"><div class="w120" ${ld ? `data-act="opOpenDeckCard" data-k="${esc(d.leader)}"` : ""}>${ld ? slotImg(d.leader) : `<div class="mimg"><span class="alt">No leader</span></div>`}</div>
        <div class="grow"><div class="muted">${esc(F.name)}${ld ? ` · ${esc(ld.name)}${dots(ld)}` : ""}</div>
          ${ld ? `<div class="small">${esc(stats(ld))}</div>` : ""}
          <button class="txt" data-act="opPickLeader">${ld ? "Change leader" : "Choose a leader"}</button>
          <button class="txt" data-act="opDeckFormat">Change format</button></div></div>
      <div class="row wrap mt8"><b class="${cnt.total === DECK_SIZE ? "ok" : "warn"}">Deck ${cnt.total}/${DECK_SIZE}</b><span class="muted">plus ${DON_DECK} DON!! cards</span></div>
      ${tiles([miss ? { label: "Missing ›", value: String(miss), cls: "bad", act: "opShowMissing" } : { label: "Owned", value: String(needs.reduce((a, y) => a + y.n, 0) - miss), cls: "ok" }, { label: "Value", value: "~" + fmt(val), wide: true }])}
      <div class="row wrap mt6"><span class="grow"></span><button class="btn sec" data-act="addMissing">+ Add to collection</button></div>
      ${issues.length ? `<div class="issues">${issues.slice(0, 25).map((i) => "⚠ " + esc(i)).join("<br>")}${issues.length > 25 ? `<br>…and ${issues.length - 25} more` : ""}</div>` : `<p class="ok">✓ Follows the ${esc(F.short || F.name)} rules.</p>`}
      ${unchecked ? `<p class="small">${plural(unchecked, "card")} from starter decks, extra boosters or promos: check the block number printed in their corner (Standard plays Block 2 and newer until March 31, 2027).</p>` : ""}
      ${ld ? `<p class="small m4">Leader effects that change deck building aren't checked.</p>` : ""}
      ${rows.length ? `<p class="stat">${esc(kindLine)}${counters[1000] || counters[2000] ? ` · Counter +1000: ${counters[1000]} · +2000: ${counters[2000]}` : ""}</p>
      <div class="muted">Cost curve</div>
      <div class="curve">${curve.map((n, i) => `<div>${n || ""}<div class="bar" data-h="${Math.round((n / cmax) * 80)}"></div>${i === 10 ? "10+" : i}</div>`).join("")}</div>` : ""}
      <div class="row wrap mseg"><div class="seg"><button class="${vis ? "" : "on"}" data-act="opDeckVisual" data-v="0">List</button><button class="${vis ? "on" : ""}" data-act="opDeckVisual" data-v="1">Visual</button></div>
        ${ICON.bling}${priceSwitch()}<span class="grow"></span><button class="txt" data-act="opDeckAdd">+ Add cards</button></div>
      ${groups.map(([g, r]) => `<h3>${esc(g)} (${r.reduce((a, y) => a + y.n, 0)})</h3>${vis
        ? `<div class="spoiler">${r.map(({ k, n, c }) => { const m = missOf.get(c.i) || 0; return `<div data-act="opOpenDeckCard" data-k="${esc(k)}"><div class="rel">${fan(k, n)}${n > 1 ? `<span class="mqty">x${n}</span>` : ""}${badge(k)}</div>${m ? `<div class="bad stat">missing ${m}</div>` : ""}</div>`; }).join("")}</div>`
        : r.map(({ k, n, c }) => { const m = missOf.get(c.i) || 0; return `<div class="drow"><span class="nm" data-act="opOpenDeckCard" data-k="${esc(k)}">${esc(c.name)}${dots(c)} <span class="set">${esc(c.number)}${c.cost != null ? ` · ${c.cost}` : ""}</span>${m ? ` <span class="bad stat">missing ${m}</span>` : ""}</span>
          ${S.prefs.prices ? `<span class="rprice">${one(k)}</span>` : ""}
          <button class="icon" data-act="opDeckCount" data-k="${esc(k)}" data-d="-1" aria-label="One less">${ICON.minus}</button><b>${n}</b><button class="icon" data-act="opDeckCount" data-k="${esc(k)}" data-d="1" aria-label="One more">${ICON.plus}</button></div>`; }).join("")}`).join("") || `<p class="muted">No cards yet. Use + Add cards, or import a deck list from the Decks tab.</p>`}`;
  }

  /** Search for a deck: leaders, or cards in the leader's colours. */
  function modalPick(m) {
    const q = (m.q || "").trim().toLowerCase();
    const d = O.user.decks.find((y) => y.id === m.deckId), ld = leaderOf(d);
    const cols = m.cols || [];
    const ok = m.mode === "leader" ? (c) => c.leader : (c) => !c.leader && !c.don && (!ld || fitsLeader(c, ld)) && (!m.type || c.type === m.type);
    const rank = (c) => (c.lname === q || c.lnum === q ? 0 : c.lname.startsWith(q) || c.lnum.startsWith(q) ? 1 : c.lname.includes(q) ? 2 : 3);
    const list = O.db.cards.filter((c) => ok(c) && coloursExactly(c, cols) && (!q || c.lname.includes(q) || c.lnum.includes(q) || c.ltype.includes(q) || (m.mode !== "leader" && c.ltext.includes(q))))
      .map((c) => [rank(c), c.cost ?? 99, c]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).slice(0, m.mode === "leader" ? 200 : 80).map((y) => y[2]);
    const inDeck = (c) => (d ? Object.entries(d.cards).filter(([k]) => O.db.cardOf(k)?.i === c.i).reduce((a, [, n]) => a + n, 0) : 0);
    const title = m.mode === "leader" ? "Choose a leader" : "Add cards";
    const hint = m.mode === "leader" ? "Every deck has one leader; its colours decide which cards can go in." : `Tap a card to add one. Up to ${COPIES} of each card number${ld ? `, in the leader's colours (${[...ld.colours].map((k) => COLOURS[k]).join(", ")})` : ""}.`;
    return `<h2>${esc(title)}</h2><p class="muted">${esc(hint)}</p>
      <input type="search" id="opPickQ" placeholder="Search name, number, type${m.mode !== "leader" ? " or text" : ""}" value="${esc(m.q || "")}" data-input="opPickQ" autocomplete="off">
      ${colourFilter(cols, "opPickCol", "mt6")}
      ${m.mode !== "leader" ? `<div class="chips mt6">${[["", "All"], ["Character", "Characters"], ["Event", "Events"], ["Stage", "Stages"]].map(([t, n]) => `<button class="chip ${(m.type || "") === t ? "on" : ""}" data-act="opPickType" data-t="${t}">${n}</button>`).join("")}</div>` : ""}
      <div class="${m.mode === "leader" ? "grid mt8" : "mt8"}">${list.map((c) => m.mode === "leader"
        ? `<div class="tile" data-act="opPickGo" data-c="${c.i}"><div class="rel">${cardImg(c)}</div><div class="nm">${esc(c.name)}${dots(c)}</div></div>`
        : `<div class="drow" data-act="opPickGo" data-c="${c.i}"><span class="nm">${esc(c.name)}${dots(c)} <span class="set">${esc([c.number, c.type, c.cost != null ? "cost " + c.cost : "", c.counter ? "+" + c.counter : ""].filter(Boolean).join(" · "))}</span></span>${inDeck(c) ? `<b>${inDeck(c)}</b>` : ""}</div>`).join("") || `<p class="muted">No cards found.</p>`}</div>
      <div class="actions"><button class="btn sec" data-act="closeModal">Done</button></div>`;
  }

  function modalDeckImport(m) {
    const r = m.result, ld = r?.leader && O.db.cardOf(r.leader);
    const count = r ? Object.values(r.cards).reduce((a, n) => a + n, 0) : 0;
    return `<h2>Import a deck</h2>
      ${x.importTiles(m, "opDeckFile", ".txt,.csv,.json,text/plain,text/csv,application/json", true)}
      ${x.pasteOpen(m, true) ? `<div class="mt8"><textarea id="importText" placeholder="1xOP01-001&#10;4xOP01-016&#10;4xOP01-025">${esc(m.paste || "")}</textarea>
        <p class="small muted mt6">Paste a deck list or choose a file: lines like "4xOP01-016" or "4 Nami", as most One Piece deck builders and simulators copy them, or The Collector's own .txt, .csv and .json downloads. The leader is found by its card.</p>
        <button class="btn sec mt6" data-act="opDeckRead">Read the list</button></div>` : ""}
            ${x.linkBox(m, "onepiece", "importText", "opDeckRead")}
      ${m.error ? `<p class="bad">${esc(m.error)}</p>` : ""}
      ${r ? `<div class="panel mt8"><b>${plural(count, "card")}</b> · leader: ${ld ? esc(ld.name) : `<span class="warn">none found (choose it after importing)</span>`}
          ${r.unmatched.length ? `<div class="small mt6 bad">Not found (skipped): ${r.unmatched.slice(0, 40).map((u) => esc(u.label) + (u.count > 1 ? ` ×${u.count}` : "")).join(", ")}</div>` : ""}</div>
        <input type="text" id="deckName" maxlength="60" value="${esc(m.name || r.name || ld?.name || "Imported deck")}" class="mt8">
        <div class="actions"><button class="btn sec" data-act="closeModal">Cancel</button><button class="btn" data-act="opDeckImportGo">Create deck</button></div>`
      : `<div class="actions"><button class="btn sec" data-act="closeModal">Cancel</button></div>`}`;
  }

  function modalMissing(m) {
    const d = O.user.decks.find((y) => y.id === m.deckId);
    const list = deckNeeds(d, O.db, ownedByCard(O.user, O.db)).filter((y) => y.missing).sort((a, b) => a.c.number.localeCompare(b.c.number));
    return `<h2>Missing cards (${list.reduce((a, y) => a + y.missing, 0)})</h2><p class="muted">Any printing you own of the same card number counts.</p>
      ${list.map((y) => `<div class="drow"><b class="bad">${y.missing}x</b><span class="nm" data-act="opOpenDeckCard" data-k="${esc(y.key)}">${esc(y.c.name)}${dots(y.c)} <span class="set">${esc(y.c.number)}</span></span></div>`).join("")}
      <div class="actions"><button class="btn sec" data-act="opCopyMissing">Copy as list</button><button class="btn" data-act="closeModal">Close</button></div>`;
  }

  /** First visit: pick starting decks, and whether you own their cards. */
  function modalWelcome(m) {
    if (!O.db || !O.user) return x.startersLoading(m, ONEPIECE_STARTERS, "op", "One Piece", O.err, FORMATS);
    const rows = ONEPIECE_STARTERS.map((st) => { const r = importOnePieceDeck(st.list, O.db, parseCsv); return { st, r, n: Object.values(r.cards).reduce((a, n) => a + n, 0) }; });
    return `<h2>Starting decks</h2>
      <p class="muted">Want to begin with a ready-made One Piece deck? You can also add it later from Decks, + New deck, Starting decks.</p>
      ${byFormat(rows, FORMATS, ({ st, r, n }) => `<label class="pick"><input type="checkbox" data-act="opWelcomePick" data-id="${esc(st.id)}" ${m.chosen.has(st.id) ? "checked" : ""}>
        <div class="lead">${r.leader ? slotImg(r.leader) : ""}</div>
        <div class="grow"><b>${esc(st.name)}</b><div class="muted">${plural(n, "card")}</div></div></label>`, (y) => y.st)}
      <label class="switch"><input type="checkbox" data-act="opWelcomeOwned" ${m.owned && m.chosen.size ? "checked" : ""} ${m.chosen.size ? "" : "disabled"}>
        <span><b>I own these cards</b><br><span class="muted">Adds the chosen decks' cards to your collection. Leave off to see what's missing.</span></span></label>
      <div class="actions"><button class="btn sec" data-act="closeModal">Not now</button><button class="btn" data-act="opWelcomeGo" ${m.chosen.size ? "" : "disabled"}>${m.chosen.size ? `Add ${plural(m.chosen.size, "deck")}` : "Pick decks above"}</button></div>`;
  }

  // ---------------------------------------------------------- shop

  /** Cards missing to build all the chosen decks at the same time (any printing you own counts). */
  function shopNeeds(decks) {
    const own = ownedByCard(O.user, O.db), by = new Map();
    for (const d of decks) for (const y of deckNeeds(d, O.db, new Map())) { const e = by.get(y.c.i) || { c: y.c, key: y.key, n: 0 }; e.n += y.n; by.set(y.c.i, e); }
    return [...by.values()].map((e) => { const o = Math.min(e.n, own.get(e.c.i) || 0); return { ...e, owned: o, missing: e.n - o }; })
      .filter((e) => e.missing).sort((a, b) => a.c.number.localeCompare(b.c.number));
  }

  function tabShop() {
    if (!O.shop) O.shop = new Set(O.user.decks.map((d) => d.id));
    const decks = O.user.decks.filter((d) => O.shop.has(d.id)), needs = shopNeeds(decks);
    return `<h2>Shopping list</h2><p class="muted">Cards missing to build all selected decks at the same time. Any printing you own counts.</p>
      ${O.user.decks.length ? `<div class="chips">${O.user.decks.map((d) => `<button class="chip ${O.shop.has(d.id) ? "on" : ""}" data-act="opShopDeck" data-id="${d.id}">${esc(d.name)}</button>`).join("")}</div>` : `<p class="muted">No decks yet. Make one in the Decks tab.</p>`}
      ${shopPanel("onepiece", { count: plural(needs.reduce((a, y) => a + y.missing, 0), "card"), total: bothTotals(needs.map((y) => ({ n: y.missing, price: O.db.price(y.key) })), money), prices: "Prices of the printing each deck uses (Cardmarket € and TCGplayer $).", copy: "opCopyWants", copyTcg: "opCopyTcg", none: !needs.length })}
      ${needs.map((y) => `<div class="drow"><b class="bad">${y.missing}x</b><span class="nm" data-act="opOpenDeckCard" data-k="${esc(y.key)}">${esc(y.c.name)}${dots(y.c)} <span class="set">${esc(y.c.number)}</span><br><span class="set">own ${y.owned} of ${y.n}</span></span>${priceCell(O.db.price(y.key), money)}</div>`).join("") || (decks.length ? `<p class="ok">You own everything these decks need.</p>` : "")}
      ${blingPanel(bling.toGet(decks).map(({ key, n }) => ({ n, name: O.db.cardOf(key).name, line: `${bling.short(key)} · ${bling.where(key)}`, price: O.db.price(key), attrs: `data-act="opOpenDeckCard" data-k="${esc(key)}"` })), { esc, money, plural })}`;
  }

  // ---------------------------------------------------------- backup page

  function viewBackup() {
    const v = S.view;
    return `<div class="row mt6"><button class="icon" data-act="back" aria-label="Back">${BACK}</button><h2 class="m0">One Piece backup &amp; restore</h2></div>
      <div class="panel"><h3 class="mt0">Export backup</h3>
        <p class="muted">Saves your One Piece binders and decks to one file (each game has its own backup). Add a password to encrypt it (AES-256). Without the password the file can't be opened, so keep it safe.</p>
        <input type="password" id="pw1" placeholder="Password (optional)" autocomplete="new-password" data-input="pw">
        <input type="password" id="pw2" placeholder="Password again" autocomplete="new-password" data-input="pw" class="mt6">
        <p class="muted" id="pwmsg"></p>
        <button class="btn" data-act="opExport" id="expbtn">Export backup</button></div>
      <div class="panel"><h3 class="mt0">Import backup</h3>
        <p class="muted">Replaces your One Piece binders and decks with the backup. Your current data is kept as an earlier version first.</p>
        <label class="btn sec u-if">Choose backup file<input type="file" accept=".json,application/json,text/plain" hidden data-change="opBackupFile"></label>
        ${v.opened ? `<p>Encrypted backup from ${esc(store.fmtTime(v.opened.created))}. Enter its password.</p>
          <input type="password" id="bkpw" placeholder="Backup password" autocomplete="current-password">
          <div class="row mt8"><button class="btn" data-act="opOpenEncrypted">Open</button><button class="txt" data-act="cancelOpen">Cancel</button></div>` : ""}</div>
      <div class="panel"><h3 class="mt0">Earlier versions</h3>
        <p class="muted">Kept automatically once a day and before deleting or importing. The last 10 are kept.</p>
        <div id="snaps"><p class="muted">Loading…</p></div></div>
      <p class="small">Your data stays in this browser on this device. Add The Collector to your Home Screen so the browser keeps it, and export a backup now and then.</p>`;
  }
  async function fillSnapshots() {
    const el = $("#snaps"); if (!el) return;
    const list = await store.listSnapshots(GAME);
    O.snaps = list;
    el.innerHTML = list.length ? list.map((s, i) => `<div class="drow"><span class="grow">${esc(store.fmtTime(s.time))}<br><span class="set">${esc(s.reason)}</span></span><button class="txt" data-act="opRestoreSnap" data-i="${i}">Restore</button></div>`).join("") : `<p class="muted">None yet.</p>`;
  }
  function previewBackup(text) {
    try { const u = decodeOnePiece(text); S.modal = { kind: "opBackupPreview", user: u, s: checkOnePiece(u, O.db) }; renderModal(); }
    catch (e) { toast(e.message); }
  }

  // ---------------------------------------------------------- main

  function main() {
    if (O.err) return `<div class="loading"><p>${esc(O.err)}</p><button class="btn" data-act="retryLoad">Try again</button></div>`;
    if (!O.db || !O.user) { load(); return `<p class="loading">Loading One Piece cards…</p>`; }
    if (S.view) return ({ binder: viewBinder, backup: viewBackup, deck: viewDeck }[S.view.type] || tabCards)();
    return ({ cards: tabCards, binders: tabBinders, decks: tabDecks, shop: tabShop }[S.tab] || tabCards)();
  }

  const modals = {
    opDetail: modalDetail,
    opWelcome: modalWelcome,
    opPick: modalPick,
    opDeckImport: modalDeckImport,
    opMissing: modalMissing,
    opImport: (m) => x.importModal(m, "One Piece", "opImportFile", "opImportPaste", "opImportTarget", "opImportGo", O.user.binders,
      "CSV with a header (quantity and a name or card number column, and optionally set and version), JSON (a list of name or number, quantity), The Collector's own .txt, .csv and .json downloads, or a text list like \"4 OP01-016\", \"4x OP01-016\" or \"1 Monkey.D.Luffy (003) (Parallel)\"."),
    opBackupPreview: (m) => `<h2>Replace your One Piece data?</h2><p>The backup has ${m.s.binders} binders with ${plural(m.s.cards, "card")}, and ${m.s.decks} decks.</p>
      <p class="muted">Now you have ${O.user.binders.length} binders and ${O.user.decks.length} decks. They'll be kept as an earlier version you can restore.</p>
      ${m.s.unknown ? `<p class="warn">${plural(m.s.unknown, "card")} aren't in the card data yet; they'll show once the data has them.</p>` : ""}
      <div class="actions"><button class="btn sec" data-act="closeModal">Cancel</button><button class="btn" data-act="opBackupReplace">Replace</button></div>`,
  };

  /** One printing as a download row (card number, version, Cardmarket EUR); tcgName is TCGplayer's own name for its list. */
  function opRow(id, qty, section) {
    const p = O.db.printing(id); if (!p?.card) return null;
    const [e] = O.db.price(id);
    return { qty, name: p.card.name, cm: onePieceLine(p.card), tcgName: p.tname || (p.version ? `${p.card.name} (${p.version})` : ""), set: setName(p), number: p.card.number, finish: p.version || "Regular", price: e, section };
  }
  /** One Piece cards as a CSV (Quantity, Card number, Name, Version, Rarity, Set, prices). */
  function opCsv(binders) {
    const n = new Map();
    for (const b of binders) for (const sl of b.slots) if (O.db.cardOf(sl.id)) n.set(sl.id, (n.get(sl.id) || 0) + sl.qty);
    const two = (v) => (v != null ? Number(v.toFixed(2)) : "");
    const rows = [...n].map(([id, q]) => { const p = O.db.printing(id), [e, u] = O.db.price(id); return [q, p.card.number, p.card.name, p.version || "Regular", p.rarity, setName(p), two(e), two(u), id]; })
      .sort((a, b) => String(a[1]).localeCompare(String(b[1])) || String(a[3]).localeCompare(String(b[3])));
    return toCsv(["Quantity", "Card number", "Name", "Version", "Rarity", "Set", "Price EUR", "Price USD", "TCGplayer ID"], rows);
  }
  const binder = () => O.user.binders.find((b) => b.id === S.view?.id);
  const editBinder = (id, fn) => commit({ ...O.user, binders: O.user.binders.map((b) => (b.id === id ? (() => { const n = fn(b); return { ...n, slots: sortSlots(n.slots, n.sort, O.db) }; })() : b)) });

  const actions = {
    opCol: (el) => { toggle(O.cards.cols, el.dataset.k); O.cards.limit = 60; render(); },
    opAttr: (el) => { toggle(O.cards.attrs, el.dataset.k); O.cards.limit = 60; render(); },
    opBinderCol: (el) => { toggle(S.view.cols || (S.view.cols = []), el.dataset.k); render(); },
    opMore: () => { O.cards.limit += 120; render(); },
    opOpen: (el) => { S.modal = { kind: "opDetail", c: Number(el.dataset.c), binderId: S.view?.type === "binder" ? S.view.id : target()?.id }; renderModal(); },
    opOpenSlot: (el) => {
      const c = O.db.cardOf(el.dataset.id); if (!c) return;
      S.modal = { kind: "opDetail", c: c.i, key: el.dataset.id, binderId: S.view?.type === "binder" ? S.view.id : target()?.id }; renderModal();
    },
    opPrint: (el) => { S.modal.key = el.dataset.k; renderModal(); },
    opAll: () => { S.modal.lim = (S.modal.lim || 12) + 60; renderModal(); },
    opPrintOwned: () => { S.modal.pown = !S.modal.pown; renderModal(); },
    opOwn: async (el) => {
      ensureBinder();
      const m = S.modal;
      const bid = O.user.binders.some((b) => b.id === m.binderId) ? m.binderId : target().id;
      m.binderId = bid;
      const id = el.dataset.id, d = Number(el.dataset.d);
      if (d < 0 && !O.user.binders.find((b) => b.id === bid).slots.some((s) => s.id === id)) { toast("None of this printing in that binder"); return; }
      m.key = id;
      await commit(addToBinder(O.user, bid, id, d, O.db));
      renderModal();
    },
    opNewBinderMenu: (el) => openMenu(S.menu?.anchor || el, [["New binder", "opNewBinder"], ["New wish list", "wishNew"], ["Import collection (CSV, JSON, TXT)", "opImport"], ["Export whole collection ›", "opCollectionDlMenu"]]),
    opCollectionDlMenu: () => openMenu(S.menu.anchor, [["‹ Back", "opNewBinderMenu"], ...downloadItems("opDl", 'data-w="all"', [["Spreadsheet with card numbers (.csv)", "opCollectionCsv"]])]),
    opBinderDlMenu: () => openMenu(S.menu.anchor, [["‹ Back", "opBinderMenu"], ...downloadItems("opDl", 'data-w="binder"', [["Spreadsheet with card numbers (.csv)", "opBinderCsv"]])]),
    opDl: (el) => {
      closeMenu();
      const f = el.dataset.f, w = el.dataset.w, date = new Date().toLocaleDateString("en-CA");
      if (w === "deck") {
        const d = deck();
        return download(...listFile(f, d.name, { game: "One Piece Card Game", type: "deck", name: d.name, format: FORMATS[formatOf(d)]?.name },
          deckRows([["Leader", d.leader ? { [d.leader]: 1 } : {}], ["Deck", d.cards]], opRow)));
      }
      const bs = w === "all" ? O.user.binders : [binder()];
      download(...listFile(f, w === "all" ? `onepiece-collection-${date}` : bs[0].name, { game: "One Piece Card Game", type: w === "all" ? "collection" : "binder", name: w === "all" ? "Whole collection" : bs[0].name }, binderRows(bs, opRow, w === "all")));
    },
    opCollectionCsv: () => { closeMenu(); download(fileName(`onepiece-collection-${new Date().toLocaleDateString("en-CA")}`, "csv"), opCsv(O.user.binders), "text/csv"); },
    opBinderCsv: () => { closeMenu(); const b = binder(); download(fileName(b.name, "csv"), opCsv([b]), "text/csv"); },
    opImport: () => { closeMenu(); S.modal = { kind: "opImport" }; renderModal(); },
    opImportPaste: () => { const t = $("#importText").value; S.modal.paste = t; readImport(t); },
    opImportTarget: (el) => { S.modal.target = el.dataset.id; },
    opImportGo: async () => {
      const m = S.modal, r = m.result, tgt = m.target ?? "new";
      let user = O.user, bid;
      if (tgt === "new" || !user.binders.some((b) => String(b.id) === String(tgt))) {
        const b = { id: newId(), name: x.importName(m, user.binders).used, trade: false, sort: "COLOUR", slots: [] };
        user = { ...user, binders: [...user.binders, b] }; bid = b.id;
      } else bid = Number(tgt);
      for (const [id, n] of Object.entries(r.add)) user = addToBinder(user, bid, id, n, O.db);
      closeModal();
      await commit(user, "import collection");
      x.scanned(m);
      toast(`Imported ${plural(Object.values(r.add).reduce((a, n) => a + n, 0), "card")} into ${user.binders.find((b) => b.id === bid)?.name || "your binder"}`);
    },
    opNewBinder: () => { closeMenu(); S.modal = { kind: "prompt", title: "New binder", value: "", trade: false, yes: "Create", then: "opCreateBinder" }; renderModal(); $("#promptIn")?.focus(); },
    opOpenBinder: (el) => { S.view = { type: "binder", id: Number(el.dataset.id), page: 0 }; S.prefs.otarget = Number(el.dataset.id); render(); },
    opBinderMenu: (el) => { const b = binder(); openMenu(S.menu?.anchor || el, [[b.trade ? "Unmark trade binder" : "Mark as trade binder", "opBinderTrade"], ["Copy card list", "opBinderCopy"], ["Download ›", "opBinderDlMenu"], ["Save for offline", "opBinderOffline"], ["Cover colour", "opBinderCover"], ["Rename", "opBinderRename"], ["Delete binder", "opBinderDelete"]]); },
    opBinderTrade: () => { closeMenu(); editBinder(S.view.id, (b) => ({ ...b, trade: !b.trade })); },
    opBinderCopy: async () => {
      closeMenu();
      const lines = [...binder().slots].sort((p, q) => p.pos - q.pos).map((s) => {
        const p = O.db.printing(s.id), e = O.db.price(s.id)[0];
        return p ? `${s.qty} ${p.card.number ? p.card.number + " " : ""}${p.card.name} [${label(p)}]${e != null ? ` ~€${e.toFixed(2)}` : ""}` : null;
      }).filter(Boolean);
      await copy(lines.join("\n"), "Card list copied");
    },
    opBinderOffline: () => { closeMenu(); const b = binder(); offline.open(opSpec(`onepiece:binder:${b.id}`, b.name, b.slots.map((s) => s.id))); },
    opBinderCover: () => { closeMenu(); const b = binder(); S.modal = { kind: "info", title: "Cover colour", html: coverPicker("opSetCover", coverOf(b)) }; renderModal(); },
    opSetCover: (el) => { const c = el.dataset.c; editBinder(S.view.id, (y) => { const n = { ...y }; if (c) n.colour = c; else delete n.colour; return n; }); S.modal = null; renderModal(); },
    opBinderRename: () => { closeMenu(); S.modal = { kind: "prompt", title: "Rename binder", value: binder().name, then: "opRenameBinder" }; renderModal(); },
    opBinderDelete: (el) => { closeMenu(); const id = Number(el?.dataset?.id) || S.view?.id, b = O.user.binders.find((y) => y.id === id); if (!b) return; S.modal = { id, kind: "confirm", title: `Delete ${b.name}?`, text: `The ${plural(b.slots.reduce((a, s) => a + s.qty, 0), "card")} in it will no longer count as owned. You can undo it from Backup & restore, Earlier versions.`, yes: "Delete", danger: true, then: "opDeleteBinder" }; renderModal(); },


    opDeckDlMenu: () => openMenu(S.menu.anchor, [["‹ Back", "opDeckMenu"], ...downloadItems("opDl", 'data-w="deck"', [["Deck builder list, 4xOP01-016 (.txt)", "opDeckDownload"]])]),
    opDeckFilters: () => { O.dq.filters = !O.dq.filters; render(); },
    opDeckStatus: (el) => { O.dq.status = O.dq.status === el.dataset.k ? null : el.dataset.k; render(); },
    opDeckTag: (el) => { const t = O.dq.tags, k = el.dataset.k; t.has(k) ? t.delete(k) : t.add(k); render(); },
    opNewDeckMenu: (el) => openMenu(S.menu?.anchor || el, [["New Standard deck", "opNewDeck", 'data-f="standard"'], ["New Extra Regulation deck", "opNewDeck", 'data-f="extra"'], ["Starting decks ›", "opStarterMenu"], ["Import a deck list", "opDeckImportOpen"]]),
    opStarterMenu: () => openMenu(S.menu.anchor, [["‹ Back", "opNewDeckMenu"], ...ONEPIECE_STARTERS.map((st) => [st.name, "opStarter", `data-id="${st.id}"`])]),
    opWelcomePick: (el) => { const c = S.modal.chosen, id = el.dataset.id; c.has(id) ? c.delete(id) : c.add(id); renderModal(); },
    opWelcomeOwned: () => { S.modal.owned = !S.modal.owned; renderModal(); },
    opWelcomeGo: async () => {
      const m = S.modal; if (!m.chosen.size) return;
      closeModal();
      const b = ensureBinder();
      let user = { ...O.user, decks: [...O.user.decks] }, added = 0;
      for (const st of ONEPIECE_STARTERS.filter((y) => m.chosen.has(y.id))) {
        const r = importOnePieceDeck(st.list, O.db, parseCsv);
        const d = { id: newId(), name: st.name.slice(0, 60), format: st.format, leader: r.leader, cards: r.cards };
        user.decks.push(d);
        if (m.owned) for (const [k, n] of [[d.leader, 1], ...Object.entries(d.cards)]) if (k) { user = addToBinder(user, b.id, k, n, O.db); added += n; }
      }
      await commit(user, "add starting decks");
      toast(`Added ${plural(m.chosen.size, "deck")}${added ? ` and ${plural(added, "card")} to ${b.name}` : ""}.`);
    },
    opStarter: (el) => {
      closeMenu();
      const st = ONEPIECE_STARTERS.find((y) => y.id === el.dataset.id); if (!st) return;
      if (O.user.decks.some((d) => d.name === st.name.slice(0, 60))) { S.modal = { kind: "confirm", title: `Add ${st.name} again?`, text: "You already have this deck. Adding it again makes a second copy.", yes: "Add again", then: "opStarterGo", sid: st.id }; renderModal(); return; }
      confirms.opStarterGo({ sid: st.id });
    },
    opNewDeck: (el) => { closeMenu(); S.modal = { kind: "opPick", mode: "leader", q: "", create: true, format: FORMATS[el?.dataset?.f] ? el.dataset.f : "standard" }; renderModal(); },
    opDeckFormat: (el) => formatMenu(el, "opDeckMenu", Object.entries(FORMATS).map(([k, f]) => [(formatOf(deck()) === k ? "✓ " : "") + f.name, "opSetFormat", `data-f="${k}"`])),
    opSetFormat: (el) => { closeMenu(); if (FORMATS[el.dataset.f]) editDeck(S.view.id, (y) => ({ ...y, format: el.dataset.f })); },
    opDeckImportOpen: () => { closeMenu(); S.modal = { kind: "opDeckImport" }; renderModal(); $("#importText")?.focus(); },
    opDeckRead: () => { S.modal.paste = $("#importText").value; readDeck(S.modal.paste); },
    opDeckImportGo: async () => {
      const r = S.modal.result, name = ($("#deckName")?.value || "").trim() || "Imported deck";
      const d = { id: newId(), name: name.slice(0, 60), format: r.format || "standard", leader: r.leader, cards: r.cards };
      closeModal();
      await commit({ ...O.user, decks: [d, ...O.user.decks] }, "import deck");
      S.view = { type: "deck", id: d.id }; render();
    },
    opOpenDeck: (el) => { S.view = { type: "deck", id: Number(el.dataset.id) }; render(); },
    opOpenDeckCard: (el) => { const k = el.dataset.k, c = O.db.cardOf(k); if (!c) return; S.modal = { kind: "opDetail", c: c.i, key: k, deckKey: k, binderId: target()?.id }; renderModal(); },
    opShopDeck: (el) => { const id = Number(el.dataset.id); O.shop.has(id) ? O.shop.delete(id) : O.shop.add(id); render(); },
    opCopyTcg: () => copy(tcgTxt("One Piece Card Game", shopNeeds(O.user.decks.filter((d) => O.shop.has(d.id))).map((y) => opRow(y.key, y.missing, ""))).trim(), "TCGplayer list copied. Paste it under Items."),
    opCopyWants: () => copy(shopNeeds(O.user.decks.filter((d) => O.shop.has(d.id))).map((y) => `${y.missing} ${onePieceLine(y.c)}`).join("\n"), "Wants list copied. The steps are under the buttons."),
    opPickLeader: () => { S.modal = { kind: "opPick", mode: "leader", q: "", deckId: S.view.id }; renderModal(); },
    opDeckAdd: () => { S.modal = { kind: "opPick", mode: "card", q: "", deckId: S.view.id }; renderModal(); $("#opPickQ")?.focus(); },
    opPickCol: (el) => { toggle(S.modal.cols || (S.modal.cols = []), el.dataset.k); renderModal(); },
    opPickType: (el) => { S.modal.type = el.dataset.t || ""; renderModal(); },
    opPickGo: async (el) => {
      const m = S.modal, c = O.db.cards[Number(el.dataset.c)], k = c.def;
      if (m.create) {
        const d = { id: newId(), name: c.name.slice(0, 60), format: m.format || "standard", leader: k, cards: {} };
        closeModal(); await commit({ ...O.user, decks: [d, ...O.user.decks] });
        S.view = { type: "deck", id: d.id }; render(); return;
      }
      const id = m.deckId;
      if (m.mode === "leader") { closeModal(); await editDeck(id, (d) => ({ ...d, leader: k })); return; }
      const d = O.user.decks.find((y) => y.id === id);
      const have = Object.entries(d.cards).filter(([kk]) => O.db.cardOf(kk)?.i === c.i);
      const n = have.reduce((a, [, x]) => a + x, 0);
      if (n >= COPIES) { toast(`${c.name} (${c.number}): at most ${COPIES} copies`); return; }
      const into = have[0]?.[0] || k;
      await editDeck(id, (y) => ({ ...y, cards: { ...y.cards, [into]: (y.cards[into] || 0) + 1 } }));
      toast(`Added ${c.name} · deck ${deckCounts(O.user.decks.find((y) => y.id === id), O.db).total}/${DECK_SIZE}`);
      renderModal(); $("#opPickQ")?.focus();
    },
    opDeckCount: (el) => {
      const k = el.dataset.k, dd = Number(el.dataset.d), d = deck(), c = O.db.cardOf(k);
      const total = Object.entries(d.cards).filter(([kk]) => O.db.cardOf(kk)?.i === c.i).reduce((a, [, n]) => a + n, 0);
      if (dd > 0 && total >= COPIES) { toast(`At most ${COPIES} copies of ${c.number}`); return; }
      editDeck(S.view.id, (y) => { const cards = { ...y.cards }; const n = (cards[k] || 0) + dd; if (n <= 0) delete cards[k]; else cards[k] = Math.min(99, n); return { ...y, cards }; });
    },
    opDeckUsePrint: (el) => {
      const from = S.modal.deckKey, to = el.dataset.k;
      S.modal.deckKey = to; S.modal.key = to;
      editDeck(S.view.id, (y) => {
        if (y.leader === from) return { ...y, leader: to };
        const cards = { ...y.cards }; const n = cards[from] || 1; delete cards[from]; cards[to] = (cards[to] || 0) + n; return { ...y, cards };
      });
      toast("The deck now uses this printing"); renderModal();
    },
    opDeckRemove: () => { const k = S.modal.deckKey; closeModal(); editDeck(S.view.id, (y) => { const cards = { ...y.cards }; delete cards[k]; return { ...y, cards }; }); },
    opDeckVisual: (el) => { S.prefs.oVisual = el.dataset.v === "1"; store.setPref("oVisual", S.prefs.oVisual); render(); },
    opShowMissing: () => { S.modal = { kind: "opMissing", deckId: S.view.id }; renderModal(); },
    opCopyMissing: () => {
      const d = O.user.decks.find((y) => y.id === S.modal.deckId);
      copy(deckNeeds(d, O.db, ownedByCard(O.user, O.db)).filter((y) => y.missing).map((y) => `${y.missing} ${onePieceLine(y.c)}`).join("\n"), "Missing cards copied. In Cardmarket: name a new wants list, open it, then tap Add Deck List and paste.");
    },
    opDeckMenu: (el) => openMenu(S.menu?.anchor || el, [["Change format", "opDeckFormat", 'data-from="menu"'], ["Copy deck list (4xOP01-016)", "opDeckCopy"], ["Download ›", "opDeckDlMenu"], ["Bling up", "blingOpen"], ["Add cards to collection", "addMissing"], ["Save for offline", "opDeckOffline"], ["Rename", "opDeckRename"], ["Delete deck", "opDeckDelete"]]),
    opDeckCopy: () => { closeMenu(); copy(deckText(deck(), O.db), "Deck list copied"); },
    opDeckDownload: () => { closeMenu(); const d = deck(); download(fileName(d.name, "txt"), deckText(d, O.db) + "\n", "text/plain"); },
    opDeckOffline: () => { closeMenu(); const d = deck(); offline.open(opSpec(`onepiece:deck:${d.id}`, d.name, [d.leader, ...Object.keys(d.cards)].filter(Boolean))); },
    opDeckRename: () => { closeMenu(); S.modal = { kind: "prompt", title: "Rename deck", value: deck().name, then: "opRenameDeck" }; renderModal(); },
    opDeleteDeckNow: (el) => { const d = O.user.decks.find((y) => y.id === Number(el.dataset.id)); if (!d) return; confirms.opDeleteDeck({ id: d.id }); toast(`Deleted ${d.name}. You can undo it from Backup & restore, Earlier versions.`); },
    opDeckDelete: (el) => { closeMenu(); const id = el?.dataset?.id ? Number(el.dataset.id) : S.view?.id; const d = O.user.decks.find((y) => y.id === id); if (!d) return; S.modal = { id, kind: "confirm", title: `Delete ${d.name}?`, text: "You can undo it from Backup & restore, Earlier versions.", yes: "Delete", danger: true, then: "opDeleteDeck" }; renderModal(); },

    opMenu: (el) => openMenu(el, [["Account & sync", "openSync"], ["Backup & restore", "opOpenBackup"], x.liteItem(), ["About and data", "opAbout"]]),
    opOpenBackup: () => { closeMenu(); S.view = { type: "backup" }; render(); fillSnapshots(); },
    opAbout: () => {
      closeMenu();
      const np = Object.keys(O.db.prices).length, nu = Object.keys(O.db.usd).length;
      S.modal = { kind: "info", title: "About The Collector (One Piece)", html: `<p>${esc(FAN_NOTICE)}</p>
        <p class="muted">${plural(O.db.cards.length.toLocaleString(), "card")}, ${O.db.keyCard.size.toLocaleString()} printings in ${O.db.sets.length} sets (English cards), from TCGplayer's daily data as tcgcsv.com shares it, updated with each site update. Pictures load from TCGplayer's picture server.</p>
        <p class="muted">${nu ? `TCGplayer $: market price per printing (${nu.toLocaleString()} printings).` : "TCGplayer prices: not available yet."} ${np ? `Cardmarket €: trend price of each card's regular printing (${np.toLocaleString()} cards)${O.db.priceDate ? ", from " + esc(O.db.priceDate.slice(0, 10)) : ""}. Parallels and other versions show the TCGplayer price.` : "Cardmarket prices: not available yet."}</p>
        <p class="muted">Your One Piece binders are stored only in this browser on this device, separately from your other games. With Account &amp; sync on, they sync to your other devices like your other games.</p>` };
      renderModal();
    },
    opExport: async () => {
      const p1 = $("#pw1").value, p2 = $("#pw2").value;
      if (p1 && (p1.length < 8 || p1 !== p2)) return;
      $("#expbtn").disabled = true; $("#expbtn").textContent = "Working…";
      try {
        const text = await store.writeBackupText(encodeOnePiece(O.user), p1 || null, BACKUP);
        $("#pw1").value = ""; $("#pw2").value = "";
        download(`the-collector-onepiece-backup-${new Date().toLocaleDateString("en-CA")}.json`, text);
      } catch (e) { toast("Couldn't export: " + e.message); }
      $("#expbtn").disabled = false; $("#expbtn").textContent = "Export backup";
    },
    opOpenEncrypted: async () => {
      const pw = $("#bkpw").value; if (!pw) return;
      try { previewBackup(await store.readBackupText(S.view.opened, pw)); S.view.opened = null; } catch (e) { toast(e.message); }
    },
    opBackupReplace: async () => { const u = resortAll(S.modal.user); closeModal(); S.view = null; await commit(keepWants(u, O.user), "before import backup"); toast("Backup imported"); },
    opRestoreSnap: (el) => { const s = O.snaps[Number(el.dataset.i)]; S.modal = { kind: "confirm", title: "Restore this version?", text: `Your One Piece binders go back to ${store.fmtTime(s.time)}. Your current data is kept as an earlier version first.`, yes: "Restore", then: "opRestoreGo", snap: s }; renderModal(); },
  };

  const prompts = {
    opCreateBinder: (name) => { const b = { id: newId(), name, trade: $("#promptTrade")?.checked || false, sort: "COLOUR", slots: [] }; commit({ ...O.user, binders: [...O.user.binders, b] }); },
    opRenameBinder: (name) => editBinder(S.view.id, (b) => ({ ...b, name })),
    opRenameDeck: (name) => editDeck(S.view.id, (d) => ({ ...d, name })),
  };
  const confirms = {
    opStarterGo: async (m) => {
      const st = ONEPIECE_STARTERS.find((y) => y.id === m.sid); if (!st) return;
      const r = importOnePieceDeck(st.list, O.db, parseCsv);
      const d = { id: newId(), name: st.name.slice(0, 60), format: st.format, leader: r.leader, cards: r.cards };
      await commit({ ...O.user, decks: [d, ...O.user.decks] }, "add starting deck");
      S.view = { type: "deck", id: d.id }; render();
      toast(`Added ${st.name}. ${st.source}.`);
    },
    opDeleteDeck: async (m) => { const id = m.id; if (S.view?.id === id) S.view = null; await commit({ ...O.user, decks: O.user.decks.filter((d) => d.id !== id) }, "delete deck"); },
    opDeleteBinder: async (m) => { const id = m.id; if (S.view?.id === id) S.view = null; await commit({ ...O.user, binders: O.user.binders.filter((b) => b.id !== id) }, "delete binder"); },
    opRestoreGo: async (m) => { try { await commit(keepWants(resortAll(decodeOnePiece(m.snap.data)), O.user), "before restore"); toast("Restored"); fillSnapshots(); } catch { toast("That version couldn't be read"); } },
  };
  const inputs = {
    opDecksQ: (v) => { O.dq.q = v; x.rerenderKeepFocus(); },
    opPickQ: (v) => { S.modal.q = v; renderModal(); },
    opPrintQ: (v) => { S.modal.pq = v; renderModal(); },
    opCardsQ: (v) => { O.cards.q = v; O.cards.limit = 60; x.rerenderKeepFocus(); },
    opBinderQ: (v) => { S.view.q = v; x.rerenderKeepFocus(); },
  };
  function readDeck(text) {
    try { S.modal.result = importOnePieceDeck(text, O.db, parseCsv); S.modal.error = null; }
    catch (e) { S.modal.result = null; S.modal.error = e.message; }
    renderModal();
  }
  function readImport(text, file) {
    x.nameImport(S.modal, text, file);
    try { S.modal.result = importOnePieceCollection(text, O.db, parseCsv); S.modal.error = null; }
    catch (e) { S.modal.result = null; S.modal.error = e.message; }
    renderModal();
  }
  const changes = {
    opDeckFile: async (_v, el) => {
      const f = el.files[0]; el.value = "";
      if (!f) return;
      if (f.size > 2e6) { S.modal.error = "That file is too big for a deck list"; renderModal(); return; }
      S.modal.paste = await f.text(); readDeck(S.modal.paste);
    },
    opImportFile: async (_v, el) => {
      const f = el.files[0]; el.value = "";
      if (!f) return;
      if (f.size > 5e6) { S.modal.error = "That file is too big for a collection export"; renderModal(); return; }
      S.modal.paste = null; readImport(await f.text(), f.name);
    },
    opDetailBinder: (v) => { S.modal.binderId = Number(v); S.prefs.otarget = Number(v); renderModal(); },
    opBinderSort: (v) => editBinder(S.view.id, (b) => ({ ...b, sort: v })),
    opBackupFile: async (_v, el) => {
      const f = el.files[0]; el.value = "";
      if (!f) return;
      if (f.size > store.MAX_BACKUP) { toast("That file is too big to be a backup from The Collector"); return; }
      try {
        const o = store.openBackup(await f.text(), BACKUP);
        if (o.encrypted) { S.view.opened = o; render(); $("#bkpw")?.focus(); } else previewBackup(await store.readBackupText(o, null));
      } catch (e) { toast(e.message); }
    },
  };

  /** For dragging cards between pockets (app.js runs the gesture). */
  function dragCtx() {
    const b = O.user.binders.find((y) => y.id === S.view?.id);
    if (!b) return null;
    return { slots: b.slots, cells: layoutSlots(b.slots, b.sort, O.db),
      apply: (from, to) => commit({ ...O.user, binders: O.user.binders.map((y) => (y.id === b.id ? { ...y, sort: "MANUAL", slots: moveSlot(y.slots, from, to) } : y)) }) };
  }
  const listDragCtx = (kind) => ({ rows: O.user[kind], save: (rows) => commit({ ...O.user, [kind]: rows }, null, false) }); // the list already shows the new order

  /** What the scanner needs from this game (see pictureGame in scan-game.js). */
  const SCAN = pictureGame({
    db: () => O.db, file: "onepiece/hashes.json", list: "scanList-onepiece", review: "opImport", name: (id) => O.db.cardOf(id)?.name || "",
    foils: false, version: (id) => O.db.printing(id)?.version || "", rank: (id) => { const p = O.db.printing(id); return p ? O.db.score(p) : 0; },
    show: (id) => { const p = O.db.printing(id); return p && { pic: img({ ...p, foil: false, version: "" }, p.card.name), name: esc(p.card.name) + dots(p.card), line: [setName(p), p.card.number, p.version, p.foil ? "Foil" : ""].filter(Boolean).join(" · ") }; },
  });
  const scan = () => O.db && O.user && SCAN;

  /** What the Collection page needs from this game: every printing, pictures, prices and the action that opens a card. */
  let printsMemo = null;
  const collection = () => O.db && O.user && {
    db: O.db, user: O.user, open: "opOpenSlot", img: slotImg, need: () => true, keyOf: (id) => id,
    sets: O.db.sets, setOf: (id) => O.db.printing(id)?.set || "", name: (id) => O.db.cardOf(id)?.name || id, price: (id) => O.db.price(id),
    prints: () => (printsMemo?.db === O.db ? printsMemo.list : (printsMemo = { db: O.db, list: O.db.cards.flatMap((c) => c.prints.map((p) => ({ id: p.key, set: p.set, card: c.i, main: p.key === c.def }))) }).list),
  };
  /** Clears the Cards-tab search and filters and the deck list search, when another game is picked. */
  /** The card page's graded panel: the binder chosen there and which of its slots are this card (see gradedPanel in app.js). */
  function grading() {
    const m = S.modal; if (m?.kind !== "opDetail" || !O.db) return null;
    const c = O.db.cards[m.c]; if (!c) return null;
    const b = O.user.binders.find((y) => y.id === m.binderId) || target(); if (!b) return null;
    return { binder: b, belongs: (id) => O.db.cardOf(id) === c, label: (id) => { const p = O.db.printing(id); return p ? label(p) : id; }, edit: editBinder };
  }
  /** This game's side of the wish lists (js/wish.js). */
  const wish = {
    id: "onepiece", user: () => O.user, save: commit, pic: slotImg, price: (id) => O.db.price(id), row: (id, n) => opRow(id, n, ""), open: "opOpenSlot", tcg: "One Piece Card Game", sort: "COLOUR",
    about: (id) => { const p = O.db.printing(id); return { name: p?.card.name || id, line: p ? label(p) : "" }; },
    add: (user, bid, id, n) => addToBinder(user, bid, id, n, O.db), binder: () => target(),
  };
  const resetFilters = () => { O.cards = newCards(); O.dq = null; };
  const clearCards = () => { O.cards = newCards(); };
  return { wish, scan, resetFilters, clearCards, cards: () => O.cards, grading, adding, bling, missing, addMissing, priceChanged, deckFilter: () => O.dq, binderList, collection, reload, refreshDb, retry, dragCtx, listDragCtx, main, modals, actions, prompts, confirms, inputs, changes, load, tabs: ["cards", "binders", "decks", "shop"], menu: actions.opMenu, key: () => (S.view ? `${S.view.type}:${S.view.id ?? ""}` : S.tab) };
}
