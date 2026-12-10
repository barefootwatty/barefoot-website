# Barefoot website: marketing tracking audit and recommended setup

10 December 2026 · investigation only, nothing live was changed

**Goal (Watty's words, shortened):** market Barefoot rods (the Walkabout now,
Screen Time next) only to people who are genuinely interested, learn who buys
and who isn't ready yet, and waste less money on cold, uninterested people.

**How sure each fact is:** *certain* = checked in the code, Stripe, Kit or
Vercel today · *likely* = strong evidence, not proven · *guessing* = best
judgement, needs checking.

**What's left out on purpose:** this repo is public, so there are no sales
figures, ad spend, costs, customer names or account numbers here. Those stay
in the project's private notes.

---

## The short version

1. **The Meta Pixel is already on the Walkabout pages** (*certain*). The brief
   said there wasn't one. It sends page views, "viewed the rod", "started
   checkout" and "bought". But the "bought" signal carries **no dollar value
   and no product**, and it only fires if the buyer's browser lets it, so Meta
   can't see what a sale was worth and misses some sales.
2. **Nothing records where a buyer came from** (*certain*). Stripe orders hold
   the items, but no ad, post, email, link tag or click ID. Stripe has no
   webhook at all, so nothing tells Meta, Kit or a sales log about a sale from
   the server side. This is the biggest gap, and it's the cheapest to fix.
3. **There's no site-wide traffic counter and no consent notice**
   (*certain*). Vercel Web Analytics is off. The privacy policy mentions the
   Meta pixel in one line but not what it collects, that the data goes
   overseas, or how to opt out. No cookie notice anywhere.

---

## Part 1: What we actually have

### 1a. Every tracking script, tag and pixel on the site

Checked all 346 HTML pages in the repo on 10 Dec 2026 (*certain*).

| Page(s) | What's on it |
|---|---|
| `/walkabout` | Meta Pixel: PageView on load; ViewContent (product ids + price) once the shop has loaded; InitiateCheckout (order value, product ids, quantity) when "Go to checkout" is pressed |
| `/walkabout-thanks` | Meta Pixel: PageView, then **Purchase** (or **Lead** for a next-batch deposit). Sent once per browser tab. **No value, no product, no order id.** |
| `/walkabout-early` (redirects to `/walkabout`) | Meta Pixel PageView + ViewContent. Not reachable any more because of the redirect. |
| `/walkabout-setup`, `/walkabout-warranty`, `/shipping-returns`, home, charter pages, media, topics | **No tracking at all.** |
| 7 pages (home, newsletter, run-off, Dundee/Bynoe, fly, tides, Barra Brain) | Kit sign-up forms that post straight to Kit. No tracking script; Kit doesn't learn which page or link brought the person. |
| `/walkabout`, `/walkabout-setup`, `/media` | YouTube videos via `youtube-nocookie.com`, loaded only when Play is pressed. Built with no "player API", so the site can't tell how much of a video anyone watched. |
| Everywhere | No Google Analytics, Google Tag Manager, Google Ads tag, TikTok pixel, Microsoft Clarity, Hotjar, Plausible or Vercel Analytics script. No cookie or consent banner. |

Other checks:

- **Vercel Web Analytics: off** (*certain*: the Vercel connector answers
  "Web Analytics is not enabled for this project").
- **Meta domain verification: unknown.** There's no verification tag in the
  pages, and the domain's DNS isn't held at Vercel, so I couldn't read it from
  here. Meta no longer needs it for conversion tracking, but still recommends
  it to prove the site is yours ([Jon Loomer][loomer-aem]).
- **Google Search Console: verified** (Watty gets its reports). There's no
  Google tag in the pages, so it was verified some other way, probably DNS
  (*likely*).
- **Vercel plan:** the connector found no billing charges for the team, which
  suggests the free Hobby plan (*likely*). Worth confirming, because Vercel's
  terms keep Hobby for personal, non-commercial sites (*likely*: from Vercel's
  terms, not re-read today). It matters here because some analytics features
  need Pro.

### 1b. One purchase, traced from the ad to Stripe

