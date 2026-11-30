#!/usr/bin/env node
// Tests for the trip dates: the calendar reader (api/availability.js) and the
// page script that redraws the date lists (assets/enquiry.js).
//
//     node pipeline/tools/test_dates.js .        (run inside the website folder)
//
// Prints one line per check and "PASS" at the end, or the failures and exit code 1.
// It needs Node, which GitHub and cloud sessions have and GW's Mac does not: the
// pre-launch audit and the weekly Site check run it wherever Node exists.
//
// Nothing here touches the real calendar. Every name, email and phone number
// below is made up: this repo is public.

const fs = require("fs");
const os = require("os");
const path = require("path");
const crypto = require("crypto");
const { pathToFileURL } = require("url");

const SITE = path.resolve(process.argv[2] || ".");
const failures = [];
let passed = 0;
function ok(cond, what) {
  if (cond) { passed++; console.log("  ok   " + what); } else { failures.push(what); console.log("  FAIL " + what); }
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// ---------------------------------------------------------------- 1. the page script
function pageScriptMatchesTheBuilder() {
  console.log("Page script draws what build_availability.py draws");
  const D = require(path.join(SITE, "assets", "enquiry.js"));
  const av = JSON.parse(fs.readFileSync(path.join(SITE, "assets", "availability.json"), "utf8"));
  ok(D.valid(av), "the saved copy passes the page script's own checks");
  for (const page of Object.keys(D.PAGES)) {
    const html = fs.readFileSync(path.join(SITE, page + ".html"), "utf8");
    const b = D.blocks(av, page);
    for (const [kind, lines] of [["LIST", b.list], ["PICKER", b.picker]]) {
      const m = new RegExp("^([ \\t]*)<!-- AVAIL:" + kind + " —[^\\n]*-->\\n([\\s\\S]*?)\\n[ \\t]*<!-- /AVAIL:" + kind + " -->", "m").exec(html);
      if (!m && !lines) continue;
      ok(!!m && !!lines && m[2] === lines.map((l) => m[1] + l).join("\n"), `${page}: ${kind} block is identical`);
    }
  }
  ok(!D.valid({ ...av, windows: [] }), "an answer with no dates is refused");
  ok(!D.valid({ ...av, windows: [{ trip: "runoff", start: "2027-03-18", end: "2027-03-20", status: "free" }] }), "an unknown status is refused");
  ok(!D.valid({ ...av, windows: [{ trip: "nowhere", start: "2027-03-18", end: "2027-03-20", status: "open" }] }), "an unknown trip is refused");
  ok(!D.valid({ ok: false }), "an error answer is refused");
}

// ---------------------------------------------------------------- 2. the calendar reader
const Y = new Date().getUTCFullYear() + 1; // the season on sale in these tests: always next year
const TEST_CALENDAR = "c_test0000@group.calendar.google.com";
const GOOD_ADDRESS = `https://calendar.google.com/calendar/ical/${encodeURIComponent(TEST_CALENDAR)}/private-0123456789abcdef/basic.ics`;
const PRIVATE_WORDS = ["Angler", "Crew", "Mates", "Person", "example.com", "0400", "INV-", "Deposit", "Offered", "ute"];

const SAVED = {
  _readme: "test copy",
  updated: `${Y - 1}-11-30`,
  year: Y,
  previous_year: `${Y - 1} — fully booked`,
  trips: {
    runoff: { name: "Run-off barra", place: "Kakadu", loc: "Kakadu", page: "run-off-barra-fishing" },
    bynoe: { name: "Barra & bluewater", place: "Bynoe & Dundee", loc: "Bynoe", page: "dundee-bynoe-barra-bluewater" },
  },
  windows: [
    { trip: "runoff", start: `${Y}-03-18`, end: `${Y}-03-20`, status: "booked" },
    { trip: "runoff", start: `${Y}-04-07`, end: `${Y}-04-11`, status: "open" },
    { trip: "bynoe", start: `${Y}-10-24`, end: `${Y}-10-27`, status: "booked" },
  ],
};

// d("03-17") -> 20270317 (all-day). An all-day entry's end is the day AFTER its last day.
const d = (md, year = Y) => `${year}${md.replace("-", "")}`;
function entry(title, start, end, notes, extra = "") {
  const esc = (t) => t.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\n/g, "\\n");
  const fold = (line) => line.match(/.{1,70}/gu).join("\r\n "); // long lines are folded, as Google does
  const lines = ["BEGIN:VEVENT", `DTSTART;VALUE=DATE:${start}`, `DTEND;VALUE=DATE:${end}`, fold("SUMMARY:" + esc(title))];
  if (notes) lines.push(fold("DESCRIPTION:" + esc(notes)));
  if (extra) lines.push(extra);
  lines.push("END:VEVENT");
  return lines.join("\r\n");
}
const calendar = (entries) => ["BEGIN:VCALENDAR", "VERSION:2.0", "X-WR-CALNAME:Test", ...entries, "END:VCALENDAR", ""].join("\r\n");
const ALARM = "BEGIN:VALARM\r\nACTION:DISPLAY\r\nDESCRIPTION:This is an event reminder\r\nTRIGGER:-P0DT0H30M0S\r\nEND:VALARM";
const CHECKLIST = "\n\n═══\n\n📋  TRIP COUNTDOWN CHECKLIST\n\nDeparture (Day 0):   1 Jan 2020\nFishing days 1,2,3 January\nKakadu Kakadu Kakadu";

