// Storage for the user's binders and decks (IndexedDB), daily/safety snapshots, and the
// backup file, in exactly the Android app's format so a file moves between the two.
import { encodeUser, decodeUser } from "./logic.js";

const DB_NAME = "holocron", VERSION = 1, KEEP = 10;

function openDb() {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB_NAME, VERSION);
    r.onupgradeneeded = () => {
      const d = r.result;
      if (!d.objectStoreNames.contains("kv")) d.createObjectStore("kv");
      if (!d.objectStoreNames.contains("snaps")) d.createObjectStore("snaps", { keyPath: "time" });
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}

let dbp = null;
const idb = () => (dbp ||= openDb());

function tx(store, mode, fn) {
  return idb().then((d) => new Promise((res, rej) => {
    const t = d.transaction(store, mode);
    const out = fn(t.objectStore(store));
    t.oncomplete = () => res(out instanceof IDBRequest ? out.result : out);
    t.onerror = () => rej(t.error);
    t.onabort = () => rej(t.error || new Error("Storage aborted"));
  }));
}

/** Loads the saved data. Returns {user, notice}; user is null on a fresh install. */
export async function loadUser() {
  const text = await tx("kv", "readonly", (s) => s.get("user"));
  if (text == null) return { user: null, notice: null };
  try {
    return { user: decodeUser(text), notice: null };
  } catch {
    // never overwrite a save we can't read: keep it aside, fall back to the newest good snapshot
    await tx("kv", "readwrite", (s) => s.put(text, `broken-${Date.now()}`));
    for (const snap of await listSnapshots()) {
      try {
        const u = decodeUser(snap.data);
        await saveUser(u);
        return { user: u, notice: `Your saved data couldn't be read, so The Collector restored the version from ${fmtTime(snap.time)}. The damaged copy was kept.` };
      } catch { /* try the next one */ }
    }
    return { user: null, notice: "Your saved data couldn't be read and no earlier version was found. The damaged copy was kept; you can import a backup." };
  }
}

export const saveUser = (u) => tx("kv", "readwrite", (s) => s.put(encodeUser(u), "user"));

export const getPref = (k) => tx("kv", "readonly", (s) => s.get(`pref:${k}`));
export const setPref = (k, v) => tx("kv", "readwrite", (s) => s.put(v, `pref:${k}`));

/** Earlier versions of one game's data (Star Wars entries from before MTG have no game field). */
export async function listSnapshots(game = "swu") {
  const all = await tx("snaps", "readonly", (s) => s.getAll());
  return (all || []).filter((x) => (x.game || "swu") === game).sort((a, b) => b.time - a.time);
}

export const snapshot = (u, reason) => snapshotText(encodeUser(u), reason, "swu");
export async function snapshotText(data, reason, game) {
  try {
    let time = Date.now();
    const taken = new Set((await tx("snaps", "readonly", (s) => s.getAllKeys())) || []);
    while (taken.has(time)) time++;
    await tx("snaps", "readwrite", (s) => s.put(game === "swu" ? { time, reason, data } : { time, reason, data, game }));
    const all = await listSnapshots(game);
    if (all.length > KEEP) await tx("snaps", "readwrite", (s) => all.slice(KEEP).forEach((x) => s.delete(x.time)));
  } catch { /* a snapshot must never block the change itself */ }
}

/** Magic data lives under its own key, so the Star Wars save is never touched by it. */
export const loadText = (key) => tx("kv", "readonly", (s) => s.get(key));
export const saveText = (key, text) => tx("kv", "readwrite", (s) => s.put(text, key));
export const keepBroken = (text) => tx("kv", "readwrite", (s) => s.put(text, `broken-${Date.now()}`));

/** Asks the browser to keep this site's data (Safari honours it for Home Screen apps). */
export async function askPersistent() {
  try { return navigator.storage?.persist ? await navigator.storage.persist() : false; } catch { return false; }
}

export const fmtTime = (t) => new Date(t).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

// ---------------------------------------------------------------- backup file
// {"format":"holocron-backup","version":1,"created":…,"encrypted":bool,…}
// Encrypted: AES-256-GCM, key from PBKDF2-HMAC-SHA256 (310,000 rounds), same AAD as Android.
// Plain: the data string plus its SHA-256, so damage is detected.