| Step | What gets recorded | What's lost |
|---|---|---|
| 1. Someone taps an Instagram or Facebook ad | Meta adds `fbclid` (its click ID) to the link. Meta knows the ad. | Nothing yet |
| 2. They land on `/walkabout` | The pixel turns `fbclid` into a first-party cookie (`_fbc`) and sends PageView + ViewContent | UTM tags and the referring site are **not saved anywhere of ours**. If they land on any other page (from a post, a bio link or a QR code), nothing is recorded at all. |
| 3. They build an order and press "Go to checkout" | Pixel sends InitiateCheckout with the value | The site sends Stripe only the items, postage region and waitlist tick. **No source.** |
| 4. Stripe checkout | Stripe keeps the email, name, phone, address and items (`metadata.items`, `reel_covers`, `founding`, `barra_brain_waitlist`) | `client_reference_id` empty; `marketing_attributions` empty; no UTM, referrer or click ID (*certain*: checked the latest live orders) |
| 5. They pay and land on `/walkabout-thanks` | Pixel sends Purchase if the browser allows it | The thanks page link carries no order details, so Purchase has **no value**, no products and no event ID. Ad blockers, Safari privacy settings or closing the tab early mean **no Purchase at all**. |
| 6. After the sale | Nothing automatic: **Stripe has zero webhooks** (*certain*). No server-side message to Meta, Kit or a sales log | Meta can't learn reliably who buys; Kit's "Walkabout buyer" tag isn't applied automatically (no Zapier flow either; *likely* added in batches by hand or by Claude) |

**If they don't finish:** the checkout expires after 24 hours with **no email
kept** (`consent_collection` and `after_expiration` aren't set). Nobody can be
followed up except through Meta retargeting.

### 1c. What Kit knows

- **Account:** Kit Creator plan, about 8,000 contacts (*certain*).
- **Per subscriber:** opens and clicks on every email, tags, custom fields
  (`walkabout_rod`, `walkabout_delivery`, phone, last name, original tags), and
  which form they joined through (*certain*).
- **Rod-relevant tags:** "Walkabout buyer", "Walkabout: opened a launch
  email", "Walkabout: welcome sent", "Barra Brain Waitlist" (*certain*).
- **Automations:** one, "Walkabout: welcome each new buyer", runs when the
  buyer tag is added (*certain*).
- **Segments:** none (*certain*).
- **Site visits aren't linked to subscribers** (*certain*): no Kit script on
  the site, and the Walkabout page has no Kit form.
- **"Opened" is a weak signal.** Apple Mail opens emails on its own to load
  pictures, so many "opens" aren't real. Clicks are the trustworthy signal
  (*likely*: widely reported since 2021).
- **Syncing Kit to Meta audiences** needs Kit's Creator Pro plan, and it syncs
  segments, not tags ([Kit help][kit-fb]). A monthly CSV upload to Meta does
  the same job for free.

### 1d. Privacy policy vs what's collected

The live privacy policy (updated Nov 2026) says no trackers anywhere but the
Walkabout pages, which **use the Meta pixel to measure our ads**.

What's true but missing (*certain* for the gaps; the law is summarised in
Part 2g):

- It doesn't say **what** the pixel sends (pages viewed, products, order
  values, a browser ID, and Meta's own cookies).
- It doesn't say the data **goes overseas** to Meta.
- It gives **no way to opt out** on the site.
- It doesn't mention **Stripe** (payments, address, phone), **warranty
  registrations** (name, email, phone, rod, purchase ID), or the buyer tag in
  Kit.
- **Nothing about children**, though rod registrations will include kids.
- Once we add server-side sending and source capture (Part 3), it must say so.

### 1e. Audit table

