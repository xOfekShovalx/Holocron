#!/usr/bin/env python3
"""Builds The Collector's Disney Lorcana data from LorcanaJSON (lorcanajson.org, English cards), with TCGplayer dollar
prices (tcgcsv.com) and Cardmarket euro prices, matched by the product numbers LorcanaJSON keeps for each card.

Run during each site deploy (the output is not committed):  python3 -I tools/build_lorcana.py
Tests:  python3 -I tools/build_lorcana.py <allCards.json>   (no downloads, no prices)
Writes into lorcana/:
  cards.json   {"img": picture base address, "sets": [[code, name, release date, type]] newest first,
                "cards": [[full name, type, inks, cost, inkwell, strength, willpower, lore, move cost, subtypes, text,
                           story, copies, core, infinity, [[id, set, number, rarity, picture, versions, promo], ...]], ...]}
               inks: one letter per ink (A amber, M amethyst, E emerald, R ruby, S sapphire, T steel).
               copies: how many a deck may hold when it isn't 4 (0: any number), else null.
               core, infinity: null when no printing is allowed in that format, else [from, until, banned since], each a
               date or "". picture: TCGplayer's product number (0: none). versions: "n" (normal), "f" (foil) or "nf";
               a copy's key is "<id>~n" or "<id>~f". promo: the promo group ("P1", "D23" ...) or "".
               One card is one full name; its reprints, promos and Enchanted versions are its printings.
  prices.json  {"createdAt", "p": {key: euro}, "u": {key: dollars}}. Left out when not known.
  source.json  what cards.json was made from: LorcanaJSON's version stamp, this script's own fingerprint and each
               card's Cardmarket number. The next deploy reads it back from the live site and downloads LorcanaJSON's
               card file again only when one of the first two changed, so their server is asked for one small file.
Pictures load from TCGplayer's picture server; nothing of them is copied here. Standard library only.
Disney Lorcana is © Disney and Ravensburger; LorcanaJSON is not affiliated with either.
"""
import hashlib
import io
import json
import os
import re
import shutil
import sys
import time
import urllib.parse
import urllib.request
import zipfile

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "lorcana")
SRC = "https://lorcanajson.org/files/current/en"
LIVE = "https://xofekshovalx.github.io/Holocron/lorcana"  # the site's own last build
IMG = "https://tcgplayer-cdn.tcgplayer.com/product/"
TCG = "https://tcgcsv.com/tcgplayer"
TCG_CAT = 71  # Lorcana in TCGplayer's catalogue; found again by name if it moves
CM = "https://downloads.s3.cardmarket.com/productCatalog"
CM_GAMES = [19] + [g for g in range(2, 40) if g != 19]  # checked against LorcanaJSON's Cardmarket numbers before use
ALLOWED = {"lorcanajson.org", "tcgcsv.com", "downloads.s3.cardmarket.com", "xofekshovalx.github.io"}
UA = {"User-Agent": "TheCollector/1.0 (github.com/xOfekShovalx/Holocron)", "Accept": "application/json"}
INKS = {"Amber": "A", "Amethyst": "M", "Emerald": "E", "Ruby": "R", "Sapphire": "S", "Steel": "T"}
RARITIES = {"Common": "C", "Uncommon": "U", "Rare": "R", "Super Rare": "SR", "Legendary": "L", "Epic": "E", "Enchanted": "EN", "Iconic": "I", "Special": "P"}


def get(url, limit=100_000_000, raw=False):
    if urllib.parse.urlparse(url).hostname not in ALLOWED:
        raise ValueError(f"not an allowed host: {url}")
    req = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(req, timeout=120) as r:
        data = r.read(limit + 1)
    if len(data) > limit:
        raise IOError(f"{url} is larger than expected")
    return data if raw else json.loads(data)


def fingerprint():
    return hashlib.sha256(open(os.path.abspath(__file__), "rb").read()).hexdigest()[:16]


def date(v):
    return v if isinstance(v, str) and re.fullmatch(r"\d{4}-\d\d-\d\d", v) else ""


def one_line(s):
    return re.sub(r"\s+", " ", str(s or "")).strip()


def card_text(c):
    """The rules text, one ability or effect a line (the card's own line breaks inside one are only its layout)."""
    parts = c.get("fullTextSections")
    if not isinstance(parts, list):
        parts = [c.get("fullText") or ""]
    return "\n".join(t for t in (one_line(p) for p in parts) if t)


def printed_number(c):
    n = c.get("number")
    return "" if n is None else f"{n}{c.get('variant') or ''}"


def versions(c):
    f = c.get("foilTypes")
    if not isinstance(f, list) or not f:
        return "f" if c.get("rarity") in ("Enchanted", "Epic", "Iconic") else "n"
    return ("n" if "None" in f else "") + ("f" if any(t != "None" for t in f) else "")


