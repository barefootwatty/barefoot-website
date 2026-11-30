#!/usr/bin/env python3
"""
Weekly health check for barefootfishingsafaris.com.au, run by GitHub Actions
(no Mac involved). Exits 1, which makes GitHub email the repo owner, if:

  * any page in sitemap.xml does not return 200
  * any old-website URL in pipeline/legacy-paths.txt no longer lands on a live page
  * the enquiry form endpoint is down (5xx) or missing
  * the security certificate has under 10 days left (it should renew itself
    around 30 days out, so this means the renewal failed)
  * the www address, or the two holding domains, stop answering
  * the trip dates on the live site are not the ones in this repo (a deploy
    that never went through)
  * the prices on the live site are not the ones in this repo, or the price
    tables on the pages are not the ones in assets/pricing.json (the enquiry
    auto-reply quotes that file, so the email and the website would disagree)
  * the live site is not reading trip dates from the Barefoot calendar (it would
    be showing the saved copy in assets/availability.json, which goes stale), or
    the dates tests fail (pipeline/tools/test_dates.js)

Silent when everything is fine.
"""
import concurrent.futures as cf
import os
import re
import socket
import ssl
import sys
import time
import urllib.error
import urllib.request
from datetime import datetime, timezone

BASE = "https://barefootfishingsafaris.com.au"
HERE = os.path.dirname(os.path.abspath(__file__))
LEGACY = os.path.join(HERE, "..", "legacy-paths.txt")
UA = {"User-Agent": "barefoot-site-check/1.0"}
problems = []


class Follow308(urllib.request.HTTPRedirectHandler):
    """Older Pythons stop at a 308; Vercel's permanent redirects are 308s."""
    def http_error_308(self, req, fp, code, msg, headers):
        return self.http_error_302(req, fp, 307, msg, headers)


OPENER = urllib.request.build_opener(Follow308)


def get(url, method="GET", data=None, tries=3):
    last = None
    for i in range(tries):
        try:
            req = urllib.request.Request(url, data=data, method=method, headers=UA)
            with OPENER.open(req, timeout=25) as r:
                return r.status, r.geturl()
        except urllib.error.HTTPError as e:
            last = (e.code, url)
            if e.code < 500:
                return last
        except Exception as e:  # network blip
            last = (f"ERR {type(e).__name__}", url)
        time.sleep(2 * (i + 1))
    return last


def many(urls):
    """Check a batch of addresses. The host's attack protection sometimes drops
    connections from GitHub's servers partway through a run, which used to look
    like dead pages. So anything that fails on a network error (not a real
    404/500 answer) gets a second go, one at a time, after a breather."""
    with cf.ThreadPoolExecutor(4) as ex:
        results = dict(zip(urls, ex.map(lambda u: get(u), urls)))
    for wait in (60, 120, 180):
        shaky = [u for u in urls if not isinstance(results[u][0], int)]
        if not shaky:
            break
        time.sleep(wait)
        for u in shaky:
            results[u] = get(u, tries=1)
            time.sleep(1)
    return [(u, results[u]) for u in urls]


def get_patient(url, **kw):
    """One address, with the same second go after a breather."""
    r = get(url, **kw)
    for wait in (60, 120, 180):
        if isinstance(r[0], int):
            break
        time.sleep(wait)
        r = get(url, **kw)
    return r


# 1. every sitemap page is live
status, _ = get(BASE + "/sitemap.xml")
if status != 200:
    problems.append(f"sitemap.xml returned {status}")
    locs = []
else:
    xml = OPENER.open(urllib.request.Request(BASE + "/sitemap.xml", headers=UA), timeout=25).read().decode()
    locs = re.findall(r"<loc>([^<]+)</loc>", xml)
bad = [(u, r[0]) for u, r in many(locs) if r[0] != 200]
for u, s in bad[:25]:
    problems.append(f"page down: {u} -> {s}")
if len(bad) > 25:
    problems.append(f"...and {len(bad) - 25} more pages down")

# 2. old website links still land somewhere real
if os.path.exists(LEGACY):
    paths = [l.strip() for l in open(LEGACY) if l.strip() and not l.startswith("#")]
    dead = [(p, r[0]) for p, r in many([BASE + p for p in paths]) if r[0] != 200]
    for p, s in dead[:25]:
        problems.append(f"old link dead: {p.replace(BASE, '')} -> {s}")
    if len(dead) > 25:
        problems.append(f"...and {len(dead) - 25} more old links dead")

