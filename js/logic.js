import { wantsIn, wantsOut } from "./wants.js";
import { withCover } from "./covers.js";
import { slotOut, slotIn } from "./graded.js";
import { menusFit } from "./controls.js";
// Holocron core logic: a faithful port of the Android app's Logic.kt / Data.kt.
// Pure functions only (no DOM), so they run in tests under Node too.

export const ASPECTS = ["Vigilance", "Command", "Aggression", "Cunning", "Heroism", "Villainy"];
const COLORS = ["Vigilance", "Command", "Aggression", "Cunning"];
export const COLOR_NAMES = { Vigilance: "Blue", Command: "Green", Aggression: "Red", Cunning: "Yellow", Heroism: "White", Villainy: "Black" };

// Known mistakes in the SWU-DB data, checked against the printed cards.
const ASPECT_FIXES = { "vigilant defense": ["Vigilance", "Vigilance"] };

/** One printing of a card (each variant has its own set + number). */
export function makeCard(c) {
  const card = {
    set: c.s, number: c.n, name: c.nm, subtitle: c.sub || null, type: c.t || "Unit",
    aspects: c.a || [], cost: c.c ?? null, power: c.p ?? null, hp: c.h ?? null,
    arenas: c.ar || [], traits: c.tr || [], keywords: c.kw || [], text: c.tx || null,
    rarity: c.r || "", variant: c.v || "Normal", unique: !!c.u, doubleSided: !!c.ds,
    usd: c.usd ?? null, usdFoil: c.usdF ?? null,
  };
  card.id = `${card.set}_${card.number}`;
  card.fullName = card.subtitle ? `${card.name}, ${card.subtitle}` : card.name;
  card.identity = card.fullName.toLowerCase();
  card.foil = card.variant.includes("Foil") || card.variant === "Showcase" || card.variant.includes("Serialized");
  card.landscape = card.type === "Leader" || card.type === "Base";
  // the other side of a double-sided card (a leader's deployed unit side), portrait
  card.backImage = card.doubleSided ? `https://cdn.swu-db.com/images/cards/${card.set}/${card.number.replace(/(\d)F$/, "$1")}-b.png` : null;
  card.backText = c.btx || null;
  // foil versions ("059F") use the picture of the same card without the F; the app draws the foil on top ("2-F" is a Finalist prize card, not a foil)
  card.image = c.img && c.img.startsWith("https://cdn.svc.asmodee.net/") ? c.img // printings only the official database has
    : `https://cdn.swu-db.com/images/cards/${card.set}/${card.number.replace(/(\d)F$/, "$1")}.png`;
  card.usdPrice = card.usd ?? card.usdFoil;
  if (ASPECT_FIXES[card.identity]) card.aspects = ASPECT_FIXES[card.identity];
  return card;
}

const numOrBig = (n) => { const v = parseInt(n, 10); return Number.isNaN(v) ? 99999 : v; };

/** Everything known about cards and prices. */
export class CardDb {
  constructor(cardsJson, productsJson, pricesJson) {
    this.sets = cardsJson.sets.map((s) => [s.id, s.name]);
    this.setOrder = this.sets.map((s) => s[0]);
    this.promo = new Set(cardsJson.sets.filter((s) => s.promo).map((s) => s.id));
    // one card per id: if a data update ever lists the same set and number twice, the first (SWU-DB) one wins,
    // so tapping a card can never open a different one
    const seen = new Set();
    this.cards = cardsJson.cards.map(makeCard).filter((c) => !seen.has(c.id) && seen.add(c.id));
    this.byId = new Map(this.cards.map((c) => [c.id, c]));
    this.byIdentity = new Map();
    for (const c of this.cards) {
      if (!this.byIdentity.has(c.identity)) this.byIdentity.set(c.identity, []);
      this.byIdentity.get(c.identity).push(c);
    }
    const setIdx = (s) => { const i = this.setOrder.indexOf(s); return i < 0 ? 999 : i; };
    this.order = (a, b) => setIdx(a.set) - setIdx(b.set) || numOrBig(a.number) - numOrBig(b.number);
    // a card's versions in Ofek's order: Normal, Foil, Hyperspace, Hyperspace Foil, then the special ones (by set and number)
    const base = { Normal: 0, Foil: 1, Hyperspace: 2, "Hyperspace Foil": 3 };
    const rank = (c) => base[c.variant] ?? 4;
    for (const l of this.byIdentity.values()) l.sort((a, b) => rank(a) - rank(b) || this.order(a, b));
    /** One entry per card: its Normal printing, or the first printing if there is no Normal. */
    this.uniqueCards = [...this.byIdentity.values()].map((l) => l.find((c) => c.variant === "Normal") || l[0]).sort(this.order);
    const products = parseProducts(productsJson);
    const { date, prices } = parsePrices(pricesJson);
    this.prices = prices;
    this.pricesDate = date;
    this.cm = cmMatch(this.cards, products, prices);
  }
  printings(c) { return this.byIdentity.get(c.identity) || [c]; }
  eur(c) { return cmEur(c, this.cm.get(c.id), this.prices); }
  eurExact(c) { return this.cm.get(c.id)?.exact === true; }
}

export function parseProducts(o) {
  return (o.products || []).map((x) => Array.isArray(x)
    ? { id: x[0], name: x[1], expansion: x[2], added: x[3] || "" }
    : { id: x.idProduct, name: x.name, expansion: x.idExpansion, added: x.dateAdded || "" });
}

export function parsePrices(o) {
  const prices = new Map();
  const pos = (v) => (typeof v === "number" && v > 0 ? v : null);
  for (const x of o.p || []) prices.set(x[0], { trend: pos(x[1]), low: pos(x[2]), trendFoil: pos(x[3]), lowFoil: pos(x[4]) });
  for (const x of o.priceGuides || []) prices.set(x.idProduct, { trend: pos(x.trend), low: pos(x.low), trendFoil: pos(x["trend-foil"]), lowFoil: pos(x["low-foil"]) });
  return { date: o.createdAt || "", prices };
}

const FAMILY = { Hyperspace: "H", "Hyperspace Foil": "H", Showcase: "S", Prestige: "P", "Prestige Foil": "P" };

/**
 * Matches SWU-DB printings to Cardmarket products (Cardmarket has no collector numbers):
 * each set has a main expansion (Normal + Foil) and a later one with Hyperspace/Showcase/Prestige;
 * expansions match sets by card-name overlap, earliest added = main. One product with the card's
 * name = exact; several = lowest id, marked approximate.
 */
