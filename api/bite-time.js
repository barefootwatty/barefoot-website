// 2027 Bite-Time Calendar: checkout, downloads and the live phone calendar. Runs on Vercel.
//
// WHAT IT DOES
//   GET  /api/bite-time                    the price right now (launch price until calendar.launch_ends in
//                                          assets/bite-time.json, then the full price, by itself) and whether it is open.
//   POST /api/bite-time {pack, src}        opens a Stripe checkout for the calendar, plus the $7 Location Pack if ticked.
//                                          Stripe order metadata: shop = bitetime, items = calendar:1[,pack:1], and where
//                                          the buyer came from (link tags, fbclid as Meta's fbc), same as the Walkabout.
//   GET  /api/bite-time?order=<stripe id>  for the thank-you page: checks with Stripe that it is paid, then gives the
//                                          value (for the Meta Purchase event) and the buyer's own download links.
//   POST /api/bite-time {find: email}      "Email me my link again": finds the paid Bite-Time orders for that email in
//                                          Stripe and sends each one's link to that same address (never shows it on
//                                          screen). Answers the same whether or not the email bought, so it can't be
//                                          used to check who bought. One resend per order per 10 minutes.
//   GET  /bite-time/<order>/<p>/<key>/<file>   (rewritten here in vercel.json) one download or the live phone
//                                          calendar. <p> is 1 if the Location Pack was bought. <key> is a signature only
//                                          this server can make, so the links cannot be guessed or edited.
//
// THE FILES are in private/bite-time/, locked (AES-256-GCM). They sit in the public repo, but without the secret
// they are noise. Make or update them with pipeline/tools/bite_time_files.js. Because the phone calendar is served
// from here, a corrected .ics reaches every phone that subscribed, by itself, within a day.
//
// SETUP (Vercel settings, never in this repo):
//   BITETIME_SECRET    a long random string. Signs the links and unlocks the files. Changing it breaks every link
//                      already sent and needs the files locked again with the new one.
//   STRIPE_SECRET_KEY  (shared with the Walkabout shop) test key on Preview, live key on Production.
//   RESEND_API_KEY     (shared with the enquiry form) sends the link email. Without it no link email goes; the
//                      thank-you page and Kit still work.
//
// THE LINK EMAIL (Dec 2026): about half the buyers never opened Kit's delivery email (Kit stats, 18 Dec), most pay
// inside Facebook's own browser and lose the thank-you page, and the one email everyone reads is Stripe's receipt,
// which has no link. So the Stripe webhook now sends a short plain email with the buyer's own link the moment they
// pay, from Watty's address, through Resend (plain one-to-one mail lands in the main inbox more often than a
// newsletter-style one), and the thank-you page has an "Email me my link" box for anyone who lost it.
// GET /api/bite-time?check=1 shows which are set (never their values) and whether the files open.

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { sourceMetadata } from "./_tracking.js";

const STRIPE = "https://api.stripe.com/v1";
const SITE = "https://barefootfishingsafaris.com.au";

// What can be downloaded. kind: pdf or ics; pack: only for Location Pack buyers.
export const FILES = {
  "calendar.pdf": { file: "calendar.pdf.enc", type: "application/pdf", name: "2027_Darwin_Barra_Bite-Time_Calendar.pdf" },
  "darwin.ics":   { file: "darwin.ics.enc", type: "text/calendar; charset=utf-8", name: "Darwin_Barra_Bite_Times_2027.ics" },
  "shady.pdf":    { file: "shady.pdf.enc", type: "application/pdf", name: "2027_Shady_Camp_Barra_Bite-Time_Calendar.pdf", pack: "shady" },
  "salligator.pdf": { file: "salligator.pdf.enc", type: "application/pdf", name: "2027_South_Alligator_Barra_Bite-Time_Calendar.pdf", pack: "salligator" },
  "daly.pdf":     { file: "daly.pdf.enc", type: "application/pdf", name: "2027_Daly_River_Barra_Bite-Time_Calendar.pdf", pack: "daly" },
  "shady.ics":    { file: "shady.ics.enc", type: "text/calendar; charset=utf-8", name: "Shady_Camp_Barra_Bite_Times_2027.ics", pack: "shady" },
  "salligator.ics": { file: "salligator.ics.enc", type: "text/calendar; charset=utf-8", name: "South_Alligator_Barra_Bite_Times_2027.ics", pack: "salligator" },
  "daly.ics":     { file: "daly.ics.enc", type: "text/calendar; charset=utf-8", name: "Daly_River_Barra_Bite_Times_2027.ics", pack: "daly" },
};

