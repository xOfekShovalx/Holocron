// Redrawing a page without its pictures blinking. New HTML brings new <img> elements, and those start out dark and fade in
// even when the browser has the picture. So a picture that is on the page and stays on it is carried over, already drawn.
const PICS = ".cimg, .mimg, .dbg";

/** What makes two card pictures the same: the picture, its look and its labels; not whether it has loaded or already shone. */
function keyOf(el) {
  const img = el.querySelector("img");
  if (!img) return "";
  return [[...el.classList].filter((c) => c !== "ready" && c !== "play").sort().join("."), img.getAttribute("src"), img.getAttribute("alt"), el.textContent].join("|");
}

/** root.innerHTML = html, with the loaded pictures that are in both carried over. Returns how many were. */
export function redraw(root, html) {
  const had = new Map();
  for (const el of root.querySelectorAll(PICS)) {
    const img = el.querySelector("img");
    if (!img?.complete || !img.naturalWidth) continue;
    const k = keyOf(el);
    had.set(k, [...(had.get(k) || []), el]);
  }
  // small pictures such as the colour buttons' symbols: the very same tag is the same picture
  const icons = new Map(), loose = () => [...root.querySelectorAll("img")].filter((i) => !i.closest(PICS));
  for (const i of loose()) if (i.complete && i.naturalWidth) icons.set(i.outerHTML, [...(icons.get(i.outerHTML) || []), i]);
  root.innerHTML = html;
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
  if (icons.size) for (const i of loose()) { const old = icons.get(i.outerHTML)?.shift(); if (old) i.replaceWith(old); }
  return kept;
}

/** Pictures about to be moved in the page are drawn with it, not a moment later. */
export function steady(el) {
  for (const img of el.querySelectorAll("img")) img.decoding = "sync";
}
