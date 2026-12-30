// Issa Car Game — iPhone IPA preflight gate.
// Run before every Codemagic build (and locally: npm run preflight).
// Fails fast with a clear list if a known IPA blocker has crept back in,
// instead of burning a 60-minute Mac build to discover it.
// Usage: node preflight.js [gameRoot]
const fs = require("fs"), path = require("path");
const ROOT = path.resolve(process.argv[2] || path.join(__dirname, ".."));
const errors = [], ok = [];
const read = (rel) => { try { return fs.readFileSync(path.join(ROOT, rel), "utf8"); }
  catch { errors.push(`missing file: ${rel}`); return ""; } };
const check = (cond, label) => (cond ? ok : errors).push(label);

// --- version sync everywhere ---
const version = JSON.parse(read("version.json") || "{}").version;
const pkg = JSON.parse(read("packaging/package.json") || "{}");
const index = read("game.html") || read("index.html");
const gameVersion = (index.match(/GAME_VERSION='([^']+)'/) || [])[1];
const sw = read("sw.js");
const pbx = read("packaging/ios/App/App.xcodeproj/project.pbxproj");
const marketing = [...pbx.matchAll(/MARKETING_VERSION = ([^;]+);/g)].map(m => m[1].trim());
check(!!version, `version.json has a version (${version})`);
check(pkg.version === version, `package.json version == ${version} (got ${pkg.version})`);
check(gameVersion === version, `GAME_VERSION == ${version} (got ${gameVersion})`);
check(sw.includes(`issa-car-game-v${version}`), `service worker cache == v${version}`);
check(marketing.length > 0 && marketing.every(v => v === version),
  `iOS MARKETING_VERSION == ${version} everywhere (got ${[...new Set(marketing)].join(",")})`);
check(pbx.includes("PRODUCT_BUNDLE_IDENTIFIER = com.issa.cargame"), "iOS bundle id com.issa.cargame");
const buildNums = [...pbx.matchAll(/CURRENT_PROJECT_VERSION = (\d+);/g)].map(m => +m[1]);
const wantBuild = version ? (+version.split(".")[0])*100 + (+version.split(".")[1]) : NaN; // 3.1.0 -> build 301
check(buildNums.length > 0 && buildNums.every(n => n === wantBuild),
  `iOS CURRENT_PROJECT_VERSION == ${wantBuild} everywhere (got ${[...new Set(buildNums)].join(",")})`);

// --- Codemagic wiring (must be at repo root) ---
const cm = read("codemagic.yaml");
check(cm.includes("issa-car-game-ios"), "codemagic.yaml at root with issa-car-game-ios workflow");
check(cm.includes("IssaCarGame-unsigned.ipa"), "codemagic.yaml produces IssaCarGame-unsigned.ipa");
check(cm.includes("preflight"), "codemagic.yaml runs this preflight first");

// --- iOS Info.plist blockers ---
const plist = read("packaging/ios/App/App/Info.plist");
check(plist.includes("NSMicrophoneUsageDescription"), "Info.plist microphone permission (voice chat)");
check(plist.includes("UIInterfaceOrientationLandscapeLeft") &&
      !plist.includes("UIInterfaceOrientationPortrait"), "Info.plist landscape-only");
check(plist.includes("UIRequiresFullScreen"), "Info.plist fullscreen");
check(plist.includes("Issa Car Game"), "Info.plist display name");

// --- offline engine: no CDN may come back (Issa's phone has no data) ---
for (const cdn of ["unpkg.com", "cdn.jsdelivr", "cdnjs.cloudflare", "esm.sh", "skypack"])
  check(!index.includes(cdn), `no CDN reference: ${cdn}`);
check(fs.existsSync(path.join(ROOT, "vendor/three.module.js")), "vendored three.module.js present");
check(fs.existsSync(path.join(ROOT, "vendor/addons/loaders/RGBELoader.js")), "vendored RGBELoader present");

// --- every statically referenced asset exists ---
const refs = [...new Set([...index.matchAll(/assets\/[A-Za-z0-9_.\/-]+/g)].map(m => m[0]))]
  .filter(r => /\.(jpg|png|hdr|wav|m4a|mp3|json)$/.test(r));