// ---------- prices ----------
export function priceNow(cfg, now = Date.now()) {
  const launch = now <= Date.parse(cfg.calendar.launch_ends);
  return { calendar: launch ? cfg.calendar.launch_price : cfg.calendar.price, full: cfg.calendar.price, launch,
    launch_ends: cfg.calendar.launch_ends, pack: cfg.pack.price };
}

// ---------- signed links ----------
export function sign(secret, order, pack) {
  return crypto.createHmac("sha256", String(secret)).update(`bite-time|${order}|${pack ? 1 : 0}`).digest("base64url").slice(0, 24);
}
export function checkSig(secret, order, pack, key) {
  if (!secret || !/^cs_[A-Za-z0-9_]{10,200}$/.test(String(order || "")) || typeof key !== "string") return false;
  const want = Buffer.from(sign(secret, order, pack)), got = Buffer.from(key);
  return want.length === got.length && crypto.timingSafeEqual(want, got);
}
export function links(secret, order, pack, cfg, host = SITE) {
  const p = pack ? 1 : 0;
  const base = `${host}/bite-time/${order}/${p}/${sign(secret, order, pack)}`;
  const page = `${host}/bite-time-thanks?o=${encodeURIComponent(order)}&p=${p}&k=${sign(secret, order, pack)}`;
  const out = { page, calendar: `${base}/calendar.pdf`, feeds: { darwin: `${base}/darwin.ics` }, pack: [] };
  if (pack) for (const place of cfg.pack.places) {
    out.pack.push({ place, name: cfg.pack.place_names[place] || place, pdf: `${base}/${place}.pdf`, feed: `${base}/${place}.ics` });
  }
  return out;
}

// ---------- the link email ----------
export const FROM = process.env.BITETIME_FROM || "Watty, Barefoot Fishing Safaris <glenn@barefootfishingsafaris.com.au>";
export const REPLY_TO = "glenn@barefootfishingsafaris.com.au";
export function linkEmail(name, page) {
  const first = String(name || "").trim().split(/\s+/)[0];
  return {
    subject: "Your 2027 Bite-Time Calendar",
    text: `G'day${first ? " " + first : ""},

Thanks for grabbing the 2027 Darwin Barra Bite-Time Calendar. Here's your own link. It has the PDF to print and the live link for your phone's calendar:

${page}

If it opens inside Facebook, tap the three dots at the top and choose Open in browser, then use the buttons.

Keep this email: the link works any time, on any device. Any trouble, just hit reply.

Cheers,
Watty
Barefoot Fishing Safaris
`,
  };
}
export async function sendLinkEmail(to, name, page) {
  const key = process.env.RESEND_API_KEY;
  if (!key) return "not set up";
  const m = linkEmail(name, page);
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: FROM, to: [to], reply_to: REPLY_TO, subject: m.subject, text: m.text }),
  });
  if (!r.ok) throw new Error(`resend-${r.status}`);
  return "sent";
}
export const emailOk = (e) => typeof e === "string" && e.length <= 200 && /^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/.test(e);
export const RESEND_GAP_S = 600;

// ---------- locked files ----------
export function fileKey(secret) { return crypto.createHash("sha256").update(`bite-time-files|${secret}`).digest(); }
export function unlock(buf, secret) {
  const iv = buf.subarray(0, 12), tag = buf.subarray(buf.length - 16), body = buf.subarray(12, buf.length - 16);
  const d = crypto.createDecipheriv("aes-256-gcm", fileKey(secret), iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(body), d.final()]);
}
export function lock(buf, secret) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", fileKey(secret), iv);
  const body = Buffer.concat([c.update(buf), c.final()]);
  return Buffer.concat([iv, body, c.getAuthTag()]);
}
function readLocked(name) {
  return fs.readFileSync(path.join(process.cwd(), "private", "bite-time", name));
}

// ---------- Stripe ----------
function form(obj, prefix, out) {
  out = out || [];
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}[${k}]` : k;
    if (v === undefined || v === null) continue;
    if (typeof v === "object") form(v, key, out);
    else out.push(`${encodeURIComponent(key)}=${encodeURIComponent(v)}`);
  }
  return out;
}
async function stripe(method, p, params) {
  const qs = params ? form(params).join("&") : "";
  const r = await fetch(`${STRIPE}${p}${method === "GET" && qs ? "?" + qs : ""}`, {
    method, headers: { Authorization: `Bearer ${process.env.STRIPE_SECRET_KEY}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: method === "POST" ? qs : undefined,
  });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error && j.error.message ? j.error.message : `Stripe ${r.status}`);
  return j;
}

