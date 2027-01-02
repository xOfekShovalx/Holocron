// The Collector: the Cyberpunk TCG side (cards, binders, decks, shopping list, backups).
// app.js passes in its shared helpers; everything Cyberpunk-specific lives here and in cyberpunk-logic.js.
import { keepWants } from "./wants.js";
import { listByPrice, versionTile } from "./price-sort.js";
import { binderControls, cardsControls, menusFit, menusFor, menusOn, findCards } from "./controls.js";
import { gradeTag } from "./graded.js";
import { ICON } from "./icons.js";
import { blingPanel, bothTotals, cardLinks, priceCell, shopPanel } from "./shop.js";
import { blingSide } from "./bling.js";
import { pictureGame } from "./scan-game.js";
import { deckHead, tiles } from "./style-a.js";
import { coverClass, coverOf, coverPicker } from "./covers.js";
import { rowTools, listTip } from "./binder-list.js";
import {
  CyberpunkDb, COLOURS, COLOUR_ORDER, ramChip, RARITY_NAMES, SORT_MODES, group, colourHit, noneText, sortSlots, layoutSlots, ownedMap, ownedByCard, addToBinder,
  cardMatches, encodeCyberpunk, decodeCyberpunk, checkCyberpunk, importCyberpunkCollection,
  LEGENDS, DECK_MIN, DECK_MAX, COPIES, SIDE, FORMAT_NAME, sameLegend, legendsOf, ramLimits, fitsRam, copiesIn, deckCounts, sizeOk, deckIssues, deckNeeds, deckText, importCyberpunkDeck,
  FITS, filterMenus,
} from "./cyberpunk-logic.js";
import { CYBERPUNK_STARTERS } from "./cyberpunk-starters.js";
import { moveSlot, parseCsv, toCsv, fileName, binderRows, deckRows, listFile, downloadItems } from "./logic.js";

const KEY = "cyberpunk-user", GAME = "cyberpunk", BACKUP = "collector-cyberpunk-backup";
export const FAN_NOTICE = "Unofficial fan-made tracker, not affiliated with or endorsed by CD PROJEKT RED or WeirdCo. Cyberpunk, the Cyberpunk TCG, its card names and images are property of CD PROJEKT S.A. and WeirdCo. Card data and pictures: TCGplayer (via tcgcsv.com). Prices: Cardmarket and TCGplayer.";
const BACK = `<svg class="ic" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 12H5"/><path d="M11.5 18.5L5 12l6.5-6.5"/></svg>`;

