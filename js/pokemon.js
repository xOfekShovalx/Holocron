// The Collector: the Pokémon TCG side (cards, binders, decks, shopping list, import and export, backups).
// app.js passes in its shared helpers; everything Pokémon-specific lives here and in pokemon-logic.js.
import { keepWants, pokemonLine } from "./wants.js";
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
  scanPick, PokemonDb, serieName, TYPES, TYPE_ORDER, KINDS, subName, SORT_MODES, group, hasTypes, sortSlots, layoutSlots, ownedMap, ownedByCard, addToBinder,
  cardMatches, encodePokemon, decodePokemon, checkPokemon, energy, energies, importPokemonCollection, liveLine,
  DECK_SIZE, COPIES, FORMATS, formatOf, formatRule, legalIn, isBasicEnergy, ruleName, deckKey, deckCounts, deckIssues, deckNeeds, deckText, importPokemonDeck,
  FITS, filterMenus,
} from "./pokemon-logic.js";
import { POKEMON_STARTERS as LISTED } from "./pokemon-starters.js";
import { byFormat, inFormatOrder } from "./starters.js";
import { moveSlot, parseCsv, fileName, binderRows, deckRows, listFile, downloadItems, tcgTxt } from "./logic.js";

/** The starting decks, format by format. */
const POKEMON_STARTERS = inFormatOrder(LISTED, FORMATS);

const KEY = "pokemon-user", GAME = "pokemon", BACKUP = "collector-pokemon-backup";
export const FAN_NOTICE = "Unofficial fan-made tracker, not affiliated with or endorsed by Nintendo, Creatures, GAME FREAK or The Pokémon Company. Pokémon and its card names and images are their property. Card data and pictures: TCGdex (open database, MIT licence). Prices: Cardmarket and TCGplayer.";
const BACK = `<svg class="ic" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 12H5"/><path d="M11.5 18.5L5 12l6.5-6.5"/></svg>`;

