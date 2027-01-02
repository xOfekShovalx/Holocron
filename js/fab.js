// The Collector: the Flesh and Blood side (cards, binders, backups).
// app.js passes in its shared helpers; everything Flesh and Blood-specific lives here and in fab-logic.js.
import { keepWants } from "./wants.js";
import { listByPrice, versionTile } from "./price-sort.js";
import { binderControls, cardsControls, menusFit, menusFor, menusOn, findCards, formatChips } from "./controls.js";
import { gradeTag } from "./graded.js";
import { ICON } from "./icons.js";
import { blingPanel, bothTotals, cardLinks, priceCell, shopPanel } from "./shop.js";
import { blingSide } from "./bling.js";
import { deckHead, tiles } from "./style-a.js";
import { coverClass, coverOf, coverPicker } from "./covers.js";
import { rowTools, listTip } from "./binder-list.js";
import {
  FabDb, IMG, PITCH_NAMES, RARITY, SORT_MODES, TYPES, versionLabel, classGroup, sortSlots, layoutSlots, ownedMap, ownedByCard,
  addToBinder, cardMatches, pitchOk, encodeFab, decodeFab, checkFab, importFabCollection,
  FORMATS, legality, legalIn, isArena, copiesAllowed, fitsHero, deckCounts, deckIssues, deckNeeds, deckText, importFabDeck,
  FITS, filterMenus, scanPick, scanGroup, scanOrder, scanTidy,
} from "./fab-logic.js";
import { pitchColour } from "./scan-core.js";
import { moveSlot, parseCsv, toCsv, fileName, binderRows, deckRows, listFile, downloadItems } from "./logic.js";
import { parseKey, FOILS, EDITIONS } from "./fab-logic.js";
import { FAB_STARTERS as LISTED } from "./fab-starters.js";
import { byFormat, inFormatOrder } from "./starters.js";

/** The starting decks, format by format. */
const FAB_STARTERS = inFormatOrder(LISTED, FORMATS);

const KEY = "fab-user", GAME = "fab", BACKUP = "collector-fab-backup";
export const FAN_NOTICE = "Unofficial fan-made tracker, not affiliated with or endorsed by Legend Story Studios. Flesh and Blood and its card names and images are property of Legend Story Studios. Card data: The FaB Cube (open data). Prices: Cardmarket and TCGplayer.";