| Tool | Installed? | Working? | What it captures | Gap |
|---|---|---|---|---|
| Meta Pixel (browser) | Yes, Walkabout pages only | Yes | Views, product views, checkout starts, purchases, deposits | Purchase has no value, products or event ID; blocked browsers send nothing; nothing on other pages; no advanced matching |
| Meta Conversions API (server) | No | – | – | No server-side sales to Meta, so blocked browsers' sales are missed |
| Meta domain verification | Unknown | Unknown | – | Check in Meta Business Settings |
| Meta catalogue feed (`/api/meta-catalog`) | Yes | Yes | Products, price, stock | Product links carry no tags, so shop taps look like plain Meta traffic |
| Vercel Web Analytics | No | – | – | No visits, sources or top pages anywhere |
| Google Analytics 4 / Google Ads tag | No | – | – | Fine for now: no Google ads running |
| Google Search Console | Yes | Yes | Google searches, clicks, rankings | None |
| Stripe Checkout | Yes | Yes | Buyer details, items, postage | No source, no click IDs, no `client_reference_id`, no webhook |
| Stripe cart recovery | No | – | – | Expired checkouts keep no email |
| Kit | Yes | Yes | Email opens and clicks, tags, form source | Buyer tag not automatic; no segments; doesn't know site visits; no UTM tags on email links (*likely*, check broadcasts) |
| Warranty form (`/api/warranty`) | Yes | Yes | Owner, email, phone, rod, purchase ID, by email to Watty | Not added to Kit or a list; no age question; nothing about kids |
| YouTube explainer video | Yes | Plays | YouTube Studio watch time (whole video, not per person) | Site can't tell who watched half of it |
| Consent or cookie notice | No | – | – | No notice at or before the pixel loads |
| UTM link standard | No | – | – | Posts, bio links, emails and QR codes untagged |

---

## Part 2: The world-class options

Each option: what it is in plain words, pros, cons, cost and effort for a
one-man business.

### 2a. Meta Pixel plus Conversions API (CAPI)

*CAPI means our server (Vercel) tells Meta about a sale directly, as well as
the browser.*