for (const r of refs) check(fs.existsSync(path.join(ROOT, r)), `asset exists: ${r}`);

// --- every referenced audio file is regenerable at build time ---
// (repo is text-only: Codemagic regenerates audio, so a referenced file
// that no generator produces would fail this preflight on a fresh clone)
const genAudio = read("packaging/generate-audio.py") +
  read("packaging/generate-audio-packs.py");
for (const r of refs.filter(r => /\.(wav|m4a|mp3)$/.test(r))) {
  const base = r.split("/").pop();
  check(genAudio.includes(base), `audio regenerable at build time: ${base}`);
}

// --- every referenced texture exists + is fetchable at build time ---
// (textures are referenced by bare name via loadTex('x.jpg') and the
// HQ_TEX 4K swap table, not only as assets/ paths)
const fetchAssets = read("packaging/fetch-assets.js");
const texNames = new Set(refs.filter(r => /\.(jpg|png|hdr)$/.test(r))
  .map(r => r.split("/").pop()));
for (const m of index.matchAll(/loadTex\('([^']+\.(?:jpg|png|hdr))'/g))
  texNames.add(m[1]);
for (const m of index.matchAll(/'([a-z0-9_]+\.(?:jpg|png))':'([a-z0-9_]+\.(?:jpg|png))'/g)) {
  texNames.add(m[1]); texNames.add(m[2]);
}
for (const base of texNames) {
  check(fs.existsSync(path.join(ROOT, "assets", base)),
    `texture exists: ${base}`);
  check(fetchAssets.includes(`"${base}"`),
    `texture fetchable at build time: ${base}`);
}

// --- icon is a real 1024 PNG ---
const iconPath = "packaging/ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png";
try {
  const b = fs.readFileSync(path.join(ROOT, iconPath));
  const w = b.readUInt32BE(16), h = b.readUInt32BE(20);
  check(b.slice(1, 4).toString() === "PNG" && w === 1024 && h === 1024,
    `app icon is 1024x1024 PNG (got ${w}x${h})`);
} catch { errors.push(`missing file: ${iconPath}`); }

// --- no single file GitHub would reject (>95MB) in the bundle dirs ---
let bundleBytes = 0, bundleFiles = 0;
for (const dir of ["assets", "icons", "vendor"]) {
  const walk = (d) => { for (const n of fs.readdirSync(d)) {
    const p = path.join(d, n), st = fs.statSync(p);
    if (st.isDirectory()) walk(p);
    else { bundleBytes += st.size; bundleFiles++;
      if (st.size > 95 * 1048576) errors.push(`file >95MB (GitHub rejects): ${path.relative(ROOT, p)}`); }
  } };
  const abs = path.join(ROOT, dir);
  if (fs.existsSync(abs)) walk(abs); else errors.push(`missing dir: ${dir}`);
}
ok.push(`bundle dirs: ${bundleFiles} files, ${(bundleBytes / 1048576).toFixed(1)} MB`);

// --- PC (Windows portable) packaging ---
check(!!(pkg.devDependencies || {})["electron-builder"], "electron-builder devDependency present");
check(((pkg.build || {}).win || {}).target?.[0]?.target === "portable", "PC build target is Windows portable .exe");
check((pkg.build || {}).appId === "com.issa.cargame", "PC appId com.issa.cargame");
check(((pkg.build || {}).extraResources || []).length >= 7, "PC extraResources ship the whole game (offline)");
const em = read("packaging/electron-main.js");
check(em.includes("process.resourcesPath"), "electron-main resolves packaged game dir");
check(em.includes("requestSingleInstanceLock"), "electron-main single-instance lock");

// --- declined / forbidden content stays out ---
for (const bad of ["BMW", "Mercedes", "ambulance", "underglow", "قطار"])
  check(!index.includes(bad), `forbidden string absent: ${bad}`);

for (const line of ok) console.log("  ok  " + line);
if (errors.length) {
  console.error(`\nPREFLIGHT FAILED (${errors.length}):`);
  for (const e of errors) console.error("  FAIL " + e);
  process.exit(1);
}
console.log(`\nPREFLIGHT PASSED — ${ok.length} checks, game v${version}, ready for Codemagic IPA build.`);
