import { test } from "node:test";
import assert from "node:assert/strict";
import { linkPlan, linkText, pageText, dotggText, asCollection } from "../js/links.js";

test("linkPlan picks each site's data address", () => {
  assert.equal(linkPlan("https://archidekt.com/decks/365563/brago_blink", "mtg").fetch, "https://archidekt.com/api/decks/365563/");
  assert.equal(linkPlan("https://www.swudb.com/deck/CEeePXEKg", "swu").fetch, "https://swudb.com/api/getDeckJson/CEeePXEKg");
  const c = linkPlan("https://curiosa.io/decks/cml4jdrwk007e04kvl4h75wjq", "sorcery");
  assert.equal(c.site, "curiosa");
  assert.ok(c.fetch.startsWith("https://sorcerytcg.com/api/trpc/deck.get?batch=1&input="));
  assert.equal(JSON.parse(decodeURIComponent(c.fetch.split("input=")[1]))[0].json.id, "cml4jdrwk007e04kvl4h75wjq");
  assert.equal(linkPlan("https://sorcerytcg.com/decks/cml4jdrwk007e04kvl4h75wjq", "sorcery").site, "curiosa");
  const d = linkPlan(`https://api.dotgg.gg/cgfw/exportcollection?game=onepiece&token=${"ab".repeat(24)}`, "onepiece");
  assert.equal(d.site, "dotgg"); assert.equal(d.secret, true);
  assert.equal(linkPlan("https://limitlesstcg.com/decks/list/123#top", "pokemon").site, "page");
});