const ENTRIES = [
  entry("BOOKED: Test Angler - 3d/4n 2 pax", d("03-17"), d("03-22"),
    "BOOKED\nInvoice: INV-9001\nDeposit: $1,000.00 paid\n\nEmail: test.angler@example.com\nPhone: 0400 000 001\n3 days/4 nights, 2 pax. Boat only package.\nArrive Darwin, collect Barefoot ute 17 March, travel to Jabiru.\nFishing days 18,19,20 March\nDepart Jabiru, return to Darwin 21 March" + CHECKLIST, ALARM),
  entry("BOOKED: Second Crew - 4d/5n 4 pax", d("03-21"), d("03-27"),
    "Email: crew@example.com\n4 days/5 nights, 4 pax.\nArrive Darwin, collect Barefoot ute 21 March, travel to Jabiru.\n\nFishing days 22,23,24,25 March\n\nDepart Jabiru, return to Darwin 26 March"),
  entry("UNAVAILABLE", d("03-26"), d("04-03")),
  entry("Full Moon", d("03-22"), d("03-23")),
  entry("HELD (deposit pending): Third Person - 5d/5n 3 pax", d("04-06"), d("04-13"),
    "HOLD\nInvoice: INV-9002\nDeposit: $1,000.00 due 14 Dec 2026\n\nPhone: 0400 000 003\n\nKakadu run-off. Boat only package.\n\nPick up the Barefoot ute in Darwin on 6 April. Travel to Jabiru 7 April.\n\nFishing days 7,8,9,10,11 April\n\nDepart Jabiru, return to Darwin 12 April."),
  entry("AVAILABLE: KAKADU RUNOFF BARRA", d("05-06"), d("05-10"),
    "OFFERED - not held, still for sale. First deposit wins.\nOffered to: Some Person, 4 pax\nContact: 0400 000 004, person@example.com\nOption 2 of 2: ute 5 May, fish 6-9 May, back 10 May."),
  entry("AVAILABLE: BYNOE FLATS", d("05-30"), d("06-02")),
  entry("BOOKED: Fly Person 2 pax - 5 days", d("06-02"), d("06-07"),
    "Email: fly@example.com\nFly Fishing Bynoe — 5 days/5 nights\n\nPickup Barefoot ute on 1 June, travel to Dundee Beach.\n\nFishing days: 2,3,4,5,6 June. Mix of Bynoe flats, inshore pelagic and a day of Saratoga if desired."),
  entry("BOOKED: Month End Mates - 2 pax", d("06-29"), d("07-03"), "Bynoe.\nFishing days 30 June, 1 July\nUte back 2 July"),
  entry("BOOKED: No Fishing Line Person - 2 pax", d("07-05"), d("07-08"), "Dundee trip, details to come."),
  "BEGIN:VEVENT\r\nDTSTART:" + d("07-14") + "T220000Z\r\nDTEND:" + d("07-17") + "T080000Z\r\nSUMMARY:BOOKED: Timed Person - 3 days\r\nDESCRIPTION:Dundee Beach\\, three days.\r\nEND:VEVENT",
  entry("AVAILABLE: BYNOE FLATS", d("08-25"), d("09-03"), "Note: someone returns the ute 29 Aug."),
  entry("HELD (deposit pending): Fourth Person - 4d/4n 2 pax", d("08-25"), d("08-30"),
    "HOLD\nInvoice: INV-9003\nDeposit: $2,000.00 due 14 Dec 2026\n\nBynoe. Boat only package.\n\nFishing days 26,27,28,29 August\n\nDrop the ute back to Darwin on 29 August after fishing."),
  entry("BOOKED: Two Mates - 8d/9n 2 pax", d("09-09"), d("09-19"),
    "BOOKED\nInvoice dates: collect ute 9 Sep, fishing days 10-17 Sep, return ute 18 Sep\nEight fishing days, split as:\nDarwin Harbour: 2 days\nVernon Islands: 1 day\nBynoe Harbour: 5 days"),
  entry("BOOKED: No Place Person - 3 pax 4d/4n (October trip)", d("10-23"), d("10-28"),
    "Pick up ute and drive out 23 October\nFishing days 24,25,26,27 October\nDrive back to Darwin after fishing on 27 October"),
  entry("BOOKED: Called Off Person", d("11-01"), d("11-05"), "Bynoe", "STATUS:CANCELLED"),
  entry("UNAVAILABLE: boys week (fishing block)", d("12-09"), d("12-17"), "Fishing days 10,11,12 December at Dundee"),
  entry("OFF SEASON", d("11-30"), d("01-01", Y + 1)),
  entry("AVAILABLE: RUNOFF", d("03-22", Y + 1), d("03-31", Y + 1)),
  entry("BOOKED: Last Year Person", d("06-01", Y - 1), d("06-05", Y - 1), "Bynoe\nFishing days 2,3,4 June"),
];

