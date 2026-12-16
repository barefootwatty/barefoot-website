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
  if (!ready) return json(res, 503, { ok: false, error: cfg.closed_message });
  let body = req.body;
  if (typeof body === "string") { try { body = JSON.parse(body); } catch (e) { body = null; } }
  const source = sourceMetadata(body || {}, req);
  try {
    const session = await stripe("POST", "/checkout/sessions", checkoutParams(cfg, body || {}, source, `https://${host}`));
    return json(res, 200, { ok: true, url: session.url });
  } catch (e) {
    return json(res, 502, { ok: false, error: "The checkout did not open. Please try again, or flick Watty an email at glenn@barefootfishingsafaris.com.au." });
  }
}
