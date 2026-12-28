// The digital shop: one engine for every low-price download product (the Bite-Time Calendar was the first).
// Not a page or an endpoint itself (the leading _ keeps Vercel from serving it): api/bite-time.js (the calendar)
// and api/shop.js (every product after it) both run on this, and api/stripe-webhook.js uses it for paid orders.
//
// A PRODUCT is described by one settings file, read from the site itself (a preview reads the preview's copy):
//   the calendar:        assets/bite-time.json, turned into a product by calendarProduct() in api/_products.js
//   every other product: assets/products/<id>.json, in the shape below (start from pipeline/templates/product.json)
// The checkout reads the settings, never the browser, so a price typed there is the price charged. The launch
// price stops by itself at main.launch_ends.
//
//   id            lower-case letters, digits and dashes. The files folder (private/products/<id>/), the download
//                 links (/dl/<id>/...) and the Stripe metadata "product" all use it.
//   shop          the Stripe metadata "shop" and Meta's content_category, so each product's sales can be told apart.
//   name          the product's full name (Stripe line, emails). meta_name: the short name Meta shows.
//   open          false pauses the checkout (closed_message is shown).
//   main          { key, content_id, name, description, launch_price, price, launch_ends }  prices in cents, AUD, GST in
//   addon         optional { key, content_id, name, line_name, description, price }  the tick-box extra
//   files         { "<name>": { file, type, name, label, kind (pdf|ics|file), addon (true = add-on buyers only) } }
//   pages         { sales: "/<sales page>", thanks: "/download?product=<id>" }
//   checkout_note the line under Stripe's pay button. payment_description: { main, both }
//   email         { subject, text } the link email. {first} is " Firstname" or nothing, {link} the buyer's page.
//   kit           { tags: [tag ids], addon_tags: [tag ids], link_field (optional Kit field for the link) }
//   sheet         { tab, what_main, what_both }  the sales log tab and the "What" words on it
//   upsell        optional { title, text, href } one card on the download page, shown once the files load
//
// SECRETS (Vercel settings, never in this repo): a product's links are signed and its files locked with a secret.
// The calendar has its own (BITETIME_SECRET). Every other product gets its own one worked out from SHOP_SECRET, so a
// new product needs no new setting. Changing a secret breaks every link already sent and means locking the files again.

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { sourceMetadata } from "./_tracking.js";

export const SITE = "https://barefootfishingsafaris.com.au";
export const HELP = "glenn@barefootfishingsafaris.com.au";
export const FROM = process.env.SHOP_FROM || process.env.BITETIME_FROM || `Watty, Barefoot Fishing Safaris <${HELP}>`;
export const REPLY_TO = HELP;
export const RESEND_GAP_S = 600;
const STRIPE = "https://api.stripe.com/v1";

export const idOk = (id) => typeof id === "string" && /^[a-z0-9][a-z0-9-]{1,39}$/.test(id);
export const orderOk = (o) => /^cs_[A-Za-z0-9_]{10,200}$/.test(String(o || ""));
export const emailOk = (e) => typeof e === "string" && e.length <= 200 && /^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/.test(e);
const firstName = (name) => String(name || "").trim().split(/\s+/)[0] || "";

// ---------- secrets ----------
export function productSecret(P, env = process.env) {
  if (P.secret_env) return env[P.secret_env] || "";
  const master = env.SHOP_SECRET || "";
  return master ? crypto.createHmac("sha256", master).update(`product|${P.id}`).digest("hex") : "";
}

// ---------- prices ----------
export function priceNow(P, now = Date.now()) {
  const launch = !!P.main.launch_ends && now <= Date.parse(P.main.launch_ends);
  return { main: launch ? P.main.launch_price : P.main.price, full: P.main.price, launch,
    launch_ends: P.main.launch_ends || null, addon: P.addon ? P.addon.price : null };
}
export const hasAddon = (P, m) => !!P.addon && new RegExp(`(^|,)${P.addon.key}:`).test(String((m || {}).items || ""));
export const contentIds = (P, addon) => (addon && P.addon ? [P.main.content_id, P.addon.content_id] : [P.main.content_id]);

