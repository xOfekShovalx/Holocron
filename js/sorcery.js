// The Collector: the Sorcery: Contested Realm side (cards, binders, decks, backups).
// app.js passes in its shared helpers; everything Sorcery-specific lives here and in sorcery-logic.js.
import { keepWants } from "./wants.js";
import { listByPrice, versionTile } from "./price-sort.js";
import { binderControls, cardsControls, menusFit, menusFor, menusOn, findCards, formatChips } from "./controls.js";
import { gradeTag } from "./graded.js";
import { ICON } from "./icons.js";
import { blingPanel, bothTotals, cardLinks, priceCell, shopPanel } from "./shop.js";
import { blingSide } from "./bling.js";
import { pictureGame, pickFoil } from "./scan-game.js";
import { deckHead, tiles } from "./style-a.js";
import { coverClass, coverOf, coverPicker } from "./covers.js";
import { rowTools, listTip } from "./binder-list.js";
import {
  SorceryDb, ELEMENTS, RARITIES, SORT_MODES, FINISH, group, elementsExactly, sortSlots, layoutSlots, ownedMap, ownedByCard, addToBinder,
  cardMatches, encodeSorcery, decodeSorcery, checkSorcery, importSorceryCollection,
  COPIES, FORMATS, formatOf, copiesAllowed, deckCounts, deckIssues, deckNeeds, deckText, importSorceryDeck,
  FITS, filterMenus,
} from "./sorcery-logic.js";
import { SORCERY_STARTERS as LISTED } from "./sorcery-starters.js";
import { byFormat, inFormatOrder } from "./starters.js";
import { moveSlot, parseCsv, toCsv, fileName, binderRows, deckRows, listFile, downloadItems } from "./logic.js";

/** The starting decks, format by format. */
const SORCERY_STARTERS = inFormatOrder(LISTED, FORMATS);

const KEY = "sorcery-user", GAME = "sorcery", BACKUP = "collector-sorcery-backup";
export const FAN_NOTICE = "Unofficial fan-made tracker, not affiliated with or endorsed by Erik's Curiosa. Sorcery: Contested Realm and its card names and images are property of Erik's Curiosa Limited. Card data: Sorcery's public card API. Prices: Cardmarket and TCGplayer.";
const ELEM_ORDER = ["A", "E", "F", "W", "N"];
const ELEM_MARK = { A: "△", E: "▽", F: "▲", W: "▼", N: "" }; // the game's alchemical triangles
const ELEM_FILE = { A: "air", E: "earth", F: "fire", W: "water" }; // symbols cut from real cards
const elemImg = (k, alt = "") => (ELEM_FILE[k] ? `<img src="symbols/elements/${ELEM_FILE[k]}.png" alt="${alt}">` : "");

