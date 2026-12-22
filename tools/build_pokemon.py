#!/usr/bin/env python3
"""Builds The Collector's Pokémon TCG data from TCGdex's open card database (github.com/tcgdex/cards-database,
MIT licence), with TCGplayer dollar prices (tcgcsv.com) and Cardmarket euro prices, matched by the product numbers
TCGdex keeps for each version of a card.

Run during each site deploy (the output is not committed), after tools/tcgdex_dump.mjs has turned the database into
plain JSON:  python3 -I tools/build_pokemon.py <tcgdex-en.json> [--offline]
Writes into pokemon/:
  cards.json   the light list the Cards tab opens with:
               {"img": picture base address, "sets": [[id, name, date, serie, code, total]] newest first,
                "cards": [[name, kind, types, hp, sub, suffix, evolves from, [[set, number, rarity, mark, picture, versions], ...]]]}
               kind: P (Pokémon), T (Trainer) or E (Energy). types: energy letters, e.g. "R" or "WL" (G grass, R fire,
               W water, L lightning, P psychic, F fighting, D darkness, M metal, Y fairy, N dragon, C colourless).
               sub: the stage of a Pokémon ("Basic", "Stage1", ...), the kind of Trainer ("Item", "Supporter", ...)
               or Energy ("Normal", "Special"). suffix: "EX", "GX", "V", "VMAX", "ex"... mark: the regulation mark.
               picture: 1 when TCGdex has a picture. versions: [[code, name], ...] as the card was printed, e.g.
               [["n", "Normal"], ["r", "Reverse Holo"]]; a copy's key is "<set>-<number>~<code>".
               One card is one name with one set of attacks and abilities; its reprints are its printings.
  text.json    loaded in the background: [[abilities, attacks, effect, weakness, resistance, retreat, [illustrator per printing]]]
               in the order of cards.json. abilities [[kind, name, text]], attacks [[name, cost letters, damage, text]].
  prices.json  {"createdAt", "p": {key: euro}, "u": {key: dollars}}: Cardmarket trend (reverse holos use Cardmarket's
               foil trend) and TCGplayer market price for the matching version. Left out when not known.
The pictures stay on TCGdex's picture server (assets.tcgdex.net); nothing of them is copied here.
Pokémon and its card names and pictures are © Nintendo, Creatures, GAME FREAK and The Pokémon Company.
Standard library only.
"""
import json
import os
import re
import shutil
import sys
import time
import urllib.parse
import urllib.request

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "pokemon")
IMG = "https://assets.tcgdex.net/en/"
API = "https://api.tcgdex.net/v2/en"
TCG = "https://tcgcsv.com/tcgplayer"
TCG_CAT = 3  # "Pokemon" (English) in TCGplayer's catalogue; found again by name if it moves
CM = "https://downloads.s3.cardmarket.com/productCatalog"
CM_GAME = 6  # Pokémon on Cardmarket; checked against TCGdex's Cardmarket numbers before use
ALLOWED = {"api.tcgdex.net", "tcgcsv.com", "downloads.s3.cardmarket.com"}
UA = {"User-Agent": "TheCollector/1.0 (github.com/xOfekShovalx/Holocron)", "Accept": "application/json"}
TYPES = {"Grass": "G", "Fire": "R", "Water": "W", "Lightning": "L", "Psychic": "P", "Fighting": "F", "Darkness": "D",
         "Metal": "M", "Fairy": "Y", "Dragon": "N", "Colorless": "C"}
KINDS = {"Pokemon": "P", "Trainer": "T", "Energy": "E"}
# a version's code and name: the finish first, then how it was printed
FINISH = {"normal": ("n", "Normal"), "holo": ("h", "Holo"), "reverse": ("r", "Reverse Holo"), "lenticular": ("l", "Lenticular"), "metal": ("m", "Metal")}
STAMPS = {"1st-edition": ("1", "1st Edition"), "pre-release": ("pre", "Prerelease"), "staff": ("staff", "Staff")}
SUBTYPES = {"shadowless": ("sl", "Shadowless"), "unlimited": ("u", "Unlimited"), "1999-2000-copyright": ("c99", "1999-2000 copyright")}


