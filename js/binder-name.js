// The Collector: the name a collection import gives its new binder (Ofek's pick: a name box on the import screen,
// filled in from the file's name). File names, lists and linked pages are untrusted text: names are cleaned and cut here,
// and escaped wherever they're shown.

const MAX = 60; // the same limit as every other binder and deck name
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Cuts to n UTF-16 units without splitting an emoji or other two-unit character. */
function cut(s, n) {
  if (s.length <= n) return s;
  const c = s.charCodeAt(n - 1);
  return s.slice(0, c >= 0xd800 && c <= 0xdbff ? n - 1 : n).trim();
}
/** One tidy line: no control characters or invisible direction marks (they can make a name read differently than it is). */
export function cleanName(s) {
  const t = String(s ?? "").slice(0, 2000).normalize("NFC").replace(/[\u0000-\u001f\u007f-\u009f]+/g, " ").replace(/[\u200b\u200e\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, "").replace(/\s+/g, " ").trim();
  return cut(t, MAX);
}
/** "Trades_Poznan (1).csv" -> "Trades Poznan": no folder, file ending, browser copy number or The Collector's own " TCGplayer" ending. */
export function nameFromFile(file) {
  const t = String(file ?? "").slice(0, 2000).split(/[\\/]/).pop().replace(/\.(csv|tsv|json|txt)$/i, "").replace(/\s*\(\d{1,3}\)$/, "").replace(/ TCGplayer$/, "").replace(/_+/g, " ");
  return cleanName(t);
}
/** The name a list carries itself: The Collector's .json download, SWUDB's deck JSON, or a "Name: …" first line. "" when it has none. */
export function nameFromText(text) {
  const t = String(text ?? "").replace(/^\uFEFF/, "").trimStart();
  if (t[0] === "{") {
    let o; try { o = JSON.parse(t); } catch { return ""; }
    const n = o?.app === "The Collector" ? o.name : o?.metadata?.name;
    return typeof n === "string" ? cleanName(n) : "";
  }
  const m = /^name:[ \t]*([^\r\n]+)/i.exec(t);
  return m ? cleanName(m[1]) : "";
}
export const dateName = (d = new Date()) => `Imported ${d.getDate()} ${MONTHS[d.getMonth()]}`;

const key = (s) => cleanName(s).toLowerCase();
/** The binder that already has this name (capitals don't matter), or null. */
export const sameName = (name, binders) => (key(name) && (binders || []).find((b) => key(b.name) === key(name))) || null;
/** The name itself, or "Trades (2)", "Trades (3)" … when binders already use it. */
export function freeName(name, binders) {
  const base = cleanName(name);
  if (!sameName(base, binders)) return base;
  for (let i = 2; ; i++) {
    const end = ` (${i})`, n = cut(base, MAX - end.length) + end;
    if (!sameName(n, binders)) return n;
  }
}

/** Called when a list is read: works out the starting name. A name the person typed stays. m is the import dialog's state. */
export function nameImport(m, text, file = "") {
  const linked = !file && m.linked && m.linked.text === text ? m.linked.name : "";
  m.baseName = nameFromText(text) || linked || nameFromFile(file) || dateName();
}
/** What the name box shows now, what importing will use, and the binder that name belongs to already (if any). */
export function importName(m, binders) {
  const base = m.baseName || dateName(), free = freeName(base, binders);
  const typed = m.newName != null, shown = typed ? m.newName : free, used = cleanName(shown) || free;
  return { shown, used, empty: !cleanName(shown), clash: sameName(typed && cleanName(shown) ? used : base, binders), renamed: used === free && free !== cleanName(base) };
}
