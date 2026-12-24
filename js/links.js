// The Collector: "Import from a link". Each known site gets its own reader (the page itself is often drawn by scripts,
// so the reader asks the site's data address instead); any other link is read as page text and its card lines are kept.
// The pages are fetched by the read-link function on Supabase (browsers can't read other sites directly).
// Everything that comes back is treated as text for the existing importers: nothing from a page is ever run or shown as HTML.

export const GAME_NAMES = { swu: "Star Wars: Unlimited", mtg: "Magic", fab: "Flesh and Blood", sorcery: "Sorcery", onepiece: "One Piece", pokemon: "Pokémon", cyberpunk: "Cyberpunk", lorcana: "Lorcana" };
const DOTGG_GAMES = { starwars: "swu", magic: "mtg", fabtcg: "fab", sorcery: "sorcery", onepiece: "onepiece", pokemon: "pokemon" };

/** What to fetch for a pasted link. Throws an Error with a message for the user when the link can't be used. */
export function linkPlan(raw, game) {
  let u;
  try { u = new URL(String(raw || "").trim()); } catch { throw new Error("Paste a full link that starts with https://"); }
  if (u.protocol !== "https:") throw new Error("Only https:// links can be read");
  const host = u.hostname.toLowerCase().replace(/^www\./, ""), path = u.pathname;
  const only = (g, site) => { if (g !== game) throw new Error(`That's a ${GAME_NAMES[g]} link from ${site}. Open ${GAME_NAMES[g]} in The Collector to import it.`); };
  let m;
  if (host === "moxfield.com") throw Object.assign(new Error("Moxfield doesn't let other sites read its decks."), { site: "moxfield" });
  if (host === "archidekt.com" && (m = /^\/(?:api\/)?decks\/(\d+)/.exec(path))) {
    only("mtg", "Archidekt");
    return { site: "archidekt", kind: "deck", label: "Archidekt deck", fetch: `https://archidekt.com/api/decks/${m[1]}/` };
  }
  if (host === "swudb.com" && (m = /^\/(?:deck|api\/getDeckJson)\/([A-Za-z0-9_-]+)\/?$/.exec(path)) && m[1] !== "edit") {
    only("swu", "SWUDB");
    return { site: "swudb", kind: "deck", label: "SWUDB deck", fetch: `https://swudb.com/api/getDeckJson/${m[1]}` };
  }
  if ((host === "curiosa.io" || host === "sorcerytcg.com") && (m = /^\/decks\/([a-z0-9]{10,40})\/?$/i.exec(path))) {
    only("sorcery", host === "curiosa.io" ? "Curiosa" : "Sorcery's site");
    const input = encodeURIComponent(JSON.stringify({ 0: { json: { id: m[1], collectionTracking: false } } }));
    return { site: "curiosa", kind: "deck", label: "Curiosa deck", fetch: `https://sorcerytcg.com/api/trpc/deck.get?batch=1&input=${input}` };
  }
  if (host === "api.dotgg.gg" && /^\/cgfw\/exportcollection\/?$/.test(path)) {
    const g = DOTGG_GAMES[u.searchParams.get("game") || ""];
    if (!g) throw new Error("That DotGG link is for a game The Collector doesn't have");
    only(g, "DotGG");
    if (!/^[0-9a-f]{20,128}$/i.test(u.searchParams.get("token") || "")) throw new Error("That DotGG link has no export token. Copy the permanent export link from DotGG's settings.");
    return { site: "dotgg", kind: "collection", label: "DotGG collection", fetch: u.href, secret: true };
  }
  u.hash = "";
  return { site: "page", kind: null, label: host, fetch: u.href };
}

/** Turns what came back into text the game's importer reads. Throws an Error with a message when nothing usable is there. */
export function linkText(plan, body, type, game) {
  const text = String(body || "");
  const json = () => { try { return JSON.parse(text); } catch { throw new Error(`${plan.label} didn't send a list The Collector can read`); } };
  if (plan.site === "archidekt") return archidektText(json());
  if (plan.site === "swudb") { const o = json(); if (!o?.leader && !o?.deck) throw new Error("That SWUDB deck is empty or private"); return JSON.stringify(o); }
  if (plan.site === "curiosa") return curiosaText(json());
  if (plan.site === "dotgg") return dotggText(text, game);
  return pageText(text, type);
}

function archidektText(o) {
  if (!Array.isArray(o?.cards)) throw new Error("That Archidekt deck is empty or private");
  const off = new Set((o.categories || []).filter((c) => c.includedInDeck === false).map((c) => c.name));
  const line = (x) => {
    const c = x.card || {}, name = c.oracleCard?.name || c.displayName || "";
    const set = c.edition?.editioncode ? ` (${String(c.edition.editioncode).toUpperCase()})${c.collectorNumber ? " " + c.collectorNumber : ""}` : "";
    const fin = /etched/i.test(x.modifier || "") ? " *E*" : /foil/i.test(x.modifier || "") ? " *F*" : "";
    return name ? `${Math.max(1, Number(x.quantity) || 1)} ${name}${set}${fin}` : null;
  };
  const live = o.cards.filter((x) => !x.deletedAt && !(x.categories || []).some((c) => off.has(c) && c !== "Sideboard"));
  const cmd = live.filter((x) => (x.categories || []).includes("Commander"));
  const side = live.filter((x) => !cmd.includes(x) && (x.categories || []).includes("Sideboard"));
  const main = live.filter((x) => !cmd.includes(x) && !side.includes(x));
  const out = [`Name: ${o.name || "Archidekt deck"}`];
  if (cmd.length) out.push("Commander", ...cmd.map(line).filter(Boolean), "");
  out.push("Deck", ...main.map(line).filter(Boolean));
  if (side.length) out.push("", "Sideboard", ...side.map(line).filter(Boolean));
  return out.join("\n");
}

