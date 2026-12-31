// Assemble packaging/www = clean web bundle for Capacitor (iOS/Android).
// Copies only what the game needs at runtime; server/packaging internals stay out.
//
// SPLIT=1 (native iOS shell): the IPA stays small. Texture files are NOT
// copied; instead www/assets-manifest.json lists every texture (derived from
// fetch-assets.js, the single source of truth) and the native shell downloads
// the full realistic textures from Poly Haven (CC0) on first launch with a
// loading bar, caches them in Application Support, then serves them locally.
// Audio (small) stays bundled. Full textures are kept — just delivered by
// download instead of inside the IPA, because 2.7GB bundles black-screen.
const fs = require("fs"), path = require("path");
const SRC = path.join(__dirname, ".."), DST = path.join(__dirname, "www");
const SPLIT = process.env.SPLIT === "1";
const FILES = ["index.html", "game.html", "manifest.webmanifest", "sw.js", "version.json"];
const DIRS = ["assets", "icons", "vendor"];
fs.rmSync(DST, { recursive: true, force: true });
fs.mkdirSync(DST, { recursive: true });
let bytes = 0, count = 0, skipped = 0;
function isTexture(rel) {
  // assets/<name>.jpg|hdr at top level = downloadable texture; audio/ stays.
  return /^assets\/[^/]+\.(jpg|hdr)$/i.test(rel);
}
function copy(src, dst, rel) {
  if (!fs.existsSync(src)) { if (SPLIT) return; throw new Error("missing " + src); }
  const st = fs.statSync(src);
  if (st.isDirectory()) {
    fs.mkdirSync(dst, { recursive: true });
    for (const n of fs.readdirSync(src)) copy(path.join(src, n), path.join(dst, n), rel ? rel + "/" + n : n);
  } else if (SPLIT && isTexture(rel)) { skipped++; }
  else { fs.copyFileSync(src, dst); bytes += st.size; count++; }
}
for (const f of FILES) copy(path.join(SRC, f), path.join(DST, f), f);
for (const d of DIRS) copy(path.join(SRC, d), path.join(DST, d), d);

if (SPLIT) {
  // Derive the download manifest from fetch-assets.js FILES so it can never
  // drift from what the full bundle would contain.
  const src = fs.readFileSync(path.join(__dirname, "fetch-assets.js"), "utf8");
  const m = src.match(/const FILES = (\[[\s\S]*?\n\]);/);
  if (!m) throw new Error("could not parse FILES from fetch-assets.js");
  const FILES_LIST = eval(m[1]); // own repo file, plain array literal
  const manifest = {
    version: 1,
    source: "Poly Haven CC0 (https://polyhaven.com)",
    api: "https://api.polyhaven.com/files/",
    files: FILES_LIST.map(([local, slug, keys, res, fmt]) => ({ local, slug, keys, res, fmt })),
  };
  fs.writeFileSync(path.join(DST, "assets-manifest.json"), JSON.stringify(manifest));
  console.log(`split manifest: ${manifest.files.length} textures to download on first launch`);
}
console.log(`www ready${SPLIT ? " (SPLIT)" : ""}: ${count} files, ${(bytes / 1048576).toFixed(1)} MB${SPLIT ? `, ${skipped} textures deferred to first-launch download` : ""} -> ${DST}`);