// ---------- signed links ----------
// P.variant (the calendar's "spot") is a version of the product with a different main file. It is part of the
// signature and of the link's <p> ("daly0", "daly1"), so a link for one version can't be edited into another. A product
// without versions keeps plain 0 and 1, and every link already sent stays as it was.
const variantOf = (p) => (/^([a-z]+)[01]$/.exec(String(p || "")) || [])[1] || "";
const addonOf = (p) => /^[a-z]*1$/.test(String(p || ""));
const signAs = (P) => P.sign_as || P.id;
export function sign(secret, P, order, addon) {
  return crypto.createHmac("sha256", String(secret)).update(`${signAs(P)}|${order}|${addon ? 1 : 0}${P.variant ? `|${P.variant}` : ""}`).digest("base64url").slice(0, 24);
}
export function checkSig(secret, P, order, addon, key) {
  if (!secret || !orderOk(order) || typeof key !== "string") return false;
  const want = Buffer.from(sign(secret, P, order, addon)), got = Buffer.from(key);
  return want.length === got.length && crypto.timingSafeEqual(want, got);
}
const joinQ = (u, q) => u + (u.includes("?") ? "&" : "?") + q;
export function filesBase(P) { return P.files_path || `/dl/${P.id}`; }
export function links(secret, P, order, addon, host = SITE) {
  const p = `${P.variant || ""}${addon ? 1 : 0}`, k = sign(secret, P, order, addon);
  const base = `${host}${filesBase(P)}/${order}/${p}/${k}`;
  const page = `${host}${joinQ(P.pages.thanks, `o=${encodeURIComponent(order)}&p=${p}&k=${k}`)}`;
  const files = [];
  for (const [name, f] of Object.entries(P.files || {})) {
    if (f.addon && !addon) continue;
    files.push({ name, label: f.label || name, kind: f.kind || (/\.ics$/.test(name) ? "ics" : /\.pdf$/.test(name) ? "pdf" : "file"),
      addon: !!f.addon, url: `${base}/${name}` });
  }
  return { page, files };
}

// ---------- locked files ----------
export function fileKey(secret, P) { return crypto.createHash("sha256").update(`${signAs(P)}-files|${secret}`).digest(); }
export function unlock(buf, secret, P) {
  const iv = buf.subarray(0, 12), tag = buf.subarray(buf.length - 16), body = buf.subarray(12, buf.length - 16);
  const d = crypto.createDecipheriv("aes-256-gcm", fileKey(secret, P), iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(body), d.final()]);
}
export function lock(buf, secret, P) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", fileKey(secret, P), iv);
  const body = Buffer.concat([c.update(buf), c.final()]);
  return Buffer.concat([iv, body, c.getAuthTag()]);
}
export function filesDir(P) { return P.files_dir || path.join("private", "products", P.id); }
function readLocked(P, name) { return fs.readFileSync(path.join(process.cwd(), filesDir(P), name)); }

