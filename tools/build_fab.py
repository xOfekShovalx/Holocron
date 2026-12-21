#!/usr/bin/env python3
"""Builds The Collector's Flesh and Blood data from The FaB Cube's open card data
(github.com/the-fab-cube/flesh-and-blood-cards, English JSON).

Run during each site deploy (the output is not committed). Writes into fab/:
  cards.json   {"sets": [[code, name, date]] newest first,
                "cards": [[name, pitch, cost, power, defense, health, intellect, type_text, text, classes, talents,
                           sideways, [[key, rarity, image, back_image, artist, tcgplayer_id], ...], legal, flags]]}
               legal: Classic Constructed, Blitz, Silver Age, Living Legend; l legal, b banned, x living legend, r restricted, n not legal.
               flags: y young hero, h hybrid card (either class set can be used).
               pitch: 1 red, 2 yellow, 3 blue, 0 none. classes and talents: "/"-joined.
               key: printing id + edition + foiling + art variations, e.g. "MST131.NS", "MST095.NCFA".
               image: path under the picture server's media/cards/large/ folder ("MST131.webp"), or under
               media/ when it starts with "/".
  prices.json  {"createdAt", "game", "matched", "p": {key: euro}, "u": {key: dollars}}  Cardmarket trend prices, by card
               and pitch; TCGplayer market prices per printing, Cold and Gold Foil included
               (the lowest trend among Cardmarket's products for that card): normal for standard printings,
               foil for rainbow foils. Cold and gold foils get none. Left out when Cardmarket can't be matched.
Back faces of double-sided cards are attached to their front printing. Standard library only.
"""
import json
import os
import re
import shutil
import sys
import time
import urllib.parse
import urllib.request

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "fab")
SRC = "https://raw.githubusercontent.com/the-fab-cube/flesh-and-blood-cards/develop/json/english/"
CM = "https://downloads.s3.cardmarket.com/productCatalog"
ALLOWED = {"raw.githubusercontent.com", "downloads.s3.cardmarket.com", "tcgcsv.com"}
TCG = "https://tcgcsv.com/tcgplayer"  # TCGplayer prices, mirrored once a day (tcgcsv.com/docs: own User-Agent, 100 ms between requests)
UA = {"User-Agent": "TheCollector/1.0 (github.com/xOfekShovalx/Holocron)", "Accept": "application/json"}
PIC = "https://legendstory-production-s3-public.s3.amazonaws.com/media/"
CLASSES = ["Adjudicator", "Assassin", "Bard", "Brute", "Guardian", "Illusionist", "Mechanologist", "Merchant", "Necromancer",
           "Ninja", "Pirate", "Ranger", "Runeblade", "Shapeshifter", "Thief", "Warrior", "Wizard"]
TALENTS = ["Chaos", "Draconic", "Earth", "Elemental", "Ice", "Light", "Lightning", "Mystic", "Revered", "Reviled", "Royal", "Shadow"]
PITCH = {"Red": 1, "Yellow": 2, "Blue": 3}
# Cardmarket's game number for Flesh and Blood is found by matching names (the big Magic, Yu-Gi-Oh!, Pokémon
# and Star Wars catalogues are skipped)
CM_GAMES = [16] + [g for g in range(2, 31) if g not in (3, 6, 16, 21)]  # 16 matched in December 2026


def get(url, limit=200_000_000):
    if urllib.parse.urlparse(url).hostname not in ALLOWED:
        raise ValueError(f"not an allowed host: {url}")
    req = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(req, timeout=120) as r:
        data = r.read(limit + 1)
    if len(data) > limit:
        raise IOError(f"{url} is larger than expected")
    return json.loads(data)


def image_path(u):
    if not u or not u.startswith(PIC):
        return None  # other picture servers aren't allowed by the site's content security policy
    p = u[len(PIC):]
    return p[len("cards/large/"):] if p.startswith("cards/large/") else "/" + p


def printing_key(p):
    return f"{p['id']}.{p.get('edition') or 'N'}{p.get('foiling') or 'S'}{''.join(p.get('art_variations') or [])}"


def legal(c):
    """One letter per format (Classic Constructed, Blitz, Silver Age, Living Legend): l legal, b banned,
    x living legend, r restricted (1 copy), n not legal."""
    out = ""
    for f, ll in (("cc", "cc_living_legend"), ("blitz", "blitz_living_legend"), ("silver_age", None)):
        out += "b" if c.get(f + "_banned") else "x" if ll and c.get(ll) else "l" if c.get(f + "_legal") else "n"
    out += "b" if c.get("ll_banned") else "r" if c.get("ll_restricted") else "l" if c.get("ll_legal") else "n"
    return out


