// The Binders tab's list, in every game: swipe a binder right to delete it (it asks first) and drag its dots to move it.
import { ICON } from "./icons.js";

/** What a binder's row gets for swiping and moving. del is the action that asks before deleting; without one (All my binders) the row stays as it is. */
export function rowTools(b, del, esc) {
  if (!del) return { cls: "", del: "", dots: "" };
  return {
    cls: " swipe-row",
    del: `<button class="swipe-del" data-act="${del}" data-id="${b.id}" aria-label="Delete ${esc(b.name)}">Delete</button>`,
    dots: `<div class="handle" data-drag="${b.id}" aria-label="Move binder">${ICON.grip}</div>`,
  };
}

/** The tip above a list; it goes away for binders and decks together. */
export const listTip = (what, S) => (S.prefs.tipHidden ? "" : `<div class="banner"><span class="grow">Swipe a ${what} to the right to delete it. Drag the dots on the right to move it.</span><button class="icon" data-act="hideTip" aria-label="Hide tip">${ICON.close}</button></div>`);

/**
 * Where a dragged row lands: it passes a neighbour once its edge crosses that neighbour's middle.
 * rows: [{ top, height }] as the list was laid out when the drag began; from: the dragged row; dy: how far it is pulled.
 */
export function dropIndex(rows, from, dy) {
  const { top, height } = rows[from];
  let to = from;
  while (to < rows.length - 1 && top + height + dy > rows[to + 1].top + rows[to + 1].height / 2) to++;
  while (to > 0 && top + dy < rows[to - 1].top + rows[to - 1].height / 2) to--;
  return to;
}
/** How far the row can be pulled: to the list's ends and a little over, so the page never gets longer. */
export function pullLimits(rows, from, give = 24) {
  const last = rows[rows.length - 1];
  return [rows[0].top - rows[from].top - give, last.top + last.height - rows[from].height - rows[from].top + give];
}
/** Speed (px per frame) at which the list scrolls while a dragged row is held near the top or bottom edge. */
export function edgeScroll(y, top, bottom, zone = 80, max = 12) {
  if (y < top + zone) return -Math.min(max, Math.ceil(((top + zone - y) / zone) * max));
  if (y > bottom - zone) return Math.min(max, Math.ceil(((y - bottom + zone) / zone) * max));
  return 0;
}
