import { test } from "node:test";
import assert from "node:assert/strict";
import { checkUrl, isPublicIp, allowedType } from "../supabase/functions/read-link/safety.js";

test("checkUrl accepts public https links and drops the fragment", () => {
  assert.equal(checkUrl("https://archidekt.com/decks/365563/brago#x").href, "https://archidekt.com/decks/365563/brago");
  assert.equal(checkUrl("  https://swudb.com/deck/CEeePXEKg ").hostname, "swudb.com");
  assert.equal(checkUrl("https://example.org:443/a").href, "https://example.org/a");
});

test("checkUrl refuses anything that could reach a private network", () => {
  for (const u of ["http://archidekt.com/decks/1", "ftp://x.com/a", "file:///etc/passwd", "https://localhost/a", "https://127.0.0.1/a", "https://[::1]/a",
    "https://2130706433/a", "https://0x7f000001/a", "https://10.0.0.5/a", "https://169.254.169.254/latest/meta-data", "https://router.local/a",
    "https://db.internal/a", "https://user:pw@site.com/a", "https://site.com:8443/a", "https://intranet/a", "javascript:alert(1)", "", null, "x".repeat(3000)]) {
    assert.throws(() => checkUrl(u), Error, String(u).slice(0, 40));
  }
});

test("isPublicIp blocks private, loopback, link-local, metadata and mapped addresses", () => {
  for (const ip of ["127.0.0.1", "10.1.2.3", "172.16.0.1", "172.31.255.255", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "224.0.0.1", "255.255.255.255",
    "::", "::1", "fe80::1", "fc00::1", "fd12:3456::1", "::ffff:127.0.0.1", "::ffff:10.0.0.1", "64:ff9b::a00:1", "2001:db8::1", "2002:a00:1::1", "ff02::1", "bogus", "1.2.3"]) {
    assert.equal(isPublicIp(ip), false, ip);
  }
  for (const ip of ["8.8.8.8", "104.18.32.1", "172.32.0.1", "2606:4700::6810:1", "2a00:1450:4001:80b::200e", "::ffff:8.8.8.8"]) assert.equal(isPublicIp(ip), true, ip);
});

test("allowedType passes only text the importers can read", () => {
  for (const t of ["text/html; charset=utf-8", "application/json", "text/csv", "text/plain", "application/vnd.api+json"]) assert.ok(allowedType(t), t);
  for (const t of ["image/png", "application/octet-stream", "application/pdf", "", "text/javascript"]) assert.ok(!allowedType(t), t);
});
