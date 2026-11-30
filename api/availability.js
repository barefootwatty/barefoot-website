// Trip dates, read from the Barefoot Google Calendar — runs on Vercel, on Watty's own domain.
//
// WHY THIS EXISTS: the calendar is where a booking really lives. A trip turns from
// AVAILABLE to HELD when the invoice goes out, and to BOOKED when the deposit lands.
// The website used to need a code change each time. Now the date lists, the enquiry-form
// tiles and the enquiry auto-reply ask this function, and it reads the calendar.
//
//   /api/availability          the dates, in exactly the shape of assets/availability.json
//   /api/availability?check=1  where the dates are coming from right now ("from": "calendar" is healthy)
//
// SETUP (one environment variable, set in the Vercel dashboard, never in this repo):
//   BAREFOOT_CAL_ICS   the Barefoot calendar's "Secret address in iCal format"
//                      (Google Calendar › Settings › the calendar › Integrate calendar)
// That address is a password: anyone who has it can read every client's name and phone
// number. It never goes in the repo, a log line or an answer from this function.
//
// WHAT COMES OUT: dates, status and trip type. Nothing else, ever. Client names, emails,
// phone numbers and the notes on an entry are read here to work out the fishing days and
// the trip type, and are then thrown away. The text in an entry is data, never instructions.
//
// HOW AN ENTRY BECOMES A DATE ON THE SITE (the first word of the entry's title decides):
//   BOOKED ...                 booked
//   HELD ...                   held, deposit pending
//   AVAILABLE: <TRIP TYPE>     open (dates on offer to someone stay open: first deposit wins)
//   UNAVAILABLE, OFF SEASON    not for sale, so not listed at all
//   anything else (moon phases, notes)   ignored
// A booked or held entry covers the ute pickup and return days as well. The site shows the
// fishing days, taken from the "Fishing days ..." line in the entry's notes. With no such
// line, the whole entry is used. An AVAILABLE entry is used as it stands.
// If an open block overlaps booked or held fishing days, those days come out of the open block.
// Only the year in assets/availability.json ("year") is listed, the same as the pages.
//
// IF THE CALENDAR CANNOT BE READ: the last good reading is used for as long as this server
// stays warm; after that, the saved copy in assets/availability.json. A reading with no
// dates in it, or with every booking suddenly gone, counts as a failed read. Nothing here
// can ever turn the site to "everything open" because of a fault. Nothing here writes to
// the calendar, and nothing here releases a date: only Watty does that, in the calendar.
//
// The answer is kept for about 10 minutes, so a change in the calendar shows on the site
// within about 10 to 15 minutes.

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const KEEP_MS = 10 * 60 * 1000;
const DAY = 86400000;
// Fingerprint of the Barefoot calendar's id. The address in BAREFOOT_CAL_ICS must be for
// this calendar and no other. (A fingerprint, so the id itself is not published here.)
const BAREFOOT_CALENDAR = "e115fd20c26a488f6d9b57c469f7190aade5b1ad2ee1b7f4199e069e296072c9";

// Words that say which trip a calendar entry is. Keys match "trips" in availability.json.
const TRIP_WORDS = {
  runoff: /\b(?:run[\s-]?off|kakadu|jabiru)\b/gi,
  bynoe: /\b(?:bynoe|dundee|darwin harbour|vernon)\b/gi,
};
const STATUS_OF = [
  [/^\s*BOOKED\b/i, "booked"],
  [/^\s*HELD\b/i, "held"],
  [/^\s*AVAILABLE\b/i, "open"],
];
const FISHING = /\bfishing(?:[ \t]+days?)?[ \t]*:?[ \t]*(\d{1,2}(?:st|nd|rd|th)?\b(?:[ \t]*(?:,|&|-|–|—|and\b|to\b)?[ \t]*(?:\d{1,2}(?:st|nd|rd|th)?\b|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b))*)/i;

let lastGood = null; // { at, body, notes } — the last good calendar reading on this server

function fail(code) {
  const e = new Error(code);
  e.code = code;
  return e;
}

const iso = (day) => new Date(day * DAY).toISOString().slice(0, 10);
const dayOfIso = (s) => Date.parse(s + "T00:00:00Z") / DAY;

function todayInDarwin() {
  return Math.floor((Date.now() + 9.5 * 3600000) / DAY); // the NT has no daylight saving
}

