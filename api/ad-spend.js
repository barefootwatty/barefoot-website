// Meta ad spend by day, for Watty's own sales apps. Runs on Vercel, so it works with the Mac asleep.
//
// WHY THIS EXISTS: the Bite-Time Calendar sales app reads sales live from Stripe, but the ad spend
// had to be typed in by hand. This asks Meta for the spend each time the app is opened, so nobody
// has to copy it across.
//
//   /api/ad-spend?key=...                      daily spend for campaigns whose name holds "Bite-Time"
//   /api/ad-spend?key=...&match=Walkabout      the same for another campaign name
//   /api/ad-spend?key=...&since=2026-12-14     from another start date (default: the calendar launch)
//   /api/ad-spend?key=...&level=ad             one row per day per ad, with the ad's tag (see "BY AD" below)
//   /api/ad-spend?key=...&list=ads             every ad on now or still to start, with its link tags (no figures)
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
//
// BY AD (level=ad): { day, campaign, ad, ad_id, tag, amount, impressions, link_clicks, landing_page_views,
// checkouts, purchases }. "tag" is the t= value the website puts on the order of a buyer who clicked that ad: the
// link's utm_content, read as assets/walkabout-source.js reads it, from the ad's URL parameters, else its link, as they
// are set today. Empty if the ad's link has none. "purchases" is Meta's count of the "Calendar purchase" custom
// conversion; a row without it falls back to the pixel's plain Purchase, which also counts a rod bought by someone
// who clicked a calendar ad.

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

// ---------- level=ad ----------
const CALENDAR_PURCHASE = "offsite_conversion.custom.1581642663981575"; // Meta custom conversion "Calendar purchase"

const AD_FIELDS = "id,name,effective_status,adset{id,name,start_time},campaign{id,name},creative{url_tags,link_url,object_url,object_story_spec,asset_feed_spec}";

// The same tidy-up the website does to a link tag: clip() in assets/walkabout-source.js.
const clipTag = (v) => String(v || "").replace(/[^\w .:\/@+~-]/g, "").trim().slice(0, 60);

