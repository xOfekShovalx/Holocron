#!/usr/bin/env python3
"""Builds The Collector's Cyberpunk TCG data from TCGplayer's daily data, as tcgcsv.com mirrors it.

Run during each site deploy (the output is not committed). Writes into cyberpunk/:
  cards.json   {"sets": [[code, name, date]] newest first, "img": picture base address, "foil": [keys of foil printings],
                "cards": [[name, type, colour, cost, power, ram, sell, tags, text, rarity,
                           [[key, set code, version, rarity, picture, number, TCGplayer name?], ...]]]}
               name: the full name with its subtitle, "Adam Smasher - Ender of Legends" (deck rules count copies by it;
               card numbers start again in every set, so they can't name a card). colour: R Y G B. cost, power: a number,
               text such as "4+" or "+2", or null. sell: 1 when the card has the sell tag. tags: "Arasaka/Merc".
               key: TCGplayer's product number as text. version: "" for the regular printing, else e.g. "Iconic",
               "Brawl Champ". picture: 1 when TCGplayer has a picture of the printing. number: as printed in that set.
  prices.json  {"createdAt", "game", "matched", "p": {key: euro}, "u": {key: dollars}}
               "u": TCGplayer market price per printing. "p": Cardmarket trend, for sets that could be matched for sure.
The pictures stay on TCGplayer's picture server; nothing of them is copied here. tcgcsv.com asks for its own
User-Agent, about 100 ms between requests, one sync a day and no calls from the browser (tcgcsv.com/docs).
The publisher's own card database is not used: cyberpunktcg.com's terms don't allow tools to read it.
Cyberpunk is (c) CD PROJEKT RED; the card game is by WeirdCo. Standard library only.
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

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "cyberpunk")
TCG = "https://tcgcsv.com/tcgplayer"
CAT = 92  # "Cyberpunk TCG" in TCGplayer's catalogue (checked December 2026); found again by name if it moves
IMG = "https://tcgplayer-cdn.tcgplayer.com/product/"
CM = "https://downloads.s3.cardmarket.com/productCatalog"
ALLOWED = {"tcgcsv.com", "downloads.s3.cardmarket.com"}
UA = {"User-Agent": "TheCollector/1.0 (github.com/xOfekShovalx/Holocron)", "Accept": "application/json"}
COLOURS = {"Red": "R", "Yellow": "Y", "Green": "G", "Blue": "B"}
# short set codes for the sets TCGplayer gives none (its group numbers); others use TCGplayer's own code
CODES = {24855: "WNC", 24845: "WNCB", 24859: "HEI", 24847: "HEIB", 24858: "EBP", 24846: "EBPB", 24857: "BOX", 24848: "BOXB",
         24860: "PROMO", 24927: "JDG", 24928: "PRE", 24880: "PREB", 24884: "NCB1", 24881: "ALPHA", 24883: "EOR1", 24982: "EBB"}
# TCGplayer spells a card differently in one set: plain name there -> plain name of the card
SAME_CARD = {"tetratonicrippler": "tetratronicrippler"}
MAIN = "WNC"  # the retail main set: its spelling, text and picture are the regular ones
# TCGplayer adds the rarity in brackets to regular printings that also have an Iconic one: "Panam Palmer - ... (Secret)"
# and shortens the Iconic ones by rarity: (ILegend) on Legends, (ISecret) on Secret cards, (IO) on the others
ICONIC = {"iconic", "iconic rare", "ilegend", "isecret", "io"}
RARITY_WORDS = {"common", "uncommon", "rare", "epic", "secret", "secret rare"}
# Cardmarket's game number for Cyberpunk isn't published; it is found by matching names. It joined late, so the newest
# numbers come first, and the big catalogues are skipped.
CM_GAMES = [g for g in range(60, 1, -1) if g not in (1, 3, 6, 16, 18, 21, 25)]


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
    """A name without case, accents and punctuation: "V - StreetKid", "V: Streetkid" -> "vstreetkid"."""
    s = unicodedata.normalize("NFD", s or "")
    return re.sub(r"[^a-z0-9]", "", "".join(c for c in s if not unicodedata.combining(c)).lower())


def card_id(name):
    """What makes two printings the same card: the plain full name, with TCGplayer's own misspellings put right."""
    n = plain(name)
    return SAME_CARD.get(n, n)


