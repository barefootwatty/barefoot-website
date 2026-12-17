// Meta ad spend by day, for Watty's own sales apps. Runs on Vercel, so it works with the Mac asleep.
//
// WHY THIS EXISTS: the Bite-Time Calendar sales app reads sales live from Stripe, but the ad spend
// had to be typed in by hand. This asks Meta for the spend each time the app is opened, so nobody
// has to copy it across.
//
//   /api/ad-spend?key=...                      daily spend for campaigns whose name holds "Bite-Time"
//   /api/ad-spend?key=...&match=Walkabout      the same for another campaign name
//   /api/ad-spend?key=...&since=2026-12-14     from another start date (default: the calendar launch)
//   /api/ad-spend?check=1                      whether the settings are there and Meta answers (no figures)
//
// SETUP (environment variables in the Vercel dashboard, never in this repo):
//   AD_SPEND_KEY        any long random string; the sales app sends it. Without it, no figures go out.
//   META_AD_ACCOUNT_ID  the ad account's number (with or without "act_").
//   META_ADS_TOKEN      a Meta token that can read ad results (ads_read). If it is not set, the
//                       Conversions API token (META_CAPI_TOKEN) is tried instead.
//
// WHAT COMES OUT: day, campaign name and amount spent. Nothing about people. Read only: nothing here
// changes a campaign, a budget or an ad.

import crypto from "crypto";

const GRAPH = `https://graph.facebook.com/${process.env.META_GRAPH_VERSION || "v25.0"}`;
const DEFAULT_SINCE = "2026-12-14";
const DAY = /^\d{4}-\d{2}-\d{2}$/;

const json = (res, code, obj) => { res.setHeader("Cache-Control", "no-store"); res.setHeader("X-Robots-Tag", "noindex"); return res.status(code).json(obj); };

function sameKey(given, want) {
  const a = Buffer.from(String(given || "")), b = Buffer.from(String(want || ""));
  return a.length > 0 && a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function accountId(v) {
  const n = String(v || "").replace(/^act_/, "").replace(/\D/g, "");
  return n ? "act_" + n : "";
}

// Today in Darwin (no daylight saving), as YYYY-MM-DD.
export function darwinToday(now = Date.now()) {
  return new Date(now + 9.5 * 3600e3).toISOString().slice(0, 10);
}

// Meta's insight rows -> [{ day, campaign, amount }], one per day per campaign, oldest first.
// Only campaigns whose name holds `match` (any case) are kept.
export function toRows(data, match) {
  const want = String(match || "").toLowerCase();
  const rows = [];
  for (const r of Array.isArray(data) ? data : []) {
    const name = String(r.campaign_name || "");
    if (want && !name.toLowerCase().includes(want)) continue;
    const day = String(r.date_start || "");
    const amount = Math.round(parseFloat(r.spend || "0") * 100) / 100;
    if (!DAY.test(day) || !isFinite(amount)) continue;
    rows.push({ day, campaign: name.slice(0, 120), amount });
  }
  rows.sort((a, b) => a.day.localeCompare(b.day) || a.campaign.localeCompare(b.campaign));
  return rows;
}

async function insights({ account, token, since, until, match, fetchFn = fetch }) {
  const params = new URLSearchParams({
    level: "campaign",
    fields: "campaign_name,spend",
    time_increment: "1",
    time_range: JSON.stringify({ since, until }),
    filtering: JSON.stringify([{ field: "campaign.name", operator: "CONTAIN", value: match }]),
    limit: "500",
    access_token: token,
  });
  let url = `${GRAPH}/${account}/insights?${params}`;
  const data = [];
  for (let page = 0; url && page < 10; page++) {
    const r = await fetchFn(url);
    const body = await r.json().catch(() => ({}));
    if (!r.ok || body.error) {
      const msg = (body.error && (body.error.message || body.error.type)) || `Meta answered ${r.status}`;
      throw new Error(String(msg).replace(/access_token=[^&\s]+/g, "access_token=…").slice(0, 300));
    }
    data.push(...(body.data || []));
    url = body.paging && body.paging.next ? body.paging.next : "";
  }
  return data;
}

export default async function handler(req, res, deps = {}) {
  if (req.method !== "GET") { res.setHeader("Allow", "GET"); return json(res, 405, { ok: false, error: "Method not allowed" }); }
  const env = deps.env || process.env;
  const q = req.query || {};
  const account = accountId(env.META_AD_ACCOUNT_ID);
  const token = env.META_ADS_TOKEN || env.META_CAPI_TOKEN || "";
  const settings = { key: !!env.AD_SPEND_KEY, account: !!account, ads_token: !!env.META_ADS_TOKEN, capi_token: !!env.META_CAPI_TOKEN };

  if (q.check) {
    if (!account || !token) return json(res, 200, { ok: false, settings, meta: "not tried" });
    try {
      const today = darwinToday();
      await insights({ account, token, since: today, until: today, match: "Bite-Time", fetchFn: deps.fetchFn });
      return json(res, 200, { ok: !!env.AD_SPEND_KEY, settings, meta: "answers", token_used: env.META_ADS_TOKEN ? "META_ADS_TOKEN" : "META_CAPI_TOKEN" });
    } catch (e) {
      return json(res, 200, { ok: false, settings, meta: "refused", why: e.message, token_used: env.META_ADS_TOKEN ? "META_ADS_TOKEN" : "META_CAPI_TOKEN" });
    }
  }

  if (!env.AD_SPEND_KEY || !sameKey(q.key, env.AD_SPEND_KEY)) return json(res, 403, { ok: false, error: "Wrong or missing key" });
  if (!account || !token) return json(res, 503, { ok: false, error: "Meta ad account or token not set in Vercel", settings });

  const match = String(q.match || "Bite-Time").replace(/[^\w .&-]/g, "").slice(0, 60) || "Bite-Time";
  const since = DAY.test(String(q.since || "")) ? String(q.since) : DEFAULT_SINCE;
  const until = darwinToday();
  if (since > until) return json(res, 400, { ok: false, error: "Start date is in the future" });

  try {
    const rows = toRows(await insights({ account, token, since, until, match, fetchFn: deps.fetchFn }), match);
    const total = Math.round(rows.reduce((a, r) => a + r.amount, 0) * 100) / 100;
    return json(res, 200, { ok: true, match, since, until, currency: "AUD", total, rows });
  } catch (e) {
    return json(res, 502, { ok: false, error: e.message });
  }
}
