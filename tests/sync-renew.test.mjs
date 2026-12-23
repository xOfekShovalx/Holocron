// Sync against a stricter fake Supabase: refresh tokens work once (reuse ends the sign-in, as Supabase does),
// and every download is counted, so these tests check that renewals never collide and that an idle sync
// downloads no collection data.
import test from "node:test";
import assert from "node:assert/strict";
import { install } from "../js/sync.js";

function strictServer() {
  const rows = new Map(); // `${user}/${game}` -> {data, version}
  const sessions = new Map(); // refresh token -> {user, live}
  const access = new Map(); // access token -> user
  let n = 0;
  const log = { refresh: 0, refreshFail: 0, dataGets: 0, listGets: 0, ended: 0 };
  const mint = (user) => {
    const a = `a${++n}`, r = `r${n}`;
    access.set(a, user); sessions.set(r, { user, live: true });
    return { access_token: a, refresh_token: r, expires_in: 3600, user: { id: user, email: user + "@x.com" } };
  };
  const fn = async (url, { method = "GET", headers = {}, body } = {}) => {
    const u = new URL(url), p = u.pathname, b = body ? JSON.parse(body) : null;
    const res = (status, obj) => ({ ok: status < 300, status, text: async () => (obj == null ? "" : JSON.stringify(obj)) });
    if (p === "/auth/v1/token") {
      if (u.searchParams.get("grant_type") === "password") return res(200, mint(b.email.split("@")[0]));
      log.refresh++;
      const s = sessions.get(b.refresh_token);
      if (!s || !s.live) {
        log.refreshFail++;
        // reuse of a spent token: Supabase ends the whole sign-in
        if (s) for (const [, x] of sessions) if (x.user === s.user) x.live = false;
        return res(400, { error_code: "refresh_token_already_used", msg: "Invalid Refresh Token: Already Used" });
      }
      s.live = false;
      return res(200, mint(s.user));
    }
    const user = access.get(headers.Authorization?.slice(7));
    if (!user) return res(401, { msg: "no auth" });
    if (p !== "/rest/v1/sync_blobs") return res(404, null);
    const game = (u.searchParams.get("game") || "").replace("eq.", "") || b?.game;
    const k = `${user}/${game}`;
    if (method === "GET") {
      const sel = u.searchParams.get("select") || "";
      const mine = [...rows.entries()].filter(([x]) => x.startsWith(user + "/")).map(([x, r]) => ({ game: x.split("/")[1], version: r.version }));
      if (sel === "game") return res(200, mine.map(({ game }) => ({ game })));
      if (sel === "game,version") { log.listGets++; return res(200, mine); }
      if (sel.includes("data")) log.dataGets++;
      return res(200, rows.has(k) ? [rows.get(k)] : []);
    }
    if (method === "POST") { if (rows.has(k)) return res(409, { message: "duplicate" }); rows.set(k, { data: b.data, version: 1 }); return res(201, [rows.get(k)]); }
    if (method === "PATCH") {
      const want = Number(u.searchParams.get("version").replace("eq.", ""));
      if (!rows.has(k) || rows.get(k).version !== want) return res(200, []);
      rows.set(k, { data: b.data, version: b.version }); return res(200, [rows.get(k)]);
    }
  };
  Object.assign(fn, { rows, log, sessions });
  return fn;
}

/** One browser's storage; several tabs can share it. */
const browserStore = () => {
  const kv = new Map();
  return {
    kv,
    getPref: async (k) => kv.get("pref:" + k), setPref: async (k, v) => kv.set("pref:" + k, v),
    loadText: async (k) => kv.get(k) ?? null, saveText: async (k, t) => kv.set(k, t),
    snapshotText: async (t, reason, game) => kv.set(`snap:${game}:${reason}`, t), fmtTime: String,
  };
};
function tab(store) {
  const t = { store, ended: 0 };
  t.sy = install({ store, toast() {}, render() {}, onRemote: async () => {}, onEnded: () => { t.ended++; } });
  return t;
}
/** A simple Web Locks stand-in: one holder per name, in order. */
function fakeLocks() {
  const q = new Map();
  return {
    request: (name, cb) => {
      const prev = q.get(name) || Promise.resolve();
      const run = prev.then(() => cb());
      q.set(name, run.catch(() => {}));
      return run;
    },
  };
}
const doc = (binders) => JSON.stringify({ version: 2, binders, decks: [] });
const ids = async (t, key = "user") => JSON.parse(await t.store.loadText(key)).binders.map((x) => x.id).sort((a, b) => a - b);
const expire = async (t) => { t.sy.st.session.expires_at = Date.now() - 1; await t.store.setPref("sync-session", t.sy.st.session); };

function setup(locks = true) {
  const server = strictServer();
  globalThis.document = { querySelector: () => null, addEventListener() {}, visibilityState: "hidden" };
  globalThis.window = { addEventListener() {} };
  Object.defineProperty(globalThis, "navigator", { value: { onLine: true, userAgent: "test", ...(locks ? { locks: fakeLocks() } : {}) }, configurable: true });
  globalThis.fetch = server;
  return server;
}
async function signedIn(t, pass = "correct horse battery") {
  await t.sy.signIn("U1@x.com", "pw");
  await t.sy.setPassphrase(pass);
}

