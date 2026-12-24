#!/usr/bin/env python3
"""Refreshes Holocron's data files: cards from SWU-DB, products and prices from Cardmarket.

Run by the daily GitHub Action (or by hand). Writes compact files into data/:
  cards.json        {"sets":[{id,name}], "cards":[{s,n,nm,sub,t,a,c,p,h,ar,tr,kw,tx,r,v,u,ds,usd,usdF}]}
  cm_products.json  {"createdAt", "products":[[idProduct, name, idExpansion, dateAdded]]}
  cm_prices.json    {"createdAt", "p":[[idProduct, trend, low, trendFoil, lowFoil]]}
Same formats as the Android app's bundled data. Nothing is written unless every download looks
complete, so a bad day upstream keeps yesterday's data.
Standard library only.
"""
import concurrent.futures
import html
import json
import re
import urllib.parse
import os
import sys
import time
import urllib.request

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "data")
ALLOWED = {"back.starwarsunlimited.com", "api.swu-db.com", "downloads.s3.cardmarket.com"}
MAX_BYTES = 30_000_000
CM = "https://downloads.s3.cardmarket.com/productCatalog"


def get(url: str, limit: int | None = None) -> bytes:
    host = url.split("/")[2]
    if not url.startswith("https://") or host not in ALLOWED:
        raise ValueError(f"blocked host: {host}")
    last = None
    for attempt in range(3):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "Holocron-web-data/1.0 (github.com/xOfekShovalx/holocron)"})
            with urllib.request.urlopen(req, timeout=90) as r:
                if r.status != 200:
                    raise IOError(f"HTTP {r.status} for {url}")
                cap = limit or MAX_BYTES
                data = r.read(cap + 1)
                if len(data) > cap:
                    raise IOError(f"response too large: {url}")
                return data
        except Exception as e:  # retry transient errors
            last = e
            time.sleep(5 * (attempt + 1))
    raise IOError(f"failed: {url}: {last}")


def num(v):
    try:
        f = float(v)
        return f if f > 0 else None
    except (TypeError, ValueError):
        return None


def intval(v):
    try:
        return int(v)
    except (TypeError, ValueError):
        return None


FOIL_ONLY_SETS = {"G25", "G26"}  # Gift Boxes: foil-only promos


def compact_card(c: dict) -> dict:
    out = {"s": c["Set"], "n": c["Number"], "nm": c["Name"]}
    if c.get("Subtitle"):
        out["sub"] = c["Subtitle"]
    out["t"] = c.get("Type") or "Unit"
    out["a"] = c.get("Aspects") or []
    for k, src in (("c", "Cost"), ("p", "Power"), ("h", "HP")):
        v = intval(c.get(src))
        if v is not None:
            out[k] = v
    out["ar"] = c.get("Arenas") or []
    out["tr"] = c.get("Traits") or []
    if c.get("Keywords"):
        out["kw"] = c["Keywords"]
    if c.get("FrontText"):
        out["tx"] = c["FrontText"]
    out["r"] = c.get("Rarity") or ""
    out["v"] = c.get("VariantType") or "Normal"
    if out["s"] in FOIL_ONLY_SETS and "Foil" not in out["v"]:
        out["v"] += " Foil"  # these promos only exist as foils; SWU-DB doesn't say so
    if c.get("Unique"):
        out["u"] = True
    if c.get("DoubleSided"):
        out["ds"] = True
        if c.get("BackText"):
            out["btx"] = c["BackText"]  # rules text of the other side (a leader's deployed unit side)
    for k, src in (("usd", "MarketPrice"), ("usdF", "FoilPrice")):
        v = num(c.get(src))
        if v is not None:
            out[k] = v
    return out


def write_atomic(name: str, obj) -> None:
    path = os.path.join(ROOT, name)
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False, separators=(",", ":"))
    os.replace(tmp, path)


def all_sets(known: list) -> list:
    """Every set SWU-DB lists: main sets by release date, then promo and event sets. Falls back to the
    previous list if the set list can't be read, so a bad answer never drops sets."""
    try:
        listed = json.loads(get("https://api.swu-db.com/sets?format=json"))
        if not isinstance(listed, list) or len(listed) < len(known) // 2:
            raise IOError("set list looks incomplete")
    except Exception as e:  # noqa: BLE001 - keep the last good list
        print(f"set list unavailable ({e}); using the previous one", file=sys.stderr)
        return known
    def date(s):
        m, d, y = (s.get("releaseDate") or "12/31/99").split("/")
        return f"{int(y):02d}{int(m):02d}{int(d):02d}"
    main = sorted((s for s in listed if s.get("isBaseSet")), key=date)
    promo = sorted((s for s in listed if not s.get("isBaseSet")), key=lambda s: s["setId"])
    out = [{"id": s["setId"], "name": s.get("fullName") or s["setId"]} for s in main]
    out += [{"id": s["setId"], "name": s.get("fullName") or s["setId"], "promo": True} for s in promo]
    for s in known:  # a set SWU-DB stops listing stays, so owned cards keep their data
        if s["id"] not in {x["id"] for x in out}:
            out.append(s)
    return out


