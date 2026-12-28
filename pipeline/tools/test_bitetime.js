// Tests for the 2027 Bite-Time Calendar: api/bite-time.js and the bitetime path in api/stripe-webhook.js.
// Run from the repo root:  node pipeline/tools/test_bitetime.js .
// Nothing leaves this computer: Stripe, Meta, Kit and Google are answered by stand-ins here, and the
// locked files are tested with a made-up secret on a made-up file (the real secret is never needed).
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
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bf-bitetime-"));
  fs.writeFileSync(path.join(dir, "package.json"), '{"type":"module"}');
  for (const f of ["_tracking.js", "_digital.js", "_products.js", "stripe-webhook.js", "bite-time.js"]) fs.copyFileSync(path.join(root, "api", f), path.join(dir, f));
  const B = await import(pathToFileURL(path.join(dir, "bite-time.js")));
  const W = await import(pathToFileURL(path.join(dir, "stripe-webhook.js")));
  const cfg = JSON.parse(fs.readFileSync(path.join(root, "assets", "bite-time.json"), "utf8"));

  // ---- the price switches by itself ----
  const launchEnd = Date.parse(cfg.calendar.launch_ends);
  let p = B.priceNow(cfg, launchEnd - 1000);
  ok(p.launch && p.calendar === 1900 && p.pack === 700, "launch price $19 + $7 pack before the end");
  p = B.priceNow(cfg, launchEnd + 1000);
  ok(!p.launch && p.calendar === 2700, "full price $27 after the launch ends");
  ok(cfg.calendar.launch_ends === "2026-12-24T10:30:00+09:30", "launch price ended 24 Dec 2026, 10:30am Darwin time (GW, 24 Dec 2026: was 31 Dec, before that 31 Jan)");
  const head = fs.readFileSync(path.join(root, "bite-time-calendar.html"), "utf8");
  ok(head.includes(`Date.parse('${cfg.calendar.launch_ends}')`) && head.includes(`Date.parse('${cfg.christmas_until}')`), "page head dates match the settings");

  // ---- signed links ----
  const secret = "test-secret-not-real";
  const order = "cs_test_a1B2c3D4e5F6g7H8i9";
  const k0 = B.sign(secret, order, false), k1 = B.sign(secret, order, true);
  ok(k0.length === 24 && k0 !== k1, "pack and no-pack links differ");
  ok(B.checkSig(secret, order, false, k0) && !B.checkSig(secret, order, true, k0), "a calendar-only link can't open the pack");
  ok(!B.checkSig("other", order, false, k0), "a link from another secret is refused");
  ok(!B.checkSig(secret, "cs_test_x", false, B.sign(secret, "cs_test_x", false)), "short order ids refused");
  const L = B.links(secret, order, true, cfg);
  ok(L.page.startsWith("https://barefootfishingsafaris.com.au/bite-time-thanks?o=") && L.pack.length === cfg.pack.places.length, "links: page + one per pack place");
  ok(B.links(secret, order, false, cfg).pack.length === 0, "no pack links without the pack");

  // ---- locked files ----
  const plain = crypto.randomBytes(5000);
  const locked = B.lock(plain, secret);
  ok(Buffer.compare(B.unlock(locked, secret), plain) === 0, "lock then unlock gives the same file");
  let threw = false; try { B.unlock(locked, "wrong"); } catch (e) { threw = true; }
  ok(threw, "the wrong secret can't open a file");
  for (const [name, f] of Object.entries(B.FILES)) ok(fs.existsSync(path.join(root, "private", "bite-time", f.file)), "locked file present: " + name);
  for (const place of cfg.pack.places) ok(B.FILES[place + ".pdf"] && B.FILES[place + ".ics"], "pack files listed for " + place);

  // ---- the checkout ----
  const src = { metadata: { src_last: "s=meta|m=paid|c=bite-time|t=|r=|p=/bite-time-calendar|d=2026-12-20|fb=1|g=0", fbc: "fb.1.1.Ab" }, reference: "ref1" };
  let c = B.checkoutParams(cfg, { pack: true }, src, "https://barefootfishingsafaris.com.au", launchEnd - 1000);
  ok(c.metadata.shop === "bitetime" && c.metadata.items === "calendar:1,pack:1" && c.metadata.price === "launch", "metadata: shop, items, price");
  ok(c.metadata.fbc === "fb.1.1.Ab" && c.metadata.src_last.includes("c=bite-time"), "where they came from goes on the order");
  ok(c.line_items[0].price_data.unit_amount === 1900 && c.line_items[1].price_data.unit_amount === 700, "charged $19 + $7");
  ok(c.line_items[0].price_data.currency === "aud" && c.mode === "payment" && c.allow_promotion_codes === false, "AUD, one-off, no codes");
  ok(c.success_url.endsWith("/bite-time-thanks?order={CHECKOUT_SESSION_ID}"), "back to the thank-you page");
  ok(/Shady Camp, the Daly and the South Alligator/.test(c.line_items[1].price_data.product_data.name), "pack line names the places");
  c = B.checkoutParams(cfg, { pack: "yes" }, src, "https://x", launchEnd + 1000);
  ok(c.metadata.items === "calendar:1" && !c.line_items[1] && c.line_items[0].price_data.unit_amount === 2700, "only a true tick adds the pack; full price after launch");

  // ---- the Daly River front door: all four calendars, one price ----
  c = B.checkoutParams(cfg, { front: "daly" }, src, "https://x", launchEnd + 1000);
  const both = cfg.calendar.price + cfg.pack.price;
  ok(!c.line_items[1] && c.line_items[0].price_data.unit_amount === both && /Daly River/.test(c.line_items[0].price_data.product_data.name), "Daly page: one line, calendar + pack price, Daly name");
  ok(c.metadata.items === "calendar:1,pack:1" && c.metadata.front === "daly" && c.cancel_url === "https://x/bite-time-calendar-daly#buy", "Daly page: pack on the order, backs out to the Daly page");
  c = B.checkoutParams(cfg, { front: "constructor" }, src, "https://x", launchEnd + 1000);
  ok(c.metadata.items === "calendar:1" && !c.metadata.front && c.cancel_url === "https://x/bite-time-calendar#buy", "an unknown front door is an ordinary order");
  const R = await import(pathToFileURL(path.join(dir, "_products.js")));
  const mailD = R.calendarProduct(cfg, "daly").email.text, mail0 = R.calendarProduct(cfg).email.text;
  ok(mailD.includes(cfg.fronts.daly.email_intro) && !mailD.includes("2027 Darwin Barra") && mail0.includes("2027 Darwin Barra") && mailD.includes("{link}"), "link email opens with the name the buyer saw");
  const dalyPage = fs.readFileSync(path.join(root, "bite-time-calendar-daly.html"), "utf8");
  const shown = [...dalyPage.matchAll(/data-bt-total>\$([\d.]+)</g)].map((x) => Number(x[1]) * 100);
  ok(shown.length === 3 && shown.every((x) => x === both) && dalyPage.includes(`"price": "${(both / 100).toFixed(2)}"`), "Daly page: built price is calendar + pack");
  ok(dalyPage.includes('data-bt-front="daly"') && !dalyPage.includes('id="bt-pack"'), "Daly page: no box to tick");

  // ---- the webhook, bitetime path ----
  const paid = {
    id: order, object: "checkout.session", created: 1797000000, amount_total: 2600, currency: "aud", payment_status: "paid",
    customer_details: { email: " Test.Buyer@Example.com ", name: "Test Buyer", address: { state: "NT", country: "AU" } },
    metadata: { shop: "bitetime", items: "calendar:1,pack:1", price: "launch", src_last: src.metadata.src_last, fbc: "fb.1.1.Ab" },
  };
  const ev = W.metaEvent(paid);
  ok(ev.event_name === "Purchase" && ev.custom_data.value === 26 && ev.custom_data.currency === "AUD", "Meta: Purchase, $26 AUD");
  ok(ev.custom_data.content_name === "Bite-Time Calendar" && ev.custom_data.content_ids.join() === "bite-time-calendar,bite-time-location-pack", "Meta: names and ids");
  ok(ev.event_id === order && ev.event_source_url.endsWith("/bite-time-thanks"), "Meta: same event id as the page");
  const sub = W.biteTimeKitSubscriber(paid, cfg, secret);
  ok(sub.body.email_address === "test.buyer@example.com" && sub.body.fields["bite-time_link"] === B.links(secret, order, true, cfg).page, "Kit: link field is the buyer's own page");
  ok(sub.tags.join() === "27380893,27380894", "Kit: both tags with the pack");
  ok(W.biteTimeKitSubscriber({ ...paid, metadata: { ...paid.metadata, items: "calendar:1" } }, cfg, secret).tags.join() === "27380893", "Kit: one tag without");
  const row = W.biteTimeRow(paid, { meta: "yes", kit: "yes" });
  ok(row.length === 17 && row[2] === order && row[7] === "Calendar + Location Pack" && row[11] === 26 && row[10] === "launch", "Sheet row");

  const calls = [], mails = []; let rows = [["Stripe order"]], sentAt;
  global.fetch = async (url, opt = {}) => {
    url = String(url); calls.push({ url, opt });
    const json = (o, status = 200) => ({ ok: status < 300, status, json: async () => o });
    if (url.endsWith("/assets/bite-time.json")) return json(cfg);
    if (url.startsWith("https://api.resend.com/")) { mails.push(JSON.parse(opt.body)); return json({ id: "m1" }); }
    if (url.startsWith("https://api.stripe.com/v1/checkout/sessions?")) return json({ data: [{ ...paid, metadata: { ...paid.metadata, link_sent_at: sentAt } }, { ...paid, id: "cs_test_other_unpaid_123", payment_status: "unpaid" }] });
    if (url.startsWith("https://api.stripe.com/") && opt.method === "POST") { sentAt = String(Math.floor(Date.now() / 1000)); return json(paid); }
    if (url.startsWith("https://api.stripe.com/")) return json({ ...paid, metadata: { ...paid.metadata, link_sent_at: sentAt } });
    if (url.startsWith("https://graph.facebook.com/")) return json({ events_received: 1 });
    if (url === "https://api.kit.com/v4/subscribers") return json({ subscriber: { id: 7 } }, 201);
    if (url.startsWith("https://api.kit.com/v4/subscribers/7")) return json({ subscriber: { id: 7 } });
    if (url.startsWith("https://api.kit.com/v4/tags/")) return json({}, 201);
    if (url.startsWith("https://sts.googleapis.com/")) return json({ access_token: "sts" });
    if (url.startsWith("https://iamcredentials.googleapis.com/")) return json({ accessToken: "g" });
    if (url.includes("/values/Bite-Time!C%3AC")) return json({ values: rows });
    if (url.includes("Bite-Time!A1") && url.includes(":append")) { rows.push([JSON.parse(opt.body).values[0][2]]); return json({}); }
    if (url.includes("/values/Orders")) return json({}, 500);
    return json({}, 404);
  };
  const whsec = "whsec_test_secret";
  Object.assign(process.env, { STRIPE_WEBHOOK_SECRET: whsec, STRIPE_SECRET_KEY: "sk_test_x", META_CAPI_TOKEN: "t", KIT_API_KEY: "k", BITETIME_SECRET: secret,
    SALES_LOG_SHEET_ID: "sheet", RESEND_API_KEY: "re_test", GOOGLE_WORKLOAD_PROVIDER: "projects/1/locations/global/workloadIdentityPools/p/providers/v", GOOGLE_STOCK_READER: "r@x.iam.gserviceaccount.com" });
  const sig = (t, b, s) => `t=${t},v1=` + crypto.createHmac("sha256", s).update(`${t}.`).update(b).digest("hex");
  const body = Buffer.from(JSON.stringify({ type: "checkout.session.completed", data: { object: paid } }));
  const run = async (b) => {
    const req = { method: "POST", headers: { host: "preview.example", "stripe-signature": sig(Math.floor(Date.now() / 1000), b, whsec), "x-vercel-oidc-token": "note" }, rawBody: b };
    const res = { code: 0, out: null, setHeader() {}, status(c) { this.code = c; return this; }, json(o) { this.out = o; return this; } };
    await W.default(req, res);
    return res;
  };
  let r = await run(body);
  ok(r.code === 200 && r.out.shop === "bitetime" && r.out.meta === "yes" && r.out.kit === "yes, both tags" && r.out.sheet === "yes", "webhook does all three: " + JSON.stringify(r.out));
  const kitOrder = calls.filter((x) => x.url.startsWith("https://api.kit.com/")).map((x) => x.url.replace("https://api.kit.com/v4", ""));
  ok(kitOrder.join(" ") === "/subscribers /subscribers/7 /tags/27380893/subscribers/7 /tags/27380894/subscribers/7", "Kit: field before tags " + kitOrder.join(" "));
  ok(!calls.some((x) => x.url.includes("/tags/26478287/")), "never tagged Walkabout buyer");
  ok(!calls.some((x) => x.url.includes("/values/Orders")), "never touches the Orders tab");
  ok(r.out.email === "sent" && mails.length === 1, "link email sent once: " + r.out.email);
  ok(mails[0] && mails[0].to.join() === "Test.Buyer@Example.com" && mails[0].reply_to === "glenn@barefootfishingsafaris.com.au" && /Watty/.test(mails[0].from), "link email: to the buyer, from and reply to Watty");
  ok(mails[0] && mails[0].text.includes(B.links(secret, order, true, cfg).page) && mails[0].text.startsWith("G'day Test,"), "link email: the buyer's own page link, first name");
  ok(sentAt, "the send time is kept on the Stripe order");
  r = await run(body);
  ok(r.out.sheet === "already there" && rows.length === 2, "a Stripe retry never doubles the Sheet");
  ok(r.out.email === "already sent" && mails.length === 1, "a Stripe retry never sends the link email twice");
  const unpaid = Buffer.from(JSON.stringify({ type: "checkout.session.completed", data: { object: { ...paid, payment_status: "unpaid" } } }));
  r = await run(unpaid);
  ok(r.code === 200 && r.out.ignored, "unpaid ignored");

  // ---- the file and thank-you routes ----
  const res = () => ({ code: 0, out: null, headers: {}, body: null, setHeader(k, v) { this.headers[k.toLowerCase()] = v; }, status(c) { this.code = c; return this; }, json(o) { this.out = o; return this; }, send(b) { this.body = b; return this; } });
  const call = async (q) => { const r = res(); await B.default({ method: "GET", url: "/api/bite-time?" + q, headers: { host: "preview.example" }, query: {} }, r); return r; };
  r = await call(`o=${order}&p=0&k=${k0}`);
  ok(r.code === 200 && r.out.paid && r.out.links.pack.length === 0, "email link opens the thank-you page: " + JSON.stringify(r.out).slice(0, 120));
  r = await call(`o=${order}&p=1&k=${k0}`);
  ok(r.code === 404, "editing p=0 to p=1 is refused");
  r = await call(`o=${order}&p=0&k=${k0}&f=shady.pdf`);
  ok(r.code === 404, "a pack file on a calendar-only link is refused");

  // ---- "Email me my link again" ----
  const post = async (b) => { const r = res(); await B.default({ method: "POST", url: "/api/bite-time", headers: { host: "preview.example" }, body: b }, r); return r; };
  r = await post({ find: "not an email" });
  ok(r.code === 400, "a bad email is refused");
  r = await post({ find: "Test.Buyer@Example.com" });
  ok(r.code === 200 && mails.length === 1, "no resend inside 10 minutes of the last one");
  sentAt = String(Math.floor(Date.now() / 1000) - 3600);
  r = await post({ find: "Test.Buyer@Example.com" });
  ok(r.code === 200 && mails.length === 2 && mails[1].text.includes(`o=${order}&p=1&k=${k1}`), "resend: the buyer's own link, paid orders only: " + mails.length);
  const msgFound = r.out.message;
  r = await post({ find: "nobody@example.com" });
  ok(r.out.message === msgFound, "same answer whether or not the email bought");
  ok(!mails.some((m) => m.text.includes("cs_test_other_unpaid_123")), "an unpaid order never gets a link");
  const thanks = fs.readFileSync(path.join(root, "bite-time-thanks.html"), "utf8");
  ok(thanks.includes('id="bt-find"') && thanks.includes("find: $('#bt-find-email').value"), "thank-you page has the Email me my link box");
  const vj = JSON.parse(fs.readFileSync(path.join(root, "vercel.json"), "utf8"));
  ok(vj.redirects.some((x) => x.source === "/mycalendar" && x.destination === "/bite-time-thanks"), "/mycalendar goes to the find box");

  fs.rmSync(dir, { recursive: true, force: true });
  console.log(`bite-time tests: ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
