// Shared by api/walkabout-checkout.js and api/stripe-webhook.js. Files in api/ that start with "_" are
// not web addresses on Vercel: this is only a toolbox.
//
// WHERE A BUYER CAME FROM: assets/walkabout-source.js remembers, in the visitor's own browser, the first
// visit and the latest visit that came from somewhere (link tags, the site they came from, whether it was a
// Meta ad click). The order panel sends that with the order, and sourceMetadata() below turns it into a few
// short lines on the Stripe order. Nothing here is trusted: every value is cut short and stripped of odd
// characters before it goes near Stripe.
//
// THE PRODUCT IDS are the same ids the Meta shop feed uses (/api/meta-catalog): a rod option or the Kit is
// its own id (rod-spin, pair-spin, kit); a shirt or shorts size is the garment, a dash, and the size in lower
// case with no spaces (shirt-collared-l). The Kit in any sizes is "kit".

// "rod-spin:1,shirt-collared|L:2" -> { "rod-spin": 1, "shirt-collared|L": 2 }
export function parseItems(s) {
  const out = {};
  String(s || "").split(",").forEach((p) => {
    const i = p.lastIndexOf(":");
    if (i < 1) return;
    const n = parseInt(p.slice(i + 1), 10);
    if (n > 0) out[p.slice(0, i)] = (out[p.slice(0, i)] || 0) + n;
  });
  return out;
}

export function feedIdOf(key) {
  key = String(key || "");
  if (key.startsWith("kit|")) return "kit";
  const i = key.indexOf("|");
  if (i < 0) return key;
  return key.slice(0, i) + "-" + key.slice(i + 1).toLowerCase().replace(/\s+/g, "");
}

// What Meta is told about a paid order: value, products and how many. No name, email or address.
export function orderSummary(session) {
  const items = parseItems(session && session.metadata && session.metadata.items);
  const contents = [];
  for (const [key, qty] of Object.entries(items)) {
    const id = feedIdOf(key);
    const have = contents.find((c) => c.id === id);
    if (have) have.quantity += qty; else contents.push({ id, quantity: qty });
  }
  return {
    kind: session.metadata && session.metadata.shop === "walkabout-waitlist" ? "deposit" : "order",
    value: Math.round(session.amount_total || 0) / 100,
    currency: String(session.currency || "aud").toUpperCase(),
    content_ids: contents.map((c) => c.id),
    contents,
    content_type: "product",
    num_items: contents.reduce((n, c) => n + c.quantity, 0),
  };
}

// ---------- Source lines for the Stripe order ----------
const clip = (v, n) => String(v == null ? "" : v).replace(/[^\w .:/@+~-]/g, "").trim().slice(0, n);
const clipId = (v, n) => String(v == null ? "" : v).replace(/[^\w.-]/g, "").slice(0, n);

// One visit as one short line: s=instagram|m=organic|c=walkabout|t=reel-tips|r=l.instagram.com|p=/walkabout|d=2026-12-10|fb=1|g=0
function touchLine(t) {
  if (!t || typeof t !== "object") return "";
  const d = Number(t.d);
  const day = Number.isFinite(d) && d > 0 ? new Date(d).toISOString().slice(0, 10) : "";
  return [
    `s=${clip(t.s, 40)}`, `m=${clip(t.m, 40)}`, `c=${clip(t.c, 60)}`, `t=${clip(t.t, 60)}`,
    `r=${clip(t.r, 60)}`, `p=${clip(t.p, 40)}`, `d=${day}`, `fb=${t.fb ? 1 : 0}`, `g=${t.g ? 1 : 0}`,
  ].join("|").slice(0, 480);
}

// Back from the line to its parts (for the sales log).
export function readTouch(line) {
  const out = {};
  String(line || "").split("|").forEach((p) => { const i = p.indexOf("="); if (i > 0) out[p.slice(0, i)] = p.slice(i + 1); });
  return out;
}

// The few lines that go on the Stripe order, and a short label for Stripe's own "reference" box.
//   src_first / src_last  the first visit and the latest visit that came from somewhere
//   fbc / fbp             Meta's own click and browser ids, so a sale can be matched to the ad (sent to Meta only)
//   ip / ua               the buyer's internet address and browser, which Meta asks for with a sale sent from a server
//   meta                  "no" if the visitor said no to the Meta pixel on this site: then nothing is sent to Meta
export function sourceMetadata(body, req) {
  const src = body && typeof body.src === "object" && body.src ? body.src : {};
  const meta = {};
  const first = touchLine(src.first);
  const last = touchLine(src.last);
  if (first) meta.src_first = first;
  if (last) meta.src_last = last;
  if (src.fbc) meta.fbc = clipId(src.fbc, 250);
  if (src.fbp) meta.fbp = clipId(src.fbp, 120);
  const ip = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim();
  if (/^[0-9a-fA-F:.]{3,45}$/.test(ip)) meta.ip = ip;
  const ua = String(req.headers["user-agent"] || "").slice(0, 400);
  if (ua) meta.ua = ua;
  if (src.off === true) meta.meta = "no";
  const l = readTouch(last);
  const label = [l.s, l.m, l.c].filter(Boolean).join("/") || (l.r ? `ref/${l.r}` : "direct");
  return { metadata: meta, reference: label.replace(/[^\w./-]/g, "-").slice(0, 190) };
}
