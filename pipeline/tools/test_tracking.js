// Tests for the buyer-source and sale-reporting code: api/_tracking.js and api/stripe-webhook.js.
// Run from the repo root:  node pipeline/tools/test_tracking.js .
// Nothing leaves this computer: every call to Stripe, Meta, Kit and Google is answered by a stand-in here.
// Exit code 0 = all passed.
const fs = require("fs");
const os = require("os");
const path = require("path");
const crypto = require("crypto");
const { pathToFileURL } = require("url");

const root = path.resolve(process.argv[2] || ".");
let failed = 0, passed = 0;
function ok(cond, name) { if (cond) passed++; else { failed++; console.log("FAIL: " + name); } }

(async () => {
  // The api files are ES modules with no package.json saying so: copy them somewhere that does.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bf-tracking-"));
  fs.writeFileSync(path.join(dir, "package.json"), '{"type":"module"}');
  for (const f of ["_tracking.js", "stripe-webhook.js"]) fs.copyFileSync(path.join(root, "api", f), path.join(dir, f));
  const T = await import(pathToFileURL(path.join(dir, "_tracking.js")));
  const W = await import(pathToFileURL(path.join(dir, "stripe-webhook.js")));

  // ---- product ids match the Meta feed ----
  ok(T.feedIdOf("rod-spin") === "rod-spin", "rod id");
  ok(T.feedIdOf("kit|shirt-collared|M|L") === "kit", "kit id");
  ok(T.feedIdOf("shirt-collared|XL") === "shirt-collared-xl", "shirt size id");
  ok(T.feedIdOf("shorts|Kids 10") === "shorts-kids10", "shorts size id");

  const paid = {
    id: "cs_test_a1B2c3D4e5F6g7H8", object: "checkout.session", created: 1796790898, customer: "cus_TEST",
    amount_subtotal: 70000, amount_total: 72500, currency: "aud", payment_status: "paid",
    total_details: { amount_shipping: 2500, amount_discount: 0 },
    customer_details: { email: " Test.Buyer@Example.com ", name: "Test Buyer", phone: "+61 400 000 000",
      address: { city: "Alice Springs", state: "NT", postal_code: "0870", country: "AU" } },
    metadata: { shop: "walkabout", items: "rod-spin:1,pair:1,shirt-collared|L:2", reel_covers: "1",
      src_first: "s=|m=|c=|t=|r=|p=/walkabout|d=2026-12-01|fb=0|g=0",
      src_last: "s=instagram|m=organic|c=walkabout|t=reel-tip|r=l.instagram.com|p=/walkabout|d=2026-12-09|fb=1|g=0",
      fbc: "fb.1.1796700000000.AbCdEf", fbp: "fb.1.1796600000000.123456", ip: "203.0.113.9", ua: "Mozilla/5.0 test" },
  };

  // ---- order summary ----
  const sum = T.orderSummary(paid);
  ok(sum.value === 725 && sum.currency === "AUD" && sum.kind === "order", "summary value");
  ok(JSON.stringify(sum.content_ids) === '["rod-spin","pair","shirt-collared-l"]', "summary ids");
  ok(sum.num_items === 4, "summary count");
  ok(T.orderSummary({ ...paid, metadata: { shop: "walkabout-waitlist", items: "rod-spin:1" } }).kind === "deposit", "deposit kind");

  // ---- source lines on the Stripe order ----
  const req = { headers: { "x-forwarded-for": "203.0.113.9, 10.0.0.1", "user-agent": "Mozilla/5.0 test" } };
  const src = T.sourceMetadata({ src: {
    first: { s: "", m: "", c: "", t: "", r: "", p: "/walkabout", d: Date.parse("2026-12-01"), fb: 0, g: 0 },
    last: { s: "instagram", m: "organic", c: "walkabout", t: "reel|tip=<script>", r: "l.instagram.com", p: "/walkabout", d: Date.parse("2026-12-09"), fb: 1, g: 0 },
    fbc: "fb.1.123.Ab_Cd-Ef", fbp: "fb.1.456.789", off: false } }, req);
  ok(src.metadata.src_last.startsWith("s=instagram|m=organic|c=walkabout|t=reeltipscript|r=l.instagram.com"), "source line cleaned: " + src.metadata.src_last);
  ok(src.metadata.ip === "203.0.113.9" && src.metadata.ua === "Mozilla/5.0 test", "ip and browser");
  ok(src.reference === "instagram/organic/walkabout", "reference label");
  ok(!src.metadata.meta, "not opted out");
  ok(Object.values(src.metadata).every((v) => v.length <= 500), "every Stripe value under 500 characters");
  ok(T.sourceMetadata({ src: { off: true } }, { headers: {} }).metadata.meta === "no", "opt-out carried");
  ok(T.sourceMetadata({}, { headers: {} }).reference === "direct", "no source = direct");
  ok(T.sourceMetadata({ src: "junk" }, { headers: {} }).reference === "direct", "junk source ignored");

  // ---- Stripe signature ----
  const secret = "whsec_test_secret";
  const body = Buffer.from(JSON.stringify({ type: "checkout.session.completed", data: { object: paid } }));
  const now = Math.floor(Date.now() / 1000);
  const sig = (t, b, s) => `t=${t},v1=` + crypto.createHmac("sha256", s).update(`${t}.`).update(b).digest("hex");
  ok(W.verifyStripe(body, sig(now, body, secret), secret, now), "good signature passes");
  ok(!W.verifyStripe(body, sig(now, body, "whsec_wrong"), secret, now), "wrong secret fails");
  ok(!W.verifyStripe(body, sig(now - 600, body, secret), secret, now), "old signature fails");
  ok(!W.verifyStripe(Buffer.from(body.toString() + " "), sig(now, body, secret), secret, now), "changed body fails");
  ok(!W.verifyStripe(body, "", secret, now), "no signature fails");

  // ---- what Meta is sent ----
  const ev = W.metaEvent(paid, 1796790898 + 60);
  const h = (v) => crypto.createHash("sha256").update(v).digest("hex");
  ok(ev.event_name === "Purchase" && ev.event_id === paid.id, "event name and id match the pixel");
  ok(ev.user_data.em[0] === h("test.buyer@example.com"), "email hashed, trimmed, lower case");
  ok(ev.user_data.ph[0] === h("61400000000"), "phone hashed as digits with country code");
  ok(ev.user_data.fn[0] === h("test") && ev.user_data.ln[0] === h("buyer"), "names hashed");
  ok(ev.user_data.ct[0] === h("alicesprings") && ev.user_data.st[0] === h("nt") && ev.user_data.zp[0] === h("0870") && ev.user_data.country[0] === h("au"), "address hashed");
  ok(ev.user_data.fbc === paid.metadata.fbc && ev.user_data.client_ip_address === "203.0.113.9", "click id and ip sent plain");
  ok(!JSON.stringify(ev).includes("Test Buyer") && !JSON.stringify(ev).toLowerCase().includes("example.com"), "no plain name or email");
  ok(ev.custom_data.value === 725 && ev.custom_data.content_ids.length === 3, "value and products");
  ok(W.metaEvent(paid, 1796790898 + 30 * 86400).event_time > 1796790898, "late retry stays inside Meta's 7 days");

  // ---- sales log row ----
  const row = W.salesRow({ ...paid, discounts: [{ promotion_code: { code: "MATE20" } }] }, { meta: "yes", kit: "yes" });
  ok(row.length === 24, "24 columns");
  ok(row[0] === new Date((paid.created + 9.5 * 3600) * 1000).toISOString().slice(0, 16).replace("T", " "), "Darwin date");
  ok(row[1] === "WKB-" + "F6g7H8", "order ref like the Manifest (last 6 of the Stripe id)");
  ok(row[4] === 700 && row[5] === 25 && row[7] === 725 && row[8] === "MATE20", "money and code");
  ok(row[15] === "instagram" && row[18] === "reel-tip" && row[21] === "yes", "last source and Meta click");
  ok(!row.join(" ").includes("Test Buyer") && !row.join(" ").includes("example.com"), "no name or email in the Sheet");
  ok(W.salesRow({ ...paid, metadata: { ...paid.metadata, src_last: "s==cmd|m=x" } }, { meta: "", kit: "" })[15] === "'=cmd", "no formulas from links");

  // ---- the whole webhook, with stand-ins for Stripe, Meta, Kit and Google ----
  const calls = [];
  let sheetRows = [["Order ref"]];
  global.fetch = async (url, opt = {}) => {
    calls.push({ url: String(url), opt });
    const json = (o, status = 200) => ({ ok: status < 300, status, json: async () => o });
    url = String(url);
    if (url.startsWith("https://api.stripe.com/")) return json({ ...paid, discounts: [] });
    if (url.startsWith("https://graph.facebook.com/")) return json({ events_received: 1 });
    if (url === "https://api.kit.com/v4/subscribers") return json({ subscriber: { id: 42 } }, 201);
    if (url.startsWith("https://api.kit.com/v4/tags/")) return json({ subscriber: { id: 42 } }, 201);
    if (url.startsWith("https://sts.googleapis.com/")) return json({ access_token: "sts" });
    if (url.startsWith("https://iamcredentials.googleapis.com/")) return json({ accessToken: "g" });
    if (url.includes("/values/Sales!B%3AB") || url.includes("/values/Sales%21B%3AB")) return json({ values: sheetRows });
    if (url.includes(":append")) { sheetRows.push([JSON.parse(opt.body).values[0][1]]); return json({}); }
    return json({}, 404);
  };
  Object.assign(process.env, { STRIPE_WEBHOOK_SECRET: secret, STRIPE_SECRET_KEY: "sk_test_x", META_CAPI_TOKEN: "t", KIT_API_KEY: "k",
    SALES_LOG_SHEET_ID: "sheet", GOOGLE_WORKLOAD_PROVIDER: "projects/1/locations/global/workloadIdentityPools/p/providers/v", GOOGLE_STOCK_READER: "r@x.iam.gserviceaccount.com" });
  const run = async (b, signature) => {
    const req = { method: "POST", headers: { "stripe-signature": signature, "x-vercel-oidc-token": "note" }, rawBody: b };
    const res = { code: 0, out: null, setHeader() {}, status(c) { this.code = c; return this; }, json(o) { this.out = o; return this; } };
    await W.default(req, res);
    return res;
  };
  let r = await run(body, sig(Math.floor(Date.now() / 1000), body, secret));
  ok(r.code === 200 && r.out.meta === "yes" && r.out.kit === "yes" && r.out.sheet === "yes", "webhook does all three: " + JSON.stringify(r.out));
  const metaCall = calls.find((c) => c.url.startsWith("https://graph.facebook.com/"));
  ok(metaCall && metaCall.url.includes("/2251866841589597/events"), "sent to the Barefoot pixel");
  ok(calls.some((c) => c.url === "https://api.kit.com/v4/tags/26478287/subscribers/42"), "Walkabout buyer tag");
  r = await run(body, sig(Math.floor(Date.now() / 1000), body, secret));
  ok(r.out.sheet === "already there" && sheetRows.length === 2, "a Stripe retry never doubles the Sheet");
  r = await run(body, sig(Math.floor(Date.now() / 1000), body, "whsec_wrong"));
  ok(r.code === 400, "unsigned call refused");

  // A deposit: Lead to Meta, no Kit tag.
  calls.length = 0;
  const dep = { ...paid, id: "cs_test_DEPOSIT0000001", metadata: { shop: "walkabout-waitlist", items: "rod-spin:1", meta: "no" } };
  const depBody = Buffer.from(JSON.stringify({ type: "checkout.session.completed", data: { object: dep } }));
  const realFetch = global.fetch;
  global.fetch = async (url, opt) => String(url).startsWith("https://api.stripe.com/") ? { ok: true, status: 200, json: async () => dep } : realFetch(url, opt);
  r = await run(depBody, sig(Math.floor(Date.now() / 1000), depBody, secret));
  ok(r.code === 200 && r.out.meta === "opted out" && r.out.kit === "deposit, not tagged" && r.out.sheet === "yes", "deposit, opted out: " + JSON.stringify(r.out));
  ok(!calls.some((c) => c.url.startsWith("https://graph.facebook.com/")), "nothing sent to Meta after a no");
  ok(W.metaEvent(dep).event_name === "Lead", "deposit is a Lead");

  // A failing Meta call: the other two still run and Stripe is asked to retry.
  global.fetch = async (url, opt) => String(url).startsWith("https://graph.facebook.com/") ? { ok: false, status: 400, json: async () => ({ error: { code: 190 } }) } : realFetch(url, opt);
  const p2 = { ...paid, id: "cs_test_SECONDORDER00001" };
  const b2 = Buffer.from(JSON.stringify({ type: "checkout.session.completed", data: { object: p2 } }));
  global.fetch = ((f) => async (url, opt) => String(url).startsWith("https://api.stripe.com/") ? { ok: true, status: 200, json: async () => p2 } : f(url, opt))(global.fetch);
  r = await run(b2, sig(Math.floor(Date.now() / 1000), b2, secret));
  ok(r.code === 500 && /failed/.test(r.out.meta) && r.out.kit === "yes" && r.out.sheet === "yes", "Meta failing: others still done, Stripe retries: " + JSON.stringify(r.out));

  // Not ours: ignored.
  const other = Buffer.from(JSON.stringify({ type: "checkout.session.completed", data: { object: { ...paid, metadata: { shop: "something-else" } } } }));
  r = await run(other, sig(Math.floor(Date.now() / 1000), other, secret));
  ok(r.code === 200 && r.out.ignored, "other Stripe sales ignored");
  const exp = Buffer.from(JSON.stringify({ type: "checkout.session.expired", data: { object: paid } }));
  r = await run(exp, sig(Math.floor(Date.now() / 1000), exp, secret));
  ok(r.code === 200 && r.out.ignored === "checkout.session.expired", "expired checkouts ignored for now");

  fs.rmSync(dir, { recursive: true, force: true });
  console.log(`tracking tests: ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