// The settings file is read from the site itself (a preview reads the preview's copy). See walkabout-checkout.js.
async function loadCfg(host, cookie) {
  const r = await fetch(`https://${host}/assets/bite-time.json`, { cache: "no-store", headers: cookie ? { cookie } : {} });
  if (!r.ok) throw new Error(`bite-time.json ${r.status}`);
  return r.json();
}

export function checkoutParams(cfg, body, source, origin, now = Date.now()) {
  const pr = priceNow(cfg, now);
  const pack = body && body.pack === true;
  const lines = [{ quantity: 1, price_data: { currency: "aud", unit_amount: pr.calendar,
    product_data: { name: cfg.calendar.name + (pr.launch ? " (launch price)" : ""), description: "Digital PDF and a live link for your phone calendar." } } }];
  if (pack) {
    const names = cfg.pack.places.map((p) => cfg.pack.place_names[p] || p);
    const list = names.length > 1 ? names.slice(0, -1).join(", ") + " and " + names[names.length - 1] : names[0];
    lines.push({ quantity: 1, price_data: { currency: "aud", unit_amount: cfg.pack.price,
      product_data: { name: `${cfg.pack.name}: the calendar for ${list}`, description: "Times moved from Darwin to each spot. Digital PDFs and phone calendars." } } });
  }
  return {
    mode: "payment",
    success_url: `${origin}/bite-time-thanks?order={CHECKOUT_SESSION_ID}`,
    cancel_url: `${origin}/bite-time-calendar#buy`,
    line_items: Object.assign({}, lines),
    custom_text: { submit: { message: cfg.checkout_note } },
    metadata: { shop: "bitetime", items: pack ? "calendar:1,pack:1" : "calendar:1", price: pr.launch ? "launch" : "full", ...source.metadata },
    client_reference_id: source.reference,
    payment_intent_data: { description: pack ? "Bite-Time Calendar + Location Pack" : "Bite-Time Calendar" },
    allow_promotion_codes: false,
    customer_creation: "if_required",
  };
}

const json = (res, code, obj, cache = "no-store") => { res.setHeader("Cache-Control", cache); return res.status(code).json(obj); };

