// Locks a digital product's files for the website (see api/_digital.js).
//   SHOP_SECRET=... node pipeline/tools/product_files.js . <id> <folder with the files>
// The folder holds every file named in assets/products/<id>.json ("files"), under those names. SHOP_SECRET is the
// one set in Vercel (Production and Preview): copy it from the Vercel project's settings, never into a file here.
// Each file is written to private/products/<id>/<name>.enc and read back to prove it opens.
// (The Bite-Time Calendar has its own: pipeline/tools/bite_time_files.js.)
const fs = require("fs"), path = require("path"), os = require("os");
const { pathToFileURL } = require("url");
(async () => {
  const root = path.resolve(process.argv[2] || "."), id = process.argv[3] || "", src = path.resolve(process.argv[4] || "");
  if (!process.env.SHOP_SECRET || process.env.SHOP_SECRET.length < 32) { console.error("Set SHOP_SECRET (from Vercel) first."); process.exit(1); }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bf-shop-"));
  fs.writeFileSync(path.join(dir, "package.json"), '{"type":"module"}');
  for (const f of ["_tracking.js", "_digital.js"]) fs.copyFileSync(path.join(root, "api", f), path.join(dir, f));
  const D = await import(pathToFileURL(path.join(dir, "_digital.js")));
  if (!D.idOk(id)) { console.error("Give the product id, e.g. tide-guide"); process.exit(1); }
  const P = JSON.parse(fs.readFileSync(path.join(root, "assets", "products", `${id}.json`), "utf8"));
  const secret = D.productSecret(P);
  const out = path.join(root, D.filesDir(P));
  fs.mkdirSync(out, { recursive: true });
  for (const [name, f] of Object.entries(P.files || {})) {
    const file = path.join(src, name);
    if (!fs.existsSync(file)) { console.error("missing", file); process.exit(1); }
    const buf = fs.readFileSync(file);
    if (buf.length > 4 * 1024 * 1024) { console.error("too big for a Vercel answer (4 MB):", name); process.exit(1); }
    const locked = D.lock(buf, secret, P);
    if (!D.unlock(locked, secret, P).equals(buf)) { console.error("did not round-trip", name); process.exit(1); }
    fs.writeFileSync(path.join(out, f.file), locked);
    console.log("locked", name, buf.length, "bytes");
  }
  fs.rmSync(dir, { recursive: true, force: true });
})();
