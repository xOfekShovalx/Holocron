#!/usr/bin/env python3
"""Builds <game>/hashes.json, the card fingerprints the scanner matches photos against, for the games whose card data is built at
deploy time (Star Wars has its own: build_hashes.py). Run it after the game's own build script.

  <game>/hashes.json           {"v": 1, "bits": 512, "entries": [[fingerprint, [binder keys]], ...]}  what the app loads
  <game>/hashes-pictures.json  {picture: fingerprint, ...}  what the next deploy reads, so only new pictures are downloaded

Fingerprints come from the live site's last hashes-pictures.json, then from tools/hashes/<game>.json (the first full run, kept in
the repository in case the site can't be read), and only then from the picture itself. A deploy downloads at most --most new
pictures and stops after --minutes; the rest follow with the next one. A picture that can't be read is left out.

Usage: python3 -I tools/build_game_hashes.py <game> [--site URL] [--most N] [--minutes N] [--workers N]
"""
import hashlib
import io
import json
import os
import sys
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from game_pictures import pictures  # noqa: E402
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
            time.sleep(1 + attempt)
    raise err


def good(b64):
    return isinstance(b64, str) and len(b64) == 88


def plan(pics, seen, seed):
    """What is known already and what has to be downloaded. seen: {picture name: fingerprint}, seed: {binder key: fingerprint}."""
    known, todo = {}, []
    for url, keys in pics.items():
        h = seen.get(name_of(url)) or next((seed[k] for k in keys if k in seed), None)
        if good(h):
            known[url] = h
        else:
            todo.append(url)
    return known, todo


def fingerprint(url):
    from PIL import Image
    return to_b64(hash_gray(gray_of(Image.open(io.BytesIO(get(url))))))


def main():
    game = sys.argv[1]
    arg = lambda k, d: type(d)(sys.argv[sys.argv.index(k) + 1]) if k in sys.argv else d
    pics = pictures(game)
    try:
        seen = json.loads(get(arg("--site", SITE) + f"{game}/hashes-pictures.json", 60_000_000))
        seen = seen if isinstance(seen, dict) else {}
    except Exception as e:  # noqa: BLE001
        print(f"no earlier fingerprints on the site ({e})")
        seen = {}
    seed_file = os.path.join(ROOT, "tools", "hashes", game + ".json")
    seed = {}
    if os.path.exists(seed_file):
        with open(seed_file, encoding="utf-8") as f:
            seed = {k: h for h, keys in json.load(f)["entries"] for k in keys}
    known, todo = plan(pics, seen, seed)
    print(f"{game}: {len(pics)} pictures, {len(todo)} new", flush=True)
    end, failed = time.time() + 60 * arg("--minutes", 4), []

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
    with open(os.path.join(out, "hashes.json"), "w", encoding="utf-8") as f:
        json.dump({"v": 1, "bits": 512, "entries": [[known[u], keys] for u, keys in pics.items() if u in known]}, f, separators=(",", ":"))
    with open(os.path.join(out, "hashes-pictures.json"), "w", encoding="utf-8") as f:
        json.dump({name_of(u): h for u, h in known.items()}, f, separators=(",", ":"))
    print(f"wrote {len(known)} fingerprints; {len(failed)} pictures failed, {len(pics) - len(known)} left out", flush=True)
    for line in failed[:10]:
        print("  failed:", line)


if __name__ == "__main__":
    main()