export function install(x) {
  const { S, priceSwitch, priceBadge, recordValue, valueChart, offline, $, esc, money, plural, newId, toast, render, renderModal, closeModal, openMenu, formatMenu, closeMenu, copy, download, store, fetchJson } = x;
  // a fresh Cards-tab search and filters; switching games starts the next game from these
  const newCards = () => ({ q: "", pitch: [], set: "", type: "", rarity: "", format: "", cls: "", owned: false, sort: "", limit: 60 });
  const F = (S.f = { db: null, user: null, err: null, loading: false, cards: newCards() });

  /** One row of pitch circles (red, yellow, blue, and none for heroes and equipment); several can be picked. */
  const pitchFilter = (on, act, cls = "my6") => `<div class="manas ${cls}" role="group" aria-label="Pitch">${[[1, "pR"], [2, "pY"], [3, "pB"], [0, "pN"]].map(([k, c]) => `<button class="mcol ${c} ${on.includes(k) ? "on" : ""}" data-act="${act}" data-k="${k}" title="${PITCH_NAMES[k]}" aria-label="${PITCH_NAMES[k]}" aria-pressed="${on.includes(k)}">${k ? `<img src="symbols/pitch/pitch${k}.png" alt=""><span class="mk">${k}</span>` : ""}</button>`).join("")}</div>`;

  // ---------------------------------------------------------- data

  async function load() {
    if (F.db || F.loading) return;
    F.loading = true;
    try {
      const [cards, prices] = await Promise.all([fetchJson("fab/cards.json"), fetchJson("fab/prices.json").catch(() => null)]);
      F.db = new FabDb(cards, prices); F.db.priceSrc = S.prefs.priceSrc;
    } catch (e) { F.err = "Couldn't load the Flesh and Blood card data. Check your connection and try again. (" + e.message + ")"; F.loading = false; render(); if (S.modal?.kind === "fWelcome") renderModal(); return; }
    F.user = await loadUser().catch((e) => { F.notice = store.trouble(e); return fresh(); });
    F.user = resortAll(F.user);
    F.loading = false;
    if (F.notice) S.modal = { kind: "info", title: "The Collector", html: `<p>${esc(F.notice)}</p>` };
    // the first visit to this game (nothing saved yet, not syncing from another device): offer the starting decks once
    else if (!F.user.decks.length && !F.user.binders.some((b) => b.slots.length) && !x.signedIn?.() && !(await store.getPref(GAME + "-starters-offered").catch(() => true))) {
      await store.setPref(GAME + "-starters-offered", true);
      if (S.modal?.kind !== "fWelcome") S.modal = { kind: "fWelcome", chosen: new Set(), owned: false };
    }
    if (S.game === GAME) render();
    if (S.modal?.kind === "fWelcome") renderModal(); // an early starting-decks dialog fills in now
  }
  const fresh = () => ({ binders: [{ id: newId(), name: "My collection", trade: false, sort: "CLASS", slots: [] }], decks: [] });
  async function loadUser() {
    const text = await store.openText(KEY);
    if (text == null) { const u = fresh(); await store.saveText(KEY, encodeFab(u)); return u; }
    try {
      const u = decodeFab(text);
      const snaps = await store.listSnapshots(GAME).catch(() => []);
      if (!snaps.length || snaps[0].time < Date.now() - 864e5) store.snapshotText(text, "daily", GAME);
      return u;
    } catch {
      await store.keepBroken(text, KEY);
      for (const snap of await store.listSnapshots(GAME)) {
        try { const u = decodeFab(snap.data); await store.saveText(KEY, snap.data); F.notice = `Your Flesh and Blood data couldn't be read, so The Collector restored the version from ${store.fmtTime(snap.time)}. The damaged copy was kept.`; return u; } catch { /* next */ }
      }
      F.notice = "Your Flesh and Blood data couldn't be read and no earlier version was found. The damaged copy was kept; you can import a backup.";
      return fresh();
    }
  }
  async function commit(user, reason, draw = true) {
    if (reason) await store.snapshotText(encodeFab(F.user), reason, GAME);
    F.user = user;
    if (draw) render();
    try { await store.saveText(KEY, encodeFab(user)); x.syncChanged?.(GAME); } catch (e) { toast(store.notSaved(e)); }
  }
  /** Data that arrived from another device (sync). */
  /** Newer card data arrived in the background (the saved copy opened first): swap it in. */
  async function refreshDb() {
    if (!F.db) return !F.loading;
    const [cards, prices] = await Promise.all([fetchJson("fab/cards.json"), fetchJson("fab/prices.json").catch(() => null)]);
    F.db = new FabDb(cards, prices); F.db.priceSrc = S.prefs.priceSrc;
    return true;
  }
  /** Try again after the cards didn't load: main() starts the download again. */
  function retry() { F.err = null; render(); }
  function reload(text) { if (F.db) { F.user = resortAll(decodeFab(text)); render(); } else F.user = null; }
  /** The price source changed: binders in price order follow it (the new order is saved with the next change). */
  function priceChanged() { if (F.db) { F.db.priceSrc = S.prefs.priceSrc; if (F.user) F.user = resortAll(F.user); } }
  const resortAll = (u) => ({ ...u, binders: u.binders.map((b) => ({ ...b, slots: sortSlots(b.slots, b.sort, F.db) })) });
  const target = () => F.user.binders.find((b) => b.id === S.prefs.ftarget) || F.user.binders.find((b) => !b.trade) || F.user.binders[0] || null;
  function ensureBinder() {
    if (!F.user.binders.length) F.user = { ...F.user, binders: fresh().binders }; // the decks and wish lists stay
    return target();
  }

  // ---------------------------------------------------------- pieces

  /** A card picture. Foils get a coloured frame and a label; the picture itself is never changed. */
  function img(p, name, { back = false, cls = "", play = false } = {}) {
    const foil = p?.foil || "S";
    const f = foil !== "S" ? `mfx ${foil === "C" ? "metch" : foil === "G" ? "mgold" : ""} ${play ? "play" : ""}` : "";
    const src = IMG(back ? p?.back : p?.img);
    return `<div class="mimg ${f} ${cls}">${src ? `<img loading="lazy" decoding="async" ${x.picSrc(src, play)} alt="${esc(name)}">` : ""}<span class="alt">${esc(name)}</span>${foil !== "S" ? `<span class="ftag">${{ R: "Rainbow", C: "Cold", G: "Gold" }[foil]}</span>` : ""}</div>`;
  }
  const slotImg = (id) => { const p = F.db.printing(id); return img(p, p?.card.name || id); };
  /** A deck's hero in the deck list: always the card's regular printing, never a foil. */
  const plainOf = (id) => { const q = F.db.printing(id); return (q && F.db.printing(q.card.def)) || q; };
  const plainImg = (id) => { const p = plainOf(id); return img(p ? { ...p, foil: "S" } : p, p?.card.name || id); };
  const plainBg = (id) => { const p = plainOf(id); return p?.img ? `<span class="dbg" aria-hidden="true"><img loading="lazy" decoding="async" src="${esc(IMG(p.img))}" alt=""></span>` : ""; };
  const cardImg = (c) => img(F.db.printing(c.def), c.name);
  /** One copy's price in the chosen source, or the other one's when it has none there, as in the other games. */
  const one = (k) => { const [e, u] = F.db.price(k); return usd() && u != null || e == null && u != null ? money(u, "USD") : money(e, e == null && usd() ? "USD" : "EUR"); };
  const badge = (id) => (S.prefs.prices ? priceBadge(one(id)) : "");
  /** A deck card in Visual view: one picture per copy, up to 3, fanned like the Star Wars decks. */
  const fan = (k, n) => (n > 1 ? `<div class="fan mfan">${Array.from({ length: Math.min(3, n) }, (_, i) => `<div class="${i === 0 ? "front" : `c${i + 1}`}">${slotImg(k)}</div>`).reverse().join("")}</div>` : slotImg(k));
  const eur = (v) => money(v, "EUR");
  // the price source chosen in the menu: Cardmarket euros, or TCGplayer dollars (which also price Cold and Gold Foil)
  const usd = () => S.prefs.priceSrc === "tcg";
  const pv = (k) => F.db.price(k)[usd() ? 1 : 0];
  const fmt = (v) => money(v, usd() ? "USD" : "EUR");
  const nameOf = (c) => c.name + (c.pitch ? ` (${PITCH_NAMES[c.pitch]})` : "");
  /** A small coloured dot for the card's pitch, so the red, yellow and blue versions can be told apart by name. */
  const pitchIcon = (p) => `<span class="pdot p${p}" title="${PITCH_NAMES[p]}"><img src="symbols/pitch/pitch${p}.png" alt="${PITCH_NAMES[p]}"></span>`;
  const dot = (c) => (c?.pitch ? ` ${pitchIcon(c.pitch)}` : "");
  const value = (slots) => slots.reduce((a, s) => a + (pv(s.id) || 0) * s.qty, 0);
  /** Value in one currency (0 euros, 1 dollars), for the value history, which keeps both. */
  const valueIn = (slots, i) => slots.reduce((a, s) => a + (F.db.price(s.id)[i] || 0) * s.qty, 0);
  /** What "Save for offline" keeps for these cards: the card data and their pictures. */
  async function fabSpec(key, name, ids) {
    const pics = new Set();
    for (const id of ids) { const p = F.db.printing(id); if (p?.img) pics.add(IMG(p.img)); if (p?.back) pics.add(IMG(p.back)); }
    return { key, name, pics: [...pics], data: ["fab/cards.json", "fab/prices.json"] };
  }
  const stats = (c) => [c.cost !== "" ? `cost ${c.cost}` : "", c.power ? `power ${c.power}` : "", c.defense ? `defense ${c.defense}` : "", c.life ? `life ${c.life}` : "", c.intellect ? `intellect ${c.intellect}` : ""].filter(Boolean).join(" · ");

  // ---------------------------------------------------------- cards tab

  const menus = () => filterMenus(F.db);
  /** With a set or rarity picked: the card's first printing that fits, to show in place of its usual picture. */
  const pickedPrint = (c, f) => (!f.set && !f.rarity ? "" : F.db.printingKeys(c).find((k) => menusFit({ card: {}, print: FITS.print }, f, c, [F.db.printing(k)])) || "");

  function tabCards() {
    const f = F.cards, own = ownedByCard(F.user, F.db);
    let list = F.db.cards.filter((c) => cardMatches(c, f, own));
    // while filtering: heroes first, then cheapest first, then weapons, equipment and other cards without a cost; a search keeps its name ranking first
    const byCost = !!(f.pitch.length || f.set || f.type || f.rarity || f.format || f.cls || f.owned), costKey = (c) => { const v = Number(c.cost); return [/\bHero\b/.test(c.type) ? 0 : c.cost === "" || c.cost == null ? 2 : 1, Number.isFinite(v) ? v : 98]; };
    const q = f.q.trim().toLowerCase();
    if (q || byCost) {
      const rank = (c) => !q ? 0 : (c.lname === q ? 0 : c.lname.startsWith(q) ? 1 : c.lname.includes(q) ? 2 : 3);
      list = list.map((c, i) => [rank(c), ...(byCost ? costKey(c) : [0, 0]), i, c]).sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2] || a[3] - b[3]).map((x) => x[4]);
    }
    // a price order from the Sort menu goes over all of the above, and lists every version of these cards
    const hit = new Set(list), have = ownedMap(F.user);
    const byPrice = listByPrice(list, f, S.prefs.priceSrc, { db: F.db, all: () => F.db.cards.flatMap((c) => c.prints.map((pr) => ({ c, k: pr.key, pr, p: F.db.price(pr.key) }))),
      keep: ({ c, k, pr }) => hit.has(c) && (!f.owned || have[k]) && menusFit({ card: {}, print: FITS.print }, f, c, [pr]) });
    const verTile = ({ c, k, pr }) => versionTile({ act: "fOpenSlot", id: k, pic: slotImg(k), badge: badge(k), name: c.name, marks: dot(c), own: have[k], line: [versionLabel(k) || FOILS.S, pr.id] });
    list = byPrice.list;
    const shown = list.slice(0, f.limit);
    return `${x.startPanel(F.user, "fWelcome")}${cardsControls({ f, src: S.prefs.priceSrc, price: priceSwitch(), menus: menus(), circles: pitchFilter(f.pitch, "fPitch", "mt6"),
        hint: "Search name, type, rules text or card number", qAct: "fCardsQ",
        count: `${plural(list.length, byPrice.on ? "version" : "card")}` })}
      <div class="grid">${(byPrice.on ? shown.map(verTile) : shown.map((c) => {
        const n = own.get(c.i), k = pickedPrint(c, f);
        return `<div class="tile" ${k ? `data-act="fOpenSlot" data-id="${esc(k)}"` : `data-act="fOpen" data-c="${c.i}"`}><div class="rel">${k ? slotImg(k) : cardImg(c)}${badge(k || c.def)}</div><div class="nm">${esc(c.name)}${dot(c)}${n ? ` · <span class="ok">own ${n}</span>` : ""}</div></div>`;
      })).join("") || `<p class="muted">No cards match.</p>`}</div>
      ${list.length > f.limit ? `<button class="btn sec more" data-act="fMore">Show more (${list.length - f.limit} left)</button>` : ""}
      <p class="fan-notice">${esc(FAN_NOTICE)}</p>`;
  }

  /** What the binder's "+ Add cards" dialog lists for a search (app.js). */
  /** What a deck still needs, for the "Add missing cards" dialog the games share. */
  /** "Bling up" and the Shop's "Bling to get" (js/bling.js). */
  const bling = blingSide({
    game: "fab", db: () => F.db, own: () => ownedMap(F.user), pic: (k) => slotImg(k),
    versions: (c) => c.prints.map((p) => ({ ...p, price: F.db.price(p.key)[0] ?? F.db.price(p.key)[1] })), about: (k) => F.db.printing(k),
    short: (k) => versionLabel(k) || FOILS.S, where: (k) => { const p = F.db.printing(k); return `${F.db.set.get(p.set)?.name || p.set} ${p.id}`; },
    title: (c) => nameOf(c), save: (d) => commit({ ...F.user, decks: F.user.decks.map((y) => (y.id === d.id ? d : y)) }, "bling up"), deck: () => deck(),
  });
  /** A deck's cards for "+ Add to collection": what you don't own yet, or every card in the versions the deck uses. */
  const missing = (id, all) => {
    const d = F.user.decks.find((y) => y.id === id), list = all ? bling.all(d) : deckNeeds(d, F.db, ownedByCard(F.user, F.db)).filter((y) => y.missing).map((y) => ({ key: y.key, n: y.missing }));
    return { user: F.user, target, name: d.name, need: list.map(({ key, n }) => { const c = F.db.cardOf(key); return { key, n, name: c?.name || key, line: c?.pitch ? PITCH_NAMES[c?.pitch] : c?.type || "" }; }) };
  };
  async function addMissing(id, bid, all) {
    const w = missing(id, all), made = bid === "new" && { id: newId(), name: w.name, trade: false, sort: "CLASS", slots: [] }, own = made || ensureBinder();
    let user = made ? { ...F.user, binders: [...F.user.binders, made] } : F.user;
    const b = made || user.binders.find((y) => y.id === bid) || own;
    for (const y of w.need) user = addToBinder(user, b.id, y.key, y.n, F.db);
    await commit(user, "add deck to collection");
    return b;
  }
  const adding = () => ({
    hint: "Search name, type or card number",
    rows: (text) => {
      const q = text.trim().toLowerCase(), own = ownedByCard(F.user, F.db);
      return findCards(F.db.cards, q, { num: (c) => c.prints.some((p) => p.id.toLowerCase() === q.replace(/\s+/g, "")), fits: (c) => c.ltype.includes(q) }).map((c) => {
        const k = q ? ((c) => c.prints.find((p) => p.id.toLowerCase() === q.replace(/\s+/g, ""))?.key)(c) : "";
        return { act: k ? "fOpenSlot" : "fOpen", attrs: k ? `data-id="${esc(k)}"` : `data-c="${c.i}"`, name: esc(c.name) + dot(c), line: [PITCH_NAMES[c.pitch] && c.pitch ? PITCH_NAMES[c.pitch] : "", c.type].filter(Boolean).join(" · "), own: own.get(c.i) || 0 };
      });
    },
  });

  // ---------------------------------------------------------- card detail

  function modalDetail(m) {
    const c = F.db.cards[m.c];
    const keys = F.db.printingKeys(c);
    const pq = (m.pq || "").trim().toLowerCase(), o = ownedMap(F.user);
    const match = (k) => {
      const p = F.db.printing(k), set = F.db.set.get(p.set);
      if (m.pown && !o[k]) return false;
      if (!pq) return true;
      return [p.id, set?.name, set?.date?.slice(0, 4), versionLabel(k), p.artist, RARITY[p.rarity]].some((y) => y && String(y).toLowerCase().includes(pq));
    };
    const filtered = keys.filter(match);
    const lim = m.lim || (pq || m.pown ? 60 : 12);
    const shown = filtered.slice(0, lim);
    const sel = m.key || c.def;
    const p = F.db.printing(sel);
    const bs = F.user.binders, tb = bs.find((b) => b.id === m.binderId) || target();
    return `<div class="mdetail">${img(p, c.name, { back: !!m.back, play: true })}</div>
      ${p?.back ? `<div class="row"><span class="grow"></span><button class="txt" data-act="fFlip">${m.back ? "Show front" : "Show back"}</button></div>` : ""}
      <div class="dname"><h2 class="m0">${esc(c.name)}${c.pitch ? ` ${pitchIcon(c.pitch)}` : ""}</h2>
      <div class="muted">${esc(c.type)}${stats(c) ? " · " + esc(stats(c)) : ""}</div></div>
      ${c.text ? `<p class="otext">${esc(c.text.replace(/\{(\w)\}/g, (_, k) => ({ r: "(resource)", p: "(power)", d: "(defense)", i: "(intellect)", h: "(life)" }[k] || "")))}</p>` : ""}
      ${x.wishRow(sel)}
      <h3>Printings (${keys.length})</h3>
      ${keys.length > 6 ? `<input type="search" id="fPrintQ" placeholder="Search set, number, artist or version (e.g. cold foil)" value="${esc(m.pq || "")}" data-input="fPrintQ" autocomplete="off">
        <div class="row mt6"><button class="chip ${m.pown ? "on" : ""}" data-act="fPrintOwned">Owned only</button><span class="muted grow">${shown.length} shown</span></div>` : ""}
      <div class="prints">${shown.map((k) => {
        const q = F.db.printing(k), set = F.db.set.get(q.set), v = versionLabel(k);
        return `<div class="prow ${k === sel ? "on" : ""}">
          <div class="pthumb" data-act="fPrint" data-k="${esc(k)}">${img(q, c.name)}</div>
          <div class="pinfo"><div data-act="fPrint" data-k="${esc(k)}"><b>${esc(set?.name || q.set)}</b>
            <div class="set">${esc(q.id)} · ${esc(RARITY[q.rarity] || q.rarity)}${set?.date ? " · " + esc(set.date.slice(0, 4)) : ""}</div>
            ${v ? `<div class="small">${esc(v)}</div>` : ""}</div>
            <div class="fin"><span class="small grow">${S.prefs.prices ? fmt(pv(k)) : ""}</span>
              <span class="step"><button data-act="fOwn" data-id="${esc(k)}" data-d="-1" aria-label="Remove one">${ICON.minus}</button><b>${o[k] || 0}</b><button data-act="fOwn" data-id="${esc(k)}" data-d="1" aria-label="Add one">${ICON.plus}</button></span></div>
          </div></div>`;
      }).join("") || `<p class="muted">No printings match.</p>`}</div>
      ${filtered.length > shown.length ? `<button class="btn sec" data-act="fAll">Show more (${filtered.length - shown.length} left)</button>` : ""}
      ${m.deckKey && deck() ? (() => {
        const cur = F.db.printing(m.deckKey), isHero = deck().hero === m.deckKey;
        return `<div class="panel"><b>In this deck${isHero ? " (hero)" : ""}:</b> ${esc(F.db.set.get(cur.set)?.name || cur.set)} ${esc(cur.id)}${versionLabel(m.deckKey) ? " · " + esc(versionLabel(m.deckKey)) : ""}
          <div class="row wrap mt6">${sel !== m.deckKey ? `<button class="btn sec" data-act="fDeckUsePrint" data-k="${esc(sel)}">Use the printing shown</button>` : ""}
          ${isHero ? "" : `<button class="btn sec" data-act="fDeckRemove">Remove from deck</button>`}</div>
          <p class="small m4">Tap another printing above to pick it, then "Use the printing shown".</p></div>`;
      })() : ""}
      ${x.gradedPanel()}
      <div class="row wrap mt10"><span class="muted">Add and remove in:</span>
        <select data-change="fDetailBinder" aria-label="Binder">${bs.map((b) => `<option value="${b.id}" ${b.id === tb?.id ? "selected" : ""}>${esc(b.name)}</option>`).join("") || `<option>My collection (new)</option>`}</select></div>
      <div class="actions">${cardLinks("fab", c.name, p.tcg)}
        <button class="btn" data-act="closeModal">Close</button></div>`;
  }

  // ---------------------------------------------------------- binders

  /** The binder covers of the Binders tab; All my binders shows the same ones (act and attrs say what a tap does there). */
  function binderList(act = "fOpenBinder", attrs = "", del = "") {
    return F.user.binders.map((b) => {
      const v = value(b.slots);
      recordValue(GAME, b.id, valueIn(b.slots, 0), valueIn(b.slots, 1));
      const pages = Math.max(1, Math.ceil(layoutSlots(b.slots, b.sort, F.db).length / 9));
      const first = [...b.slots].sort((p, q) => p.pos - q.pos).slice(0, 3);
      const t = rowTools(b, del, esc);
      return `<div class="list-item binder-item${coverClass(b)}${t.cls}" data-act="${act}" data-id="${b.id}"${attrs}>${t.del}
        <div class="row w120 bfan">${first.map((s) => `<div class="grow">${slotImg(s.id)}</div>`).join("")}</div>
        <div class="grow"><div class="t">${esc(b.name)}${b.trade ? ` <span class="chip">Trade</span>` : ""}</div>
        <div class="muted">${plural(b.slots.reduce((a, s) => a + s.qty, 0), "card")} · ${plural(pages, "page")}</div><div class="ok stat">~${fmt(v)}</div></div>${t.dots}</div>`;
    }).join("") || `<p class="muted">No binders yet.</p>`;
  }
  function tabBinders() {
    return `${x.startPanel(F.user, "fWelcome")}<div class="row bhead"><h2 class="grow">Binders</h2><button class="btn sec" data-act="openCollection">Collection</button></div>${F.user.binders.length ? listTip("binder", S) : ""}<div id="binderlist">${binderList("fOpenBinder", "", "fBinderDelete")}</div>${x.wishSection()}
    <button class="fab" data-act="fNewBinderMenu">+ New binder</button>`;
  }


  function viewBinder() {
    const b = F.user.binders.find((y) => y.id === S.view.id);
    if (!b) { S.view = null; return tabBinders(); }
    const v = value(b.slots);
    recordValue(GAME, b.id, valueIn(b.slots, 0), valueIn(b.slots, 1));
    const cells = layoutSlots(b.slots, b.sort, F.db);
    const pages = Math.max(1, Math.ceil(cells.length / 9));
    S.view.pages = pages;
    const page = Math.min(S.view.page || 0, pages - 1);
    const cols = S.view.pitch || [];
    let html = `<div class="row mt6"><button class="icon" data-act="back" aria-label="Back"><svg class="ic" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 12H5"/><path d="M11.5 18.5L5 12l6.5-6.5"/></svg></button>
        <div class="grow"><h2 class="m0">${esc(b.name)}</h2><div class="muted">${plural(b.slots.reduce((a, s) => a + s.qty, 0), "card")} · ~${fmt(v)}</div></div>
        <button class="icon" data-act="fBinderMenu" aria-label="Binder options">${ICON.more}</button></div>
      ${valueChart(GAME, b.id)}
      ${binderControls({ p: "f", view: S.view, sorts: SORT_MODES, sort: b.sort, price: priceSwitch(), circles: pitchFilter(cols, "fBinderPitch"), scan: x.scanIcon,
        menus: () => menusFor(menus(), FITS, b.slots.map((s) => ({ card: F.db.cardOf(s.id), print: F.db.printing(s.id) })).filter((y) => y.card), S.view.f, F.db) })}`;
    const q = (S.view.q || "").trim().toLowerCase();
    if (q || cols.length || menusOn(S.view.f)) {
      const hits = [...b.slots].sort((p, r) => p.pos - r.pos).filter((s) => { const p = F.db.printing(s.id), c = p?.card; return c && menusFit(FITS, S.view.f, c, [p], F.db) && pitchOk(c, cols) && (!q || c.lname.includes(q) || c.ltype.includes(q) || p.id.toLowerCase() === q.replace(/\s+/g, "")); });
      const pageOf = (s) => Math.floor(cells.indexOf(s) / 9) + 1;
      return html + `<p class="muted">${plural(hits.reduce((a, s) => a + s.qty, 0), "card")} found</p><div class="grid">${hits.map((s) => {
        const c = F.db.cardOf(s.id);
        return `<div class="tile" data-act="fOpenSlot" data-id="${esc(s.id)}"><div class="rel">${slotImg(s.id)}${s.qty > 1 ? `<span class="mqty">x${s.qty}</span>` : ""}${gradeTag(s)}${badge(s.id)}</div><div class="nm">${esc(c.name)}${dot(c)} · page ${pageOf(s)}</div></div>`;
      }).join("") || `<p class="muted">No cards in this binder match.</p>`}</div>`;
    }
    if (!b.slots.length) return html + `<p class="muted">This binder is empty. Tap + Add cards at the top to fill it.</p>`;
    html += `${x.dragTip()}<div class="pager" id="pager">`;
    for (let p = 0; p < pages; p++) {
      const pc = cells.slice(p * 9, p * 9 + 9);
      const first = pc.find(Boolean);
      html += `<div class="page">${b.sort === "CLASS" && first ? `<div class="group-label">${esc(classGroup(F.db.cardOf(first.id)))}</div>` : ""}<div class="pocket-grid">`;
      for (let i = 0; i < 9; i++) {
        const s = pc[i];
        html += `<div class="pocket" data-cell="${p * 9 + i}">${s ? `<div data-act="fOpenSlot" data-id="${esc(s.id)}">${slotImg(s.id)}${s.qty > 1 ? `<span class="mqty">x${s.qty}</span>` : ""}${gradeTag(s)}${badge(s.id)}</div>` : ""}</div>`;
      }
      html += `</div></div>`;
    }
    html += `</div><div class="pdots">${Array.from({ length: pages }, (_, i) => `<i class="${i === page ? "on" : ""}"></i>`).join("")}</div>`;
    queueMicrotask(() => x.showPage(page));
    return html;
  }

  // ---------------------------------------------------------- decks (Classic Constructed, Blitz, Silver Age)

  const deck = () => F.user.decks.find((d) => d.id === S.view?.id);
  const editDeck = (id, fn) => commit({ ...F.user, decks: F.user.decks.map((d) => (d.id === id ? fn(d) : d)) });
  /** Copies of a card in a deck and its sideboard together (the format's copy limit covers both). */
  const copiesIn = (d, c) => [...Object.entries(d.cards), ...Object.entries(d.side || {})].filter(([k]) => F.db.cardOf(k)?.i === c.i).reduce((a, [, n]) => a + n, 0);
  const sizeText = (d) => { const f = FORMATS[d.format], { deck: n, pool } = deckCounts(d, F.db); return `${n}/${f.exact || f.min + "+"}${f.exact && n > f.exact ? ` (play ${f.exact} each game)` : ""} · ${pool}/${f.pool} with weapons, equipment${d.side && Object.keys(d.side).length ? " and sideboard" : ""}`; };

  function tabDecks() {
    const tip = F.user.decks.length ? listTip("deck", S) : "";
    const own = ownedByCard(F.user, F.db);
    // search and filters, as on the Star Wars deck list
    const f = F.dq ||= { q: "", tags: new Set(), status: null, filters: false };
    const tagsOf = (d) => new Set((d.hero && F.db.cardOf(d.hero)?.classes) || []), missOf = (d) => deckNeeds(d, F.db, own).reduce((a, y) => a + y.missing, 0), q = f.q.trim().toLowerCase();
    const filtering = !!(q || f.tags.size || f.status || f.fmt);
    const shown = F.user.decks.filter((d) => {
      if (q && ![d.name, d.hero && F.db.cardOf(d.hero)?.name].some((n) => n && n.toLowerCase().includes(q))) return false;
      if (f.tags.size) { const t = tagsOf(d); if ([...f.tags].some((k) => !t.has(k))) return false; }
      if (f.fmt && d.format !== f.fmt) return false;
      if (f.status) { const m = missOf(d); if (f.status === "complete" ? m : !m) return false; }
      return true;
    });
    const allTags = [...new Set(F.user.decks.flatMap((d) => (d.hero && F.db.cardOf(d.hero)?.classes) || []))].sort();
    const search = F.user.decks.length ? `<div class="row my8"><input type="search" placeholder="Search decks and heroes" value="${esc(f.q)}" data-input="fDecksQ" autocomplete="off"><button class="txt" data-act="fDeckFilters">${f.tags.size || f.status || f.fmt ? "Filters •" : "Filters"}</button></div>
    ${f.filters ? `<div class="chips">${[["complete", "Complete"], ["missing", "Missing cards"]].map(([k, v]) => `<button class="chip ${f.status === k ? "on" : ""}" data-act="fDeckStatus" data-k="${k}">${v}</button>`).join("")}${formatChips(FORMATS, f)}${allTags.map((k) => `<button class="chip ${f.tags.has(k) ? "on" : ""}" data-act="fDeckTag" data-k="${esc(k)}">${esc(k)}</button>`).join("")}</div>` : ""}
    ${filtering ? `<p class="muted">${shown.length} of ${F.user.decks.length} ${F.user.decks.length === 1 ? "deck" : "decks"}. Clear the filters to move decks.</p>` : ""}` : "";
    return `<h2>Decks</h2>${tip}${search}<div id="decklist">${shown.map((d) => {
      const hero = d.hero && F.db.cardOf(d.hero), issues = deckIssues(d, F.db).length;
      const miss = deckNeeds(d, F.db, own).reduce((a, y) => a + y.missing, 0);
      return `<div class="list-item deck-item swipe-row" data-act="fOpenDeck" data-id="${d.id}"><button class="swipe-del" data-act="fDeleteDeckNow" data-id="${d.id}" aria-label="Delete ${esc(d.name)}">Delete</button>
        ${hero ? plainBg(d.hero) : ""}<div class="lead">${hero ? plainImg(d.hero) : `<div class="mimg"><span class="alt">No hero</span></div>`}</div>
        <div class="grow"><div class="t">${esc(d.name)}</div><div class="muted">${esc(FORMATS[d.format].name)} · ${esc(hero?.name || "No hero yet")}</div>
        <div class="stat">${plural(esc(sizeText(d).split(" · ")[0]), "card")}${miss ? ` · <span class="bad">Missing ${miss}</span>` : ` · <span class="ok">All owned</span>`}${issues ? ` · <span class="warn">${plural(issues, "issue")}</span>` : ""}</div></div>${filtering ? "" : `<div class="handle" data-drag="${d.id}" aria-label="Move deck">${ICON.grip}</div>`}</div>`;
    }).join("") || (filtering ? `<p class="muted">No decks match these filters.</p>` : `<p class="muted">No decks yet. Make one by choosing a format and a hero, add a starting deck, or import a deck list from Fabrary or any "3x Card name (red)" list.</p>`)}</div>
    <button class="fab" data-act="fNewDeckMenu">+ New deck</button>`;
  }

  function viewDeck() {
    const d = deck();
    if (!d) { S.view = null; return tabDecks(); }
    const f = FORMATS[d.format], hero = d.hero && F.db.cardOf(d.hero), own = ownedByCard(F.user, F.db);
    const needs = deckNeeds(d, F.db, own), missOf = new Map(needs.map((y) => [y.c.i, y.missing]));
    const miss = needs.reduce((a, y) => a + y.missing, 0), issues = deckIssues(d, F.db);
    const rows = Object.entries(d.cards).map(([k, n]) => ({ k, n, c: F.db.cardOf(k) })).filter((y) => y.c).sort((a, b) => a.c.name.localeCompare(b.c.name));
    const sideRows = Object.entries(d.side || {}).map(([k, n]) => ({ k, n, c: F.db.cardOf(k), side: true })).filter((y) => y.c).sort((a, b) => a.c.name.localeCompare(b.c.name));
    const sideN = sideRows.reduce((a, y) => a + y.n, 0);
    const groups = [["Weapons and equipment", rows.filter((y) => isArena(y.c))], ...[1, 2, 3, 0].map((p) => [p ? `${PITCH_NAMES[p]} (pitch ${p})` : "No pitch", rows.filter((y) => !isArena(y.c) && y.c.pitch === p)])].filter(([, r]) => r.length);
    const val = value([...(d.hero ? [{ id: d.hero, qty: 1 }] : []), ...rows.map((y) => ({ id: y.k, qty: y.n })), ...sideRows.map((y) => ({ id: y.k, qty: y.n }))]);
    const vis = S.prefs.fVisual;
    // counts by pitch and by kind, and the cost curve of the cards you play (weapons and equipment left out)
    const play = rows.filter((y) => !isArena(y.c)), cnt = (fn) => play.reduce((a, y) => a + (fn(y.c) ? y.n : 0), 0);
    const pitchLine = [1, 2, 3].map((p) => [PITCH_NAMES[p], cnt((c) => c.pitch === p)]).filter(([, n]) => n).map(([nm, n]) => `${nm} ${n}`).join(" · ");
    const kindLine = [["Attack actions", "Attack action"], ["Non-attack actions", "Non-attack action"], ["Instants", "Instant"], ["Attack reactions", "Attack reaction"], ["Defense reactions", "Defense reaction"]]
      .map(([nm, t]) => [nm, cnt((c) => TYPES[t](c.ltype))]).filter(([, n]) => n).map(([nm, n]) => `${nm} ${n}`).join(" · ");
    const arena = rows.filter((y) => isArena(y.c)).reduce((a, y) => a + y.n, 0);
    const curve = Array(8).fill(0);
    for (const { c, n } of play) { const v = Number(c.cost); if (c.cost !== "" && c.cost != null && Number.isFinite(v)) curve[Math.min(7, Math.max(0, Math.floor(v)))] += n; }
    const cmax = Math.max(1, ...curve);
    return `<div class="row mt6"><button class="icon" data-act="back" aria-label="Back"><svg class="ic" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 12H5"/><path d="M11.5 18.5L5 12l6.5-6.5"/></svg></button>
        <span class="grow"></span><button class="icon" data-act="fDeckMenu" aria-label="Deck options">${ICON.more}</button></div>
      ${deckHead(d.name)}
      <div class="row mt8"><div class="w120" ${hero ? `data-act="fOpenDeckCard" data-k="${esc(d.hero)}"` : ""}>${hero ? slotImg(d.hero) : `<div class="mimg"><span class="alt">No hero</span></div>`}</div>
        <div class="grow"><div class="muted">${esc(f.name)}${hero ? ` · ${esc(hero.name)}` : ""}</div>
          ${hero ? `<div class="small">${esc([hero.life && `life ${hero.life}`, hero.intellect && `intellect ${hero.intellect}`].filter(Boolean).join(" · "))}</div>` : ""}
          <button class="txt" data-act="fPickHero">${hero ? "Change hero" : "Choose a hero"}</button><br>
          <button class="txt" data-act="fDeckFormat">Change format</button></div></div>
      <div class="row wrap mt8"><b class="${issues.some((i) => /cards;|at most \d+$/.test(i)) ? "warn" : "ok"}">${esc(sizeText(d))}</b></div>
      ${tiles([miss ? { label: "Missing ›", value: String(miss), cls: "bad", act: "fShowMissing" } : { label: "Owned", value: String(needs.reduce((a, y) => a + y.n, 0) - miss), cls: "ok" }, { label: "Value", value: "~" + fmt(val), wide: true }])}
      <div class="row wrap mt6"><span class="grow"></span><button class="btn sec" data-act="addMissing">+ Add to collection</button></div>
      ${issues.length ? `<div class="issues">${issues.slice(0, 25).map((i) => "⚠ " + esc(i)).join("<br>")}${issues.length > 25 ? `<br>…and ${issues.length - 25} more` : ""}</div>` : `<p class="ok">✓ Follows the ${esc(f.name)} rules.</p>`}
      ${play.length ? `<p class="stat">${esc(pitchLine)}${arena ? ` · Weapons and equipment ${arena}` : ""}</p>
      ${kindLine ? `<p class="stat">${esc(kindLine)}</p>` : ""}
      <div class="muted">Cost curve (weapons and equipment left out)</div>
      <div class="curve">${curve.map((n, i) => `<div>${n || ""}<div class="bar" data-h="${Math.round((n / cmax) * 80)}"></div>${i === 7 ? "7+" : i}</div>`).join("")}</div>` : ""}
      <div class="row wrap mseg"><div class="seg"><button class="${vis ? "" : "on"}" data-act="fDeckVisual" data-v="0">List</button><button class="${vis ? "on" : ""}" data-act="fDeckVisual" data-v="1">Visual</button></div>
        ${ICON.bling}${priceSwitch()}<span class="grow"></span><button class="txt" data-act="fGear">Weapons &amp; equipment</button><button class="txt" data-act="fDeckAdd">+ Add cards</button></div>
      ${groups.map(([g, r]) => `<h3>${esc(g)} (${r.reduce((a, y) => a + y.n, 0)})</h3>${cardsHtml(r)}`).join("") || `<p class="muted">No cards yet. Use + Add cards, or import a deck list from the Decks tab.</p>`}
      <div class="row mt10"><h3 class="grow">Sideboard (${sideN})</h3><button class="txt" data-act="fDeckAdd" data-side="1">+ Add</button></div>
      ${sideN ? cardsHtml(sideRows) : `<p class="muted">Cards you can swap in between games. They count toward the ${f.pool}-card pool.</p>`}`;
    function cardsHtml(r) { return vis
        ? `<div class="spoiler">${r.map(({ k, n, c, side }) => { const m = missOf.get(c.i) || 0; return `<div data-act="fOpenDeckCard" data-k="${esc(k)}"><div class="rel">${fan(k, n)}${n > 1 ? `<span class="mqty">x${n}</span>` : ""}${badge(k)}</div>${m ? `<div class="bad stat">missing ${m}</div>` : ""}</div>`; }).join("")}</div>`
        : r.map(({ k, n, c, side }) => { const m = missOf.get(c.i) || 0; return `<div class="drow"><span class="nm" data-act="fOpenDeckCard" data-k="${esc(k)}">${esc(c.name)}${dot(c)}${m ? ` <span class="bad stat">missing ${m}</span>` : ""}</span>
          ${S.prefs.prices ? `<span class="rprice">${fmt(pv(k))}</span>` : ""}
          <button class="icon" data-act="fDeckCount" data-k="${esc(k)}" data-side="${side ? 1 : 0}" data-d="-1" aria-label="One less">${ICON.minus}</button><b>${n}</b><button class="icon" data-act="fDeckCount" data-k="${esc(k)}" data-side="${side ? 1 : 0}" data-d="1" aria-label="One more">${ICON.plus}</button></div>`; }).join(""); }
  }

  /** Search for a deck: heroes for the format, or cards that fit the hero and are legal in the format. */
  function modalPick(m) {
    const q = (m.q || "").trim().toLowerCase();
    const d = F.user.decks.find((y) => y.id === m.deckId);
    const fmt = d?.format || m.format || "cc", f = FORMATS[fmt];
    const hero = d?.hero && F.db.cardOf(d.hero);
    const ok = (c) => (m.mode === "hero" ? c.hero && c.young === f.young && legalIn(c, fmt) : !c.hero && !/\btoken\b/.test(c.ltype) && legalIn(c, fmt) && fitsHero(hero, c));
    const pitch = m.pitch || [];
    const rank = (c) => (c.lname === q ? 0 : c.lname.startsWith(q) ? 1 : c.lname.includes(q) ? 2 : 3);
    const list = F.db.cards.filter((c) => ok(c) && pitchOk(c, pitch) && (!q || c.lname.includes(q) || c.ltype.includes(q) || (m.mode === "add" && c.ltext.includes(q))))
      .map((c) => [rank(c), c]).sort((a, b) => a[0] - b[0]).slice(0, m.mode === "hero" ? 200 : 80).map((y) => y[1]);
    const inDeck = (c) => (d ? Object.entries(d.cards).filter(([k]) => F.db.cardOf(k)?.i === c.i).reduce((a, [, n]) => a + n, 0) : 0);
    const title = m.mode === "hero" ? `Choose ${f.young ? "a young" : "an adult"} hero (${f.name})` : m.side ? "Add to the sideboard" : "Add cards";
    const hint = m.mode === "hero" ? "Heroes legal in this format." : `Only cards legal in ${f.name} that fit ${hero ? hero.name + "'s class and talent (and Generic)" : "any hero"}. Tap a card to add one.`;
    return `<h2>${esc(title)}</h2><p class="muted">${esc(hint)}</p>
      <input type="search" id="fPickQ" placeholder="Search name, type${m.mode === "add" ? " or rules text" : ""}" value="${esc(m.q || "")}" data-input="fPickQ" autocomplete="off">
      ${m.mode === "add" ? pitchFilter(pitch, "fPickPitch", "mt6") : ""}
      <div class="${m.mode === "hero" ? "grid mt8" : "mt8"}">${list.map((c) => m.mode === "hero"
        ? `<div class="tile" data-act="fPickGo" data-c="${c.i}"><div class="rel">${cardImg(c)}</div><div class="nm">${esc(c.name)}</div></div>`
        : `<div class="drow" data-act="fPickGo" data-c="${c.i}"><span class="nm">${esc(c.name)}${dot(c)} <span class="set">${esc(c.type)}</span></span>${inDeck(c) ? `<b>${inDeck(c)}</b>` : ""}</div>`).join("") || `<p class="muted">No cards found.</p>`}</div>
      <div class="actions"><button class="btn sec" data-act="closeModal">Done</button></div>`;
  }

  /** Equipment slot or "Weapon" for an arena card. */
  const slotOf = (c) => {
    const sub = (c.type.split(" - ")[1] || "") + " " + c.type;
    if (/\bweapon\b/i.test(c.type.split(" - ")[0])) return "Weapon";
    for (const k of ["Head", "Chest", "Arms", "Legs"]) if (new RegExp(`\\b${k}\\b`, "i").test(sub)) return k;
    if (/off-hand|quiver/i.test(sub)) return "Off-hand";
    return "Other";
  };
  const SLOTS = ["Weapon", "Head", "Chest", "Arms", "Legs", "Off-hand", "Other"];
  /** The weapons and equipment step: everything the hero can use in this format, by slot, the ones you own first. */
  function modalGear(m) {
    const d = F.user.decks.find((y) => y.id === m.deckId);
    if (!d) return "";
    const hero = d.hero && F.db.cardOf(d.hero), own = ownedByCard(F.user, F.db);
    const inDeck = new Map(Object.entries(d.cards).map(([k, n]) => [F.db.cardOf(k)?.i, n]));
    const all = F.db.cards.filter((c) => isArena(c) && legalIn(c, d.format) && fitsHero(hero, c));
    const by = SLOTS.map((sl) => [sl, all.filter((c) => slotOf(c) === sl).sort((a, b) => (inDeck.has(b.i) - inDeck.has(a.i)) || (!!own.get(b.i) - !!own.get(a.i)) || (a.classes[0] === "Generic") - (b.classes[0] === "Generic") || a.name.localeCompare(b.name))]).filter(([, r]) => r.length);
    const chosen = all.filter((c) => inDeck.has(c.i)).reduce((a, c) => a + inDeck.get(c.i), 0);
    return `<h2>Weapons and equipment</h2>
      <p class="muted">${hero ? `For ${esc(hero.name)}: only what fits ${hero.young ? "this young hero" : "this hero"} in ${esc(FORMATS[d.format].name)}.` : "Choose a hero first to see only what fits."} Tap to add, tap again to add a second copy of a one-handed weapon or to take it out. Cards you own come first.</p>
      <p class="stat"><b>${chosen}</b> chosen</p>
      ${by.map(([sl, r]) => `<h3>${sl === "Off-hand" ? "Off-hand and quiver" : sl} (${r.length})</h3><div class="grid gear">${r.slice(0, m.more?.[sl] ? 400 : 12).map((c) => {
        const n = inDeck.get(c.i) || 0;
        return `<div class="tile ${n ? "picked" : ""}" data-act="fGearTap" data-c="${c.i}"><div class="rel">${cardImg(c)}${n ? `<span class="mqty">${n > 1 ? "x" + n : "✓"}</span>` : ""}</div><div class="nm">${esc(c.name)}${own.get(c.i) ? ` · <span class="ok">own</span>` : ""}</div></div>`;
      }).join("")}</div>${r.length > 12 && !m.more?.[sl] ? `<button class="btn sec" data-act="fGearMore" data-s="${sl}">Show all ${r.length}</button>` : ""}`).join("") || `<p class="muted">Nothing fits this hero in this format.</p>`}
      <div class="actions"><button class="btn" data-act="closeModal">Done</button></div>`;
  }

  function modalDeckImport(m) {
    const r = m.result, hero = r?.hero && F.db.cardOf(r.hero);
    const count = r ? Object.values(r.cards).reduce((a, n) => a + n, 0) : 0;
    return `<h2>Import a deck</h2>
      ${x.importTiles(m, "fDeckFile", ".txt,.csv,.json,text/plain,text/csv,application/json", true)}
      ${x.pasteOpen(m, true) ? `<div class="mt8"><textarea id="importText" placeholder="Hero: Dorinthea Ironsong&#10;Format: Classic Constructed&#10;1x Dawnblade&#10;3x Snatch (red)">${esc(m.paste || "")}</textarea>
        <p class="small muted mt6">Paste a deck list or choose a file: Fabrary's text export, lines like "3x Snatch (red)", or The Collector's own .txt, .csv and .json downloads. Put the hero on a "Hero: …" line or as a "1x" line; the format comes from a "Format: …" line or the hero.</p>
        <button class="btn sec mt6" data-act="fDeckRead">Read the list</button></div>` : ""}
            ${x.linkBox(m, "fab", "importText", "fDeckRead")}
      ${m.error ? `<p class="bad">${esc(m.error)}</p>` : ""}
      ${r ? `<div class="panel mt8"><b>${plural(count, "card")}</b> · ${esc(FORMATS[r.format || "cc"].name)} · hero: ${hero ? esc(hero.name) : `<span class="warn">none found (choose it after importing)</span>`}
          ${r.unmatched.length ? `<div class="small mt6 bad">Not found (skipped): ${r.unmatched.slice(0, 40).map((u) => esc(u.label) + (u.count > 1 ? ` ×${u.count}` : "")).join(", ")}</div>` : ""}</div>
        <input type="text" id="deckName" maxlength="60" value="${esc(m.name || r.name || hero?.name || "Imported deck")}" class="mt8">
        <div class="actions"><button class="btn sec" data-act="closeModal">Cancel</button><button class="btn" data-act="fDeckImportGo">Create deck</button></div>`
      : `<div class="actions"><button class="btn sec" data-act="closeModal">Cancel</button></div>`}`;
  }

  function modalMissing(m) {
    const d = F.user.decks.find((y) => y.id === m.deckId);
    const list = deckNeeds(d, F.db, ownedByCard(F.user, F.db)).filter((y) => y.missing).sort((a, b) => a.c.name.localeCompare(b.c.name));
    return `<h2>Missing cards (${list.reduce((a, y) => a + y.missing, 0)})</h2><p class="muted">Any printing you own of the same card and colour counts.</p>
      ${list.map((y) => `<div class="drow"><b class="bad">${y.missing}x</b><span class="nm" data-act="fOpenDeckCard" data-k="${esc(y.key)}">${esc(y.c.name)}${dot(y.c)}</span></div>`).join("")}
      <div class="actions"><button class="btn sec" data-act="fCopyMissing">Copy as list</button><button class="btn" data-act="closeModal">Close</button></div>`;
  }

  // ---------------------------------------------------------- backup page

  function viewBackup() {
    const v = S.view;
    return `<div class="row mt6"><button class="icon" data-act="back" aria-label="Back"><svg class="ic" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 12H5"/><path d="M11.5 18.5L5 12l6.5-6.5"/></svg></button><h2 class="m0">Flesh and Blood backup &amp; restore</h2></div>
      <div class="panel"><h3 class="mt0">Export backup</h3>
        <p class="muted">Saves your Flesh and Blood binders and decks to one file (each game has its own backup). Add a password to encrypt it (AES-256). Without the password the file can't be opened, so keep it safe.</p>
        <input type="password" id="pw1" placeholder="Password (optional)" autocomplete="new-password" data-input="pw">
        <input type="password" id="pw2" placeholder="Password again" autocomplete="new-password" data-input="pw" class="mt6">
        <p class="muted" id="pwmsg"></p>
        <button class="btn" data-act="fExport" id="expbtn">Export backup</button></div>
      <div class="panel"><h3 class="mt0">Import backup</h3>
        <p class="muted">Replaces your Flesh and Blood binders and decks with the backup. Your current data is kept as an earlier version first.</p>
        <label class="btn sec u-if">Choose backup file<input type="file" accept=".json,application/json,text/plain" hidden data-change="fBackupFile"></label>
        ${v.opened ? `<p>Encrypted backup from ${esc(store.fmtTime(v.opened.created))}. Enter its password.</p>
          <input type="password" id="bkpw" placeholder="Backup password" autocomplete="current-password">
          <div class="row mt8"><button class="btn" data-act="fOpenEncrypted">Open</button><button class="txt" data-act="cancelOpen">Cancel</button></div>` : ""}</div>
      <div class="panel"><h3 class="mt0">Earlier versions</h3>
        <p class="muted">Kept automatically once a day and before deleting or importing. The last 10 are kept.</p>
        <div id="snaps"><p class="muted">Loading…</p></div></div>
      <p class="small">Your data stays in this browser on this device. Add The Collector to your Home Screen so the browser keeps it, and export a backup now and then.</p>`;
  }
  async function fillSnapshots() {
    const el = $("#snaps"); if (!el) return;
    const list = await store.listSnapshots(GAME);
    F.snaps = list;
    el.innerHTML = list.length ? list.map((s, i) => `<div class="drow"><span class="grow">${esc(store.fmtTime(s.time))}<br><span class="set">${esc(s.reason)}</span></span><button class="txt" data-act="fRestoreSnap" data-i="${i}">Restore</button></div>`).join("") : `<p class="muted">None yet.</p>`;
  }
  function previewBackup(text) {
    try { const u = decodeFab(text); S.modal = { kind: "fBackupPreview", user: u, s: checkFab(u, F.db) }; renderModal(); }
    catch (e) { toast(e.message); }
  }

  // ---------------------------------------------------------- main


  // ---------------------------------------------------------- shop

  /** Cards missing to build all the chosen decks at the same time (any printing you own counts). */
  function shopNeeds(decks) {
    const own = ownedByCard(F.user, F.db), by = new Map();
    for (const d of decks) for (const y of deckNeeds(d, F.db, new Map())) { const e = by.get(y.c.i) || { c: y.c, key: y.key, n: 0 }; e.n += y.n; by.set(y.c.i, e); }
    return [...by.values()].map((e) => { const o = Math.min(e.n, own.get(e.c.i) || 0); return { ...e, owned: o, missing: e.n - o }; })
      .filter((e) => e.missing).sort((a, b) => a.c.name.localeCompare(b.c.name) || (a.c.pitch || 0) - (b.c.pitch || 0));
  }

  function tabShop() {
    if (!F.shop) F.shop = new Set(F.user.decks.map((d) => d.id));
    const decks = F.user.decks.filter((d) => F.shop.has(d.id)), needs = shopNeeds(decks);
    return `<h2>Shopping list</h2><p class="muted">Cards missing to build all selected decks at the same time. Any printing or finish you own counts.</p>
      ${F.user.decks.length ? `<div class="chips">${F.user.decks.map((d) => `<button class="chip ${F.shop.has(d.id) ? "on" : ""}" data-act="fShopDeck" data-id="${d.id}">${esc(d.name)}</button>`).join("")}</div>` : `<p class="muted">No decks yet. Make one in the Decks tab.</p>`}
      ${shopPanel("fab", { count: plural(needs.reduce((a, y) => a + y.missing, 0), "card"), total: bothTotals(needs.map((y) => ({ n: y.missing, price: F.db.price(y.key) })), money), prices: "Prices of the printing each deck uses (Cardmarket € and TCGplayer $).", copy: "fCopyWants", none: !needs.length })}
      ${needs.map((x) => `<div class="drow"><b class="bad">${x.missing}x</b><span class="nm" data-act="fOpenDeckCard" data-k="${esc(x.key)}">${esc(x.c.name)}${dot(x.c)}<br><span class="set">own ${x.owned} of ${x.n}</span></span>${priceCell(F.db.price(x.key), money)}</div>`).join("") || (decks.length ? `<p class="ok">You own everything these decks need.</p>` : "")}
      ${blingPanel(bling.toGet(decks).map(({ key, n }) => ({ n, name: nameOf(F.db.cardOf(key)), line: `${bling.short(key)} · ${bling.where(key)}`, price: F.db.price(key), attrs: `data-act="fOpenDeckCard" data-k="${esc(key)}"` })), { esc, money, plural })}`;
  }

  function main() {
    if (F.err) return `<div class="loading"><p>${esc(F.err)}</p><button class="btn" data-act="retryLoad">Try again</button></div>`;
    if (!F.db || !F.user) { load(); return `<p class="loading">Loading Flesh and Blood cards…</p>`; }
    if (S.view) return ({ binder: viewBinder, backup: viewBackup, deck: viewDeck }[S.view.type] || tabCards)();
    return ({ cards: tabCards, binders: tabBinders, decks: tabDecks, shop: tabShop }[S.tab] || tabCards)();
  }

  /** First visit: pick starting decks, and whether you own their cards. */
  function modalWelcome(m) {
    if (!F.db || !F.user) return x.startersLoading(m, FAB_STARTERS, "f", "Flesh and Blood", F.err, FORMATS);
    const rows = FAB_STARTERS.map((s) => { const r = importFabDeck(s.list, F.db); return { s, r, n: Object.values(r.cards).reduce((a, n) => a + n, 0) }; });
    return `<h2>Starting decks</h2>
      <p class="muted">Want to begin with some ready-made Flesh and Blood decks? You can also add them later from Decks, + New deck, Starting decks.</p>
      ${byFormat(rows, FORMATS, ({ s, r, n }) => `<label class="pick"><input type="checkbox" data-act="fWelcomePick" data-id="${esc(s.id)}" ${m.chosen.has(s.id) ? "checked" : ""}>
        <div class="lead">${r.hero ? slotImg(r.hero) : ""}</div>
        <div class="grow"><b>${esc(s.name)}</b><div class="muted">${plural(n, "card")}</div></div></label>`, (y) => y.s)}
      <label class="switch"><input type="checkbox" data-act="fWelcomeOwned" ${m.owned && m.chosen.size ? "checked" : ""} ${m.chosen.size ? "" : "disabled"}>
        <span><b>I own these cards</b><br><span class="muted">Adds the chosen decks' cards to your collection. Leave off to see what's missing.</span></span></label>
      <div class="actions"><button class="btn sec" data-act="closeModal">Not now</button><button class="btn" data-act="fWelcomeGo" ${m.chosen.size ? "" : "disabled"}>${m.chosen.size ? `Add ${plural(m.chosen.size, "deck")}` : "Pick decks above"}</button></div>`;
  }
  const modals = {
    fWelcome: modalWelcome,
    fDetail: modalDetail,
    fPick: modalPick,
    fGear: modalGear,
    fDeckImport: modalDeckImport,
    fMissing: modalMissing,
    fImport: (m) => x.importModal(m, "Flesh and Blood", "fImportFile", "fImportPaste", "fImportTarget", "fImportGo", F.user.binders,
      "CSV with a header (quantity, name, pitch or colour, card id such as WTR158, foiling, edition: Fabrary, TCGplayer and similar), JSON (a list of name, pitch, id, quantity, foiling), The Collector's own .txt, .csv and .json downloads, or a text list like \"3x Snatch (Red)\" or \"1 Snatch (Red) WTR158 Rainbow Foil\". A name without a colour is skipped when the card comes in red, yellow and blue."),
    fBackupPreview: (m) => `<h2>Replace your Flesh and Blood data?</h2><p>The backup has ${m.s.binders} binders with ${plural(m.s.cards, "card")}, and ${m.s.decks} decks.</p>
      <p class="muted">Now you have ${F.user.binders.length} binders and ${F.user.decks.length} decks. They'll be kept as an earlier version you can restore.</p>
      ${m.s.unknown ? `<p class="warn">${plural(m.s.unknown, "card")} aren't in the card data yet; they'll show once the data has them.</p>` : ""}
      <div class="actions"><button class="btn sec" data-act="closeModal">Cancel</button><button class="btn" data-act="fBackupReplace">Replace</button></div>`,
  };

  /** Flesh and Blood cards as a CSV with the usual columns (Quantity, Name, Pitch, card ID, set, foiling, edition), which this app and most trackers import. */
  /** One Flesh and Blood printing as a download row; the pitch goes in the name, "Aether Dart (Red)", as the shops list it. */
  function fabRow(id, qty, section) {
    const c = F.db.cardOf(id); if (!c) return null;
    const p = parseKey(id), [e] = F.db.price(id);
    return { qty, name: c.name + (c.pitch ? ` (${PITCH_NAMES[c.pitch]})` : ""), set: p.set, number: p.id, finish: [EDITIONS[p.edition], FOILS[p.foil] || "Standard"].filter(Boolean).join(" "), price: e, section };
  }
  function fabCsv(binders) {
    const n = new Map();
    for (const b of binders) for (const sl of b.slots) if (F.db.cardOf(sl.id)) n.set(sl.id, (n.get(sl.id) || 0) + sl.qty);
    const rows = [...n].map(([id, q]) => { const c = F.db.cardOf(id), p = parseKey(id), [e] = F.db.price(id); return [q, c.name, c.pitch ? PITCH_NAMES[c.pitch] : "", p.id, p.set, FOILS[p.foil] || "Standard", EDITIONS[p.edition] || "", e != null ? Number(e.toFixed(2)) : ""]; })
      .sort((a, b) => String(a[1]).localeCompare(String(b[1])) || String(a[3]).localeCompare(String(b[3])));
    return toCsv(["Quantity", "Name", "Pitch", "Card ID", "Set", "Foiling", "Edition", "Price EUR"], rows);
  }
  const binder = () => F.user.binders.find((b) => b.id === S.view?.id);
  const editBinder = (id, fn) => commit({ ...F.user, binders: F.user.binders.map((b) => (b.id === id ? (() => { const n = fn(b); return { ...n, slots: sortSlots(n.slots, n.sort, F.db) }; })() : b)) });

  const actions = {
    fPitch: (el) => { const a = F.cards.pitch, k = Number(el.dataset.k), i = a.indexOf(k); i < 0 ? a.push(k) : a.splice(i, 1); F.cards.limit = 60; render(); },
    fBinderPitch: (el) => { const a = S.view.pitch || (S.view.pitch = []), k = Number(el.dataset.k), i = a.indexOf(k); i < 0 ? a.push(k) : a.splice(i, 1); render(); },
    fMore: () => { F.cards.limit += 120; render(); },
    fOpen: (el) => { S.modal = { kind: "fDetail", c: Number(el.dataset.c), binderId: S.view?.type === "binder" ? S.view.id : target()?.id }; renderModal(); },
    fOpenSlot: (el) => {
      const c = F.db.cardOf(el.dataset.id); if (!c) return;
      S.modal = { kind: "fDetail", c: c.i, key: el.dataset.id, binderId: S.view?.type === "binder" ? S.view.id : target()?.id }; renderModal();
    },
    fPrint: (el) => { S.modal.key = el.dataset.k; S.modal.back = false; renderModal(); },
    fFlip: () => { S.modal.back = !S.modal.back; renderModal(); },
    fAll: () => { S.modal.lim = (S.modal.lim || 12) + 60; renderModal(); },
    fPrintOwned: () => { S.modal.pown = !S.modal.pown; renderModal(); },
    fOwn: async (el) => {
      ensureBinder();
      const m = S.modal;
      const bid = F.user.binders.some((b) => b.id === m.binderId) ? m.binderId : target().id;
      m.binderId = bid;
      const id = el.dataset.id, d = Number(el.dataset.d);
      if (d < 0 && !F.user.binders.find((b) => b.id === bid).slots.some((s) => s.id === id)) { toast("None of this printing in that binder"); return; }
      m.key = id;
      await commit(addToBinder(F.user, bid, id, d, F.db));
      renderModal();
    },
    fNewBinderMenu: (el) => openMenu(S.menu?.anchor || el, [["New binder", "fNewBinder"], ["New wish list", "wishNew"], ["Import collection (CSV, JSON, TXT)", "fImport"], ["Export whole collection ›", "fCollectionDlMenu"]]),
    fCollectionDlMenu: () => openMenu(S.menu.anchor, [["‹ Back", "fNewBinderMenu"], ...downloadItems("fDl", 'data-w="all"', [["Spreadsheet with pitch and edition (.csv)", "fCollectionCsv"]])]),
    fBinderDlMenu: () => openMenu(S.menu.anchor, [["‹ Back", "fBinderMenu"], ...downloadItems("fDl", 'data-w="binder"', [["Spreadsheet with pitch and edition (.csv)", "fBinderCsv"]])]),
    fDeckDlMenu: () => openMenu(S.menu.anchor, [["‹ Back", "fDeckMenu"], ...downloadItems("fDl", 'data-w="deck"', [["Fabrary list (.txt)", "fDeckDownload"]])]),
    fDl: (el) => {
      closeMenu();
      const f = el.dataset.f, w = el.dataset.w, date = new Date().toLocaleDateString("en-CA");
      if (w === "deck") {
        const d = deck();
        return download(...listFile(f, d.name, { game: "Flesh and Blood", type: "deck", name: d.name, format: FORMATS[d.format]?.name }, deckRows([["Hero", d.hero ? { [d.hero]: 1 } : {}], ["Deck", d.cards], ["Sideboard", d.side]], fabRow)));
      }
      const bs = w === "all" ? F.user.binders : [binder()];
      download(...listFile(f, w === "all" ? `flesh-and-blood-collection-${date}` : bs[0].name, { game: "Flesh and Blood", type: w === "all" ? "collection" : "binder", name: w === "all" ? "Whole collection" : bs[0].name }, binderRows(bs, fabRow, w === "all")));
    },
    fCollectionCsv: () => { closeMenu(); download(fileName(`flesh-and-blood-collection-${new Date().toLocaleDateString("en-CA")}`, "csv"), fabCsv(F.user.binders), "text/csv"); },
    fBinderCsv: () => { closeMenu(); const b = binder(); download(fileName(b.name, "csv"), fabCsv([b]), "text/csv"); },
    fImport: () => { closeMenu(); S.modal = { kind: "fImport" }; renderModal(); },
    fImportPaste: () => { const t = $("#importText").value; S.modal.paste = t; readImport(t); },
    fImportTarget: (el) => { S.modal.target = el.dataset.id; },
    fImportGo: async () => {
      const m = S.modal, r = m.result, tgt = m.target ?? "new";
      let user = F.user, bid;
      if (tgt === "new" || !user.binders.some((b) => String(b.id) === String(tgt))) {
        const b = { id: newId(), name: x.importName(m, user.binders).used, trade: false, sort: "CLASS", slots: [] };
        user = { ...user, binders: [...user.binders, b] }; bid = b.id;
      } else bid = Number(tgt);
      for (const [id, n] of Object.entries(r.add)) user = addToBinder(user, bid, id, n, F.db);
      closeModal();
      await commit(user, "import collection");
      x.scanned(m);
      toast(`Imported ${plural(Object.values(r.add).reduce((a, n) => a + n, 0), "card")} into ${user.binders.find((b) => b.id === bid)?.name || "your binder"}`);
    },
    fNewBinder: () => { closeMenu(); S.modal = { kind: "prompt", title: "New binder", value: "", trade: false, yes: "Create", then: "fCreateBinder" }; renderModal(); $("#promptIn")?.focus(); },
    fOpenBinder: (el) => { S.view = { type: "binder", id: Number(el.dataset.id), page: 0 }; S.prefs.ftarget = Number(el.dataset.id); render(); },
    fBinderMenu: (el) => { const b = binder(); openMenu(S.menu?.anchor || el, [[b.trade ? "Unmark trade binder" : "Mark as trade binder", "fBinderTrade"], ["Copy card list", "fBinderCopy"], ["Download ›", "fBinderDlMenu"], ["Save for offline", "fBinderOffline"], ["Cover colour", "fBinderCover"], ["Rename", "fBinderRename"], ["Delete binder", "fBinderDelete"]]); },
    fBinderTrade: () => { closeMenu(); editBinder(S.view.id, (b) => ({ ...b, trade: !b.trade })); },
    fBinderCopy: async () => {
      closeMenu();
      const lines = [...binder().slots].sort((p, q) => p.pos - q.pos).map((s) => {
        const p = F.db.printing(s.id), e = pv(s.id), v = versionLabel(s.id);
        return p ? `${s.qty} ${nameOf(p.card)} ${p.id}${v ? ` [${v}]` : ""}${e != null ? ` ~${fmt(e)}` : ""}` : null;
      }).filter(Boolean);
      await copy(lines.join("\n"), "Card list copied");
    },
    fBinderOffline: () => { closeMenu(); const b = binder(); offline.open(fabSpec(`fab:binder:${b.id}`, b.name, b.slots.map((s) => s.id))); },
    fBinderCover: () => { closeMenu(); const b = binder(); S.modal = { kind: "info", title: "Cover colour", html: coverPicker("fSetCover", coverOf(b)) }; renderModal(); },
    fSetCover: (el) => { const c = el.dataset.c; editBinder(S.view.id, (x) => { const n = { ...x }; if (c) n.colour = c; else delete n.colour; return n; }); S.modal = null; renderModal(); },
    fBinderRename: () => { closeMenu(); S.modal = { kind: "prompt", title: "Rename binder", value: binder().name, then: "fRenameBinder" }; renderModal(); },
    fBinderDelete: (el) => { closeMenu(); const id = Number(el?.dataset?.id) || S.view?.id, b = F.user.binders.find((y) => y.id === id); if (!b) return; S.modal = { id, kind: "confirm", title: `Delete ${b.name}?`, text: `The ${plural(b.slots.reduce((a, s) => a + s.qty, 0), "card")} in it will no longer count as owned. You can undo it from Backup & restore, Earlier versions.`, yes: "Delete", danger: true, then: "fDeleteBinder" }; renderModal(); },

    fDeckFilters: () => { F.dq.filters = !F.dq.filters; render(); },
    fDeckStatus: (el) => { F.dq.status = F.dq.status === el.dataset.k ? null : el.dataset.k; render(); },
    fDeckTag: (el) => { const t = F.dq.tags, k = el.dataset.k; t.has(k) ? t.delete(k) : t.add(k); render(); },
    fNewDeckMenu: (el) => openMenu(S.menu?.anchor || el, [["New Classic Constructed deck", "fNewDeck", 'data-f="cc"'], ["New Blitz deck", "fNewDeck", 'data-f="blitz"'], ["New Silver Age deck", "fNewDeck", 'data-f="sage"'], ["New Living Legend deck", "fNewDeck", 'data-f="ll"'], ["Starting decks ›", "fStarterMenu"], ["Import a deck list", "fDeckImportOpen"]]),
    fStarterMenu: () => openMenu(S.menu.anchor, [["‹ Back", "fNewDeckMenu"], ...FAB_STARTERS.map((s) => [s.name, "fStarter", `data-id="${s.id}"`])]),
    fWelcomePick: (el) => { const c = S.modal.chosen, id = el.dataset.id; c.has(id) ? c.delete(id) : c.add(id); renderModal(); },
    fWelcomeOwned: () => { S.modal.owned = !S.modal.owned; renderModal(); },
    fWelcomeGo: async () => {
      const m = S.modal; if (!m.chosen.size) return;
      closeModal();
      const b = ensureBinder(); // may make the first binder, so it comes before the copy below
      let user = { ...F.user, decks: [...F.user.decks] }, added = 0;
      for (const s of FAB_STARTERS.filter((y) => m.chosen.has(y.id))) {
        const r = importFabDeck(s.list, F.db);
        const d = { id: newId(), name: s.name.slice(0, 60), format: r.format || "cc", hero: r.hero, cards: r.cards, side: r.side || {} };
        user.decks.push(d);
        if (m.owned) for (const [k, n] of [[d.hero, 1], ...Object.entries(d.cards)]) if (k) { user = addToBinder(user, b.id, k, n, F.db); added += n; }
      }
      await commit(user, "add starting decks");
      toast(`Added ${plural(m.chosen.size, "deck")}${added ? ` and ${plural(added, "card")} to ${b.name}` : ""}.`);
    },
    fStarter: (el) => {
      closeMenu();
      const s = FAB_STARTERS.find((y) => y.id === el.dataset.id); if (!s) return;
      // the same starting deck again: ask first, so a double tap doesn't make a second copy
      if (F.user.decks.some((d) => d.name === s.name.slice(0, 60))) { S.modal = { kind: "confirm", title: `Add ${s.name} again?`, text: "You already have this deck. Adding it again makes a second copy.", yes: "Add again", then: "fStarterGo", sid: s.id }; renderModal(); return; }
      confirms.fStarterGo({ sid: s.id });
    },
    fNewDeck: (el) => { closeMenu(); S.modal = { kind: "fPick", mode: "hero", format: el.dataset.f, q: "", create: true }; renderModal(); },
    fDeckImportOpen: () => { closeMenu(); S.modal = { kind: "fDeckImport" }; renderModal(); $("#importText")?.focus(); },
    fDeckRead: () => { S.modal.paste = $("#importText").value; readDeck(S.modal.paste); },
    fDeckImportGo: async () => {
      const r = S.modal.result, name = ($("#deckName")?.value || "").trim() || "Imported deck";
      const d = { id: newId(), name: name.slice(0, 60), format: r.format || "cc", hero: r.hero, cards: r.cards, side: r.side || {} };
      closeModal();
      await commit({ ...F.user, decks: [d, ...F.user.decks] }, "import deck");
      S.view = { type: "deck", id: d.id }; render();
    },
    fOpenDeck: (el) => { S.view = { type: "deck", id: Number(el.dataset.id) }; render(); },
    fOpenDeckCard: (el) => { const k = el.dataset.k, c = F.db.cardOf(k); if (!c) return; S.modal = { kind: "fDetail", c: c.i, key: k, deckKey: k, binderId: target()?.id }; renderModal(); },
    fShopDeck: (el) => { const id = Number(el.dataset.id); F.shop.has(id) ? F.shop.delete(id) : F.shop.add(id); render(); },
    fCopyWants: () => copy(shopNeeds(F.user.decks.filter((d) => F.shop.has(d.id))).map((x) => `${x.missing} ${nameOf(x.c)}`).join("\n"), "Wants list copied. The steps are under the buttons."),
    fPickHero: () => { S.modal = { kind: "fPick", mode: "hero", q: "", deckId: S.view.id }; renderModal(); },
    fDeckAdd: (el) => { S.modal = { kind: "fPick", mode: "add", side: el?.dataset?.side === "1", q: "", deckId: S.view.id }; renderModal(); $("#fPickQ")?.focus(); },
    fPickPitch: (el) => { const a = S.modal.pitch || (S.modal.pitch = []), k = Number(el.dataset.k), i = a.indexOf(k); i < 0 ? a.push(k) : a.splice(i, 1); renderModal(); },
    fPickGo: async (el) => {
      const m = S.modal, c = F.db.cards[Number(el.dataset.c)], k = c.def;
      if (m.create) {
        const d = { id: newId(), name: c.name.split(",")[0].slice(0, 60), format: m.format, hero: k, cards: {} };
        closeModal(); await commit({ ...F.user, decks: [d, ...F.user.decks] });
        S.view = { type: "deck", id: d.id }; render();
        S.modal = { kind: "fGear", deckId: d.id }; renderModal(); return;
      }
      const id = m.deckId;
      if (m.mode === "hero") { closeModal(); await editDeck(id, (d) => ({ ...d, hero: k })); S.modal = { kind: "fGear", deckId: id }; renderModal(); return; }
      const d = F.user.decks.find((y) => y.id === id), b = m.side ? "side" : "cards";
      const have = Object.entries(d[b] || {}).find(([kk]) => F.db.cardOf(kk)?.i === c.i);
      const n = have ? have[1] : 0, max = copiesAllowed(c, d.format);
      if (copiesIn(d, c) >= max) { toast(`${c.name}: ${max === 1 ? "only 1 copy" : `at most ${max} copies`} in ${FORMATS[d.format].name}, deck and sideboard together`); return; }
      await editDeck(id, (y) => ({ ...y, [b]: { ...(y[b] || {}), [have ? have[0] : k]: n + 1 } }));
      const { deck: nd, side: ns } = deckCounts(F.user.decks.find((y) => y.id === id), F.db);
      toast(`Added ${c.name}${c.pitch ? ` (${PITCH_NAMES[c.pitch]})` : ""} · ${m.side ? `${ns} in the sideboard` : `${nd} in the deck`}`);
      renderModal(); $("#fPickQ")?.focus();
    },
    fDeckCount: (el) => {
      const k = el.dataset.k, dd = Number(el.dataset.d), d = deck(), c = F.db.cardOf(k), b = el.dataset.side === "1" ? "side" : "cards";
      if (dd > 0 && copiesIn(d, c) >= copiesAllowed(c, d.format)) { toast(`At most ${copiesAllowed(c, d.format)} in ${FORMATS[d.format].name}, deck and sideboard together`); return; }
      editDeck(S.view.id, (y) => { const cards = { ...(y[b] || {}) }; const n = (cards[k] || 0) + dd; if (n <= 0) delete cards[k]; else cards[k] = Math.min(99, n); return { ...y, [b]: cards }; });
    },
    fDeckUsePrint: (el) => {
      const from = S.modal.deckKey, to = el.dataset.k;
      S.modal.deckKey = to; S.modal.key = to;
      editDeck(S.view.id, (y) => {
        if (y.hero === from) return { ...y, hero: to };
        const cards = { ...y.cards }; const n = cards[from] || 1; delete cards[from]; cards[to] = (cards[to] || 0) + n; return { ...y, cards };
      });
      toast("The deck now uses this printing"); renderModal();
    },
    fDeckRemove: () => { const k = S.modal.deckKey; closeModal(); editDeck(S.view.id, (y) => { const cards = { ...y.cards }; delete cards[k]; return { ...y, cards }; }); },
    fGear: () => { S.modal = { kind: "fGear", deckId: S.view.id }; renderModal(); },
    fGearMore: (el) => { (S.modal.more ||= {})[el.dataset.s] = true; renderModal(); },
    fGearTap: async (el) => {
      const id = S.modal.deckId, d = F.user.decks.find((y) => y.id === id), c = F.db.cards[Number(el.dataset.c)];
      const have = Object.entries(d.cards).find(([k]) => F.db.cardOf(k)?.i === c.i);
      const n = have ? have[1] : 0, oneHand = /\(1h\)/i.test(c.type), max = Math.min(copiesAllowed(c, d.format), oneHand ? 2 : 1);
      const key = have ? have[0] : c.def, next = n >= max ? 0 : n + 1;
      await editDeck(id, (y) => { const cards = { ...y.cards }; if (next) cards[key] = next; else delete cards[key]; return { ...y, cards }; });
      renderModal();
    },
    fDeckVisual: (el) => { S.prefs.fVisual = el.dataset.v === "1"; store.setPref("fVisual", S.prefs.fVisual); render(); },
    fDeckFormat: (el) => formatMenu(el, "fDeckMenu", Object.entries(FORMATS).map(([k, f]) => [(deck().format === k ? "✓ " : "") + f.name, "fSetFormat", `data-f="${k}"`])),
    fSetFormat: (el) => { closeMenu(); editDeck(S.view.id, (y) => ({ ...y, format: el.dataset.f })); },
    fShowMissing: () => { S.modal = { kind: "fMissing", deckId: S.view.id }; renderModal(); },
    fCopyMissing: () => {
      const d = F.user.decks.find((y) => y.id === S.modal.deckId);
      copy(deckNeeds(d, F.db, ownedByCard(F.user, F.db)).filter((y) => y.missing).map((y) => `${y.missing} ${nameOf(y.c)}`).join("\n"), "Missing cards copied. In Cardmarket: name a new wants list, open it, then tap Add Deck List and paste.");
    },
    fDeckMenu: (el) => openMenu(S.menu?.anchor || el, [["Change format", "fDeckFormat", 'data-from="menu"'], ["Copy deck list (Fabrary)", "fDeckCopy"], ["Download ›", "fDeckDlMenu"], ["Bling up", "blingOpen"], ["Add cards to collection", "addMissing"], ["Save for offline", "fDeckOffline"], ["Rename", "fDeckRename"], ["Delete deck", "fDeckDelete"]]),
    fDeckCopy: () => { closeMenu(); copy(deckText(deck(), F.db), "Deck list copied"); },
    fDeckDownload: () => { closeMenu(); const d = deck(); download(fileName(d.name, "txt"), deckText(d, F.db), "text/plain"); },
    fDeckOffline: () => { closeMenu(); const d = deck(); offline.open(fabSpec(`fab:deck:${d.id}`, d.name, [d.hero, ...Object.keys(d.cards)].filter(Boolean))); },
    fDeckRename: () => { closeMenu(); S.modal = { kind: "prompt", title: "Rename deck", value: deck().name, then: "fRenameDeck" }; renderModal(); },
    fDeleteDeckNow: (el) => { const d = F.user.decks.find((x) => x.id === Number(el.dataset.id)); if (!d) return; confirms.fDeleteDeck({ id: d.id }); toast(`Deleted ${d.name}. You can undo it from Backup & restore, Earlier versions.`); },
    fDeckDelete: (el) => { closeMenu(); const id = el?.dataset?.id ? Number(el.dataset.id) : S.view?.id; const d = F.user.decks.find((x) => x.id === id); if (!d) return; S.modal = { id, kind: "confirm", title: `Delete ${d.name}?`, text: "You can undo it from Backup & restore, Earlier versions.", yes: "Delete", danger: true, then: "fDeleteDeck" }; renderModal(); },

    fMenu: (el) => openMenu(el, [["Account & sync", "openSync"], ["Backup & restore", "fOpenBackup"], x.liteItem(), ["About and data", "fAbout"]]),
    fOpenBackup: () => { closeMenu(); S.view = { type: "backup" }; render(); fillSnapshots(); },
    fAbout: () => {
      closeMenu();
      const np = Object.keys(F.db.prices).length;
      S.modal = { kind: "info", title: "About The Collector (Flesh and Blood)", html: `<p>${esc(FAN_NOTICE)}</p>
        <p class="muted">${plural(F.db.cards.length.toLocaleString(), "card")}, ${F.db.keyCard.size.toLocaleString()} printings in ${F.db.sets.length} sets, from The FaB Cube's open card data, updated with each site update.</p>
        <p class="muted">${np ? `Prices: Cardmarket trend in euros${F.db.priceDate ? ", from " + esc(F.db.priceDate.slice(0, 10)) : ""}. They are per card and colour, not per printing: the lowest trend among Cardmarket's versions of the card, normal for standard printings and foil for rainbow foils. Cold and Gold Foil are priced in TCGplayer $ only.` : "Prices: not available yet."}${Object.keys(F.db.usd).length ? " TCGplayer $: market price per printing, Cold and Gold Foil included, from TCGplayer daily data (tcgcsv.com)." : ""}</p>
        <p class="muted">Your Flesh and Blood binders and decks are stored only in this browser on this device, separately from your other games. With Account &amp; sync on, they sync to your other devices like your other games.</p>` };
      renderModal();
    },
    fExport: async () => {
      const p1 = $("#pw1").value, p2 = $("#pw2").value;
      if (p1 && (p1.length < 8 || p1 !== p2)) return;
      $("#expbtn").disabled = true; $("#expbtn").textContent = "Working…";
      try {
        const text = await store.writeBackupText(encodeFab(F.user), p1 || null, BACKUP);
        $("#pw1").value = ""; $("#pw2").value = "";
        download(`the-collector-fab-backup-${new Date().toLocaleDateString("en-CA")}.json`, text);
      } catch (e) { toast("Couldn't export: " + e.message); }
      $("#expbtn").disabled = false; $("#expbtn").textContent = "Export backup";
    },
    fOpenEncrypted: async () => {
      const pw = $("#bkpw").value; if (!pw) return;
      try { previewBackup(await store.readBackupText(S.view.opened, pw)); S.view.opened = null; } catch (e) { toast(e.message); }
    },
    fBackupReplace: async () => { const u = resortAll(S.modal.user); closeModal(); S.view = null; await commit(keepWants(u, F.user), "before import backup"); toast("Backup imported"); },
    fRestoreSnap: (el) => { const s = F.snaps[Number(el.dataset.i)]; S.modal = { kind: "confirm", title: "Restore this version?", text: `Your Flesh and Blood binders go back to ${store.fmtTime(s.time)}. Your current data is kept as an earlier version first.`, yes: "Restore", then: "fRestoreGo", snap: s }; renderModal(); },
  };

  const prompts = {
    fCreateBinder: (name) => { const b = { id: newId(), name, trade: $("#promptTrade")?.checked || false, sort: "CLASS", slots: [] }; commit({ ...F.user, binders: [...F.user.binders, b] }); },
    fRenameBinder: (name) => editBinder(S.view.id, (b) => ({ ...b, name })),
    fRenameDeck: (name) => editDeck(S.view.id, (d) => ({ ...d, name })),
  };
  const confirms = {
    fStarterGo: async (m) => {
      const s = FAB_STARTERS.find((y) => y.id === m.sid); if (!s) return;
      const r = importFabDeck(s.list, F.db);
      const d = { id: newId(), name: s.name.slice(0, 60), format: r.format || "cc", hero: r.hero, cards: r.cards, side: r.side || {} };
      await commit({ ...F.user, decks: [d, ...F.user.decks] }, "add starting deck");
      S.view = { type: "deck", id: d.id }; render();
      toast(`Added ${s.name}. ${s.source}.`);
    },
    fDeleteDeck: async (m) => { const id = m.id; if (S.view?.id === id) S.view = null; await commit({ ...F.user, decks: F.user.decks.filter((d) => d.id !== id) }, "delete deck"); },
    fDeleteBinder: async (m) => { const id = m.id; if (S.view?.id === id) S.view = null; await commit({ ...F.user, binders: F.user.binders.filter((b) => b.id !== id) }, "delete binder"); },
    fRestoreGo: async (m) => { try { await commit(keepWants(resortAll(decodeFab(m.snap.data)), F.user), "before restore"); toast("Restored"); fillSnapshots(); } catch { toast("That version couldn't be read"); } },
  };
  const inputs = {
    fDecksQ: (v) => { F.dq.q = v; x.rerenderKeepFocus(); },
    fPickQ: (v) => { S.modal.q = v; renderModal(); },
    fPrintQ: (v) => { S.modal.pq = v; renderModal(); },
    fCardsQ: (v) => { F.cards.q = v; F.cards.limit = 60; x.rerenderKeepFocus(); },
    fBinderQ: (v) => { S.view.q = v; x.rerenderKeepFocus(); },
  };
  function readDeck(text) {
    try { S.modal.result = importFabDeck(text, F.db); S.modal.error = null; }
    catch (e) { S.modal.result = null; S.modal.error = e.message; }
    renderModal();
  }
  function readImport(text, file) {
    x.nameImport(S.modal, text, file);
    try { S.modal.result = importFabCollection(text, F.db, parseCsv); S.modal.error = null; }
    catch (e) { S.modal.result = null; S.modal.error = e.message; }
    renderModal();
  }
  const changes = {
    fDeckFile: async (_v, el) => {
      const f = el.files[0]; el.value = "";
      if (!f) return;
      if (f.size > 2e6) { S.modal.error = "That file is too big for a deck list"; renderModal(); return; }
      S.modal.paste = await f.text(); readDeck(S.modal.paste);
    },
    fImportFile: async (_v, el) => {
      const f = el.files[0]; el.value = "";
      if (!f) return;
      if (f.size > 5e6) { S.modal.error = "That file is too big for a collection export"; renderModal(); return; }
      S.modal.paste = null; readImport(await f.text(), f.name);
    },
    fDetailBinder: (v) => { S.modal.binderId = Number(v); S.prefs.ftarget = Number(v); renderModal(); },
    fBinderSort: (v) => editBinder(S.view.id, (b) => ({ ...b, sort: v })),
    fBackupFile: async (_v, el) => {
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
    const b = F.user.binders.find((y) => y.id === S.view?.id);
    if (!b) return null;
    return { slots: b.slots, cells: layoutSlots(b.slots, b.sort, F.db),
      apply: (from, to) => commit({ ...F.user, binders: F.user.binders.map((y) => (y.id === b.id ? { ...y, sort: "MANUAL", slots: moveSlot(y.slots, from, to) } : y)) }) };
  }

  /** The binders or decks and how to save a new order, for dragging rows of a list. */
  const listDragCtx = (kind) => ({ rows: F.user[kind], save: (rows) => commit({ ...F.user, [kind]: rows }, null, false) }); // the list already shows the new order

  /** What the scanner needs from this game (see install in scanner.js). */
  let kinMemo = null; // card name -> the numbers of its pictures in the fingerprint list
  function sameName(matcher, name) {
    if (kinMemo?.matcher !== matcher || kinMemo.db !== F.db) {
      const by = new Map();
      matcher.ids.forEach((ids, i) => { const c = F.db.cardOf(ids[0]); if (c) by.get(c.name)?.push(i) || by.set(c.name, [i]); });
      kinMemo = { matcher, db: F.db, by };
    }
    return kinMemo.by.get(name) || [];
  }
  const scan = () => F.db && F.user && {
    file: "fab/hashes.json", list: "scanList-fab", review: "fImport", detail: 360, pick: scanPick,
    group: (ids) => scanGroup(ids[0], F.db), tidy: (best) => scanTidy(best, F.db),
    key: (ids) => { const c = F.db.cardOf(ids[0]); return c ? `${c.name}|${c.pitch || 0}` : ids[0]; },
    near: (ids) => F.db.cardOf(ids[0])?.name || ids[0],
    show: (id) => { const p = F.db.printing(id), v = versionLabel(id); return p && { pic: img({ ...p, foil: "S" }, p.card.name), name: esc(p.card.name) + dot(p.card), line: `${F.db.set.get(p.set)?.name || p.set} ${p.id}${v ? " · " + v : ""}` }; },
    refine: (found, at) => scanOrder(found, F.db, (name) => sameName(at.matcher, name).map((i) => ({ ids: at.matcher.ids[i], dist: at.dist(i), i })), () => { const t = at.top(); return pitchColour(t.px, t.w, t.h); }),
  };

  /** What the Collection page needs from this game: every printing, pictures, prices and the action that opens a card. */
  let printsMemo = null;
  const collection = () => F.db && F.user && {
    db: F.db, user: F.user, open: "fOpenSlot", img: slotImg, need: () => true, keyOf: (id) => id,
    sets: F.db.sets, setOf: (id) => F.db.printing(id)?.set || "", name: (id) => F.db.cardOf(id)?.name || id, price: (id) => F.db.price(id),
    prints: () => (printsMemo?.db === F.db ? printsMemo.list : (printsMemo = { db: F.db, list: F.db.cards.flatMap((c) => c.prints.map((p) => ({ id: p.key, set: p.set, card: c.i, main: p.key === c.def }))) }).list),
  };
  /** Clears the Cards-tab search and filters and the deck list search, when another game is picked. */
  /** The card page's graded panel: the binder chosen there and which of its slots are this card (see gradedPanel in app.js). */
  function grading() {
    const m = S.modal; if (m?.kind !== "fDetail" || !F.db) return null;
    const c = F.db.cards[m.c]; if (!c) return null;
    const b = F.user.binders.find((y) => y.id === m.binderId) || target(); if (!b) return null;
    return { binder: b, belongs: (id) => F.db.cardOf(id) === c, label: (id) => { const p = F.db.printing(id); if (!p) return id; const v = versionLabel(id); return `${F.db.set.get(p.set)?.name || p.set} ${p.id}${v ? " · " + v : ""}`; }, edit: editBinder };
  }
  /** This game's side of the wish lists (js/wish.js). */
  const wish = {
    id: "fab", user: () => F.user, save: commit, pic: slotImg, price: (id) => F.db.price(id), row: (id, n) => fabRow(id, n, ""), open: "fOpenSlot", tcg: "Flesh and Blood", sort: "CLASS",
    about: (id) => { const p = F.db.printing(id); return { name: p ? nameOf(p.card) : id, line: p ? [F.db.set.get(p.set)?.name || p.set, p.id, versionLabel(id)].filter(Boolean).join(" · ") : "" }; },
    add: (user, bid, id, n) => addToBinder(user, bid, id, n, F.db), binder: () => target(),
  };
  const resetFilters = () => { F.cards = newCards(); F.dq = null; };
  const clearCards = () => { F.cards = newCards(); };
  return { wish, scan, resetFilters, clearCards, cards: () => F.cards, grading, adding, bling, missing, addMissing, priceChanged, deckFilter: () => F.dq, binderList, collection, reload, refreshDb, retry, dragCtx, listDragCtx, main, modals, actions, prompts, confirms, inputs, changes, load, tabs: ["cards", "binders", "decks", "shop"], menu: actions.fMenu, key: () => (S.view ? `${S.view.type}:${S.view.id ?? ""}` : S.tab) };
}
