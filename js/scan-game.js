// The scanner's adapter for a game whose cards are told apart by their picture alone (every game but Star Wars and Flesh and
// Blood, which have their own). What's hard in these games is not the card but which printing of it: many printings share one
// picture, and some cards with the same name have quite different ones. No DOM here, so it runs under node for tests.

/** Two pictures of one card name at most this many bits (of 512) apart are the same artwork. In all games the pictures of one name
 * are either under about 60 apart (a reprint, another border or stamp) or over 130 (other art). */
const SAME_ART = 60;
/** Same artwork, and this close to the closest one in a photo: which of them it is, is a guess. The likelier printing goes first. */
const TOSS_UP = 3;
/** A printing with another version name (a promo, a parallel) this close behind: the card is marked, as the look is the same. */
const TWIN = 10;

/**
 * x: { db(): the game's card list, file, list, review, detail, borders, show: as in scanner.js,
 *      name(id): the card's name, or "" when the id isn't known
 *      version(id): the printing's version name; "" when it has none (left out: the printings differ only by set)
 *      rank(id): how likely a printing is, higher first, for a toss-up
 *      pick(ids, foil): which of a picture's cards to add (left out: the first)
 *      foils: false when a picture never has a foil and a normal copy, true when some have both
 *      alike: how many bits apart two pictures of the same artwork can be, when 60 is too many
 *      reach: how many close pictures to look at; more than one picture can be printed in many sets }
 */
export function pictureGame(x) {
  const { db, name, version = () => "", rank = () => 0, alike = SAME_ART } = x;
  let memo = null;
  /** For each picture of the fingerprint list its name and artwork; worked out per name when first asked for. */
  function look(matcher) {
    if (memo?.matcher === matcher && memo.db === db()) return memo;
    const by = new Map(), at = new Map();
    matcher.ids.forEach((ids, i) => { const n = name(ids[0]); if (!n) return; by.get(n)?.push(i) || by.set(n, [i]); if (!at.has(ids[0])) at.set(ids[0], i); });
    return (memo = { matcher, db: db(), by, at, art: new Map() });
  }
  function arts(m, n) {
    let of = m.art.get(n);
    if (!of) {
      of = new Map(); m.art.set(n, of);
      const all = m.by.get(n) || [];
      for (const i of all) {
        if (of.has(i)) continue;
        const todo = [i]; of.set(i, i);
        while (todo.length) { const a = todo.pop(); for (const b of all) if (!of.has(b) && m.matcher.apart(a, b) <= alike) { of.set(b, i); todo.push(b); } }
      }
      // a card printed on its side has a fingerprint for each way round: one artwork
      for (const i of all) { const first = m.at.get(m.matcher.ids[i][0]); if (first !== i) { const from = of.get(i), to = of.get(first); if (from !== to) for (const [k, v] of of) if (v === from) of.set(k, to); } }
    }
    return of;
  }
  const group = (ids) => {
    const n = name(ids[0]); if (!n) return ids[0];
    const i = memo?.at.get(ids[0]);
    return i === undefined ? n : `${n}|${arts(memo, n).get(i)}`;
  };
  /** The answers for one card, in order: its printings with this artwork, its other artworks, other cards. */
  function refine(found, at) {
    const m = look(at.matcher), first = name(found[0].ids[0]);
    if (!first) return { best: found.slice(0, 4) };
    const kin = m.by.get(first).map((i) => ({ ids: at.matcher.ids[i], dist: at.dist(i), i }));
    const all = [...kin, ...found.filter((e) => name(e.ids[0]) !== first)].sort((a, b) => a.dist - b.dist), top = group(all[0].ids), d = all[0].dist;
    const near = all.filter((e) => e.dist <= d + TWIN && group(e.ids) === top);
    const lead = near.filter((e) => e.dist <= d + TOSS_UP).sort((a, b) => rank(b.ids[0]) - rank(a.ids[0]) || a.dist - b.dist)[0];
    const mark = near.some((e) => version(e.ids[0]) !== version(lead.ids[0]));
    const seen = new Map(), best = [];
    for (const e of [{ ...lead, dist: d }, ...all.filter((e) => e !== lead)]) { // not only reprints: the next artworks and cards have to be in reach too
      const g = group(e.ids), n = seen.get(g) || 0;
      if (n >= (g === top ? 8 : 1) || best.some((b) => b.ids[0] === e.ids[0])) continue;
      seen.set(g, n + 1); best.push(e);
      if (best.length === 12) break;
    }
    return { best, mark };
  }
  /** "Other match": the other printings with this artwork, then the card's other artworks, then other cards. */
  function tidy(best) {
    const top = group(best[0].ids), n = name(best[0].ids[0]);
    const far = (e) => (e === best[0] ? 0 : group(e.ids) === top ? 1 : name(e.ids[0]) === n ? 2 : 3);
    return best.map((e, i) => [far(e), i, e]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map((y) => y[2]);
  }
  return {
    file: x.file, list: x.list, review: x.review, show: x.show, detail: x.detail, reach: x.reach, foils: x.foils, borders: x.borders || ["dark", "light"],
    pick: x.pick || ((ids) => ids[0]), group, key: group, near: (ids) => name(ids[0]) || ids[0], refine, tidy,
  };
}

/** Which of a picture's cards to add: its foil or its normal copy, where it has both. isFoil(id). */
export const pickFoil = (isFoil) => (ids, foil) => ids.find((id) => isFoil(id) === !!foil) || ids[0];