def stat(v):
    """A cost or power: a number, or the printed text when it carries a plus ("4+", "+2")."""
    s = str(v if v is not None else "").strip()
    if not s:
        return None
    if "+" in s:
        return s[:6]
    try:
        f = float(s)
    except ValueError:
        return None
    return int(f) if f.is_integer() else f


def clean_text(s):
    """TCGplayer's card text is HTML: line breaks become new lines, tags go, entities are decoded."""
    s = re.sub(r"<br\s*/?>", "\n", s or "", flags=re.I)
    s = re.sub(r"</p>\s*<p[^>]*>", "\n", s, flags=re.I)
    s = re.sub(r"<[^>]+>", "", s)
    s = html.unescape(s).replace("]]", "]").replace("[[", "[")
    return "\n".join(line.strip() for line in s.splitlines() if line.strip())


def split_name(raw):
    """"Dexter DeShawn - Off the Grid (Champion)" -> (name, "Champion"). Only brackets at the end name a printing, so
    "(Don't Fear) The Reaper" stays whole; a bracket with only the rarity or a card number is the regular printing."""
    name, found = re.sub(r"\s+", " ", raw or "").strip(), []
    while True:
        m = re.search(r"\s*\(([^()]*)\)$", name)
        if not m or not m.start():
            break
        found.insert(0, m.group(1).strip())
        name = name[:m.start()].strip()
    keep = [f"Art {f.upper()}" if re.fullmatch(r"[b-z]", f, re.I) else "Iconic" if f.lower() in ICONIC else f for f in found
            if f and f.lower() not in RARITY_WORDS and not re.fullmatch(r"a|\d{1,3}[a-z]?", f, re.I)]
    return name, " · ".join(keep)


def set_code(group, used):
    code = CODES.get(group.get("groupId")) or re.sub(r"[^A-Za-z0-9-]", "", group.get("abbreviation") or "") or f"G{group.get('groupId')}"
    while code in used:
        code = f"{code}-{group.get('groupId')}"
    used.add(code)
    return code


def num_key(n):
    m = re.search(r"\d+", n or "")
    return (int(m.group()) if m else 9999, n or "")


