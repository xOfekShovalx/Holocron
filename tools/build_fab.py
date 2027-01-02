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
               image: path under the picture server's media/cards/large/ folder ("MST131.webp"), under
               media/ when it starts with "/", or "@" and a TCGplayer product number for a printing filled from TCGplayer.
               flags also hold t for a card filled from TCGplayer's list (the Cube didn't have it yet).
  prices.json  {"createdAt", "game", "matched", "p": {key: euro}, "u": {key: dollars}}  Cardmarket trend prices per
               printing (finish_prices below; a standard printing that can't be told apart gets the lowest trend among
               Cardmarket's products for that card and pitch, a foil gets none); TCGplayer market prices per printing, Cold
               and Gold Foil included. Left out when Cardmarket can't be matched.
Back faces of double-sided cards are attached to their front printing. Standard library only.
"""
import itertools
import json
import math
import os
import re
import shutil
import statistics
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


# Cardmarket sells every finish of a Flesh and Blood card as a product of its own, with the same name and nothing that says which
# is which (its "foil" price is always empty for this game). What tells them apart is the price: in one set the plain card is the
# cheapest, then Rainbow, Cold and Gold Foil. So a set's products are matched to our printings by price order, but only where
# there are as many of them as we have printings; TCGplayer's dollar prices, which do name the finish, give the order when known.
FOIL_ORDER = {"S": 0, "R": 1, "C": 2, "G": 3}
FAR = 8  # a euro price this many times above or below the same printing's dollar price is taken for a wrong match


def key_parts(key):
    """(set, edition, foil, arts) of a printing key such as "WTR082.AR"."""
    num, _, v = key.partition(".")
    v = v.split("~")[0]
    m = re.match(r"(\d?[A-Z]+)", num)
    return m.group(1) if m else num, v[:1] or "N", v[1:2] or "S", v[2:]


def far_off(eur, usd):
    return bool(usd) and not 1 / FAR <= eur / usd <= FAR


def finish_prices(cards, prods, trend, usd):
    """{printing key: euros}, each product's trend given to the printing it must be."""
    pitches = {}
    for c in cards:
        pitches.setdefault(c[0].lower(), set()).add(c[1])
    sets = {}  # set -> edition -> (name, pitch) -> [printing key]
    for c in cards:
        for r in c[12]:
            st, ed, _, _ = key_parts(r[0])
            sets.setdefault(st, {}).setdefault(ed, {}).setdefault((c[0].lower(), c[1]), []).append(r[0])
    exps = {}  # Cardmarket set -> (name, pitch) -> [trend or None]
    for p in prods:
        base, pitch = cm_base(p.get("name") or "")
        if base not in pitches:
            continue
        if pitch not in pitches[base]:
            if len(pitches[base]) > 1:
                continue
            pitch = next(iter(pitches[base]))  # Cardmarket leaves out the colour when there's only one
        v = (trend.get(p.get("idProduct")) or (None,))[0]
        exps.setdefault(p.get("idExpansion"), {}).setdefault((base, pitch), []).append(v if isinstance(v, (int, float)) and v > 0 else None)
    # which of our sets each Cardmarket set is: the one that shares most of its cards
    likely = {}
    for e, have in exps.items():
        score, st = max((2 * len(have.keys() & (al := set().union(*eds.values()))) / (len(have) + len(al)), st) for st, eds in sets.items())
        if score >= 0.6:
            likely.setdefault(st, []).append((score, e))
    groups = []  # (Cardmarket set, {(name, pitch): [printing key]})
    low = lambda vals: min((v for v in vals if v), default=None)
    for st, found in likely.items():
        eds = sorted(sets[st].values(), key=len, reverse=True)
        found = [e for _, e in sorted(found, key=lambda t: (-t[0], t[1]))][:len(eds)]
        if len(found) < len(eds):  # one Cardmarket set for every edition
            both = {}
            for ed in eds:
                for k, keys in ed.items():
                    both.setdefault(k, []).extend(keys)
            groups.append((found[0], both))
            continue

        def gap(order):  # how far the euro prices are from the dollar prices when the editions are paired up this way
            d = [abs(math.log(a / b)) for e, ed in zip(order, eds) for k, keys in ed.items()
                 if (a := low(exps[e].get(k, []))) and (b := low([usd.get(x) for x in keys]))]
            return sum(d) / len(d) if len(d) >= 10 else None
        orders = [(g, o) for o in itertools.permutations(found) if (g := gap(o)) is not None] if len(eds) <= 3 else []
        if len(eds) == 1:
            groups.append((found[0], eds[0]))
        elif orders:
            groups.extend(zip(min(orders, key=lambda t: t[0])[1], eds))
        else:  # no dollars to go by: the first edition is the dearer one
            mid = lambda e: statistics.median([v for vals in exps[e].values() if (v := low(vals))] or [0])
            order = sorted(sets[st], key="AFUN".index) if all(x in "AFUN" for x in sets[st]) else []
            groups.extend((e, sets[st][ed]) for e, ed in zip(sorted(found, key=mid, reverse=True), order))
    out, left = {}, 0
    for e, mine in groups:
        for k, keys in mine.items():
            vals = exps[e].get(k)
            if not vals:
                continue
            if len(vals) != len(keys) or None in vals:
                left += 1
                plain = [x for x in keys if key_parts(x)[2] == "S"]
                if len(plain) == 1 and low(vals):
                    out[plain[0]] = low(vals)
                continue
            known = all(usd.get(x) for x in keys) and len({usd[x] for x in keys}) == len(keys)
            keys = sorted(keys, key=(lambda x: usd[x]) if known else (lambda x: (FOIL_ORDER.get(key_parts(x)[2], 9), len(key_parts(x)[3]), x)))
            out.update(zip(keys, sorted(vals)))
    wrong = [x for x, v in out.items() if far_off(v, usd.get(x))]
    for x in wrong:
        del out[x]
    print(f"  Cardmarket finishes: {len(groups)} sets matched, {len(out)} printings, {left} cards with another number of products, {len(wrong)} too far from the dollar price")
    return out


def build_prices(cards, usd=None):
    usd = usd or {}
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
    exact = finish_prices(cards, prods, trend, usd)
    out, matched, foils = {}, 0, [0, 0]
    for c in cards:
        name, pitch = c[0].lower(), c[1]
        v = by.get((name, pitch))
        if v is None and len(pitches[name]) == 1:
            v = by.get((name, 0))  # Cardmarket leaves out the colour when there's only one
        if v is None:
            continue
        matched += 1
        # a plain card whose set couldn't be told keeps the card's lowest price in any set; a foil then has none
        for r in c[12]:
            foil = r[0].split(".")[1][1:2] if "." in r[0] else "S"
            e = exact.get(r[0], v[0] if foil == "S" else v[1] if foil == "R" else None)
            if foil != "S":
                foils[0] += 1
                foils[1] += e is not None
            if e is not None:
                out[r[0]] = round(e, 2)
    print(f"  Cardmarket game {g}: prices for {matched} of {len(cards)} cards, {len(out)} printings, {foils[1]} of {foils[0]} foils")
    return {"createdAt": guide.get("createdAt", ""), "game": g, "matched": matched, "p": out}


# TCGplayer price types per printing finish (the card data's foil letter): the first one found wins
TCG_FINISH = {"S": ["normal"], "R": ["rainbow foil", "foil"], "C": ["cold foil"], "G": ["gold cold foil", "gold foil", "cold foil"]}


TCG_EDITION = {"A": "1st edition ", "F": "1st edition ", "U": "unlimited edition "}  # one product holds both editions' prices


def tcg_pick(recs, foil, edition="N"):
    """recs: {subTypeName lowercased: price} for one TCGplayer product; the price for this finish and edition, or None."""
    for start in (TCG_EDITION.get(edition, ""), ""):
        for want in TCG_FINISH.get(foil, []):
            if start + want in recs:
                return recs[start + want]
    return None


TCG_CAT = 62  # TCGplayer's number for Flesh and Blood in December 2026, named "Flesh & Blood TCG"


def tcg_category(cats):
    """TCGplayer's Flesh and Blood category ("&" and "and" both match, in the name or the display name)."""
    norm = lambda s: re.sub(r"\s+", " ", (s or "").lower().replace("&", " and "))
    fab = lambda c: "flesh and blood" in norm(c.get("name")) or "flesh and blood" in norm(c.get("displayName"))
    if any(c.get("categoryId") == TCG_CAT and fab(c) for c in cats):
        return TCG_CAT
    return next((c["categoryId"] for c in cats if fab(c)), None)


def build_tcg_prices(cards, cat=None):
    if cat is None:
        cat = tcg_category(get(f"{TCG}/categories", 5_000_000).get("results") or [])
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
            _, edition, foil, _ = key_parts(r[0])
            v = tcg_pick(recs, foil, edition)
            if v is not None:
                out[r[0]] = round(v, 2)
    print(f"  TCGplayer category {cat}: dollar prices for {len(out)} printings from {len(groups)} sets")
    return out


# ---------------------------------------------------------------- filling gaps from TCGplayer
# The FaB Cube's data can trail a new release by weeks. Until it catches up, a recent TCGplayer set that the
# Cube lacks or barely covers is filled from TCGplayer's own card list. Each filled printing uses the card
# number TCGplayer gives it, so the Cube's printing replaces it by itself once it arrives.
TCG_RARITY = {"common": "C", "rare": "R", "super rare": "S", "majestic": "M", "legendary": "L", "fabled": "F",
              "token": "T", "basic": "B", "promo": "P", "marvel": "V"}
FILL_DAYS = 400  # only sets TCGplayer lists as released within this many days
SYM = [(r"\[\s*1\s*-\s*Resource\s*\]", "{r}"), (r"POWER", "{p}"), (r"DEFENSE", "{d}"), (r"LIFE", "{h}"), (r"\{g\}", "{h}")]


def tcg_text(html):
    """TCGplayer's card text (simple HTML, words for symbols) as plain text with the Cube's symbol codes."""
    t = re.sub(r"<br\s*/?>", "\n", html or "", flags=re.I)
    t = re.sub(r"<[^>]+>", "", t).replace("&nbsp;", " ").replace("&amp;", "&").replace("&lt;", "<").replace("&gt;", ">")
    for a, b in SYM:
        t = re.sub(a, b, t)
    t = re.sub(r"[ \t]*\r?\n[ \t]*", "\n", t)
    return re.sub(r"[ \t]{2,}", " ", t).strip()


def tcg_name(name):
    """TCGplayer product name -> (card name, pitch): "Dig for Souls (Red)" -> ("Dig for Souls", 1)."""
    m = re.search(r"\((Red|Yellow|Blue)\)", name or "")
    return re.sub(r"\s*\([^)]*\)", "", name or "").strip(), PITCH[m.group(1)] if m else 0


def tcg_card(prod, ext, set_name):
    """A new card row, in the same shape as build_cards' rows, from one TCGplayer product."""
    name, pitch = tcg_name(prod.get("name"))
    if not pitch and str(ext.get("Pitch Value") or "") in ("1", "2", "3"):
        pitch = int(ext["Pitch Value"])
    ctype = ext.get("CardType") or ""
    sub = (ext.get("CardSubType") or "").replace(";", " ")
    cls = [c for c in CLASSES if c in re.split(r"[ ,/;]+", ext.get("Class") or "")] or ["Generic"]
    tal = [t for t in TALENTS if t in re.split(r"[ ,/;]+", ext.get("Talent") or "")]
    type_text = " ".join(tal + [c for c in cls if c != "Generic"] + [ctype]) + (f" - {sub}" if sub else "")
    rarity = TCG_RARITY.get((ext.get("Rarity") or "").lower(), "")
    life = ext.get("Life") or ""
    hero = ctype == "Hero"
    young = hero and life.isdigit() and int(life) < 30
    # legality: what the Cube gives cards like these in the latest sets (commons and rares are Silver Age legal,
    # higher rarities not; adult heroes are Classic Constructed heroes, young ones Blitz and Silver Age)
    legal = ("nlln" if young else "lnnl") if hero else "llll" if rarity in ("C", "R", "B", "T") else "llnl"
    return [name, pitch, ext.get("Cost") or "", "" if hero else ext.get("Power") or "", ext.get("Defense Value") or "",
            life, ext.get("Intellect") or "", type_text.strip(), tcg_text(ext.get("Description")), "/".join(cls), "/".join(tal),
            0, [], legal, ("y" if young else "") + "t"]


def fill_from_tcgplayer(cards, sets, cat, today=None):
    """Adds printings of recent TCGplayer sets that the Cube's data lacks. Returns the number added."""
    today = today or time.strftime("%Y-%m-%d")
    have = {r[0].split(".")[0].split("~")[0] for c in cards for r in c[12]}
    by_name = {}
    for i, c in enumerate(cards):
        by_name.setdefault((c[0].lower(), c[1]), i)
    set_ix = {s[0]: s for s in sets}
    added = 0
    groups = get(f"{TCG}/{cat}/groups", 5_000_000).get("results") or []
    cutoff = time.strftime("%Y-%m-%d", time.gmtime(time.mktime(time.strptime(today, "%Y-%m-%d")) - FILL_DAYS * 86400))
    for g in groups:
        pub = (g.get("publishedOn") or "")[:10]
        if not pub or pub > today or pub < cutoff:
            continue
        time.sleep(0.1)
        try:
            prods = get(f"{TCG}/{cat}/{g['groupId']}/products", 20_000_000).get("results") or []
        except Exception as e:
            print(f"  TCGplayer group {g.get('groupId')} not read: {e}")
            continue
        cardsin = []
        for p in prods:
            ext = {e.get("name"): e.get("value") for e in p.get("extendedData") or []}
            num = (ext.get("Number") or "").strip().upper()
            if re.fullmatch(r"[A-Z0-9]{2,4}\d{3}", num) and ext.get("CardType"):
                cardsin.append((p, ext, num))
        if not cardsin:
            continue
        missing = [x for x in cardsin if x[2] not in have]
        if len(missing) * 2 < len(cardsin):
            continue  # the Cube covers this set: leave it alone
        for p, ext, num in missing:
            code = re.match(r"[A-Z0-9]*?(?=\d{3}$)", num).group(0)
            if code not in set_ix:
                set_ix[code] = [code, g.get("name") or code, pub]
                sets.append(set_ix[code])
            elif set_ix[code][1].startswith("???"):
                set_ix[code][1] = g.get("name") or set_ix[code][1]
            if not set_ix[code][2]:
                set_ix[code][2] = pub
            name, pitch = tcg_name(p.get("name"))
            ix = by_name.get((name.lower(), pitch))
            if ix is None and not pitch:
                ix = next((i for (n, _), i in by_name.items() if n == name.lower()), None)
            if ix is None:
                cards.append(tcg_card(p, ext, g.get("name")))
                ix = by_name[(name.lower(), pitch)] = len(cards) - 1
            rarity = TCG_RARITY.get((ext.get("Rarity") or "").lower(), "")
            cards[ix][12].append([f"{num}.NS", rarity, f"@{int(p['productId'])}", None, "", int(p["productId"])])
            have.add(num)
            added += 1
        print(f"  TCGplayer filled {len(missing)} of {len(cardsin)} cards in {g.get('name')}")
    sets.sort(key=lambda s: s[2], reverse=True)
    return added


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
    prices, cat = None, None
    if not src:
        try:
            cat = tcg_category(get(f"{TCG}/categories", 5_000_000).get("results") or [])
            if cat:
                n = fill_from_tcgplayer(cards, sets, cat)
                nprint += n
        except Exception as e:
            print(f"  TCGplayer fill skipped: {e}")
        usd = None
        try:
            usd = build_tcg_prices(cards, cat)
        except Exception as e:
            print(f"  TCGplayer prices skipped: {e}")
        try:
            prices = build_prices(cards, usd)  # the dollar prices help tell Cardmarket's foils apart
        except Exception as e:
            print(f"  Cardmarket prices skipped: {e}")
        if usd:
            prices = prices or {"createdAt": "", "game": None, "matched": 0, "p": {}}
            prices["u"] = usd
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
