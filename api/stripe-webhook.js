// Stripe webhook: Stripe calls https://barefootfishingsafaris.com.au/api/stripe-webhook the moment a
// Walkabout checkout is paid. For each paid order this:
//   1. tells Meta about the sale from our server (the Conversions API), with the same event id as the
//      thanks page's pixel event (the Stripe checkout id), so Meta counts it once, and still gets it when the
//      buyer's browser blocks the pixel. Skipped if the buyer said no to the Meta pixel on our site.
//   2. tags the buyer "Walkabout buyer" in Kit (orders only, not deposits). Kit then sends its welcome email.
//      If the buyer ticked the Barra Brain box at checkout (metadata.barra_brain_waitlist = "yes"), the same
//      person is then also tagged "Barra Brain Waitlist". The Sheet's Kit column then reads "yes, + Barra Brain"
//      ("yes" when only the buyer tag applies). Deposits and Bite-Time orders never get this tag.
//      Someone who unsubscribed stays unsubscribed: Kit's "create subscriber" never changes that.
//   3. adds the order to the Orders tab of the Google Sheet "Walkabout Launch - Sales Log (PRIVATE)", in the
//      same columns as the hand-typed launch orders (so the Summary tab and the post runs work as before), plus
//      where the buyer first and last came from, any code used, and whether 1 and 2 worked. An order already
//      on the tab (same Stripe order id in column C) is never added again. Deposits are not added.
// Each step runs on its own: one failing never stops the others. If any step fails, the answer to Stripe is
// an error, so Stripe tries again later (for up to 3 days). A retry never doubles anything: Meta drops the
// repeat by its event id, Kit tags are once only, and the Sheet row is only added if the order ref isn't there.
//
// SETUP (environment variables, set in the Vercel dashboard, never in this repo):
//   STRIPE_WEBHOOK_SECRET  the "signing secret" Stripe shows for this webhook (starts whsec_). Secret.
//   META_CAPI_TOKEN        a Conversions API access token made in Meta Events Manager for the pixel. Secret.
//   KIT_API_KEY            a Kit v4 API key (Kit > Settings > Developer). Secret.
//   SALES_LOG_SHEET_ID     the sales log Sheet's id (the long code in its web address).
//   META_TEST_EVENT_CODE   only while testing: Meta's test code, so events show under "Test events".
// It also uses STRIPE_SECRET_KEY, GOOGLE_STOCK_READER and GOOGLE_WORKLOAD_PROVIDER (see walkabout-checkout.js).
// The Google service account needs Editor access to the sales log Sheet (it only has Viewer on the Merch
// Manifest). A step whose settings are missing is skipped and shown as "not set up" in the Sheet.
//
// Health check: GET /api/stripe-webhook shows which settings are present (never their values).
//
// BITE-TIME CALENDAR orders (metadata.shop = "bitetime", made by api/bite-time.js) take their own path, and the
// Walkabout steps above never see them:
//   1. Meta: the same Purchase event, named "Bite-Time Calendar", with the ids bite-time-calendar and
//      bite-time-location-pack.
//   2. Kit: the buyer gets the custom field "bite-time_link" (their own thank-you page link, with the downloads)
//      and the tag "Bite-Time Calendar buyer", plus "Bite-Time Location Pack buyer" if they ticked the pack.
//      Kit's delivery email reads that field. The field is set before the tags, so the email never goes out
//      without the link.
//   3. Sheet: one row on the "Bite-Time" tab of the same sales log (never the Orders tab), once per order.
//   4. Email: a short plain email from Watty with the buyer's own link, straight away, through Resend (see
//      api/bite-time.js, "THE LINK EMAIL"). Once per order: the time it went is kept on the Stripe order
//      (metadata link_sent_at), so a Stripe retry never sends it twice. If it fails, the order still counts;
//      the buyer can ask for it again on the thank-you page.
//   It also uses BITETIME_SECRET (see api/bite-time.js) to make the buyer's links.
//
// EVERY LATER DIGITAL PRODUCT (metadata.product = <id>, made by api/shop.js, settings in assets/products/<id>.json)
// takes exactly the same four steps, with its own names, Kit tags, sales log tab and link email from its settings.
// See api/_digital.js. Its links are signed with a secret worked out from SHOP_SECRET.

