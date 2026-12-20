// The Collector: accounts and sync through Supabase.
// Data is encrypted on the device before upload (AES-256-GCM; key from the user's sync passphrase with
// PBKDF2-SHA256, 310,000 rounds, salted with the account id). The server stores ciphertext only, and
// row-level security limits every account to its own rows. The passphrase never leaves the device; the
// derived key is kept as a non-extractable CryptoKey in this browser's storage.

export const SUPABASE_URL = "https://qvxkdcnnrhdkjqzrlobg.supabase.co";
export const SUPABASE_KEY = "sb_publishable_9Y6pjOHEkOp8cKzwHHFRgQ_294xQRDv"; // publishable: meant to be in the app
const GAMES = ["swu", "mtg", "fab", "sorcery"];
const KEYS = { swu: "user", mtg: "mtg-user", fab: "fab-user", sorcery: "sorcery-user" }; // where each game's data is stored locally
const ROUNDS = 310000;

const te = new TextEncoder(), td = new TextDecoder();
const b64 = (u8) => btoa(String.fromCharCode(...u8));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

/** Merges two saved texts of one game: binders and decks are combined by id; for an id on both sides `prefer` wins. */
export function mergeTexts(localText, remoteText, prefer = "local") {
  const L = JSON.parse(localText), R = JSON.parse(remoteText);
  const out = { ...R };
  for (const k of ["binders", "decks"]) {
    const a = Array.isArray(L[k]) ? L[k] : [], b = Array.isArray(R[k]) ? R[k] : [];
    const ids = new Set(b.map((x) => x.id));
    const win = prefer === "local" ? new Map(a.map((x) => [x.id, x])) : new Map();
    out[k] = [...b.map((x) => win.get(x.id) || x), ...a.filter((x) => !ids.has(x.id))];
  }
  return JSON.stringify(out);
}

export function install({ store, toast, onRemote, render }) {
  const st = { session: null, key: null, state: { swu: { version: 0, dirty: false }, mtg: { version: 0, dirty: false }, fab: { version: 0, dirty: false }, sorcery: { version: 0, dirty: false } }, busy: false, last: null, error: null, hasRemote: null };

  // ---------------------------------------------------------- HTTP
  async function api(path, { method = "GET", body, auth = true, headers = {} } = {}) {
    const h = { apikey: SUPABASE_KEY, "Content-Type": "application/json", ...headers };
    if (auth) { await fresh(); h.Authorization = `Bearer ${st.session.access_token}`; }
    const r = await fetch(SUPABASE_URL + path, { method, headers: h, body: body ? JSON.stringify(body) : undefined });
    const text = await r.text();
    const data = text ? (() => { try { return JSON.parse(text); } catch { return text; } })() : null;
    if (!r.ok) {
      const msg = data?.msg || data?.error_description || data?.message || data?.error || `Server error ${r.status}`;
      const e = new Error(msg); e.status = r.status; throw e;
    }
    return data;
  }
  async function fresh() {
    if (!st.session) throw new Error("Not signed in");
    if (Date.now() < st.session.expires_at - 60000) return;
    const s = await api("/auth/v1/token?grant_type=refresh_token", { method: "POST", auth: false, body: { refresh_token: st.session.refresh_token } });
    await keepSession(s);
  }
  async function keepSession(s) {
    st.session = { access_token: s.access_token, refresh_token: s.refresh_token, expires_at: Date.now() + (s.expires_in || 3600) * 1000, user: { id: s.user?.id || st.session?.user.id, email: s.user?.email || st.session?.user.email } };
    await store.setPref("sync-session", st.session);
  }

  // ---------------------------------------------------------- crypto
  async function deriveKey(passphrase, userId) {
    const base = await crypto.subtle.importKey("raw", te.encode(passphrase), "PBKDF2", false, ["deriveKey"]);
    return crypto.subtle.deriveKey({ name: "PBKDF2", salt: te.encode(`com.ofek.collector/sync/v1/${userId}`), iterations: ROUNDS, hash: "SHA-256" },
      base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  }
  const aad = (game) => te.encode(`collector-sync/v1/${st.session.user.id}/${game}`);
  async function seal(game, text, key = st.key) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: aad(game) }, key, te.encode(text)));
    return JSON.stringify({ v: 1, iv: b64(iv), ct: b64(ct) });
  }
  async function open(game, data, key = st.key) {
    const o = JSON.parse(data);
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
    const text = s.dirty && local != null ? mergeTexts(local, remote, "local") : remote;
    await store.saveText(KEYS[game], text);
    s.version = row.version;
    if (text === remote) s.dirty = false;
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
      for (const g of GAMES) { await pull(g); if (st.state[g].dirty) await push(g); }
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
    st.state = { swu: { version: 0, dirty: true }, mtg: { version: 0, dirty: true }, fab: { version: 0, dirty: true }, sorcery: { version: 0, dirty: true } }; // first sync on this device merges
    await saveState();
    const rows = await api(`/rest/v1/sync_blobs?user_id=eq.${st.session.user.id}&select=game`);
    st.hasRemote = rows.length > 0;
  }
  async function signUp(email, password) {
    const r = await api("/auth/v1/signup", { method: "POST", auth: false, body: { email, password } });
    if (r?.access_token) { await keepSession(r); st.hasRemote = false; return "in"; }
    return "confirm";
  }
  async function setPassphrase(passphrase) {
    const key = await deriveKey(passphrase, st.session.user.id);
    let game = "swu", row = await getRow("swu");
    if (!row) { game = "mtg"; row = await getRow("mtg"); }
    if (row) await open(game, row.data, key); // throws on a wrong passphrase
    st.key = key;
    await store.setPref("sync-key", key);
    await syncAll();
  }
  async function signOut() {
    try { await api("/auth/v1/logout", { method: "POST" }); } catch { /* signed out locally either way */ }
    st.session = null; st.key = null;
    await store.setPref("sync-session", null); await store.setPref("sync-key", null);
  }

  async function start() {
    st.session = (await store.getPref("sync-session")) || null;
    st.key = (await store.getPref("sync-key")) || null;
    st.state = (await store.getPref("sync-state")) || st.state;
    // a game added after this device first synced: its first sync merges what's on the device with the server
    for (const g of GAMES) st.state[g] ||= { version: 0, dirty: !!st.session };
    if (st.session && st.key) syncAll();
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") syncAll(); });
    window.addEventListener("online", syncAll);
    setInterval(() => { if (document.visibilityState === "visible") syncAll(); }, 60000);
  }

  return { st, start, changed, syncAll, signIn, signUp, signOut, setPassphrase };
}
