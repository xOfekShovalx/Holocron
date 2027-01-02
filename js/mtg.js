// Holocron web app: the Magic: The Gathering side (cards, binders, quick add, backups).
// app.js passes in its shared helpers; everything Magic-specific lives here and in mtg-logic.js.
import { keepWants } from "./wants.js";
import { listByPrice, priceOrder, versionTile } from "./price-sort.js";
import { binderControls, cardsControls, menusFit, menusFor, menusOn, findCards, formatChips } from "./controls.js";
import { gradeTag } from "./graded.js";
import { ICON } from "./icons.js";
import { blingPanel, bothTotals, cardLinks, priceCell, shopPanel } from "./shop.js";
import { blingSide, PARTS } from "./bling.js";
import { pictureGame } from "./scan-game.js";
import { deckHead, tiles } from "./style-a.js";
import { coverClass, coverOf, coverPicker } from "./covers.js";
import { rowTools, listTip } from "./binder-list.js";
import {
  MtgDb, IMG, FORMAT_NAMES, FINISH_NAMES, RARITY, SORT_MODES, GROUPS, groupLabel, colorGroup, slotId, parseSlot,
  sortSlots, layoutSlots, ownedMap, ownedByCard, addToBinder, cardMatches, colorsExactly, isCommander, encodeMtg, decodeMtg, checkMtg, importMtgCollection,
  shopNeeds, commanderIssues, canPair, wantsPartner, deckSize, deckIdentity, deckNeedsMtg, mainType, DECK_GROUPS, deckText, importMtgDeck, copiesAllowed,
  MTG_FORMATS, mtgFormat, isSixty, copiesFor, copies60, deckIssuesMtg,
  FITS, filterMenus, printsOf, printOf,
} from "./mtg-logic.js";
import { MTG_STARTERS as LISTED } from "./mtg-starters.js";
import { byFormat, inFormatOrder } from "./starters.js";
import { parseCsv, moveSlot, toCsv, fileName, binderRows, deckRows, listFile, downloadItems } from "./logic.js";

/** The starting decks, format by format. */
const MTG_STARTERS = inFormatOrder(LISTED, MTG_FORMATS);

const KEY = "mtg-user", GAME = "mtg", BACKUP = "holocron-mtg-backup";
export const FAN_NOTICE = "Unofficial Fan Content permitted under the Fan Content Policy. Not approved/endorsed by Wizards. Portions of the materials used are property of Wizards of the Coast. ©Wizards of the Coast LLC. Card data and images: Scryfall.";

