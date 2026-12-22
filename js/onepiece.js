// The Collector: the One Piece Card Game side (cards, binders, backups; decks come in a later round).
// app.js passes in its shared helpers; everything One Piece-specific lives here and in onepiece-logic.js.
import { ICON } from "./icons.js";
import { coverClass, coverOf, coverPicker } from "./covers.js";
import {
  OnePieceDb, COLOURS, COLOUR_ORDER, RARITY_NAMES, SORT_MODES, group, coloursExactly, sortSlots, layoutSlots, ownedMap, ownedByCard, addToBinder,
  cardMatches, encodeOnePiece, decodeOnePiece, checkOnePiece, importOnePieceCollection,
} from "./onepiece-logic.js";
import { moveSlot, parseCsv, toCsv, fileName, binderRows, listFile, downloadItems } from "./logic.js";

const KEY = "onepiece-user", GAME = "onepiece", BACKUP = "collector-onepiece-backup";
export const FAN_NOTICE = "Unofficial fan-made tracker, not affiliated with or endorsed by Bandai. ONE PIECE and the ONE PIECE Card Game, their card names and images are property of Eiichiro Oda/Shueisha, Toei Animation and Bandai. Card data and pictures: TCGplayer (via tcgcsv.com). Prices: Cardmarket and TCGplayer.";
const BACK = `<svg class="ic" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 12H5"/><path d="M11.5 18.5L5 12l6.5-6.5"/></svg>`;