const WANT = [
  ["runoff", "03-18", "03-20", "booked"],  // fishing days, not the ute days; the alarm's text is not the notes
  ["runoff", "03-22", "03-25", "booked"],
  ["runoff", "04-07", "04-11", "held"],
  ["runoff", "05-06", "05-09", "open"],    // on offer to someone, still open
  ["bynoe", "05-30", "06-01", "open"],
  ["bynoe", "06-02", "06-06", "booked"],
  ["bynoe", "06-30", "07-01", "booked"],   // fishing days across a month end
  ["bynoe", "07-05", "07-07", "booked"],   // no "Fishing days" line: the whole entry
  ["bynoe", "07-15", "07-17", "booked"],   // an entry with clock times, in Darwin days
  ["bynoe", "08-26", "08-29", "held"],
  ["bynoe", "08-30", "09-02", "open"],     // the open block loses the held days; the 1-day scrap is dropped
  ["bynoe", "09-10", "09-17", "booked"],   // "fishing days 10-17 Sep" in the middle of a line
  ["bynoe", "10-24", "10-27", "booked"],   // no place in the notes: trip taken from the saved copy
].map(([trip, a, b, status]) => ({ trip, start: `${Y}-${a}`, end: `${Y}-${b}`, status }));

let caseNo = 0;
async function freshFunction(dir) {
  // A fresh copy each time, so one test's "last good reading" never leaks into the next.
  let src = fs.readFileSync(path.join(SITE, "api", "availability.js"), "utf8");
  const swapped = src.replace(/const BAREFOOT_CALENDAR = "[0-9a-f]{64}";/,
    `const BAREFOOT_CALENDAR = "${crypto.createHash("sha256").update(TEST_CALENDAR).digest("hex")}";`);
  if (swapped === src) throw new Error("could not find BAREFOOT_CALENDAR in api/availability.js");
  const file = path.join(dir, `availability-${++caseNo}.mjs`);
  fs.writeFileSync(file, swapped);
  return (await import(pathToFileURL(file).href)).default;
}

async function call(handler, url = "/api/availability", method = "GET") {
  const res = { headers: {}, setHeader(k, v) { this.headers[k.toLowerCase()] = v; }, status(c) { this.code = c; return this; }, json(j) { this.body = j; return this; } };
  await handler({ method, url, headers: { host: "test.invalid" } }, res);
  return res;
}

