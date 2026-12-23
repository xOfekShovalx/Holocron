// The Collector: read-link. Fetches one public web page or data address for a signed-in user, so the
// "Import from a link" box can read other collection and deck sites (browsers can't read other sites directly).
// Safety: Supabase checks the user's sign-in before this code runs (verify_jwt). Only https on port 443,
// no IP addresses, every host name must resolve to public addresses only (checked again on each redirect),
// no cookies or credentials are sent or passed back, 12 second limit, 3 MB limit, text types only,
// 20 links a minute per account. The page is returned as text and never run.
import { checkUrl, isPublicIp, allowedType, LIMITS } from "./safety.js";

const ORIGINS = new Set(["https://xofekshovalx.github.io"]);
const UA = "TheCollector-LinkImport/1.0 (+https://xofekshovalx.github.io/Holocron/)";
const recent = new Map<string, number[]>(); // per account, this instance only

function cors(req: Request): Record<string, string> {
  const o = req.headers.get("origin") || "";
  return {
    ...(ORIGINS.has(o) ? { "Access-Control-Allow-Origin": o } : {}),
    "Vary": "Origin",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
    "Access-Control-Max-Age": "600",
  };
}
const reply = (req: Request, status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors(req), "Content-Type": "application/json", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });

function account(req: Request): string {
  try { return JSON.parse(atob((req.headers.get("authorization") || "").split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))).sub || "?"; }
  catch { return "?"; }
}

async function publicHost(host: string) {
  const found: string[] = [];
  for (const kind of ["A", "AAAA"] as const) {
    try { found.push(...(await Deno.resolveDns(host, kind))); }
    catch (e) { if (!(e instanceof Deno.errors.NotFound)) throw new Error("The address of that site couldn't be checked"); }
  }
  if (!found.length) throw new Error("That site wasn't found");
  if (!found.every(isPublicIp)) throw new Error("That address isn't a public website");
}

async function readCapped(res: Response): Promise<string> {
  const declared = Number(res.headers.get("content-length") || 0);
  if (declared > LIMITS.maxBytes) throw new Error("That page is too big to read");
  const reader = res.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > LIMITS.maxBytes) { await reader.cancel(); throw new Error("That page is too big to read"); }
    chunks.push(value);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) { all.set(c, at); at += c.length; }
  return new TextDecoder("utf-8").decode(all);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(req) });
  if (req.method !== "POST") return reply(req, 405, { ok: false, error: "Use POST" });
  const who = account(req), now = Date.now();
  const times = (recent.get(who) || []).filter((t) => now - t < 60_000);
  if (times.length >= LIMITS.perMinute) return reply(req, 429, { ok: false, error: "Too many links in a minute. Try again shortly." });
  times.push(now); recent.set(who, times);
  try {
    const body = await req.json().catch(() => ({}));
    let url = checkUrl(body?.url);
    const signal = AbortSignal.timeout(LIMITS.timeoutMs);
    let res: Response | null = null;
    for (let hop = 0; hop <= LIMITS.hops; hop++) {
      await publicHost(url.hostname);
      res = await fetch(url, { redirect: "manual", signal, credentials: "omit",
        headers: { "User-Agent": UA, "Accept": "text/html,application/json,text/csv,text/plain;q=0.9,*/*;q=0.1", "Accept-Language": "en" } });
      if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
        await res.body?.cancel();
        if (hop === LIMITS.hops) throw new Error("That link redirects too many times");
        url = checkUrl(new URL(res.headers.get("location")!, url).href);
        continue;
      }
      break;
    }
    if (!res) throw new Error("Nothing came back");
    if (!res.ok) { await res.body?.cancel(); return reply(req, 200, { ok: false, status: res.status, url: url.href, error: res.status === 403 || res.status === 401 ? "That site doesn't let other sites read this page" : res.status === 404 ? "That page wasn't found. Is it public?" : `That site answered with error ${res.status}` }); }
    const type = res.headers.get("content-type") || "";
    if (!allowedType(type)) { await res.body?.cancel(); throw new Error("That link isn't a page or list The Collector can read"); }
    const text = await readCapped(res);
    return reply(req, 200, { ok: true, status: res.status, url: url.href, type: type.split(";")[0].trim(), text });
  } catch (e) {
    const msg = e instanceof Error && e.name !== "TimeoutError" && e.name !== "AbortError" ? e.message : "That site took too long to answer";
    return reply(req, 200, { ok: false, error: msg.length > 200 ? "That link couldn't be read" : msg });
  }
});
