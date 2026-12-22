#!/usr/bin/env python3
"""Builds The Collector's One Piece Card Game data from TCGplayer's daily data, as tcgcsv.com mirrors it.

Run during each site deploy (the output is not committed). Writes into onepiece/:
  cards.json   {"sets": [[code, name, date]] newest first, "img": picture base address, "foil": [keys of foil printings],
                "cards": [[number, name, type, colours, cost, power, counter, life, attribute, subtypes, text, rarity,
                           [[key, set code, version, rarity, picture, TCGplayer name?], ...]]]}
               number: the card number, e.g. "OP01-003" (deck rules count copies by it). colours: letters R G B P K Y
               (red, green, blue, purple, black, yellow). subtypes: "Straw Hat Crew/Supernovas". key: TCGplayer's
               product number as text. version: "" for the regular printing, else e.g. "Parallel", "Manga".
               picture: 1 when TCGplayer has a picture of the printing, else 0. TCGplayer name: only when it differs
               from the name (and version), e.g. "Monkey.D.Luffy (003)".
  prices.json  {"createdAt", "game", "matched", "p": {key: euro}, "u": {key: dollars}}
               "u": TCGplayer market price per printing. "p": Cardmarket trend for each card's regular printing,
               matched by card number (or by name where only one card has that name). Left out when not matched.
The pictures stay on TCGplayer's picture server; nothing of them is copied here. tcgcsv.com asks for its own
User-Agent, about 100 ms between requests, one sync a day and no calls from the browser (tcgcsv.com/docs).
ONE PIECE is © Eiichiro Oda/Shueisha, Toei Animation; the card game is © Bandai. Standard library only.
"""
import html
import json
import os
import re
import shutil
import sys
import time
import urllib.parse
import urllib.request

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "onepiece")
TCG = "https://tcgcsv.com/tcgplayer"
CAT = 68  # "One Piece Card Game" in TCGplayer's catalogue (checked December 2026); found again by name if it moves
IMG = "https://tcgplayer-cdn.tcgplayer.com/product/"
CM = "https://downloads.s3.cardmarket.com/productCatalog"
ALLOWED = {"tcgcsv.com", "downloads.s3.cardmarket.com"}
UA = {"User-Agent": "TheCollector/1.0 (github.com/xOfekShovalx/Holocron)", "Accept": "application/json"}
COLOURS = {"Red": "R", "Green": "G", "Blue": "B", "Purple": "P", "Black": "K", "Yellow": "Y"}
NUMBER = re.compile(r"\b((?:OP|ST|EB|PRB|P)\d{0,2}-\d{3})\b")
# words that mark a printing (a version), not part of a card's name
VERSIONISH = re.compile(r"art\b|foil|reprint|parallel|\bsp\b|manga|deck|pack|regional|promo|release|topper|collection|judge|celebration|"
                        r"anniversary|winner|finalist|film|gold|silver|textured|full|edition|treasure|event|tournament|championship|"
                        r"set\b|vol\.|stamp|signature|serial|demo|wanted|box|alt\b", re.I)
# not playing cards: oversized cards and their certificates (they share a card's number)
NOT_A_CARD = re.compile(r"oversi[sz]e|jumbo|certificate", re.I)
# Cardmarket's game number for One Piece is found by matching card numbers and names (the big Magic, Yu-Gi-Oh!,
# Pokémon, Flesh and Blood, Star Wars and Sorcery catalogues are skipped)
CM_GAMES = [18] + [g for g in range(2, 31) if g not in (3, 6, 16, 18, 21, 25)]


def get(url, limit=100_000_000):
    if urllib.parse.urlparse(url).hostname not in ALLOWED:
        raise ValueError(f"not an allowed host: {url}")
    req = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(req, timeout=120) as r:
        data = r.read(limit + 1)
    if len(data) > limit:
        raise IOError(f"{url} is larger than expected")
    return json.loads(data)


def num(v):
    try:
        f = float(str(v).strip())
    except (TypeError, ValueError):
        return None
    return int(f) if f.is_integer() else f


