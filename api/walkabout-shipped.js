// Walkabout "your rod's on its way" email: runs once a day on Vercel (see "crons" in vercel.json), so it
// works with GW's Mac asleep.
//
// What it does:
//   1. Reads the Orders tab of the private sales log Sheet (the same one the Stripe webhook writes to).
//   2. Finds every order that has a tracking number in column AC ("Tracking number") and nothing yet in
//      column AD ("Shipped email").
//   3. For each one, puts the tracking number on the buyer in Kit (custom field "Walkabout tracking").
//      A Kit automation watches that field: when it changes, Kit sends the shipped email. A tracking number
//      that is already on the buyer is no change, so Kit never sends the same parcel twice.
//   4. Writes "Sent <date>" in column AD, so the order is never picked up again.
// Tracking numbers go into column AC at the end of each posting run, from the Post Office receipt.
// An order that should never get the email (posted before this started, overseas, collected) gets a note in
// AD instead, and is skipped.
//
// Safety switch: nothing goes to Kit unless SHIPPED_EMAILS is "on" in Vercel. Off, it only counts what it
// would do. The daily run must carry Vercel's cron secret (CRON_SECRET), so nobody else can start it.
// GET /api/walkabout-shipped without the secret shows counts only: never names, emails or tracking numbers.
//
// SETUP (Vercel settings, never in this repo): KIT_API_KEY, SALES_LOG_SHEET_ID, GOOGLE_WORKLOAD_PROVIDER and
// GOOGLE_STOCK_READER (all already there for the Stripe webhook), CRON_SECRET, SHIPPED_EMAILS.
// Tests: node pipeline/tools/test_shipped.js .   (nothing leaves the computer)

import { googleWriter } from "./stripe-webhook.js";

const KIT = "https://api.kit.com/v4";
const FIELD = process.env.KIT_TRACKING_FIELD || "walkabout_tracking";
const COL_TRACK = 28; // AC, counted from 0
const COL_SENT = 29;  // AD
const TRACKING = /^[A-Z0-9]{10,40}$/;

const norm = (v) => String(v || "").trim();

// The orders still waiting for their shipped email, read from the Orders tab rows (row 1 is the header).
export function waiting(rows) {
  const out = [];
  (rows || []).forEach((r, i) => {
    if (i === 0) return;
    const track = norm(r[COL_TRACK]).replace(/\s+/g, "").toUpperCase();
    const sent = norm(r[COL_SENT]);
    const email = norm(r[4]).toLowerCase();
    if (!track || sent) return;
    out.push({ row: i + 1, track, email, ok: TRACKING.test(track) && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) });
  });
  return out;
}

async function kitSetTracking(email, track, key) {
  const kit = (method, path, body) => fetch(`${KIT}${path}`, {
    method, headers: { "X-Kit-Api-Key": key, "Content-Type": "application/json", Accept: "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  }).then(async (r) => ({ r, j: await r.json().catch(() => ({})) }));
  // The buyer is normally in Kit already (the Stripe webhook adds every buyer). Unsubscribed people stay so.
  let { r, j } = await kit("GET", `/subscribers?status=all&email_address=${encodeURIComponent(email)}`);
  if (!r.ok) throw new Error(`kit-find-${r.status}`);
  const found = (j.subscribers || [])[0];
  if (found) ({ r, j } = await kit("PUT", `/subscribers/${found.id}`, { fields: { [FIELD]: track } }));
  else ({ r, j } = await kit("POST", "/subscribers", { email_address: email, fields: { [FIELD]: track } }));
  if (!r.ok || !(j.subscriber && j.subscriber.id)) throw new Error(`kit-save-${r.status}`);
  const got = j.subscriber.fields && j.subscriber.fields[FIELD];
  if (norm(got) !== track) throw new Error("kit-field-not-set");
}

export async function run({ rows, live, kitKey, mark, setTracking = kitSetTracking }) {
  const list = waiting(rows);
  const result = { waiting: list.length, sent: 0, skipped: 0, failed: 0, live, skipped_rows: [] };
  for (const o of list) {
    if (!o.ok) { result.skipped++; result.skipped_rows.push(o.row); if (live) await mark(o.row, "Not sent: tracking number or email looks wrong"); continue; }
    if (!live) continue;
    try {
      await setTracking(o.email, o.track, kitKey);
      await mark(o.row, `Sent ${new Date(Date.now() + 9.5 * 3600 * 1000).toISOString().slice(0, 10)}`);
      result.sent++;
    } catch (e) {
      result.failed++;
      console.error("walkabout-shipped", `row ${o.row}`, e.message);
    }
  }
  return result;
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  const secret = process.env.CRON_SECRET;
  const authed = !!secret && req.headers.authorization === `Bearer ${secret}`;
  const live = authed && process.env.SHIPPED_EMAILS === "on";
  const sheetId = process.env.SALES_LOG_SHEET_ID;
  const kitKey = process.env.KIT_API_KEY;
  if (!sheetId || !kitKey) return res.status(200).json({ ok: false, error: "not set up" });
  try {
    const token = await googleWriter(req.headers["x-vercel-oidc-token"] || process.env.VERCEL_OIDC_TOKEN);
    const base = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(sheetId)}/values`;
    const auth = { Authorization: `Bearer ${token}` };
    const r = await fetch(`${base}/${encodeURIComponent("Orders!A:AD")}`, { headers: auth });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`sheet-read-${r.status}`);
    const mark = async (row, text) => {
      const w = await fetch(`${base}/${encodeURIComponent(`Orders!AD${row}`)}?valueInputOption=RAW`, {
        method: "PUT", headers: Object.assign({ "Content-Type": "application/json" }, auth),
        body: JSON.stringify({ values: [[text]] }),
      });
      if (!w.ok) throw new Error(`sheet-mark-${w.status}`);
    };
    const result = await run({ rows: j.values, live, kitKey, mark });
    if (result.failed) return res.status(500).json({ ok: false, ...result });
    return res.status(200).json({ ok: true, ...result });
  } catch (e) {
    console.error("walkabout-shipped", e.message);
    return res.status(500).json({ ok: false, error: e.message });
  }
}
