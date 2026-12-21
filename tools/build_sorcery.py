#!/usr/bin/env python3
"""Builds The Collector's Sorcery: Contested Realm data from the official public API (api.sorcerytcg.com/api/cards).

Run during each site deploy (the output is not committed). Writes into sorcery/:
  cards.json   {"sets": [[code, name, date]] newest first, "img": picture base address,
                "cards": [[name, type, rarity, cost, attack, defense, life, [air, earth, fire, water], elements, subtypes,
                           rules, keywords, [[key, finish, product, artist, picture], ...]]]}
               elements: letters A E F W (empty for none). key: the printing's slug, e.g. "006-apply_alkahest-b-f".
               picture: the picture's slug in the picture repository (a foil may share the standard picture), or "".
  prices.json  {"createdAt", "game", "matched", "p": {key: euro}, "u": {key: dollars}}  Cardmarket trend prices by card
               name (the lowest trend among Cardmarket's products of that name): normal for standard printings, foil for
               foils. "u": TCGplayer market prices per printing, matched by set and name ("Name" or "Name (Foil)"),
               from TCGplayer's daily data as tcgcsv.com mirrors it. Left out when neither can be matched.
The API asks to be polled now and then and its data hosted by the app; pictures aren't part of it and come from the
separate picture repository (xOfekShovalx/collector-sorcery-images), whose manifest lists the pictures it holds.
Sorcery: Contested Realm is © Erik's Curiosa Limited; fan use under its community-use terms. Standard library only.
"""
import json
import os
import re
import shutil
import sys
import time
import urllib.parse
import urllib.request

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "sorcery")
API = "https://api.sorcerytcg.com/api/cards"
PICS = "https://xofekshovalx.github.io/collector-sorcery-images/"
CM = "https://downloads.s3.cardmarket.com/productCatalog"
TCG = "https://tcgcsv.com/tcgplayer"  # TCGplayer prices, mirrored once a day (tcgcsv.com/docs: own User-Agent, 100 ms between requests)
ALLOWED = {"api.sorcerytcg.com", "xofekshovalx.github.io", "downloads.s3.cardmarket.com", "tcgcsv.com"}
UA = {"User-Agent": "TheCollector/1.0 (github.com/xOfekShovalx/Holocron)", "Accept": "application/json"}
ELEM = {"Air": "A", "Earth": "E", "Fire": "F", "Water": "W"}
# Cardmarket's game number for Sorcery is found by matching names (the big Magic, Yu-Gi-Oh!, Pokémon, Flesh and Blood
# and Star Wars catalogues are skipped)
CM_GAMES = [25] + [g for g in range(2, 31) if g not in (3, 6, 16, 21, 25)]  # 25 matched in December 2026


def get(url, limit=100_000_000):
    if urllib.parse.urlparse(url).hostname not in ALLOWED:
        raise ValueError(f"not an allowed host: {url}")
    req = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(req, timeout=120) as r:
        data = r.read(limit + 1)
    if len(data) > limit:
        raise IOError(f"{url} is larger than expected")
    return json.loads(data)


def all_cards():
    """The card list; follows pages if the API ever pages its answer."""
    first = get(API)
    if isinstance(first, list):
        return first
    out, page = [], first
    for _ in range(200):
        items = page.get("data") or page.get("cards") or page.get("items") or []
        out += items
        nxt = page.get("next") or (page.get("pagination") or {}).get("next")
        if not nxt or not items:
            break
        page = get(nxt if str(nxt).startswith("http") else urllib.parse.urljoin(API, str(nxt)))
    return out


def num(v):
    return v if isinstance(v, (int, float)) else None


