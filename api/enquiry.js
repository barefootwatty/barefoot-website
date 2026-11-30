// Enquiry handler — runs on Vercel, on Watty's own domain.
//
// WHY THIS EXISTS: the enquiry form used to be a mailto: link, which opens the
// visitor's own email app. On a phone that usually works. On a desktop with no
// mail client set up, the click does nothing at all and the enquiry is lost
// silently — you never even know someone tried. This posts the enquiry to the
// server instead, so it always lands.
//
// SETUP (one environment variable, set in the Vercel dashboard):
//   RESEND_API_KEY   an API key from resend.com
// Optional overrides:
//   ENQUIRY_TO       where enquiries go       (default glenn@barefootfishingsafaris.com.au)
//   ENQUIRY_FROM     the From address         (default glenn@barefootfishingsafaris.com.au)
//
// The From address only matters for deliverability — Reply-To is always set to
// the person enquiring, so hitting reply in Gmail answers the customer.
//
// Each enquirer also gets an automatic reply listing the open dates (plus one
// line per trip for any dates held on an unpaid deposit), then the price guide
// (boat only first, full package last). Dates come from /api/availability (the Barefoot
// calendar, or the saved copy in assets/availability.json if that can't be read) and
// prices from assets/pricing.json, the same two sources the pages use.
// That needs the From address on a domain verified in Resend — the Barefoot domain
// was verified 25 Oct 2026 (records resend._domainkey, send, rsend in GoDaddy).
// If those records are ever removed, every send here fails, Watty's included.

const TO = process.env.ENQUIRY_TO || "glenn@barefootfishingsafaris.com.au";
const FROM = process.env.ENQUIRY_FROM || "Watty at Barefoot <glenn@barefootfishingsafaris.com.au>";

const FIELDS = ["name", "email", "phone", "size", "when", "days", "message"];
const LABELS = {
  name: "Name",
  email: "Email",
  phone: "Mobile",
  size: "Group size",
  when: "Time of year",
  days: "Days fishing",
  message: "Notes",
};

const SITE = "https://barefootfishingsafaris.com.au";
const MONTHS = ["January", "February", "March", "April", "May", "June", "July",
  "August", "September", "October", "November", "December"];

function range(w) {
  const [, am, ad] = w.start.split("-").map(Number);
  const [, bm, bd] = w.end.split("-").map(Number);
  return am === bm ? `${ad}–${bd} ${MONTHS[bm - 1]}` : `${ad} ${MONTHS[am - 1]} – ${bd} ${MONTHS[bm - 1]}`;
}

// The dates come from /api/availability, the same place the pages ask: the
// Barefoot calendar, in the shape of assets/availability.json. If that can't be
// had, the saved copy in assets/availability.json is used instead, so the
// auto-reply can never disagree with the website.
async function availability(host) {
  try {
    const live = await fetch(`https://${host}/api/availability`);
    if (live.ok) {
      const av = await live.json();
      if (av && av.trips && Array.isArray(av.windows) && av.windows.length) return av;
    }
  } catch (err) {
    console.error("Auto-reply: live dates not used, saved copy instead:", err && err.message);
  }
  const r = await fetch(`https://${host}/assets/availability.json`);
  if (!r.ok) throw new Error(`availability.json ${r.status}`);
  return r.json();
}

