#!/usr/bin/env python3
"""Builds The Collector's Disney Lorcana data from TCGplayer's catalogue as tcgcsv.com shares it (English cards, dollar
prices), with Cardmarket euro prices matched by set and name.

Run during each site deploy (the output is not committed):  python3 -I tools/build_lorcana.py
Tests:  python3 -I tools/build_lorcana.py <groups.json>   ([{"group", "products", "prices"}], no downloads)
Writes into lorcana/:
  cards.json   {"img": picture base address, "sets": [[code, name, release date, highest printed number]] newest first,
                "cards": [[full name, type, inks, cost, inkwell, strength, willpower, lore, move cost, subtypes, text,
                           film, copies, core, infinity, [[id, set, number, rarity, picture, versions, note], ...]], ...]}
               id: TCGplayer's product number. inks: one letter per ink (A amber, M amethyst, E emerald, R ruby,
               S sapphire, T steel). copies: how many a deck may hold when it isn't 4 (0: any number), else null.
               core, infinity: null when not allowed in that format, else [from, until, banned since], each a date or "".
               picture: the id, or 0 without one. versions: "n" (normal), "f" (foil) or "nf"; a copy's key is "<id>~n" or
               "<id>~f". note: what sets a printing apart ("Store Championship"), or "".
               One card is one full name; its reprints, promos and Enchanted versions are its printings.
  prices.json  {"createdAt", "p": {key: euro}, "u": {key: dollars}}. Left out when not known.
Pictures load from TCGplayer's picture server; nothing of them is copied here. Standard library only.
Disney Lorcana is © Disney and Ravensburger, who are not affiliated with this site.
"""
import html
import json
import os
import re
import shutil
import sys
import time
import unicodedata
import urllib.parse
import urllib.request

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "lorcana")
IMG = "https://tcgplayer-cdn.tcgplayer.com/product/"
TCG = "https://tcgcsv.com/tcgplayer"
CAT = 71  # Lorcana in TCGplayer's catalogue; found again by name if it moves
CM = "https://downloads.s3.cardmarket.com/productCatalog"
CM_GAME = 19
ALLOWED = {"tcgcsv.com", "downloads.s3.cardmarket.com"}
UA = {"User-Agent": "TheCollector/1.0 (github.com/xOfekShovalx/Holocron)", "Accept": "application/json"}
INKS = {"Amber": "A", "Amethyst": "M", "Emerald": "E", "Ruby": "R", "Sapphire": "S", "Steel": "T"}
RARITIES = {"Common": "C", "Uncommon": "U", "Rare": "R", "Super Rare": "SR", "Legendary": "L", "Epic": "E", "Enchanted": "EN", "Iconic": "I", "Promo": "P", "Quest": "Q"}
LOOKS = {"E": 1, "EN": 2, "I": 3, "P": 4}  # rarities that are other looks of a card, in the order sets number them

# ---- formats. Core Constructed: Fabled (set 9) and later since Attack of the Vine! came out in July 2026; a card is in when
# any of its printings is, so reprints keep older copies legal. Infinity: every set. Check both after a rotation.
CORE_FROM = 9
# Ravensburger's announcements of November 3, 2026 (Core) and March 26, 2026 (Infinity)
BANS = {"core": {"myadventurebook": "2026-11-03"}, "infinity": {"hiramflavershamtoymaker": "2026-03-26"}}


def get(url, limit=100_000_000):
    if urllib.parse.urlparse(url).hostname not in ALLOWED:
        raise ValueError(f"not an allowed host: {url}")
    req = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(req, timeout=120) as r:
        data = r.read(limit + 1)
    if len(data) > limit:
        raise IOError(f"{url} is larger than expected")
    return json.loads(data)


def plain(s):
    """A name without case, accents and punctuation: "LeFou - Instigator", "Lefou: Instigator" -> "lefouinstigator"."""
    s = unicodedata.normalize("NFD", s or "")
    return re.sub(r"[^a-z0-9]", "", "".join(c for c in s if not unicodedata.combining(c)).lower())


def whole(v):
    s = str(v if v is not None else "").strip()
    return int(s) if re.fullmatch(r"\d{1,3}", s) else None


def clean_text(s):
    """TCGplayer's card text is HTML with ability names in brackets: one ability a line, no tags, no brackets."""
    s = re.sub(r"\s*<br\s*/?>\s*", "\n", s or "", flags=re.I)
    s = html.unescape(re.sub(r"<[^>]+>", "", s))
    s = re.sub(r"\[([^\[\]]*)\]", r"\1", s)
    return "\n".join(t for t in (re.sub(r"\s+", " ", line).strip() for line in s.splitlines()) if t)