export function install(x) {
  const { S, priceSwitch, priceBadge, recordValue, valueChart, offline, $, esc, money, plural, newId, toast, render, renderModal, closeModal, openMenu, formatMenu, closeMenu, copy, download, store, fetchJson } = x;
  // a fresh Cards-tab search and filters; switching games starts the next game from these
  const newCards = () => ({ q: "", els: [], set: "", type: "", rarity: "", owned: false, sort: "", limit: 60 });
  const R = (S.r = { db: null, user: null, err: null, loading: false, cards: newCards() });

  /** One row of element circles (air, earth, fire, water, none); several can be picked, and a card has to have exactly those. */
  const elementFilter = (on, act, cls = "my6") => `<div class="manas ${cls}" role="group" aria-label="Elements">${ELEM_ORDER.map((k) => `<button class="mcol e${k} ${on.includes(k) ? "on" : ""}" data-act="${act}" data-k="${k}" title="${ELEMENTS[k]}" aria-label="${ELEMENTS[k]}" aria-pressed="${on.includes(k)}">${ELEM_FILE[k] ? `${elemImg(k)}<span class="mk">${ELEM_MARK[k]}</span>` : ""}</button>`).join("")}</div>`;
  const toggle = (a, k) => { const i = a.indexOf(k); i < 0 ? a.push(k) : a.splice(i, 1); };

  // ---------------------------------------------------------- data

  async function load() {
    if (R.db || R.loading) return;
    R.loading = true;
    try {
      const [cards, prices] = await Promise.all([fetchJson("sorcery/cards.json"), fetchJson("sorcery/prices.json").catch(() => null)]);
      R.db = new SorceryDb(cards, prices); R.db.priceSrc = S.prefs.priceSrc;
    } catch (e) { R.err = "Couldn't load the Sorcery card data. Check your connection and try again. (" + e.message + ")"; R.loading = false; render(); if (S.modal?.kind === "soWelcome") renderModal(); return; }
    R.user = await loadUser().catch((e) => { R.notice = store.trouble(e); return fresh(); });
    R.user = resortAll(R.user);
    R.loading = false;
    if (R.notice) S.modal = { kind: "info", title: "The Collector", html: `<p>${esc(R.notice)}</p>` };
    // the first visit to this game (nothing saved yet, not syncing from another device): offer the starting decks once
    else if (!R.user.decks.length && !R.user.binders.some((b) => b.slots.length) && !x.signedIn?.() && !(await store.getPref(GAME + "-starters-offered").catch(() => true))) {
      await store.setPref(GAME + "-starters-offered", true);
      if (S.modal?.kind !== "soWelcome") S.modal = { kind: "soWelcome", chosen: new Set(), owned: false };
    }
    if (S.game === GAME) render();
    if (S.modal?.kind === "soWelcome") renderModal(); // an early starting-decks dialog fills in now
  }
  const fresh = () => ({ binders: [{ id: newId(), name: "My collection", trade: false, sort: "ELEMENT", slots: [] }], decks: [] });
  async function loadUser() {
    const text = await store.openText(KEY);
    if (text == null) { const u = fresh(); await store.saveText(KEY, encodeSorcery(u)); return u; }
    try {
      const u = decodeSorcery(text);
      const snaps = await store.listSnapshots(GAME).catch(() => []);
      if (!snaps.length || snaps[0].time < Date.now() - 864e5) store.snapshotText(text, "daily", GAME);
      return u;
    } catch {
      await store.keepBroken(text, KEY);
      for (const snap of await store.listSnapshots(GAME)) {
        try { const u = decodeSorcery(snap.data); await store.saveText(KEY, snap.data); R.notice = `Your Sorcery data couldn't be read, so The Collector restored the version from ${store.fmtTime(snap.time)}. The damaged copy was kept.`; return u; } catch { /* next */ }
      }
      R.notice = "Your Sorcery data couldn't be read and no earlier version was found. The damaged copy was kept; you can import a backup.";
      return fresh();
    }
  }
  async function commit(user, reason, draw = true) {
    if (reason) await store.snapshotText(encodeSorcery(R.user), reason, GAME);
    R.user = user;
    if (draw) render();
    try { await store.saveText(KEY, encodeSorcery(user)); x.syncChanged?.(GAME); } catch (e) { toast(store.notSaved(e)); }
  }
  /** Data that arrived from another device (sync). */
  /** Newer card data arrived in the background (the saved copy opened first): swap it in. */
  async function refreshDb() {
    if (!R.db) return !R.loading;
    const [cards, prices] = await Promise.all([fetchJson("sorcery/cards.json"), fetchJson("sorcery/prices.json").catch(() => null)]);
    R.db = new SorceryDb(cards, prices); R.db.priceSrc = S.prefs.priceSrc;
    return true;
  }
  /** Try again after the cards didn't load: main() starts the download again. */
  function retry() { R.err = null; render(); }
  function reload(text) { if (R.db) { R.user = resortAll(decodeSorcery(text)); render(); } else R.user = null; }
  /** The price source changed: binders in price order follow it (the new order is saved with the next change). */
  function priceChanged() { if (R.db) { R.db.priceSrc = S.prefs.priceSrc; if (R.user) R.user = resortAll(R.user); } }
  const resortAll = (u) => ({ ...u, binders: u.binders.map((b) => ({ ...b, slots: sortSlots(b.slots, b.sort, R.db) })) });
  const target = () => R.user.binders.find((b) => b.id === S.prefs.rtarget) || R.user.binders.find((b) => !b.trade) || R.user.binders[0] || null;
  function ensureBinder() {
    if (!R.user.binders.length) R.user = { ...R.user, binders: fresh().binders }; // the decks and wish lists stay
    return target();
  }

  // ---------------------------------------------------------- pieces

  /** A card picture. Sites lie on their side, as they are printed; foils get a coloured frame and a label. */
  function img(p, name, { cls = "", play = false } = {}) {
    const foil = p?.finish === "f", src = R.db.img(p), site = p?.card?.site ? "site" : "";
    return `<div class="mimg ${site} ${foil ? `mfx ${play ? "play" : ""}` : ""} ${cls}">${src ? `<img loading="lazy" decoding="async" ${x.picSrc(src, play)} alt="${esc(name)}">` : ""}<span class="alt">${esc(name)}</span>${foil ? `<span class="ftag">Foil</span>` : ""}</div>`;
  }
  /** A site fills its tile on its side, turned the same way as a Star Wars base in a binder pocket (css .mimg.site). */
  const tileImg = (p, name) => img(p, name);
  const slotImg = (id) => { const p = R.db.printing(id); return tileImg(p, p?.card.name || id); };
  /** A deck's avatar in the deck list: always the card's regular printing, never a foil. */
  const plainOf = (id) => { const q = R.db.printing(id); return (q && R.db.printing(q.card.def)) || q; };
  const plainImg = (id) => { const p = plainOf(id); return tileImg(p ? { ...p, finish: "s" } : p, p?.card.name || id); };
  const plainBg = (id) => { const src = R.db.img(plainOf(id)); return src ? `<span class="dbg" aria-hidden="true"><img loading="lazy" decoding="async" src="${esc(src)}" alt=""></span>` : ""; };
  const cardImg = (c) => tileImg(R.db.printing(c.def), c.name);
  /** One copy's price in the chosen source, or the other one's when it has none there, as in the other games. */
  const one = (k) => { const [e, u] = R.db.price(k); return usd() && u != null || e == null && u != null ? money(u, "USD") : money(e, e == null && usd() ? "USD" : "EUR"); };
  const badge = (id) => (S.prefs.prices ? priceBadge(one(id)) : "");
  /** A deck card in Visual view: one picture per copy, up to 3, fanned like the Star Wars decks. */
  const fan = (k, n) => (n > 1 ? `<div class="fan mfan">${Array.from({ length: Math.min(3, n) }, (_, i) => `<div class="${i === 0 ? "front" : `c${i + 1}`}">${slotImg(k)}</div>`).reverse().join("")}</div>` : slotImg(k));
  // the price source chosen in the menu: Cardmarket euros, or TCGplayer dollars
  const usd = () => S.prefs.priceSrc === "tcg";
  const pv = (k) => R.db.price(k)[usd() ? 1 : 0];
  const fmt = (v) => money(v, usd() ? "USD" : "EUR");
  /** Value in one currency (0 euros, 1 dollars), for the value history, which keeps both. */
  const valueIn = (slots, i) => slots.reduce((a, s) => a + (R.db.price(s.id)[i] || 0) * s.qty, 0);
  /** Small coloured dots for the card's elements. */
  const dots = (c) => (c?.elements ? " " + [...c.elements].map((k) => (ELEM_FILE[k] ? `<span class="eic" title="${ELEMENTS[k]}">${elemImg(k, ELEMENTS[k])}<i class="edot e${k}"></i></span>` : `<span class="edot e${k}" title="${ELEMENTS[k]}"></span>`)).join("") : "");
  const value = (slots) => slots.reduce((a, s) => a + (pv(s.id) || 0) * s.qty, 0);
  const setName = (p) => R.db.set.get(p.set)?.name || p.set;
  const label = (p) => [setName(p), p.product, FINISH[p.finish]].filter(Boolean).join(" · ");
  /** What "Save for offline" keeps for these cards: the card data and their pictures. */
  async function sorcerySpec(key, name, ids) {
    const pics = new Set();
    for (const id of ids) { const u = R.db.img(R.db.printing(id)); if (u) pics.add(u); }
    return { key, name, pics: [...pics], data: ["sorcery/cards.json", "sorcery/prices.json"] };
  }
  // recent sales: eBay's finished listings that sold, searched for the card's name (130 Point has no link to one card)
  const soldUrl = (name) => `https://www.ebay.com/sch/i.html?_nkw=${encodeURIComponent(`${name} sorcery`)}&LH_Sold=1&LH_Complete=1`;
  const threshold = (c) => ["Air", "Earth", "Fire", "Water"].map((n, i) => (c.thr[i] ? `${n} ${c.thr[i]}` : "")).filter(Boolean).join(", ");
  const stats = (c) => [c.cost != null ? `cost ${c.cost}` : "", threshold(c) ? `threshold ${threshold(c)}` : "", c.attack != null ? `power ${c.attack}${c.defense != null && c.defense !== c.attack ? "/" + c.defense : ""}` : "", c.life != null ? `life ${c.life}` : ""].filter(Boolean).join(" · ");

  // ---------------------------------------------------------- cards tab

  const menus = () => filterMenus(R.db);
  /** With a set or rarity picked: the card's first printing that fits, to show in place of its usual picture. */
  const pickedPrint = (c, f) => (!f.set && !f.rarity ? "" : R.db.printingKeys(c).find((k) => menusFit({ card: {}, print: FITS.print }, f, c, [R.db.printing(k)])) || "");

  function tabCards() {
    const f = R.cards, own = ownedByCard(R.user, R.db);
    let list = R.db.cards.filter((c) => cardMatches(c, f, own));
    // while filtering: sites first (like Star Wars leaders and bases), then avatars, then cheapest first; a search keeps its name ranking first
    const byCost = !!(f.els.length || f.set || f.type || f.rarity || f.owned), costKey = (c) => [c.site ? 0 : c.avatar ? 1 : 2, c.cost ?? 99];
    const q = f.q.trim().toLowerCase();
    if (q || byCost) {
      const rank = (c) => !q ? 0 : (c.lname === q ? 0 : c.lname.startsWith(q) ? 1 : c.lname.includes(q) ? 2 : 3);
      list = list.map((c, i) => [rank(c), ...(byCost ? costKey(c) : [0, 0]), i, c]).sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2] || a[3] - b[3]).map((x) => x[4]);
    }
    // a price order from the Sort menu goes over all of the above, and lists every version of these cards
    const hit = new Set(list), have = ownedMap(R.user);
    const byPrice = listByPrice(list, f, S.prefs.priceSrc, { db: R.db, all: () => R.db.cards.flatMap((c) => c.prints.map((pr) => ({ c, k: pr.key, pr, p: R.db.price(pr.key) }))),
      keep: ({ c, k, pr }) => hit.has(c) && (!f.owned || have[k]) && menusFit({ card: {}, print: FITS.print }, f, c, [pr]) });
    const verTile = ({ c, k, pr }) => versionTile({ act: "soOpenSlot", id: k, pic: slotImg(k), badge: badge(k), name: c.name, marks: dots(c), own: have[k], line: [FINISH[pr.finish], pr.product, setName(pr)] });
    list = byPrice.list;
    const shown = list.slice(0, f.limit);
    return `${x.startPanel(R.user, "soWelcome")}${cardsControls({ f, src: S.prefs.priceSrc, price: priceSwitch(), menus: menus(), circles: elementFilter(f.els, "soEl", "mt6"),
        hint: "Search name, type or rules text", qAct: "soCardsQ",
        count: `${plural(list.length, byPrice.on ? "version" : "card")}` })}
      <div class="grid">${(byPrice.on ? shown.map(verTile) : shown.map((c, i) => {
        const n = own.get(c.i), k = pickedPrint(c, f);
        const first = byCost && !byPrice.on && i > 0 && !c.site && shown[i - 1].site; // the rest starts a fresh row after the sites
        return `<div class="tile ${first ? "gstart" : ""}" ${k ? `data-act="soOpenSlot" data-id="${esc(k)}"` : `data-act="soOpen" data-c="${c.i}"`}><div class="rel">${k ? slotImg(k) : cardImg(c)}${badge(k || c.def)}</div><div class="nm">${esc(c.name)}${dots(c)}${n ? ` · <span class="ok">own ${n}</span>` : ""}</div></div>`;
      })).join("") || `<p class="muted">No cards match.</p>`}</div>
      ${list.length > f.limit ? `<button class="btn sec more" data-act="soMore">Show more (${list.length - f.limit} left)</button>` : ""}
      <p class="fan-notice">${esc(FAN_NOTICE)}</p>`;
  }

  /** What the binder's "+ Add cards" dialog lists for a search (app.js). */
  /** What a deck still needs, for the "Add missing cards" dialog the games share. */
  /** "Bling up" and the Shop's "Bling to get" (js/bling.js). */
  const bling = blingSide({
    game: "sorcery", db: () => R.db, own: () => ownedMap(R.user), pic: (k) => slotImg(k),
    versions: (c) => c.prints.map((p) => ({ ...p, price: R.db.price(p.key)[0] ?? R.db.price(p.key)[1] })), about: (k) => R.db.printing(k),
    short: (k) => { const p = R.db.printing(k); return [p.product === "BoxTopper" ? "Box topper" : "", FINISH[p.finish]].filter(Boolean).join(" · "); }, where: (k) => setName(R.db.printing(k)),
    save: (d) => commit({ ...R.user, decks: R.user.decks.map((y) => (y.id === d.id ? d : y)) }, "bling up"), deck: () => deck(),
  });
  /** A deck's cards for "+ Add to collection": what you don't own yet, or every card in the versions the deck uses. */
  const missing = (id, all) => {
    const d = R.user.decks.find((y) => y.id === id), list = all ? bling.all(d) : deckNeeds(d, R.db, ownedByCard(R.user, R.db)).filter((y) => y.missing).map((y) => ({ key: y.key, n: y.missing }));
    return { user: R.user, target, name: d.name, need: list.map(({ key, n }) => { const c = R.db.cardOf(key); return { key, n, name: c?.name || key, line: c?.type || "" }; }) };
  };
  async function addMissing(id, bid, all) {
    const w = missing(id, all), made = bid === "new" && { id: newId(), name: w.name, trade: false, sort: "ELEMENT", slots: [] }, own = made || ensureBinder();
    let user = made ? { ...R.user, binders: [...R.user.binders, made] } : R.user;
    const b = made || user.binders.find((y) => y.id === bid) || own;
    for (const y of w.need) user = addToBinder(user, b.id, y.key, y.n, R.db);
    await commit(user, "add deck to collection");
    return b;
  }
  const adding = () => ({
    hint: "Search name or type",
    rows: (text) => {
      const q = text.trim().toLowerCase(), own = ownedByCard(R.user, R.db);
      return findCards(R.db.cards, q, { fits: (c) => c.ltype.includes(q) }).map((c) => {
        return { act: "soOpen", attrs: `data-c="${c.i}"`, name: esc(c.name) + dots(c), line: [c.type, c.rarity].filter(Boolean).join(" · "), own: own.get(c.i) || 0 };
      });
    },
  });

  // ---------------------------------------------------------- card detail

  function modalDetail(m) {
    const c = R.db.cards[m.c];
    const keys = R.db.printingKeys(c);
    const pq = (m.pq || "").trim().toLowerCase(), o = ownedMap(R.user);
    const match = (k) => {
      const p = R.db.printing(k);
      if (m.pown && !o[k]) return false;
      return !pq || [label(p), p.artist, p.key].some((y) => y && String(y).toLowerCase().includes(pq));
    };
    const filtered = keys.filter(match);
    const lim = m.lim || (pq || m.pown ? 60 : 12);
    const shown = filtered.slice(0, lim);
    const sel = m.key || c.def;
    const p = R.db.printing(sel);
    const bs = R.user.binders, tb = bs.find((b) => b.id === m.binderId) || target();
    return `<div class="mdetail ${c.site ? "site" : ""}">${img(p, c.name, { play: true })}</div>
      <div class="dname"><h2 class="m0">${esc(c.name)}${dots(c)}</h2>
      <div class="muted">${esc([c.rarity, c.type, c.subtypes.join(" ")].filter(Boolean).join(" · "))}${stats(c) ? " · " + esc(stats(c)) : ""}</div></div>
      ${c.rules ? `<p class="otext">${esc(c.rules)}</p>` : ""}
      ${c.avatar || c.site ? "" : `<p class="small">Up to ${copiesAllowed(c)} in a Constructed deck (${esc(c.rarity || "Ordinary")}); any number in Limited.</p>`}
      ${x.wishRow(sel)}
      <h3>Printings (${keys.length})</h3>
      ${keys.length > 6 ? `<input type="search" id="soPrintQ" placeholder="Search set, product, artist or foil" value="${esc(m.pq || "")}" data-input="soPrintQ" autocomplete="off">
        <div class="row mt6"><button class="chip ${m.pown ? "on" : ""}" data-act="soPrintOwned">Owned only</button><span class="muted grow">${shown.length} shown</span></div>` : ""}
      <div class="prints">${shown.map((k) => {
        const q = R.db.printing(k), set = R.db.set.get(q.set);
        return `<div class="prow ${k === sel ? "on" : ""}">
          <div class="pthumb" data-act="soPrint" data-k="${esc(k)}">${img(q, c.name)}</div>
          <div class="pinfo"><div data-act="soPrint" data-k="${esc(k)}"><b>${esc(setName(q))}</b>
            <div class="set">${esc([q.product, FINISH[q.finish], set?.date?.slice(0, 4)].filter(Boolean).join(" · "))}</div>
            ${q.artist ? `<div class="small">Art: ${esc(q.artist)}</div>` : ""}</div>
            <div class="fin"><span class="small grow">${S.prefs.prices ? fmt(pv(k)) : ""}</span>
              <span class="step"><button data-act="soOwn" data-id="${esc(k)}" data-d="-1" aria-label="Remove one">${ICON.minus}</button><b>${o[k] || 0}</b><button data-act="soOwn" data-id="${esc(k)}" data-d="1" aria-label="Add one">${ICON.plus}</button></span></div>
          </div></div>`;
      }).join("") || `<p class="muted">No printings match.</p>`}</div>
      ${filtered.length > shown.length ? `<button class="btn sec" data-act="soAll">Show more (${filtered.length - shown.length} left)</button>` : ""}
      ${m.deckKey && deck() ? (() => {
        const cur = R.db.printing(m.deckKey), isAvatar = deck().avatar === m.deckKey;
        return `<div class="panel"><b>In this deck${isAvatar ? " (avatar)" : ""}:</b> ${esc(label(cur))}
          <div class="row wrap mt6">${sel !== m.deckKey ? `<button class="btn sec" data-act="soDeckUsePrint" data-k="${esc(sel)}">Use the printing shown</button>` : ""}
          ${isAvatar ? "" : `<button class="btn sec" data-act="soDeckRemove">Remove from deck</button>`}</div>
          <p class="small m4">Tap another printing above to pick it, then "Use the printing shown".</p></div>`;
      })() : ""}
      ${x.gradedPanel()}
      <div class="row wrap mt10"><span class="muted">Add and remove in:</span>
        <select data-change="soDetailBinder" aria-label="Binder">${bs.map((b) => `<option value="${b.id}" ${b.id === tb?.id ? "selected" : ""}>${esc(b.name)}</option>`).join("") || `<option>My collection (new)</option>`}</select></div>
      <div class="actions">${cardLinks("sorcery", c.name)}
        <a class="btn sec" href="${esc(soldUrl(c.name))}" target="_blank" rel="noopener noreferrer">eBay sold</a>
        <button class="btn" data-act="closeModal">Close</button></div>`;
  }

  // ---------------------------------------------------------- binders

  /** The binder covers of the Binders tab; All my binders shows the same ones (act and attrs say what a tap does there). */
  function binderList(act = "soOpenBinder", attrs = "", del = "") {
    return R.user.binders.map((b) => {
      const v = value(b.slots);
      recordValue(GAME, b.id, valueIn(b.slots, 0), valueIn(b.slots, 1));
      const pages = Math.max(1, Math.ceil(layoutSlots(b.slots, b.sort, R.db).length / 9));
      const first = [...b.slots].sort((p, q) => p.pos - q.pos).slice(0, 3);
      const t = rowTools(b, del, esc);
      return `<div class="list-item binder-item${coverClass(b)}${t.cls}" data-act="${act}" data-id="${b.id}"${attrs}>${t.del}
        <div class="row w120 bfan">${first.map((s) => `<div class="grow">${slotImg(s.id)}</div>`).join("")}</div>
        <div class="grow"><div class="t">${esc(b.name)}${b.trade ? ` <span class="chip">Trade</span>` : ""}</div>
        <div class="muted">${plural(b.slots.reduce((a, s) => a + s.qty, 0), "card")} · ${plural(pages, "page")}</div><div class="ok stat">~${fmt(v)}</div></div>${t.dots}</div>`;
    }).join("") || `<p class="muted">No binders yet.</p>`;
  }
  function tabBinders() {
    return `${x.startPanel(R.user, "soWelcome")}<div class="row bhead"><h2 class="grow">Binders</h2><button class="btn sec" data-act="openCollection">Collection</button></div>${R.user.binders.length ? listTip("binder", S) : ""}<div id="binderlist">${binderList("soOpenBinder", "", "soBinderDelete")}</div>${x.wishSection()}
    <button class="fab" data-act="soNewBinderMenu">+ New binder</button>`;
  }


  function viewBinder() {
    const b = R.user.binders.find((y) => y.id === S.view.id);
    if (!b) { S.view = null; return tabBinders(); }
    const v = value(b.slots);
    recordValue(GAME, b.id, valueIn(b.slots, 0), valueIn(b.slots, 1));
    const cells = layoutSlots(b.slots, b.sort, R.db);
    const pages = Math.max(1, Math.ceil(cells.length / 9));
    S.view.pages = pages;
    const page = Math.min(S.view.page || 0, pages - 1);
    const els = S.view.els || [];
    let html = `<div class="row mt6"><button class="icon" data-act="back" aria-label="Back"><svg class="ic" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 12H5"/><path d="M11.5 18.5L5 12l6.5-6.5"/></svg></button>
        <div class="grow"><h2 class="m0">${esc(b.name)}</h2><div class="muted">${plural(b.slots.reduce((a, s) => a + s.qty, 0), "card")} · ~${fmt(v)}</div></div>
        <button class="icon" data-act="soBinderMenu" aria-label="Binder options">${ICON.more}</button></div>
      ${valueChart(GAME, b.id)}
      ${binderControls({ p: "so", view: S.view, sorts: SORT_MODES, sort: b.sort, price: priceSwitch(), circles: elementFilter(els, "soBinderEl"), scan: x.scanIcon,
        menus: () => menusFor(menus(), FITS, b.slots.map((s) => ({ card: R.db.cardOf(s.id), print: R.db.printing(s.id) })).filter((y) => y.card), S.view.f, R.db) })}`;
    const q = (S.view.q || "").trim().toLowerCase();
    if (q || els.length || menusOn(S.view.f)) {
      const hits = [...b.slots].sort((p, r) => p.pos - r.pos).filter((s) => { const c = R.db.cardOf(s.id); return c && menusFit(FITS, S.view.f, c, [R.db.printing(s.id)], R.db) && elementsExactly(c, els) && (!q || c.lname.includes(q) || c.ltype.includes(q)); });
      const pageOf = (s) => Math.floor(cells.indexOf(s) / 9) + 1;
      return html + `<p class="muted">${plural(hits.reduce((a, s) => a + s.qty, 0), "card")} found</p><div class="grid">${hits.map((s) => {
        const c = R.db.cardOf(s.id);
        return `<div class="tile" data-act="soOpenSlot" data-id="${esc(s.id)}"><div class="rel">${slotImg(s.id)}${s.qty > 1 ? `<span class="mqty">x${s.qty}</span>` : ""}${gradeTag(s)}${badge(s.id)}</div><div class="nm">${esc(c.name)}${dots(c)} · page ${pageOf(s)}</div></div>`;
      }).join("") || `<p class="muted">No cards in this binder match.</p>`}</div>`;
    }
    if (!b.slots.length) return html + `<p class="muted">This binder is empty. Tap + Add cards at the top to fill it.</p>`;
    html += `${x.dragTip()}<div class="pager" id="pager">`;
    for (let p = 0; p < pages; p++) {
      const pc = cells.slice(p * 9, p * 9 + 9);
      const first = pc.find(Boolean);
      html += `<div class="page">${b.sort === "ELEMENT" && first ? `<div class="group-label">${esc(group(R.db.cardOf(first.id)))}</div>` : ""}<div class="pocket-grid">`;
      for (let i = 0; i < 9; i++) {
        const s = pc[i];
        const site = s && R.db.cardOf(s.id)?.site;
        html += `<div class="pocket" data-cell="${p * 9 + i}">${s ? `<div data-act="soOpenSlot" data-id="${esc(s.id)}">${site ? img(R.db.printing(s.id), R.db.cardOf(s.id).name) : slotImg(s.id)}${s.qty > 1 ? `<span class="mqty">x${s.qty}</span>` : ""}${gradeTag(s)}${badge(s.id)}</div>` : ""}</div>`;
      }
      html += `</div></div>`;
    }
    html += `</div><div class="pdots">${Array.from({ length: pages }, (_, i) => `<i class="${i === page ? "on" : ""}"></i>`).join("")}</div>`;
    queueMicrotask(() => x.showPage(page));
    return html;
  }

  // ---------------------------------------------------------- decks (constructed: avatar, spellbook, atlas)

  const deck = () => R.user.decks.find((d) => d.id === S.view?.id);
  const editDeck = (id, fn) => commit({ ...R.user, decks: R.user.decks.map((d) => (d.id === id ? fn(d) : d)) });
  const sizeText = (d) => { const { spellbook, atlas } = deckCounts(d, R.db), F = FORMATS[formatOf(d)]; return `Spellbook ${spellbook}/${F.spell}+ · Atlas ${atlas}/${F.atlas}+`; };
  const SPELL_GROUPS = ["Minion", "Magic", "Aura", "Artifact"];

  function tabDecks() {
    const tip = R.user.decks.length ? listTip("deck", S) : "";
    const own = ownedByCard(R.user, R.db);
    // search and filters, as on the Star Wars deck list
    const f = R.dq ||= { q: "", tags: new Set(), status: null, filters: false };
    const tagsOf = (d) => new Set(Object.keys(d.cards).flatMap((k) => [...(R.db.cardOf(k)?.elements || "")])), missOf = (d) => deckNeeds(d, R.db, own).reduce((a, y) => a + y.missing, 0), q = f.q.trim().toLowerCase();
    const filtering = !!(q || f.tags.size || f.status || f.fmt);
    const shown = R.user.decks.filter((d) => {
      if (q && ![d.name, d.avatar && R.db.cardOf(d.avatar)?.name].some((n) => n && n.toLowerCase().includes(q))) return false;
      if (f.tags.size) { const t = tagsOf(d); if ([...f.tags].some((k) => !t.has(k))) return false; }
      if (f.fmt && formatOf(d) !== f.fmt) return false;
      if (f.status) { const m = missOf(d); if (f.status === "complete" ? m : !m) return false; }
      return true;
    });
    const allTags = ["A", "E", "F", "W"];
    const search = R.user.decks.length ? `<div class="row my8"><input type="search" placeholder="Search decks and avatars" value="${esc(f.q)}" data-input="soDecksQ" autocomplete="off"><button class="txt" data-act="soDeckFilters">${f.tags.size || f.status || f.fmt ? "Filters •" : "Filters"}</button></div>
    ${f.filters ? `<div class="chips">${[["complete", "Complete"], ["missing", "Missing cards"]].map(([k, v]) => `<button class="chip ${f.status === k ? "on" : ""}" data-act="soDeckStatus" data-k="${k}">${v}</button>`).join("")}${formatChips(FORMATS, f)}${allTags.map((k) => `<button class="chip ${f.tags.has(k) ? "on" : ""}" data-act="soDeckTag" data-k="${esc(k)}">${ELEM_FILE[k] ? `<span class="eic">${elemImg(k)}<i class="edot e${k}"></i></span> ` : ""}${esc(ELEMENTS[k])}</button>`).join("")}</div>` : ""}
    ${filtering ? `<p class="muted">${shown.length} of ${R.user.decks.length} ${R.user.decks.length === 1 ? "deck" : "decks"}. Clear the filters to move decks.</p>` : ""}` : "";
    return `<h2>Decks</h2>${tip}${search}<div id="decklist">${shown.map((d) => {
      const av = d.avatar && R.db.cardOf(d.avatar), issues = deckIssues(d, R.db).length;
      const miss = deckNeeds(d, R.db, own).reduce((a, y) => a + y.missing, 0);
      return `<div class="list-item deck-item swipe-row" data-act="soOpenDeck" data-id="${d.id}"><button class="swipe-del" data-act="soDeleteDeckNow" data-id="${d.id}" aria-label="Delete ${esc(d.name)}">Delete</button>
        ${av ? plainBg(d.avatar) : ""}<div class="lead">${av ? plainImg(d.avatar) : `<div class="mimg"><span class="alt">No avatar</span></div>`}</div>
        <div class="grow"><div class="t">${esc(d.name)}</div><div class="muted">${esc(FORMATS[formatOf(d)].short || FORMATS[formatOf(d)].name)} · ${esc(av?.name || "No avatar yet")}</div>
        <div class="stat">${esc(sizeText(d))}${miss ? ` · <span class="bad">Missing ${miss}</span>` : ` · <span class="ok">All owned</span>`}${issues ? ` · <span class="warn">${plural(issues, "issue")}</span>` : ""}</div></div>${filtering ? "" : `<div class="handle" data-drag="${d.id}" aria-label="Move deck">${ICON.grip}</div>`}</div>`;
    }).join("") || (filtering ? `<p class="muted">No decks match these filters.</p>` : `<p class="muted">No decks yet. Make one by choosing an avatar, or import a deck list ("3 Card name" lines, with Avatar, Spellbook and Atlas sections).</p>`)}</div>
    <button class="fab" data-act="soNewDeckMenu">+ New deck</button>`;
  }

  function viewDeck() {
    const d = deck();
    if (!d) { S.view = null; return tabDecks(); }
    const av = d.avatar && R.db.cardOf(d.avatar), own = ownedByCard(R.user, R.db);
    const needs = deckNeeds(d, R.db, own), missOf = new Map(needs.map((y) => [y.c.i, y.missing]));
    const miss = needs.reduce((a, y) => a + y.missing, 0), issues = deckIssues(d, R.db);
    const rows = Object.entries(d.cards).map(([k, n]) => ({ k, n, c: R.db.cardOf(k) })).filter((y) => y.c).sort((a, b) => (a.c.cost ?? 99) - (b.c.cost ?? 99) || a.c.name.localeCompare(b.c.name));
    const spells = rows.filter((y) => !y.c.site);
    const groups = [...SPELL_GROUPS.map((t) => [`${t === "Magic" ? "Magic" : t + "s"}`, spells.filter((y) => y.c.type === t)]), ["Other", spells.filter((y) => !SPELL_GROUPS.includes(y.c.type))], ["Atlas: sites", rows.filter((y) => y.c.site)]].filter(([, r]) => r.length);
    const val = value([...(d.avatar ? [{ id: d.avatar, qty: 1 }] : []), ...rows.map((y) => ({ id: y.k, qty: y.n }))]);
    const vis = S.prefs.rVisual;
    const { spellbook, atlas } = deckCounts(d, R.db), F = FORMATS[formatOf(d)];
    // counts by kind, and the cost curve of the spellbook (sites cost nothing)
    const kindLine = [...groups.filter(([g]) => g !== "Atlas: sites"), ["Sites", rows.filter((y) => y.c.site)]].map(([g, r]) => [g, r.reduce((a, y) => a + y.n, 0)]).filter(([, n]) => n).map(([g, n]) => `${g} ${n}`).join(" · ");
    const curve = Array(8).fill(0);
    for (const { c, n } of spells) if (c.cost != null && Number.isFinite(Number(c.cost))) curve[Math.min(7, Math.max(0, Math.floor(Number(c.cost))))] += n;
    const cmax = Math.max(1, ...curve);
    return `<div class="row mt6"><button class="icon" data-act="back" aria-label="Back"><svg class="ic" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 12H5"/><path d="M11.5 18.5L5 12l6.5-6.5"/></svg></button>
        <span class="grow"></span><button class="icon" data-act="soDeckMenu" aria-label="Deck options">${ICON.more}</button></div>
      ${deckHead(d.name)}
      <div class="row mt8"><div class="w120" ${av ? `data-act="soOpenDeckCard" data-k="${esc(d.avatar)}"` : ""}>${av ? slotImg(d.avatar) : `<div class="mimg"><span class="alt">No avatar</span></div>`}</div>
        <div class="grow"><div class="muted">${esc(F.name)}${av ? ` · ${esc(av.name)}` : ""}</div>
          ${av ? `<div class="small">${esc(stats(av))}</div>` : ""}
          <button class="txt" data-act="soPickAvatar">${av ? "Change avatar" : "Choose an avatar"}</button>
          <button class="txt" data-act="soDeckFormat">Change format</button></div></div>
      <div class="row wrap mt8"><b class="${spellbook >= F.spell ? "ok" : "warn"}">Spellbook ${spellbook}/${F.spell}+</b><b class="${atlas >= F.atlas ? "ok" : "warn"}">Atlas ${atlas}/${F.atlas}+</b></div>
      ${tiles([miss ? { label: "Missing ›", value: String(miss), cls: "bad", act: "soShowMissing" } : { label: "Owned", value: String(needs.reduce((a, y) => a + y.n, 0) - miss), cls: "ok" }, { label: "Value", value: "~" + fmt(val), wide: true }])}
      <div class="row wrap mt6"><span class="grow"></span><button class="btn sec" data-act="addMissing">+ Add to collection</button></div>
      ${issues.length ? `<div class="issues">${issues.slice(0, 25).map((i) => "⚠ " + esc(i)).join("<br>")}${issues.length > 25 ? `<br>…and ${issues.length - 25} more` : ""}</div>` : `<p class="ok">✓ Follows the ${esc(F.short || F.name)} rules.</p>`}
      ${rows.length ? `<p class="stat">${esc(kindLine)}</p>` : ""}
      ${spells.length ? `<div class="muted">Cost curve (spellbook)</div>
      <div class="curve">${curve.map((n, i) => `<div>${n || ""}<div class="bar" data-h="${Math.round((n / cmax) * 80)}"></div>${i === 7 ? "7+" : i}</div>`).join("")}</div>` : ""}
      <div class="row wrap mseg"><div class="seg"><button class="${vis ? "" : "on"}" data-act="soDeckVisual" data-v="0">List</button><button class="${vis ? "on" : ""}" data-act="soDeckVisual" data-v="1">Visual</button></div>
        ${ICON.bling}${priceSwitch()}<span class="grow"></span><button class="txt" data-act="soDeckAdd" data-m="spell">+ Spells</button><button class="txt" data-act="soDeckAdd" data-m="site">+ Sites</button></div>
      ${groups.map(([g, r]) => `<h3>${esc(g)} (${r.reduce((a, y) => a + y.n, 0)})</h3>${vis
        ? `<div class="spoiler">${r.map(({ k, n, c }) => { const m = missOf.get(c.i) || 0; return `<div data-act="soOpenDeckCard" data-k="${esc(k)}"><div class="rel">${fan(k, n)}${n > 1 ? `<span class="mqty">x${n}</span>` : ""}${badge(k)}</div>${m ? `<div class="bad stat">missing ${m}</div>` : ""}</div>`; }).join("")}</div>`
        : r.map(({ k, n, c }) => { const m = missOf.get(c.i) || 0; return `<div class="drow"><span class="nm" data-act="soOpenDeckCard" data-k="${esc(k)}">${esc(c.name)}${dots(c)}${c.cost != null ? ` <span class="set">${c.cost}</span>` : ""}${m ? ` <span class="bad stat">missing ${m}</span>` : ""}</span>
          ${S.prefs.prices ? `<span class="rprice">${fmt(pv(k))}</span>` : ""}
          <button class="icon" data-act="soDeckCount" data-k="${esc(k)}" data-d="-1" aria-label="One less">${ICON.minus}</button><b>${n}</b><button class="icon" data-act="soDeckCount" data-k="${esc(k)}" data-d="1" aria-label="One more">${ICON.plus}</button></div>`; }).join("")}`).join("") || `<p class="muted">No cards yet. Use + Spells and + Sites, or import a deck list from the Decks tab.</p>`}`;
  }

  /** Search for a deck: avatars, spells (spellbook) or sites (atlas). */
  function modalPick(m) {
    const q = (m.q || "").trim().toLowerCase();
    const d = R.user.decks.find((y) => y.id === m.deckId);
    const ok = { avatar: (c) => c.avatar, spell: (c) => !c.avatar && !c.site && !/token/i.test(c.type), site: (c) => c.site }[m.mode];
    const els = m.els || [];
    const rank = (c) => (c.lname === q ? 0 : c.lname.startsWith(q) ? 1 : c.lname.includes(q) ? 2 : 3);
    const list = R.db.cards.filter((c) => ok(c) && elementsExactly(c, els) && (!q || c.lname.includes(q) || c.ltype.includes(q) || (m.mode !== "avatar" && c.ltext.includes(q))))
      .map((c) => [rank(c), c]).sort((a, b) => a[0] - b[0]).slice(0, m.mode === "avatar" ? 200 : 80).map((y) => y[1]);
    const inDeck = (c) => (d ? Object.entries(d.cards).filter(([k]) => R.db.cardOf(k)?.i === c.i).reduce((a, [, n]) => a + n, 0) : 0);
    const title = { avatar: "Choose an avatar", spell: "Add spells", site: "Add sites" }[m.mode];
    const lim = FORMATS[formatOf(d || m)].rarity === false;
    const hint = m.mode === "avatar" ? "Every deck has one avatar." : lim ? "Tap a card to add one. Limited has no copy limits by rarity." : `Tap a card to add one. Up to ${COPIES.Ordinary} of an Ordinary card, ${COPIES.Exceptional} Exceptional, ${COPIES.Elite} Elite and ${COPIES.Unique} Unique.`;
    return `<h2>${esc(title)}</h2><p class="muted">${esc(hint)}</p>
      <input type="search" id="soPickQ" placeholder="Search name, type${m.mode !== "avatar" ? " or rules text" : ""}" value="${esc(m.q || "")}" data-input="soPickQ" autocomplete="off">
      ${m.mode !== "avatar" ? elementFilter(els, "soPickEl", "mt6") : ""}
      <div class="${m.mode === "avatar" ? "grid mt8" : "mt8"}">${list.map((c) => m.mode === "avatar"
        ? `<div class="tile" data-act="soPickGo" data-c="${c.i}"><div class="rel">${cardImg(c)}</div><div class="nm">${esc(c.name)}</div></div>`
        : `<div class="drow" data-act="soPickGo" data-c="${c.i}"><span class="nm">${esc(c.name)}${dots(c)} <span class="set">${esc([c.rarity, c.type, c.cost != null ? "cost " + c.cost : ""].filter(Boolean).join(" · "))}</span></span>${inDeck(c) ? `<b>${inDeck(c)}</b>` : ""}</div>`).join("") || `<p class="muted">No cards found.</p>`}</div>
      <div class="actions"><button class="btn sec" data-act="closeModal">Done</button></div>`;
  }

  function modalDeckImport(m) {
    const r = m.result, av = r?.avatar && R.db.cardOf(r.avatar);
    const count = r ? Object.values(r.cards).reduce((a, n) => a + n, 0) : 0;
    return `<h2>Import a deck</h2>
      ${x.importTiles(m, "soDeckFile", ".txt,.csv,.json,text/plain,text/csv,application/json", true)}
      ${x.pasteOpen(m, true) ? `<div class="mt8"><textarea id="importText" placeholder="Avatar (1)&#10;1 Sorcerer&#10;&#10;Spellbook (60)&#10;4 Apprentice Wizard&#10;&#10;Atlas (30)&#10;3 Spire">${esc(m.paste || "")}</textarea>
        <p class="small muted mt6">Paste a deck list or choose a file: lines like "3 Apprentice Wizard", with or without Avatar, Spellbook and Atlas headings, as Curiosa and most Sorcery deck sites copy them, or The Collector's own .txt, .csv and .json downloads. The avatar is found by its card.</p>
        <button class="btn sec mt6" data-act="soDeckRead">Read the list</button></div>` : ""}
            ${x.linkBox(m, "sorcery", "importText", "soDeckRead")}
      ${m.error ? `<p class="bad">${esc(m.error)}</p>` : ""}
      ${r ? `<div class="panel mt8"><b>${plural(count, "card")}</b> · avatar: ${av ? esc(av.name) : `<span class="warn">none found (choose it after importing)</span>`}
          ${r.unmatched.length ? `<div class="small mt6 bad">Not found (skipped): ${r.unmatched.slice(0, 40).map((u) => esc(u.label) + (u.count > 1 ? ` ×${u.count}` : "")).join(", ")}</div>` : ""}</div>
        <input type="text" id="deckName" maxlength="60" value="${esc(m.name || r.name || av?.name || "Imported deck")}" class="mt8">
        <div class="actions"><button class="btn sec" data-act="closeModal">Cancel</button><button class="btn" data-act="soDeckImportGo">Create deck</button></div>`
      : `<div class="actions"><button class="btn sec" data-act="closeModal">Cancel</button></div>`}`;
  }

  function modalMissing(m) {
    const d = R.user.decks.find((y) => y.id === m.deckId);
    const list = deckNeeds(d, R.db, ownedByCard(R.user, R.db)).filter((y) => y.missing).sort((a, b) => a.c.name.localeCompare(b.c.name));
    return `<h2>Missing cards (${list.reduce((a, y) => a + y.missing, 0)})</h2><p class="muted">Any printing you own of the same card counts.</p>
      ${list.map((y) => `<div class="drow"><b class="bad">${y.missing}x</b><span class="nm" data-act="soOpenDeckCard" data-k="${esc(y.key)}">${esc(y.c.name)}${dots(y.c)}</span></div>`).join("")}
      <div class="actions"><button class="btn sec" data-act="soCopyMissing">Copy as list</button><button class="btn" data-act="closeModal">Close</button></div>`;
  }

  // ---------------------------------------------------------- backup page

  function viewBackup() {
    const v = S.view;
    return `<div class="row mt6"><button class="icon" data-act="back" aria-label="Back"><svg class="ic" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 12H5"/><path d="M11.5 18.5L5 12l6.5-6.5"/></svg></button><h2 class="m0">Sorcery backup &amp; restore</h2></div>
      <div class="panel"><h3 class="mt0">Export backup</h3>
        <p class="muted">Saves your Sorcery binders and decks to one file (each game has its own backup). Add a password to encrypt it (AES-256). Without the password the file can't be opened, so keep it safe.</p>
        <input type="password" id="pw1" placeholder="Password (optional)" autocomplete="new-password" data-input="pw">
        <input type="password" id="pw2" placeholder="Password again" autocomplete="new-password" data-input="pw" class="mt6">
        <p class="muted" id="pwmsg"></p>
        <button class="btn" data-act="soExport" id="expbtn">Export backup</button></div>
      <div class="panel"><h3 class="mt0">Import backup</h3>
        <p class="muted">Replaces your Sorcery binders and decks with the backup. Your current data is kept as an earlier version first.</p>
        <label class="btn sec u-if">Choose backup file<input type="file" accept=".json,application/json,text/plain" hidden data-change="soBackupFile"></label>
        ${v.opened ? `<p>Encrypted backup from ${esc(store.fmtTime(v.opened.created))}. Enter its password.</p>
          <input type="password" id="bkpw" placeholder="Backup password" autocomplete="current-password">
          <div class="row mt8"><button class="btn" data-act="soOpenEncrypted">Open</button><button class="txt" data-act="cancelOpen">Cancel</button></div>` : ""}</div>
      <div class="panel"><h3 class="mt0">Earlier versions</h3>
        <p class="muted">Kept automatically once a day and before deleting or importing. The last 10 are kept.</p>
        <div id="snaps"><p class="muted">Loading…</p></div></div>
      <p class="small">Your data stays in this browser on this device. Add The Collector to your Home Screen so the browser keeps it, and export a backup now and then.</p>`;
  }
  async function fillSnapshots() {
    const el = $("#snaps"); if (!el) return;
    const list = await store.listSnapshots(GAME);
    R.snaps = list;
    el.innerHTML = list.length ? list.map((s, i) => `<div class="drow"><span class="grow">${esc(store.fmtTime(s.time))}<br><span class="set">${esc(s.reason)}</span></span><button class="txt" data-act="soRestoreSnap" data-i="${i}">Restore</button></div>`).join("") : `<p class="muted">None yet.</p>`;
  }
  function previewBackup(text) {
    try { const u = decodeSorcery(text); S.modal = { kind: "soBackupPreview", user: u, s: checkSorcery(u, R.db) }; renderModal(); }
    catch (e) { toast(e.message); }
  }

  // ---------------------------------------------------------- main


  // ---------------------------------------------------------- shop

  /** Cards missing to build all the chosen decks at the same time (any printing you own counts). */
  function shopNeeds(decks) {
    const own = ownedByCard(R.user, R.db), by = new Map();
    for (const d of decks) for (const y of deckNeeds(d, R.db, new Map())) { const e = by.get(y.c.i) || { c: y.c, key: y.key, n: 0 }; e.n += y.n; by.set(y.c.i, e); }
    return [...by.values()].map((e) => { const o = Math.min(e.n, own.get(e.c.i) || 0); return { ...e, owned: o, missing: e.n - o }; })
      .filter((e) => e.missing).sort((a, b) => a.c.name.localeCompare(b.c.name) || (a.c.pitch || 0) - (b.c.pitch || 0));
  }

  function tabShop() {
    if (!R.shop) R.shop = new Set(R.user.decks.map((d) => d.id));
    const decks = R.user.decks.filter((d) => R.shop.has(d.id)), needs = shopNeeds(decks);
    return `<h2>Shopping list</h2><p class="muted">Cards missing to build all selected decks at the same time. Any printing or finish you own counts.</p>
      ${R.user.decks.length ? `<div class="chips">${R.user.decks.map((d) => `<button class="chip ${R.shop.has(d.id) ? "on" : ""}" data-act="soShopDeck" data-id="${d.id}">${esc(d.name)}</button>`).join("")}</div>` : `<p class="muted">No decks yet. Make one in the Decks tab.</p>`}
      ${shopPanel("sorcery", { count: plural(needs.reduce((a, y) => a + y.missing, 0), "card"), total: bothTotals(needs.map((y) => ({ n: y.missing, price: R.db.price(y.key) })), money), prices: "Prices of the printing each deck uses (Cardmarket € and TCGplayer $).", copy: "soCopyWants", none: !needs.length })}
      ${needs.map((x) => `<div class="drow"><b class="bad">${x.missing}x</b><span class="nm" data-act="soOpenDeckCard" data-k="${esc(x.key)}">${esc(x.c.name)}${dots(x.c)}<br><span class="set">own ${x.owned} of ${x.n}</span></span>${priceCell(R.db.price(x.key), money)}</div>`).join("") || (decks.length ? `<p class="ok">You own everything these decks need.</p>` : "")}
      ${blingPanel(bling.toGet(decks).map(({ key, n }) => ({ n, name: R.db.cardOf(key).name, line: `${bling.short(key)} · ${bling.where(key)}`, price: R.db.price(key), attrs: `data-act="soOpenDeckCard" data-k="${esc(key)}"` })), { esc, money, plural })}`;
  }

  function main() {
    if (R.err) return `<div class="loading"><p>${esc(R.err)}</p><button class="btn" data-act="retryLoad">Try again</button></div>`;
    if (!R.db || !R.user) { load(); return `<p class="loading">Loading Sorcery cards…</p>`; }
    if (S.view) return ({ binder: viewBinder, backup: viewBackup, deck: viewDeck }[S.view.type] || tabCards)();
    return ({ cards: tabCards, binders: tabBinders, decks: tabDecks, shop: tabShop }[S.tab] || tabCards)();
  }

  /** First visit: pick starting decks, and whether you own their cards. */
  function modalWelcome(m) {
    if (!R.db || !R.user) return x.startersLoading(m, SORCERY_STARTERS, "so", "Sorcery", R.err, FORMATS);
    const rows = SORCERY_STARTERS.map((s) => { const r = importSorceryDeck(s.list, R.db); return { s, r, n: Object.values(r.cards).reduce((a, n) => a + n, 0) }; });
    return `<h2>Starting decks</h2>
      <p class="muted">Want to begin with some ready-made Sorcery decks? You can also add them later from Decks, + New deck, Starting decks.</p>
      ${byFormat(rows, FORMATS, ({ s, r, n }) => `<label class="pick"><input type="checkbox" data-act="soWelcomePick" data-id="${esc(s.id)}" ${m.chosen.has(s.id) ? "checked" : ""}>
        <div class="lead">${r.avatar ? slotImg(r.avatar) : ""}</div>
        <div class="grow"><b>${esc(s.name)}</b><div class="muted">${plural(n, "card")}</div></div></label>`, (y) => y.s)}
      <label class="switch"><input type="checkbox" data-act="soWelcomeOwned" ${m.owned && m.chosen.size ? "checked" : ""} ${m.chosen.size ? "" : "disabled"}>
        <span><b>I own these cards</b><br><span class="muted">Adds the chosen decks' cards to your collection. Leave off to see what's missing.</span></span></label>
      <div class="actions"><button class="btn sec" data-act="closeModal">Not now</button><button class="btn" data-act="soWelcomeGo" ${m.chosen.size ? "" : "disabled"}>${m.chosen.size ? `Add ${plural(m.chosen.size, "deck")}` : "Pick decks above"}</button></div>`;
  }
  const modals = {
    soWelcome: modalWelcome,
    soDetail: modalDetail,
    soPick: modalPick,
    soDeckImport: modalDeckImport,
    soMissing: modalMissing,
    soImport: (m) => x.importModal(m, "Sorcery", "soImportFile", "soImportPaste", "soImportTarget", "soImportGo", R.user.binders,
      "CSV with a header (quantity and name, and optionally finish and set columns: Curiosa and similar exports), JSON (a list of name, quantity, finish, set), The Collector's own .txt, .csv and .json downloads, or a text list like \"3 Apprentice Wizard\" or \"1 Apprentice Wizard (foil)\"."),
    soBackupPreview: (m) => `<h2>Replace your Sorcery data?</h2><p>The backup has ${m.s.binders} binders with ${plural(m.s.cards, "card")}, and ${m.s.decks} decks.</p>
      <p class="muted">Now you have ${R.user.binders.length} binders and ${R.user.decks.length} decks. They'll be kept as an earlier version you can restore.</p>
      ${m.s.unknown ? `<p class="warn">${plural(m.s.unknown, "card")} aren't in the card data yet; they'll show once the data has them.</p>` : ""}
      <div class="actions"><button class="btn sec" data-act="closeModal">Cancel</button><button class="btn" data-act="soBackupReplace">Replace</button></div>`,
  };

  /** Sorcery cards as a CSV (Quantity, Name, Finish, Set, Product, price), which this app and most trackers import. */
  /** One Sorcery printing as a download row (set name, finish, Cardmarket EUR). */
  function soRow(id, qty, section) {
    const p = R.db.printing(id); if (!p?.card) return null;
    const [e] = R.db.price(id);
    return { qty, name: p.card.name, set: R.db.set.get(p.set)?.name || p.set || "", number: "", finish: FINISH[p.finish] || "Standard", price: e, section };
  }
  function sorceryCsv(binders) {
    const n = new Map();
    for (const b of binders) for (const sl of b.slots) if (R.db.cardOf(sl.id)) n.set(sl.id, (n.get(sl.id) || 0) + sl.qty);
    const rows = [...n].map(([id, q]) => { const p = R.db.printing(id), [e] = R.db.price(id); return [q, p.card.name, FINISH[p.finish] || "Standard", R.db.set.get(p.set)?.name || p.set, p.product || "", e != null ? Number(e.toFixed(2)) : ""]; })
      .sort((a, b) => String(a[1]).localeCompare(String(b[1])));
    return toCsv(["Quantity", "Name", "Finish", "Set", "Product", "Price EUR"], rows);
  }
  const binder = () => R.user.binders.find((b) => b.id === S.view?.id);
  const editBinder = (id, fn) => commit({ ...R.user, binders: R.user.binders.map((b) => (b.id === id ? (() => { const n = fn(b); return { ...n, slots: sortSlots(n.slots, n.sort, R.db) }; })() : b)) });

  const actions = {
    soEl: (el) => { toggle(R.cards.els, el.dataset.k); R.cards.limit = 60; render(); },
    soBinderEl: (el) => { toggle(S.view.els || (S.view.els = []), el.dataset.k); render(); },
    soMore: () => { R.cards.limit += 120; render(); },
    soOpen: (el) => { S.modal = { kind: "soDetail", c: Number(el.dataset.c), binderId: S.view?.type === "binder" ? S.view.id : target()?.id }; renderModal(); },
    soOpenSlot: (el) => {
      const c = R.db.cardOf(el.dataset.id); if (!c) return;
      S.modal = { kind: "soDetail", c: c.i, key: el.dataset.id, binderId: S.view?.type === "binder" ? S.view.id : target()?.id }; renderModal();
    },
    soPrint: (el) => { S.modal.key = el.dataset.k; renderModal(); },
    soAll: () => { S.modal.lim = (S.modal.lim || 12) + 60; renderModal(); },
    soPrintOwned: () => { S.modal.pown = !S.modal.pown; renderModal(); },
    soOwn: async (el) => {
      ensureBinder();
      const m = S.modal;
      const bid = R.user.binders.some((b) => b.id === m.binderId) ? m.binderId : target().id;
      m.binderId = bid;
      const id = el.dataset.id, d = Number(el.dataset.d);
      if (d < 0 && !R.user.binders.find((b) => b.id === bid).slots.some((s) => s.id === id)) { toast("None of this printing in that binder"); return; }
      m.key = id;
      await commit(addToBinder(R.user, bid, id, d, R.db));
      renderModal();
    },
    soNewBinderMenu: (el) => openMenu(S.menu?.anchor || el, [["New binder", "soNewBinder"], ["New wish list", "wishNew"], ["Import collection (CSV, JSON, TXT)", "soImport"], ["Export whole collection ›", "soCollectionDlMenu"]]),
    soCollectionDlMenu: () => openMenu(S.menu.anchor, [["‹ Back", "soNewBinderMenu"], ...downloadItems("soDl", 'data-w="all"', [["Spreadsheet with product (.csv)", "soCollectionCsv"]])]),
    soBinderDlMenu: () => openMenu(S.menu.anchor, [["‹ Back", "soBinderMenu"], ...downloadItems("soDl", 'data-w="binder"', [["Spreadsheet with product (.csv)", "soBinderCsv"]])]),
    soDeckDlMenu: () => openMenu(S.menu.anchor, [["‹ Back", "soDeckMenu"], ...downloadItems("soDl", 'data-w="deck"', [["Curiosa list (.txt)", "soDeckDownload"]])]),
    soDl: (el) => {
      closeMenu();
      const f = el.dataset.f, w = el.dataset.w, date = new Date().toLocaleDateString("en-CA");
      if (w === "deck") {
        const d = deck(), cards = Object.entries(d.cards);
        const site = (k) => R.db.cardOf(k)?.site;
        return download(...listFile(f, d.name, { game: "Sorcery: Contested Realm", type: "deck", name: d.name, format: FORMATS[formatOf(d)]?.name },
          deckRows([["Avatar", d.avatar ? { [d.avatar]: 1 } : {}], ["Spellbook", Object.fromEntries(cards.filter(([k]) => !site(k)))], ["Atlas", Object.fromEntries(cards.filter(([k]) => site(k)))]], soRow)));
      }
      const bs = w === "all" ? R.user.binders : [binder()];
      download(...listFile(f, w === "all" ? `sorcery-collection-${date}` : bs[0].name, { game: "Sorcery: Contested Realm", type: w === "all" ? "collection" : "binder", name: w === "all" ? "Whole collection" : bs[0].name }, binderRows(bs, soRow, w === "all")));
    },
    soCollectionCsv: () => { closeMenu(); download(fileName(`sorcery-collection-${new Date().toLocaleDateString("en-CA")}`, "csv"), sorceryCsv(R.user.binders), "text/csv"); },
    soBinderCsv: () => { closeMenu(); const b = binder(); download(fileName(b.name, "csv"), sorceryCsv([b]), "text/csv"); },
    soImport: () => { closeMenu(); S.modal = { kind: "soImport" }; renderModal(); },
    soImportPaste: () => { const t = $("#importText").value; S.modal.paste = t; readImport(t); },
    soImportTarget: (el) => { S.modal.target = el.dataset.id; },
    soImportGo: async () => {
      const m = S.modal, r = m.result, tgt = m.target ?? "new";
      let user = R.user, bid;
      if (tgt === "new" || !user.binders.some((b) => String(b.id) === String(tgt))) {
        const b = { id: newId(), name: x.importName(m, user.binders).used, trade: false, sort: "ELEMENT", slots: [] };
        user = { ...user, binders: [...user.binders, b] }; bid = b.id;
      } else bid = Number(tgt);
      for (const [id, n] of Object.entries(r.add)) user = addToBinder(user, bid, id, n, R.db);
      closeModal();
      await commit(user, "import collection");
      x.scanned(m);
      toast(`Imported ${plural(Object.values(r.add).reduce((a, n) => a + n, 0), "card")} into ${user.binders.find((b) => b.id === bid)?.name || "your binder"}`);
    },
    soNewBinder: () => { closeMenu(); S.modal = { kind: "prompt", title: "New binder", value: "", trade: false, yes: "Create", then: "soCreateBinder" }; renderModal(); $("#promptIn")?.focus(); },
    soOpenBinder: (el) => { S.view = { type: "binder", id: Number(el.dataset.id), page: 0 }; S.prefs.rtarget = Number(el.dataset.id); render(); },
    soBinderMenu: (el) => { const b = binder(); openMenu(S.menu?.anchor || el, [[b.trade ? "Unmark trade binder" : "Mark as trade binder", "soBinderTrade"], ["Copy card list", "soBinderCopy"], ["Download ›", "soBinderDlMenu"], ["Save for offline", "soBinderOffline"], ["Cover colour", "soBinderCover"], ["Rename", "soBinderRename"], ["Delete binder", "soBinderDelete"]]); },
    soBinderTrade: () => { closeMenu(); editBinder(S.view.id, (b) => ({ ...b, trade: !b.trade })); },
    soBinderCopy: async () => {
      closeMenu();
      const lines = [...binder().slots].sort((p, q) => p.pos - q.pos).map((s) => {
        const p = R.db.printing(s.id), e = R.db.price(s.id)[0];
        return p ? `${s.qty} ${p.card.name} [${label(p)}]${e != null ? ` ~€${e.toFixed(2)}` : ""}` : null;
      }).filter(Boolean);
      await copy(lines.join("\n"), "Card list copied");
    },
    soBinderOffline: () => { closeMenu(); const b = binder(); offline.open(sorcerySpec(`sorcery:binder:${b.id}`, b.name, b.slots.map((s) => s.id))); },
    soBinderCover: () => { closeMenu(); const b = binder(); S.modal = { kind: "info", title: "Cover colour", html: coverPicker("soSetCover", coverOf(b)) }; renderModal(); },
    soSetCover: (el) => { const c = el.dataset.c; editBinder(S.view.id, (x) => { const n = { ...x }; if (c) n.colour = c; else delete n.colour; return n; }); S.modal = null; renderModal(); },
    soBinderRename: () => { closeMenu(); S.modal = { kind: "prompt", title: "Rename binder", value: binder().name, then: "soRenameBinder" }; renderModal(); },
    soBinderDelete: (el) => { closeMenu(); const id = Number(el?.dataset?.id) || S.view?.id, b = R.user.binders.find((y) => y.id === id); if (!b) return; S.modal = { id, kind: "confirm", title: `Delete ${b.name}?`, text: `The ${plural(b.slots.reduce((a, s) => a + s.qty, 0), "card")} in it will no longer count as owned. You can undo it from Backup & restore, Earlier versions.`, yes: "Delete", danger: true, then: "soDeleteBinder" }; renderModal(); },

    soDeckFilters: () => { R.dq.filters = !R.dq.filters; render(); },
    soDeckStatus: (el) => { R.dq.status = R.dq.status === el.dataset.k ? null : el.dataset.k; render(); },
    soDeckTag: (el) => { const t = R.dq.tags, k = el.dataset.k; t.has(k) ? t.delete(k) : t.add(k); render(); },
    soNewDeckMenu: (el) => openMenu(S.menu?.anchor || el, [["New Constructed deck", "soNewDeck", 'data-f="constructed"'], ["New Limited deck (Sealed or Draft)", "soNewDeck", 'data-f="limited"'], ["Starting decks ›", "soStarterMenu"], ["Import a deck list", "soDeckImportOpen"]]),
    soStarterMenu: () => openMenu(S.menu.anchor, [["‹ Back", "soNewDeckMenu"], ...SORCERY_STARTERS.map((s) => [s.name, "soStarter", `data-id="${s.id}"`])]),
    soWelcomePick: (el) => { const c = S.modal.chosen, id = el.dataset.id; c.has(id) ? c.delete(id) : c.add(id); renderModal(); },
    soWelcomeOwned: () => { S.modal.owned = !S.modal.owned; renderModal(); },
    soWelcomeGo: async () => {
      const m = S.modal; if (!m.chosen.size) return;
      closeModal();
      const b = ensureBinder(); // may make the first binder, so it comes before the copy below
      let user = { ...R.user, decks: [...R.user.decks] }, added = 0;
      for (const s of SORCERY_STARTERS.filter((y) => m.chosen.has(y.id))) {
        const r = importSorceryDeck(s.list, R.db);
        const d = { id: newId(), name: s.name.slice(0, 60), format: s.format, avatar: r.avatar, cards: r.cards };
        user.decks.push(d);
        if (m.owned) for (const [k, n] of [[d.avatar, 1], ...Object.entries(d.cards)]) if (k) { user = addToBinder(user, b.id, k, n, R.db); added += n; }
      }
      await commit(user, "add starting decks");
      toast(`Added ${plural(m.chosen.size, "deck")}${added ? ` and ${plural(added, "card")} to ${b.name}` : ""}.`);
    },
    soStarter: (el) => {
      closeMenu();
      const s = SORCERY_STARTERS.find((y) => y.id === el.dataset.id); if (!s) return;
      // the same starting deck again: ask first, so a double tap doesn't make a second copy
      if (R.user.decks.some((d) => d.name === s.name.slice(0, 60))) { S.modal = { kind: "confirm", title: `Add ${s.name} again?`, text: "You already have this deck. Adding it again makes a second copy.", yes: "Add again", then: "soStarterGo", sid: s.id }; renderModal(); return; }
      confirms.soStarterGo({ sid: s.id });
    },
    soNewDeck: (el) => { closeMenu(); S.modal = { kind: "soPick", mode: "avatar", q: "", create: true, format: FORMATS[el?.dataset?.f] ? el.dataset.f : "constructed" }; renderModal(); },
    soDeckFormat: (el) => formatMenu(el, "soDeckMenu", Object.entries(FORMATS).map(([k, f]) => [(formatOf(deck()) === k ? "✓ " : "") + f.name, "soSetFormat", `data-f="${k}"`])),
    soSetFormat: (el) => { closeMenu(); if (FORMATS[el.dataset.f]) editDeck(S.view.id, (y) => ({ ...y, format: el.dataset.f })); },
    soDeckImportOpen: () => { closeMenu(); S.modal = { kind: "soDeckImport" }; renderModal(); $("#importText")?.focus(); },
    soDeckRead: () => { S.modal.paste = $("#importText").value; readDeck(S.modal.paste); },
    soDeckImportGo: async () => {
      const r = S.modal.result, name = ($("#deckName")?.value || "").trim() || "Imported deck";
      const d = { id: newId(), name: name.slice(0, 60), avatar: r.avatar, cards: r.cards, ...(r.format && r.format !== "constructed" ? { format: r.format } : {}) };
      closeModal();
      await commit({ ...R.user, decks: [d, ...R.user.decks] }, "import deck");
      S.view = { type: "deck", id: d.id }; render();
    },
    soOpenDeck: (el) => { S.view = { type: "deck", id: Number(el.dataset.id) }; render(); },
    soOpenDeckCard: (el) => { const k = el.dataset.k, c = R.db.cardOf(k); if (!c) return; S.modal = { kind: "soDetail", c: c.i, key: k, deckKey: k, binderId: target()?.id }; renderModal(); },
    soShopDeck: (el) => { const id = Number(el.dataset.id); R.shop.has(id) ? R.shop.delete(id) : R.shop.add(id); render(); },
    soCopyWants: () => copy(shopNeeds(R.user.decks.filter((d) => R.shop.has(d.id))).map((x) => `${x.missing} ${x.c.name}`).join("\n"), "Wants list copied. The steps are under the buttons."),
    soPickAvatar: () => { S.modal = { kind: "soPick", mode: "avatar", q: "", deckId: S.view.id }; renderModal(); },
    soDeckAdd: (el) => { S.modal = { kind: "soPick", mode: el.dataset.m, q: "", deckId: S.view.id }; renderModal(); $("#soPickQ")?.focus(); },
    soPickEl: (el) => { toggle(S.modal.els || (S.modal.els = []), el.dataset.k); renderModal(); },
    soPickGo: async (el) => {
      const m = S.modal, c = R.db.cards[Number(el.dataset.c)], k = c.def;
      if (m.create) {
        const d = { id: newId(), name: c.name.slice(0, 60), format: m.format || "constructed", avatar: k, cards: {} };
        closeModal(); await commit({ ...R.user, decks: [d, ...R.user.decks] });
        S.view = { type: "deck", id: d.id }; render(); return;
      }
      const id = m.deckId;
      if (m.mode === "avatar") { closeModal(); await editDeck(id, (d) => ({ ...d, avatar: k })); return; }
      const d = R.user.decks.find((y) => y.id === id);
      const have = Object.entries(d.cards).find(([kk]) => R.db.cardOf(kk)?.i === c.i);
      const n = have ? have[1] : 0, max = copiesAllowed(c, formatOf(d));
      if (n >= max) { toast(`${c.name}: ${max === 1 ? "only 1 copy" : `at most ${max} copies`} (${c.rarity || "Ordinary"})`); return; }
      await editDeck(id, (y) => ({ ...y, cards: { ...y.cards, [have ? have[0] : k]: n + 1 } }));
      const cnt = deckCounts(R.user.decks.find((y) => y.id === id), R.db);
      toast(`Added ${c.name} · ${c.site ? `atlas ${cnt.atlas}` : `spellbook ${cnt.spellbook}`}`);
      renderModal(); $("#soPickQ")?.focus();
    },
    soDeckCount: (el) => {
      const k = el.dataset.k, dd = Number(el.dataset.d), d = deck(), c = R.db.cardOf(k);
      const total = Object.entries(d.cards).filter(([kk]) => R.db.cardOf(kk)?.i === c.i).reduce((a, [, n]) => a + n, 0);
      if (dd > 0 && total >= copiesAllowed(c, formatOf(d))) { toast(`At most ${copiesAllowed(c, formatOf(d))} (${c.rarity || "Ordinary"})`); return; }
      editDeck(S.view.id, (y) => { const cards = { ...y.cards }; const n = (cards[k] || 0) + dd; if (n <= 0) delete cards[k]; else cards[k] = Math.min(99, n); return { ...y, cards }; });
    },
    soDeckUsePrint: (el) => {
      const from = S.modal.deckKey, to = el.dataset.k;
      S.modal.deckKey = to; S.modal.key = to;
      editDeck(S.view.id, (y) => {
        if (y.avatar === from) return { ...y, avatar: to };
        const cards = { ...y.cards }; const n = cards[from] || 1; delete cards[from]; cards[to] = (cards[to] || 0) + n; return { ...y, cards };
      });
      toast("The deck now uses this printing"); renderModal();
    },
    soDeckRemove: () => { const k = S.modal.deckKey; closeModal(); editDeck(S.view.id, (y) => { const cards = { ...y.cards }; delete cards[k]; return { ...y, cards }; }); },
    soDeckVisual: (el) => { S.prefs.rVisual = el.dataset.v === "1"; store.setPref("rVisual", S.prefs.rVisual); render(); },
    soShowMissing: () => { S.modal = { kind: "soMissing", deckId: S.view.id }; renderModal(); },
    soCopyMissing: () => {
      const d = R.user.decks.find((y) => y.id === S.modal.deckId);
      copy(deckNeeds(d, R.db, ownedByCard(R.user, R.db)).filter((y) => y.missing).map((y) => `${y.missing} ${y.c.name}`).join("\n"), "Missing cards copied. In Cardmarket: name a new wants list, open it, then tap Add Deck List and paste.");
    },
    soDeckMenu: (el) => openMenu(S.menu?.anchor || el, [["Change format", "soDeckFormat", 'data-from="menu"'], ["Copy deck list (Curiosa)", "soDeckCopy"], ["Download ›", "soDeckDlMenu"], ["Bling up", "blingOpen"], ["Add cards to collection", "addMissing"], ["Save for offline", "soDeckOffline"], ["Rename", "soDeckRename"], ["Delete deck", "soDeckDelete"]]),
    soDeckCopy: () => { closeMenu(); copy(deckText(deck(), R.db), "Deck list copied"); },
    soDeckDownload: () => { closeMenu(); const d = deck(); download(fileName(d.name, "txt"), deckText(d, R.db), "text/plain"); },
    soDeckOffline: () => { closeMenu(); const d = deck(); offline.open(sorcerySpec(`sorcery:deck:${d.id}`, d.name, [d.avatar, ...Object.keys(d.cards)].filter(Boolean))); },
    soDeckRename: () => { closeMenu(); S.modal = { kind: "prompt", title: "Rename deck", value: deck().name, then: "soRenameDeck" }; renderModal(); },
    soDeleteDeckNow: (el) => { const d = R.user.decks.find((x) => x.id === Number(el.dataset.id)); if (!d) return; confirms.soDeleteDeck({ id: d.id }); toast(`Deleted ${d.name}. You can undo it from Backup & restore, Earlier versions.`); },
    soDeckDelete: (el) => { closeMenu(); const id = el?.dataset?.id ? Number(el.dataset.id) : S.view?.id; const d = R.user.decks.find((x) => x.id === id); if (!d) return; S.modal = { id, kind: "confirm", title: `Delete ${d.name}?`, text: "You can undo it from Backup & restore, Earlier versions.", yes: "Delete", danger: true, then: "soDeleteDeck" }; renderModal(); },

    soMenu: (el) => openMenu(el, [["Account & sync", "openSync"], ["Backup & restore", "soOpenBackup"], x.liteItem(), ["About and data", "soAbout"]]),
    soOpenBackup: () => { closeMenu(); S.view = { type: "backup" }; render(); fillSnapshots(); },
    soAbout: () => {
      closeMenu();
      const np = Object.keys(R.db.prices).length;
      const pics = R.db.cards.reduce((a, c) => a + c.prints.filter((p) => p.pic).length, 0);
      S.modal = { kind: "info", title: "About The Collector (Sorcery)", html: `<p>${esc(FAN_NOTICE)}</p>
        <p class="muted">${plural(R.db.cards.length.toLocaleString(), "card")}, ${R.db.keyCard.size.toLocaleString()} printings in ${R.db.sets.length} sets, from Sorcery's public card API, updated with each site update. Pictures for ${pics.toLocaleString()} printings, from the picture folder that the game's makers share for fan sites, made smaller for phones.</p>
        <p class="muted">${np ? `Prices: Cardmarket trend in euros${R.db.priceDate ? ", from " + esc(R.db.priceDate.slice(0, 10)) : ""}. They are per card, not per printing: the lowest trend among Cardmarket's versions of the card, normal for standard printings and foil for foils.` : "Prices: not available yet."}${Object.keys(R.db.usd).length ? " TCGplayer $: market price per printing, from TCGplayer daily data (tcgcsv.com)." : ""}</p>
        <p class="muted">Your Sorcery binders and decks are stored only in this browser on this device, separately from your other games. With Account &amp; sync on, they sync to your other devices like your other games.</p>` };
      renderModal();
    },
    soExport: async () => {
      const p1 = $("#pw1").value, p2 = $("#pw2").value;
      if (p1 && (p1.length < 8 || p1 !== p2)) return;
      $("#expbtn").disabled = true; $("#expbtn").textContent = "Working…";
      try {
        const text = await store.writeBackupText(encodeSorcery(R.user), p1 || null, BACKUP);
        $("#pw1").value = ""; $("#pw2").value = "";
        download(`the-collector-sorcery-backup-${new Date().toLocaleDateString("en-CA")}.json`, text);
      } catch (e) { toast("Couldn't export: " + e.message); }
      $("#expbtn").disabled = false; $("#expbtn").textContent = "Export backup";
    },
    soOpenEncrypted: async () => {
      const pw = $("#bkpw").value; if (!pw) return;
      try { previewBackup(await store.readBackupText(S.view.opened, pw)); S.view.opened = null; } catch (e) { toast(e.message); }
    },
    soBackupReplace: async () => { const u = resortAll(S.modal.user); closeModal(); S.view = null; await commit(keepWants(u, R.user), "before import backup"); toast("Backup imported"); },
    soRestoreSnap: (el) => { const s = R.snaps[Number(el.dataset.i)]; S.modal = { kind: "confirm", title: "Restore this version?", text: `Your Sorcery binders go back to ${store.fmtTime(s.time)}. Your current data is kept as an earlier version first.`, yes: "Restore", then: "soRestoreGo", snap: s }; renderModal(); },
  };

  const prompts = {
    soCreateBinder: (name) => { const b = { id: newId(), name, trade: $("#promptTrade")?.checked || false, sort: "ELEMENT", slots: [] }; commit({ ...R.user, binders: [...R.user.binders, b] }); },
    soRenameBinder: (name) => editBinder(S.view.id, (b) => ({ ...b, name })),
    soRenameDeck: (name) => editDeck(S.view.id, (d) => ({ ...d, name })),
  };
  const confirms = {
    soStarterGo: async (m) => {
      const s = SORCERY_STARTERS.find((y) => y.id === m.sid); if (!s) return;
      const r = importSorceryDeck(s.list, R.db);
      const d = { id: newId(), name: s.name.slice(0, 60), format: s.format, avatar: r.avatar, cards: r.cards };
      await commit({ ...R.user, decks: [d, ...R.user.decks] }, "add starting deck");
      S.view = { type: "deck", id: d.id }; render();
      toast(`Added ${s.name}${s.format === "precon" ? " as a Precon deck (36 spells, 16 sites)" : ""}. ${s.source}.`);
    },
    soDeleteDeck: async (m) => { const id = m.id; if (S.view?.id === id) S.view = null; await commit({ ...R.user, decks: R.user.decks.filter((d) => d.id !== id) }, "delete deck"); },
    soDeleteBinder: async (m) => { const id = m.id; if (S.view?.id === id) S.view = null; await commit({ ...R.user, binders: R.user.binders.filter((b) => b.id !== id) }, "delete binder"); },
    soRestoreGo: async (m) => { try { await commit(keepWants(resortAll(decodeSorcery(m.snap.data)), R.user), "before restore"); toast("Restored"); fillSnapshots(); } catch { toast("That version couldn't be read"); } },
  };
  const inputs = {
    soDecksQ: (v) => { R.dq.q = v; x.rerenderKeepFocus(); },
    soPickQ: (v) => { S.modal.q = v; renderModal(); },
    soPrintQ: (v) => { S.modal.pq = v; renderModal(); },
    soCardsQ: (v) => { R.cards.q = v; R.cards.limit = 60; x.rerenderKeepFocus(); },
    soBinderQ: (v) => { S.view.q = v; x.rerenderKeepFocus(); },
  };
  function readDeck(text) {
    try { S.modal.result = importSorceryDeck(text, R.db); S.modal.error = null; }
    catch (e) { S.modal.result = null; S.modal.error = e.message; }
    renderModal();
  }
  function readImport(text, file) {
    x.nameImport(S.modal, text, file);
    try { S.modal.result = importSorceryCollection(text, R.db, parseCsv); S.modal.error = null; }
    catch (e) { S.modal.result = null; S.modal.error = e.message; }
    renderModal();
  }
  const changes = {
    soDeckFile: async (_v, el) => {
      const f = el.files[0]; el.value = "";
      if (!f) return;
      if (f.size > 2e6) { S.modal.error = "That file is too big for a deck list"; renderModal(); return; }
      S.modal.paste = await f.text(); readDeck(S.modal.paste);
    },
    soImportFile: async (_v, el) => {
      const f = el.files[0]; el.value = "";
      if (!f) return;
      if (f.size > 5e6) { S.modal.error = "That file is too big for a collection export"; renderModal(); return; }
      S.modal.paste = null; readImport(await f.text(), f.name);
    },
    soDetailBinder: (v) => { S.modal.binderId = Number(v); S.prefs.rtarget = Number(v); renderModal(); },
    soBinderSort: (v) => editBinder(S.view.id, (b) => ({ ...b, sort: v })),
    soBackupFile: async (_v, el) => {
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
    const b = R.user.binders.find((y) => y.id === S.view?.id);
    if (!b) return null;
    return { slots: b.slots, cells: layoutSlots(b.slots, b.sort, R.db),
      apply: (from, to) => commit({ ...R.user, binders: R.user.binders.map((y) => (y.id === b.id ? { ...y, sort: "MANUAL", slots: moveSlot(y.slots, from, to) } : y)) }) };
  }

  /** The binders or decks and how to save a new order, for dragging rows of a list. */
  const listDragCtx = (kind) => ({ rows: R.user[kind], save: (rows) => commit({ ...R.user, [kind]: rows }, null, false) }); // the list already shows the new order

  /** What the scanner needs from this game (see pictureGame in scan-game.js). */
  const SCAN = pictureGame({
    db: () => R.db, file: "sorcery/hashes.json", list: "scanList-sorcery", review: "soImport", name: (id) => R.db.cardOf(id)?.name || "",
    foils: true, pick: pickFoil((id) => R.db.printing(id)?.finish === "f"), rank: (id) => { const p = R.db.printing(id); return p ? R.db.score(p) : 0; },
    show: (id) => { const p = R.db.printing(id); return p && { pic: img({ ...p, foil: false, finish: "s" }, p.card.name), name: esc(p.card.name) + dots(p.card), line: label(p) }; },
  });
  const scan = () => R.db && R.user && SCAN;

  /** What the Collection page needs from this game: every printing, pictures, prices and the action that opens a card. */
  let printsMemo = null;
  const collection = () => R.db && R.user && {
    db: R.db, user: R.user, open: "soOpenSlot", img: slotImg, need: () => true, keyOf: (id) => id,
    sets: R.db.sets, setOf: (id) => R.db.printing(id)?.set || "", name: (id) => R.db.cardOf(id)?.name || id, price: (id) => R.db.price(id),
    prints: () => (printsMemo?.db === R.db ? printsMemo.list : (printsMemo = { db: R.db, list: R.db.cards.flatMap((c) => c.prints.map((p) => ({ id: p.key, set: p.set, card: c.i, main: p.key === c.def }))) }).list),
  };
  /** Clears the Cards-tab search and filters and the deck list search, when another game is picked. */
  /** The card page's graded panel: the binder chosen there and which of its slots are this card (see gradedPanel in app.js). */
  function grading() {
    const m = S.modal; if (m?.kind !== "soDetail" || !R.db) return null;
    const c = R.db.cards[m.c]; if (!c) return null;
    const b = R.user.binders.find((y) => y.id === m.binderId) || target(); if (!b) return null;
    return { binder: b, belongs: (id) => R.db.cardOf(id) === c, label: (id) => { const p = R.db.printing(id); return p ? label(p) : id; }, edit: editBinder };
  }
  /** This game's side of the wish lists (js/wish.js). */
  const wish = {
    id: "sorcery", user: () => R.user, save: commit, pic: slotImg, price: (id) => R.db.price(id), row: (id, n) => soRow(id, n, ""), open: "soOpenSlot", tcg: "Sorcery: Contested Realm", sort: "ELEMENT",
    about: (id) => { const p = R.db.printing(id); return { name: p?.card.name || id, line: p ? label(p) : "" }; },
    add: (user, bid, id, n) => addToBinder(user, bid, id, n, R.db), binder: () => target(),
  };
  const resetFilters = () => { R.cards = newCards(); R.dq = null; };
  const clearCards = () => { R.cards = newCards(); };
  return { wish, scan, resetFilters, clearCards, cards: () => R.cards, grading, adding, bling, missing, addMissing, priceChanged, deckFilter: () => R.dq, binderList, collection, reload, refreshDb, retry, dragCtx, listDragCtx, main, modals, actions, prompts, confirms, inputs, changes, load, tabs: ["cards", "binders", "decks", "shop"], menu: actions.soMenu, key: () => (S.view ? `${S.view.type}:${S.view.id ?? ""}` : S.tab) };
}