export const MAX_BACKUP = 20 * 1024 * 1024;
const ITER = 310000;
const AADS = { "holocron-backup": "com.ofek.holocron/backup/v1", "holocron-mtg-backup": "com.ofek.holocron/mtg-backup/v1" };
const aad = (format) => new TextEncoder().encode(AADS[format]);
const te = new TextEncoder(), td = new TextDecoder();
const b64 = (u8) => { let s = ""; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000)); return btoa(s); };
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");

async function key(password, salt, iterations) {
  const base = await crypto.subtle.importKey("raw", te.encode(password), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt, iterations }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

export const writeBackup = (u, password, now = Date.now()) => writeBackupText(encodeUser(u), password, "holocron-backup", now);
export async function writeBackupText(payload, password, format, now = Date.now()) {
  const AAD = aad(format);
  const o = { format, version: 1, created: now };
  if (password) {
    const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: AAD, tagLength: 128 }, await key(password, salt, ITER), te.encode(payload));
    Object.assign(o, { encrypted: true, iterations: ITER, salt: b64(salt), iv: b64(iv), data: b64(new Uint8Array(ct)) });
  } else {
    Object.assign(o, { encrypted: false, sha256: hex(await crypto.subtle.digest("SHA-256", te.encode(payload))), data: payload });
  }
  return JSON.stringify(o);
}

export function openBackup(text, format = "holocron-backup") {
  if (text.length > MAX_BACKUP) throw new Error("That file is too big to be a backup from The Collector");
  let o;
  try { o = JSON.parse(text); } catch { throw new Error("That isn't a backup file from The Collector"); }
  if (o?.format === "holocron-mtg-backup" && format !== o.format) throw new Error("That's a Magic backup. Switch to MTG at the top to import it.");
  if (o?.format === "holocron-backup" && format !== o.format) throw new Error("That's a Star Wars backup. Switch to SWU at the top to import it.");
  if (o?.format !== format) throw new Error("That isn't a backup file from The Collector");
  if (o.version !== 1) throw new Error("This backup is from a newer version of The Collector");
  return { created: o.created || 0, encrypted: !!o.encrypted, raw: o };
}

export class WrongPassword extends Error { constructor() { super("Wrong password, or the file is damaged."); } }

export const readBackup = async (opened, password) => decodeUser(await readBackupText(opened, password));
export async function readBackupText(opened, password) {
  const o = opened.raw, AAD = aad(o.format);
  let text;
  if (opened.encrypted) {
    if (!password) throw new Error("Password needed");
    if (!(o.iterations >= 10000 && o.iterations <= 5000000)) throw new Error("Unsupported backup");
    const salt = unb64(o.salt), iv = unb64(o.iv);
    if (salt.length < 16 || iv.length !== 12) throw new Error("Unsupported backup");
    try {
      text = td.decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv, additionalData: AAD, tagLength: 128 }, await key(password, salt, o.iterations), unb64(o.data)));
    } catch { throw new WrongPassword(); }
  } else {
    text = String(o.data);
    if (hex(await crypto.subtle.digest("SHA-256", te.encode(text))) !== o.sha256) throw new Error("The backup file is damaged");
  }
  return text;
}

/** Sanity limits and a summary for the confirm screen. */
export function checkBackup(u, knownIds) {
  if (u.binders.length > 500 || u.decks.length > 2000) throw new Error("The backup has too many binders or decks");
  if (u.binders.reduce((a, b) => a + b.slots.length, 0) > 100000) throw new Error("The backup has too many cards");
  const ids = [...u.binders.flatMap((b) => b.slots.map((s) => s.id)), ...u.decks.flatMap((d) => [...Object.keys(d.cards), ...Object.keys(d.side), d.leader, d.leader2, d.base].filter(Boolean))];
  return {
    binders: u.binders.length, cards: u.binders.reduce((a, b) => a + b.slots.reduce((x, s) => x + s.qty, 0), 0),
    decks: u.decks.length, unknown: ids.filter((i) => !knownIds.has(i)).length,
  };
}
