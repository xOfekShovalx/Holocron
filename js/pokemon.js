// The Collector: the Pokémon TCG side (cards, binders, import and export, backups; decks come in a later stage).
// app.js passes in its shared helpers; everything Pokémon-specific lives here and in pokemon-logic.js.
import { searchInMenu, searchHint } from "./search.js";
import { gradeTag } from "./graded.js";
import { ICON } from "./icons.js";
import { coverClass, coverOf, coverPicker } from "./covers.js";
import {
  PokemonDb, TYPES, TYPE_ORDER, KINDS, subName, SORT_MODES, group, hasTypes, sortSlots, layoutSlots, ownedMap, ownedByCard, addToBinder,
  cardMatches, encodePokemon, decodePokemon, checkPokemon, energy, energies, importPokemonCollection, liveLine,
} from "./pokemon-logic.js";
import { moveSlot, parseCsv, fileName, binderRows, listFile, downloadItems } from "./logic.js";

const KEY = "pokemon-user", GAME = "pokemon", BACKUP = "collector-pokemon-backup";
export const FAN_NOTICE = "Unofficial fan-made tracker, not affiliated with or endorsed by Nintendo, Creatures, GAME FREAK or The Pokémon Company. Pokémon and its card names and images are their property. Card data and pictures: TCGdex (open database, MIT licence). Prices: Cardmarket and TCGplayer.";
const BACK = `<svg class="ic" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 12H5"/><path d="M11.5 18.5L5 12l6.5-6.5"/></svg>`;