import crypto from "node:crypto";
import { orderSummary, readTouch } from "./_tracking.js";
import { links as digitalLinks, sendLinkEmail, productSecret, hasAddon, contentIds } from "./_digital.js";
import { calendarProduct, resolve as resolveProduct, CALENDAR_KIT, CALENDAR_SHEET } from "./_products.js";

const PIXEL_ID = process.env.META_PIXEL_ID || "2251866841589597";
const GRAPH = `https://graph.facebook.com/${process.env.META_GRAPH_VERSION || "v25.0"}`;
const KIT = "https://api.kit.com/v4";
const KIT_BUYER_TAG = process.env.KIT_BUYER_TAG_ID || "26478287"; // "Walkabout buyer"
const KIT_BB_WAITLIST_TAG = process.env.KIT_BB_WAITLIST_TAG_ID || "22379675"; // "Barra Brain Waitlist"
const SITE = "https://barefootfishingsafaris.com.au";
const TOLERANCE_S = 300;

export const config = { api: { bodyParser: false } };

async function rawBody(req) {
  if (Buffer.isBuffer(req.rawBody)) return req.rawBody;
  const chunks = [];
  for await (const c of req) chunks.push(typeof c === "string" ? Buffer.from(c) : c);
  return Buffer.concat(chunks);
}

// Stripe signs every call: header "t=<time>,v1=<signature>", where the signature is an HMAC-SHA256 of
// "<time>.<body>" with the signing secret. Anything unsigned or older than 5 minutes is refused.
export function verifyStripe(raw, header, secret, nowS = Math.floor(Date.now() / 1000)) {
  if (!header || !secret) return false;
  const parts = {};
  String(header).split(",").forEach((p) => {
    const i = p.indexOf("=");
    if (i > 0) (parts[p.slice(0, i)] = parts[p.slice(0, i)] || []).push(p.slice(i + 1));
  });
  const t = parseInt((parts.t || [])[0], 10);
  if (!t || Math.abs(nowS - t) > TOLERANCE_S) return false;
  const want = crypto.createHmac("sha256", secret).update(`${t}.`).update(raw).digest();
  return (parts.v1 || []).some((sig) => {
    const got = Buffer.from(sig, "hex");
    return got.length === want.length && crypto.timingSafeEqual(got, want);
  });
}

async function stripeGet(path) {
  const r = await fetch(`https://api.stripe.com/v1${path}`, { headers: { Authorization: `Bearer ${process.env.STRIPE_SECRET_KEY}` } });
  const j = await r.json();
  if (!r.ok) throw new Error(`stripe-${r.status}`);
  return j;
}
async function stripePost(path, fields) {
  const body = Object.entries(fields).map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join("&");
  const r = await fetch(`https://api.stripe.com/v1${path}`, { method: "POST", body,
    headers: { Authorization: `Bearer ${process.env.STRIPE_SECRET_KEY}`, "Content-Type": "application/x-www-form-urlencoded" } });
  if (!r.ok) throw new Error(`stripe-${r.status}`);
  return r.json();
}

const sha = (v) => crypto.createHash("sha256").update(v).digest("hex");
const norm = (v) => String(v || "").trim().toLowerCase();