def get(url, limit=100_000_000, raw=False):
    if urllib.parse.urlparse(url).hostname not in ALLOWED:
        raise ValueError(f"not an allowed host: {url}")
    req = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(req, timeout=120) as r:
        data = r.read(limit + 1)
    if len(data) > limit:
        raise IOError(f"{url} is larger than expected")
    return data if raw else json.loads(data)


def slug(s):
    return re.sub(r"[^a-z0-9]+", "-", str(s).lower()).strip("-")


def versions_of(c):
    """[(code, name, tcgplayer id, cardmarket id), ...] for one printing. A card without version details is one
    version, holo when its rarity says so."""
    tp = c.get("tp") or {}
    v = c.get("variants")
    out = []
    if isinstance(v, list) and v:
        for x in v:
            code, name = FINISH.get(x.get("type"), (slug(x.get("type") or "n")[:4] or "n", (x.get("type") or "Normal").title()))
            extra = []
            for s in x.get("stamp") or []:
                if s in STAMPS:
                    extra.append(STAMPS[s])
                elif s:
                    extra.append((slug(s)[:12], " ".join(w[:1].upper() + w[1:] for w in s.split("-"))))
            sub = x.get("subtype")
            if sub:
                extra.append(SUBTYPES.get(sub, (slug(sub)[:12], sub.replace("-", " ").capitalize())))
            if x.get("size") == "jumbo":
                extra.append(("j", "Jumbo"))
            code = ".".join([code] + [e[0] for e in extra])
            name = " ".join([e[1] for e in extra if e[1] == "1st Edition"] + [name] + [f"({e[1]})" for e in extra if e[1] != "1st Edition"])
            t = x.get("thirdParty") or {}
            out.append((code, name, t.get("tcgplayer") or tp.get("tcgplayer"), t.get("cardmarket") or tp.get("cardmarket")))
    elif isinstance(v, dict) and any(v.values()):
        for k in ("normal", "holo", "reverse"):
            if v.get(k):
                out.append((*FINISH[k], tp.get("tcgplayer"), tp.get("cardmarket")))
        if v.get("firstEdition"):
            out.append(("n.1" if v.get("normal") or not v.get("holo") else "h.1", "1st Edition " + ("Holo" if v.get("holo") and not v.get("normal") else "Normal"), tp.get("tcgplayer"), tp.get("cardmarket")))
    if not out:
        holo = "holo" in (c.get("rarity") or "").lower()
        out.append((*FINISH["holo" if holo else "normal"], tp.get("tcgplayer"), tp.get("cardmarket")))
    seen, uniq = set(), []
    for o in out:  # a code appears once per printing
        code, n = o[0], 2
        while code in seen:
            code, n = f"{o[0]}.{n}", n + 1
        seen.add(code)
        uniq.append((code, *o[1:]))
    return uniq


def num_key(local):
    m = re.match(r"([A-Za-z]*)(\d*)(.*)", local)
    return (m.group(1), int(m.group(2)) if m.group(2) else 0, m.group(3))


