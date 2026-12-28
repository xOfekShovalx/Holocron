#!/usr/bin/env python3
"""Builds data/swu-hashes.json, the card fingerprints the scanner matches photos against.

One entry per distinct card picture: [fingerprint (base64, 512 bits), [card ids that use it]]. Foil versions share their
picture with the plain one, so they share an entry (the scanner's Foil switch picks the foil id). Landscape cards (leaders,
bases) get a second entry turned the other way, so a card lying either way round is found.
Only pictures not fingerprinted before are downloaded: the daily job passes the old file and fetches the new cards only.

Usage: python3 -I tools/build_hashes.py [--cache DIR] [--workers N]
"""
import base64
import io
import json
import os
import re
import sys
import urllib.request
from concurrent.futures import ThreadPoolExecutor

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from scanhash import gray_of, hash_gray, to_b64  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CARDS = os.path.join(ROOT, "data", "cards.json")
OUT = os.path.join(ROOT, "data", "swu-hashes.json")  # what the scanner loads
SEEN = os.path.join(ROOT, "data", "swu-hashes-pictures.json")  # which pictures are done (for the daily job only)


def picture(x):
    img = x.get("img")
    if img and img.startswith("https://cdn.svc.asmodee.net/"):
        return img
    return f"https://cdn.swu-db.com/images/cards/{x['s']}/{re.sub(r'(\d)F$', r'\1', x['n'])}.png"


def fetch(url, cache):
    if cache:
        p = os.path.join(cache, re.sub(r"[^A-Za-z0-9._-]", "_", url.split("//", 1)[1]))
        if os.path.exists(p) and os.path.getsize(p) > 1000:
            return open(p, "rb").read()
    req = urllib.request.Request(url, headers={"User-Agent": "TheCollector-hashes/1"})
    for attempt in range(3):
        try:
            with urllib.request.urlopen(req, timeout=40) as r:
                data = r.read(20_000_000)
            if cache:
                with open(p, "wb") as f:
                    f.write(data)
            return data
        except Exception as e:  # noqa: BLE001
            err = e
    raise err


def fingerprints(data):
    from PIL import Image
    im = Image.open(io.BytesIO(data))
    out = [to_b64(hash_gray(gray_of(im)))]
    if im.width > im.height:  # the other way round too
        out.append(to_b64(hash_gray(gray_of(im.transpose(Image.Transpose.ROTATE_180)))))
    return out


def main():
    args = sys.argv[1:]
    cache = args[args.index("--cache") + 1] if "--cache" in args else None
    workers = int(args[args.index("--workers") + 1]) if "--workers" in args else 8
    if cache:
        os.makedirs(cache, exist_ok=True)
    cards = json.load(open(CARDS))["cards"]
    ids_by_pic = {}
    for x in cards:
        ids_by_pic.setdefault(picture(x), []).append(f"{x['s']}_{x['n']}")
    old = {}
    if os.path.exists(SEEN):
        old = json.load(open(SEEN))
    todo = [u for u in ids_by_pic if u not in old]
    print(f"{len(ids_by_pic)} pictures, {len(todo)} new", flush=True)
    done, failed = 0, []

    def work(u):
        try:
            return u, fingerprints(fetch(u, cache))
        except Exception as e:  # noqa: BLE001
            return u, e

    with ThreadPoolExecutor(workers) as ex:
        for u, r in ex.map(work, todo):
            done += 1
            if isinstance(r, Exception):
                failed.append(u)
            else:
                old[u] = r
            if done % 500 == 0:
                print(f"  {done}/{len(todo)}", flush=True)
    by_pic = {u: old[u] for u in ids_by_pic if u in old}
    entries = [[h, ids_by_pic[u]] for u, hs in by_pic.items() for h in hs]
    json.dump({"v": 1, "bits": 512, "entries": entries}, open(OUT, "w"), separators=(",", ":"))
    json.dump(by_pic, open(SEEN, "w"), separators=(",", ":"))
    print(f"wrote {len(entries)} fingerprints for {len(by_pic)} pictures; {len(failed)} pictures failed", flush=True)
    for u in failed[:10]:
        print("  failed:", u)


if __name__ == "__main__":
    main()
