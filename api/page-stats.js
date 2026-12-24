// How far people get on /bite-time-calendar, by Darwin day and ad tag, for GW's Bite-Time sales app.
// The page's own script (assets/page-stats.js) sends one short note per count; this adds them up on the
// "Bite-Time page" tab of the private sales log Sheet, one row per day + tag.
//
//   POST /api/page-stats {e, t}        from the page: e = visit, half, bottom or buy; t = the ad tag ("" if none)
//   GET  /api/page-stats?key=...       { ok, since, until, rows: [{ day, tag, visits, half, bottom, buy_taps }] }
//   GET  /api/page-stats?check=1       whether the Sheet tab can be read (no figures)
//
// NOTHING ABOUT PEOPLE: no internet address, browser or id is read, kept or logged here.
//
// HOW IT ADDS UP: notes that arrive together are held for a few seconds and written in one go, one write at a time.
// That keeps it well inside Google's limit, which the shop's stock check and the sales log share. The page never
// waits for any of this. If Vercel runs two copies at the same moment, one can miss the other's last few counts, so
// these are good counts, not an audit. Two rows for the same day + tag are added together in the answer.
//
// SETUP (Vercel settings, never in this repo): AD_SPEND_KEY (the same key as /api/ad-spend), SALES_LOG_SHEET_ID,
// GOOGLE_WORKLOAD_PROVIDER and GOOGLE_STOCK_READER, all already there. The tab must exist, with headers in row 1:
// Day, Ad tag, Visits, Scrolled past half, Reached the bottom, Buy taps.
// Tests: node pipeline/tools/test_pagestats.js .   (nothing leaves the computer)

import crypto from "node:crypto";
import { googleWriter } from "./stripe-webhook.js";

export const TAB = "Bite-Time page";
const SINCE = "2026-12-24";
const EVENTS = ["visit", "half", "bottom", "buy"]; // columns C to F
const HOSTS = ["barefootfishingsafaris.com.au", "www.barefootfishingsafaris.com.au"];
const HOLD_MS = 5000;
const MAX_TAGS = 60; // in a day; past that, made-up tags all count as "other"
const DAY = /^\d{4}-\d{2}-\d{2}$/;

const json = (res, code, obj) => { res.setHeader("Cache-Control", "no-store"); res.setHeader("X-Robots-Tag", "noindex"); return res.status(code).json(obj); };
const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };

function sameKey(given, want) {
  const a = Buffer.from(String(given || "")), b = Buffer.from(String(want || ""));
  return a.length > 0 && a.length === b.length && crypto.timingSafeEqual(a, b);
}

// Today in Darwin (no daylight saving), as YYYY-MM-DD.
export function darwinDay(now = Date.now()) { return new Date(now + 9.5 * 3600e3).toISOString().slice(0, 10); }

// The page's note -> { e, t }, or null if it isn't one. The tag is tidied as assets/walkabout-source.js does.
export function readNote(body) {
  try {
    const b = typeof body === "string" ? JSON.parse(body.slice(0, 500)) : Buffer.isBuffer(body) ? JSON.parse(body.toString("utf8", 0, 500)) : body;
    if (!b || !EVENTS.includes(b.e)) return null;
    return { e: b.e, t: String(b.t == null ? "" : b.t).replace(/[^\w .:\/@+~-]/g, "").trim().slice(0, 60) };
  } catch (e) { return null; }
}

// The tab's rows -> the answer's rows.
export function toRows(values) {
  const by = new Map();
  for (const r of values || []) {
    const day = String(r[0] || ""), tag = String(r[1] == null ? "" : r[1]);
    if (!DAY.test(day) || day < SINCE) continue;
    const k = day + "|" + tag;
    const row = by.get(k) || { day, tag, visits: 0, half: 0, bottom: 0, buy_taps: 0 };
    row.visits += num(r[2]); row.half += num(r[3]); row.bottom += num(r[4]); row.buy_taps += num(r[5]);
    by.set(k, row);
  }
  return [...by.values()].sort((a, b) => a.day.localeCompare(b.day) || a.tag.localeCompare(b.tag));
}