OFFICIAL = "https://back.starwarsunlimited.com/api/card-database/cards"
SET_ALIASES = {"SORWP": "SOROP", "SHDWP": "SHDOP", "TWIWP": "TWIOP", "JTLWP": "JTLOP", "LOFWP": "LOFOP", "SECWP": "SECOP",
               "LAWWP": "LAWP", "ASHWP": "ASHOP", "HMWWP": "HMWP"}  # official code -> SWU-DB code
IMG_HOST = "https://cdn.svc.asmodee.net/"


def official_printings() -> list:
    """Every printing in the official card database (starwarsunlimited.com): page 1 tells how many pages each
    group (leaders, bases, others) has; the rest are fetched 6 at a time."""
    def fetch(page: int) -> dict:
        q = urllib.parse.urlencode({"locale": "en", "page": page, "limit": 100, "sort": "-set._order", "filters[printingType]": "all"})
        return json.loads(get(f"{OFFICIAL}?{q}", limit=150_000_000))  # each printing carries a lot of detail
    first = fetch(1)
    pages = max((first.get(k) or {}).get("totalPages") or 1 for k in ("leaders", "bases", "other"))
    if pages > 400:
        raise IOError(f"unexpected page count {pages}")
    bodies = [first]
    with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:
        bodies += list(pool.map(fetch, range(2, pages + 1)))
    docs = [d for b in bodies for k in ("leaders", "bases", "other") for d in ((b.get(k) or {}).get("docs") or [])]
    print(f"official card database: {pages} pages read", flush=True)
    return docs


def strip_html(h: str) -> str:
    h = re.sub(r"<br\s*/?>|</p>\s*<p[^>]*>", "\n", h or "")
    return html.unescape(re.sub(r"<[^>]+>", "", h)).strip()


def official_card(d: dict, width: int) -> dict | None:
    """One official printing in the app's format, or None when it lacks what the app needs."""
    c, s = d.get("card") or {}, d.get("set") or {}
    code, number = s.get("code"), d.get("cardNumber")
    if not code or number is None or not c.get("title"):
        return None
    names = lambda key: [x.get("name") for x in (c.get(key) or []) if x.get("name")]
    out = {"s": code, "n": str(number).zfill(width), "nm": c["title"]}
    if c.get("subtitle"):
        out["sub"] = c["subtitle"]
    out["t"] = (names("types") or ["Unit"])[0]
    out["a"] = names("aspects")
    for k in ("cost", "power", "hp"):
        if isinstance(c.get(k), int):
            out[{"cost": "c", "power": "p", "hp": "h"}[k]] = c[k]
    out["ar"], out["tr"] = names("arenas"), [t.upper() for t in names("traits")]
    if names("keywords"):
        out["kw"] = names("keywords")
    if strip_html(c.get("abilityText_html")):
        out["tx"] = strip_html(c["abilityText_html"])
    out["r"] = (d.get("rarity") or {}).get("name") or ""
    v = (d.get("variantType") or {}).get("name") or "Normal"
    v = "Normal" if v == "Standard" else v
    if code in FOIL_ONLY_SETS and "Foil" not in v:
        v += " Foil"
    out["v"] = v  # the official "hasFoil" means a foil exists, not that this printing is one
    if c.get("unique"):
        out["u"] = True
    url = ((d.get("cardImage") or {}).get("url") or "").replace(" ", "%20")
    if url.startswith(IMG_HOST):
        out["img"] = url
    return out


