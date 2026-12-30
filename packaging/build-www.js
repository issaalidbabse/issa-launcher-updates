// Assemble packaging/www = clean web bundle for Capacitor (iOS/Android).
// Copies only what the game needs at runtime; server/packaging internals stay out.
const fs = require("fs"), path = require("path");
const SRC = path.join(__dirname, ".."), DST = path.join(__dirname, "www");
const FILES = ["index.html", "game.html", "manifest.webmanifest", "sw.js", "version.json"];
const DIRS = ["assets", "icons", "vendor"];
fs.rmSync(DST, { recursive: true, force: true });
fs.mkdirSync(DST, { recursive: true });
let bytes = 0, count = 0;
function copy(src, dst) {
  const st = fs.statSync(src);
  if (st.isDirectory()) {
    fs.mkdirSync(dst, { recursive: true });
    for (const n of fs.readdirSync(src)) copy(path.join(src, n), path.join(dst, n));
  } else { if(process.env.IOS_TRIM==="1" && /(_4k|_nor|_rough)\.jpg$/.test(src)) return; fs.copyFileSync(src, dst); bytes += st.size; count++; }
}
for (const f of FILES) copy(path.join(SRC, f), path.join(DST, f));
for (const d of DIRS) copy(path.join(SRC, d), path.join(DST, d));
console.log(`www ready: ${count} files, ${(bytes / 1048576).toFixed(1)} MB -> ${DST}`);