def build(groups):
    """groups: [(group, products)] as tcgcsv.com gives them. -> (sets, cards)."""
    sets, used, by, versions, codes = [], set(), {}, {}, {}
    # the retail main set first, so its spelling and text win
    for g, prods in sorted(groups, key=lambda x: (CODES.get(x[0].get("groupId")) != MAIN, (x[0].get("publishedOn") or ""), x[0].get("groupId") or 0)):
        code = set_code(g, used)
        rows = 0
        for p in prods:
            ext = {re.sub(r"\s+", "", e.get("name") or ""): e.get("value") for e in p.get("extendedData") or [] if isinstance(e, dict)}
            ctype, number = (ext.get("CardType") or "").strip(), (ext.get("Number") or "").strip()
            if not (ctype or number):
                continue  # sealed products (boxes, packs, decks) carry no card details
            name, version = split_name(p.get("name"))
            ident = card_id(name)
            if not ident:
                continue
            c = by.get(ident)
            if c is None:
                cost, power = stat(ext.get("Cost")), stat(ext.get("Power"))
                if ctype == "Legend" and not cost and not power:
                    cost = power = None  # a Legend that can't be played as a Unit has neither; TCGplayer writes 0
                c = by[ident] = {
                    "name": name, "type": ctype, "colour": COLOURS.get((ext.get("Color") or "").strip(), ""), "cost": cost,
                    "power": power, "ram": stat(re.sub(r"^x", "", (ext.get("RAM") or "").strip(), flags=re.I)),
                    "sell": 1 if str(ext.get("Eddies") or "").strip().lower() == "true" else 0,
                    "tags": "/".join(x.strip() for x in (ext.get("Tags") or "").split(";") if x.strip()),
                    "text": clean_text(ext.get("Description")), "rarity": "", "rows": [],
                }
            rarity = (ext.get("Rarity") or "").strip()
            pic = 1 if (p.get("imageCount") if p.get("imageCount") is not None else bool(p.get("imageUrl"))) else 0
            row = [str(p.get("productId")), code, version, rarity, pic, number]
            raw = (p.get("name") or "").strip()
            if raw not in (c["name"], f"{c['name']} ({version})" if version else c["name"]):
                row.append(raw)
            c["rows"].append(row)
            rows += 1
            if not c["text"] and ext.get("Description"):
                c["text"] = clean_text(ext.get("Description"))
        if rows:
            sets.append([code, g.get("name") or code, (g.get("publishedOn") or "")[:10]])
            codes[code] = rows
    order = {s[0]: i for i, s in enumerate(sorted(sets, key=lambda s: s[2]))}
    cards = []
    for c in by.values():
        # the same card twice in one set with nothing to tell the two apart: the lower number is the regular one
        for code in {r[1] for r in c["rows"]}:
            same = sorted((r for r in c["rows"] if r[1] == code and not r[2]), key=lambda r: num_key(r[5]))
            for r in same[1:]:
                r[2] = "Iconic" if code in ("WNC", "WNCB") else "Alternate art"
        for r in c["rows"]:
            versions[r[2]] = versions.get(r[2], 0) + 1
        c["rows"].sort(key=lambda r: (order.get(r[1], 0), r[2] != "", num_key(r[5])))
        reg = next((r for r in c["rows"] if r[1] == MAIN and not r[2]), None) or next((r for r in c["rows"] if r[3] and r[3] != "NR"), c["rows"][0])
        cards.append([c["name"], c["type"], c["colour"], c["cost"], c["power"], c["ram"], c["sell"], c["tags"], c["text"], reg[3], c["rows"]])

    def place(c):  # main set order, then the cards that are only elsewhere
        r = next((r for r in c[10] if r[1] == MAIN and not r[2]), None)
        return (0, num_key(r[5]), c[0].lower()) if r else (1, (0, ""), c[0].lower())
    cards.sort(key=place)
    # a short report in the build log, to see what TCGplayer's names hold
    print(f"  sets: {codes}")
    print(f"  versions: {sorted(versions.items(), key=lambda v: -v[1])[:40]}")
    print(f"  rarities: {sorted({r[3] for c in cards for r in c[10]})}; no colour: {[c[0] for c in cards if not c[2]][:10]}; no RAM: {[c[0] for c in cards if c[5] is None][:10]}")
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


def cm_name(name):
    """A Cardmarket product name -> (plain card name, version number or 0): "Floor It (V.2)" -> ("floorit", 2)."""
    v = re.search(r"\(V\.(\d+)\)", name or "")
    return card_id(split_name(re.sub(r"\s*\(V\.\d+\)", "", name or ""))[0]), int(v.group(1)) if v else 0


