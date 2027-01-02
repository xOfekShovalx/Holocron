import json, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import build_fab as b
keep = {}
real = b.finish_prices
def spy(cards, prods, trend, usd):
    keep["p"] = [[p.get("idProduct"), p.get("name"), p.get("idExpansion"), p.get("idMetacard"), (trend.get(p.get("idProduct")) or [None])[0]] for p in prods]
    return real(cards, prods, trend, usd)
b.finish_prices = spy
seen = {}
get = b.get
def spyget(url, *a):
    d = get(url, *a)
    if url.endswith('/prices'):
        for q in d.get('results') or []:
            seen[q.get('subTypeName')] = seen.get(q.get('subTypeName'), 0) + 1
    return d
b.get = spyget
code = b.main()
print('TCGplayer price types:', seen)
json.dump(keep, open("raw.json", "w"), separators=(",", ":"))
sys.exit(code)
