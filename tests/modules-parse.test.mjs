import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { execFileSync } from "node:child_process";

// Every file in js/ is loaded as an ES module; a duplicate name or other syntax error stops the whole site from starting.
test("every js/ file parses as an ES module", () => {
  const dir = new URL("../js/", import.meta.url);
  for (const f of readdirSync(dir).filter((x) => x.endsWith(".js"))) {
    const src = new URL(f, dir);
    assert.doesNotThrow(() => execFileSync(process.execPath, ["--input-type=module", "--check"], { input: execFileSync("cat", [src.pathname]), stdio: ["pipe", "pipe", "pipe"] }), f);
  }
});