test("linkPlan explains links it can't use", () => {
  assert.throws(() => linkPlan("https://www.moxfield.com/decks/abc", "mtg"), /Moxfield/);
  assert.throws(() => linkPlan("https://archidekt.com/decks/1/x", "pokemon"), /Magic link from Archidekt/);
  assert.throws(() => linkPlan("https://api.dotgg.gg/cgfw/exportcollection?game=lorcana&token=" + "a".repeat(48), "mtg"), /doesn't have/);
  assert.throws(() => linkPlan("https://api.dotgg.gg/cgfw/exportcollection?game=magic", "mtg"), /export token/);
  assert.throws(() => linkPlan("http://archidekt.com/decks/1", "mtg"), /https/);
  assert.throws(() => linkPlan("not a link", "mtg"), /full link/);
});

test("Archidekt decks become Commander, Deck and Sideboard lines, without the maybeboard", () => {
  const card = (name, ed, cn, cats, q = 1, modifier = "Normal") => ({ quantity: q, modifier, categories: cats, card: { oracleCard: { name }, edition: { editioncode: ed }, collectorNumber: cn } });
  const o = { name: "Brago Blink", categories: [{ name: "Commander", includedInDeck: true }, { name: "Maybeboard", includedInDeck: false }, { name: "Sideboard", includedInDeck: true }, { name: "Ramp", includedInDeck: true }],
    cards: [card("Brago, King Eternal", "c14", "41", ["Commander"]), card("Sol Ring", "c21", "263", ["Ramp"], 1, "Foil"), card("Island", "unf", "236", ["Land"], 12),
      card("Pact of Negation", "a25", "68", ["Maybeboard"]), card("Negate", "m19", "64", ["Sideboard"], 2)] };
  const t = linkText({ site: "archidekt", label: "Archidekt deck" }, JSON.stringify(o), "application/json", "mtg");
  assert.equal(t, "Name: Brago Blink\nCommander\n1 Brago, King Eternal (C14) 41\n\nDeck\n1 Sol Ring (C21) 263 *F*\n12 Island (UNF) 236\n\nSideboard\n2 Negate (M19) 64");
});

test("SWUDB deck JSON passes through, Curiosa decks get Avatar, Spellbook and Atlas", () => {
  const sw = { metadata: { name: "Andor" }, leader: { id: "SEC_012", count: 1 }, base: { id: "TWI_028", count: 1 }, deck: [{ id: "SEC_262", count: 3 }], sideboard: [] };
  assert.deepEqual(JSON.parse(linkText({ site: "swudb", label: "SWUDB deck" }, JSON.stringify(sw), "application/json", "swu")), sw);
  const e = (name, category, board = "Main", quantity = 1) => ({ board, quantity, card: { name, engine: { category } } });
  const cu = [{ result: { data: { json: { name: "Heaven on Earth", decklist: [e("Savior", "Avatar", "Avatar"), e("Goat for Azazel", "Spell", "Main", 1), e("Holy Warrior", "Spell", "Main", 3), e("Spire", "Site", "Main", 2), e("Extra", "Spell", "Collection")] } } } }];
  assert.equal(linkText({ site: "curiosa", label: "Curiosa deck" }, JSON.stringify(cu), "application/json", "sorcery"),
    "Name: Heaven on Earth\nAvatar\n1 Savior\n\nSpellbook\n1 Goat for Azazel\n3 Holy Warrior\n\nAtlas\n2 Spire");
  assert.throws(() => linkText({ site: "swudb", label: "SWUDB deck" }, "<html>", "text/html", "swu"), /didn't send/);
});

test("DotGG's export CSV becomes each game's own lines", () => {
  const csv = "CardId,Normal,Foil,Name,Set\nunh-23,2,1,_____,Unhinged\nxy10-105,0,0,N,Fates Collide\n";
  assert.equal(dotggText(csv, "mtg"), "2 _____ (UNH) 23\n1 _____ (UNH) 23 *F*");
  assert.equal(dotggText("CardId,Normal,Foil,Name,Set\nOP01-016,4,1,Nami,X", "onepiece"), "4xOP01-016\n1xOP01-016");
  assert.equal(dotggText("CardId,Normal,Foil,Name,Set\nsv01-063,2,0,Pikachu,SV", "pokemon"), "2 sv01-063");
  assert.equal(dotggText('CardId,Normal,Foil,Name,Set\n3680938329,1,0,"Luke Skywalker, Faithful Friend",SOR', "swu"), "1 Luke Skywalker, Faithful Friend");
  assert.throws(() => dotggText("CardId,Normal,Foil,Name,Set\n", "mtg"), /empty/);
});

test("Any other page keeps only card lines, and never its scripts", () => {
  const html = `<html><head><title>x</title><script>var a = "4 Evil Card";</script></head><body><h1>My deck</h1><ul><li>4 Lightning Bolt</li><li>2x Counterspell</li><li>Price: 12</li></ul><p>4xOP01-016<br>1 Sol Ring (C21) 263</p><style>.a{}</style><p>Fire &amp; Ice: 3 Fire &amp; Ice</p></body></html>`;
  assert.equal(pageText(html, "text/html"), "4 Lightning Bolt\n2x Counterspell\n4xOP01-016\n1 Sol Ring (C21) 263");
  assert.equal(pageText("1 Sol Ring\n", "text/plain"), "1 Sol Ring\n");
  assert.throws(() => pageText("<html><body><div id=app></div><script>render()</script></body></html>", "text/html"), /No card list/);
});

test("each known link says whether it is a deck or a collection, and a deck reads as a collection without its headings", () => {
  assert.equal(linkPlan("https://archidekt.com/decks/1/x", "mtg").kind, "deck");
  assert.equal(linkPlan("https://swudb.com/deck/abc", "swu").kind, "deck");
  assert.equal(linkPlan("https://curiosa.io/decks/cml4jdrwk007e04kvl4h75wjq", "sorcery").kind, "deck");
  assert.equal(linkPlan(`https://api.dotgg.gg/cgfw/exportcollection?game=magic&token=${"a".repeat(48)}`, "mtg").kind, "collection");
  assert.equal(linkPlan("https://example.org/list", "mtg").kind, null);
  assert.equal(asCollection("Name: Brago Blink\nCommander\n1 Brago, King Eternal (C14) 41\n\nDeck\n12 Island (UNF) 236\nSideboard\n2 Negate"), "1 Brago, King Eternal (C14) 41\n12 Island (UNF) 236\n2 Negate");
  assert.equal(asCollection('{"leader":{"id":"SEC_012"}}'), '{"leader":{"id":"SEC_012"}}');
  assert.equal(asCollection("Avatar\n1 Savior\nAtlas\n2 Spire\n4xOP01-016"), "1 Savior\n2 Spire\n4xOP01-016");
});

test("a Moxfield link is marked so the app can show its export steps", () => {
  let err; try { linkPlan("https://moxfield.com/decks/abc", "mtg"); } catch (e) { err = e; }
  assert.equal(err?.site, "moxfield");
});
