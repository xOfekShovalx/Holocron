// Redrawing a page without its pictures blinking. New HTML brings new <img> elements, and those start out dark and fade in
// even when the browser has the picture. So a picture that is on the page and stays on it is carried over, already drawn.
const PICS = ".cimg, .mimg, .dbg";

/** What makes two card pictures the same: the picture, its look and its labels; not whether it has loaded or already shone. */
function keyOf(el) {
  const img = el.querySelector("img");
  if (!img) return "";
  return [[...el.classList].filter((c) => c !== "ready" && c !== "play").sort().join("."), img.getAttribute("src"), img.getAttribute("alt"), el.textContent].join("|");
}

const TEXT_BOX = "textarea, input:not([type=checkbox]):not([type=radio]):not([type=file])";
/** Fields the app doesn't track itself: what is typed in them lives only in the page. */
const loose = (el) => el.id && (el.type === "password" || !el.dataset.input && !el.dataset.change && el.type !== "file");

/**
 * root.innerHTML = html, except that the box being typed in stays where it is: a new box would close the phone's keyboard and
 * break off the word being typed. Everything around it is replaced. Text in the other fields is kept too, unless the new HTML
 * brings its own (keepText false: a different dialog of the same kind, so only the place to type stays).
 */
export function swap(root, html, keepText = true) {
  const t = document.createElement("template");
  t.innerHTML = html;
  const filled = new Map(keepText ? [...root.querySelectorAll("input, textarea, select")].filter(loose).map((el) => [el.id, el]) : []);
  const box = document.activeElement, mine = box && root.contains(box) && box.matches(TEXT_BOX);
  const find = !mine ? "" : box.id ? "#" + CSS.escape(box.id) : box.dataset.input ? `[data-input="${CSS.escape(box.dataset.input)}"]` : "";
  const twin = find ? t.content.querySelector(find) : null;
  const up = (el, top) => { const out = []; for (; el && el !== top; el = el.parentNode) out.unshift(el); return out; };
  const old = twin ? up(box, root) : [], next = twin ? up(twin, t.content) : [];
  if (twin && twin.type === box.type && old.length === next.length && old.every((el, i) => el.tagName === next[i].tagName)) {
    old.forEach((el, i) => {
      const nw = next[i], sibs = [...nw.parentNode.childNodes], at = sibs.indexOf(nw);
      for (const x of [...el.parentNode.childNodes]) if (x !== el) x.remove();
      el.before(...sibs.slice(0, at)); el.after(...sibs.slice(at + 1));
      if (el === box) {
        const own = loose(box) && keepText && box.defaultValue === twin.defaultValue;
        if (!own && box.value !== twin.value) box.value = twin.value;
        if (box.placeholder !== twin.placeholder) box.placeholder = twin.placeholder;
        return;
      }
      for (const a of [...el.attributes]) if (!nw.hasAttribute(a.name)) el.removeAttribute(a.name);
      for (const a of nw.attributes) if (el.getAttribute(a.name) !== a.value) el.setAttribute(a.name, a.value);
    });
  } else {
    const pos = twin && box.selectionStart;
    root.replaceChildren(t.content);
    if (twin) { twin.focus(); try { twin.setSelectionRange(pos, pos); } catch { /* not a text field */ } }
  }
  for (const [id, was] of filled) {
    const el = root.querySelector("#" + CSS.escape(id));
    if (!el || el === was || el.type !== was.type) continue;
    if (el.type === "checkbox" || el.type === "radio") { if (el.defaultChecked === was.defaultChecked) el.checked = was.checked; }
    else if (el.tagName !== "SELECT" && el.defaultValue === was.defaultValue) el.value = was.value;
  }
}

/** Draws html into root with the loaded pictures that are in both carried over. samePage: the box being typed in stays (swap).
 * Returns how many pictures were kept. */
export function redraw(root, html, samePage = false) {
  const had = new Map();
  for (const el of root.querySelectorAll(PICS)) {
    const img = el.querySelector("img");
    if (!img?.complete || !img.naturalWidth) continue;
    const k = keyOf(el);
    had.set(k, [...(had.get(k) || []), el]);
  }
  // small pictures such as the colour buttons' symbols: the very same tag is the same picture
  const icons = new Map(), small = () => [...root.querySelectorAll("img")].filter((i) => !i.closest(PICS));
  for (const i of small()) if (i.complete && i.naturalWidth) icons.set(i.outerHTML, [...(icons.get(i.outerHTML) || []), i]);
  if (samePage) swap(root, html); else root.innerHTML = html;
  let kept = 0;
  if (had.size) for (const el of root.querySelectorAll(PICS)) {
    const old = had.get(keyOf(el))?.shift();
    if (!old) continue;
    steady(old);
    old.classList.remove("play"); // the foil's shine runs once, not on every redraw
    if (!old.matches(".dbg")) old.classList.add("ready");
    el.replaceWith(old);
    kept++;
  }
  if (icons.size) for (const i of small()) { const old = icons.get(i.outerHTML)?.shift(); if (old) i.replaceWith(old); }
  return kept;
}

/** Pictures about to be moved in the page are drawn with it, not a moment later. */
export function steady(el) {
  for (const img of el.querySelectorAll("img")) img.decoding = "sync";
}

/**
 * Brings the home screen in root up to date from its new HTML (last used game, card counts) and leaves its pictures and logos
 * alone, so they never go dark. False when the two don't hold the same games and pictures: then it has to be drawn anew.
 */
export function patchHome(root, html) {
  const t = document.createElement("template");
  t.innerHTML = html;
  const now = [...root.querySelectorAll(".home-tile")], next = [...t.content.querySelectorAll(".home-tile")];
  const same = (el) => [el.dataset.g, ...[...el.querySelectorAll("img")].map((i) => i.getAttribute("src"))].join("|");
  if (!now.length || now.length !== next.length || next.some((n, i) => same(n) !== same(now[i]))) return false;
  const words = (el) => [...el.querySelector(".home-cap").children].filter((x) => !x.classList.contains("home-logo"));
  const text = (els) => els.map((x) => x.outerHTML).join("");
  next.forEach((n, i) => {
    const el = now[i];
    if (el.className !== n.className) el.className = n.className;
    if (el.getAttribute("aria-label") !== n.getAttribute("aria-label")) el.setAttribute("aria-label", n.getAttribute("aria-label"));
    const had = words(el), want = words(n);
    if (text(had) === text(want)) return;
    had.forEach((x) => x.remove());
    el.querySelector(".home-cap").append(...want);
  });
  return true;
}