async function openDatesText(host) {
  const av = await availability(host);
  const today = new Date().toISOString().slice(0, 10);
  const live = av.windows.filter((w) => w.end >= today);
  // Counted in days, not windows, the same way the pages do it
  // (pipeline/tools/build_availability.py), so the email and the site agree.
  const days = (w) => Math.round((Date.parse(w.end) - Date.parse(w.start)) / 86400000) + 1;
  const sum = (list) => list.reduce((n, w) => n + days(w), 0);
  const total = sum(live);
  const pct = total ? Math.round((100 * sum(live.filter((w) => w.status === "booked"))) / total) : 0;
  const blocks = Object.entries(av.trips).map(([key, t]) => {
    const open = live.filter((w) => w.trip === key && w.status === "open");
    // Held = invoice sent, deposit not yet paid. Never listed as open; one
    // line under the open dates so nobody is surprised if it comes free.
    const held = live.filter((w) => w.trip === key && w.status === "held");
    const none = held.length ? "  • Nothing open right now — ask about the waitlist" : "  • All booked — ask about the waitlist";
    const rows = open.length ? open.map((w) => `  • ${range(w)} ${w.start.slice(0, 4)}`).join("\n") : none;
    const heldRow = held.length
      ? `\n  • Held, deposit pending: ${held.map((w) => `${range(w)} ${w.start.slice(0, 4)}`).join(", ")} — ask to go on the waitlist`
      : "";
    return `${t.name} · ${t.place}\n${rows}${heldRow}\n  ${SITE}/${t.page}`;
  });
  return { text: blocks.join("\n\n"), pct, year: av.year };
}

const money = (n) => "$" + String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ",");

// The prices come from the same file the price tables on the pages are built
// from (pipeline/tools/build_pricing.py), fetched live, so the auto-reply can
// never quote a figure the website doesn't.
//
// Fly anglers and lure anglers are different customers with different tables,
// and are never pitched together: an enquiry sent from the fly page gets the
// fly table, every other enquiry gets the lure one. Never both.
//
// Packages come in the order the file lists them (boat only first, full
// package last, GW 30 Nov 2026), each with its "suits" line if it has one: the
// same order and the same words as the pages.
//
// Plain text, read mostly on phones: one short line per row, the prices
// across it in the order given above the first row. No padded columns
// (mail apps use proportional fonts, so they would not line up anyway).
async function priceGuideText(host, source) {
  const r = await fetch(`https://${host}/assets/pricing.json`);
  if (!r.ok) throw new Error(`pricing.json ${r.status}`);
  const pr = await r.json();
  const t = pr.tables[/fly/i.test(source) ? "fly" : "lure"];
  const blocks = t.packages.map((p) => {
    const lines = [p.name.toUpperCase(), p.note, ...p.includes.map((i) => `  • ${i}`), "",
      ...(p.suits ? [p.suits, ""] : []),
      "Per person, in this order:", t.columns.join(" / ")];
    let days = null;
    for (const row of p.rows) {
      if (row.days !== days) {
        days = row.days;
        const popular = p.rows.some((x) => x.days === days && x.most_booked);
        lines.push("", `${days} days fishing${popular ? " · most booked" : ""}`);
      }
      lines.push(`${row.nights} nights: ${row.prices.map(money).join(" / ")}`);
    }
    return lines.join("\n");
  });
  return { text: `${blocks.join("\n\n")}\n\n${t.footnote}`, season: pr.season };
}

// prices is null if the price file could not be read: the email then goes out
// exactly as it did before prices were added, dates only.
function autoReplyText(data, dates, prices) {
  const first = data.name.split(/\s+/)[0];
  return [
    `G'day ${first},`,
    "",
    "Thanks for getting in touch — your enquiry has landed with me. I'm out on the water most days, so give me a day or two to come back to you properly.",
    data.when ? `\nYou asked about: ${data.when}` : "",
    "",
    "So you're not left waiting on me for the basics, here's exactly what's still open right now:",
    "",
    dates.text,
    "",
    `${dates.year} is already ${dates.pct}% booked, and the best tide windows often book out up to two years ahead. Dates are held first in, best dressed, and a 30% deposit locks yours in.`,
    "",
    ...(prices ? [
      `And here's the price guide for ${prices.season}, so you've got dates and prices in the one email. Every trip is private: just you and your crew. Prices are per angler in AUD and include GST.`,
      "",
      prices.text,
      "",
      "If one of those dates suits, just hit reply with:",
      "  • which dates",
      "  • how many in your crew",
      "  • boat only or full package",
      "",
      "I'll get an invoice to you from there. Any questions, ask away.",
    ] : [
      "If one of those suits, just hit reply and tell me which one and how many in your crew.",
    ]),
    /waitlist/i.test(data.when) ? "\nYou picked a date that's booked or on hold, so I've got you down for the waitlist — I'll be in touch if it comes free." : "",
    "",
    "Cheers,",
    "Watty",
    "Barefoot Fishing Safaris · 0417 272 871",
    SITE,
  ].filter((l, i, a) => !(l === "" && a[i - 1] === "")).join("\n");
}

