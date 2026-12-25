// Meta catalogue feed for the Walkabout — runs on Vercel, on Watty's own domain.
//
// WHAT IT DOES: Meta (Facebook and Instagram shop, product tags) reads this address on a timer and gets
// one CSV row each for rod-spin, rod-baitcast, pair, pair-spin (2 Spins), pair-baitcast (2 Baitcasts) and kit,
// and one row per size of each shirt and the shorts (shirt-collared-l, shorts-kids10: grouped by garment with
// item_group_id, with size, age_group and gender). Every row links to /walkabout?buy=<id> (clothing adds &size=),
// which opens the Walkabout page with it in the order box, so the checkout stays on our own website.
//
// WHERE THE NUMBERS COME FROM: nowhere new. This asks the Walkabout checkout (/api/walkabout-checkout)
// the same question the Walkabout page asks it, so price and stock follow exactly the same rules the
// checkout uses to take money: rods sold from Stripe, the Expedition Kit limit, shirt and shorts stock
// from the Barefoot Merch Manifest Sheet. Titles come from the rods and kit in assets/walkabout-shop.json,
// and the descriptions, photos, brand and category from its "catalog" block. Nothing here is typed by hand.
//
//   price         what the checkout would charge right now (Founding price only while the checkout says so)
//   availability  "in stock" only when the checkout could sell one right now:
//                   rod-spin / rod-baitcast  at least 1 of that rod left
//                   pair                     at least 1 spin and 1 baitcast left
//                   pair-spin / pair-baitcast at least 2 of that rod left
//                   a shirt or shorts size   the checkout can sell at least 1 of it (never while it is "checking")
//                   kit                      a kit left under the limit, 1 of each rod, and at least one shirt
//                                            size and one shorts size the checkout can sell. While the checkout
//                                            is "checking" shirt and shorts stock, kits are out of stock.
//
// IF THE CHECKOUT CANNOT BE ASKED: the last good answer is used for up to 30 minutes (the same window the
// checkout gives its own last Sheet reading). After that, or with no good answer at all, every row says
// "out of stock". Nothing is ever shown in stock that cannot be sold. If the shop is switched off
// ("open": false in walkabout-shop.json) every row is out of stock.
//
// Answers are kept for about 15 minutes (Vercel's cache), or 1 minute when the checkout could not be asked.
//
// HEALTH CHECK: /api/meta-catalog?check=1 shows where the answer came from ("from": "checkout" is healthy),
// where the checkout got its shirt and shorts stock ("stock": "sheet" is healthy), and the rows in plain JSON.

const SITE = "https://barefootfishingsafaris.com.au"; // the domain verified with Meta: every link and photo uses it
const ORDER = ["rod-spin", "rod-baitcast", "pair", "pair-spin", "pair-baitcast", "kit"];
const TRUST_MS = 30 * 60 * 1000;
const WAIT_MS = 30000; // the checkout's stock count takes about 10 seconds with a cold start, so 8 was too short
let lastGood = null; // { at, shop, live }: the last time the checkout answered properly

async function getJson(url, cookie) {
  const r = await fetch(url, { cache: "no-store", headers: cookie ? { cookie } : {}, signal: AbortSignal.timeout(WAIT_MS) });
  if (!r.ok) throw new Error(`${url.split("?")[0]} ${r.status}`);
  return r.json();
}

// What the checkout could sell right now, for each product. Same rules as leftOf() in assets/walkabout-shop.js.
function canSell(shop, live, id) {
  if (!live || live.open !== true) return false;
  const left = live.left || {};
  const rod = shop.rods[id];
  if (rod) return Object.entries(rod.rods).every(([kind, each]) => (left[kind] || 0) >= each);
  if (id.includes("|")) return live.clothing === "ok" && ((live.extras || {})[id] || 0) >= 1;
  if (id === "kit") {
    if (live.clothing !== "ok" || !(live.kitsLeft >= 1) || !(left.spin >= 1) || !(left.baitcast >= 1)) return false;
    const x = live.extras || {};
    const any = (sku) => Object.keys((shop.extras[sku] || {}).sizes || {}).some((size) => x[`${sku}|${size}`] >= 1);
    return shop.kit.shirts.some(any) && any(shop.kit.shorts);
  }
  return false;
}

// The price the checkout would charge right now, in cents.
function priceOf(shop, live, id) {
  const founding = !!(live && live.open === true && live.founding === true);
  const item = id === "kit" ? shop.kit : shop.rods[id];
  return founding ? item.founding : item.full;
}

// The description sentences, with {reel_covers} filled in: one Barefoot baitcaster reel cover per baitcast rod
// (reel_covers in walkabout-shop.json), "2 Barefoot baitcaster reel covers." for two, left out for none.
// Same rule as the page, the checkout and pipeline/tools/walkabout_meta.py.
function description(shop, sentences, item) {
  const rc = shop.reel_covers || {};
  const n = (((item && item.rods) || {}).baitcast || 0) * (rc.per_baitcast || 0);
  const w = rc.words || "Barefoot baitcaster reel cover";
  const reel = n < 1 ? "" : n === 1 ? `${w}.` : `${n} ${w}s.`;
  return (sentences || []).map((x) => (x === "{reel_covers}" ? reel : x)).filter(Boolean).join(" ");
}