export function cmMatch(cards, products, prices = new Map()) {
  const normalNames = new Map();
  for (const c of cards) if (c.variant === "Normal") {
    if (!normalNames.has(c.set)) normalNames.set(c.set, new Set());
    normalNames.get(c.set).add(c.identity);
  }
  const byExp = new Map();
  for (const p of products) { if (!byExp.has(p.expansion)) byExp.set(p.expansion, []); byExp.get(p.expansion).push(p); }
  const setExp = new Map();
  for (const [exp, ps] of byExp) {
    const names = new Set(ps.map((p) => p.name.toLowerCase()));
    let best = null, bestN = -1;
    for (const [set, n] of normalNames) { let k = 0; for (const x of n) if (names.has(x)) k++; if (k > bestN) { bestN = k; best = set; } }
    if (best && bestN >= Math.floor(normalNames.get(best).size / 2)) { if (!setExp.has(best)) setExp.set(best, []); setExp.get(best).push(exp); }
  }
  const firstAdded = new Map([...byExp].map(([e, ps]) => [e, ps.reduce((m, p) => (p.added < m ? p.added : m), ps[0].added)]));
  const index = new Map();
  for (const p of products) {
    const k = `${p.expansion}|${p.name.toLowerCase()}`;
    if (!index.has(k)) index.set(k, []);
    index.get(k).push(p);
  }
  for (const l of index.values()) l.sort((a, b) => a.id - b.id);
  // SWU-DB and Cardmarket spell some names differently ("Infero" for "Inferno", "C-3P0", a double-sided leader's
  // two names): when a name has no product, the closest product name in that expansion is used, if only one is that close
  const loose = (n) => n.toLowerCase().replace(/0/g, "o").replace(/[^a-z]/g, "");
  const front = (ident) => { const [name, sub = ""] = ident.split(/,(.*)/s); return sub ? `${name.split(" // ")[0]},${sub.split(" // ")[0]}` : name.split(" // ")[0]; };
  const byLoose = new Map();
  for (const [k, l] of index) { const [e, n] = k.split(/\|(.*)/s); if (!byLoose.has(e)) byLoose.set(e, new Map()); byLoose.get(e).set(loose(n), l); }
  const find = (exp, ident) => {
    const hit = index.get(`${exp}|${ident}`);
    if (hit) return hit;
    const names = byLoose.get(String(exp)), want = loose(front(ident));
    if (!names || want.length < 6) return null;
    if (names.has(want)) return names.get(want);
    let best = null, bestD = 3, tie = false;
    for (const [n, l] of names) {
      if (Math.abs(n.length - want.length) > 2 || n.slice(0, 3) !== want.slice(0, 3)) continue;
      const d = editDistance(n, want, 2);
      if (d < bestD) { bestD = d; best = l; tie = false; } else if (d === bestD) tie = true;
    }
    return best && !tie ? best : null;
  };
  // from Jump to Lightspeed on, Cardmarket sells the foil as a product of its own, listed after the regular one:
  // of two products with one name, the first without foil prices and the later one with them. (In older sets the
  // first product carries both prices and a later one is a reprint, so those keep the first product.)
  const hasFoil = (p) => { const x = prices.get(p.id); return !!(x && (x.trendFoil || x.lowFoil)); };
  const byFinish = (ps, c) => {
    if (!ps || ps.length !== 2 || !prices.has(ps[0].id) || hasFoil(ps[0]) || !hasFoil(ps[1])) return null;
    return c.foil ? ps[1] : ps[0];
  };
  const out = new Map();
  for (const [set, exps] of setExp) {
    const sorted = [...exps].sort((a, b) => (firstAdded.get(a) < firstAdded.get(b) ? -1 : firstAdded.get(a) > firstAdded.get(b) ? 1 : 0));
    const main = sorted[0], second = sorted[1];
    const setCards = cards.filter((c) => c.set === set);
    const guess = [];
    // names that also have a Showcase or Prestige printing in this set: their second-expansion products need the grouping below
    const special = new Set(setCards.filter((c) => FAMILY[c.variant] === "S" || FAMILY[c.variant] === "P").map((c) => c.identity));
    for (const c of setCards) {
      let ps = null;
      if (c.variant === "Normal" || c.variant === "Foil") {
        ps = find(main, c.identity);
        const one = byFinish(ps, c);
        if (one) { out.set(c.id, { productId: one.id, exact: true }); continue; }
      } else if ((c.variant === "Hyperspace" || c.variant === "Hyperspace Foil") && second != null) {
        ps = find(second, c.identity);
        const one = !special.has(c.identity) && byFinish(ps, c);
        if (one) { out.set(c.id, { productId: one.id, exact: true }); continue; }
        // several products with this name (Hyperspace beside Showcase or Prestige): the grouping below tells them apart
        if (ps && ps.length > 1) { ps = null; guess.push(c); }
      }
      if (ps) out.set(c.id, { productId: ps[0].id, exact: ps.length === 1 });
    }
    if (second != null) {
      const groups = new Map();
      for (const c of setCards) if (FAMILY[c.variant] && /^\d+$/.test(c.number)) {
        if (!groups.has(c.identity)) groups.set(c.identity, []);
        groups.get(c.identity).push(c);
      }
      for (const [ident, prints] of groups) {
        const famMin = new Map();
        for (const p of prints) { const f = FAMILY[p.variant], n = parseInt(p.number, 10); if (!famMin.has(f) || n < famMin.get(f)) famMin.set(f, n); }
        const fams = [...famMin].sort((a, b) => a[1] - b[1]).map((e) => e[0]);
        const ps = find(second, ident);
        if (!ps || ps.length !== fams.length || fams.length <= 1) continue;
        // Hyperspace beside Showcase: Cardmarket sells the Showcase only as foil, so the product with foil prices is the
        // Showcase and the one without is the Hyperspace (their product order differs from set to set)
        if (fams.length === 2 && fams.includes("H") && fams.includes("S")) {
          const foil = (p) => { const x = prices.get(p.id); return !!(x && (x.trendFoil || x.lowFoil)); };
          const f = ps.filter(foil);
          if (f.length === 1) {
            const pick = { S: f[0], H: ps.find((p) => p !== f[0]) };
            for (const p of prints) if (!out.has(p.id)) out.set(p.id, { productId: pick[FAMILY[p.variant]].id, exact: false });
            continue;
          }
        }
        fams.forEach((fam, i) => { for (const p of prints) if (FAMILY[p.variant] === fam && !out.has(p.id)) out.set(p.id, { productId: ps[i].id, exact: false }); });
      }
    }
    // a Hyperspace printing the grouping couldn't place keeps the old guess: the first product, marked approximate
    for (const c of guess) if (!out.has(c.id)) out.set(c.id, { productId: find(second, c.identity)[0].id, exact: false });
  }
  return out;
}

/** Edit distance between two strings (a swap of two neighbouring letters counts as one), stopping once it is past `max`. */
export function editDistance(a, b, max = Infinity) {
  let older = null, prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let low = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (older && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) cur[j] = Math.min(cur[j], older[j - 2] + 1);
      low = Math.min(low, cur[j]);
    }
    if (low > max) return low;
    older = prev; prev = cur;
  }
  return prev[b.length];
}

/** EUR price: foil finishes use the product's foil trend. */
export function cmEur(card, m, prices) {
  if (!m) return null;
  const p = prices.get(m.productId);
  if (!p) return null;
  const v = card.foil ? (p.trendFoil ?? p.lowFoil) : (p.trend ?? p.low);
  return v && v > 0 ? v : null;
}

// ---------------------------------------------------------------- rules