export function install(x) {
  const { S, priceSwitch, priceBadge, recordValue, valueChart, offline, $, esc, money, plural, newId, toast, render, renderModal, closeModal, openMenu, formatMenu, closeMenu, copy, download, store, fetchJson } = x;
  // a fresh Cards-tab search and filters; switching games starts the next game from these
  const newCards = () => ({ q: "", cols: [], type: "", rarity: "", set: "", owned: false, sort: "", limit: 60 });
  const C = (S.cy = { db: null, user: null, err: null, loading: false, cards: newCards() });

  /** One row of colour marks; several can be picked, and a card of any of them shows. */
  const colourFilter = (on, act, cls = "my6") => `<div class="manas ${cls}" role="group" aria-label="Colours">${COLOUR_ORDER.map((k) => `<button class="mcol cy${k} ${on.includes(k) ? "on" : ""}" data-act="${act}" data-k="${k}" title="${COLOURS[k]}" aria-label="${COLOURS[k]}" aria-pressed="${on.includes(k)}">${ramChip(k)}</button>`).join("")}</div>`;
  const toggle = (a, k) => { const i = a.indexOf(k); i < 0 ? a.push(k) : a.splice(i, 1); };

  // ---------------------------------------------------------- data

  async function load() {
    if (C.db || C.loading) return;
    C.loading = true;
    try {
      const [cards, prices] = await Promise.all([fetchJson("cyberpunk/cards.json"), fetchJson("cyberpunk/prices.json").catch(() => null)]);
      C.db = new CyberpunkDb(cards, prices); C.db.priceSrc = S.prefs.priceSrc;
    } catch (e) { C.err = "Couldn't load the Cyberpunk card data. Check your connection and try again. (" + e.message + ")"; C.loading = false; render(); if (S.modal?.kind === "cpWelcome") renderModal(); return; }
    C.user = await loadUser().catch((e) => { C.notice = store.trouble(e); return fresh(); });
    C.user = resortAll(C.user);
    C.loading = false;
    if (C.notice) S.modal = { kind: "info", title: "The Collector", html: `<p>${esc(C.notice)}</p>` };
    // the first visit to this game (nothing saved yet, not syncing from another device): offer the starting decks once
    else if (!C.user.decks.length && !C.user.binders.some((b) => b.slots.length) && !x.signedIn?.() && !(await store.getPref(GAME + "-starters-offered").catch(() => true))) {
      await store.setPref(GAME + "-starters-offered", true);
      if (S.modal?.kind !== "cpWelcome") S.modal = { kind: "cpWelcome", chosen: new Set(), owned: false };
    }
    if (S.modal?.kind === "cpWelcome") renderModal(); // an early starting-decks dialog fills in now
    if (S.game === GAME) render();
  }
  const fresh = () => ({ binders: [{ id: newId(), name: "My collection", trade: false, sort: "COLOUR", slots: [] }], decks: [] });
  async function loadUser() {
    const text = await store.openText(KEY);
    if (text == null) { const u = fresh(); await store.saveText(KEY, encodeCyberpunk(u)); return u; }
    try {
      const u = decodeCyberpunk(text);
      const snaps = await store.listSnapshots(GAME).catch(() => []);
      if (!snaps.length || snaps[0].time < Date.now() - 864e5) store.snapshotText(text, "daily", GAME);
      return u;
    } catch {
      await store.keepBroken(text, KEY);
      for (const snap of await store.listSnapshots(GAME)) {
        try { const u = decodeCyberpunk(snap.data); await store.saveText(KEY, snap.data); C.notice = `Your Cyberpunk data couldn't be read, so The Collector restored the version from ${store.fmtTime(snap.time)}. The damaged copy was kept.`; return u; } catch { /* next */ }
      }
      C.notice = "Your Cyberpunk data couldn't be read and no earlier version was found. The damaged copy was kept; you can import a backup.";
      return fresh();
    }
  }
  async function commit(user, reason, draw = true) {
    if (reason) await store.snapshotText(encodeCyberpunk(C.user), reason, GAME);
    C.user = user;
    if (draw) render();
    try { await store.saveText(KEY, encodeCyberpunk(user)); x.syncChanged?.(GAME); } catch (e) { toast(store.notSaved(e)); }
  }
  /** Data that arrived from another device (sync). */
  /** Newer card data arrived in the background (the saved copy opened first): swap it in. */
  async function refreshDb() {
    if (!C.db) return !C.loading;
    const [cards, prices] = await Promise.all([fetchJson("cyberpunk/cards.json"), fetchJson("cyberpunk/prices.json").catch(() => null)]);
    C.db = new CyberpunkDb(cards, prices); C.db.priceSrc = S.prefs.priceSrc;
    return true;
  }
  /** Try again after the cards didn't load: main() starts the download again. */
  function retry() { C.err = null; render(); }
  function reload(text) { if (C.db) { C.user = resortAll(decodeCyberpunk(text)); render(); } else C.user = null; }
  /** The price source changed: binders in price order follow it (the new order is saved with the next change). */
  function priceChanged() { if (C.db) { C.db.priceSrc = S.prefs.priceSrc; if (C.user) C.user = resortAll(C.user); } }
  const resortAll = (u) => ({ ...u, binders: u.binders.map((b) => ({ ...b, slots: sortSlots(b.slots, b.sort, C.db) })) });
  const target = () => C.user.binders.find((b) => b.id === S.prefs.cytarget) || C.user.binders.find((b) => !b.trade) || C.user.binders[0] || null;
  function ensureBinder() {
    if (!C.user.binders.length) C.user = { ...C.user, binders: fresh().binders }; // the decks and wish lists stay
    return target();
  }

  // ---------------------------------------------------------- pieces

  /** A card picture from TCGplayer's picture server; the card page asks for the large one and plays the foil shine
   * once. Foil printings get the same rainbow finish as the other games' foils; the picture itself is never changed. */
  function img(p, name, { cls = "", big = false } = {}) {
    const src = C.db.img(p, big);
    const f = p?.foil ? `mfx ${big ? "play" : ""}` : "";
    const tag = p?.version ? shortVer(p.version) : p?.foil ? "Foil" : "";
    return `<div class="mimg ${f} ${cls}">${src ? `<img loading="lazy" decoding="async" ${x.picSrc(src, big)} alt="${esc(name)}">` : ""}<span class="alt">${esc(name)}</span>${tag ? `<span class="ftag">${esc(tag)}</span>` : ""}</div>`;
  }
  const shortVer = (v) => (v.length > 14 ? v.slice(0, 13) + "…" : v);
  const slotImg = (id) => { const p = C.db.printing(id); return img(p, p?.card.name || id); };
  const cardImg = (c) => img(C.db.printing(c.def), c.name);
  // the price source chosen in the menu: Cardmarket euros, or TCGplayer dollars; one copy shows the other source when its own has none
  const usd = () => S.prefs.priceSrc === "tcg";
  const pv = (k) => C.db.price(k)[usd() ? 1 : 0];
  const fmt = (v) => money(v, usd() ? "USD" : "EUR");
  const one = (k) => { const [e, u] = C.db.price(k); return usd() ? (u != null ? money(u, "USD") : e != null ? money(e, "EUR") : money(null, "USD")) : (e != null ? money(e, "EUR") : u != null ? money(u, "USD") : money(null, "EUR")); };
  const badge = (id) => (S.prefs.prices ? priceBadge(one(id)) : "");
  /** Value in one currency (0 euros, 1 dollars), for the value history, which keeps both. */
  const valueIn = (slots, i) => slots.reduce((a, s) => a + (C.db.price(s.id)[i] || 0) * s.qty, 0);
  const value = (slots) => slots.reduce((a, s) => a + (pv(s.id) || 0) * s.qty, 0);
  /** The card's colour as a small RAM chip, like the one on the card. */
  const dots = (c) => (c?.colours ? ` <span class="ohw" title="${COLOURS[c.colours]}">${ramChip(c.colours)}</span>` : "");
  const setName = (p) => C.db.set.get(p.set)?.name || p.set;
  const label = (p) => [setName(p), p.number, p.version || "Regular", p.foil ? "Foil" : "", p.rarity].filter(Boolean).join(" · ");
  const stats = (c) => [c.cost != null ? `cost ${c.cost}` : "", c.power != null ? `power ${c.power}` : "", c.ram != null ? `RAM ${c.ram}` : "", c.sell ? "can be sold (€$)" : ""].filter(Boolean).join(" · ");
  /** What "Save for offline" keeps for these cards: the card data and their pictures. */
  function cpSpec(key, name, ids) {
    const pics = new Set();
    // the picture size binders and grids show
    for (const id of ids) { const u = C.db.img(C.db.printing(id)); if (u) pics.add(u); }
    return { key, name, pics: [...pics], data: ["cyberpunk/cards.json", "cyberpunk/prices.json"] };
  }

  // ---------------------------------------------------------- cards tab

  const menus = () => filterMenus(C.db);
  /** With a set or rarity picked: the card's first printing that fits, to show in place of its usual picture. */
  const pickedPrint = (c, f) => (!f.set && !f.rarity ? "" : C.db.printingKeys(c).find((k) => menusFit({ card: {}, print: FITS.print }, f, c, [C.db.printing(k)])) || "");

  function tabCards() {
    const f = C.cards, own = ownedByCard(C.user, C.db);
    let list = C.db.cards.filter((c) => cardMatches(c, f, own, C.db));
    // while filtering: Legends first (like Star Wars leaders and bases), then cheapest first; a search keeps its name ranking first
    const byCost = !!(f.cols.length || f.type || f.rarity || f.set || f.owned), costKey = (c) => [c.legend ? 0 : 1, c.legend ? 0 : c.cost ?? 99];
    const q = f.q.trim().toLowerCase();
    if (q || byCost) {
      const rank = (c) => !q ? 0 : (c.lname === q || c.number.toLowerCase() === q ? 0 : c.lname.startsWith(q) ? 1 : c.lname.includes(q) ? 2 : 3);
      list = list.map((c, i) => [rank(c), ...(byCost ? costKey(c) : [0, 0]), i, c]).sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2] || a[3] - b[3]).map((y) => y[4]);
    }
    // a price order from the Sort menu goes over all of the above, and lists every version of these cards
    const hit = new Set(list), have = ownedMap(C.user);
    const byPrice = listByPrice(list, f, S.prefs.priceSrc, { db: C.db, all: () => C.db.cards.flatMap((c) => c.prints.map((pr) => ({ c, k: pr.key, pr, p: C.db.price(pr.key) }))),
      keep: ({ c, k, pr }) => hit.has(c) && (!f.owned || have[k]) && menusFit({ card: {}, print: FITS.print }, f, c, [pr]) });
    const verTile = ({ c, k, pr }) => versionTile({ act: "cpOpenSlot", id: k, pic: slotImg(k), badge: badge(k), name: c.name, marks: dots(c), own: have[k], line: [pr.version || "Regular", pr.foil ? "Foil" : "", pr.number, setName(pr)] });
    list = byPrice.list;
    const shown = list.slice(0, f.limit);
    return `${x.startPanel(C.user, "cpWelcome")}${cardsControls({ f, src: S.prefs.priceSrc, price: priceSwitch(), menus: menus(), circles: colourFilter(f.cols, "cpCol", "mt6"),
        hint: "Search name, number, type or text", qAct: "cpCardsQ",
        count: `${plural(list.length, byPrice.on ? "version" : "card")}` })}
      <div class="grid">${(byPrice.on ? shown.map(verTile) : shown.map((c, i) => {
        const n = own.get(c.i), k = pickedPrint(c, f);
        const first = byCost && !byPrice.on && i > 0 && !c.legend && shown[i - 1].legend; // the rest starts a fresh row after the Legends
        return `<div class="tile ${first ? "gstart" : ""}" ${k ? `data-act="cpOpenSlot" data-id="${esc(k)}"` : `data-act="cpOpen" data-c="${c.i}"`}><div class="rel">${k ? slotImg(k) : cardImg(c)}${badge(k || c.def)}</div><div class="nm">${esc(c.name)}${dots(c)}${n ? ` · <span class="ok">own ${n}</span>` : ""}</div></div>`;
      })).join("") || `<p class="muted">${noneText(f.cols, "No cards match.")}</p>`}</div>
      ${list.length > f.limit ? `<button class="btn sec more" data-act="cpMore">Show more (${list.length - f.limit} left)</button>` : ""}
      <p class="fan-notice">${esc(FAN_NOTICE)}</p>`;
  }

  /** What the binder's "+ Add cards" dialog lists for a search (app.js). */
  /** What a deck still needs, for the "Add missing cards" dialog the games share. */
  /** "Bling up" and the Shop's "Bling to get" (js/bling.js). */
  const bling = blingSide({
    game: "cyberpunk", db: () => C.db, own: () => ownedMap(C.user), pic: (k) => slotImg(k),
    versions: (c) => c.prints.map((p) => ({ ...p, price: C.db.price(p.key)[0] ?? C.db.price(p.key)[1] })), about: (k) => C.db.printing(k),
    short: (k) => { const p = C.db.printing(k); return [p.version || (p.foil ? "" : "Regular"), p.foil ? "Foil" : ""].filter(Boolean).join(" · "); }, where: (k) => { const p = C.db.printing(k); return `${setName(p)} ${p.number}`.trim(); },
    save: (d) => commit({ ...C.user, decks: C.user.decks.map((y) => (y.id === d.id ? d : y)) }, "bling up"), deck: () => deck(),
  });
  /** A deck's cards for "+ Add to collection": what you don't own yet, or every card in the versions the deck uses. */
  const missing = (id, all) => {
    const d = C.user.decks.find((y) => y.id === id), list = all ? bling.all(d) : deckNeeds(d, C.db, ownedByCard(C.user, C.db)).filter((y) => y.missing).map((y) => ({ key: y.key, n: y.missing }));
    return { user: C.user, target, name: d.name, need: list.map(({ key, n }) => { const c = C.db.cardOf(key); return { key, n, name: c?.name || key, line: c?.number || "" }; }) };
  };
  async function addMissing(id, bid, all) {
    const w = missing(id, all), made = bid === "new" && { id: newId(), name: w.name, trade: false, sort: "COLOUR", slots: [] }, own = made || ensureBinder();
    let user = made ? { ...C.user, binders: [...C.user.binders, made] } : C.user;
    const b = made || user.binders.find((y) => y.id === bid) || own;
    for (const y of w.need) user = addToBinder(user, b.id, y.key, y.n, C.db);
    await commit(user, "add deck to collection");
    return b;
  }
  const adding = () => ({
    hint: "Search name, number or type",
    rows: (text) => {
      const q = text.trim().toLowerCase(), own = ownedByCard(C.user, C.db);
      return findCards(C.db.cards, q, { num: (c) => c.number.toLowerCase() === q, fits: (c) => c.ltype.includes(q) || c.lnum.includes(q) }).map((c) => {
        return { act: "cpOpen", attrs: `data-c="${c.i}"`, name: esc(c.name) + dots(c), line: [c.number, c.type].filter(Boolean).join(" · "), own: own.get(c.i) || 0 };
      });
    },
  });

  // ---------------------------------------------------------- card detail

  function modalDetail(m) {
    const c = C.db.cards[m.c];
    const keys = C.db.printingKeys(c);
    const pq = (m.pq || "").trim().toLowerCase(), o = ownedMap(C.user);
    const match = (k) => {
      const p = C.db.printing(k);
      if (m.pown && !o[k]) return false;
      return !pq || [label(p), p.rarity, RARITY_NAMES[p.rarity], p.key].some((y) => y && String(y).toLowerCase().includes(pq));
    };
    const filtered = keys.filter(match);
    const lim = m.lim || (pq || m.pown ? 60 : 12);
    const shown = filtered.slice(0, lim);
    const sel = m.key || c.def;
    const p = C.db.printing(sel);
    const bs = C.user.binders, tb = bs.find((b) => b.id === m.binderId) || target();
    return `<div class="mdetail">${img(p, c.name, { big: true })}</div>
      <div class="dname"><h2 class="m0">${esc(c.name)}${dots(c)}</h2>
      <div class="muted">${esc([p?.number, RARITY_NAMES[c.rarity] || c.rarity, c.type, c.tags.join(" / ")].filter(Boolean).join(" · "))}${stats(c) ? " · " + esc(stats(c)) : ""}</div></div>
      ${c.text ? `<p class="otext">${esc(c.text)}</p>` : ""}
      <p class="small">${c.legend ? "A deck has 3 Legends with different names." : "Up to 3 copies in a deck, whichever printing."}</p>
      ${x.wishRow(sel)}
      <h3>Printings (${keys.length})</h3>
      ${keys.length > 6 ? `<input type="search" id="cpPrintQ" placeholder="Search set or version" value="${esc(m.pq || "")}" data-input="cpPrintQ" autocomplete="off">
        <div class="row mt6"><button class="chip ${m.pown ? "on" : ""}" data-act="cpPrintOwned">Owned only</button><span class="muted grow">${shown.length} shown</span></div>` : ""}
      <div class="prints">${shown.map((k) => {
        const q = C.db.printing(k), set = C.db.set.get(q.set);
        return `<div class="prow ${k === sel ? "on" : ""}">
          <div class="pthumb" data-act="cpPrint" data-k="${esc(k)}">${img(q, c.name)}</div>
          <div class="pinfo"><div data-act="cpPrint" data-k="${esc(k)}"><b>${esc(setName(q))}</b>
            <div class="set">${esc([q.number, q.version || "Regular", RARITY_NAMES[q.rarity] || q.rarity, q.foil ? "Foil" : "", set?.date?.slice(0, 4)].filter(Boolean).join(" · "))}</div></div>
            <div class="fin"><span class="small grow">${S.prefs.prices ? one(k) : ""}</span>
              <span class="step"><button data-act="cpOwn" data-id="${esc(k)}" data-d="-1" aria-label="Remove one">${ICON.minus}</button><b>${o[k] || 0}</b><button data-act="cpOwn" data-id="${esc(k)}" data-d="1" aria-label="Add one">${ICON.plus}</button></span></div>
          </div></div>`;
      }).join("") || `<p class="muted">No printings match.</p>`}</div>
      ${filtered.length > shown.length ? `<button class="btn sec" data-act="cpAll">Show more (${filtered.length - shown.length} left)</button>` : ""}
      ${m.deckKey && deck() ? (() => {
        const d = deck(), cur = C.db.printing(m.deckKey), isLegend = d.legends.includes(m.deckKey), inSide = m.side && d.side[m.deckKey];
        return `<div class="panel"><b>In this deck${isLegend ? " (Legend)" : inSide ? " (sideboard)" : ""}:</b> ${esc(label(cur))}
          <div class="row wrap mt6">${sel !== m.deckKey ? `<button class="btn sec" data-act="cpDeckUsePrint" data-k="${esc(sel)}">Use the printing shown</button>` : ""}
          <button class="btn sec" data-act="cpDeckRemove">${inSide ? "Remove from sideboard" : "Remove from deck"}</button></div>
          <p class="small m4">Tap another printing above to pick it, then "Use the printing shown".</p></div>`;
      })() : ""}
      ${x.gradedPanel()}
      <div class="row wrap mt10"><span class="muted">Add and remove in:</span>
        <select data-change="cpDetailBinder" aria-label="Binder">${bs.map((b) => `<option value="${b.id}" ${b.id === tb?.id ? "selected" : ""}>${esc(b.name)}</option>`).join("") || `<option>My collection (new)</option>`}</select></div>
      <div class="actions">${cardLinks("cyberpunk", c.name, sel)}
        <button class="btn" data-act="closeModal">Close</button></div>`;
  }

  // ---------------------------------------------------------- binders

  /** The binder covers of the Binders tab; All my binders shows the same ones (act and attrs say what a tap does there). */
  function binderList(act = "cpOpenBinder", attrs = "", del = "") {
    return C.user.binders.map((b) => {
      const v = value(b.slots);
      recordValue(GAME, b.id, valueIn(b.slots, 0), valueIn(b.slots, 1));
      const pages = Math.max(1, Math.ceil(layoutSlots(b.slots, b.sort, C.db).length / 9));
      const first = [...b.slots].sort((p, q) => p.pos - q.pos).slice(0, 3);
      const t = rowTools(b, del, esc);
      return `<div class="list-item binder-item${coverClass(b)}${t.cls}" data-act="${act}" data-id="${b.id}"${attrs}>${t.del}
        <div class="row w120 bfan">${first.map((s) => `<div class="grow">${slotImg(s.id)}</div>`).join("")}</div>
        <div class="grow"><div class="t">${esc(b.name)}${b.trade ? ` <span class="chip">Trade</span>` : ""}</div>
        <div class="muted">${plural(b.slots.reduce((a, s) => a + s.qty, 0), "card")} · ${plural(pages, "page")}</div><div class="ok stat">~${fmt(v)}</div></div>${t.dots}</div>`;
    }).join("") || `<p class="muted">No binders yet.</p>`;
  }
  function tabBinders() {
    return `${x.startPanel(C.user, "cpWelcome")}<div class="row bhead"><h2 class="grow">Binders</h2><button class="btn sec" data-act="openCollection">Collection</button></div>${C.user.binders.length ? listTip("binder", S) : ""}<div id="binderlist">${binderList("cpOpenBinder", "", "cpBinderDelete")}</div>${x.wishSection()}
    <button class="fab" data-act="cpNewBinderMenu">+ New binder</button>`;
  }


  function viewBinder() {
    const b = C.user.binders.find((y) => y.id === S.view.id);
    if (!b) { S.view = null; return tabBinders(); }
    const v = value(b.slots);
    recordValue(GAME, b.id, valueIn(b.slots, 0), valueIn(b.slots, 1));
    const cells = layoutSlots(b.slots, b.sort, C.db);
    const pages = Math.max(1, Math.ceil(cells.length / 9));
    S.view.pages = pages;
    const page = Math.min(S.view.page || 0, pages - 1);
    const cols = S.view.cols || [];
    let html = `<div class="row mt6"><button class="icon" data-act="back" aria-label="Back">${BACK}</button>
        <div class="grow"><h2 class="m0">${esc(b.name)}</h2><div class="muted">${plural(b.slots.reduce((a, s) => a + s.qty, 0), "card")} · ~${fmt(v)}</div></div>
        <button class="icon" data-act="cpBinderMenu" aria-label="Binder options">${ICON.more}</button></div>
      ${valueChart(GAME, b.id)}
      ${binderControls({ p: "cp", view: S.view, sorts: SORT_MODES, sort: b.sort, price: priceSwitch(), circles: colourFilter(cols, "cpBinderCol"), scan: x.scanIcon,
        menus: () => menusFor(menus(), FITS, b.slots.map((s) => ({ card: C.db.cardOf(s.id), print: C.db.printing(s.id) })).filter((y) => y.card), S.view.f, C.db) })}`;
    const q = (S.view.q || "").trim().toLowerCase();
    if (q || cols.length || menusOn(S.view.f)) {
      const hits = [...b.slots].sort((p, r) => p.pos - r.pos).filter((s) => { const c = C.db.cardOf(s.id); return c && menusFit(FITS, S.view.f, c, [C.db.printing(s.id)], C.db) && colourHit(c, cols) && (!q || c.lname.includes(q) || c.lnum.includes(q) || c.ltype.includes(q)); });
      const pageOf = (s) => Math.floor(cells.indexOf(s) / 9) + 1;
      return html + `<p class="muted">${plural(hits.reduce((a, s) => a + s.qty, 0), "card")} found</p><div class="grid">${hits.map((s) => {
        const c = C.db.cardOf(s.id);
        return `<div class="tile" data-act="cpOpenSlot" data-id="${esc(s.id)}"><div class="rel">${slotImg(s.id)}${s.qty > 1 ? `<span class="mqty">x${s.qty}</span>` : ""}${gradeTag(s)}${badge(s.id)}</div><div class="nm">${esc(c.name)}${dots(c)} · page ${pageOf(s)}</div></div>`;
      }).join("") || `<p class="muted">${noneText(cols, "No cards in this binder match.")}</p>`}</div>`;
    }
    if (!b.slots.length) return html + `<p class="muted">This binder is empty. Tap + Add cards at the top to fill it.</p>`;
    html += `${x.dragTip()}<div class="pager" id="pager">`;
    for (let p = 0; p < pages; p++) {
      const pc = cells.slice(p * 9, p * 9 + 9);
      const first = pc.find(Boolean);
      html += `<div class="page">${b.sort === "COLOUR" && first ? `<div class="group-label">${esc(group(C.db.cardOf(first.id)))}</div>` : ""}<div class="pocket-grid">`;
      for (let i = 0; i < 9; i++) {
        const s = pc[i];
        html += `<div class="pocket" data-cell="${p * 9 + i}">${s ? `<div data-act="cpOpenSlot" data-id="${esc(s.id)}">${slotImg(s.id)}${s.qty > 1 ? `<span class="mqty">x${s.qty}</span>` : ""}${gradeTag(s)}${badge(s.id)}</div>` : ""}</div>`;
      }
      html += `</div></div>`;
    }
    html += `</div><div class="pdots">${Array.from({ length: pages }, (_, i) => `<i class="${i === page ? "on" : ""}"></i>`).join("")}</div>`;
    queueMicrotask(() => x.showPage(page));
    return html;
  }


  // ---------------------------------------------------------- decks (3 Legends, 40 to 50 cards, an optional sideboard of 7)

  const deck = () => C.user.decks.find((d) => d.id === S.view?.id);
  const editDeck = (id, fn) => commit({ ...C.user, decks: C.user.decks.map((d) => (d.id === id ? fn(d) : d)) });
  const fan = (k, n) => (n > 1 ? `<div class="fan mfan">${Array.from({ length: Math.min(3, n) }, (_, i) => `<div class="${i === 0 ? "front" : `c${i + 1}`}">${slotImg(k)}</div>`).reverse().join("")}</div>` : slotImg(k));
  /** A deck's first Legend in the deck list: always the card's regular printing. */
  const plainOf = (id) => { const q = C.db.printing(id); return (q && C.db.printing(q.card.def)) || q; };
  const plainImg = (id) => { const p = plainOf(id); return img(p ? { ...p, version: "", foil: false } : p, p?.card.name || id); };
  const plainBg = (id) => { const src = C.db.img(plainOf(id)); return src ? `<span class="dbg" aria-hidden="true"><img loading="lazy" decoding="async" src="${esc(src)}" alt=""></span>` : ""; };
  const TYPE_GROUPS = [["Unit", "Units"], ["Gear", "Gear"], ["Program", "Programs"]];
  const legendDots = (d) => [...new Set(legendsOf(d, C.db).map((c) => c.colours))].sort((a, b) => COLOUR_ORDER.indexOf(a) - COLOUR_ORDER.indexOf(b)).map((k) => dots({ colours: k })).join("");
  const byCostName = (a, b) => (a.c.cost ?? 99) - (b.c.cost ?? 99) || a.c.name.localeCompare(b.c.name);
  const deckRowsOf = (m) => Object.entries(m || {}).map(([k, n]) => ({ k, n, c: C.db.cardOf(k) })).filter((y) => y.c).sort(byCostName);
  const missingOf = (d, own) => deckNeeds(d, C.db, own).reduce((a, y) => a + y.missing, 0);

  function tabDecks() {
    const tip = C.user.decks.length ? listTip("deck", S) : "";
    const own = ownedByCard(C.user, C.db);
    const f = C.dq ||= { q: "", tags: new Set(), status: null, filters: false };
    const q = f.q.trim().toLowerCase();
    const filtering = !!(q || f.tags.size || f.status);
    const shown = C.user.decks.filter((d) => {
      const ls = legendsOf(d, C.db);
      if (q && ![d.name.toLowerCase(), ...ls.map((c) => c.lname)].some((n) => n.includes(q))) return false;
      if (f.tags.size && [...f.tags].some((k) => !ls.some((c) => c.colours === k))) return false;
      if (f.status) { const m = missingOf(d, own); if (f.status === "complete" ? m : !m) return false; }
      return true;
    });
    const search = C.user.decks.length ? `<div class="row my8"><input type="search" placeholder="Search decks and Legends" value="${esc(f.q)}" data-input="cpDecksQ" autocomplete="off"><button class="txt" data-act="cpDeckFilters">${f.tags.size || f.status ? "Filters •" : "Filters"}</button></div>
    ${f.filters ? `<div class="chips">${[["complete", "Complete"], ["missing", "Missing cards"]].map(([k, v]) => `<button class="chip ${f.status === k ? "on" : ""}" data-act="cpDeckStatus" data-k="${k}">${v}</button>`).join("")}${COLOUR_ORDER.map((k) => `<button class="chip ${f.tags.has(k) ? "on" : ""}" data-act="cpDeckTag" data-k="${k}">${ramChip(k)} ${COLOURS[k]}</button>`).join("")}</div>` : ""}
    ${filtering ? `<p class="muted">${shown.length} of ${C.user.decks.length} ${C.user.decks.length === 1 ? "deck" : "decks"}. Clear the filters to move decks.</p>` : ""}` : "";
    return `<h2>Decks</h2>${tip}${search}<div id="decklist">${shown.map((d) => {
      const ls = legendsOf(d, C.db), first = d.legends.find((k) => C.db.cardOf(k)), issues = deckIssues(d, C.db).length, miss = missingOf(d, own), { total, side } = deckCounts(d, C.db);
      return `<div class="list-item deck-item swipe-row" data-act="cpOpenDeck" data-id="${d.id}"><button class="swipe-del" data-act="cpDeleteDeckNow" data-id="${d.id}" aria-label="Delete ${esc(d.name)}">Delete</button>
        ${first ? plainBg(first) : ""}<div class="lead">${first ? plainImg(first) : `<div class="mimg"><span class="alt">No Legends</span></div>`}</div>
        <div class="grow"><div class="t">${esc(d.name)}</div><div class="muted">${esc(ls.map((c) => c.base).join(" · ") || "No Legends yet")}${legendDots(d)}</div>
        <div class="stat">${total} ${total === 1 ? "card" : "cards"}${side ? ` + ${side} side` : ""}${miss ? ` · <span class="bad">Missing ${miss}</span>` : ` · <span class="ok">All owned</span>`}${issues ? ` · <span class="warn">${plural(issues, "issue")}</span>` : ""}</div></div>${filtering ? "" : `<div class="handle" data-drag="${d.id}" aria-label="Move deck">${ICON.grip}</div>`}</div>`;
    }).join("") || (filtering ? `<p class="muted">No decks match these filters.</p>` : `<p class="muted">No decks yet. Make one by choosing 3 Legends, or import a deck list ("3 Floor It" lines).</p>`)}</div>
    <button class="fab" data-act="cpNewDeckMenu">+ New deck</button>`;
  }

  function viewDeck() {
    const d = deck();
    if (!d) { S.view = null; return tabDecks(); }
    const own = ownedByCard(C.user, C.db), needs = deckNeeds(d, C.db, own), missOf = new Map(needs.map((y) => [y.c.i, y.missing]));
    const miss = needs.reduce((a, y) => a + y.missing, 0), issues = deckIssues(d, C.db), cnt = deckCounts(d, C.db), limits = ramLimits(d, C.db);
    const rows = deckRowsOf(d.cards), side = deckRowsOf(d.side), vis = S.prefs.cyVisual;
    const groups = [...TYPE_GROUPS.map(([t, g]) => [g, rows.filter((y) => y.c.type === t)]), ["Other", rows.filter((y) => !TYPE_GROUPS.some(([t]) => t === y.c.type))]].filter(([, r]) => r.length);
    const val = value([...d.legends.map((k) => ({ id: k, qty: 1 })), ...[...rows, ...side].map((y) => ({ id: y.k, qty: y.n }))]);
    const kindLine = TYPE_GROUPS.map(([t, g]) => [g, cnt[t]]).filter(([, n]) => n).map(([g, n]) => `${g} ${n}`).join(" · ");
    const curve = Array(11).fill(0); // cost curve (0 to 10+)
    for (const { c, n } of rows) if (c.cost != null && Number.isFinite(parseFloat(c.cost))) curve[Math.min(10, Math.max(0, Math.floor(parseFloat(c.cost))))] += n;
    const cmax = Math.max(1, ...curve);
    const cards = (r, s) => (vis
      ? `<div class="spoiler">${r.map(({ k, n, c }) => { const m = missOf.get(c.i) || 0; return `<div data-act="cpOpenDeckCard" data-k="${esc(k)}"${s}><div class="rel">${fan(k, n)}${n > 1 ? `<span class="mqty">x${n}</span>` : ""}${badge(k)}</div>${m ? `<div class="bad stat">missing ${m}</div>` : ""}</div>`; }).join("")}</div>`
      : r.map(({ k, n, c }) => { const m = missOf.get(c.i) || 0; return `<div class="drow"><span class="nm" data-act="cpOpenDeckCard" data-k="${esc(k)}"${s}>${esc(c.name)}${dots(c)}<br><span class="set">${[c.cost != null ? `cost ${c.cost}` : "", c.ram != null ? `RAM ${c.ram}` : ""].filter(Boolean).join(" · ")}</span>${m ? ` <span class="bad stat">missing ${m}</span>` : ""}</span>
          ${S.prefs.prices ? `<span class="rprice">${one(k)}</span>` : ""}
          <button class="icon" data-act="cpDeckCount" data-k="${esc(k)}" data-d="-1"${s} aria-label="One less">${ICON.minus}</button><b>${n}</b><button class="icon" data-act="cpDeckCount" data-k="${esc(k)}" data-d="1"${s} aria-label="One more">${ICON.plus}</button></div>`; }).join(""));
    const slots = Array.from({ length: Math.max(LEGENDS, d.legends.length) }, (_, i) => d.legends[i]);
    return `<div class="row mt6"><button class="icon" data-act="back" aria-label="Back">${BACK}</button>
        <span class="grow"></span><button class="icon" data-act="cpDeckMenu" aria-label="Deck options">${ICON.more}</button></div>
      ${deckHead(d.name)}
      <div class="cylegs mt8">${slots.map((k) => (k ? `<div class="rel" data-act="cpOpenDeckCard" data-k="${esc(k)}">${slotImg(k)}${badge(k)}</div>` : `<button class="cyslot" data-act="cpPickLegends">+ Legend</button>`)).join("")}</div>
      <div class="row wrap mt6"><span class="muted">${esc(FORMAT_NAME)}</span><span class="grow">${COLOUR_ORDER.filter((k) => limits[k]).map((k) => `<span class="cyram">${ramChip(k)} RAM ${limits[k]}</span>`).join("")}</span><button class="txt" data-act="cpPickLegends">${d.legends.length ? "Change Legends" : "Choose Legends"}</button></div>
      <div class="row wrap mt8"><b class="${sizeOk(cnt.total) ? "ok" : "warn"}">Deck ${plural(cnt.total, "card")}</b><span class="muted">of ${DECK_MIN} to ${DECK_MAX}</span><span class="grow"></span><span class="muted">Sideboard ${cnt.side} of ${SIDE}</span></div>
      ${tiles([miss ? { label: "Missing ›", value: String(miss), cls: "bad", act: "cpShowMissing" } : { label: "Owned", value: String(needs.reduce((a, y) => a + y.n, 0) - miss), cls: "ok" }, { label: "Value", value: "~" + fmt(val), wide: true }])}
      <div class="row wrap mt6"><span class="grow"></span><button class="btn sec" data-act="addMissing">+ Add to collection</button></div>
      ${issues.length ? `<div class="issues">${issues.slice(0, 25).map((i) => "⚠ " + esc(i)).join("<br>")}${issues.length > 25 ? `<br>…and ${issues.length - 25} more` : ""}</div>` : `<p class="ok">✓ Follows the ${esc(FORMAT_NAME)} rules.</p>`}
      ${rows.length ? `<p class="stat">${esc(kindLine)} · Can be sold (€$) ${cnt.sell}</p>
      <div class="muted">Cost curve</div>
      <div class="curve">${curve.map((n, i) => `<div>${n || ""}<div class="bar" data-h="${Math.round((n / cmax) * 80)}"></div>${i === 10 ? "10+" : i}</div>`).join("")}</div>` : ""}
      <div class="row wrap mseg"><div class="seg"><button class="${vis ? "" : "on"}" data-act="cpDeckVisual" data-v="0">List</button><button class="${vis ? "on" : ""}" data-act="cpDeckVisual" data-v="1">Visual</button></div>
        ${ICON.bling}${priceSwitch()}<span class="grow"></span><button class="txt" data-act="cpDeckAdd">+ Add cards</button></div>
      ${groups.map(([g, r]) => `<h3>${esc(g)} (${r.reduce((a, y) => a + y.n, 0)})</h3>${cards(r, "")}`).join("") || `<p class="muted">No cards yet. Use + Add cards, or import a deck list from the Decks tab.</p>`}
      <div class="row mt10"><h3 class="grow">Sideboard (${cnt.side})</h3><button class="txt" data-act="cpDeckAdd" data-side="1">+ Add</button></div>
      ${side.length ? cards(side, ` data-side="1"`) : `<p class="muted">Optional: exactly ${SIDE} cards for best-of-3 matches.</p>`}`;
  }

  /** Search for a deck: Legends, or cards within the Legends' RAM. */
  function modalPick(m) {
    const q = (m.q || "").trim().toLowerCase(), cols = m.cols || [], legend = m.mode === "legend";
    const d = C.user.decks.find((y) => y.id === m.deckId), ls = d ? legendsOf(d, C.db) : [], limits = d ? ramLimits(d, C.db) : {}, full = ls.length === LEGENDS;
    const ok = legend ? (c) => c.legend : (c) => !c.legend && (!full || fitsRam(c, limits)) && (!m.type || c.type === m.type);
    const rank = (c) => (c.lname === q ? 0 : c.lname.startsWith(q) ? 1 : c.lname.includes(q) ? 2 : 3);
    const list = C.db.cards.filter((c) => ok(c) && colourHit(c, cols) && (!q || c.lname.includes(q) || c.lnum.includes(q) || c.ltype.includes(q) || c.ltext.includes(q)))
      .map((c) => [rank(c), c.cost ?? 99, c]).sort((a, b) => a[0] - b[0] || (legend ? 0 : a[1] - b[1]) || a[2].name.localeCompare(b[2].name)).slice(0, legend ? 200 : 80).map((y) => y[2]);
    const has = (c) => d?.legends.some((k) => C.db.cardOf(k) === c);
    const title = legend ? "Choose 3 Legends" : m.side ? "Add to sideboard" : "Add cards";
    const ram = COLOUR_ORDER.filter((k) => limits[k]).map((k) => `${COLOURS[k]} ${limits[k]}`).join(", ");
    const hint = legend ? `${ls.length} of ${LEGENDS} chosen. They need different names, and their RAM decides which cards can go in.`
      : `Tap a card to add one. Up to ${COPIES} of each card, deck and sideboard together${full ? `, within your Legends' RAM (${ram})` : ""}.`;
    return `<h2>${esc(title)}</h2><p class="muted">${esc(hint)}</p>
      <input type="search" id="cpPickQ" placeholder="Search name, number, type or text" value="${esc(m.q || "")}" data-input="cpPickQ" autocomplete="off">
      ${colourFilter(cols, "cpPickCol", "mt6")}
      ${legend ? "" : `<div class="chips mt6">${[["", "All"], ...TYPE_GROUPS].map(([t, n]) => `<button class="chip ${(m.type || "") === t ? "on" : ""}" data-act="cpPickType" data-t="${t}">${n}</button>`).join("")}</div>`}
      <div class="${legend ? "grid mt8" : "mt8"}">${list.map((c) => legend
        ? `<div class="tile ${has(c) ? "cypicked" : ""}" data-act="cpPickGo" data-c="${c.i}" aria-pressed="${!!has(c)}"><div class="rel">${cardImg(c)}${has(c) ? `<span class="cytick" aria-hidden="true">✓</span>` : ""}</div><div class="nm">${esc(c.name)}${dots(c)}${c.ram != null ? ` · RAM ${c.ram}` : ""}</div></div>`
        : `<div class="drow" data-act="cpPickGo" data-c="${c.i}"><span class="nm">${esc(c.name)}${dots(c)}<br><span class="set">${esc([c.type, c.cost != null ? "cost " + c.cost : "", c.ram != null ? "RAM " + c.ram : "", c.sell ? "€$" : ""].filter(Boolean).join(" · "))}</span></span>${d && copiesIn(d, c, C.db) ? `<b>${copiesIn(d, c, C.db)}</b>` : ""}</div>`).join("") || `<p class="muted">${noneText(cols, "No cards found.")}</p>`}</div>
      <div class="actions"><button class="btn sec" data-act="closeModal">Done</button></div>`;
  }

  function modalDeckImport(m) {
    const r = m.result, ls = (r?.legends || []).map((k) => C.db.cardOf(k)), n = (o) => Object.values(o).reduce((a, y) => a + y, 0);
    return `<h2>Import a deck</h2>
      ${x.importTiles(m, "cpDeckFile", ".txt,.csv,.json,text/plain,text/csv,application/json", true)}
      ${x.pasteOpen(m, true) ? `<div class="mt8"><textarea id="importText" placeholder="Legends&#10;1 V - Corporate Exile&#10;Main deck&#10;3 Floor It">${esc(m.paste || "")}</textarea>
        <p class="small muted mt6">Paste a deck list or choose a file: lines like "3 Floor It" or "1 V: Corporate Exile", or The Collector's own .txt, .csv and .json downloads. Legends are found by their card; put sideboard cards under a "Sideboard" line.</p>
        <button class="btn sec mt6" data-act="cpDeckRead">Read the list</button></div>` : ""}
            ${x.linkBox(m, "cyberpunk", "importText", "cpDeckRead")}
      ${m.error ? `<p class="bad">${esc(m.error)}</p>` : ""}
      ${r ? `<div class="panel mt8"><b>${plural(n(r.cards), "card")}</b>${n(r.side) ? ` · sideboard ${n(r.side)}` : ""} · Legends: ${ls.length ? esc(ls.map((c) => c.name).join(", ")) : `<span class="warn">none found (choose them after importing)</span>`}
          ${r.unmatched.length ? `<div class="small mt6 bad">Not found (skipped): ${r.unmatched.slice(0, 40).map((u) => esc(u.label) + (u.count > 1 ? ` ×${u.count}` : "")).join(", ")}</div>` : ""}</div>
        <input type="text" id="deckName" maxlength="60" value="${esc(m.name || r.name || ls[0]?.base || "Imported deck")}" class="mt8">
        <div class="actions"><button class="btn sec" data-act="closeModal">Cancel</button><button class="btn" data-act="cpDeckImportGo">Create deck</button></div>`
      : `<div class="actions"><button class="btn sec" data-act="closeModal">Cancel</button></div>`}`;
  }

  function modalMissing(m) {
    const d = C.user.decks.find((y) => y.id === m.deckId);
    const list = deckNeeds(d, C.db, ownedByCard(C.user, C.db)).filter((y) => y.missing).sort((a, b) => byCostName(a, b));
    return `<h2>Missing cards (${list.reduce((a, y) => a + y.missing, 0)})</h2><p class="muted">Any printing you own of the same card counts.</p>
      ${list.map((y) => `<div class="drow"><b class="bad">${y.missing}x</b><span class="nm" data-act="cpOpenDeckCard" data-k="${esc(y.key)}">${esc(y.c.name)}${dots(y.c)} <span class="set">${esc(y.c.type)}</span></span></div>`).join("")}
      <div class="actions"><button class="btn sec" data-act="cpCopyMissing">Copy as list</button><button class="btn" data-act="closeModal">Close</button></div>`;
  }

  /** A starter deck read with its own set's printings. */
  const starterDeck = (st) => importCyberpunkDeck(st.list.split("\n").map((l) => (/^\d/.test(l) ? `${l} [${st.set}]` : l)).join("\n"), C.db, parseCsv);
  /** First visit: pick starting decks, and whether you own their cards. */
  function modalWelcome(m) {
    if (!C.db || !C.user) return x.startersLoading(m, CYBERPUNK_STARTERS, "cp", "Cyberpunk", C.err);
    const rows = CYBERPUNK_STARTERS.map((st) => { const r = starterDeck(st); return { st, r, n: Object.values(r.cards).reduce((a, n) => a + n, 0) }; });
    return `<h2>Starting decks</h2>
      <p class="muted">Want to begin with a ready-made Cyberpunk deck? You can also add it later from Decks, + New deck, Starting decks.</p>
      ${rows.map(({ st, r, n }) => `<label class="pick"><input type="checkbox" data-act="cpWelcomePick" data-id="${esc(st.id)}" ${m.chosen.has(st.id) ? "checked" : ""}>
        <div class="lead">${r.legends[0] ? slotImg(r.legends[0]) : ""}</div>
        <div class="grow"><b>${esc(st.name)}</b><div class="muted">3 Legends and ${plural(n, "card")}</div></div></label>`).join("")}
      <label class="switch"><input type="checkbox" data-act="cpWelcomeOwned" ${m.owned && m.chosen.size ? "checked" : ""} ${m.chosen.size ? "" : "disabled"}>
        <span><b>I own these cards</b><br><span class="muted">Adds the chosen decks' cards to your collection. Leave off to see what's missing.</span></span></label>
      <div class="actions"><button class="btn sec" data-act="closeModal">Not now</button><button class="btn" data-act="cpWelcomeGo" ${m.chosen.size ? "" : "disabled"}>${m.chosen.size ? `Add ${plural(m.chosen.size, "deck")}` : "Pick decks above"}</button></div>`;
  }

  // ---------------------------------------------------------- shop

  /** Cards missing to build all the chosen decks at the same time (any printing you own counts). */
  function shopNeeds(decks) {
    const own = ownedByCard(C.user, C.db), by = new Map();
    for (const d of decks) for (const y of deckNeeds(d, C.db, new Map())) { const e = by.get(y.c.i) || { c: y.c, key: y.key, n: 0 }; e.n += y.n; by.set(y.c.i, e); }
    return [...by.values()].map((e) => { const o = Math.min(e.n, own.get(e.c.i) || 0); return { ...e, owned: o, missing: e.n - o }; })
      .filter((e) => e.missing).sort((a, b) => byCostName(a, b));
  }

  function tabShop() {
    if (!C.shop) C.shop = new Set(C.user.decks.map((d) => d.id));
    const decks = C.user.decks.filter((d) => C.shop.has(d.id)), needs = shopNeeds(decks);
    return `<h2>Shopping list</h2><p class="muted">Cards missing to build all selected decks at the same time. Any printing you own counts.</p>
      ${C.user.decks.length ? `<div class="chips">${C.user.decks.map((d) => `<button class="chip ${C.shop.has(d.id) ? "on" : ""}" data-act="cpShopDeck" data-id="${d.id}">${esc(d.name)}</button>`).join("")}</div>` : `<p class="muted">No decks yet. Make one in the Decks tab.</p>`}
      ${shopPanel("cyberpunk", { count: plural(needs.reduce((a, y) => a + y.missing, 0), "card"), total: bothTotals(needs.map((y) => ({ n: y.missing, price: C.db.price(y.key) })), money), prices: "Prices of the printing each deck uses (Cardmarket € and TCGplayer $).", copy: "cpCopyWants", none: !needs.length })}
      ${needs.map((y) => `<div class="drow"><b class="bad">${y.missing}x</b><span class="nm" data-act="cpOpenDeckCard" data-k="${esc(y.key)}">${esc(y.c.name)}${dots(y.c)} <span class="set">${esc(y.c.type)}</span><br><span class="set">own ${y.owned} of ${y.n}</span></span>${priceCell(C.db.price(y.key), money)}</div>`).join("") || (decks.length ? `<p class="ok">You own everything these decks need.</p>` : "")}
      ${blingPanel(bling.toGet(decks).map(({ key, n }) => ({ n, name: C.db.cardOf(key).name, line: `${bling.short(key)} · ${bling.where(key)}`, price: C.db.price(key), attrs: `data-act="cpOpenDeckCard" data-k="${esc(key)}"` })), { esc, money, plural })}`;
  }

  // ---------------------------------------------------------- backup page

  function viewBackup() {
    const v = S.view;
    return `<div class="row mt6"><button class="icon" data-act="back" aria-label="Back">${BACK}</button><h2 class="m0">Cyberpunk backup &amp; restore</h2></div>
      <div class="panel"><h3 class="mt0">Export backup</h3>
        <p class="muted">Saves your Cyberpunk binders and decks to one file (each game has its own backup). Add a password to encrypt it (AES-256). Without the password the file can't be opened, so keep it safe.</p>
        <input type="password" id="pw1" placeholder="Password (optional)" autocomplete="new-password" data-input="pw">
        <input type="password" id="pw2" placeholder="Password again" autocomplete="new-password" data-input="pw" class="mt6">
        <p class="muted" id="pwmsg"></p>
        <button class="btn" data-act="cpExport" id="expbtn">Export backup</button></div>
      <div class="panel"><h3 class="mt0">Import backup</h3>
        <p class="muted">Replaces your Cyberpunk binders and decks with the backup. Your current data is kept as an earlier version first.</p>
        <label class="btn sec u-if">Choose backup file<input type="file" accept=".json,application/json,text/plain" hidden data-change="cpBackupFile"></label>
        ${v.opened ? `<p>Encrypted backup from ${esc(store.fmtTime(v.opened.created))}. Enter its password.</p>
          <input type="password" id="bkpw" placeholder="Backup password" autocomplete="current-password">
          <div class="row mt8"><button class="btn" data-act="cpOpenEncrypted">Open</button><button class="txt" data-act="cancelOpen">Cancel</button></div>` : ""}</div>
      <div class="panel"><h3 class="mt0">Earlier versions</h3>
        <p class="muted">Kept automatically once a day and before deleting or importing. The last 10 are kept.</p>
        <div id="snaps"><p class="muted">Loading…</p></div></div>
      <p class="small">Your data stays in this browser on this device. Add The Collector to your Home Screen so the browser keeps it, and export a backup now and then.</p>`;
  }
  async function fillSnapshots() {
    const el = $("#snaps"); if (!el) return;
    const list = await store.listSnapshots(GAME);
    C.snaps = list;
    el.innerHTML = list.length ? list.map((s, i) => `<div class="drow"><span class="grow">${esc(store.fmtTime(s.time))}<br><span class="set">${esc(s.reason)}</span></span><button class="txt" data-act="cpRestoreSnap" data-i="${i}">Restore</button></div>`).join("") : `<p class="muted">None yet.</p>`;
  }
  function previewBackup(text) {
    try { const u = decodeCyberpunk(text); S.modal = { kind: "cpBackupPreview", user: u, s: checkCyberpunk(u, C.db) }; renderModal(); }
    catch (e) { toast(e.message); }
  }

  // ---------------------------------------------------------- main

  function main() {
    if (C.err) return `<div class="loading"><p>${esc(C.err)}</p><button class="btn" data-act="retryLoad">Try again</button></div>`;
    if (!C.db || !C.user) { load(); return `<p class="loading">Loading Cyberpunk cards…</p>`; }
    if (S.view) return ({ binder: viewBinder, backup: viewBackup, deck: viewDeck }[S.view.type] || tabCards)();
    return ({ cards: tabCards, binders: tabBinders, decks: tabDecks, shop: tabShop }[S.tab] || tabCards)();
  }

  const modals = {
    cpDetail: modalDetail,
    cpWelcome: modalWelcome,
    cpPick: modalPick,
    cpDeckImport: modalDeckImport,
    cpMissing: modalMissing,
    cpImport: (m) => x.importModal(m, "Cyberpunk", "cpImportFile", "cpImportPaste", "cpImportTarget", "cpImportGo", C.user.binders,
      "CSV with a header (quantity and a name or card number column, and optionally set and version), JSON (a list of name or number, quantity), The Collector's own .txt, .csv and .json downloads, or a text list like \"3 Floor It\", \"1 Adam Smasher - Ender of Legends (Iconic) [WNC]\" or \"2 WNC-098\"."),
    cpBackupPreview: (m) => `<h2>Replace your Cyberpunk data?</h2><p>The backup has ${m.s.binders} binders with ${plural(m.s.cards, "card")}, and ${m.s.decks} decks.</p>
      <p class="muted">Now you have ${C.user.binders.length} binders and ${C.user.decks.length} decks. They'll be kept as an earlier version you can restore.</p>
      ${m.s.unknown ? `<p class="warn">${plural(m.s.unknown, "card")} aren't in the card data yet; they'll show once the data has them.</p>` : ""}
      <div class="actions"><button class="btn sec" data-act="closeModal">Cancel</button><button class="btn" data-act="cpBackupReplace">Replace</button></div>`,
  };

  /** One printing as a download row (printed number, version, Cardmarket EUR); tcgName is TCGplayer's own name for its list. */
  function cpRow(id, qty, section) {
    const p = C.db.printing(id); if (!p?.card) return null;
    const [e] = C.db.price(id);
    return { qty, name: p.card.name, tcgName: p.tname || (p.version ? `${p.card.name} (${p.version})` : ""), set: setName(p), number: p.number, finish: p.version || "Regular", price: e, section };
  }
  /** Cyberpunk cards as a CSV (Quantity, Name, Set, Card number, Version, Rarity, prices). */
  function cpCsv(binders) {
    const n = new Map();
    for (const b of binders) for (const sl of b.slots) if (C.db.cardOf(sl.id)) n.set(sl.id, (n.get(sl.id) || 0) + sl.qty);
    const two = (v) => (v != null ? Number(v.toFixed(2)) : "");
    const rows = [...n].map(([id, q]) => { const p = C.db.printing(id), [e, u] = C.db.price(id); return [q, p.card.name, setName(p), p.number, p.version || "Regular", RARITY_NAMES[p.rarity] || p.rarity, two(e), two(u), id]; })
      .sort((a, b) => String(a[2]).localeCompare(String(b[2])) || String(a[3]).localeCompare(String(b[3])));
    return toCsv(["Quantity", "Name", "Set", "Card number", "Version", "Rarity", "Price EUR", "Price USD", "TCGplayer ID"], rows);
  }
  const binder = () => C.user.binders.find((b) => b.id === S.view?.id);
  const editBinder = (id, fn) => commit({ ...C.user, binders: C.user.binders.map((b) => (b.id === id ? (() => { const n = fn(b); return { ...n, slots: sortSlots(n.slots, n.sort, C.db) }; })() : b)) });

  const actions = {
    cpCol: (el) => { toggle(C.cards.cols, el.dataset.k); C.cards.limit = 60; render(); },
    cpBinderCol: (el) => { toggle(S.view.cols || (S.view.cols = []), el.dataset.k); render(); },
    cpMore: () => { C.cards.limit += 120; render(); },
    cpOpen: (el) => { S.modal = { kind: "cpDetail", c: Number(el.dataset.c), binderId: S.view?.type === "binder" ? S.view.id : target()?.id }; renderModal(); },
    cpOpenSlot: (el) => {
      const c = C.db.cardOf(el.dataset.id); if (!c) return;
      S.modal = { kind: "cpDetail", c: c.i, key: el.dataset.id, binderId: S.view?.type === "binder" ? S.view.id : target()?.id }; renderModal();
    },
    cpPrint: (el) => { S.modal.key = el.dataset.k; renderModal(); },
    cpAll: () => { S.modal.lim = (S.modal.lim || 12) + 60; renderModal(); },
    cpPrintOwned: () => { S.modal.pown = !S.modal.pown; renderModal(); },
    cpOwn: async (el) => {
      ensureBinder();
      const m = S.modal;
      const bid = C.user.binders.some((b) => b.id === m.binderId) ? m.binderId : target().id;
      m.binderId = bid;
      const id = el.dataset.id, d = Number(el.dataset.d);
      if (d < 0 && !C.user.binders.find((b) => b.id === bid).slots.some((s) => s.id === id)) { toast("None of this printing in that binder"); return; }
      m.key = id;
      await commit(addToBinder(C.user, bid, id, d, C.db));
      renderModal();
    },
    cpNewBinderMenu: (el) => openMenu(S.menu?.anchor || el, [["New binder", "cpNewBinder"], ["New wish list", "wishNew"], ["Import collection (CSV, JSON, TXT)", "cpImport"], ["Export whole collection ›", "cpCollectionDlMenu"]]),
    cpCollectionDlMenu: () => openMenu(S.menu.anchor, [["‹ Back", "cpNewBinderMenu"], ...downloadItems("cpDl", 'data-w="all"', [["Spreadsheet with card numbers (.csv)", "cpCollectionCsv"]])]),
    cpBinderDlMenu: () => openMenu(S.menu.anchor, [["‹ Back", "cpBinderMenu"], ...downloadItems("cpDl", 'data-w="binder"', [["Spreadsheet with card numbers (.csv)", "cpBinderCsv"]])]),
    cpDl: (el) => {
      closeMenu();
      const f = el.dataset.f, w = el.dataset.w, date = new Date().toLocaleDateString("en-CA");
      if (w === "deck") {
        const d = deck();
        return download(...listFile(f, d.name, { game: "Cyberpunk TCG", type: "deck", name: d.name, format: FORMAT_NAME },
          deckRows([["Legends", Object.fromEntries(d.legends.map((k) => [k, 1]))], ["Deck", d.cards], ["Sideboard", d.side]], cpRow)));
      }
      const bs = w === "all" ? C.user.binders : [binder()];
      download(...listFile(f, w === "all" ? `cyberpunk-collection-${date}` : bs[0].name, { game: "Cyberpunk TCG", type: w === "all" ? "collection" : "binder", name: w === "all" ? "Whole collection" : bs[0].name }, binderRows(bs, cpRow, w === "all")));
    },
    cpCollectionCsv: () => { closeMenu(); download(fileName(`cyberpunk-collection-${new Date().toLocaleDateString("en-CA")}`, "csv"), cpCsv(C.user.binders), "text/csv"); },
    cpBinderCsv: () => { closeMenu(); const b = binder(); download(fileName(b.name, "csv"), cpCsv([b]), "text/csv"); },
    cpImport: () => { closeMenu(); S.modal = { kind: "cpImport" }; renderModal(); },
    cpImportPaste: () => { const t = $("#importText").value; S.modal.paste = t; readImport(t); },
    cpImportTarget: (el) => { S.modal.target = el.dataset.id; },
    cpImportGo: async () => {
      const m = S.modal, r = m.result, tgt = m.target ?? "new";
      let user = C.user, bid;
      if (tgt === "new" || !user.binders.some((b) => String(b.id) === String(tgt))) {
        const b = { id: newId(), name: x.importName(m, user.binders).used, trade: false, sort: "COLOUR", slots: [] };
        user = { ...user, binders: [...user.binders, b] }; bid = b.id;
      } else bid = Number(tgt);
      for (const [id, n] of Object.entries(r.add)) user = addToBinder(user, bid, id, n, C.db);
      closeModal();
      await commit(user, "import collection");
      x.scanned(m);
      toast(`Imported ${plural(Object.values(r.add).reduce((a, n) => a + n, 0), "card")} into ${user.binders.find((b) => b.id === bid)?.name || "your binder"}`);
    },
    cpNewBinder: () => { closeMenu(); S.modal = { kind: "prompt", title: "New binder", value: "", trade: false, yes: "Create", then: "cpCreateBinder" }; renderModal(); $("#promptIn")?.focus(); },
    cpOpenBinder: (el) => { S.view = { type: "binder", id: Number(el.dataset.id), page: 0 }; S.prefs.cytarget = Number(el.dataset.id); render(); },
    cpBinderMenu: (el) => { const b = binder(); openMenu(S.menu?.anchor || el, [[b.trade ? "Unmark trade binder" : "Mark as trade binder", "cpBinderTrade"], ["Copy card list", "cpBinderCopy"], ["Download ›", "cpBinderDlMenu"], ["Save for offline", "cpBinderOffline"], ["Cover colour", "cpBinderCover"], ["Rename", "cpBinderRename"], ["Delete binder", "cpBinderDelete"]]); },
    cpBinderTrade: () => { closeMenu(); editBinder(S.view.id, (b) => ({ ...b, trade: !b.trade })); },
    cpBinderCopy: async () => {
      closeMenu();
      const lines = [...binder().slots].sort((p, q) => p.pos - q.pos).map((s) => {
        const p = C.db.printing(s.id), e = C.db.price(s.id)[0];
        return p ? `${s.qty} ${p.card.name} [${label(p)}]${e != null ? ` ~€${e.toFixed(2)}` : ""}` : null;
      }).filter(Boolean);
      await copy(lines.join("\n"), "Card list copied");
    },
    cpBinderOffline: () => { closeMenu(); const b = binder(); offline.open(cpSpec(`cyberpunk:binder:${b.id}`, b.name, b.slots.map((s) => s.id))); },
    cpBinderCover: () => { closeMenu(); const b = binder(); S.modal = { kind: "info", title: "Cover colour", html: coverPicker("cpSetCover", coverOf(b)) }; renderModal(); },
    cpSetCover: (el) => { const c = el.dataset.c; editBinder(S.view.id, (y) => { const n = { ...y }; if (c) n.colour = c; else delete n.colour; return n; }); S.modal = null; renderModal(); },
    cpBinderRename: () => { closeMenu(); S.modal = { kind: "prompt", title: "Rename binder", value: binder().name, then: "cpRenameBinder" }; renderModal(); },
    cpBinderDelete: (el) => { closeMenu(); const id = Number(el?.dataset?.id) || S.view?.id, b = C.user.binders.find((y) => y.id === id); if (!b) return; S.modal = { id, kind: "confirm", title: `Delete ${b.name}?`, text: `The ${plural(b.slots.reduce((a, s) => a + s.qty, 0), "card")} in it will no longer count as owned. You can undo it from Backup & restore, Earlier versions.`, yes: "Delete", danger: true, then: "cpDeleteBinder" }; renderModal(); },


    cpDeckDlMenu: () => openMenu(S.menu.anchor, [["‹ Back", "cpDeckMenu"], ...downloadItems("cpDl", 'data-w="deck"', [["Deck list with headings (.txt)", "cpDeckDownload"]])]),
    cpDeckFilters: () => { C.dq.filters = !C.dq.filters; render(); },
    cpDeckStatus: (el) => { C.dq.status = C.dq.status === el.dataset.k ? null : el.dataset.k; render(); },
    cpDeckTag: (el) => { const t = C.dq.tags, k = el.dataset.k; t.has(k) ? t.delete(k) : t.add(k); render(); },
    cpNewDeckMenu: (el) => openMenu(S.menu?.anchor || el, [["New deck", "cpNewDeck"], ["Starting decks ›", "cpStarterMenu"], ["Import a deck list", "cpDeckImportOpen"]]),
    cpStarterMenu: () => openMenu(S.menu.anchor, [["‹ Back", "cpNewDeckMenu"], ...CYBERPUNK_STARTERS.map((st) => [st.name, "cpStarter", `data-id="${st.id}"`])]),
    cpWelcomePick: (el) => { const c = S.modal.chosen, id = el.dataset.id; c.has(id) ? c.delete(id) : c.add(id); renderModal(); },
    cpWelcomeOwned: () => { S.modal.owned = !S.modal.owned; renderModal(); },
    cpWelcomeGo: async () => {
      const m = S.modal; if (!m.chosen.size) return;
      closeModal();
      const b = ensureBinder();
      let user = { ...C.user, decks: [...C.user.decks] }, added = 0;
      for (const st of CYBERPUNK_STARTERS.filter((y) => m.chosen.has(y.id))) {
        const r = starterDeck(st);
        user.decks.push({ id: newId(), name: st.name.slice(0, 60), format: "constructed", legends: r.legends, cards: r.cards, side: r.side });
        if (m.owned) for (const [k, n] of [...r.legends.map((k) => [k, 1]), ...Object.entries(r.cards)]) { user = addToBinder(user, b.id, k, n, C.db); added += n; }
      }
      await commit(user, "add starting decks");
      toast(`Added ${plural(m.chosen.size, "deck")}${added ? ` and ${plural(added, "card")} to ${b.name}` : ""}.`);
    },
    cpStarter: (el) => {
      closeMenu();
      const st = CYBERPUNK_STARTERS.find((y) => y.id === el.dataset.id); if (!st) return;
      if (C.user.decks.some((d) => d.name === st.name.slice(0, 60))) { S.modal = { kind: "confirm", title: `Add ${st.name} again?`, text: "You already have this deck. Adding it again makes a second copy.", yes: "Add again", then: "cpStarterGo", sid: st.id }; renderModal(); return; }
      confirms.cpStarterGo({ sid: st.id });
    },
    cpNewDeck: () => { closeMenu(); S.modal = { kind: "cpPick", mode: "legend", q: "" }; renderModal(); },
    cpDeckImportOpen: () => { closeMenu(); S.modal = { kind: "cpDeckImport" }; renderModal(); $("#importText")?.focus(); },
    cpDeckRead: () => { S.modal.paste = $("#importText").value; readDeck(S.modal.paste); },
    cpDeckImportGo: async () => {
      const r = S.modal.result, name = ($("#deckName")?.value || "").trim() || "Imported deck";
      const d = { id: newId(), name: name.slice(0, 60), format: "constructed", legends: r.legends.slice(0, 10), cards: r.cards, side: r.side };
      closeModal();
      await commit({ ...C.user, decks: [d, ...C.user.decks] }, "import deck");
      S.view = { type: "deck", id: d.id }; render();
    },
    cpOpenDeck: (el) => { S.view = { type: "deck", id: Number(el.dataset.id) }; render(); },
    cpOpenDeckCard: (el) => { const k = el.dataset.k, c = C.db.cardOf(k); if (!c) return; S.modal = { kind: "cpDetail", c: c.i, key: k, deckKey: k, side: el.dataset.side === "1", binderId: target()?.id }; renderModal(); },
    cpShopDeck: (el) => { const id = Number(el.dataset.id); C.shop.has(id) ? C.shop.delete(id) : C.shop.add(id); render(); },
    cpCopyWants: () => copy(shopNeeds(C.user.decks.filter((d) => C.shop.has(d.id))).map((y) => `${y.missing} ${y.c.name}`).join("\n"), "Wants list copied. The steps are under the buttons."),
    cpPickLegends: () => { S.modal = { kind: "cpPick", mode: "legend", q: "", deckId: S.view.id }; renderModal(); },
    cpDeckAdd: (el) => { S.modal = { kind: "cpPick", mode: "card", q: "", deckId: S.view.id, side: el.dataset.side === "1" }; renderModal(); $("#cpPickQ")?.focus(); },
    cpPickCol: (el) => { toggle(S.modal.cols || (S.modal.cols = []), el.dataset.k); renderModal(); },
    cpPickType: (el) => { S.modal.type = el.dataset.t || ""; renderModal(); },
    cpPickGo: async (el) => {
      const m = S.modal, c = C.db.cards[Number(el.dataset.c)], k = c.def;
      if (m.mode === "legend" && !m.deckId) { // a new deck starts with its first Legend; the picker stays open for the other two
        const d = { id: newId(), name: c.base.slice(0, 60), format: "constructed", legends: [k], cards: {}, side: {} };
        m.deckId = d.id;
        S.view = { type: "deck", id: d.id };
        await commit({ ...C.user, decks: [d, ...C.user.decks] });
        if (S.modal === m) renderModal();
        return;
      }
      const id = m.deckId, d = C.user.decks.find((y) => y.id === id); if (!d) return;
      if (m.mode === "legend") {
        const had = d.legends.find((y) => C.db.cardOf(y) === c), rest = d.legends.filter((y) => C.db.cardOf(y) && y !== had);
        if (had) { await editDeck(id, (y) => ({ ...y, legends: y.legends.filter((z) => z !== had) })); renderModal(); return; }
        const same = rest.find((y) => sameLegend(C.db.cardOf(y), c)); // another card of the same character takes its place
        if (!same && rest.length >= LEGENDS) { toast(`You have ${LEGENDS} Legends. Tap one you chose to take it out first.`); return; }
        const legends = same ? rest.map((y) => (y === same ? k : y)) : [...rest, k];
        if (same) toast(`${c.name} replaces ${C.db.cardOf(same).name}: two Legends can't share a name`);
        if (!same && legends.length === LEGENDS) closeModal();
        await editDeck(id, (y) => ({ ...y, legends }));
        if (S.modal === m) renderModal();
        return;
      }
      if (copiesIn(d, c, C.db) >= COPIES) { toast(`${c.name}: at most ${COPIES} copies, deck and sideboard together`); return; }
      const part = m.side ? "side" : "cards", into = Object.keys(d[part]).find((y) => C.db.cardOf(y) === c) || k; // add to the printing the deck already uses
      await editDeck(id, (y) => ({ ...y, [part]: { ...y[part], [into]: (y[part][into] || 0) + 1 } }));
      const n = deckCounts(C.user.decks.find((y) => y.id === id), C.db);
      toast(`Added ${c.name} · ${m.side ? `sideboard ${n.side} of ${SIDE}` : `deck ${plural(n.total, "card")}`}`);
      renderModal(); $("#cpPickQ")?.focus();
    },
    cpDeckCount: (el) => {
      const k = el.dataset.k, dd = Number(el.dataset.d), d = deck(), c = C.db.cardOf(k), part = el.dataset.side === "1" ? "side" : "cards";
      if (dd > 0 && copiesIn(d, c, C.db) >= COPIES) { toast(`At most ${COPIES} copies, deck and sideboard together`); return; }
      editDeck(S.view.id, (y) => { const cards = { ...y[part] }; const n = (cards[k] || 0) + dd; if (n <= 0) delete cards[k]; else cards[k] = Math.min(99, n); return { ...y, [part]: cards }; });
    },
    cpDeckUsePrint: (el) => {
      const from = S.modal.deckKey, to = el.dataset.k, part = S.modal.side ? "side" : "cards";
      S.modal.deckKey = to; S.modal.key = to;
      editDeck(S.view.id, (y) => {
        if (y.legends.includes(from)) return { ...y, legends: y.legends.map((z) => (z === from ? to : z)) };
        const cards = { ...y[part] }; const n = cards[from] || 1; delete cards[from]; cards[to] = (cards[to] || 0) + n; return { ...y, [part]: cards };
      });
      toast("The deck now uses this printing"); renderModal();
    },
    cpDeckRemove: () => {
      const k = S.modal.deckKey, part = S.modal.side ? "side" : "cards"; closeModal();
      editDeck(S.view.id, (y) => { if (y.legends.includes(k)) return { ...y, legends: y.legends.filter((z) => z !== k) }; const cards = { ...y[part] }; delete cards[k]; return { ...y, [part]: cards }; });
    },
    cpDeckVisual: (el) => { S.prefs.cyVisual = el.dataset.v === "1"; store.setPref("cyVisual", S.prefs.cyVisual); render(); },
    cpShowMissing: () => { S.modal = { kind: "cpMissing", deckId: S.view.id }; renderModal(); },
    cpCopyMissing: () => {
      const d = C.user.decks.find((y) => y.id === S.modal.deckId);
      copy(deckNeeds(d, C.db, ownedByCard(C.user, C.db)).filter((y) => y.missing).map((y) => `${y.missing} ${y.c.name}`).join("\n"), "Missing cards copied. In Cardmarket: name a new wants list, open it, then tap Add Deck List and paste.");
    },
    cpDeckMenu: (el) => openMenu(S.menu?.anchor || el, [["Copy deck list", "cpDeckCopy"], ["Download ›", "cpDeckDlMenu"], ["Bling up", "blingOpen"], ["Add cards to collection", "addMissing"], ["Save for offline", "cpDeckOffline"], ["Rename", "cpDeckRename"], ["Delete deck", "cpDeckDelete"]]),
    cpDeckCopy: () => { closeMenu(); copy(deckText(deck(), C.db), "Deck list copied"); },
    cpDeckDownload: () => { closeMenu(); const d = deck(); download(fileName(d.name, "txt"), deckText(d, C.db) + "\n", "text/plain"); },
    cpDeckOffline: () => { closeMenu(); const d = deck(); offline.open(cpSpec(`cyberpunk:deck:${d.id}`, d.name, [...d.legends, ...Object.keys(d.cards), ...Object.keys(d.side)])); },
    cpDeckRename: () => { closeMenu(); S.modal = { kind: "prompt", title: "Rename deck", value: deck().name, then: "cpRenameDeck" }; renderModal(); },
    cpDeleteDeckNow: (el) => { const d = C.user.decks.find((y) => y.id === Number(el.dataset.id)); if (!d) return; confirms.cpDeleteDeck({ id: d.id }); toast(`Deleted ${d.name}. You can undo it from Backup & restore, Earlier versions.`); },
    cpDeckDelete: (el) => { closeMenu(); const id = el?.dataset?.id ? Number(el.dataset.id) : S.view?.id; const d = C.user.decks.find((y) => y.id === id); if (!d) return; S.modal = { id, kind: "confirm", title: `Delete ${d.name}?`, text: "You can undo it from Backup & restore, Earlier versions.", yes: "Delete", danger: true, then: "cpDeleteDeck" }; renderModal(); },

    cpMenu: (el) => openMenu(el, [["Account & sync", "openSync"], ["Backup & restore", "cpOpenBackup"], x.liteItem(), ["About and data", "cpAbout"]]),
    cpOpenBackup: () => { closeMenu(); S.view = { type: "backup" }; render(); fillSnapshots(); },
    cpAbout: () => {
      closeMenu();
      const np = Object.keys(C.db.prices).length, nu = Object.keys(C.db.usd).length;
      S.modal = { kind: "info", title: "About The Collector (Cyberpunk)", html: `<p>${esc(FAN_NOTICE)}</p>
        <p class="muted">${plural(C.db.cards.length.toLocaleString(), "card")}, ${C.db.keyCard.size.toLocaleString()} printings in ${C.db.sets.length} sets (English cards), from TCGplayer's daily data as tcgcsv.com shares it, updated with each site update. Pictures load from TCGplayer's picture server.</p>
        <p class="muted">${nu ? `TCGplayer $: market price per printing (${nu.toLocaleString()} printings).` : "TCGplayer prices: not available yet."} ${np ? `Cardmarket €: trend price per printing (${np.toLocaleString()} printings)${C.db.priceDate ? ", from " + esc(C.db.priceDate.slice(0, 10)) : ""}. Printings without one show the TCGplayer price.` : "Cardmarket prices: not available yet."}</p>
        <p class="muted">Your Cyberpunk binders and decks are stored only in this browser on this device, separately from your other games. With Account &amp; sync on, they sync to your other devices like your other games.</p>` };
      renderModal();
    },
    cpExport: async () => {
      const p1 = $("#pw1").value, p2 = $("#pw2").value;
      if (p1 && (p1.length < 8 || p1 !== p2)) return;
      $("#expbtn").disabled = true; $("#expbtn").textContent = "Working…";
      try {
        const text = await store.writeBackupText(encodeCyberpunk(C.user), p1 || null, BACKUP);
        $("#pw1").value = ""; $("#pw2").value = "";
        download(`the-collector-cyberpunk-backup-${new Date().toLocaleDateString("en-CA")}.json`, text);
      } catch (e) { toast("Couldn't export: " + e.message); }
      $("#expbtn").disabled = false; $("#expbtn").textContent = "Export backup";
    },
    cpOpenEncrypted: async () => {
      const pw = $("#bkpw").value; if (!pw) return;
      try { previewBackup(await store.readBackupText(S.view.opened, pw)); S.view.opened = null; } catch (e) { toast(e.message); }
    },
    cpBackupReplace: async () => { const u = resortAll(S.modal.user); closeModal(); S.view = null; await commit(keepWants(u, C.user), "before import backup"); toast("Backup imported"); },
    cpRestoreSnap: (el) => { const s = C.snaps[Number(el.dataset.i)]; S.modal = { kind: "confirm", title: "Restore this version?", text: `Your Cyberpunk binders and decks go back to ${store.fmtTime(s.time)}. Your current data is kept as an earlier version first.`, yes: "Restore", then: "cpRestoreGo", snap: s }; renderModal(); },
  };

  const prompts = {
    cpCreateBinder: (name) => { const b = { id: newId(), name, trade: $("#promptTrade")?.checked || false, sort: "COLOUR", slots: [] }; commit({ ...C.user, binders: [...C.user.binders, b] }); },
    cpRenameBinder: (name) => editBinder(S.view.id, (b) => ({ ...b, name })),
    cpRenameDeck: (name) => editDeck(S.view.id, (d) => ({ ...d, name })),
  };
  const confirms = {
    cpStarterGo: async (m) => {
      const st = CYBERPUNK_STARTERS.find((y) => y.id === m.sid); if (!st) return;
      const r = starterDeck(st), d = { id: newId(), name: st.name.slice(0, 60), format: "constructed", legends: r.legends, cards: r.cards, side: r.side };
      await commit({ ...C.user, decks: [d, ...C.user.decks] }, "add starting deck");
      S.view = { type: "deck", id: d.id }; render();
    },
    cpDeleteDeck: async (m) => { const id = m.id; if (S.view?.id === id) S.view = null; await commit({ ...C.user, decks: C.user.decks.filter((d) => d.id !== id) }, "delete deck"); },
    cpDeleteBinder: async (m) => { const id = m.id; if (S.view?.id === id) S.view = null; await commit({ ...C.user, binders: C.user.binders.filter((b) => b.id !== id) }, "delete binder"); },
    cpRestoreGo: async (m) => { try { await commit(keepWants(resortAll(decodeCyberpunk(m.snap.data)), C.user), "before restore"); toast("Restored"); fillSnapshots(); } catch { toast("That version couldn't be read"); } },
  };
  const inputs = {
    cpDecksQ: (v) => { C.dq.q = v; x.rerenderKeepFocus(); },
    cpPickQ: (v) => { S.modal.q = v; renderModal(); },
    cpPrintQ: (v) => { S.modal.pq = v; renderModal(); },
    cpCardsQ: (v) => { C.cards.q = v; C.cards.limit = 60; x.rerenderKeepFocus(); },
    cpBinderQ: (v) => { S.view.q = v; x.rerenderKeepFocus(); },
  };
  function readDeck(text) {
    try { S.modal.result = importCyberpunkDeck(text, C.db, parseCsv); S.modal.error = null; }
    catch (e) { S.modal.result = null; S.modal.error = e.message; }
    renderModal();
  }
  function readImport(text, file) {
    x.nameImport(S.modal, text, file);
    try { S.modal.result = importCyberpunkCollection(text, C.db, parseCsv); S.modal.error = null; }
    catch (e) { S.modal.result = null; S.modal.error = e.message; }
    renderModal();
  }
  const changes = {
    cpDeckFile: async (_v, el) => {
      const f = el.files[0]; el.value = "";
      if (!f) return;
      if (f.size > 2e6) { S.modal.error = "That file is too big for a deck list"; renderModal(); return; }
      S.modal.paste = await f.text(); readDeck(S.modal.paste);
    },
    cpImportFile: async (_v, el) => {
      const f = el.files[0]; el.value = "";
      if (!f) return;
      if (f.size > 5e6) { S.modal.error = "That file is too big for a collection export"; renderModal(); return; }
      S.modal.paste = null; readImport(await f.text(), f.name);
    },
    cpDetailBinder: (v) => { S.modal.binderId = Number(v); S.prefs.cytarget = Number(v); renderModal(); },
    cpBinderSort: (v) => editBinder(S.view.id, (b) => ({ ...b, sort: v })),
    cpBackupFile: async (_v, el) => {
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
    const b = C.user.binders.find((y) => y.id === S.view?.id);
    if (!b) return null;
    return { slots: b.slots, cells: layoutSlots(b.slots, b.sort, C.db),
      apply: (from, to) => commit({ ...C.user, binders: C.user.binders.map((y) => (y.id === b.id ? { ...y, sort: "MANUAL", slots: moveSlot(y.slots, from, to) } : y)) }) };
  }
  const listDragCtx = (kind) => ({ rows: C.user[kind], save: (rows) => commit({ ...C.user, [kind]: rows }, null, false) }); // the list already shows the new order

  /** What the scanner needs from this game (see pictureGame in scan-game.js). */
  const SCAN = pictureGame({
    db: () => C.db, file: "cyberpunk/hashes.json", list: "scanList-cyberpunk", review: "cpImport", name: (id) => C.db.cardOf(id)?.name || "",
    foils: false, version: (id) => C.db.printing(id)?.version || "", rank: (id) => { const p = C.db.printing(id); return p ? C.db.score(p) : 0; },
    show: (id) => { const p = C.db.printing(id); return p && { pic: img({ ...p, foil: false, version: "" }, p.card.name), name: esc(p.card.name) + dots(p.card), line: [setName(p), p.number, p.version, p.foil ? "Foil" : ""].filter(Boolean).join(" · ") }; },
  });
  const scan = () => C.db && C.user && SCAN;

  /** What the Collection page needs from this game: every printing, pictures, prices and the action that opens a card. */
  let printsMemo = null;
  const collection = () => C.db && C.user && {
    db: C.db, user: C.user, open: "cpOpenSlot", img: slotImg, need: () => true, keyOf: (id) => id,
    sets: C.db.sets, setOf: (id) => C.db.printing(id)?.set || "", name: (id) => C.db.cardOf(id)?.name || id, price: (id) => C.db.price(id),
    prints: () => (printsMemo?.db === C.db ? printsMemo.list : (printsMemo = { db: C.db, list: C.db.cards.flatMap((c) => c.prints.map((p) => ({ id: p.key, set: p.set, card: c.i, main: p.key === c.def }))) }).list),
  };
  /** Clears the Cards-tab search and filters and the deck list search, when another game is picked. */
  /** The card page's graded panel: the binder chosen there and which of its slots are this card (see gradedPanel in app.js). */
  function grading() {
    const m = S.modal; if (m?.kind !== "cpDetail" || !C.db) return null;
    const c = C.db.cards[m.c]; if (!c) return null;
    const b = C.user.binders.find((y) => y.id === m.binderId) || target(); if (!b) return null;
    return { binder: b, belongs: (id) => C.db.cardOf(id) === c, label: (id) => { const p = C.db.printing(id); return p ? label(p) : id; }, edit: editBinder };
  }
  /** This game's side of the wish lists (js/wish.js). */
  const wish = {
    id: "cyberpunk", user: () => C.user, save: commit, pic: slotImg, price: (id) => C.db.price(id), row: (id, n) => cpRow(id, n, ""), open: "cpOpenSlot", tcg: "Cyberpunk TCG", sort: "COLOUR",
    about: (id) => { const p = C.db.printing(id); return { name: p?.card.name || id, line: p ? label(p) : "" }; },
    add: (user, bid, id, n) => addToBinder(user, bid, id, n, C.db), binder: () => target(),
  };
  const resetFilters = () => { C.cards = newCards(); C.dq = null; };
  const clearCards = () => { C.cards = newCards(); };
  return { wish, scan, resetFilters, clearCards, cards: () => C.cards, grading, adding, bling, missing, addMissing, priceChanged, binderList, collection, reload, refreshDb, retry, dragCtx, listDragCtx, main, modals, actions, prompts, confirms, inputs, changes, load, tabs: ["cards", "binders", "decks", "shop"], menu: actions.cpMenu, key: () => (S.view ? `${S.view.type}:${S.view.id ?? ""}` : S.tab) };
}