// ---------- the link email ----------
// One plain email from Watty, the moment they pay (api/stripe-webhook.js) or when they ask again. Plain one-to-one
// mail lands in the main inbox more often than a newsletter-style one, and most buyers pay inside Facebook's own
// browser and lose the thank-you page (Dec 2026), so this email is how they keep their link.
export function linkEmail(P, name, page) {
  const first = firstName(name);
  const fill = (t) => String(t).replace(/\{first\}/g, first ? " " + first : "").replace(/\{link\}/g, page).replace(/\{name\}/g, P.name);
  return { subject: fill(P.email.subject), text: fill(P.email.text) };
}
export async function sendLinkEmail(P, to, name, page) {
  const key = process.env.RESEND_API_KEY;
  if (!key) return "not set up";
  const m = linkEmail(P, name, page);
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: FROM, to: [to], reply_to: REPLY_TO, subject: m.subject, text: m.text }),
  });
  if (!r.ok) throw new Error(`resend-${r.status}`);
  return "sent";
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
export async function stripe(method, p, params) {
  const qs = params ? form(params).join("&") : "";
  const r = await fetch(`${STRIPE}${p}${method === "GET" && qs ? "?" + qs : ""}`, {
    method, headers: { Authorization: `Bearer ${process.env.STRIPE_SECRET_KEY}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: method === "POST" ? qs : undefined,
  });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error && j.error.message ? j.error.message : `Stripe ${r.status}`);
  return j;
}

export function checkoutParams(P, body, source, origin, now = Date.now()) {
  const pr = priceNow(P, now);
  const addon = !!P.addon && body && (body.addon === true || body.pack === true);
  const lines = [{ quantity: 1, price_data: { currency: "aud", unit_amount: pr.main,
    product_data: { name: P.main.name + (pr.launch ? " (launch price)" : ""), description: P.main.description } } }];
  if (addon) lines.push({ quantity: 1, price_data: { currency: "aud", unit_amount: P.addon.price,
    product_data: { name: P.addon.line_name || P.addon.name, description: P.addon.description } } });
  const items = `${P.main.key}:1` + (addon ? `,${P.addon.key}:1` : "");
  const pd = P.payment_description || {};
  return {
    mode: "payment",
    success_url: `${origin}${joinQ(P.pages.thanks, "order={CHECKOUT_SESSION_ID}")}`,
    cancel_url: `${origin}${P.pages.sales}#buy`,
    line_items: Object.assign({}, lines),
    custom_text: { submit: { message: P.checkout_note } },
    metadata: { shop: P.shop, ...(P.legacy ? {} : { product: P.id }), items, price: pr.launch ? "launch" : "full", ...(P.variant ? { spot: P.variant } : {}), ...source.metadata },
    client_reference_id: source.reference,
    payment_intent_data: { description: (addon ? pd.both : pd.main) || P.name },
    allow_promotion_codes: false,
    customer_creation: "if_required",
  };
}

// ---------- "Email me my link again", for every digital product at once ----------
// Finds the paid digital orders for that email in Stripe and sends each one's link to that same address (the page
// never shows it). resolve(metadata) gives the product of an order, or null for anything that isn't a digital
// product (a Walkabout order). One resend per order per 10 minutes. The answer is the same whether or not the email
// bought, so it can't be used to check who bought.
export const FOUND_MESSAGE = `If that email bought from the shop, the link is on its way to it now. Check your junk folder too, or email ${HELP}.`;
export async function findAndSend(email, host, resolve) {
  const seen = new Set(), found = [];
  for (const e of [...new Set([email, email.toLowerCase()])]) {
    const list = await stripe("GET", "/checkout/sessions", { limit: 20, customer_details: { email: e } });
    for (const s of list.data || []) if (!seen.has(s.id)) { seen.add(s.id); found.push(s); }
  }
  const now = Math.floor(Date.now() / 1000);
  let sent = 0;
  for (const s of found) {
    const m = s.metadata || {};
    if (s.payment_status !== "paid") continue;
    const P = await resolve(m, host).catch(() => null);
    if (!P) continue;
    const secret = productSecret(P);
    if (!secret) continue;
    if (now - (Number(m.link_sent_at) || 0) < RESEND_GAP_S) continue;
    const cd = s.customer_details || {};
    await sendLinkEmail(P, String(cd.email || email).trim(), cd.name, links(secret, P, s.id, hasAddon(P, m), `https://${host}`).page);
    await stripe("POST", `/checkout/sessions/${encodeURIComponent(s.id)}`, { metadata: { link_sent_at: String(now) } }).catch(() => {});
    sent++;
  }
  return sent;
}

// ---------- the endpoint ----------
// opts.load(host, cookie, query) gives the product, opts.resolve(metadata, host) any order's product (for the
// find box), opts.shape(links, P) the links in the form this product's thank-you page reads (the calendar keeps
// its own). Routes, all on the one address:
//   GET  ?f=<file>&o=&p=&k=    one download (the /dl/... and /bite-time/... addresses are rewritten here)
//   GET  ?check=1              which settings are set (never their values) and whether the files open
//   GET  ?order=<stripe id>    the thank-you page straight from Stripe: paid?, value, the buyer's own links
//   GET  ?o=&p=&k=             the thank-you page from the email link
//   GET                        the price right now and whether it is open
//   POST {find: email}         "Email me my link again"
//   POST {addon, src}          opens the Stripe checkout ({pack} is the calendar's old name for addon)
const json = (res, code, obj, cache = "no-store") => { res.setHeader("Cache-Control", cache); return res.status(code).json(obj); };
export function makeHandler(opts) {
  const shape = opts.shape || ((L) => L);
  return async function handler(req, res) {
    const host = String(req.headers["x-forwarded-host"] || req.headers.host || "barefootfishingsafaris.com.au");
    const q = new URL(req.url || "/", "https://x").searchParams;

    let P;
    try { P = await opts.load(host, req.headers.cookie, q); }
    catch (e) { return json(res, e.code || 502, { ok: false, error: e.code === 404 ? "No such product." : "The settings did not load. Please try again." }); }
    const pick = (key) => { if (opts.pick) P = opts.pick(P, key); }; // the version of the product a link or an order is for
    if (q.get("p")) pick(variantOf(q.get("p")));
    const secret = productSecret(P);
    const help = `email ${HELP}`;

    // ----- a download -----
    if (req.method === "GET" && q.get("f")) {
      const f = (P.files || {})[q.get("f")];
      const order = q.get("o"), addon = addonOf(q.get("p"));
      if (!f || !checkSig(secret, P, order, addon, q.get("k"))) return json(res, 404, { ok: false, error: `That link doesn't look right. Use the link in your email, or ${help}.` });
      if (f.addon && !addon) return json(res, 404, { ok: false, error: `That file is part of the ${P.addon ? P.addon.name : "add-on"}.` });
      let data;
      try { data = unlock(readLocked(P, f.file), secret, P); }
      catch (e) { console.error("shop file", P.id, f.file, e.message); return json(res, 503, { ok: false, error: `The file didn't open. Please try again shortly, or ${help}.` }); }
      res.setHeader("Content-Type", f.type);
      res.setHeader("Cache-Control", "private, max-age=3600");
      res.setHeader("X-Robots-Tag", "noindex");
      // Everything opens in place, with a proper name for saving. A phone calendar must (so a subscription works),
      // and a file sent as a "download" does nothing in Facebook's and Instagram's own browser on a phone, where most
      // buyers are (Dec 2026), while one that opens in place can be printed or saved from the share button.
      res.setHeader("Content-Disposition", `inline; filename="${f.name}"`);
      return res.status(200).send(data);
    }

    const ready = !!process.env.STRIPE_SECRET_KEY && !!secret && P.open === true;

    if (req.method === "GET" && q.get("check")) {
      let files = "no secret";
      const first = Object.values(P.files || {})[0];
      if (!first) files = "none listed";
      else if (secret) { try { unlock(readLocked(P, first.file), secret, P); files = "open"; } catch (e) { files = "do not open: " + e.message; } }
      return json(res, 200, { ok: true, open: ready, settings: { secret: !!secret, stripe_key: !!process.env.STRIPE_SECRET_KEY }, files, price: opts.price ? opts.price(P) : priceNow(P) });
    }

    if (req.method === "GET" && (q.get("order") || q.get("o"))) {
      const extra = P.upsell ? { upsell: P.upsell } : {};
      if (q.get("o")) {
        const order = q.get("o"), addon = addonOf(q.get("p"));
        if (!checkSig(secret, P, order, addon, q.get("k"))) return json(res, 404, { ok: false, error: "That link doesn't look right." });
        return json(res, 200, { ok: true, paid: true, from: "link", name: P.name, ...extra, links: shape(links(secret, P, order, addon, `https://${host}`), P) });
      }
      const order = q.get("order");
      if (!orderOk(order)) return json(res, 400, { ok: false, error: "No order." });
      try {
        const s = await stripe("GET", `/checkout/sessions/${encodeURIComponent(order)}`);
        const m = s.metadata || {};
        if (m.shop !== P.shop || (!P.legacy && m.product !== P.id) || s.payment_status !== "paid") return json(res, 200, { ok: true, paid: false });
        pick(m.spot);
        const addon = hasAddon(P, m);
        return json(res, 200, { ok: true, paid: true, from: "stripe", name: P.name, shop: P.shop, ...extra,
          value: Math.round(s.amount_total || 0) / 100, currency: String(s.currency || "aud").toUpperCase(),
          content_ids: contentIds(P, addon), links: shape(links(secret, P, order, addon, `https://${host}`), P) });
      } catch (e) {
        return json(res, 502, { ok: false, error: "Couldn't check the order just now. Refresh in a moment; your links are also in your email." });
      }
    }

    if (req.method === "GET") {
      return json(res, 200, { ok: true, open: ready, message: ready ? null : P.closed_message, name: P.name, shop: P.shop,
        ids: { main: P.main.content_id || null, addon: P.addon ? P.addon.content_id : null }, video: P.video_youtube_id || null,
        price: opts.price ? opts.price(P) : priceNow(P) }, "s-maxage=60");
    }

    if (req.method !== "POST") { res.setHeader("Allow", "GET, POST"); return json(res, 405, { ok: false, error: "Method not allowed" }); }
    let body = req.body;
    if (typeof body === "string") { try { body = JSON.parse(body); } catch (e) { body = null; } }

    if (body && typeof body.find === "string") {
      const email = body.find.trim();
      if (!emailOk(email)) return json(res, 400, { ok: false, error: "That email doesn't look right." });
      if (!process.env.STRIPE_SECRET_KEY) return json(res, 503, { ok: false, error: `Please ${help} and Watty will send it.` });
      try {
        await findAndSend(email, host, opts.resolve);
        return json(res, 200, { ok: true, message: opts.foundMessage || FOUND_MESSAGE });
      } catch (e) {
        console.error("shop find", e.message);
        return json(res, 502, { ok: false, error: `Couldn't send it just now. Please ${help} and Watty will send it.` });
      }
    }

    if (!ready) return json(res, 503, { ok: false, error: P.closed_message || "The checkout is closed for a moment." });
    pick(body && body.spot);
    const source = sourceMetadata(body || {}, req);
    try {
      const session = await stripe("POST", "/checkout/sessions", checkoutParams(P, body || {}, source, `https://${host}`));
      return json(res, 200, { ok: true, url: session.url });
    } catch (e) {
      return json(res, 502, { ok: false, error: `The checkout did not open. Please try again, or flick Watty an email at ${HELP}.` });
    }
  };
}