function curiosaText(o) {
  const d = (Array.isArray(o) ? o[0] : o)?.result?.data?.json;
  if (!d || !Array.isArray(d.decklist)) throw new Error("That Curiosa deck is empty or private");
  const of = (x) => x.card?.engine?.category || "";
  const line = (x) => (x.card?.name ? `${Math.max(1, Number(x.quantity) || 1)} ${x.card.name}` : null);
  const pick = (f) => d.decklist.filter((x) => x.board !== "Collection" && f(x)).map(line).filter(Boolean);
  return [`Name: ${d.name || "Curiosa deck"}`, "Avatar", ...pick((x) => x.board === "Avatar" || of(x) === "Avatar"),
    "", "Spellbook", ...pick((x) => x.board !== "Avatar" && of(x) !== "Avatar" && of(x) !== "Site"),
    "", "Atlas", ...pick((x) => x.board !== "Avatar" && of(x) === "Site")].join("\n");
}

/** DotGG's export CSV: CardId, Normal, Foil, Name, Set. Its card ids differ per game, so each becomes the line its importer reads best. */
export function dotggText(csv, game) {
  const rows = csvRows(csv);
  if (!rows.length) throw new Error("That DotGG collection is empty");
  const head = rows[0].map((h) => h.trim().toLowerCase());
  const col = (n) => head.indexOf(n);
  const iId = col("cardid"), iN = col("normal"), iF = col("foil"), iName = col("name"), iSet = col("set");
  if (iId < 0 || (iN < 0 && iF < 0)) throw new Error("That DotGG link didn't send its usual list");
  const out = [];
  for (const r of rows.slice(1)) {
    const id = (r[iId] || "").trim(), name = (r[iName] || "").trim();
    for (const [i, foil] of [[iN, false], [iF, true]]) {
      const n = Math.min(999, parseInt(r[i] || "0", 10) || 0);
      if (n > 0) out.push(dotggLine(game, id, name, n, foil, (r[iSet] || "").trim()));
    }
  }
  if (!out.length) throw new Error("That DotGG collection is empty");
  return out.join("\n");
}
function dotggLine(game, id, name, n, foil, set) {
  let m;
  if (game === "mtg" && (m = /^([a-z0-9]{2,6})-([^-\s]+)$/i.exec(id))) return `${n} ${name || id} (${m[1].toUpperCase()}) ${m[2]}${foil ? " *F*" : ""}`;
  if (game === "onepiece" && (m = /^([A-Z]{1,4}\d{0,3}-\d{3})/.exec(id))) return `${n}x${m[1]}`;
  if (game === "pokemon" && /^[a-z0-9.]+-[a-z0-9]+$/i.test(id)) return `${n} ${id}`;
  if (game === "sorcery") return `${n} ${name}${foil ? " (foil)" : ""}`;
  return `${n} ${name || id}${foil && game !== "swu" ? " (foil)" : ""}`;
}

/** Plain CSV rows (quoted fields, doubled quotes). */
function csvRows(t) {
  const rows = []; let row = [], f = "", q = false;
  t = String(t).replace(/^\uFEFF/, "");
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) { if (c === '"') { if (t[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; continue; }
    if (c === '"') q = true; else if (c === ",") { row.push(f); f = ""; } else if (c === "\n" || c === "\r") { if (c === "\r" && t[i + 1] === "\n") i++; row.push(f); f = ""; if (row.some((x) => x.trim())) rows.push(row); row = []; } else f += c;
  }
  row.push(f); if (row.some((x) => x.trim())) rows.push(row);
  return rows;
}

const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", "#39": "'" };
/** Any other page: lists and files pass as they are; a web page keeps only lines that look like "3 Card name" or "4xOP01-016". */
export function pageText(body, type) {
  const t = String(body || "");
  const kind = String(type || "").toLowerCase();
  if (/json|csv|plain|tab-separated/.test(kind)) { if (!t.trim()) throw new Error("That link sent an empty list"); return t; }
  const text = t
    .replace(/<(script|style|noscript|template|svg|head)\b[\s\S]*?<\/\1\s*>/gi, "\n")
    .replace(/<(br|\/p|\/div|\/li|\/tr|\/h\d|\/td|\/th|\/dt|\/dd)\b[^>]*>/gi, "\n")
    .replace(/<[^>]*>/g, " ")
    .replace(/&(#\d+|#x[0-9a-f]+|[a-z]+\d*);/gi, (all, e) => ENT[e.toLowerCase()] ?? (e[0] === "#" ? String.fromCodePoint(e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : all));
  const lines = text.split(/\n/).map((l) => l.replace(/\s+/g, " ").trim()).filter((l) => l.length <= 160 &&
    (/^\d{1,3}\s*x?\s+[A-Za-z0-9"'(¡¿À-ÿ]/i.test(l) || /^\d{1,2}\s*x\s*[A-Z]{1,4}\d{0,3}-\d{3}/i.test(l)));
  if (!lines.length) throw new Error("No card list was found on that page. Some sites draw their lists with scripts, or keep them private. Copy the list from the page and paste it below instead.");
  return lines.join("\n");
}

/** A deck's text for a collection import: data files pass as they are; from a text list only the card lines stay
 * (no "Name:" line or Commander, Spellbook and other headings). */
export function asCollection(text) {
  const t = String(text || "");
  if (/^\s*[[{]/.test(t)) return t;
  return t.split(/\r?\n/).filter((l) => /^\s*\d/.test(l)).join("\n");
}
