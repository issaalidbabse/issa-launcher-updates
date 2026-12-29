// Download the game's CC0 textures + HDRI from Poly Haven at build time.
// The git repo ships text only (binary assets do not fit the push path);
// Codemagic runs this before preflight so the IPA bundle is complete.
// Textures: Poly Haven (https://polyhaven.com) CC0 1.0 - credit kept in
// assets/LICENSES.txt. API: https://api.polyhaven.com/files/<slug>
// Usage: node packaging/fetch-assets.js [--force]   (FETCH_ONLY=substr to filter)
const fs = require("fs"), path = require("path"), https = require("https"), crypto = require("crypto");
const ROOT = path.join(__dirname, ".."), ASSETS = path.join(ROOT, "assets");
const UA = "IssaCarGame-asset-fetch/1.0 (Issa car game iOS IPA build; CC0 Poly Haven textures)";
const FORCE = process.argv.includes("--force");
const ONLY = process.env.FETCH_ONLY || "";
// [local file, polyhaven slug, map key candidates, resolution, format]
const FILES = [
  ["asphalt_diff.jpg", "asphalt_02", ["Diffuse", "diff"], "2k", "jpg"],
  ["asphalt_diff_4k.jpg", "asphalt_02", ["Diffuse", "diff"], "4k", "jpg"],
  ["asphalt_nor.jpg", "asphalt_02", ["nor_gl"], "2k", "jpg"],
  ["asphalt_nor_4k.jpg", "asphalt_02", ["nor_gl"], "4k", "jpg"],
  ["asphalt_rough.jpg", "asphalt_02", ["Rough", "rough"], "2k", "jpg"],
  ["concrete_diff.jpg", "concrete_floor_worn_001", ["Diffuse", "diff"], "2k", "jpg"],
  ["concrete_diff_4k.jpg", "concrete_floor_worn_001", ["Diffuse", "diff"], "4k", "jpg"],
  ["concrete_nor.jpg", "concrete_floor_worn_001", ["nor_gl"], "2k", "jpg"],
  ["brick_diff.jpg", "brick_wall_001", ["Diffuse", "diff"], "2k", "jpg"],
  ["brick_diff_4k.jpg", "brick_wall_001", ["Diffuse", "diff"], "4k", "jpg"],
  ["brick_nor.jpg", "brick_wall_001", ["nor_gl"], "2k", "jpg"],
  ["plaster_diff.jpg", "plastered_wall_02", ["Diffuse", "diff"], "2k", "jpg"],
  ["plaster_diff_4k.jpg", "plastered_wall_02", ["Diffuse", "diff"], "4k", "jpg"],
  ["plaster_nor.jpg", "plastered_wall_02", ["nor_gl"], "2k", "jpg"],
  ["rock_diff.jpg", "rock_face_03", ["Diffuse", "diff"], "2k", "jpg"],
  ["rock_diff_4k.jpg", "rock_face_03", ["Diffuse", "diff"], "4k", "jpg"],
  ["roof_diff.jpg", "roof_tiles_14", ["Diffuse", "diff"], "2k", "jpg"],
  ["grass_diff.jpg", "leafy_grass", ["Diffuse", "diff"], "2k", "jpg"],
  ["grass_nor.jpg", "leafy_grass", ["nor_gl"], "2k", "jpg"],
  ["forest_diff.jpg", "forrest_ground_01", ["Diffuse", "diff"], "2k", "jpg"],
  ["wood_diff.jpg", "wood_planks_grey", ["Diffuse", "diff"], "2k", "jpg"],
  ["wood_nor.jpg", "wood_planks_grey", ["nor_gl"], "2k", "jpg"],
  ["dusk_1k.hdr", "venice_sunset", ["hdri"], "1k", "hdr"],
];
async function get(url, asJson, attempt = 1) {
  try { return await getOnce(url, asJson); }
  catch (e) {
    if (attempt >= 4) throw e;
    console.log("retry", attempt, url.split("/").pop(), "-", e.message);
    await new Promise((r) => setTimeout(r, 1500 * attempt));
    return get(url, asJson, attempt + 1);
  }
}
function getOnce(url, asJson) {
  return new Promise((resolve, reject) => {
    https.get(url, { headers: { "User-Agent": UA } }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location)
        return resolve(getOnce(res.headers.location, asJson));
      if (res.statusCode !== 200) return reject(new Error(url + " -> HTTP " + res.statusCode));
      const chunks = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => {
        const buf = Buffer.concat(chunks);
        resolve(asJson ? JSON.parse(buf.toString("utf8")) : buf);
      });
    }).on("error", reject);
  });
}
async function main() {
  fs.mkdirSync(ASSETS, { recursive: true });
  const trees = {};
  let fetched = 0, skipped = 0, bytes = 0;
  for (const [local, slug, keys, res, fmt] of FILES) {
    if (ONLY && !local.includes(ONLY)) continue;
    const dest = path.join(ASSETS, local);
    if (!FORCE && fs.existsSync(dest) && fs.statSync(dest).size > 10000) { skipped++; continue; }
    if (!trees[slug]) trees[slug] = await get("https://api.polyhaven.com/files/" + slug, true);
    let entry = null;
    for (const k of keys) {
      const byRes = trees[slug][k];
      if (byRes && byRes[res] && byRes[res][fmt]) { entry = byRes[res][fmt]; break; }
    }
    if (!entry) throw new Error("Poly Haven file not found: " + slug + " " + keys.join("/") + " " + res + " " + fmt);
    const buf = await get(entry.url, false);
    if (entry.md5) {
      const md5 = crypto.createHash("md5").update(buf).digest("hex");
      if (md5 !== entry.md5) throw new Error("md5 mismatch for " + local + ": " + md5 + " != " + entry.md5);
    }
    if (entry.size && buf.length !== entry.size)
      throw new Error("size mismatch for " + local + ": " + buf.length + " != " + entry.size);
    fs.writeFileSync(dest, buf);
    fetched++; bytes += buf.length;
    console.log("fetched", local, (buf.length / 1048576).toFixed(2) + "MB", "from", slug);
  }
  console.log(`fetch-assets done: ${fetched} fetched (${(bytes / 1048576).toFixed(1)}MB), ${skipped} already present. Textures by Poly Haven (CC0).`);
}
main().catch((e) => { console.error("fetch-assets FAILED:", e.message); process.exit(1); });
