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

**The Barefoot Google Calendar is the one place trip dates live.** Nobody edits
the website to change a date. The first word of a calendar entry's title decides
what the site shows:

| Calendar entry title starts | On the website |
|---|---|
| `AVAILABLE: <TRIP TYPE>` | Available (dates on offer to someone stay available: first deposit wins) |
| `HELD` | Held · deposit pending |
| `BOOKED` | Booked |
| `UNAVAILABLE`, `OFF SEASON` | not listed |
| anything else (moon phases, notes) | ignored |

How it works:

- `api/availability.js` (a Vercel function) reads the calendar through its secret
  iCal address and answers at `/api/availability` in exactly the shape of
  `assets/availability.json`. It keeps each reading for about 10 minutes, so a
  calendar change shows on the site within about 10 to 15 minutes.
- The page script (`assets/enquiry.js`) asks `/api/availability` when a page loads
  and redraws the date list and the enquiry-form tiles if they differ from what
  is built into the page. The enquiry auto-reply (`api/enquiry.js`) asks the same
  address, so the email and the site always agree.
- A booked or held entry covers the ute pickup and return days too. The site
  shows the **fishing days**, from the `Fishing days ...` line in the entry's
  notes (18–20 March for an entry that runs 17–21 March). With no such line the
  whole entry is used. An `AVAILABLE` entry is used as it stands.
- The trip type comes from the title of an `AVAILABLE` entry (RUNOFF, KAKADU,
  BYNOE, DUNDEE) and from the notes of a booked or held one (Jabiru, Kakadu,
  run-off; Bynoe, Dundee, Darwin Harbour, Vernon). If the notes name no place,
  the trip already saved for those dates is used.
- Only the year in `assets/availability.json` (`"year"`) is listed.
- **Only dates, status and trip type ever leave the function.** Client names,
  emails, phone numbers and notes are read to work out the fishing days and the
  trip type, then dropped. Nothing writes to the calendar and nothing releases a
  date: only GW does that, in the calendar.

## The saved copy

`assets/availability.json`, and the `AVAIL:LIST` / `AVAIL:PICKER` blocks built
from it on the home, run-off, fly and Bynoe/Dundee pages, are the **saved copy**:
what shows for the first instant, what search engines read, and what stays up if
the calendar cannot be read. A failed read never turns the site to "everything
open": the function uses its last good reading, then the saved copy.

To bring the saved copy up to date with the calendar (worth doing whenever you
are working in the repo anyway), run inside the website folder:

    python3 pipeline/tools/sync_availability.py .

It refuses to run unless the live site really is reading the calendar, writes the
dates into `assets/availability.json`, and rebuilds the page blocks with
`build_availability.py`. Then commit and push. Never edit those blocks by hand.

Still set by hand in `assets/availability.json`: `"year"`, `"previous_year"` and
the trip names (change them when a new season goes on sale, then run
`python3 pipeline/tools/build_availability.py .`).

## The one setting

`BAREFOOT_CAL_ICS` in Vercel (Production and Preview) holds the calendar's
"Secret address in iCal format" (Google Calendar › Settings › Barefoot Fishing
Safaris › Integrate calendar). It is a password to every client's details:
never put it in the repo, a commit message or a chat. The function only accepts
the Barefoot calendar's address. If Google's address is ever reset, paste the
new one into Vercel and redeploy.

`/api/availability?check=1` shows where the dates are coming from: `"from":
"calendar"` is healthy. Anything else carries a short `problem` code, explained
in plain words in `pipeline/tools/dates_check.py`. The weekly Site check fails,
and GitHub emails the repo owner, if the live site is not reading the calendar.

## Tests

    node pipeline/tools/test_dates.js .

checks the calendar rules above with made-up entries, and that the page script
draws exactly the HTML `build_availability.py` draws (change one, change the
other). The pre-launch audit and the weekly Site check run it wherever Node
exists; GW's Mac has none, so there it is skipped.

## Held dates

Rule: every time an invoice is sent, the calendar entry becomes `HELD (deposit
pending): ...` and those dates show as **Held · deposit pending** on the website
and in the auto-reply until the deposit lands or GW releases them.

- Deposits are checked with the **Deposit check** button on GW's jobs board. It
  reads the HELD entries and the Barefoot invoices in Xero, and its "Mark
  booked" turns a paid HELD entry into BOOKED. The website follows by itself.
- The deposit due date is in the calendar entry and on the invoice in Xero. It
  is **not** kept in `availability.json` (the file is public).
