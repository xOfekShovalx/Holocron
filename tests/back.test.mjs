import { test } from "node:test";
import assert from "node:assert/strict";
import { backSteps, depth, topLayer } from "../js/back.js";

/**
 * Chrome's rules for the Back button (chromium docs/history_manipulation_intervention.md): an entry added without a tap since the
 * last Back marks every entry of the page as skipped; a tap clears the marks; history.go() ignores them.
 */
class Phone {
  constructor(entries = [{ state: null }], index = entries.length - 1) {
    this.entries = entries; this.index = index; this.skip = false; this.tapped = false; this.closed = false; this.waiting = [];
    const p = this;
    this.history = {
      get state() { return p.entries[p.index].state; },
      replaceState(state) { p.entries[p.index] = { state }; },
      pushState(state) { if (!p.tapped) p.skip = true; p.entries.splice(p.index + 1); p.entries.push({ state }); p.index++; },
      go(n) { p.waiting.push(() => p.move(p.index + n)); },
      back() { this.go(-1); },
    };
  }
  move(to) { // there's no page before the app here, so going further back does nothing (as in the installed app)
    if (to < 0 || to >= this.entries.length || to === this.index) return;
    this.index = to; this.tapped = false; this.onpop(this.entries[to].state);
  }
  settle() { while (this.waiting.length) this.waiting.shift()(); }
  touch() { this.tapped = true; this.skip = false; }
  pressBack(n = 1) { if (this.skip || this.index - n < 0) this.closed = true; else { this.move(this.index - n); this.settle(); } }
}
/** A small stand-in for the app: the same layers as js/app.js, with none of the drawing. */
function app(phone = new Phone()) {
  const S = { home: true, tab: "cards", view: null, modal: null, menu: null, tree: null };
  const close = { menu: () => { S.menu = null; }, modal: () => { S.modal = null; }, treeGame: () => { S.tree = { g: null }; }, tree: () => { S.home = true; },
    view: () => { S.view = null; if (S.from) { S.home = "tree"; S.tree = { g: S.from }; S.from = null; } }, tab: () => { S.tab = "cards"; }, game: () => { S.home = true; } };
  const back = backSteps({ history: phone.history, depth: () => depth(S), close: () => close[topLayer(S)]() });
  phone.onpop = (state) => back.pop(state);
  return {
    S, phone, back,
    tap: async (change = {}) => { phone.touch(); back.tap(); Object.assign(S, change); back.changed(); await null; phone.settle(); },
    alone: async (change) => { Object.assign(S, change); back.changed(); await null; phone.settle(); }, // opens or closes without a tap
    where: () => topLayer(S),
  };
}
const DECK = [{ home: false }, { tab: "decks" }, { view: { type: "deck", id: 1 } }];
async function inDeck(phone) { const a = app(phone); for (const step of DECK) await a.tap(step); return a; }

test("the test phone closes an app that adds its entry back while handling Back (how it was before)", () => {
  const p = new Phone(); let steps = 0;
  p.touch(); p.history.pushState({}); p.onpop = () => { steps++; p.history.pushState({}); };
  p.pressBack(); assert.equal(steps, 1); assert.equal(p.closed, false);
  p.pressBack(); assert.equal(steps, 1); assert.equal(p.closed, true);
});

test("Back in a deck: closes the card, then the deck, the Decks tab and the game, with no tap in between", async () => {
  const a = await inDeck();
  await a.tap({ modal: { kind: "detail" } });
  const seen = [];
  for (let i = 0; i < 4; i++) { a.phone.pressBack(); seen.push(a.where()); }
  assert.deepEqual(seen, ["view", "tab", "game", null]);
  assert.equal(a.phone.closed, false);
  a.phone.pressBack(); assert.equal(a.phone.closed, true); // one Back on the first screen leaves
});