# 3. enquiry form endpoint: an empty POST must be refused politely (4xx), not crash (5xx)
s, _ = get_patient(BASE + "/api/enquiry", method="POST", data=b"{}")
if not (isinstance(s, int) and 400 <= s < 500):
    problems.append(f"enquiry form endpoint answered {s} (expected a 4xx refusal)")

# 4. certificate
def cert_days_left():
    ctx = ssl.create_default_context()
    with socket.create_connection(("barefootfishingsafaris.com.au", 443), timeout=15) as sock:
        with ctx.wrap_socket(sock, server_hostname="barefootfishingsafaris.com.au") as ss:
            exp = datetime.strptime(ss.getpeercert()["notAfter"], "%b %d %H:%M:%S %Y %Z").replace(tzinfo=timezone.utc)
    return (exp - datetime.now(timezone.utc)).days


days = None
cert_error = None
for attempt in range(4):
    try:
        days = cert_days_left()
        break
    except ssl.SSLCertVerificationError as e:  # a genuinely bad certificate: no point retrying
        cert_error = f"security certificate is not valid: {e.verify_message}"
        break
    except Exception as e:  # dropped connection: wait and try again
        cert_error = f"could not read the security certificate after 4 goes ({type(e).__name__})"
        time.sleep(30)
if days is None:
    problems.append(cert_error)
elif days < 10:
    problems.append(f"security certificate expires in {days} days and has not renewed")

# 5. the other addresses
for url in ("https://www.barefootfishingsafaris.com.au/", "https://barefootoutdoors.com.au/",
            "https://barefootconsulting.com.au/"):
    s, _ = get_patient(url)
    if s != 200:
        problems.append(f"{url} -> {s}")

# 6. the live site is serving this repo's saved copy of the trip dates. It is
# what visitors and the auto-reply fall back to if the calendar cannot be read
# (check 8), so a deploy that silently failed would leave that fallback stale.
# A push takes a minute or so to go live, so give it a few goes before calling
# it a problem.
import json
SITE_DIR = os.path.join(HERE, "..", "..")
want = json.load(open(os.path.join(SITE_DIR, "assets", "availability.json"), encoding="utf-8"))
block = re.compile(r"<!-- AVAIL:LIST.*?<!-- /AVAIL:LIST -->", re.S)
want_list = block.search(open(os.path.join(SITE_DIR, "run-off-barra-fishing.html"), encoding="utf-8").read())


def body(url):
    req = urllib.request.Request(f"{url}?check={int(time.time())}", headers=UA)
    return OPENER.open(req, timeout=25).read().decode()


dates_live = False
for attempt in range(8):
    try:
        got_list = block.search(body(BASE + "/run-off-barra-fishing"))
        if json.loads(body(BASE + "/assets/availability.json")) == want and \
                want_list and got_list and got_list.group(0) == want_list.group(0):
            dates_live = True
            break
    except Exception:
        pass
    time.sleep(20)
if not dates_live:
    problems.append("the saved trip dates on the live site do not match assets/availability.json in the repo "
                    "(the last deploy may not have gone through)")

# 7. prices. The auto-reply email reads assets/pricing.json live, and the price
# tables on the pages are built from the same file by build_pricing.py. Two
# ways they could drift apart: a price changed in the file without rebuilding
# the pages, or a deploy that never went through.
sys.path.insert(0, HERE)
import build_pricing
problems += build_pricing.out_of_step(SITE_DIR)
want_prices = json.load(open(os.path.join(SITE_DIR, "assets", "pricing.json"), encoding="utf-8"))
prices_live = False
for attempt in range(8):
    try:
        if json.loads(body(BASE + "/assets/pricing.json")) == want_prices:
            prices_live = True
            break
    except Exception:
        pass
    time.sleep(20)
if not prices_live:
    problems.append("the prices on the live site do not match assets/pricing.json in the repo "
                    "(the last deploy may not have gone through)")

# 8. trip dates. The pages and the auto-reply ask /api/availability, which reads
# the Barefoot calendar. If it cannot, they quietly show the saved copy, which
# is right on the day it was saved and wrong a booking later.
import dates_check
link_problems, link_note = dates_check.calendar_link(BASE)
test_problems, test_note = dates_check.tests(SITE_DIR)
problems += link_problems + test_problems

if problems:
    print("PROBLEMS FOUND:")
    print("\n".join(" - " + p for p in problems))
    sys.exit(1)
held = sum(1 for w in want["windows"] if w["status"] == "held")
print(f"all good: {len(locs)} pages, old links, form, certificate ({days} days left), "
      f"saved trip dates match the repo (updated {want['updated']}, {held} held), "
      f"live prices match the repo ({want_prices['season']}), {link_note}, {test_note}")