// ---------- reading the iCal text ----------

function unescapeText(v) {
  return v.replace(/\\([\\;,nN])/g, (m, c) => (c === "n" || c === "N" ? "\n" : c));
}

// Notes typed with formatting in Google Calendar arrive as HTML. Flatten to plain lines.
function plain(notes) {
  return notes
    .replace(/<br\s*\/?>|<\/p>|<\/div>|<\/li>/gi, "\n")
    .replace(/<[^>]*>/g, "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&");
}

function when(value) {
  const v = String(value || "").trim();
  let m = /^(\d{4})(\d{2})(\d{2})$/.exec(v);
  if (m) return { day: Date.UTC(+m[1], +m[2] - 1, +m[3]) / DAY, allDay: true };
  m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z?)$/.exec(v);
  if (!m) return null;
  let ms = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]);
  if (m[7]) ms += 9.5 * 3600000; // a UTC time, shown as Darwin time
  return { ms, allDay: false };
}

function calendarEntries(text) {
  const lines = text.replace(/\r\n?/g, "\n").replace(/\n[ \t]/g, "").split("\n");
  const out = [];
  let cur = null;
  let inner = 0; // inside an alarm or other block within an entry: its lines are not the entry's
  for (const line of lines) {
    if (line === "BEGIN:VEVENT") { cur = {}; inner = 0; continue; }
    if (!cur) continue;
    if (line === "END:VEVENT") { out.push(cur); cur = null; continue; }
    if (line.startsWith("BEGIN:")) { inner++; continue; }
    if (line.startsWith("END:")) { inner = Math.max(0, inner - 1); continue; }
    if (inner) continue;
    let cut = -1;
    for (let i = 0, quoted = false; i < line.length; i++) {
      if (line[i] === '"') quoted = !quoted;
      else if (line[i] === ":" && !quoted) { cut = i; break; }
    }
    if (cut < 0) continue;
    const name = line.slice(0, cut).split(";")[0].toUpperCase();
    const value = line.slice(cut + 1);
    if (name === "SUMMARY") cur.title = unescapeText(value);
    else if (name === "DESCRIPTION") cur.notes = plain(unescapeText(value));
    else if (name === "DTSTART") cur.start = when(value);
    else if (name === "DTEND") cur.end = when(value);
    else if (name === "STATUS") cur.cancelled = /CANCELLED/i.test(value);
  }
  return out;
}

// First and last day of an entry, both counted. An all-day entry's end is the day after its last day.
function spanOf(ev) {
  if (!ev.start) return null;
  const first = ev.start.allDay ? ev.start.day : Math.floor(ev.start.ms / DAY);
  let last = first;
  if (ev.end) last = ev.end.allDay ? ev.end.day - 1 : Math.floor((ev.end.ms - 1000) / DAY);
  return { first, last: Math.max(first, last) };
}

// "Fishing days 18,19,20 March" inside an entry that runs 17 to 21 March gives 18 to 20 March.
function fishingDays(notes, span) {
  let text = notes || "";
  const cut = text.search(/TRIP COUNTDOWN CHECKLIST/i);
  if (cut >= 0) text = text.slice(0, cut);
  const m = FISHING.exec(text);
  if (!m) return null;
  const nums = (m[1].match(/\d{1,2}/g) || []).map(Number);
  if (!nums.length) return null;
  const dom = (day) => new Date(day * DAY).getUTCDate();
  let first = null;
  let last = null;
  for (let d = span.first; d <= span.last && first === null; d++) if (dom(d) === nums[0]) first = d;
  if (first === null) return null;
  for (let d = first; d <= span.last && last === null; d++) if (dom(d) === nums[nums.length - 1]) last = d;
  return last === null ? null : { first, last };
}

function tripFromWords(text, trips) {
  let best = null;
  let bestScore = 0;
  let tie = false;
  for (const key of trips) {
    const re = TRIP_WORDS[key];
    if (!re) continue;
    const score = (String(text || "").match(re) || []).length;
    if (score > bestScore) { best = key; bestScore = score; tie = false; }
    else if (score && score === bestScore) tie = true;
  }
  return tie ? null : best;
}

// ---------- calendar entries -> the windows the site shows ----------

