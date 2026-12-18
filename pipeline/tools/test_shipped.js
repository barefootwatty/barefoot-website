// Tests for the Walkabout shipped email job: api/walkabout-shipped.js.
// Run from the repo root:  node pipeline/tools/test_shipped.js .
// Nothing leaves this computer: Kit and Google are answered by stand-ins here. Exit code 0 = all passed.
const fs = require("fs");
const os = require("os");
const path = require("path");
const { pathToFileURL } = require("url");

const root = path.resolve(process.argv[2] || ".");
let failed = 0, passed = 0;
function ok(cond, name) { if (cond) passed++; else { failed++; console.log("FAIL: " + name); } }

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bf-shipped-"));
  fs.writeFileSync(path.join(dir, "package.json"), '{"type":"module"}');
  for (const f of ["_tracking.js", "_digital.js", "_products.js", "stripe-webhook.js", "bite-time.js", "walkabout-shipped.js"]) fs.copyFileSync(path.join(root, "api", f), path.join(dir, f));
  const S = await import(pathToFileURL(path.join(dir, "walkabout-shipped.js")));

  const row = (email, track, sent) => { const r = new Array(30).fill(""); r[4] = email; r[28] = track; r[29] = sent; return r; };
  const rows = [
    new Array(30).fill("header"),
    row("a@example.com", "99724745873301000830907", ""),            // waiting
    row("b@example.com", "99724745873001000830906", "Sent 2026-12-14"), // done already
    row("c@example.com", "", ""),                                      // not posted yet
    row("d@example.com", "99724632764301000830903", "Not sent: posted 9 Dec, before shipped emails began"),
    row("not-an-email", "99724745872801000830903", ""),               // bad email
    row("e@example.com", " 9972 4745 8731 0100 0830 903 ", ""),        // spaces tidied
  ];

  const w = S.waiting(rows);
  ok(w.length === 3, "three waiting");
  ok(w[0].row === 2 && w[0].ok, "first waiting is row 2");
  ok(w[1].row === 6 && !w[1].ok, "bad email not ok");
  ok(w[2].track === "99724745873101000830903" && w[2].ok, "spaces removed");

  // Switch off: nothing goes to Kit, nothing marked.
  let calls = [], marks = [];
  let res = await S.run({ rows, live: false, kitKey: "k", mark: async (r, t) => marks.push([r, t]), setTracking: async (...a) => calls.push(a) });
  ok(calls.length === 0 && marks.length === 0, "off: no Kit, no marks");
  ok(res.waiting === 3 && res.sent === 0, "off: counts only");

  // Switch on: two to Kit, the bad one marked not sent.
  calls = []; marks = [];
  res = await S.run({ rows, live: true, kitKey: "k", mark: async (r, t) => marks.push([r, t]), setTracking: async (...a) => calls.push(a) });
  ok(calls.length === 2, "on: two sent to Kit");
  ok(calls[0][0] === "a@example.com" && calls[0][1] === "99724745873301000830907", "on: right buyer and number");
  ok(res.sent === 2 && res.skipped === 1, "on: counts");
  ok(marks.some(([r, t]) => r === 6 && /^Not sent/.test(t)), "on: bad row marked not sent");
  ok(marks.filter(([, t]) => /^Sent \d{4}-\d\d-\d\d$/.test(t)).length === 2, "on: two marked sent");

  // A Kit failure leaves the row unmarked, to try again tomorrow.
  marks = [];
  res = await S.run({ rows: rows.slice(0, 2), live: true, kitKey: "k", mark: async (r, t) => marks.push([r, t]), setTracking: async () => { throw new Error("kit-500"); } });
  ok(res.failed === 1 && marks.length === 0, "Kit failure: not marked");

  // Second run after marking: nothing left.
  const after = rows.map((r) => r.slice());
  after[1][29] = "Sent 2026-12-14"; after[5][29] = "Not sent"; after[6][29] = "Sent 2026-12-14";
  ok(S.waiting(after).length === 0, "nothing sent twice");

  console.log(`${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