const sizeId = (sku, size) => `${sku}-${String(size).toLowerCase().replace(/\s+/g, "")}`;

function rows(shop, live) {
  const cat = shop.catalog || {};
  const rodRows = ORDER.map((id) => {
    const p = (cat.products || {})[id] || {};
    const item = id === "kit" ? shop.kit : shop.rods[id];
    return {
      id,
      title: item.name,
      description: description(shop, p.description, item),
      availability: canSell(shop, live, id) ? "in stock" : "out of stock",
      condition: "new",
      price: (priceOf(shop, live, id) / 100).toFixed(2) + " AUD",
      link: `${SITE}/walkabout?buy=${id}`,
      image_link: `${SITE}/${String(p.image || "").replace(/^\/+/, "")}`,
      brand: cat.brand || "Barefoot Fishing Safaris",
      google_product_category: cat.category || "Sporting Goods > Outdoor Recreation > Fishing > Fishing Rods",
    };
  });
  // Shirts and shorts: one row per size, priced and stocked exactly as the order box sells them on their own.
  const cl = cat.clothing || { garments: {} };
  const clothRows = [];
  for (const [sku, g] of Object.entries(cl.garments || {})) {
    const x = shop.extras[sku];
    if (!x) continue;
    for (const size of Object.keys(x.sizes)) {
      clothRows.push({
        id: sizeId(sku, size),
        title: `${x.name}, ${size}`,
        description: (g.description || []).join(" "),
        availability: canSell(shop, live, `${sku}|${size}`) ? "in stock" : "out of stock",
        condition: "new",
        price: (x.price / 100).toFixed(2) + " AUD",
        link: `${SITE}/walkabout?buy=${sku}&size=${encodeURIComponent(size)}`,
        image_link: `${SITE}/${String(g.image || "").replace(/^\/+/, "")}`,
        brand: cat.brand || "Barefoot Fishing Safaris",
        google_product_category: cl.category || "Apparel & Accessories > Clothing",
        item_group_id: sku,
        size,
        age_group: /^kids/i.test(size) ? "kids" : "adult",
        gender: cl.gender || "unisex",
      });
    }
  }
  return rodRows.concat(clothRows);
}

const COLS = ["id", "title", "description", "availability", "condition", "price", "link", "image_link", "brand", "google_product_category", "item_group_id", "size", "age_group", "gender"];
const cell = (v) => {
  const s = String(v == null ? "" : v).replace(/\r?\n/g, " ");
  return /[",]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const csv = (list) => [COLS.join(","), ...list.map((r) => COLS.map((c) => cell(r[c])).join(","))].join("\r\n") + "\r\n";

export default async function handler(req, res) {
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.setHeader("Allow", "GET, HEAD");
    return res.status(405).send("Method not allowed");
  }
  const host = req.headers["x-forwarded-host"] || req.headers.host;
  const cookie = req.headers.cookie; // lets a Vercel preview (behind Vercel's login) be tested; no effect on the live site
  const check = /[?&]check\b/.test(String(req.url || ""));

  let from = "checkout", problem = "", shop, live, at = Date.now();
  try {
    shop = await getJson(`https://${host}/assets/walkabout-shop.json`, cookie);
    if (shop.open !== true) {
      live = { open: false };
      from = "shop-switched-off";
    } else {
      live = await getJson(`https://${host}/api/walkabout-checkout`, cookie);
      if (!live || live.ok !== true || live.open !== true) throw new Error("checkout-not-open" + (live && live.message ? `: ${live.message}` : ""));
      lastGood = { at, shop, live };
    }
  } catch (e) {
    problem = String((e && e.name === "TimeoutError") ? "checkout-too-slow" : (e && e.message) || "checkout-unreachable").slice(0, 200);
    if (lastGood && Date.now() - lastGood.at < TRUST_MS) {
      from = "saved"; shop = lastGood.shop; live = lastGood.live; at = lastGood.at;
    } else if (shop || (lastGood && lastGood.shop)) {
      from = "none"; shop = shop || lastGood.shop; live = { open: false };
    } else {
      res.setHeader("Cache-Control", "no-store");
      return res.status(503).json({ ok: false, error: "The shop settings did not load. Please try again.", problem });
    }
  }

  const list = rows(shop, live);
  if (check) {
    res.setHeader("Cache-Control", "no-store");
    return res.status(200).json({
      from, problem: problem || null,
      answered: new Date(at).toISOString(),
      stock: (live && live.stock && live.stock.from) || null,
      founding: !!(live && live.founding === true),
      rows: list,
    });
  }
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", 'inline; filename="walkabout-meta-catalog.csv"');
  res.setHeader("X-Catalog-From", from);
  res.setHeader("Cache-Control", from === "checkout" || from === "shop-switched-off"
    ? "public, max-age=0, s-maxage=900, stale-while-revalidate=60"
    : "public, max-age=0, s-maxage=60");
  return res.status(200).send(req.method === "HEAD" ? "" : csv(list));
}