// ---------- 1. Meta Conversions API ----------
export function metaEvent(s, nowS = Math.floor(Date.now() / 1000), P = null) {
  const sum = orderSummary(s);
  const m = s.metadata || {};
  const cd = s.customer_details || {};
  const addr = (s.collected_information && s.collected_information.shipping_details && s.collected_information.shipping_details.address) || cd.address || {};
  const names = norm(cd.name).split(/\s+/).filter(Boolean);
  const user = {};
  const put = (k, v) => { if (v) user[k] = [sha(v)]; };
  put("em", norm(cd.email));
  put("ph", String(cd.phone || "").replace(/\D/g, ""));
  put("fn", names[0]);
  put("ln", names.length > 1 ? names[names.length - 1] : "");
  put("ct", norm(addr.city).replace(/[^a-z]/g, ""));
  put("st", norm(addr.state).replace(/[^a-z]/g, ""));
  put("zp", norm(addr.postal_code).replace(/\s/g, ""));
  put("country", norm(addr.country));
  if (s.customer) user.external_id = [sha(String(s.customer))];
  if (m.ip) user.client_ip_address = m.ip;
  if (m.ua) user.client_user_agent = m.ua;
  if (m.fbc) user.fbc = m.fbc;
  if (m.fbp) user.fbp = m.fbp;
  // A digital product (the calendar, or any later one): its own names. Without its settings, the calendar's are
  // known here and a later product falls back to its id.
  const digital = m.shop === "bitetime" || !!m.product;
  if (digital && !P && m.shop === "bitetime") P = { shop: "bitetime", meta_name: "Bite-Time Calendar", pages: { thanks: "/bite-time-thanks" },
    main: { content_id: "bite-time-calendar" }, addon: { key: "pack", content_id: "bite-time-location-pack" } };
  // value is what the buyer paid for this order (Stripe amount_total, in cents, / 100). content_category is the shop
  // ("bitetime", "walkabout" or a later product's), the same on the thanks pages' pixel events, so each shop's sales
  // can be told apart.
  const custom = { currency: sum.currency, value: sum.value, order_id: s.id,
    content_name: digital ? ((P && (P.meta_name || P.name)) || String(m.product)) : "Walkabout",
    content_category: digital ? ((P && P.shop) || String(m.shop || m.product)) : String(m.shop || "walkabout") };
  const thanks = digital ? ((P && P.pages && P.pages.thanks) || "/download").split("?")[0] : "/walkabout-thanks";
  if (digital && P) {
    const ids = contentIds(P, hasAddon(P, m));
    Object.assign(custom, { content_ids: ids, contents: ids.map((id) => ({ id, quantity: 1 })), content_type: "product", num_items: ids.length });
  } else if (sum.content_ids.length) Object.assign(custom, { content_ids: sum.content_ids, contents: sum.contents, content_type: "product", num_items: sum.num_items });
  return {
    event_name: sum.kind === "deposit" ? "Lead" : "Purchase",
    // Meta refuses events more than 7 days old; a late Stripe retry is sent with "now" instead.
    event_time: Math.max(Number(s.created) || nowS, nowS - 6 * 86400),
    event_id: s.id,
    action_source: "website",
    event_source_url: `${SITE}${thanks}`,
    user_data: user,
    custom_data: custom,
  };
}

export const biteTimePack = (m) => /(^|,)pack:/.test(String((m || {}).items || ""));
export const biteTimeIds = (m) => (biteTimePack(m) ? ["bite-time-calendar", "bite-time-location-pack"] : ["bite-time-calendar"]);

async function toMeta(s, P) {
  if ((s.metadata || {}).meta === "no") return "opted out";
  const token = process.env.META_CAPI_TOKEN;
  if (!token) return "not set up";
  const body = { data: [metaEvent(s, undefined, P)] };
  if (process.env.META_TEST_EVENT_CODE) body.test_event_code = process.env.META_TEST_EVENT_CODE;
  const r = await fetch(`${GRAPH}/${PIXEL_ID}/events?access_token=${encodeURIComponent(token)}`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !(j.events_received >= 1)) throw new Error(`meta-${r.status}-${(j.error && j.error.code) || "?"}`);
  return "yes";
}