def legality(rows, fmt):
    """One card's place in a format, from all its printings: a reprint keeps the older copies legal."""
    entries = [(c, (c.get("allowedInFormats") or {}).get(fmt) or {}) for c in rows]
    ban = min((date(e.get("bannedSinceDate")) for _, e in entries if date(e.get("bannedSinceDate"))), default="")
    ok = [(c, e) for c, e in entries if e.get("allowed")]
    if not ok and not ban:
        return None
    until = [date(e.get("allowedUntilDate")) for _, e in ok]
    start = [date(c.get("allowedInTournamentsFromDate")) for c, _ in ok]
    return [min((d for d in start if d), default=""), "" if not until or "" in until else max(until), ban]


def build(raw):
    """-> (sets, cards, {card id: Cardmarket number})"""
    info = raw["sets"]
    sets = sorted(([code, s.get("name") or code, date(s.get("releaseDate")) or date(s.get("prereleaseDate")), s.get("type") or ""] for code, s in info.items()),
                  key=lambda s: (s[2] or "9999", s[0]), reverse=True)
    order = {s[0]: i for i, s in enumerate(reversed(sets))}
    groups, cm = {}, {}
    for c in raw["cards"]:
        if c.get("setCode") in info and c.get("fullName") and isinstance(c.get("id"), int):
            groups.setdefault(one_line(c["fullName"]), []).append(c)
    cards = []
    for name, rows in groups.items():
        rows.sort(key=lambda c: (order[c["setCode"]], c["id"]))
        # the newest regular printing's wording is the current one
        base = [c for c in rows if RARITIES.get(c.get("rarity"), "") not in ("P", "E", "EN", "I")] or rows
        b = base[-1]
        inks = "".join(INKS.get(x, "") for x in (b.get("colors") or (b.get("color") or "").split("-")))
        prints = []
        for c in rows:
            links = c.get("externalLinks") or {}
            tcg, cmid = links.get("tcgPlayerId"), links.get("cardmarketId")
            if isinstance(cmid, int):
                cm[c["id"]] = cmid
            prints.append([c["id"], c["setCode"], printed_number(c), RARITIES.get(c.get("rarity"), c.get("rarity") or ""),
                           tcg if isinstance(tcg, int) else 0, versions(c), c.get("promoGrouping") or ""])
        copies = next(((c["maxCopiesInDeck"] or 0) for c in rows if "maxCopiesInDeck" in c), None)
        cards.append([name, b.get("type") or "", inks, b.get("cost"), 1 if b.get("inkwell") else 0, b.get("strength"), b.get("willpower"),
                      b.get("lore"), b.get("moveCost"), "/".join(b.get("subtypes") or []), card_text(b), b.get("story") or "",
                      copies, legality(rows, "Core"), legality(rows, "Infinity"), prints])
    # set by set, by number, as the cards first came out
    cards.sort(key=lambda c: (order[c[15][0][1]], c[15][0][0]))
    return sets, cards, cm


def tcg_prices(cards):
    """({key: dollars}, {id: versions TCGplayer sells}) by product number and finish."""
    cats = get(f"{TCG}/categories", 5_000_000).get("results") or []
    named = lambda c: "lorcana" in (c.get("name") or "").lower()
    cat = TCG_CAT if any(c.get("categoryId") == TCG_CAT and named(c) for c in cats) else next((c["categoryId"] for c in cats if named(c)), None)
    if cat is None:
        raise IOError("Lorcana not found in TCGplayer's categories")
    groups = get(f"{TCG}/{cat}/groups", 20_000_000).get("results") or []
    by = {}
    for g in groups[:300]:
        try:
            for q in get(f"{TCG}/{cat}/{g['groupId']}/prices", 20_000_000).get("results") or []:
                sub = "n" if (q.get("subTypeName") or "").lower() == "normal" else "f"  # Cold Foil, Holofoil
                v = next((q.get(f) for f in ("marketPrice", "midPrice", "lowPrice") if isinstance(q.get(f), (int, float)) and q.get(f) > 0), None)
                if v is not None:
                    by.setdefault(q.get("productId"), {}).setdefault(sub, round(v, 2))
        except Exception as e:
            print(f"  TCGplayer group {g.get('groupId')} skipped: {e}")
        time.sleep(0.1)
    out, sold = {}, {}
    for c in cards:
        for p in c[15]:
            subs = by.get(p[4]) if p[4] else None
            if subs:
                sold[p[0]] = set(subs)
                for v, usd in subs.items():
                    out[f"{p[0]}~{v}"] = usd
    print(f"  TCGplayer category {cat}: {len(groups)} groups, dollar prices for {len(out)} copies of {len(sold)} printings")
    return out, sold


def add_sold_versions(cards, sold):
    """LorcanaJSON's foil list isn't always complete (it says so itself): a version TCGplayer sells is added."""
    n = 0
    for c in cards:
        for p in c[15]:
            both = "".join(v for v in "nf" if v in p[5] or v in sold.get(p[0], ()))
            if both != p[5]:
                p[5], n = both, n + 1
    print(f"  versions added from TCGplayer: {n}")