- **How it's done properly:** the browser pixel and the server both send the
  same event with the same **event ID** (we'd use the Stripe checkout ID).
  Meta keeps the first one it gets and drops the copy, as long as they arrive
  within 48 hours ([Meta: deduplication][meta-dedup]). Send the `_fbp` and
  `_fbc` browser IDs and a scrambled (hashed) email and phone with server
  events so Meta can match them to a person ([Meta: best practices][meta-bp]).
- **Where it comes from here:** a Stripe webhook (Stripe calls our Vercel
  function the moment a payment succeeds) sends Purchase with the real value
  and products. The thanks page sends the same Purchase from the browser with
  the same ID.
- **Aggregated Event Measurement:** Meta dropped the old 8-event limit and the
  ranking of events. No set-up needed now ([Jon Loomer][loomer-aem]).
- **Domain verification:** not needed for tracking any more; still worth
  doing for link ownership. Five minutes with a DNS record or a meta tag.
- **Pros:** Meta sees every sale with its value, so it can find more people
  like real buyers and stop spending on the wrong ones. Survives ad blockers.
- **Cons:** a few hours of build; needs an access token from Meta Events
  Manager (a password, kept in Vercel, never in the repo).
- **Cost:** free. **Effort:** about one day to build and test.

### 2b. Google: GA4 and Google Ads conversions

*GA4 is Google's free website analytics. Google Ads conversion tracking
reports sales back to Google's ads.*

- **Pros:** free, powerful, joins up with Search Console and Merchant Center.
- **Cons:** heavy for a one-man band; sets cookies, so a consent notice
  matters more; data goes to Google; reports are hard to read.
- **Advice:** not now. Barefoot doesn't run Google ads; the plan is free
  Merchant Center listings first. Add the Google Ads tag (with
  server-confirmed sales from the same Stripe webhook) only if paid Google ads
  start. Tag Merchant Center product links with UTMs so those sales show up in
  our own source capture anyway.
- **Cost:** free. **Effort:** half a day when needed.

### 2c. Lighter, privacy-friendly analytics

| Tool | What you get | Cost | Notes |
|---|---|---|---|
| **Vercel Web Analytics** | Visits, top pages, where visitors came from (referrers), countries, devices. No cookies. | Free on Hobby (50,000 events a month, 1 month history, no custom events, no UTM reports). Pro: US$0.03 per 1,000 events; UTM reports need the US$10/month Web Analytics Plus add-on ([Vercel][vercel-wa]) | One switch and one line in each page. Already our host. |
| **Plausible** | Visits, sources, UTMs, goals; funnels and revenue on its Business plan | Starter roughly US$9/month (*likely*, from third-party price lists); funnels and revenue need Business ([Plausible plans][plausible]) | Cookie-free, Australian-friendly; another login and bill. |
| **GA4** | Everything | Free | See 2b. |

**Advice:** turn on Vercel Web Analytics (free) for visits and referrers. Let
our own source capture (2d) answer the money question: which link led to which
sale. That avoids a second paid tool.

### 2d. Source capture: knowing which link led to the sale

*UTM tags are labels added to the end of a link, like
`?utm_source=instagram&utm_medium=bio`. They don't change the page; they just
say where the click came from.*

**The UTM standard (one rule for every link Watty shares):**

| Where | utm_source | utm_medium | utm_campaign | utm_content |
|---|---|---|---|---|
| Instagram bio | instagram | bio | walkabout | (blank) |
| Instagram post or reel | instagram | organic | walkabout | short post name, e.g. `reel-tip-snap` |
| Facebook post | facebook | organic | walkabout | short post name |
| Meta ads | facebook | paid | `{{campaign.name}}` | `{{ad.name}}` (Meta fills these in automatically) |
| Kit email | kit | email | broadcast name | which link, e.g. `button` |
| QR code on a card or sticker | qr | print | where it's printed, e.g. `warranty-card` | (blank) |
| Ambassador or crew link | ambassador | referral | walkabout | the ambassador's code |
| Promo code in a post | (the post's own source) | | | the code is captured by Stripe anyway |
| Google Merchant Center | google | shopping | walkabout | (blank) |

To make this painless: a short link for each (e.g. `/r/ig-bio`) set in
`vercel.json`, so Watty never types a long link. A list of the short links
lives in a Google Sheet.

**What the site saves:**

- **First touch** (the very first visit) and **last touch** (the visit that
  led to checkout): UTM tags, the referring site, `fbclid`/`gclid`, the
  landing page and the date. Kept in the visitor's own browser for 90 days on
  every page, not just Walkabout ones.
- At checkout, these go into the Stripe order (`metadata`, under 500
  characters each) and `client_reference_id`.
- The Stripe webhook copies each paid order into a **Walkabout sales log**
  (a Google Sheet): date, items, total, first-touch source, last-touch source,
  code used. One row per sale, no card details.
- **Discount, ambassador and mates codes** are already planned as Stripe
  promotion codes; the code used is on every order, so a code is a source.
- **Cost:** free. **Effort:** about half a day.

### 2e. Intent signals: telling genuine interest from tyre-kickers

| Signal | Where it's measured | How |
|---|---|---|
| Watched half the explainer video | Site (pixel) + Meta (for the same video posted on Facebook/Instagram) | Add YouTube's player API to the video and send a custom pixel event at 50% and 90%. Meta also builds "watched 50% / ThruPlay" audiences from the video posted as an ad or post. |
| Viewed the sales page twice or more | Meta | Custom audience: ViewContent, frequency 2+ in 30 days |
| Started checkout but didn't buy | Meta + Stripe | Already possible: InitiateCheckout minus Purchase |
| Opened or clicked rod emails | Kit | Segment: clicked any Walkabout email in 90 days (clicks, not opens) |
| Tapped product tags on Instagram / viewed the shop | Meta | Shop and Instagram engagement audiences |
| Registered a rod | Warranty form | Owner, not a prospect: excluded from buy-now ads, seeds lookalikes (adults only) |
| Used a crew bring-a-mate code | Stripe | Buyer; the referring ambassador is a proven advocate |

**A simple interest score (points over 30 days):**

| Action | Points |
|---|---|
| Visited `/walkabout` | 1 |
| Visited it again (2+ visits) | 2 |
| Clicked a rod email | 2 |
| Engaged with an Instagram product tag or the shop | 2 |
| Watched half the explainer video | 3 |
| Started checkout | 4 |

- **Hot = 6+**, **Warm = 3 to 5**, **Cold = 0 to 2**. Buyers leave the score
  and go to "owners".
- Honest caveat: the score lives in two places, Meta (for ads) and Kit (for
  email). They can only be joined for one person if that person gives us their
  email. In practice the score is built as Meta audiences and a Kit segment,
  each using the same rules.

### 2f. Ad targeting built on those signals

- **Hot retargeting** (checkout started, no purchase, 30 days): already
  running for the Christmas nudge. Keep it as an always-on small budget.
- **Warm retargeting** (video 50%+, 2+ page views, Instagram engagers,
  product tag taps, email clickers via a monthly upload): the explainer video
  and Watty-to-camera ads.
- **Exclude buyers everywhere:** Purchase in 180 days, plus a monthly upload
  of buyer emails (the buyer tag from Kit). Stops paying to show rods to
  people who own them. Move owners to Screen Time and accessory ads later.
- **Lookalikes:** Australia 1%, seeded from buyers plus adult registered
  owners. Meta needs at least 100 people in the seed; buyers alone get close.
- **Suppress the uninterested:** prospecting ads aimed at people who watched
  under 3 seconds or never engaged in 60 days can't be excluded directly, but
  shifting budget from broad to warm and lookalike, and capping broad, does
  the same job.
- **Under-16s:** never target them. Australia's social media minimum age (16)
  has applied since 10 Dec 2025; Meta already restricts ad targeting for
  teens to age and location.

### 2g. Stripe abandoned-cart recovery with a consent tick

- Stripe's own consent box and no-code recovery emails are US-only (*likely*:
  per our earlier check; project notes).
- Stripe's documentation says that if **we** collect the email and consent
  before checkout, we can skip Stripe's box ([Stripe: abandoned
  carts][stripe-carts]).
