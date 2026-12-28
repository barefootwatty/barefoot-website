# CLAUDE.md — Barefoot Fishing Safaris website

Read this first in every session on this repo. The owner is GW (Watty), a
fishing guide, not a programmer: explain plainly.

**When you need a decision from GW, interview him one question at a time.**
Each question stands on its own, because he won't scroll back up the chat: say in
plain words what it is about, show the exact words or choice, and give your
recommended answer. Keep every message short: a few lines, no big blocks of
text, no item numbers from a brief. This holds even when a brief says to ask
everything in one question.

**Whenever GW has to do anything, hand him ONE path, never a menu of options.**
Pick the best route yourself and give:
- every step, numbered, naming exactly what to click or open;
- a clickable link for every web page, and the exact folder path for every
  Mac folder (or a Terminal command that opens it);
- everything he has to copy and paste, each in its own code block, complete,
  with nothing left for him to fill in or edit.
If a step might fail, say what he'll see and what to do then, inside that step.
He should never have to ask for links or steps.

**This repo is PUBLIC.** Nothing private goes in it: no client names, no trip
details, no credentials, no internal pricing notes or commentary on other
operators. That covers files, commit messages and branch names.

## Where the website lives

- **GitHub `barefootwatty/barefoot-website`, branch `main`, is the master.**
- **Vercel serves `main` exactly as it is.** There is no build step on deploy, so
  a push to `main` is live in a minute or two. Never push to `main` without GW's
  go unless the job he gave you says to.
- Every page is plain static HTML. The generated ones are produced by the
  scripts in `pipeline/tools/` and **committed already built**.
- `pipeline/` and `.github/` never reach the live site (see `.vercelignore`).
- **Vercel:** team `barra-brain`, project `barefoot-website`. GW's Claude has a
  Vercel connector (connected 30 Nov 2026). Use it to look at deployments,
  settings and the login-protected preview links yourself, instead of sending
  GW links to check. If it says the team is not authorised, send GW the
  one-tap approval link it offers. Don't rename the team's web address: the
  Walkabout shop's Google stock link is tied to it.
- GW's Mac has a working copy at `~/Claude/Barefoot Fishing Safaris/Barefoot Website Rebuild/`
  (`site/` = this repo, plus `tools/` and `transcripts-master/`). A Drive backup
  sits in "Barefoot Fishing website build 2025 / project-backup". **This repo
  copy of the tools is the one to use and edit.** If the Mac copy differs, the
  repo wins.

## How every page is built

