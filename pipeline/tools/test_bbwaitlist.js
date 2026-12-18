// Tests for the Barra Brain wait list tick on Walkabout orders: toKit in api/stripe-webhook.js.
// A Walkabout buyer who ticks the Barra Brain box (metadata.barra_brain_waitlist = "yes") is tagged
// "Walkabout buyer" and then "Barra Brain Waitlist" in Kit. Deposits and Bite-Time orders never are.
// Run from the repo root:  node pipeline/tools/test_bbwaitlist.js .
// Nothing leaves this computer: Stripe, Meta, Kit and Google are answered by stand-ins here.
// Exit code 0 = all passed.
const fs = require("fs");
const os = require("os");
const path = require("path");
const crypto = require("crypto");
const { pathToFileURL } = require("url");

const root = path.resolve(process.argv[2] || ".");
let failed = 0, passed = 0;
function ok(cond, name) { if (cond) passed++; else { failed++; console.log("FAIL: " + name); } }

const BUYER_TAG = "26478287";
const BB_TAG = "22379675";

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bf-bbwaitlist-"));
  fs.writeFileSync(path.join(dir, "package.json"), '{"type":"module"}');
  for (const f of ["_tracking.js", "_digital.js", "_products.js", "stripe-webhook.js", "bite-time.js"]) fs.copyFileSync(path.join(root, "api", f), path.join(dir, f));
  const W = await import(pathToFileURL(path.join(dir, "stripe-webhook.js")));
  const btCfg = fs.readFileSync(path.join(root, "assets", "bite-time.json"), "utf8");

  // Stand-in for every outside call. bbStatus is what Kit answers to the wait list tag call.
  let calls = [], bbStatus = 201;
  const json = (o, status = 200) => ({ ok: status < 400, status, json: async () => o, text: async () => JSON.stringify(o) });
  global.fetch = async (url, opt = {}) => {
    url = String(url);
    calls.push({ url, opt });
    if (url === "https://api.kit.com/v4/subscribers") return json({ subscriber: { id: 7 } }, 201);
    if (url.startsWith("https://api.kit.com/v4/subscribers/")) return json({ subscriber: { id: 7 } });
    if (url === `https://api.kit.com/v4/tags/${BB_TAG}/subscribers/7`) return json({}, bbStatus);
    if (url.startsWith("https://api.kit.com/v4/tags/")) return json({}, 201);
    if (url.endsWith("/assets/bite-time.json")) return json(JSON.parse(btCfg));
    if (url.startsWith("https://graph.facebook.com/")) return json({ events_received: 1 });
    if (url.startsWith("https://api.stripe.com/")) return json({}, 404);
    return json({}, 404);
  };
  process.env.KIT_API_KEY = "k";
  const kitCalls = () => calls.filter((x) => x.url.startsWith("https://api.kit.com/")).map((x) => x.url.replace("https://api.kit.com/v4", ""));

  const session = (meta) => ({
    id: "cs_test_bbwaitlist000001", object: "checkout.session", payment_status: "paid", amount_total: 30000,
    customer_details: { email: "buyer@example.com", name: "Test Buyer" },
    metadata: { shop: "walkabout", items: "rod-spin:1", ...meta },
  });

  // ---- ticked: buyer tag, then the wait list tag, on the same person ----
  calls = []; bbStatus = 201;
  let out = await W.toKit(session({ barra_brain_waitlist: "yes" }));
  ok(out === "yes, + Barra Brain", "ticked returns 'yes, + Barra Brain': " + out);
  ok(kitCalls().join(" ") === `/subscribers /tags/${BUYER_TAG}/subscribers/7 /tags/${BB_TAG}/subscribers/7`, "ticked: 3 Kit calls in order: " + kitCalls().join(" "));

  // ---- not ticked: buyer tag only ----
  calls = [];
  out = await W.toKit(session({ barra_brain_waitlist: "no" }));
  ok(out === "yes", "not ticked returns 'yes': " + out);
  ok(kitCalls().join(" ") === `/subscribers /tags/${BUYER_TAG}/subscribers/7`, "not ticked: 2 Kit calls: " + kitCalls().join(" "));

  // ---- an older order with no tick recorded at all: buyer tag only ----
  calls = [];
  out = await W.toKit(session({}));
  ok(out === "yes" && kitCalls().length === 2, "no tick recorded: buyer tag only");

  // ---- the wait list tag fails: an error, so Stripe tries again ----
  calls = []; bbStatus = 500;
  let err = null;
  try { await W.toKit(session({ barra_brain_waitlist: "yes" })); } catch (e) { err = e; }
  ok(err && err.message === "kit-bbtag-500", "failed wait list tag throws kit-bbtag-500: " + (err && err.message));
  bbStatus = 201;

  // ---- through the whole webhook: a ticked Walkabout order, a deposit and a Bite-Time order ----
  const whsec = "whsec_test_secret";
  Object.assign(process.env, { STRIPE_WEBHOOK_SECRET: whsec, STRIPE_SECRET_KEY: "sk_test_x", META_CAPI_TOKEN: "t", BITETIME_SECRET: "test-secret-not-real" });
  const sig = (t, b, s) => `t=${t},v1=` + crypto.createHmac("sha256", s).update(`${t}.`).update(b).digest("hex");
  const run = async (obj) => {
    const b = Buffer.from(JSON.stringify({ type: "checkout.session.completed", data: { object: obj } }));
    const req = { method: "POST", headers: { host: "preview.example", "stripe-signature": sig(Math.floor(Date.now() / 1000), b, whsec) }, rawBody: b };
    const res = { code: 0, out: null, setHeader() {}, status(c) { this.code = c; return this; }, json(o) { this.out = o; return this; } };
    await W.default(req, res);
    return res;
  };

  calls = [];
  let r = await run(session({ barra_brain_waitlist: "yes" }));
  ok(r.out && r.out.kit === "yes, + Barra Brain", "webhook: ticked order's Kit result for the Sheet: " + JSON.stringify(r.out));
  ok(calls.some((x) => x.url.includes(`/tags/${BB_TAG}/`)), "webhook: ticked order reaches the wait list tag");

  calls = [];
  r = await run(session({ shop: "walkabout-waitlist", barra_brain_waitlist: "yes" }));
  ok(r.out && r.out.kit === "deposit, not tagged", "deposit: not tagged: " + JSON.stringify(r.out));
  ok(!calls.some((x) => x.url.includes(`/tags/${BB_TAG}/`)), "deposit never calls the wait list tag");

  calls = [];
  r = await run({ ...session({ shop: "bitetime", items: "calendar:1", barra_brain_waitlist: "yes" }) });
  ok(r.out && r.out.shop === "bitetime", "Bite-Time order takes its own path: " + JSON.stringify(r.out));
  ok(!calls.some((x) => x.url.includes(`/tags/${BB_TAG}/`)), "Bite-Time never calls the wait list tag");
  ok(!calls.some((x) => x.url.includes(`/tags/${BUYER_TAG}/`)), "Bite-Time never tagged Walkabout buyer");

  fs.rmSync(dir, { recursive: true, force: true });
  console.log(`Barra Brain wait list tests: ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