/** Cost in a deck: +2 per aspect icon the leader (2 icons) and base (1 icon) don't cover; duplicates count. */
export function realCost(card, leader, base) {
  if (card.cost == null) return null;
  const pool = {};
  for (const a of [...(leader?.aspects || []), ...(base?.aspects || [])]) pool[a] = (pool[a] || 0) + 1;
  let penalty = 0;
  for (const a of card.aspects) { if (pool[a] > 0) pool[a]--; else penalty += 2; }
  return card.cost + penalty;
}

// Formats (starwarsunlimited.com "Different Ways to Play" and "Twin Suns 101", read December 2026).
// Premier: 1 leader, 1 base, 50+ cards, at most 3 copies (deck + sideboard), sideboard at most 10.
// Twin Suns: 2 leaders, 1 base, 80+ cards, at most 1 copy of each card, no mixing Heroism and Villainy, best of 1.
export const SWU_FORMATS = {
  premier: { name: "Premier", min: 50, copies: 3, side: 10, leaders: 1 },
  twinsuns: { name: "Twin Suns", min: 80, copies: 1, side: 0, leaders: 2 },
};
export const swuFormat = (d) => (SWU_FORMATS[d?.format] ? d.format : "premier");
/** The aspect icons a deck's leaders and base give, as one leader-like object for realCost. */
export const leaderPool = (leader, leader2) => (leader2 ? { aspects: [...(leader?.aspects || []), ...leader2.aspects] } : leader);

export function deckIssues(deck, byId) {
  const issues = [], F = SWU_FORMATS[swuFormat(deck)];
  if (!deck.leader) issues.push("No leader");
  if (F.leaders === 2) {
    if (!deck.leader2) issues.push("No second leader");
    else if (deck.leader && byId.get(deck.leader)?.identity === byId.get(deck.leader2)?.identity) issues.push("The two leaders must be different");
    // a card that has both (Chancellor Palpatine // Darth Sidious) fits either side, so it doesn't count
    const morals = new Set([deck.leader, deck.leader2, deck.base].map((id) => (byId.get(id)?.aspects || []).filter((a) => a === "Heroism" || a === "Villainy")).filter((m) => m.length === 1).flat());
    if (morals.size > 1) issues.push("Leaders and base mix Heroism and Villainy");
  }
  if (!deck.base) issues.push("No base");
  const main = sum(deck.cards);
  if (main < F.min) issues.push(`Deck has ${plural(main, "card")} (needs at least ${F.min})`);
  const sb = sum(deck.side);
  if (sb > F.side) issues.push(F.side ? `Sideboard has ${plural(sb, "card")} (max ${F.side})` : `${F.name} has no sideboard (${sb} ${sb === 1 ? "card" : "cards"} in it)`);
  const copies = new Map();
  for (const [id, n] of [...Object.entries(deck.cards), ...Object.entries(deck.side)]) {
    const c = byId.get(id); if (!c) continue;
    copies.set(c.identity, (copies.get(c.identity) || 0) + n);
  }
  for (const [k, n] of copies) if (n > F.copies) {
    const name = [...byId.values()].find((c) => c.identity === k)?.fullName || k;
    issues.push(`${n} copies of ${name} (max ${F.copies})`);
  }
  return issues;
}

/** Cost curve 0..6 and 7+ with real costs. */
export function curve(cards, byId, leader, base) {
  const b = new Array(8).fill(0);
  for (const [id, n] of Object.entries(cards)) {
    const c = byId.get(id); if (!c) continue;
    const cost = realCost(c, leader, base); if (cost == null) continue;
    b[Math.min(7, Math.max(0, cost))] += n;
  }
  return b;
}

export const sum = (m) => Object.values(m).reduce((a, b) => a + b, 0);

/**
 * A CSV file (spreadsheet) from a header and rows. Text that a spreadsheet would run as a formula (starting with
 * = + - @, tab or carriage return) gets a leading ' so opening the file can't run anything; numbers stay numbers.
 */