def split_name(raw):
    """"Goofy - Musketeer (Store Championship)" -> (name, ["Store Championship"])."""
    name, found = re.sub(r"\s+", " ", raw or "").strip(), []
    while True:
        m = re.search(r"\s*\(([^()]*)\)$", name)
        if not m or not m.start():
            break
        found.insert(0, m.group(1).strip())
        name = name[:m.start()].strip()
    return re.sub(r"(\w)- (?=[A-Z])", r"\1 - ", name), found


def number_and_note(printed, found, set_code):
    """The number without its set's total, and what the brackets add. "31/P3" is a promo's whole printed number."""
    n, notes = re.sub(r"^0+(?=\d)", "", (printed or "").split("/")[0].strip()), []
    for f in found:
        if re.fullmatch(r"\d+/[A-Z]+\d*", f):
            n = f
        elif f and f not in RARITIES and f != "Foil" and not re.fullmatch(r"[\d/]+[a-e]?(/\d+)?", f):
            notes.append(f)
    return n, " · ".join(notes)


def num_key(n):
    m = re.search(r"\d+", n or "")
    return (int(m.group()) if m else 9999, n or "")


def versions(pid, rarity, subs):
    s = subs.get(pid)
    if s:
        return ("n" if "normal" in s else "") + ("f" if s - {"normal"} else "")
    return "f" if rarity in LOOKS else "n" if rarity == "Q" else "nf"  # not sold yet: as such cards come


def copies_of(text):
    if re.search(r"any number of (cards named|copies of)", text, re.I):
        return 0
    m = re.search(r"you may have up to (\d+) copies of", text, re.I)
    return int(m.group(1)) if m else None


def legality(rows, dates, ident):
    """(core, infinity) from the sets a card is printed in. The Illumineer's Quest boxes (Q1, Q2 ...) hold ordinary cards
    beside their Quest cards and count by their date. Quest cards and cards known only as promos aren't in either."""
    real = [r for r in rows if r[3] != "Q" and re.fullmatch(r"Q?\d+", r[1])]
    first = lambda rs: min((dates.get(r[1], "") for r in rs), default="")
    start = dates.get(str(CORE_FROM), "9999")
    core = [r for r in real if (int(r[1]) >= CORE_FROM if r[1].isdigit() else dates.get(r[1], "") >= start)]
    ban = lambda f: BANS[f].get(ident, "")
    return ([first(core), "", ban("core")] if core else None), ([first(real), "", ban("infinity")] if real else None)