def clean_text(s):
    """TCGplayer's card text is HTML: line breaks become new lines, tags go, entities are decoded."""
    s = re.sub(r"<br\s*/?>", "\n", s or "", flags=re.I)
    s = re.sub(r"</p>\s*<p[^>]*>", "\n", s, flags=re.I)
    s = re.sub(r"<[^>]+>", "", s)
    s = html.unescape(s)
    return "\n".join(line.strip() for line in s.splitlines() if line.strip())


def split_name(raw, number):
    """"Monkey.D.Luffy (003) (Parallel)" -> ("Monkey.D.Luffy", "Parallel"). A bracket holding only the card's own
    number (or its last digits) only tells TCGplayer's same-named cards apart, so it is dropped."""
    raw = re.sub(r"\s+-\s+(?:OP|ST|EB|PRB|P)\d{0,2}-\d{3}\b", "", raw or "")  # "Kid & Killer - EB01-003"
    parts = re.findall(r"\(([^()]*)\)", raw)
    name = re.sub(r"\s*\([^()]*\)", "", raw).strip()
    tail = number.split("-")[-1] if number else ""
    keep = [p.strip() for p in parts if p.strip() and p.strip() != number and not (tail and p.strip() == tail) and not NUMBER.fullmatch(p.strip())]
    # a bracket that names no printing belongs to the name: "Mr.1 (Daz.Bonez)", "Mr.3 (Galdino)"
    if keep and not VERSIONISH.search(keep[0]) and "DON" not in name.upper():
        name = f"{name} ({keep.pop(0)})"
    return name, " · ".join(keep)


def set_code(group, used):
    code = re.sub(r"[^A-Za-z0-9-]", "", group.get("abbreviation") or "") or f"G{group.get('groupId')}"
    while code in used:
        code = f"{code}-{group.get('groupId')}"
    used.add(code)
    return code


def build(groups):
    """groups: [(group, products)] as tcgcsv.com gives them. -> (sets, cards)."""
    sets, used, by = [], set(), {}
    skipped, versions, nonum = {}, {}, []
    for g, prods in groups:
        code = set_code(g, used)
        sets.append([code, g.get("name") or code, (g.get("publishedOn") or "")[:10]])
        for p in prods:
            ext = {e.get("name"): e.get("value") for e in p.get("extendedData") or [] if isinstance(e, dict)}
            number = (ext.get("Number") or "").strip()
            ctype = (ext.get("CardType") or "").strip()
            if not (number or ext.get("Rarity") or ctype):
                continue  # sealed products (boxes, packs, decks) carry no card details
            if NOT_A_CARD.search(p.get("name") or ""):
                skipped["oversized"] = skipped.get("oversized", 0) + 1
                continue
            name, version = split_name(p.get("name") or "", number)
            if not name:
                continue
            versions[version] = versions.get(version, 0) + 1
            if not number:
                nonum.append(p.get("name"))
            # DON!! cards share no card number; each art is its own card
            ident = f"DON:{name}:{version}" if ctype.upper().startswith("DON") or not number else number
            c = by.get(ident)
            if c is None:
                c = by[ident] = {
                    "number": number, "name": name, "type": ctype or ("DON!!" if "DON" in name.upper() else ""),
                    "colours": "".join(k for k in "RGBPKY" if k in {COLOURS.get(x.strip()) for x in re.split(r"[;/,]", ext.get("Color") or "")}),
                    "cost": num(ext.get("Cost")), "power": num(ext.get("Power")), "counter": num(ext.get("Counterplus") or ext.get("Counter")),
                    "life": num(ext.get("Life")), "attribute": (ext.get("Attribute") or "").replace(";", "/").strip(),
                    "subtypes": "/".join(x.strip() for x in re.split(r"[;]", ext.get("Subtypes") or "") if x.strip()),
                    "text": clean_text(ext.get("Description")), "rarity": "", "rows": [], "base": None,
                }
            rarity = (ext.get("Rarity") or "").strip()
            pic = 1 if (p.get("imageCount") or 0) > 0 or p.get("imageUrl") else 0
            row = [str(p.get("productId")), code, version, rarity, pic]
            raw = (p.get("name") or "").strip()
            if raw not in (name, f"{name} ({version})" if version else name):
                row.append(raw)  # TCGplayer's own name ("Monkey.D.Luffy (003)"), for its Mass Entry list
            c["rows"].append(row)
            # the regular printing's details win (a promo reprint can have shorter text)
            if not version and c["base"] is None:
                c["base"] = True
                c["name"], c["rarity"] = name, rarity
                if ext.get("Description"):
                    c["text"] = clean_text(ext.get("Description"))
            if not c["rarity"]:
                c["rarity"] = rarity
    order = {s[0]: i for i, s in enumerate(sorted(sets, key=lambda s: s[2]))}
    cards = []
    for c in by.values():
        c["rows"].sort(key=lambda r: (order.get(r[1], 0), r[2] != "", int(r[0]) if r[0].isdigit() else 0))
        cards.append([c["number"], c["name"], c["type"], c["colours"], c["cost"], c["power"], c["counter"], c["life"],
                      c["attribute"], c["subtypes"], c["text"], c["rarity"], c["rows"]])
    cards.sort(key=lambda c: (c[0] == "", c[0], c[1].lower()))
    # a short report in the build log, to see what TCGplayer's names hold
    print(f"  left out: {skipped}; versions: {sorted(versions.items(), key=lambda v: -v[1])[:40]}")
    print(f"  {len(nonum)} printings without a card number, e.g. {nonum[:15]}")
    return sorted(sets, key=lambda s: s[2], reverse=True), cards


