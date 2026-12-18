// Locks the Bite-Time Calendar files for the website (see api/bite-time.js).
//   BITETIME_SECRET=... node pipeline/tools/bite_time_files.js . <folder with the built files>
// The folder holds the built calendar files: calendar.pdf, darwin.ics, and for each Location Pack spot
// <spot>.pdf and <spot>.ics (spots as in assets/bite-time.json, pack.places). The secret is the one set in
// Vercel (BITETIME_SECRET, Production and Preview): copy it from the Vercel project's settings. Never type it into a file here.
// Each file is written to private/bite-time/<name>.enc and read back to prove it opens.
const fs = require("fs"), path = require("path"), os = require("os");
const { pathToFileURL } = require("url");
(async () => {
  const root = path.resolve(process.argv[2] || "."), src = path.resolve(process.argv[3] || "");
  const secret = process.env.BITETIME_SECRET;
  if (!secret || secret.length < 32) { console.error("Set BITETIME_SECRET (from Vercel) first."); process.exit(1); }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bf-bt-"));
  fs.writeFileSync(path.join(dir, "package.json"), '{"type":"module"}');
  for (const f of ["_tracking.js", "_digital.js", "_products.js", "bite-time.js"]) fs.copyFileSync(path.join(root, "api", f), path.join(dir, f));
  const B = await import(pathToFileURL(path.join(dir, "bite-time.js")));
  const cfg = JSON.parse(fs.readFileSync(path.join(root, "assets/bite-time.json"), "utf8"));
  const want = ["calendar.pdf", "darwin.ics", ...cfg.pack.places.flatMap((p) => [`${p}.pdf`, `${p}.ics`])];
  const out = path.join(root, "private", "bite-time");
  fs.mkdirSync(out, { recursive: true });
  for (const name of want) {
    const file = path.join(src, name);
    if (!fs.existsSync(file)) { console.error("missing", file); process.exit(1); }
    const buf = fs.readFileSync(file);
    const locked = B.lock(buf, secret);
    if (!B.unlock(locked, secret).equals(buf)) { console.error("did not round-trip", name); process.exit(1); }
    if (buf.length > 4 * 1024 * 1024) { console.error("too big for a Vercel answer (4 MB):", name); process.exit(1); }
    fs.writeFileSync(path.join(out, B.FILES[name].file), locked);
    console.log("locked", name, buf.length, "bytes");
  }
})();
