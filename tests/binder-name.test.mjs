import test from "node:test";
import assert from "node:assert/strict";
import { cleanName, nameFromFile, nameFromText, dateName, sameName, freeName, nameImport, importName } from "../js/binder-name.js";
import { listFile } from "../js/logic.js";

test("a file's name becomes a binder name", () => {
  for (const [f, want] of [["Trades_Poznan.csv", "Trades Poznan"], ["Trades (1).csv", "Trades"], ["My_collection3.TXT", "My collection3"], ["C:\\fakepath\\Main.json", "Main"],
    ["קלסר ראשי.csv", "קלסר ראשי"], ["v1.2 foils.csv", "v1.2 foils"], ["Trades TCGplayer.txt", "Trades"], [".csv", ""], ["", ""], [undefined, ""]]) assert.equal(nameFromFile(f), want);
});
test("names from outside are cleaned and cut", () => {
  assert.equal(cleanName("a\u202Egnp.\u0000b\n c"), "agnp. b c");
  assert.equal(cleanName("x".repeat(500)).length, 60);
  const e = cleanName("x".repeat(59) + "😀"); assert.equal(e, "x".repeat(59)); // never half an emoji
  assert.equal(cleanName("<img src=x onerror=alert(1)>"), "<img src=x onerror=alert(1)>"); // shown escaped, kept as text
});
test("a list's own name wins", () => {
  const [, json] = listFile("json", "x", { game: "Magic", type: "binder", name: "קלסר ראשי" }, [{ qty: 1, name: "Sol Ring" }]);
  assert.equal(nameFromText(json), "קלסר ראשי");
  assert.equal(nameFromText('{"metadata":{"name":"Ahsoka"},"deck":[]}'), "Ahsoka");
  assert.equal(nameFromText("\nName: Brago Blink\nDeck\n1 Sol Ring"), "Brago Blink");
  for (const t of ["Name,Set\nSol Ring,C21", "1 Sol Ring", "{broken", '{"metadata":{"name":5}}', "[]", "", null]) assert.equal(nameFromText(t), "");
});
test("a taken name gets a number, within the length limit", () => {
  const b = [{ id: 1, name: "Trades" }, { id: 2, name: "trades (2)" }, { id: 3, name: "y".repeat(60) }];
  assert.equal(sameName(" TRADES ", b).id, 1); assert.equal(sameName("", b), null);
  assert.equal(freeName("Trades", b), "Trades (3)"); assert.equal(freeName("New", b), "New");
  const l = freeName("y".repeat(60), b); assert.equal(l.length, 60); assert.ok(l.endsWith(" (2)"));
});
test("the name box: file, link, date, and what the person typed", () => {
  const m = {}, none = [];
  nameImport(m, "1 Sol Ring", "Trades_Poznan.csv"); assert.equal(importName(m, none).used, "Trades Poznan");
  nameImport(m, "1 Sol Ring"); assert.equal(importName(m, none).used, dateName());
  assert.equal(dateName(new Date(2026, 11, 23)), "Imported 23 Dec");
  m.linked = { text: "1 Sol Ring", name: "Brago Blink" };
  nameImport(m, "1 Sol Ring"); assert.equal(importName(m, none).used, "Brago Blink");
  nameImport(m, "1 Other card"); assert.equal(importName(m, none).used, dateName()); // the linked list was replaced
  m.newName = "Mine"; nameImport(m, "1 Sol Ring", "x.csv"); assert.equal(importName(m, none).used, "Mine"); // typing stays
  m.newName = "   "; assert.deepEqual([importName(m, none).used, importName(m, none).empty], ["x", true]);
  const b = [{ id: 7, name: "x" }]; delete m.newName;
  let n = importName(m, b); assert.deepEqual([n.used, n.clash.id, n.renamed], ["x (2)", 7, true]);
  m.newName = "X"; n = importName(m, b); assert.deepEqual([n.used, n.clash.id, n.renamed], ["X", 7, false]);
});
