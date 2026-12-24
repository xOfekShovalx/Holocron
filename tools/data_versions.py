#!/usr/bin/env python3
"""Writes data-versions.json into the finished site folder: one fingerprint per card data file.

GitHub Pages gives every file a new date (and ETag) on each deploy, so the app can't tell from those whether a file
really changed. sw.js compares these fingerprints with its saved copies and downloads only the files that differ.

  {"files": {"mtg/cards.json": "first 16 hex digits of the file's SHA-256", ...},
   "sizes": {"mtg/cards.json": bytes gzipped, ..., "mtg/sets/": all set files together}}   (sizes are only for people to read)

Usage: python3 -I tools/data_versions.py _site
"""
import gzip
import hashlib
import json
import os
import sys

FOLDERS = ("data", "mtg", "fab", "sorcery", "onepiece", "pokemon", "cyberpunk", "lorcana")


def versions(site):
    files, sizes = {}, {}
    for folder in FOLDERS:
        for base, dirs, names in os.walk(os.path.join(site, folder)):
            dirs.sort()
            for name in sorted(names):
                if not name.endswith(".json"):
                    continue
                full = os.path.join(base, name)
                with open(full, "rb") as f:
                    body = f.read()
                path = os.path.relpath(full, site).replace(os.sep, "/")
                files[path] = hashlib.sha256(body).hexdigest()[:16]
                key = "mtg/sets/" if path.startswith("mtg/sets/") else path
                sizes[key] = sizes.get(key, 0) + len(gzip.compress(body, 6))
    return {"files": files, "sizes": sizes}


def main(site):
    out = versions(site)
    if not out["files"]:
        raise IOError("no card data files found")
    with open(os.path.join(site, "data-versions.json"), "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, separators=(",", ":"))
    print(f"{len(out['files'])} card data files; gzipped sizes: {out['sizes']}")


if __name__ == "__main__":
    main(sys.argv[1])
