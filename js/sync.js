// The Collector: accounts and sync through Supabase.
// Data is encrypted on the device before upload (AES-256-GCM; key from the user's sync passphrase with
// PBKDF2-SHA256, 600,000 rounds as OWASP advises, salted with the account id; data sealed by older versions
// with 310,000 rounds is still read, and re-sealed the next time this device saves it). The server stores ciphertext only, and
// row-level security limits every account to its own rows. The passphrase never leaves the device; the
// derived key is kept as a non-extractable CryptoKey in this browser's storage.

import { keepWantsText } from "./wants.js";

export const SUPABASE_URL = "https://qvxkdcnnrhdkjqzrlobg.supabase.co";
export const SUPABASE_KEY = "sb_publishable_9Y6pjOHEkOp8cKzwHHFRgQ_294xQRDv"; // publishable: meant to be in the app
const GAMES = ["swu", "mtg", "fab", "sorcery", "onepiece", "pokemon", "cyberpunk", "lorcana"];
const KEYS = { swu: "user", mtg: "mtg-user", fab: "fab-user", sorcery: "sorcery-user", onepiece: "onepiece-user", pokemon: "pokemon-user", cyberpunk: "cyberpunk-user", lorcana: "lorcana-user" }; // where each game's data is stored locally
const ROUNDS = 600000, OLD_ROUNDS = 310000; // envelope v2 and v1

const te = new TextEncoder(), td = new TextDecoder();
const b64 = (u8) => btoa(String.fromCharCode(...u8));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

/** Merges two saved texts of one game: binders and decks are combined by id; for an id on both sides `prefer` wins. */
export function mergeTexts(localText, remoteText, prefer = "local") {
  const L = JSON.parse(localText), R = JSON.parse(remoteText);
  const out = { ...R };
  // a text without wish lists was written by a copy of the app that doesn't know them (see wants.js): it has no say in them
  for (const k of ["binders", "decks", ...(Array.isArray(L.wants) ? ["wants"] : [])]) {
    const a = Array.isArray(L[k]) ? L[k] : [], b = Array.isArray(R[k]) ? R[k] : [];
    const ids = new Set(b.map((x) => x.id));
    const win = prefer === "local" ? new Map(a.map((x) => [x.id, x])) : new Map();
    out[k] = [...b.map((x) => win.get(x.id) || x), ...a.filter((x) => !ids.has(x.id))];
  }
  return JSON.stringify(out);
}