// Every link an ad can send people to, in order.
export function adLinks(creative) {
  const c = creative || {}, spec = c.object_story_spec || {}, out = [];
  const add = (v) => { if (typeof v === "string" && /^https?:\/\//i.test(v)) out.push(v); };
  const cta = (d) => add(d && d.call_to_action && d.call_to_action.value && d.call_to_action.value.link);
  for (const d of [spec.link_data, spec.video_data, spec.template_data, spec.photo_data]) {
    if (!d) continue;
    add(d.link); cta(d);
    for (const k of d.child_attachments || []) { add(k.link); cta(k); }
  }
  for (const l of (c.asset_feed_spec && c.asset_feed_spec.link_urls) || []) add(l.website_url);
  add(c.link_url); add(c.object_url);
  return out;
}

// The t= the website records for a click on this ad: utm_content from the ad's URL parameters, else from the link itself.
// Where both have one, the URL parameters win. A copied ad keeps the old ad's tag in its link, and its buyers' orders
// carry the URL parameters' tag (checked against the calendar orders, Dec 2026). Meta's {{ad.name}} style words are filled in.
export function adTag(ad) { return adUtm(ad, "utm_content"); }
export function adUtm(ad, key) {
  const a = ad || {}, c = a.creative || {};
  const fill = { "ad.name": a.name, "ad.id": a.id, "adset.name": a.adset && a.adset.name, "adset.id": a.adset && a.adset.id,
    "campaign.name": a.campaign && a.campaign.name, "campaign.id": a.campaign && a.campaign.id };
  const query = (link) => { const bare = link.split("#")[0], i = bare.indexOf("?"); return i < 0 ? "" : bare.slice(i + 1); };
  for (const part of [String(c.url_tags || "").replace(/^[?&]+/, ""), ...adLinks(c).map(query)]) {
    const raw = new URLSearchParams(part).get(key) || "";
    const tag = clipTag(raw.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (m, k) => (k in fill ? fill[k] || "" : m)));
    if (tag) return tag;
  }
  return "";
}

const count = (v) => { const n = Math.round(parseFloat(v || "0")); return isFinite(n) ? n : 0; };
// The first of these actions that Meta gives on the row.
function action(actions, ...types) {
  for (const t of types) {
    const hit = (Array.isArray(actions) ? actions : []).find((a) => a && a.action_type === t);
    if (hit) return count(hit.value);
  }
  return 0;
}

// Meta's ad rows -> one row per day per ad, oldest first.
export function toAdRows(data, match, tags) {
  const want = String(match || "").toLowerCase();
  const rows = [];
  for (const r of Array.isArray(data) ? data : []) {
    const name = String(r.campaign_name || "");
    if (want && !name.toLowerCase().includes(want)) continue;
    const day = String(r.date_start || "");
    const amount = Math.round(parseFloat(r.spend || "0") * 100) / 100;
    if (!DAY.test(day) || !isFinite(amount)) continue;
    const id = String(r.ad_id || "");
    rows.push({ day, campaign: name.slice(0, 120), ad: String(r.ad_name || "").slice(0, 120), ad_id: id, tag: (tags && tags[id]) || "", amount,
      impressions: count(r.impressions), link_clicks: count(r.inline_link_clicks),
      landing_page_views: action(r.actions, "landing_page_view"),
      checkouts: action(r.actions, "offsite_conversion.fb_pixel_initiate_checkout", "initiate_checkout"),
      purchases: action(r.actions, CALENDAR_PURCHASE, "offsite_conversion.fb_pixel_purchase", "purchase") });
  }
  rows.sort((a, b) => a.day.localeCompare(b.day) || a.campaign.localeCompare(b.campaign) || a.ad.localeCompare(b.ad) || a.ad_id.localeCompare(b.ad_id));
  return rows;
}

async function byAd({ account, token, since, until, match, fetchFn = fetch }) {
  const data = await pages(`${GRAPH}/${account}/insights?${new URLSearchParams({ level: "ad",
    fields: "campaign_name,ad_name,ad_id,spend,impressions,inline_link_clicks,actions", time_increment: "1",
    time_range: JSON.stringify({ since, until }),
    filtering: JSON.stringify([{ field: "campaign.name", operator: "CONTAIN", value: match }]),
    limit: "500", access_token: token })}`, fetchFn);
  // The ads behind those rows, on or off, each looked up on its own, ten at a time.
  const ids = [...new Set(data.map((r) => String(r.ad_id || "")).filter((v) => /^\d+$/.test(v)))], tags = {};
  const q = new URLSearchParams({ access_token: token,
    fields: AD_FIELDS });
  for (let i = 0; i < ids.length; i += 10)
    await Promise.all(ids.slice(i, i + 10).map(async (id) => { tags[id] = adTag(await askMeta(`${GRAPH}/${id}?${q}`, fetchFn)); }));
  return toAdRows(data, match, tags);
}

// Every ad on now or still to start (paused and finished ones are left out), with the four link tags a buyer from it carries.
async function listAds({ account, token, match, fetchFn = fetch }) {
  const camps = (await pages(`${GRAPH}/${account}/campaigns?${new URLSearchParams({ fields: "id,name", limit: "200", access_token: token })}`, fetchFn))
    .filter((c) => String(c.name || "").toLowerCase().includes(match.toLowerCase()));
  const out = [];
  for (const c of camps) {
    const ads = await pages(`${GRAPH}/${c.id}/ads?${new URLSearchParams({ fields: AD_FIELDS, limit: "50", access_token: token })}`, fetchFn);
    for (const ad of ads) {
      const status = String(ad.effective_status || "");
      if (/PAUSED|ARCHIVED|DELETED/.test(status)) continue;
      const set = ad.adset || {};
      out.push({ campaign: c.name, ad_set: set.name || "", starts: set.start_time || "", status, ad: ad.name || "", ad_id: String(ad.id || ""),
        source: adUtm(ad, "utm_source"), medium: adUtm(ad, "utm_medium"), utm_campaign: adUtm(ad, "utm_campaign"), tag: adTag(ad) });
    }
  }
  return out.sort((a, b) => a.starts.localeCompare(b.starts) || a.ad.localeCompare(b.ad));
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
  return pages(`${GRAPH}/${account}/insights?${params}`, fetchFn);
}

// One question to Meta. Its error is passed on without the token.
async function askMeta(url, fetchFn) {
  const r = await fetchFn(url);
  const body = await r.json().catch(() => ({}));
  if (!r.ok || body.error) {
    const msg = (body.error && (body.error.message || body.error.type)) || `Meta answered ${r.status}`;
    throw new Error(String(msg).replace(/access_token=[^&\s]+/g, "access_token=…").slice(0, 300));
  }
  return body;
}

// Every page of one Meta answer.
async function pages(url, fetchFn = fetch) {
  const data = [];
  for (let page = 0; url && page < 10; page++) {
    const body = await askMeta(url, fetchFn);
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
    if (q.list === "ads") return json(res, 200, { ok: true, list: "ads", match, ads: await listAds({ account, token, match, fetchFn: deps.fetchFn }) });
    if (q.level === "ad") {
      const rows = await byAd({ account, token, since, until, match, fetchFn: deps.fetchFn });
      const total = Math.round(rows.reduce((a, r) => a + r.amount, 0) * 100) / 100;
      return json(res, 200, { ok: true, level: "ad", match, since, until, currency: "AUD", total, rows });
    }
    const rows = toRows(await insights({ account, token, since, until, match, fetchFn: deps.fetchFn }), match);
    const total = Math.round(rows.reduce((a, r) => a + r.amount, 0) * 100) / 100;
    return json(res, 200, { ok: true, match, since, until, currency: "AUD", total, rows });
  } catch (e) {
    return json(res, 502, { ok: false, error: e.message });
  }
}
