// Tests for the digital shop: api/_digital.js, api/_products.js, api/shop.js, the digital path in
// api/stripe-webhook.js, download.html, and every real product in assets/products/.
// Run from the repo root:  node pipeline/tools/test_shop.js .
// Nothing leaves this computer: Stripe, Meta, Kit, Google and Resend are answered by stand-ins here, and a made-up
// product ("demo", only in this test) is sold with a made-up secret. Exit code 0 = all passed.
const fs = require("fs");
const os = require("os");
const path = require("path");
const crypto = require("crypto");
const { pathToFileURL } = require("url");

const root = path.resolve(process.argv[2] || ".");
let failed = 0, passed = 0;
function ok(cond, name) { if (cond) passed++; else { failed++; console.log("FAIL: " + name); } }

const DEMO = {
  id: "demo", shop: "demo", name: "Demo Guide 2027", meta_name: "Demo Guide", open: true, closed_message: "Closed.",
  main: { key: "main", content_id: "demo", name: "Demo Guide 2027", description: "Digital PDF.", launch_price: 1500, price: 2500, launch_ends: "2027-02-28T23:59:59+09:30" },
  addon: { key: "addon", content_id: "demo-addon", name: "Extra Pack", line_name: "Extra Pack: two more", description: "Two more PDFs.", price: 500 },
  files: {
    "guide.pdf": { file: "guide.pdf.enc", type: "application/pdf", name: "Demo_Guide.pdf", label: "The guide", kind: "pdf" },
    "extra.pdf": { file: "extra.pdf.enc", type: "application/pdf", name: "Extra.pdf", label: "The extra", kind: "pdf", addon: true },
  },
  pages: { sales: "/demo-guide", thanks: "/download?product=demo" },
  checkout_note: "Downloads straight away.", payment_description: { main: "Demo Guide", both: "Demo Guide + Extra Pack" },
  email: { subject: "Your Demo Guide", text: "G'day{first},\n\nThanks for grabbing the {name}. Here's your own link:\n\n{link}\n\nCheers,\nWatty\n" },
  kit: { tags: ["111"], addon_tags: ["222"] },
  sheet: { tab: "Demo", what_main: "Guide", what_both: "Guide + Extra" },
  upsell: { title: "The Walkabout rod", text: "A rod.", href: "/walkabout" },
};

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bf-shop-"));
  fs.writeFileSync(path.join(dir, "package.json"), '{"type":"module"}');
  for (const f of ["_tracking.js", "_digital.js", "_products.js", "bite-time.js", "shop.js", "stripe-webhook.js"]) fs.copyFileSync(path.join(root, "api", f), path.join(dir, f));
  const D = await import(pathToFileURL(path.join(dir, "_digital.js")));
  const PR = await import(pathToFileURL(path.join(dir, "_products.js")));
  const S = await import(pathToFileURL(path.join(dir, "shop.js")));
  const W = await import(pathToFileURL(path.join(dir, "stripe-webhook.js")));
  const B = await import(pathToFileURL(path.join(dir, "bite-time.js")));
  const cal = JSON.parse(fs.readFileSync(path.join(root, "assets", "bite-time.json"), "utf8"));

  // ---- secrets: one setting for every product, each product its own ----
  const env = { SHOP_SECRET: "master-not-real-0123456789abcdef0123" };
  const sDemo = D.productSecret(DEMO, env), sOther = D.productSecret({ ...DEMO, id: "other" }, env);
  ok(sDemo && sOther && sDemo !== sOther, "each product gets its own secret from SHOP_SECRET");
  ok(D.productSecret(DEMO, {}) === "", "no SHOP_SECRET, no secret (the shop stays shut)");
  ok(D.productSecret(PR.calendarProduct(cal), { BITETIME_SECRET: "bt" }) === "bt", "the calendar keeps BITETIME_SECRET");

  // ---- prices and links ----
  const end = Date.parse(DEMO.main.launch_ends);
  ok(D.priceNow(DEMO, end - 1).main === 1500 && D.priceNow(DEMO, end + 1).main === 2500, "launch price, then full by itself");
  ok(D.priceNow({ ...DEMO, main: { ...DEMO.main, launch_ends: null } }).main === 2500, "no launch date: full price");
  const order = "cs_test_a1B2c3D4e5F6g7H8i9";
  ok(D.sign(sDemo, DEMO, order, false) !== D.sign(sDemo, { ...DEMO, id: "other" }, order, false), "one product's link can't open another's");
  const L0 = D.links(sDemo, DEMO, order, false), L1 = D.links(sDemo, DEMO, order, true);
  ok(L0.page.startsWith("https://barefootfishingsafaris.com.au/download?product=demo&o=" + order + "&p=0&k="), "page link: " + L0.page);
  ok(L0.files.length === 1 && L1.files.length === 2 && L1.files[1].url.includes("/dl/demo/" + order + "/1/"), "add-on files only with the add-on");

  // ---- the checkout ----
  const src = { metadata: { src_last: "s=meta", fbc: "fb.1.1.Ab" }, reference: "r1" };
  let c = D.checkoutParams(DEMO, { addon: true }, src, "https://barefootfishingsafaris.com.au", end - 1);
  ok(c.metadata.shop === "demo" && c.metadata.product === "demo" && c.metadata.items === "main:1,addon:1" && c.metadata.price === "launch", "metadata: shop, product, items, price");
  ok(c.line_items[0].price_data.unit_amount === 1500 && c.line_items[1].price_data.unit_amount === 500, "charged launch + add-on");
  ok(c.success_url === "https://barefootfishingsafaris.com.au/download?product=demo&order={CHECKOUT_SESSION_ID}" && c.cancel_url.endsWith("/demo-guide#buy"), "back to the download page");
  c = D.checkoutParams(DEMO, { addon: "yes" }, src, "https://x", end + 1);
  ok(c.metadata.items === "main:1" && !c.line_items[1] && c.line_items[0].price_data.unit_amount === 2500, "only a true tick adds the add-on");
  c = D.checkoutParams({ ...DEMO, addon: undefined }, { addon: true }, src, "https://x", end + 1);
  ok(c.metadata.items === "main:1" && !c.line_items[1], "a product with no add-on ignores the tick");
  ok(B.checkoutParams(cal, { pack: true }, src, "https://x").metadata.product === undefined, "calendar orders unchanged (no product key)");

  // ---- the email ----
  const m = D.linkEmail(DEMO, "Sam Smith", "LINK");
  ok(m.subject === "Your Demo Guide" && m.text.startsWith("G'day Sam,") && m.text.includes("the Demo Guide 2027") && m.text.includes("\nLINK\n"), "link email filled in");
  ok(D.linkEmail(DEMO, "", "L").text.startsWith("G'day,"), "no name: just G'day");

  // ---- stand-ins for the outside world ----
  const secretMaster = "master-not-real-0123456789abcdef0123";
  Object.assign(process.env, { SHOP_SECRET: secretMaster, BITETIME_SECRET: "bt-test-secret", STRIPE_WEBHOOK_SECRET: "whsec_t", STRIPE_SECRET_KEY: "sk_test_x",
    META_CAPI_TOKEN: "t", KIT_API_KEY: "k", SALES_LOG_SHEET_ID: "sheet", RESEND_API_KEY: "re_test",
    GOOGLE_WORKLOAD_PROVIDER: "projects/1/locations/global/workloadIdentityPools/p/providers/v", GOOGLE_STOCK_READER: "r@x.iam.gserviceaccount.com" });
  const secret = D.productSecret(DEMO);
  const paid = {
    id: order, object: "checkout.session", created: 1797000000, amount_total: 2000, currency: "aud", payment_status: "paid",
    customer_details: { email: "Sam@Example.com", name: "Sam Smith", address: { state: "NT", country: "AU" } },
    metadata: { shop: "demo", product: "demo", items: "main:1,addon:1", price: "launch", fbc: "fb.1.1.Ab" },
  };
  const calOrder = { ...paid, id: "cs_test_calendarorder12345", amount_total: 1900, metadata: { shop: "bitetime", items: "calendar:1", price: "launch" } };
  const calls = [], mails = [], meta = []; let rows = { Demo: [["Stripe order"]] }, sentAt = {};
  global.fetch = async (url, opt = {}) => {
    url = String(url); calls.push({ url, opt });
    const json = (o, status = 200) => ({ ok: status < 300, status, json: async () => o });
    if (url.endsWith("/assets/products/demo.json")) return json(DEMO);
    if (url.includes("/assets/products/")) return json({}, 404);
    if (url.endsWith("/assets/bite-time.json")) return json(cal);
    if (url.startsWith("https://api.resend.com/")) { mails.push(JSON.parse(opt.body)); return json({ id: "m1" }); }
    if (url.startsWith("https://api.stripe.com/v1/checkout/sessions?")) return json({ data: [paid, calOrder, { ...paid, id: "cs_test_walkabout_order_1", metadata: { shop: "walkabout" } }].map((s) => ({ ...s, metadata: { ...s.metadata, link_sent_at: sentAt[s.id] } })) });
    if (url.startsWith("https://api.stripe.com/v1/checkout/sessions/") && opt.method === "POST") { const id = decodeURIComponent(url.split("/").pop()); sentAt[id] = String(Math.floor(Date.now() / 1000)); return json({}); }
    if (url.startsWith("https://api.stripe.com/v1/checkout/sessions/")) { const id = decodeURIComponent(url.split("/").pop().split("?")[0]); const s = id === paid.id ? paid : calOrder; return json({ ...s, metadata: { ...s.metadata, link_sent_at: sentAt[id] } }); }
    if (url.startsWith("https://graph.facebook.com/")) { meta.push(JSON.parse(opt.body)); return json({ events_received: 1 }); }
    if (url === "https://api.kit.com/v4/subscribers") return json({ subscriber: { id: 7 } }, 201);
    if (url.startsWith("https://api.kit.com/v4/subscribers/7")) return json({ subscriber: { id: 7 } });
    if (url.startsWith("https://api.kit.com/v4/tags/")) return json({}, 201);
    if (url.startsWith("https://sts.googleapis.com/")) return json({ access_token: "sts" });
    if (url.startsWith("https://iamcredentials.googleapis.com/")) return json({ accessToken: "g" });
    if (url.includes("/values/Demo!C%3AC")) return json({ values: rows.Demo });
    if (url.includes("Demo!A1") && url.includes(":append")) { rows.Demo.push([JSON.parse(opt.body).values[0][2]]); return json({}); }
    return json({}, 404);
  };

  // ---- the webhook: a later product takes the same four steps as the calendar ----
  const sig = (t, b, s) => `t=${t},v1=` + crypto.createHmac("sha256", s).update(`${t}.`).update(b).digest("hex");
  const run = async (obj) => {
    const b = Buffer.from(JSON.stringify({ type: "checkout.session.completed", data: { object: obj } }));
    const req = { method: "POST", headers: { host: "preview.example", "stripe-signature": sig(Math.floor(Date.now() / 1000), b, "whsec_t"), "x-vercel-oidc-token": "note" }, rawBody: b };
    const res = { code: 0, out: null, setHeader() {}, status(c) { this.code = c; return this; }, json(o) { this.out = o; return this; } };
    await W.default(req, res);
    return res;
  };
  let r = await run(paid);
  ok(r.code === 200 && r.out.shop === "demo" && r.out.meta === "yes" && r.out.kit === "yes, both tags" && r.out.sheet === "yes" && r.out.email === "sent", "webhook does all four: " + JSON.stringify(r.out));
  const kitUrls = calls.filter((x) => x.url.startsWith("https://api.kit.com/")).map((x) => x.url.replace("https://api.kit.com/v4", ""));
  ok(kitUrls.join(" ") === "/subscribers /tags/111/subscribers/7 /tags/222/subscribers/7", "Kit: the product's own tags, no field: " + kitUrls.join(" "));
  ok(!calls.some((x) => x.url.includes("/tags/26478287/") || x.url.includes("/tags/27380893/")), "never tagged Walkabout or calendar buyer");
  ok(!calls.some((x) => x.url.includes("/values/Orders") || x.url.includes("/values/Bite-Time")), "never touches the Orders or Bite-Time tab");
  const cd = meta[0] && meta[0].data[0].custom_data;
  ok(cd && cd.content_category === "demo" && cd.content_name === "Demo Guide" && cd.content_ids.join() === "demo,demo-addon" && cd.value === 20, "Meta: the product's own names: " + JSON.stringify(cd));
  ok(meta[0].data[0].event_source_url === "https://barefootfishingsafaris.com.au/download", "Meta: from the download page");
  ok(mails[0] && mails[0].subject === "Your Demo Guide" && mails[0].text.includes(D.links(secret, DEMO, order, true).page), "link email: the buyer's own link");
  const row = W.digitalRow(paid, { meta: "yes", kit: "yes" }, DEMO);
  ok(row.length === 17 && row[7] === "Guide + Extra" && row[9] === 1 && row[11] === 20, "Sheet row");
  r = await run(paid);
  ok(r.out.sheet === "already there" && r.out.email === "already sent" && rows.Demo.length === 2 && mails.length === 1, "a Stripe retry never doubles anything");
  r = await run({ ...paid, metadata: { ...paid.metadata, product: "nosuch" } });
  ok(r.code === 500, "an order for a product with no settings is retried by Stripe, not dropped");

  // ---- the endpoint ----
  const res = () => ({ code: 0, out: null, headers: {}, body: null, setHeader(k, v) { this.headers[k.toLowerCase()] = v; }, status(c) { this.code = c; return this; }, json(o) { this.out = o; return this; }, send(b) { this.body = b; return this; } });
  const get = async (q) => { const x = res(); await S.default({ method: "GET", url: "/api/shop?" + q, headers: { host: "preview.example" } }, x); return x; };
  const post = async (q, b) => { const x = res(); await S.default({ method: "POST", url: "/api/shop?" + q, headers: { host: "preview.example" }, body: b }, x); return x; };
  r = await get("product=demo");
  ok(r.code === 200 && r.out.open === true && r.out.ids.main === "demo" && r.out.shop === "demo" && typeof r.out.price.main === "number", "price answer");
  r = await get("product=nosuch");
  ok(r.code === 404, "unknown product: 404");
  r = await get("product=../etc");
  ok(r.code === 404, "a bad product id is refused");
  const k0 = D.sign(secret, DEMO, order, false);
  r = await get(`product=demo&o=${order}&p=0&k=${k0}`);
  ok(r.code === 200 && r.out.paid && r.out.links.files.length === 1 && r.out.upsell.href === "/walkabout", "email link opens the download page");
  r = await get(`product=demo&o=${order}&p=1&k=${k0}`);
  ok(r.code === 404, "editing p=0 to p=1 is refused");
  r = await get(`product=demo&order=${order}`);
  ok(r.out.paid && r.out.value === 20 && r.out.content_ids.join() === "demo,demo-addon" && r.out.shop === "demo", "thank-you answer from Stripe");
  r = await get(`product=demo&order=${calOrder.id}`);
  ok(r.out.paid === false, "a calendar order can't be opened as this product");
  // a real download, from a locked file
  const cwd = process.cwd(), tmp = fs.mkdtempSync(path.join(os.tmpdir(), "bf-shopfiles-"));
  fs.mkdirSync(path.join(tmp, "private", "products", "demo"), { recursive: true });
  const plain = crypto.randomBytes(3000);
  fs.writeFileSync(path.join(tmp, "private", "products", "demo", "guide.pdf.enc"), D.lock(plain, secret, DEMO));
  process.chdir(tmp);
  r = await get(`product=demo&f=guide.pdf&o=${order}&p=0&k=${k0}`);
  ok(r.code === 200 && Buffer.compare(r.body, plain) === 0 && r.headers["content-disposition"].includes("Demo_Guide.pdf"), "download opens in place with its name");
  r = await get(`product=demo&f=extra.pdf&o=${order}&p=0&k=${k0}`);
  ok(r.code === 404, "an add-on file on a main-only link is refused");
  r = await get("product=demo&check=1");
  ok(r.out.files === "open" && r.out.settings.secret, "check: files open");
  process.chdir(cwd);

  // ---- "Email me my link": every digital product that email bought, the calendar included ----
  mails.length = 0; sentAt = {};
  r = await post("", { find: "Sam@Example.com" });
  ok(r.code === 200 && mails.length === 2, "find: one email per digital order, none for the Walkabout: " + mails.length);
  ok(mails.some((x) => x.subject === "Your 2027 Bite-Time Calendar") && mails.some((x) => x.subject === "Your Demo Guide"), "find: each in its own product's words");
  r = await post("", { find: "Sam@Example.com" });
  ok(mails.length === 2, "no resend inside 10 minutes");
  const msg = r.out.message;
  r = await post("", { find: "nobody@example.com" });
  ok(r.out.message === msg, "same answer whether or not the email bought");
  r = await post("", { find: "nope" });
  ok(r.code === 400, "a bad email is refused");
  const bt = res(); await B.default({ method: "POST", url: "/api/bite-time", headers: { host: "preview.example" }, body: { find: "Sam@Example.com" } }, bt);
  ok(bt.code === 200 && /calendar/.test(bt.out.message), "the calendar's own box still answers in its words");

  // ---- every real product: settings, files and sales page ----
  const pdir = path.join(root, "assets", "products");
  const real = fs.existsSync(pdir) ? fs.readdirSync(pdir).filter((f) => f.endsWith(".json")) : [];
  for (const f of real) {
    const P = JSON.parse(fs.readFileSync(path.join(pdir, f), "utf8"));
    const n = P.id || f;
    ok(D.idOk(P.id) && f === `${P.id}.json`, `${n}: id matches the file name`);
    ok(!JSON.stringify(P).includes("{{"), `${n}: nothing left to fill in`);
    ok(P.shop && P.shop !== "bitetime" && P.shop !== "walkabout" && P.shop !== "walkabout-waitlist", `${n}: its own shop name`);
    ok(P.main && P.main.price > 0 && P.main.content_id && P.email && P.email.text.includes("{link}") && P.sheet && P.sheet.tab, `${n}: price, Meta id, email with the link, sales log tab`);
    ok(P.pages && P.pages.thanks === `/download?product=${P.id}`, `${n}: thank-you page is /download?product=${P.id}`);
    for (const [name, x] of Object.entries(P.files || {})) ok(fs.existsSync(path.join(root, "private", "products", P.id, x.file)), `${n}: locked file present: ${name}`);
    const page = path.join(root, P.pages.sales.replace(/^\//, "") + ".html");
    ok(fs.existsSync(page), `${n}: sales page ${P.pages.sales}.html`);
    if (fs.existsSync(page)) {
      const h = fs.readFileSync(page, "utf8");
      ok(!h.includes("{{"), `${n}: sales page has nothing left to fill in`);
      ok(h.includes(`data-product="${P.id}"`) && h.includes("assets/shop.js"), `${n}: sales page runs on the shop`);
      if (P.main.launch_ends) ok(h.includes(`Date.parse('${P.main.launch_ends}')`), `${n}: page head launch date matches the settings`);
      ok(!/Bite-Time/.test(h), `${n}: no calendar words left on the page`);
    }
  }

  // ---- the pages and addresses ----
  const dl = fs.readFileSync(path.join(root, "download.html"), "utf8");
  ok(dl.includes('id="dl-find"') && dl.includes("fbq('init'") && dl.includes("noindex"), "download page: find box, pixel, not indexed");
  const vj = JSON.parse(fs.readFileSync(path.join(root, "vercel.json"), "utf8"));
  ok(vj.rewrites.some((x) => x.source === "/dl/:product/:o/:p/:k/:f" && x.destination.startsWith("/api/shop?product=:product")), "downloads rewritten to the shop");
  ok(vj.redirects.some((x) => x.source === "/mydownloads" && x.destination === "/download"), "/mydownloads goes to the find box");
  ok(vj.functions["api/shop.js"] && vj.functions["api/shop.js"].includeFiles === "private/products/**", "the shop carries its locked files");
  const tpl = fs.readFileSync(path.join(root, "pipeline", "templates", "product-sales.tpl"), "utf8");
  for (const id of ["sp-addon", "sp-go", "sp-offer", "sp-offer-yes", "sp-offer-no", "sp-err", "sp-video"]) ok(tpl.includes(`id="${id}"`), "template has #" + id);
  ok(JSON.parse(fs.readFileSync(path.join(root, "pipeline", "templates", "product.json"), "utf8")).pages, "product settings template parses");

  fs.rmSync(dir, { recursive: true, force: true });
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(`shop tests: ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
