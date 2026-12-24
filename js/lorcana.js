// The Collector: the Disney Lorcana TCG side (cards, binders, backups).
// app.js passes in its shared helpers; everything Lorcana-specific lives here and in lorcana-logic.js.
import { searchInMenu, searchHint } from "./search.js";
import { gradeTag } from "./graded.js";
import { ICON } from "./icons.js";
import { coverClass, coverOf, coverPicker } from "./covers.js";
import { rowTools, listTip } from "./binder-list.js";
import {
  LorcanaDb, COLOURS, COLOUR_ORDER, inkMark, symbols, legalLine, RARITY_NAMES, SORT_MODES, group, colourHit, sortSlots, layoutSlots, ownedMap, ownedByCard, addToBinder,
  cardMatches, encodeLorcana, decodeLorcana, checkLorcana, importLorcanaCollection,
} from "./lorcana-logic.js";
import { moveSlot, parseCsv, toCsv, fileName, binderRows, listFile, downloadItems } from "./logic.js";

const KEY = "lorcana-user", GAME = "lorcana", BACKUP = "collector-lorcana-backup";
export const FAN_NOTICE = "The Collector uses trademarks and/or copyrights associated with Disney Lorcana TCG, used under Ravensburger's Community Code Policy (cdn.ravensburger.com/lorcana/community-code-en). We are expressly prohibited from charging you to use or access this content. The Collector is not published, endorsed, or specifically approved by Disney or Ravensburger. For more information about Disney Lorcana TCG, visit disneylorcana.com. Card data: LorcanaJSON. Pictures: TCGplayer. Prices: Cardmarket and TCGplayer.";
const BACK = `<svg class="ic" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 12H5"/><path d="M11.5 18.5L5 12l6.5-6.5"/></svg>`;