export function install(x) {
  const { S, priceSwitch, priceBadge, recordValue, valueChart, offline, $, esc, money, plural, newId, toast, render, renderModal, closeModal, openMenu, closeMenu, copy, download, store, fetchJson } = x;
  // a fresh Cards-tab search and filters; switching games starts the next game from these
  const newCards = () => ({ q: "", types: [], kind: "", sub: "", rarity: "", set: "", mark: "", owned: false, limit: 60 });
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
      P.db = new PokemonDb(cards, prices);
    } catch (e) { P.err = "Couldn't load the Pokémon card data. Check your connection and try again. (" + e.message + ")"; P.loading = false; render(); return; }
    P.user = await loadUser().catch((e) => { P.notice = "This browser blocked storage, so nothing can be saved. (" + e.message + ")"; return fresh(); });
    P.user = resortAll(P.user);
    P.loading = false;
    if (P.notice) S.modal = { kind: "info", title: "The Collector", html: `<p>${esc(P.notice)}</p>` };
    if (S.game === GAME) render();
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
  const fresh = () => ({ binders: [{ id: newId(), name: "My collection", trade: false, sort: "TYPE", slots: [] }], decks: [] });
  async function loadUser() {
    const text = await store.loadText(KEY);
    if (text == null) { const u = fresh(); await store.saveText(KEY, encodePokemon(u)); return u; }
    try {
      const u = decodePokemon(text);
      const snaps = await store.listSnapshots(GAME).catch(() => []);
      if (!snaps.length || snaps[0].time < Date.now() - 864e5) store.snapshotText(text, "daily", GAME);
      return u;
    } catch {
      await store.keepBroken(text);
      for (const snap of await store.listSnapshots(GAME)) {
        try { const u = decodePokemon(snap.data); await store.saveText(KEY, snap.data); P.notice = `Your Pokémon data couldn't be read, so The Collector restored the version from ${store.fmtTime(snap.time)}. The damaged copy was kept.`; return u; } catch { /* next */ }
      }
      P.notice = "Your Pokémon data couldn't be read and no earlier version was found. The damaged copy was kept; you can import a backup.";
      return fresh();
    }
  }
  async function commit(user, reason) {
    if (reason) await store.snapshotText(encodePokemon(P.user), reason, GAME);
    P.user = user;
    render();
    try { await store.saveText(KEY, encodePokemon(user)); x.syncChanged?.(GAME); } catch (e) { toast("Couldn't save: " + e.message); }
  }
  /** Newer card data arrived in the background (the saved copy opened first): swap it in. */
  async function refreshDb(path = "") {
    if (!P.db) return !P.loading;
    if (path.includes("/pokemon/text")) { const t = await fetchJson("pokemon/text.json"); P.db.setText(t); return true; }
    const [cards, prices] = await Promise.all([fetchJson("pokemon/cards.json"), fetchJson("pokemon/prices.json").catch(() => null)]);
    const db = new PokemonDb(cards, prices);
    P.db = db;
    loadText(db);
    return true;
  }
  /** Try again after the cards didn't load: main() starts the download again. */
  function retry() { P.err = null; render(); }
  /** Data that arrived from another device (sync). */
  function reload(text) { if (P.db) { P.user = resortAll(decodePokemon(text)); render(); } else P.user = null; }
  const resortAll = (u) => ({ ...u, binders: u.binders.map((b) => ({ ...b, slots: sortSlots(b.slots, b.sort, P.db) })) });
  const target = () => P.user.binders.find((b) => b.id === S.prefs.pktarget) || P.user.binders.find((b) => !b.trade) || P.user.binders[0] || null;
  function ensureBinder() {
    if (!P.user.binders.length) P.user = fresh();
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

  function tabCards() {
    const f = P.cards, own = ownedByCard(P.user, P.db);
    let list = P.db.cards.filter((c) => cardMatches(c, f, own));
    const q = f.q.trim().toLowerCase();
    // a search ranks exact names first; filters alone keep the newest cards first
    if (q) {
      const rank = (c) => (c.lname === q ? 0 : c.lname.startsWith(q) ? 1 : c.lname.includes(q) ? 2 : 3);
      list = list.map((c, i) => [rank(c), i, c]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map((y) => y[2]);
    } else list = [...list].reverse();
    const shown = list.slice(0, f.limit);
    const series = [];
    for (const s of P.db.sets) { const last = series[series.length - 1]; if (!last || last.serie !== s.serie) series.push({ serie: s.serie, sets: [s] }); else last.sets.push(s); }
    const textWait = q && (f.in === "text" || !f.in) && !P.db.hasText && !P.textFailed;
    return `<div class="filters">
        <div class="row sq"><input type="search" class="grow" placeholder="${esc(searchHint(f.in, "Search name, attack, ability or set number"))}" value="${esc(f.q)}" data-input="pkCardsQ" autocomplete="off">${searchInMenu(f.in, "pkIn")}</div>
        ${typeFilter(f.types, "pkType", "mt6")}
        <div class="row mt6">
          <select data-change="pkKind" aria-label="Card kind"><option value="">Pokémon, Trainers and Energy</option>${Object.entries(KINDS).map(([k, n]) => `<option value="${k}" ${f.kind === k ? "selected" : ""}>${esc(n)}</option>`).join("")}</select>
          <select data-change="pkSub" aria-label="Stage or kind"><option value="">All stages and kinds</option>${P.db.subs.map((k) => `<option value="${esc(k)}" ${f.sub === k ? "selected" : ""}>${esc(subName(k))}</option>`).join("")}</select>
        </div>
        <div class="row mt6">
          <select data-change="pkRarity" aria-label="Rarity"><option value="">All rarities</option>${P.db.rarities.map((k) => `<option value="${esc(k)}" ${f.rarity === k ? "selected" : ""}>${esc(k)}</option>`).join("")}</select>
          <select data-change="pkMark" aria-label="Regulation mark"><option value="">All regulation marks</option>${P.db.marks.map((k) => `<option value="${esc(k)}" ${f.mark === k ? "selected" : ""}>Mark ${esc(k)}</option>`).join("")}</select>
        </div>
        <div class="row mt6"><select data-change="pkSet" aria-label="Set"><option value="">All sets</option>${series.map((g) => `<optgroup label="${esc(serieName(g.serie))}">${g.sets.map((s) => `<option value="${esc(s.code)}" ${f.set === s.code ? "selected" : ""}>${esc(s.name)}${s.date ? ` (${esc(s.date.slice(0, 4))})` : ""}</option>`).join("")}</optgroup>`).join("")}</select></div>
        <div class="row mt6"><button class="chip ${f.owned ? "on" : ""}" data-act="pkOwned">Owned only</button><span class="muted grow">${plural(list.length, "card")}</span>${priceSwitch()}</div>
        ${textWait ? `<p class="small muted m4">Attack and ability text is still downloading; names and set numbers already work.</p>` : ""}
      </div>
      <div class="grid">${shown.map((c) => {
        const n = own.get(c.i);
        return `<div class="tile" data-act="pkOpen" data-c="${c.i}"><div class="rel">${cardImg(c)}${badge(c.def)}</div><div class="nm">${esc(c.name)}${dots(c)}${n ? ` · <span class="ok">own ${n}</span>` : ""}</div></div>`;
      }).join("") || `<p class="muted">No cards match.</p>`}</div>
      ${list.length > f.limit ? `<button class="btn sec more" data-act="pkMore">Show more (${list.length - f.limit} left)</button>` : ""}
      <p class="fan-notice">${esc(FAN_NOTICE)}</p>`;
  }
  const SERIES = { base: "Original series", gym: "Gym", neo: "Neo", lc: "Legendary Collection", ecard: "e-Card", ex: "EX", pop: "POP", dp: "Diamond & Pearl", pl: "Platinum", hgss: "HeartGold & SoulSilver", col: "Call of Legends",
    bw: "Black & White", xy: "XY", sm: "Sun & Moon", swsh: "Sword & Shield", sv: "Scarlet & Violet", me: "Mega Evolution", tk: "Trainer kits", mc: "McDonald's", misc: "Other products" };
  const serieName = (k) => SERIES[k] || k.toUpperCase();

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
    const tcg = (P.db.price(sel)[1] != null || true) && `https://www.tcgplayer.com/search/pokemon/product?q=${encodeURIComponent(c.name)}`;
    return `<div class="mdetail">${img(p, c.name, { big: true })}</div>
      <h2 class="m0">${esc(c.name)}${dots(c)}</h2>
      <div class="muted">${esc(kindLine(c))}</div>
      <div class="small muted">${esc([setName(p), setNum(p), p.rarity, p.mark ? `mark ${p.mark}` : "", p.printing.ill ? `illus. ${p.printing.ill}` : ""].filter(Boolean).join(" · "))}</div>
      ${textBlock(c)}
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
      <div class="actions"><a class="btn sec" href="https://www.cardmarket.com/en/Pokemon/Products/Search?searchString=${encodeURIComponent(c.name)}" target="_blank" rel="noopener noreferrer">Cardmarket</a>
        <a class="btn sec" href="${esc(tcg)}" target="_blank" rel="noopener noreferrer">TCGplayer</a>
        <button class="btn" data-act="closeModal">Close</button></div>`;
  }

  // ---------------------------------------------------------- binders

  /** The binder covers of the Binders tab; All my binders shows the same ones (act and attrs say what a tap does there). */
  function binderList(act = "pkOpenBinder", attrs = "") {
    return P.user.binders.map((b) => {
      const v = value(b.slots);
      recordValue(GAME, b.id, valueIn(b.slots, 0), valueIn(b.slots, 1));
      const pages = Math.max(1, Math.ceil(layoutSlots(b.slots, b.sort, P.db).length / 9));
      const first = [...b.slots].sort((p, q) => p.pos - q.pos).slice(0, 3);
      return `<div class="list-item binder-item${coverClass(b)}" data-act="${act}" data-id="${b.id}"${attrs}>
        <div class="row w120 bfan">${first.map((s) => `<div class="grow">${slotImg(s.id)}</div>`).join("")}</div>
        <div class="grow"><div class="t">${esc(b.name)}${b.trade ? ` <span class="chip">Trade</span>` : ""}</div>
        <div class="muted">${plural(b.slots.reduce((a, s) => a + s.qty, 0), "card")} · ${plural(pages, "page")}</div><div class="ok stat">~${fmt(v)}</div></div></div>`;
    }).join("") || `<p class="muted">No binders yet.</p>`;
  }
  function tabBinders() {
    return `<div class="row bhead"><h2 class="grow">Binders</h2><button class="btn sec" data-act="openCollection">Collection</button></div>${binderList()}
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
      <div class="row wrap my8 bctl"><select data-change="pkBinderSort" aria-label="Sort" class="wauto">${Object.entries(SORT_MODES).map(([k, n]) => `<option value="${k}" ${b.sort === k ? "selected" : ""}>${n}</option>`).join("")}</select><input type="search" class="grow" placeholder="Search this binder: name, set number or type" value="${esc(S.view.q || "")}" data-input="pkBinderQ" autocomplete="off">
        ${priceSwitch()}</div>
      ${typeFilter(types, "pkBinderType")}`;
    const q = (S.view.q || "").trim().toLowerCase();
    if (q || types.length) {
      const hits = [...b.slots].sort((p, r) => p.pos - r.pos).filter((s) => { const c = P.db.cardOf(s.id); return c && hasTypes(c, types) && (!q || c.lname.includes(q) || c.lother.includes(q) || c.ltype.includes(q)); });
      const pageOf = (s) => Math.floor(cells.indexOf(s) / 9) + 1;
      return html + `<p class="muted">${plural(hits.reduce((a, s) => a + s.qty, 0), "card")} found</p><div class="grid">${hits.map((s) => {
        const c = P.db.cardOf(s.id);
        return `<div class="tile" data-act="pkOpenSlot" data-id="${esc(s.id)}"><div class="rel">${slotImg(s.id)}${s.qty > 1 ? `<span class="mqty">x${s.qty}</span>` : ""}${gradeTag(s)}${badge(s.id)}</div><div class="nm">${esc(c.name)}${dots(c)} · page ${pageOf(s)}</div></div>`;
      }).join("") || `<p class="muted">No cards in this binder match.</p>`}</div>`;
    }
    if (!b.slots.length) return html + `<p class="muted">This binder is empty. Open a card in Cards and tap + next to the version you have.</p>`;
    html += `<div class="pager" id="pager">`;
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

  // ---------------------------------------------------------- backup page

  function viewBackup() {
    const v = S.view;
    return `<div class="row mt6"><button class="icon" data-act="back" aria-label="Back">${BACK}</button><h2 class="m0">Pokémon backup &amp; restore</h2></div>
      <div class="panel"><h3 class="mt0">Export backup</h3>
        <p class="muted">Saves your Pokémon binders to one file (each game has its own backup). Add a password to encrypt it (AES-256). Without the password the file can't be opened, so keep it safe.</p>
        <input type="password" id="pw1" placeholder="Password (optional)" autocomplete="new-password" data-input="pw">
        <input type="password" id="pw2" placeholder="Password again" autocomplete="new-password" data-input="pw" class="mt6">
        <p class="muted" id="pwmsg"></p>
        <button class="btn" data-act="pkExport" id="expbtn">Export backup</button></div>
      <div class="panel"><h3 class="mt0">Import backup</h3>
        <p class="muted">Replaces your Pokémon binders with the backup. Your current data is kept as an earlier version first.</p>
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
    if (S.view) return ({ binder: viewBinder, backup: viewBackup }[S.view.type] || tabCards)();
    return ({ cards: tabCards, binders: tabBinders }[S.tab] || tabCards)();
  }

  const modals = {
    pkDetail: modalDetail,
    pkImport: (m) => x.importModal(m, "Pokémon", "pkImportFile", "pkImportPaste", "pkImportTarget", "pkImportGo", P.user.binders,
      "CSV with a header (quantity and a name or card number column, and optionally set, number and version), JSON (a list of name, set and number, quantity), The Collector's own .txt, .csv and .json downloads, or a text list like \"4 Pikachu ex SSP 57\" (as Pokémon TCG Live and Limitless copy them), \"2 sv01-063\" or \"1 Charizard BS 4 (1st Edition Holo)\"."),
    pkBackupPreview: (m) => `<h2>Replace your Pokémon data?</h2><p>The backup has ${m.s.binders} binders with ${plural(m.s.cards, "card")}.</p>
      <p class="muted">Now you have ${P.user.binders.length} binders. They'll be kept as an earlier version you can restore.</p>
      ${m.s.unknown ? `<p class="warn">${plural(m.s.unknown, "card")} aren't in the card data yet; they'll show once the data has them.</p>` : ""}
      <div class="actions"><button class="btn sec" data-act="closeModal">Cancel</button><button class="btn" data-act="pkBackupReplace">Replace</button></div>`,
  };

  /** One version as a download row: name, set, set code and number, version and Cardmarket euros. */
  function pkRow(id, qty, section) {
    const p = P.db.printing(id); if (!p?.card) return null;
    return { qty, name: p.card.name, set: setName(p), number: setNum(p), finish: p.version, price: P.db.price(id)[0], section };
  }
  /** Pokémon TCG Live / Limitless style list: "4 Pikachu ex SSP 57", one line per printing. */
  function liveList(slots) {
    const n = new Map();
    for (const s of slots) { const p = P.db.printing(s.id); if (!p) continue; n.set(p.printing.keys[0], (n.get(p.printing.keys[0]) || 0) + s.qty); }
    return [...n].map(([k, q]) => liveLine(P.db, k, q)).filter(Boolean).join("\n") + "\n";
  }
  function readImport(text) {
    try { S.modal.result = importPokemonCollection(text, P.db, parseCsv); S.modal.error = null; }
    catch (e) { S.modal.result = null; S.modal.error = e.message; }
    renderModal();
  }
  const binder = () => P.user.binders.find((b) => b.id === S.view?.id);
  const editBinder = (id, fn) => commit({ ...P.user, binders: P.user.binders.map((b) => (b.id === id ? (() => { const n = fn(b); return { ...n, slots: sortSlots(n.slots, n.sort, P.db) }; })() : b)) });

  const actions = {
    pkType: (el) => { toggle(P.cards.types, el.dataset.k); P.cards.limit = 60; render(); },
    pkBinderType: (el) => { toggle(S.view.types || (S.view.types = []), el.dataset.k); render(); },
    pkOwned: () => { P.cards.owned = !P.cards.owned; P.cards.limit = 60; render(); },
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
    pkNewBinderMenu: (el) => openMenu(S.menu?.anchor || el, [["New binder", "pkNewBinder"], ["Import collection (CSV, JSON, TXT)", "pkImport"], ["Export whole collection ›", "pkCollectionDlMenu"]]),
    pkCollectionDlMenu: () => openMenu(S.menu.anchor, [["‹ Back", "pkNewBinderMenu"], ...downloadItems("pkDl", 'data-w="all"', [["Pokémon TCG Live list, 4 Pikachu ex SSP 57 (.txt)", "pkDl", 'data-f="live" data-w="all"']])]),
    pkBinderDlMenu: () => openMenu(S.menu.anchor, [["‹ Back", "pkBinderMenu"], ...downloadItems("pkDl", 'data-w="binder"', [["Pokémon TCG Live list, 4 Pikachu ex SSP 57 (.txt)", "pkDl", 'data-f="live" data-w="binder"']])]),
    pkDl: (el) => {
      closeMenu();
      const f = el.dataset.f, w = el.dataset.w, date = new Date().toLocaleDateString("en-CA");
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
        const b = { id: newId(), name: "Imported collection", trade: false, sort: "TYPE", slots: [] };
        user = { ...user, binders: [...user.binders, b] }; bid = b.id;
      } else bid = Number(tgt);
      for (const [id, n] of Object.entries(r.add)) user = addToBinder(user, bid, id, n, P.db);
      closeModal();
      await commit(user, "import collection");
      toast(`Imported ${plural(Object.values(r.add).reduce((a, n) => a + n, 0), "card")}`);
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
    pkBinderDelete: () => { closeMenu(); const b = binder(); S.modal = { kind: "confirm", title: `Delete ${b.name}?`, text: `The ${plural(b.slots.reduce((a, s) => a + s.qty, 0), "card")} in it will no longer count as owned. You can undo it from Backup & restore, Earlier versions.`, yes: "Delete", danger: true, then: "pkDeleteBinder" }; renderModal(); },
    pkMenu: (el) => openMenu(el, [["Account & sync", "openSync"], ["Backup & restore", "pkOpenBackup"], x.liteItem(), ["About and data", "pkAbout"]]),
    pkOpenBackup: () => { closeMenu(); S.view = { type: "backup" }; render(); fillSnapshots(); },
    pkAbout: () => {
      closeMenu();
      const np = Object.keys(P.db.prices).length, nu = Object.keys(P.db.usd).length;
      S.modal = { kind: "info", title: "About The Collector (Pokémon)", html: `<p>${esc(FAN_NOTICE)}</p>
        <p class="muted">${plural(P.db.cards.length.toLocaleString(), "card")}, ${P.db.keyCard.size.toLocaleString()} versions in ${P.db.sets.length} sets (English cards), from TCGdex's open card database, updated with each site update. Pictures load from TCGdex's picture server. The energy symbols are drawn for The Collector.</p>
        <p class="muted">${nu ? `TCGplayer $: market price per version (${nu.toLocaleString()} versions).` : "TCGplayer prices: not available yet."} ${np ? `Cardmarket €: trend price per version (${np.toLocaleString()} versions)${P.db.priceDate ? ", from " + esc(P.db.priceDate.slice(0, 10)) : ""}. Reverse holos use Cardmarket's foil price.` : "Cardmarket prices: not available yet."}</p>
        <p class="muted">Your Pokémon binders are stored only in this browser on this device, separately from your other games. With Account &amp; sync on, they sync to your other devices like your other games.</p>` };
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
    pkBackupReplace: async () => { const u = resortAll(S.modal.user); closeModal(); S.view = null; await commit(u, "before import backup"); toast("Backup imported"); },
    pkRestoreSnap: (el) => { const s = P.snaps[Number(el.dataset.i)]; S.modal = { kind: "confirm", title: "Restore this version?", text: `Your Pokémon binders go back to ${store.fmtTime(s.time)}. Your current data is kept as an earlier version first.`, yes: "Restore", then: "pkRestoreGo", snap: s }; renderModal(); },
  };

  const prompts = {
    pkCreateBinder: (name) => { const b = { id: newId(), name, trade: $("#promptTrade")?.checked || false, sort: "TYPE", slots: [] }; commit({ ...P.user, binders: [...P.user.binders, b] }); },
    pkRenameBinder: (name) => editBinder(S.view.id, (b) => ({ ...b, name })),
  };
  const confirms = {
    pkDeleteBinder: async () => { const id = S.view.id; S.view = null; await commit({ ...P.user, binders: P.user.binders.filter((b) => b.id !== id) }, "delete binder"); },
    pkRestoreGo: async (m) => { try { await commit(resortAll(decodePokemon(m.snap.data)), "before restore"); toast("Restored"); fillSnapshots(); } catch { toast("That version couldn't be read"); } },
  };
  const inputs = {
    pkPrintQ: (v) => { S.modal.pq = v; renderModal(); },
    pkCardsQ: (v) => { P.cards.q = v; P.cards.limit = 60; x.rerenderKeepFocus(); },
    pkBinderQ: (v) => { S.view.q = v; x.rerenderKeepFocus(); },
  };
  const changes = {
    pkImportFile: async (_v, el) => {
      const f = el.files[0]; el.value = "";
      if (!f) return;
      if (f.size > 5e6) { S.modal.error = "That file is too big for a collection export"; renderModal(); return; }
      S.modal.paste = null; readImport(await f.text());
    },
    pkIn: (v) => { P.cards.in = v; P.cards.limit = 60; render(); },
    pkKind: (v) => { P.cards.kind = v; P.cards.limit = 60; render(); },
    pkSub: (v) => { P.cards.sub = v; P.cards.limit = 60; render(); },
    pkRarity: (v) => { P.cards.rarity = v; P.cards.limit = 60; render(); },
    pkMark: (v) => { P.cards.mark = v; P.cards.limit = 60; render(); },
    pkSet: (v) => { P.cards.set = v; P.cards.limit = 60; render(); },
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
  const deckDragCtx = () => ({ decks: P.user.decks, save: (decks) => commit({ ...P.user, decks }) });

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
  /** Clears the Cards-tab search and filters, when another game is picked. */
  const resetFilters = () => { P.cards = newCards(); };
  return { resetFilters, grading, binderList, collection, reload, refreshDb, retry, dragCtx, deckDragCtx, main, modals, actions, prompts, confirms, inputs, changes, load, tabs: ["cards", "binders"], menu: actions.pkMenu, key: () => (S.view ? `${S.view.type}:${S.view.id ?? ""}` : S.tab) };
}