def add_official(cards: list, sets: list, previous: list) -> int:
    """Adds printings that only the official database has (newer promos and gift boxes). SWU-DB stays the base:
    a printing counts as present when the same card has the same number and finish anywhere."""
    try:
        docs = official_printings()
    except Exception as e:  # noqa: BLE001 - the official site is a bonus source
        # keep yesterday's official-only printings, so they don't vanish when the site is down
        have = {(c["s"], c["n"]) for c in cards}
        kept = [c for c in previous if c.get("img") and (c["s"], c["n"]) not in have]
        cards += kept
        print(f"official card database unavailable ({e}); kept {len(kept)} printings from the last update", file=sys.stderr, flush=True)
        return len(kept)
    n_int = lambda n: int(m.group()) if (m := re.match(r"\d+", str(n))) else str(n)
    # the official database calls the OP promo sets "Weekly Play" with other codes
    alias = lambda code: SET_ALIASES.get(code, code)
    same_slot = {(c["s"], n_int(c["n"])) for c in cards}
    by_name = {}
    for c in cards:
        by_name.setdefault(c["nm"].lower(), []).append(c)
    def present(o):
        if (alias(o["s"]), n_int(o["n"])) in same_slot:
            return True  # same set and number: the same printing, even if the name is spelled differently
        for c in by_name.get(o["nm"].lower(), []):
            if n_int(c["n"]) == n_int(o["n"]) and (not o.get("sub") or not c.get("sub") or c["sub"].lower() == o["sub"].lower()):
                return True  # same card and number in another set (prerelease and judge promos are filed differently)
        return False
    width = {}
    for c in cards:
        bare = c["n"].rstrip("F")
        width[c["s"]] = max(width.get(c["s"], 0), len(bare) if bare.isdigit() else 0)
    known = {s["id"] for s in sets}
    added = 0
    for d in docs:
        code = (d.get("set") or {}).get("code")
        if code in SET_ALIASES and SET_ALIASES[code] in known:
            continue  # SWU-DB has this set under its own code
        o = official_card(d, width.get(code, 0))
        if not o or present(o):
            continue
        same_slot.add((o["s"], n_int(o["n"])))
        cards.append(o)
        added += 1
        if code not in known:
            sets.append({"id": code, "name": (d.get("set") or {}).get("name") or code, "promo": True})
            known.add(code)
    print(f"official card database: {len(docs)} printings, {added} added")
    return added


def previous_products() -> list | None:
    try:
        with open(os.path.join(ROOT, "cm_products.json"), encoding="utf-8") as f:
            return json.load(f)["products"]
    except (OSError, ValueError, KeyError):
        return None


def main() -> int:
    with open(os.path.join(ROOT, "cards.json"), encoding="utf-8") as f:
        known = json.load(f)["sets"]
    sets = all_sets(known)

    cards, kept = [], []
    for s in sets:
        body = json.loads(get(f"https://api.swu-db.com/cards/{s['id']}?format=json"))
        rows = body.get("data", body) if isinstance(body, dict) else body
        if len(rows) < 1:
            if not s.get("promo"):
                raise IOError(f"set {s['id']} came back empty")
            print(f"skipping empty promo set {s['id']}", file=sys.stderr)
            continue
        kept.append(s)
        cards += [compact_card(c) for c in rows]
        print(f"{s['id']}: {len(rows)} cards", flush=True)
    sets = kept
    with open(os.path.join(ROOT, "cards.json"), encoding="utf-8") as f:
        previous = json.load(f)["cards"]
    add_official(cards, sets, previous)
    seen, unique = set(), []
    for c in cards:  # never two printings with the same set and number: the first (SWU-DB) one stays
        if (c["s"], c["n"]) not in seen:
            seen.add((c["s"], c["n"]))
            unique.append(c)
    if len(unique) < len(cards):
        print(f"dropped {len(cards) - len(unique)} duplicate set/number entries", file=sys.stderr, flush=True)
    cards = unique
    if len(cards) < 5000:
        raise IOError(f"card data looks incomplete ({len(cards)} cards)")

    products = json.loads(get(f"{CM}/productList/products_singles_21.json"))
    prices = json.loads(get(f"{CM}/priceGuide/price_guide_21.json"))
    plist = [[p["idProduct"], p["name"], p["idExpansion"], p.get("dateAdded", "")] for p in products["products"]]
    glist = [[g["idProduct"], num(g.get("trend")), num(g.get("low")), num(g.get("trend-foil")), num(g.get("low-foil"))]
             for g in prices["priceGuides"]]
    if len(plist) < 1000 or len(glist) < 1000:
        raise IOError("Cardmarket data looks incomplete")
    print(f"Cardmarket: {len(plist)} products, {len(glist)} prices")

    write_atomic("cards.json", {"sets": sets, "cards": cards})
    # Cardmarket stamps a new time on its product list every day; the same list keeps its file, so phones don't download it again
    if plist != previous_products():
        write_atomic("cm_products.json", {"createdAt": products.get("createdAt", ""), "products": plist})
    write_atomic("cm_prices.json", {"createdAt": prices.get("createdAt", ""), "p": glist})
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Exception as e:
        print(f"update failed, keeping the current data: {e}", file=sys.stderr)
        sys.exit(1)