def build(dump, pics=None):
    """-> (sets, cards, texts, ids) where ids maps each copy key to (tcgplayer id, cardmarket id, finish)."""
    sets_by = dump["sets"]
    sets = sorted(sets_by.values(), key=lambda s: (s["released"] or "0000", s["id"]), reverse=True)
    order = {s["id"]: i for i, s in enumerate(sets)}
    groups, ids = {}, {}
    for c in sorted(dump["cards"], key=lambda c: (-order.get(c["set"], 0), num_key(c["local"]))):  # oldest printing first
        if c["set"] not in sets_by:
            continue
        abil = [[a[0], a[1], a[2]] for a in c.get("abilities") or []]
        atk = [[a[0], "".join(TYPES.get(t, "C") for t in a[1].split(",") if t), str(a[2]) if a[2] != "" else "", a[3]] for a in c.get("attacks") or []]
        effect = c.get("effect") or ""
        if c.get("item"):
            abil.append(["Poké-Item", c["item"][0], c["item"][1]])
        types = "".join(TYPES.get(t, "") for t in c.get("types") or [])
        kind = KINDS.get(c.get("category"), "P")
        sub = c.get("stage") or c.get("trainerType") or c.get("energyType") or ""
        if kind == "E":  # older sets call basic Energy "Basic", newer ones "Normal"; a basic Energy's type comes from its name
            basic = re.match(r"^(?:Basic )?(Grass|Fire|Water|Lightning|Psychic|Fighting|Darkness|Metal|Fairy) Energy$", c["name"])
            special = c.get("energyType") == "Special" or not basic
            sub = "Special" if special else "Normal"
            if not types and not special:
                m = re.match(r"^(?:Basic )?(\w+) Energy$", c["name"])
                types = TYPES.get(m.group(1), "") if m else ""
        # same name, kind and play text = the same card (reprints, alternate arts)
        ident = json.dumps([c["name"], kind, types, c.get("hp"), sub, abil, [a[:3] + [a[3]] for a in atk], effect], ensure_ascii=False)
        g = groups.get(ident)
        if g is None:
            g = groups[ident] = {"row": [c["name"], kind, types, c.get("hp"), sub, c.get("suffix") or "", c.get("evolveFrom") or "", []],
                                 "text": [abil, atk, effect, [[TYPES.get(w[0], "C"), w[1]] for w in c.get("weak") or []],
                                          [[TYPES.get(w[0], "C"), w[1]] for w in c.get("resist") or []], c.get("retreat"), []]}
        vers = versions_of(c)
        pic = 1 if pics is None or c["local"] in pics.get(c["set"], ()) else 0
        g["row"][7].append([c["set"], c["local"], c.get("rarity") if c.get("rarity") not in (None, "None") else "", c.get("mark") or "", pic, [[v[0], v[1]] for v in vers]])
        g["text"][6].append(c.get("illustrator") or "")
        for code, name, tcgp, cmid, *_ in vers:
            ids[f"{c['set']}-{c['local']}~{code}"] = (tcgp, cmid, code.split(".")[0], "1" in code.split(".")[1:])
    cards = [g["row"] for g in groups.values()]
    texts = [g["text"] for g in groups.values()]
    srows = [[s["id"], s["name"], s["released"].replace("/", "-")[:10], s.get("serie") or "", s.get("code") or "", s.get("total") or 0] for s in sets]
    return srows, cards, texts, ids


def fetch_pics(set_ids):
    """{set: {numbers with a picture}} from TCGdex's API (one request per set); None if the API can't be read."""
    out, fails = {}, 0
    for sid in set_ids:
        try:
            s = get(f"{API}/sets/{urllib.parse.quote(sid)}", 20_000_000)
            out[sid] = {c.get("localId") for c in s.get("cards") or [] if c.get("image")}
        except Exception as e:
            fails += 1
            if fails > 15 and fails > len(out):
                print(f"  TCGdex API not readable ({e}); every card is given a picture")
                return None
        time.sleep(0.05)
    print(f"  pictures: {sum(len(v) for v in out.values())} cards in {len(out)} sets have one ({fails} sets not read)")
    return out


def tcg_prices(ids):
    """{key: dollars} from TCGplayer's market prices (tcgcsv.com), for each version by its product number and finish."""
    cats = get(f"{TCG}/categories", 5_000_000).get("results") or []
    cat = TCG_CAT if any(c.get("categoryId") == TCG_CAT and (c.get("name") or "").lower().startswith("pok") for c in cats) else \
        next((c["categoryId"] for c in cats if (c.get("name") or "").lower() == "pokemon"), None)
    if cat is None:
        raise IOError("Pokémon not found in TCGplayer's categories")
    groups = get(f"{TCG}/{cat}/groups", 20_000_000).get("results") or []
    by = {}
    for g in groups:
        try:
            for q in get(f"{TCG}/{cat}/{g['groupId']}/prices", 20_000_000).get("results") or []:
                v = next((q.get(f) for f in ("marketPrice", "midPrice", "lowPrice") if isinstance(q.get(f), (int, float)) and q.get(f) > 0), None)
                if v is not None:
                    by.setdefault(q.get("productId"), {})[(q.get("subTypeName") or "").lower()] = round(v, 2)
        except Exception:
            pass
        time.sleep(0.1)
    out = {}
    for key, (tcgp, _cm, finish, first) in ids.items():
        subs = by.get(tcgp)
        if not subs:
            continue
        want = {"r": ["reverse holofoil"], "h": ["holofoil"], "n": ["normal"]}.get(finish, ["holofoil", "normal"])
        if first:
            want = [f"1st edition {w}" for w in want] + ["1st edition holofoil", "1st edition normal", "1st edition"]
        else:
            want = want + [f"unlimited {w}" for w in want]
        v = next((subs[w] for w in want if w in subs), None)
        if v is None and len(subs) == 1 and finish != "r":
            v = next(iter(subs.values()))
        if v is not None:
            out[key] = v
    print(f"  TCGplayer category {cat}: {len(groups)} groups, dollar prices for {len(out)} of {len(ids)} versions")
    return out