def cm_prices(sets, cards, products, guide):
    """{key: euro}. Cardmarket's list gives each product's expansion only as a number, and the same cards come in a
    Beta and a Retail edition with very different prices. So an expansion is matched to a set by the cards in it, and
    sets holding the same cards are told apart by age: the earlier set has the lower product numbers. When the counts
    don't fit, those sets get no euro price (the app then shows the dollar one) rather than a wrong one."""
    # a printing sold only as foil has 0 as its regular trend and its price in the foil one
    trend = {q.get("idProduct"): q.get("trend") or q.get("trend-foil") for q in guide.get("priceGuides") or []}
    exps = {}
    for p in products:
        exps.setdefault(p.get("idExpansion"), []).append((p.get("idProduct") or 0, *cm_name(p.get("name"))))
    dates = {s[0]: s[2] for s in sets}
    mine = {}
    for c in cards:
        for r in c[10]:
            mine.setdefault(r[1], {}).setdefault(card_id(c[0]), []).append(r)
    like = lambda a, b: len(a & b) / max(1, len(a | b))
    families = []
    for code in sorted(mine, key=lambda k: (dates.get(k, ""), k)):
        names = set(mine[code])
        fam = next((f for f in families if like(names, f["names"]) >= 0.8), None)
        if fam:
            fam["codes"].append(code)
        else:
            families.append({"names": names, "codes": [code], "exps": []})
    for eid, ps in exps.items():
        names = {n for _, n, _ in ps}
        best = max(families, key=lambda f: like(names, f["names"]), default=None)
        if best and like(names, best["names"]) >= 0.8:
            best["exps"].append((sorted(i for i, _, _ in ps)[len(ps) // 2], eid))
    out, matched, skipped = {}, 0, []
    for f in families:
        if len(f["exps"]) != len(f["codes"]):
            skipped.append((f["codes"], len(f["exps"])))
            continue
        for code, (_, eid) in zip(f["codes"], sorted(f["exps"])):
            by = {}
            for pid, n, v in exps[eid]:
                by.setdefault(n, []).append((v, pid))
            for n, rows in mine[code].items():
                ps = [pid for _, pid in sorted(by.get(n, []))]
                rows = sorted(rows, key=lambda r: (r[2] != "", num_key(r[5])))
                if len(ps) != len(rows):  # not the same printings on both sides: only the regular one is sure
                    ps, rows = ps[:1], [r for r in rows if not r[2]][:1]
                for pid, r in zip(ps, rows):
                    t = trend.get(pid)
                    if isinstance(t, (int, float)) and t > 0:
                        out[r[0]] = round(t, 2)
                        matched += 1
    print(f"  Cardmarket: sets matched {[f['codes'] for f in families if len(f['exps']) == len(f['codes'])]}, not matched {skipped}")
    return out, matched


def build_cm(sets, cards):
    names = {card_id(c[0]) for c in cards}
    best = None
    for g in CM_GAMES:
        try:
            prods = get(f"{CM}/productList/products_singles_{g}.json", 60_000_000).get("products") or []
        except Exception:
            continue
        if len(prods) < 100:
            continue
        hit = sum(1 for p in prods if cm_name(p.get("name"))[0] in names) / len(prods)
        print(f"  Cardmarket game {g}: {len(prods)} products, {hit:.0%} match Cyberpunk cards")
        if hit > 0.6 and (best is None or hit > best[1]):
            best = (g, hit, prods)
            if hit > 0.8:
                break
    if not best:
        print("  Cardmarket: no product list matches Cyberpunk; no euro prices this time")
        return None
    g, _, prods = best
    print(f"  Cardmarket game {g}: names look like {[p.get('name') for p in prods[:5]]}")
    guide = get(f"{CM}/priceGuide/price_guide_{g}.json", 60_000_000)
    out, matched = cm_prices(sets, cards, prods, guide)
    print(f"  Cardmarket game {g}: euro prices for {matched} printings")
    return {"createdAt": guide.get("createdAt", ""), "game": g, "matched": matched, "p": out}


def fetch_groups():
    cats = get(f"{TCG}/categories", 5_000_000).get("results") or []
    cat = CAT if any(c.get("categoryId") == CAT and "cyberpunk" in (c.get("name") or "").lower() for c in cats) else \
        next((c["categoryId"] for c in cats if (c.get("name") or "").lower().startswith("cyberpunk")), None)
    if not cat:
        raise IOError("TCGplayer has no Cyberpunk category")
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
    nprint = sum(len(c[10]) for c in cards)
    if not src and (len(cards) < 120 or nprint < 300):
        raise IOError(f"Cyberpunk data looks incomplete ({len(cards)} cards, {nprint} printings)")
    keys = {r[0] for c in cards for r in c[10]}
    usd = {k: v for k, v in tcg_prices(price_lists).items() if k in keys}  # sealed products left out
    foil = sorted(k for k in tcg_foils(price_lists) if k in keys)
    print(f"  {len(foil)} foil printings (TCGplayer sells them only as Foil)")
    prices = {"createdAt": "", "game": None, "matched": 0, "p": {}, "u": usd}
    if not src:
        try:
            cm = build_cm(sets, cards)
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
    print(f"Cyberpunk: {len(cards)} cards, {nprint} printings, {len(sets)} sets, dollar prices for {len(usd)} printings")
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main(sys.argv[1] if len(sys.argv) > 1 else None))
    except Exception as e:
        print(f"Cyberpunk data build failed: {e}", file=sys.stderr)
        sys.exit(1)
