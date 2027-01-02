// The Collector: the search, sort and filter rows of a binder and of the Cards screen, laid out the same in all eight games
// (Ofek's pick, Dec 31; the Cards screen's menus moved into a panel on Jan 2). Each game says which filters it has (filterMenus in its -logic.js) and draws its own colour circles;
// everything else, the order of the rows included, is here. A place that a game doesn't use yet (the scanner's button) takes no
// room, and nothing else moves when it comes. Plain text and rules only, no DOM, so it runs under node for tests.
import { sortMenu, anyFilter } from "./price-sort.js";
import { SEARCH_FIELDS, searchHint } from "./search.js";

const escHtml = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

/**
 * Whether a card fits the menus picked in f. tests: { card: { key: (card, value, db) }, print: { key: (printing, value) } }.
 * prints: the printings that may answer (a card's own on the Cards screen, the one copy in a binder), or a function giving them;
 * set and rarity have to fit the same printing.
 */
export function menusFit(tests, f, card, prints, db) {
  if (!f) return true;
  for (const k in tests.card) if (f[k] && !tests.card[k](card, f[k], db)) return false;
  const on = Object.keys(tests.print).filter((k) => f[k]);
  if (!on.length) return true;
  return (typeof prints === "function" ? prints() : prints).some((p) => p && on.every((k) => tests.print[k](p, f[k])));
}
/** How many menus have something picked. */
export const menusOn = (f) => Object.values(f || {}).filter(Boolean).length;

/** A binder's menus offer only what the binder holds (and what is picked now). slots: [{ card, print }]. */
export function menusFor(menus, tests, slots, f, db) {
  const fits = (k, v) => slots.some(({ card, print }) => (tests.print[k] ? print && tests.print[k](print, v) : tests.card[k](card, v, db)));
  const keep = (k, opts) => opts.filter(([v]) => f?.[k] === v || fits(k, v));
  return menus.map((m) => (m.groups ? { ...m, groups: m.groups.map((g) => ({ ...g, opts: keep(m.k, g.opts) })).filter((g) => g.opts.length) } : { ...m, opts: keep(m.k, m.opts) }));
}

/** One menu. m: { k, label, all, opts: [[value, name]] } or with groups: [{ label, opts }] in place of opts. */
export function menuSelect(m, f, act) {
  const cur = f?.[m.k] || "", opt = ([v, n]) => `<option value="${escHtml(v)}" ${cur === v ? "selected" : ""}>${escHtml(n)}</option>`;
  return `<select data-change="${act}" data-k="${escHtml(m.k)}" aria-label="${escHtml(m.label)}"><option value="">${escHtml(m.all)}</option>${m.groups
    ? m.groups.map((g) => `<optgroup label="${escHtml(g.label)}">${g.opts.map(opt).join("")}</optgroup>`).join("") : m.opts.map(opt).join("")}</select>`;
}
/** A binder's menus, two to a row. */
export const menuGrid = (menus, f, act) => `<div class="fgrid">${menus.map((m) => menuSelect(m, f, act)).join("")}</div>`;

/**
 * A binder's rows: search and + Add cards; sort, prices and Filters; the menus when Filters is open; the colour circles.
 * p: the game's prefix for its own sort and search handlers. menus: a function, called only when the menus show or one is picked.
 */
export function binderControls({ p, view, sorts, sort, price, circles, menus, scan = "" }) {
  const n = menusOn(view.f);
  const sortAct = p ? `${p}BinderSort` : "binderSort", qAct = p ? `${p}BinderQ` : "binderQ";
  return `<div class="bctl"><div class="row"><input type="search" class="grow" placeholder="Search this binder" aria-label="Search this binder" value="${escHtml(view.q || "")}" data-input="${qAct}" autocomplete="off">${scan}<button class="txt" data-act="addCards">+ Add cards</button></div>
      <div class="row"><select data-change="${sortAct}" aria-label="Sort">${Object.entries(sorts).map(([k, name]) => `<option value="${k}" ${sort === k ? "selected" : ""}>${escHtml(name)}</option>`).join("")}</select>${price}<button class="chip flt ${view.fopen || n ? "on" : ""}" data-act="binderFilters" aria-expanded="${!!view.fopen}">Filters${n ? ` ${n}` : ""}</button></div>
      ${view.fopen ? `${menuGrid(menus(), view.f, "binderMenu")}${n ? `<div class="row fclear"><button class="txt" data-act="binderClear">Clear filters</button></div>` : ""}` : ""}</div>
      ${circles}`;
}

const LINES = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 7h16M7 12h10M10 17h4"/></svg>`;
const CROSS = `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M7 7l10 10M17 7L7 17"/></svg>`;

/** What is picked in the Filters panel, as [key, name, one of several]. The search text and the circles are on the screen itself. */
export function pickedFilters({ f, menus, fields = SEARCH_FIELDS, marks }) {
  const name = (m) => (m.groups ? m.groups.flatMap((g) => g.opts) : m.opts).find(([k]) => k === f[m.k])?.[1] || f[m.k];
  const where = f.in && fields.find(([k]) => k === f.in);
  return [
    ...(f.owned ? [["owned", "Owned only"]] : []),
    ...(marks ? f[marks.k].map((v) => [marks.k, v, true]) : []),
    ...menus.filter((m) => f[m.k]).map((m) => [m.k, name(m)]),
    ...(where ? [["in", `Search in: ${where[1]}`]] : []),
  ];
}
/** f without one of them: key k, or the one value v of a key that holds several. */
export function dropFilter(f, k, v) {
  f[k] = v ? f[k].filter((y) => y !== v) : k === "owned" ? false : "";
}

