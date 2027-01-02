// Wish lists: saved beside the binders, never counted as owned, and never lost to a copy of the app that doesn't know them.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as W from "../js/wants.js";
import * as SW from "../js/logic.js";
import * as MT from "../js/mtg-logic.js";
import * as FA from "../js/fab-logic.js";
import * as SO from "../js/sorcery-logic.js";
import * as OP from "../js/onepiece-logic.js";
import * as PK from "../js/pokemon-logic.js";
import * as CY from "../js/cyberpunk-logic.js";
import * as LO from "../js/lorcana-logic.js";
import { install, mergeTexts } from "../js/sync.js";

const GAMES = {
  swu: [SW.encodeUser, SW.decodeUser, SW.ownedMap], mtg: [MT.encodeMtg, MT.decodeMtg, MT.ownedMap], fab: [FA.encodeFab, FA.decodeFab, FA.ownedMap], sorcery: [SO.encodeSorcery, SO.decodeSorcery, SO.ownedMap],
  onepiece: [OP.encodeOnePiece, OP.decodeOnePiece, OP.ownedMap], pokemon: [PK.encodePokemon, PK.decodePokemon, PK.ownedMap], cyberpunk: [CY.encodeCyberpunk, CY.decodeCyberpunk, CY.ownedMap], lorcana: [LO.encodeLorcana, LO.decodeLorcana, LO.ownedMap],
};
const user = (sort) => ({ binders: [{ id: 1, name: "Mine", trade: false, sort, slots: [{ id: "OWN_1", qty: 2, pos: 0 }] }], decks: [] });
const wants = [{ id: 9, name: "Next order", slots: [{ id: "WANT_1", qty: 3 }, { id: "OWN_1", qty: 1 }] }];

test("every game saves and reads its wish lists, and none of them counts as owned", () => {
  for (const [g, [enc, dec, own]] of Object.entries(GAMES)) {
    const u = { ...user("NAME"), wants }, back = dec(enc(u));
    assert.deepEqual(back.wants, wants, g);
    assert.deepEqual(own(back), { OWN_1: 2 }, `${g}: only the binder counts`);
    // the field itself, as an older copy of the app sees it: in no binder
    const raw = JSON.parse(enc(u));
    assert.deepEqual(raw.binders.flatMap((b) => b.slots.map((s) => s.id)), ["OWN_1"], g);
    // without wish lists the saved text has no such field, so it is exactly what it was before; all deleted leaves an empty one
    assert.ok(!("wants" in JSON.parse(enc(user("NAME")))), g); assert.ok(!("wants" in dec(enc(user("NAME")))), g);
    assert.deepEqual(dec(enc({ ...u, wants: [] })).wants, [], g);
  }
});

test("damaged wish lists are read safely", () => {
  assert.deepEqual(W.wantsIn({ wants: "x" }), {});
  const { wants: w } = W.wantsIn({ wants: [null, { id: "5", name: "n".repeat(99), slots: [{ id: "A", qty: "2" }, { id: "A", qty: 1 }, { id: "B", qty: -1 }, { id: 7, qty: 1 }, null, { id: "C", qty: 1e9 }] }, {}] });
  assert.equal(w.length, 2); assert.equal(w[0].id, 5); assert.equal(w[0].name.length, 60);
  assert.deepEqual(w[0].slots, [{ id: "A", qty: 3 }, { id: "C", qty: 999 }]);
  assert.deepEqual([w[1].name, w[1].slots], ["Wish list", []]);
});

test("adding, taking off and arriving", () => {
  let u = { wants: [{ id: 1, name: "a", slots: [] }, { id: 2, name: "b", slots: [] }] };
  u = W.wantMore(u, 2, "X", 1); u = W.wantMore(u, 2, "X", 2); u = W.wantMore(u, 2, "Y", 1);
  assert.equal(W.wanted(u.wants[1], "X"), 3); assert.equal(W.wanted(u.wants[0], "X"), 0); assert.equal(W.wanted(null, "X"), 0);
  assert.deepEqual(W.arrived(u.wants[1], { X: 9, Y: 0, Z: 4 }), [["X", 3]], "never more than the list has, and only its cards");
  u = W.wantMore(u, 2, "X", -3); assert.deepEqual(u.wants[1].slots, [{ id: "Y", qty: 1 }]);
});

test("an old backup or earlier version leaves the wish lists here alone; one that has them replaces them", () => {
  const now = { binders: [], decks: [], wants };
  assert.deepEqual(W.keepWants({ binders: [] }, now).wants, wants);
  assert.deepEqual(W.keepWants({ binders: [], wants: [] }, now).wants, []);
  assert.ok(!("wants" in W.keepWants({ binders: [] }, { binders: [] })));
});

test("lists for Cardmarket: its own formats, same names added up, 150 lines at most", () => {
  assert.deepEqual(W.cmLines([{ qty: 1, name: "Opt" }, { qty: 2, name: "Opt" }, { qty: 1, name: "A // B", cm: "A" }]), ["3 Opt", "1 A"]);
  assert.deepEqual(W.cmParts(Array.from({ length: 301 }, (_, i) => `1 C${i}`)).map((p) => p.length), [150, 150, 1]);
  assert.deepEqual(W.cmParts([]), []);
  // help.cardmarket.com: "Umbreon EX Moon Mirage Onyx", "Mew EX Restart Genome Hacking", "Scoop Up Net", "Sanji P-034"
  assert.equal(W.pokemonLine({ kind: "P", name: "Umbreon ex", abil: [], atk: [["Moon Mirage"], ["Onyx"]] }), "Umbreon ex Moon Mirage Onyx");
  assert.equal(W.pokemonLine({ kind: "P", name: "Mew ex", abil: [["Ability", "Restart", "t"]], atk: [["Genome Hacking"]] }), "Mew ex Restart Genome Hacking");
  assert.equal(W.pokemonLine({ kind: "T", name: "Scoop Up Net" }), "Scoop Up Net");
  assert.equal(W.onePieceLine({ name: "Sanji", number: "P-034" }), "Sanji P-034");
  // and with the cards as the game's own data has them
  const f = JSON.parse(readFileSync(new URL("./fixtures/pokemon-cards.json", import.meta.url))), db = new PK.PokemonDb(f.cards); db.setText(f.text);
  const c = db.cards.find((y) => y.name === "Charizard" && y.atk.length);
  assert.equal(W.pokemonLine(c), ["Charizard", ...c.abil.map((a) => a[1]), ...c.atk.map((a) => a[0])].join(" "));
});

