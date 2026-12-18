// Tests for three jobs done together (GW, 18 Dec 2026):
//   1. The Bite-Time Calendar goes from $19 to $27 by itself at midnight Darwin time on Fri 1 January 2027
//      (calendar.launch_ends in assets/bite-time.json), and the page's words follow.
//   2. The holiday posting note on the Walkabout pages and in the Walkabout Stripe checkout:
//      "Holiday posting: orders placed from 18 December go in the post on Monday 4 January."
//      It shows from express_order_by (end of 17 December) and takes itself down at christmas_words_end (4 January).
//   3. What Meta is told about each sale: the value is what the buyer paid for that order (Stripe amount_total / 100,
//      AUD), the same event id on the thanks page and the server (the Stripe checkout id), content_category = the shop,
//      and the server's event_source_url is that shop's thank-you page (the custom conversions match on it).
// Run from the repo root:  node pipeline/tools/test_newyear.js .
// Nothing leaves this computer: Stripe, Meta, Kit and Google are answered by stand-ins here, and the clock is faked.
// Exit code 0 = all passed.
const fs = require("fs");
const os = require("os");
const path = require("path");
const vm = require("vm");
const crypto = require("crypto");
const { pathToFileURL } = require("url");

const root = path.resolve(process.argv[2] || ".");
let failed = 0, passed = 0;
function ok(cond, name) { if (cond) passed++; else { failed++; console.log("FAIL: " + name); } }
const read = (f) => fs.readFileSync(path.join(root, f), "utf8");

