#!/usr/bin/env python3
"""Builds Holocron's Magic: The Gathering data from Scryfall's daily "Default Cards" bulk file.

Run during each site deploy (the output is not committed). Writes into mtg/:
  sets.json          [[code, name, released, set_type, printings]] newest first
  cards.json         {"formats":[...], "cards":[[name, mana_cost, mana_value, type_line, oracle_text,
                       colors, color_identity, legalities, game_changer, [printing keys], default image, default key,
                       rarities]]}  rarities: one letter per printing key, in the same order (c u r m, s special, b bonus)
                     default = the card's most recent regular printing (black border, not a promo)
                     legalities: one letter per format in "formats" order: l legal, n not legal,
                     b banned, r restricted
  prices.json        {"p": {default key: [eur, usd]}} the price of each card's default printing, for the Cards screen's
                     price filter; cards without a price are left out. Apart from cards.json, as it changes every day.
  sets/<code>.json   [[number, card index, rarity, finishes, usd, usd_foil, usd_etched, eur, eur_foil,
                       image, back_image, version, artist]]
                     finishes: letters n (nonfoil) f (foil) e (etched); images are Scryfall image ids;
                     URL = https://cards.scryfall.io/normal/{front|back}/{id[0]}/{id[1]}/{id}.jpg
Paper cards only: digital-only cards, tokens, memorabilia, art cards and other non-game objects are left out.
Card data and images: Scryfall (https://scryfall.com), under the Wizards of the Coast Fan Content Policy.
Standard library only.
"""
import gzip
import json
import os
import re
import shutil
import sys
import urllib.request

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "mtg")
UA = {"User-Agent": "HolocronWeb/1.0 (github.com/xOfekShovalx/Holocron)", "Accept": "application/json"}
SKIP_SET_TYPES = {"token", "memorabilia", "minigame", "vanguard", "alchemy"}
SKIP_LAYOUTS = {"art_series", "token", "double_faced_token", "emblem"}
FORMATS = ["commander", "standard", "pioneer", "modern", "legacy", "vintage", "pauper", "brawl", "standardbrawl",
           "oathbreaker", "paupercommander", "duel", "predh", "premodern", "oldschool", "penny", "historic", "timeless"]
LEGAL = {"legal": "l", "not_legal": "n", "banned": "b", "restricted": "r"}
IMG = re.compile(r"/(?:normal|large|small|png|grid)/(?:front|back)/([0-9a-f]/[0-9a-f]/[0-9a-f-]+)\.")


def fetch(url, dest=None):
    req = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(req, timeout=300) as r:
        if dest is None:
            return json.load(r)
        with open(dest, "wb") as f:
            shutil.copyfileobj(r, f)


def price(v):
    try:
        f = float(v)
        return round(f, 2) if f > 0 else None
    except (TypeError, ValueError):
        return None


def img_path(c, face):
    uris = c.get("image_uris") if face == 0 else None
    faces = c.get("card_faces") or []
    if uris is None and len(faces) > face:
        uris = faces[face].get("image_uris")
    if not uris:
        return None
    m = IMG.search(uris.get("normal") or uris.get("large") or "")
    return m.group(1)[4:] if m else None  # the "a/b/" folders are the id's first two characters


def version_label(c):
    """Human name for the printing's look, e.g. "Borderless Showcase", "Serialized"."""
    tags = []
    promo = set(c.get("promo_types") or [])
    fx = set(c.get("frame_effects") or [])
    if "serialized" in promo:
        tags.append("Serialized")
    if c.get("border_color") == "borderless":
        tags.append("Borderless")
    if "showcase" in fx:
        tags.append("Showcase")
    if "extendedart" in fx:
        tags.append("Extended art")
    if c.get("full_art") and c.get("border_color") != "borderless":
        tags.append("Full art")
    if c.get("frame") in ("1993", "1997") and (c.get("released_at") or "") >= "2019":
        tags.append("Retro frame")
    for p, name in (("textured", "Textured"), ("galaxyfoil", "Galaxy foil"), ("surgefoil", "Surge foil"),
                    ("halofoil", "Halo foil"), ("confettifoil", "Confetti foil"), ("rainbowfoil", "Rainbow foil")):
        if p in promo:
            tags.append(name)
    if c.get("promo") and not tags:
        tags.append("Promo")
    return " ".join(tags)


MAIN_SET_TYPES = {"core", "expansion", "masters", "draft_innovation", "commander", "starter", "duel_deck", "box"}


def default_score(c):
    """Higher is a better default picture for the card."""
    return (
        c.get("set_type") in MAIN_SET_TYPES and c.get("set") not in ("plst", "sld", "slc"),
        not c.get("promo"),
        c.get("border_color") == "black",
        not (c.get("frame_effects") or []) and not c.get("full_art"),
        "nonfoil" in (c.get("finishes") or []),
        c.get("released_at") or "",
    )


# one letter per look in version_label's words, for the price list (js/bling.js reads them back)
LOOKS = {"Serialized": "Z", "Borderless": "B", "Showcase": "W", "Extended art": "E", "Full art": "F", "Retro frame": "R", "Textured": "T",
         "Galaxy foil": "G", "Surge foil": "S", "Halo foil": "H", "Confetti foil": "C", "Rainbow foil": "N", "Promo": "P"}


