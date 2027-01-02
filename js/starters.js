// The Collector: every game's starting decks, kept in the order of its formats and shown under a heading per format.

/** The starter decks in the order of the game's formats (the order its "New deck" menu uses). */
export function inFormatOrder(decks, formats) {
  const at = (d) => { const i = Object.keys(formats).indexOf(d.format); return i < 0 ? 99 : i; };
  return decks.map((d, i) => [at(d), i, d]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map((y) => y[2]);
}
/** Rows with a heading where the format changes; none when a game's starter decks all share one format.
 * formats maps a format's key to its name or to an object with one; of finds the starter deck behind a row. */
export function byFormat(rows, formats, row, of = (y) => y) {
  const many = new Set(rows.map((y) => of(y).format)).size > 1;
  const name = (f) => { const F = formats?.[f]; return (typeof F === "string" ? F : F?.name || "").replace(/ \(.*\)$/, ""); };
  return rows.map((y, i) => {
    const f = of(y).format, head = many && (!i || of(rows[i - 1]).format !== f) ? name(f) : "";
    return (head ? `<h3>${head}</h3>` : "") + row(y);
  }).join("");
}
