// The Collector: safety checks for the read-link function (plain JavaScript, so Node tests can import it).
// The function fetches a page for a signed-in user. It must never become a way into private networks (SSRF),
// so every address, and every redirect, has to be a public https host on the standard port.

const BAD_SUFFIX = [".localhost", ".local", ".internal", ".intranet", ".lan", ".home", ".home.arpa", ".corp", ".private", ".test", ".invalid", ".example", ".onion"];

/** Parses and checks a URL a user pasted. Returns a URL, or throws an Error with a message for the user. */
export function checkUrl(raw) {
  if (typeof raw !== "string" || !raw.trim() || raw.length > 2000) throw new Error("Paste a full link that starts with https://");
  let u;
  try { u = new URL(raw.trim()); } catch { throw new Error("That isn't a link The Collector can read"); }
  if (u.protocol !== "https:") throw new Error("Only https:// links can be read");
  if (u.username || u.password) throw new Error("Links with a user name or password in them can't be read");
  if (u.port && u.port !== "443") throw new Error("Links to other ports can't be read");
  const h = u.hostname.toLowerCase().replace(/\.$/, "");
  if (!h || !h.includes(".") || h.length > 253) throw new Error("That address isn't a public website");
  if (isIpLiteral(h)) throw new Error("Links to bare IP addresses can't be read");
  if (h === "localhost" || BAD_SUFFIX.some((s) => h.endsWith(s))) throw new Error("That address isn't a public website");
  if (!/^[a-z0-9.-]+$/.test(h)) throw new Error("That address isn't a public website");
  u.hash = "";
  return u;
}

export function isIpLiteral(h) {
  return /^\[.*\]$/.test(h) || h.includes(":") || /^[0-9.]+$/.test(h) || /^0x/i.test(h) || /^\d+$/.test(h);
}

function v4(ip) {
  const p = ip.split(".");
  if (p.length !== 4 || p.some((x) => !/^\d{1,3}$/.test(x) || Number(x) > 255)) return null;
  return p.map(Number);
}

const V4_BLOCKED = [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12],
  ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.88.99.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24],
  ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4],
];
function inV4(a, [base, bits]) {
  const b = v4(base), n = (x) => ((x[0] << 24) >>> 0) + (x[1] << 16) + (x[2] << 8) + x[3];
  const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
  return ((n(a) & mask) >>> 0) === ((n(b) & mask) >>> 0);
}

/** Expands an IPv6 address into 8 numbers, or null. Handles :: and a dotted IPv4 tail. */
function v6(ip) {
  let s = ip.toLowerCase().replace(/^\[|\]$/g, "").split("%")[0];
  const m = /(\d+\.\d+\.\d+\.\d+)$/.exec(s);
  if (m) { const a = v4(m[1]); if (!a) return null; s = s.slice(0, -m[1].length) + ((a[0] << 8) | a[1]).toString(16) + ":" + ((a[2] << 8) | a[3]).toString(16); }
  const parts = s.split("::");
  if (parts.length > 2) return null;
  const head = parts[0] ? parts[0].split(":") : [], rest = parts.length === 2 && parts[1] ? parts[1].split(":") : [];
  const fill = 8 - head.length - rest.length;
  if (parts.length === 1 ? fill !== 0 : fill < 1) return null;
  const all = [...head, ...Array(parts.length === 2 ? fill : 0).fill("0"), ...rest];
  if (!all.every((x) => /^[0-9a-f]{1,4}$/.test(x))) return null;
  return all.map((x) => parseInt(x, 16));
}

/** True only for an address on the public internet. Anything unparsable counts as not public. */
export function isPublicIp(ip) {
  const a = v4(ip);
  if (a) return !V4_BLOCKED.some((r) => inV4(a, r)) && ip !== "255.255.255.255";
  const w = v6(ip);
  if (!w) return false;
  if (w.every((x) => x === 0)) return false; // ::
  if (w.slice(0, 7).every((x) => x === 0) && w[7] === 1) return false; // ::1
  if (w.slice(0, 5).every((x) => x === 0) && (w[5] === 0xffff || w[5] === 0)) { // IPv4-mapped or -compatible
    return isPublicIp(`${w[6] >> 8}.${w[6] & 255}.${w[7] >> 8}.${w[7] & 255}`);
  }
  if (w[0] === 0x64 && w[1] === 0xff9b) return false; // NAT64
  if ((w[0] & 0xfe00) === 0xfc00) return false; // unique local fc00::/7
  if ((w[0] & 0xffc0) === 0xfe80) return false; // link-local fe80::/10
  if ((w[0] & 0xff00) === 0xff00) return false; // multicast
  if (w[0] === 0x2001 && w[1] === 0x0db8) return false; // documentation
  if (w[0] === 0x2002) return false; // 6to4 can wrap private IPv4
  if (w[0] === 0x2001 && w[1] === 0) return false; // Teredo
  if (w[0] === 0x0100 && w[1] === 0 && w[2] === 0 && w[3] === 0) return false; // discard
  return (w[0] & 0xe000) === 0x2000; // only global unicast 2000::/3
}

const TYPES = ["text/html", "text/plain", "text/csv", "application/json", "application/xhtml+xml", "text/tab-separated-values"];
/** Only text the importers can read is passed on. */
export function allowedType(ct) {
  const t = String(ct || "").split(";")[0].trim().toLowerCase();
  return TYPES.includes(t) || /^application\/[a-z0-9.+-]*\+json$/.test(t);
}

export const LIMITS = { maxBytes: 3_000_000, hops: 4, timeoutMs: 12_000, perMinute: 20 };