| Pages | Built by | Source | Command / rule |
|---|---|---|---|
| Home, run-off, Dundee/Bynoe, fly fishing, best time, about, gallery, booking terms, privacy, consulting, outdoors, four pillars, Barra Brain, tides cheat sheet, 404 | **Hand-written HTML** from the band system in `styles.css` | the page itself | Edit the page. No one-off treatments: a new layout goes into `styles.css` so other pages can reuse it. |
| Trip dates: the date list + enquiry-form tiles on home, run-off, fly, Dundee/Bynoe (`AVAIL:LIST` / `AVAIL:PICKER` blocks), and the dates in the enquiry auto-reply | **Live:** `api/availability.js` (Vercel function) reads the calendar; `assets/enquiry.js` redraws the blocks from it. **Saved copy in the pages:** `pipeline/tools/build_availability.py` | **The Barefoot Google Calendar** (entry titles start AVAILABLE, HELD or BOOKED). `assets/availability.json` is only the saved copy shown if the calendar cannot be read. | To change a date or status, change the calendar entry: the site follows in about 10 to 15 minutes, no code change. Needs `BAREFOOT_CAL_ICS` (the calendar's secret iCal address) set in Vercel, never in the repo: it is a password to client details. `/api/availability?check=1` shows the source (`from: calendar` is healthy). Refresh the saved copy with `python3 pipeline/tools/sync_availability.py .` from the repo root. **Never hand-edit those blocks.** Rules: `pipeline/README.md`. |
| Price tables on the run-off, Dundee/Bynoe and fly pages (`PRICE:TABLE` blocks), the "from" prices and search-engine price range on those pages, and the price guide in the enquiry auto-reply | `pipeline/tools/build_pricing.py` | `assets/pricing.json` | `python3 pipeline/tools/build_pricing.py .` from the repo root. **Never hand-edit those blocks or type a price into a page.** Add `--check` to see whether the pages match the file; the pre-launch audit and the weekly Site check run that too. Rules: `pipeline/README.md`. |
| Articles `media/article-*.html`, their cards on `media.html`, their sitemap rows | `pipeline/tools/build_article.py` (+ `check_places.py`) | `pipeline/articles/src/*.txt`, `placenames.txt`, `manifest.json` | Steps in `pipeline/README.md` (needs the `ROOT/{tools,articles,site}` layout). |
| Radio, podcast and video pages `media/bag-a-barra-*`, `abc-*`, `video-*`, interviews | `pipeline/tools/build_media.py` (uses `clean_transcript.py`) | raw transcripts + `episodes-all.json` in `transcripts-master/` (**Mac and Drive only, not in this repo**) | `python3 tools/build_media.py <site_dir> <episodes-all.json>` |
| Topic pages `topics/*.html` and `topics.html` | `pipeline/tools/build_topics.py` (uses `clean_transcript.py`) | the same transcripts | `python3 tools/build_topics.py <site_dir> <episodes-all.json>` |
| Weekly Bag a Barra: new episode page, `media.html` year list and counts, sitemap row | `pipeline/tools/publish_bagabarra.py` | the Omny podcast feed | **Mac only.** It transcribes on-device with `transcribe.swift` (Apple Speech, free), then commits and pushes `main`. `--dry-run` shows what's new. |
| Canonical + social-preview tags on every page | `pipeline/tools/sitemeta.py` (called by every builder), `add_social_meta.py` for hand pages | | `python3 tools/add_social_meta.py --dry-run` should say 0 pages. |
| `media.html` (the Media Centre) | Hand-written; the article and Bag a Barra scripts insert their own cards and counts | | Edit by hand outside those cards. |
| `sitemap.xml` | Added to by `build_article.py` and `publish_bagabarra.py` | | Add hand pages by hand. |
| Redirects, clean URLs, extra domains (barefootoutdoors, barefootconsulting) | `vercel.json` | | Old-site URLs and printed QR links that must keep working are listed in `pipeline/legacy-paths.txt`. |
| Enquiry form back end + auto-reply (open dates, then the price guide) | `api/enquiry.js` (Vercel function) | reads `/api/availability` (the calendar; falls back to `assets/availability.json`) and `assets/pricing.json` live | Needs `RESEND_API_KEY` set in Vercel, never in the repo. |
| Walkabout shop: prices, postage, stock, Stripe checkout | `api/walkabout-checkout.js` (Vercel function) + `assets/walkabout-shop.js` | `assets/walkabout-shop.json` for prices, postage and rod stock. **Shirt and shorts stock is read live from the Stock tab of the Google Sheet "Barefoot Merch Manifest"**, never typed here. | Needs `STRIPE_SECRET_KEY`, `WALKABOUT_STOCK_SHEET_ID`, `GOOGLE_STOCK_READER` and `GOOGLE_WORKLOAD_PROVIDER` set in Vercel, never in the repo. Only the Stripe key is a secret: there is no Google key, Vercel proves which project it is and Google lets it act as a read-only reader. The stock rule and what happens if the Sheet cannot be read are at the top of the function. `/api/walkabout-checkout?stock=check` shows whether the Sheet can be read (`from: sheet` is healthy). GitHub runs `pipeline/tools/stock_check.py` against it every 30 minutes ("Walkabout stock check") and emails the repo owner if the shop cannot read the Sheet. |
| Buyer source + sale reporting: where each Walkabout buyer came from (on the Stripe order), the thanks-page Purchase value, and the Stripe webhook that tells Meta (Conversions API), tags the buyer in Kit and writes to the Orders tab of the existing private Walkabout sales log Sheet (the same one the shipping labels and merch log read) | `assets/walkabout-source.js` (remembers the visit in the browser's storage and in this site's own `bf_src` cookie, 90 days; it reads storage, then the cookie, then this page view from memory, then the page's address, because the Facebook and Instagram apps on some iPhones keep nothing in storage), `api/_tracking.js` (shared), `api/walkabout-checkout.js` (`?order=` answer for the thanks page), `api/stripe-webhook.js` | link tags from the `/r/` short links in `vercel.json` (e.g. `/r/ig-bio`, `/r/ig/<post>`, `/r/email/<name>`, `/r/qr/<where>`, `/r/crew/<code>`) | Needs `STRIPE_WEBHOOK_SECRET`, `META_CAPI_TOKEN`, `KIT_API_KEY` (secrets) and `SALES_LOG_SHEET_ID` set in Vercel, never in the repo; a missing one is skipped. The webhook only adds: a new order gets the usual columns A to V plus where it came from in W to AB; an order already in the log (the hourly sales-log task may get there first) gets only W to AB filled. Deposits are not written there. Stripe metadata keys the labels read (`shop`, `items`, `reel_covers`, `founding`) are unchanged; the new ones are `src_first`, `src_last`, `fbc`, `fbp`, `ip`, `ua`, `meta`. `GET /api/stripe-webhook` shows which are set. Tests: `node pipeline/tools/test_tracking.js .` and `node pipeline/tools/test_source.js .` (nothing leaves the computer). The Meta pixel and the server events are both skipped for a browser that said no on the privacy page (localStorage `bf-pixel-off`). The audit behind it: `docs/tracking-audit-2026-12.md` (docs/ is kept off the live site). |
| Walkabout "your rod's in the post" email: once a day (6pm Darwin, Vercel cron, so it runs with GW's Mac asleep) the job reads the sales log Orders tab and, for each order with a tracking number in column AC and nothing in AD, puts the number on the buyer in Kit (custom field "Walkabout tracking"). A Kit automation ("Walkabout: shipped email when tracking number added") watches that field and sends the one-email sequence "Walkabout: your rod's on its way". The job then writes "Sent <date>" in AD, so no order is sent twice; an order that should never get it carries a "Not sent: ..." note in AD. | `api/walkabout-shipped.js` (uses `googleWriter` from `api/stripe-webhook.js`), `"crons"` in `vercel.json` | tracking numbers typed into column AC at the end of each post run, from the Post Office receipt | Switched on 14 Dec 2026 (`SHIPPED_EMAILS` = `on` in Vercel; anything else only counts); the cron call must carry `CRON_SECRET`. Without the secret, `GET /api/walkabout-shipped` only counts and never sends. Tests: `node pipeline/tools/test_shipped.js .` (nothing leaves the computer). |
| 2027 Bite-Time Calendar shop `/bite-time-calendar` (sales page, Location Pack tick box), `/bite-time-thanks` (downloads + live phone calendar), Stripe orders with `metadata.shop = bitetime` | `bite-time-calendar.html`, `bite-time-thanks.html`, `assets/bite-time.js`, `api/bite-time.js` (checkout, signed download links, the files), the `bitetime` path in `api/stripe-webhook.js` (Meta Purchase, Kit field `bite-time_link` + tags "Bite-Time Calendar buyer" / "Bite-Time Location Pack buyer", the "Bite-Time" tab of the sales log, and the buyer's link email through Resend, once per order) and the "Email me my link" box on `/bite-time-thanks` (`/mycalendar` goes there; POST `/api/bite-time {find}` emails the link only to the address that paid) | `assets/bite-time.json` (prices, launch end date, pack places, video id). The PDFs and phone calendars are locked in `private/bite-time/*.enc` (never served as plain files; `/private/` redirects to 404) | Needs `BITETIME_SECRET` in Vercel (never in the repo): it signs the links and unlocks the files. The link email uses `RESEND_API_KEY` (same as the enquiry form); `GET /api/stripe-webhook` shows `link_email: true` when it is set. Price switches from launch to full by itself at `calendar.launch_ends`; the page head script carries the same two dates (the test checks they match). New files: `BITETIME_SECRET=... node pipeline/tools/bite_time_files.js . <folder>`. Tests: `node pipeline/tools/test_bitetime.js .`. `GET /api/bite-time?check=1` shows whether the files open. Watty's phone video: put its YouTube id in `video_youtube_id`. **Pick your spot:** `/bite-time-calendar-daly`, `-shady-camp` and `-south-alligator` are the same shop with that spot's calendar as the main one and the other three as the add-on (`spots` in the settings, `metadata.spot` on the order; none = Darwin). They are BUILT from `bite-time-calendar.html` by `python3 pipeline/tools/build_bite_time_spots.py .`: never hand-edit them, and run it after changing the Darwin page or a price. |
| **Digital shop: every low-price download product after the calendar** (and the engine the calendar now runs on too). A new product is a settings file, its locked files, a sales page and nothing else: the checkout, signed links, the link email (from Watty, through Resend, once per order), `/download` (the thank-you page for every product, and with no order on it the "Email me my link" box that finds every digital product an email bought, the calendar included; `/mydownloads` goes there), the sales log tab, Kit tags and the Meta Purchase (its own `content_category`) all come from the engine. The skill "low-price product launch" walks the whole launch. | `api/_digital.js` (the engine: read its header first), `api/_products.js` (which product an order is; the calendar's adapter), `api/shop.js` (`/api/shop?product=<id>`, downloads at `/dl/<id>/...`), `api/bite-time.js` (the calendar, on the engine since 19 Dec 2026, its names and links unchanged), the digital path in `api/stripe-webhook.js`, `download.html`, `assets/shop.js` (sales page script) | `assets/products/<id>.json` (start from `pipeline/templates/product.json`), files in `private/products/<id>/*.enc`, sales page from `pipeline/templates/product-sales.tpl` | Needs `SHOP_SECRET` in Vercel (Production + Preview, never in the repo): each product's own secret is worked out from it, so a new product needs no new setting. Lock files: `SHOP_SECRET=... node pipeline/tools/product_files.js . <id> <folder>`. Tests: `node pipeline/tools/test_shop.js .` (also checks every real product's settings, files and sales page). `GET /api/shop?product=<id>&check=1` shows whether its files open. The sales log tab named in the settings must exist (headers as the Bite-Time tab). |
| Meta ad spend by day for GW's own sales apps (the Bite-Time Calendar sales app reads it live through the Vercel connector, so spend is never typed in) | `api/ad-spend.js` | Meta's ad results for campaigns whose name holds `match` (default "Bite-Time"), from 14 Dec 2026 | Read only. Needs `AD_SPEND_KEY` (the app sends it; without it no figures go out), `META_AD_ACCOUNT_ID`, and `META_ADS_TOKEN` (a token with ads_read; if unset the Conversions API token is tried) in Vercel, never in the repo. `&level=ad` gives one row per day per ad instead (spend, impressions, link clicks, page views, checkouts, purchases), each with the ad's `tag`: the `utm_content` a buyer from that ad carries as `t=` on the order. `&list=ads` lists every ad on now or still to start with its link tags, so a missing tag can be found without opening Ads Manager. `GET /api/ad-spend?check=1` shows whether Meta answers, with no figures. Tests: `node pipeline/tools/test_adspend.js .` (nothing leaves the computer). |
| How far people get on `/bite-time-calendar`, by Darwin day and ad tag, for the same sales app: visits, past half way, reached the order panel, Buy taps | `assets/page-stats.js` (one background note per count per page load; nothing for a browser with `bf-pixel-off`), `api/page-stats.js` (adds them up, using `googleWriter` from `api/stripe-webhook.js`) | the "Bite-Time page" tab of the private sales log Sheet, one row per day + tag, from 24 Dec 2026 | Counts only, nothing about a person. Uses `AD_SPEND_KEY`, `SALES_LOG_SHEET_ID` and the Google settings already in Vercel. `GET /api/page-stats?check=1` shows whether the tab can be read, with no figures. The tab's name and columns must stay as they are. Tests: `node pipeline/tools/test_pagestats.js .` (nothing leaves the computer). |
| Images `assets/img/*-{640,1000,1600}.{avif,jpg}` | `optimize-images.sh` (**Mac only**, uses `sips`) | `assets/raw/` (not committed) | AVIF heights must be even, or Chromium paints them blank. |
| `llms.txt`, `robots.txt` | Hand-written | | |

**The rule that keeps biting:** anything a site-wide script changes on built
pages must also go into the generator (and `sitemeta.py` for head tags), or the
next rebuild silently reverts hundreds of pages.

**Transcripts never go in this repo.** They include radio ad reads that aren't
ours to republish. Only the cleaned segment text appears on the site.
`clean_transcript.py` trims the ads and fixes the transcriber's mishearings.
A fix added there applies to every page on the next rebuild.

## Walkabout shop notes (learned the hard way, 1 Dec 2026)

- **The Walkabout wording is typed in two places:** the page's built-in HTML
  and `assets/walkabout-shop.js` (the offer heading, the note under each price,
  the button labels). Change both, or the page flashes the old words while it
  loads.
- **Build the page in its lasting state and let the script add anything
  temporary.** Then nothing needs editing when the temporary thing ends. The
  Christmas wording on `/walkabout` works this way: the page is built with the
  lasting words, and the script shows the Christmas words only until
  `christmas_order_by` in `assets/walkabout-shop.json` has passed, for a fresh
  load and for a page left open. From that second on (GW's words, 1 Dec 2026)
  the heading is "The Walkabout is still on sale.", the note under each price
  is "Every rod comes with a spare tip.", and "Orders from now on may not
  arrive before Christmas." shows in the strip at the top (beside the buy
  button), in the clock's spot under the heading and in the shipping answer.
  **8 Dec 2026 (GW): last post from Darwin is Fri 18 Dec, then nothing until
  Mon 4 Jan.** So that line is now "Order by 17 December with Express Post for
  Christmas." until `express_order_by`, then "Orders from now on post on Monday
  4 January." until `christmas_words_end` (4 Jan), when it takes itself down.
  `checkout_notes` and the thank-you page carry the same dates.
  **18 Dec 2026 (GW): GW can't post from 18 Dec, so from `express_order_by` the line is "Holiday posting:
  orders placed from 18 December go in the post on Monday 4 January."** (strip, under the heading, shipping
  answer, beside Go to checkout, thank-you page, and the Stripe checkout line, for clothing-only orders too via
  `no_rod_text`). It still takes itself down at `christmas_words_end`. Tests: `node pipeline/tools/test_newyear.js .`
  (also covers the Bite-Time price switch, which GW brought forward to 24 Dec 2026, and the Meta Purchase values).
- **Meta shop (8 Dec 2026).** `/walkabout?buy=<id>` (rod-spin, rod-baitcast, pair, kit) opens the page with that option picked; the Kit goes to its size pickers. `/api/meta-catalog` is the CSV Meta reads: it asks `/api/walkabout-checkout` the same question the page does, so price and stock never need typing; `?check=1` shows the source (`from: checkout` is healthy). Descriptions, photos, brand and category live in the `catalog` block of `assets/walkabout-shop.json`; every description sentence must be on `/walkabout` word for word. `pipeline/tools/walkabout_meta.py .` writes the Product block on walkabout.html from those settings, and its `--check` (run by the pre-launch audit) also holds `shipping-returns.html` to words already on `/walkabout`. ViewContent is sent by `walkabout-shop.js` (body `data-pixel-view`), not the page head.
- **Reel covers (8 Dec 2026).** One Barefoot baitcaster reel cover per baitcast rod, none with a spin rod. The count is worked out from each option's baitcast rods and `reel_covers` in `assets/walkabout-shop.json`; the order box, the Stripe line names, the feed and the Product block all use it, and paid sessions carry `metadata.reel_covers` (metadata.items is unchanged). Catalogue descriptions use the sentence `{reel_covers}`. The Pair card's list is built for 1 Spin + 1 Baitcast; lines marked `data-pair` show only for their choice, and `walkabout_meta.py --check` holds the `data-reel` lines to the count.
- **Refunds (8 Dec 2026).** A refund does not put a rod back on sale by itself. After refunding in Stripe, add metadata `returned` (e.g. `rod-spin:1`) to that payment; the checkout takes it off the sold count. Steps: `pipeline/README.md`, "Walkabout refunds".
- **Timed wording has two patterns.** In the settings, `checkout_notes` holds
  steps with an `until` time, then `after`. On a page, a line marked
  `data-until` is built `hidden` and the script shows it only until that time
  has passed; on the Walkabout page a line marked `data-from` is built `hidden`
  and shows only once its time has passed. The value is a time
  (`2026-12-10T23:59:59+09:30`) or, on the Walkabout page, the name of a time
  in the settings (`christmas_order_by`). The thank-you page has its own small
  copy of the `data-until` script.
- **Vercel preview links run on the test checkout**, which has no sales and
  answers `founding: true` with 100 left, so a preview shows Founding prices.
  Preview for GW with screenshots drawn from the real code, fed the live
  checkout's real GET answer: `pipeline/tools/shop_check_local.js` does that
  (and moves the browser clock past each deadline); `shop_check_live.js` checks
  the live site after a push. Both block every request that is not to the
  Barefoot site, so the Meta pixel never fires.
- Practical: this cloud container reaches barefootfishingsafaris.com.au but not
  `*.vercel.app` or `*.github.io` (use the Vercel connector for previews).
  `styles.css` sets smooth scrolling, so scroll with `behavior: 'instant'`
  before a screenshot or it comes out blank. On a phone the countdown (and,
  after `christmas_order_by`, the "Still on sale." words) takes the header
  button's place by design: the same button is in the bar at the foot.

## Checks before anything goes live

1. `python3 tools/prelaunch_audit.py` (from the `ROOT/{tools,site}` layout) must
   print PASS. Where Node exists it also runs the trip-dates tests
   (`node pipeline/tools/test_dates.js .`).
2. Look at the change at phone width (375px). Most visitors are on phones.
   Headless Chrome clamps windows to 500px, so test 375px inside an
   `<iframe style="width:375px">` wrapper.
3. After a push, compare the live files with the repo yourself: the changed
   pages and `assets/*.json` should match byte for byte. The GitHub "Site check"
   action (`.github/workflows/site-check.yml`) checks the whole live site every
   Monday, and on a push only when its own files change.

## Standing rules

- Australian English. Prices in AUD.
- Client names and trip details live in the Barefoot Google Calendar only.
  Dates on the site are Available / Held · deposit pending / Booked, nothing else.
- Brand: Barefoot only, never Angling Adventures colours or fonts. Display H1/H2
  Fraunces light, UI Montserrat, body Open Sans, Lora italic for quotes only.
  Copper Sand `#C97B47` and Ironbark Navy `#16314E`. Never Sunset Orange as a
  fill. The full brand reference is held by the Monty skill.
- Copy comes from GW or the live site. Never invent trips, prices, testimonials
  or contact details. Flag new copy for GW to approve before it ships.
- One conversion action per page: "Check dates & enquire". Everything else is a
  text link.
- Every card that links somewhere is clickable across its whole face.

## Design and build rules (moved in from the old Mac notes, 13 Nov 2026)

### Approved deviations (GW signed off: don't "fix" these)
- **Images are AVIF + JPEG fallback** via `optimize-images.sh` (widths
  1600/1000/640), not WebP. Smaller and sharper; the fallback covers old browsers.
- **One line-art fish SVG in each page hero**, beside the H1. Part of the Eleven
  hero GW approved 10 Aug 2026. Hero only: no drawn fish anywhere else.
- **H1/H2 are Fraunces 300–400**, never bold. Montserrat is UI only.
- **No npx / Node skills on GW's Mac.** Deliberate; don't stall a job trying to install them.

### Gotchas
- **AVIF:** `sips` AVIFs with odd pixel heights at 1600w paint BLANK in Chromium.
  Fix the raw source to an even-safe ratio (e.g. `sips -z 2132 3200 raw.jpg`),
  because the optimiser re-runs over all of `assets/raw/` and would undo a fix
  on the output. Eyeball AVIFs in a browser grid before shipping.
- **Kit forms:** the form `action` uses the **numeric form id**
  (Black Book = `https://app.kit.com/forms/9706760/subscriptions`), not the embed
  UID, which silently 404s. The numeric id is inside the embed JS at
  `https://barefoot-outdoors.kit.com/<uid>/index.js`. Fetch with
  `Accept: application/json` and check `status`; never confirm optimistically.

### Eleven design language (locked 10 Aug 2026, every page)
- **Hero:** eyebrow = place + coordinates ("KAKADU NT / -12.66°S, 132.48°E"),
  line-art fish beside the serif H1, quiet tracked sub-line. **No hero button**:
  the sticky section-nav carries the conversion.
- **Sticky section-nav** (`.sectionnav`, body class `has-sectionnav`) on every
  charter page: 3–4 section anchors + Enquire.
- **Buttons:** small uppercase, tracked, pill radius, copper/navy fills, slow
  700ms hover fades, no position jumps.
- **Dark-band rhythm:** vary long pages navy → eucalypt (`.navy.eucalypt`) →
  navy → charcoal (`.navy.charcoalband`). Each variant at most once per page;
  never cold grey.
- **Motion:** scroll-reveal `.rv`/`.in`, staggered ~110ms, off under
  prefers-reduced-motion and without IntersectionObserver. Don't tighten the
  observer threshold (deadlock risk; see the page script comment).
- **Breathing room:** sections pad `clamp(76px,9vw,150px)`.

### Colours, type and contrast
- Tokens: Copper Sand `#C97B47` (CTAs, highlights) · Ironbark Navy `#16314E`
  (headings, nav) · Beach Cream `#F6F1E7` (backgrounds) · Dune Sand `#E5D6C0`
  (cards, dividers) · Charcoal `#211C17` (body) · Slate `#5E6B72` (captions) ·
  Sunset Orange `#DA5A1E` (spark accent only, never a fill) · Eucalypt Sage
  `#6E8169` (carbon-positive accent, sparingly).
- Copper on navy only at large/button sizes (≈3.9:1), never body text.
  Everyday CTAs and small text: navy fill with cream/white text, or charcoal on light.
  Never orange or copper as small text on white.
- Fonts are bundled in `assets/fonts/` (Fraunces, Montserrat and Open Sans are
  variable: one file each, don't add per-weight files; Lora italic for quotes).
  H3/H4 Montserrat 600/700. UI Montserrat small tracked uppercase (.68–.74rem,
  .08–.22em). Banned: Poppins, Times, Lato, Inter, Roboto.

### Layout, imagery and logos
- Pages are built from the band system in `styles.css` (splitband, navy bands,
  gallery-3, statrow, timeline, pricecols, spectiles, logoband, marquee,
  bandphoto, bandtexture). A page that needs something new adds it to the system.
- Charter and season cards are photo-led, never text-only. Homepage season cards
  stack as full-width rows with a photo beside the copy, the whole row clickable.
- Every page is image-rich. Sections alternate white and Beach Cream; cards are
  Dune Sand or white, soft corners, gentle shadow.
- **`.bandphoto`** (`<section class="navy bandphoto">` + `<picture class="band-bg">`
  first child, scrim built in): full-bleed live-site photo, two per page at most.
  **`.bandtexture`**: same markup with a ~92% cream overlay so a real photo reads
  as faint texture.
- Photos are real Top End catches, country, people and the boat. No stock, no
  clip-art. Light scrims only where text sits.
- Logos: white wordmark on photos and dark panels, black on cream. Render web
  PNGs from the vector PDF, not the supplied ~1182px PNG. The master set and
  its map are held by the Monty skill. Never stretch or recolour; B-Corp and
  "As Seen On" marks sit separately.
- About is its own page (`about-barefoot.html`, keeps the live URL).
- **Angling Adventures is not a nav item.** It appears as a text link in the
  cross-sell strip, the home #adventures section and the footer.

### Copy and calls to action
- Page copy tracks the old live site (exported in the Mac project folder,
  `GHL-content-export/`). Allowed deltas: SEO titles/meta/schema, structural
  headings, light polish, and additions GW approved (testimonials, FAQs, spec
  tiles, cross-sell strip).
- Info-book and course material stays off charter pages: no technique sections,
  tackle specs or "what you'll learn" blocks.
- Fly anglers and lure anglers are different customers: never pitch them together
  on one page.
- No fish measurements in any headline, tagline, hero or section heading.
- Every conversion button reads **"Check dates & enquire"** and points at the
  page's enquiry band. The lead-magnet capture (Black Book etc.) appears once per
  page, in its own band near the foot. The enquiry form has one submit button,
  with call and WhatsApp beside it.
- Positioning, voice and register notes are private: they live in GW's Google
  Drive folder "Barefoot Fishing website build 2025", not here.

### SEO (every page)
- One H1, logical H2/H3. Unique title (≤60 chars) and meta description
  (≤155 chars) around real searches: barramundi fishing Darwin, Darwin fishing
  charters, fly fishing Northern Territory, guided fishing Top End.
- LocalBusiness/TouristAttraction JSON-LD. Descriptive alt on every image.
- Keep old URLs working; changed ones get a redirect in `vercel.json` and a line
  in `pipeline/legacy-paths.txt`. A printed QR link gets a line there too.

### Definition of done (before telling GW a page is finished)
1. Every link, button, form and nav item works; 375px, tablet and desktop checked.
2. Brand check: palette only, bundled fonts only, contrast rules met, no orange fills.
3. No invented content: every trip, price, testimonial and contact traces to the
   live site or something GW gave.
4. `prelaunch_audit.py` prints PASS.
5. Report to GW in plain English with clickable links.
