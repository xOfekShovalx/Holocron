// Saving and opening the collection when the browser's storage fails: lost connections, a full device, and a save that can't be opened.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

/** Just enough IndexedDB for store.js. `fail(mode)` returns an error to fail that transaction with. */
class Req { }
function fakeDb({ fail = () => null } = {}) {
  const data = { kv: new Map(), snaps: new Map() }, st = { fail, opened: 0, data };
  globalThis.IDBRequest = Req;
  globalThis.indexedDB = { open() {
    const r = {}; st.opened++;
    queueMicrotask(() => {
      if (st.noOpen) { r.error = st.noOpen; r.onerror(); return; }
      r.result = { transaction(name, mode) {
        const t = {}, todo = [], m = data[name], e = st.fail(mode, name);
        const req = (f) => { const q = new Req(); todo.push(() => { q.result = f(); }); return q; };
        t.objectStore = () => ({ get: (k) => req(() => m.get(k)), getAll: () => req(() => [...m.values()]), getAllKeys: () => req(() => [...m.keys()]), put: (v, k) => req(() => { m.set(k ?? v.time, v); }), delete: (k) => req(() => { m.delete(k); }) });
        queueMicrotask(() => { if (e) { t.error = e; t.onabort(); return; } todo.forEach((f) => f()); t.oncomplete(); });
        return t;
      } };
      r.onsuccess();
    });
    return r;
  } };
  return st;
}
let n = 0;
const fresh = () => import(`../js/store.js?t=${++n}`);
const err = (name, message = "") => Object.assign(new Error(message), { name });
const pictures = (had = true) => { const gone = []; globalThis.caches = { delete: async (k) => { gone.push(k); return had && gone.length === 1; } }; return gone; };

test("a lost connection is opened again, for reading and for saving", async () => {
  const db = fakeDb(), gone = pictures(), store = await fresh();
  await store.saveText("fab", "one");
  let lost = 1; db.fail = () => (lost-- > 0 ? err("UnknownError", "Connection to Indexed Database server lost") : null);
  assert.equal(await store.openText("fab"), "one");
  lost = 1; await store.saveText("fab", "two");
  assert.equal(db.data.kv.get("fab"), "two");
  assert.equal(db.opened, 3);
  assert.deepEqual(gone, [], "no pictures are cleared for a lost connection");
});

test("a database that didn't open at first is tried again later", async () => {
  const db = fakeDb(), store = await fresh(); pictures();
  db.noOpen = err("InvalidStateError", "no");
  await assert.rejects(store.getPref("game"));
  db.noOpen = null;
  assert.equal(await store.getPref("game"), undefined);
});

test("a full device: the kept card pictures make room for the collection", async () => {
  const db = fakeDb(), gone = pictures(), store = await fresh();
  db.fail = (mode) => (mode === "readwrite" && !gone.length ? err("QuotaExceededError") : null);
  await store.saveText("mtg", "cards");
  assert.equal(db.data.kv.get("mtg"), "cards");
  assert.deepEqual(gone, ["collector-img-v1"]);
  const sw = readFileSync(new URL("../sw.js", import.meta.url), "utf8");
  assert.ok(sw.includes(`IMG_CACHE = "${gone[0]}"`), "store.js clears the cache sw.js keeps pictures in");
});

test("still no room: the person is told why, and saving works again once there is", async () => {
  const db = fakeDb(), store = await fresh(); pictures(false);
  db.fail = (mode) => (mode === "readwrite" ? err("QuotaExceededError") : null);
  const e = await store.saveText("mtg", "cards").catch((x) => x);
  assert.equal(store.notSaved(e), "Couldn't save: this device has no space left");
  assert.match(store.trouble(e), /no space left/);
  db.fail = () => null;
  await store.saveText("mtg", "cards");
  assert.equal(db.data.kv.get("mtg"), "cards");
});

test("a collection that couldn't be opened is never saved over", async () => {
  const db = fakeDb(), store = await fresh(); pictures();
  db.data.kv.set("fab", "my 400 cards"); db.data.kv.set("user", "my decks");
  db.fail = (mode) => (mode === "readonly" ? err("UnknownError", "read failed") : null);
  const e = await store.openText("fab").catch((x) => x);
  assert.match(store.trouble(e), /still on this device/);
  await assert.rejects(store.loadUser());
  db.fail = () => null; // storage works again, but the app is showing an empty collection
  const no = await store.saveText("fab", "empty").catch((x) => x);
  assert.match(store.notSaved(no), /^Couldn't save: your saved cards couldn't be opened/);
  await assert.rejects(store.saveUser({ binders: [], decks: [] }));
  assert.equal(db.data.kv.get("fab"), "my 400 cards"); assert.equal(db.data.kv.get("user"), "my decks");
  await store.saveText("mtg", "other game"); // the other games still save
  assert.equal(await store.openText("fab"), "my 400 cards");
  await store.saveText("fab", "401 cards");
  assert.equal(db.data.kv.get("fab"), "401 cards");
});

test("a damaged save that can't be put aside stays where it is", async () => {
  const db = fakeDb(), store = await fresh(); pictures(false);
  db.data.kv.set("fab", "{damaged");
  db.fail = (mode) => (mode === "readwrite" ? err("QuotaExceededError") : null);
  await assert.rejects(store.keepBroken("{damaged", "fab"));
  db.fail = () => null;
  await assert.rejects(store.saveText("fab", "empty"));
  assert.equal(db.data.kv.get("fab"), "{damaged");
});

test("every game opens its collection the safe way", () => {
  const dir = new URL("../js/", import.meta.url);
  for (const g of ["mtg", "fab", "sorcery", "onepiece", "pokemon", "cyberpunk", "lorcana"]) {
    const js = readFileSync(new URL(g + ".js", dir), "utf8");
    assert.match(js, /await store\.openText\(KEY\)/, g); assert.match(js, /store\.keepBroken\(text, KEY\)/, g); assert.match(js, /store\.trouble\(e\)/, g);
  }
  for (const f of readdirSync(dir)) assert.ok(!readFileSync(new URL(f, dir), "utf8").includes('"Couldn\'t save: " + e.message'), f);
});