// ---------- 2. Kit buyer tag ----------
export async function toKit(s) {
  if ((s.metadata || {}).shop !== "walkabout") return "deposit, not tagged";
  const key = process.env.KIT_API_KEY;
  if (!key) return "not set up";
  const cd = s.customer_details || {};
  const email = norm(cd.email);
  if (!email) return "no email";
  const kit = (path, body) => fetch(`${KIT}${path}`, {
    method: "POST", headers: { "X-Kit-Api-Key": key, "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify(body),
  });
  // Creates the subscriber, or finds the one already there (an unsubscribed person stays unsubscribed).
  let r = await kit("/subscribers", { email_address: email, first_name: String(cd.name || "").trim().split(/\s+/)[0] || null });
  let j = await r.json().catch(() => ({}));
  const id = j.subscriber && j.subscriber.id;
  if (!r.ok || !id) throw new Error(`kit-subscriber-${r.status}`);
  r = await kit(`/tags/${encodeURIComponent(KIT_BUYER_TAG)}/subscribers/${id}`, {});
  if (!r.ok) throw new Error(`kit-tag-${r.status}`);
  if ((s.metadata || {}).barra_brain_waitlist !== "yes") return "yes";
  // Ticked the Barra Brain box: on to the wait list too. A Stripe retry is safe, Kit tags are once only.
  r = await kit(`/tags/${encodeURIComponent(KIT_BB_WAITLIST_TAG)}/subscribers/${id}`, {});
  if (!r.ok) throw new Error(`kit-bbtag-${r.status}`);
  return "yes, + Barra Brain";
}

// ---------- 2b. Kit for a digital order: link field first (if the product has one), then the tags ----------
export function digitalKitSubscriber(s, P, secret) {
  const cd = s.customer_details || {};
  const kit = P.kit || {};
  const addon = hasAddon(P, s.metadata);
  const body = { email_address: norm(cd.email), first_name: String(cd.name || "").trim().split(/\s+/)[0] || null };
  if (kit.link_field) body.fields = { [kit.link_field]: digitalLinks(secret, P, s.id, addon).page };
  return { body, tags: [...(kit.tags || []), ...(addon ? kit.addon_tags || [] : [])].map(String) };
}
// The calendar's, as the tests know it.
export function biteTimeKitSubscriber(s, cfg, secret) { return digitalKitSubscriber(s, calendarProduct(cfg), secret); }
async function toKitDigital(s, P) {
  const key = process.env.KIT_API_KEY;
  if (!key) return "not set up";
  const secret = productSecret(P);
  if (!secret) throw new Error("no-product-secret");
  const sub = digitalKitSubscriber(s, P, secret);
  if (!sub.body.email_address) return "no email";
  if (!sub.tags.length && !sub.body.fields) return "no tags set";
  const kit = (method, path, body) => fetch(`${KIT}${path}`, {
    method, headers: { "X-Kit-Api-Key": key, "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify(body),
  });
  let r = await kit("POST", "/subscribers", sub.body);
  let j = await r.json().catch(() => ({}));
  const id = j.subscriber && j.subscriber.id;
  if (!r.ok || !id) throw new Error(`kit-subscriber-${r.status}`);
  // "Create" leaves an existing subscriber's fields alone, so the link is written again on its own.
  if (sub.body.fields) {
    r = await kit("PUT", `/subscribers/${id}`, { fields: sub.body.fields });
    if (!r.ok) throw new Error(`kit-field-${r.status}`);
  }
  for (const tag of sub.tags) {
    r = await kit("POST", `/tags/${encodeURIComponent(tag)}/subscribers/${id}`, {});
    if (!r.ok) throw new Error(`kit-tag-${r.status}`);
  }
  return sub.tags.length > 1 ? "yes, both tags" : "yes";
}

// ---------- 2c. The link email for a digital order, once per order ----------
async function toEmailDigital(s, P) {
  const secret = productSecret(P);
  if (!secret) throw new Error("no-product-secret");
  const to = String((s.customer_details || {}).email || "").trim();
  if (!to) return "no email";
  // The webhook's copy is a snapshot from the moment of payment: ask Stripe whether a retry already sent it.
  const fresh = await stripeGet(`/checkout/sessions/${encodeURIComponent(s.id)}`).catch(() => s);
  if ((fresh.metadata || {}).link_sent_at) return "already sent";
  // The same link as Kit's field (always the live site).
  const out = await sendLinkEmail(P, to, (s.customer_details || {}).name, digitalLinks(secret, P, s.id, hasAddon(P, s.metadata)).page);
  if (out === "sent") await stripePost(`/checkout/sessions/${encodeURIComponent(s.id)}`, { "metadata[link_sent_at]": String(Math.floor(Date.now() / 1000)) }).catch(() => {});
  return out;
}

// ---------- 3b. Sales log Sheet, the product's own tab ----------
// Columns: Date, Time (Darwin), Stripe order, Name, Email, State, Country, What, Main item, Add-on,
// Price (launch or full), Paid $, First came from, Last came from, Meta ad click, Sent to Meta, Kit.
// (On the calendar's "Bite-Time" tab the two item columns are headed Calendar and Location Pack.)
export const BITE_TIME_TAB = CALENDAR_SHEET.tab;
export function digitalRow(s, status, P) {
  const m = s.metadata || {};
  const cd = s.customer_details || {};
  const addr = cd.address || {};
  const addon = hasAddon(P, m);
  const sh = P.sheet || {};
  const at = new Date(((Number(s.created) || Date.now() / 1000) + 9.5 * 3600) * 1000).toISOString();
  const metaClick = readTouch(m.src_first).fb === "1" || readTouch(m.src_last).fb === "1" || !!m.fbc;
  const row = [
    at.slice(0, 10), at.slice(11, 16), s.id, cd.name || "", cd.email || "", addr.state || "", addr.country || "",
    addon ? (sh.what_both || P.name + " + add-on") : (sh.what_main || P.name), 1, addon ? 1 : 0, m.price || "", dollars(s.amount_total),
    cameFrom(m.src_first), cameFrom(m.src_last), metaClick ? "yes" : "no", status.meta, status.kit,
  ];
  return row.map((v) => (typeof v === "string" ? v.replace(/^[=+\-@]/, "'$&") : v));
}
export function biteTimeRow(s, status) { return digitalRow(s, status, { addon: { key: "pack" }, sheet: CALENDAR_SHEET, name: "Calendar" }); }
async function toSheetDigital(s, P, status, vercelNote) {
  const id = process.env.SALES_LOG_SHEET_ID;
  if (!id) return "not set up";
  const tab = (P.sheet || {}).tab;
  if (!tab) return "no tab set";
  const token = await googleWriter(vercelNote);
  const base = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(id)}/values`;
  const auth = { Authorization: `Bearer ${token}` };
  let r = await fetch(`${base}/${encodeURIComponent(`${tab}!C:C`)}`, { headers: auth });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`sheet-read-${r.status}`);
  if ((j.values || []).some((row) => row[0] === s.id)) return "already there";
  r = await fetch(`${base}/${encodeURIComponent(`${tab}!A1`)}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`, {
    method: "POST", headers: Object.assign({ "Content-Type": "application/json" }, auth),
    body: JSON.stringify({ values: [digitalRow(s, status, P)] }),
  });
  if (!r.ok) throw new Error(`sheet-append-${r.status}`);
  return "yes";
}

// ---------- 3. Sales log Sheet ----------
let googlePass = null;
export async function googleWriter(vercelNote) {
  if (googlePass && Date.now() < googlePass.until) return googlePass.token;
  const provider = String(process.env.GOOGLE_WORKLOAD_PROVIDER || "").trim().replace(/^\/+/, "");
  const account = String(process.env.GOOGLE_STOCK_READER || "").trim();
  if (!provider || !account || !vercelNote) throw new Error("google-not-set-up");
  const post = (url, body, bearer) => fetch(url, {
    method: "POST",
    headers: Object.assign({ "Content-Type": "application/json" }, bearer ? { Authorization: `Bearer ${bearer}` } : {}),
    body: JSON.stringify(body),
  });
  let r = await post("https://sts.googleapis.com/v1/token", {
    grantType: "urn:ietf:params:oauth:grant-type:token-exchange",
    audience: `//iam.googleapis.com/${provider}`,
    scope: "https://www.googleapis.com/auth/cloud-platform",
    requestedTokenType: "urn:ietf:params:oauth:token-type:access_token",
    subjectTokenType: "urn:ietf:params:oauth:token-type:jwt",
    subjectToken: String(vercelNote),
  });
  let j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) throw new Error(`google-sts-${r.status}`);
  // Sheets access only reaches files shared with the service account: Editor on the sales log, Viewer on the Manifest.
  r = await post(`https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/${encodeURIComponent(account)}:generateAccessToken`,
    { scope: ["https://www.googleapis.com/auth/spreadsheets"], lifetime: "3600s" }, j.access_token);
  j = await r.json().catch(() => ({}));
  if (!r.ok || !j.accessToken) throw new Error(`google-account-${r.status}`);
  googlePass = { token: j.accessToken, until: Date.now() + 50 * 60 * 1000 };
  return googlePass.token;
}