export function install(x) {
  const { S, priceSwitch, priceBadge, recordValue, valueChart, offline, $, esc, money, plural, newId, toast, render, renderModal, closeModal, openMenu, formatMenu, closeMenu, copy, download, store, fetchJson } = x;
  // a fresh Cards-tab search and filters; switching games starts the next game from these
  const newCards = () => ({ q: "", types: [], kind: "", sub: "", rarity: "", set: "", mark: "", format: "", owned: false, sort: "", limit: 60 });
  const P = (S.pk = { db: null, user: null, err: null, loading: false, cards: newCards() });

  /** One row of energy discs; several can be picked, and a card has to have all of them. */
  const typeFilter = (on, act, cls = "my6") => `<div class="manas pens ${cls}" role="group" aria-label="Energy types">${TYPE_ORDER.map((k) => `<button class="mcol pk${k} ${on.includes(k) ? "on" : ""}" data-act="${act}" data-k="${k}" title="${TYPES[k]}" aria-label="${TYPES[k]}" aria-pressed="${on.includes(k)}">${energy(k)}</button>`).join("")}</div>`;
  const toggle = (a, k) => { const i = a.indexOf(k); i < 0 ? a.push(k) : a.splice(i, 1); };

  // ---------------------------------------------------------- data

  async function load() {
    if (P.db || P.loading) return;
    P.loading = true;
    try {
      const [cards, prices] = await Promise.all([fetchJson("pokemon/cards.json"), fetchJson("pokemon/prices.json").catch(() => null)]);
      P.db = new PokemonDb(cards, prices); P.db.priceSrc = S.prefs.priceSrc;
    } catch (e) { P.err = "Couldn't load the Pokémon card data. Check your connection and try again. (" + e.message + ")"; P.loading = false; render(); if (S.modal?.kind === "pkWelcome") renderModal(); return; }
    P.user = await loadUser().catch((e) => { P.notice = store.trouble(e); return fresh(); });
    P.user = resortAll(P.user);
    P.loading = false;
    if (P.notice) S.modal = { kind: "info", title: "The Collector", html: `<p>${esc(P.notice)}</p>` };
    // the first visit to this game (nothing saved yet, not syncing from another device): offer the starting decks once
    else if (!P.user.decks.length && !P.user.binders.some((b) => b.slots.length) && !x.signedIn?.() && !(await store.getPref(GAME + "-starters-offered").catch(() => true))) {
      await store.setPref(GAME + "-starters-offered", true);
      if (S.modal?.kind !== "pkWelcome") S.modal = { kind: "pkWelcome", chosen: new Set(), owned: false };
    }
    if (S.game === GAME) render();
    if (S.modal?.kind === "pkWelcome") renderModal(); // an early starting-decks dialog fills in now
    loadText(P.db);
  }
  /** The attacks, abilities and rules text come second, in the background, so the cards open sooner on a slow connection. */
  async function loadText(db) {
    try {
      const t = await fetchJson("pokemon/text.json");
      if (P.db !== db) return;
      db.setText(t);
      if (S.game === GAME) { if (S.modal?.kind === "pkDetail") renderModal(); else if (P.cards.q && P.cards.in !== "name") x.rerenderKeepFocus(); }
    } catch { P.textFailed = true; }
  }
  /** Whether the attacks and abilities are here: Cardmarket finds no Pokémon by its name alone, so its lists wait for them. */
  function attacksHere() {
    if (P.db.hasText) return true;
    if (P.textFailed) { P.textFailed = false; loadText(P.db); }
    toast("Cardmarket needs the attack names, and they're still downloading. Try again in a moment.");
    return false;
  }
  const fresh = () => ({ binders: [{ id: newId(), name: "My collection", trade: false, sort: "TYPE", slots: [] }], decks: [] });
  async function loadUser() {
    const text = await store.openText(KEY);
    if (text == null) { const u = fresh(); await store.saveText(KEY, encodePokemon(u)); return u; }
    try {
      const u = decodePokemon(text);
      const snaps = await store.listSnapshots(GAME).catch(() => []);
      if (!snaps.length || snaps[0].time < Date.now() - 864e5) store.snapshotText(text, "daily", GAME);
      return u;
    } catch {
      await store.keepBroken(text, KEY);
      for (const snap of await store.listSnapshots(GAME)) {
        try { const u = decodePokemon(snap.data); await store.saveText(KEY, snap.data); P.notice = `Your Pokémon data couldn't be read, so The Collector restored the version from ${store.fmtTime(snap.time)}. The damaged copy was kept.`; return u; } catch { /* next */ }
      }
      P.notice = "Your Pokémon data couldn't be read and no earlier version was found. The damaged copy was kept; you can import a backup.";
      return fresh();
    }
  }
  async function commit(user, reason, draw = true) {
    if (reason) await store.snapshotText(encodePokemon(P.user), reason, GAME);
    P.user = user;
    if (draw) render();
    try { await store.saveText(KEY, encodePokemon(user)); x.syncChanged?.(GAME); } catch (e) { toast(store.notSaved(e)); }
  }
  /** Newer card data arrived in the background (the saved copy opened first): swap it in. */
  async function refreshDb(path = "") {
    if (!P.db) return !P.loading;
    if (path.includes("/pokemon/text")) { const t = await fetchJson("pokemon/text.json"); P.db.setText(t); return true; }
    const [cards, prices] = await Promise.all([fetchJson("pokemon/cards.json"), fetchJson("pokemon/prices.json").catch(() => null)]);
    const db = new PokemonDb(cards, prices); db.priceSrc = S.prefs.priceSrc;
    P.db = db;
    loadText(db);
    return true;
  }
  /** Try again after the cards didn't load: main() starts the download again. */
  function retry() { P.err = null; render(); }
  /** Data that arrived from another device (sync). */
  function reload(text) { if (P.db) { P.user = resortAll(decodePokemon(text)); render(); } else P.user = null; }
  /** The price source changed: binders in price order follow it (the new order is saved with the next change). */
  function priceChanged() { if (P.db) { P.db.priceSrc = S.prefs.priceSrc; if (P.user) P.user = resortAll(P.user); } }
  const resortAll = (u) => ({ ...u, binders: u.binders.map((b) => ({ ...b, slots: sortSlots(b.slots, b.sort, P.db) })) });
  const target = () => P.user.binders.find((b) => b.id === S.prefs.pktarget) || P.user.binders.find((b) => !b.trade) || P.user.binders[0] || null;
  function ensureBinder() {
    if (!P.user.binders.length) P.user = { ...P.user, binders: fresh().binders }; // the decks and wish lists stay
    return target();
  }

  // ---------------------------------------------------------- pieces

  /** A card picture from TCGdex's picture server; the card page plays the foil shine once for holo versions. */
  function img(p, name, { cls = "", big = false } = {}) {
    const src = P.db.img(p, big);
    const f = p?.foil ? `mfx ${big ? "play" : ""}` : "";
    const tag = p && p.vcode !== "n" && p.vcode !== "h" ? shortVer(p.version) : "";
    return `<div class="mimg ${f} ${cls}">${src ? `<img loading="lazy" decoding="async" ${x.picSrc(src, big)} alt="${esc(name)}">` : ""}<span class="alt">${esc(name)}</span>${tag ? `<span class="ftag">${esc(tag)}</span>` : ""}</div>`;
  }
  const shortVer = (v) => (v.length > 14 ? v.slice(0, 13) + "…" : v);
  const slotImg = (id) => { const p = P.db.printing(id); return img(p, p?.card.name || id); };
  const cardImg = (c) => img(P.db.printing(c.def), c.name);
  // the price source chosen in the menu: Cardmarket euros, or TCGplayer dollars; one copy shows the other source when its own has none
  const usd = () => S.prefs.priceSrc === "tcg";
  const pv = (k) => P.db.price(k)[usd() ? 1 : 0];
  const fmt = (v) => money(v, usd() ? "USD" : "EUR");
  const one = (k) => { const [e, u] = P.db.price(k); return usd() ? (u != null ? money(u, "USD") : e != null ? money(e, "EUR") : money(null, "USD")) : (e != null ? money(e, "EUR") : u != null ? money(u, "USD") : money(null, "EUR")); };
  const badge = (id) => (S.prefs.prices ? priceBadge(one(id)) : "");
  /** Value in one currency (0 euros, 1 dollars), for the value history, which keeps both. */
  const valueIn = (slots, i) => slots.reduce((a, s) => a + (P.db.price(s.id)[i] || 0) * s.qty, 0);
  const value = (slots) => slots.reduce((a, s) => a + (pv(s.id) || 0) * s.qty, 0);
  /** The card's energy types as small discs after its name. */
  const dots = (c) => (c?.types ? ` <span class="pkw" title="${[...c.types].map((k) => TYPES[k]).join(" / ")}">${energies(c.types)}</span>` : "");
  const setName = (p) => P.db.set.get(p.set)?.name || p.set;
  const setNum = (p) => { const s = P.db.set.get(p.set); return `${s?.abbr || p.set.toUpperCase()} ${p.local}`; };
  const label = (p) => [setName(p), setNum(p).split(" ").pop(), p.version, p.rarity].filter(Boolean).join(" · ");
  const kindLine = (c) => [KINDS[c.kind], subName(c.sub), c.suffix && !subName(c.sub).includes(c.suffix) ? c.suffix : "", c.hp ? `${c.hp} HP` : "", c.evolves ? `evolves from ${c.evolves}` : ""].filter(Boolean).join(" · ");
  /** What "Save for offline" keeps for these cards: the card data and their pictures. */
  function pkSpec(key, name, ids) {
    const pics = new Set();
    for (const id of ids) { const u = P.db.img(P.db.printing(id)); if (u) pics.add(u); }
    return { key, name, pics: [...pics], data: ["pokemon/cards.json", "pokemon/prices.json", "pokemon/text.json"] };
  }

  // ---------------------------------------------------------- cards tab

  const menus = () => filterMenus(P.db);
  /** With a set or rarity picked: the card's first printing that fits, to show in place of its usual picture. */
  const pickedPrint = (c, f) => (!f.set && !f.rarity && !f.mark ? "" : P.db.printingKeys(c).find((k) => menusFit({ card: {}, print: FITS.print }, f, c, [P.db.printing(k)])) || "");

  function tabCards() {
    const f = P.cards, own = ownedByCard(P.user, P.db);
    let list = P.db.cards.filter((c) => cardMatches(c, f, own, P.db));
    const q = f.q.trim().toLowerCase();
    // a search ranks exact names first; filters alone keep the newest cards first
    if (q) {
      const rank = (c) => (c.lname === q ? 0 : c.lname.startsWith(q) ? 1 : c.lname.includes(q) ? 2 : 3);
      list = list.map((c, i) => [rank(c), i, c]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map((y) => y[2]);
    } else list = [...list].reverse();
    // a price order from the Sort menu goes over all of the above, and lists every version of these cards
    const hit = new Set(list), have = ownedMap(P.user);
    const byPrice = listByPrice(list, f, S.prefs.priceSrc, { db: P.db, all: () => P.db.cards.flatMap((c) => c.prints.map((pr) => ({ c, k: pr.key, pr, p: P.db.price(pr.key) }))),
      keep: ({ c, k, pr }) => hit.has(c) && (!f.owned || have[k]) && menusFit({ card: {}, print: FITS.print }, f, c, [pr]) });
    const verTile = ({ c, k, pr }) => versionTile({ act: "pkOpenSlot", id: k, pic: slotImg(k), badge: badge(k), name: c.name, marks: dots(c), own: have[k], line: [pr.version, setNum(pr), setName(pr)] });
    list = byPrice.list;
    const shown = list.slice(0, f.limit);
    const textWait = q && (f.in === "text" || !f.in) && !P.db.hasText && !P.textFailed;
    return `${x.startPanel(P.user, "pkWelcome")}${cardsControls({ f, src: S.prefs.priceSrc, price: priceSwitch(), menus: menus(), circles: typeFilter(f.types, "pkType", "mt6"),
        hint: "Search name, attack, ability or set number", qAct: "pkCardsQ",
        count: `${plural(list.length, byPrice.on ? "version" : "card")}`, note: `
        ${textWait ? `<p class="small muted m4">Attack and ability text is still downloading; names and set numbers already work.</p>` : ""}` })}
      <div class="grid">${(byPrice.on ? shown.map(verTile) : shown.map((c) => {
        const n = own.get(c.i), k = pickedPrint(c, f);
        return `<div class="tile" ${k ? `data-act="pkOpenSlot" data-id="${esc(k)}"` : `data-act="pkOpen" data-c="${c.i}"`}><div class="rel">${k ? slotImg(k) : cardImg(c)}${badge(k || c.def)}</div><div class="nm">${esc(c.name)}${dots(c)}${n ? ` · <span class="ok">own ${n}</span>` : ""}</div></div>`;
      })).join("") || `<p class="muted">No cards match.</p>`}</div>
      ${list.length > f.limit ? `<button class="btn sec more" data-act="pkMore">Show more (${list.length - f.limit} left)</button>` : ""}
      <p class="fan-notice">${esc(FAN_NOTICE)}</p>`;
  }

  /** What the binder's "+ Add cards" dialog lists for a search (app.js). */
  /** What a deck still needs, for the "Add missing cards" dialog the games share. */
  /** "Bling up" and the Shop's "Bling to get" (js/bling.js). */
  const bling = blingSide({
    game: "pokemon", db: () => P.db, own: () => ownedMap(P.user), pic: (k) => slotImg(k),
    versions: (c) => c.prints.map((p) => ({ ...p, price: P.db.price(p.key)[0] ?? P.db.price(p.key)[1] })), about: (k) => P.db.printing(k),
    short: (k) => { const p = P.db.printing(k); return [p.rarity, p.version].filter(Boolean).join(" · "); }, where: (k) => setNum(P.db.printing(k)),
    save: (d) => commit({ ...P.user, decks: P.user.decks.map((y) => (y.id === d.id ? d : y)) }, "bling up"), deck: () => deck(),
  });
  /** A deck's cards for "+ Add to collection": what you don't own yet, or every card in the versions the deck uses. */
  const missing = (id, all) => {
    const d = P.user.decks.find((y) => y.id === id), list = all ? bling.all(d) : deckNeeds(d, P.db, ownedByCard(P.user, P.db)).filter((y) => y.missing).map((y) => ({ key: y.key, n: y.missing }));
    return { user: P.user, target, name: d.name, need: list.map(({ key, n }) => { const c = P.db.cardOf(key); return { key, n, name: c?.name || key, line: setNum(P.db.printing(key)) }; }) };
  };
  async function addMissing(id, bid, all) {
    const w = missing(id, all), made = bid === "new" && { id: newId(), name: w.name, trade: false, sort: "TYPE", slots: [] }, own = made || ensureBinder();
    let user = made ? { ...P.user, binders: [...P.user.binders, made] } : P.user;
    const b = made || user.binders.find((y) => y.id === bid) || own;
    for (const y of w.need) user = addToBinder(user, b.id, y.key, y.n, P.db);
    await commit(user, "add deck to collection");
    return b;
  }
  const adding = () => ({
    hint: "Search name or set number",
    rows: (text) => {
      const q = text.trim().toLowerCase(), own = ownedByCard(P.user, P.db);
      return findCards([...P.db.cards].reverse(), q, { num: (c) => c.lnums.includes(q), fits: (c) => c.ltype.includes(q) || c.lother.includes(q) }).map((c) => {
        const k = q ? ((c) => { const i = c.lnums.indexOf(q); return i < 0 ? "" : c.printings[i >> 1]?.keys[0]; })(c) : "";
        return { act: k ? "pkOpenSlot" : "pkOpen", attrs: k ? `data-id="${esc(k)}"` : `data-c="${c.i}"`, name: esc(c.name) + dots(c), line: [subName(c.sub) || KINDS[c.kind], setNum(P.db.printing(c.def)), c.printings.length > 1 ? plural(c.printings.length, "printing") : ""].filter(Boolean).join(" · "), own: own.get(c.i) || 0 };
      });
    },
  });

  // ---------------------------------------------------------- card detail

  const textBlock = (c) => {
    if (!P.db.hasText) return P.textFailed ? "" : `<p class="small muted">Loading attacks and abilities…</p>`;
    const abil = (c.abil || []).map(([kind, name, text]) => `<div class="pkab"><b>${esc(kind || "Ability")}: ${esc(name)}</b>${text ? `<div>${esc(text)}</div>` : ""}</div>`).join("");
    const atk = (c.atk || []).map(([name, cost, dmg, text]) => `<div class="pkatk"><div class="row"><span class="pkcost">${energies(cost)}</span><b class="grow">${esc(name)}</b>${dmg ? `<b>${esc(dmg)}</b>` : ""}</div>${text ? `<div class="small">${esc(text)}</div>` : ""}</div>`).join("");
    const foot = [
      c.weak?.length ? `Weakness ${c.weak.map(([t, v]) => `${energy(t)}${esc(v)}`).join(" ")}` : "",
      c.resist?.length ? `Resistance ${c.resist.map(([t, v]) => `${energy(t)}${esc(v)}`).join(" ")}` : "",
      c.retreat != null && c.kind === "P" ? `Retreat ${c.retreat ? energies("C".repeat(c.retreat)) : "0"}` : "",
    ].filter(Boolean).join(" · ");
    return `${abil}${atk}${c.effect ? `<p class="otext">${esc(c.effect)}</p>` : ""}${foot ? `<p class="small pkfoot">${foot}</p>` : ""}`;
  };

  function modalDetail(m) {
    const c = P.db.cards[m.c];
    const keys = P.db.printingKeys(c);
    const pq = (m.pq || "").trim().toLowerCase(), o = ownedMap(P.user);
    const match = (k) => {
      const p = P.db.printing(k);
      if (m.pown && !o[k]) return false;
      return !pq || [label(p), setNum(p)].some((y) => y && String(y).toLowerCase().includes(pq));
    };
    const filtered = keys.filter(match);
    const lim = m.lim || (pq || m.pown ? 60 : 12);
    const shown = filtered.slice(0, lim);
    const sel = m.key || c.def;
    const p = P.db.printing(sel);
    const bs = P.user.binders, tb = bs.find((b) => b.id === m.binderId) || target();
    return `<div class="mdetail">${img(p, c.name, { big: true })}</div>
      <div class="dname"><h2 class="m0">${esc(c.name)}${dots(c)}</h2>
      <div class="muted">${esc(kindLine(c))}</div></div>
      <div class="small muted">${esc([setName(p), setNum(p), p.rarity, p.mark ? `mark ${p.mark}` : "", p.printing.ill ? `illus. ${p.printing.ill}` : ""].filter(Boolean).join(" · "))}</div>
      ${P.db.legal ? `<div class="small">${legalLine(c)}</div>` : ""}
      ${textBlock(c)}
      ${m.deckKey && deck() ? `<div class="panel"><b>In this deck:</b> ${esc(label(P.db.printing(m.deckKey)))}
        <div class="row wrap mt6">${sel !== m.deckKey ? `<button class="btn sec" data-act="pkDeckUsePrint" data-k="${esc(sel)}">Use the version shown</button>` : ""}<button class="btn sec" data-act="pkDeckRemove">Remove from deck</button></div></div>` : ""}
      ${x.wishRow(sel)}
      <h3>Printings and versions (${keys.length})</h3>
      ${keys.length > 6 ? `<input type="search" id="pkPrintQ" placeholder="Search set, number or version" value="${esc(m.pq || "")}" data-input="pkPrintQ" autocomplete="off">
        <div class="row mt6"><button class="chip ${m.pown ? "on" : ""}" data-act="pkPrintOwned">Owned only</button><span class="muted grow">${shown.length} shown</span></div>` : ""}
      <div class="prints">${shown.map((k) => {
        const q = P.db.printing(k), set = P.db.set.get(q.set);
        return `<div class="prow ${k === sel ? "on" : ""}">
          <div class="pthumb" data-act="pkPrint" data-k="${esc(k)}">${img(q, c.name)}</div>
          <div class="pinfo"><div data-act="pkPrint" data-k="${esc(k)}"><b>${esc(setName(q))}</b>
            <div class="set">${esc([setNum(q), q.version, q.rarity, set?.date?.slice(0, 4)].filter(Boolean).join(" · "))}</div></div>
            <div class="fin"><span class="small grow">${S.prefs.prices ? one(k) : ""}</span>
              <span class="step"><button data-act="pkOwn" data-id="${esc(k)}" data-d="-1" aria-label="Remove one">${ICON.minus}</button><b>${o[k] || 0}</b><button data-act="pkOwn" data-id="${esc(k)}" data-d="1" aria-label="Add one">${ICON.plus}</button></span></div>
          </div></div>`;
      }).join("") || `<p class="muted">No printings match.</p>`}</div>
      ${filtered.length > shown.length ? `<button class="btn sec" data-act="pkAll">Show more (${filtered.length - shown.length} left)</button>` : ""}
      ${x.gradedPanel()}
      <div class="row wrap mt10"><span class="muted">Add and remove in:</span>
        <select data-change="pkDetailBinder" aria-label="Binder">${bs.map((b) => `<option value="${b.id}" ${b.id === tb?.id ? "selected" : ""}>${esc(b.name)}</option>`).join("") || `<option>My collection (new)</option>`}</select></div>
      <div class="actions">${cardLinks("pokemon", c.name)}
        <button class="btn" data-act="closeModal">Close</button></div>`;
  }

  // ---------------------------------------------------------- binders

  /** The binder covers of the Binders tab; All my binders shows the same ones (act and attrs say what a tap does there). */
  function binderList(act = "pkOpenBinder", attrs = "", del = "") {
    return P.user.binders.map((b) => {
      const v = value(b.slots);
      recordValue(GAME, b.id, valueIn(b.slots, 0), valueIn(b.slots, 1));
      const pages = Math.max(1, Math.ceil(layoutSlots(b.slots, b.sort, P.db).length / 9));
      const first = [...b.slots].sort((p, q) => p.pos - q.pos).slice(0, 3);
      const t = rowTools(b, del, esc);
      return `<div class="list-item binder-item${coverClass(b)}${t.cls}" data-act="${act}" data-id="${b.id}"${attrs}>${t.del}
        <div class="row w120 bfan">${first.map((s) => `<div class="grow">${slotImg(s.id)}</div>`).join("")}</div>
        <div class="grow"><div class="t">${esc(b.name)}${b.trade ? ` <span class="chip">Trade</span>` : ""}</div>
        <div class="muted">${plural(b.slots.reduce((a, s) => a + s.qty, 0), "card")} · ${plural(pages, "page")}</div><div class="ok stat">~${fmt(v)}</div></div>${t.dots}</div>`;
    }).join("") || `<p class="muted">No binders yet.</p>`;
  }
  function tabBinders() {
    return `${x.startPanel(P.user, "pkWelcome")}<div class="row bhead"><h2 class="grow">Binders</h2><button class="btn sec" data-act="openCollection">Collection</button></div>${P.user.binders.length ? listTip("binder", S) : ""}<div id="binderlist">${binderList("pkOpenBinder", "", "pkBinderDelete")}</div>${x.wishSection()}
    <button class="fab" data-act="pkNewBinderMenu">+ New binder</button>`;
  }

  function viewBinder() {
    const b = P.user.binders.find((y) => y.id === S.view.id);
    if (!b) { S.view = null; return tabBinders(); }
    const v = value(b.slots);
    recordValue(GAME, b.id, valueIn(b.slots, 0), valueIn(b.slots, 1));
    const cells = layoutSlots(b.slots, b.sort, P.db);
    const pages = Math.max(1, Math.ceil(cells.length / 9));
    S.view.pages = pages;
    const page = Math.min(S.view.page || 0, pages - 1);
    const types = S.view.types || [];
    let html = `<div class="row mt6"><button class="icon" data-act="back" aria-label="Back">${BACK}</button>
        <div class="grow"><h2 class="m0">${esc(b.name)}</h2><div class="muted">${plural(b.slots.reduce((a, s) => a + s.qty, 0), "card")} · ~${fmt(v)}</div></div>
        <button class="icon" data-act="pkBinderMenu" aria-label="Binder options">${ICON.more}</button></div>
      ${valueChart(GAME, b.id)}
      ${binderControls({ p: "pk", view: S.view, sorts: SORT_MODES, sort: b.sort, price: priceSwitch(), circles: typeFilter(types, "pkBinderType"), scan: x.scanIcon,
        menus: () => menusFor(menus(), FITS, b.slots.map((s) => ({ card: P.db.cardOf(s.id), print: P.db.printing(s.id) })).filter((y) => y.card), S.view.f, P.db) })}`;
    const q = (S.view.q || "").trim().toLowerCase();
    if (q || types.length || menusOn(S.view.f)) {
      const hits = [...b.slots].sort((p, r) => p.pos - r.pos).filter((s) => { const c = P.db.cardOf(s.id); return c && menusFit(FITS, S.view.f, c, [P.db.printing(s.id)], P.db) && hasTypes(c, types) && (!q || c.lname.includes(q) || c.lother.includes(q) || c.ltype.includes(q)); });
      const pageOf = (s) => Math.floor(cells.indexOf(s) / 9) + 1;
      return html + `<p class="muted">${plural(hits.reduce((a, s) => a + s.qty, 0), "card")} found</p><div class="grid">${hits.map((s) => {
        const c = P.db.cardOf(s.id);
        return `<div class="tile" data-act="pkOpenSlot" data-id="${esc(s.id)}"><div class="rel">${slotImg(s.id)}${s.qty > 1 ? `<span class="mqty">x${s.qty}</span>` : ""}${gradeTag(s)}${badge(s.id)}</div><div class="nm">${esc(c.name)}${dots(c)} · page ${pageOf(s)}</div></div>`;
      }).join("") || `<p class="muted">No cards in this binder match.</p>`}</div>`;
    }
    if (!b.slots.length) return html + `<p class="muted">This binder is empty. Tap + Add cards at the top to fill it.</p>`;
    html += `${x.dragTip()}<div class="pager" id="pager">`;
    for (let p = 0; p < pages; p++) {
      const pc = cells.slice(p * 9, p * 9 + 9);
      const first = pc.find(Boolean);
      html += `<div class="page">${b.sort === "TYPE" && first ? `<div class="group-label">${esc(group(P.db.cardOf(first.id)))}</div>` : ""}<div class="pocket-grid">`;
      for (let i = 0; i < 9; i++) {
        const s = pc[i];
        html += `<div class="pocket" data-cell="${p * 9 + i}">${s ? `<div data-act="pkOpenSlot" data-id="${esc(s.id)}">${slotImg(s.id)}${s.qty > 1 ? `<span class="mqty">x${s.qty}</span>` : ""}${gradeTag(s)}${badge(s.id)}</div>` : ""}</div>`;
      }
      html += `</div></div>`;
    }
    html += `</div><div class="pdots">${Array.from({ length: pages }, (_, i) => `<i class="${i === page ? "on" : ""}"></i>`).join("")}</div>`;
    queueMicrotask(() => x.showPage(page));
    return html;
  }

  // ---------------------------------------------------------- decks (60 cards, Standard or Expanded)

  const deck = () => P.user.decks.find((d) => d.id === S.view?.id);
  const editDeck = (id, fn) => commit({ ...P.user, decks: P.user.decks.map((d) => (d.id === id ? fn(d) : d)) });
  const fan = (k, n) => (n > 1 ? `<div class="fan mfan">${Array.from({ length: Math.min(3, n) }, (_, i) => `<div class="${i === 0 ? "front" : `c${i + 1}`}">${slotImg(k)}</div>`).reverse().join("")}</div>` : slotImg(k));
  const bgOf = (k) => { const src = P.db.img(P.db.printing(k)); return src ? `<span class="dbg" aria-hidden="true"><img loading="lazy" decoding="async" src="${esc(src)}" alt=""></span>` : ""; };
  /** The card a deck shows in the list: its headline Pokémon (an ex, V or GX first, then the biggest and most copies). */
  function faceOf(d) {
    let best = null, score = -1;
    for (const [k, n] of Object.entries(d.cards)) {
      const c = P.db.cardOf(k); if (!c || c.kind !== "P") continue;
      const s = (/\b(ex|EX|GX|V|VMAX|VSTAR)$/.test(c.name) ? 1000 : 0) + (c.hp || 0) + n;
      if (s > score) { score = s; best = k; }
    }
    return best;
  }
  /** The energy types of a deck's Pokémon, as type letters in filter order. */
  const deckTypes = (d) => { const t = new Set(); for (const k of Object.keys(d.cards)) { const c = P.db.cardOf(k); if (c?.kind === "P") for (const y of c.types) t.add(y); } return TYPE_ORDER.filter((y) => t.has(y)).join(""); };
  /** Copies in the deck that count toward the 4-copy rule with this card (same name; basic Energy never counts). */
  const sameName = (d, c) => (isBasicEnergy(c) ? 0 : Object.entries(d.cards).filter(([k]) => { const y = P.db.cardOf(k); return y && !isBasicEnergy(y) && ruleName(y) === ruleName(c); }).reduce((a, [, n]) => a + n, 0));
  const KIND_GROUPS = [["P", "Pokémon"], ["T", "Trainers"], ["E", "Energy"]];
  const SUB_RANK = { Supporter: 0, Item: 1, Tool: 2, "Technical Machine": 2, Stadium: 3 };
  /** "Standard: legal · Expanded: banned" for the card page. */
  const legalLine = (c) => Object.entries(FORMATS).map(([f, F]) => {
    const v = legalIn(P.db, c, f);
    return v == null ? "" : `${F.name}: ${v === true ? `<span class="ok">legal</span>` : v === "banned" ? `<span class="bad">banned</span>` : `<span class="muted">not legal</span>`}`;
  }).filter(Boolean).join(" · ");
  const deckOf = (st) => { const r = importPokemonDeck(st.list, P.db, parseCsv); return { id: newId(), name: st.name.slice(0, 60), format: st.format, cards: r.cards }; };

  function tabDecks() {
    const tip = P.user.decks.length ? listTip("deck", S) : "";
    const own = ownedByCard(P.user, P.db);
    const f = P.dq ||= { q: "", types: [], status: null, filters: false };
    const missOf = (d) => deckNeeds(d, P.db, own).reduce((a, y) => a + y.missing, 0), q = f.q.trim().toLowerCase();
    const filtering = !!(q || f.types.length || f.status || f.fmt);
    const shown = P.user.decks.filter((d) => {
      if (q && !d.name.toLowerCase().includes(q) && !Object.keys(d.cards).some((k) => P.db.cardOf(k)?.lname.includes(q))) return false;
      if (f.types.length) { const t = deckTypes(d); if (f.types.some((k) => !t.includes(k))) return false; }
      if (f.fmt && formatOf(d) !== f.fmt) return false;
      if (f.status) { const m = missOf(d); if (f.status === "complete" ? m : !m) return false; }
      return true;
    });
    const search = P.user.decks.length ? `<div class="row my8"><input type="search" placeholder="Search decks and the cards in them" value="${esc(f.q)}" data-input="pkDecksQ" autocomplete="off"><button class="txt" data-act="pkDeckFilters">${f.types.length || f.status || f.fmt ? "Filters •" : "Filters"}</button></div>
    ${f.filters ? `<div class="chips">${[["complete", "Complete"], ["missing", "Missing cards"]].map(([k, v]) => `<button class="chip ${f.status === k ? "on" : ""}" data-act="pkDeckStatus" data-k="${k}">${v}</button>`).join("")}${formatChips(FORMATS, f)}</div>${typeFilter(f.types, "pkDeckType")}` : ""}
    ${filtering ? `<p class="muted">${shown.length} of ${P.user.decks.length} ${P.user.decks.length === 1 ? "deck" : "decks"}. Clear the filters to move decks.</p>` : ""}` : "";
    return `<h2>Decks</h2>${tip}${search}<div id="decklist">${shown.map((d) => {
      const face = faceOf(d), issues = deckIssues(d, P.db).length, miss = missOf(d), { total } = deckCounts(d, P.db), t = deckTypes(d);
      return `<div class="list-item deck-item swipe-row" data-act="pkOpenDeck" data-id="${d.id}"><button class="swipe-del" data-act="pkDeleteDeckNow" data-id="${d.id}" aria-label="Delete ${esc(d.name)}">Delete</button>
        ${face ? bgOf(face) : ""}<div class="lead">${face ? slotImg(face) : `<div class="mimg"><span class="alt">No Pokémon yet</span></div>`}</div>
        <div class="grow"><div class="t">${esc(d.name)}</div><div class="muted">${esc(FORMATS[formatOf(d)].name)}${t ? ` <span class="pkw">${energies(t)}</span>` : ""}</div>
        <div class="stat">${total}/${DECK_SIZE}${miss ? ` · <span class="bad">Missing ${miss}</span>` : ` · <span class="ok">All owned</span>`}${issues ? ` · <span class="warn">${plural(issues, "issue")}</span>` : ""}</div></div>${filtering ? "" : `<div class="handle" data-drag="${d.id}" aria-label="Move deck">${ICON.grip}</div>`}</div>`;
    }).join("") || (filtering ? `<p class="muted">No decks match these filters.</p>` : `<p class="muted">No decks yet. Make one, add a starting deck, or import a deck list ("4 Pikachu ex SSP 57" lines, as Pokémon TCG Live and Limitless copy them).</p>`)}</div>
    <button class="fab" data-act="pkNewDeckMenu">+ New deck</button>`;
  }

  function viewDeck() {
    const d = deck();
    if (!d) { S.view = null; return tabDecks(); }
    const own = ownedByCard(P.user, P.db), f = formatOf(d), F = FORMATS[f];
    const needs = deckNeeds(d, P.db, own), missOf = new Map(needs.map((y) => [y.c.i, y.missing]));
    const miss = needs.reduce((a, y) => a + y.missing, 0), issues = deckIssues(d, P.db), cnt = deckCounts(d, P.db);
    const rows = Object.entries(d.cards).map(([k, n]) => ({ k, n, c: P.db.cardOf(k) })).filter((y) => y.c);
    const sorted = (kind) => rows.filter((y) => y.c.kind === kind).sort((a, b) => (kind === "T" ? (SUB_RANK[a.c.sub] ?? 4) - (SUB_RANK[b.c.sub] ?? 4) : 0) || b.n - a.n || a.c.name.localeCompare(b.c.name));
    const groups = KIND_GROUPS.map(([k, g]) => [g, sorted(k)]).filter(([, r]) => r.length);
    const val = value(rows.map((y) => ({ id: y.k, qty: y.n })));
    const vis = S.prefs.pkVisual, face = faceOf(d), t = deckTypes(d);
    const off = (c) => { const v = legalIn(P.db, c, f); return v === "banned" ? ` <span class="bad stat">banned in ${esc(F.name)}</span>` : v === false ? ` <span class="warn stat">not in ${esc(F.name)}</span>` : ""; };
    return `<div class="row mt6"><button class="icon" data-act="back" aria-label="Back">${BACK}</button>
        <span class="grow"></span><button class="icon" data-act="pkDeckMenu" aria-label="Deck options">${ICON.more}</button></div>
      ${deckHead(d.name)}
      <div class="row mt8"><div class="w120" ${face ? `data-act="pkOpenDeckCard" data-k="${esc(face)}"` : ""}>${face ? slotImg(face) : `<div class="mimg"><span class="alt">No Pokémon yet</span></div>`}</div>
        <div class="grow"><div class="muted">${esc(F.name)}${t ? ` <span class="pkw">${energies(t)}</span>` : ""}</div>
          <div class="small">${esc(formatRule(P.db, f))}</div>
          <button class="txt" data-act="pkDeckFormat">Change format</button></div></div>
      <div class="row wrap mt8"><b class="${cnt.total === DECK_SIZE ? "ok" : "warn"}">Deck ${cnt.total}/${DECK_SIZE}</b><span class="muted">${KIND_GROUPS.map(([k, g]) => `${g} ${cnt[k] || 0}`).join(" · ")}</span></div>
      ${tiles([miss ? { label: "Missing ›", value: String(miss), cls: "bad", act: "pkShowMissing" } : { label: "Owned", value: String(needs.reduce((a, y) => a + y.n, 0) - miss), cls: "ok" }, { label: "Value", value: "~" + fmt(val), wide: true }])}
      <div class="row wrap mt6"><span class="grow"></span><button class="btn sec" data-act="addMissing">+ Add to collection</button></div>
      ${issues.length ? `<div class="issues">${issues.slice(0, 25).map((i) => "⚠ " + esc(i)).join("<br>")}${issues.length > 25 ? `<br>…and ${issues.length - 25} more` : ""}</div>` : `<p class="ok">✓ Follows the ${esc(F.name)} rules.</p>`}
      ${rows.length ? `<p class="small m4">Card effects that change deck building aren't checked.</p>` : ""}
      <div class="row wrap mseg"><div class="seg"><button class="${vis ? "" : "on"}" data-act="pkDeckVisual" data-v="0">List</button><button class="${vis ? "on" : ""}" data-act="pkDeckVisual" data-v="1">Visual</button></div>
        ${ICON.bling}${priceSwitch()}<span class="grow"></span><button class="txt" data-act="pkDeckAdd">+ Add cards</button></div>
      ${groups.map(([g, r]) => `<h3>${esc(g)} (${r.reduce((a, y) => a + y.n, 0)})</h3>${vis
        ? `<div class="spoiler">${r.map(({ k, n, c }) => { const m = missOf.get(c.i) || 0; return `<div data-act="pkOpenDeckCard" data-k="${esc(k)}"><div class="rel">${fan(k, n)}${n > 1 ? `<span class="mqty">x${n}</span>` : ""}${badge(k)}</div>${m ? `<div class="bad stat">missing ${m}</div>` : ""}</div>`; }).join("")}</div>`
        : r.map(({ k, n, c }) => { const m = missOf.get(c.i) || 0, p = P.db.printing(k); return `<div class="drow"><span class="nm" data-act="pkOpenDeckCard" data-k="${esc(k)}">${esc(c.name)}${dots(c)} <span class="set">${esc(setNum(p))}${c.kind === "T" ? ` · ${esc(subName(c.sub))}` : ""}</span>${off(c)}${m ? ` <span class="bad stat">missing ${m}</span>` : ""}</span>
          ${S.prefs.prices ? `<span class="rprice">${one(k)}</span>` : ""}
          <button class="icon" data-act="pkDeckCount" data-k="${esc(k)}" data-d="-1" aria-label="One less">${ICON.minus}</button><b>${n}</b><button class="icon" data-act="pkDeckCount" data-k="${esc(k)}" data-d="1" aria-label="One more">${ICON.plus}</button></div>`; }).join("")}`).join("") || `<p class="muted">No cards yet. Use + Add cards, or import a deck list from the Decks tab.</p>`}`;
  }

  /** Search for cards to add to a deck: name, type, attack or set number, with the format's cards only at first. */
  function modalPick(m) {
    const d = P.user.decks.find((y) => y.id === m.deckId); if (!d) return `<p class="muted">That deck is gone.</p><div class="actions"><button class="btn" data-act="closeModal">Close</button></div>`;
    const f = formatOf(d), F = FORMATS[f], q = (m.q || "").trim().toLowerCase(), types = m.types || [];
    const rank = (c) => (c.lname === q ? 0 : c.lname.startsWith(q) ? 1 : c.lname.includes(q) ? 2 : 3);
    const list = P.db.cards.map((c, i) => [c, i]).filter(([c]) => (!m.ck || c.kind === m.ck) && hasTypes(c, types) && (!m.legal || legalIn(P.db, c, f) === true)
        && (!q || c.lname.includes(q) || c.ltype.includes(q) || c.ltext.includes(q) || c.lother.includes(q)))
      .map(([c, i]) => [rank(c), -i, c]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).slice(0, 80).map((y) => y[2]);
    const inDeck = (c) => Object.entries(d.cards).filter(([k]) => P.db.cardOf(k)?.i === c.i).reduce((a, [, n]) => a + n, 0);
    const cnt = deckCounts(d, P.db).total;
    return `<h2>Add cards</h2><p class="muted">Tap a card to add one (deck ${cnt}/${DECK_SIZE}). Up to ${COPIES} with the same name; basic Energy any number.</p>
      <input type="search" id="pkPickQ" placeholder="Search name, type, attack or set number" value="${esc(m.q || "")}" data-input="pkPickQ" autocomplete="off">
      ${typeFilter(types, "pkPickType", "mt6")}
      <div class="chips mt6">${[["", "All"], ["P", "Pokémon"], ["T", "Trainers"], ["E", "Energy"]].map(([k, n]) => `<button class="chip ${(m.ck || "") === k ? "on" : ""}" data-act="pkPickKind" data-k="${k}">${n}</button>`).join("")}
        <button class="chip ${m.legal ? "on" : ""}" data-act="pkPickLegal">Only ${esc(F.name)} cards</button></div>
      <div class="mt8">${list.map((c) => {
        const n = inDeck(c);
        return `<div class="drow" data-act="pkPickGo" data-c="${c.i}"><span class="nm">${esc(c.name)}${dots(c)} <span class="set">${esc([subName(c.sub) || KINDS[c.kind], c.hp ? `${c.hp} HP` : "", setNum(P.db.printing(deckKey(P.db, c)))].filter(Boolean).join(" · "))}</span></span>${n ? `<b>${n}</b>` : ""}</div>`;
      }).join("") || `<p class="muted">No cards found.${m.legal ? ` Turn off "Only ${esc(F.name)} cards" to search every card.` : ""}</p>`}</div>
      <div class="actions"><button class="btn sec" data-act="closeModal">Done</button></div>`;
  }

  function modalDeckImport(m) {
    const r = m.result, count = r ? Object.values(r.cards).reduce((a, n) => a + n, 0) : 0;
    return `<h2>Import a deck</h2>
      ${x.importTiles(m, "pkDeckFile", ".txt,.csv,.json,text/plain,text/csv,application/json", true)}
      ${x.pasteOpen(m, true) ? `<div class="mt8"><textarea id="importText" placeholder="Pokémon: 4&#10;4 Pikachu ex SSP 57&#10;Trainer: 4&#10;4 Ultra Ball MEG 131">${esc(m.paste || "")}</textarea>
        <p class="small muted mt6">Paste a deck list or choose a file: Pokémon TCG Live and Limitless lists ("4 Pikachu ex SSP 57", with the Pokémon:, Trainer: and Energy: lines), set numbers like "2 sv01-063", names alone, or The Collector's own .txt, .csv and .json downloads.</p>
        <button class="btn sec mt6" data-act="pkDeckRead">Read the list</button></div>` : ""}
            ${x.linkBox(m, "pokemon", "importText", "pkDeckRead")}
      ${m.error ? `<p class="bad">${esc(m.error)}</p>` : ""}
      ${r ? `<div class="panel mt8"><b>${plural(count, "card")}</b> · format: ${esc(FORMATS[r.format].name)} (you can change it on the deck page)
          ${r.unmatched.length ? `<div class="small mt6 bad">Not found (skipped): ${r.unmatched.slice(0, 40).map((u) => esc(u.label) + (u.count > 1 ? ` ×${u.count}` : "")).join(", ")}</div>` : ""}</div>
        <input type="text" id="deckName" maxlength="60" value="${esc(m.name || "Imported deck")}" class="mt8">
        <div class="actions"><button class="btn sec" data-act="closeModal">Cancel</button><button class="btn" data-act="pkDeckImportGo">Create deck</button></div>`
      : `<div class="actions"><button class="btn sec" data-act="closeModal">Cancel</button></div>`}`;
  }

  function modalMissing(m) {
    const d = P.user.decks.find((y) => y.id === m.deckId); if (!d) return "";
    const list = deckNeeds(d, P.db, ownedByCard(P.user, P.db)).filter((y) => y.missing).sort((a, b) => a.c.name.localeCompare(b.c.name));
    return `<h2>Missing cards (${list.reduce((a, y) => a + y.missing, 0)})</h2><p class="muted">Any version you own of the same card counts.</p>
      ${list.map((y) => `<div class="drow"><b class="bad">${y.missing}x</b><span class="nm" data-act="pkOpenDeckCard" data-k="${esc(y.key)}">${esc(y.c.name)}${dots(y.c)} <span class="set">${esc(setNum(P.db.printing(y.key)))}</span></span></div>`).join("")}
      <div class="actions"><button class="btn sec" data-act="pkCopyMissing">Copy as list</button><button class="btn" data-act="closeModal">Close</button></div>`;
  }

  /** First visit: pick starting decks, and whether you own their cards. */
  function modalWelcome(m) {
    if (!P.db || !P.user) return x.startersLoading(m, POKEMON_STARTERS, "pk", "Pokémon", P.err, FORMATS);
    const rows = POKEMON_STARTERS.map((st) => { const d = deckOf(st); return { st, d, face: faceOf(d), n: deckCounts(d, P.db).total }; });
    return `<h2>Starting decks</h2>
      <p class="muted">Want to begin with a ready-made Pokémon deck? The Standard ones are official League Battle Decks. You can also add them later from Decks, + New deck, Starting decks.</p>
      ${byFormat(rows, FORMATS, ({ st, face, n }) => `<label class="pick"><input type="checkbox" data-act="pkWelcomePick" data-id="${esc(st.id)}" ${m.chosen.has(st.id) ? "checked" : ""}>
        <div class="lead">${face ? slotImg(face) : ""}</div>
        <div class="grow"><b>${esc(st.name)}</b><div class="muted">${plural(n, "card")}</div></div></label>`, (y) => y.st)}
      <label class="switch"><input type="checkbox" data-act="pkWelcomeOwned" ${m.owned && m.chosen.size ? "checked" : ""} ${m.chosen.size ? "" : "disabled"}>
        <span><b>I own these cards</b><br><span class="muted">Adds the chosen decks' cards to your collection. Leave off to see what's missing.</span></span></label>
      <div class="actions"><button class="btn sec" data-act="closeModal">Not now</button><button class="btn" data-act="pkWelcomeGo" ${m.chosen.size ? "" : "disabled"}>${m.chosen.size ? `Add ${plural(m.chosen.size, "deck")}` : "Pick decks above"}</button></div>`;
  }

  // ---------------------------------------------------------- shop

  /** Cards missing to build all the chosen decks at the same time (any version you own of the same card counts). */
  function shopNeeds(decks) {
    const own = ownedByCard(P.user, P.db), by = new Map();
    for (const d of decks) for (const y of deckNeeds(d, P.db, new Map())) { const e = by.get(y.c.i) || { c: y.c, key: y.key, n: 0 }; e.n += y.n; by.set(y.c.i, e); }
    return [...by.values()].map((e) => { const o = Math.min(e.n, own.get(e.c.i) || 0); return { ...e, owned: o, missing: e.n - o }; })
      .filter((e) => e.missing).sort((a, b) => a.c.name.localeCompare(b.c.name));
  }

  function tabShop() {
    if (!P.shop) P.shop = new Set(P.user.decks.map((d) => d.id));
    const decks = P.user.decks.filter((d) => P.shop.has(d.id)), needs = shopNeeds(decks);
    return `<h2>Shopping list</h2><p class="muted">Cards missing to build all selected decks at the same time. Any version you own of the same card counts.</p>
      ${P.user.decks.length ? `<div class="chips">${P.user.decks.map((d) => `<button class="chip ${P.shop.has(d.id) ? "on" : ""}" data-act="pkShopDeck" data-id="${d.id}">${esc(d.name)}</button>`).join("")}</div>` : `<p class="muted">No decks yet. Make one in the Decks tab.</p>`}
      ${shopPanel("pokemon", { count: plural(needs.reduce((a, y) => a + y.missing, 0), "card"), total: bothTotals(needs.map((y) => ({ n: y.missing, price: P.db.price(y.key) })), money), prices: "Prices of the version each deck uses (Cardmarket € and TCGplayer $).", copy: "pkCopyWants", copyTcg: "pkCopyTcg", none: !needs.length })}
      ${needs.map((y) => `<div class="drow"><b class="bad">${y.missing}x</b><span class="nm" data-act="pkOpenDeckCard" data-k="${esc(y.key)}">${esc(y.c.name)}${dots(y.c)} <span class="set">${esc(setNum(P.db.printing(y.key)))}</span><br><span class="set">own ${y.owned} of ${y.n}</span></span>${priceCell(P.db.price(y.key), money)}</div>`).join("") || (decks.length ? `<p class="ok">You own everything these decks need.</p>` : "")}
      ${blingPanel(bling.toGet(decks).map(({ key, n }) => ({ n, name: P.db.cardOf(key).name, line: `${bling.short(key)} · ${bling.where(key)}`, price: P.db.price(key), attrs: `data-act="pkOpenDeckCard" data-k="${esc(key)}"` })), { esc, money, plural })}`;
  }

  // ---------------------------------------------------------- backup page

  function viewBackup() {
    const v = S.view;
    return `<div class="row mt6"><button class="icon" data-act="back" aria-label="Back">${BACK}</button><h2 class="m0">Pokémon backup &amp; restore</h2></div>
      <div class="panel"><h3 class="mt0">Export backup</h3>
        <p class="muted">Saves your Pokémon binders and decks to one file (each game has its own backup). Add a password to encrypt it (AES-256). Without the password the file can't be opened, so keep it safe.</p>
        <input type="password" id="pw1" placeholder="Password (optional)" autocomplete="new-password" data-input="pw">
        <input type="password" id="pw2" placeholder="Password again" autocomplete="new-password" data-input="pw" class="mt6">
        <p class="muted" id="pwmsg"></p>
        <button class="btn" data-act="pkExport" id="expbtn">Export backup</button></div>
      <div class="panel"><h3 class="mt0">Import backup</h3>
        <p class="muted">Replaces your Pokémon binders and decks with the backup. Your current data is kept as an earlier version first.</p>
        <label class="btn sec u-if">Choose backup file<input type="file" accept=".json,application/json,text/plain" hidden data-change="pkBackupFile"></label>
        ${v.opened ? `<p>Encrypted backup from ${esc(store.fmtTime(v.opened.created))}. Enter its password.</p>
          <input type="password" id="bkpw" placeholder="Backup password" autocomplete="current-password">
          <div class="row mt8"><button class="btn" data-act="pkOpenEncrypted">Open</button><button class="txt" data-act="cancelOpen">Cancel</button></div>` : ""}</div>
      <div class="panel"><h3 class="mt0">Earlier versions</h3>
        <p class="muted">Kept automatically once a day and before deleting or importing. The last 10 are kept.</p>
        <div id="snaps"><p class="muted">Loading…</p></div></div>
      <p class="small">Your data stays in this browser on this device. Add The Collector to your Home Screen so the browser keeps it, and export a backup now and then.</p>`;
  }
  async function fillSnapshots() {
    const el = $("#snaps"); if (!el) return;
    const list = await store.listSnapshots(GAME);
    P.snaps = list;
    el.innerHTML = list.length ? list.map((s, i) => `<div class="drow"><span class="grow">${esc(store.fmtTime(s.time))}<br><span class="set">${esc(s.reason)}</span></span><button class="txt" data-act="pkRestoreSnap" data-i="${i}">Restore</button></div>`).join("") : `<p class="muted">None yet.</p>`;
  }
  function previewBackup(text) {
    try { const u = decodePokemon(text); S.modal = { kind: "pkBackupPreview", user: u, s: checkPokemon(u, P.db) }; renderModal(); }
    catch (e) { toast(e.message); }
  }

  // ---------------------------------------------------------- main

  function main() {
    if (P.err) return `<div class="loading"><p>${esc(P.err)}</p><button class="btn" data-act="retryLoad">Try again</button></div>`;
    if (!P.db || !P.user) { load(); return `<p class="loading">Loading Pokémon cards…</p>`; }
    if (S.view) return ({ binder: viewBinder, backup: viewBackup, deck: viewDeck }[S.view.type] || tabCards)();
    return ({ cards: tabCards, binders: tabBinders, decks: tabDecks, shop: tabShop }[S.tab] || tabCards)();
  }

  const modals = {
    pkDetail: modalDetail,
    pkPick: modalPick,
    pkDeckImport: modalDeckImport,
    pkMissing: modalMissing,
    pkWelcome: modalWelcome,
    pkImport: (m) => x.importModal(m, "Pokémon", "pkImportFile", "pkImportPaste", "pkImportTarget", "pkImportGo", P.user.binders,
      "CSV with a header (quantity and a name or card number column, and optionally set, number and version), JSON (a list of name, set and number, quantity), The Collector's own .txt, .csv and .json downloads, or a text list like \"4 Pikachu ex SSP 57\" (as Pokémon TCG Live and Limitless copy them), \"2 sv01-063\" or \"1 Charizard BS 4 (1st Edition Holo)\"."),
    pkBackupPreview: (m) => `<h2>Replace your Pokémon data?</h2><p>The backup has ${m.s.binders} binders with ${plural(m.s.cards, "card")}, and ${m.s.decks} decks.</p>
      <p class="muted">Now you have ${P.user.binders.length} binders and ${P.user.decks.length} decks. They'll be kept as an earlier version you can restore.</p>
      ${m.s.unknown ? `<p class="warn">${plural(m.s.unknown, "card")} aren't in the card data yet; they'll show once the data has them.</p>` : ""}
      <div class="actions"><button class="btn sec" data-act="closeModal">Cancel</button><button class="btn" data-act="pkBackupReplace">Replace</button></div>`,
  };

  /** One version as a download row: name, set, set code and number, version and Cardmarket euros. */
  function pkRow(id, qty, section) {
    const p = P.db.printing(id); if (!p?.card) return null;
    return { qty, name: p.card.name, cm: pokemonLine(p.card), set: setName(p), number: setNum(p), finish: p.version, price: P.db.price(id)[0], section };
  }
  /** Pokémon TCG Live / Limitless style list: "4 Pikachu ex SSP 57", one line per printing. */
  function liveList(slots) {
    const n = new Map();
    for (const s of slots) { const p = P.db.printing(s.id); if (!p) continue; n.set(p.printing.keys[0], (n.get(p.printing.keys[0]) || 0) + s.qty); }
    return [...n].map(([k, q]) => liveLine(P.db, k, q)).filter(Boolean).join("\n") + "\n";
  }
  function readImport(text, file) {
    x.nameImport(S.modal, text, file);
    try { S.modal.result = importPokemonCollection(text, P.db, parseCsv); S.modal.error = null; }
    catch (e) { S.modal.result = null; S.modal.error = e.message; }
    renderModal();
  }
  function readDeck(text) {
    try {
      const r = importPokemonDeck(text, P.db, parseCsv), probe = { cards: r.cards };
      const fits = (f) => !deckIssues({ ...probe, format: f }, P.db).some((i) => / (isn't legal|is banned) in /.test(i));
      S.modal.result = { ...r, format: fits("standard") ? "standard" : fits("expanded") ? "expanded" : "standard" }; S.modal.error = null;
    } catch (e) { S.modal.result = null; S.modal.error = e.message; }
    renderModal();
  }
  const binder = () => P.user.binders.find((b) => b.id === S.view?.id);
  const editBinder = (id, fn) => commit({ ...P.user, binders: P.user.binders.map((b) => (b.id === id ? (() => { const n = fn(b); return { ...n, slots: sortSlots(n.slots, n.sort, P.db) }; })() : b)) });

  const actions = {
    pkType: (el) => { toggle(P.cards.types, el.dataset.k); P.cards.limit = 60; render(); },
    pkBinderType: (el) => { toggle(S.view.types || (S.view.types = []), el.dataset.k); render(); },
    pkMore: () => { P.cards.limit += 120; render(); },
    pkOpen: (el) => { S.modal = { kind: "pkDetail", c: Number(el.dataset.c), binderId: S.view?.type === "binder" ? S.view.id : target()?.id }; renderModal(); },
    pkOpenSlot: (el) => {
      const c = P.db.cardOf(el.dataset.id); if (!c) return;
      S.modal = { kind: "pkDetail", c: c.i, key: el.dataset.id, binderId: S.view?.type === "binder" ? S.view.id : target()?.id }; renderModal();
    },
    pkPrint: (el) => { S.modal.key = el.dataset.k; renderModal(); },
    pkAll: () => { S.modal.lim = (S.modal.lim || 12) + 60; renderModal(); },
    pkPrintOwned: () => { S.modal.pown = !S.modal.pown; renderModal(); },
    pkOwn: async (el) => {
      ensureBinder();
      const m = S.modal;
      const bid = P.user.binders.some((b) => b.id === m.binderId) ? m.binderId : target().id;
      m.binderId = bid;
      const id = el.dataset.id, d = Number(el.dataset.d);
      if (d < 0 && !P.user.binders.find((b) => b.id === bid).slots.some((s) => s.id === id)) { toast("None of this version in that binder"); return; }
      m.key = id;
      await commit(addToBinder(P.user, bid, id, d, P.db));
      renderModal();
    },
    pkNewBinderMenu: (el) => openMenu(S.menu?.anchor || el, [["New binder", "pkNewBinder"], ["New wish list", "wishNew"], ["Import collection (CSV, JSON, TXT)", "pkImport"], ["Export whole collection ›", "pkCollectionDlMenu"]]),
    pkCollectionDlMenu: () => openMenu(S.menu.anchor, [["‹ Back", "pkNewBinderMenu"], ...downloadItems("pkDl", 'data-w="all"', [["Pokémon TCG Live list, 4 Pikachu ex SSP 57 (.txt)", "pkDl", 'data-f="live" data-w="all"']])]),
    pkBinderDlMenu: () => openMenu(S.menu.anchor, [["‹ Back", "pkBinderMenu"], ...downloadItems("pkDl", 'data-w="binder"', [["Pokémon TCG Live list, 4 Pikachu ex SSP 57 (.txt)", "pkDl", 'data-f="live" data-w="binder"']])]),
    pkDl: (el) => {
      closeMenu();
      const f = el.dataset.f, w = el.dataset.w, date = new Date().toLocaleDateString("en-CA");
      if (w === "deck") {
        const d = deck();
        if (f === "live") return download(fileName(`${d.name} Pokemon TCG Live`, "txt"), deckText(d, P.db) + "\n", "text/plain");
        const by = (kind) => Object.fromEntries(Object.entries(d.cards).filter(([k]) => P.db.cardOf(k)?.kind === kind));
        return download(...listFile(f, d.name, { game: "Pokémon Trading Card Game", type: "deck", name: d.name, format: FORMATS[formatOf(d)].name },
          deckRows([["Pokémon", by("P")], ["Trainer", by("T")], ["Energy", by("E")]], pkRow)));
      }
      const bs = w === "all" ? P.user.binders : [binder()], base = w === "all" ? `pokemon-collection-${date}` : bs[0].name;
      if (f === "live") return download(fileName(`${base} Pokemon TCG Live`, "txt"), liveList(bs.flatMap((b) => b.slots)), "text/plain");
      download(...listFile(f, base, { game: "Pokémon Trading Card Game", type: w === "all" ? "collection" : "binder", name: w === "all" ? "Whole collection" : bs[0].name }, binderRows(bs, pkRow, w === "all")));
    },
    pkImport: () => { closeMenu(); S.modal = { kind: "pkImport" }; renderModal(); },
    pkImportPaste: () => { const t = $("#importText").value; S.modal.paste = t; readImport(t); },
    pkImportTarget: (el) => { S.modal.target = el.dataset.id; },
    pkImportGo: async () => {
      const m = S.modal, r = m.result, tgt = m.target ?? "new";
      let user = P.user, bid;
      if (tgt === "new" || !user.binders.some((b) => String(b.id) === String(tgt))) {
        const b = { id: newId(), name: x.importName(m, user.binders).used, trade: false, sort: "TYPE", slots: [] };
        user = { ...user, binders: [...user.binders, b] }; bid = b.id;
      } else bid = Number(tgt);
      for (const [id, n] of Object.entries(r.add)) user = addToBinder(user, bid, id, n, P.db);
      closeModal();
      await commit(user, "import collection");
      x.scanned(m);
      toast(`Imported ${plural(Object.values(r.add).reduce((a, n) => a + n, 0), "card")} into ${user.binders.find((b) => b.id === bid)?.name || "your binder"}`);
    },
    pkNewBinder: () => { closeMenu(); S.modal = { kind: "prompt", title: "New binder", value: "", trade: false, yes: "Create", then: "pkCreateBinder" }; renderModal(); $("#promptIn")?.focus(); },
    pkOpenBinder: (el) => { S.view = { type: "binder", id: Number(el.dataset.id), page: 0 }; S.prefs.pktarget = Number(el.dataset.id); render(); },
    pkBinderMenu: (el) => { const b = binder(); openMenu(S.menu?.anchor || el, [[b.trade ? "Unmark trade binder" : "Mark as trade binder", "pkBinderTrade"], ["Copy card list", "pkBinderCopy"], ["Download ›", "pkBinderDlMenu"], ["Save for offline", "pkBinderOffline"], ["Cover colour", "pkBinderCover"], ["Rename", "pkBinderRename"], ["Delete binder", "pkBinderDelete"]]); },
    pkBinderTrade: () => { closeMenu(); editBinder(S.view.id, (b) => ({ ...b, trade: !b.trade })); },
    pkBinderCopy: async () => {
      closeMenu();
      const lines = [...binder().slots].sort((p, q) => p.pos - q.pos).map((s) => {
        const p = P.db.printing(s.id), e = P.db.price(s.id)[0];
        return p ? `${s.qty} ${p.card.name} ${setNum(p)} [${p.version}]${e != null ? ` ~€${e.toFixed(2)}` : ""}` : null;
      }).filter(Boolean);
      await copy(lines.join("\n"), "Card list copied");
    },
    pkBinderOffline: () => { closeMenu(); const b = binder(); offline.open(pkSpec(`pokemon:binder:${b.id}`, b.name, b.slots.map((s) => s.id))); },
    pkBinderCover: () => { closeMenu(); const b = binder(); S.modal = { kind: "info", title: "Cover colour", html: coverPicker("pkSetCover", coverOf(b)) }; renderModal(); },
    pkSetCover: (el) => { const c = el.dataset.c; editBinder(S.view.id, (y) => { const n = { ...y }; if (c) n.colour = c; else delete n.colour; return n; }); S.modal = null; renderModal(); },
    pkBinderRename: () => { closeMenu(); S.modal = { kind: "prompt", title: "Rename binder", value: binder().name, then: "pkRenameBinder" }; renderModal(); },
    pkBinderDelete: (el) => { closeMenu(); const id = Number(el?.dataset?.id) || S.view?.id, b = P.user.binders.find((y) => y.id === id); if (!b) return; S.modal = { id, kind: "confirm", title: `Delete ${b.name}?`, text: `The ${plural(b.slots.reduce((a, s) => a + s.qty, 0), "card")} in it will no longer count as owned. You can undo it from Backup & restore, Earlier versions.`, yes: "Delete", danger: true, then: "pkDeleteBinder" }; renderModal(); },
    pkDeckDlMenu: () => openMenu(S.menu.anchor, [["‹ Back", "pkDeckMenu"], ...downloadItems("pkDl", 'data-w="deck"', [["Pokémon TCG Live list, 4 Pikachu ex SSP 57 (.txt)", "pkDl", 'data-f="live" data-w="deck"']])]),
    pkDeckFilters: () => { P.dq.filters = !P.dq.filters; render(); },
    pkDeckStatus: (el) => { P.dq.status = P.dq.status === el.dataset.k ? null : el.dataset.k; render(); },
    pkDeckType: (el) => { toggle(P.dq.types, el.dataset.k); render(); },
    pkNewDeckMenu: (el) => openMenu(S.menu?.anchor || el, [["New Standard deck", "pkNewDeck", 'data-f="standard"'], ["New Expanded deck", "pkNewDeck", 'data-f="expanded"'], ["Starting decks ›", "pkStarterMenu"], ["Import a deck list", "pkDeckImportOpen"]]),
    pkStarterMenu: () => openMenu(S.menu.anchor, [["‹ Back", "pkNewDeckMenu"], ...POKEMON_STARTERS.map((st) => [st.name, "pkStarter", `data-id="${st.id}"`])]),
    pkWelcomePick: (el) => { const c = S.modal.chosen, id = el.dataset.id; c.has(id) ? c.delete(id) : c.add(id); renderModal(); },
    pkWelcomeOwned: () => { S.modal.owned = !S.modal.owned; renderModal(); },
    pkWelcomeGo: async () => {
      const m = S.modal; if (!m.chosen.size) return;
      closeModal();
      const b = ensureBinder();
      let user = { ...P.user, decks: [...P.user.decks] }, added = 0;
      for (const st of POKEMON_STARTERS.filter((y) => m.chosen.has(y.id))) {
        const d = deckOf(st);
        user.decks.push(d);
        if (m.owned) for (const [k, n] of Object.entries(d.cards)) { user = addToBinder(user, b.id, k, n, P.db); added += n; }
      }
      await commit(user, "add starting decks");
      toast(`Added ${plural(m.chosen.size, "deck")}${added ? ` and ${plural(added, "card")} to ${b.name}` : ""}.`);
    },
    pkStarter: (el) => {
      closeMenu();
      const st = POKEMON_STARTERS.find((y) => y.id === el.dataset.id); if (!st) return;
      if (P.user.decks.some((d) => d.name === st.name.slice(0, 60))) { S.modal = { kind: "confirm", title: `Add ${st.name} again?`, text: "You already have this deck. Adding it again makes a second copy.", yes: "Add again", then: "pkStarterGo", sid: st.id }; renderModal(); return; }
      confirms.pkStarterGo({ sid: st.id });
    },
    pkNewDeck: (el) => { closeMenu(); P.newFormat = FORMATS[el?.dataset?.f] ? el.dataset.f : "standard"; S.modal = { kind: "prompt", title: `New ${FORMATS[P.newFormat].name} deck`, value: "", yes: "Create", then: "pkCreateDeck" }; renderModal(); $("#promptIn")?.focus(); },
    pkDeckFormat: (el) => formatMenu(el, "pkDeckMenu", Object.entries(FORMATS).map(([k, f]) => [(formatOf(deck()) === k ? "✓ " : "") + f.name, "pkSetFormat", `data-f="${k}"`])),
    pkSetFormat: (el) => { closeMenu(); if (FORMATS[el.dataset.f]) editDeck(S.view.id, (y) => ({ ...y, format: el.dataset.f })); },
    pkDeckImportOpen: () => { closeMenu(); S.modal = { kind: "pkDeckImport" }; renderModal(); $("#importText")?.focus(); },
    pkDeckRead: () => { S.modal.paste = $("#importText").value; readDeck(S.modal.paste); },
    pkDeckImportGo: async () => {
      const r = S.modal.result, name = ($("#deckName")?.value || "").trim() || "Imported deck";
      const d = { id: newId(), name: name.slice(0, 60), format: r.format, cards: r.cards };
      closeModal();
      await commit({ ...P.user, decks: [d, ...P.user.decks] }, "import deck");
      S.view = { type: "deck", id: d.id }; render();
    },
    pkOpenDeck: (el) => { S.view = { type: "deck", id: Number(el.dataset.id) }; render(); },
    pkOpenDeckCard: (el) => { const k = el.dataset.k, c = P.db.cardOf(k); if (!c) return; S.modal = { kind: "pkDetail", c: c.i, key: k, deckKey: S.view?.type === "deck" ? k : null, binderId: target()?.id }; renderModal(); },
    pkShopDeck: (el) => { const id = Number(el.dataset.id); P.shop.has(id) ? P.shop.delete(id) : P.shop.add(id); render(); },
    pkCopyTcg: () => copy(tcgTxt("Pokémon TCG", shopNeeds(P.user.decks.filter((d) => P.shop.has(d.id))).map((y) => pkRow(y.key, y.missing, ""))).trim(), "TCGplayer list copied. Paste it under Items."),
    pkCopyWants: () => attacksHere() && copy(shopNeeds(P.user.decks.filter((d) => P.shop.has(d.id))).map((y) => `${y.missing} ${pokemonLine(y.c)}`).join("\n"), "Wants list copied. The steps are under the buttons."),
    pkDeckAdd: () => { S.modal = { kind: "pkPick", q: "", deckId: S.view.id, legal: true }; renderModal(); $("#pkPickQ")?.focus(); },
    pkPickKind: (el) => { S.modal.ck = el.dataset.k || ""; renderModal(); },
    pkPickType: (el) => { toggle(S.modal.types || (S.modal.types = []), el.dataset.k); renderModal(); },
    pkPickLegal: () => { S.modal.legal = !S.modal.legal; renderModal(); },
    pkPickGo: async (el) => {
      const m = S.modal, c = P.db.cards[Number(el.dataset.c)], id = m.deckId;
      const d = P.user.decks.find((y) => y.id === id); if (!c || !d) return;
      if (!isBasicEnergy(c) && sameName(d, c) >= COPIES) { toast(`At most ${COPIES} cards named ${c.name.replace(/\s*\([^()]*\)\s*$/, "")}`); return; }
      const have = Object.keys(d.cards).find((k) => P.db.cardOf(k)?.i === c.i), into = have || deckKey(P.db, c);
      await editDeck(id, (y) => ({ ...y, cards: { ...y.cards, [into]: Math.min(99, (y.cards[into] || 0) + 1) } }));
      toast(`Added ${c.name} · deck ${deckCounts(P.user.decks.find((y) => y.id === id), P.db).total}/${DECK_SIZE}`);
      renderModal(); $("#pkPickQ")?.focus();
    },
    pkDeckCount: (el) => {
      const k = el.dataset.k, dd = Number(el.dataset.d), d = deck(), c = P.db.cardOf(k);
      if (dd > 0 && c && !isBasicEnergy(c) && sameName(d, c) >= COPIES) { toast(`At most ${COPIES} cards named ${c.name.replace(/\s*\([^()]*\)\s*$/, "")}`); return; }
      editDeck(S.view.id, (y) => { const cards = { ...y.cards }; const n = (cards[k] || 0) + dd; if (n <= 0) delete cards[k]; else cards[k] = Math.min(99, n); return { ...y, cards }; });
    },
    pkDeckUsePrint: (el) => {
      const from = S.modal.deckKey, to = el.dataset.k;
      S.modal.deckKey = to; S.modal.key = to;
      editDeck(S.view.id, (y) => { const cards = { ...y.cards }; const n = cards[from] || 1; delete cards[from]; cards[to] = (cards[to] || 0) + n; return { ...y, cards }; });
      toast("The deck now uses this version"); renderModal();
    },
    pkDeckRemove: () => { const k = S.modal.deckKey; closeModal(); editDeck(S.view.id, (y) => { const cards = { ...y.cards }; delete cards[k]; return { ...y, cards }; }); },
    pkDeckVisual: (el) => { S.prefs.pkVisual = el.dataset.v === "1"; store.setPref("pkVisual", S.prefs.pkVisual); render(); },
    pkShowMissing: () => { S.modal = { kind: "pkMissing", deckId: S.view.id }; renderModal(); },
    pkCopyMissing: () => {
      const d = P.user.decks.find((y) => y.id === S.modal.deckId);
      if (attacksHere()) copy(deckNeeds(d, P.db, ownedByCard(P.user, P.db)).filter((y) => y.missing).map((y) => `${y.missing} ${pokemonLine(y.c)}`).join("\n"), "Missing cards copied. In Cardmarket: name a new wants list, open it, then tap Add Deck List and paste.");
    },
    pkDeckMenu: (el) => openMenu(S.menu?.anchor || el, [["Change format", "pkDeckFormat", 'data-from="menu"'], ["Copy deck list (Pokémon TCG Live)", "pkDeckCopy"], ["Download ›", "pkDeckDlMenu"], ["Bling up", "blingOpen"], ["Add cards to collection", "addMissing"], ["Save for offline", "pkDeckOffline"], ["Rename", "pkDeckRename"], ["Delete deck", "pkDeckDelete"]]),
    pkDeckCopy: () => { closeMenu(); copy(deckText(deck(), P.db), "Deck list copied. Pokémon TCG Live and Limitless can import it."); },
    pkDeckOffline: () => { closeMenu(); const d = deck(); offline.open(pkSpec(`pokemon:deck:${d.id}`, d.name, Object.keys(d.cards))); },
    pkDeckRename: () => { closeMenu(); S.modal = { kind: "prompt", title: "Rename deck", value: deck().name, then: "pkRenameDeck" }; renderModal(); },
    pkDeleteDeckNow: (el) => { const d = P.user.decks.find((y) => y.id === Number(el.dataset.id)); if (!d) return; confirms.pkDeleteDeck({ id: d.id }); toast(`Deleted ${d.name}. You can undo it from Backup & restore, Earlier versions.`); },
    pkDeckDelete: (el) => { closeMenu(); const id = el?.dataset?.id ? Number(el.dataset.id) : S.view?.id; const d = P.user.decks.find((y) => y.id === id); if (!d) return; S.modal = { id, kind: "confirm", title: `Delete ${d.name}?`, text: "You can undo it from Backup & restore, Earlier versions.", yes: "Delete", danger: true, then: "pkDeleteDeck" }; renderModal(); },
    pkMenu: (el) => openMenu(el, [["Account & sync", "openSync"], ["Backup & restore", "pkOpenBackup"], x.liteItem(), ["About and data", "pkAbout"]]),
    pkOpenBackup: () => { closeMenu(); S.view = { type: "backup" }; render(); fillSnapshots(); },
    pkAbout: () => {
      closeMenu();
      const np = Object.keys(P.db.prices).length, nu = Object.keys(P.db.usd).length;
      S.modal = { kind: "info", title: "About The Collector (Pokémon)", html: `<p>${esc(FAN_NOTICE)}</p>
        <p class="muted">${plural(P.db.cards.length.toLocaleString(), "card")}, ${P.db.keyCard.size.toLocaleString()} versions in ${P.db.sets.length} sets (English cards), from TCGdex's open card database, updated with each site update. Pictures load from TCGdex's picture server. The energy symbols are drawn for The Collector.</p>
        <p class="muted">${nu ? `TCGplayer $: market price per version (${nu.toLocaleString()} versions).` : "TCGplayer prices: not available yet."} ${np ? `Cardmarket €: trend price per version (${np.toLocaleString()} versions)${P.db.priceDate ? ", from " + esc(P.db.priceDate.slice(0, 10)) : ""}. Reverse holos use Cardmarket's foil price.` : "Cardmarket prices: not available yet."}</p>
        <p class="muted">Your Pokémon binders and decks are stored only in this browser on this device, separately from your other games. With Account &amp; sync on, they sync to your other devices like your other games.</p>` };
      renderModal();
    },
    pkExport: async () => {
      const p1 = $("#pw1").value, p2 = $("#pw2").value;
      if (p1 && (p1.length < 8 || p1 !== p2)) return;
      $("#expbtn").disabled = true; $("#expbtn").textContent = "Working…";
      try {
        const text = await store.writeBackupText(encodePokemon(P.user), p1 || null, BACKUP);
        $("#pw1").value = ""; $("#pw2").value = "";
        download(`the-collector-pokemon-backup-${new Date().toLocaleDateString("en-CA")}.json`, text);
      } catch (e) { toast("Couldn't export: " + e.message); }
      $("#expbtn").disabled = false; $("#expbtn").textContent = "Export backup";
    },
    pkOpenEncrypted: async () => {
      const pw = $("#bkpw").value; if (!pw) return;
      try { previewBackup(await store.readBackupText(S.view.opened, pw)); S.view.opened = null; } catch (e) { toast(e.message); }
    },
    pkBackupReplace: async () => { const u = resortAll(S.modal.user); closeModal(); S.view = null; await commit(keepWants(u, P.user), "before import backup"); toast("Backup imported"); },
    pkRestoreSnap: (el) => { const s = P.snaps[Number(el.dataset.i)]; S.modal = { kind: "confirm", title: "Restore this version?", text: `Your Pokémon binders and decks go back to ${store.fmtTime(s.time)}. Your current data is kept as an earlier version first.`, yes: "Restore", then: "pkRestoreGo", snap: s }; renderModal(); },
  };

  const prompts = {
    pkCreateBinder: (name) => { const b = { id: newId(), name, trade: $("#promptTrade")?.checked || false, sort: "TYPE", slots: [] }; commit({ ...P.user, binders: [...P.user.binders, b] }); },
    pkRenameBinder: (name) => editBinder(S.view.id, (b) => ({ ...b, name })),
    pkCreateDeck: async (name) => { const d = { id: newId(), name: name.slice(0, 60), format: P.newFormat || "standard", cards: {} }; await commit({ ...P.user, decks: [d, ...P.user.decks] }); S.view = { type: "deck", id: d.id }; render(); },
    pkRenameDeck: (name) => editDeck(S.view.id, (d) => ({ ...d, name })),
  };
  const confirms = {
    pkStarterGo: async (m) => {
      const st = POKEMON_STARTERS.find((y) => y.id === m.sid); if (!st) return;
      const d = deckOf(st);
      await commit({ ...P.user, decks: [d, ...P.user.decks] }, "add starting deck");
      S.view = { type: "deck", id: d.id }; render();
      toast(`Added ${st.name}. ${st.source}.`);
    },
    pkDeleteDeck: async (m) => { const id = m.id; if (S.view?.id === id) S.view = null; await commit({ ...P.user, decks: P.user.decks.filter((d) => d.id !== id) }, "delete deck"); },
    pkDeleteBinder: async (m) => { const id = m.id; if (S.view?.id === id) S.view = null; await commit({ ...P.user, binders: P.user.binders.filter((b) => b.id !== id) }, "delete binder"); },
    pkRestoreGo: async (m) => { try { await commit(keepWants(resortAll(decodePokemon(m.snap.data)), P.user), "before restore"); toast("Restored"); fillSnapshots(); } catch { toast("That version couldn't be read"); } },
  };
  const inputs = {
    pkDecksQ: (v) => { P.dq.q = v; x.rerenderKeepFocus(); },
    pkPickQ: (v) => { S.modal.q = v; renderModal(); },
    pkPrintQ: (v) => { S.modal.pq = v; renderModal(); },
    pkCardsQ: (v) => { P.cards.q = v; P.cards.limit = 60; x.rerenderKeepFocus(); },
    pkBinderQ: (v) => { S.view.q = v; x.rerenderKeepFocus(); },
  };
  const changes = {
    pkDeckFile: async (_v, el) => {
      const f = el.files[0]; el.value = "";
      if (!f) return;
      if (f.size > 2e6) { S.modal.error = "That file is too big for a deck list"; renderModal(); return; }
      S.modal.paste = await f.text(); readDeck(S.modal.paste);
    },
    pkImportFile: async (_v, el) => {
      const f = el.files[0]; el.value = "";
      if (!f) return;
      if (f.size > 5e6) { S.modal.error = "That file is too big for a collection export"; renderModal(); return; }
      S.modal.paste = null; readImport(await f.text(), f.name);
    },
    pkDetailBinder: (v) => { S.modal.binderId = Number(v); S.prefs.pktarget = Number(v); renderModal(); },
    pkBinderSort: (v) => editBinder(S.view.id, (b) => ({ ...b, sort: v })),
    pkBackupFile: async (_v, el) => {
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
    const b = P.user.binders.find((y) => y.id === S.view?.id);
    if (!b) return null;
    return { slots: b.slots, cells: layoutSlots(b.slots, b.sort, P.db),
      apply: (from, to) => commit({ ...P.user, binders: P.user.binders.map((y) => (y.id === b.id ? { ...y, sort: "MANUAL", slots: moveSlot(y.slots, from, to) } : y)) }) };
  }
  const listDragCtx = (kind) => ({ rows: P.user[kind], save: (rows) => commit({ ...P.user, [kind]: rows }, null, false) }); // the list already shows the new order

  /** What the scanner needs from this game (see pictureGame in scan-game.js). */
  const SCAN = pictureGame({
    db: () => P.db, file: "pokemon/hashes.json", list: "scanList-pokemon", review: "pkImport", name: (id) => P.db.cardOf(id)?.name || "",
    alike: 40, foils: true, pick: scanPick, rank: (id) => P.db.set.get(P.db.printing(id)?.set)?.order || 0, // the newest set first
    show: (id) => { const p = P.db.printing(id); return p && { pic: img({ ...p, foil: false, vcode: "n" }, p.card.name), name: esc(p.card.name) + dots(p.card), line: `${setName(p)} ${p.local} · ${p.version}` }; },
  });
  const scan = () => P.db && P.user && SCAN;

  /** What the Collection page needs from this game: every version, pictures, prices and the action that opens a card. */
  let printsMemo = null;
  const collection = () => P.db && P.user && {
    db: P.db, user: P.user, open: "pkOpenSlot", img: slotImg, need: () => true, keyOf: (id) => id,
    sets: P.db.sets, setOf: (id) => P.db.printing(id)?.set || "", name: (id) => P.db.cardOf(id)?.name || id, price: (id) => P.db.price(id),
    prints: () => (printsMemo?.db === P.db ? printsMemo.list : (printsMemo = { db: P.db, list: P.db.cards.flatMap((c) => c.prints.map((p) => ({ id: p.key, set: p.set, card: c.i, main: p.key === c.def }))) }).list),
  };
  /** The card page's graded panel: the binder chosen there and which of its slots are this card (see gradedPanel in app.js). */
  function grading() {
    const m = S.modal; if (m?.kind !== "pkDetail" || !P.db) return null;
    const c = P.db.cards[m.c]; if (!c) return null;
    const b = P.user.binders.find((y) => y.id === m.binderId) || target(); if (!b) return null;
    return { binder: b, belongs: (id) => P.db.cardOf(id) === c, label: (id) => { const p = P.db.printing(id); return p ? label(p) : id; }, edit: editBinder };
  }
  /** Clears the Cards-tab search and filters and the deck list search, when another game is picked. */
  /** This game's side of the wish lists (js/wish.js). */
  const wish = {
    id: "pokemon", user: () => P.user, save: commit, pic: slotImg, price: (id) => P.db.price(id), row: (id, n) => pkRow(id, n, ""), open: "pkOpenSlot", tcg: "Pokémon TCG", sort: "TYPE",
    about: (id) => { const p = P.db.printing(id); return { name: p?.card.name || id, line: p ? label(p) : "" }; },
    add: (user, bid, id, n) => addToBinder(user, bid, id, n, P.db), binder: () => target(),
    copyReady: attacksHere,
  };
  const resetFilters = () => { P.cards = newCards(); P.dq = null; };
  const clearCards = () => { P.cards = newCards(); };
  return { wish, scan, resetFilters, clearCards, cards: () => P.cards, grading, adding, bling, missing, addMissing, priceChanged, deckFilter: () => P.dq, binderList, collection, reload, refreshDb, retry, dragCtx, listDragCtx, main, modals, actions, prompts, confirms, inputs, changes, load, tabs: ["cards", "binders", "decks", "shop"], menu: actions.pkMenu, key: () => (S.view ? `${S.view.type}:${S.view.id ?? ""}` : S.tab) };
}
