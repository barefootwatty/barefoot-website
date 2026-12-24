// Tests for the calendar page counts: api/page-stats.js (and the "kept in memory" part of assets/walkabout-source.js).
// Run from the repo root:  node pipeline/tools/test_pagestats.js .
// Nothing leaves this computer: the Google Sheet is a stand-in here. Exit code 0 = all passed.
const fs = require("fs");
const os = require("os");
const path = require("path");
const vm = require("vm");
const { pathToFileURL } = require("url");

const root = path.resolve(process.argv[2] || ".");
let failed = 0, passed = 0;
function ok(cond, name) { if (cond) passed++; else { failed++; console.log("FAIL: " + name); } }
function fakeRes() {
  const r = { code: 0, body: null, headers: {} };
  r.setHeader = (k, v) => { r.headers[k] = v; };
  r.status = (c) => { r.code = c; return r; };
  r.json = (b) => { r.body = b; return r; };
  r.end = () => r;
  return r;
}

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bf-pagestats-"));
  fs.writeFileSync(path.join(dir, "package.json"), '{"type":"module"}');
  for (const f of ["_tracking.js", "_digital.js", "_products.js", "stripe-webhook.js", "bite-time.js", "page-stats.js"]) fs.copyFileSync(path.join(root, "api", f), path.join(dir, f));
  const P = await import(pathToFileURL(path.join(dir, "page-stats.js")));

  ok(P.darwinDay(Date.parse("2026-12-24T14:31:00Z")) === "2026-12-25", "Darwin day after midnight");
  ok(P.readNote('{"e":"visit","t":"tweet"}').t === "tweet", "reads a note sent as text");
  ok(P.readNote({ e: "buy" }).t === "", "no tag is an empty tag");
  ok(P.readNote('{"e":"other"}') === null && P.readNote("junk") === null && P.readNote(undefined) === null, "junk refused");
  ok(P.readNote({ e: "half", t: "<b>a|b</b>" + "z".repeat(99) }).t.length === 60 && !/[<|]/.test(P.readNote({ e: "half", t: "<a|b" }).t), "tag tidied and cut");

  // A small stand-in for the Sheet.
  const tab = [["Day (Darwin)", "Ad tag", "Visits", "Scrolled past half", "Reached the bottom", "Buy taps"]];
  let calls = [], refuse = false;
  const fetchFn = async (url, o) => {
    calls.push(url);
    const u = decodeURIComponent(url), reply = (j) => ({ ok: true, status: 200, json: async () => j });
    if (refuse) return { ok: false, status: 403, json: async () => ({}) };
    if (u.includes(":batchUpdate")) {
      const b = JSON.parse(o.body); ok(b.valueInputOption === "RAW", "changes go in as plain values");
      for (const d of b.data) { const row = +d.range.match(/!C(\d+):F/)[1]; d.values[0].forEach((v, i) => { tab[row - 1][2 + i] = v; }); }
      return reply({});
    }
    if (u.includes(":append")) { ok(u.includes("valueInputOption=RAW"), "new rows go in as plain values"); tab.push(...JSON.parse(o.body).values); return reply({}); }
    return reply({ values: tab.map((r) => r.slice()) });
  };
  const env = { AD_SPEND_KEY: "k123", SALES_LOG_SHEET_ID: "sheet1" };
  const deps = { env, fetchFn, writer: async () => "pass", holdMs: 20, now: Date.parse("2026-12-24T05:00:00Z") };
  const site = { origin: "https://barefootfishingsafaris.com.au" };
  const post = async (e, t, headers = site) => { const r = fakeRes(); await P.default({ method: "POST", headers, body: JSON.stringify({ e, t }) }, r, deps); return r.code; };

  const codes = await Promise.all([post("visit", "tweet"), post("visit", "tweet"), post("half", "tweet"), post("visit", ""), post("buy", "tweet")]);
  ok(codes.every((c) => c === 204), "counts accepted");
  ok(calls.length === 2, "notes that arrive together: one read, one write (" + calls.length + ")");
  ok(tab.length === 3 && tab[1].join() === "2026-12-24,tweet,2,1,0,1" && tab[2].join() === "2026-12-24,,1,0,0,0", "one row per day + tag");
  await Promise.all([post("visit", "tweet"), post("bottom", "tweet"), post("visit", "daly")]);
  ok(tab.length === 4 && tab[1].join() === "2026-12-24,tweet,3,1,1,1" && tab[3].join() === "2026-12-24,daly,1,0,0,0", "added to the row already there");
  await Promise.all([1, 2, 3].map(async (i) => { await new Promise((r) => setTimeout(r, i * 25)); await post("visit", "daly"); }));
  ok(tab[3][2] === 4, "one write at a time: none lost");

  const n = calls.length;
  ok(await post("visit", "x", { origin: "https://example.com" }) === 400 && await post("visit", "x", {}) === 400 && await post("nope", "x") === 400, "other sites and junk refused");
  ok(calls.length === n, "and never reach the Sheet");
  const full = [["h"], ...Array.from({ length: 60 }, (_, i) => ["2026-12-24", "t" + i, 1, 0, 0, 0])];
  const pl = P.plan(full, new Map([["2026-12-24|new1", [1, 0, 0, 0]], ["2026-12-24|new2", [1, 0, 0, 0]], ["2026-12-24|t3", [1, 0, 0, 0]]]));
  ok(pl.add.length === 1 && pl.add[0].join() === "2026-12-24,other,2,0,0,0" && pl.change.length === 1, "made-up tags can't fill the Sheet");

  const get = async (query, d = deps) => { const r = fakeRes(); await P.default({ method: "GET", headers: {}, query }, r, d); return r; };
  for (const q of [{}, { key: "wrong" }]) { const r = await get(q); ok(r.code === 403 && !r.body.rows, "no figures without the key"); }
  tab.push(["2026-12-24", "tweet", 1, 0, 0, 0], ["2026-12-23", "tweet", 9, 9, 9, 9]);
  let r = await get({ key: "k123" });
  ok(r.code === 200 && r.body.ok && r.body.since === "2026-12-24" && r.body.until === "2026-12-24", "right key answers");
  ok(r.body.rows.length === 3 && JSON.stringify(r.body.rows[2]) === JSON.stringify({ day: "2026-12-24", tag: "tweet", visits: 4, half: 1, bottom: 1, buy_taps: 1 }), "rows: twin rows added together, nothing before 24 Dec");
  r = await get({ check: "1" });
  ok(r.body.ok && r.body.sheet === "answers" && !r.body.rows, "check: no figures");
  refuse = true;
  r = await get({ check: "1" }); ok(!r.body.ok && r.body.sheet === "refused", "check says when the Sheet refuses");
  r = await get({ key: "k123" }); ok(r.code === 502 && !r.body.rows, "Sheet down: 502");
  refuse = false;
  r = fakeRes(); await P.default({ method: "PUT", headers: {} }, r, deps); ok(r.code === 405, "GET and POST only");

  // A browser that keeps nothing (the Facebook app on many iPhones): the visit still reaches the order.
  const source = (storage, referrer) => {
    const ctx = { localStorage: storage, document: { cookie: "_fbc=fb.2.1.abc", referrer }, location: { search: "?utm_source=meta&utm_content=tweet&fbclid=abc", hostname: "barefootfishingsafaris.com.au", pathname: "/bite-time-calendar" }, URL, URLSearchParams };
    ctx.window = ctx;
    vm.runInNewContext(fs.readFileSync(path.join(root, "assets", "walkabout-source.js"), "utf8"), ctx);
    return ctx.bfSource();
  };
  const none = source({ getItem: () => null, setItem: () => { throw new Error("no"); } }, "");
  ok(none.last && none.last.t === "tweet" && none.first.fb === 1, "no storage: the tag is still there");
  const bare = source(null, "https://checkout.stripe.com/");
  ok(bare.last.t === "tweet" && bare.last.r === "", "no storage at all; Stripe is not a source");

  console.log(`page counts tests: ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