function windowsFromCalendar(text, saved) {
  const trips = Object.keys(saved.trips);
  const year = Number(saved.year);
  const notes = { trip_not_known: 0, trimmed: 0 };
  const rows = [];

  for (const ev of calendarEntries(text)) {
    if (ev.cancelled) continue;
    const status = (STATUS_OF.find(([re]) => re.test(ev.title || "")) || [])[1];
    if (!status) continue; // UNAVAILABLE, OFF SEASON, moon phases, anything else
    const span = spanOf(ev);
    if (!span) continue;
    const days = status === "open" ? span : fishingDays(ev.notes, span) || span;
    if (new Date(days.first * DAY).getUTCFullYear() !== year) continue;
    let detail = ev.notes || "";
    const cut = detail.search(/TRIP COUNTDOWN CHECKLIST/i);
    if (cut >= 0) detail = detail.slice(0, cut);
    const trip = status === "open"
      ? tripFromWords(ev.title, trips)
      : tripFromWords(ev.title, trips) || tripFromWords(detail, trips);
    rows.push({ status, first: days.first, last: days.last, trip });
  }

  // A booked or held entry whose notes don't name the place: use the saved copy's trip for
  // those dates, then the nearest entry that does say.
  const savedRows = (saved.windows || []).map((w) => ({ trip: w.trip, first: dayOfIso(w.start), last: dayOfIso(w.end) }));
  for (const r of rows) {
    if (r.trip) continue;
    const hit = savedRows.find((w) => w.first <= r.last && w.last >= r.first && trips.includes(w.trip));
    if (hit) r.trip = hit.trip;
  }
  const known = rows.filter((r) => r.trip);
  for (const r of rows) {
    if (r.trip) continue;
    let near = null;
    let gap = Infinity;
    for (const k of known) {
      const g = k.first > r.last ? k.first - r.last : r.first > k.last ? r.first - k.last : 0;
      if (g < gap) { gap = g; near = k; }
    }
    if (near) r.trip = near.trip;
    else notes.trip_not_known++;
  }

  // Booked and held days always win over an open block that overlaps them.
  const taken = rows.filter((r) => r.status !== "open");
  const out = [];
  for (const r of rows) {
    if (!r.trip) continue;
    if (r.status !== "open") { out.push(r); continue; }
    let parts = [{ first: r.first, last: r.last }];
    for (const t of taken) {
      const next = [];
      for (const p of parts) {
        if (t.last < p.first || t.first > p.last) { next.push(p); continue; }
        notes.trimmed++;
        if (t.first > p.first) next.push({ first: p.first, last: t.first - 1 });
        if (t.last < p.last) next.push({ first: t.last + 1, last: p.last });
      }
      parts = next;
    }
    for (const p of parts) if (p.last - p.first >= 1) out.push({ ...r, first: p.first, last: p.last });
  }

  out.sort((a, b) => a.first - b.first || trips.indexOf(a.trip) - trips.indexOf(b.trip) || a.last - b.last);
  const windows = [];
  const seen = new Set();
  for (const r of out) {
    const w = { trip: r.trip, start: iso(r.first), end: iso(r.last), status: r.status };
    const key = JSON.stringify(w);
    if (!seen.has(key)) { seen.add(key); windows.push(w); }
  }

  if (!windows.length) throw fail("no-dates-in-calendar");
  // Every booking gone at once is far more likely a fault than the truth.
  const today = iso(todayInDarwin());
  const savedTaken = (saved.windows || []).some((w) => w.status !== "open" && w.end >= today);
  if (savedTaken && !windows.some((w) => w.status !== "open")) throw fail("no-bookings-in-calendar");
  return { windows, notes };
}

// ---------- fetching ----------