def build(groups):
    """groups: [(group, products, prices)] as tcgcsv.com gives them. -> (sets, cards)."""
    subs = {}
    for _, _, recs in groups:
        for q in recs:
            subs.setdefault(q.get("productId"), set()).add((q.get("subTypeName") or "").strip().lower())
    sets, by, used, left_out = [], {}, set(), 0
    for g, prods, _ in sorted(groups, key=lambda x: ((x[0].get("publishedOn") or ""), x[0].get("groupId") or 0)):
        code = re.sub(r"[^A-Za-z0-9-]", "", g.get("abbreviation") or "") or f"G{g.get('groupId')}"
        if code in used:
            code = f"{code}-{g.get('groupId')}"
        used.add(code)
        rows, top = 0, 0
        for p in prods:
            ext = {re.sub(r"\s+", "", e.get("name") or ""): (e.get("value") or "").strip() for e in p.get("extendedData") or [] if isinstance(e, dict)}
            if not ext.get("CardType"):
                continue  # sealed products carry no card details
            name, found = split_name(p.get("name"))
            if any("oversized" in f.lower() for f in found):
                left_out += 1  # display cards, not for play
                continue
            ident, pid = plain(name), p.get("productId")
            rarity = RARITIES.get(ext.get("Rarity"), ext.get("Rarity") or "")
            number, note = number_and_note(ext.get("Number"), found, code)
            total = re.fullmatch(r"\w+/(\d+)", ext.get("Number") or "")
            top = max(top, int(total.group(1)) if total else 0)
            pic = pid if (p.get("imageCount") if p.get("imageCount") is not None else p.get("imageUrl")) else 0
            c = by.setdefault(ident, {"rows": [], "info": []})
            c["rows"].append([pid, code, number, rarity, pic, versions(pid, rarity, subs), note])
            c["info"].append((name, ext, rarity in LOOKS, "Errata Version" in found))
            rows += 1
        if rows:
            sets.append([code, g.get("name") or code, (g.get("publishedOn") or "")[:10], top])
    sets.sort(key=lambda s: (s[2] or "9999", s[0]), reverse=True)
    dates, order = {s[0]: s[2] for s in sets}, {s[0]: i for i, s in enumerate(reversed(sets))}
    cards = []
    for ident, c in by.items():
        # a corrected card's own printing has the wording in force; else the newest regular printing
        name, e, *_ = next((i for i in reversed(c["info"]) if i[3]), None) or next((i for i in reversed(c["info"]) if not i[2]), c["info"][-1])
        text = clean_text(e.get("Description"))
        rows = sorted(c["rows"], key=lambda r: (order[r[1]], num_key(r[2]), r[0]))
        core, infinity = legality(rows, dates, ident)
        cards.append([name, e.get("CardType") or "", "".join(INKS.get(x.strip(), "") for x in re.split(r"[;,/]", e.get("InkType") or "")),
                      whole(e.get("CostInk")), 1 if (e.get("InkwellIcononCard") or "").lower() == "yes" else 0, whole(e.get("Strength")), whole(e.get("Willpower")),
                      whole(e.get("LoreValue")), whole(e.get("MoveCost")), "/".join(x.strip() for x in (e.get("Classification") or "").split(";") if x.strip()),
                      text, e.get("Property") or "", copies_of(text), core, infinity, rows])
    main = lambda c: next((r for r in c[15] if r[1].isdigit()), None)
    cards.sort(key=lambda c: (0, order[main(c)[1]], num_key(main(c)[2])) if main(c) else (1, order[c[15][0][1]], num_key(c[15][0][2])))
    print(f"  {left_out} oversized cards left out")
    return sets, cards


def tcg_prices(groups, keys):
    """{key: dollars}: market price, else mid, else low. A card sold as two kinds of foil takes the Cold Foil one."""
    out = {}
    for _, _, recs in groups:
        for q in recs:
            v = next((q.get(f) for f in ("marketPrice", "midPrice", "lowPrice") if isinstance(q.get(f), (int, float)) and q.get(f) > 0), None)
            sub = (q.get("subTypeName") or "").lower()
            k = f"{q.get('productId')}~{'n' if sub == 'normal' else 'f'}"
            if v is not None and k in keys and (k not in out or sub == "cold foil"):
                out[k] = round(v, 2)
    return out


def cm_prices(cards, products, guide, usd):
    """{key: euro}. Cardmarket gives a product's set only as a number, so its sets are matched to ours by the cards in
    them. Printings of one card in one set carry the same name there; both sides list them in the order they are
    numbered. Where the two sides don't hold the same printings, only the regular one is sure. A euro price more than
    ten times off the dollar one means a wrong match and is left out (the app then shows the dollar price)."""
    trend = {q.get("idProduct"): q for q in guide.get("priceGuides") or []}
    exps, mine = {}, {}
    for p in products:
        n = plain(split_name(re.sub(r"\(V\.\d+\)", "", p.get("name") or ""))[0])
        exps.setdefault(p.get("idExpansion"), {}).setdefault(n, []).append(p.get("idProduct") or 0)
    for c in cards:
        for r in c[15]:
            mine.setdefault(r[1], {}).setdefault(plain(c[0]), []).append(r)
    like = lambda a, b: len(a.keys() & b.keys()) / max(1, len(a.keys() | b.keys()))
    pairs = sorted(((like(a, b), code, eid) for code, a in mine.items() for eid, b in exps.items()), key=lambda x: (-x[0], x[1], str(x[2])))
    match, taken = {}, set()
    for score, code, eid in pairs:
        if score >= 0.6 and code not in match and eid not in taken:
            match[code] = eid
            taken.add(eid)
    out, wrong = {}, 0
    good = lambda v: isinstance(v, (int, float)) and v > 0
    for code, eid in match.items():
        for n, rows in mine[code].items():
            pids = sorted(exps[eid].get(n, []))
            rows = sorted(rows, key=lambda r: (LOOKS.get(r[3], 0), num_key(r[2]), r[0]))
            if len(pids) != len(rows):
                pids, rows = pids[:1], [r for r in rows if r[3] not in LOOKS][:1]
            for pid, r in zip(pids, rows):
                q = trend.get(pid) or {}
                for v in r[5]:
                    own, other = ("trend", "trend-foil") if v == "n" else ("trend-foil", "trend")
                    # Cardmarket keeps a card sold in one finish only under either field
                    e = q.get(own) if good(q.get(own)) else q.get(other) if len(r[5]) == 1 else None
                    if not good(e):
                        continue
                    d = usd.get(f"{r[0]}~{v}")
                    if d and max(e, d) >= 2 and max(e / d, d / e) > 10:
                        wrong += 1
                        continue
                    out[f"{r[0]}~{v}"] = round(e, 2)
    print(f"  Cardmarket: {len(match)} of {len(mine)} sets matched, not matched {sorted(set(mine) - set(match))}; euro prices for {len(out)} copies, {wrong} left out as too far off")
    return out


