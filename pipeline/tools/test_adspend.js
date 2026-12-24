// Tests for the ad spend reader: api/ad-spend.js.
// Run from the repo root:  node pipeline/tools/test_adspend.js .
// Nothing leaves this computer: Meta is answered by a stand-in here. Exit code 0 = all passed.
const fs = require("fs");
const os = require("os");
const path = require("path");
const { pathToFileURL } = require("url");

const root = path.resolve(process.argv[2] || ".");
let failed = 0, passed = 0;
function ok(cond, name) { if (cond) passed++; else { failed++; console.log("FAIL: " + name); } }

function fakeRes() {
  const r = { code: 0, body: null, headers: {} };
  r.setHeader = (k, v) => { r.headers[k] = v; };
  r.status = (c) => { r.code = c; return r; };
  r.json = (b) => { r.body = b; return r; };
  return r;
}

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bf-adspend-"));
  fs.writeFileSync(path.join(dir, "package.json"), '{"type":"module"}');
  fs.copyFileSync(path.join(root, "api", "ad-spend.js"), path.join(dir, "ad-spend.js"));
  const A = await import(pathToFileURL(path.join(dir, "ad-spend.js")));

  ok(A.accountId("2258776810906068") === "act_2258776810906068", "account id gets act_");
  ok(A.accountId("act_123") === "act_123", "account id keeps act_");
  ok(A.accountId("") === "", "no account id");
  ok(A.darwinToday(Date.parse("2026-12-15T14:29:00Z")) === "2026-12-15", "Darwin date before midnight");
  ok(A.darwinToday(Date.parse("2026-12-15T14:31:00Z")) === "2026-12-16", "Darwin date after midnight");

  const meta = [
    { campaign_name: "Bite-Time Calendar - Sales - Dec 2026 test", spend: "11.17", date_start: "2026-12-15" },
    { campaign_name: "Walkabout rods - Sales - Dec 2026", spend: "40.00", date_start: "2026-12-15" },
    { campaign_name: "bite-time calendar v2", spend: "14.444", date_start: "2026-12-16" },
    { campaign_name: "Bite-Time bad", spend: "x", date_start: "nope" },
  ];
  const rows = A.toRows(meta, "Bite-Time");
  ok(rows.length === 2, "keeps only matching campaigns with good rows");
  ok(rows[0].day === "2026-12-15" && rows[0].amount === 11.17, "first row");
  ok(rows[1].amount === 14.44, "rounds to cents");

  const env = { AD_SPEND_KEY: "k123", META_AD_ACCOUNT_ID: "2258776810906068", META_CAPI_TOKEN: "capi" };
  let asked = [];
  const fetchFn = async (url) => {
    asked.push(url);
    if (asked.length === 1) return { ok: true, status: 200, json: async () => ({ data: meta.slice(0, 2), paging: { next: "https://graph.facebook.com/next" } }) };
    return { ok: true, status: 200, json: async () => ({ data: meta.slice(2) }) };
  };

  let res = fakeRes();
  await A.default({ method: "GET", query: {} }, res, { env, fetchFn });
  ok(res.code === 403, "no key, no figures");

  res = fakeRes();
  await A.default({ method: "GET", query: { key: "wrong" } }, res, { env, fetchFn });
  ok(res.code === 403, "wrong key, no figures");

  res = fakeRes(); asked = [];
  await A.default({ method: "GET", query: { key: "k123" } }, res, { env, fetchFn });
  ok(res.code === 200 && res.body.ok, "right key answers");
  ok(res.body.total === 25.61, "total across pages: " + (res.body && res.body.total));
  ok(asked.length === 2, "follows Meta's next page");
  ok(asked[0].includes("act_2258776810906068/insights") && asked[0].includes("time_increment=1"), "asks for daily campaign spend");
  ok(!JSON.stringify(res.body).includes("capi"), "token never in the answer");

  res = fakeRes();
  await A.default({ method: "GET", query: { key: "k123" } }, res, { env, fetchFn: async () => ({ ok: false, status: 400, json: async () => ({ error: { message: "Bad access_token=SECRET here" } }) }) });
  ok(res.code === 502 && !res.body.error.includes("SECRET"), "Meta error passed on without the token");

  res = fakeRes();
  await A.default({ method: "GET", query: { check: "1" } }, res, { env: { ...env, META_CAPI_TOKEN: "" } });
  ok(res.body.ok === false && res.body.meta === "not tried", "check says when no token");

  res = fakeRes();
  await A.default({ method: "GET", query: { check: "1" } }, res, { env, fetchFn });
  ok(res.body.meta === "answers" && res.body.token_used === "META_CAPI_TOKEN" && !("total" in res.body), "check shows no figures");

  // ---------- level=ad ----------
  const LINK = "https://barefootfishingsafaris.com.au/bite-time-calendar";
  const linkAd = (link, url_tags, more) => ({ id: "1", name: "Tweet card", creative: { url_tags, object_story_spec: { link_data: { link } } }, ...more });
  ok(A.adTag(linkAd(LINK, "utm_source=meta&utm_medium=paid&utm_campaign=bite-time&utm_content=tweet")) === "tweet", "tag from the URL parameters");
  ok(A.adTag(linkAd(LINK + "?utm_content=day#buy", "")) === "day", "tag from the link itself");
  ok(A.adTag(linkAd(LINK + "?utm_content=first", "utm_content=second")) === "second", "the URL parameters win over a tag left in the link by the ad it was copied from");
  ok(A.adTag(linkAd(LINK, "?utm_content=a%20b%3Cc%3E")) === "a bc", "tag tidied as the website does");
  ok(A.adTag(linkAd(LINK, "utm_content={{ad.name}}")) === "Tweet card", "Meta's {{ad.name}} filled in");
  ok(A.adTag(linkAd(LINK, "utm_source=meta")) === "" && A.adTag({}) === "" && A.adTag(null) === "", "no tag, empty");
  ok(A.adTag({ creative: { object_story_spec: { video_data: { call_to_action: { value: { link: LINK + "?utm_content=video" } } } } } }) === "video", "tag from a video ad");
  ok(A.adTag({ creative: { asset_feed_spec: { link_urls: [{ website_url: LINK + "?utm_content=feed" }] } } }) === "feed", "tag from a flexible ad");

  // The tag must be the very one the website records, so run the website's own script on the same address.
  const vm = require("vm");
  const siteTag = (url) => {
    const box = {}, store = { getItem: (k) => box[k] || null, setItem: (k, v) => { box[k] = v; } };
    const u = new URL(url), ctx = { localStorage: store, document: { cookie: "", referrer: "" }, location: { search: u.search, hostname: u.hostname, pathname: u.pathname }, URL, URLSearchParams, Date, JSON, String, RegExp, decodeURIComponent };
    ctx.window = ctx;
    vm.runInNewContext(fs.readFileSync(path.join(root, "assets", "walkabout-source.js"), "utf8"), ctx);
    return ctx.bfSource().last.t;
  };
  for (const t of ["utm_content=southalligator", "utm_content=a%20b%3Cc%3E+d", "utm_source=x", "utm_content=" + "z".repeat(80)])
    ok(A.adTag(linkAd(LINK, t)) === siteTag(LINK + "?" + t), "same tag as the website: " + t.slice(0, 30));

  const act = (o) => Object.entries(o).map(([action_type, value]) => ({ action_type, value: String(value) }));
  const adData = [
    { campaign_name: "Bite-Time Calendar v2", ad_name: "Tweet", ad_id: "11", spend: "12.35", impressions: "900", inline_link_clicks: "30", date_start: "2026-12-23",
      actions: act({ landing_page_view: 25, "offsite_conversion.fb_pixel_initiate_checkout": 6, "offsite_conversion.fb_pixel_purchase": 4, "offsite_conversion.custom.1581642663981575": 3 }) },
    { campaign_name: "Bite-Time Calendar v2", ad_name: "Notes", ad_id: "12", spend: "2", impressions: "100", date_start: "2026-12-22", actions: act({ "offsite_conversion.fb_pixel_purchase": 1 }) },
    { campaign_name: "Walkabout rods", ad_name: "Rod", ad_id: "13", spend: "9", date_start: "2026-12-22" },
  ];
  const adAsked = [];
  const adFetch = async (url) => {
    adAsked.push(url);
    const one = url.match(/\/(1\d)\?/);
    if (one) return { ok: true, status: 200, json: async () => linkAd(LINK, one[1] === "11" ? "utm_content=tweet" : "") };
    const data = adData;
    return { ok: true, status: 200, json: async () => ({ data }) };
  };
  res = fakeRes();
  await A.default({ method: "GET", query: { key: "k123", level: "ad" } }, res, { env, fetchFn: adFetch });
  ok(res.code === 200 && res.body.ok && res.body.rows.length === 2, "level=ad: one row per day per Bite-Time ad");
  ok(JSON.stringify(res.body.rows[1]) === JSON.stringify({ day: "2026-12-23", campaign: "Bite-Time Calendar v2", ad: "Tweet", ad_id: "11", tag: "tweet", amount: 12.35, impressions: 900, link_clicks: 30, landing_page_views: 25, checkouts: 6, purchases: 3 }), "level=ad: the row: " + JSON.stringify(res.body.rows[1]));
  ok(res.body.rows[1].purchases === 3, "purchases: the Calendar purchase conversion first");
  ok(res.body.rows[0].purchases === 1 && res.body.rows[0].tag === "" && res.body.rows[0].link_clicks === 0, "purchases: else the pixel purchase; no tag stays empty");
  ok(!JSON.stringify(res.body).includes("capi"), "level=ad: token never in the answer");
  ok(adAsked.length === 4 && adAsked[0].includes("act_2258776810906068/insights"), "level=ad: the figures, then each ad once");

  // ---------- list=ads ----------
  const listFetch = async (url) => ({ ok: true, status: 200, json: async () => ({ data: url.includes("/campaigns?") ? [{ id: "7", name: "Bite-Time v2" }, { id: "8", name: "Walkabout" }]
    : [{ ...linkAd(LINK, "utm_source=meta&utm_medium=paid&utm_campaign=bite-time&utm_content=tweet"), effective_status: "ACTIVE", adset: { name: "Jan", start_time: "2027-01-01T00:00:00+0930" } }, { ...linkAd(LINK, ""), effective_status: "PAUSED" }] }) });
  res = fakeRes();
  await A.default({ method: "GET", query: { key: "k123", list: "ads" } }, res, { env, fetchFn: listFetch });
  ok(res.code === 200 && res.body.ads.length === 1 && res.body.ads[0].tag === "tweet" && res.body.ads[0].medium === "paid" && !("amount" in res.body.ads[0]), "list=ads: ads on or to come, with their tags");
  res = fakeRes();
  await A.default({ method: "GET", query: { list: "ads" } }, res, { env, fetchFn: listFetch });
  ok(res.code === 403, "list=ads: needs the key");

  const before = adAsked.length;
  for (const key of [undefined, "wrong"]) {
    res = fakeRes();
    await A.default({ method: "GET", query: { key, level: "ad" } }, res, { env, fetchFn: adFetch });
    ok(res.code === 403 && !res.body.rows && adAsked.length === before, "level=ad: no figures without the key");
  }
  res = fakeRes();
  await A.default({ method: "GET", query: { key: "k123", level: "ad" } }, res, { env, fetchFn: async () => ({ ok: false, status: 400, json: async () => ({ error: { message: "Bad access_token=SECRET here" } }) }) });
  ok(res.code === 502 && !res.body.error.includes("SECRET"), "level=ad: Meta error passed on without the token");
  res = fakeRes(); asked = [];
  await A.default({ method: "GET", query: { key: "k123" } }, res, { env, fetchFn });
  ok(Object.keys(res.body).join() === "ok,match,since,until,currency,total,rows" && Object.keys(res.body.rows[0]).join() === "day,campaign,amount", "the everyday answer is unchanged");

  res = fakeRes();
  await A.default({ method: "POST", query: {} }, res, { env, fetchFn });
  ok(res.code === 405, "GET only");

  console.log(`${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
