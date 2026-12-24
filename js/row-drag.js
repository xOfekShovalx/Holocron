// Where a dragged binder or deck row lands. A file of its own: right after an update a visitor can get the new app.js with the
// saved binder-list.js, and a function missing from an older file would stop the app from starting.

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