export default async function handler(req, res) {
  const host = String(req.headers["x-forwarded-host"] || req.headers.host || "barefootfishingsafaris.com.au");
  const url = new URL(req.url || "/", "https://x");
  const q = url.searchParams;
  const secret = process.env.BITETIME_SECRET || "";

  // ----- a download or the live phone calendar -----
  if (req.method === "GET" && q.get("f")) {
    const f = FILES[q.get("f")];
    const order = q.get("o"), pack = q.get("p") === "1";
    if (!f || !checkSig(secret, order, pack, q.get("k"))) return json(res, 404, { ok: false, error: "That link doesn't look right. Use the link in your email, or email glenn@barefootfishingsafaris.com.au." });
    if (f.pack && !pack) return json(res, 404, { ok: false, error: "That file is part of the Location Pack." });
    let data;
    try { data = unlock(readLocked(f.file), secret); }
    catch (e) { console.error("bite-time file", f.file, e.message); return json(res, 503, { ok: false, error: "The file didn't open. Please try again shortly, or email glenn@barefootfishingsafaris.com.au." }); }
    res.setHeader("Content-Type", f.type);
    res.setHeader("Cache-Control", "private, max-age=3600");
    res.setHeader("X-Robots-Tag", "noindex");
    // Everything opens in place, with a proper name for saving. The phone calendar must (so a subscription works),
    // and a PDF sent as a "download" does nothing in Facebook's and Instagram's own browser on a phone, where most
    // buyers are (Dec 2026), while one that opens in place can be printed or saved from the share button.
    res.setHeader("Content-Disposition", `inline; filename="${f.name}"`);
    return res.status(200).send(data);
  }

  let cfg;
  try { cfg = await loadCfg(host, req.headers.cookie); }
  catch (e) { return json(res, 502, { ok: false, error: "The settings did not load. Please try again." }); }
  const ready = !!process.env.STRIPE_SECRET_KEY && !!secret && cfg.open === true;

  if (req.method === "GET" && q.get("check")) {
    let files = "no secret";
    if (secret) { try { unlock(readLocked(FILES["calendar.pdf"].file), secret); files = "open"; } catch (e) { files = "do not open: " + e.message; } }
    return json(res, 200, { ok: true, open: ready, settings: { secret: !!secret, stripe_key: !!process.env.STRIPE_SECRET_KEY }, files, price: priceNow(cfg) });
  }

  // ----- the thank-you page, straight from Stripe (?order=) or from the email link (?o=&p=&k=) -----
  if (req.method === "GET" && (q.get("order") || q.get("o"))) {
    if (q.get("o")) {
      const order = q.get("o"), pack = q.get("p") === "1";
      if (!checkSig(secret, order, pack, q.get("k"))) return json(res, 404, { ok: false, error: "That link doesn't look right." });
      return json(res, 200, { ok: true, paid: true, from: "link", links: links(secret, order, pack, cfg, `https://${host}`) });
    }
    const order = q.get("order");
    if (!/^cs_[A-Za-z0-9_]{10,200}$/.test(order)) return json(res, 400, { ok: false, error: "No order." });
    try {
      const s = await stripe("GET", `/checkout/sessions/${encodeURIComponent(order)}`);
      if (!s.metadata || s.metadata.shop !== "bitetime" || s.payment_status !== "paid") return json(res, 200, { ok: true, paid: false });
      const pack = /(^|,)pack:/.test(s.metadata.items || "");
      return json(res, 200, { ok: true, paid: true, from: "stripe",
        value: Math.round(s.amount_total || 0) / 100, currency: String(s.currency || "aud").toUpperCase(),
        content_ids: pack ? ["bite-time-calendar", "bite-time-location-pack"] : ["bite-time-calendar"],
        links: links(secret, order, pack, cfg, `https://${host}`) });
    } catch (e) {
      return json(res, 502, { ok: false, error: "Couldn't check the order just now. Refresh in a moment; your links are also in your email." });
    }
  }

  if (req.method === "GET") {
    const pr = priceNow(cfg);
    return json(res, 200, { ok: true, open: ready, message: ready ? null : cfg.closed_message, price: pr }, "s-maxage=60");
  }

  if (req.method !== "POST") { res.setHeader("Allow", "GET, POST"); return json(res, 405, { ok: false, error: "Method not allowed" }); }
  let body = req.body;
  if (typeof body === "string") { try { body = JSON.parse(body); } catch (e) { body = null; } }

  // ----- "Email me my link again" -----
  if (body && typeof body.find === "string") {
    const email = body.find.trim();
    if (!emailOk(email)) return json(res, 400, { ok: false, error: "That email doesn't look right." });
    const done = { ok: true, message: "If that email bought a calendar, the link is on its way to it now. Check your junk folder too, or email glenn@barefootfishingsafaris.com.au." };
    if (!process.env.STRIPE_SECRET_KEY || !secret) return json(res, 503, { ok: false, error: "Please email glenn@barefootfishingsafaris.com.au and Watty will send it." });
    try {
      const seen = new Set(), found = [];
      for (const e of [...new Set([email, email.toLowerCase()])]) {
        const list = await stripe("GET", "/checkout/sessions", { limit: 20, customer_details: { email: e } });
        for (const s of list.data || []) if (!seen.has(s.id)) { seen.add(s.id); found.push(s); }
      }
      const now = Math.floor(Date.now() / 1000);
      for (const s of found) {
        const m = s.metadata || {};
        if (m.shop !== "bitetime" || s.payment_status !== "paid") continue;
        if (now - (Number(m.link_sent_at) || 0) < RESEND_GAP_S) continue;
        const pack = /(^|,)pack:/.test(m.items || "");
        const cd = s.customer_details || {};
        await sendLinkEmail(String(cd.email || email).trim(), cd.name, links(secret, s.id, pack, cfg, `https://${host}`).page);
        await stripe("POST", `/checkout/sessions/${encodeURIComponent(s.id)}`, { metadata: { link_sent_at: String(now) } }).catch(() => {});
      }
      return json(res, 200, done);
    } catch (e) {
      console.error("bite-time find", e.message);
      return json(res, 502, { ok: false, error: "Couldn't send it just now. Please email glenn@barefootfishingsafaris.com.au and Watty will send it." });
    }
  }

  if (!ready) return json(res, 503, { ok: false, error: cfg.closed_message });
  const source = sourceMetadata(body || {}, req);
  try {
    const session = await stripe("POST", "/checkout/sessions", checkoutParams(cfg, body || {}, source, `https://${host}`));
    return json(res, 200, { ok: true, url: session.url });
  } catch (e) {
    return json(res, 502, { ok: false, error: "The checkout did not open. Please try again, or flick Watty an email at glenn@barefootfishingsafaris.com.au." });
  }
}
