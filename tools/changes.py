#!/usr/bin/env python3
"""Writes changes.json into the finished site folder: the recent updates for the app's "What's new" (gear menu).

Taken from the commit messages, which are written as plain sentences about what changed. The daily data runs and merges
are left out. [{"d": "2026-12-26", "t": "Cards: a Sort menu by price ..."}, ...], newest first, at most LIMIT.

Usage: python3 -I tools/changes.py _site
"""
import json
import os
import subprocess
import sys
from datetime import datetime, timedelta, timezone

try:
    from zoneinfo import ZoneInfo
    ISRAEL = ZoneInfo("Asia/Jerusalem")
except Exception:  # no time zone data: Israel standard time
    ISRAEL = timezone(timedelta(hours=2))

LIMIT = 40
SKIP = ("Daily data update", "Merge ", "Revert \"Daily")


def pick(lines, limit=LIMIT):
    """lines: 'YYYY-MM-DD<TAB>subject' newest first. Returns the entries to show."""
    out = []
    for line in lines:
        if "\t" not in line:
            continue
        d, t = line.split("\t", 1)
        t = t.strip()
        if not t or t.startswith(SKIP):
            continue
        out.append({"d": d[:10], "t": t[:300]})
        if len(out) >= limit:
            break
    return out


def israel_day(unix):
    """The day of a commit in Israel time, as YYYY-MM-DD."""
    return datetime.fromtimestamp(int(unix), ISRAEL).strftime("%Y-%m-%d")


def main(site):
    raw = subprocess.run(["git", "log", "-n", "400", "--no-merges", "--format=%ct%x09%s"],
                         capture_output=True, text=True, check=True).stdout.splitlines()
    log = [f"{israel_day(t)}\t{rest}" for t, _, rest in (line.partition("\t") for line in raw) if t.isdigit()]
    with open(os.path.join(site, "changes.json"), "w", encoding="utf-8") as f:
        json.dump(pick(log), f, ensure_ascii=False, separators=(",", ":"))


if __name__ == "__main__":
    if len(sys.argv) == 3 and sys.argv[1] == "--test":
        r = pick(["2026-12-26\tDaily data update 2026-12-26", "2026-12-26\tNew thing", "bad", "2026-12-25\tMerge x", "2026-12-24\tOlder"], 5)
        assert r == [{"d": "2026-12-26", "t": "New thing"}, {"d": "2026-12-24", "t": "Older"}], r
        assert israel_day(1798322400) == "2026-12-27"  # 2026-12-26 22:00 UTC is midnight in Israel
        assert israel_day(1798322399) == "2026-12-26"
        print("ok")
    else:
        main(sys.argv[1])
