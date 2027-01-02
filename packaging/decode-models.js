// MODELPACK701 step701: restore Issa's GLB models from text chunks.
// Repo is text-only (snapshot push UTF-8 <=16MiB/push); models ship as
// gzip+base64 chunks in packaging/models/, decoded here before preflight
// so the Codemagic IPA contains his real 330/Golf/mango/moon, not the
// procedural fallback. sha256-verified; fails the build on mismatch.
const fs = require("fs"), path = require("path"),
      zlib = require("zlib"), crypto = require("crypto");
const pack = path.join(__dirname, "models");
const dst = path.join(__dirname, "..", "assets", "models");
const manifest = JSON.parse(fs.readFileSync(path.join(pack, "manifest.json"), "utf8"));
fs.mkdirSync(dst, { recursive: true });
for (const [name, meta] of Object.entries(manifest)) {
  let b64 = "";
  for (let i = 0; i < meta.parts; i++)
    b64 += fs.readFileSync(path.join(pack, `${name}.b64.${String(i).padStart(2, "0")}`), "utf8").trim();
  const raw = zlib.gunzipSync(Buffer.from(b64, "base64"));
  const sha = crypto.createHash("sha256").update(raw).digest("hex");
  if (sha !== meta.sha256 || raw.length !== meta.bytes)
    throw new Error(`model pack corrupt: ${name}`);
  fs.writeFileSync(path.join(dst, name), raw);
  console.log(`model restored: ${name} ${raw.length} bytes sha256 ok`);
}