def build_cards(cards_json, sets_json):
    sets = []
    for s in sets_json:
        dates = [(pr.get("initial_release_date") or "")[:10] for pr in s.get("printings") or []]
        sets.append([s["id"], s["name"], min([d for d in dates if d] or [""])])
    sets.sort(key=lambda s: s[2], reverse=True)

    cards, owner = [], {}  # printing key -> (card index, row index)
    backs = []
    for c in cards_json:
        rows = []
        for p in c.get("printings") or []:
            img = image_path(p.get("image_url"))
            key = printing_key(p)
            if img and re.search(r"_BACK\.", img):
                backs.append((key, img))
                continue
            rows.append([key, p.get("rarity") or "", img, None, ", ".join(p.get("artists") or []), p.get("tcgplayer_product_id") or ""])
        if not rows:
            continue  # only ever printed on the back of another card
        types = c.get("types") or []
        cls = [t for t in CLASSES if t in types] or ["Generic"]
        tal = [t for t in TALENTS if t in types]
        idx = len(cards)
        cards.append([
            c["name"], PITCH.get(c.get("color") or "", 0), c.get("cost") or "", c.get("power") or "", c.get("defense") or "",
            c.get("health") or "", c.get("intelligence") or "", c.get("type_text") or "", c.get("functional_text_plain") or "",
            "/".join(cls), "/".join(tal), 1 if c.get("played_horizontally") else 0, rows, legal(c),
            ("y" if "Young" in types else "") + ("h" if " / " in (c.get("type_text") or "").split(" - ")[0] else ""),
        ])
        for j, r in enumerate(rows):
            if r[0] in owner:  # the same key twice: keep both, the second with a number
                n = 2
                while f"{r[0]}~{n}" in owner:
                    n += 1
                r[0] = f"{r[0]}~{n}"
            owner[r[0]] = (idx, j)
    for key, img in backs:
        if key in owner:
            i, j = owner[key]
            cards[i][12][j][3] = img
    return sets, cards


def cm_base(name):
    """Cardmarket name -> (plain name, pitch or 0)."""
    pitch = 0
    m = re.search(r"\((Red|Yellow|Blue)\)", name)
    if m:
        pitch = PITCH[m.group(1)]
    base = re.sub(r"\s*\([^)]*\)", "", name).strip().lower()
    return base, pitch


def build_prices(cards):
    names = {c[0].lower() for c in cards}
    best = None
    for g in CM_GAMES:
        try:
            prods = get(f"{CM}/productList/products_singles_{g}.json", 60_000_000).get("products") or []
        except Exception:
            continue
        if len(prods) < 1000:
            continue
        hit = sum(1 for p in prods if cm_base(p.get("name") or "")[0] in names) / len(prods)
        print(f"  Cardmarket game {g}: {len(prods)} products, {hit:.0%} match Flesh and Blood names")
        if hit > 0.6 and (best is None or hit > best[1]):
            best = (g, hit, prods)
            if hit > 0.85:
                break
    if not best:
        print("  Cardmarket: no product list matches Flesh and Blood; no prices this time")
        return None
    g, hit, prods = best
    guide = get(f"{CM}/priceGuide/price_guide_{g}.json", 60_000_000)
    trend = {}
    for q in guide.get("priceGuides") or []:
        trend[q.get("idProduct")] = (q.get("trend"), q.get("trend-foil"))
    by = {}  # (name, pitch) -> [min normal, min foil]
    for p in prods:
        base, pitch = cm_base(p.get("name") or "")
        t = trend.get(p.get("idProduct"))
        if not t:
            continue
        cur = by.setdefault((base, pitch), [None, None])
        for i in (0, 1):
            v = t[i]
            if isinstance(v, (int, float)) and v > 0 and (cur[i] is None or v < cur[i]):
                cur[i] = v
    pitches = {}
    for c in cards:
        pitches.setdefault(c[0].lower(), set()).add(c[1])
    out, matched = {}, 0
    for c in cards:
        name, pitch = c[0].lower(), c[1]
        v = by.get((name, pitch))
        if v is None and len(pitches[name]) == 1:
            v = by.get((name, 0))  # Cardmarket leaves out the colour when there's only one
        if v is None:
            continue
        matched += 1
        for r in c[12]:
            foil = r[0].split(".")[1][1:2] if "." in r[0] else "S"
            e = v[0] if foil == "S" else v[1] if foil == "R" else None
            if e is not None:
                out[r[0]] = round(e, 2)
    print(f"  Cardmarket game {g}: prices for {matched} of {len(cards)} cards, {len(out)} printings")
    return {"createdAt": guide.get("createdAt", ""), "game": g, "matched": matched, "p": out}


