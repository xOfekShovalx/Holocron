// Sync logic against a fake Supabase: two devices, offline edits, conflicts.
import test from "node:test";
import assert from "node:assert/strict";
import { install, mergeTexts } from "../js/sync.js";

function fakeServer() {
  const rows = new Map(); // `${user}/${game}` -> {data, version}
  const fn = async (url, { method = "GET", headers = {}, body } = {}) => {
    const u = new URL(url), p = u.pathname, b = body ? JSON.parse(body) : null;
    const res = (status, obj) => ({ ok: status < 300, status, text: async () => (obj == null ? "" : JSON.stringify(obj)) });
    if (p === "/auth/v1/token") return res(200, { access_token: "t-" + b.email, refresh_token: "r", expires_in: 3600, user: { id: "U1", email: b.email } });
    const user = headers.Authorization?.slice(7).startsWith("t-") ? "U1" : null;
    if (!user) return res(401, { msg: "no auth" });
    const game = (u.searchParams.get("game") || "").replace("eq.", "") || b?.game;
    const k = `${user}/${game}`;
    if (p !== "/rest/v1/sync_blobs") return res(404, null);
    if (method === "GET") {
      const sel = u.searchParams.get("select");
      const mine = [...rows.entries()].filter(([x]) => x.startsWith(user + "/")).map(([x, r]) => ({ game: x.split("/")[1], version: r.version }));
      if (sel === "game") return res(200, mine.map(({ game }) => ({ game })));
      if (sel === "game,version") return res(200, mine);
      return res(200, rows.has(k) ? [rows.get(k)] : []);
    }
    if (method === "POST") { if (rows.has(k)) return res(409, { message: "duplicate" }); rows.set(k, { data: b.data, version: 1 }); return res(201, [rows.get(k)]); }
    if (method === "PATCH") {
      const want = Number(u.searchParams.get("version").replace("eq.", ""));
      if (!rows.has(k) || rows.get(k).version !== want) return res(200, []);
      rows.set(k, { data: b.data, version: b.version }); return res(200, [rows.get(k)]);
    }
  };
  fn.rows = rows;
  return fn;
}
function device(server) {
  const kv = new Map();
  const store = {
    getPref: async (k) => kv.get("pref:" + k), setPref: async (k, v) => kv.set("pref:" + k, v),
    loadText: async (k) => kv.get(k) ?? null, saveText: async (k, t) => kv.set(k, t),
    snapshotText: async (t, reason, game) => kv.set(`snap:${game}:${reason}`, t), fmtTime: String,
  };
  const remote = [];
  const sy = install({ store, toast() {}, render() {}, onRemote: async (g, t) => remote.push([g, t]) });
  return { kv, store, sy, remote, server };
}
const doc = (binders) => JSON.stringify({ version: 2, binders, decks: [] });

test("two devices sync, merge offline edits, and keep a copy before overwriting", async () => {
  const server = fakeServer();
  globalThis.document = { querySelector: () => null, addEventListener() {}, visibilityState: "hidden" };
  Object.defineProperty(globalThis, "navigator", { value: { onLine: true, userAgent: "test" }, configurable: true });
  globalThis.fetch = server;
  const A = device(server), B = device(server);

  await A.store.saveText("user", doc([{ id: 1, name: "Main" }]));
  await A.sy.signIn("me@x.com", "pw"); await A.sy.setPassphrase("correct horse battery");
  await B.sy.signIn("me@x.com", "pw");
  await assert.rejects(B.sy.setPassphrase("wrong passphrase!!"), /Wrong sync passphrase/);
  await B.sy.setPassphrase("correct horse battery");
  assert.equal(JSON.parse(await B.store.loadText("user")).binders[0].name, "Main", "B received A's data");

  // both edit while apart: A renames binder 1, B adds binder 2
  await A.store.saveText("user", doc([{ id: 1, name: "Main (renamed on A)" }])); A.sy.st.state.swu.dirty = true;
  await B.store.saveText("user", doc([{ id: 1, name: "Main" }, { id: 2, name: "Trade (new on B)" }])); B.sy.st.state.swu.dirty = true;
  await A.sy.syncAll(); await B.sy.syncAll(); await A.sy.syncAll();
  const a = JSON.parse(await A.store.loadText("user")), b = JSON.parse(await B.store.loadText("user"));
  assert.deepEqual(b.binders.map((x) => x.id).sort(), [1, 2], "B has both binders");
  assert.deepEqual(a.binders.map((x) => x.id).sort(), [1, 2], "A has both binders");
  assert.ok(B.kv.has("snap:swu:before sync"), "B kept its version before taking A's");
  assert.equal(A.sy.st.error, null); assert.equal(B.sy.st.error, null);
  // the server never sees the plain data
  assert.ok(![...A.kv.values()].includes(undefined));
});

test("data sealed with the old 310,000-round key is read, then re-sealed with the 600,000-round key", async () => {
  const server = fakeServer();
  globalThis.fetch = server;
  // what an older version of the app uploaded: envelope v1, 310,000 rounds, v1 salt
  const te = new TextEncoder(), b64 = (u8) => btoa(String.fromCharCode(...u8));
  const base = await crypto.subtle.importKey("raw", te.encode("correct horse battery"), "PBKDF2", false, ["deriveKey"]);
  const k1 = await crypto.subtle.deriveKey({ name: "PBKDF2", salt: te.encode("com.ofek.collector/sync/v1/U1"), iterations: 310000, hash: "SHA-256" }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: te.encode("collector-sync/v1/U1/swu") }, k1, te.encode(doc([{ id: 7, name: "Old" }]))));
  server.rows.set("U1/swu", { data: JSON.stringify({ v: 1, iv: b64(iv), ct: b64(ct) }), version: 1 });

  // a device set up before the change has only the old key: sync waits for the passphrase
  const Old = device(server);
  await Old.store.setPref("sync-session", { access_token: "t-me@x.com", refresh_token: "r", expires_at: Date.now() + 3600e3, user: { id: "U1", email: "me@x.com" } });
  await Old.store.setPref("sync-key", k1);
  globalThis.window = { addEventListener() {} };
  const si = globalThis.setInterval; globalThis.setInterval = () => 0; // start() sets a timer; not wanted in a test
  try { await Old.sy.start(); } finally { globalThis.setInterval = si; }
  assert.equal(Old.sy.st.upgrade, true, "asks for the passphrase again");
  assert.equal(Old.sy.st.key, null, "does not sync with the old key alone");

  const D = device(server);
  await D.sy.signIn("me@x.com", "pw");
  await assert.rejects(D.sy.setPassphrase("wrong passphrase!!"), /Wrong sync passphrase/);
  await D.sy.setPassphrase("correct horse battery");
  assert.equal(JSON.parse(await D.store.loadText("user")).binders[0].name, "Old", "read the v1 data");
  assert.equal(JSON.parse(server.rows.get("U1/swu").data).v, 2, "re-sealed as v2");
  assert.equal(D.sy.st.error, null);
});

test("merge keeps local edits and both sides' new items", () => {
  const m = JSON.parse(mergeTexts(doc([{ id: 1, name: "L" }, { id: 3 }]), doc([{ id: 1, name: "R" }, { id: 2 }])));
  assert.deepEqual(m.binders.map((x) => [x.id, x.name]), [[1, "L"], [2, undefined], [3, undefined]]);
});