const dollars = (c) => Math.round(Number(c) || 0) / 100;
export function orderRef(id) { return "WKB-" + String(id).slice(-6); }

// Where a visit came from, in a few words: "instagram / organic / reel-tip", "l.instagram.com", or "direct".
function cameFrom(line) {
  if (!line) return "";
  const t = readTouch(line);
  const tags = [t.s, t.m, t.t || t.c].filter(Boolean).join(" / ");
  const out = tags || t.r || "direct";
  return out + (t.fb === "1" && !/facebook|instagram/.test(out) ? " (Meta ad click)" : "");
}

const GARMENT = { "shirt-collared": "collared shirt", "shirt-hooded": "hooded shirt", shorts: "footy shorts" };
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

// The row for the Orders tab of "Walkabout Launch - Sales Log (PRIVATE)", in the same columns the launch
// orders were typed in by hand (A to V), so the Summary tab's sums and the post runs (Trev) work as before.
// Column V (Packing notes) is left empty for the post run. W to AB are new: where the buyer came from.
export function salesRow(s, status) {
  const m = s.metadata || {};
  const cd = s.customer_details || {};
  const ship = (s.collected_information && s.collected_information.shipping_details) || {};
  const addr = ship.address || cd.address || {};
  const items = {};
  String(m.items || "").split(",").forEach((p) => { const i = p.lastIndexOf(":"); const n = parseInt(p.slice(i + 1), 10); if (i > 0 && n > 0) items[p.slice(0, i)] = (items[p.slice(0, i)] || 0) + n; });
  const c = { spin: 0, bait: 0, pairs: 0, kits: 0, rods: 0, collared: 0, hooded: 0, shorts: 0 };
  const words = [];
  const garment = (sku, n) => { if (sku === "shirt-collared") c.collared += n; else if (sku === "shirt-hooded") c.hooded += n; else if (sku === "shorts") c.shorts += n; };
  for (const [key, n] of Object.entries(items)) {
    if (key === "rod-spin") { c.spin += n; c.rods += n; words.push(plural(n, "single spin rod", "single spin rods")); }
    else if (key === "rod-baitcast") { c.bait += n; c.rods += n; words.push(plural(n, "single baitcast rod", "single baitcast rods")); }
    else if (key === "pair" || key === "pair-spin" || key === "pair-baitcast") {
      c.pairs += n; c.rods += 2 * n;
      words.push(plural(n, "Pair", "Pairs") + (key === "pair-spin" ? " (two spin)" : key === "pair-baitcast" ? " (two baitcast)" : ""));
    } else if (key.startsWith("kit|")) {
      const [, shirt, shirtSize, shortsSize] = key.split("|");
      c.kits += n; c.rods += 2 * n; garment(shirt, n); garment("shorts", n);
      words.push(`${plural(n, "Kit", "Kits")} (${GARMENT[shirt] || shirt} ${shirtSize}, footy shorts ${shortsSize})`);
    } else {
      const [sku, size] = key.split("|");
      garment(sku, n);
      words.push(`${plural(n, GARMENT[sku] || sku, (GARMENT[sku] || sku) + "s")} (${size})`);
    }
  }
  const covers = parseInt(m.reel_covers, 10) || 0;
  const t = s.total_details || {};
  const at = new Date(((Number(s.created) || Date.now() / 1000) + 9.5 * 3600) * 1000).toISOString();
  const codes = (s.discounts || []).map((d) => (d.promotion_code && d.promotion_code.code) || (d.coupon && d.coupon.name) || "").filter(Boolean).join(", ");
  const metaClick = readTouch(m.src_first).fb === "1" || readTouch(m.src_last).fb === "1" || !!m.fbc;
  const row = [
    at.slice(0, 10), at.slice(11, 16), s.id, cd.name || ship.name || "", cd.email || "", addr.state || "", addr.country || "",
    words.join(", ") + (covers ? `. Reel covers: ${covers}` : ""),
    c.spin, c.bait, c.pairs, c.kits, c.rods, c.collared, c.hooded, c.shorts,
    m.founding === "yes" ? "yes" : "no", dollars(t.amount_shipping), dollars(s.amount_total), m.barra_brain_waitlist === "yes" ? "yes" : "no",
    m.items || "", alreadyPosted(s),
    cameFrom(m.src_first), cameFrom(m.src_last), codes, metaClick ? "yes" : "no", status.meta, status.kit,
  ];
  // Nothing a buyer or a link typed can become a spreadsheet formula.
  return row.map((v) => (typeof v === "string" ? v.replace(/^[=+\-@]/, "'$&") : v));
}