// Held counts + the tab as it is now -> which rows to change and which to add. counts: Map "day|tag" -> [4 numbers].
export function plan(values, counts) {
  const at = new Map(), tags = {};
  (values || []).forEach((r, i) => {
    const day = String(r[0] || ""), tag = String(r[1] == null ? "" : r[1]), k = day + "|" + tag;
    if (!DAY.test(day) || at.has(k)) return;
    at.set(k, { row: i + 1, n: [2, 3, 4, 5].map((c) => num(r[c])) });
    tags[day] = (tags[day] || 0) + 1;
  });
  const change = new Map(), add = new Map();
  for (const [key, n] of counts) {
    let k = key;
    const day = key.slice(0, 10);
    if (!at.has(k) && !add.has(k) && key.slice(11)) {
      if ((tags[day] || 0) >= MAX_TAGS) k = day + "|other";
      else tags[day] = (tags[day] || 0) + 1;
    }
    const into = at.has(k) ? change : add;
    const was = into.get(k) || (at.has(k) ? at.get(k).n : [0, 0, 0, 0]);
    into.set(k, was.map((v, i) => v + n[i]));
  }
  return {
    change: [...change].map(([k, n]) => ({ range: `${TAB}!C${at.get(k).row}:F${at.get(k).row}`, values: [n] })),
    add: [...add].map(([k, n]) => [k.slice(0, 10), k.slice(11), ...n]),
  };
}

// ---------- the Sheet ----------
async function sheet(env, note, path, body, fetchFn, writer) {
  const token = await writer(note);
  const r = await fetchFn(`https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(env.SALES_LOG_SHEET_ID)}/values${path}`, {
    method: body ? "POST" : "GET",
    headers: Object.assign({ Authorization: `Bearer ${token}` }, body ? { "Content-Type": "application/json" } : {}),
    body: body ? JSON.stringify(body) : undefined,
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`sheet-${body ? "write" : "read"}-${r.status}`);
  return j;
}
const readTab = async (ask) => (await ask(`/${encodeURIComponent(`${TAB}!A1:F`)}?valueRenderOption=UNFORMATTED_VALUE`)).values || [];

async function save(counts, ask) {
  // A read can safely be tried again; a write can't (it might have gone through), so it is tried once.
  const values = await readTab(ask).catch(() => new Promise((r) => setTimeout(r, 1500)).then(() => readTab(ask)));
  const p = plan(values, counts);
  // RAW: nothing sent in can become a formula.
  if (p.change.length) await ask(":batchUpdate", { valueInputOption: "RAW", data: p.change });
  if (p.add.length) await ask(`/${encodeURIComponent(`${TAB}!A1`)}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`, { values: p.add });
}

let held = new Map(), next = null, line = Promise.resolve();
// Adds one count. The answer settles once the batch it went out with is written.
export function add(day, note, ask, holdMs = HOLD_MS) {
  const k = day + "|" + note.t, n = held.get(k) || [0, 0, 0, 0];
  n[EVENTS.indexOf(note.e)]++;
  held.set(k, n);
  if (!next) next = new Promise((r) => setTimeout(r, holdMs)).then(() => {
    line = line.then(() => { const batch = held; held = new Map(); next = null; return batch.size ? save(batch, ask) : null; })
      .catch((e) => console.error("page-stats", e.message));
    return line;
  });
  return next;
}

export default async function handler(req, res, deps = {}) {
  const env = deps.env || process.env, fetchFn = deps.fetchFn || fetch, writer = deps.writer || googleWriter;
  const pass = (req.headers || {})["x-vercel-oidc-token"] || env.VERCEL_OIDC_TOKEN;
  const ask = (path, body) => sheet(env, pass, path, body, fetchFn, writer);

  if (req.method === "POST") {
    // Only the live site's own pages count (not previews, not other sites).
    let host = ""; try { host = new URL((req.headers || {}).origin).hostname; } catch (e) {}
    let note = null; try { note = readNote(req.body); } catch (e) {}
    if (!HOSTS.includes(host) || !note) return json(res, 400, { ok: false });
    if (env.SALES_LOG_SHEET_ID) await add(darwinDay(deps.now), note, ask, deps.holdMs);
    res.setHeader("Cache-Control", "no-store");
    return res.status(204).end();
  }
  if (req.method !== "GET") { res.setHeader("Allow", "GET, POST"); return json(res, 405, { ok: false, error: "Method not allowed" }); }

  const q = req.query || {};
  const settings = { key: !!env.AD_SPEND_KEY, sheet: !!env.SALES_LOG_SHEET_ID };
  if (q.check) {
    if (!settings.sheet) return json(res, 200, { ok: false, settings, sheet: "not tried" });
    try { await readTab(ask); return json(res, 200, { ok: settings.key, settings, sheet: "answers" }); }
    catch (e) { return json(res, 200, { ok: false, settings, sheet: "refused", why: e.message }); }
  }
  if (!env.AD_SPEND_KEY || !sameKey(q.key, env.AD_SPEND_KEY)) return json(res, 403, { ok: false, error: "Wrong or missing key" });
  if (!settings.sheet) return json(res, 503, { ok: false, error: "Sales log Sheet not set in Vercel", settings });
  try { return json(res, 200, { ok: true, since: SINCE, until: darwinDay(deps.now), rows: toRows(await readTab(ask)) }); }
  catch (e) { return json(res, 502, { ok: false, error: e.message }); }
}
