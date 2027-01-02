// The Collector, card search by field: the Cards search can look in a card's name only, its rules text only or its
// type line only, so a word like "tap" doesn't bring up every card that mentions it in its rules (a friend's idea).

/** The fields to pick from, as [key, label]; "" searches everything, as before. Star Wars adds its traits. */
export const SEARCH_FIELDS = [["", "All"], ["name", "Name"], ["text", "Rules text"], ["type", "Type"]];
export const SWU_SEARCH_FIELDS = [["", "All"], ["name", "Name"], ["traits", "Traits"], ["text", "Rules text"], ["type", "Type"]];

/**
 * Whether lower-case search text q is in the picked field. parts: { name: [], text: [], type: [], traits: [], other: [] },
 * each a list of lower-case strings; "other" (card numbers and the like) is searched only when every field is.
 * An unknown field searches everything, so old saved filters still work.
 */
export function fieldHit(where, q, parts) {
  if (!q) return true;
  const pick = where && Object.prototype.hasOwnProperty.call(parts, where) ? parts[where] : null;
  const look = pick || Object.values(parts).flat();
  return look.some((s) => typeof s === "string" && s.includes(q));
}

/** The search box's hint for the picked field; with every field, the game's own hint. */
export function searchHint(where, all) {
  return { name: "Search card names", text: "Search rules text", type: "Search types", traits: "Search traits" }[where] || all;
}