def build(cards_json, pictures):
    sets, cards = {}, []
    for c in cards_json:
        e = c.get("engine") or {}
        rows = []
        for p in c.get("printings") or []:
            slug = p.get("slug") or ""
            if not slug:
                continue
            s = p.get("set") or {}
            code = s.get("code") or slug.split("-")[0]
            date = (p.get("printedAt") or s.get("releasedAt") or "")[:10]
            if code not in sets or (date and (not sets[code][2] or date < sets[code][2])):
                sets[code] = [code, s.get("name") or code, date]
            m = p.get("meta") or {}
            finish = "f" if (m.get("finish") or "").lower().startswith("foil") or slug.endswith("-f") else "s"
            pic = slug if slug in pictures else re.sub(r"-f$", "-s", slug) if re.sub(r"-f$", "-s", slug) in pictures else ""
            rows.append([slug, finish, m.get("product") or "", ((m.get("artist") or {}).get("name") or ""), pic])
        if not rows:
            continue
        elements = "".join(ELEM[x] for x in ("Air", "Earth", "Fire", "Water") if x in (e.get("elements") or []))
        cards.append([
            c.get("name") or "", e.get("type") or "", e.get("rarity") or e.get("slot") or "",
            num(e.get("cost")), num(e.get("attack")), num(e.get("defense")), num(e.get("life")),
            [int(e.get(k) or 0) for k in ("air", "earth", "fire", "water")], elements,
            "/".join(e.get("subtypes") or []), e.get("rules") or "", "/".join(e.get("keywords") or []), rows,
        ])
    cards.sort(key=lambda c: re.sub(r"^[^A-Za-z0-9]+", "", c[0]).lower())
    return sorted(sets.values(), key=lambda s: s[2], reverse=True), cards


def build_prices(cards):
    names = {c[0].lower() for c in cards}
    base = lambda n: re.sub(r"\s*\([^)]*\)", "", n or "").strip().lower()
    best = None
    for g in CM_GAMES:
        try:
            prods = get(f"{CM}/productList/products_singles_{g}.json", 60_000_000).get("products") or []
        except Exception:
            continue
        if len(prods) < 300:
            continue
        hit = sum(1 for p in prods if base(p.get("name")) in names) / len(prods)
        print(f"  Cardmarket game {g}: {len(prods)} products, {hit:.0%} match Sorcery names")
        if hit > 0.6 and (best is None or hit > best[1]):
            best = (g, hit, prods)
            if hit > 0.85:
                break
    if not best:
        print("  Cardmarket: no product list matches Sorcery; no prices this time")
        return None
    g, _, prods = best
    guide = get(f"{CM}/priceGuide/price_guide_{g}.json", 60_000_000)
    trend = {q.get("idProduct"): (q.get("trend"), q.get("trend-foil")) for q in guide.get("priceGuides") or []}
    by = {}
    for p in prods:
        t = trend.get(p.get("idProduct"))
        if not t:
            continue
        cur = by.setdefault(base(p.get("name")), [None, None])
        for i in (0, 1):
            v = t[i]
            if isinstance(v, (int, float)) and v > 0 and (cur[i] is None or v < cur[i]):
                cur[i] = v
    out, matched = {}, 0
    for c in cards:
        v = by.get(c[0].lower())
        if not v:
            continue
        matched += 1
        for r in c[12]:
            e = v[0] if r[1] == "s" else v[1]
            if e is not None:
                out[r[0]] = round(e, 2)
    print(f"  Cardmarket game {g}: prices for {matched} of {len(cards)} cards, {len(out)} printings")
    return {"createdAt": guide.get("createdAt", ""), "game": g, "matched": matched, "p": out}


def set_key(name):
    """A set name as both sides can match it: "Frost Mage Vs. Lavamancer" and "Frost Mage vs Lavamancer" agree."""
    return re.sub(r"[^a-z0-9]", "", (name or "").lower())


