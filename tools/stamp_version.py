#!/usr/bin/env python3
"""Stamps the finished site folder with the app's version, in sw.js and js/app.js.

The version is made from the content of the app files listed in sw.js (SHELL) and sw.js itself, so a deploy that only brings new
card data is not a new app version. sw.js also gets the fingerprint of every app file (first 16 hex digits of its SHA-256): a
device saves a new version only when each file it downloaded is the right one.

Stops the deploy when something doesn't add up; the version before then stays online.

Usage: python3 -I tools/stamp_version.py _site
"""
import hashlib
import json
import os
import re
import sys

MARK = '"holocron-v1"'
EMPTY = "const PRINTS = {};"


def read(site, name):
    with open(os.path.join(site, name), "rb") as f:
        return f.read()


def write(site, name, text):
    with open(os.path.join(site, name), "w", encoding="utf-8", newline="") as f:
        f.write(text)


def put(text, old, new, where):
    if text.count(old) != 1:
        sys.exit(f"{where}: expected {old} once, found it {text.count(old)} times")
    return text.replace(old, new)


def main(site):
    sw, app = read(site, "sw.js").decode(), read(site, "js/app.js").decode()
    shell = re.search(r"const SHELL = \[(.*?)\];", sw, re.S)
    names = re.findall(r'"([^"]+)"', shell.group(1)) if shell else []
    if "js/app.js" not in names:
        sys.exit("sw.js: the list of app files wasn't found")
    path = lambda n: "index.html" if n == "./" else n
    missing = [n for n in names if not os.path.isfile(os.path.join(site, path(n)))]
    if missing:
        sys.exit(f"app files missing from the site: {missing}")
    whole = hashlib.sha256(sw.encode())
    for n in names:
        whole.update(n.encode() + b"\0" + hashlib.sha256(read(site, path(n))).digest())
    version = f'"holocron-{whole.hexdigest()[:12]}"'
    write(site, "js/app.js", put(app, MARK, version, "js/app.js"))
    prints = {n: hashlib.sha256(read(site, path(n))).hexdigest()[:16] for n in names}
    sw = put(sw, MARK, version, "sw.js")
    write(site, "sw.js", put(sw, EMPTY, f"const PRINTS = {json.dumps(prints)};", "sw.js"))
    print(f"version {version}, {len(prints)} app files")


if __name__ == "__main__":
    main(sys.argv[1])