export function toCsv(header, rows) {
  const cell = (v) => {
    if (v == null) return "";
    if (typeof v === "number") return Number.isFinite(v) ? String(v) : "";
    let t = String(v);
    if (/^[=+\-@\t\r]/.test(t)) t = "'" + t;
    return /[",\r\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
  };
  return [header, ...rows].map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";
}
export const fileName = (s, ext) => `${String(s).replace(/[^\w -]+/g, "").trim() || "export"}.${ext}`;

// ---------------------------------------------------------------- downloads shared by every game
// A row is {qty, name, set, number, finish, price (EUR or null), section ("" in a binder; "Deck", "Sideboard", a binder's name …), id (The Collector's own key)}.

/** "4 Card Name" lines, same names added up and no headings, so Cardmarket's "Add Deck List" (and any site that takes a plain list) reads every line. */
export function listTxt(rows) {
  const n = new Map();
  for (const r of rows) n.set(r.name, (n.get(r.name) || 0) + r.qty);
  return [...n].map(([name, q]) => `${q} ${name}`).join("\n") + "\n";
}
/**
 * TCGplayer's set codes, as its Mass Entry page lists them (read December 2026). A line gets "[CODE]" only when our set has one of these,
 * so TCGplayer looks in the right set; anything else stays a plain "N Name" line, which TCGplayer still reads.
 */
const W = (s) => new Set(s.split(" "));
const TCG = {
  "Star Wars: Unlimited": W("SOR SHD TWI JTL LOF SEC LAW ASH HMW SKY IBH TS26 IC27 C26 P26"),
  "Flesh and Blood": W("WTR ARC CRU MON ELE EVR UPR DYN OUT DTD EVO HVY MST ROS SUP OMN OBK TCC SAT SPW IAR PEN ANQ 1HP PR GEM AHA ADA ADD AMO AMA AMG AOL AZS BOL CHN LEV PSM ARA FLR OSC VER BRI LXI OLD DRO FAI BVO TEA KSU RNR BDD IRA DDD MPA MPB MPW"),
  "Magic: The Gathering": W("10E 30A 7ED 8ED 9ED AFR AER DFT ARB ALL LEA AKH ATQ APC ARN ARC AVR TLA TLE BFZ BRB BBD BTD LEB BOK BLB BNG CHK CHR 6ED CSP CMD C13 C14 C15 C16 C17 C18 C19 C20 C21 CMA CM2 CC2 CC1 CMR CLB CMM AFC DRC BLC DMC DSC EOC FIC FDC VOC MIC KHC NEC ECC MOC MSC MDC M3C MKC NAC OTC ONC FRC SOC TRC NCC TDC TMC BRC LTC LCC WOC ZNC CM1 CON CNS CN2 M19 M20 M21 DKA DST DIS DOM DMR DMU 2XM 2X2 DGM DTK DSK EOE EOS EMN EMA EVE EXO FEM FRF 5DN 5ED FIN FDN J25 4ED FUT GTC GRN HML HOU ICE IMA IKO ISD INR VOW MID 2PS INV XLN JOU JUD JMP J22 KLD KHM NEO KTK LEG LGN LRW ECL M10 M11 M12 M13 M14 M15 ORI MOM MUL MAT MSH MAR SPM SPE A25 MMQ MIR MRD MBS MH1 MH2 MH3 MMA MM2 MM3 MOR MKM MB2 NPH OGW ODY ONS OTJ OTP BIG ONE PLC PCA PLS POR P02 PTK RNA RVR RAV CLU FRA RTR 3ED ROE RIX SOK SOM SLD SOS SHM SOI ALA SS1 SS2 SS3 SNC STA STX STH TDM TMT TMP BRO BRR DRK LCI THS THB ELD TSP TSR TOR UMA UNF UGL UNH UST ACR WHO PIP REX LTR 40K 2ED UND ULG USG VIS WAR WTH WOE WOT WWK ZEN EXP ZNR LIST"),
  "Sorcery: Contested Realm": W("A B ART GT SCRDL"),
};
const TCG_SET = { PLST: "LIST", Alpha: "A", Beta: "B", "Arthurian Legends": "ART", Gothic: "GT", Dragonlord: "SCRDL" };
/** Our set for a TCGplayer code where the two differ (the reverse of TCG_SET), else the code itself. */
export const fromTcgSet = (code) => Object.entries(TCG_SET).find(([, v]) => v === code)?.[0] || code;
/** A TCGplayer list line's set tag: "Snatch (Red) [WTR]" gives ["Snatch (Red)", "WTR"]; a line without one comes back with "". */
export function tcgTag(s) {
  const m = /^(.*?)\s*\[([A-Za-z0-9]{1,6})\]\s*$/.exec(String(s ?? ""));
  return m ? [m[1], m[2].toUpperCase()] : [String(s ?? ""), ""];
}
/** "4 Card Name [SET]" lines for TCGplayer's Mass Entry, same name and set added up. A row may carry tcgName when TCGplayer spells the name its own way. */
export function tcgTxt(game, rows) {
  const codes = TCG[game] || new Set(), n = new Map();
  for (const r of rows) {
    const set = TCG_SET[r.set] || String(r.set || "").toUpperCase();
    const line = `${r.tcgName || r.name}${codes.has(set) ? ` [${set}]` : ""}`;
    n.set(line, (n.get(line) || 0) + r.qty);
  }
  return [...n].map(([line, q]) => `${q} ${line}`).join("\n") + "\n";
}
/** Plain spreadsheet: Quantity, Name, Set, Number, Finish, Price EUR (and Section when the rows have one). */
export function listCsv(rows) {
  const sec = rows.some((r) => r.section);
  const price = (v) => (v != null && v > 0 ? Number(v.toFixed(2)) : "");
  return toCsv(["Quantity", "Name", "Set", "Number", "Finish", "Price EUR", ...(sec ? ["Section"] : []), "ID"],
    rows.map((r) => [r.qty, r.name, r.set ?? "", r.number ?? "", r.finish ?? "", price(r.price), ...(sec ? [r.section || ""] : []), r.id ?? ""]));
}
/** The same rows as JSON, with what the list is: {app, game, type, name, format?, exported, cards:[…]}. */
export function listJson(meta, rows) {
  const cards = rows.map((r) => {
    const o = { quantity: r.qty, name: r.name, set: r.set ?? null, number: r.number ?? null, finish: r.finish ?? null, priceEur: r.price != null && r.price > 0 ? Number(r.price.toFixed(2)) : null };
    if (r.section) o.section = r.section;
    if (r.id) o.id = r.id;
    return o;
  });
  return JSON.stringify({ app: "The Collector", ...meta, exported: new Date().toISOString().slice(0, 10), cards }, null, 2) + "\n";
}
/** Binders as rows: one row per printing, added up; in the whole collection each binder keeps its name as the section. */
export function binderRows(binders, row, byBinder = false) {
  const out = [];
  const add = (slots, section) => {
    const n = new Map();
    for (const s of slots) n.set(s.id, (n.get(s.id) || 0) + s.qty);
    for (const [id, q] of n) { const r = row(id, q, section); if (r) out.push({ ...r, id }); }
  };
  if (byBinder) for (const b of binders) add(b.slots, b.name);
  else add(binders.flatMap((b) => b.slots), "");
  return out.sort((a, b) => (a.section || "").localeCompare(b.section || "") || a.name.localeCompare(b.name));
}
/** Deck sections ([[name, {key: count}], …]) as rows, in that order, names A to Z inside each. */
export function deckRows(sections, row) {
  return sections.flatMap(([section, m]) => Object.entries(m || {}).filter(([, q]) => q > 0).map(([k, q]) => { const r = row(k, q, section); return r && { ...r, id: k }; }).filter(Boolean).sort((a, b) => a.name.localeCompare(b.name)));
}
/**
 * Reads back The Collector's own .csv or .json download: {meta, rows:[{quantity, name, set, number, finish, section, id}]},
 * or null for any other file. Each game's importer reads the rows by its own key (id) first, then by set, number and name.
 */
export function ourList(text) {
  const t = String(text || "").replace(/^\uFEFF/, "").trim();
  if (!t) return null;
  if (t[0] === "{") {
    let o; try { o = JSON.parse(t); } catch { return null; }
    if (!o || o.app !== "The Collector" || !Array.isArray(o.cards)) return null;
    const rows = o.cards.filter((x) => x && typeof x === "object").slice(0, 20000).map((x) => ({
      quantity: Math.max(0, Math.min(999, parseInt(x.quantity, 10) || 0)), name: clip(x.name, 200), set: clip(x.set, 80), number: clip(x.number, 40),
      finish: clip(x.finish, 60), section: clip(x.section, 80), id: clip(x.id, 80) }));
    return { meta: { game: clip(o.game, 60), type: clip(o.type, 20), name: clip(o.name, 60), format: clip(o.format, 60) }, rows };
  }
  if (!/^quantity,name,set,number,finish,price eur(,section)?,id\r?\n/i.test(t + "\n")) return null;
  const rows = parseCsv(t), head = rows[0].map((h) => h.trim().toLowerCase()), g = (r, h) => (r[head.indexOf(h)] ?? "").trim();
  return { meta: {}, rows: rows.slice(1, 20001).map((r) => ({ quantity: Math.max(0, Math.min(999, parseInt(g(r, "quantity"), 10) || 0)), name: g(r, "name"), set: g(r, "set"),
    number: g(r, "number"), finish: g(r, "finish"), section: head.includes("section") ? g(r, "section") : "", id: g(r, "id") })) };
}
/** Rows grouped by section (in file order), each group as a JSON list every game's collection import reads. */
export function ourGroups(rows) {
  const by = new Map();
  for (const r of rows) { const s = r.section || ""; if (!by.has(s)) by.set(s, []); by.get(s).push(r); }
  return [...by].map(([section, list]) => [section, JSON.stringify(list)]);
}
const EXT_TYPE = { txt: "text/plain", csv: "text/csv", json: "application/json" };
/** The three shared files as [fileName, text, type]. */
export function listFile(fmt, base, meta, rows) {
  if (fmt === "tcg") return [fileName(`${base} TCGplayer`, "txt"), tcgTxt(meta.game, rows), EXT_TYPE.txt];
  const text = fmt === "txt" ? listTxt(rows) : fmt === "csv" ? listCsv(rows) : listJson(meta, rows);
  return [fileName(base, fmt), text, EXT_TYPE[fmt]];
}
/** Menu rows for the shared files, then any game's own ones. */
export const downloadItems = (act, attrs, extra = []) => [
  ["Card list (.txt) for Cardmarket", act, `data-f="txt" ${attrs}`],
  ["TCGplayer list with set codes (.txt)", act, `data-f="tcg" ${attrs}`],
  ["Spreadsheet (.csv)", act, `data-f="csv" ${attrs}`],
  ["Data (.json)", act, `data-f="json" ${attrs}`],
  ...extra,
];

/** Everything a deck needs to be built: main deck + sideboard + its leader and base (one each). */
export function deckNeeds(d) {
  const m = merged(d.cards, d.side);
  for (const id of [d.leader, d.leader2, d.base]) if (id) m[id] = (m[id] || 0) + 1;
  return m;
}

/** Main deck + sideboard as one count map (same id in both is summed). */
export function merged(a, b) {
  const m = { ...a };
  for (const [k, v] of Object.entries(b)) m[k] = (m[k] || 0) + v;
  return m;
}

// ---------------------------------------------------------------- binders

export const SORT_MODES = { ASPECT: "Aspect", SET: "Set and number", NAME: "Name", COST: "Cost, low first", VALUE: "Price, high first", MANUAL: "My own order" };
export const SWU_RARITIES = ["Common", "Uncommon", "Rare", "Legendary", "Special"];
export const SWU_TYPES = ["Leader", "Base", "Unit", "Event", "Upgrade"];
/** What the filter menus go by (controls.js); every Star Wars version is a card of its own here. */
export const FITS = { card: { type: (c, v) => c.type === v }, print: { set: (c, v) => c.set === v, rarity: (c, v) => c.rarity === v } };
export const filterMenus = (db) => [
  { k: "set", label: "Set", all: "All sets", opts: db.sets },
  { k: "type", label: "Type", all: "All types", opts: SWU_TYPES.map((k) => [k, k]) },
  { k: "rarity", label: "Rarity", all: "All rarities", opts: SWU_RARITIES.map((k) => [k, k]) },
];
export const swuFits = (c, f) => menusFit(FITS, f, c, [c]);

/** Exact aspect combination in binder order: per color alone, + white, + black, double; then white, black, neutral. */
export function aspectGroup(c) {
  const colors = c.aspects.filter((a) => COLORS.includes(a));
  const morals = c.aspects.filter((a) => a === "Heroism" || a === "Villainy");
  if (colors.length) {
    const ci = Math.min(...colors.map((a) => COLORS.indexOf(a)));
    let sub = 4;
    if (colors.length === 1 && !morals.length) sub = 0;
    else if (colors.length === 1 && morals.length === 1 && morals[0] === "Heroism") sub = 1;
    else if (colors.length === 1 && morals.length === 1 && morals[0] === "Villainy") sub = 2;
    else if (colors.length === 2 && colors[0] === colors[1] && !morals.length) sub = 3;
    return ci * 10 + sub;
  }
  if (morals.length === 1) return morals[0] === "Heroism" ? 40 : 41;
  return morals.length ? 45 : 50;
}

export const aspectLabel = (c) => (c.aspects.length ? c.aspects.map((a) => COLOR_NAMES[a]).join(" + ") : "Neutral");
/** Better versions first: serialized, showcase, prestige, hyperspace foil, foil, hyperspace, normal. */
export function variantRank(v) {
  if (!v) return 9;
  if (v.includes("Serialized")) return 0;
  if (v.includes("Showcase")) return 1;
  if (v === "Prestige Foil") return 2;
  if (v.includes("Prestige")) return 3;
  return { "Hyperspace Foil": 4, Foil: 5, Hyperspace: 6, Normal: 7 }[v] ?? 8;
}
const typeRank = (c) => (c?.type === "Leader" ? 0 : c?.type === "Base" ? 1 : 2);

export function sortSlots(slots, mode, db) {
  const card = (s) => db.byId.get(s.id);
  const setIdx = (s) => { const i = db.setOrder.indexOf(card(s)?.set); return i < 0 ? 999 : i; };
  const bySet = (a, b) => setIdx(a) - setIdx(b) || numOrBig(card(a)?.number) - numOrBig(card(b)?.number);
  // all versions of one card sit together, where its earliest printing would go, best version first
  const anchor = (s) => { const c = card(s); if (!c) return Infinity; const p = [...db.printings(c)].sort(db.order)[0]; const i = db.setOrder.indexOf(p.set); return (i < 0 ? 999 : i) * 100000 + numOrBig(p.number); };
  const together = (a, b) => anchor(a) - anchor(b) || variantRank(card(a)?.variant) - variantRank(card(b)?.variant);
  let sorted;
  if (mode === "MANUAL") sorted = [...slots].sort((a, b) => a.pos - b.pos);
  else if (mode === "ASPECT") sorted = [...slots].sort((a, b) =>
    (card(a) ? aspectGroup(card(a)) : 99) - (card(b) ? aspectGroup(card(b)) : 99) || typeRank(card(a)) - typeRank(card(b))
    || (card(a)?.cost ?? 99) - (card(b)?.cost ?? 99) || together(a, b) || bySet(a, b));
  else if (mode === "NAME") sorted = [...slots].sort((a, b) => (card(a)?.fullName || "").localeCompare(card(b)?.fullName || "") || together(a, b) || bySet(a, b));
  else if (mode === "COST") sorted = [...slots].sort((a, b) => (card(a)?.cost ?? 99) - (card(b)?.cost ?? 99) || together(a, b) || bySet(a, b));
  else if (mode === "VALUE") {
    // one copy's price in the chosen source (db.priceSrc, set by the app), else the other one; no price goes last
    const v = (s) => {
      const c = card(s); if (!c) return -1;
      const e = db.eur?.(c), u = c.foil ? c.usdFoil ?? c.usd : c.usd ?? c.usdFoil;
      return (db.priceSrc === "tcg" ? u ?? e : e ?? u) ?? -1;
    };
    sorted = [...slots].sort((a, b) => v(b) - v(a) || together(a, b) || bySet(a, b));
  }
  else sorted = [...slots].sort(bySet);
  return mode === "MANUAL" ? sorted : sorted.map((s, i) => ({ ...s, pos: i }));
}

/** Pockets as shown: in aspect order each group starts on a new 9-pocket page (null = empty pocket). */
export function layoutSlots(slots, mode, db) {
  const ordered = [...slots].sort((a, b) => a.pos - b.pos);
  if (mode !== "ASPECT") return ordered;
  const out = [];
  let last = null;
  for (const s of ordered) {
    const c = db.byId.get(s.id);
    const g = c ? aspectGroup(c) : 99;
    if (last !== null && g !== last) while (out.length % 9) out.push(null);
    out.push(s); last = g;
  }
  return out;
}

/** Moves the slot at `from` to `to` (manual layout). */
export function moveSlot(slots, from, to) {
  const list = [...slots].sort((a, b) => a.pos - b.pos);
  if (from < 0 || from >= list.length) return slots;
  const [s] = list.splice(from, 1);
  list.splice(Math.max(0, Math.min(to, list.length)), 0, s);
  return list.map((x, i) => ({ ...x, pos: i }));
}

// ---------------------------------------------------------------- bling up

/**
 * Bling up: every card of a deck (leaders, base, main deck, sideboard) in its best-looking version, by variantRank
 * (Showcase, Prestige, then Hyperspace Foil, Foil, Hyperspace, Normal; numbered Serialized cards are left out). printings(c) lists a card's versions.
 * ownedOnly: use the best versions owned first (copies owned are shared out across this deck); copies not owned in any version stay as
 * they were. Otherwise the best version of all, owned or not. Returns {deck, changes: [{name, from: [id], to: [[id, n]]}]}.
 */
export function blingUp(deck, byId, printings, owned = {}, ownedOnly = false) {
  const left = { ...owned };
  // numbered Serialized cards are one of a kind: never suggested, only kept where the deck already has one
  const order = (c) => printings(c).filter((p) => p.id === c.id || !String(p.variant || "").includes("Serialized")).sort((a, b) => variantRank(a.variant) - variantRank(b.variant)
    || (a.id === c.id ? -1 : b.id === c.id ? 1 : 0) || (a.set === c.set ? -1 : b.set === c.set ? 1 : 0));
  const pick = (c, n) => {
    const vs = order(c);
    if (!ownedOnly) return [[vs[0].id, n]];
    const out = []; let r = n;
    for (const v of vs) {
      const k = Math.min(left[v.id] || 0, r);
      if (k > 0) { out.push([v.id, k]); left[v.id] -= k; r -= k; }
      if (!r) break;
    }
    if (r) out.push([c.id, r]);
    return out;
  };
  const changes = [];
  const note = (c, from, to) => {
    const a = Object.entries(from).sort().join(), b = [...to].sort().map(([i, n]) => `${i},${n}`).join();
    if (a !== b) changes.push({ name: c.fullName, from: Object.keys(from), to });
  };
  const one = (id) => {
    const c = id && byId.get(id); if (!c) return id || null;
    const to = pick(c, 1); note(c, { [id]: 1 }, to); return to[0][0];
  };
  const section = (cards) => {
    const groups = new Map(), out = {};
    for (const [id, n] of Object.entries(cards || {})) {
      const c = byId.get(id);
      if (!c) { out[id] = (out[id] || 0) + n; continue; }
      const g = groups.get(c.identity) || { c, n: 0, from: {} };
      g.n += n; g.from[id] = (g.from[id] || 0) + n; groups.set(c.identity, g);
    }
    for (const g of groups.values()) {
      const to = pick(g.c, g.n); note(g.c, g.from, to);
      for (const [id, n] of to) out[id] = (out[id] || 0) + n;
    }
    return out;
  };
  const leader = one(deck.leader), leader2 = deck.leader2 !== undefined ? one(deck.leader2) : undefined, base = one(deck.base);
  const res = { ...deck, leader, base, cards: section(deck.cards), side: section(deck.side) };
  if (leader2 !== undefined) res.leader2 = leader2;
  return { deck: res, changes };
}

/** Fancy versions (not Normal) the given decks use and you don't own, for cards you do own enough copies of in some version
 *  (cards still missing altogether stay in the shopping list). [{card, n}], by name. */
export function blingNeeds(deckMaps, owned, byId) {
  const need = new Map(), needIdent = new Map();
  for (const d of deckMaps) for (const [id, n] of Object.entries(d)) {
    const c = byId.get(id); if (!c) continue;
    need.set(id, (need.get(id) || 0) + n);
    needIdent.set(c.identity, (needIdent.get(c.identity) || 0) + n);
  }
  const have = haveByIdentity(owned, byId);
  const out = [];
  for (const [id, n] of need) {
    const c = byId.get(id);
    if (variantRank(c.variant) >= 7) continue;
    if ((have.get(c.identity) || 0) < needIdent.get(c.identity)) continue;
    const short = n - (owned[id] || 0);
    if (short > 0) out.push({ card: c, n: short });
  }
  return out.sort((a, b) => a.card.fullName.localeCompare(b.card.fullName) || variantRank(a.card.variant) - variantRank(b.card.variant));
}

// ---------------------------------------------------------------- shopping

export function ownedMap(user) {
  const m = {};
  for (const b of user.binders) for (const s of b.slots) m[s.id] = (m[s.id] || 0) + s.qty;
  return m;
}

function haveByIdentity(owned, byId) {
  const have = new Map();
  for (const [id, n] of Object.entries(owned)) { const c = byId.get(id); if (c) have.set(c.identity, (have.get(c.identity) || 0) + n); }
  return have;
}

/** Cards needed to build all given decks at once, against copies owned in any printing. */
export function missingFor(deckMaps, owned, byId) {
  const need = new Map(), sample = new Map();
  for (const d of deckMaps) for (const [id, n] of Object.entries(d)) {
    const c = byId.get(id); if (!c) continue;
    need.set(c.identity, (need.get(c.identity) || 0) + n);
    if (!sample.has(c.identity)) sample.set(c.identity, c);
  }
  const have = haveByIdentity(owned, byId);
  return [...need].map(([k, n]) => ({ identity: k, sample: sample.get(k), needed: n, owned: have.get(k) || 0, missing: Math.max(0, n - (have.get(k) || 0)) }))
    .filter((x) => x.missing > 0).sort((a, b) => a.sample.fullName.localeCompare(b.sample.fullName));
}

/** Exact printings to add so a deck is fully owned: the deck's own (bling) printings first. */
export function toAdd(deck, owned, byId) {
  const have = haveByIdentity(owned, byId);
  const groups = new Map();
  for (const [id, n] of Object.entries(deck)) {
    const c = byId.get(id); if (!c) continue;
    if (!groups.has(c.identity)) groups.set(c.identity, []);
    groups.get(c.identity).push([id, n]);
  }
  const out = {};
  for (const [ident, es] of groups) {
    let missing = es.reduce((a, e) => a + e[1], 0) - (have.get(ident) || 0);
    for (const [id, n] of es) {
      const gap = Math.min(Math.max(0, n - (owned[id] || 0)), missing);
      if (gap > 0) { out[id] = (out[id] || 0) + gap; missing -= gap; }
    }
    if (missing > 0) out[es[0][0]] = (out[es[0][0]] || 0) + missing;
  }
  return out;
}

/** Deck cards as shown: the printings you own replace the listed ones; returns id -> {count, missing}. */
export function shownCards(part, owned, db) {
  const out = new Map();
  const add = (id, n, miss) => { const o = out.get(id) || { count: 0, missing: 0 }; out.set(id, { count: o.count + n, missing: o.missing + miss }); };
  const groups = new Map();
  for (const [id, n] of Object.entries(part)) {
    const c = db.byId.get(id); if (!c) continue;
    if (!groups.has(c.identity)) groups.set(c.identity, []);
    groups.get(c.identity).push([id, n]);
  }
  for (const es of groups.values()) {
    let left = es.reduce((a, e) => a + e[1], 0);
    const avail = new Map();
    for (const p of db.printings(db.byId.get(es[0][0]))) if ((owned[p.id] || 0) > 0) avail.set(p.id, owned[p.id]);
    const taken = {};
    for (const [id, n] of es) {
      const k = Math.min(n, avail.get(id) || 0, left);
      if (k > 0) { add(id, k, 0); avail.set(id, avail.get(id) - k); taken[id] = k; left -= k; }
    }
    for (const [id, a] of avail) { const k = Math.min(a, left); if (k > 0) { add(id, k, 0); left -= k; } }
    for (const [id, n] of es) { const k = Math.min(n - (taken[id] || 0), left); if (k > 0) { add(id, k, k); left -= k; } }
  }
  return out;
}

/** Cardmarket "Add Deck List" format. */
export const wantsList = (needs) => needs.map((n) => `${n.missing} ${n.sample.fullName}`).join("\n");

// ---------------------------------------------------------------- user data (same JSON as Android)

const toCounts = (arr) => {
  const m = {};
  for (const x of arr || []) { const n = Math.max(0, Math.min(99, parseInt(x.count, 10) || 0)); if (typeof x.id === "string" && n > 0) m[x.id] = (m[x.id] || 0) + n; }
  return m;
};
const countsJson = (m) => Object.entries(m).map(([id, count]) => ({ id, count }));
const clip = (s, n) => String(s ?? "").slice(0, n);
/** "1 card", "3 cards". */
export const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;

// Premier decks are saved exactly as before (the Android app reads this format); Twin Suns adds two fields.
const twin = (d) => (swuFormat(d) === "twinsuns" ? { format: "twinsuns", leader2: typeof d.leader2 === "string" && d.leader2 ? d.leader2 : null } : {});
export function encodeUser(u) {
  return JSON.stringify({
    version: 2,
    binders: u.binders.map((b) => withCover({ id: b.id, name: b.name, trade: b.trade, sort: b.sort, slots: b.slots.map(slotOut) }, b)),
    decks: u.decks.map((d) => ({ id: d.id, name: d.name, ...twin(d), leader: d.leader || "", base: d.base || "", cards: countsJson(d.cards), side: countsJson(d.side), check: [...d.check], starter: d.starter })),
    ...wantsOut(u),
  });
}

export function decodeUser(text) {
  const o = JSON.parse(text);
  if (!Array.isArray(o.binders) || !Array.isArray(o.decks)) throw new Error("Not data from The Collector");
  const binders = o.binders.map((b) => withCover({
    id: Number(b.id), name: clip(b.name, 60), trade: !!b.trade, sort: SORT_MODES[b.sort] ? b.sort : "SET",
    slots: (b.slots || []).filter((s) => typeof s.id === "string").map((s, j) => slotIn({ id: s.id, qty: Math.max(1, Math.min(999, parseInt(s.qty, 10) || 1)), pos: Number.isInteger(s.pos) ? s.pos : j }, s)),
  }, b));
  let decks = o.decks.map((d) => ({
    id: Number(d.id), name: clip(d.name, 60), ...twin(d), leader: d.leader || null, base: d.base || null,
    cards: toCounts(d.cards), side: toCounts(d.side), check: new Set((d.check || []).filter((x) => typeof x === "string")), starter: !!d.starter,
  }));
  if ((o.version || 1) < 2) decks = decks.reverse(); // version 1 kept decks oldest-first
  return { binders, decks, ...wantsIn(o) };
}

/** SWUDB / Karabast deck JSON. */
export function deckExport(d) {
  const o = { metadata: { name: d.name, author: "The Collector" } };
  if (d.leader) o.leader = { id: d.leader, count: 1 };
  if (d.leader2) o.secondleader = { id: d.leader2, count: 1 };
  if (d.base) o.base = { id: d.base, count: 1 };
  o.deck = countsJson(d.cards);
  o.sideboard = countsJson(d.side);
  return JSON.stringify(o, null, 2);
}

export function deckImport(text, id) {
  const o = JSON.parse(String(text).trim());
  return {
    id, name: clip(o.metadata?.name || "Imported deck", 60), ...twin({ format: o.secondleader?.id ? "twinsuns" : "premier", leader2: o.secondleader?.id }),
    leader: o.leader?.id || null, base: o.base?.id || null,
    cards: toCounts(o.deck), side: toCounts(o.sideboard), check: new Set(), starter: false,
  };
}

/**
 * Any deck file: SWUDB or Karabast deck JSON, The Collector's own .json or .csv (sections kept),
 * or a text list (headings like "Leader", "Base", "Sideboard" are used; otherwise leaders and the base are found by card type).
 * Returns the deck and the lines that matched no card.
 */
export function deckImportAny(text, id, db) {
  const t = String(text || "").replace(/^\uFEFF/, "").trim();
  if (!t) throw new Error("The list is empty");
  const ours = ourList(t);
  if (!ours && t[0] === "{") {
    let o; try { o = JSON.parse(t); } catch { throw new Error("That isn't valid JSON"); }
    if (o.leader || o.deck) return { deck: deckImport(t, id), unmatched: [] };
  }
  let groups;
  if (ours) groups = ourGroups(ours.rows);
  else {
    groups = []; let sec = "", lines = [];
    for (const raw of t.split(/\r?\n/)) {
      const h = /^(?:\/\/\s*)?(leaders?|bases?|deck|main ?deck|sideboard)s?\s*(?:\(\d+\))?:?$/i.exec(raw.trim());
      if (h) { if (lines.length) groups.push([sec, lines.join("\n")]); sec = h[1]; lines = []; } else lines.push(raw);
    }
    if (lines.join("").trim()) groups.push([sec, lines.join("\n")]);
  }
  const d = { id, name: clip(ours?.meta.name || "Imported deck", 60), leader: null, base: null, cards: {}, side: {}, check: new Set(), starter: false };
  const leaders = [], unmatched = [];
  for (const [sec, body] of groups) {
    if (!body.trim()) continue;
    const r = importSwuCollection(body, db);
    unmatched.push(...r.unmatched);
    const side = /^side/i.test(sec);
    for (const [k, n] of Object.entries(r.add)) {
      const c = db.byId.get(k);
      if (!side && c?.type === "Leader" && leaders.length < 2) leaders.push(k);
      else if (!side && c?.type === "Base" && !d.base) d.base = k;
      else { const into = side ? d.side : d.cards; into[k] = Math.min(99, (into[k] || 0) + n); }
    }
  }
  d.leader = leaders[0] || null;
  const twinsuns = leaders.length > 1 || /twin/i.test(ours?.meta.format || "");
  return { deck: { ...d, ...twin({ format: twinsuns ? "twinsuns" : "premier", leader2: leaders[1] || null }) }, unmatched };
}

// ---------------------------------------------------------------- collection CSV import (HoloScan and similar)

/** Minimal CSV parser (quoted fields, commas, CRLF). Returns rows of strings. */
export function parseCsv(text) {
  const rows = [];
  let row = [], f = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += ch;
    } else if (ch === '"') q = true;
    else if (ch === ",") { row.push(f); f = ""; }
    else if (ch === "\n" || ch === "\r") { if (ch === "\r" && text[i + 1] === "\n") i++; row.push(f); rows.push(row); row = []; f = ""; }
    else f += ch;
  }
  if (f || row.length) { row.push(f); rows.push(row); }
  return rows.filter((r) => r.some((x) => x.trim()));
}