def build_tcg_prices(sets, cards):
    """{printing key: dollars} from TCGplayer's Sorcery groups, matched to our sets by name. A product is a card's
    standard printing ("Name") or its foil ("Name (Foil)"); anything else in brackets (promos, precon versions) is left
    out, so a printing gets a price only where set, name and finish all agree."""
    cats = get(f"{TCG}/categories", 5_000_000).get("results") or []
    cat = next((c["categoryId"] for c in cats if "sorcery" in (c.get("name") or "").lower()), None)
    if not cat:
        print("  TCGplayer: no Sorcery category; no dollar prices this time")
        return None
    ours = {set_key(s[1]): s[0] for s in sets}
    by = {}  # (set code, name lowercased, "s" or "f") -> dollars
    groups = get(f"{TCG}/{cat}/groups", 5_000_000).get("results") or []
    used = 0
    for g in groups[:100]:
        code = ours.get(set_key(g.get("name")))
        if not code:
            continue
        time.sleep(0.1)
        try:
            prods = get(f"{TCG}/{cat}/{g['groupId']}/products", 30_000_000).get("results") or []
            time.sleep(0.1)
            recs = get(f"{TCG}/{cat}/{g['groupId']}/prices", 20_000_000).get("results") or []
        except Exception as e:
            print(f"  TCGplayer group {g.get('groupId')} skipped: {e}")
            continue
        used += 1
        names = {}
        for p in prods:
            m = re.fullmatch(r"(.+?)(\s+\(Foil\))?", (p.get("name") or "").strip())
            if not m or "(" in m.group(1) or "[" in m.group(1):
                continue
            names[p.get("productId")] = (m.group(1).lower(), "f" if m.group(2) else "s")
        for q in recs:
            n = names.get(q.get("productId"))
            if not n:
                continue
            fin = "f" if (q.get("subTypeName") or "").lower() == "foil" else n[1]
            v = next((q.get(f) for f in ("marketPrice", "midPrice", "lowPrice") if isinstance(q.get(f), (int, float)) and q.get(f) > 0), None)
            if v is not None:
                by[(code, n[0], fin)] = v
    out = {}
    for c in cards:
        for r in c[12]:
            v = by.get((r[0].split("-")[0], c[0].lower(), r[1]))
            if v is not None:
                out[r[0]] = round(v, 2)
    print(f"  TCGplayer category {cat}: dollar prices for {len(out)} printings from {used} sets")
    return out


def main(src=None):
    if src:
        cards_json = json.load(open(src, encoding="utf-8"))
        pictures = None
    else:
        cards_json = all_cards()
        try:
            pictures = get(PICS + "manifest.json", 20_000_000).get("pictures")
        except Exception as e:
            print(f"  Sorcery pictures: manifest not available yet ({e})")
            pictures = None
    pictures = set(pictures) if pictures is not None else {p.get("slug") for c in cards_json for p in c.get("printings") or []}
    sets, cards = build(cards_json, pictures)
    nprint = sum(len(c[12]) for c in cards)
    if not src and (len(cards) < 500 or nprint < 1000):
        raise IOError(f"Sorcery data looks incomplete ({len(cards)} cards, {nprint} printings)")
    prices = None
    if not src:
        try:
            prices = build_prices(cards)
        except Exception as e:
            print(f"  Cardmarket prices skipped: {e}")
        try:
            usd = build_tcg_prices(sets, cards)
            if usd:
                prices = {**(prices or {"createdAt": "", "game": None, "matched": 0, "p": {}}), "u": usd}
        except Exception as e:
            print(f"  TCGplayer prices skipped: {e}")
    tmp = OUT + ".tmp"
    shutil.rmtree(tmp, ignore_errors=True)
    os.makedirs(tmp)
    dump = lambda name, obj: json.dump(obj, open(os.path.join(tmp, name), "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    dump("cards.json", {"sets": sets, "img": PICS + "img/", "cards": cards})
    if prices:
        dump("prices.json", prices)
    shutil.rmtree(OUT, ignore_errors=True)
    os.replace(tmp, OUT)
    print(f"Sorcery: {len(cards)} cards, {nprint} printings, {len(sets)} sets, {sum(1 for c in cards for r in c[12] if r[4])} with pictures")
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main(sys.argv[1] if len(sys.argv) > 1 else None))
    except Exception as e:
        print(f"Sorcery data build failed: {e}", file=sys.stderr)
        sys.exit(1)