let onScreen = null; // what the Cards screen was last drawn from: the panel over it shows the same filters and count
/**
 * The Cards screen's rows (Ofek's pick, Jan 2: one Filters button, as other apps do it): search and Filters; the colour circles; what
 * is picked in the panel, a tap drops it; the count and the order.
 * hint and qAct: the search box's hint and handler. fields: where it can search. marks: a game's own symbols, { k, label, row (HTML) }.
 */
export function cardsControls(c) {
  onScreen = c;
  const { f, src, hint, qAct, fields, circles, count, note = "" } = c, on = pickedFilters(c);
  return `<div class="filters cctl">
        <div class="row"><input type="search" class="grow" placeholder="${escHtml(searchHint(f.in, hint))}" aria-label="Search cards" value="${escHtml(f.q)}" data-input="${qAct}" autocomplete="off"><button class="chip flt ${on.length ? "on" : ""}" data-act="cardsFilters" aria-haspopup="dialog">${LINES}Filters${on.length ? ` ${on.length}` : ""}</button></div>
        ${circles}
        ${on.length ? `<div class="chips">${on.map(([k, n, one]) => `<button class="chip" data-act="cardsDrop" data-k="${escHtml(k)}" ${one ? `data-v="${escHtml(n)}"` : ""} aria-label="Remove ${escHtml(n)}"><span>${escHtml(n)}</span>${CROSS}</button>`).join("")}</div>` : ""}
        <div class="row cnt"><span class="muted grow">${count}</span>${anyFilter(f) ? `<button class="txt" data-act="cardsClear">Clear</button>` : ""}${sortMenu(f, src)}</div>${note}
      </div>`;
}

/** The panel behind the Cards screen's Filters button, in the same order in every game. Every pick shows at once in the list behind it. */
export function filtersPanel() {
  const { f, price, marks, menus, count, fields = SEARCH_FIELDS } = onScreen;
  const pick = (label, select) => `<label><span class="flabel">${escHtml(label)}</span>${select}</label>`;
  return `<div class="row fhead"><h2 class="grow">Filters</h2>${anyFilter(f) ? `<button class="txt" data-act="cardsClear">Clear all</button>` : ""}</div>
      ${marks ? `<div class="fmarks"><span class="flabel">${escHtml(marks.label)}</span>${marks.row}</div>` : ""}
      <div class="fpairs">${menus.map((m) => pick(m.label, menuSelect(m, f, "cardsMenu"))).join("")}</div>
      <label class="fown"><span class="grow">Only cards I own</span><input type="checkbox" class="sw" data-change="cardsOwned" ${f.owned ? "checked" : ""}></label>
      <div class="fpairs">${pick("Search in", menuSelect({ k: "in", label: "Search in", all: "Everything", opts: fields.slice(1) }, f, "cardsMenu"))}${pick("Prices", price)}</div>
      <div class="fdone"><button class="btn" data-act="closeModal">${/^\d/.test(count) ? `Show ${count}` : "Done"}</button></div>`;
}

/**
 * The cards a search in "+ Add cards" finds, best first: the exact name or number, names starting with it, names containing it, then
 * the rest that fits(card) lets through. num(card): whether the search is that card's number.
 */
export function findCards(cards, q, { fits, num = () => false, limit = 60 }) {
  const rank = (c) => (!q || num(c) || c.lname === q ? 0 : c.lname.startsWith(q) ? 1 : c.lname.includes(q) ? 2 : 3);
  return cards.map((c, i) => [c, i]).filter(([c]) => !q || c.lname.includes(q) || num(c) || fits(c)).map(([c, i]) => [rank(c), i, c]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).slice(0, limit).map((y) => y[2]);
}

/** The "+ Add cards" dialog of a binder: search, then tap a card to open its page, where + next to a printing adds it.
 * rows: [{ act, attrs, name (HTML), line (text), own }]. */
export function addCardsModal({ q, hint, rows, more = "", wish }) {
  return `<h2>Add cards</h2><p class="muted">${wish ? "Tap a card, pick the version you want, then use its Wish list row." : "Tap a card, then + next to the version you have. It goes in this binder."}</p>
      <input type="search" id="addQ" placeholder="${escHtml(hint)}" value="${escHtml(q || "")}" data-input="addQ" autocomplete="off">
      <div class="mt8">${rows.map((r) => `<div class="drow" data-act="addOpen" data-go="${r.act}" ${r.attrs}><span class="nm">${r.name} <span class="set">${escHtml(r.line)}</span></span>${r.own ? `<span class="ok small">own ${r.own}</span>` : ""}</div>`).join("") || `<p class="muted">No cards found.</p>`}</div>
      <div class="actions">${more}<button class="btn sec" data-act="closeModal">Done</button></div>`;
}
/** A chip for each format in a deck list's filters; one at a time, a second tap clears it. */
export const formatChips = (formats, f) => Object.entries(formats).map(([k, v]) => `<button class="chip ${f.fmt === k ? "on" : ""}" data-act="deckFmt" data-k="${k}">${escHtml(v.short || v.name)}</button>`).join("");
