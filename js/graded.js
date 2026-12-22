// The Collector, graded cards: a copy in a binder can be marked as graded, with who graded it and the grade.
// A binder slot keeps them as slot.graded = [{ co, grade }], one entry per graded copy (never more than slot.qty);
// the rest of the slot's copies are raw. Slots with no graded copies are saved exactly as before.

/** Grading companies to pick from; "Other" for any other. */
export const GRADERS = ["PSA", "BGS", "CGC", "SGC", "TAG", "ACE", "Other"];
/** Grades 1 to 10 in half steps, best first, plus "Authentic" (genuine, no number grade). */
export const GRADES = [...Array.from({ length: 19 }, (_, i) => String(10 - i / 2)), "Authentic"];

const clip = (s, n) => String(s ?? "").trim().slice(0, n);
/** One graded copy, read safely from saved data; null when it isn't one. */
export function cleanGrade(g) {
  if (!g || typeof g !== "object") return null;
  const co = GRADERS.includes(g.co) ? g.co : clip(g.co, 20) ? "Other" : null;
  const grade = GRADES.includes(String(g.grade)) ? String(g.grade) : null;
  if (!co || !grade) return null;
  const out = { co, grade };
  const cert = clip(g.cert, 30);
  if (cert) out.cert = cert;
  return out;
}
/** A slot's graded copies, cleaned and cut to its number of copies. */
export const gradedOf = (s) => (Array.isArray(s?.graded) ? s.graded.map(cleanGrade).filter(Boolean).slice(0, Math.max(0, s.qty | 0)) : []);
/** A slot as saved: id, qty, pos, and graded only when it has graded copies. */
export function slotOut(s) {
  const g = gradedOf(s);
  return g.length ? { id: s.id, qty: s.qty, pos: s.pos, graded: g } : { id: s.id, qty: s.qty, pos: s.pos };
}
/** Adds the saved graded copies (if any) to a slot just read from saved data. */
export function slotIn(slot, saved) {
  const g = gradedOf({ graded: saved?.graded, qty: slot.qty });
  return g.length ? { ...slot, graded: g } : slot;
}
/** After a slot's copies change: graded copies go last, so removing a copy takes a raw one first. */
export function fitGraded(s) {
  if (!s.graded) return s;
  const g = s.graded.slice(0, Math.max(0, s.qty));
  if (g.length === s.graded.length) return s;
  if (!g.length) { const { graded, ...rest } = s; return rest; }
  return { ...s, graded: g };
}
/** "PSA 10", "BGS 9.5", "CGC Authentic". */
export const gradeLabel = (g) => `${g.co} ${g.grade}`;
/** The badge text for a slot: its best grade, and "+N" when more copies are graded. */
export function gradeBadge(s) {
  const g = gradedOf(s);
  if (!g.length) return "";
  const rank = (x) => (x.grade === "Authentic" ? -1 : Number(x.grade));
  const best = g.reduce((a, b) => (rank(b) > rank(a) ? b : a));
  return gradeLabel(best) + (g.length > 1 ? ` +${g.length - 1}` : "");
}
/** The small "PSA 10" tag on a binder pocket (nothing when no copy in the slot is graded). */
export function gradeTag(s) {
  const t = gradeBadge(s);
  return t ? `<span class="gtag" title="Graded">${t.replace(/[&<>"']/g, "")}</span>` : "";
}