def tcg_prices(groups_prices):
    """{product key: dollars}: market price, else mid, else low; Normal before Foil when TCGplayer has both."""
    out = {}
    for recs in groups_prices:
        for q in recs:
            v = next((q.get(f) for f in ("marketPrice", "midPrice", "lowPrice") if isinstance(q.get(f), (int, float)) and q.get(f) > 0), None)
            if v is None:
                continue
            k = str(q.get("productId"))
            if k not in out or (q.get("subTypeName") or "").lower() == "normal":
                out[k] = round(v, 2)
    return out


def tcg_foils(groups_prices):
    """Product keys TCGplayer prices only as "Foil" (no "Normal" version): the app gives these the foil shine."""
    subs = {}
    for recs in groups_prices:
        for q in recs:
            subs.setdefault(str(q.get("productId")), set()).add((q.get("subTypeName") or "").lower())
    return {k for k, v in subs.items() if "foil" in v and "normal" not in v}


def cm_prices(cards, products, guide):
    """{key: euro} for each card's regular printing. Cardmarket's product names carry the card number in most games
    like this one ("Name (OP01-003)", "(V.2)" for later versions); the version with no number or the lowest is the
    regular one. Without a number, a name that only one card has is matched."""
    trend = {q.get("idProduct"): q.get("trend") for q in guide.get("priceGuides") or []}
    by_num, by_name = {}, {}
    for p in products:
        t = trend.get(p.get("idProduct"))
        if not isinstance(t, (int, float)) or t <= 0:
            continue
        name = p.get("name") or ""
        m = NUMBER.search(name)
        v = re.search(r"\(V\.(\d+)\)", name)
        rank = int(v.group(1)) if v else 0
        if m:
            cur = by_num.get(m.group(1))
            if cur is None or rank < cur[0] or (rank == cur[0] and t < cur[1]):
                by_num[m.group(1)] = (rank, t)
        else:
            base = re.sub(r"\s*\([^()]*\)", "", name).strip().lower()
            cur = by_name.get(base)
            if cur is None or rank < cur[0] or (rank == cur[0] and t < cur[1]):
                by_name[base] = (rank, t)
    name_count = {}
    for c in cards:
        if c[0]:
            name_count[c[1].lower()] = name_count.get(c[1].lower(), 0) + 1
    out, matched = {}, 0
    for c in cards:
        hit = by_num.get(c[0]) if c[0] else None
        if hit is None and c[0] and name_count.get(c[1].lower()) == 1:
            hit = by_name.get(c[1].lower())
        if hit is None:
            continue
        regular = next((r for r in c[12] if not r[2]), None)
        if regular:
            out[regular[0]] = round(hit[1], 2)
            matched += 1
    return out, matched


