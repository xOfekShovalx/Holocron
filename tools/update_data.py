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
import json
import os
import sys
import time
import urllib.request

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "data")
ALLOWED = {"api.swu-db.com", "downloads.s3.cardmarket.com"}
MAX_BYTES = 30_000_000
CM = "https://downloads.s3.cardmarket.com/productCatalog"


def get(url: str) -> bytes:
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
                data = r.read(MAX_BYTES + 1)
                if len(data) > MAX_BYTES:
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


FOIL_ONLY_SETS = {"G25"}  # Gift Box 2025: foil-only promos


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
        print(f"{s['id']}: {len(rows)} cards")
    sets = kept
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
    write_atomic("cm_products.json", {"createdAt": products.get("createdAt", ""), "products": plist})
    write_atomic("cm_prices.json", {"createdAt": prices.get("createdAt", ""), "p": glist})
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Exception as e:
        print(f"update failed, keeping the current data: {e}", file=sys.stderr)
        sys.exit(1)