export function install(x) {
  const { S, priceSwitch, priceBadge, recordValue, valueChart, offline, $, esc, money, plural, newId, toast, render, renderModal, closeModal, openMenu, closeMenu, copy, download, store, fetchJson } = x;
  // a fresh Cards-tab search and filters; switching games starts the next game from these
  const newCards = () => ({ q: "", cols: [], type: "", rarity: "", set: "", owned: false, limit: 60 });
  const C = (S.lc = { db: null, user: null, err: null, loading: false, cards: newCards() });

  /** One row of ink marks. One picked shows that ink's own cards; two show the pair's dual-ink cards. */
  const colourFilter = (on, act, cls = "my6") => `<div class="manas ${cls}" role="group" aria-label="Inks">${COLOUR_ORDER.map((k) => `<button class="mcol ${on.includes(k) ? "on" : ""}" data-act="${act}" data-k="${k}" title="${COLOURS[k]}" aria-label="${COLOURS[k]}" aria-pressed="${on.includes(k)}">${inkMark(k)}</button>`).join("")}</div>`;
  const toggle = (a, k) => { const i = a.indexOf(k); i < 0 ? a.push(k) : a.splice(i, 1); };

  // ---------------------------------------------------------- data

  async function load() {
    if (C.db || C.loading) return;
    C.loading = true;
    try {
      const [cards, prices] = await Promise.all([fetchJson("lorcana/cards.json"), fetchJson("lorcana/prices.json").catch(() => null)]);
      C.db = new LorcanaDb(cards, prices);
    } catch (e) { C.err = "Couldn't load the Lorcana card data. Check your connection and try again. (" + e.message + ")"; C.loading = false; render(); return; }
    C.user = await loadUser().catch((e) => { C.notice = "This browser blocked storage, so nothing can be saved. (" + e.message + ")"; return fresh(); });
    C.user = resortAll(C.user);
    C.loading = false;
    if (C.notice) S.modal = { kind: "info", title: "The Collector", html: `<p>${esc(C.notice)}</p>` };
    if (S.game === GAME) render();
  }
  const fresh = () => ({ binders: [{ id: newId(), name: "My collection", trade: false, sort: "INK", slots: [] }], decks: [] });
  async function loadUser() {
    const text = await store.loadText(KEY);
    if (text == null) { const u = fresh(); await store.saveText(KEY, encodeLorcana(u)); return u; }
    try {
      const u = decodeLorcana(text);
      const snaps = await store.listSnapshots(GAME).catch(() => []);
      if (!snaps.length || snaps[0].time < Date.now() - 864e5) store.snapshotText(text, "daily", GAME);
      return u;
    } catch {
      await store.keepBroken(text);
      for (const snap of await store.listSnapshots(GAME)) {
        try { const u = decodeLorcana(snap.data); await store.saveText(KEY, snap.data); C.notice = `Your Lorcana data couldn't be read, so The Collector restored the version from ${store.fmtTime(snap.time)}. The damaged copy was kept.`; return u; } catch { /* next */ }
      }
      C.notice = "Your Lorcana data couldn't be read and no earlier version was found. The damaged copy was kept; you can import a backup.";
      return fresh();
    }
  }
  async function commit(user, reason, draw = true) {
    if (reason) await store.snapshotText(encodeLorcana(C.user), reason, GAME);
    C.user = user;
    if (draw) render();
    try { await store.saveText(KEY, encodeLorcana(user)); x.syncChanged?.(GAME); } catch (e) { toast("Couldn't save: " + e.message); }
  }
  /** Data that arrived from another device (sync). */
  /** Newer card data arrived in the background (the saved copy opened first): swap it in. */
  async function refreshDb() {
    if (!C.db) return !C.loading;
    const [cards, prices] = await Promise.all([fetchJson("lorcana/cards.json"), fetchJson("lorcana/prices.json").catch(() => null)]);
    C.db = new LorcanaDb(cards, prices);
    return true;
  }
  /** Try again after the cards didn't load: main() starts the download again. */
  function retry() { C.err = null; render(); }
  function reload(text) { if (C.db) { C.user = resortAll(decodeLorcana(text)); render(); } else C.user = null; }
  const resortAll = (u) => ({ ...u, binders: u.binders.map((b) => ({ ...b, slots: sortSlots(b.slots, b.sort, C.db) })) });
  const target = () => C.user.binders.find((b) => b.id === S.prefs.lctarget) || C.user.binders.find((b) => !b.trade) || C.user.binders[0] || null;
  function ensureBinder() {
    if (!C.user.binders.length) C.user = fresh();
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
  /** The card's ink as a small drop; a dual-ink card's drop has both. */
  const dots = (c) => (c?.colours ? ` <span class="ohw" title="${inkNames(c)}">${inkMark(c.colours)}</span>` : "");
  const inkNames = (c) => [...c.colours].map((k) => COLOURS[k]).join(" and ");
  const num = (p) => (p.promo ? `${p.number}/${p.promo}` : p.number);
  const setName = (p) => C.db.set.get(p.set)?.name || p.set;
  const label = (p) => [setName(p), num(p), p.version || "Regular", p.foil ? "Foil" : ""].filter(Boolean).join(" · ");
  const stats = (c) => [c.cost != null ? `cost ${c.cost}` : "", c.inkwell ? "inkable" : c.cost != null ? "not inkable" : "", c.strength != null ? `strength ${c.strength}` : "", c.willpower != null ? `willpower ${c.willpower}` : "", c.lore != null ? `lore ${c.lore}` : "", c.move != null ? `move ${c.move}` : ""].filter(Boolean).join(" · ");
  const copyRule = (c) => (c.copies === 0 ? "Any number of copies in a deck." : `Up to ${c.copies || 4} copies in a deck, whichever printing.`);
  /** What "Save for offline" keeps for these cards: the card data and their pictures. */
  function lcSpec(key, name, ids) {
    const pics = new Set();
    // the picture size binders and grids show
    for (const id of ids) { const u = C.db.img(C.db.printing(id)); if (u) pics.add(u); }
    return { key, name, pics: [...pics], data: ["lorcana/cards.json", "lorcana/prices.json"] };
  }

  // ---------------------------------------------------------- cards tab

  function tabCards() {
    const f = C.cards, own = ownedByCard(C.user, C.db);
    let list = C.db.cards.filter((c) => cardMatches(c, f, own, C.db));
    // while filtering: cheapest first; a search keeps its name ranking first
    const byCost = !!(f.cols.length || f.type || f.rarity || f.set || f.owned), costKey = (c) => c.cost ?? 99;
    const q = f.q.trim().toLowerCase();
    if (q || byCost) {
      const rank = (c) => !q ? 0 : (c.lname === q || c.number.toLowerCase() === q ? 0 : c.lname.startsWith(q) ? 1 : c.lname.includes(q) ? 2 : 3);
      list = list.map((c, i) => [rank(c), byCost ? costKey(c) : 0, i, c]).sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]).map((y) => y[3]);
    }
    const shown = list.slice(0, f.limit);
    return `<div class="filters">
        <div class="row sq"><input type="search" class="grow" placeholder="${esc(searchHint(f.in, "Search name, number, type or text"))}" value="${esc(f.q)}" data-input="lcCardsQ" autocomplete="off">${searchInMenu(f.in, "lcIn")}</div>
        ${colourFilter(f.cols, "lcCol", "mt6")}
        <div class="row mt6">
          <select data-change="lcType" aria-label="Type"><option value="">All types</option>${C.db.types.map((k) => `<option ${f.type === k ? "selected" : ""}>${esc(k)}</option>`).join("")}</select>
          <select data-change="lcRarity" aria-label="Rarity"><option value="">All rarities</option>${C.db.rarities.map((k) => `<option value="${esc(k)}" ${f.rarity === k ? "selected" : ""}>${esc(RARITY_NAMES[k] || k)}</option>`).join("")}</select>
        </div>
        <div class="row mt6"><select data-change="lcSet" aria-label="Set"><option value="">All sets</option>${C.db.sets.map((s) => `<option value="${esc(s.code)}" ${f.set === s.code ? "selected" : ""}>${esc(s.name)}</option>`).join("")}</select></div>
        <div class="row mt6"><button class="chip ${f.owned ? "on" : ""}" data-act="lcOwned">Owned only</button><span class="muted grow">${plural(list.length, "card")}</span>${priceSwitch()}</div>
      </div>
      <div class="grid">${shown.map((c) => {
        const n = own.get(c.i);
        return `<div class="tile" data-act="lcOpen" data-c="${c.i}"><div class="rel">${cardImg(c)}${badge(c.def)}</div><div class="nm">${esc(c.name)}${dots(c)}${n ? ` · <span class="ok">own ${n}</span>` : ""}</div></div>`;
      }).join("") || `<p class="muted">No cards match.</p>`}</div>
      ${list.length > f.limit ? `<button class="btn sec more" data-act="lcMore">Show more (${list.length - f.limit} left)</button>` : ""}
      <p class="fan-notice">${esc(FAN_NOTICE)}</p>`;
  }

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
      <h2 class="m0">${esc(c.name)}${dots(c)}</h2>
      <div class="muted">${esc([p && num(p), RARITY_NAMES[p?.rarity] || p?.rarity, c.type, c.tags.join(" / ")].filter(Boolean).join(" · "))}${stats(c) ? " · " + esc(stats(c)) : ""}</div>
      ${c.text ? `<p class="otext">${symbols(esc(c.text))}</p>` : ""}
      <p class="small">${esc(copyRule(c))} ${esc(legalLine(c))}.</p>
      <h3>Printings (${keys.length})</h3>
      ${keys.length > 6 ? `<input type="search" id="lcPrintQ" placeholder="Search set or version" value="${esc(m.pq || "")}" data-input="lcPrintQ" autocomplete="off">
        <div class="row mt6"><button class="chip ${m.pown ? "on" : ""}" data-act="lcPrintOwned">Owned only</button><span class="muted grow">${shown.length} shown</span></div>` : ""}
      <div class="prints">${shown.map((k) => {
        const q = C.db.printing(k), set = C.db.set.get(q.set);
        return `<div class="prow ${k === sel ? "on" : ""}">
          <div class="pthumb" data-act="lcPrint" data-k="${esc(k)}">${img(q, c.name)}</div>
          <div class="pinfo"><div data-act="lcPrint" data-k="${esc(k)}"><b>${esc(setName(q))}</b>
            <div class="set">${esc([num(q), RARITY_NAMES[q.rarity] || q.rarity, q.foil ? "Foil" : "", set?.date?.slice(0, 4)].filter(Boolean).join(" · "))}</div></div>
            <div class="fin"><span class="small grow">${S.prefs.prices ? one(k) : ""}</span>
              <span class="step"><button data-act="lcOwn" data-id="${esc(k)}" data-d="-1" aria-label="Remove one">${ICON.minus}</button><b>${o[k] || 0}</b><button data-act="lcOwn" data-id="${esc(k)}" data-d="1" aria-label="Add one">${ICON.plus}</button></span></div>
          </div></div>`;
      }).join("") || `<p class="muted">No printings match.</p>`}</div>
      ${filtered.length > shown.length ? `<button class="btn sec" data-act="lcAll">Show more (${filtered.length - shown.length} left)</button>` : ""}
      ${x.gradedPanel()}
      <div class="row wrap mt10"><span class="muted">Add and remove in:</span>
        <select data-change="lcDetailBinder" aria-label="Binder">${bs.map((b) => `<option value="${b.id}" ${b.id === tb?.id ? "selected" : ""}>${esc(b.name)}</option>`).join("") || `<option>My collection (new)</option>`}</select></div>
      <div class="actions"><a class="btn sec" href="https://www.cardmarket.com/en/Lorcana/Products/Search?searchString=${encodeURIComponent(c.name)}" target="_blank" rel="noopener noreferrer">Cardmarket</a>
        ${p?.pic ? `<a class="btn sec" href="https://www.tcgplayer.com/product/${p.pic}" target="_blank" rel="noopener noreferrer">TCGplayer</a>` : ""}
        <button class="btn" data-act="closeModal">Close</button></div>`;
  }

  // ---------------------------------------------------------- binders

  /** The binder covers of the Binders tab; All my binders shows the same ones (act and attrs say what a tap does there). */
  function binderList(act = "lcOpenBinder", attrs = "", del = "") {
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
    return `<div class="row bhead"><h2 class="grow">Binders</h2><button class="btn sec" data-act="openCollection">Collection</button></div>${C.user.binders.length ? listTip("binder", S) : ""}<div id="binderlist">${binderList("lcOpenBinder", "", "lcBinderDelete")}</div>
    <button class="fab" data-act="lcNewBinderMenu">+ New binder</button>`;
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
        <button class="icon" data-act="lcBinderMenu" aria-label="Binder options">${ICON.more}</button></div>
      ${valueChart(GAME, b.id)}
      <div class="row wrap my8 bctl"><select data-change="lcBinderSort" aria-label="Sort" class="wauto">${Object.entries(SORT_MODES).map(([k, n]) => `<option value="${k}" ${b.sort === k ? "selected" : ""}>${n}</option>`).join("")}</select><input type="search" class="grow" placeholder="Search this binder: name, number or type" value="${esc(S.view.q || "")}" data-input="lcBinderQ" autocomplete="off">
        ${priceSwitch()}</div>
      ${colourFilter(cols, "lcBinderCol")}`;
    const q = (S.view.q || "").trim().toLowerCase();
    if (q || cols.length) {
      const hits = [...b.slots].sort((p, r) => p.pos - r.pos).filter((s) => { const c = C.db.cardOf(s.id); return c && colourHit(c, cols) && (!q || c.lname.includes(q) || c.lnum.includes(q) || c.ltype.includes(q)); });
      const pageOf = (s) => Math.floor(cells.indexOf(s) / 9) + 1;
      return html + `<p class="muted">${plural(hits.reduce((a, s) => a + s.qty, 0), "card")} found</p><div class="grid">${hits.map((s) => {
        const c = C.db.cardOf(s.id);
        return `<div class="tile" data-act="lcOpenSlot" data-id="${esc(s.id)}"><div class="rel">${slotImg(s.id)}${s.qty > 1 ? `<span class="mqty">x${s.qty}</span>` : ""}${gradeTag(s)}${badge(s.id)}</div><div class="nm">${esc(c.name)}${dots(c)} · page ${pageOf(s)}</div></div>`;
      }).join("") || `<p class="muted">No cards in this binder match.</p>`}</div>`;
    }
    if (!b.slots.length) return html + `<p class="muted">This binder is empty. Open a card in Cards and tap + next to the printing you have.</p>`;
    html += `<div class="pager" id="pager">`;
    for (let p = 0; p < pages; p++) {
      const pc = cells.slice(p * 9, p * 9 + 9);
      const first = pc.find(Boolean);
      html += `<div class="page">${b.sort === "INK" && first ? `<div class="group-label">${esc(group(C.db.cardOf(first.id)))}</div>` : ""}<div class="pocket-grid">`;
      for (let i = 0; i < 9; i++) {
        const s = pc[i];
        html += `<div class="pocket" data-cell="${p * 9 + i}">${s ? `<div data-act="lcOpenSlot" data-id="${esc(s.id)}">${slotImg(s.id)}${s.qty > 1 ? `<span class="mqty">x${s.qty}</span>` : ""}${gradeTag(s)}${badge(s.id)}</div>` : ""}</div>`;
      }
      html += `</div></div>`;
    }
    html += `</div><div class="pdots">${Array.from({ length: pages }, (_, i) => `<i class="${i === page ? "on" : ""}"></i>`).join("")}</div>`;
    queueMicrotask(() => x.showPage(page));
    return html;
  }


  // ---------------------------------------------------------- backup page

  function viewBackup() {
    const v = S.view;
    return `<div class="row mt6"><button class="icon" data-act="back" aria-label="Back">${BACK}</button><h2 class="m0">Lorcana backup &amp; restore</h2></div>
      <div class="panel"><h3 class="mt0">Export backup</h3>
        <p class="muted">Saves your Lorcana binders to one file (each game has its own backup). Add a password to encrypt it (AES-256). Without the password the file can't be opened, so keep it safe.</p>
        <input type="password" id="pw1" placeholder="Password (optional)" autocomplete="new-password" data-input="pw">
        <input type="password" id="pw2" placeholder="Password again" autocomplete="new-password" data-input="pw" class="mt6">
        <p class="muted" id="pwmsg"></p>
        <button class="btn" data-act="lcExport" id="expbtn">Export backup</button></div>
      <div class="panel"><h3 class="mt0">Import backup</h3>
        <p class="muted">Replaces your Lorcana binders with the backup. Your current data is kept as an earlier version first.</p>
        <label class="btn sec u-if">Choose backup file<input type="file" accept=".json,application/json,text/plain" hidden data-change="lcBackupFile"></label>
        ${v.opened ? `<p>Encrypted backup from ${esc(store.fmtTime(v.opened.created))}. Enter its password.</p>
          <input type="password" id="bkpw" placeholder="Backup password" autocomplete="current-password">
          <div class="row mt8"><button class="btn" data-act="lcOpenEncrypted">Open</button><button class="txt" data-act="cancelOpen">Cancel</button></div>` : ""}</div>
      <div class="panel"><h3 class="mt0">Earlier versions</h3>
        <p class="muted">Kept automatically once a day and before deleting or importing. The last 10 are kept.</p>
        <div id="snaps"><p class="muted">Loading…</p></div></div>
      <p class="small">Your data stays in this browser on this device. Add The Collector to your Home Screen so the browser keeps it, and export a backup now and then.</p>`;
  }
  async function fillSnapshots() {
    const el = $("#snaps"); if (!el) return;
    const list = await store.listSnapshots(GAME);
    C.snaps = list;
    el.innerHTML = list.length ? list.map((s, i) => `<div class="drow"><span class="grow">${esc(store.fmtTime(s.time))}<br><span class="set">${esc(s.reason)}</span></span><button class="txt" data-act="lcRestoreSnap" data-i="${i}">Restore</button></div>`).join("") : `<p class="muted">None yet.</p>`;
  }
  function previewBackup(text) {
    try { const u = decodeLorcana(text); S.modal = { kind: "lcBackupPreview", user: u, s: checkLorcana(u, C.db) }; renderModal(); }
    catch (e) { toast(e.message); }
  }

  // ---------------------------------------------------------- main

  function main() {
    if (C.err) return `<div class="loading"><p>${esc(C.err)}</p><button class="btn" data-act="retryLoad">Try again</button></div>`;
    if (!C.db || !C.user) { load(); return `<p class="loading">Loading Lorcana cards…</p>`; }
    if (S.view) return ({ binder: viewBinder, backup: viewBackup }[S.view.type] || tabCards)();
    return ({ cards: tabCards, binders: tabBinders }[S.tab] || tabCards)();
  }

  const modals = {
    lcDetail: modalDetail,
    lcImport: (m) => x.importModal(m, "Lorcana", "lcImportFile", "lcImportPaste", "lcImportTarget", "lcImportGo", C.user.binders,
      "CSV with a header (quantity and a name or card number column, and optionally set and version), Dreamborn's collection export, JSON (a list of name or number, quantity), The Collector's own .txt, .csv and .json downloads, or a text list like \"3 Dinglehopper\", \"1 Elsa - Spirit of Winter (Enchanted) [1]\" or \"2 14-61\"."),
    lcBackupPreview: (m) => `<h2>Replace your Lorcana data?</h2><p>The backup has ${m.s.binders} binders with ${plural(m.s.cards, "card")}.</p>
      <p class="muted">Now you have ${C.user.binders.length} binders. They'll be kept as an earlier version you can restore.</p>
      ${m.s.unknown ? `<p class="warn">${plural(m.s.unknown, "card")} aren't in the card data yet; they'll show once the data has them.</p>` : ""}
      <div class="actions"><button class="btn sec" data-act="closeModal">Cancel</button><button class="btn" data-act="lcBackupReplace">Replace</button></div>`,
  };

  /** Regular, Foil, Enchanted Foil … as downloads write it, and as the import reads it back. */
  const finish = (p) => [p.version, p.foil ? "Foil" : ""].filter(Boolean).join(" ") || "Regular";
  /** One printing as a download row (printed number, version, Cardmarket EUR); tcgName is TCGplayer's own name for its list. */
  function lcRow(id, qty, section) {
    const p = C.db.printing(id); if (!p?.card) return null;
    const [e] = C.db.price(id);
    return { qty, name: p.card.name, tcgName: p.version && p.version !== "Promo" ? `${p.card.name} (${p.version})` : "", set: setName(p), number: num(p), finish: finish(p), price: e, section };
  }
  /** Lorcana cards as a CSV (Quantity, Name, Set, Card number, Version, Rarity, prices). */
  function lcCsv(binders) {
    const n = new Map();
    for (const b of binders) for (const sl of b.slots) if (C.db.cardOf(sl.id)) n.set(sl.id, (n.get(sl.id) || 0) + sl.qty);
    const two = (v) => (v != null ? Number(v.toFixed(2)) : "");
    const rows = [...n].map(([id, q]) => { const p = C.db.printing(id), [e, u] = C.db.price(id); return [q, p.card.name, setName(p), num(p), finish(p), RARITY_NAMES[p.rarity] || p.rarity, two(e), two(u), id]; })
      .sort((a, b) => String(a[2]).localeCompare(String(b[2])) || String(a[3]).localeCompare(String(b[3])));
    return toCsv(["Quantity", "Name", "Set", "Card number", "Version", "Rarity", "Price EUR", "Price USD", "Card key"], rows);
  }
  const binder = () => C.user.binders.find((b) => b.id === S.view?.id);
  const editBinder = (id, fn) => commit({ ...C.user, binders: C.user.binders.map((b) => (b.id === id ? (() => { const n = fn(b); return { ...n, slots: sortSlots(n.slots, n.sort, C.db) }; })() : b)) });

  const actions = {
    lcCol: (el) => { toggle(C.cards.cols, el.dataset.k); C.cards.limit = 60; render(); },
    lcBinderCol: (el) => { toggle(S.view.cols || (S.view.cols = []), el.dataset.k); render(); },
    lcOwned: () => { C.cards.owned = !C.cards.owned; C.cards.limit = 60; render(); },
    lcMore: () => { C.cards.limit += 120; render(); },
    lcOpen: (el) => { S.modal = { kind: "lcDetail", c: Number(el.dataset.c), binderId: S.view?.type === "binder" ? S.view.id : target()?.id }; renderModal(); },
    lcOpenSlot: (el) => {
      const c = C.db.cardOf(el.dataset.id); if (!c) return;
      S.modal = { kind: "lcDetail", c: c.i, key: el.dataset.id, binderId: S.view?.type === "binder" ? S.view.id : target()?.id }; renderModal();
    },
    lcPrint: (el) => { S.modal.key = el.dataset.k; renderModal(); },
    lcAll: () => { S.modal.lim = (S.modal.lim || 12) + 60; renderModal(); },
    lcPrintOwned: () => { S.modal.pown = !S.modal.pown; renderModal(); },
    lcOwn: async (el) => {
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
    lcNewBinderMenu: (el) => openMenu(S.menu?.anchor || el, [["New binder", "lcNewBinder"], ["Import collection (CSV, JSON, TXT)", "lcImport"], ["Export whole collection ›", "lcCollectionDlMenu"]]),
    lcCollectionDlMenu: () => openMenu(S.menu.anchor, [["‹ Back", "lcNewBinderMenu"], ...downloadItems("lcDl", 'data-w="all"', [["Spreadsheet with card numbers (.csv)", "lcCollectionCsv"]])]),
    lcBinderDlMenu: () => openMenu(S.menu.anchor, [["‹ Back", "lcBinderMenu"], ...downloadItems("lcDl", 'data-w="binder"', [["Spreadsheet with card numbers (.csv)", "lcBinderCsv"]])]),
    lcDl: (el) => {
      closeMenu();
      const f = el.dataset.f, w = el.dataset.w, date = new Date().toLocaleDateString("en-CA");
      const bs = w === "all" ? C.user.binders : [binder()];
      download(...listFile(f, w === "all" ? `lorcana-collection-${date}` : bs[0].name, { game: "Disney Lorcana TCG", type: w === "all" ? "collection" : "binder", name: w === "all" ? "Whole collection" : bs[0].name }, binderRows(bs, lcRow, w === "all")));
    },
    lcCollectionCsv: () => { closeMenu(); download(fileName(`lorcana-collection-${new Date().toLocaleDateString("en-CA")}`, "csv"), lcCsv(C.user.binders), "text/csv"); },
    lcBinderCsv: () => { closeMenu(); const b = binder(); download(fileName(b.name, "csv"), lcCsv([b]), "text/csv"); },
    lcImport: () => { closeMenu(); S.modal = { kind: "lcImport" }; renderModal(); },
    lcImportPaste: () => { const t = $("#importText").value; S.modal.paste = t; readImport(t); },
    lcImportTarget: (el) => { S.modal.target = el.dataset.id; },
    lcImportGo: async () => {
      const m = S.modal, r = m.result, tgt = m.target ?? "new";
      let user = C.user, bid;
      if (tgt === "new" || !user.binders.some((b) => String(b.id) === String(tgt))) {
        const b = { id: newId(), name: x.importName(m, user.binders).used, trade: false, sort: "INK", slots: [] };
        user = { ...user, binders: [...user.binders, b] }; bid = b.id;
      } else bid = Number(tgt);
      for (const [id, n] of Object.entries(r.add)) user = addToBinder(user, bid, id, n, C.db);
      closeModal();
      await commit(user, "import collection");
      toast(`Imported ${plural(Object.values(r.add).reduce((a, n) => a + n, 0), "card")} into ${user.binders.find((b) => b.id === bid)?.name || "your binder"}`);
    },
    lcNewBinder: () => { closeMenu(); S.modal = { kind: "prompt", title: "New binder", value: "", trade: false, yes: "Create", then: "lcCreateBinder" }; renderModal(); $("#promptIn")?.focus(); },
    lcOpenBinder: (el) => { S.view = { type: "binder", id: Number(el.dataset.id), page: 0 }; S.prefs.lctarget = Number(el.dataset.id); render(); },
    lcBinderMenu: (el) => { const b = binder(); openMenu(S.menu?.anchor || el, [[b.trade ? "Unmark trade binder" : "Mark as trade binder", "lcBinderTrade"], ["Copy card list", "lcBinderCopy"], ["Download ›", "lcBinderDlMenu"], ["Save for offline", "lcBinderOffline"], ["Cover colour", "lcBinderCover"], ["Rename", "lcBinderRename"], ["Delete binder", "lcBinderDelete"]]); },
    lcBinderTrade: () => { closeMenu(); editBinder(S.view.id, (b) => ({ ...b, trade: !b.trade })); },
    lcBinderCopy: async () => {
      closeMenu();
      const lines = [...binder().slots].sort((p, q) => p.pos - q.pos).map((s) => {
        const p = C.db.printing(s.id), e = C.db.price(s.id)[0];
        return p ? `${s.qty} ${p.card.name} [${label(p)}]${e != null ? ` ~€${e.toFixed(2)}` : ""}` : null;
      }).filter(Boolean);
      await copy(lines.join("\n"), "Card list copied");
    },
    lcBinderOffline: () => { closeMenu(); const b = binder(); offline.open(lcSpec(`lorcana:binder:${b.id}`, b.name, b.slots.map((s) => s.id))); },
    lcBinderCover: () => { closeMenu(); const b = binder(); S.modal = { kind: "info", title: "Cover colour", html: coverPicker("lcSetCover", coverOf(b)) }; renderModal(); },
    lcSetCover: (el) => { const c = el.dataset.c; editBinder(S.view.id, (y) => { const n = { ...y }; if (c) n.colour = c; else delete n.colour; return n; }); S.modal = null; renderModal(); },
    lcBinderRename: () => { closeMenu(); S.modal = { kind: "prompt", title: "Rename binder", value: binder().name, then: "lcRenameBinder" }; renderModal(); },
    lcBinderDelete: (el) => { closeMenu(); const id = Number(el?.dataset?.id) || S.view?.id, b = C.user.binders.find((y) => y.id === id); if (!b) return; S.modal = { id, kind: "confirm", title: `Delete ${b.name}?`, text: `The ${plural(b.slots.reduce((a, s) => a + s.qty, 0), "card")} in it will no longer count as owned. You can undo it from Backup & restore, Earlier versions.`, yes: "Delete", danger: true, then: "lcDeleteBinder" }; renderModal(); },


    lcMenu: (el) => openMenu(el, [["Account & sync", "openSync"], ["Backup & restore", "lcOpenBackup"], x.liteItem(), ["About and data", "lcAbout"]]),
    lcOpenBackup: () => { closeMenu(); S.view = { type: "backup" }; render(); fillSnapshots(); },
    lcAbout: () => {
      closeMenu();
      const np = Object.keys(C.db.prices).length, nu = Object.keys(C.db.usd).length;
      S.modal = { kind: "info", title: "About The Collector (Lorcana)", html: `<p>${esc(FAN_NOTICE)}</p>
        <p class="muted">${plural(C.db.cards.length.toLocaleString(), "card")}, ${C.db.keyCard.size.toLocaleString()} printings in ${C.db.sets.length} sets (English cards), from LorcanaJSON (lorcanajson.org), updated with each site update. Pictures load from TCGplayer's picture server. A normal and a foil copy count as separate printings.</p>
        <p class="muted">${nu ? `TCGplayer $: market price per printing (${nu.toLocaleString()} printings).` : "TCGplayer prices: not available yet."} ${np ? `Cardmarket €: trend price per printing (${np.toLocaleString()} printings)${C.db.priceDate ? ", from " + esc(C.db.priceDate.slice(0, 10)) : ""}. Printings without one show the TCGplayer price.` : "Cardmarket prices: not available yet."}</p>
        <p class="muted">Your Lorcana binders are stored only in this browser on this device, separately from your other games. With Account &amp; sync on, they sync to your other devices like your other games.</p>` };
      renderModal();
    },
    lcExport: async () => {
      const p1 = $("#pw1").value, p2 = $("#pw2").value;
      if (p1 && (p1.length < 8 || p1 !== p2)) return;
      $("#expbtn").disabled = true; $("#expbtn").textContent = "Working…";
      try {
        const text = await store.writeBackupText(encodeLorcana(C.user), p1 || null, BACKUP);
        $("#pw1").value = ""; $("#pw2").value = "";
        download(`the-collector-lorcana-backup-${new Date().toLocaleDateString("en-CA")}.json`, text);
      } catch (e) { toast("Couldn't export: " + e.message); }
      $("#expbtn").disabled = false; $("#expbtn").textContent = "Export backup";
    },
    lcOpenEncrypted: async () => {
      const pw = $("#bkpw").value; if (!pw) return;
      try { previewBackup(await store.readBackupText(S.view.opened, pw)); S.view.opened = null; } catch (e) { toast(e.message); }
    },
    lcBackupReplace: async () => { const u = resortAll(S.modal.user); closeModal(); S.view = null; await commit(u, "before import backup"); toast("Backup imported"); },
    lcRestoreSnap: (el) => { const s = C.snaps[Number(el.dataset.i)]; S.modal = { kind: "confirm", title: "Restore this version?", text: `Your Lorcana binders go back to ${store.fmtTime(s.time)}. Your current data is kept as an earlier version first.`, yes: "Restore", then: "lcRestoreGo", snap: s }; renderModal(); },
  };

  const prompts = {
    lcCreateBinder: (name) => { const b = { id: newId(), name, trade: $("#promptTrade")?.checked || false, sort: "INK", slots: [] }; commit({ ...C.user, binders: [...C.user.binders, b] }); },
    lcRenameBinder: (name) => editBinder(S.view.id, (b) => ({ ...b, name })),
  };
  const confirms = {
    lcDeleteBinder: async (m) => { const id = m.id; if (S.view?.id === id) S.view = null; await commit({ ...C.user, binders: C.user.binders.filter((b) => b.id !== id) }, "delete binder"); },
    lcRestoreGo: async (m) => { try { await commit(resortAll(decodeLorcana(m.snap.data)), "before restore"); toast("Restored"); fillSnapshots(); } catch { toast("That version couldn't be read"); } },
  };
  const inputs = {
    lcPrintQ: (v) => { S.modal.pq = v; renderModal(); },
    lcCardsQ: (v) => { C.cards.q = v; C.cards.limit = 60; x.rerenderKeepFocus(); },
    lcBinderQ: (v) => { S.view.q = v; x.rerenderKeepFocus(); },
  };
  function readImport(text, file) {
    x.nameImport(S.modal, text, file);
    try { S.modal.result = importLorcanaCollection(text, C.db, parseCsv); S.modal.error = null; }
    catch (e) { S.modal.result = null; S.modal.error = e.message; }
    renderModal();
  }
  const changes = {
    lcImportFile: async (_v, el) => {
      const f = el.files[0]; el.value = "";
      if (!f) return;
      if (f.size > 5e6) { S.modal.error = "That file is too big for a collection export"; renderModal(); return; }
      S.modal.paste = null; readImport(await f.text(), f.name);
    },
    lcType: (v) => { C.cards.type = v; C.cards.limit = 60; render(); },
    lcIn: (v) => { C.cards.in = v; C.cards.limit = 60; render(); },
    lcRarity: (v) => { C.cards.rarity = v; C.cards.limit = 60; render(); },
    lcSet: (v) => { C.cards.set = v; C.cards.limit = 60; render(); },
    lcDetailBinder: (v) => { S.modal.binderId = Number(v); S.prefs.lctarget = Number(v); renderModal(); },
    lcBinderSort: (v) => editBinder(S.view.id, (b) => ({ ...b, sort: v })),
    lcBackupFile: async (_v, el) => {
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

  /** What the Collection page needs from this game: every printing, pictures, prices and the action that opens a card. */
  let printsMemo = null;
  const collection = () => C.db && C.user && {
    db: C.db, user: C.user, open: "lcOpenSlot", img: slotImg, need: () => true, keyOf: (id) => id,
    sets: C.db.sets, setOf: (id) => C.db.printing(id)?.set || "", name: (id) => C.db.cardOf(id)?.name || id, price: (id) => C.db.price(id),
    prints: () => (printsMemo?.db === C.db ? printsMemo.list : (printsMemo = { db: C.db, list: C.db.cards.flatMap((c) => c.prints.map((p) => ({ id: p.key, set: p.set, card: c.i, main: p.key === c.def }))) }).list),
  };
  /** Clears the Cards-tab search and filters, when another game is picked. */
  /** The card page's graded panel: the binder chosen there and which of its slots are this card (see gradedPanel in app.js). */
  function grading() {
    const m = S.modal; if (m?.kind !== "lcDetail" || !C.db) return null;
    const c = C.db.cards[m.c]; if (!c) return null;
    const b = C.user.binders.find((y) => y.id === m.binderId) || target(); if (!b) return null;
    return { binder: b, belongs: (id) => C.db.cardOf(id) === c, label: (id) => { const p = C.db.printing(id); return p ? label(p) : id; }, edit: editBinder };
  }
  const resetFilters = () => { C.cards = newCards(); };
  return { resetFilters, grading, binderList, collection, reload, refreshDb, retry, dragCtx, listDragCtx, main, modals, actions, prompts, confirms, inputs, changes, load, tabs: ["cards", "binders"], menu: actions.lcMenu, key: () => (S.view ? `${S.view.type}:${S.view.id ?? ""}` : S.tab) };
}
