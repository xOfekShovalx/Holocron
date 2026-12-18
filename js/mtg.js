// Holocron web app: the Magic: The Gathering side (cards, binders, quick add, backups).
// app.js passes in its shared helpers; everything Magic-specific lives here and in mtg-logic.js.
import {
  MtgDb, IMG, FORMAT_NAMES, FINISH_NAMES, RARITY, SORT_MODES, GROUPS, groupLabel, colorGroup, slotId, parseSlot,
  sortSlots, layoutSlots, ownedMap, ownedByCard, addToBinder, cardMatches, isCommander, encodeMtg, decodeMtg, checkMtg, importMtgCollection,
} from "./mtg-logic.js";
import { parseCsv } from "./logic.js";

const KEY = "mtg-user", GAME = "mtg", BACKUP = "holocron-mtg-backup";
const TYPES = ["Creature", "Instant", "Sorcery", "Artifact", "Enchantment", "Planeswalker", "Land", "Battle", "Legendary"];
export const FAN_NOTICE = "Unofficial Fan Content permitted under the Fan Content Policy. Not approved/endorsed by Wizards. Portions of the materials used are property of Wizards of the Coast. ©Wizards of the Coast LLC. Card data and images: Scryfall.";

export function install(x) {
  const { S, importModal, $, esc, money, plural, newId, toast, render, renderModal, closeModal, openMenu, closeMenu, copy, download, store, fetchJson } = x;
  const M = (S.m = { db: null, user: null, err: null, loading: false, cards: { q: "", colors: new Set(), type: "", format: "", owned: false, limit: 60 } });

  // ---------------------------------------------------------- data

  async function load() {
    if (M.db || M.loading) return;
    M.loading = true;
    try {
      const [cards, sets] = await Promise.all([fetchJson("mtg/cards.json"), fetchJson("mtg/sets.json")]);
      M.db = new MtgDb(cards, sets);
    } catch (e) { M.err = "Couldn't load the Magic card data. Check your connection and reload. (" + e.message + ")"; M.loading = false; render(); return; }
    M.user = await loadUser().catch((e) => { M.notice = "This browser blocked storage, so nothing can be saved. (" + e.message + ")"; return fresh(); });
    M.loading = false;
    if (M.notice) S.modal = { kind: "info", title: "The Collector", html: `<p>${esc(M.notice)}</p>` };
    if (S.game === GAME) render();
  }
  const fresh = () => ({ binders: [{ id: newId(), name: "My collection", trade: false, sort: "COLOR", slots: [] }], decks: [] });
  async function loadUser() {
    const text = await store.loadText(KEY);
    if (text == null) { const u = fresh(); await store.saveText(KEY, encodeMtg(u)); return u; }
    try {
      const u = decodeMtg(text);
      const snaps = await store.listSnapshots(GAME).catch(() => []);
      if (!snaps.length || snaps[0].time < Date.now() - 864e5) store.snapshotText(text, "daily", GAME);
      return u;
    } catch {
      await store.keepBroken(text);
      for (const snap of await store.listSnapshots(GAME)) {
        try { const u = decodeMtg(snap.data); await store.saveText(KEY, snap.data); M.notice = `Your Magic data couldn't be read, so The Collector restored the version from ${store.fmtTime(snap.time)}. The damaged copy was kept.`; return u; } catch { /* next */ }
      }
      M.notice = "Your Magic data couldn't be read and no earlier version was found. The damaged copy was kept; you can import a backup.";
      return fresh();
    }
  }
  async function commit(user, reason) {
    if (reason) await store.snapshotText(encodeMtg(M.user), reason, GAME);
    M.user = user;
    render();
    try { await store.saveText(KEY, encodeMtg(user)); } catch (e) { toast("Couldn't save: " + e.message); }
  }
  const resortAll = (u) => ({ ...u, binders: u.binders.map((b) => ({ ...b, slots: sortSlots(b.slots, b.sort, M.db) })) });

  /** Loads set files for these slot ids in the background, then redraws. Returns true when all are ready. */
  let waiting = 0;
  const failed = new Set(); // sets that couldn't load stay as names, without retrying on every redraw
  function need(ids) {
    const miss = M.db.missingSets(ids).filter((s) => !failed.has(s));
    if (!miss.length) return true;
    waiting++;
    Promise.allSettled(miss.map((s) => M.db.load(s, fetchJson).catch((e) => { failed.add(s); throw e; }))).then(() => {
      if (--waiting === 0) {
        // prices just arrived: value sorting may change
        M.user = { ...M.user, binders: M.user.binders.map((b) => (b.sort === "VALUE" ? { ...b, slots: sortSlots(b.slots, b.sort, M.db) } : b)) };
        render();
      }
    });
    return false;
  }

  const target = () => M.user.binders.find((b) => b.id === S.prefs.mtarget) || M.user.binders.find((b) => !b.trade) || M.user.binders[0] || null;
  function ensureBinder() {
    if (!M.user.binders.length) M.user = fresh();
    return target();
  }

  // ---------------------------------------------------------- pieces

  /** A card picture. Foil and etched copies get a frame around the image and a label; the image itself is never changed. */
  function img(imageId, name, { finish = "n", back = false, cls = "" } = {}) {
    const f = finish !== "n" ? `mfoil ${finish === "e" ? "metched" : ""}` : "";
    return `<div class="mimg ${f} ${cls}">${imageId ? `<img loading="lazy" decoding="async" src="${esc(IMG(imageId, back))}" alt="${esc(name)}">` : ""}<span class="alt">${esc(name)}</span>${finish !== "n" ? `<span class="ftag">${FINISH_NAMES[finish]}</span>` : ""}</div>`;
  }
  const slotImg = (id) => {
    const { key, finish } = parseSlot(id);
    const p = M.db.printing(key), c = M.db.cardOf(key);
    return img(p?.img, c?.name || key, { finish });
  };
  const sym = (cost) => esc(cost || "");
  const value = (slots) => {
    let eur = 0, usd = 0;
    for (const s of slots) { const [e, u] = M.db.price(s.id); eur += (e || 0) * s.qty; usd += (u || 0) * s.qty; }
    return [eur, usd];
  };

  // ---------------------------------------------------------- cards tab

  function tabCards() {
    const f = M.cards, own = ownedByCard(M.user, M.db);
    let list = M.db.byName.filter((c) => cardMatches(c, f, own));
    const q = f.q.trim().toLowerCase();
    if (q) {
      // exact name first, then names starting with it, then names containing it, then type and rules text
      const rank = (c) => (c.lname === q || c.lname.split(" // ").includes(q) ? 0 : c.lname.startsWith(q) ? 1 : c.lname.includes(q) ? 2 : 3);
      list = list.map((c) => [rank(c), c]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
    }
    const cs = [["W", "White"], ["U", "Blue"], ["B", "Black"], ["R", "Red"], ["G", "Green"], ["C", "Colourless"], ["M", "Multicolour"]];
    return `<div class="filters">
        <input type="search" placeholder="Search name, type, rules text or set 123" value="${esc(f.q)}" data-input="mCardsQ" autocomplete="off">
        <div class="chips mt6">${cs.map(([k, n]) => `<button class="chip ${f.colors.has(k) ? "on" : ""}" data-act="mColor" data-k="${k}" title="${n}">${k === "C" ? "Colourless" : k === "M" ? "Multi" : n}</button>`).join("")}</div>
        <div class="row mt6">
          <select data-change="mType" aria-label="Type"><option value="">All types</option>${TYPES.map((t) => `<option ${f.type === t ? "selected" : ""}>${t}</option>`).join("")}</select>
          <select data-change="mFormat" aria-label="Format"><option value="">Any format</option>
            <option value="commander-cmd" ${f.format === "commander-cmd" ? "selected" : ""}>Can be a commander</option>
            ${M.db.formats.map((k) => `<option value="${k}" ${f.format === k ? "selected" : ""}>Legal in ${esc(FORMAT_NAMES[k] || k)}</option>`).join("")}</select>
        </div>
        <div class="row mt6"><button class="chip ${f.owned ? "on" : ""}" data-act="mOwned">Owned only</button><span class="muted grow">${list.length} cards</span></div>
      </div>
      <div class="grid">${list.slice(0, f.limit).map((c) => {
        const n = own.get(c.i);
        return `<div class="tile" data-act="mOpen" data-c="${c.i}">${img(c.img, c.name)}<div class="nm">${esc(c.name)}${n ? ` · <span class="ok">own ${n}</span>` : ""}</div></div>`;
      }).join("") || `<p class="muted">No cards match.</p>`}</div>
      ${list.length > f.limit ? `<button class="btn sec more" data-act="mMore">Show more (${list.length - f.limit} left)</button>` : ""}
      <p class="fan-notice">${esc(FAN_NOTICE)}</p>`;
  }

  // ---------------------------------------------------------- card detail

  function modalDetail(m) {
    const c = M.db.cards[m.c];
    const keys = M.db.printingKeys(c);
    const shown = m.all ? keys : keys.slice(0, 12);
    const sel = m.key || (keys.includes(c.def) ? c.def : keys[0]);
    need([sel, ...shown]);
    const p = M.db.printing(sel);
    const o = ownedMap(M.user);
    const bs = M.user.binders, tb = bs.find((b) => b.id === m.binderId) || target();
    const cmd = M.db.legality(c, "commander");
    return `<div class="mdetail">${img(p?.img || c.img, c.name, { finish: m.finish || "n", back: !!m.back })}</div>
      ${p?.back ? `<div class="row"><span class="grow"></span><button class="txt" data-act="mFlip">${m.back ? "Show front" : "Show back"}</button></div>` : ""}
      <h2 class="m0">${esc(c.name)}</h2>
      <div class="row wrap"><span class="mana">${sym(c.cost)}</span><span class="muted">${esc(c.type)} · mana value ${c.mv}</span></div>
      ${c.text ? `<p class="otext">${esc(c.text)}</p>` : ""}
      <p><b>Commander:</b> <span class="${cmd === "Legal" ? "ok" : cmd === "Banned" ? "bad" : "warn"}">${cmd}</span>${isCommander(c) && cmd === "Legal" ? ` · <span class="ok">can be your commander</span>` : ""}${c.gc ? ` · <span class="warn">Game Changer</span>` : ""}</p>
      <details><summary class="muted">All formats</summary><div class="legal mt6">${M.db.formats.map((k) => { const v = M.db.legality(c, k); return `<span>${esc(FORMAT_NAMES[k] || k)}: <b class="${{ Legal: "l", Banned: "b", Restricted: "r" }[v] || "n"}">${v}</b></span>`; }).join("")}</div></details>
      <h3>Printings (${keys.length})</h3>
      <p class="muted">Tap a printing to see it. + and − change what you own, per finish.</p>
      ${shown.map((k) => {
        const q = M.db.printing(k);
        if (!q) return `<div class="ver"><span class="muted">${esc(k.replace(":", " "))} · loading…</span></div>`;
        return `<div class="ver ${k === sel ? "on" : ""}">
          <div class="grow"><div data-act="mPrint" data-k="${esc(k)}"><b>${esc(q.setName)}</b> <span class="set">${esc(q.set.toUpperCase())} ${esc(q.num)}</span>
            <div class="muted">${esc(RARITY[q.rarity] || q.rarity)}${q.version ? " · " + esc(q.version) : ""}${q.artist ? " · " + esc(q.artist) : ""}</div></div>
            ${[...q.finishes].map((f) => { const id = slotId(k, f); const [e, u] = M.db.price(id); return `<div class="fin"><span class="w110">${FINISH_NAMES[f]}</span><span class="small">${money(e, "EUR")} · ${money(u, "USD")}</span>
              <span class="step"><button data-act="mOwn" data-id="${esc(id)}" data-d="-1" aria-label="Remove one">−</button><b>${o[id] || 0}</b><button data-act="mOwn" data-id="${esc(id)}" data-d="1" aria-label="Add one">+</button></span></div>`; }).join("")}
          </div></div>`;
      }).join("")}
      ${keys.length > shown.length ? `<button class="btn sec" data-act="mAll">Show all ${keys.length} printings</button>` : ""}
      <div class="row wrap mt10"><span class="muted">Add and remove in:</span>
        <select data-change="mDetailBinder" aria-label="Binder">${bs.map((b) => `<option value="${b.id}" ${b.id === tb?.id ? "selected" : ""}>${esc(b.name)}</option>`).join("") || `<option>My collection (new)</option>`}</select></div>
      <div class="actions"><a class="btn sec" href="https://scryfall.com/search?q=${encodeURIComponent(`!"${c.name}"`)}&unique=prints" target="_blank" rel="noopener noreferrer">Scryfall</a>
        <a class="btn sec" href="https://www.cardmarket.com/en/Magic/Products/Search?searchString=${encodeURIComponent(c.name.split(" // ")[0])}" target="_blank" rel="noopener noreferrer">Cardmarket</a>
        <button class="btn" data-act="closeModal">Close</button></div>`;
  }

  // ---------------------------------------------------------- binders

  function tabBinders() {
    const all = M.user.binders.flatMap((b) => b.slots.map((s) => s.id));
    need(all);
    return `<h2>Binders</h2>${M.user.binders.map((b) => {
      const [eur, usd] = value(b.slots);
      const pages = Math.max(1, Math.ceil(layoutSlots(b.slots, b.sort, M.db).length / 9));
      const first = [...b.slots].sort((x, y) => x.pos - y.pos).slice(0, 3);
      return `<div class="list-item" data-act="mOpenBinder" data-id="${b.id}">
        <div class="row w120">${first.map((s) => `<div class="grow">${slotImg(s.id)}</div>`).join("")}</div>
        <div class="grow"><div class="t">${esc(b.name)}${b.trade ? ` <span class="chip">Trade</span>` : ""}</div>
        <div class="muted">${plural(b.slots.reduce((a, s) => a + s.qty, 0), "card")} · ${plural(pages, "page")}</div><div class="ok stat">${money(eur, "EUR")} · ${money(usd, "USD")}</div></div></div>`;
    }).join("") || `<p class="muted">No binders yet.</p>`}
    <button class="fab" data-act="mNewBinderMenu">+ New binder</button>`;
  }

  function viewBinder() {
    const b = M.user.binders.find((x) => x.id === S.view.id);
    if (!b) { S.view = null; return tabBinders(); }
    need(b.slots.map((s) => s.id));
    const [eur, usd] = value(b.slots);
    const cells = layoutSlots(b.slots, b.sort, M.db);
    const pages = Math.max(1, Math.ceil(cells.length / 9));
    S.view.pages = pages;
    const page = Math.min(S.view.page || 0, pages - 1);
    let html = `<div class="row mt6"><button class="icon" data-act="back" aria-label="Back">←</button>
        <div class="grow"><h2 class="m0">${esc(b.name)}</h2><div class="muted">${plural(b.slots.reduce((a, s) => a + s.qty, 0), "card")} · ${money(eur, "EUR")} · ${money(usd, "USD")}</div></div>
        <button class="icon" data-act="mBinderMenu" aria-label="Binder options">⋮</button></div>
      <div class="row my8"><select data-change="mBinderSort" aria-label="Sort" class="wauto">${Object.entries(SORT_MODES).map(([k, v]) => `<option value="${k}" ${b.sort === k ? "selected" : ""}>${v}</option>`).join("")}</select>
        <span class="grow"></span><button class="txt" data-act="mQuick">+ Add cards</button></div>
      <input type="search" class="my8" placeholder="Search this binder: name, type or set 123" value="${esc(S.view.q || "")}" data-input="mBinderQ" autocomplete="off">`;
    const q = (S.view.q || "").trim().toLowerCase();
    if (q) {
      const hits = [...b.slots].sort((x, y) => x.pos - y.pos).filter((s) => { const c = M.db.cardOf(s.id); const p = parseSlot(s.id); return c && (c.lname.includes(q) || c.ltype.includes(q) || `${p.set} ${p.num}` === q || p.set === q); });
      const pageOf = (s) => Math.floor(cells.indexOf(s) / 9) + 1;
      return html + `<p class="muted">${plural(hits.reduce((a, s) => a + s.qty, 0), "card")} found</p><div class="grid">${hits.map((s) => {
        const c = M.db.cardOf(s.id);
        return `<div class="tile" data-act="mOpenSlot" data-id="${esc(s.id)}"><div class="rel">${slotImg(s.id)}${s.qty > 1 ? `<span class="mqty">x${s.qty}</span>` : ""}</div><div class="nm">${esc(c.name)} · page ${pageOf(s)}</div></div>`;
      }).join("") || `<p class="muted">No cards in this binder match.</p>`}</div>`;
    }
    if (!b.slots.length) return html + `<p class="muted">This binder is empty. Use + Add at the top (set and collector number), or open a card in Cards and tap +.</p>`;
    html += `<div class="pager" id="pager">`;
    for (let p = 0; p < pages; p++) {
      const pc = cells.slice(p * 9, p * 9 + 9);
      const first = pc.find(Boolean);
      html += `<div class="page">${b.sort === "COLOR" && first ? `<div class="group-label">${esc(groupLabel(colorGroup(M.db.cardOf(first.id))))}</div>` : ""}<div class="pocket-grid">`;
      for (let i = 0; i < 9; i++) {
        const s = pc[i];
        html += `<div class="pocket">${s ? `<div data-act="mOpenSlot" data-id="${esc(s.id)}">${slotImg(s.id)}${s.qty > 1 ? `<span class="mqty">x${s.qty}</span>` : ""}</div>` : ""}</div>`;
      }
      html += `</div></div>`;
    }
    html += `</div><div class="pdots">${Array.from({ length: pages }, (_, i) => `<i class="${i === page ? "on" : ""}"></i>`).join("")}</div>`;
    queueMicrotask(() => { const pg = $("#pager"); if (pg && page) pg.scrollLeft = page * pg.clientWidth; });
    return html;
  }

  // ---------------------------------------------------------- quick add

  function modalQuick(m) {
    const set = M.db.set.get(m.set);
    const key = set && m.num ? `${m.set}:${m.num}` : null;
    if (key) need([key]);
    const p = key ? M.db.printing(key) : null;
    const loading = key && !p && M.db.loading.has(m.set);
    const fins = p ? [...p.finishes] : [];
    const fin = fins.includes(m.finish) ? m.finish : fins[0] || "n";
    const tb = target();
    return `<h2>Quick add</h2><p class="muted">Type the set code and the collector number printed at the bottom of the card.</p>
      <div class="row"><input type="text" id="mqSet" list="mqSets" placeholder="Set code, e.g. fdn" value="${esc(m.set || "")}" data-input="mqSet" autocomplete="off" autocapitalize="off" class="w110i">
        <input type="text" id="mqNum" placeholder="No." value="${esc(m.num || "")}" data-input="mqNum" autocomplete="off" class="w110i"></div>
      <datalist id="mqSets">${M.db.sets.filter((s) => s.count > 5 || s.code === m.set).slice(0, 400).map((s) => `<option value="${esc(s.code)}">${esc(s.name)}</option>`).join("")}</datalist>
      ${set ? `<p class="muted m4">${esc(set.name)} (${esc(set.date.slice(0, 4))})</p>` : m.set ? `<p class="bad">No set "${esc(m.set)}".</p>` : ""}
      ${p ? `<div class="row mt10"><div class="w110">${img(p.img, p.card.name, { finish: fin })}</div><div class="grow"><b>${esc(p.card.name)}</b>
          <div class="muted">${esc(RARITY[p.rarity] || "")}${p.version ? " · " + esc(p.version) : ""}</div>
          <div class="seg mt6">${fins.map((f) => `<button class="${f === fin ? "on" : ""}" data-act="mqFinish" data-f="${f}">${FINISH_NAMES[f]}</button>`).join("")}</div>
          <div class="muted mt6">Own ${ownedMap(M.user)[slotId(key, fin)] || 0} · adds to ${esc(tb?.name || "My collection")}</div></div></div>`
        : loading ? `<p class="muted">Looking it up…</p>` : key ? `<p class="bad">No card ${esc(m.set)} ${esc(m.num)}.</p>` : ""}
      <div class="actions"><button class="btn sec" data-act="closeModal">Close</button><button class="btn" data-act="mqAdd" data-f="${fin}" ${p ? "" : "disabled"}>Add 1</button></div>`;
  }

  // ---------------------------------------------------------- backup page

  function viewBackup() {
    const v = S.view;
    return `<div class="row mt6"><button class="icon" data-act="back" aria-label="Back">←</button><h2 class="m0">Magic backup &amp; restore</h2></div>
      <div class="panel"><h3 class="mt0">Export backup</h3>
        <p class="muted">Saves your Magic binders to one file (the Star Wars data has its own backup on the SWU side). Add a password to encrypt it (AES-256). Without the password the file can't be opened, so keep it safe.</p>
        <input type="password" id="pw1" placeholder="Password (optional)" autocomplete="new-password" data-input="pw">
        <input type="password" id="pw2" placeholder="Password again" autocomplete="new-password" data-input="pw" class="mt6">
        <p class="muted" id="pwmsg"></p>
        <button class="btn" data-act="mExport" id="expbtn">Export backup</button></div>
      <div class="panel"><h3 class="mt0">Import backup</h3>
        <p class="muted">Replaces your Magic binders with the backup. Your current Magic data is kept as an earlier version first.</p>
        <label class="btn sec u-if">Choose backup file<input type="file" accept=".json,application/json,text/plain" hidden data-change="mBackupFile"></label>
        ${v.opened ? `<p>Encrypted backup from ${esc(store.fmtTime(v.opened.created))}. Enter its password.</p>
          <input type="password" id="bkpw" placeholder="Backup password" autocomplete="current-password">
          <div class="row mt8"><button class="btn" data-act="mOpenEncrypted">Open</button><button class="txt" data-act="cancelOpen">Cancel</button></div>` : ""}</div>
      <div class="panel"><h3 class="mt0">Earlier versions</h3>
        <p class="muted">Kept automatically once a day and before deleting, importing or adding many cards. The last 10 are kept.</p>
        <div id="snaps"><p class="muted">Loading…</p></div></div>
      <p class="small">Your data stays in this browser on this device. Add The Collector to your Home Screen so the browser keeps it, and export a backup now and then.</p>`;
  }
  async function fillSnapshots() {
    const el = $("#snaps"); if (!el) return;
    const list = await store.listSnapshots(GAME);
    M.snaps = list;
    el.innerHTML = list.length ? list.map((s, i) => `<div class="drow"><span class="grow">${esc(store.fmtTime(s.time))}<br><span class="set">${esc(s.reason)}</span></span><button class="txt" data-act="mRestoreSnap" data-i="${i}">Restore</button></div>`).join("") : `<p class="muted">None yet.</p>`;
  }
  function previewBackup(text) {
    try { const u = decodeMtg(text); S.modal = { kind: "mBackupPreview", user: u, s: checkMtg(u, M.db) }; renderModal(); }
    catch (e) { toast(e.message); }
  }

  // ---------------------------------------------------------- main

  function main() {
    if (M.err) return `<p class="loading">${esc(M.err)}</p>`;
    if (!M.db || !M.user) { load(); return `<p class="loading">Loading Magic cards…</p>`; }
    if (S.view) return ({ binder: viewBinder, backup: viewBackup }[S.view.type] || tabCards)();
    return ({ cards: tabCards, binders: tabBinders }[S.tab] || tabCards)();
  }

  function readImport(text) {
    try { S.modal.result = importMtgCollection(text, M.db, parseCsv); S.modal.error = null; }
    catch (e) { S.modal.result = null; S.modal.error = e.message; }
    renderModal();
  }

  const modals = {
    mImport: (m) => importModal(m, "Magic", "mImportFile", "mImportPaste", "mImportTarget", "mImportGo", M.user.binders,
      "CSV (ManaBox, Deckbox, Moxfield and similar: Name, Set code, Collector number, Quantity, Foil), JSON (a list of name, set, collector_number, quantity, foil), or a text list like \"1 Sol Ring\" or \"1 Sol Ring (C21) 263 *F*\"."),
    mDetail: modalDetail,
    mQuickAdd: modalQuick,
    mBackupPreview: (m) => `<h2>Replace your Magic data?</h2><p>The backup has ${m.s.binders} binders with ${m.s.cards} cards.</p>
      <p class="muted">Now you have ${M.user.binders.length} binders. They'll be kept as an earlier version you can restore.</p>
      ${m.s.unknown ? `<p class="warn">${m.s.unknown} cards aren't in the card data yet; they'll show once the data has them.</p>` : ""}
      <div class="actions"><button class="btn sec" data-act="closeModal">Cancel</button><button class="btn" data-act="mBackupReplace">Replace</button></div>`,
  };

  const binder = () => M.user.binders.find((b) => b.id === S.view?.id);
  const editBinder = (id, fn) => commit({ ...M.user, binders: M.user.binders.map((b) => (b.id === id ? (() => { const n = fn(b); return { ...n, slots: sortSlots(n.slots, n.sort, M.db) }; })() : b)) });

  const actions = {
    mColor: (el) => { const s = M.cards.colors, k = el.dataset.k; s.has(k) ? s.delete(k) : s.add(k); M.cards.limit = 60; render(); },
    mOwned: () => { M.cards.owned = !M.cards.owned; M.cards.limit = 60; render(); },
    mMore: () => { M.cards.limit += 120; render(); },
    mOpen: (el) => { S.modal = { kind: "mDetail", c: Number(el.dataset.c), binderId: S.view?.type === "binder" ? S.view.id : target()?.id }; renderModal(); },
    mOpenSlot: (el) => {
      const p = parseSlot(el.dataset.id), c = M.db.cardOf(p.key);
      if (!c) return;
      S.modal = { kind: "mDetail", c: c.i, key: p.key, finish: p.finish, binderId: S.view?.type === "binder" ? S.view.id : target()?.id };
      renderModal();
    },
    mPrint: (el) => { S.modal.key = el.dataset.k; S.modal.back = false; S.modal.finish = "n"; renderModal(); },
    mFlip: () => { S.modal.back = !S.modal.back; renderModal(); },
    mAll: () => { S.modal.all = true; renderModal(); },
    mOwn: async (el) => {
      ensureBinder();
      const m = S.modal;
      const bid = M.user.binders.some((b) => b.id === m.binderId) ? m.binderId : target().id;
      m.binderId = bid;
      const id = el.dataset.id, d = Number(el.dataset.d);
      if (d < 0 && !M.user.binders.find((b) => b.id === bid).slots.some((s) => s.id === id)) { toast("None of this finish in that binder"); return; }
      m.key = parseSlot(id).key; m.finish = parseSlot(id).finish;
      await commit(addToBinder(M.user, bid, id, d, M.db));
      renderModal();
    },

    mNewBinderMenu: (el) => openMenu(el, [["New binder", "mNewBinder"], ["Import collection (CSV, JSON, TXT)", "mImport"]]),
    mImport: () => { closeMenu(); S.modal = { kind: "mImport" }; renderModal(); },
    mImportPaste: () => { const t = $("#importText").value; S.modal.paste = t; readImport(t); },
    mImportTarget: (el) => { S.modal.target = el.dataset.id; },
    mImportGo: async () => {
      const m = S.modal, r = m.result, target = m.target ?? "new";
      let user = M.user, bid;
      if (target === "new" || !user.binders.some((b) => String(b.id) === String(target))) {
        const b = { id: newId(), name: "Imported collection", trade: false, sort: "COLOR", slots: [] };
        user = { ...user, binders: [...user.binders, b] }; bid = b.id;
      } else bid = Number(target);
      for (const [id, n] of Object.entries(r.add)) user = addToBinder(user, bid, id, n, M.db);
      closeModal();
      await commit(user, "import collection");
      toast(`Imported ${Object.values(r.add).reduce((a, n) => a + n, 0)} cards`);
    },
    mNewBinder: () => { closeMenu(); S.modal = { kind: "prompt", title: "New binder", value: "", trade: false, yes: "Create", then: "mCreateBinder" }; renderModal(); $("#promptIn")?.focus(); },
    mOpenBinder: (el) => { S.view = { type: "binder", id: Number(el.dataset.id), page: 0 }; S.prefs.mtarget = Number(el.dataset.id); render(); },
    mBinderMenu: (el) => { const b = binder(); openMenu(el, [[b.trade ? "Unmark trade binder" : "Mark as trade binder", "mBinderTrade"], ["Copy card list", "mBinderCopy"], ["Rename", "mBinderRename"], ["Delete binder", "mBinderDelete"]]); },
    mBinderTrade: () => { closeMenu(); editBinder(S.view.id, (b) => ({ ...b, trade: !b.trade })); },
    mBinderCopy: async () => {
      closeMenu();
      const b = binder();
      const lines = [...b.slots].sort((x, y) => x.pos - y.pos).map((s) => {
        const c = M.db.cardOf(s.id), p = parseSlot(s.id), [e] = M.db.price(s.id);
        return c ? `${s.qty} ${c.name} (${p.set.toUpperCase()}) ${p.num}${p.finish === "f" ? " *F*" : p.finish === "e" ? " *E*" : ""}${e != null ? ` ~€${e.toFixed(2)}` : ""}` : null;
      }).filter(Boolean);
      await copy(lines.join("\n"), "Card list copied");
    },
    mBinderRename: () => { closeMenu(); S.modal = { kind: "prompt", title: "Rename binder", value: binder().name, then: "mRenameBinder" }; renderModal(); },
    mBinderDelete: () => { closeMenu(); const b = binder(); S.modal = { kind: "confirm", title: `Delete ${b.name}?`, text: `The ${b.slots.reduce((a, s) => a + s.qty, 0)} cards in it will no longer count as owned. You can undo it from Backup & restore, Earlier versions.`, yes: "Delete", danger: true, then: "mDeleteBinder" }; renderModal(); },

    mQuick: () => { S.modal = { kind: "mQuickAdd", set: S.prefs.mset || "", num: "", finish: "n" }; renderModal(); $(S.prefs.mset ? "#mqNum" : "#mqSet")?.focus(); },
    mqFinish: (el) => { S.modal.finish = el.dataset.f; renderModal(); },
    mqAdd: async (el) => {
      const m = S.modal, id = slotId(`${m.set}:${m.num}`, el.dataset.f);
      const b = ensureBinder();
      await commit(addToBinder(M.user, b.id, id, 1, M.db));
      toast(`Added ${M.db.cardOf(id).name}${el.dataset.f !== "n" ? ` (${FINISH_NAMES[el.dataset.f]})` : ""}`);
      S.prefs.mset = m.set; store.setPref("mset", m.set);
      m.num = ""; renderModal(); $("#mqNum")?.focus();
    },

    mMenu: (el) => openMenu(el, [["Backup & restore", "mOpenBackup"], ["About and data", "mAbout"]]),
    mOpenBackup: () => { closeMenu(); S.view = { type: "backup" }; render(); fillSnapshots(); },
    mAbout: () => {
      closeMenu();
      S.modal = { kind: "info", title: "About The Collector (Magic)", html: `<p>${esc(FAN_NOTICE)}</p>
        <p class="muted">${M.db.cards.length.toLocaleString()} cards, ${M.db.keyCard.size.toLocaleString()} paper printings in ${M.db.sets.length} sets. Card data, images and prices come from Scryfall (prices are from TCGplayer and Cardmarket via Scryfall, updated daily, and may be a day old). Digital-only cards and tokens are left out.</p>
        <p class="muted">Your Magic binders are stored only in this browser on this device, separately from your Star Wars data. Nothing is sent anywhere.</p>` };
      renderModal();
    },
    mExport: async () => {
      const p1 = $("#pw1").value, p2 = $("#pw2").value;
      if (p1 && (p1.length < 8 || p1 !== p2)) return;
      $("#expbtn").disabled = true; $("#expbtn").textContent = "Working…";
      try {
        const text = await store.writeBackupText(encodeMtg(M.user), p1 || null, BACKUP);
        $("#pw1").value = ""; $("#pw2").value = "";
        download(`the-collector-mtg-backup-${new Date().toLocaleDateString("en-CA")}.json`, text);
      } catch (e) { toast("Couldn't export: " + e.message); }
      $("#expbtn").disabled = false; $("#expbtn").textContent = "Export backup";
    },
    mOpenEncrypted: async () => {
      const pw = $("#bkpw").value; if (!pw) return;
      try { previewBackup(await store.readBackupText(S.view.opened, pw)); S.view.opened = null; } catch (e) { toast(e.message); }
    },
    mBackupReplace: async () => { const u = resortAll(S.modal.user); closeModal(); S.view = null; await commit(u, "before import backup"); toast("Backup imported"); },
    mRestoreSnap: (el) => { const s = M.snaps[Number(el.dataset.i)]; S.modal = { kind: "confirm", title: "Restore this version?", text: `Your Magic binders go back to ${store.fmtTime(s.time)}. Your current data is kept as an earlier version first.`, yes: "Restore", then: "mRestoreGo", snap: s }; renderModal(); },
  };

  const prompts = {
    mCreateBinder: (name) => { const b = { id: newId(), name, trade: $("#promptTrade")?.checked || false, sort: "COLOR", slots: [] }; commit({ ...M.user, binders: [...M.user.binders, b] }); },
    mRenameBinder: (name) => editBinder(S.view.id, (b) => ({ ...b, name })),
  };
  const confirms = {
    mDeleteBinder: async () => { const id = S.view.id; S.view = null; await commit({ ...M.user, binders: M.user.binders.filter((b) => b.id !== id) }, "delete binder"); },
    mRestoreGo: async (m) => { try { await commit(resortAll(decodeMtg(m.snap.data)), "before restore"); toast("Restored"); fillSnapshots(); } catch { toast("That version couldn't be read"); } },
  };
  const inputs = {
    mCardsQ: (v) => { M.cards.q = v; M.cards.limit = 60; x.rerenderKeepFocus(); },
    mBinderQ: (v) => { S.view.q = v; x.rerenderKeepFocus(); },
    mqSet: (v) => { S.modal.set = v.trim().toLowerCase().slice(0, 8); renderModal(); },
    mqNum: (v) => { S.modal.num = v.trim().slice(0, 8); renderModal(); },
  };
  const changes = {
    mImportFile: async (_v, el) => {
      const f = el.files[0]; el.value = "";
      if (!f) return;
      if (f.size > 5e6) { S.modal.error = "That file is too big for a collection export"; renderModal(); return; }
      readImport(await f.text());
    },
    mType: (v) => { M.cards.type = v; M.cards.limit = 60; render(); },
    mFormat: (v) => { M.cards.format = v; M.cards.limit = 60; render(); },
    mDetailBinder: (v) => { S.modal.binderId = Number(v); S.prefs.mtarget = Number(v); renderModal(); },
    mBinderSort: (v) => editBinder(S.view.id, (b) => ({ ...b, sort: v })),
    mBackupFile: async (_v, el) => {
      const f = el.files[0]; el.value = "";
      if (!f) return;
      if (f.size > store.MAX_BACKUP) { toast("That file is too big to be a backup from The Collector"); return; }
      try {
        const o = store.openBackup(await f.text(), BACKUP);
        if (o.encrypted) { S.view.opened = o; render(); $("#bkpw")?.focus(); } else previewBackup(await store.readBackupText(o, null));
      } catch (e) { toast(e.message); }
    },
  };

  return { main, modals, actions, prompts, confirms, inputs, changes, load, key: () => (S.view ? `${S.view.type}:${S.view.id ?? ""}` : S.tab) };
}
