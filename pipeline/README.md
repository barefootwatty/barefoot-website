# Pipeline (not part of the website)

Every script that builds a page lives in `tools/`. Which script builds which
page is mapped in `CLAUDE.md` at the repo root. Since 12 Nov 2026 that includes
the radio/topic builders (`build_media.py`, `build_topics.py`,
`clean_transcript.py`), the weekly `publish_bagabarra.py` with its Mac
transcriber `transcribe.swift`, and `add_social_meta.py`. Before that they lived
only on GW's Mac.

Everything the weekly article job needs to run without Glenn's Mac: the build
scripts, the lesson list (articles/manifest.json), the verified place-name list and
the article sources. `.vercelignore` keeps this folder off the live site.

The scripts expect the layout `ROOT/{tools,articles,site}`. In a fresh checkout:

    mkdir -p /tmp/work && cp -r pipeline/tools pipeline/articles /tmp/work/
    ln -s "$PWD" /tmp/work/site
    cd /tmp/work && python3 tools/check_places.py && python3 tools/build_article.py articles/src/<slug>.txt

Then copy any new `articles/src/*.txt` and `articles/placenames.txt` back into
`pipeline/articles/` before committing.

---

# Trip dates and availability

`assets/availability.json` is the one place trip dates live. After any change:

    python3 pipeline/tools/build_availability.py .

Run it inside the website folder (on the Mac that is the `site` folder). This is
the only copy of the script: an older `tools/build_availability.py` outside the
repo does not know about `held` and must not be used. It rewrites the `AVAIL:LIST` and `AVAIL:PICKER` blocks on the home,
run-off, fly and Bynoe/Dundee pages. Never edit those blocks by hand. Then commit
and push to `main`. Vercel serves the repo as-is, so a push to `main` is live. The
enquiry auto-reply (`api/enquiry.js`) reads the JSON live, so it follows the site.

## Held dates

Rule: every time an invoice is sent, those dates show as **Held · deposit
pending** on the website and in the auto-reply until the deposit lands or the
14-day hold lapses.

| When | Set on the window | Then |
|---|---|---|
| Invoice sent | `"status": "held"` | rebuild, push |
| Deposit paid | `"status": "booked"` | rebuild, push |
| Hold lapsed, no deposit | `"status": "open"` | rebuild, push |

- If the invoice covers only part of a listed window, split the window in two:
  the invoiced days `held`, the rest `open` (or `held` too if Watty does not want
  the leftover days sold separately).
- The deposit due date is **not** kept in `availability.json` (the old
  `held_until` field came out on 30 Nov 2026: the file is public and no page or
  email ever used it). The due date is on the invoice in Xero. Nothing releases
  a hold automatically: the build script lists every held window each time it
  runs, the held dates get checked against Xero each week, and a person decides.
- The summary bar is counted in days, not windows: "% booked" is booked days out
  of all days listed, "N of M days still open" is open days. A held window is
  neither. The auto-reply does the same sum, so the email and the site agree.
- Tapping a held tile on the enquiry form joins the waitlist, same as a booked one.
- **No client names** in `availability.json`, the pages, the auto-reply or a
  commit message. The JSON and this GitHub repo are public. Dates and status
  only. Client names and trip details live in the Barefoot calendar and nowhere
  else. The script refuses to build if a
  window carries any field other than trip, start, end, status.
- Set `"updated"` to the day of the change.
- Most visitors are on a phone: look at any change to the date list, the tiles
  or the enquiry form at phone width before it goes live.

## Enquiry form

The form is on the home, run-off, fly and Bynoe/Dundee pages. Name, email and
mobile number are all required (the mobile since Nov 2026): the page checks
them, and `api/enquiry.js` refuses an enquiry without them.

Each enquirer gets an automatic reply (`autoReplyText` in `api/enquiry.js`):
greeting, the open dates per trip, the "% booked" line, the price guide (boat
only, then full package), what to send back, sign-off. Dates come from
`assets/availability.json` and prices from `assets/pricing.json`, both read
live, so the email follows the website.

- An enquiry sent from the fly page gets the fly price table. Every other
  enquiry gets the lure table. Never both: fly anglers and lure anglers are
  different customers. The page is known from the form's `data-source`.
- Boat only comes first and the full package last, with a line saying the
  full package is aimed mainly at overseas guests, that Australian guests can
  easily sort their own meals and accommodation with Watty's guidance, and
  that Australian crews are welcome to it too (GW, 30 Nov 2026). The order and
  that line come from `assets/pricing.json` (package order, and the `suits`
  field), so the email and the pages show the same thing.
- If the price file cannot be read, the reply still goes, with dates only.
- The wording is GW's. Change a sentence only with his say-so.
- To see the exact email without sending one (a real test enquiry lands in
  GW's inbox), run this inside the website folder on the Mac:

      /System/Library/Frameworks/JavaScriptCore.framework/Versions/A/Helpers/jsc pipeline/tools/preview_autoreply.js -- . "Run-off page"

  Swap in `"Fly fishing page"` for the fly version. The top of
  `preview_autoreply.js` lists the other options.

---

# Trip prices

`assets/pricing.json` is the one place trip prices live. After any change:

    python3 pipeline/tools/build_pricing.py .

Run it inside the website folder (on the Mac that is the `site` folder). On the
run-off, Bynoe/Dundee and fly pages it rewrites the `PRICE:TABLE` block (both
packages, what each includes, the tables and the footnote), the "Price guide"
season line, the "Boat-only from … fully catered from …" line, the "From $X
AUD" spec tile and the lowPrice/highPrice range search engines read. Never
edit those by hand. Then commit and push to `main`. The enquiry auto-reply
reads the JSON live, so it follows the site.

- Two tables. `lure` is on the run-off and Bynoe/Dundee pages (groups of 4, 3
  and 2). `fly` is on the fly page (2 anglers or 1).
- Packages appear in the order the file lists them, on the pages and in the
  email: boat only, then full package. `suits` is an optional line shown under
  a package's inclusions saying who it is mainly for. The wording is GW's.
- Every figure is whole AUD dollars per person, GST included
  (`booking-terms.html`: all prices include GST). Type the figure GW gave.
  Nothing is worked out by formula, and a price is never invented or changed
  without GW.
- The script refuses to build from a file that looks wrong: a missing figure,
  a full package that is not dearer than boat only, a price that drops as the
  trip gets longer or the group gets smaller. Those are typo catchers.
- `python3 pipeline/tools/build_pricing.py . --check` changes nothing and says
  whether the pages match the file. `prelaunch_audit.py` runs the same check,
  and so does the weekly Site check, which also checks the live price file is
  the one in this repo.
- The file is public: prices, package names and what is included, nothing
  else. No costs, margins or notes on other operators. The script refuses any
  field it does not know.
- Set `"updated"` to the day of the change, and `"season"` when the price
  guide moves to a new season.
- Look at the price tables at phone width before a change goes live, and
  print the auto-reply (above) to see the email.