// A code made for someone whose rod went out before they paid carries the packing note in its Stripe
// metadata ("already_posted"), e.g. "POSTED Wed 9 Dec (M01, before payment). Do not post again."
// That note goes in the packing notes column (V), so the next post run skips the order.
function alreadyPosted(s) {
  for (const d of s.discounts || []) {
    const pc = d && d.promotion_code;
    const note = pc && typeof pc === "object" && pc.metadata && pc.metadata.already_posted;
    if (note) return String(note).slice(0, 200);
  }
  return "";
}

async function toSheet(s, status, vercelNote) {
  const id = process.env.SALES_LOG_SHEET_ID;
  if (!id) return "not set up";
  // Deposits for the next batch are not orders to post, so they stay out of the Orders tab (Stripe has them).
  if ((s.metadata || {}).shop !== "walkabout") return "deposit, not logged";
  const token = await googleWriter(vercelNote);
  const base = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(id)}/values`;
  const auth = { Authorization: `Bearer ${token}` };
  let r = await fetch(`${base}/${encodeURIComponent("Orders!C:C")}`, { headers: auth });
  let j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`sheet-read-${r.status}`);
  // Already there (added by the hourly sales-log task, typed in by hand, or a Stripe retry): never added twice.
  // Only the "came from" columns W to AB of that row are filled in; A to U are never touched, and the packing
  // notes in V only get the already-posted note, and only while V is empty.
  const at = (j.values || []).findIndex((row) => row[0] === s.id);
  if (at >= 0) {
    const n = at + 1;
    const posted = alreadyPosted(s);
    if (posted) {
      r = await fetch(`${base}/${encodeURIComponent(`Orders!V${n}`)}`, { headers: auth });
      j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(`sheet-read-${r.status}`);
      if (!((j.values || [])[0] || [])[0]) {
        r = await fetch(`${base}/${encodeURIComponent(`Orders!V${n}`)}?valueInputOption=RAW`, {
          method: "PUT", headers: Object.assign({ "Content-Type": "application/json" }, auth),
          body: JSON.stringify({ values: [[posted]] }),
        });
        if (!r.ok) throw new Error(`sheet-update-${r.status}`);
      }
    }
    r = await fetch(`${base}/${encodeURIComponent(`Orders!W${n}:AB${n}`)}?valueInputOption=USER_ENTERED`, {
      method: "PUT", headers: Object.assign({ "Content-Type": "application/json" }, auth),
      body: JSON.stringify({ values: [salesRow(s, status).slice(22)] }),
    });
    if (!r.ok) throw new Error(`sheet-update-${r.status}`);
    return "already there, came-from added";
  }
  r = await fetch(`${base}/${encodeURIComponent("Orders!A1")}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`, {
    method: "POST", headers: Object.assign({ "Content-Type": "application/json" }, auth),
    body: JSON.stringify({ values: [salesRow(s, status)] }),
  });
  if (!r.ok) throw new Error(`sheet-append-${r.status}`);
  return "yes";
}

async function settle(p) {
  try { return { ok: true, value: await p }; } catch (e) { return { ok: false, value: `failed (${e.message})` }; }
}

export default async function handler(req, res) {
  if (req.method === "GET") {
    res.setHeader("Cache-Control", "no-store");
    const has = (k) => !!process.env[k];
    return res.status(200).json({ ok: true, settings: {
      stripe_signing_secret: has("STRIPE_WEBHOOK_SECRET"), stripe_key: has("STRIPE_SECRET_KEY"), meta: has("META_CAPI_TOKEN"),
      meta_test_mode: has("META_TEST_EVENT_CODE"), kit: has("KIT_API_KEY"), sales_log: has("SALES_LOG_SHEET_ID"),
      google: has("GOOGLE_WORKLOAD_PROVIDER") && has("GOOGLE_STOCK_READER"), bite_time: has("BITETIME_SECRET"), shop_secret: has("SHOP_SECRET"), link_email: has("RESEND_API_KEY") } });
  }
  if (req.method !== "POST") { res.setHeader("Allow", "GET, POST"); return res.status(405).json({ ok: false }); }

  const raw = await rawBody(req);
  if (!verifyStripe(raw, req.headers["stripe-signature"], process.env.STRIPE_WEBHOOK_SECRET)) {
    return res.status(400).json({ ok: false, error: "bad signature" });
  }
  let event;
  try { event = JSON.parse(raw.toString("utf8")); } catch (e) { return res.status(400).json({ ok: false }); }

  const paidTypes = ["checkout.session.completed", "checkout.session.async_payment_succeeded"];
  let s = event && event.data && event.data.object;
  if (!paidTypes.includes(event.type) || !s || s.object !== "checkout.session") return res.status(200).json({ ok: true, ignored: event.type });
  const shopName = s.metadata && s.metadata.shop;
  // A digital product: the calendar (shop "bitetime") or any later one (metadata.product).
  if (shopName === "bitetime" || (s.metadata && s.metadata.product)) {
    if (s.payment_status !== "paid") return res.status(200).json({ ok: true, ignored: "not paid yet" });
    const vnote = req.headers["x-vercel-oidc-token"] || process.env.VERCEL_OIDC_TOKEN;
    const found = await settle(resolveProduct(s.metadata, req.headers.host));
    const P = found.ok && found.value ? found : { ok: false, value: found.ok ? "failed (not a product)" : found.value };
    const [meta, kit] = await Promise.all([settle(toMeta(s, P.ok ? P.value : null)), P.ok ? settle(toKitDigital(s, P.value)) : Promise.resolve(P)]);
    const sheet = P.ok ? await settle(toSheetDigital(s, P.value, { meta: meta.value, kit: kit.value }, vnote)) : P;
    const email = P.ok ? await settle(toEmailDigital(s, P.value)) : P;
    if (!email.ok) console.error("stripe-webhook digital email", s.id.slice(-6), email.value);
    const result = { shop: shopName, meta: meta.value, kit: kit.value, sheet: sheet.value, email: email.value };
    if (!meta.ok || !kit.ok || !sheet.ok) {
      console.error("stripe-webhook digital", s.id.slice(-6), JSON.stringify(result));
      return res.status(500).json({ ok: false, ...result });
    }
    return res.status(200).json({ ok: true, ...result });
  }
  if ((shopName !== "walkabout" && shopName !== "walkabout-waitlist") || s.payment_status !== "paid") {
    return res.status(200).json({ ok: true, ignored: "not a paid Walkabout order" });
  }
  // The full order with any promotion code spelled out. If Stripe can't be asked, the webhook's copy will do.
  try { s = await stripeGet(`/checkout/sessions/${encodeURIComponent(s.id)}?expand[]=discounts.promotion_code`); } catch (e) {}

  const [meta, kit] = await Promise.all([settle(toMeta(s)), settle(toKit(s))]);
  const sheet = await settle(toSheet(s, { meta: meta.value, kit: kit.value }, req.headers["x-vercel-oidc-token"] || process.env.VERCEL_OIDC_TOKEN));
  const result = { meta: meta.value, kit: kit.value, sheet: sheet.value };
  if (!meta.ok || !kit.ok || !sheet.ok) {
    console.error("stripe-webhook", orderRef(s.id), JSON.stringify(result));
    return res.status(500).json({ ok: false, ...result });
  }
  return res.status(200).json({ ok: true, ...result });
}