def cm_prices(cards, cm):
    """({key: euro}, date) from Cardmarket's price guide, by LorcanaJSON's Cardmarket numbers."""
    wanted = set(cm.values())
    for game in CM_GAMES:
        try:
            guide = get(f"{CM}/priceGuide/price_guide_{game}.json", 80_000_000)
        except Exception:
            continue
        rows = {q.get("idProduct"): q for q in guide.get("priceGuides") or []}
        if len(wanted & rows.keys()) >= 0.5 * len(wanted):
            break
    else:
        raise IOError("no Cardmarket price list matches LorcanaJSON's numbers")
    good = lambda v: isinstance(v, (int, float)) and v > 0
    out = {}
    for c in cards:
        for p in c[15]:
            q = rows.get(cm.get(p[0]))
            if not q:
                continue
            for v in p[5]:
                own, other = ("trend", "trend-foil") if v == "n" else ("trend-foil", "trend")
                # Cardmarket keeps a card sold in one finish only under either field
                e = q.get(own) if good(q.get(own)) else q.get(other) if len(p[5]) == 1 else None
                if good(e):
                    out[f"{p[0]}~{v}"] = round(e, 2)
    print(f"  Cardmarket game {game}: euro prices for {len(out)} copies")
    return out, guide.get("createdAt", "")


def last_build(stamp):
    """The site's own last cards.json, when LorcanaJSON's cards and this script are still the same."""
    try:
        s = get(f"{LIVE}/source.json", 2_000_000)
        if s.get("generatedOn") != stamp or s.get("script") != fingerprint():
            return None
        d = get(f"{LIVE}/cards.json", 20_000_000)
        return d["sets"], d["cards"], {int(k): v for k, v in s["cm"].items()}
    except Exception:
        return None


def download():
    z = get(f"{SRC}/allCards.json.zip", 40_000_000, raw=True)
    want = get(f"{SRC}/allCards.json.zip.md5", 1000, raw=True).decode("ascii", "replace").split()[0].lower()
    if hashlib.md5(z).hexdigest() != want:
        raise IOError("LorcanaJSON's card file didn't arrive whole")
    with zipfile.ZipFile(io.BytesIO(z)) as f:
        e = next(i for i in f.infolist() if i.filename.endswith("allCards.json"))
        if e.file_size > 100_000_000:
            raise IOError("LorcanaJSON's card file is larger than expected")
        return json.loads(f.read(e))


def main(src=None):
    stamp = ""
    if src:
        raw = json.load(open(src, encoding="utf-8"))
        sets, cards, cm = build(raw)
    else:
        meta = get(f"{SRC}/metadata.json", 100_000)
        stamp = str(meta.get("generatedOn") or "")
        last = last_build(stamp)
        if last:
            print(f"  LorcanaJSON unchanged since {stamp}; the last build's cards are used again")
            sets, cards, cm = last
        else:
            print(f"  LorcanaJSON format {meta.get('formatVersion')}, made {stamp}: downloading")
            sets, cards, cm = build(download())
        if len(cards) < 2000 or len(sets) < 14:
            raise IOError(f"Lorcana data looks incomplete ({len(cards)} cards, {len(sets)} sets)")
    prices = {"createdAt": "", "p": {}, "u": {}}
    if not src:
        try:
            prices["u"], sold = tcg_prices(cards)
            add_sold_versions(cards, sold)
        except Exception as e:
            print(f"  TCGplayer prices skipped: {e}")
        try:
            prices["p"], prices["createdAt"] = cm_prices(cards, cm)
        except Exception as e:
            print(f"  Cardmarket prices skipped: {e}")
    tmp = OUT + ".tmp"
    shutil.rmtree(tmp, ignore_errors=True)
    os.makedirs(tmp)
    dump = lambda name, obj: json.dump(obj, open(os.path.join(tmp, name), "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    dump("cards.json", {"img": IMG, "sets": sets, "cards": cards})
    dump("prices.json", prices)
    if not src:
        dump("source.json", {"generatedOn": stamp, "script": fingerprint(), "cm": cm})
    shutil.rmtree(OUT, ignore_errors=True)
    os.replace(tmp, OUT)
    ps = [p for c in cards for p in c[15]]
    count = lambda f: {k: sum(1 for x in f if x == k) for k in sorted(set(f))}
    print(f"  types {count([c[1] for c in cards])}; inks {count([len(c[2]) for c in cards])}; rarities {count([p[3] for p in ps])}; versions {count([p[5] for p in ps])}")
    print(f"  Core: {sum(1 for c in cards if c[13])}, Infinity: {sum(1 for c in cards if c[14])}, banned: {[c[0] for c in cards if (c[13] and c[13][2]) or (c[14] and c[14][2])]}")
    print(f"Lorcana: {len(cards)} cards, {len(ps)} printings, {len(sets)} sets, {sum(1 for p in ps if not p[4])} printings without a picture")
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main(sys.argv[1] if len(sys.argv) > 1 else None))
    except Exception as e:
        print(f"Lorcana data build failed: {e}", file=sys.stderr)
        sys.exit(1)
