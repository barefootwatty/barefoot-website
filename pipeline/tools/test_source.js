// Tests for where a buyer came from: assets/walkabout-source.js, run as a page would run it.
// Run from the repo root:  node pipeline/tools/test_source.js .
// Nothing leaves this computer. Exit code 0 = all passed.
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const root = path.resolve(process.argv[2] || ".");
const CODE = fs.readFileSync(path.join(root, "assets", "walkabout-source.js"), "utf8");
let failed = 0, passed = 0;
function ok(cond, name) { if (cond) passed++; else { failed++; console.log("FAIL: " + name); } }

const DAY = 864e5, T0 = Date.parse("2026-12-24T03:00:00Z");
const AD = "?utm_source=meta&utm_medium=paid&utm_campaign=bite-time&utm_content=";
// One visitor's browser: what it keeps carries over from page to page.
function browser({ storage = "works", cookies = true, keep = {} } = {}) {
  const jar = {}, set = [];
  const store = storage === "works" ? { getItem: (k) => (k in keep ? keep[k] : null), setItem: (k, v) => { keep[k] = String(v); } }
    : storage === "empty" ? { getItem: () => null, setItem: () => {} }
    : { getItem: () => { throw new Error("no storage"); }, setItem: () => { throw new Error("no storage"); } };
  return { keep, jar, set, open(search = "", { referrer = "", at = T0, pathname = "/bite-time-calendar" } = {}) {
    const document = { referrer };
    Object.defineProperty(document, "cookie", {
      get: () => Object.entries(jar).map(([k, v]) => k + "=" + v).join("; "),
      set: (line) => { set.push(line); const i = line.indexOf("="); if (cookies) jar[line.slice(0, i)] = line.slice(i + 1).split(";")[0]; } });
    class Clock extends Date { static now() { return at; } }
    const ctx = { localStorage: store, document, location: { search, pathname, hostname: "barefootfishingsafaris.com.au" }, URL, URLSearchParams, Date: Clock };
    ctx.window = ctx;
    vm.runInNewContext(CODE, ctx);
    return ctx;
  } };
}

// Everything works, as before.
let b = browser();
let s = b.open(AD + "tweet&fbclid=abc").bfSource();
ok(s.first.t === "tweet" && s.last.t === "tweet" && s.last.fb === 1 && s.last.s === "meta" && s.off === false, "an ad click is remembered");
ok(/^fb\.1\.\d+\.abc$/.test(s.fbc), "Meta's click id kept");
s = b.open("", { at: T0 + DAY }).bfSource();
ok(s.last.t === "tweet", "a plain later visit doesn't replace the ad");
s = b.open("", { at: T0 + DAY, referrer: "https://checkout.stripe.com/" }).bfSource();
ok(s.last.t === "tweet", "coming back from Stripe doesn't replace the ad");
s = b.open(AD + "notes", { at: T0 + 2 * DAY }).bfSource();
ok(s.first.t === "tweet" && s.last.t === "notes", "a later ad replaces last, never first");
s = b.open("", { at: T0 + 93 * DAY }).bfSource();
ok(s.first.t === "" && s.last.t === "", "forgotten after 90 days");
const line = b.set[0];
ok(/^bf_src=/.test(line) && /Max-Age=7776000/.test(line) && /Path=\//.test(line) && /SameSite=Lax/.test(line) && /Secure/.test(line), "the cookie's rules");

// Storage throws, or silently keeps nothing: the cookie carries it to the next page.
for (const storage of ["throws", "empty"]) {
  b = browser({ storage });
  s = b.open(AD + "tweet&fbclid=abc").bfSource();
  ok(s.last.t === "tweet" && s.first.t === "tweet", `storage ${storage}: same page`);
  s = b.open("", { at: T0 + DAY }).bfSource();
  ok(s.last.t === "tweet" && s.last.fb === 1 && s.last.d === T0, `storage ${storage}: next visit, from the cookie`);
  s = b.open(AD + "notes", { at: T0 + 2 * DAY }).bfSource();
  ok(s.first.t === "tweet" && s.last.t === "notes", `storage ${storage}: first and last both kept`);
  s = b.open("", { at: T0 + 93 * DAY }).bfSource();
  ok(s.last.t === "", `storage ${storage}: the cookie is forgotten after 90 days too`);
  b = browser({ storage, cookies: false });
  ok(b.open(AD + "tweet").bfSource().last.t === "tweet", `storage ${storage}, no cookies: from memory`);
}

// Nothing was stored and the start-up went wrong, but the address has the tags.
b = browser({ storage: "throws", cookies: false });
const ctx = b.open("");
ctx.location.search = AD + "fromurl&fbclid=x"; ctx.document.referrer = "https://l.facebook.com/";
s = ctx.bfSource();
ok(s.last.t === "", "memory comes before the address");
{
  const ctx2 = { localStorage: null, document: { cookie: "", referrer: "https://l.facebook.com/" }, URL, Date, location: { search: AD + "fromurl&fbclid=x", pathname: "/bite-time-calendar", hostname: "x" } };
  let ready = false; // the first go fails, as if the browser wasn't ready
  ctx2.URLSearchParams = function (q) { if (!ready) throw new Error("not yet"); return new URLSearchParams(q); };
  ctx2.window = ctx2; vm.runInNewContext(CODE, ctx2); ready = true;
  s = ctx2.bfSource();
  ok(s.last.t === "fromurl" && s.last.fb === 1 && s.last.r === "l.facebook.com" && s.first.t === "fromurl", "nothing stored: worked out from the address at checkout");
}

// Said no on the privacy page.
b = browser({ keep: { "bf-pixel-off": "1" } });
s = b.open(AD + "tweet").bfSource();
ok(s.off === true && b.set.length === 0, "opted out: off is passed on and no cookie is set");

// A damaged or made-up cookie does no harm, and it stays small.
b = browser({ storage: "empty" }); b.jar.bf_src = "%E0%A4%A"; b.jar._fbp = "fb.1.2.3";
s = b.open(AD + "tweet").bfSource(); ok(s.last.t === "tweet" && s.fbp === "fb.1.2.3", "a damaged cookie is ignored");
b = browser({ storage: "empty" }); b.jar.bf_src = encodeURIComponent(JSON.stringify([["<b>|x", "", "", "t|=1", "", "", T0, 1, 0], 0]));
s = b.open("").bfSource(); ok(s.first.s === "bx" && s.first.t === "t1", "a made-up cookie is tidied");
b = browser(); b.open("?" + ["source", "medium", "campaign", "content"].map((k) => `utm_${k}=` + "/ ".repeat(200)).join("&"));
ok(b.set[0].length < 3000, "the cookie stays small: " + b.set[0].length);

// Every page that loads the script asks for the same copy, so no phone keeps an old one.
const versions = new Set();
for (const f of [...fs.readdirSync(root).filter((n) => n.endsWith(".html")), "pipeline/templates/product-sales.tpl"])
  for (const m of fs.readFileSync(path.join(root, f), "utf8").matchAll(/src="[^"]*walkabout-source\.js\?v=(\d+)"/g)) versions.add(m[1]);
ok(versions.size === 1, "one ?v= on every page: " + [...versions]);

console.log(`buyer source tests: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