test("merging two devices: wish lists join by id, and a text that doesn't know them has no say", () => {
  const T = (o) => JSON.stringify({ binders: [], decks: [], ...o }), m = (a, b) => JSON.parse(mergeTexts(a, b)).wants?.map((w) => [w.id, w.name]);
  assert.deepEqual(m(T({ wants: [{ id: 1, name: "L" }, { id: 3, name: "new here" }] }), T({ wants: [{ id: 1, name: "R" }, { id: 2, name: "new there" }] })), [[1, "L"], [2, "new there"], [3, "new here"]]);
  assert.deepEqual(m(T({ wants: [{ id: 1, name: "L" }] }), T({})), [[1, "L"]]);
  assert.deepEqual(m(T({}), T({ wants: [{ id: 2, name: "R" }] })), [[2, "R"]]);
  assert.equal(m(T({}), T({})), undefined);
});

test("sync: an older copy of the app on another device neither loses the wish lists nor owns their cards", async () => {
  // a small Supabase: one row per game
  const rows = new Map();
  globalThis.fetch = async (url, { method = "GET", body } = {}) => {
    const u = new URL(url), b = body ? JSON.parse(body) : null, res = (o, status = 200) => ({ ok: status < 300, status, text: async () => JSON.stringify(o) });
    if (u.pathname === "/auth/v1/token") return res({ access_token: "t", refresh_token: "r", expires_in: 3600, user: { id: "U", email: "e" } });
    const g = (u.searchParams.get("game") || "").replace("eq.", "") || b?.game;
    if (method === "GET") return res(g ? (rows.has(g) ? [rows.get(g)] : []) : [...rows].map(([game, r]) => ({ game, version: r.version })));
    if (method === "POST") { if (rows.has(g)) return res({}, 409); rows.set(g, { data: b.data, version: 1 }); return res([rows.get(g)]); }
    if (rows.get(g)?.version !== Number(u.searchParams.get("version").replace("eq.", ""))) return res([]);
    rows.set(g, { data: b.data, version: b.version }); return res([rows.get(g)]);
  };
  globalThis.document = { querySelector: () => null, addEventListener() {}, visibilityState: "hidden" };
  Object.defineProperty(globalThis, "navigator", { value: { onLine: true, userAgent: "test" }, configurable: true });
  const device = async (text) => {
    const kv = new Map([["user", text]]), snaps = [];
    const sy = install({ store: { getPref: async (k) => kv.get("p:" + k), setPref: async (k, v) => kv.set("p:" + k, v), loadText: async (k) => kv.get(k) ?? null, saveText: async (k, t) => kv.set(k, t), snapshotText: async (t) => snaps.push(t) }, toast() {}, render() {}, onRemote: async () => {} });
    await sy.signIn("e", "pw"); await sy.setPassphrase("correct horse battery");
    return { sy, read: () => SW.decodeUser(kv.get("user")), raw: () => JSON.parse(kv.get("user")),
      save: async (u, old) => { const o = JSON.parse(SW.encodeUser(u)); if (old) delete o.wants; kv.set("user", JSON.stringify(o)); sy.st.state.swu.dirty = true; await sy.syncAll(); } };
  };
  const A = await device(SW.encodeUser({ ...user("SET"), wants })), Old = await device(SW.encodeUser({ binders: [], decks: [] }));
  // the older copy got A's text; it reads the binders only, so nothing wished for is owned there
  const seen = Old.raw(); delete seen.wants;
  assert.deepEqual(SW.ownedMap(SW.decodeUser(JSON.stringify(seen))), { OWN_1: 2 });
  // it saves a change, which drops the field it doesn't know
  const u = Old.read(); u.binders[0].name = "Renamed on the old one"; await Old.save(u, true);
  assert.ok(!("wants" in Old.raw()));
  await A.sy.syncAll();
  assert.equal(A.read().binders[0].name, "Renamed on the old one", "A took the change");
  assert.deepEqual(A.read().wants, wants, "and kept its wish lists");
  // and A sent them back, so a third, up to date device has them too
  const C = await device(SW.encodeUser({ binders: [], decks: [] }));
  assert.deepEqual(C.read().wants, wants);
  assert.equal(A.sy.st.state.swu.dirty, false); assert.equal(A.sy.st.error, null);
  // nothing goes back and forth once everyone has it
  const v = rows.get("swu").version; await A.sy.syncAll(); await C.sy.syncAll(); await Old.sy.syncAll(); await A.sy.syncAll();
  assert.equal(rows.get("swu").version, v);
  // deleting every wish list does reach the other device
  await A.save({ ...A.read(), wants: [] }); await C.sy.syncAll();
  assert.deepEqual(C.read().wants, []);
  assert.deepEqual(C.read().binders.map((b) => b.name), ["Renamed on the old one"]);
});
