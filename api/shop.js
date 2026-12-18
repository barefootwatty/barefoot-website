// The digital shop for every product after the Bite-Time Calendar. Runs on Vercel, on api/_digital.js (read that
// first: what a product is, its settings file and its secret). One address for all of them:
//   /api/shop?product=<id>                     the price, the checkout, the thank-you answer, "Email me my link"
//   /dl/<id>/<order>/<p>/<key>/<file>           one download (rewritten here in vercel.json)
//   /api/shop?product=<id>&check=1             whether the secret is set and the files open
// Settings: assets/products/<id>.json. Files: private/products/<id>/*.enc, locked with
//   SHOP_SECRET=... node pipeline/tools/product_files.js . <id> <folder>
// The "Email me my link" box (POST {find}) works for every product at once, the calendar included, so it needs
// no product: /download with no product on it is the "find my downloads" page (/mydownloads goes there).

import { makeHandler } from "./_digital.js";
import { loadProduct, resolve } from "./_products.js";

const FINDER = { id: "shop", shop: "shop", name: "Watty's shop", open: false, main: { price: 0 }, files: {}, pages: {} };

export default makeHandler({
  load: (host, cookie, q) => (q.get("product") ? loadProduct(q.get("product"), host, cookie) : Promise.resolve(FINDER)),
  resolve,
});