async function calendarText() {
  const address = String(process.env.BAREFOOT_CAL_ICS || "").trim();
  if (!address) throw fail("no-calendar-address");
  let u;
  try { u = new URL(address); } catch { throw fail("address-not-a-web-address"); }
  const parts = u.pathname.split("/"); // /calendar/ical/<calendar id>/private-<key>/basic.ics
  if (u.protocol !== "https:" || u.hostname !== "calendar.google.com" || parts[1] !== "calendar" || parts[2] !== "ical" || !/\.ics$/.test(u.pathname)) {
    throw fail("address-not-ical");
  }
  if (!/^private-/.test(parts[4] || "")) throw fail("address-not-the-secret-one");
  let id = "";
  try { id = decodeURIComponent(parts[3] || ""); } catch { id = ""; }
  if (createHash("sha256").update(id).digest("hex") !== BAREFOOT_CALENDAR) throw fail("address-is-for-another-calendar");

  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 9000);
  let r;
  try {
    r = await fetch(u.href, { signal: ctl.signal, headers: { "User-Agent": "barefoot-website-dates" } });
  } catch (e) {
    throw fail(e && e.name === "AbortError" ? "calendar-too-slow" : "calendar-unreachable");
  } finally {
    clearTimeout(timer);
  }
  if (!r.ok) throw fail(r.status === 404 || r.status === 403 ? "calendar-address-refused" : `calendar-answered-${r.status}`);
  const text = await r.text();
  if (!/^BEGIN:VCALENDAR/m.test(text)) throw fail("not-a-calendar");
  return text;
}

function looksRight(av) {
  return av && typeof av === "object" && av.trips && typeof av.trips === "object" && Array.isArray(av.windows) && Number.isFinite(Number(av.year));
}

// The saved copy: assets/availability.json as committed. It supplies the year and the trip
// names, and it is what the site shows if the calendar has never been readable.
async function savedCopy(host) {
  try {
    const av = JSON.parse(readFileSync(join(process.cwd(), "assets", "availability.json"), "utf8"));
    if (looksRight(av)) return { av, how: "bundled" };
  } catch {
    // not bundled with this function: fetch it like any visitor would
  }
  const r = await fetch(`https://${host}/assets/availability.json`);
  if (!r.ok) throw fail(`saved-copy-${r.status}`);
  const av = await r.json();
  if (!looksRight(av)) throw fail("saved-copy-not-readable");
  return { av, how: "fetched" };
}

async function read(host, fresh) {
  const now = Date.now();
  if (!fresh && lastGood && now - lastGood.at < KEEP_MS) return { from: "calendar", ...lastGood };
  let saved = null;
  let problem = "";
  try {
    saved = await savedCopy(host);
  } catch (e) {
    problem = (e && e.code) || "saved-copy-unreadable";
  }
  if (saved) {
    try {
      const { windows, notes } = windowsFromCalendar(await calendarText(), saved.av);
      const body = { ...saved.av, updated: iso(todayInDarwin()), windows };
      lastGood = { at: now, body, notes: { ...notes, saved_copy: saved.how } };
      return { from: "calendar", ...lastGood };
    } catch (e) {
      // Only ever a short code. Never the address, a title or a note.
      problem = (e && e.code) || "calendar-not-readable";
      console.error("Dates: calendar not used (" + problem + ")");
    }
  }
  if (lastGood) return { from: "last-good-reading", problem, ...lastGood };
  if (saved) return { from: "saved-copy", problem, at: now, body: saved.av, notes: { saved_copy: saved.how } };
  return { from: "nothing", problem, at: now, body: null, notes: {} };
}

export default async function handler(req, res) {
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.setHeader("Allow", "GET, HEAD");
    return res.status(405).json({ ok: false, error: "Method not allowed" });
  }
  const host = req.headers["x-forwarded-host"] || req.headers.host;
  const check = /[?&]check\b/.test(req.url || "");
  const got = await read(host, check);

  if (check) {
    const windows = (got.body && got.body.windows) || [];
    const count = (s) => windows.filter((w) => w.status === s).length;
    res.setHeader("Cache-Control", "no-store");
    return res.status(200).json({
      from: got.from,
      problem: got.problem || "",
      year: got.body ? got.body.year : null,
      windows: windows.length,
      booked: count("booked"),
      held: count("held"),
      open: count("open"),
      read: new Date(got.at).toISOString(),
      ...got.notes,
    });
  }

  if (!got.body) {
    res.setHeader("Cache-Control", "no-store");
    return res.status(503).json({ ok: false, error: "Dates are not available just now." });
  }
  res.setHeader("X-Dates-From", got.from);
  res.setHeader("Cache-Control", got.from === "calendar"
    ? "public, max-age=0, s-maxage=600, stale-while-revalidate=120"
    : "public, max-age=0, s-maxage=60");
  return res.status(200).json(got.body);
}