export function install(x) {
  const { S, priceSwitch, priceBadge, recordValue, valueChart, offline, $, esc, money, plural, newId, toast, render, renderModal, closeModal, openMenu, closeMenu, copy, download, store, fetchJson } = x;
  const O = (S.o = { db: null, user: null, err: null, loading: false, cards: { q: "", cols: [], type: "", rarity: "", set: "", owned: false, limit: 60 } });

  /** One row of colour circles; several can be picked, and a card has to have exactly those colours. */
  const colourFilter = (on, act, cls = "my6") => `<div class="manas ${cls}" role="group" aria-label="Colours">${COLOUR_ORDER.map((k) => `<button class="mcol o${k} ${on.includes(k) ? "on" : ""}" data-act="${act}" data-k="${k}" title="${COLOURS[k]}" aria-label="${COLOURS[k]}" aria-pressed="${on.includes(k)}"></button>`).join("")}</div>`;
  const toggle = (a, k) => { const i = a.indexOf(k); i < 0 ? a.push(k) : a.splice(i, 1); };

  // ---------------------------------------------------------- data

  async function load() {
    if (O.db || O.loading) return;
    O.loading = true;
    try {
      const [cards, prices] = await Promise.all([fetchJson("onepiece/cards.json"), fetchJson("onepiece/prices.json").catch(() => null)]);
      O.db = new OnePieceDb(cards, prices);
    } catch (e) { O.err = "Couldn't load the One Piece card data. Check your connection and reload. (" + e.message + ")"; O.loading = false; render(); return; }
    O.user = await loadUser().catch((e) => { O.notice = "This browser blocked storage, so nothing can be saved. (" + e.message + ")"; return fresh(); });
    O.user = resortAll(O.user);
    O.loading = false;
    if (O.notice) S.modal = { kind: "info", title: "The Collector", html: `<p>${esc(O.notice)}</p>` };
    if (S.game === GAME) render();
  }
  const fresh = () => ({ binders: [{ id: newId(), name: "My collection", trade: false, sort: "COLOUR", slots: [] }], decks: [] });
  async function loadUser() {
    const text = await store.loadText(KEY);
    if (text == null) { const u = fresh(); await store.saveText(KEY, encodeOnePiece(u)); return u; }
    try {
      const u = decodeOnePiece(text);
      const snaps = await store.listSnapshots(GAME).catch(() => []);
      if (!snaps.length || snaps[0].time < Date.now() - 864e5) store.snapshotText(text, "daily", GAME);
      return u;
    } catch {
      await store.keepBroken(text);
      for (const snap of await store.listSnapshots(GAME)) {
        try { const u = decodeOnePiece(snap.data); await store.saveText(KEY, snap.data); O.notice = `Your One Piece data couldn't be read, so The Collector restored the version from ${store.fmtTime(snap.time)}. The damaged copy was kept.`; return u; } catch { /* next */ }
      }
      O.notice = "Your One Piece data couldn't be read and no earlier version was found. The damaged copy was kept; you can import a backup.";
      return fresh();
    }
  }
  async function commit(user, reason) {
    if (reason) await store.snapshotText(encodeOnePiece(O.user), reason, GAME);
    O.user = user;
    render();
    try { await store.saveText(KEY, encodeOnePiece(user)); x.syncChanged?.(GAME); } catch (e) { toast("Couldn't save: " + e.message); }
  }
  /** Data that arrived from another device (sync). */
  function reload(text) { if (O.db) { O.user = resortAll(decodeOnePiece(text)); render(); } else O.user = null; }
  const resortAll = (u) => ({ ...u, binders: u.binders.map((b) => ({ ...b, slots: sortSlots(b.slots, b.sort, O.db) })) });
  const target = () => O.user.binders.find((b) => b.id === S.prefs.otarget) || O.user.binders.find((b) => !b.trade) || O.user.binders[0] || null;
  function ensureBinder() {
    if (!O.user.binders.length) O.user = fresh();
    return target();
  }

  // ---------------------------------------------------------- pieces

  /** A card picture from TCGplayer's picture server; the card page asks for the large one. */
  function img(p, name, { cls = "", big = false } = {}) {
    const src = O.db.img(p, big);
    return `<div class="mimg ${cls}">${src ? `<img loading="lazy" decoding="async" src="${esc(src)}" alt="${esc(name)}">` : ""}<span class="alt">${esc(name)}</span>${p?.version ? `<span class="ftag">${esc(shortVer(p.version))}</span>` : ""}</div>`;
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
  /** Small coloured dots for the card's colours. */
  const dots = (c) => (c?.colours ? " " + [...c.colours].map((k) => `<span class="edot o${k}" title="${COLOURS[k]}"></span>`).join("") : "");
  const setName = (p) => O.db.set.get(p.set)?.name || p.set;
  const label = (p) => [setName(p), p.version || "Regular", p.rarity].filter(Boolean).join(" · ");
  const stats = (c) => [c.leader && c.life != null ? `life ${c.life}` : "", c.cost != null && !c.leader ? `cost ${c.cost}` : "", c.power != null ? `power ${c.power}` : "", c.counter ? `counter +${c.counter}` : "", c.attribute].filter(Boolean).join(" · ");
  /** What "Save for offline" keeps for these cards: the card data and their pictures. */
  function opSpec(key, name, ids) {
    const pics = new Set();
    // the picture size binders and grids show
    for (const id of ids) { const u = O.db.img(O.db.printing(id)); if (u) pics.add(u); }
    return { key, name, pics: [...pics], data: ["onepiece/cards.json", "onepiece/prices.json"] };
  }

  // ---------------------------------------------------------- cards tab

  function tabCards() {
    const f = O.cards, own = ownedByCard(O.user, O.db);
    let list = O.db.cards.filter((c) => cardMatches(c, f, own, O.db));
    // while filtering: leaders first (like Star Wars leaders and bases), then cheapest first; a search keeps its name ranking first
    const byCost = !!(f.cols.length || f.type || f.rarity || f.set || f.owned), costKey = (c) => [c.leader ? 0 : c.don ? 2 : 1, c.leader ? 0 : c.cost ?? 99];
    const q = f.q.trim().toLowerCase();
    if (q || byCost) {
      const rank = (c) => !q ? 0 : (c.lname === q || c.lnum === q ? 0 : c.lname.startsWith(q) || c.lnum.startsWith(q) ? 1 : c.lname.includes(q) ? 2 : 3);
      list = list.map((c, i) => [rank(c), ...(byCost ? costKey(c) : [0, 0]), i, c]).sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2] || a[3] - b[3]).map((y) => y[4]);
    }
    const shown = list.slice(0, f.limit);
    return `<div class="filters">
        <input type="search" placeholder="Search name, number, type or text" value="${esc(f.q)}" data-input="opCardsQ" autocomplete="off">
        ${colourFilter(f.cols, "opCol", "mt6")}
        <div class="row mt6">
          <select data-change="opType" aria-label="Type"><option value="">All types</option>${O.db.types.map((k) => `<option ${f.type === k ? "selected" : ""}>${esc(k)}</option>`).join("")}</select>
          <select data-change="opRarity" aria-label="Rarity"><option value="">All rarities</option>${O.db.rarities.map((k) => `<option value="${esc(k)}" ${f.rarity === k ? "selected" : ""}>${esc(RARITY_NAMES[k] ? `${RARITY_NAMES[k]} (${k})` : k)}</option>`).join("")}</select>
        </div>
        <div class="row mt6"><select data-change="opSet" aria-label="Set"><option value="">All sets</option>${O.db.sets.map((s) => `<option value="${esc(s.code)}" ${f.set === s.code ? "selected" : ""}>${esc(s.name)}</option>`).join("")}</select></div>
        <div class="row mt6"><button class="chip ${f.owned ? "on" : ""}" data-act="opOwned">Owned only</button><span class="muted grow">${plural(list.length, "card")}</span>${priceSwitch()}</div>
      </div>
      <div class="grid">${shown.map((c, i) => {
        const n = own.get(c.i);
        const first = byCost && i > 0 && !c.leader && shown[i - 1].leader; // the rest starts a fresh row after the leaders
        return `<div class="tile ${first ? "gstart" : ""}" data-act="opOpen" data-c="${c.i}"><div class="rel">${cardImg(c)}${badge(c.def)}</div><div class="nm">${esc(c.name)}${dots(c)}${n ? ` · <span class="ok">own ${n}</span>` : ""}</div></div>`;
      }).join("") || `<p class="muted">No cards match.</p>`}</div>
      ${list.length > f.limit ? `<button class="btn sec more" data-act="opMore">Show more (${list.length - f.limit} left)</button>` : ""}
      <p class="fan-notice">${esc(FAN_NOTICE)}</p>`;
  }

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
      <h2 class="m0">${esc(c.name)}${dots(c)}</h2>
      <div class="muted">${esc([c.number, c.rarity, c.type, c.subtypes.join(" / ")].filter(Boolean).join(" · "))}${stats(c) ? " · " + esc(stats(c)) : ""}</div>
      ${c.text ? `<p class="otext">${esc(c.text)}</p>` : ""}
      ${c.leader ? `<p class="small">A deck has one leader and 50 cards in its colours.</p>` : c.don ? "" : `<p class="small">Up to 4 copies of ${esc(c.number || "this card")} in a deck.</p>`}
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
      <div class="row wrap mt10"><span class="muted">Add and remove in:</span>
        <select data-change="opDetailBinder" aria-label="Binder">${bs.map((b) => `<option value="${b.id}" ${b.id === tb?.id ? "selected" : ""}>${esc(b.name)}</option>`).join("") || `<option>My collection (new)</option>`}</select></div>
      <div class="actions"><a class="btn sec" href="https://www.cardmarket.com/en/OnePiece/Products/Search?searchString=${encodeURIComponent(c.number || c.name)}" target="_blank" rel="noopener noreferrer">Cardmarket</a>
        <a class="btn sec" href="https://www.tcgplayer.com/product/${encodeURIComponent(sel)}" target="_blank" rel="noopener noreferrer">TCGplayer</a>
        <button class="btn" data-act="closeModal">Close</button></div>`;
  }

  // ---------------------------------------------------------- binders

  function tabBinders() {
    return `<div class="row bhead"><h2 class="grow">Binders</h2><button class="btn sec" data-act="openCollection">Collection</button></div>${O.user.binders.map((b) => {
      const v = value(b.slots);
      recordValue(GAME, b.id, valueIn(b.slots, 0), valueIn(b.slots, 1));
      const pages = Math.max(1, Math.ceil(layoutSlots(b.slots, b.sort, O.db).length / 9));
      const first = [...b.slots].sort((p, q) => p.pos - q.pos).slice(0, 3);
      return `<div class="list-item binder-item${coverClass(b)}" data-act="opOpenBinder" data-id="${b.id}">
        <div class="row w120 bfan">${first.map((s) => `<div class="grow">${slotImg(s.id)}</div>`).join("")}</div>
        <div class="grow"><div class="t">${esc(b.name)}${b.trade ? ` <span class="chip">Trade</span>` : ""}</div>
        <div class="muted">${plural(b.slots.reduce((a, s) => a + s.qty, 0), "card")} · ${plural(pages, "page")}</div><div class="ok stat">~${fmt(v)}</div></div></div>`;
    }).join("") || `<p class="muted">No binders yet.</p>`}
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
      <div class="row wrap my8 bctl"><select data-change="opBinderSort" aria-label="Sort" class="wauto">${Object.entries(SORT_MODES).map(([k, n]) => `<option value="${k}" ${b.sort === k ? "selected" : ""}>${n}</option>`).join("")}</select><input type="search" class="grow" placeholder="Search this binder: name, number or type" value="${esc(S.view.q || "")}" data-input="opBinderQ" autocomplete="off">
        ${priceSwitch()}</div>
      ${colourFilter(cols, "opBinderCol")}`;
    const q = (S.view.q || "").trim().toLowerCase();
    if (q || cols.length) {
      const hits = [...b.slots].sort((p, r) => p.pos - r.pos).filter((s) => { const c = O.db.cardOf(s.id); return c && coloursExactly(c, cols) && (!q || c.lname.includes(q) || c.lnum.includes(q) || c.ltype.includes(q)); });
      const pageOf = (s) => Math.floor(cells.indexOf(s) / 9) + 1;
      return html + `<p class="muted">${plural(hits.reduce((a, s) => a + s.qty, 0), "card")} found</p><div class="grid">${hits.map((s) => {
        const c = O.db.cardOf(s.id);
        return `<div class="tile" data-act="opOpenSlot" data-id="${esc(s.id)}"><div class="rel">${slotImg(s.id)}${s.qty > 1 ? `<span class="mqty">x${s.qty}</span>` : ""}${badge(s.id)}</div><div class="nm">${esc(c.name)}${dots(c)} · page ${pageOf(s)}</div></div>`;
      }).join("") || `<p class="muted">No cards in this binder match.</p>`}</div>`;
    }
    if (!b.slots.length) return html + `<p class="muted">This binder is empty. Open a card in Cards and tap + next to the printing you have.</p>`;
    html += `<div class="pager" id="pager">`;
    for (let p = 0; p < pages; p++) {
      const pc = cells.slice(p * 9, p * 9 + 9);
      const first = pc.find(Boolean);
      html += `<div class="page">${b.sort === "COLOUR" && first ? `<div class="group-label">${esc(group(O.db.cardOf(first.id)))}</div>` : ""}<div class="pocket-grid">`;
      for (let i = 0; i < 9; i++) {
        const s = pc[i];
        html += `<div class="pocket" data-cell="${p * 9 + i}">${s ? `<div data-act="opOpenSlot" data-id="${esc(s.id)}">${slotImg(s.id)}${s.qty > 1 ? `<span class="mqty">x${s.qty}</span>` : ""}${badge(s.id)}</div>` : ""}</div>`;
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
    return `<div class="row mt6"><button class="icon" data-act="back" aria-label="Back">${BACK}</button><h2 class="m0">One Piece backup &amp; restore</h2></div>
      <div class="panel"><h3 class="mt0">Export backup</h3>
        <p class="muted">Saves your One Piece binders to one file (each game has its own backup). Add a password to encrypt it (AES-256). Without the password the file can't be opened, so keep it safe.</p>
        <input type="password" id="pw1" placeholder="Password (optional)" autocomplete="new-password" data-input="pw">
        <input type="password" id="pw2" placeholder="Password again" autocomplete="new-password" data-input="pw" class="mt6">
        <p class="muted" id="pwmsg"></p>
        <button class="btn" data-act="opExport" id="expbtn">Export backup</button></div>
      <div class="panel"><h3 class="mt0">Import backup</h3>
        <p class="muted">Replaces your One Piece binders with the backup. Your current data is kept as an earlier version first.</p>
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
    if (O.err) return `<p class="loading">${esc(O.err)}</p>`;
    if (!O.db || !O.user) { load(); return `<p class="loading">Loading One Piece cards…</p>`; }
    if (S.view) return ({ binder: viewBinder, backup: viewBackup }[S.view.type] || tabCards)();
    return ({ cards: tabCards, binders: tabBinders }[S.tab] || tabCards)();
  }

  const modals = {
    opDetail: modalDetail,
    opImport: (m) => x.importModal(m, "One Piece", "opImportFile", "opImportPaste", "opImportTarget", "opImportGo", O.user.binders,
      "CSV with a header (quantity and a name or card number column, and optionally set and version), JSON (a list of name or number, quantity), The Collector's own .txt, .csv and .json downloads, or a text list like \"4 OP01-016\", \"4x OP01-016\" or \"1 Monkey.D.Luffy (003) (Parallel)\"."),
    opBackupPreview: (m) => `<h2>Replace your One Piece data?</h2><p>The backup has ${m.s.binders} binders with ${plural(m.s.cards, "card")}.</p>
      <p class="muted">Now you have ${O.user.binders.length} binders. They'll be kept as an earlier version you can restore.</p>
      ${m.s.unknown ? `<p class="warn">${plural(m.s.unknown, "card")} aren't in the card data yet; they'll show once the data has them.</p>` : ""}
      <div class="actions"><button class="btn sec" data-act="closeModal">Cancel</button><button class="btn" data-act="opBackupReplace">Replace</button></div>`,
  };

  /** One printing as a download row (card number, version, Cardmarket EUR); tcgName is TCGplayer's own name for its list. */
  function opRow(id, qty, section) {
    const p = O.db.printing(id); if (!p?.card) return null;
    const [e] = O.db.price(id);
    return { qty, name: p.card.name, tcgName: p.tname || (p.version ? `${p.card.name} (${p.version})` : ""), set: setName(p), number: p.card.number, finish: p.version || "Regular", price: e, section };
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
    opBinderCol: (el) => { toggle(S.view.cols || (S.view.cols = []), el.dataset.k); render(); },
    opOwned: () => { O.cards.owned = !O.cards.owned; O.cards.limit = 60; render(); },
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
    opNewBinderMenu: (el) => openMenu(S.menu?.anchor || el, [["New binder", "opNewBinder"], ["Import collection (CSV, JSON, TXT)", "opImport"], ["Export whole collection ›", "opCollectionDlMenu"]]),
    opCollectionDlMenu: () => openMenu(S.menu.anchor, [["‹ Back", "opNewBinderMenu"], ...downloadItems("opDl", 'data-w="all"', [["Spreadsheet with card numbers (.csv)", "opCollectionCsv"]])]),
    opBinderDlMenu: () => openMenu(S.menu.anchor, [["‹ Back", "opBinderMenu"], ...downloadItems("opDl", 'data-w="binder"', [["Spreadsheet with card numbers (.csv)", "opBinderCsv"]])]),
    opDl: (el) => {
      closeMenu();
      const f = el.dataset.f, w = el.dataset.w, date = new Date().toLocaleDateString("en-CA");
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
        const b = { id: newId(), name: "Imported collection", trade: false, sort: "COLOUR", slots: [] };
        user = { ...user, binders: [...user.binders, b] }; bid = b.id;
      } else bid = Number(tgt);
      for (const [id, n] of Object.entries(r.add)) user = addToBinder(user, bid, id, n, O.db);
      closeModal();
      await commit(user, "import collection");
      toast(`Imported ${plural(Object.values(r.add).reduce((a, n) => a + n, 0), "card")}`);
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
    opBinderDelete: () => { closeMenu(); const b = binder(); S.modal = { kind: "confirm", title: `Delete ${b.name}?`, text: `The ${plural(b.slots.reduce((a, s) => a + s.qty, 0), "card")} in it will no longer count as owned. You can undo it from Backup & restore, Earlier versions.`, yes: "Delete", danger: true, then: "opDeleteBinder" }; renderModal(); },

    opMenu: (el) => openMenu(el, [["Account & sync", "openSync"], ["Backup & restore", "opOpenBackup"], ["About and data", "opAbout"]]),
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
    opBackupReplace: async () => { const u = resortAll(S.modal.user); closeModal(); S.view = null; await commit(u, "before import backup"); toast("Backup imported"); },
    opRestoreSnap: (el) => { const s = O.snaps[Number(el.dataset.i)]; S.modal = { kind: "confirm", title: "Restore this version?", text: `Your One Piece binders go back to ${store.fmtTime(s.time)}. Your current data is kept as an earlier version first.`, yes: "Restore", then: "opRestoreGo", snap: s }; renderModal(); },
  };

  const prompts = {
    opCreateBinder: (name) => { const b = { id: newId(), name, trade: $("#promptTrade")?.checked || false, sort: "COLOUR", slots: [] }; commit({ ...O.user, binders: [...O.user.binders, b] }); },
    opRenameBinder: (name) => editBinder(S.view.id, (b) => ({ ...b, name })),
  };
  const confirms = {
    opDeleteBinder: async () => { const id = S.view.id; S.view = null; await commit({ ...O.user, binders: O.user.binders.filter((b) => b.id !== id) }, "delete binder"); },
    opRestoreGo: async (m) => { try { await commit(resortAll(decodeOnePiece(m.snap.data)), "before restore"); toast("Restored"); fillSnapshots(); } catch { toast("That version couldn't be read"); } },
  };
  const inputs = {
    opPrintQ: (v) => { S.modal.pq = v; renderModal(); },
    opCardsQ: (v) => { O.cards.q = v; O.cards.limit = 60; x.rerenderKeepFocus(); },
    opBinderQ: (v) => { S.view.q = v; x.rerenderKeepFocus(); },
  };
  function readImport(text) {
    try { S.modal.result = importOnePieceCollection(text, O.db, parseCsv); S.modal.error = null; }
    catch (e) { S.modal.result = null; S.modal.error = e.message; }
    renderModal();
  }
  const changes = {
    opImportFile: async (_v, el) => {
      const f = el.files[0]; el.value = "";
      if (!f) return;
      if (f.size > 5e6) { S.modal.error = "That file is too big for a collection export"; renderModal(); return; }
      S.modal.paste = null; readImport(await f.text());
    },
    opType: (v) => { O.cards.type = v; O.cards.limit = 60; render(); },
    opRarity: (v) => { O.cards.rarity = v; O.cards.limit = 60; render(); },
    opSet: (v) => { O.cards.set = v; O.cards.limit = 60; render(); },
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
  const deckDragCtx = () => ({ decks: O.user.decks, save: (decks) => commit({ ...O.user, decks }) });

  /** What the Collection page needs from this game: every printing, pictures, prices and the action that opens a card. */
  let printsMemo = null;
  const collection = () => O.db && O.user && {
    db: O.db, user: O.user, open: "opOpenSlot", img: slotImg, need: () => true, keyOf: (id) => id,
    sets: O.db.sets, setOf: (id) => O.db.printing(id)?.set || "", name: (id) => O.db.cardOf(id)?.name || id, price: (id) => O.db.price(id),
    prints: () => (printsMemo?.db === O.db ? printsMemo.list : (printsMemo = { db: O.db, list: O.db.cards.flatMap((c) => c.prints.map((p) => ({ id: p.key, set: p.set, card: c.i, main: p.key === c.def }))) }).list),
  };
  return { collection, reload, dragCtx, deckDragCtx, main, modals, actions, prompts, confirms, inputs, changes, load, tabs: ["cards", "binders"], menu: actions.opMenu, key: () => (S.view ? `${S.view.type}:${S.view.id ?? ""}` : S.tab) };
}