export function install(x) {
  const { S, priceSwitch, priceTag, priceBadge, totalText, recordValue, valueChart, offline, importModal, $, esc, money, plural, newId, toast, render, renderModal, closeModal, openMenu, formatMenu, closeMenu, copy, download, store, fetchJson } = x;
  /** One row of W U B R G C circles; pick several to find multicolour cards (the card's colours must be exactly the ones picked). */
  const colourFilter = (on, act, cls = "my6") => `<div class="manas ${cls}" role="group" aria-label="Colours">${[["W", "White"], ["U", "Blue"], ["B", "Black"], ["R", "Red"], ["G", "Green"], ["C", "Colourless"]].map(([k, n]) => `<button class="mcol m${k} ${on.includes(k) ? "on" : ""}" data-act="${act}" data-k="${k}" title="${n}" aria-label="${n}" aria-pressed="${on.includes(k)}"><img src="mana/${k}.svg" alt=""><span class="mk">${k}</span></button>`).join("")}</div>`;
  // a fresh Cards-tab search and filters; switching games starts the next game from these
  const newCards = () => ({ q: "", colors: new Set(), set: "", type: "", rarity: "", format: "", owned: false, sort: "", limit: 60 });
  const M = (S.m = { db: null, user: null, err: null, loading: false, cards: newCards() });

  // ---------------------------------------------------------- data

  async function load() {
    if (M.db || M.loading) return;
    M.loading = true;
    try {
      const [cards, sets] = await Promise.all([fetchJson("mtg/cards.json"), fetchJson("mtg/sets.json")]);
      M.db = new MtgDb(cards, sets); M.db.priceSrc = S.prefs.priceSrc;
    } catch (e) { M.err = "Couldn't load the Magic card data. Check your connection and try again. (" + e.message + ")"; M.loading = false; render(); if (S.modal?.kind === "mWelcome") renderModal(); return; }
    M.user = await loadUser().catch((e) => { M.notice = store.trouble(e); return fresh(); });
    M.loading = false;
    if (M.notice) S.modal = { kind: "info", title: "The Collector", html: `<p>${esc(M.notice)}</p>` };
    // the first visit to this game (nothing saved yet, not syncing from another device): offer the starting decks once
    else if (!M.user.decks.length && !M.user.binders.some((b) => b.slots.length) && !x.signedIn?.() && !(await store.getPref(GAME + "-starters-offered").catch(() => true))) {
      await store.setPref(GAME + "-starters-offered", true);
      if (S.modal?.kind !== "mWelcome") S.modal = { kind: "mWelcome", chosen: new Set(), owned: false };
    }
    if (S.game === GAME) render();
    if (S.modal?.kind === "mWelcome") renderModal(); // an early starting-decks dialog fills in now
  }
  const fresh = () => ({ binders: [{ id: newId(), name: "My collection", trade: false, sort: "COLOR", slots: [] }], decks: [] });
  async function loadUser() {
    const text = await store.openText(KEY);
    if (text == null) { const u = fresh(); await store.saveText(KEY, encodeMtg(u)); return u; }
    try {
      const u = decodeMtg(text);
      const snaps = await store.listSnapshots(GAME).catch(() => []);
      if (!snaps.length || snaps[0].time < Date.now() - 864e5) store.snapshotText(text, "daily", GAME);
      return u;
    } catch {
      await store.keepBroken(text, KEY);
      for (const snap of await store.listSnapshots(GAME)) {
        try { const u = decodeMtg(snap.data); await store.saveText(KEY, snap.data); M.notice = `Your Magic data couldn't be read, so The Collector restored the version from ${store.fmtTime(snap.time)}. The damaged copy was kept.`; return u; } catch { /* next */ }
      }
      M.notice = "Your Magic data couldn't be read and no earlier version was found. The damaged copy was kept; you can import a backup.";
      return fresh();
    }
  }
  async function commit(user, reason, draw = true) {
    if (reason) await store.snapshotText(encodeMtg(M.user), reason, GAME);
    M.user = user;
    if (draw) render();
    try { await store.saveText(KEY, encodeMtg(user)); x.syncChanged?.(GAME); } catch (e) { toast(store.notSaved(e)); }
  }
  /** Data that arrived from another device (sync). */
  /** Newer card data arrived in the background (the saved copy opened first): swap it in. path is the file that changed. */
  async function refreshDb(path) {
    if (!M.db) return !M.loading;
    const set = /mtg\/sets\/([^/]+)\.json$/.exec(path);
    if (set) {
      if (!M.db.rows.has(set[1])) return true;
      const rows = await fetchJson(`mtg/sets/${set[1]}.json`);
      M.db.rows.set(set[1], new Map(rows.map((r) => [r[0], r])));
      return true;
    }
    if (path.endsWith("/mtg/version-prices.json")) { if (M.db.verPrices) M.db.setVerPrices(await fetchJson("mtg/version-prices.json")); return true; }
    const [cards, sets] = await Promise.all([fetchJson("mtg/cards.json"), fetchJson("mtg/sets.json")]);
    const rows = M.db.rows, db = new MtgDb(cards, sets);
    db.priceSrc = M.db.priceSrc; db.verPrices = M.db.verPrices;
    for (const [k, v] of rows) if (db.set.has(k)) db.rows.set(k, v); // set printings already loaded stay
    M.db = db;
    return true;
  }
  /** Try again after the cards didn't load: main() starts the download again. */
  function retry() { M.err = null; render(); }
  function reload(text) { if (M.db) { M.user = resortAll(decodeMtg(text)); render(); } else M.user = null; }
  /** The price source changed: binders in price order follow it (the new order is saved with the next change). */
  function priceChanged() { if (M.db) { M.db.priceSrc = S.prefs.priceSrc; if (M.user) M.user = resortAll(M.user); } }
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
    if (!M.user.binders.length) M.user = { ...M.user, binders: fresh().binders }; // the decks and wish lists stay
    return target();
  }

  // ---------------------------------------------------------- pieces

  /** A card picture. Foil and etched copies get a frame around the image and a label; the image itself is never changed. */
  function img(imageId, name, { finish = "n", back = false, cls = "", play = false } = {}) {
    const f = finish !== "n" ? `mfx ${finish === "e" ? "metch" : ""} ${play ? "play" : ""}` : "";
    // lighter pictures (a slow connection): the small picture first, swapped for the full one when it arrives (app.js);
    // a card's own page always loads the full picture
    const lite = S.lite && !play && imageId;
    const src = lite ? `src="${esc(IMG(imageId, back, "small"))}" data-full="${esc(IMG(imageId, back))}"` : `src="${esc(IMG(imageId, back))}"`;
    return `<div class="mimg ${f} ${cls}">${imageId ? `<img loading="lazy" decoding="async" ${src} alt="${esc(name)}">` : ""}<span class="alt">${esc(name)}</span>${finish !== "n" ? `<span class="ftag">${FINISH_NAMES[finish]}</span>` : ""}</div>`;
  }
  /** Price badge for a slot (printing and finish); its set file may still be loading. */
  const slotBadge = (id) => { if (!S.prefs.prices) return ""; const [e, u] = M.db.price(id); return priceBadge(priceTag(e, u)); };
  /** A deck's commander in the deck list: always the regular picture, never the foil frame. */
  const plainImg = (id) => { const { key } = parseSlot(id); const p = M.db.printing(key), c = M.db.cardOf(key); return img(p?.img, c?.name || key); };
  const plainBg = (id) => { const p = M.db.printing(parseSlot(id).key); return p?.img ? `<span class="dbg" aria-hidden="true"><img loading="lazy" decoding="async" src="${esc(IMG(p.img))}" alt=""></span>` : ""; };
  const slotImg = (id) => {
    const { key, finish } = parseSlot(id);
    const p = M.db.printing(key), c = M.db.cardOf(key);
    return img(p?.img, c?.name || key, { finish });
  };
  /** What "Save for offline" keeps for Magic cards: the card data, the sets they're from, and their pictures. */
  async function mtgSpec(key, name, ids) {
    const keys = [...new Set(ids.filter(Boolean).map((id) => parseSlot(id).key))];
    const sets = [...new Set(keys.map((k) => parseSlot(k).set))];
    await Promise.all(sets.map((s) => M.db.load(s, fetchJson).catch(() => null)));
    const pics = new Set();
    for (const k of keys) { const p = M.db.printing(k); if (!p?.img) continue; pics.add(IMG(p.img)); if (p.back) pics.add(IMG(p.img, true)); }
    return { key, name, pics: [...pics], data: ["mtg/cards.json", "mtg/sets.json", ...sets.map((s) => `mtg/sets/${s}.json`)] };
  }
  // official mana symbols (fetched into mana/ when the site deploys); if one is missing, its {X} text shows instead
  const sym = (cost) => esc(cost || "").replace(/\{([^}]+)\}/g, (m, k) =>
    `<span class="ms"><img src="mana/${k.replace(/\//g, "")}.svg" alt="${m}" title="${m}"><i aria-hidden="true">${m}</i></span>`);
  const value = (slots) => {
    let eur = 0, usd = 0;
    for (const s of slots) { const [e, u] = M.db.price(s.id); eur += (e || 0) * s.qty; usd += (u || 0) * s.qty; }
    return [eur, usd];
  };

  // ---------------------------------------------------------- cards tab

  let pricesAsked = false, pricesFailed = false;
  /** A price order needs every version's price, which the set files would bring only a set at a time: one list has them all, loaded
   * the first time a price order is picked. true: ready (or not needed), false: on its way, "failed": it couldn't load (going back
   * to the default order and picking a price order again tries again). */
  function pricesFor(f) {
    if (M.db.verPrices) return true;
    if (!priceOrder(f, S.prefs.priceSrc)) { pricesFailed = false; return true; }
    return allPrices();
  }
  /** The list itself: true once it's here, "failed" when it couldn't load. */
  function allPrices() {
    if (M.db.verPrices) return true;
    if (pricesFailed) return "failed";
    if (!pricesAsked) {
      pricesAsked = true;
      fetchJson("mtg/version-prices.json").then((p) => { M.db.setVerPrices(p); }, () => { pricesFailed = true; })
        .finally(() => { pricesAsked = false; if (S.modal?.kind === "bling") renderModal(); else x.rerenderKeepFocus(); });
    }
    return false;
  }

  const menus = () => filterMenus(M.db);
  /** With a set or rarity picked: the card's newest printing that fits, to show in place of its usual picture. */
  function pickedPrint(c, f) {
    if (!f.set && !f.rarity) return "";
    const fit = new Set(printsOf(c).filter((p) => menusFit({ card: {}, print: FITS.print }, f, c, [p])).map((p) => p.key));
    return M.db.printingKeys(c).find((k) => fit.has(k)) || "";
  }

  function tabCards() {
    const f = M.cards, own = ownedByCard(M.user, M.db);
    let list = M.db.byName.filter((c) => cardMatches(c, f, own));
    // while filtering: cheapest first (lands after spells), like the Star Wars Cards tab; a search keeps its name ranking first
    const byCost = !!(f.colors.size || f.set || f.type || f.rarity || f.format || f.owned), costKey = (c) => [c.land ? 1 : 0, c.mv ?? 99];
    const q = f.q.trim().toLowerCase();
    if (q || byCost) {
      // exact name first, then names starting with it, then names containing it, then type and rules text
      const rank = (c) => !q ? 0 : (c.lname === q || c.lname.split(" // ").includes(q) ? 0 : c.lname.startsWith(q) ? 1 : c.lname.includes(q) ? 2 : 3);
      list = list.map((c, i) => [rank(c), ...(byCost ? costKey(c) : [0, 0]), i, c]).sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2] || a[3] - b[3]).map((x) => x[4]);
    }
    const priced = pricesFor(f);
    // a price order from the Sort menu goes over all of the above, and lists every version of these cards, once every price is here
    const hit = new Set(list), have = ownedMap(M.user);
    const byPrice = priced === true ? listByPrice(list, f, S.prefs.priceSrc, { db: M.db, token: M.db.verPrices, all: () => M.db.allVersions(),
      keep: ({ c, k }) => hit.has(c) && (!f.owned || have[k]) && (!f.set && !f.rarity || menusFit({ card: {}, print: FITS.print }, f, c, [printOf(c, k)])) }) : { on: false, list };
    // which look it is comes with the set file; the finish, set and number are known before
    const verTile = ({ c, k, p }) => { const s = parseSlot(k); return versionTile({ act: "mOpenSlot", id: k, pic: slotImg(k), badge: priceBadge(priceTag(...p)), name: c.name, own: have[k],
      line: [s.finish !== "n" ? FINISH_NAMES[s.finish] : "", M.db.printing(s.key)?.version, `${s.set.toUpperCase()} ${s.num}`, M.db.set.get(s.set)?.name] }); };
    list = byPrice.list;
    const shown = list.slice(0, f.limit);
    // pictures of versions, and prices, are in the set files
    if (byPrice.on) need(shown.map((v) => v.k)); else if (S.prefs.prices || f.set || f.rarity) need(shown.map((c) => pickedPrint(c, f) || c.def || c.keys[0]));
    return `${x.startPanel(M.user, "mWelcome")}${cardsControls({ f, src: S.prefs.priceSrc, price: priceSwitch(), menus: menus(), circles: colourFilter([...f.colors], "mColor", "mt6"),
        hint: "Search name, type, rules text or set 123", qAct: "mCardsQ",
        count: `${!priced ? "Loading prices…" : priced === "failed" ? "Prices couldn't load" : plural(list.length, byPrice.on ? "version" : "card")}`, note: `
        ${priced === "failed" ? `<p class="small muted m4">Check your connection, then choose "Sort: default" and the price order again.</p>` : ""}` })}
      <div class="grid">${(byPrice.on ? shown.map(verTile) : shown.map((c) => {
        const n = own.get(c.i);
        const k = pickedPrint(c, f);
        return `<div class="tile" ${k ? `data-act="mOpenSlot" data-id="${esc(k)}"` : `data-act="mOpen" data-c="${c.i}"`}><div class="rel">${k ? img(M.db.printing(k)?.img, c.name) : img(c.img, c.name)}${S.prefs.prices ? priceBadge(priceTag(...M.db.price(k || c.def || c.keys[0]))) : ""}</div><div class="nm">${esc(c.name)}${n ? ` · <span class="ok">own ${n}</span>` : ""}</div></div>`;
      })).join("") || `<p class="muted">No cards match.</p>`}</div>
      ${list.length > f.limit ? `<button class="btn sec more" data-act="mMore">Show more (${list.length - f.limit} left)</button>` : ""}
      <p class="fan-notice">${esc(FAN_NOTICE)}</p>`;
  }

  /** What the binder's "+ Add cards" dialog lists for a search (app.js). */
  const adding = () => ({
    hint: "Search name, type or set 123",
    more: `<button class="btn sec" data-act="mQuick">By set and number</button>`,
    rows: (text) => {
      const q = text.trim().toLowerCase(), own = ownedByCard(M.user, M.db);
      return findCards(M.db.byName, q, { num: (c) => c.keys.some((k) => k.replace(":", " ") === q), fits: (c) => c.ltype.includes(q) }).map((c) => {
        const k = q ? ((c) => c.keys.find((k) => k.replace(":", " ") === q))(c) : "";
        return { act: k ? "mOpenSlot" : "mOpen", attrs: k ? `data-id="${esc(k)}"` : `data-c="${c.i}"`, name: esc(c.name), line: [c.type].filter(Boolean).join(" · "), own: own.get(c.i) || 0 };
      });
    },
  });

  // ---------------------------------------------------------- card detail

  function modalDetail(m) {
    const c = M.db.cards[m.c];
    const keys = M.db.printingKeys(c);
    const pq = (m.pq || "").trim().toLowerCase(), own0 = ownedMap(M.user);
    const match = (k) => {
      const pk = parseSlot(k), set = M.db.set.get(pk.set), q = M.db.printing(k);
      if (m.pown && !["n", "f", "e"].some((f) => own0[slotId(k, f)])) return false;
      if (!pq) return true;
      return [pk.set, `${pk.set} ${pk.num}`, pk.num, set?.name, set?.date?.slice(0, 4), q?.version, q?.artist].some((x) => x && String(x).toLowerCase().includes(pq));
    };
    if (pq) need(keys); // styles and artists are in the set files: load them all while searching
    const filtered = keys.filter(match);
    const lim = m.lim || (pq || m.pown ? 60 : 12);
    const shown = filtered.slice(0, lim);
    const sel = m.key || (keys.includes(c.def) ? c.def : keys[0]);
    need([sel, ...shown]);
    const p = M.db.printing(sel);
    const o = ownedMap(M.user);
    const bs = M.user.binders, tb = bs.find((b) => b.id === m.binderId) || target();
    const cmd = M.db.legality(c, "commander");
    return `<div class="mdetail">${img(p?.img || c.img, c.name, { finish: m.finish || "n", back: !!m.back, play: true })}</div>
      ${p?.back ? `<div class="row"><span class="grow"></span><button class="txt" data-act="mFlip">${m.back ? "Show front" : "Show back"}</button></div>` : ""}
      <div class="dname"><h2 class="m0">${esc(c.name)}</h2>
      <div class="row wrap center"><span class="mana">${sym(c.cost)}</span><span class="muted">${esc(c.type)} · mana value ${c.mv}</span></div></div>
      ${c.text ? `<p class="otext">${esc(c.text)}</p>` : ""}
      <p><b>Commander:</b> <span class="${cmd === "Legal" ? "ok" : cmd === "Banned" ? "bad" : "warn"}">${cmd}</span>${isCommander(c) && cmd === "Legal" ? ` · <span class="ok">can be your commander</span>` : ""}${c.gc ? ` · <span class="warn">Game Changer</span>` : ""}</p>
      <details><summary class="muted">All formats</summary><div class="legal mt6">${M.db.formats.map((k) => { const v = M.db.legality(c, k); return `<span>${esc(FORMAT_NAMES[k] || k)}: <b class="${{ Legal: "l", Banned: "b", Restricted: "r" }[v] || "n"}">${v}</b></span>`; }).join("")}</div></details>
      ${x.wishRow(p && slotId(sel, p.finishes.includes(m.finish) ? m.finish : p.finishes[0]), p && { act: "mWishFinish", cur: p.finishes.includes(m.finish) ? m.finish : p.finishes[0], opts: [...p.finishes].map((f) => [f, FINISH_NAMES[f]]) })}
      <h3>Printings (${keys.length})</h3>
      ${keys.length > 6 ? `<input type="search" id="mPrintQ" placeholder="Search set, number, artist or style (e.g. borderless)" value="${esc(m.pq || "")}" data-input="mPrintQ" autocomplete="off">
        <div class="row mt6"><button class="chip ${m.pown ? "on" : ""}" data-act="mPrintOwned">Owned only</button><span class="muted grow">${shown.length} shown</span></div>` : ""}
      <div class="prints">${shown.map((k) => {
        const q = M.db.printing(k);
        const pk = parseSlot(k), set = M.db.set.get(pk.set);
        if (!q) return `<div class="prow"><div class="pthumb"></div><div><b>${esc(set?.name || pk.set)}</b><div class="set">${esc(pk.set.toUpperCase())} #${esc(pk.num)} · loading…</div></div></div>`;
        return `<div class="prow ${k === sel ? "on" : ""}">
          <div class="pthumb" data-act="mPrint" data-k="${esc(k)}">${img(q.img, q.card.name)}</div>
          <div class="pinfo"><div data-act="mPrint" data-k="${esc(k)}"><b>${esc(q.setName)}</b>
            <div class="set">${esc(q.set.toUpperCase())} #${esc(q.num)} · ${esc(RARITY[q.rarity] || q.rarity)}${set?.date ? " · " + esc(set.date.slice(0, 4)) : ""}</div>
            ${q.version ? `<div class="small">${esc(q.version)}</div>` : ""}</div>
            ${[...q.finishes].map((f) => { const id = slotId(k, f); const [e, u] = M.db.price(id); return `<div class="fin"><span class="fname">${FINISH_NAMES[f]}</span><span class="small grow">${money(e, "EUR")} · ${money(u, "USD")}</span>
              <span class="step"><button data-act="mOwn" data-id="${esc(id)}" data-d="-1" aria-label="Remove one">${ICON.minus}</button><b>${o[id] || 0}</b><button data-act="mOwn" data-id="${esc(id)}" data-d="1" aria-label="Add one">${ICON.plus}</button></span></div>`; }).join("")}
          </div></div>`;
      }).join("") || `<p class="muted">No printings match.</p>`}</div>
      ${filtered.length > shown.length ? `<button class="btn sec" data-act="mAll">Show more (${filtered.length - shown.length} left)</button>` : ""}
      ${m.deckKey ? (() => {
        const d = deck(), isCmd = d?.commanders.includes(m.deckKey);
        if (!d) return "";
        const cur = parseSlot(m.deckKey);
        // one button per finish of the printing shown: the deck can use any printing in any finish
        const uses = p ? [...p.finishes].filter((f) => !(p.key === cur.key && f === cur.finish)).map((f) =>
          `<button class="btn sec" data-act="mDeckUsePrint" data-k="${esc(slotId(p.key, f))}">Use ${esc(p.setName)} ${FINISH_NAMES[f]}</button>`).join("") : "";
        return `<div class="panel"><b>In this deck${isCmd ? " (commander)" : ""}:</b> ${esc(M.db.set.get(cur.set)?.name || cur.set)} #${esc(cur.num)} · ${FINISH_NAMES[cur.finish]}
          <div class="row wrap mt6">${uses}
          ${!isCmd && isCommander(c) && !isSixty(d) ? `<button class="btn sec" data-act="mMakeCommander">Make commander</button>` : ""}
          <button class="btn sec" data-act="mDeckRemove">${isCmd ? "Remove as commander" : "Remove from deck"}</button></div>
          <p class="small m4">Tap another printing above to pick it, then "Use …".</p></div>`;
      })() : ""}
      ${x.gradedPanel()}
      <div class="row wrap mt10"><span class="muted">Add and remove in:</span>
        <select data-change="mDetailBinder" aria-label="Binder">${bs.map((b) => `<option value="${b.id}" ${b.id === tb?.id ? "selected" : ""}>${esc(b.name)}</option>`).join("") || `<option>My collection (new)</option>`}</select></div>
      <div class="actions"><a class="btn sec" href="https://scryfall.com/search?q=${encodeURIComponent(`!"${c.name}"`)}&unique=prints" target="_blank" rel="noopener noreferrer">Scryfall</a>
        ${cardLinks("mtg", c.name.split(" // ")[0])}
        <button class="btn" data-act="closeModal">Close</button></div>`;
  }

  // ---------------------------------------------------------- binders

  /** The binder covers of the Binders tab; All my binders shows the same ones (act and attrs say what a tap does there). */
  function binderList(act = "mOpenBinder", attrs = "", del = "") {
    const all = M.user.binders.flatMap((b) => b.slots.map((s) => s.id));
    const ready = need(all); // value history only once every price has loaded
    return M.user.binders.map((b) => {
      const [eur, usd] = value(b.slots);
      if (ready) recordValue("mtg", b.id, eur, usd);
      const pages = Math.max(1, Math.ceil(layoutSlots(b.slots, b.sort, M.db).length / 9));
      const first = [...b.slots].sort((x, y) => x.pos - y.pos).slice(0, 3);
      const t = rowTools(b, del, esc);
      return `<div class="list-item binder-item${coverClass(b)}${t.cls}" data-act="${act}" data-id="${b.id}"${attrs}>${t.del}
        <div class="row w120 bfan">${first.map((s) => `<div class="grow">${slotImg(s.id)}</div>`).join("")}</div>
        <div class="grow"><div class="t">${esc(b.name)}${b.trade ? ` <span class="chip">Trade</span>` : ""}</div>
        <div class="muted">${plural(b.slots.reduce((a, s) => a + s.qty, 0), "card")} · ${plural(pages, "page")}</div><div class="ok stat">${totalText(eur, usd)}</div></div>${t.dots}</div>`;
    }).join("") || `<p class="muted">No binders yet.</p>`;
  }
  function tabBinders() {
    return `${x.startPanel(M.user, "mWelcome")}<div class="row bhead"><h2 class="grow">Binders</h2><button class="btn sec" data-act="openCollection">Collection</button></div>${M.user.binders.length ? listTip("binder", S) : ""}<div id="binderlist">${binderList("mOpenBinder", "", "mBinderDelete")}</div>${x.wishSection()}
    <button class="fab" data-act="mNewBinderMenu">+ New binder</button>`;
  }


  function viewBinder() {
    const b = M.user.binders.find((x) => x.id === S.view.id);
    if (!b) { S.view = null; return tabBinders(); }
    const ready = need(b.slots.map((s) => s.id));
    const [eur, usd] = value(b.slots);
    if (ready) recordValue("mtg", b.id, eur, usd);
    const cells = layoutSlots(b.slots, b.sort, M.db);
    const pages = Math.max(1, Math.ceil(cells.length / 9));
    S.view.pages = pages;
    const page = Math.min(S.view.page || 0, pages - 1);
    let html = `<div class="row mt6"><button class="icon" data-act="back" aria-label="Back"><svg class="ic" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 12H5"/><path d="M11.5 18.5L5 12l6.5-6.5"/></svg></button>
        <div class="grow"><h2 class="m0">${esc(b.name)}</h2><div class="muted">${plural(b.slots.reduce((a, s) => a + s.qty, 0), "card")} · ${totalText(eur, usd)}</div></div>
        <button class="icon" data-act="mBinderMenu" aria-label="Binder options">${ICON.more}</button></div>
      ${valueChart("mtg", b.id)}
      ${binderControls({ p: "m", view: S.view, sorts: SORT_MODES, sort: b.sort, price: priceSwitch(), circles: colourFilter(S.view.cols || [], "mBinderCol"), scan: x.scanIcon,
        menus: () => menusFor(menus(), FITS, b.slots.map((s) => ({ card: M.db.cardOf(s.id), print: printOf(M.db.cardOf(s.id), s.id) })).filter((y) => y.card), S.view.f, M.db) })}`;
    const q = (S.view.q || "").trim().toLowerCase(), cols = S.view.cols || [];
    // text search and colour circles together; picking several colours finds cards that have all of them
    const colOk = (c) => !cols.length || colorsExactly(c, cols);
    if (q || cols.length || menusOn(S.view.f)) {
      const hits = [...b.slots].sort((x, y) => x.pos - y.pos).filter((s) => { const c = M.db.cardOf(s.id); const p = parseSlot(s.id); return c && menusFit(FITS, S.view.f, c, [printOf(c, s.id)], M.db) && colOk(c) && (!q || c.lname.includes(q) || c.ltype.includes(q) || `${p.set} ${p.num}` === q || p.set === q); });
      const pageOf = (s) => Math.floor(cells.indexOf(s) / 9) + 1;
      return html + `<p class="muted">${plural(hits.reduce((a, s) => a + s.qty, 0), "card")} found</p><div class="grid">${hits.map((s) => {
        const c = M.db.cardOf(s.id);
        return `<div class="tile" data-act="mOpenSlot" data-id="${esc(s.id)}"><div class="rel">${slotImg(s.id)}${s.qty > 1 ? `<span class="mqty">x${s.qty}</span>` : ""}${gradeTag(s)}${slotBadge(s.id)}</div><div class="nm">${esc(c.name)} · page ${pageOf(s)}</div></div>`;
      }).join("") || `<p class="muted">No cards in this binder match.</p>`}</div>`;
    }
    if (!b.slots.length) return html + `<p class="muted">This binder is empty. Tap + Add cards at the top to fill it.</p>`;
    html += `${x.dragTip()}<div class="pager" id="pager">`;
    for (let p = 0; p < pages; p++) {
      const pc = cells.slice(p * 9, p * 9 + 9);
      const first = pc.find(Boolean);
      html += `<div class="page">${b.sort === "COLOR" && first ? `<div class="group-label">${esc(groupLabel(colorGroup(M.db.cardOf(first.id))))}</div>` : ""}<div class="pocket-grid">`;
      for (let i = 0; i < 9; i++) {
        const s = pc[i];
        html += `<div class="pocket" data-cell="${p * 9 + i}">${s ? `<div data-act="mOpenSlot" data-id="${esc(s.id)}">${slotImg(s.id)}${s.qty > 1 ? `<span class="mqty">x${s.qty}</span>` : ""}${gradeTag(s)}${slotBadge(s.id)}</div>` : ""}</div>`;
      }
      html += `</div></div>`;
    }
    html += `</div><div class="pdots">${Array.from({ length: pages }, (_, i) => `<i class="${i === page ? "on" : ""}"></i>`).join("")}</div>`;
    queueMicrotask(() => x.showPage(page));
    return html;
  }


  // ---------------------------------------------------------- decks (Commander)

  const deck = () => M.user.decks.find((d) => d.id === S.view?.id);
  const editDeck = (id, fn) => commit({ ...M.user, decks: M.user.decks.map((d) => (d.id === id ? fn(d) : d)) });

  function tabDecks() {
    const tip = M.user.decks.length ? listTip("deck", S) : "";
    const own = ownedByCard(M.user, M.db);
    need(M.user.decks.flatMap((d) => (isSixty(d) ? Object.keys(d.cards).slice(0, 1) : d.commanders)));
    // search and filters, as on the Star Wars deck list
    const f = M.dq ||= { q: "", tags: new Set(), status: null, filters: false };
    const tagsOf = (d) => deckIdentity(d, M.db), missOf = (d) => deckNeedsMtg(d, M.db, own).reduce((a, x) => a + x.missing, 0), q = f.q.trim().toLowerCase();
    const filtering = !!(q || f.tags.size || f.status || f.fmt);
    const shown = M.user.decks.filter((d) => {
      if (q && ![d.name, ...d.commanders.map((k) => M.db.cardOf(k)?.name)].some((n) => n && n.toLowerCase().includes(q))) return false;
      if (f.tags.size) { const t = tagsOf(d); if ([...f.tags].some((k) => !t.has(k))) return false; }
      if (f.fmt && mtgFormat(d) !== f.fmt) return false;
      if (f.status) { const m = missOf(d); if (f.status === "complete" ? m : !m) return false; }
      return true;
    });
    const allTags = ["W", "U", "B", "R", "G"];
    const search = M.user.decks.length ? `<div class="row my8"><input type="search" placeholder="Search decks and commanders" value="${esc(f.q)}" data-input="mDecksQ" autocomplete="off"><button class="txt" data-act="mDeckFilters">${f.tags.size || f.status || f.fmt ? "Filters •" : "Filters"}</button></div>
    ${f.filters ? `<div class="chips">${[["complete", "Complete"], ["missing", "Missing cards"]].map(([k, v]) => `<button class="chip ${f.status === k ? "on" : ""}" data-act="mDeckStatus" data-k="${k}">${v}</button>`).join("")}${formatChips(MTG_FORMATS, f)}${allTags.map((k) => `<button class="chip ${f.tags.has(k) ? "on" : ""}" data-act="mDeckTag" data-k="${esc(k)}">${esc(({ W: "White", U: "Blue", B: "Black", R: "Red", G: "Green" })[k])}</button>`).join("")}</div>` : ""}
    ${filtering ? `<p class="muted">${shown.length} of ${M.user.decks.length} ${M.user.decks.length === 1 ? "deck" : "decks"}. Clear the filters to move decks.</p>` : ""}` : "";
    return `<h2>Decks</h2>${tip}${search}<div id="decklist">${shown.map((d) => {
      const size = deckSize(d), issues = deckIssuesMtg(d, M.db).length, six = isSixty(d);
      const miss = deckNeedsMtg(d, M.db, own).reduce((a, x) => a + x.missing, 0);
      const names = six ? MTG_FORMATS[mtgFormat(d)].name : d.commanders.map((k) => M.db.cardOf(k)?.name).filter(Boolean).join(" + ");
      const face = six ? Object.keys(d.cards)[0] : d.commanders[0];
      return `<div class="list-item deck-item swipe-row" data-act="mOpenDeck" data-id="${d.id}"><button class="swipe-del" data-act="mDeleteDeckNow" data-id="${d.id}" aria-label="Delete ${esc(d.name)}">Delete</button>
        ${face ? plainBg(face) : ""}<div class="lead">${face ? plainImg(face) : `<div class="mimg"><span class="alt">${six ? "No cards" : "No commander"}</span></div>`}</div>
        <div class="grow"><div class="t">${esc(d.name)}</div><div class="muted">${esc(names || "No commander yet")}</div>
        <div class="stat"><span class="${(six ? size >= 60 : size === 100) ? "ok" : "warn"}">${size}/${six ? "60+" : 100}</span> · <span class="ok">Owned ${size - miss}</span>${miss ? ` · <span class="bad">Missing ${miss}</span>` : ""}${issues ? ` · <span class="warn">${plural(issues, "issue")}</span>` : ""}</div></div>${filtering ? "" : `<div class="handle" data-drag="${d.id}" aria-label="Move deck">${ICON.grip}</div>`}</div>`;
    }).join("") || (filtering ? `<p class="muted">No decks match these filters.</p>` : `<p class="muted">No decks yet. Make a Commander deck or a 60-card deck, or import a list from Moxfield, Archidekt or any "1 Card name" list.</p>`)}</div>
    <button class="fab" data-act="mNewDeckMenu">+ New deck</button>`;
  }

  function viewDeck() {
    const d = deck();
    if (!d) { S.view = null; return tabDecks(); }
    const own = ownedByCard(M.user, M.db);
    const six = isSixty(d), fmt = mtgFormat(d), FN = MTG_FORMATS[fmt].name;
    need([...d.commanders, ...Object.keys(d.cards), ...Object.keys(six ? d.side || {} : {})]);
    const needs = deckNeedsMtg(d, M.db, own);
    const missOf = new Map(needs.map((x) => [x.c.i, x.missing]));
    const miss = needs.reduce((a, x) => a + x.missing, 0);
    const size = deckSize(d), issues = deckIssuesMtg(d, M.db);
    const sideRows = six ? Object.entries(d.side || {}).map(([k, n]) => ({ k, n, c: M.db.cardOf(k) })).filter((x) => x.c).sort((a, b) => a.c.mv - b.c.mv || a.c.name.localeCompare(b.c.name)) : [];
    const cmd = d.commanders.map((k) => M.db.cardOf(k)).filter(Boolean);
    const rows = Object.entries(d.cards).map(([k, n]) => ({ k, n, c: M.db.cardOf(k) })).filter((x) => x.c);
    const curve = Array(8).fill(0), types = {};
    for (const { c, n } of rows) {
      types[mainType(c)] = (types[mainType(c)] || 0) + n;
      if (!c.land) curve[Math.min(7, Math.floor(c.mv))] += n;
    }
    const max = Math.max(1, ...curve);
    const colours = new Set(rows.flatMap(({ c }) => [...c.ci]));
    const ciSet = six ? ["W", "U", "B", "R", "G"].filter((x) => colours.has(x)) : [...deckIdentity(d, M.db)], ci = ciSet.length ? sym(ciSet.map((x) => `{${x}}`).join("")) : "colourless";
    const prices = S.prefs.prices;
    const priceOf = (k) => { const [e, u] = M.db.price(k); return priceTag(e, u); };
    // deck value: commanders and every card, in the version and finish the deck uses
    const [tEur, tUsd] = value([...d.commanders.map((k) => ({ id: k, qty: 1 })), ...rows.map(({ k, n }) => ({ id: k, qty: n })), ...sideRows.map(({ k, n }) => ({ id: k, qty: n }))]);
    const row = ({ k, n, c }, side) => {
      const m = missOf.get(c.i) || 0, many = copiesFor(d, c) > 1, sd = side ? ` data-side="1"` : "";
      return `<div class="drow"><span class="mana w110">${sym(c.cost)}</span>
          <span class="nm" data-act="mOpenDeckCard" data-k="${esc(k)}"${sd}>${esc(c.name)}${m ? ` <span class="bad stat">missing ${m}</span>` : ""}</span>
          ${prices ? `<span class="rprice">${priceOf(k)}</span>` : ""}
          ${many || n > 1 ? `<button class="icon" data-act="mDeckCount" data-k="${esc(k)}"${sd} data-d="-1" aria-label="One less">${ICON.minus}</button><b>${n}</b><button class="icon" data-act="mDeckCount" data-k="${esc(k)}"${sd} data-d="1" aria-label="One more">${ICON.plus}</button>`
            : `<button class="icon" data-act="mDeckCount" data-k="${esc(k)}"${sd} data-d="-1" aria-label="Remove">${ICON.close}</button>`}</div>`;
    };
    const groups = DECK_GROUPS.map((g) => [g, rows.filter((x) => mainType(x.c) === g).sort((a, b) => a.c.mv - b.c.mv || a.c.name.localeCompare(b.c.name))]).filter(([, r]) => r.length);
    return `<div class="row mt6"><button class="icon" data-act="back" aria-label="Back"><svg class="ic" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 12H5"/><path d="M11.5 18.5L5 12l6.5-6.5"/></svg></button>
        <span class="grow"></span><button class="icon" data-act="mDeckMenu" aria-label="Deck options">${ICON.more}</button></div>
      ${deckHead(d.name)}
      ${six ? `<div class="row mt8"><div class="grow"><div class="muted">${esc(FN)} · colours <span class="mana">${ci}</span></div>
          <button class="txt" data-act="mDeckFormat">Change format</button></div></div>`
      : `<div class="row mt8">${d.commanders.map((k) => `<div class="w120" data-act="mOpenDeckCard" data-k="${esc(k)}">${deckFan(k, M.db.cardOf(k), 1)}</div>`).join("")}
        <div class="grow"><div class="muted">Commander${d.commanders.length > 1 ? "s" : ""} · identity <span class="mana">${ci}</span></div>
          <button class="txt" data-act="mPickCommander">${d.commanders.length ? "Change commander" : "Choose a commander"}</button><br>
          ${cmd.length === 1 && wantsPartner(cmd[0]) ? `<button class="txt" data-act="mPickPartner">+ Add partner or background</button>` : ""}
          <button class="txt" data-act="mDeckFormat">Change format</button></div></div>`}
      ${tiles([{ label: "Cards", value: `${size}/${six ? "60+" : 100}`, cls: (six ? size >= 60 : size === 100) ? "" : "warn" },
        miss ? { label: "Missing ›", value: String(miss), cls: "bad", act: "mShowMissing" } : { label: "Owned", value: String(size - miss), cls: "ok" },
        { label: "Value", value: totalText(tEur, tUsd, "~"), wide: true }])}
      <div class="row wrap mt6">${six ? `<span class="muted">Sideboard ${sideRows.reduce((a, x) => a + x.n, 0)}/15</span>` : ""}<span class="grow"></span><button class="btn sec" data-act="addMissing">+ Add to collection</button></div>
      ${issues.length ? `<div class="issues">${issues.slice(0, 25).map((i) => "⚠ " + esc(i)).join("<br>")}${issues.length > 25 ? `<br>…and ${issues.length - 25} more` : ""}</div>` : `<p class="ok">✓ Follows the ${esc(FN)} rules.</p>`}
      <p class="stat">${DECK_GROUPS.filter((g) => types[g]).map((g) => `${g === "Sorcery" ? "Sorceries" : g + "s"} ${types[g]}`).join(" · ") || "No cards yet"}</p>
      <div class="muted">Mana curve (non-land cards)</div>
      <div class="curve">${curve.map((n, i) => `<div>${n || ""}<div class="bar" data-h="${Math.round((n / max) * 80)}"></div>${i === 7 ? "7+" : i}</div>`).join("")}</div>
      <div class="row wrap mseg"><div class="seg"><button class="${S.prefs.mVisual ? "" : "on"}" data-act="mDeckVisual" data-v="0">List</button><button class="${S.prefs.mVisual ? "on" : ""}" data-act="mDeckVisual" data-v="1">Visual</button></div>
        ${ICON.bling}${priceSwitch()}<span class="grow"></span><button class="txt" data-act="mDeckAdd">+ Add cards</button></div>
      ${S.prefs.mVisual ? groups.map(([g, r]) => `<h3>${g === "Sorcery" ? "Sorceries" : g === "Other" ? "Other" : g + "s"} (${r.reduce((a, x) => a + x.n, 0)})</h3>
        <div class="spoiler">${r.map(({ k, n, c }) => { const m = missOf.get(c.i) || 0; return `<div data-act="mOpenDeckCard" data-k="${esc(k)}"><div class="rel">${deckFan(k, c, n)}${n > 1 ? `<span class="mqty">x${n}</span>` : ""}${slotBadge(k)}</div>${m ? `<div class="bad stat">missing ${m}</div>` : ""}</div>`; }).join("")}</div>`).join("") || `<p class="muted">No cards yet.</p>` :
      groups.map(([g, r]) => `<h3>${g === "Sorcery" ? "Sorceries" : g === "Other" ? "Other" : g + "s"} (${r.reduce((a, x) => a + x.n, 0)})</h3>${r.map((x) => row(x, false)).join("")}`).join("") || `<p class="muted">No cards yet. Use + Add cards, or import a list from the Decks tab.</p>`}
      ${six ? `<div class="row mt10"><h3 class="grow">Sideboard (${sideRows.reduce((a, x) => a + x.n, 0)})</h3><button class="txt" data-act="mDeckAdd" data-side="1">+ Add</button></div>
        ${sideRows.map((x) => row(x, true)).join("")}` : ""}`;
  }

  /** Versions of a card you own (any binder), best first: etched and foil before normal, then newest set. */
  function ownedVersions(c) {
    const o = ownedMap(M.user), rank = { e: 0, f: 1, n: 2 };
    return Object.keys(o).filter((id) => M.db.cardOf(id)?.i === c.i)
      .sort((a, b) => rank[parseSlot(a).finish] - rank[parseSlot(b).finish] || (M.db.set.get(parseSlot(b).set)?.order || 0) - (M.db.set.get(parseSlot(a).set)?.order || 0));
  }
  /** A deck card as a fan: the versions you own (up to 3, best in front), or the deck's own version when you own none. */
  function deckFan(k, c, n) {
    const vs = c ? ownedVersions(c) : [];
    need(vs.length ? vs.slice(0, 3) : [k]);
    if (!vs.length) return slotImg(k);
    const shown = vs.slice(0, 3);
    return `<div class="fan mfan">${shown.map((id, i) => `<div class="${i === 0 ? "front" : `c${i + 1}`}">${slotImg(id)}</div>`).reverse().join("")}</div>`;
  }

  /** Card search for a deck: commanders, partners, or cards in the commander's colours. */
  /** Magic cards as Moxfield's collection CSV (its header; Edition is the set code, Foil is "foil", "etched" or blank). Same versions are added up. */
  /** One Magic printing as a download row (set code, collector number, finish, Cardmarket EUR). */
  function mtgRow(id, qty, section) {
    const c = M.db.cardOf(id); if (!c) return null;
    const p = parseSlot(id), [e] = M.db.price(id);
    return { qty, name: c.name, cm: c.name.split(" // ")[0], set: p.set ? p.set.toUpperCase() : "", number: p.num || "", finish: FINISH_NAMES[p.finish] || "Normal", price: e, section };
  }
  function moxCsv(binders) {
    const n = new Map();
    for (const b of binders) for (const sl of b.slots) if (M.db.cardOf(sl.id)) n.set(sl.id, (n.get(sl.id) || 0) + sl.qty);
    const rows = [...n].map(([id, q]) => { const c = M.db.cardOf(id), p = parseSlot(id); return [q, 0, c.name, p.set, "Near Mint", "English", p.finish === "f" ? "foil" : p.finish === "e" ? "etched" : "", "", "", p.num, "False", "False", ""]; })
      .sort((a, b) => String(a[2]).localeCompare(String(b[2])));
    return toCsv(["Count", "Tradelist Count", "Name", "Edition", "Condition", "Language", "Foil", "Tags", "Last Modified", "Collector Number", "Alter", "Proxy", "Purchase Price"], rows);
  }

  function modalPick(m) {
    const q = (m.q || "").trim().toLowerCase();
    const d = M.user.decks.find((x) => x.id === m.deckId);
    const ci = d ? deckIdentity(d, M.db) : new Set();
    const first = d && M.db.cardOf(d.commanders[0]);
    const fmt = mtgFormat(d || m), six = MTG_FORMATS[fmt].sixty;
    const ok = (c) => {
      if (!M.db.legalIn(c, fmt)) return false;
      if (six) return true;
      if (m.mode === "commander") return isCommander(c);
      if (m.mode === "partner") return first && canPair(first, c);
      return [...c.ci].every((x) => ci.has(x));
    };
    let list = [];
    if (q || m.mode === "partner") {
      const rank = (c) => (c.lname === q ? 0 : c.lname.startsWith(q) ? 1 : c.lname.includes(q) ? 2 : 3);
      list = M.db.byName.filter((c) => ok(c) && (!q || c.lname.includes(q) || c.ltype.includes(q) || (m.mode === "add" && c.ltext.includes(q)))).slice(0, 400)
        .map((c) => [rank(c), c]).sort((a, b) => a[0] - b[0]).slice(0, 60).map((x) => x[1]);
    }
    const title = m.side ? "Add to sideboard" : { commander: "Choose a commander", partner: "Add a partner or background", add: "Add cards" }[m.mode];
    const hint = six ? `Only cards legal in ${esc(MTG_FORMATS[fmt].name)}. Tap a card to add one; up to 4 of each, except basic lands.` : m.mode === "add" ? `Only cards legal in Commander and inside the deck's colours (${ci.size ? `<span class="mana">${sym([...ci].map((x) => `{${x}}`).join(""))}</span>` : "colourless"}). Tap a card to add one.` : m.mode === "partner" ? "Only cards that can pair with your commander." : "Legendary creatures and cards that say they can be your commander.";
    return `<h2>${title}</h2><p class="muted">${hint}</p>
      <input type="search" id="mPickQ" placeholder="Search name or type" value="${esc(m.q || "")}" data-input="mPickQ" autocomplete="off">
      <div class="mt8">${list.map((c) => `<div class="drow" data-act="mPickGo" data-c="${c.i}"><span class="mana w110">${sym(c.cost)}</span><span class="nm">${esc(c.name)} <span class="set">${esc(c.type)}</span></span></div>`).join("") || (q || m.mode === "partner" ? `<p class="muted">No cards found.</p>` : "")}</div>
      <div class="actions"><button class="btn sec" data-act="closeModal">Done</button></div>`;
  }

  function modalDeckImport(m) {
    const r = m.result;
    const names = r ? r.commanders.map((k) => M.db.cardOf(k)?.name).filter(Boolean) : [];
    const count = r ? r.commanders.length + Object.values(r.cards).reduce((a, n) => a + n, 0) : 0;
    return `<h2>Import a deck</h2>
      ${x.importTiles(m, "mDeckFile", ".txt,.dek,.json,.csv,text/plain,application/json", true)}
      ${x.pasteOpen(m, true) ? `<div class="mt8"><textarea id="importText" placeholder="Commander&#10;1 Atraxa, Praetors' Voice&#10;&#10;Deck&#10;1 Sol Ring&#10;…">${esc(m.paste || "")}</textarea>
        <p class="small muted mt6">Paste a deck list or choose a file: Moxfield or Archidekt exports, "1 Sol Ring" or "1 Sol Ring (C21) 263" lines, JSON, or The Collector's own .txt, .csv and .json downloads (these keep the format and sideboard). Put the commander under a "Commander" line, or tag it [Commander]; you can also choose it after importing.</p>
        <button class="btn sec mt6" data-act="mDeckRead">Read the list</button></div>` : ""}
            ${x.linkBox(m, "mtg", "importText", "mDeckRead")}
      ${m.error ? `<p class="bad">${esc(m.error)}</p>` : ""}
      ${r ? `<div class="panel mt8"><b>${plural(count, "card")}</b> · commander: ${names.length ? esc(names.join(" + ")) : `<span class="warn">none found (choose it after importing)</span>`}
          ${r.unmatched.length ? `<div class="small mt6 bad">Not found (skipped): ${r.unmatched.slice(0, 40).map((u) => esc(u.label) + (u.count > 1 ? ` ×${u.count}` : "")).join(", ")}</div>` : ""}</div>
        <input type="text" id="deckName" maxlength="60" value="${esc(m.name || r.name || names[0] || "Imported deck")}" class="mt8">
        <div class="actions"><button class="btn sec" data-act="closeModal">Cancel</button><button class="btn" data-act="mDeckImportGo">Create deck</button></div>`
      : `<div class="actions"><button class="btn sec" data-act="closeModal">Cancel</button></div>`}`;
  }

  /** [slot id, copies] to add for a deck: every card, or only what you don't own yet (same version and finish as the deck). */
  function addDeckList(d, only) {
    const own = ownedByCard(M.user, M.db), out = [];
    const all = [...d.commanders.map((k) => [k, 1]), ...Object.entries(d.cards), ...Object.entries(isSixty(d) ? d.side || {} : {})];
    const left = new Map();
    for (const [k, n] of all) {
      const c = M.db.cardOf(k); if (!c) continue;
      if (only === "all") { out.push([k, n]); continue; }
      if (!left.has(c.i)) left.set(c.i, own.get(c.i) || 0);
      const have = left.get(c.i), take = Math.max(0, n - have);
      left.set(c.i, Math.max(0, have - n));
      if (take) out.push([k, take]);
    }
    return out;
  }
  /** A deck's cards for "+ Add to collection": what you don't own yet, or every card in the versions the deck uses. */
  const missing = (id, all) => {
    const d = M.user.decks.find((y) => y.id === id), by = new Map();
    for (const [k, n] of addDeckList(d, all ? "all" : "missing")) by.set(k, (by.get(k) || 0) + n);
    return { user: M.user, target, name: d.name, need: [...by].map(([key, n]) => { const p = parseSlot(key); return { key, n, name: M.db.cardOf(key)?.name || key, line: `${p.set.toUpperCase()} ${p.num}${p.finish === "n" ? "" : " " + FINISH_NAMES[p.finish]}` }; }) };
  };
  async function addMissing(id, bid, all) {
    const w = missing(id, all), made = bid === "new" && { id: newId(), name: w.name, trade: false, sort: "COLOR", slots: [] }, own = made || ensureBinder();
    let user = made ? { ...M.user, binders: [...M.user.binders, made] } : M.user;
    const b = made || user.binders.find((y) => y.id === bid) || own;
    for (const y of w.need) user = addToBinder(user, b.id, y.key, y.n, M.db);
    await commit(user, "add deck to collection");
    return b;
  }
  /** "Bling up" and the Shop's "Bling to get" (js/bling.js). The looks of versions whose set isn't loaded come with the price list. */
  const bling = blingSide({
    game: "mtg", db: () => M.db, own: () => ownedMap(M.user), pic: (k) => { need([k]); return slotImg(k); }, ready: () => allPrices(),
    parts: (d) => (isSixty(d) ? PARTS.mtg : { ...PARTS.mtg, maps: ["cards"] }),
    versions: (c) => M.db.versionsOf(c), about: (k) => ({ version: M.db.lookOf(k), finish: parseSlot(k).finish }),
    short: (k) => { const f = parseSlot(k).finish, v = M.db.lookOf(k); return [v || (f === "n" ? "Regular" : ""), f === "n" ? "" : FINISH_NAMES[f]].filter(Boolean).join(" · "); },
    where: (k) => { const p = parseSlot(k); return `${M.db.set.get(p.set)?.name || p.set} ${p.num}`; },
    save: (d) => commit({ ...M.user, decks: M.user.decks.map((y) => (y.id === d.id ? d : y)) }, "bling up"), deck: () => deck(),
  });

  function modalMissing(m) {
    const d = M.user.decks.find((x) => x.id === m.deckId);
    const list = deckNeedsMtg(d, M.db, ownedByCard(M.user, M.db)).filter((x) => x.missing).sort((a, b) => a.c.name.localeCompare(b.c.name));
    return `<h2>Missing cards (${list.reduce((a, x) => a + x.missing, 0)})</h2><p class="muted">Any printing or finish you own counts.</p>
      ${list.map((x) => `<div class="drow"><b class="bad">${x.missing}x</b><span class="nm" data-act="mOpenDeckCard" data-k="${esc(x.key)}">${esc(x.c.name)}</span></div>`).join("")}
      <div class="actions"><button class="btn sec" data-act="mCopyMissing">Copy as list</button><button class="btn sec" data-act="addMissing">Add missing to a binder</button><button class="btn" data-act="closeModal">Close</button></div>`;
  }


  // ---------------------------------------------------------- shop

  function tabShop() {
    if (!M.shop) M.shop = new Set(M.user.decks.map((d) => d.id));
    const decks = M.user.decks.filter((d) => M.shop.has(d.id));
    const needs = shopNeeds(decks, M.db, ownedByCard(M.user, M.db));
    need(needs.map((x) => x.key));
    return `<h2>Shopping list</h2><p class="muted">Cards missing to build all selected decks at the same time. Any printing or finish you own counts.</p>
      ${M.user.decks.length ? `<div class="chips">${M.user.decks.map((d) => `<button class="chip ${M.shop.has(d.id) ? "on" : ""}" data-act="mShopDeck" data-id="${d.id}">${esc(d.name)}</button>`).join("")}</div>` : `<p class="muted">No decks yet. Make one in the Decks tab.</p>`}
      ${shopPanel("mtg", { count: plural(needs.reduce((a, y) => a + y.missing, 0), "card"), total: bothTotals(needs.map((y) => ({ n: y.missing, price: M.db.price(y.key) })), money), prices: "Prices of the printing each deck uses (Cardmarket € and TCGplayer $).", copy: "mCopyWants", none: !needs.length })}
      ${needs.map((x) => `<div class="drow"><b class="bad">${x.missing}x</b><span class="nm" data-act="mOpenDeckCard" data-k="${esc(x.key)}">${esc(x.c.name)}<br><span class="set">own ${x.owned} of ${x.n}</span></span>${priceCell(M.db.price(x.key), money)}</div>`).join("") || (decks.length ? `<p class="ok">You own everything these decks need.</p>` : "")}
      ${blingPanel(bling.toGet(decks).map(({ key, n }) => ({ n, name: M.db.cardOf(key).name, line: `${bling.short(key)} · ${bling.where(key)}`, price: M.db.price(key), attrs: `data-act="mOpenDeckCard" data-k="${esc(key)}"` })), { esc, money, plural })}`;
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
    return `<div class="row mt6"><button class="icon" data-act="back" aria-label="Back"><svg class="ic" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 12H5"/><path d="M11.5 18.5L5 12l6.5-6.5"/></svg></button><h2 class="m0">Magic backup &amp; restore</h2></div>
      <div class="panel"><h3 class="mt0">Export backup</h3>
        <p class="muted">Saves your Magic binders and decks to one file (the Star Wars data has its own backup on the SWU side). Add a password to encrypt it (AES-256). Without the password the file can't be opened, so keep it safe.</p>
        <input type="password" id="pw1" placeholder="Password (optional)" autocomplete="new-password" data-input="pw">
        <input type="password" id="pw2" placeholder="Password again" autocomplete="new-password" data-input="pw" class="mt6">
        <p class="muted" id="pwmsg"></p>
        <button class="btn" data-act="mExport" id="expbtn">Export backup</button></div>
      <div class="panel"><h3 class="mt0">Import backup</h3>
        <p class="muted">Replaces your Magic binders and decks with the backup. Your current Magic data is kept as an earlier version first.</p>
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
    if (M.err) return `<div class="loading"><p>${esc(M.err)}</p><button class="btn" data-act="retryLoad">Try again</button></div>`;
    if (!M.db || !M.user) { load(); return `<p class="loading">Loading Magic cards…</p>`; }
    if (S.view) return ({ binder: viewBinder, backup: viewBackup, deck: viewDeck }[S.view.type] || tabCards)();
    return ({ cards: tabCards, binders: tabBinders, decks: tabDecks, shop: tabShop }[S.tab] || tabCards)();
  }

  function readImport(text, file) {
    x.nameImport(S.modal, text, file);
    try { S.modal.result = importMtgCollection(text, M.db, parseCsv); S.modal.error = null; }
    catch (e) { S.modal.result = null; S.modal.error = e.message; }
    renderModal();
  }

  /** A starting deck, read from its list. */
  function starterDeck(s) {
    const r = importMtgDeck(s.list, M.db, parseCsv);
    return { id: newId(), name: s.name, format: s.format, commanders: r.commanders, cards: r.cards, ...(MTG_FORMATS[s.format].sixty ? { side: r.side } : {}) };
  }
  /** First visit: pick starting decks, and whether you own their cards. */
  function modalWelcome(m) {
    if (!M.db || !M.user) return x.startersLoading(m, MTG_STARTERS, "m", "Magic", M.err, MTG_FORMATS);
    const rows = MTG_STARTERS.map((s) => { const r = importMtgDeck(s.list, M.db, parseCsv); return { s, r, n: r.commanders.length + Object.values(r.cards).reduce((a, n) => a + n, 0) }; });
    const face = (r) => r.commanders[0] || Object.keys(r.cards).find((k) => !M.db.cardOf(k)?.land) || Object.keys(r.cards)[0];
    need(rows.map(({ r }) => face(r)));
    return `<h2>Starting decks</h2>
      <p class="muted">Want to begin with some ready-made Magic decks? You can also add them later from Decks, + New deck, Starting decks.</p>
      ${byFormat(rows, MTG_FORMATS, ({ s, r, n }) => `<label class="pick"><input type="checkbox" data-act="mWelcomePick" data-id="${esc(s.id)}" ${m.chosen.has(s.id) ? "checked" : ""}>
        <div class="lead">${slotImg(face(r))}</div>
        <div class="grow"><b>${esc(s.name)}</b><div class="muted">${plural(n, "card")}${Object.keys(r.side).length ? ` + ${Object.values(r.side).reduce((a, k) => a + k, 0)} side` : ""}</div></div></label>`, (y) => y.s)}
      <label class="switch"><input type="checkbox" data-act="mWelcomeOwned" ${m.owned && m.chosen.size ? "checked" : ""} ${m.chosen.size ? "" : "disabled"}>
        <span><b>I own these cards</b><br><span class="muted">Adds the chosen decks' cards to your collection. Leave off to see what's missing.</span></span></label>
      <div class="actions"><button class="btn sec" data-act="closeModal">Not now</button><button class="btn" data-act="mWelcomeGo" ${m.chosen.size ? "" : "disabled"}>${m.chosen.size ? `Add ${plural(m.chosen.size, "deck")}` : "Pick decks above"}</button></div>`;
  }
  const modals = {
    mWelcome: modalWelcome,
    mPick: modalPick,
    mDeckImport: modalDeckImport,
    mMissing: modalMissing,
    mImport: (m) => importModal(m, "Magic", "mImportFile", "mImportPaste", "mImportTarget", "mImportGo", M.user.binders,
      "CSV (ManaBox, Deckbox, Moxfield and similar: Name, Set code, Collector number, Quantity, Foil), JSON (a list of name, set, collector_number, quantity, foil), The Collector's own .txt, .csv and .json downloads, or a text list like \"1 Sol Ring\" or \"1 Sol Ring (C21) 263 *F*\"."),
    mDetail: modalDetail,
    mQuickAdd: modalQuick,
    mBackupPreview: (m) => `<h2>Replace your Magic data?</h2><p>The backup has ${m.s.binders} binders with ${plural(m.s.cards, "card")}, and ${m.s.decks} decks.</p>
      <p class="muted">Now you have ${M.user.binders.length} binders and ${M.user.decks.length} decks. They'll be kept as an earlier version you can restore.</p>
      ${m.s.unknown ? `<p class="warn">${plural(m.s.unknown, "card")} aren't in the card data yet; they'll show once the data has them.</p>` : ""}
      <div class="actions"><button class="btn sec" data-act="closeModal">Cancel</button><button class="btn" data-act="mBackupReplace">Replace</button></div>`,
  };

  const binder = () => M.user.binders.find((b) => b.id === S.view?.id);
  const editBinder = (id, fn) => commit({ ...M.user, binders: M.user.binders.map((b) => (b.id === id ? (() => { const n = fn(b); return { ...n, slots: sortSlots(n.slots, n.sort, M.db) }; })() : b)) });

  function readDeck(text) {
    try { S.modal.result = importMtgDeck(text, M.db, parseCsv); S.modal.error = null; }
    catch (e) { S.modal.result = null; S.modal.error = e.message; }
    renderModal();
  }

  const actions = {
    // decks
    mDeckFilters: () => { M.dq.filters = !M.dq.filters; render(); },
    mDeckStatus: (el) => { M.dq.status = M.dq.status === el.dataset.k ? null : el.dataset.k; render(); },
    mDeckTag: (el) => { const t = M.dq.tags, k = el.dataset.k; t.has(k) ? t.delete(k) : t.add(k); render(); },
    mNewDeckMenu: (el) => openMenu(S.menu?.anchor || el, [["New Commander deck", "mNewDeck"], ["New 60-card deck ›", "mNewSixtyMenu"], ["Starting decks ›", "mStarterMenu"], ["Import a deck list", "mDeckImportOpen"]]),
    mStarterMenu: () => openMenu(S.menu.anchor, [["‹ Back", "mNewDeckMenu"], ...MTG_STARTERS.map((s) => [s.name, "mStarter", `data-id="${s.id}"`])]),
    mStarter: (el) => {
      closeMenu();
      const s = MTG_STARTERS.find((y) => y.id === el.dataset.id); if (!s) return;
      // the same starting deck again: ask first, so a double tap doesn't make a second copy
      if (M.user.decks.some((d) => d.name === s.name)) { S.modal = { kind: "confirm", title: `Add ${s.name} again?`, text: "You already have this deck. Adding it again makes a second copy.", yes: "Add again", then: "mStarterGo", sid: s.id }; renderModal(); return; }
      confirms.mStarterGo({ sid: s.id });
    },
    mWelcomePick: (el) => { const c = S.modal.chosen, id = el.dataset.id; c.has(id) ? c.delete(id) : c.add(id); renderModal(); },
    mWelcomeOwned: () => { S.modal.owned = !S.modal.owned; renderModal(); },
    mWelcomeGo: async () => {
      const m = S.modal; if (!m.chosen.size) return;
      closeModal();
      const b = ensureBinder(); // may make the first binder, so it comes before the copy below
      let user = { ...M.user, decks: [...M.user.decks] }, added = 0;
      for (const s of MTG_STARTERS.filter((y) => m.chosen.has(y.id))) {
        const d = starterDeck(s);
        user.decks.push(d);
        if (m.owned) for (const [k, n] of [...d.commanders.map((c) => [c, 1]), ...Object.entries(d.cards), ...Object.entries(d.side || {})]) { user = addToBinder(user, b.id, k, n, M.db); added += n; }
      }
      await commit(user, "add starting decks");
      toast(`Added ${plural(m.chosen.size, "deck")}${added ? ` and ${plural(added, "card")} to ${b.name}` : ""}.`);
    },
    mNewSixtyMenu: () => openMenu(S.menu.anchor, [["‹ Back", "mNewDeckMenu"], ...Object.entries(MTG_FORMATS).filter(([, f]) => f.sixty).map(([k, f]) => [f.name, "mNewSixty", `data-f="${k}"`])]),
    mNewSixty: async (el) => {
      closeMenu(); const f = el.dataset.f; if (!MTG_FORMATS[f]?.sixty) return;
      const d = { id: newId(), name: `${MTG_FORMATS[f].name} deck`, format: f, commanders: [], cards: {}, side: {} };
      await commit({ ...M.user, decks: [d, ...M.user.decks] });
      S.view = { type: "deck", id: d.id }; render();
    },
    mDeckFormat: (el) => formatMenu(el, "mDeckMenu", Object.entries(MTG_FORMATS).map(([k, f]) => [(mtgFormat(deck()) === k ? "✓ " : "") + f.name, "mSetFormat", `data-f="${k}"`])),
    mSetFormat: (el) => {
      closeMenu(); const f = el.dataset.f; if (!MTG_FORMATS[f]) return;
      // a commander moves into the main deck when the deck becomes a 60-card deck
      editDeck(S.view.id, (x) => {
        if (!MTG_FORMATS[f].sixty) return { ...x, format: f };
        const cards = { ...x.cards }; for (const k of x.commanders) cards[k] = (cards[k] || 0) + 1;
        return { ...x, format: f, commanders: [], cards, side: x.side || {} };
      });
    },
    mNewDeck: () => { closeMenu(); S.modal = { kind: "mPick", mode: "commander", q: "", create: true }; renderModal(); $("#mPickQ")?.focus(); },
    mDeckImportOpen: () => { closeMenu(); S.modal = { kind: "mDeckImport" }; renderModal(); $("#importText")?.focus(); },
    mDeckRead: () => { S.modal.paste = $("#importText").value; readDeck(S.modal.paste); },
    mDeckImportGo: async () => {
      const r = S.modal.result, name = ($("#deckName")?.value || "").trim() || "Imported deck";
      const sixty = r.format && MTG_FORMATS[r.format]?.sixty;
      const cards = { ...r.cards }; if (sixty) for (const k of r.commanders) cards[k] = (cards[k] || 0) + 1;
      const d = sixty ? { id: newId(), name: name.slice(0, 60), format: r.format, commanders: [], cards, side: r.side || {} }
        : { id: newId(), name: name.slice(0, 60), format: "commander", commanders: r.commanders, cards: r.cards, ...(Object.keys(r.side || {}).length ? { side: r.side } : {}) };
      closeModal();
      await commit({ ...M.user, decks: [d, ...M.user.decks] }, "import deck");
      S.view = { type: "deck", id: d.id }; render();
    },
    mOpenDeck: (el) => { S.view = { type: "deck", id: Number(el.dataset.id) }; render(); },
    mOpenDeckCard: (el) => {
      const k = el.dataset.k, c = M.db.cardOf(k); if (!c) return;
      const ps = parseSlot(k);
      S.modal = { kind: "mDetail", c: c.i, key: ps.key, finish: ps.finish, deckKey: k, binderId: target()?.id }; renderModal();
    },
    mPickCommander: () => { S.modal = { kind: "mPick", mode: "commander", q: "", deckId: S.view.id }; renderModal(); $("#mPickQ")?.focus(); },
    mPickPartner: () => { S.modal = { kind: "mPick", mode: "partner", q: "", deckId: S.view.id }; renderModal(); },
    mDeckAdd: (el) => { S.modal = { kind: "mPick", mode: "add", q: "", deckId: S.view.id, side: el?.dataset?.side === "1" }; renderModal(); $("#mPickQ")?.focus(); },
    mPickGo: async (el) => {
      const m = S.modal, c = M.db.cards[Number(el.dataset.c)], k = c.def || c.keys[0];
      if (m.create) {
        const d = { id: newId(), name: c.name.split(",")[0].slice(0, 60), format: "commander", commanders: [k], cards: {} };
        closeModal(); await commit({ ...M.user, decks: [d, ...M.user.decks] });
        S.view = { type: "deck", id: d.id }; render(); return;
      }
      const id = m.deckId;
      if (m.mode === "commander") { closeModal(); await editDeck(id, (d) => ({ ...d, commanders: [k, ...d.commanders.slice(1)] })); return; }
      if (m.mode === "partner") { closeModal(); await editDeck(id, (d) => ({ ...d, commanders: [d.commanders[0], k] })); return; }
      const d = M.user.decks.find((x) => x.id === id), six = isSixty(d), key = m.side && six ? "side" : "cards";
      const have = Object.entries(d[key] || {}).find(([kk]) => M.db.cardOf(kk)?.i === c.i);
      const total = [...Object.entries(d.cards), ...Object.entries(six ? d.side || {} : {})].filter(([kk]) => M.db.cardOf(kk)?.i === c.i).reduce((a, [, n]) => a + n, 0);
      if (total >= copiesFor(d, c)) { toast(copiesFor(d, c) === 1 ? `${c.name} is already in the deck` : `At most ${copiesFor(d, c)} of ${c.name}`); return; }
      await editDeck(id, (x) => ({ ...x, [key]: { ...(x[key] || {}), [have ? have[0] : k]: (have ? have[1] : 0) + 1 } }));
      const nd = M.user.decks.find((x) => x.id === id);
      toast(`Added ${c.name} (${key === "side" ? `sideboard ${Object.values(nd.side).reduce((a, n) => a + n, 0)}/15` : six ? `${deckSize(nd)}/60` : `${deckSize(nd)}/100`})`);
      renderModal(); $("#mPickQ")?.focus();
    },
    mDeckCount: (el) => {
      const k = el.dataset.k, d = Number(el.dataset.d), key = el.dataset.side === "1" ? "side" : "cards", dk = deck(), c = M.db.cardOf(k);
      if (d > 0 && c && isSixty(dk)) { const total = [...Object.entries(dk.cards), ...Object.entries(dk.side || {})].filter(([kk]) => M.db.cardOf(kk)?.i === c.i).reduce((a, [, n]) => a + n, 0); if (total >= copies60(c)) { toast(`At most ${copies60(c)} of ${c.name}`); return; } }
      editDeck(S.view.id, (x) => { const cards = { ...(x[key] || {}) }; const n = (cards[k] || 0) + d; if (n <= 0) delete cards[k]; else cards[k] = Math.min(99, n); return { ...x, [key]: cards }; });
    },
    mDeckUsePrint: (el) => {
      const from = S.modal.deckKey, to = el.dataset.k;
      S.modal.deckKey = to; S.modal.key = parseSlot(to).key; S.modal.finish = parseSlot(to).finish;
      editDeck(S.view.id, (x) => {
        if (x.commanders.includes(from)) return { ...x, commanders: x.commanders.map((k) => (k === from ? to : k)) };
        const key = !(from in x.cards) && x.side && from in x.side ? "side" : "cards";
        const cards = { ...x[key] }; const n = cards[from] || 1; delete cards[from]; cards[to] = (cards[to] || 0) + n; return { ...x, [key]: cards };
      });
      toast("The deck now uses this version"); renderModal();
    },
    mMakeCommander: () => {
      const k = S.modal.deckKey; closeModal();
      editDeck(S.view.id, (x) => {
        const cards = { ...x.cards }; if (cards[k] > 1) cards[k]--; else delete cards[k];
        const old = x.commanders[0];
        if (old) cards[old] = (cards[old] || 0) + 1; // the previous commander stays in the deck
        return { ...x, commanders: [k, ...x.commanders.slice(1)], cards };
      });
    },
    mDeckRemove: () => {
      const k = S.modal.deckKey; closeModal();
      editDeck(S.view.id, (x) => {
        if (x.commanders.includes(k)) return { ...x, commanders: x.commanders.filter((y) => y !== k) };
        const key = !(k in x.cards) && x.side && k in x.side ? "side" : "cards";
        const cards = { ...x[key] }; delete cards[k]; return { ...x, [key]: cards };
      });
    },
    mShopDeck: (el) => { const id = Number(el.dataset.id); M.shop.has(id) ? M.shop.delete(id) : M.shop.add(id); render(); },
    mCopyWants: () => {
      const needs = shopNeeds(M.user.decks.filter((d) => M.shop.has(d.id)), M.db, ownedByCard(M.user, M.db));
      copy(needs.map((x) => `${x.missing} ${x.c.name.split(" // ")[0]}`).join("\n"), "Wants list copied. The steps are under the buttons.");
    },
    mDeckVisual: (el) => { S.prefs.mVisual = el.dataset.v === "1"; store.setPref("mVisual", S.prefs.mVisual); render(); },
    mShowMissing: () => { S.modal = { kind: "mMissing", deckId: S.view.id }; renderModal(); },
    mCopyMissing: () => {
      const d = M.user.decks.find((x) => x.id === S.modal.deckId);
      const list = deckNeedsMtg(d, M.db, ownedByCard(M.user, M.db)).filter((x) => x.missing);
      copy(list.map((x) => `${x.missing} ${x.c.name}`).join("\n"), "Missing cards copied. In Cardmarket: name a new wants list, open it, then tap Add Deck List and paste.");
    },
    mDeckOffline: () => { closeMenu(); const d = deck(); offline.open(mtgSpec(`mtg:deck:${d.id}`, d.name, [...d.commanders, ...Object.keys(d.cards), ...Object.keys(d.side || {})])); },
    mBinderOffline: () => { closeMenu(); const b = binder(); offline.open(mtgSpec(`mtg:binder:${b.id}`, b.name, b.slots.map((s) => s.id))); },
    mDeckMenu: (el) => openMenu(S.menu?.anchor || el, [["Change format", "mDeckFormat", 'data-from="menu"'], ["Copy deck list (Moxfield, Archidekt)", "mDeckCopy"], ["Download ›", "mDeckDlMenu"], ["Bling up", "blingOpen"], ["Add cards to collection", "addMissing"], ["Save for offline", "mDeckOffline"], ["Rename", "mDeckRename"], ["Delete deck", "mDeckDelete"]]),
    mDeckCopy: () => { closeMenu(); copy(deckText(deck(), M.db), "Deck list copied"); },
    mDeckDownload: () => {
      closeMenu(); const d = deck();
      const url = URL.createObjectURL(new Blob([deckText(d, M.db)], { type: "text/plain" }));
      const a = document.createElement("a"); a.href = url; a.download = `${d.name.replace(/[^\w -]+/g, "").trim() || "deck"}.txt`; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30000); toast("Deck list saved");
    },
    mDeckRename: () => { closeMenu(); S.modal = { kind: "prompt", title: "Rename deck", value: deck().name, then: "mRenameDeck" }; renderModal(); },
    mDeleteDeckNow: (el) => { const d = M.user.decks.find((x) => x.id === Number(el.dataset.id)); if (!d) return; confirms.mDeleteDeck({ id: d.id }); toast(`Deleted ${d.name}. You can undo it from Backup & restore, Earlier versions.`); },
    mDeckDelete: (el) => { closeMenu(); const id = el?.dataset?.id ? Number(el.dataset.id) : S.view?.id; const d = M.user.decks.find((x) => x.id === id); if (!d) return; S.modal = { id, kind: "confirm", title: `Delete ${d.name}?`, text: "You can undo it from Backup & restore, Earlier versions.", yes: "Delete", danger: true, then: "mDeleteDeck" }; renderModal(); },

    mBinderCol: (el) => { const c = S.view.cols || (S.view.cols = []), k = el.dataset.k, i = c.indexOf(k); i < 0 ? c.push(k) : c.splice(i, 1); render(); },
    mColor: (el) => { const s = M.cards.colors, k = el.dataset.k; s.has(k) ? s.delete(k) : s.add(k); M.cards.limit = 60; render(); },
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
    mAll: () => { S.modal.lim = (S.modal.lim || 12) + 60; renderModal(); },
    mPrintOwned: () => { S.modal.pown = !S.modal.pown; renderModal(); },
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

    mNewBinderMenu: (el) => openMenu(S.menu?.anchor || el, [["New binder", "mNewBinder"], ["New wish list", "wishNew"], ["Import collection (CSV, JSON, TXT)", "mImport"], ["Export whole collection ›", "mCollectionDlMenu"]]),
    mCollectionDlMenu: () => openMenu(S.menu.anchor, [["‹ Back", "mNewBinderMenu"], ...downloadItems("mDl", 'data-w="all"', [["Moxfield collection (.csv)", "mCollectionCsv"]])]),
    mBinderDlMenu: () => openMenu(S.menu.anchor, [["‹ Back", "mBinderMenu"], ...downloadItems("mDl", 'data-w="binder"', [["Moxfield collection (.csv)", "mBinderCsv"]])]),
    mDeckDlMenu: () => openMenu(S.menu.anchor, [["‹ Back", "mDeckMenu"], ...downloadItems("mDl", 'data-w="deck"', [["Moxfield or Archidekt list (.txt)", "mDeckDownload"]])]),
    mDl: (el) => {
      closeMenu();
      const f = el.dataset.f, w = el.dataset.w, date = new Date().toLocaleDateString("en-CA");
      if (w === "deck") {
        const d = deck();
        const secs = isSixty(d) ? [["Deck", d.cards], ["Sideboard", d.side]] : [["Commander", Object.fromEntries(d.commanders.map((k) => [k, 1]))], ["Deck", d.cards]];
        return download(...listFile(f, d.name, { game: "Magic: The Gathering", type: "deck", name: d.name, format: MTG_FORMATS[mtgFormat(d)]?.name }, deckRows(secs, mtgRow)));
      }
      const bs = w === "all" ? M.user.binders : [binder()];
      download(...listFile(f, w === "all" ? `magic-collection-${date}` : bs[0].name, { game: "Magic: The Gathering", type: w === "all" ? "collection" : "binder", name: w === "all" ? "Whole collection" : bs[0].name }, binderRows(bs, mtgRow, w === "all")));
    },
    mCollectionCsv: () => { closeMenu(); download(fileName(`magic-collection-${new Date().toLocaleDateString("en-CA")}`, "csv"), moxCsv(M.user.binders), "text/csv"); },
    mBinderCsv: () => { closeMenu(); const b = binder(); download(fileName(b.name, "csv"), moxCsv([b]), "text/csv"); },
    mImport: () => { closeMenu(); S.modal = { kind: "mImport" }; renderModal(); },
    mImportPaste: () => { const t = $("#importText").value; S.modal.paste = t; readImport(t); },
    mImportTarget: (el) => { S.modal.target = el.dataset.id; },
    mImportGo: async () => {
      const m = S.modal, r = m.result, target = m.target ?? "new";
      let user = M.user, bid;
      if (target === "new" || !user.binders.some((b) => String(b.id) === String(target))) {
        const b = { id: newId(), name: x.importName(m, user.binders).used, trade: false, sort: "COLOR", slots: [] };
        user = { ...user, binders: [...user.binders, b] }; bid = b.id;
      } else bid = Number(target);
      for (const [id, n] of Object.entries(r.add)) user = addToBinder(user, bid, id, n, M.db);
      closeModal();
      await commit(user, "import collection");
      x.scanned(m);
      toast(`Imported ${plural(Object.values(r.add).reduce((a, n) => a + n, 0), "card")} into ${user.binders.find((b) => b.id === bid)?.name || "your binder"}`);
    },
    mNewBinder: () => { closeMenu(); S.modal = { kind: "prompt", title: "New binder", value: "", trade: false, yes: "Create", then: "mCreateBinder" }; renderModal(); $("#promptIn")?.focus(); },
    mOpenBinder: (el) => { S.view = { type: "binder", id: Number(el.dataset.id), page: 0 }; S.prefs.mtarget = Number(el.dataset.id); render(); },
    mBinderMenu: (el) => { const b = binder(); openMenu(S.menu?.anchor || el, [[b.trade ? "Unmark trade binder" : "Mark as trade binder", "mBinderTrade"], ["Copy card list", "mBinderCopy"], ["Download ›", "mBinderDlMenu"], ["Save for offline", "mBinderOffline"], ["Cover colour", "mBinderCover"], ["Rename", "mBinderRename"], ["Delete binder", "mBinderDelete"]]); },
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
    mBinderCover: () => { closeMenu(); const b = binder(); S.modal = { kind: "info", title: "Cover colour", html: coverPicker("mSetCover", coverOf(b)) }; renderModal(); },
    mSetCover: (el) => { const c = el.dataset.c; editBinder(S.view.id, (x) => { const n = { ...x }; if (c) n.colour = c; else delete n.colour; return n; }); S.modal = null; renderModal(); },
    mBinderRename: () => { closeMenu(); S.modal = { kind: "prompt", title: "Rename binder", value: binder().name, then: "mRenameBinder" }; renderModal(); },
    mBinderDelete: (el) => { closeMenu(); const id = Number(el?.dataset?.id) || S.view?.id, b = M.user.binders.find((y) => y.id === id); if (!b) return; S.modal = { id, kind: "confirm", title: `Delete ${b.name}?`, text: `The ${plural(b.slots.reduce((a, s) => a + s.qty, 0), "card")} in it will no longer count as owned. You can undo it from Backup & restore, Earlier versions.`, yes: "Delete", danger: true, then: "mDeleteBinder" }; renderModal(); },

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

    mMenu: (el) => openMenu(el, [["Account & sync", "openSync"], ["Backup & restore", "mOpenBackup"], x.liteItem(), ["About and data", "mAbout"]]),
    mOpenBackup: () => { closeMenu(); S.view = { type: "backup" }; render(); fillSnapshots(); },
    mAbout: () => {
      closeMenu();
      S.modal = { kind: "info", title: "About The Collector (Magic)", html: `<p>${esc(FAN_NOTICE)}</p>
        <p class="muted">${plural(M.db.cards.length.toLocaleString(), "card")}, ${M.db.keyCard.size.toLocaleString()} paper printings in ${M.db.sets.length} sets. Card data, images and prices come from Scryfall (prices are from TCGplayer and Cardmarket via Scryfall, updated daily, and may be a day old). Digital-only cards and tokens are left out.</p>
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
    mBackupReplace: async () => { const u = resortAll(S.modal.user); closeModal(); S.view = null; await commit(keepWants(u, M.user), "before import backup"); toast("Backup imported"); },
    mRestoreSnap: (el) => { const s = M.snaps[Number(el.dataset.i)]; S.modal = { kind: "confirm", title: "Restore this version?", text: `Your Magic binders and decks go back to ${store.fmtTime(s.time)}. Your current data is kept as an earlier version first.`, yes: "Restore", then: "mRestoreGo", snap: s }; renderModal(); },
  };

  const prompts = {
    mCreateBinder: (name) => { const b = { id: newId(), name, trade: $("#promptTrade")?.checked || false, sort: "COLOR", slots: [] }; commit({ ...M.user, binders: [...M.user.binders, b] }); },
    mRenameBinder: (name) => editBinder(S.view.id, (b) => ({ ...b, name })),
    mRenameDeck: (name) => editDeck(S.view.id, (d) => ({ ...d, name })),
  };
  const confirms = {
    mStarterGo: async (m) => {
      const s = MTG_STARTERS.find((y) => y.id === m.sid); if (!s) return;
      const d = starterDeck(s);
      await commit({ ...M.user, decks: [d, ...M.user.decks] }, "add starting deck");
      S.view = { type: "deck", id: d.id }; render();
      toast(`Added ${s.name}. ${s.source}.`);
    },
    mDeleteDeck: async (m) => { const id = m.id; if (S.view?.id === id) S.view = null; await commit({ ...M.user, decks: M.user.decks.filter((d) => d.id !== id) }, "delete deck"); },
    mDeleteBinder: async (m) => { const id = m.id; if (S.view?.id === id) S.view = null; await commit({ ...M.user, binders: M.user.binders.filter((b) => b.id !== id) }, "delete binder"); },
    mRestoreGo: async (m) => { try { await commit(keepWants(resortAll(decodeMtg(m.snap.data)), M.user), "before restore"); toast("Restored"); fillSnapshots(); } catch { toast("That version couldn't be read"); } },
  };
  const inputs = {
    mDecksQ: (v) => { M.dq.q = v; x.rerenderKeepFocus(); },
    mPickQ: (v) => { S.modal.q = v; renderModal(); },
    mPrintQ: (v) => { S.modal.pq = v; renderModal(); },
    mCardsQ: (v) => { M.cards.q = v; M.cards.limit = 60; x.rerenderKeepFocus(); },
    mBinderQ: (v) => { S.view.q = v; x.rerenderKeepFocus(); },
    mqSet: (v) => { S.modal.set = v.trim().toLowerCase().slice(0, 8); renderModal(); },
    mqNum: (v) => { S.modal.num = v.trim().slice(0, 8); renderModal(); },
  };
  const changes = {
    mWishFinish: (v) => { S.modal.finish = v; renderModal(); },
    mDeckFile: async (_v, el) => {
      const f = el.files[0]; el.value = "";
      if (!f) return;
      if (f.size > 2e6) { S.modal.error = "That file is too big for a deck list"; renderModal(); return; }
      S.modal.paste = await f.text(); readDeck(S.modal.paste);
    },
    mImportFile: async (_v, el) => {
      const f = el.files[0]; el.value = "";
      if (!f) return;
      if (f.size > 5e6) { S.modal.error = "That file is too big for a collection export"; renderModal(); return; }
      readImport(await f.text(), f.name);
    },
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

  /** For dragging cards between pockets (app.js runs the gesture). */
  function dragCtx() {
    const b = M.user.binders.find((x) => x.id === S.view?.id);
    if (!b) return null;
    return { slots: b.slots, cells: layoutSlots(b.slots, b.sort, M.db),
      apply: (from, to) => commit({ ...M.user, binders: M.user.binders.map((x) => (x.id === b.id ? { ...x, sort: "MANUAL", slots: moveSlot(x.slots, from, to) } : x)) }) };
  }

  /** The binders or decks and how to save a new order, for dragging rows of a list. */
  const listDragCtx = (kind) => ({ rows: M.user[kind], save: (rows) => commit({ ...M.user, [kind]: rows }, null, false) }); // the list already shows the new order

  /** What the scanner needs from Magic (see pictureGame in scan-game.js). A printing's picture and finishes are in its set's file,
   * which loads when the card is first shown. */
  const SCAN = pictureGame({
    db: () => M.db, file: "mtg/hashes.json", list: "scanList-mtg", review: "mImport", name: (id) => M.db.cardOf(id)?.name || "",
    foils: true, reach: 60, rank: (id) => { const s = M.db.set.get(parseSlot(id).set); return s ? s.order + (/^(expansion|core|commander|masters|draft_innovation)$/.test(s.type) ? 1e4 : 0) : 0; }, // a set sold in packs or decks first, then the newest
    pick: (ids, foil) => { const f = M.db.printing(ids[0])?.finishes || "nf"; return slotId(ids[0], foil ? (f.includes("f") ? "f" : f.includes("e") ? "e" : "n") : f.includes("n") ? "n" : f[0]); },
    show: (id) => {
      const { key, set, num, finish } = parseSlot(id), c = M.db.cardOf(key); if (!c) return null;
      if (!M.db.printing(key) && !failed.has(set)) M.db.load(set, fetchJson).then(() => x.scanDraw(), () => failed.add(set));
      return { pic: plainImg(key), name: esc(c.name), line: `${M.db.set.get(set)?.name || set.toUpperCase()} ${num}${finish === "n" ? "" : " · " + FINISH_NAMES[finish]}` };
    },
  });
  const scan = () => M.db && M.user && SCAN;

  /** What the Collection page needs from Magic: every printing, pictures, prices and the action that opens a card. */
  let printsMemo = null;
  const collection = () => M.db && M.user && {
    db: M.db, user: M.user, open: "mOpenSlot", img: slotImg, need, keyOf: (id) => parseSlot(id).key,
    sets: M.db.sets, setOf: (id) => parseSlot(id).set, name: (id) => M.db.cardOf(id)?.name || id, price: (id) => M.db.price(id),
    prints: () => (printsMemo?.db === M.db ? printsMemo.list : (printsMemo = { db: M.db, list: M.db.cards.flatMap((c) => c.keys.map((k) => ({ id: k, set: parseSlot(k).set, card: c.i }))) }).list),
  };
  /** Clears the Cards-tab search and filters and the deck list search, when another game is picked. */
  /** The card page's graded panel: the binder chosen there and which of its slots are this card (see gradedPanel in app.js). */
  function grading() {
    const m = S.modal; if (m?.kind !== "mDetail" || !M.db) return null;
    const c = M.db.cards[m.c]; if (!c) return null;
    const b = M.user.binders.find((y) => y.id === m.binderId) || target(); if (!b) return null;
    return { binder: b, belongs: (id) => M.db.cardOf(id) === c, label: (id) => { const p = M.db.printing(id), f = parseSlot(id).finish; return p ? `${p.setName} ${p.num} · ${FINISH_NAMES[f]}` : id; }, edit: editBinder };
  }
  /** This game's side of the wish lists (js/wish.js). */
  const wish = {
    id: "mtg", user: () => M.user, save: commit, pic: slotImg, price: (id) => M.db.price(id), row: (id, n) => mtgRow(id, n, ""), open: "mOpenSlot", tcg: "Magic: The Gathering", sort: "COLOR",
    about: (id) => { const c = M.db.cardOf(id), p = M.db.printing(id), { set, num, finish } = parseSlot(id); return { name: c?.name || id, line: [p?.setName || M.db.set.get(set)?.name || set, num, finish === "n" ? "" : FINISH_NAMES[finish]].filter(Boolean).join(" · ") }; },
    add: (user, bid, id, n) => addToBinder(user, bid, id, n, M.db), binder: () => target(),
    need: (ids) => need(ids),
  };
  const resetFilters = () => { M.cards = newCards(); M.dq = null; };
  const clearCards = () => { M.cards = newCards(); };
  return { wish, scan, resetFilters, clearCards, cards: () => M.cards, grading, adding, bling, missing, addMissing, priceChanged, deckFilter: () => M.dq, binderList, collection, resortAll, dragCtx, listDragCtx, main, modals, actions, prompts, confirms, inputs, changes, load, reload, refreshDb, retry, key: () => (S.view ? `${S.view.type}:${S.view.id ?? ""}` : S.tab) };
}
