// One Piece side. Run with: node --test tests/*.test.mjs
// Uses tests/fixtures/onepiece-cards.json, made by: python3 -I tools/build_onepiece.py tests/fixtures/onepiece-groups.json
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  OnePieceDb, group, coloursExactly, cardMatches, sortSlots, layoutSlots, addToBinder, ownedByCard, encodeOnePiece, decodeOnePiece,
  importOnePieceCollection, findCard, deckIssues, deckCounts, deckNeeds, deckText, importOnePieceDeck, blockOf, rotatedBlocks, standardProblem,
  fitsLeader, uncheckedBlocks, hex, ATTRIBUTES,
} from "../js/onepiece-logic.js";
import { parseCsv } from "../js/logic.js";
import { install } from "../js/onepiece.js";

const db = new OnePieceDb(JSON.parse(readFileSync(new URL("./fixtures/onepiece-cards.json", import.meta.url))), { createdAt: "2026-12-22", p: { 453601: 0.4 }, u: { 453506: 30.25 } });
const card = (num) => db.cards.find((c) => c.number === num);

test("card data: defaults, versions, pictures, prices", () => {
  const luffy = card("OP01-003");
  assert.equal(luffy.name, "Monkey.D.Luffy");
  assert.equal(luffy.def, "453507"); // the regular printing, not the parallel
  assert.deepEqual(db.printingKeys(luffy), ["453507", "453506"]);
  assert.equal(db.printing("453506").version, "Parallel");
  assert.equal(db.img(db.printing("453507")), "https://tcgplayer-cdn.tcgplayer.com/product/453507_200w.jpg");
  assert.equal(db.img(db.printing("453507"), true), "https://tcgplayer-cdn.tcgplayer.com/product/453507_in_1000x1000.jpg");
  assert.equal(card("OP01-025").def, "453600"); // home set before the promo reprint
  assert.deepEqual(db.price("453506"), [null, 30.25]);
  assert.deepEqual(db.price("453601"), [0.4, null]);
  assert.ok(luffy.leader && !luffy.don);
  assert.equal(luffy.colours, "RG");
  assert.deepEqual(db.types, ["Leader", "Character", "DON!!"]);
  assert.ok(db.cards.some((c) => c.don));
});

test("colour filter is exact; groups; search", () => {
  const law = card("OP01-002"), nami = card("OP01-016");
  assert.ok(coloursExactly(law, ["R", "G"]) && !coloursExactly(law, ["R"]) && coloursExactly(nami, ["R"]));
  assert.equal(group(law), "Several colours");
  assert.equal(group(nami), "Red");
  assert.equal(group(db.cards.find((c) => c.don)), "DON!!");
  const own = new Map();
  assert.ok(cardMatches(nami, { q: "op01-016" }, own));
  assert.ok(cardMatches(nami, { q: "straw hat" }, own));
  assert.ok(cardMatches(card("OP01-025"), { rarity: "P" }, own)); // a promo printing counts
  assert.ok(!cardMatches(nami, { type: "Leader" }, own));
  assert.ok(cardMatches(card("OP01-025"), { set: "OP-PR" }, own));
});

test("binder sorting by colour: leaders open their colour, new pages per colour", () => {
  let u = { binders: [{ id: 1, name: "B", sort: "COLOUR", slots: [] }], decks: [] };
  for (const k of ["453600", "453601", "453505", "453507", "470001"]) u = addToBinder(u, 1, k, 1, db);
  const order = [...u.binders[0].slots].sort((a, b) => a.pos - b.pos).map((s) => db.cardOf(s.id).number || "DON");
  assert.deepEqual(order, ["OP01-016", "OP01-025", "OP01-003", "OP01-002", "DON"]);
  const cells = layoutSlots(u.binders[0].slots, "COLOUR", db);
  assert.equal(cells.length, 19); // red page, several-colours page, DON!! page
  const num = sortSlots(u.binders[0].slots, "NUMBER", db).sort((a, b) => a.pos - b.pos).map((s) => db.cardOf(s.id).number);
  assert.deepEqual(num.slice(0, 4), ["OP01-002", "OP01-003", "OP01-016", "OP01-025"]);
  assert.equal(ownedByCard(u, db).get(card("OP01-003").i), 1);
});

test("saved data round trip", () => {
  const u = { binders: [{ id: 5, name: "Main", trade: true, sort: "NUMBER", colour: "red", slots: [{ id: "453507", qty: 2, pos: 0 }] }], decks: [{ id: 9, name: "Luffy", format: "standard", leader: "453507", cards: { 453601: 4 } }] };
  const back = decodeOnePiece(encodeOnePiece(u));
  assert.deepEqual(back.binders[0].slots, [{ id: "453507", qty: 2, pos: 0 }]);
  assert.equal(back.binders[0].sort, "NUMBER");
  assert.equal(back.decks[0].leader, "453507");
  assert.throws(() => decodeOnePiece(JSON.stringify({ format: "collector-sorcery", binders: [] })));
});

