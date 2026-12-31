#!/usr/bin/env python3
"""Builds <game>/hashes.json, the card fingerprints the scanner matches photos against, for the games whose card data is built at
deploy time (Star Wars has its own: build_hashes.py). Run it after the game's own build script.

  <game>/hashes.json           {"v": 1, "bits": 512, "entries": [[fingerprint, [binder keys]], ...]}  what the app loads
                               (Magic: a list of files in mtg/hashes/, one for each year; see write_parts)
  <game>/hashes-pictures.json  {picture: fingerprint, ...}  what the next deploy reads, so only new pictures are downloaded

Fingerprints come from the live site's last hashes-pictures.json, then from tools/hashes/<game>.json (the first full run, kept in
the repository in case the site can't be read), and only then from the picture itself. A deploy downloads at most --most new
pictures and stops after --minutes; the rest follow with the next one. A picture that can't be read is left out.

Usage: python3 -I tools/build_game_hashes.py <game> [--site URL] [--most N] [--minutes N] [--workers N]
"""
import base64
import hashlib
import io
import json
import os
import sys
import time
import urllib.request
from collections import Counter
from concurrent.futures import ThreadPoolExecutor

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from game_pictures import load, pictures  # noqa: E402
from scanhash import gray_of, hash_gray, to_b64  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SITE = "https://xofekshovalx.github.io/Holocron/"


def name_of(url):
    """A short name for a picture address."""
    return hashlib.sha256(url.encode()).hexdigest()[:12]


def get(url, most=20_000_000):
    err = None
    for attempt in range(3):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "TheCollector-hashes/1"}), timeout=40) as r:
                return r.read(most)
        except Exception as e:  # noqa: BLE001
            err = e
            if getattr(e, "code", 0) in (403, 404, 410):  # the server has no such picture: asking again doesn't help
                break
            time.sleep(1 + attempt)
    raise err


def good(b64):
    """One fingerprint, or the two of a picture that lies on its side, one after the other."""
    return isinstance(b64, str) and len(b64) in (88, 176)


def plan(pics, seen, seed):
    """What is known already and what has to be downloaded. seen and seed: {picture name: fingerprint}, seed also {binder key: fingerprint}."""
    known, todo = {}, []
    for url, keys in pics.items():
        h = max((x for x in (seen.get(name_of(url)), seed.get(name_of(url)), next((seed[k] for k in keys if k in seed), None)) if good(x)), key=len, default=None)
        if good(h):
            known[url] = h
        else:
            todo.append(url)
    return known, todo


def fingerprint(url):
    from PIL import Image
    im = Image.open(io.BytesIO(get(url))).convert("RGB")
    h = to_b64(hash_gray(gray_of(im)))
    if im.width > im.height:  # a card printed on its side can lie either way round in a binder
        h += to_b64(hash_gray(gray_of(im.transpose(Image.Transpose.ROTATE_180))))
    return h


def read_seed(game):
    """The first full run: tools/hashes/<game>.json ({binder key: fingerprint}), or .bin ({picture name: fingerprint}, 6 + 64 bytes each)."""
    path, seed = os.path.join(ROOT, "tools", "hashes", game), {}
    if os.path.exists(path + ".json"):
        with open(path + ".json", encoding="utf-8") as f:
            for h, keys in json.load(f)["entries"]:
                for k in keys:
                    seed[k] = seed.get(k, "") + h
    if os.path.exists(path + ".bin"):
        with open(path + ".bin", "rb") as f:
            data = f.read()
        for i in range(0, len(data), 70):
            seed[data[i:i + 6].hex()] = base64.b64encode(data[i + 6:i + 70]).decode()
    return seed


def entries(pics, known):
    """What the app loads: [[fingerprint, [binder keys]], ...]. Ten or more pictures with the very same fingerprint are the picture
    server's "no image yet" card, which would answer for all of them: left out."""
    count = Counter(known[u] for u in pics if u in known)
    return [[known[u][i:i + 88], keys] for u, keys in pics.items() if u in known and count[known[u]] < 10 for i in range(0, len(known[u]), 88)]


def write_parts(out, pics, known, year):
    """Magic has about 100,000 pictures (6 MB), and new cards nearly every day: one file for each year its sets came out, so the app
    downloads only the years that changed. hashes.json lists them; each holds {set: [[numbers], their fingerprints in one text]}."""
    years = {}
    for u, keys in pics.items():
        if u in known:
            for key in keys:
                code, num = key.split(":", 1)
                years.setdefault(year.get(code, "1993"), {}).setdefault(code, []).append((num, known[u][:88]))
    os.makedirs(os.path.join(out, "hashes"), exist_ok=True)
    for y, sets in years.items():
        data = {code: [[n for n, _ in rows], base64.b64encode(b"".join(base64.b64decode(h) for _, h in rows)).decode()] for code, rows in sorted(sets.items())}
        with open(os.path.join(out, "hashes", y + ".json"), "w", encoding="utf-8") as f:
            json.dump({"sets": data}, f, ensure_ascii=False, separators=(",", ":"))
    with open(os.path.join(out, "hashes.json"), "w", encoding="utf-8") as f:
        json.dump({"v": 1, "bits": 512, "parts": [f"mtg/hashes/{y}.json" for y in sorted(years)]}, f, separators=(",", ":"))


def main():
    game = sys.argv[1]
    arg = lambda k, d: type(d)(sys.argv[sys.argv.index(k) + 1]) if k in sys.argv else d  # noqa: E731
    pics = pictures(game)
    try:
        seen = json.loads(get(arg("--site", SITE) + f"{game}/hashes-pictures.json", 60_000_000))
        seen = seen if isinstance(seen, dict) else {}
    except Exception as e:  # noqa: BLE001
        print(f"no earlier fingerprints on the site ({e})")
        seen = {}
    known, todo = plan(pics, seen, read_seed(game))
    print(f"{game}: {len(pics)} pictures, {len(todo)} new", flush=True)
    end, failed = time.time() + 60 * arg("--minutes", 4.0), []

    def work(url):
        if time.time() > end:
            return url, None
        try:
            return url, fingerprint(url)
        except Exception as e:  # noqa: BLE001
            return url, e

    with ThreadPoolExecutor(arg("--workers", 8)) as ex:
        for url, r in ex.map(work, todo[:arg("--most", 1500)]):
            if good(r):
                known[url] = r
            elif r is not None:
                failed.append(f"{url}: {r}")
    out = os.path.join(ROOT, game)
    if game == "mtg":
        write_parts(out, pics, known, {s[0]: (s[2] or "1993")[:4] for s in load("mtg", "sets.json")})
    else:
        with open(os.path.join(out, "hashes.json"), "w", encoding="utf-8") as f:
            json.dump({"v": 1, "bits": 512, "entries": entries(pics, known)}, f, separators=(",", ":"))
    with open(os.path.join(out, "hashes-pictures.json"), "w", encoding="utf-8") as f:
        json.dump({name_of(u): h for u, h in known.items()}, f, separators=(",", ":"))
    print(f"wrote {len(known)} fingerprints; {len(failed)} pictures failed, {len(pics) - len(known)} left out", flush=True)
    for line in failed[:10]:
        print("  failed:", line)


if __name__ == "__main__":
    main()
