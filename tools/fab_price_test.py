import json, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import build_fab as b
keep = {}
real = b.finish_prices
def spy(cards, prods, trend, usd):
    keep["p"] = [[p.get("idProduct"), p.get("name"), p.get("idExpansion"), p.get("idMetacard"), (trend.get(p.get("idProduct")) or [None])[0]] for p in prods]
    return real(cards, prods, trend, usd)
b.finish_prices = spy
code = b.main()
json.dump(keep, open("raw.json", "w"), separators=(",", ":"))
sys.exit(code)