/**
 * Star Wars: Unlimited collection CSV (HoloScan: Set,CardNumber,Count,IsFoil,Variant).
 * Foils of older sets live under the same number with an "F" suffix in our data.
 * Returns {add: {cardId: count}, lines, cards, unmatched: [{label, count}]}.
 */
export function importSwuCsv(text, byId) {
  const rows = parseCsv(text.replace(/^\uFEFF/, ""));
  if (!rows.length) throw new Error("The file is empty");
  const head = rows[0].map((h) => h.trim().toLowerCase());
  const col = (...names) => head.findIndex((h) => names.includes(h));
  const iSet = col("set", "set code", "setcode"), iNum = col("cardnumber", "card number", "number", "collector number");
  const iCount = col("count", "quantity", "qty"), iFoil = col("isfoil", "foil");
  if (iSet < 0 || iNum < 0) throw new Error("This CSV has no Set and CardNumber columns");
  const add = {}, unmatched = [];
  let lines = 0, cards = 0;
  for (const r of rows.slice(1)) {
    const set = (r[iSet] || "").trim().toUpperCase(), num = (r[iNum] || "").trim();
    if (!set || !num) continue;
    const count = Math.max(0, Math.min(999, parseInt(r[iCount] ?? "1", 10) || (iCount < 0 ? 1 : 0)));
    if (!count) continue;
    const foil = /^(true|yes|1|foil)$/i.test((r[iFoil] || "").trim());
    lines++; cards += count;
    const candidates = [`${set}_${num}`, `${set}_${num.padStart(3, "0")}`];
    let card = candidates.map((k) => byId.get(k)).find(Boolean);
    if (card && foil && !card.foil && byId.get(card.id + "F")) card = byId.get(card.id + "F");
    if (!card) { unmatched.push({ label: `${set} ${num}`, count }); continue; }
    add[card.id] = (add[card.id] || 0) + count;
  }
  return { add, lines, cards, unmatched };
}

