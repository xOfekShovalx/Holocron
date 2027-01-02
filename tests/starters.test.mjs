// The ready-made decks of the other seven games: two or more per format, each read in full and legal where it says.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { byFormat, inFormatOrder } from "../js/starters.js";
import { parseCsv } from "../js/logic.js";

const at = (p) => new URL(`../${p}`, import.meta.url);
const read = (p) => JSON.parse(readFileSync(at(p)));
const have = (...p) => p.every((f) => existsSync(at(f)));

test("starter decks are listed format by format, with a heading only when there are several", () => {
  const F = { a: { name: "First" }, b: "Second (long)" }, L = [{ id: 1, format: "b" }, { id: 2, format: "a" }, { id: 3, format: "b" }];
  assert.deepEqual(inFormatOrder(L, F).map((d) => d.id), [2, 1, 3]);
  assert.equal(byFormat(inFormatOrder(L, F), F, (d) => `[${d.id}]`), "<h3>First</h3>[2]<h3>Second</h3>[1][3]");
  assert.equal(byFormat([L[0], L[2]], F, (d) => `[${d.id}]`), "[1][3]");
});

const GAMES = {
  mtg: { list: "MTG_STARTERS", formats: "MTG_FORMATS", files: ["mtg/cards.json", "mtg/sets.json"], db: "MtgDb", read: "importMtgDeck", args: [parseCsv], issues: "deckIssuesMtg" },
  fab: { list: "FAB_STARTERS", files: ["fab/cards.json"], db: "FabDb", read: "importFabDeck", args: [] },
  sorcery: { list: "SORCERY_STARTERS", skip: ["limited"], files: ["sorcery/cards.json"], db: "SorceryDb", read: "importSorceryDeck", args: [] },
  onepiece: { list: "ONEPIECE_STARTERS", files: ["onepiece/cards.json"], db: "OnePieceDb", read: "importOnePieceDeck", args: [parseCsv] },
  pokemon: { list: "POKEMON_STARTERS", files: ["pokemon/cards.json"], db: "PokemonDb", read: "importPokemonDeck", args: [parseCsv] },
  lorcana: { list: "LORCANA_STARTERS", files: ["lorcana/cards.json"], db: "LorcanaDb", read: "importLorcanaDeck", args: [parseCsv] },
};
for (const [g, G] of Object.entries(GAMES)) {
  const L = await import(`../js/${g}-logic.js`), list = (await import(`../js/${g}-starters.js`))[G.list];
  test(`${g}: at least two starter decks in every format, each with its own id and name`, () => {
    for (const f of Object.keys(L[G.formats || "FORMATS"])) if (!G.skip?.includes(f)) assert.ok(list.filter((d) => d.format === f).length >= 2, `${g} ${f}`);
    assert.equal(new Set(list.map((d) => d.id)).size, list.length);
    assert.equal(new Set(list.map((d) => d.name.slice(0, 60))).size, list.length);
  });
  // the day's rotations and bans can change a real deck later, so this only runs where the built card data is at hand
  test(`${g}: every starter deck is read in full and has no issues`, { skip: !have(...G.files) }, () => {
    const db = new L[G.db](...G.files.map(read));
    for (const s of list) {
      const r = L[G.read](s.list, db, ...G.args);
      assert.deepEqual(r.unmatched, [], s.name);
      assert.deepEqual(L[G.issues || "deckIssues"]({ ...r, format: s.format }, db), [], s.name);
    }
  });
}

test("a 60-card Magic list keeps its sideboard", async () => {
  const { MtgDb, importMtgDeck } = await import("../js/mtg-logic.js");
  const card = (name, k) => [name, "{R}", 1, "Instant", "", "R", "R", "", 0, [k], "", k];
  const db = new MtgDb({ formats: [], cards: [card("Lightning Bolt", "aaa:1"), card("Smash to Smithereens", "aaa:2")] }, [["aaa", "A", "2025-01-01", "core", 2]]);
  const r = importMtgDeck("4 Lightning Bolt\n\nSideboard\n3 Smash to Smithereens", db, parseCsv);
  assert.deepEqual([r.cards, r.side, r.commanders, r.unmatched], [{ "aaa:1": 4 }, { "aaa:2": 3 }, [], []]);
});