- **Build:** an optional email field and an un-ticked box on `/walkabout`
  ("Email me a link to my order if I don't finish"), pass the email to
  Stripe, turn on `after_expiration.recovery`, and on the
  `checkout.session.expired` webhook send one email via Resend with Stripe's
  recovery link (valid 30 days). One email per person, ever.
- **Why the tick:** Australia's Spam Act needs consent before sending a
  commercial email; a cart reminder counts (*likely*).
- **Cost:** free. **Effort:** about half a day after the webhook exists.

### 2h. Australian rules

- **Privacy Act and the Australian Privacy Principles (APPs).** Businesses
  under $3 million turnover are mostly exempt, and that exemption is still law
  on 10 Dec 2026. Removing it is only an exposure draft, with no start date
  ([NGN][ngn]; [Rulesmate][rulesmate]). Whether Barefoot is under $3 million
  is Watty's call (*guessing*: probably).
- **Even so, follow the APPs.** The statutory tort for serious invasions of
  privacy (since 10 June 2025) applies to every business, exempt or not
  ([NGN][ngn]); the law is moving towards covering small business; and
  customers expect it.
- **The OAIC's guidance on tracking pixels** ([OAIC][oaic]) says:
  - the privacy policy should clearly say a pixel is used, what it collects
    and why;
  - tell people at or before collection, for example with a notice or banner
    linking to the policy;
  - give a simple way to opt out of targeted advertising (APP 7);
  - keep sensitive information away from pixels (not an issue for fishing
    rods).
- **Overseas disclosure (APP 8):** say in the policy that Meta and Stripe
  hold data overseas.
- **New today (10 Dec 2026):** privacy policies must describe automated
  decisions that significantly affect people. Ad targeting isn't that kind of
  decision, so nothing changes for Barefoot (*likely*).
- **Children:** the OAIC's Children's Online Privacy Code is still being
  written ([Rulesmate][rulesmate]). Sensible now:
  - the warranty form asks whether the owner is under 16, and if so a parent
    or guardian registers and gives the email;
  - children's details never go to Meta audiences, lookalikes or the
    marketing list;
  - kids' registrations stay in the warranty record only.

---

## Part 3: The recommended setup (in build order)

Every step is built on a preview first, checked, and only goes live on
Watty's "go".

