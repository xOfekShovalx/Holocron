// The Collector, wish lists on screen: the same in all eight games. A game gives its side as wish (see WISH in app.js for Star
// Wars): its data, how a card looks and is named, and how to put a card in a binder. What is saved and its rules: wants.js.
import { ICON } from "./icons.js";
import { rowTools } from "./binder-list.js";
import { bothTotals, cmWantsUrl, TCG_ENTRY, TCG_NAME } from "./shop.js";
import { tcgTxt } from "./logic.js";
import { arrived, cmLines, cmParts, wanted, wantMore } from "./wants.js";

const HEART = `<svg class="ic heart" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M12 20s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.2a4.3 4.3 0 0 1 7.5 2.6C19.5 15.4 12 20 12 20z"/></svg>`;
const count = (w) => w.slots.reduce((a, s) => a + s.qty, 0);

export function installWish({ S, esc, money, plural, toast, render, renderModal, closeModal, openMenu, closeMenu, copy, newId, store, totalText, priceTag, back, game }) {
  const lists = () => game()?.user()?.wants || [];
  const listOf = (id) => lists().find((w) => w.id === Number(id));
  const open = () => (S.view?.type === "wish" ? listOf(S.view.id) : null);
  const setLists = (wants, why) => game().save({ ...game().user(), wants }, why);
  const totals = (w) => w.slots.map((s) => ({ n: s.qty, price: game().price(s.id) }));
  const sum = (w, i) => totals(w).reduce((a, y) => a + (y.price[i] || 0) * y.n, 0);
  const need = (ws) => game().need?.(ws.flatMap((w) => w.slots.map((s) => s.id)));
  const rows = (w) => w.slots.map((s) => game().row(s.id, s.qty)).filter(Boolean);

  // ---------------------------------------------------------- the Binders tab

  /** The wish lists under the binders; nothing until there is one. */
  function section() {
    const ws = lists();
    if (!ws.length) return "";
    need(ws);
    return `<h3 class="wlt">Wish lists</h3><div class="wishes">${ws.map((w) => {
      const t = rowTools(w, "wishDelete", esc), n = count(w);
      return `<div class="list-item binder-item wish-item${t.cls}" data-act="wishOpen" data-id="${w.id}" data-list="wants">${t.del}
        <div class="row w120 bfan">${w.slots.slice(0, 3).map((s) => `<div class="grow">${game().pic(s.id)}</div>`).join("")}</div>
        <div class="grow"><div class="t">${esc(w.name)}</div><div class="muted">${n ? `${plural(n, "card")} to buy` : "No cards yet"}</div>${n ? `<div class="ok stat">${totalText(sum(w, 0), sum(w, 1))}</div>` : ""}</div>${t.dots}</div>`;
    }).join("")}</div>`;
  }

  // ---------------------------------------------------------- a card's page

  /** The list a card's page adds to: the one open behind it, else the last one picked, else the first. */
  const target = () => open() || listOf(S.prefs.wishTo) || lists()[0] || null;
  /** The wish list row of a card's page, for the version it shows. finishes: a game's own choice for that version ({ act, cur, opts }). */
  function row(key, finishes) {
    if (!key || !game()?.user()) return "";
    const ws = lists(), w = target(), n = wanted(w, key);
    const where = ws.length > 1 ? `<select data-change="wishTo" aria-label="Wish list">${ws.map((y) => `<option value="${y.id}" ${y === w ? "selected" : ""}>${esc(y.name)}</option>`).join("")}</select>` : `<span class="muted">${w ? esc(w.name) : "Not counted as owned"}</span>`;
    const fin = finishes?.opts.length > 1 ? `<select data-change="${finishes.act}" aria-label="Finish">${finishes.opts.map(([k, t]) => `<option value="${esc(k)}" ${k === finishes.cur ? "selected" : ""}>${esc(t)}</option>`).join("")}</select>` : "";
    const step = (d, label, icon) => `<button data-act="wishStep" data-id="${esc(key)}" data-d="${d}" aria-label="${label}">${icon}</button>`;
    return `<div class="wish">${HEART}<div class="grow"><b>Wish list</b><div class="wpick">${where}${fin}</div></div>${n
      ? `<div class="step">${step(-1, "One less on the wish list", ICON.minus)}<b>${n}</b>${step(1, "One more on the wish list", ICON.plus)}</div>`
      : `<button class="btn sec" data-act="wishStep" data-id="${esc(key)}" data-d="1">Add</button>`}</div>`;
  }

  // ---------------------------------------------------------- an open wish list

  /** The page of a wish list, or null when it isn't there (deleted, or another game's). */
  function view() {
    const w = open(); if (!w) return null;
    need([w]);
    const n = count(w), parts = cmParts(cmLines(rows(w)));
    return `<div class="row mt6">${back}<div class="grow"><h2 class="m0">${esc(w.name)}</h2><div class="muted">Wish list · not counted as owned</div></div>
        <button class="icon" data-act="wishMenu" aria-label="Wish list options">${ICON.more}</button></div>
      <div class="panel"><b>${plural(n, "card")} · ${bothTotals(totals(w), money)}</b>
        <div class="small">Shipping not included.</div>
        ${parts.length > 1 ? `<p class="small">Cardmarket takes 150 lines in one wants list, so this goes in ${parts.length} lists there.</p>${parts.map((_, i) => `<button class="btn wfull mt10" data-act="wishCopy" data-i="${i}">Copy wants list, part ${i + 1}</button>`).join("")}`
          : `<button class="btn wfull mt10" data-act="wishCopy" data-i="0" ${n ? "" : "disabled"}>Copy wants list</button>`}
        <div class="row mt8"><a class="btn sec grow" href="${cmWantsUrl(game().id)}" target="_blank" rel="noopener noreferrer">Cardmarket</a><a class="btn sec grow" href="${TCG_ENTRY}" target="_blank" rel="noopener noreferrer">TCGplayer</a></div>
        <div class="row howrow"><button class="txt" data-act="wishHow">How to paste it</button><span class="grow"></span>${n ? `<button class="txt" data-act="wishGot">My cards arrived</button>` : ""}</div></div>
      <div class="row wlhead"><h3 class="grow">Cards to buy</h3><button class="txt" data-act="addCards">+ Add cards</button></div>
      ${w.slots.map((s) => { const c = game().about(s.id), [e, u] = game().price(s.id); return `<div class="wl" data-act="${game().open}" data-id="${esc(s.id)}"><div class="wlp">${game().pic(s.id)}</div>
        <div class="nm"><b>${esc(c.name)}</b><span class="set">${esc(c.line)}</span></div><div class="wlq"><b>${s.qty}x</b><span>${priceTag(e, u)}${s.qty > 1 && (e ?? u) != null ? " each" : ""}</span></div></div>`; }).join("")
        || `<p class="muted">No cards yet. Tap + Add cards, or open any card and use its Wish list row.</p>`}`;
  }

  const modals = {
    wishHow: () => `<h2>How to paste it</h2>
      <h3>Cardmarket</h3><ol class="small cmsteps"><li>Tap Copy wants list, then Cardmarket.</li><li>Type a short list name and tap Add list.</li><li>Open the new list, tap Add Deck List and paste.</li></ol>
      <p class="small">The list has names, not versions, so Cardmarket offers every version of a card. If you want the one you picked here, choose it there.</p>
      <h3>TCGplayer</h3><ol class="small cmsteps"><li>Tap Copy for TCGplayer below, then TCGplayer.</li><li>Pick ${TCG_NAME[game().id]} under Select Product Line and paste under Items.</li></ol>
      <div class="actions"><button class="btn sec" data-act="wishCopyTcg" ${open()?.slots.length ? "" : "disabled"}>Copy for TCGplayer</button><button class="btn" data-act="closeModal">Close</button></div>`,
    wishGot: (m) => {
      const w = listOf(m.id); if (!w) return `<h2>This wish list is gone</h2><div class="actions"><button class="btn" data-act="closeModal">Close</button></div>`;
      const moving = arrived(w, m.got).reduce((a, [, n]) => a + n, 0), bs = game().user().binders, all = moving === count(w);
      return `<div class="row"><h2 class="grow">Which cards arrived?</h2><button class="txt" data-act="wishGotAll">${all ? "None" : "All"}</button></div>
        ${w.slots.map((s) => { const n = Math.min(s.qty, m.got[s.id] || 0), c = game().about(s.id); return `<div class="wl arr ${n ? "" : "off"}"><div class="wlp">${game().pic(s.id)}</div>
          <div class="nm"><b>${esc(c.name)}</b><span class="set">${n} of ${s.qty} · ${esc(c.line)}</span></div>
          <div class="step"><button data-act="wishGotStep" data-id="${esc(s.id)}" data-d="-1" aria-label="One less" ${n ? "" : "disabled"}>${ICON.minus}</button><b>${n}</b><button data-act="wishGotStep" data-id="${esc(s.id)}" data-d="1" aria-label="One more" ${n < s.qty ? "" : "disabled"}>${ICON.plus}</button></div></div>`; }).join("")}
        <div class="wto"><span class="muted">Put them in</span><select data-change="wishGotTo" aria-label="Binder">${bs.map((b) => `<option value="${b.id}" ${String(b.id) === String(m.to) ? "selected" : ""}>${esc(b.name)}${b.trade ? " (trade)" : ""}</option>`).join("")}<option value="new" ${m.to === "new" ? "selected" : ""}>A new binder</option></select></div>
        <button class="btn wfull mt10" data-act="wishGotGo" ${moving ? "" : "disabled"}>${moving ? `Move ${plural(moving, "card")}` : "Pick the cards above"}</button>`;
    },
  };

  const copyPart = (i) => {
    const ready = game().copyReady?.(); if (ready === false) return;
    const parts = cmParts(cmLines(rows(open()))); if (!parts[i]) return;
    copy(parts[i].join("\n"), `Wants list copied${parts.length > 1 ? `, part ${i + 1} of ${parts.length}` : ""}. Paste it under Add Deck List on Cardmarket.`);
  };
  const actions = {
    wishNew: () => { closeMenu(); S.modal = { kind: "prompt", title: "New wish list", value: "", yes: "Create", then: "wishCreate" }; renderModal(); document.querySelector("#promptIn")?.focus(); },
    wishOpen: (el) => { S.view = { type: "wish", id: Number(el.dataset.id) }; render(); },
    wishMenu: (el) => openMenu(el, [["Rename", "wishRename"], ["Delete wish list", "wishDelete"]]),
    wishRename: () => { closeMenu(); S.modal = { kind: "prompt", title: "Rename wish list", value: open()?.name || "", then: "wishRenameGo" }; renderModal(); },
    wishDelete: (el) => {
      closeMenu();
      const w = listOf(el?.dataset?.id) || open(); if (!w) return;
      S.modal = { kind: "confirm", id: w.id, title: `Delete ${w.name}?`, text: `${count(w) ? `The ${plural(count(w), "card")} on it will be forgotten. ` : ""}Your binders stay as they are. You can undo it from Backup & restore, Earlier versions.`, yes: "Delete", danger: true, then: "wishDeleteGo" }; renderModal();
    },
    wishStep: async (el) => {
      const d = Number(el.dataset.d), user = game().user();
      let w = target();
      if (!w) { if (d < 0) return; w = { id: newId(), name: "Wish list", slots: [] }; await game().save({ ...wantMore({ ...user, wants: [w] }, w.id, el.dataset.id, d) }); toast("Added to your new wish list. It's in Binders."); return; }
      await game().save(wantMore(user, w.id, el.dataset.id, d));
    },
    wishCopy: (el) => copyPart(Number(el.dataset.i) || 0),
    wishCopyTcg: () => { const w = open(); if (w) copy(tcgTxt(game().tcg, rows(w)).trim(), "TCGplayer list copied. Paste it under Items."); },
    wishHow: () => { S.modal = { kind: "wishHow" }; renderModal(); },
    wishGot: () => { const w = open(); if (!w) return; S.modal = { kind: "wishGot", id: w.id, got: {}, to: game().binder()?.id ?? "new" }; renderModal(); },
    wishGotStep: (el) => {
      const m = S.modal, s = listOf(m.id)?.slots.find((y) => y.id === el.dataset.id); if (!s) return;
      m.got[s.id] = Math.max(0, Math.min(s.qty, (m.got[s.id] || 0) + Number(el.dataset.d))); renderModal();
    },
    wishGotAll: () => { const m = S.modal, w = listOf(m.id); if (!w) return; const all = w.slots.every((s) => m.got[s.id] >= s.qty); m.got = all ? {} : Object.fromEntries(w.slots.map((s) => [s.id, s.qty])); renderModal(); },
    wishGotGo: async () => {
      const m = S.modal, w = listOf(m.id), g = game(); if (!w) return;
      const list = arrived(w, m.got); if (!list.length) return;
      let user = g.user(), b = user.binders.find((y) => String(y.id) === String(m.to));
      if (!b) { b = { id: newId(), name: w.name, trade: false, sort: g.sort, slots: [] }; user = { ...user, binders: [...user.binders, b] }; }
      // in one change: the cards go into the binder and off the list, so they are never in both or in neither
      for (const [id, n] of list) user = wantMore(g.add(user, b.id, id, n), w.id, id, -n);
      closeModal();
      await g.save(user, "cards arrived");
      toast(`${plural(list.reduce((a, [, n]) => a + n, 0), "card")} moved to ${b.name}`);
    },
  };
  const prompts = {
    wishCreate: async (name) => { const w = { id: newId(), name: name.slice(0, 60), slots: [] }; await setLists([...lists(), w]); S.view = { type: "wish", id: w.id }; render(); },
    wishRenameGo: (name) => { const id = S.view?.id; return setLists(lists().map((w) => (w.id === id ? { ...w, name: name.slice(0, 60) } : w))); },
  };
  const confirms = {
    wishDeleteGo: async (m) => { if (S.view?.type === "wish" && S.view.id === m.id) S.view = null; await setLists(lists().filter((w) => w.id !== m.id), "delete wish list"); },
  };
  const changes = {
    wishTo: (v) => { S.prefs.wishTo = Number(v); store.setPref("wishTo", Number(v)); renderModal(); },
    wishGotTo: (v) => { S.modal.to = v; },
  };
  return { section, row, view, open, modals, actions, prompts, confirms, changes };
}
