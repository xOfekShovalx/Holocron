#!/usr/bin/env python3
"""Builds The Collector's Sorcery: Contested Realm data from the official public API (api.sorcerytcg.com/api/cards).

Run during each site deploy (the output is not committed). Writes into sorcery/:
  cards.json   {"sets": [[code, name, date]] newest first, "img": picture base address,
                "cards": [[name, type, rarity, cost, attack, defense, life, [air, earth, fire, water], elements, subtypes,
                           rules, keywords, [[key, finish, product, artist, picture], ...]]]}
               elements: letters A E F W (empty for none). key: the printing's slug, e.g. "006-apply_alkahest-b-f".
               picture: the picture's slug in the picture repository (a foil may share the standard picture), or "".
  prices.json  {"createdAt", "game", "matched", "p": {key: euro}}  Cardmarket trend prices by card name (the lowest
               trend among Cardmarket's products of that name): normal for standard printings, foil for foils.
               Left out when Cardmarket can't be matched.
The API asks to be polled now and then and its data hosted by the app; pictures aren't part of it and come from the
separate picture repository (xOfekShovalx/collector-sorcery-images), whose manifest lists the pictures it holds.
Sorcery: Contested Realm is © Erik's Curiosa Limited; fan use under its community-use terms. Standard library only.
"""
import json
import os
import re
import shutil
import sys
import urllib.parse
import urllib.request

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "sorcery")
API = "https://api.sorcerytcg.com/api/cards"
PICS = "https://xofekshovalx.github.io/collector-sorcery-images/"
CM = "https://downloads.s3.cardmarket.com/productCatalog"
ALLOWED = {"api.sorcerytcg.com", "xofekshovalx.github.io", "downloads.s3.cardmarket.com"}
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
