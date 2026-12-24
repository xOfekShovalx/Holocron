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
 * Not used any more. Kept so that a saved app.js from before Dec 24 still starts next to this newer file.
 * One step of dragging a row: how many places it moves and what is left of the shift.
 * want: how far (px) the row's top is wanted from its own place; step: the height of one place; before, after: rows above and below it.
 */
export function dragStep(want, step, before, after) {
  let by = 0;
  while (want > step / 2 && after > 0) { by++; after--; want -= step; }
  while (want < -step / 2 && before > 0) { by--; before--; want += step; }
  return { by, shift: want };
}
/** Speed (px per frame) at which the list scrolls while a dragged row is held near the top or bottom edge. */
export function edgeScroll(y, top, bottom, zone = 80, max = 12) {
  if (y < top + zone) return -Math.min(max, Math.ceil(((top + zone - y) / zone) * max));
  if (y > bottom - zone) return Math.min(max, Math.ceil(((y - bottom + zone) / zone) * max));
  return 0;
}