def look_codes(label):
    return "".join(k for name, k in LOOKS.items() if name in label)


def version_prices(per_set):
    """{set: {number: [finishes, eur, usd, eur foil, usd foil, usd etched, looks]}} for every printing, empty ends left off."""
    out = {}
    for code, rows in per_set.items():
        for r in rows:
            row = [r[3], r[7], r[4], r[8], r[5], r[6], look_codes(r[11] or "") or None]
            while row[-1] is None:
                row.pop()
            out.setdefault(code, {})[r[0]] = row
    return out


def main(src=None):
    if src is None:
        meta = fetch("https://api.scryfall.com/bulk-data/default-cards")
        src = "/tmp/scryfall-default.jsonl.gz"
        url = meta.get("jsonl_download_uri") or meta.get("download_uri")
        fetch(url, src)
    opener = gzip.open if src.endswith(".gz") else open
    cards, card_index, sets, per_set, best = [], {}, {}, {}, {}
    with opener(src, "rt", encoding="utf-8") as f:
        first = f.read(1)
        f.seek(0)
        rows = json.load(f) if first == "[" else (json.loads(line) for line in f if line.strip())
        for c in rows:
            if c.get("digital") or c.get("set_type") in SKIP_SET_TYPES or c.get("layout") in SKIP_LAYOUTS:
                continue
            if c.get("lang") not in (None, "en") and c.get("set_type") != "promo":
                continue
            oid = c.get("oracle_id") or (c.get("card_faces") or [{}])[0].get("oracle_id")
            if not oid:
                continue
            faces = c.get("card_faces") or []
            if oid not in card_index:
                def joined(k):
                    if c.get(k) is not None and not (faces and k in ("mana_cost", "oracle_text") and len(faces) > 1):
                        return c.get(k) or ""
                    parts = [fc.get(k) or "" for fc in faces]
                    if k == "mana_cost":
                        parts = [x for x in parts if x]  # a back face has no cost
                    return " // ".join(parts) if faces else (c.get(k) or "")
                colors = c.get("colors")
                if colors is None:
                    colors = sorted({x for fc in faces for x in (fc.get("colors") or [])})
                card_index[oid] = len(cards)
                cards.append([
                    c["name"], joined("mana_cost"), c.get("cmc") or 0, joined("type_line"), joined("oracle_text"),
                    "".join(x for x in "WUBRG" if x in colors), "".join(x for x in "WUBRG" if x in (c.get("color_identity") or [])),
                    "".join(LEGAL.get((c.get("legalities") or {}).get(fm, "not_legal"), "n") for fm in FORMATS),
                    1 if c.get("game_changer") else 0, [], None, None, "",
                ])
                best[oid] = None
            ci = card_index[oid]
            code = c["set"]
            num = c["collector_number"]
            fin = "".join(x[0] for x in ("nonfoil", "foil", "etched") if x in (c.get("finishes") or []))
            p = c.get("prices") or {}
            per_set.setdefault(code, []).append([
                num, ci, (c.get("rarity") or "c")[0], fin or "n",
                price(p.get("usd")), price(p.get("usd_foil")), price(p.get("usd_etched")), price(p.get("eur")), price(p.get("eur_foil")),
                img_path(c, 0), img_path(c, 1) if c.get("layout") in ("transform", "modal_dfc", "reversible_card", "double_faced_token") else None,
                version_label(c), c.get("artist") or "",
            ])
            cards[ci][9].append(f"{code}:{num}")
            cards[ci][12] += (c.get("rarity") or "c")[0]
            sc = default_score(c)
            im = img_path(c, 0)
            if im and (best[oid] is None or sc > best[oid]):
                best[oid] = sc
                cards[ci][10], cards[ci][11] = im, f"{code}:{num}"
            if code not in sets:
                sets[code] = [code, c.get("set_name", code), c.get("released_at", ""), c.get("set_type", ""), 0]
            sets[code][4] += 1

    if len(cards) < 20000 or sum(len(v) for v in per_set.values()) < 60000:
        raise IOError(f"MTG data looks incomplete ({len(cards)} cards)")
    tmp = OUT + ".tmp"
    shutil.rmtree(tmp, ignore_errors=True)
    os.makedirs(os.path.join(tmp, "sets"))
    dump = lambda name, obj: json.dump(obj, open(os.path.join(tmp, name), "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    num_key = lambda r: (int(re.match(r"\d*", r[0]).group() or 0), r[0])
    for code, rows in per_set.items():
        dump(f"sets/{code}.json", sorted(rows, key=num_key))
    dump("sets.json", sorted(sets.values(), key=lambda s: s[2], reverse=True))
    dump("cards.json", {"formats": FORMATS, "cards": cards})
    dump("version-prices.json", {"v": version_prices(per_set)})
    shutil.rmtree(OUT, ignore_errors=True)
    os.replace(tmp, OUT)
    print(f"MTG: {len(cards)} cards, {sum(len(v) for v in per_set.values())} printings, {len(sets)} sets")
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main(sys.argv[1] if len(sys.argv) > 1 else None))
    except Exception as e:
        print(f"MTG data build failed: {e}", file=sys.stderr)
        sys.exit(1)
