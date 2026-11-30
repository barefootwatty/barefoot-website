#!/usr/bin/env python3
"""
Bring the SAVED COPY of the trip dates up to date with the Barefoot calendar.

    python3 pipeline/tools/sync_availability.py .      (run inside the website folder)

The live site reads the Barefoot calendar by itself (api/availability.js), so nobody has
to run this for a booking to show. It is housekeeping: assets/availability.json and the
date blocks built into the pages are what a visitor sees if the calendar cannot be read,
and what search engines read, so it is worth refreshing them whenever you are working in
this repo anyway. It:

  1. asks the live site for the calendar's dates, and stops unless they really are coming
     from the calendar (never from a fallback);
  2. writes them into assets/availability.json (dates and status only: no names exist in
     what the site hands out), keeping the year, the trip names and the note at the top;
  3. rebuilds the date blocks on the pages (build_availability.py).

Then commit and push as usual. Nothing here writes to the calendar.
"""
import json
import os
import sys
import urllib.request
from datetime import datetime, timedelta, timezone

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import build_availability  # noqa: E402

BASE = os.environ.get("SITE_CHECK_BASE", "https://barefootfishingsafaris.com.au").rstrip("/")


def get(url):
    req = urllib.request.Request(url, headers={"User-Agent": "barefoot-dates-sync/1.0", "Accept": "application/json"})
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.loads(r.read().decode("utf-8"))


def write(path, av):
    """Same layout as the file has always had: one trip and one window per line."""
    one = lambda d: "{ " + ", ".join(f"{json.dumps(k)}: {json.dumps(v, ensure_ascii=False)}" for k, v in d.items()) + " }"
    lines = ["{"]
    for key in ("_readme", "updated", "year", "previous_year"):
        lines.append(f"  {json.dumps(key)}: {json.dumps(av[key], ensure_ascii=False)},")
    lines.append('  "trips": {')
    trips = list(av["trips"].items())
    lines += [f"    {json.dumps(k)}: {one(t)}{',' if i < len(trips) - 1 else ''}" for i, (k, t) in enumerate(trips)]
    lines.append("  },")
    lines.append('  "windows": [')
    wins = av["windows"]
    lines += [f"    {one(w)}{',' if i < len(wins) - 1 else ''}" for i, w in enumerate(wins)]
    lines += ["  ]", "}", ""]
    with open(path, "w", encoding="utf-8") as f:
        f.write("\n".join(lines))


def main():
    if len(sys.argv) != 2:
        sys.exit("usage: sync_availability.py <site folder>")
    site = sys.argv[1]
    path = os.path.join(site, "assets", "availability.json")
    with open(path, encoding="utf-8") as f:
        saved = json.load(f)

    health = get(BASE + "/api/availability?check=1")
    if health.get("from") != "calendar":
        sys.exit(f"Stopped, nothing changed: the site is not reading the calendar right now "
                 f"({health.get('problem') or health.get('from')}). The saved copy was left alone.")
    live = get(BASE + "/api/availability")
    if live.get("year") != saved["year"] or set(live.get("trips", {})) != set(saved["trips"]):
        sys.exit("Stopped, nothing changed: the live site is on a different year or trip list from this folder. "
                 "Push this folder's assets/availability.json first, or pull the latest.")
    windows = [{k: w[k] for k in ("trip", "start", "end", "status")} for w in live["windows"]]

    was = {(w["trip"], w["start"], w["end"]): w["status"] for w in saved["windows"]}
    now = {(w["trip"], w["start"], w["end"]): w["status"] for w in windows}
    changes = [f"gone: {k[0]} {k[1]} to {k[2]} ({s})" for k, s in was.items() if k not in now]
    changes += [f"new: {k[0]} {k[1]} to {k[2]} ({s})" for k, s in now.items() if k not in was]
    changes += [f"{k[0]} {k[1]} to {k[2]}: {was[k]} -> {s}" for k, s in now.items() if k in was and was[k] != s]
    if not changes:
        print("The saved copy already matches the calendar. Nothing to do.")
        return

    av = dict(saved, windows=windows,
              updated=(datetime.now(timezone.utc) + timedelta(hours=9, minutes=30)).strftime("%Y-%m-%d"))
    errors = build_availability.check(av)
    if errors:
        sys.exit("Stopped, nothing changed. The dates from the site did not pass the checks:\n" + "\n".join(" - " + e for e in errors))
    write(path, av)
    print("Saved copy updated from the calendar:")
    print("\n".join(" - " + c for c in changes))
    sys.argv = [sys.argv[0], site]
    build_availability.main()
    print("Now commit and push assets/availability.json and the pages it rebuilt.")


if __name__ == "__main__":
    main()