/**
 * A collection in any of the formats people export: CSV (HoloScan and similar), JSON (SWUDB/Karabast deck,
 * or a list of {id|set+number, count, foil}), or a text list. Text lines look like "3 Luke Skywalker, Faithful Friend",
 * "3x SOR 5", "SOR_005 x2" or The Collector's own "2x Name (SOR 5, Hyperspace)". Names without a set use the Normal version.
 */
export function importSwuCollection(text, db) {
  text = text.replace(/^\uFEFF/, "").trim();
  if (!text) throw new Error("The file is empty");
  if (/^[[{]/.test(text)) return swuJson(text, db);
  const first = text.split(/\r?\n/, 1)[0].toLowerCase();
  if (first.includes(",") && /\b(set|setcode|set code)\b/.test(first) && /number|cardnumber/.test(first)) return importSwuCsv(text, db.byId);
  return swuText(text, db);
}

function swuFind(db, set, num, foil) {
  set = String(set || "").trim().toUpperCase(); num = String(num || "").trim();
  let c = db.byId.get(`${set}_${num}`) || db.byId.get(`${set}_${num.padStart(3, "0")}`);
  if (c && foil && !c.foil && db.byId.get(c.id + "F")) c = db.byId.get(c.id + "F");
  return c || null;
}
function swuByName(db, name, set) {
  let ps = db.byIdentity.get(name.trim().toLowerCase().replace(/\s+-\s+/, ", "));
  if (ps && set) ps = ps.filter((p) => p.set === set);
  return ps?.length ? ps.find((p) => p.variant === "Normal") || ps[0] : null;
}

function swuCollect(items) {
  const add = {}, unmatched = [];
  let lines = 0, cards = 0;
  for (const { card, count, label } of items) {
    if (!(count > 0)) continue;
    lines++; cards += count;
    if (card) add[card.id] = (add[card.id] || 0) + count; else unmatched.push({ label, count });
  }
  return { add, lines, cards, unmatched };
}

function swuJson(text, db) {
  let o;
  try { o = JSON.parse(text); } catch { throw new Error("That isn't valid JSON"); }
  const items = [];
  const one = (x, n = 1) => {
    if (!x || typeof x !== "object") return;
    const count = Math.max(0, Math.min(999, parseInt(x.count ?? x.qty ?? x.quantity ?? n, 10) || 0));
    const foil = x.foil === true || /^(true|yes|1|foil)$/i.test(String(x.foil ?? x.isFoil ?? ""));
    let card = null, label;
    if (x.id) { card = db.byId.get(String(x.id)) || null; label = String(x.id); if (card && foil && !card.foil && db.byId.get(card.id + "F")) card = db.byId.get(card.id + "F"); }
    else if (x.set && (x.number ?? x.cardNumber)) { card = swuFind(db, x.set, x.number ?? x.cardNumber, foil); label = `${x.set} ${x.number ?? x.cardNumber}`; }
    else if (x.name) { card = swuByName(db, x.subtitle ? `${x.name}, ${x.subtitle}` : x.name); label = String(x.name); }
    else return;
    items.push({ card, count, label });
  };
  const list = Array.isArray(o) ? o : Array.isArray(o.cards) ? o.cards : null;
  if (list) list.forEach((x) => one(x));
  else {
    // SWUDB / Karabast deck JSON: leader, base, deck and sideboard all count as cards you have
    if (!o.deck && !o.leader) throw new Error("This JSON has no cards in a format The Collector knows");
    one(o.leader); one(o.secondleader); one(o.base);
    (o.deck || []).forEach((x) => one(x)); (o.sideboard || []).forEach((x) => one(x));
  }
  if (!items.length) throw new Error("No cards found in this JSON");
  return swuCollect(items);
}

function swuText(text, db) {
  const items = [];
  for (let line of text.split(/\r?\n/)) {
    line = line.trim();
    if (!line || /^(\/\/|#)/.test(line) || /^(leader|base|deck|sideboard|main ?deck)s?:?$/i.test(line) || /^total/i.test(line) || /^(binder|trade binder):/i.test(line)) continue;
    line = line.replace(/\s+~?€[\d.,]+$/, "");
    let count = 1, m;
    if ((m = /^(\d+)\s*x?\s+(.+)$/i.exec(line))) { count = Number(m[1]); line = m[2]; }
    else if ((m = /^(.+?)\s+x\s*(\d+)$/i.exec(line))) { count = Number(m[2]); line = m[1]; }
    count = Math.min(999, count);
    let card = null, tag;
    [line, tag] = tcgTag(line); // TCGplayer's "Name - Subtitle [SOR]": the set picks the printing
    const foil = /\bfoil\b/i.test(line);
    if ((m = /^([A-Z0-9]{2,5})[_ ](\d+[A-Z]?)$/i.exec(line))) card = swuFind(db, m[1], m[2], foil);
    else if ((m = /\(([A-Z0-9]{2,5}) (\d+[A-Z]?)[,)]/i.exec(line))) card = swuFind(db, m[1], m[2], foil) || swuByName(db, line.slice(0, m.index));
    else card = (tag && swuByName(db, line, tag)) || swuByName(db, line);
    items.push({ card, count, label: line });
  }
  if (!items.length) throw new Error("No cards found in this list");
  return swuCollect(items);
}
