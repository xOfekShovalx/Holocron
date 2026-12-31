#!/usr/bin/env python3
"""A one-off measurement for the scanner in the other games (not part of the site): fingerprints every picture of one game and
tries simulated phone photos against them. Writes numbers only to study/out/<game>.json, and the fingerprints to
study/out/<game>-hashes.json (not for Magic). Usage: python3 study/study.py <game> [--limit N] [--workers N]
"""
import base64, hashlib, io, json, os, random, sys, time, urllib.request  # noqa: E401
from concurrent.futures import ThreadPoolExecutor

import numpy as np
from PIL import Image, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "tools"))
import game_pictures as G  # noqa: E402
from scanhash import EDGE, H, IH, IW, W, hash_gray, gray_of  # noqa: E402

arg = lambda k, d: type(d)(sys.argv[sys.argv.index(k) + 1]) if k in sys.argv else d
XS = {n: [EDGE + (i * IW) // n for i in range(n + 1)] for n in (16, 17)}
YS = {n: [EDGE + (j * IH) // n for j in range(n + 1)] for n in (16, 17)}


def gray(im):
    im = im.convert("RGB")
    if im.width > im.height:
        im = im.transpose(Image.Transpose.ROTATE_270)
    a = np.asarray(im.resize((W, H), Image.Resampling.BILINEAR), dtype=np.int64)
    return (299 * a[..., 0] + 587 * a[..., 1] + 114 * a[..., 2]) // 1000


def fp(g):
    """The same 512 bits as scanhash.hash_gray, as 64 bytes."""
    c = np.pad(g.cumsum(0).cumsum(1), ((1, 0), (1, 0)))
    def means(cols, rows):
        x, y = np.array(XS[cols]), np.array(YS[rows])
        s = c[np.ix_(y[1:], x[1:])] - c[np.ix_(y[:-1], x[1:])] - c[np.ix_(y[1:], x[:-1])] + c[np.ix_(y[:-1], x[:-1])]
        return s / np.outer(np.diff(y), np.diff(x))
    a, b = means(17, 16), means(16, 17)
    return np.packbits(np.concatenate([(a[:, :-1] < a[:, 1:]).ravel(), (b[:-1] < b[1:]).ravel()]))


def fetch(u):
    err = None
    for t in range(3):
        try:
            with urllib.request.urlopen(urllib.request.Request(u, headers={"User-Agent": "TheCollector/1.0"}), timeout=40) as r:
                return r.read(20_000_000)
        except Exception as e:  # noqa: BLE001
            err = e
            time.sleep(1 + t)
    raise err


def photo(im, rnd):
    """The card as a phone sees it: a bit crooked and at an angle, unevenly lit, with a glare, blurred, noisy, on a table."""
    im = im.convert("RGB")
    if im.width > im.height:
        im = im.transpose(Image.Transpose.ROTATE_270)
    w, h = 300, 419
    im = im.resize((w, h), Image.Resampling.BICUBIC)
    big = (420, 560)
    x0, y0 = 60, 70
    j = lambda: rnd.uniform(-9, 9)
    dst = [(x0 + j(), y0 + j()), (x0 + w + j(), y0 + j()), (x0 + w + j(), y0 + h + j()), (x0 + j(), y0 + h + j())]
    src = [(0, 0), (w, 0), (w, h), (0, h)]
    m = []
    for (X, Y), (u, v) in zip(dst, src):
        m += [[X, Y, 1, 0, 0, 0, -u * X, -u * Y], [0, 0, 0, X, Y, 1, -v * X, -v * Y]]
    co = np.linalg.solve(np.array(m, float), np.array([c for p in src for c in p], float))
    a = np.asarray(im.convert("RGBA").transform(big, Image.Transform.PERSPECTIVE, co, Image.Resampling.BICUBIC), float)
    al = a[..., 3:] / 255
    table = np.array([rnd.uniform(40, 220)] * 3) + np.array([rnd.uniform(-20, 20) for _ in range(3)])
    b = a[..., :3] * al + table * (1 - al)
    yy, xx = np.mgrid[0:big[1], 0:big[0]]
    t = rnd.uniform(0, 6.28)
    light = rnd.uniform(0.65, 1.1) * (1 + rnd.uniform(0, 0.3) * ((xx / big[0] - 0.5) * np.cos(t) + (yy / big[1] - 0.5) * np.sin(t)))
    b = b * light[..., None] * np.array([rnd.uniform(0.92, 1.08) for _ in range(3)])
    if rnd.random() < 0.5:
        gx, gy, s = rnd.uniform(80, 340), rnd.uniform(90, 470), rnd.uniform(25, 60)
        b += (rnd.uniform(40, 130) * np.exp(-((xx - gx) ** 2 + (yy - gy) ** 2) / (2 * s * s)))[..., None]
    o = Image.fromarray(np.clip(b, 0, 255).astype("uint8")).filter(ImageFilter.GaussianBlur(rnd.uniform(0.4, 1.8)))
    n = np.asarray(o, float) + np.random.default_rng(rnd.randrange(1 << 30)).normal(0, rnd.uniform(2, 7), (big[1], big[0], 3))
    cx, cy = sum(p[0] for p in dst) / 4 + rnd.uniform(-6, 6), sum(p[1] for p in dst) / 4 + rnd.uniform(-8, 8)
    return Image.fromarray(np.clip(n, 0, 255).astype("uint8")), (cx - w / 2, cy - h / 2, w, h)


def crops(im, box):
    x, y, w, h = box
    for k in (0.94, 1.0, 1.06):
        for dy in (-0.03, 0, 0.03):
            for dx in (-0.03, 0, 0.03):
                vw, vh = w * k, h * k
                vx, vy = x + (w - vw) / 2 + dx * w, y + (h - vh) / 2 + dy * h
                yield im.crop((round(vx), round(vy), round(vx + vw), round(vy + vh)))


def cells(im):
    """Mean colour of the top of a card, 12 x 4 squares: is a pitch colour readable there?"""
    a = np.asarray(im.convert("RGB").resize((96, 134), Image.Resampling.BOX), float)
    return [[int(v) for v in a[j * 4:(j + 1) * 4, i * 8:(i + 1) * 8].reshape(-1, 3).mean(0)] for j in range(4) for i in range(12)]


def card_of(game):
    """key -> (card number, a word that tells versions of one picture family apart)"""
    at = {"fab": 12, "onepiece": 12, "cyberpunk": 10, "lorcana": 15, "pokemon": 7, "sorcery": 12}
    data, out = G.load(game, "cards.json"), {}
    if game == "mtg":
        for i, c in enumerate(data["cards"]):
            for k in c[9]:
                out[k] = (i, c[0])
        return out
    for i, c in enumerate(data["cards"]):
        name = c[1] if game == "onepiece" else c[0]
        for r in c[at[game]]:
            keys = [f"{r[0]}~{v}" for v in r[5]] if game == "lorcana" else [f"{r[0]}-{r[1]}~{v[0]}" for v in r[5]] if game == "pokemon" else [r[0]]
            for k in keys:
                out[k] = (i, name)
    return out


def short(url):
    return hashlib.sha256(url.encode()).digest()[:6]


def main():
    game, rnd = sys.argv[1], random.Random(7)
    pics, who = G.pictures(game), card_of(game)
    urls = list(pics)
    limit = arg("--limit", 0)
    if limit:
        urls = rnd.sample(urls, min(limit, len(urls)))
    want = set(rnd.sample(range(len(urls)), min(400, len(urls))))
    t0, kept, tops, fails, size = time.time(), {}, {}, [], 0

    def work(i):
        u = urls[i]
        try:
            data = fetch(u)
            im = Image.open(io.BytesIO(data))
            im.load()
            f = [fp(gray(im))]
            if im.width > im.height:
                f.append(fp(gray(im.transpose(Image.Transpose.ROTATE_180))))
            return i, f, len(data), data if i in want else None, cells(im) if game == "fab" and im.width < im.height else None, im.size
        except Exception as e:  # noqa: BLE001
            return i, None, 0, None, None, str(e)

    rows, idx, sizes = [], [], {}
    with ThreadPoolExecutor(arg("--workers", 12)) as ex:
        for n, (i, f, b, data, top, sz) in enumerate(ex.map(work, range(len(urls)))):
            size += b
            if f is None:
                fails.append([urls[i], sz])
                continue
            sizes[str(sz)] = sizes.get(str(sz), 0) + 1
            for x in f:
                rows.append(x)
                idx.append(i)
            if data:
                kept[i] = data
            if top:
                tops[i] = top
            if n % 5000 == 4999:
                print(n + 1, round(time.time() - t0), "s", flush=True)
    took = time.time() - t0
    M = np.array(rows, dtype=np.uint8)
    # the numpy fingerprint must be the scanner's own
    im = Image.open(io.BytesIO(next(iter(kept.values()))))
    assert b"".join(w.to_bytes(4, "big") for w in hash_gray(gray_of(im))) == fp(gray(im)).tobytes()
    M64, idx = M.view(np.uint64).reshape(len(M), 8), np.array(idx)
    card = np.array([who[pics[u][0]][0] for u in urls])
    names = [who[pics[u][0]][1] for u in urls]
    dist = lambda q: np.bitwise_count(M64 ^ q).sum(1)

    res = {k: 0 for k in ("n", "card", "name", "picture", "good", "goodWrongCard", "goodWrongName", "check", "checkWrongCard", "unsure")}
    ds, wrong, near, shots = [], [], [], []
    for i in kept:
        im = Image.open(io.BytesIO(kept[i]))
        d = dist(fp(gray(im)).view(np.uint64))
        near.append(int(d[card[idx] != card[i]].min()))
        ph, box = photo(im, rnd)
        best = np.full(len(M64), 999)
        seen = [fp(gray(c)) for c in crops(ph, box)]
        shots.append(short(urls[i]) + b"".join(q.tobytes() for q in seen))
        for q in seen:
            best = np.minimum(best, dist(q.view(np.uint64)))
        order = np.argsort(best, kind="stable")[:40]
        a = idx[order[0]]
        other = next((int(best[o]) for o in order if card[idx[o]] != card[a]), 512)
        d0, gap = int(best[order[0]]), other - int(best[order[0]])
        conf = "good" if d0 <= 150 and gap >= 10 else "check" if d0 <= 170 and gap >= 5 else "unsure"
        okc, okn = card[a] == card[i], names[a] == names[i]
        res["n"] += 1
        res["card"] += int(okc)
        res["name"] += int(okn)
        res["picture"] += int(a == i)
        res[conf] += 1
        if conf == "good":
            res["goodWrongCard"] += int(not okc)
            res["goodWrongName"] += int(not okn)
        if conf == "check":
            res["checkWrongCard"] += int(not okc)
        ds.append(d0)
        if not okc:
            wrong.append([names[i], names[a], d0, gap, urls[i], urls[a]])
    # one entry per different art of a card: how many would be left?
    left = {}
    for lim in (20, 40, 60):
        n = 0
        for c in np.unique(card):
            m = M64[np.isin(idx, np.where(card == c)[0])]
            keep = []
            for q in m:
                if not keep or min(np.bitwise_count(np.array(keep) ^ q).sum(1)) > lim:
                    keep.append(q)
            n += len(keep)
        left[lim] = n
    q = lambda v: [int(x) for x in np.percentile(v, [0, 5, 25, 50, 75, 95, 100])]
    out = {"game": game, "pictures": len(urls), "fingerprints": len(M), "failed": len(fails), "failedExamples": fails[:8], "MB": round(size / 1e6), "seconds": round(took),
           "sizes": dict(sorted(sizes.items(), key=lambda x: -x[1])[:6]), "photos": res, "distance": q(ds), "nearestOtherCard": q(near), "leftPerArt": left, "wrong": wrong[:60]}
    os.makedirs(os.path.join(HERE, "out"), exist_ok=True)
    json.dump(out, open(os.path.join(HERE, "out", game + ".json"), "w"), indent=1, ensure_ascii=False)
    print(json.dumps({k: v for k, v in out.items() if k != "wrong"}, indent=1))
    if game == "mtg":  # too many for JSON: 6 bytes naming the picture (build_game_hashes.name_of), then its 64-byte fingerprint
        with open(os.path.join(HERE, "out", "mtg-hashes.bin"), "wb") as f:
            for r in sorted(short(urls[i]) + M[k].tobytes() for k, i in enumerate(idx)):
                f.write(r)
        with open(os.path.join(HERE, "out", "mtg-photos.bin"), "wb") as f:  # the test photos: the picture's name, then 27 crops
            f.write(b"".join(shots))
    else:
        json.dump({"v": 1, "bits": 512, "entries": [[base64.b64encode(M[k].tobytes()).decode(), pics[urls[i]]] for k, i in enumerate(idx)]}, open(os.path.join(HERE, "out", game + "-hashes.json"), "w"), separators=(",", ":"))
    if tops:
        pitch = {r[0]: c[1] for c in G.load("fab", "cards.json")["cards"] for r in c[12]}
        some = rnd.sample(sorted(tops), min(1500, len(tops)))
        json.dump([[pics[urls[i]][0], pitch[pics[urls[i]][0]], tops[i]] for i in some], open(os.path.join(HERE, "out", "fab-tops.json"), "w"), separators=(",", ":"))


main()