# TCGplayer price types per printing finish (the card data's foil letter): the first one found wins
TCG_FINISH = {"S": ["normal"], "R": ["rainbow foil", "foil"], "C": ["cold foil"], "G": ["gold cold foil", "gold foil", "cold foil"]}


def tcg_pick(recs, foil):
    """recs: {subTypeName lowercased: price} for one TCGplayer product; the price for this finish, or None."""
    for want in TCG_FINISH.get(foil, []):
        if want in recs:
            return recs[want]
    return None


def build_tcg_prices(cards):
    cats = get(f"{TCG}/categories", 5_000_000).get("results") or []
    cat = next((c["categoryId"] for c in cats if "flesh and blood" in (c.get("name") or "").lower()), None)
    if not cat:
        print("  TCGplayer: no Flesh and Blood category; no dollar prices this time")
        return None
    want = {str(r[5]) for c in cards for r in c[12] if r[5]}
    by = {}  # productId -> {subtype: price}
    groups = get(f"{TCG}/{cat}/groups", 5_000_000).get("results") or []
    for g in groups[:400]:
        time.sleep(0.1)
        try:
            recs = get(f"{TCG}/{cat}/{g['groupId']}/prices", 20_000_000).get("results") or []
        except Exception as e:
            print(f"  TCGplayer group {g.get('groupId')} skipped: {e}")
            continue
        for q in recs:
            pid = str(q.get("productId"))
            if pid not in want:
                continue
            v = next((q.get(f) for f in ("marketPrice", "midPrice", "lowPrice") if isinstance(q.get(f), (int, float)) and q.get(f) > 0), None)
            if v is not None:
                by.setdefault(pid, {})[(q.get("subTypeName") or "").lower()] = v
    out = {}
    for c in cards:
        for r in c[12]:
            recs = by.get(str(r[5])) if r[5] else None
            if not recs:
                continue
            foil = r[0].split(".")[1][1:2] if "." in r[0] else "S"
            v = tcg_pick(recs, foil)
            if v is not None:
                out[r[0]] = round(v, 2)
    print(f"  TCGplayer category {cat}: dollar prices for {len(out)} printings from {len(groups)} sets")
    return out


def main(src=None):
    if src:
        cards_json = json.load(open(os.path.join(src, "card.json"), encoding="utf-8"))
        sets_json = json.load(open(os.path.join(src, "set.json"), encoding="utf-8"))
    else:
        cards_json, sets_json = get(SRC + "card.json"), get(SRC + "set.json", 10_000_000)
    sets, cards = build_cards(cards_json, sets_json)
    nprint = sum(len(c[12]) for c in cards)
    if len(cards) < 4000 or nprint < 12000:
        raise IOError(f"Flesh and Blood data looks incomplete ({len(cards)} cards, {nprint} printings)")
    prices = None
    if not src:
        try:
            prices = build_prices(cards)
        except Exception as e:
            print(f"  Cardmarket prices skipped: {e}")
        try:
            usd = build_tcg_prices(cards)
            if usd:
                prices = prices or {"createdAt": "", "game": None, "matched": 0, "p": {}}
                prices["u"] = usd
        except Exception as e:
            print(f"  TCGplayer prices skipped: {e}")
    tmp = OUT + ".tmp"
    shutil.rmtree(tmp, ignore_errors=True)
    os.makedirs(tmp)
    dump = lambda name, obj: json.dump(obj, open(os.path.join(tmp, name), "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    cards.sort(key=lambda c: (re.sub(r"^[^A-Za-z0-9]+", "", c[0]).lower(), c[1]))
    dump("cards.json", {"sets": sets, "cards": cards})
    if prices:
        dump("prices.json", prices)
    shutil.rmtree(OUT, ignore_errors=True)
    os.replace(tmp, OUT)
    print(f"Flesh and Blood: {len(cards)} cards, {nprint} printings, {len(sets)} sets")
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main(sys.argv[1] if len(sys.argv) > 1 else None))
    except Exception as e:
        print(f"Flesh and Blood data build failed: {e}", file=sys.stderr)
        sys.exit(1)