async function calendarReader() {
  console.log("Calendar reader (api/availability.js)");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "barefoot-dates-"));
  fs.mkdirSync(path.join(dir, "assets"));
  fs.writeFileSync(path.join(dir, "assets", "availability.json"), JSON.stringify(SAVED));
  const home = process.cwd();
  process.chdir(dir); // the function reads the saved copy from the folder it runs in
  const realFetch = globalThis.fetch;
  const realError = console.error;
  console.error = () => {};
  let ics = calendar(ENTRIES);
  let status = 200;
  let asked = 0;
  globalThis.fetch = async (url) => {
    asked++;
    if (String(url) !== GOOD_ADDRESS) throw new Error("unexpected fetch");
    return { ok: status === 200, status, text: async () => ics };
  };
  try {
    process.env.BAREFOOT_CAL_ICS = GOOD_ADDRESS;
    let h = await freshFunction(dir);
    let r = await call(h);
    ok(r.code === 200 && r.headers["x-dates-from"] === "calendar", "reads the calendar");
    ok(same(r.body.windows, WANT), "every entry maps to the right dates, status and trip");
    if (!same(r.body.windows, WANT)) console.log("       got  " + JSON.stringify(r.body.windows) + "\n       want " + JSON.stringify(WANT));
    ok(same(Object.keys(r.body), Object.keys(SAVED)) && same(r.body.trips, SAVED.trips) && r.body.year === Y,
      "the answer has exactly the shape of assets/availability.json");
    ok(r.body.windows.every((w) => same(Object.keys(w), ["trip", "start", "end", "status"])), "each date carries trip, start, end, status and nothing else");
    const out = JSON.stringify(r.body) + JSON.stringify((await call(h, "/api/availability?check=1")).body);
    ok(PRIVATE_WORDS.every((w) => !out.includes(w)), "no name, email, phone or note text comes out");
    ok(/s-maxage=600/.test(r.headers["cache-control"]), "a good answer is kept for 10 minutes");
    const before = asked;
    await call(h);
    ok(asked === before, "a second request inside 10 minutes does not go back to Google");
    r = await call(h, "/api/availability?check=1");
    ok(r.body.from === "calendar" && r.body.windows === WANT.length && r.body.held === 2 && r.body.open === 3 && r.body.booked === 8,
      "?check=1 says the dates are from the calendar, with counts only");

    // The calendar goes away after a good reading: the last good reading is used.
    status = 500;
    r = await call(h, "/api/availability?check=1");
    ok(r.body.from === "last-good-reading" && r.body.problem === "calendar-answered-500", "calendar down: last good reading is used");
    status = 200;

    const bad = async (label, setup, want, from = "saved-copy") => {
      h = await freshFunction(dir);
      setup();
      const c = (await call(h, "/api/availability?check=1")).body;
      const full = await call(h);
      ok(c.from === from && c.problem === want && same(full.body, SAVED) && /s-maxage=60\b/.test(full.headers["cache-control"]),
        `${label}: saved copy shown (${want})`);
      if (c.problem !== want) console.log("       got " + c.from + " / " + c.problem);
      process.env.BAREFOOT_CAL_ICS = GOOD_ADDRESS; ics = calendar(ENTRIES); status = 200;
    };
    await bad("no address set", () => { delete process.env.BAREFOOT_CAL_ICS; }, "no-calendar-address");
    await bad("address for a different calendar", () => { process.env.BAREFOOT_CAL_ICS = GOOD_ADDRESS.replace("c_test0000", "c_other111"); }, "address-is-for-another-calendar");
    await bad("the public address, not the secret one", () => { process.env.BAREFOOT_CAL_ICS = GOOD_ADDRESS.replace(/private-[^/]+/, "public"); }, "address-not-the-secret-one");
    await bad("an address that is not Google Calendar", () => { process.env.BAREFOOT_CAL_ICS = "https://example.com/calendar/ical/x/private-1/basic.ics"; }, "address-not-ical");
    await bad("Google refuses the address", () => { status = 404; }, "calendar-address-refused");
    await bad("a web page comes back instead of a calendar", () => { ics = "<!doctype html><title>Sign in</title>"; }, "not-a-calendar");
    await bad("a calendar with no trips in it", () => { ics = calendar([entry("Full Moon", d("03-22"), d("03-23"))]); }, "no-dates-in-calendar");
    await bad("every booking gone at once", () => { ics = calendar(ENTRIES.filter((e) => /SUMMARY:AVAILABLE/.test(e))); }, "no-bookings-in-calendar");

    h = await freshFunction(dir);
    r = await call(h, "/api/availability", "POST");
    ok(r.code === 405, "only reads are answered");
  } finally {
    globalThis.fetch = realFetch;
    console.error = realError;
    process.chdir(home);
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

(async () => {
  pageScriptMatchesTheBuilder();
  await calendarReader();
  if (failures.length) {
    console.log(`\nFAIL — ${failures.length} of ${passed + failures.length} checks failed:\n` + failures.map((f) => " - " + f).join("\n"));
    process.exit(1);
  }
  console.log(`\nPASS — ${passed} checks`);
})().catch((e) => { console.log("TEST CRASHED: " + (e && e.stack || e)); process.exit(1); });
