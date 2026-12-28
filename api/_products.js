// Which digital product is which (see api/_digital.js for what a product is).
//   calendarProduct(cfg)   the 2027 Bite-Time Calendar, from its own settings file assets/bite-time.json. It came
//                          first, so its links, files and Stripe orders keep the names they were sold with
//                          (shop "bitetime", /bite-time/... downloads, BITETIME_SECRET). Never rename them: every
//                          link already emailed to a buyer depends on them.
//   loadProduct(id, host)  any later product, from assets/products/<id>.json.
//   resolve(metadata, host) the product a Stripe order belongs to, or null if it isn't a digital product.

import { idOk, SITE } from "./_digital.js";

export const CALENDAR_SHOP = "bitetime";
export const CALENDAR_KIT = { tags: ["27380893"], addon_tags: ["27380894"], link_field: "bite-time_link" }; // "Bite-Time Calendar buyer", "... Location Pack buyer"

const T = "text/calendar; charset=utf-8";
const CAL_FILES = {
  "calendar.pdf": { file: "calendar.pdf.enc", type: "application/pdf", name: "2027_Darwin_Barra_Bite-Time_Calendar.pdf" },
  "darwin.ics":   { file: "darwin.ics.enc", type: T, name: "Darwin_Barra_Bite_Times_2027.ics" },
  "shady.pdf":    { file: "shady.pdf.enc", type: "application/pdf", name: "2027_Shady_Camp_Barra_Bite-Time_Calendar.pdf", pack: "shady" },
  "salligator.pdf": { file: "salligator.pdf.enc", type: "application/pdf", name: "2027_South_Alligator_Barra_Bite-Time_Calendar.pdf", pack: "salligator" },
  "daly.pdf":     { file: "daly.pdf.enc", type: "application/pdf", name: "2027_Daly_River_Barra_Bite-Time_Calendar.pdf", pack: "daly" },
  "shady.ics":    { file: "shady.ics.enc", type: T, name: "Shady_Camp_Barra_Bite_Times_2027.ics", pack: "shady" },
  "salligator.ics": { file: "salligator.ics.enc", type: T, name: "South_Alligator_Barra_Bite_Times_2027.ics", pack: "salligator" },
  "daly.ics":     { file: "daly.ics.enc", type: T, name: "Daly_River_Barra_Bite_Times_2027.ics", pack: "daly" },
};
export const CALENDAR_FILES = Object.fromEntries(Object.entries(CAL_FILES).map(([k, f]) => [k, { ...f, addon: !!f.pack }]));

export const CALENDAR_EMAIL = {
  subject: "Your 2027 Bite-Time Calendar",
  text: `G'day{first},

Thanks for grabbing the 2027 Darwin Barra Bite-Time Calendar. Here's your own link. It has the PDF to print and the live link for your phone's calendar:

{link}

If it opens inside Facebook, tap the three dots at the top and choose Open in browser, then use the buttons.

Keep this email: the link works any time, on any device. Any trouble, just hit reply.

Cheers,
Watty
Barefoot Fishing Safaris
`,
};
export const CALENDAR_SHEET = { tab: "Bite-Time", what_main: "Calendar", what_both: "Calendar + Location Pack" };

// spot: which calendar the buyer picked (Stripe metadata.spot; cfg.spots). None, or one that isn't listed, is Darwin, the
// ordinary order. With a spot, that spot's files are the main ones and Darwin's join the add-on ("the other three").
export function calendarProduct(cfg, spot) {
  const S = cfg.spots && typeof spot === "string" && Object.hasOwn(cfg.spots, spot) ? cfg.spots[spot] : null;
  const pack = cfg.pack || { places: [], place_names: {} };
  const names = (pack.places || []).map((p) => (pack.place_names || {})[p] || p);
  const list = names.length > 1 ? names.slice(0, -1).join(", ") + " and " + names[names.length - 1] : names[0];
  return {
    id: "bite-time", legacy: true, sign_as: "bite-time", secret_env: "BITETIME_SECRET",
    files_dir: "private/bite-time", files_path: "/bite-time",
    shop: CALENDAR_SHOP, name: S ? S.name : cfg.calendar.name, meta_name: "Bite-Time Calendar",
    open: cfg.open, closed_message: cfg.closed_message,
    main: { key: "calendar", content_id: "bite-time-calendar", name: S ? S.name : cfg.calendar.name,
      description: "Digital PDF and a live link for your phone calendar.",
      launch_price: cfg.calendar.launch_price, price: cfg.calendar.price, launch_ends: cfg.calendar.launch_ends },
    addon: { key: "pack", content_id: "bite-time-location-pack", name: pack.name, price: pack.price,
      line_name: S ? `The other three calendars: ${S.others}` : `${pack.name}: the calendar for ${list}`,
      description: S ? "Digital PDFs and phone calendars." : "Times moved from Darwin to each spot. Digital PDFs and phone calendars." },
    files: S ? Object.fromEntries(Object.entries(CALENDAR_FILES).map(([k, f]) => [k, { ...f, addon: f.pack !== spot }])) : CALENDAR_FILES,
    ...(S ? { variant: spot } : {}),
    pages: { sales: S ? S.sales : "/bite-time-calendar", thanks: "/bite-time-thanks" },
    checkout_note: cfg.checkout_note,
    payment_description: { main: "Bite-Time Calendar", both: "Bite-Time Calendar + Location Pack" },
    email: S ? { ...CALENDAR_EMAIL, text: CALENDAR_EMAIL.text.replace("the 2027 Darwin Barra Bite-Time Calendar", "the {name}") } : CALENDAR_EMAIL,
    kit: CALENDAR_KIT, sheet: S ? { ...CALENDAR_SHEET, what_main: `Calendar (${pack.place_names[spot]})`, what_both: `Calendar (${pack.place_names[spot]}) + the other three` } : CALENDAR_SHEET,
    cfg,
  };
}

async function getJson(url, cookie) {
  const r = await fetch(url, { cache: "no-store", headers: cookie ? { cookie } : {} }).catch(() => null);
  if (!r) throw new Error("settings-unreachable");
  if (r.status === 404) { const e = new Error("no-such-product"); e.code = 404; throw e; }
  if (!r.ok) throw new Error(`settings-${r.status}`);
  return r.json();
}
// The settings come from the site that took the order (a preview reads the preview's copy), then the live site.
async function fromSite(file, host, cookie) {
  let last;
  for (const h of [host && `https://${host}`, SITE].filter((v, i, a) => v && a.indexOf(v) === i)) {
    try { return await getJson(`${h}${file}`, cookie); } catch (e) { last = e; if (e.code === 404) throw e; }
  }
  throw last || new Error("settings");
}
export async function loadCalendar(host, cookie, spot) { return calendarProduct(await fromSite("/assets/bite-time.json", host, cookie), spot); }
export async function loadProduct(id, host, cookie) {
  if (!idOk(id)) { const e = new Error("bad-product"); e.code = 404; throw e; }
  const P = await fromSite(`/assets/products/${id}.json`, host, cookie);
  if (P.id !== id) throw new Error("product-id-mismatch");
  return P;
}
export async function resolve(m, host) {
  m = m || {};
  if (m.shop === CALENDAR_SHOP) return loadCalendar(host, undefined, m.spot);
  if (idOk(m.product)) return loadProduct(m.product, host);
  return null;
}