const NOTE = "Holiday posting: orders placed from 18 December go in the post on Monday 4 January.";
const darwin = (s) => Date.parse(s + "+09:30");
const realNow = Date.now;
const at = (t) => { Date.now = () => t; };

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bf-newyear-"));
  fs.writeFileSync(path.join(dir, "package.json"), '{"type":"module"}');
  for (const f of ["_tracking.js", "_digital.js", "_products.js", "stripe-webhook.js", "bite-time.js", "walkabout-checkout.js"]) fs.copyFileSync(path.join(root, "api", f), path.join(dir, f));
  const B = await import(pathToFileURL(path.join(dir, "bite-time.js")));
  const W = await import(pathToFileURL(path.join(dir, "stripe-webhook.js")));
  const C = await import(pathToFileURL(path.join(dir, "walkabout-checkout.js")));
  const bt = JSON.parse(read("assets/bite-time.json"));
  const shop = JSON.parse(read("assets/walkabout-shop.json"));

  // ======================= JOB 1: the calendar price =======================
  const BEFORE = darwin("2026-12-31T23:59:00"), AFTER = darwin("2027-01-01T00:00:00");
  ok(bt.calendar.launch_ends === "2026-12-31T23:59:59+09:30", "the launch price ends at the last second of 31 December, Darwin time");
  ok(bt.calendar.launch_price === 1900 && bt.calendar.price === 2700 && bt.pack.price === 700, "$19 launch, $27 full, $7 Location Pack");

  // What the server charges, either side of midnight.
  let p = B.priceNow(bt, BEFORE);
  ok(p.launch === true && p.calendar === 1900 && p.pack === 700, "31 Dec 23:59 Darwin: $19, pack $7");
  p = B.priceNow(bt, AFTER);
  ok(p.launch === false && p.calendar === 2700 && p.pack === 700, "1 Jan 00:00 Darwin: $27, pack still $7");
  ok(B.priceNow(bt, darwin("2027-01-31T12:00:00")).calendar === 2700, "still $27 in late January (the old 1 Feb switch is gone)");

  // The real checkout route, with the clock faked and Stripe answered here: the total Stripe is asked to charge.
  const stripeBodies = [];
  global.fetch = async (url, opt = {}) => {
    url = String(url);
    const json = (o, status = 200) => ({ ok: status < 300, status, json: async () => o });
    if (url.endsWith("/assets/bite-time.json")) return json(bt);
    if (url === "https://api.stripe.com/v1/checkout/sessions" && opt.method === "POST") { stripeBodies.push(new URLSearchParams(opt.body)); return json({ url: "https://checkout.stripe.com/x" }); }
    return json({}, 404);
  };
  Object.assign(process.env, { STRIPE_SECRET_KEY: "sk_test_x", BITETIME_SECRET: "test-secret-not-real" });
  const res = () => ({ code: 0, out: null, headers: {}, setHeader(k, v) { this.headers[k.toLowerCase()] = v; }, status(c) { this.code = c; return this; }, json(o) { this.out = o; return this; }, send(b) { this.body = b; return this; } });
  const btCall = async (method, body) => { const r = res(); await B.default({ method, url: "/api/bite-time", headers: { host: "preview.example" }, body }, r); return r; };
  const total = (q) => { let t = 0; for (let i = 0; q.has(`line_items[${i}][quantity]`); i++) t += Number(q.get(`line_items[${i}][price_data][unit_amount]`)); return t; };
  for (const [label, t, cal, launch] of [["31 Dec 23:59", BEFORE, 1900, "launch"], ["1 Jan 00:00", AFTER, 2700, "full"]]) {
    at(t);
    let r = await btCall("GET");
    ok(r.code === 200 && r.out.price.calendar === cal && r.out.price.launch === (launch === "launch"), `${label}: the page is told $${cal / 100}`);
    stripeBodies.length = 0;
    r = await btCall("POST", { pack: false });
    ok(r.out.ok && total(stripeBodies[0]) === cal && stripeBodies[0].get("metadata[price]") === launch, `${label}: calendar alone charges $${cal / 100} (${launch})`);
    r = await btCall("POST", { pack: true });
    ok(r.out.ok && total(stripeBodies[1]) === cal + 700, `${label}: calendar + pack charges $${(cal + 700) / 100}`);
  }
  Date.now = realNow;

  // The page: its head script picks the price with no flash. Run it with the clock faked.
  const page = read("bite-time-calendar.html");
  const head = /<script>\(function\(\)\{var n=Date\.now\(\)[\s\S]*?<\/script>/.exec(page)[0].replace(/<\/?script>/g, "");
  ok(head.includes(`Date.parse('${bt.calendar.launch_ends}')`), "page head uses the same switch time as the settings");
  const runHead = (t) => {
    const cls = new Set();
    vm.runInNewContext(head, { Date: { now: () => t, parse: Date.parse }, document: { documentElement: { classList: { add: (c) => cls.add(c) } } } });
    return cls;
  };
  ok(!runHead(BEFORE).has("qy-full"), "31 Dec 23:59: page shows the launch price");
  ok(runHead(AFTER).has("qy-full"), "1 Jan 00:00: page shows the full price");
  ok(page.includes("<small data-qy-launch>$19 until 31 December, $27 from 1 January.</small>"), "launch wording: $19 until 31 December, $27 from 1 January");
  ok(!/1 February|1 Feb\b/.test(page.replace(/<!--[\s\S]*?-->/g, "")), "no 1 February left on the page");
  const css = read("styles.css");
  ok(css.includes(".qy-full [data-qy-launch]{display:none}") && css.includes(".qy-full .qy-l{display:none}") && css.includes(".qy-full .qy-f{display:inline}"),
    "from the switch: launch wording hidden, $27 shown, $19 hidden");
  // Every price on the page has both a launch and a full form.
  const l = (page.match(/<span class="qy-l">\$19<\/span><span class="qy-f">\$27<\/span>/g) || []).length;
  ok(l === 4, "all four price spots carry $19 and $27 (" + l + ")");
  // The Product block for search engines: $19 valid until 31 Dec, rewritten to $27 from the switch.
  const ld = JSON.parse(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(page)[1]);
  ok(ld.offers.price === "19.00" && ld.offers.priceValidUntil === "2026-12-31", "Product block: $19 until 31 Dec");
  const ldFix = /<script>\(function\(\)\{if\(!document\.documentElement\.classList\.contains\('qy-full'\)\)return;[\s\S]*?<\/script>/.exec(page)[0].replace(/<\/?script>/g, "");
  const runLd = (full) => {
    const el = { textContent: JSON.stringify(ld) };
    vm.runInNewContext(ldFix, { JSON, document: { documentElement: { classList: { contains: () => full } }, currentScript: { previousElementSibling: el } } });
    return JSON.parse(el.textContent).offers;
  };
  ok(runLd(false).price === "19.00", "Product block left at $19 before the switch");
  const o2 = runLd(true);
  ok(o2.price === "27.00" && !o2.priceValidUntil, "Product block says $27 after the switch");
  // The calendar is not in the Meta shop feed (that feed is the Walkabout only), so nothing to change there.
  ok(!/bite-?time/i.test(read("api/meta-catalog.js")), "Meta shop feed has no calendar in it");

  // ======================= JOB 2: the holiday posting note =======================
  ok(shop.express_order_by === "2026-12-17T23:59:59+09:30" && shop.christmas_words_end === "2027-01-04T00:00:00+09:30", "note runs from 18 Dec to the start of 4 Jan, Darwin time");
  const js = read("assets/walkabout-shop.js");
  ok(js.includes(`var POST_BREAK = '${NOTE}';`), "the page script's posting line is the note (strip at the top and under the heading)");
  const wk = read("walkabout.html");
  ok(wk.includes(`<span data-from="express_order_by" data-until="christmas_words_end" hidden><br>${NOTE}</span>`), "shipping answer carries the note, timed");
  ok(wk.includes(`<p class="small" data-from="express_order_by" data-until="christmas_words_end" hidden><strong>${NOTE}</strong></p>`), "note beside the Go to checkout button, timed");
  ok(/walkabout-shop\.js\?v=23/.test(wk), "page loads the new script (cache version moved on)");
  // The page's own timing rule (from walkabout-shop.js), run on each timed line with the clock faked.
  const lineShows = (attrs, t) => {
    const time = (v) => Date.parse(shop[v] || v);
    let show = true;
    if (attrs.from) show = show && t >= time(attrs.from);
    if (attrs.until) show = show && t < time(attrs.until);
    return show;
  };
  const noteLine = { from: "express_order_by", until: "christmas_words_end" };
  ok(!lineShows(noteLine, darwin("2026-12-17T23:59:00")), "17 Dec 23:59: note not shown yet");
  ok(lineShows(noteLine, darwin("2026-12-18T00:00:00")), "18 Dec 00:00: note shows");
  ok(lineShows(noteLine, darwin("2027-01-03T23:59:00")), "3 Jan 23:59: note still shows");
  ok(!lineShows(noteLine, darwin("2027-01-04T00:00:00")), "4 Jan 00:00: note gone by itself");
  // Nothing on the page still promises Christmas delivery or a posting time after 17 December.
  const shown18 = wk.replace(/<!--[\s\S]*?-->/g, "").replace(/<(span|li|p)[^>]*data-until="(christmas_order_by|express_order_by)"[^>]*>[\s\S]*?<\/\1>/g, "");
  ok(!/in time for Christmas|before Christmas|posted within|ships within|post by|posts by/i.test(shown18), "no Christmas-delivery or posted-within promise left showing");

  // The Stripe checkout line beside Pay.
  const noteAt = (t, rod) => C.checkoutNote(shop, rod, t);
  ok(noteAt(darwin("2026-12-17T23:59:00"), true).startsWith("Choose Express Post"), "17 Dec 23:59 checkout: the Express line, as before");
  ok(noteAt(darwin("2026-12-18T00:00:00"), true) === NOTE + " Every rod comes with a spare tip.", "18 Dec checkout (rod): the note");
  ok(noteAt(darwin("2026-12-18T00:00:00"), false) === NOTE, "18 Dec checkout (shirts or shorts only): the note");
  ok(noteAt(darwin("2027-01-03T23:59:00"), true).startsWith(NOTE), "3 Jan 23:59 checkout: still the note");
  ok(noteAt(darwin("2027-01-04T00:00:00"), true) === "Posted from Darwin. Every rod comes with a spare tip.", "4 Jan checkout (rod): back to normal");
  ok(noteAt(darwin("2027-01-04T00:00:00"), false) === "", "4 Jan checkout (no rod): no line, as before");
  ok(noteAt(darwin("2026-12-10T00:00:00"), false) === "", "before the note, clothing-only orders get no line, as before");

  // The thank-you page: its own little timing script, run with the clock faked.
  const th = read("walkabout-thanks.html");
  ok(th.includes(`<li data-until="2027-01-04T00:00:00+09:30" hidden>${NOTE}</li>`), "thank-you page carries the note");
  ok(!/Friday 18 December is the last post/.test(th), "thank-you page no longer says 18 December is the last post");
  const thScript = /\/\* Temporary lines \(data-until\)[\s\S]*?\}\);/.exec(th)[0];
  const runThanks = (t) => {
    const lines = [...th.matchAll(/<li data-until="([^"]+)" hidden>([^<]*)<\/li>/g)].map((m) => ({ until: m[1], text: m[2], hidden: true, getAttribute() { return this.until; } }));
    vm.runInNewContext(thScript, { Date: { now: () => t, parse: Date.parse }, document: { querySelectorAll: () => lines } });
    return lines.filter((x) => !x.hidden).map((x) => x.text);
  };
  ok(runThanks(darwin("2026-12-18T10:00:00")).join() === NOTE, "thank-you page on 18 Dec: only the note shows");
  ok(runThanks(darwin("2027-01-04T00:00:00")).length === 0, "thank-you page on 4 Jan: note gone");

  // ======================= JOB 3: what Meta is told =======================
  const base = { object: "checkout.session", created: Math.floor(realNow() / 1000) - 60, currency: "aud", payment_status: "paid",
    customer_details: { email: "buyer@example.com", name: "Test Buyer", address: { state: "NT", country: "AU", postal_code: "0800", city: "Darwin" } } };
  const src = { fbc: "fb.1.1797000000000.AbCd", fbp: "fb.1.1797000000000.42", ip: "203.0.113.9", ua: "Mozilla/5.0 test" };
  const sessions = [
    { ...base, id: "cs_test_CAL19aaaaaaaaaaaaaaaa", amount_total: 1900, metadata: { shop: "bitetime", items: "calendar:1", price: "launch", ...src } },
    { ...base, id: "cs_test_CAL26bbbbbbbbbbbbbbbb", amount_total: 2600, metadata: { shop: "bitetime", items: "calendar:1,pack:1", price: "launch", ...src } },
    { ...base, id: "cs_test_RODcccccccccccccccccc", amount_total: 37500, total_details: { amount_shipping: 2500, amount_discount: 0 },
      metadata: { shop: "walkabout", items: "rod-baitcast:1", reel_covers: "1", ...src } },
  ];
  const want = { cs_test_CAL19aaaaaaaaaaaaaaaa: [19, "bitetime", "/bite-time-thanks"], cs_test_CAL26bbbbbbbbbbbbbbbb: [26, "bitetime", "/bite-time-thanks"],
    cs_test_RODcccccccccccccccccc: [375, "walkabout", "/walkabout-thanks"] };
  let current = null; const sent = [];
  global.fetch = async (url, opt = {}) => {
    url = String(url);
    const json = (o, status = 200) => ({ ok: status < 300, status, json: async () => o });
    if (url.endsWith("/assets/bite-time.json")) return json(bt);
    if (url.endsWith("/assets/walkabout-shop.json")) return json(shop);
    if (url.startsWith("https://api.stripe.com/")) return json({ ...current, discounts: [] });
    if (url.startsWith("https://graph.facebook.com/")) { sent.push(JSON.parse(opt.body).data[0]); return json({ events_received: 1 }); }
    if (url === "https://api.kit.com/v4/subscribers") return json({ subscriber: { id: 7 } }, 201);
    if (url.startsWith("https://api.kit.com/")) return json({ subscriber: { id: 7 } }, 201);
    if (url.startsWith("https://sts.googleapis.com/")) return json({ access_token: "sts" });
    if (url.startsWith("https://iamcredentials.googleapis.com/")) return json({ accessToken: "g" });
    if (url.includes(":append")) return json({});
    if (url.includes("/values/")) return json({ values: [["Order ID"]] });
    return json({}, 404);
  };
  const whsec = "whsec_test_secret";
  Object.assign(process.env, { STRIPE_WEBHOOK_SECRET: whsec, META_CAPI_TOKEN: "t", KIT_API_KEY: "k", SALES_LOG_SHEET_ID: "sheet",
    GOOGLE_WORKLOAD_PROVIDER: "projects/1/locations/global/workloadIdentityPools/p/providers/v", GOOGLE_STOCK_READER: "r@x.iam.gserviceaccount.com" });
  const sig = (t, b) => `t=${t},v1=` + crypto.createHmac("sha256", whsec).update(`${t}.`).update(b).digest("hex");
  for (const s of sessions) {
    current = s;
    const [value, cat, page] = want[s.id];
    // Server side: the real webhook, as Stripe would call it.
    const body = Buffer.from(JSON.stringify({ type: "checkout.session.completed", data: { object: s } }));
    const r = res();
    await W.default({ method: "POST", headers: { host: "preview.example", "stripe-signature": sig(Math.floor(realNow() / 1000), body), "x-vercel-oidc-token": "n" }, rawBody: body }, r);
    const ev = sent.pop();
    ok(r.out && r.out.meta === "yes" && ev, `${s.id.slice(8, 13)}: webhook sent Meta one event`);
    if (!ev) continue;
    ok(ev.event_name === "Purchase" && ev.custom_data.value === value && ev.custom_data.currency === "AUD", `${s.id.slice(8, 13)}: server Purchase is $${value} AUD (${ev.custom_data.value})`);
    ok(ev.event_id === s.id, `${s.id.slice(8, 13)}: server event id is the checkout id`);
    ok(ev.custom_data.content_category === cat, `${s.id.slice(8, 13)}: content_category ${cat}`);
    ok(ev.event_source_url === "https://barefootfishingsafaris.com.au" + page, `${s.id.slice(8, 13)}: event_source_url is ${page}`);
    ok(ev.user_data.fbc === src.fbc && ev.user_data.fbp === src.fbp && ev.user_data.client_ip_address === src.ip && ev.user_data.client_user_agent === src.ua && ev.user_data.em, `${s.id.slice(8, 13)}: fbc, fbp, ip, browser and hashed email still passed`);
    // Browser side: what the thank-you page is told to send (its value and id come from these answers).
    const a = res();
    if (cat === "bitetime") await B.default({ method: "GET", url: "/api/bite-time?order=" + s.id, headers: { host: "preview.example" } }, a);
    else await C.default({ method: "GET", url: "/api/walkabout-checkout?order=" + s.id, headers: { host: "preview.example" } }, a);
    ok(a.out && a.out.value === value && a.out.currency === "AUD", `${s.id.slice(8, 13)}: thank-you page gets the same $${value} (${a.out && a.out.value})`);
  }
  // The thank-you pages' pixel code: same event id (the checkout id), the shop as content_category, the value from the answer.
  const bth = read("bite-time-thanks.html");
  ok(/fbq\('track', 'Purchase', data, \{ eventID: order \}\)/.test(bth) && bth.includes("content_category: 'bitetime'") && bth.includes("data.value = o.value"), "bite-time-thanks: Purchase with event id = checkout id, category bitetime, real value");
  ok(/fbq\(.*'Purchase', data, order \? \{eventID: order\} : undefined\)/.test(th) && th.includes("content_category: deposit ? 'walkabout-waitlist' : 'walkabout'") && th.includes("data.value = o.value"), "walkabout-thanks: Purchase with event id = checkout id, category walkabout, real value");
  // A Purchase is only ever sent from the two thank-you pages, never from another page.
  const pagesWithPurchase = fs.readdirSync(root).filter((f) => f.endsWith(".html") && /'Purchase'/.test(read(f)));
  ok(pagesWithPurchase.sort().join() === "bite-time-thanks.html,download.html,walkabout-thanks.html", "Purchase fires only on the thank-you pages (calendar, digital shop, Walkabout): " + pagesWithPurchase.join());
  const dlh = read("download.html");
  ok(/fbq\('track', 'Purchase', \{[^}]*content_category: o\.shop[^}]*\}, \{ eventID: order \}\)/.test(dlh) && dlh.includes("value: o.value") && dlh.includes("if (j.from === 'stripe') purchase(j)"), "download page: Purchase only straight from Stripe, event id = checkout id, the product's own category, real value");

  fs.rmSync(dir, { recursive: true, force: true });
  console.log(`new-year tests (price switch, holiday posting, Meta values): ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