def cm_prices(ids):
    """({key: euro}, createdAt) from Cardmarket's price guide, by TCGdex's Cardmarket product numbers."""
    guide = get(f"{CM}/priceGuide/price_guide_{CM_GAME}.json", 80_000_000)
    rows = {q.get("idProduct"): q for q in guide.get("priceGuides") or []}
    wanted = {cm for (_t, cm, _f, _1) in ids.values() if cm}
    if len(wanted & rows.keys()) < 0.5 * len(wanted):
        raise IOError(f"Cardmarket game {CM_GAME} doesn't match TCGdex's Cardmarket numbers")
    out = {}
    for key, (_t, cm, finish, _first) in ids.items():
        q = rows.get(cm)
        if not q:
            continue
        v = q.get("trend-foil" if finish == "r" else "trend")
        if not isinstance(v, (int, float)) or v <= 0:
            v = q.get("avg-foil" if finish == "r" else "avg")
        if isinstance(v, (int, float)) and v > 0:
            out[key] = round(v, 2)
    print(f"  Cardmarket game {CM_GAME}: euro prices for {len(out)} of {len(ids)} versions")
    return out, guide.get("createdAt", "")


def legal_lists(raw):
    """TCGdex's Standard and Expanded filters, kept to short plain strings: {format: {marks, series, sets, banSets, banCards}}."""
    ok = lambda v: [x for x in (v if isinstance(v, list) else []) if isinstance(x, str) and re.fullmatch(r"[A-Za-z0-9.\-]{1,24}", x)][:2000]
    out = {}
    for f in ("standard", "expanded"):
        o = (raw or {}).get(f)
        if not isinstance(o, dict):
            continue
        inc, exc = o.get("includes") or {}, o.get("excludes") or {}
        out[f] = {"marks": ok(inc.get("regulationMark")), "series": ok(inc.get("series")), "sets": ok(inc.get("sets")),
                  "banSets": ok(exc.get("sets")), "banCards": ok(exc.get("cards"))}
    return out or None


def main(argv):
    if not argv:
        print("usage: build_pokemon.py <tcgdex-en.json> [--offline]", file=sys.stderr)
        return 2
    dump = json.load(open(argv[0], encoding="utf-8"))
    offline = "--offline" in argv
    if len(dump.get("cards") or []) < 15000:
        raise IOError(f"Pokémon data looks incomplete ({len(dump.get('cards') or [])} cards)")
    pics = None if offline else fetch_pics(list(dump["sets"]))
    sets, cards, texts, ids = build(dump, pics)
    prices = {"createdAt": "", "p": {}, "u": {}}
    if not offline:
        try:
            prices["u"] = tcg_prices(ids)
        except Exception as e:
            print(f"  TCGplayer prices skipped: {e}")
        try:
            prices["p"], prices["createdAt"] = cm_prices(ids)
        except Exception as e:
            print(f"  Cardmarket prices skipped: {e}")
    tmp = OUT + ".tmp"
    shutil.rmtree(tmp, ignore_errors=True)
    os.makedirs(tmp)
    dump_ = lambda name, obj: json.dump(obj, open(os.path.join(tmp, name), "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    dump_("cards.json", {"img": IMG, "sets": sets, "cards": cards, "legal": legal_lists(dump.get("legal"))})
    dump_("text.json", texts)
    dump_("prices.json", prices)
    shutil.rmtree(OUT, ignore_errors=True)
    os.replace(tmp, OUT)
    nprint = sum(len(c[7]) for c in cards)
    nopic = sum(1 for c in cards for p in c[7] if not p[4])
    print(f"Pokémon: {len(cards)} cards, {nprint} printings, {len(ids)} versions, {len(sets)} sets, {nopic} printings without a picture")
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main(sys.argv[1:]))
    except Exception as e:
        print(f"Pokémon data build failed: {e}", file=sys.stderr)
        sys.exit(1)