test("Back in a deck: many cards opened and closed, with Back or the Close button", async () => {
  const a = await inDeck();
  for (let i = 0; i < 40; i++) { await a.tap({ modal: { kind: "detail" } }); if (i % 3) a.phone.pressBack(); else await a.tap({ modal: null }); assert.equal(a.where(), "view"); }
  assert.ok(a.phone.entries.length <= 5, "history doesn't grow");
  a.phone.pressBack(); assert.equal(a.where(), "tab"); assert.equal(a.phone.closed, false);
});

test("a menu over a dialog closes first; two quick presses arriving as one step close two things", async () => {
  const a = await inDeck();
  await a.tap({ modal: { kind: "detail" } }); await a.tap({ menu: {} });
  a.phone.pressBack(); assert.equal(a.where(), "modal");
  a.phone.pressBack(2); assert.equal(a.where(), "tab");
});

test("leaving a deck with on-screen buttons keeps Back in step", async () => {
  const a = await inDeck();
  await a.tap({ view: null }); await a.tap({ tab: "cards" });
  a.phone.pressBack(); assert.equal(a.where(), null);
  a.phone.pressBack(); assert.equal(a.phone.closed, true);
});

test("the title button goes to the first screen from anywhere, and one Back leaves from there", async () => {
  const a = await inDeck();
  await a.tap({ home: true, view: null });
  assert.equal(a.phone.index, 0);
  a.phone.pressBack(); assert.equal(a.phone.closed, true);
});

test("a binder opened from All my binders goes back there", async () => {
  const a = app();
  await a.tap({ home: "tree", tree: { g: null } }); await a.tap({ tree: { g: "mtg" } });
  await a.tap({ home: false, tab: "binders", view: { type: "binder", id: 1 }, from: "mtg" });
  const seen = [];
  for (let i = 0; i < 3; i++) { a.phone.pressBack(); seen.push(a.where()); }
  assert.deepEqual(seen, ["treeGame", "tree", null]);
  assert.equal(a.phone.index, 0); assert.equal(a.phone.closed, false);
});

test("a dialog that opened by itself is covered from the next tap on", async () => {
  const a = await inDeck();
  a.phone.pressBack(); // the Decks tab, and no tap since
  await a.alone({ modal: { kind: "syncAsk" } });
  assert.equal(a.phone.skip, false, "nothing added without a tap");
  await a.tap();
  const seen = [];
  for (let i = 0; i < 3; i++) { a.phone.pressBack(); seen.push(a.where()); }
  assert.deepEqual(seen, ["tab", "game", null]); assert.equal(a.phone.closed, false);
});

test("a reload in the middle carries on from the tab's history", async () => {
  const old = await inDeck();
  const phone = new Phone(old.phone.entries, old.phone.index);
  const a = app(phone);
  await a.alone({}); // the first screen drops the entries left from before
  assert.equal(phone.index, 0);
  for (const step of DECK) await a.tap(step);
  a.phone.pressBack(); a.phone.pressBack(); a.phone.pressBack();
  assert.equal(a.where(), null); assert.equal(phone.closed, false);
});

test("the Forward button closes nothing", async () => {
  const a = await inDeck();
  a.phone.pressBack(); assert.equal(a.where(), "tab");
  a.phone.move(a.phone.index + 1); assert.equal(a.where(), "tab");
  a.phone.pressBack(); assert.equal(a.where(), "game");
});

test("depth counts exactly the layers Back closes", () => {
  for (const home of [true, "tree", false]) for (const g of [null, "mtg"]) for (const tab of ["cards", "decks"]) for (const view of [null, {}]) for (const modal of [null, {}]) for (const menu of [null, {}]) {
    const S = { home, tree: { g }, tab, view, modal, menu };
    let n = 0;
    for (let l; (l = topLayer(S)); n++) {
      if (l === "menu" || l === "modal" || l === "view") S[l] = null;
      else if (l === "treeGame") S.tree = { g: null }; else if (l === "tab") S.tab = "cards"; else S.home = true;
    }
    assert.equal(depth({ home, tree: { g }, tab, view, modal, menu }), n);
  }
});