def fetch_groups():
    cats = get(f"{TCG}/categories", 5_000_000).get("results") or []
    named = lambda c: "lorcana" in (c.get("name") or "").lower()
    cat = CAT if any(c.get("categoryId") == CAT and named(c) for c in cats) else next((c["categoryId"] for c in cats if named(c)), None)
    if not cat:
        raise IOError("TCGplayer has no Lorcana category")
    groups = get(f"{TCG}/{cat}/groups", 5_000_000).get("results") or []
    out = []
    for g in groups[:300]:
        time.sleep(0.1)
        try:
            prods = get(f"{TCG}/{cat}/{g['groupId']}/products", 30_000_000).get("results") or []
        except Exception as e:
            print(f"  TCGplayer group {g.get('groupId')} skipped: {e}")
            continue
        time.sleep(0.1)
        try:
            recs = get(f"{TCG}/{cat}/{g['groupId']}/prices", 20_000_000).get("results") or []
        except Exception as e:
            print(f"  TCGplayer group {g.get('groupId')} has no prices: {e}")
            recs = []
        out.append((g, prods, recs))
    print(f"  TCGplayer category {cat}: {len(out)} of {len(groups)} groups read")
    return out


def main(src=None):
    groups = [(g["group"], g["products"], g.get("prices") or []) for g in json.load(open(src, encoding="utf-8"))] if src else fetch_groups()
    sets, cards = build(groups)
    ps = [p for c in cards for p in c[15]]
    if not src and (len(cards) < 2500 or len(ps) < 3200 or len(sets) < 18):
        raise IOError(f"Lorcana data looks incomplete ({len(cards)} cards, {len(ps)} printings, {len(sets)} sets)")
    keys = {f"{p[0]}~{v}" for p in ps for v in p[5]}
    prices = {"createdAt": "", "p": {}, "u": tcg_prices(groups, keys)}
    if not src:
        try:
            guide = get(f"{CM}/priceGuide/price_guide_{CM_GAME}.json", 60_000_000)
            prices["p"] = cm_prices(cards, get(f"{CM}/productList/products_singles_{CM_GAME}.json", 60_000_000).get("products") or [], guide, prices["u"])
            prices["createdAt"] = guide.get("createdAt", "")
        except Exception as e:
            print(f"  Cardmarket prices skipped: {e}")
    tmp = OUT + ".tmp"
    shutil.rmtree(tmp, ignore_errors=True)
    os.makedirs(tmp)
    dump = lambda name, obj: json.dump(obj, open(os.path.join(tmp, name), "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    dump("cards.json", {"img": IMG, "sets": sets, "cards": cards})
    dump("prices.json", prices)
    shutil.rmtree(OUT, ignore_errors=True)
    os.replace(tmp, OUT)
    # a short report in the build log, to see what TCGplayer's names hold
    count = lambda f: {k: sum(1 for x in f if x == k) for k in sorted(set(f))}
    print(f"  types {count([c[1] for c in cards])}; inks {count([len(c[2]) for c in cards])}; rarities {count([p[3] for p in ps])}; versions {count([p[5] for p in ps])}")
    print(f"  Core: {sum(1 for c in cards if c[13])}, Infinity: {sum(1 for c in cards if c[14])}, banned: {[c[0] for c in cards if (c[13] and c[13][2]) or (c[14] and c[14][2])]}")
    print(f"Lorcana: {len(cards)} cards, {len(ps)} printings, {len(sets)} sets, dollar prices for {len(prices['u'])} copies, {sum(1 for p in ps if not p[4])} printings without a picture")
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main(sys.argv[1] if len(sys.argv) > 1 else None))
    except Exception as e:
        print(f"Lorcana data build failed: {e}", file=sys.stderr)
        sys.exit(1)