export function install({ store, toast, onRemote, render, onEnded = () => {} }) {
  const st = { session: null, key: null, ended: false, state: { swu: { version: 0, dirty: false }, mtg: { version: 0, dirty: false }, fab: { version: 0, dirty: false }, sorcery: { version: 0, dirty: false }, onepiece: { version: 0, dirty: false }, pokemon: { version: 0, dirty: false }, cyberpunk: { version: 0, dirty: false }, lorcana: { version: 0, dirty: false } }, busy: false, last: null, error: null, hasRemote: null };

  // ---------------------------------------------------------- HTTP
  async function api(path, { method = "GET", body, auth = true, headers = {} } = {}) {
    const h = { apikey: SUPABASE_KEY, "Content-Type": "application/json", ...headers };
    if (auth) { await fresh(); h.Authorization = `Bearer ${st.session.access_token}`; }
    const r = await fetch(SUPABASE_URL + path, { method, headers: h, body: body ? JSON.stringify(body) : undefined });
    const text = await r.text();
    const data = text ? (() => { try { return JSON.parse(text); } catch { return text; } })() : null;
    if (!r.ok) {
      const msg = data?.msg || data?.error_description || data?.message || data?.error || `Server error ${r.status}`;
      const e = new Error(msg); e.status = r.status; e.code = data?.error_code || data?.code || null; throw e;
    }
    return data;
  }
  // A refresh token works once. Two renewals with the same token (two tabs, or two requests at once) make
  // Supabase end the whole sign-in as a stolen token, so renewals run one at a time: one per tab through
  // `renewing`, one per browser through a Web Lock, and a tab first takes a session another tab already renewed.
  let renewing = null;
  function fresh() {
    if (!st.session) return Promise.reject(new Error("Not signed in"));
    if (Date.now() < st.session.expires_at - 60000) return Promise.resolve();
    return (renewing ||= renew().finally(() => { renewing = null; }));
  }
  async function renew() {
    const run = async () => {
      const saved = await store.getPref("sync-session").catch(() => null);
      if (!st.session) throw new Error("Not signed in");
      if (saved?.refresh_token && saved.user?.id === st.session.user.id && saved.refresh_token !== st.session.refresh_token && saved.expires_at >= st.session.expires_at) {
        st.session = saved; // another tab renewed it first
        if (Date.now() < saved.expires_at - 60000) return;
      }
      try {
        const s = await api("/auth/v1/token?grant_type=refresh_token", { method: "POST", auth: false, body: { refresh_token: st.session.refresh_token } });
        await keepSession(s);
      } catch (e) {
        if (e.status === 400 || e.status === 401 || e.status === 403) await ended(); // the server ended this sign-in: stop retrying it
        throw e;
      }
    };
    return navigator.locks?.request ? navigator.locks.request("collector-sync-renew", run) : run();
  }
  /** The server ended this device's sign-in. The collection stays on the device; sync waits until the user signs in again. */
  async function ended() {
    const uid = st.session?.user.id || null;
    st.session = null; st.ended = true; st.endedUser = uid;
    await store.setPref("sync-session", null);
    await store.setPref("sync-ended", uid || true);
    try { onEnded(); } catch { /* the note is a courtesy */ }
  }
  async function keepSession(s) {
    st.session = { access_token: s.access_token, refresh_token: s.refresh_token, expires_at: Date.now() + (s.expires_in || 3600) * 1000, user: { id: s.user?.id || st.session?.user.id, email: s.user?.email || st.session?.user.email } };
    await store.setPref("sync-session", st.session);
  }

  // ---------------------------------------------------------- crypto
  async function deriveKey(passphrase, userId, v = 2) {
    const base = await crypto.subtle.importKey("raw", te.encode(passphrase), "PBKDF2", false, ["deriveKey"]);
    return crypto.subtle.deriveKey({ name: "PBKDF2", salt: te.encode(`com.ofek.collector/sync/v${v}/${userId}`), iterations: v === 2 ? ROUNDS : OLD_ROUNDS, hash: "SHA-256" },
      base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  }
  const aad = (game) => te.encode(`collector-sync/v1/${st.session.user.id}/${game}`);
  async function seal(game, text, key = st.key) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: aad(game) }, key, te.encode(text)));
    return JSON.stringify({ v: 2, iv: b64(iv), ct: b64(ct) });
  }
  /** Opens a sealed blob with the key for its version (v2: 600,000 rounds, v1: 310,000), or the key given. */
  async function open(game, data, key) {
    const o = JSON.parse(data);
    key ||= o.v === 2 ? st.key : st.oldKey;
    if (!key) throw new Error("Enter your sync passphrase again");
    try { return td.decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(o.iv), additionalData: aad(game) }, key, unb64(o.ct))); }
    catch { throw new Error("Wrong sync passphrase"); }
  }

  // ---------------------------------------------------------- rows
  const q = (game) => `/rest/v1/sync_blobs?user_id=eq.${st.session.user.id}&game=eq.${game}`;
  const getRow = async (game) => (await api(q(game) + "&select=data,version,updated_at,device"))?.[0] || null;
  const device = () => (/iPad|iPhone/.test(navigator.userAgent) ? "iPad/iPhone" : /Android/.test(navigator.userAgent) ? "Android browser" : "Browser");

  async function saveState() { await store.setPref("sync-state", st.state); }

  /** Pulls one game; merges when this device has unsynced changes. */
  async function pull(game) {
    const row = await getRow(game);
    const s = st.state[game];
    if (!row || row.version <= s.version) return row;
    const remote = await open(game, row.data);
    const local = await store.loadText(KEYS[game]);
    if (local != null && local !== remote) await store.snapshotText(local, "before sync", game);
    const text = s.dirty && local != null ? mergeTexts(local, remote, "local") : keepWantsText(local, remote);
    await store.saveText(KEYS[game], text);
    s.version = row.version;
    if (text !== remote) s.dirty = true; // the server's copy lacks something this device has: send it
    else if (JSON.parse(row.data).v === 2) s.dirty = false; // data sealed with the old key gets re-sealed on push
    await saveState();
    await onRemote(game, text);
    return row;
  }
  /** Pushes one game; on a conflict pulls, merges and tries again. */
  async function push(game) {
    for (let attempt = 0; attempt < 3; attempt++) {
      const s = st.state[game];
      const text = await store.loadText(KEYS[game]);
      if (text == null) return;
      const data = await seal(game, text);
      if (s.version === 0) {
        try {
          const r = await api("/rest/v1/sync_blobs", { method: "POST", body: { game, data, version: 1, device: device() }, headers: { Prefer: "return=representation" } });
          s.version = r[0].version; s.dirty = false; await saveState(); return;
        } catch (e) { if (e.status !== 409) throw e; await pull(game); continue; }
      }
      const r = await api(`${q(game)}&version=eq.${s.version}`, { method: "PATCH", body: { data, version: s.version + 1, device: device() }, headers: { Prefer: "return=representation" } });
      if (r?.length) { s.version = r[0].version; s.dirty = false; await saveState(); return; }
      await pull(game); // someone else changed it first
    }
    throw new Error("Sync kept conflicting; try again");
  }

  async function syncAll() {
    if (!st.session || !st.key || st.busy || !navigator.onLine) return;
    st.busy = true; st.error = null;
    try {
      // one small request for every game's version; a game's data is downloaded only when it changed elsewhere
      const rows = await api(`/rest/v1/sync_blobs?user_id=eq.${st.session.user.id}&select=game,version`);
      const remote = Object.fromEntries((rows || []).map((r) => [r.game, r.version]));
      for (const g of GAMES) {
        if ((remote[g] || 0) > st.state[g].version) await pull(g);
        if (st.state[g].dirty) await push(g);
      }
      st.last = Date.now();
    } catch (e) { st.error = e.message; }
    st.busy = false;
    if (document.querySelector("#syncView")) render();
  }
  let timer = null;
  function changed(game) {
    st.state[game].dirty = true; saveState();
    clearTimeout(timer); timer = setTimeout(syncAll, 2500);
  }

  // ---------------------------------------------------------- account actions
  async function signIn(email, password) {
    const s = await api("/auth/v1/token?grant_type=password", { method: "POST", auth: false, body: { email, password } });
    await keepSession(s);
    await clearEnded(s.user?.id);
    st.state = { swu: { version: 0, dirty: true }, mtg: { version: 0, dirty: true }, fab: { version: 0, dirty: true }, sorcery: { version: 0, dirty: true }, onepiece: { version: 0, dirty: true }, pokemon: { version: 0, dirty: true }, cyberpunk: { version: 0, dirty: true }, lorcana: { version: 0, dirty: true } }; // first sync on this device merges
    await saveState();
    const rows = await api(`/rest/v1/sync_blobs?user_id=eq.${st.session.user.id}&select=game`);
    st.hasRemote = rows.length > 0;
  }
  async function signUp(email, password) {
    const r = await api("/auth/v1/signup", { method: "POST", auth: false, body: { email, password } });
    if (r?.access_token) { await keepSession(r); await clearEnded(r.user?.id); st.hasRemote = false; return "in"; }
    return "confirm";
  }
  async function setPassphrase(passphrase) {
    const uid = st.session.user.id;
    const key = await deriveKey(passphrase, uid, 2), oldKey = await deriveKey(passphrase, uid, 1);
    let found = null;
    for (const g of GAMES) { const row = await getRow(g); if (row) { found = [g, row]; break; } }
    if (found) { const v = JSON.parse(found[1].data).v; await open(found[0], found[1].data, v === 2 ? key : oldKey); } // throws on a wrong passphrase
    st.key = key; st.oldKey = oldKey; st.upgrade = false;
    await store.setPref("sync-key-v2", key); await store.setPref("sync-key", oldKey);
    // re-seal every game with the stronger key on this sync
    for (const g of GAMES) st.state[g].dirty = true;
    await saveState();
    await syncAll();
  }
  /** After an ended sign-in: the passphrase key is kept only when the same account signs in again. */
  async function clearEnded(uid) {
    if (st.ended && st.endedUser && uid && st.endedUser !== uid) {
      st.key = null; st.oldKey = null;
      await store.setPref("sync-key-v2", null); await store.setPref("sync-key", null);
    }
    st.ended = false; st.endedUser = null;
    await store.setPref("sync-ended", null);
  }
  async function signOut() {
    try { await api("/auth/v1/logout", { method: "POST" }); } catch { /* signed out locally either way */ }
    st.session = null; st.key = null;
    await store.setPref("sync-session", null); await store.setPref("sync-key", null); await store.setPref("sync-key-v2", null);
    st.oldKey = null; st.upgrade = false;
    st.ended = false; st.endedUser = null; await store.setPref("sync-ended", null);
  }

  async function start() {
    st.session = (await store.getPref("sync-session")) || null;
    st.key = (await store.getPref("sync-key-v2")) || null;
    st.oldKey = (await store.getPref("sync-key")) || null;
    // a device set up before the 600,000-round key: sync waits until the passphrase is typed once more
    st.upgrade = !!(st.session && st.oldKey && !st.key);
    const was = st.session ? null : await store.getPref("sync-ended").catch(() => null);
    if (was) { st.ended = true; st.endedUser = typeof was === "string" ? was : null; }
    st.state = (await store.getPref("sync-state")) || st.state;
    // a game added after this device first synced: its first sync merges what's on the device with the server
    for (const g of GAMES) st.state[g] ||= { version: 0, dirty: !!st.session };
    if (st.session && st.key) syncAll();
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") syncAll(); });
    window.addEventListener("online", syncAll);
    setInterval(() => { if (document.visibilityState === "visible") syncAll(); }, 60000);
  }

  /** Reads one public page or data address through the read-link function (signed-in accounts only). The link itself is never stored. */
  async function readLink(url) {
    return api("/functions/v1/read-link", { method: "POST", body: { url } });
  }

  return { st, start, changed, syncAll, signIn, signUp, signOut, setPassphrase, readLink };
}
