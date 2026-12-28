// 2027 Bite-Time Calendar: checkout, downloads and the live phone calendar. Runs on Vercel.
//
// WHAT IT DOES
//   GET  /api/bite-time                    the price right now (launch price until calendar.launch_ends in
//                                          assets/bite-time.json, then the full price, by itself) and whether it is open.
//   POST /api/bite-time {pack, spot, src}  opens a Stripe checkout for the calendar, plus the Location Pack if ticked.
//                                          spot = the calendar they picked (spots in assets/bite-time.json; none = Darwin).
//                                          It goes on the order as metadata.spot, and the pack is then the other three.
//                                          Stripe order metadata: shop = bitetime, items = calendar:1[,pack:1], and where
//                                          the buyer came from (link tags, fbclid as Meta's fbc), same as the Walkabout.
//   GET  /api/bite-time?order=<stripe id>  for the thank-you page: checks with Stripe that it is paid, then gives the
//                                          value (for the Meta Purchase event) and the buyer's own download links.
//   POST /api/bite-time {find: email}      "Email me my link again": finds the paid Bite-Time orders for that email in
//                                          Stripe and sends each one's link to that same address (never shows it on
//                                          screen). Answers the same whether or not the email bought, so it can't be
//                                          used to check who bought. One resend per order per 10 minutes.
//   GET  /bite-time/<order>/<p>/<key>/<file>   (rewritten here in vercel.json) one download or the live phone
//                                          calendar. <p> is 1 if the Location Pack was bought (daly0, daly1 for a Daly buyer). <key> is a signature only
//                                          this server can make, so the links cannot be guessed or edited.
//
// THE FILES are in private/bite-time/, locked (AES-256-GCM). They sit in the public repo, but without the secret
// they are noise. Make or update them with pipeline/tools/bite_time_files.js. Because the phone calendar is served
// from here, a corrected .ics reaches every phone that subscribed, by itself, within a day.
//
// SETUP (Vercel settings, never in this repo):
//   BITETIME_SECRET    a long random string. Signs the links and unlocks the files. Changing it breaks every link
//                      already sent and needs the files locked again with the new one.
//   STRIPE_SECRET_KEY  (shared with the Walkabout shop) test key on Preview, live key on Production.
//   RESEND_API_KEY     (shared with the enquiry form) sends the link email. Without it no link email goes; the
//                      thank-you page and Kit still work.
//
// THE LINK EMAIL (Dec 2026): about half the buyers never opened Kit's delivery email (Kit stats, 18 Dec), most pay
// inside Facebook's own browser and lose the thank-you page, and the one email everyone reads is Stripe's receipt,
// which has no link. So the Stripe webhook now sends a short plain email with the buyer's own link the moment they
// pay, from Watty's address, through Resend (plain one-to-one mail lands in the main inbox more often than a
// newsletter-style one), and the thank-you page has an "Email me my link" box for anyone who lost it.
// GET /api/bite-time?check=1 shows which are set (never their values) and whether the files open.
//
// SINCE 19 DEC 2026 the calendar runs on the shared digital shop (api/_digital.js), as its first product: this file
// only turns the calendar's settings into a product (api/_products.js, calendarProduct) and keeps the calendar's
// own answers and names, so every link already sent, the pages and the tests stay exactly as they were.

import * as D from "./_digital.js";
import { calendarProduct, loadCalendar, resolve, CALENDAR_FILES } from "./_products.js";

export const FILES = CALENDAR_FILES;
const CAL = { id: "bite-time", sign_as: "bite-time", files_path: "/bite-time", pages: { thanks: "/bite-time-thanks" }, files: CALENDAR_FILES, email: undefined };

// ---------- prices ----------
export function priceNow(cfg, now = Date.now()) {
  const p = D.priceNow(calendarProduct(cfg), now);
  return { calendar: p.main, full: p.full, launch: p.launch, launch_ends: p.launch_ends, pack: p.addon };
}

// ---------- signed links ----------
export const sign = (secret, order, pack) => D.sign(secret, CAL, order, pack);
export const checkSig = (secret, order, pack, key) => D.checkSig(secret, CAL, order, pack, key);
// The calendar's thank-you page reads its links in this shape.
export function shapeLinks(L, P) {
  const url = (n) => (L.files.find((f) => f.name === n) || {}).url;
  const out = { page: L.page, calendar: url("calendar.pdf"), feeds: { darwin: url("darwin.ics") }, pack: [] };
  const pack = (P.cfg && P.cfg.pack) || { places: [], place_names: {} };
  // A buyer who picked another spot: that calendar is "main", and the pack is the other three, Darwin first.
  if (P.variant) {
    const others = L.files.some((f) => f.addon) ? ["darwin", ...pack.places.filter((p) => p !== P.variant)] : [];
    return { page: L.page, main: { place: P.variant, name: pack.place_names[P.variant], pdf: url(`${P.variant}.pdf`), feed: url(`${P.variant}.ics`) },
      pack: others.map((p) => ({ place: p, name: p === "darwin" ? "Darwin" : pack.place_names[p], pdf: url(p === "darwin" ? "calendar.pdf" : `${p}.pdf`), feed: url(`${p}.ics`) })) };
  }
  if (L.files.some((f) => f.addon)) for (const place of pack.places) {
    out.pack.push({ place, name: pack.place_names[place] || place, pdf: url(`${place}.pdf`), feed: url(`${place}.ics`) });
  }
  return out;
}
export function links(secret, order, pack, cfg, host = D.SITE, spot) {
  const P = calendarProduct(cfg, spot);
  return shapeLinks(D.links(secret, P, order, pack, host), P);
}

// ---------- the link email ----------
export const FROM = D.FROM;
export const REPLY_TO = D.REPLY_TO;
export const emailOk = D.emailOk;
export const RESEND_GAP_S = D.RESEND_GAP_S;
const MAILP = calendarProduct({ calendar: {}, pack: {} });
export const linkEmail = (name, page) => D.linkEmail(MAILP, name, page);
export const sendLinkEmail = (to, name, page) => D.sendLinkEmail(MAILP, to, name, page);

// ---------- locked files ----------
export const fileKey = (secret) => D.fileKey(secret, CAL);
export const unlock = (buf, secret) => D.unlock(buf, secret, CAL);
export const lock = (buf, secret) => D.lock(buf, secret, CAL);

// ---------- the checkout ----------
export const checkoutParams = (cfg, body, source, origin, now = Date.now()) => D.checkoutParams(calendarProduct(cfg, body && body.spot), body, source, origin, now);

export default D.makeHandler({
  load: (host, cookie) => loadCalendar(host, cookie),
  pick: (P, spot) => calendarProduct(P.cfg, spot),
  resolve,
  shape: shapeLinks,
  price: (P) => priceNow(P.cfg),
  foundMessage: `If that email bought a calendar, the link is on its way to it now. Check your junk folder too, or email ${D.HELP}.`,
});