| # | Step | What it does for Watty | Cost | Build time | Watty has to |
|---|---|---|---|---|---|
| 1 | **Source capture + UTM short links** | Every order in Stripe says where the buyer came from: which ad, post, email, QR code or ambassador | Free | Half a day | Use the short links when posting (a one-page cheat sheet) |
| 2 | **Fix the Purchase signal** | Meta sees the real dollar value and which rods sold, so it learns what a good buyer looks like | Free | 2 hours | Nothing |
| 3 | **Stripe webhook → Meta CAPI + sales log + Kit buyer tag** | Every sale reaches Meta even through ad blockers; a Google Sheet logs each sale with its source; buyers are tagged in Kit instantly (welcome email on time, excluded from ads) | Free | 1 day | Approve one Stripe setting (the webhook) and one Meta step (make the access token), both done together in the browser |
| 4 | **Privacy policy update + small opt-out notice** on Walkabout pages | Meets OAIC guidance; a "No thanks" switches the pixel off for that person | Free | 2 hours | Read and approve the new wording |
| 5 | **Warranty form: under-16 question** | Kids registered by a parent; kids kept out of marketing | Free | 1 hour | Approve the wording |
| 6 | **Explainer video watch signal** | "Watched half the video" becomes an audience you can advertise to | Free | 2 hours | Nothing |
| 7 | **Vercel Web Analytics on** | Visits, top pages and referrers for the whole site | Free (Hobby) | 30 minutes | Nothing (and confirm the Vercel plan question below) |
| 8 | **Meta audiences + Kit segment** | Hot, Warm, Owners (excluded) and a buyer lookalike, ready for ads; a Kit "rod-interested" segment | Free | 2 hours | Nothing; ad changes still need his go before publishing |
| 9 | **Cart recovery email with consent tick** | People who start but don't finish get one friendly reminder with their order link | Free | Half a day | Approve the wording and the new box on the page |
| 10 | **Meta domain verification** | Confirms barefootfishingsafaris.com.au belongs to Barefoot in Meta | Free | 15 minutes | Approve adding the tag |

Total: about four working days of building, no new paid tools.

### What Watty sees each week

One Monday note from Pepper (a Claude Doc, with the link to the sales log),
five numbers:

1. **Sales and dollars by source** (Meta ads, Instagram, Facebook, email,
   ambassadors and codes, unknown).
2. **Cost per sale from Meta ads** (ad spend ÷ sales Stripe says came from
   Meta).
3. **Checkouts started vs finished**, and how many reminders brought someone
   back.
4. **Hot and Warm audience sizes** (are they growing?).
5. **Half-video watchers** this week.

Where: the **Walkabout sales log** Google Sheet for the detail, Meta Ads
Manager for spend, the Monday note for the summary.

### Needs Watty's yes before building

- **Steps 1 to 3 together** change the checkout code and add a Stripe webhook
  and a Meta access token. No new paid tool.
- **Steps 4 and 5:** privacy policy wording, the opt-out notice, the warranty
  form question.
- **Step 9:** the email-and-tick box on `/walkabout`.
- **Steps 8 and 10:** Meta settings (audiences, domain tag).
- **Not recommended now:** Kit Creator Pro, Plausible, GA4. Revisit if paid
  Google ads start.
- **Separate question:** whether the Vercel team is on the free Hobby plan,
  and whether to move to Pro (US$20 a month) because the site sells
  products.

---

## Sources

- [Meta: handling duplicate pixel and Conversions API events][meta-dedup]
- [Meta: Conversions API best practices][meta-bp]
- [Jon Loomer: changes to Aggregated Event Measurement][loomer-aem]
- [Vercel: Web Analytics pricing][vercel-wa]
- [Vercel: Hobby plan][vercel-hobby]
- [Plausible: subscription plans][plausible]
- [Kit: Facebook custom audiences][kit-fb]
- [Stripe: recover abandoned carts][stripe-carts]
- [OAIC: tracking pixels and privacy obligations][oaic]
- [NGN: Privacy Act, 10 December 2026, what actually changes][ngn]
- [Rulesmate: second tranche of Privacy Act reforms][rulesmate]

[meta-dedup]: https://developers.facebook.com/docs/marketing-api/conversions-api/deduplicate-pixel-and-server-events
[meta-bp]: https://developers.facebook.com/docs/marketing-api/conversions-api/best-practices
[loomer-aem]: https://www.jonloomer.com/meta-announces-big-changes-to-website-conversion-campaigns/
[vercel-wa]: https://vercel.com/docs/analytics/limits-and-pricing
[vercel-hobby]: https://vercel.com/docs/plans/hobby
[plausible]: https://plausible.io/docs/subscription-plans
[kit-fb]: https://help.kit.com/en/articles/3437320-facebook-custom-audiences
[stripe-carts]: https://docs.stripe.com/payments/checkout/abandoned-carts
[oaic]: https://www.oaic.gov.au/privacy/privacy-guidance-for-organisations-and-government-agencies/organisations/tracking-pixels-and-privacy-obligations
[ngn]: https://ngn.au/insights/privacy-act-10-december-2026/
[rulesmate]: https://rulesmate.com.au/insights/privacy-act-second-tranche-reforms-2026-outlook
