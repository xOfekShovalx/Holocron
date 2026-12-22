// Reads a copy of TCGdex's open card database (github.com/tcgdex/cards-database, MIT licence) and writes the English
// cards as plain JSON for build_pokemon.py. The database is TypeScript object literals; this reads them as data with a
// small parser and never evaluates them, so nothing in the database can run code during the build.
// Usage: node tools/tcgdex_dump.mjs <cards-database folder> <out.json>
import { readFileSync, writeFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { join, dirname, resolve, relative, basename } from "node:path";

const [root, outFile] = process.argv.slice(2);
if (!root || !outFile) { console.error("usage: tcgdex_dump.mjs <cards-database> <out.json>"); process.exit(2); }
const DATA = resolve(root, "data");
const cache = new Map();

/** A small reader for the object literals the database is written in (strings, joined strings, numbers, true/false/null,
 * arrays, objects, comments, trailing commas and names of imported sets). It evaluates nothing, so a change in the database
 * can never run code in the build. */
function parseLiteral(src, pos, names, file) {
  let i = pos;
  const fail = (m) => { throw new Error(`${m} at ${i} in ${relative(DATA, file)}`); };
  const ws = () => {
    for (;;) {
      while (i < src.length && /\s/.test(src[i])) i++;
      if (src.startsWith("//", i)) { while (i < src.length && src[i] !== "\n") i++; continue; }
      if (src.startsWith("/*", i)) { const e = src.indexOf("*/", i + 2); if (e < 0) fail("open comment"); i = e + 2; continue; }
      return;
    }
  };
  const str = () => {
    const q = src[i++]; let o = "";
    while (i < src.length && src[i] !== q) {
      if (src[i] === "\\") {
        const n = src[++i];
        if (n === "u") { o += String.fromCharCode(parseInt(src.slice(i + 1, i + 5), 16)); i += 5; continue; }
        o += { n: "\n", t: "\t", r: "\r", b: "\b", f: "\f", "0": "\0" }[n] ?? n; i++; continue;
      }
      if (q === "`" && src.startsWith("${", i)) fail("template expression");
      o += src[i++];
    }
    if (src[i] !== q) fail("open string");
    i++; return o;
  };
  const ident = () => { const m = /^[A-Za-z_$][\w$]*/.exec(src.slice(i, i + 200)); if (!m) fail("unexpected character " + JSON.stringify(src[i])); i += m[0].length; return m[0]; };
  const value = () => {
    ws();
    const ch = src[i];
    if (ch === "{") {
      i++; const o = {};
      for (;;) {
        ws(); if (src[i] === "}") { i++; return o; }
        const k = src[i] === '"' || src[i] === "'" ? str() : /[0-9]/.test(src[i]) ? String(num()) : ident();
        ws();
        if (src[i] === ",") { if (!(k in names)) fail("unknown name " + k); o[k] = names[k]; i++; continue; } // shorthand { set, }
        if (src[i] === "}") { if (!(k in names)) fail("unknown name " + k); o[k] = names[k]; continue; }
        if (src[i] !== ":") fail("expected :");
        i++; o[k] = value(); ws();
        if (src[i] === ",") i++; else if (src[i] !== "}") fail("expected , or }");
      }
    }
    if (ch === "[") {
      i++; const a = [];
      for (;;) { ws(); if (src[i] === "]") { i++; return a; } a.push(value()); ws(); if (src[i] === ",") i++; else if (src[i] !== "]") fail("expected , or ]"); }
    }
    if (ch === '"' || ch === "'" || ch === "`") {
      let o = str(); // long texts are sometimes split as "..." + "..."
      for (;;) { const at = i; ws(); if (src[i] !== "+") { i = at; return o; } i++; ws(); if (!/["'`]/.test(src[i])) fail("expected a string after +"); o += str(); }
    }
    if (/[-+0-9.]/.test(ch)) return num();
    const id = ident();
    if (id === "true") return true; if (id === "false") return false; if (id === "null") return null; if (id === "undefined") return undefined;
    if (id in names) return names[id];
    fail("unknown name " + id);
  };
  const num = () => { const m = /^[-+]?(?:0x[0-9a-f]+|\d*\.?\d+(?:e[-+]?\d+)?)/i.exec(src.slice(i, i + 50)); if (!m) fail("bad number"); i += m[0].length; return Number(m[0]); };
  const v = value();
  return [v, i];
}

/** Reads one database file (with the sets and series it imports) and returns its default export. */
function load(file) {
  file = resolve(file);
  if (cache.has(file)) return cache.get(file);
  if (!file.startsWith(DATA + "/")) throw new Error("outside the data folder: " + file);
  const src = readFileSync(file, "utf8");
  const names = {};
  for (const m of src.matchAll(/^\s*import\s+(?:type\s+)?([^;\n]*?)\s+from\s+(['"])((?:\\.|(?!\2).)*)\2/gm)) {
    const what = m[1].trim(), from = m[3].replace(/\\(.)/g, "$1");
    if (/interfaces/.test(from) || what.startsWith("{")) continue;
    let p = resolve(dirname(file), from);
    if (!p.endsWith(".ts")) p += ".ts";
    if (!existsSync(p)) throw new Error(`missing import ${from} in ${relative(DATA, file)}`);
    names[what] = load(p);
  }
  const exp = /^\s*export\s+default\s+(\w+)/m.exec(src);
  if (!exp) throw new Error("no default export in " + relative(DATA, file));
  const decl = new RegExp(`^\\s*(?:export\\s+)?(?:const|let)\\s+${exp[1]}\\b[^=]*=`, "m").exec(src);
  if (!decl) throw new Error("no declaration of " + exp[1] + " in " + relative(DATA, file));
  const [value] = parseLiteral(src, decl.index + decl[0].length, names, file);
  cache.set(file, value);
  return value;
}

const walk = (d) => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : p.endsWith(".ts") ? [p] : []; });
const en = (v) => (v && typeof v === "object" ? v.en : v);
const out = { sets: {}, cards: [], skipped: 0, errors: [] };
for (const serieDir of readdirSync(DATA)) {
  const sp = join(DATA, serieDir);
  if (!statSync(sp).isDirectory() || /Pocket/i.test(serieDir)) continue; // TCG Pocket is the phone game, not paper cards
  for (const setName of readdirSync(sp)) {
    const setDir = join(sp, setName);
    if (!statSync(setDir).isDirectory() || !existsSync(setDir + ".ts")) continue;
    let set;
    try { set = load(setDir + ".ts"); } catch (e) { out.errors.push(String(e.message).slice(0, 200)); continue; }
    if (!en(set.name)) continue; // a set with no English name was not printed in English
    const rel = en(set.releaseDate) || (typeof set.releaseDate === "object" ? Object.values(set.releaseDate)[0] : set.releaseDate);
    out.sets[set.id] = { id: set.id, name: en(set.name), serie: set.serie?.id, serieName: en(set.serie?.name), released: rel || "",
      total: set.cardCount?.official || 0, code: set.abbreviations?.official || "", tcgOnline: set.tcgOnline || "", tp: set.thirdParty || {} };
    for (const f of walk(setDir)) {
      let c;
      try { c = load(f); } catch (e) { out.errors.push(String(e.message).slice(0, 200)); continue; }
      if (!en(c.name)) { out.skipped++; continue; } // not printed in English
      const local = relative(setDir, f).replace(/\.ts$/, "");
      out.cards.push({
        set: set.id, local, name: en(c.name), category: c.category, rarity: c.rarity, illustrator: c.illustrator || "",
        hp: c.hp ?? null, types: c.types || [], stage: c.stage || "", suffix: c.suffix || "", evolveFrom: en(c.evolveFrom) || "",
        trainerType: c.trainerType || "", energyType: c.energyType || "", mark: c.regulationMark || "", dex: c.dexId || [],
        retreat: c.retreat ?? null, weak: (c.weaknesses || []).map((w) => [w.type, w.value || ""]), resist: (c.resistances || []).map((w) => [w.type, w.value || ""]),
        abilities: (c.abilities || []).map((a) => [a.type || "", en(a.name) || "", en(a.effect) || ""]),
        attacks: (c.attacks || []).map((a) => [en(a.name) || "", (a.cost || []).join(","), a.damage ?? "", en(a.effect) || ""]),
        effect: en(c.effect) || "", item: c.item ? [en(c.item.name) || "", en(c.item.effect) || ""] : null,
        variants: c.variants ?? null, tp: c.thirdParty || {},
      });
    }
  }
}
// the Standard and Expanded lists (meta/legals.ts: regulation marks, series, banned cards), read with the same parser
const LEGALS = resolve(root, "meta", "legals.ts");
if (existsSync(LEGALS)) {
  try {
    const src = readFileSync(LEGALS, "utf8");
    out.legal = {};
    for (const m of src.matchAll(/^\s*export\s+const\s+(standard|expanded)\b[^=]*=/gm)) out.legal[m[1]] = parseLiteral(src, m.index + m[0].length, {}, LEGALS)[0];
  } catch (e) { out.errors.push("legals: " + String(e.message).slice(0, 200)); delete out.legal; }
}
writeFileSync(outFile, JSON.stringify(out));
console.log(`TCGdex: ${Object.keys(out.sets).length} English sets, ${out.cards.length} English cards, ${out.skipped} not in English, ${out.errors.length} files not read`);
for (const e of out.errors.slice(0, 40)) console.log("  " + e);
