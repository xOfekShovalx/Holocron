"""Every card picture of a game, for the scanner's fingerprints: {picture address: [the binder keys that show it]}.

Reads the card data the site build just wrote (fab/, onepiece/, ... next to this folder). Small pictures are asked for where the
picture server has them: a fingerprint needs only 96 x 134 pixels. Foil and plain copies of one printing share a picture.
"""
import json
import os
import re
from urllib.parse import quote

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FAB = "https://legendstory-production-s3-public.s3.amazonaws.com/media/"
TCG = "https://tcgplayer-cdn.tcgplayer.com/product/"
GAMES = ["fab", "onepiece", "lorcana", "pokemon", "sorcery", "cyberpunk", "mtg"]


def load(*path):
    with open(os.path.join(ROOT, *path), encoding="utf-8") as f:
        return json.load(f)


def fab():
    """Printing keys are "MST131.NS": number, edition, foiling, art. One picture for each number and art; the editions and foils of
    it look the same to the scanner."""
    out = {}
    for card in load("fab", "cards.json")["cards"]:
        groups = {}
        for key, _rarity, image, *_ in card[12]:
            num, v = key.split("~")[0].split(".")
            groups.setdefault((num, v[2:]), []).append((v[1] != "S", key, image))
        for rows in groups.values():
            rows.sort(key=lambda r: r[0])  # the plain one's picture first: foil pictures can have a shine drawn on
            image = next((r[2] for r in rows if r[2]), None)
            if image:
                url = f"{TCG}{image[1:]}_200w.jpg" if image[0] == "@" else FAB + (image[1:] if image[0] == "/" else "cards/large/" + image)
                out.setdefault(url, []).extend(r[1] for r in rows)
    return out


def tcg_rows(game, at, pic):
    return {f"{TCG}{r[0]}_200w.jpg": [r[0]] for card in load(game, "cards.json")["cards"] for r in card[at] if r[pic]}


def onepiece():
    return tcg_rows("onepiece", 12, 4)


def cyberpunk():
    return tcg_rows("cyberpunk", 10, 4)


def lorcana():
    return {f"{TCG}{r[4]}_200w.jpg": [f"{r[0]}~{v}" for v in r[5]] for card in load("lorcana", "cards.json")["cards"] for r in card[15] if r[4]}


def pokemon():
    data = load("pokemon", "cards.json")
    serie = {s[0]: s[3] for s in data["sets"]}
    q = lambda v: quote(str(v or ""), safe="")
    return {f"{data['img']}{q(serie.get(r[0]))}/{q(r[0])}/{q(r[1])}/low.webp": [f"{r[0]}-{r[1]}~{v[0]}" for v in r[5]]
            for card in data["cards"] for r in card[7] if r[4] and r[5]}


def sorcery():
    data, out = load("sorcery", "cards.json"), {}
    for card in data["cards"]:
        groups = {}
        for key, finish, _product, _artist, pic in card[12]:  # "004-..-b-s" and "004-..-b-f": the plain and the foil copy
            groups.setdefault(key[:-2] if key[-2:] in ("-s", "-f") else key, []).append((finish == "f", key, pic))
        for rows in groups.values():
            rows.sort()
            pic = next((r[2] for r in rows if r[2]), None)
            if pic:
                out.setdefault(f"{data['img']}{pic}.webp", []).extend(r[1] for r in rows)
    return out


def mtg():
    out = {}
    for code, *_ in load("mtg", "sets.json"):
        for r in load("mtg", "sets", code + ".json"):
            pic = r[9]
            if pic and re.fullmatch(r"[0-9a-f-]{36}", str(pic)):
                out.setdefault(f"https://cards.scryfall.io/small/front/{pic[0]}/{pic[1]}/{pic}.jpg", []).append(f"{code}:{r[0]}")
    return out


def pictures(game):
    return {"fab": fab, "onepiece": onepiece, "cyberpunk": cyberpunk, "lorcana": lorcana, "pokemon": pokemon, "sorcery": sorcery, "mtg": mtg}[game]()