test("collection import: numbers, names, versions, CSV, JSON", () => {
  assert.equal(findCard(db, "Monkey.D.Luffy (003)", ""), card("OP01-003"));
  assert.equal(findCard(db, "", "OP01-016"), card("OP01-016"));
  const t = importOnePieceCollection("4x OP01-016\n2 Roronoa Zoro\n1 Monkey.D.Luffy (003) (Parallel)\n1 Nobody", db, parseCsv);
  assert.deepEqual(t.add, { 453601: 4, 453600: 2, 453506: 1 });
  assert.deepEqual(t.unmatched, [{ label: "Nobody", count: 1 }]);
  const c = importOnePieceCollection("Quantity,Name,Set,Number,Finish,Price EUR,ID\n3,Roronoa Zoro,OP-PR,OP01-025,Pre-Release,,470000\n1,Nami,,OP01-016,,,", db, parseCsv);
  assert.deepEqual(c.add, { 470000: 3, 453601: 1 });
  const j = importOnePieceCollection(JSON.stringify({ app: "The Collector", cards: [{ quantity: 2, name: "Monkey.D.Luffy", number: "OP01-003", id: "453506" }] }), db, parseCsv);
  assert.deepEqual(j.add, { 453506: 2 });
});

test("the One Piece screen module loads (catches syntax errors)", () => {
  assert.equal(typeof install, "function");
});

test("deck rules: leader, colours, copies, size, bans, Standard blocks", () => {
  const law = card("OP01-002"), nami = card("OP01-016"), zoro = card("OP01-025");
  assert.ok(fitsLeader(nami, law) && !fitsLeader(law, nami));
  const d = { leader: law.def, format: "standard", cards: { [nami.def]: 4, [zoro.def]: 3, 470000: 2 } };
  assert.deepEqual(deckCounts(d, db), { total: 9, Character: 9, Event: 0, Stage: 0, Other: 0 });
  const issues = deckIssues(d, db, "2026-12-22");
  assert.ok(issues.includes("Roronoa Zoro (OP01-025): 5 copies, at most 4")); // the promo printing counts too
  assert.ok(issues.includes("The deck has 9 cards; it needs exactly 50"));
  assert.ok(issues.some((i) => i.startsWith("Roronoa Zoro (OP01-025) is Block 1")));
  assert.ok(issues.some((i) => i.startsWith("Trafalgar Law (OP01-002) is Block 1")));
  assert.ok(!issues.some((i) => i.startsWith("Nami")) || !issues.some((i) => i.includes("OP01-016) is Block"))); // OP01-016 stays legal
  assert.ok(issues.includes("EB05-001 and OP01-002 can't be in the same deck") === false);
  assert.ok(!deckIssues({ ...d, format: "extra" }, db, "2026-12-22").some((i) => i.includes("Block")));
  assert.ok(deckIssues({ leader: nami.def, cards: {} }, db).includes("Nami isn't a leader card"));
  assert.ok(deckIssues({ leader: law.def, cards: { [card("OP01-003").def]: 1 } }, db).some((i) => i.includes("is a leader")));
  assert.equal(blockOf("OP05-119"), 2);
  assert.equal(blockOf("ST30-003"), null);
  assert.deepEqual(rotatedBlocks("2027-04-01"), [1, 2]);
  assert.equal(standardProblem(nami, "2026-12-22"), "");
  assert.equal(uncheckedBlocks({ leader: law.def, cards: {} }, db), 0);
  const need = deckNeeds(d, db, new Map([[zoro.i, 2]])).find((y) => y.c === zoro);
  assert.equal(need.missing, 3);
});

test("deck lists: 4xOP01-016 text round trip", () => {
  const law = card("OP01-002"), nami = card("OP01-016");
  const d = { leader: law.def, cards: { [nami.def]: 4, 453600: 2, 470000: 1 } };
  const text = deckText(d, db);
  assert.equal(text, "1xOP01-002\n4xOP01-016\n3xOP01-025");
  const back = importOnePieceDeck("Name: Law test\n" + text, db, parseCsv);
  assert.equal(back.leader, law.def);
  assert.equal(back.name, "Law test");
  assert.deepEqual(back.cards, { [nami.def]: 4, 453600: 3 });
  const named = importOnePieceDeck("1 Trafalgar Law (002)\n4 Nami", db, parseCsv);
  assert.equal(named.leader, law.def);
});

test("foil printings: TCGplayer sells them only as Foil; a product with a Normal price is not one", () => {
  assert.equal(db.printing("453506").foil, true); // Luffy (Parallel): Foil only
  assert.equal(db.printing("453600").foil, false); // priced as both Normal and Foil
  assert.equal(db.printing("453505").foil, false); // Normal only
});

test("colour hexagons: one slice per colour, first colour on the left", () => {
  const one = hex("R"), two = hex("RG");
  assert.equal((one.match(/class="hR"/g) || []).length, 1);
  assert.match(two, /class="hR" points="10\.00,11\.00 10\.00,21\.00 1\.34,16\.00 1\.34,6\.00 10\.00,1\.00"/); // left half
  assert.match(two, /class="hG"/);
  assert.equal((hex("RGB").match(/<polygon class="h[RGB]"/g) || []).length, 3);
  assert.doesNotMatch(two, /style=/); // the site's strict CSP allows no inline styles
});

test("attribute filter: a card with two attributes matches either", () => {
  assert.deepEqual(ATTRIBUTES, ["Strike", "Slash", "Special", "Ranged", "Wisdom"]);
  const c = { ...db.cards[0], attribute: "Slash/Strike" };
  assert.equal(cardMatches(c, { attrs: ["Strike"] }, new Map(), db), true);
  assert.equal(cardMatches(c, { attrs: ["Wisdom"] }, new Map(), db), false);
  assert.equal(cardMatches(c, { attrs: [] }, new Map(), db), true);
});
