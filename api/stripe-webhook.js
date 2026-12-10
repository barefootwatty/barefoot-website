// Stripe webhook: Stripe calls https://barefootfishingsafaris.com.au/api/stripe-webhook the moment a
// Walkabout checkout is paid. For each paid order this:
//   1. tells Meta about the sale from our server (the Conversions API), with the same event id as the
//      thanks page's pixel event (the Stripe checkout id), so Meta counts it once, and still gets it when the
//      buyer's browser blocks the pixel. Skipped if the buyer said no to the Meta pixel on our site.
//   2. tags the buyer "Walkabout buyer" in Kit (orders only, not deposits). Kit then sends its welcome email.
//      Someone who unsubscribed stays unsubscribed: Kit's "create subscriber" never changes that.
//   3. adds one row to the Google Sheet "Walkabout sales log": the date, order ref, items, money, any code
//      used, where the buyer first and last came from, and whether 1 and 2 worked. No name, email or address.
// Each step runs on its own: one failing never stops the others. If any step fails, the answer to Stripe is
// an error, so Stripe tries again later (for up to 3 days). A retry never doubles anything: Meta drops the
// repeat by its event id, Kit tags are once only, and the Sheet row is only added if the order ref isn't there.
//
// SETUP (environment variables, set in the Vercel dashboard, never in this repo):
//   STRIPE_WEBHOOK_SECRET  the "signing secret" Stripe shows for this webhook (starts whsec_). Secret.
//   META_CAPI_TOKEN        a Conversions API access token made in Meta Events Manager for the pixel. Secret.
//   KIT_API_KEY            a Kit v4 API key (Kit > Settings > Developer). Secret.
//   SALES_LOG_SHEET_ID     the "Walkabout sales log" Sheet's id (the long code in its web address).
//   META_TEST_EVENT_CODE   only while testing: Meta's test code, so events show under "Test events".
// It also uses STRIPE_SECRET_KEY, GOOGLE_STOCK_READER and GOOGLE_WORKLOAD_PROVIDER (see walkabout-checkout.js).
// The Google service account needs Editor access to the sales log Sheet (it only has Viewer on the Merch
// Manifest). A step whose settings are missing is skipped and shown as "not set up" in the Sheet.
//
// Health check: GET /api/stripe-webhook shows which settings are present (never their values).

import crypto from "node:crypto";
import { orderSummary, readTouch } from "./_tracking.js";

const PIXEL_ID = process.env.META_PIXEL_ID || "2251866841589597";
const GRAPH = `https://graph.facebook.com/${process.env.META_GRAPH_VERSION || "v25.0"}`;
const KIT = "https://api.kit.com/v4";
const KIT_BUYER_TAG = process.env.KIT_BUYER_TAG_ID || "26478287"; // "Walkabout buyer"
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

const sha = (v) => crypto.createHash("sha256").update(v).digest("hex");
const norm = (v) => String(v || "").trim().toLowerCase();

// ---------- 1. Meta Conversions API ----------
export function metaEvent(s, nowS = Math.floor(Date.now() / 1000)) {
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
  const custom = { currency: sum.currency, value: sum.value, order_id: s.id, content_name: "Walkabout" };
  if (sum.content_ids.length) Object.assign(custom, { content_ids: sum.content_ids, contents: sum.contents, content_type: "product", num_items: sum.num_items });
  return {
    event_name: sum.kind === "deposit" ? "Lead" : "Purchase",
    // Meta refuses events more than 7 days old; a late Stripe retry is sent with "now" instead.
    event_time: Math.max(Number(s.created) || nowS, nowS - 6 * 86400),
    event_id: s.id,
    action_source: "website",
    event_source_url: `${SITE}/walkabout-thanks`,
    user_data: user,
    custom_data: custom,
  };
}

async function toMeta(s) {
  if ((s.metadata || {}).meta === "no") return "opted out";
  const token = process.env.META_CAPI_TOKEN;
  if (!token) return "not set up";
  const body = { data: [metaEvent(s)] };
  if (process.env.META_TEST_EVENT_CODE) body.test_event_code = process.env.META_TEST_EVENT_CODE;
  const r = await fetch(`${GRAPH}/${PIXEL_ID}/events?access_token=${encodeURIComponent(token)}`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !(j.events_received >= 1)) throw new Error(`meta-${r.status}-${(j.error && j.error.code) || "?"}`);
  return "yes";
}

// ---------- 2. Kit buyer tag ----------
async function toKit(s) {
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
  return "yes";
}

// ---------- 3. Sales log Sheet ----------
let googlePass = null;
async function googleWriter(vercelNote) {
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

export function salesRow(s, status) {
  const m = s.metadata || {};
  const f = readTouch(m.src_first), l = readTouch(m.src_last);
  const t = s.total_details || {};
  const darwin = new Date(((Number(s.created) || Date.now() / 1000) + 9.5 * 3600) * 1000).toISOString().slice(0, 16).replace("T", " ");
  const codes = (s.discounts || []).map((d) => (d.promotion_code && d.promotion_code.code) || (typeof d.promotion_code === "string" ? d.promotion_code : "") || (d.coupon && d.coupon.name) || "").filter(Boolean).join(", ");
  const metaClick = f.fb === "1" || l.fb === "1" || !!m.fbc;
  return [
    darwin, orderRef(s.id), m.shop === "walkabout-waitlist" ? "Deposit" : "Order", m.items || "",
    dollars(s.amount_subtotal), dollars(t.amount_shipping), dollars(t.amount_discount), dollars(s.amount_total), codes,
    f.s || "", f.m || "", f.c || "", f.t || "", f.r || "", f.p || "",
    l.s || "", l.m || "", l.c || "", l.t || "", l.r || "", l.p || "",
    metaClick ? "yes" : "no", status.meta, status.kit,
  ].map((v) => (typeof v === "string" ? v.replace(/^[=+\-@]/, "'$&") : v));
}

async function toSheet(s, status, vercelNote) {
  const id = process.env.SALES_LOG_SHEET_ID;
  if (!id) return "not set up";
  const token = await googleWriter(vercelNote);
  const base = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(id)}/values`;
  const auth = { Authorization: `Bearer ${token}` };
  let r = await fetch(`${base}/${encodeURIComponent("Sales!B:B")}`, { headers: auth });
  let j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`sheet-read-${r.status}`);
  const ref = orderRef(s.id);
  if ((j.values || []).some((row) => row[0] === ref)) return "already there";
  r = await fetch(`${base}/${encodeURIComponent("Sales!A1")}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`, {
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
      google: has("GOOGLE_WORKLOAD_PROVIDER") && has("GOOGLE_STOCK_READER") } });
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
