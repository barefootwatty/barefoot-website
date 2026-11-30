#!/usr/bin/env python3
"""Two checks on the trip dates, shared by the pre-launch audit and the weekly Site check.

  tests(site)          runs pipeline/tools/test_dates.js: the calendar reader's rules, and that
                       the page script draws exactly what build_availability.py draws.
                       Needs Node. Where there is none (GW's Mac) it is skipped, not failed.
  calendar_link(base)  asks the live site where its dates are coming from. Healthy is
                       "calendar". Anything else means visitors are seeing the saved copy.

Run by hand from the repo root:   python3 pipeline/tools/dates_check.py
"""
import json
import os
import shutil
import subprocess
import sys
import time
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))

# What each fault code from /api/availability?check=1 means, and what puts it right.
WHY = {
    "no-calendar-address": (
        "The calendar's secret address is not set in Vercel.",
        "In Vercel, add the environment variable BAREFOOT_CAL_ICS with the Barefoot calendar's "
        "\"Secret address in iCal format\", then redeploy."),
    "address-not-a-web-address": (
        "What is saved in Vercel as the calendar address is not a web address.",
        "Paste the Barefoot calendar's \"Secret address in iCal format\" into BAREFOOT_CAL_ICS in Vercel again."),
    "address-not-ical": (
        "The address saved in Vercel is not a Google Calendar iCal address.",
        "Paste the Barefoot calendar's \"Secret address in iCal format\" into BAREFOOT_CAL_ICS in Vercel again."),
    "address-not-the-secret-one": (
        "The address saved in Vercel is the calendar's public address, not the secret one.",
        "In Google Calendar, copy \"Secret address in iCal format\" (not \"Public address\") into BAREFOOT_CAL_ICS in Vercel."),
    "address-is-for-another-calendar": (
        "The address saved in Vercel belongs to a different calendar, not \"Barefoot Fishing Safaris\".",
        "Copy the secret iCal address from the calendar named \"Barefoot Fishing Safaris\" into BAREFOOT_CAL_ICS in Vercel."),
    "calendar-address-refused": (
        "Google refused the calendar address. It has most likely been reset in Google Calendar.",
        "Copy the calendar's current \"Secret address in iCal format\" into BAREFOOT_CAL_ICS in Vercel, then redeploy."),
    "no-dates-in-calendar": (
        "The calendar was read, but no trip entries were found for the year on sale.",
        "Check the entries still start with BOOKED, HELD or AVAILABLE, and that \"year\" in assets/availability.json is the season on sale."),
    "no-bookings-in-calendar": (
        "The calendar was read, but every booking has gone from it at once, which looks like a fault.",
        "Open the Barefoot calendar and check the booked trips are still there with titles starting BOOKED or HELD."),
}
GOOGLE = (
    "Google Calendar did not answer, several times in a row.",
    "Usually nothing: it clears by itself. If this email comes again next week, ask Claude to look.")


def tests(site):
    """Returns (problems, note). problems is a list of plain lines; note says if it was skipped."""
    node = shutil.which("node")
    if not node:
        return [], "dates tests skipped (no Node on this machine)"
    try:
        r = subprocess.run([node, os.path.join(HERE, "test_dates.js"), site],
                           capture_output=True, text=True, timeout=180)
    except Exception as e:  # could not even start
        return [f"the dates tests could not run: {e}"], ""
    if r.returncode == 0:
        return [], "dates tests passed"
    failed = [line.strip()[5:] for line in r.stdout.splitlines() if line.strip().startswith("FAIL ")]
    return [f"dates test failed: {f}" for f in failed] or ["the dates tests failed: " + (r.stdout + r.stderr)[-300:]], ""


def calendar_link(base, tries=4, wait=45):
    """Returns (problems, note) for the live site's link to the Barefoot calendar."""
    url = base.rstrip("/") + "/api/availability?check=1"
    last = "no answer"
    for attempt in range(tries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "barefoot-site-check/1.0", "Accept": "application/json"})
            with urllib.request.urlopen(req, timeout=25) as r:
                d = json.loads(r.read().decode("utf-8"))
            if isinstance(d, dict) and d.get("from") == "calendar":
                return [], (f"trip dates are coming from the Barefoot calendar "
                            f"({d.get('booked')} booked, {d.get('held')} held, {d.get('open')} open)")
            last = str(d.get("problem") or d.get("from") or "no answer") if isinstance(d, dict) else "no answer"
        except Exception as e:
            last = f"no answer ({type(e).__name__})"
        if last in WHY:
            break  # a settings fault: waiting will not fix it
        if attempt < tries - 1:
            time.sleep(wait)
    what, fix = WHY.get(last, GOOGLE if last.startswith("calendar-") else (
        "The website's dates link did not answer properly.", "Ask Claude to look at /api/availability."))
    return [f"the website is NOT reading trip dates from the Barefoot calendar, so it is showing the saved copy. "
            f"{what} To fix: {fix} (code: {last})"], ""


if __name__ == "__main__":
    site = os.path.normpath(os.path.join(HERE, "..", ".."))
    problems, note = tests(site)
    print(note or "\n".join(problems))
    link_problems, link_note = calendar_link(os.environ.get("SITE_CHECK_BASE", "https://barefootfishingsafaris.com.au"))
    print(link_note or "\n".join(link_problems))
    sys.exit(1 if problems or link_problems else 0)