- Nothing releases a hold automatically: GW decides, in the calendar.
- If an invoice covers only part of an open block, split the calendar entry:
  the invoiced days `HELD`, the rest `AVAILABLE`. (If they overlap anyway, the
  held fishing days win and come out of the open block.)
- The summary bar is counted in days, not windows: "% booked" is booked days out
  of all days listed, "N of M days still open" is open days. A held window is
  neither. The auto-reply does the same sum, so the email and the site agree.
- Tapping a held tile on the enquiry form joins the waitlist, same as a booked one.
- **No client names** in `availability.json`, the pages, the auto-reply or a
  commit message. The JSON and this GitHub repo are public. Dates and status
  only. Client names and trip details live in the Barefoot calendar and nowhere
  else. `build_availability.py` refuses to build if a window carries any field
  other than trip, start, end, status.
- Most visitors are on a phone: look at any change to the date list, the tiles
  or the enquiry form at phone width before it goes live.

## Enquiry form

The form is on the home, run-off, fly and Bynoe/Dundee pages. Name, email and
mobile number are all required (the mobile since Nov 2026): the page checks
them, and `api/enquiry.js` refuses an enquiry without them.

Each enquirer gets an automatic reply (`autoReplyText` in `api/enquiry.js`):
greeting, the open dates per trip, the "% booked" line, the price guide (boat
only, then full package), what to send back, sign-off. Dates come from
`/api/availability` (the Barefoot calendar; the saved copy in
`assets/availability.json` if that cannot be read) and prices from
`assets/pricing.json`, both read live, so the email follows the website.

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

# Walkabout discount codes

- The Walkabout checkout (`api/walkabout-checkout.js`) sets `allow_promotion_codes`, so the
  Stripe page shows an "Add promotion code" box. Deposits for the next batch never take a code.
- Codes are made in Stripe (a coupon, then a promotion code), never in this repo.
  Who gets a code, how much it is worth and the credit rules are kept privately, not here.
- Codes come off rods only. Each rod option in `assets/walkabout-shop.json` names its own Stripe
  product (`stripe_product`, the live `prod_...` id, named in Stripe exactly as the checkout names
  the line; the test checkout has no such products, so it falls back as below). A coupon is set to apply to those products only, so
  shirts, shorts, the Expedition Kit and postage are never discounted. If a product is missing,
  the checkout still opens with the line named in the code, and codes simply don't apply.
  A new rod option needs its product made in Stripe and added to every coupon.
- A code for someone whose rod was posted before they paid carries the packing note in its
  metadata, `already_posted` (e.g. "POSTED Wed 9 Dec (M01, before payment). Do not post again.").
  The webhook writes it into the sales log's packing notes (column V), so the post run skips it.
- Stripe enforces each code's end date, its use limit and "first order only".
  It allows one code per order.
- Which code an order used is on the Stripe checkout session
  (`total_details.breakdown.discounts`, expand it). Stock and the Founding count do not change:
  they read `metadata.items`, which a code never touches.

## Walkabout refunds

A refund is done in Stripe by hand. The shop then needs one note on the
payment so the refunded rods go back on sale (the shop counts rods sold from
Stripe, and a refund on its own does not change that count).

1. Open the payment in Stripe: https://dashboard.stripe.com/payments
   (search the buyer's name or email, open the Barefoot Walkabout order).
2. Work out the amount: the price each item was paid at on that order
   (Founding or full, as shown on the payment). Postage is one flat fee per
   order, so it stays unless the whole order is refunded.
3. Click **Refund**, choose a partial amount if not the whole order, reason
   "Requested by customer", and confirm.
4. On the same payment, under **Metadata**, click **Edit metadata** and add:
   key `returned`, value = what is not being sent, in the shop's own codes,
   e.g. `rod-spin:1`, `rod-baitcast:1`, `pair:1`, `pair-spin:1`.
   Two or more: separate with commas (`rod-spin:1,pair:1`).
   The shop puts those rods back on sale within a minute.
5. Shirts or shorts: set that line on the Orders tab of the
   "Barefoot Merch Manifest" Sheet to **Cancelled** (never delete the line).
6. Email the buyer: what was refunded, the amount, and that it shows on their
   card in 5 to 10 business days.
7. Check: https://barefootfishingsafaris.com.au/api/walkabout-checkout shows
   one more rod under "left" for that kind.

The codes are the ones in the payment's checkout "items" note (e.g.
`rod-spin:1,pair:1`). A `returned` code the order does not have is ignored.

After a stocktake (rod `stock` reset to what is on the shelf, as on 18 Dec 2026),
rods already back on the shelf are counted: do NOT add `returned` for a refund
whose rod was on the shelf at that count, or it goes back on sale twice.