function clean(value, max = 2000) {
  return String(value == null ? "" : value).trim().slice(0, max);
}

function validEmail(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value);
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ ok: false, error: "Method not allowed" });
  }

  let body = req.body;
  if (typeof body === "string") {
    try {
      body = JSON.parse(body);
    } catch {
      return res.status(400).json({ ok: false, error: "Could not read that form." });
    }
  }
  body = body || {};

  // Honeypot: a field hidden from people but usually filled in by bots. Answer
  // 200 so the bot thinks it worked and doesn't come back looking for a gap.
  if (clean(body.website)) {
    return res.status(200).json({ ok: true });
  }

  const data = {};
  for (const key of FIELDS) data[key] = clean(body[key], key === "message" ? 4000 : 200);

  if (!data.name) {
    return res.status(400).json({ ok: false, error: "Please add your name." });
  }
  if (!validEmail(data.email)) {
    return res.status(400).json({ ok: false, error: "Please check your email address — that's how Watty gets back to you." });
  }

  // A mobile number is required: Watty is on the water most days and a call or
  // text is how a booking actually gets sorted. Eight digits is the shortest
  // real number, with or without a country code.
  if (data.phone.replace(/\D/g, "").length < 8) {
    return res.status(400).json({ ok: false, error: "Please add your mobile number so Watty can call or text you." });
  }

  const lines = FIELDS
    .filter((k) => data[k])
    .map((k) => `${LABELS[k]}: ${data[k]}`)
    .join("\n");
  const source = clean(body.source, 120) || "website";
  const text = `New enquiry from the Barefoot website (${source})\n\n${lines}\n`;

  const key = process.env.RESEND_API_KEY;
  if (!key) {
    // Not configured yet. Log it so nothing is lost while setup is pending,
    // and tell the browser to fall back to opening the visitor's mail app.
    console.error("ENQUIRY (no RESEND_API_KEY set):\n" + text);
    return res.status(503).json({ ok: false, fallback: true, error: "Email is not connected yet." });
  }

  try {
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: FROM,
        to: [TO],
        reply_to: data.email,
        subject: `Trip enquiry — ${data.name}${data.when ? `, ${data.when}` : ""}`,
        text,
      }),
    });

    if (!r.ok) {
      const detail = await r.text();
      // Log the full detail for debugging, but never show it to the visitor.
      console.error("Resend rejected the enquiry:", r.status, detail);
      console.error("ENQUIRY (send failed, preserved here):\n" + text);
      return res.status(502).json({ ok: false, fallback: true, error: "Could not send just now." });
    }

    // Second email: the enquirer gets the open dates and prices straight back. This is a
    // bonus — if it fails for any reason, Watty's copy has already gone, so
    // the enquiry still counts as sent.
    let autoreply = false;
    try {
      const host = req.headers["x-forwarded-host"] || req.headers.host;
      const dates = await openDatesText(host);
      // Prices are a bonus on top of the dates. If the price file can't be
      // read, the reply still goes, with the dates alone.
      let prices = null;
      try {
        prices = await priceGuideText(host, source);
      } catch (err) {
        console.error("Auto-reply prices left out:", err);
      }
      const a = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          from: FROM,
          to: [data.email],
          reply_to: TO,
          subject: "Got your enquiry — here's what's still open",
          text: autoReplyText(data, dates, prices),
        }),
      });
      autoreply = a.ok;
      if (!a.ok) console.error("Auto-reply rejected:", a.status, await a.text());
    } catch (err) {
      console.error("Auto-reply failed:", err);
    }

    return res.status(200).json({ ok: true, autoreply });
  } catch (err) {
    console.error("Enquiry send threw:", err);
    console.error("ENQUIRY (send failed, preserved here):\n" + text);
    return res.status(502).json({ ok: false, fallback: true, error: "Could not send just now." });
  }
}
