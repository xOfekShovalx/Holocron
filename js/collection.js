// The Collection page's numbers, the same for every game: how complete each set is, and the most valuable cards.

/**
 * How many different cards each set has and how many of them you own. Any printing of a card in that set counts
 * (normal, foil, Hyperspace, Showcase and the like); a reprint in another set counts only for that other set.
 * sets: [{ code, name }] in the order to show them. prints: [{ id, set, card, main }] for every printing, where card
 * names the card (the same for all its printings) and main marks the printing to show for a missing card.
 * owned: Set of the printing ids in your binders. Only sets you own at least one card from are returned.
 */
export function completion(sets, prints, owned) {
  const bySet = new Map();
  for (const p of prints) {
    let cards = bySet.get(p.set);
    if (!cards) bySet.set(p.set, (cards = new Map()));
    let e = cards.get(p.card);
    if (!e) cards.set(p.card, (e = { show: p.id, main: !!p.main, have: false }));
    else if (p.main && !e.main) { e.show = p.id; e.main = true; }
    if (owned.has(p.id)) e.have = true;
  }
  const out = [];
  for (const s of sets) {
    const cards = bySet.get(s.code);
    if (!cards) continue;
    let have = 0;
    const missing = [];
    for (const e of cards.values()) { if (e.have) have++; else missing.push(e.show); }
    if (have) out.push({ ...s, total: cards.size, have, missing });
  }
  return out;
}

/** Sets with the most complete first; sets equally complete keep their order (newest first). */
export function byProgress(sets) {
  return [...sets].sort((a, b) => b.have / b.total - a.have / a.total);
}

/** Copies of each printing across all binders: [[slot id, copies]]. */
export function allSlots(binders) {
  const q = new Map();
  for (const b of binders) for (const s of b.slots) q.set(s.id, (q.get(s.id) || 0) + s.qty);
  return [...q];
}

/** The n most valuable printings you own, ranked by one copy's price (value(id) -> number or null). */
export function mostValuable(binders, value, n = 10) {
  return allSlots(binders)
    .map(([id, qty]) => ({ id, qty, v: value(id) }))
    .filter((x) => x.v != null && x.v > 0)
    .sort((a, b) => b.v - a.v || (a.id < b.id ? -1 : 1))
    .slice(0, n);
}