test("two tabs renewing the same sign-in at once use the refresh token once and both keep syncing", async () => {
  const server = setup(true);
  const shared = browserStore();
  const A = tab(shared);
  await shared.saveText("user", doc([{ id: 1, name: "Main" }]));
  await signedIn(A);
  const B = tab(shared);
  const si = globalThis.setInterval; globalThis.setInterval = () => 0;
  try { await B.sy.start(); } finally { globalThis.setInterval = si; }
  await expire(A); B.sy.st.session = { ...A.sy.st.session };
  const before = server.log.refresh;
  await Promise.all([A.sy.syncAll(), B.sy.syncAll(), A.sy.syncAll()]);
  assert.equal(server.log.refresh - before, 1, "one renewal for the whole browser");
  assert.equal(server.log.refreshFail, 0, "no spent token sent again");
  assert.equal(A.ended + B.ended, 0, "nobody was signed out");
  assert.equal(A.sy.st.error, null); assert.equal(B.sy.st.error, null);
});

test("within one tab, requests that need a renewal at the same moment share it (no Web Locks)", async () => {
  const server = setup(false);
  const A = tab(browserStore());
  await A.store.saveText("user", doc([{ id: 1 }]));
  await signedIn(A);
  await expire(A);
  const before = server.log.refresh;
  await Promise.all([A.sy.syncAll(), A.sy.readLink("https://example.com").catch(() => {})]);
  assert.equal(server.log.refresh - before, 1);
  assert.equal(server.log.refreshFail, 0);
  assert.equal(A.ended, 0);
});

test("an idle sync checks versions only and downloads no collection data", async () => {
  const server = setup();
  const A = tab(browserStore());
  await A.store.saveText("user", doc([{ id: 1 }]));
  await A.store.saveText("mtg-user", doc([{ id: 5 }]));
  await signedIn(A);
  const before = server.log.dataGets;
  for (let i = 0; i < 10; i++) await A.sy.syncAll();
  assert.equal(server.log.dataGets - before, 0, "nothing downloaded when nothing changed");
  // a change on another device is still picked up
  const B = tab(browserStore());
  await signedIn(B);
  await B.store.saveText("user", doc([{ id: 1 }, { id: 2 }])); B.sy.st.state.swu.dirty = true;
  await B.sy.syncAll();
  const mid = server.log.dataGets;
  await A.sy.syncAll();
  assert.equal(server.log.dataGets - mid, 1, "only the changed game is downloaded");
  assert.deepEqual(await ids(A), [1, 2]);
});

test("a device back after being offline merges its edits with the other device's, and loses no cards", async () => {
  setup();
  const A = tab(browserStore()), B = tab(browserStore());
  await A.store.saveText("user", doc([{ id: 1, name: "Main" }]));
  await signedIn(A); await signedIn(B);
  assert.deepEqual(await ids(B), [1]);
  // A goes offline and edits; B edits meanwhile
  navigator.onLine = false;
  await A.store.saveText("user", doc([{ id: 1, name: "Main" }, { id: 3, name: "Offline on A" }])); A.sy.changed("swu");
  await A.sy.syncAll(); // does nothing while offline
  navigator.onLine = true;
  await B.store.saveText("user", doc([{ id: 1, name: "Main" }, { id: 2, name: "New on B" }])); B.sy.st.state.swu.dirty = true;
  await B.sy.syncAll();
  // A comes back
  await A.sy.syncAll(); await B.sy.syncAll();
  assert.deepEqual(await ids(A), [1, 2, 3]);
  assert.deepEqual(await ids(B), [1, 2, 3]);
});

test("when the server ends a sign-in, the device stops retrying, keeps its cards, and syncs again after signing in", async () => {
  const server = setup();
  const A = tab(browserStore()), B = tab(browserStore());
  await A.store.saveText("user", doc([{ id: 1 }]));
  await signedIn(A); await signedIn(B);
  // the sign-in is ended behind A's back (as a reused token does)
  for (const [, s] of server.sessions) s.live = false;
  await expire(A);
  await A.store.saveText("user", doc([{ id: 1 }, { id: 4, name: "Added while signed out" }])); A.sy.changed("swu");
  await A.sy.syncAll();
  assert.equal(A.ended, 1, "the app is told once");
  assert.equal(A.sy.st.session, null);
  assert.equal(A.sy.st.ended, true);
  assert.equal(await A.store.getPref("sync-session"), null);
  const fails = server.log.refreshFail;
  for (let i = 0; i < 5; i++) await A.sy.syncAll();
  assert.equal(server.log.refreshFail, fails, "no more attempts with the dead token");
  assert.deepEqual(await ids(A), [1, 4], "cards stay on the device");
  // B adds a binder meanwhile
  await B.store.saveText("user", doc([{ id: 1 }, { id: 2 }])); B.sy.st.state.swu.dirty = true;
  await expire(B); B.sy.st.session = null; await B.sy.signIn("U1@x.com", "pw"); await B.sy.syncAll();
  // A signs in again: same account, so the passphrase key is kept and the first sync merges
  await A.sy.signIn("U1@x.com", "pw");
  assert.ok(A.sy.st.key, "passphrase not needed again for the same account");
  assert.equal(A.sy.st.ended, false);
  await A.sy.syncAll(); await B.sy.syncAll();
  assert.deepEqual(await ids(A), [1, 2, 4]);
  assert.deepEqual(await ids(B), [1, 2, 4]);
});

test("an ended sign-in is remembered across app restarts until the user signs in", async () => {
  setup();
  const store = browserStore();
  await store.setPref("sync-ended", "U1");
  const A = tab(store);
  const si = globalThis.setInterval; globalThis.setInterval = () => 0;
  try { await A.sy.start(); } finally { globalThis.setInterval = si; }
  assert.equal(A.sy.st.ended, true);
  await A.sy.signIn("U1@x.com", "pw");
  assert.equal(A.sy.st.ended, false);
  assert.equal(await store.getPref("sync-ended"), null);
});
