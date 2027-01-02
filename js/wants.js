// The Collector, wish lists: cards to buy. They are saved beside the binders and decks, never inside a binder, so nothing that
// counts what you own (decks, the Shop, the Collection page, totals, trades) ever sees them. A game's saved text holds them as
// wants: [{ id, name, slots: [{ id, qty }] }]. Plain data and rules only, no DOM, so it runs under node for tests.
//
// The field is only written once a wish list was made. A saved text WITHOUT it was therefore written by a copy of the app that
// doesn't know wish lists (an older version on another device, or an old backup), never by someone deleting theirs (that leaves
// an empty list). Whoever reads such a text keeps the wish lists this device has.

/** Cardmarket takes at most this many lines in one wants list (help.cardmarket.com/en/wants-list, read January 2027). */
export const CM_LINES = 150;

const clip = (s, n) => String(s ?? "").slice(0, n);
const MOST = 999;
/** The wants field for a saved text; nothing for someone who never made a wish list, whose text stays exactly as before. */
export const wantsOut = (u) => (Array.isArray(u.wants) ? { wants: u.wants.map((w) => ({ id: w.id, name: w.name, slots: w.slots.map((s) => ({ id: s.id, qty: s.qty })) })) } : {});
/** The wish lists of a saved text, read safely; nothing when the text has no such field. */
export function wantsIn(o) {
  if (!Array.isArray(o?.wants)) return {};
  return { wants: o.wants.filter((w) => w && typeof w === "object").slice(0, 200).map((w, i) => {
    const by = new Map();
    for (const s of Array.isArray(w.slots) ? w.slots.slice(0, 20000) : []) {
      const n = Math.min(MOST, parseInt(s?.qty, 10) || 0);
      if (typeof s?.id === "string" && s.id && s.id.length < 100 && n > 0) by.set(s.id, Math.min(MOST, (by.get(s.id) || 0) + n));
    }
    return { id: Number(w.id) || i + 1, name: clip(w.name, 60) || "Wish list", slots: [...by].map(([id, qty]) => ({ id, qty })) };
  }) };
}
/** Data about to replace what's here (a backup, an earlier version): when it knows no wish lists, the ones here stay. */
export const keepWants = (next, now) => (Array.isArray(next.wants) || !Array.isArray(now?.wants) ? next : { ...next, wants: now.wants });
/** The same for two saved texts, for sync: what came from the server, with this device's wish lists when that text has none. */
export function keepWantsText(localText, remoteText) {
  if (localText == null || !localText.includes('"wants"')) return remoteText;
  const L = JSON.parse(localText), R = JSON.parse(remoteText);
  return Array.isArray(R.wants) || !Array.isArray(L.wants) || !L.wants.length ? remoteText : JSON.stringify({ ...R, wants: L.wants });
}

/** user with d more (or fewer) copies of a card on a wish list. */
export function wantMore(user, listId, id, d) {
  return { ...user, wants: (user.wants || []).map((w) => {
    if (w.id !== listId) return w;
    const at = w.slots.find((s) => s.id === id), n = Math.min(MOST, (at?.qty || 0) + d);
    if (n <= 0) return { ...w, slots: w.slots.filter((s) => s.id !== id) };
    return { ...w, slots: at ? w.slots.map((s) => (s === at ? { ...s, qty: n } : s)) : [...w.slots, { id, qty: n }] };
  }) };
}
/** How many copies of a card a wish list has. */
export const wanted = (list, id) => list?.slots.find((s) => s.id === id)?.qty || 0;
/** What "My cards arrived" moves: never more than the list still has. got: { card: copies }. [[card, copies]] */
export const arrived = (list, got) => list.slots.map((s) => [s.id, Math.max(0, Math.min(s.qty, got[s.id] || 0))]).filter(([, n]) => n > 0);

/** Lines for Cardmarket's Add Deck List. rows: a game's download rows; cm: the name as Cardmarket wants it, where that isn't the plain
 * name. The same name is added up, as one line finds the card in any version. */
export function cmLines(rows) {
  const n = new Map();
  for (const r of rows) { const k = r.cm || r.name; n.set(k, (n.get(k) || 0) + r.qty); }
  return [...n].map(([name, q]) => `${q} ${name}`);
}
/** Cut into lists Cardmarket accepts. */
export const cmParts = (lines) => Array.from({ length: Math.ceil(lines.length / CM_LINES) }, (_, i) => lines.slice(i * CM_LINES, (i + 1) * CM_LINES));
/**
 * A Pokémon card as Cardmarket's deck list wants it: the name alone isn't accepted, the abilities and attacks have to follow it
 * ("Umbreon ex Moon Mirage Onyx"). Trainers and Energy go by their name. help.cardmarket.com/en/how-to-add-a-pkmn-decklist-to-wants
 */
export const pokemonLine = (c) => (c.kind && c.kind !== "P" ? c.name : [c.name, ...(c.abil || []).map((a) => a[1]), ...(c.atk || []).map((a) => a[0])].filter(Boolean).join(" "));
/** A One Piece card: the number follows the name, without brackets. help.cardmarket.com/en/how-to-add-a-one-piece-decklist-to-wants */
export const onePieceLine = (c) => [c.name, c.number].filter(Boolean).join(" ");