def build_cm(cards):
    numbers = {c[0] for c in cards if c[0]}
    names = {c[1].lower() for c in cards}
    best = None
    for g in CM_GAMES:
        try:
            prods = get(f"{CM}/productList/products_singles_{g}.json", 60_000_000).get("products") or []
        except Exception:
            continue
        if len(prods) < 300:
            continue
        def ok(p):
            n = p.get("name") or ""
            m = NUMBER.search(n)
            return (m and m.group(1) in numbers) or re.sub(r"\s*\([^()]*\)", "", n).strip().lower() in names
        hit = sum(1 for p in prods if ok(p)) / len(prods)
        print(f"  Cardmarket game {g}: {len(prods)} products, {hit:.0%} match One Piece cards")
        if hit > 0.6 and (best is None or hit > best[1]):
            best = (g, hit, prods)
            if hit > 0.85:
                break
    if not best:
        print("  Cardmarket: no product list matches One Piece; no euro prices this time")
        return None
    g, _, prods = best
    sample = [p.get("name") for p in prods[:5]]
    print(f"  Cardmarket game {g}: names look like {sample}")
    guide = get(f"{CM}/priceGuide/price_guide_{g}.json", 60_000_000)
    out, matched = cm_prices(cards, prods, guide)
    print(f"  Cardmarket game {g}: euro prices for {matched} of {len(cards)} cards")
    return {"createdAt": guide.get("createdAt", ""), "game": g, "matched": matched, "p": out}


def fetch_groups():
    cats = get(f"{TCG}/categories", 5_000_000).get("results") or []
    cat = CAT if any(c.get("categoryId") == CAT and "one piece" in (c.get("name") or "").lower() for c in cats) else \
        next((c["categoryId"] for c in cats if (c.get("name") or "").lower().startswith("one piece")), None)
    if not cat:
        raise IOError("TCGplayer has no One Piece category")
    groups = get(f"{TCG}/{cat}/groups", 5_000_000).get("results") or []
    out, prices = [], []
    for g in groups[:300]:
        time.sleep(0.1)
        try:
            prods = get(f"{TCG}/{cat}/{g['groupId']}/products", 30_000_000).get("results") or []
            time.sleep(0.1)
            recs = get(f"{TCG}/{cat}/{g['groupId']}/prices", 20_000_000).get("results") or []
        except Exception as e:
            print(f"  TCGplayer group {g.get('groupId')} skipped: {e}")
            continue
        out.append((g, prods))
        prices.append(recs)
    print(f"  TCGplayer category {cat}: {len(out)} of {len(groups)} groups read")
    return out, prices


def main(src=None):
    if src:
        raw = json.load(open(src, encoding="utf-8"))
        groups = [(g["group"], g["products"]) for g in raw]
        price_lists = [g.get("prices") or [] for g in raw]
    else:
        groups, price_lists = fetch_groups()
    sets, cards = build(groups)
    nprint = sum(len(c[12]) for c in cards)
    if not src and (len(cards) < 1000 or nprint < 2000):
        raise IOError(f"One Piece data looks incomplete ({len(cards)} cards, {nprint} printings)")
    keys = {r[0] for c in cards for r in c[12]}
    usd = {k: v for k, v in tcg_prices(price_lists).items() if k in keys}  # sealed products left out
    foil = sorted(k for k in tcg_foils(price_lists) if k in keys)
    print(f"  {len(foil)} foil printings (TCGplayer sells them only as Foil)")
    prices = {"createdAt": "", "game": None, "matched": 0, "p": {}, "u": usd}
    if not src:
        try:
            cm = build_cm(cards)
            if cm:
                prices = {**cm, "u": usd}
        except Exception as e:
            print(f"  Cardmarket prices skipped: {e}")
    tmp = OUT + ".tmp"
    shutil.rmtree(tmp, ignore_errors=True)
    os.makedirs(tmp)
    dump = lambda name, obj: json.dump(obj, open(os.path.join(tmp, name), "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    dump("cards.json", {"sets": sets, "img": IMG, "cards": cards, "foil": foil})
    dump("prices.json", prices)
    shutil.rmtree(OUT, ignore_errors=True)
    os.replace(tmp, OUT)
    print(f"One Piece: {len(cards)} cards, {nprint} printings, {len(sets)} sets, dollar prices for {len(usd)} printings")
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main(sys.argv[1] if len(sys.argv) > 1 else None))
    except Exception as e:
        print(f"One Piece data build failed: {e}", file=sys.stderr)
        sys.exit(1)
