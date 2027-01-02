// Issa Car Game — iPhone IPA preflight gate.
// Run before every Codemagic build (and locally: npm run preflight).
// Fails fast with a clear list if a known IPA blocker has crept back in,
// instead of burning a 60-minute Mac build to discover it.
// Usage: node preflight.js [gameRoot]
const fs = require("fs"), path = require("path");
const ROOT = path.resolve(process.argv[2] || path.join(__dirname, ".."));
const SPLIT = process.env.PREFLIGHT_SPLIT === "1"; // SPLITGATE step608: native split IPA has no local textures (first-launch download); coverage still enforced below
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
for (const r of refs) { if (SPLIT && /\.(jpg|hdr)$/.test(r)) continue; // SPLITGATE step608
  check(fs.existsSync(path.join(ROOT, r)), `asset exists: ${r}`); }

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
  if (!SPLIT) check(fs.existsSync(path.join(ROOT, "assets", base)),
    `texture exists: ${base}`); // SPLITGATE step608: split mode checks manifest coverage instead of local files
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


// --- iOS boot/memory guards (step 346): samples jetsam-crashed on device ---
const boot = read("index.html");
check(boot.length > 0 && boot.length < 4096, `boot index.html stays tiny (${boot.length} bytes)`);
check(boot.includes("game.html"), "boot index.html loads game.html after tap");
check(!boot.includes("three"), "boot index.html loads no engine/world at launch");
check(index.includes("iOS memory budget (step 345)"), "iOS normal/roughness placeholder budget present");
check(index.includes("REALNOR709 step709")&&index.includes("asphalt|brick|plaster|concrete")&&index.includes("_norTex?(S.quality==='high'?384:256)"), "real outdoor normal maps on iOS capped 256/384, rest flat (step 709)");
check(index.includes("iOS diffuse cap (step 346"), "iOS diffuse 512px cap below high quality present");
check(index.includes("iOS startup decode order (step 396)"), "iOS decodes base diffuse first at startup, full textures stay in bundle (step 396)");
check(index.includes("iOS lazy audio queue (step 348)"), "iOS audio loads sequentially/on demand, not all decoded at startup");
check(index.includes("iOS shared texture decode (step 349)"), "iOS repeat variants share one texture decode per file");
check(index.includes("iOS quality guard (step 350)")&&index.includes("SUNSHADOW710 step710")&&index.includes("const shadows=q!=='low'")&&index.includes("IS_IOS?THREE.PCFShadowMap:THREE.PCFSoftShadowMap")&&index.includes("sun.shadow.normalBias=IS_IOS?.15:.02"), "real sun shadows on iOS med/high 1024 PCF, low shadowless (step 710)");
check((index.match(/MODELSHADOW711 step711/g)||[]).length===3&&!index.includes("castShadow=!IS_IOS"), "his 330/Golf/mango models cast shadows on iOS (step 711)");
check(index.includes("MAINDIFF712 step712")&&index.includes("(_mainTex?768:384)"), "main outdoor diffuse 768px med on iOS (step 712)");
check(index.includes("SHARPSHADOW713 step713")&&index.includes("const _shR=IS_IOS?40:90")&&index.includes("sun.shadow.normalBias=IS_IOS?.15:.02"), "sharper iOS sun shadows, tighter box same cost (step 713)");
check(index.includes("SKYGLASS714 step714")&&index.includes("darkMat=new THREE.MeshStandardMaterial({map:_winShared.paneTex")&&!index.includes("color:0x16202e,metalness:.85"), "building windows sky-reflecting glass, not black (step 714)");
check(index.includes("LEAFLIGHT715 step715")&&index.includes("leaves:[0xb2dc96")&&!index.includes("leaves:[0x2f6b2a"), "tree foliage pale seasonal tints, leaf detail survives (step 715)");
check(index.includes("FACADE716 step716")&&index.includes("brick_diff.jpg',6,9")&&index.includes("plaster_diff.jpg',5,8"), "building facades real-scale texture repeats, no stretched blur (step 716)");
check(index.includes("ROAD717 step717")&&index.includes("asphalt_diff.jpg',3,92")&&index.includes("asphalt_nor.jpg',80,3,false")&&index.includes("paving_diff.jpg',1,138"), "main street asphalt/sidewalk real-scale tiles, cross-road maps aligned (step 717)");
check(index.includes("ASPHALT718 step718")&&index.includes("asphalt_nor.jpg',17,2,false")&&index.includes("asphalt_rough.jpg',14,10,false")&&index.includes("asphalt_diff.jpg',6,38"), "secondary asphalt maps aligned, runway real-scale tiles (step 718)");
check(index.includes("ASPHALT719 step719")&&index.includes("asphalt_nor.jpg',2,80,false")&&index.includes("asphalt_rough.jpg',30,2,false")&&index.includes("asphalt_diff.jpg',2,9"), "last asphalt maps aligned: bypass/corniche/lots real-scale (step 719)");
check(index.includes("HOUSEPBR720 step720")&&index.includes("plaster_nor.jpg',3,2,false")&&index.includes("wood_rough.jpg',1,1,false"), "house walls/doors full PBR depth, not flat paint (step 720)");
check(index.includes("CONCGRASS721 step721")&&index.includes("concrete_nor.jpg',2,40,false")&&index.includes("grass_rough.jpg',16,16,false"), "outdoor concrete/grass full PBR depth, not flat (step 721)");
check(index.includes("LASTPBR722 step722")&&index.includes("wood_nor.jpg',6,4,false")&&index.includes("asphalt_rough.jpg',2,2,false"), "bridge deck/stalls/house wood floor full PBR depth, not flat (step 722)");
check(index.includes("CONC723 step723")&&index.includes("concMat(15,10)")&&index.includes("asphalt_diff.jpg',11,2")&&!index.includes("concrete_diff.jpg',3,60"), "concrete/connector ground real-scale tiles, not smeared (step 723)");
check(index.includes("REALROUGH724 step724")&&index.includes("suede)_(nor|rough)")&&index.includes("_(nor|rough)\\.jpg$"), "main outdoor roughness real on iOS at light cap, not flat grey (step 724)");
check(index.includes("OUTPBR725 step725")&&index.includes("track|snow|mud|forest|kartpave|rubber|tread|trimmetal|glossblack|chrome|lens|leather|walnut|liner|carpet|suede)_(nor|rough)")&&index.includes("track|snow|mud|forest|kartpave|rubber|tread|trimmetal|glossblack|chrome|lens|leather|walnut|liner|carpet|suede)_diff"), "snow/mud/forest/kart real depth+sharp diffuse on iOS (step 725)");
check(index.includes("CAREXT726 step726")&&index.includes("kartpave|rubber|tread|trimmetal|glossblack|chrome|lens|leather|walnut|liner|carpet|suede)_(nor|rough)")&&index.includes("kartpave|rubber|tread|trimmetal|glossblack|chrome|lens|leather|walnut|liner|carpet|suede)_diff"), "car tyres/trim/lights real depth+sharp diffuse on iOS (step 726)");
check(index.includes("CARINT727 step727")&&index.includes("lens|leather|walnut|liner|carpet|suede)_(nor|rough)")&&index.includes("lens|leather|walnut|liner|carpet|suede)_diff"), "cabin leather/walnut/liner/carpet/suede real depth+sharp diffuse on iOS (step 727)");
check(index.includes("WINPANE728 step728")&&index.includes("map:_winShared.paneTex"), "building windows divided panes, shared texture no extra draw calls (step 728)");
check(index.includes("TREESHARE729 step729")&&index.includes("leafMats.push(..._treeShared.leaves)"), "trees share trunk/leaf materials + geometry, season colours kept (step 729)");
check(index.includes("WINSHARE730 step730")&&index.includes("LAMPSHARE730 step730")&&index.includes("if(!_winShared.litMat)"), "window + street-light materials shared once, look identical (step 730)");
check(index.includes("ANIMSHARE731 step731")&&index.includes("PEDSHARE731 step731")&&index.includes("_animShared.kinds[kind]"), "animal + pedestrian materials/geometry shared once, look identical (step 731)");
check(index.includes("GEOCACHE732 step732")&&index.includes("_cachedGeo('b'+w")&&index.includes("_geoCache.size<4000"), "box/cyl geometry cached by exact dims, capped, look identical (step 732)");
check(index.includes("EMBLEMCACHE733 step733")&&index.includes("if(_emblemTex)return _emblemTex"), "emblem texture drawn once and shared, look identical (step 733)");
check(index.includes("SIGNCACHE734 step734")&&index.includes("_signTexCache.get(_k)"), "sign textures cached by text+colours, look identical (step 734)");
check(index.includes("PROCTEXCACHE735 step735")&&index.includes("_procTexCache.get(_k)"), "proc textures cached by kind+repeat+srgb, look identical (step 735)");
check(index.includes("GEOCACHE736 step736")&&index.includes("function _sphGeo")&&index.includes("function _torGeo"), "literal sphere/plane/circle/cone/torus geometries cached, look identical (step 736)");
check(index.includes("GEOCACHE737 step737")&&index.includes("function _boxGeo")&&index.includes("function _capGeo")&&!index.includes("_bgeo.rotateX"), "dot-leading literal geometries cached, blob shadow rotates mesh not shared shape (step 737)");
check(index.includes("GEOCACHE738 step738")&&index.includes("function _octGeo")&&index.includes("function _dodGeo")&&!index.includes("new THREE.OctahedronGeometry(.85)")&&!index.includes("Geometry(8.5,1.1,10,28,Math.PI)"), "last literal geometries cached incl polyhedra and Math.PI forms (step 738)");
check(index.includes("EMBLEMMAT739 step739")&&index.includes("function emblemMat")&&index.includes("emblemMat('dt')")&&index.includes("_cachedGeo('y'")&&!index.includes("new THREE.MeshBasicMaterial({map:emblemTex()"), "shared emblem materials + ico cache key off circle prefix (step 739)");
check(index.includes("GLOWMAT740 step740")&&index.includes("function glowMat")&&index.includes("glowMat(0xfde68a,1)")&&!index.includes("new THREE.MeshBasicMaterial({color:0xfde68a,side")&&!index.includes("new THREE.MeshBasicMaterial({color:0xfde68a})")&&index.includes("new THREE.MeshBasicMaterial({color:0x78716c})"), "shared window/lamp glow materials, mutated desert ring unshared (step 740)");
check(index.includes("ACCENTMAT741 step741")&&index.includes("glowMat(0x2563eb)")&&index.includes("glowMat(0x22c55e)")&&!index.includes("new THREE.MeshBasicMaterial({color:0x2563eb})")&&!index.includes("new THREE.MeshBasicMaterial({color:0xf59e0b})")&&index.includes("new THREE.MeshBasicMaterial({color:0x78716c})"), "shared plain accent materials, mutated desert ring unshared (step 741)");
check(index.includes("PLAINMAT742 step742")&&index.includes("glowMat(0xf8fafc)")&&index.includes("glowMat(0x22ff66)")&&!index.includes("new THREE.MeshBasicMaterial({color:0xf8fafc})")&&!index.includes("new THREE.MeshBasicMaterial({color:0x111827})")&&index.includes("screenMat=new THREE.MeshBasicMaterial({color:0x0ea5e9})")&&index.includes("new THREE.MeshBasicMaterial({color:0xdbeafe})"), "shared remaining plain materials, screen/mirror mats unshared (step 742)");
check(index.includes("STDMAT743 step743")&&index.includes("stdMat(0x38bdf8,.2,0x0369a1,.4)")&&index.includes("stdMat(0x15803d,.8)")&&!index.includes("new THREE.MeshStandardMaterial({color:0x38bdf8,emissive:0x0369a1,emissiveIntensity:.4,roughness:.2})")&&index.includes("beacon.material.emissiveIntensity")&&index.includes("lamp.material.emissiveIntensity"), "shared plain/water standard materials, pulsing beacon/lamp unshared (step 743)");
check(index.includes("STDMAT744 step744")&&index.includes("stdMat2(0xbae6fd,.2,0x0284c7,.5,0,.85)")&&index.includes("stdMat2(0xf59e0b,.35,0xb45309,.55,.4)")&&!index.includes("new THREE.MeshStandardMaterial({color:0xbae6fd,emissive:0x0284c7")&&index.includes("a.ring.material.emissiveIntensity"), "shared jet-glass/gold standard materials, pulsing rings unshared (step 744)");
check(index.includes("STDMAT745 step745")&&index.includes("stdMat2(0xfbbf24,.2,0x92400e,.65,.85)")&&index.includes("stdMat2(0x7e22ce,.45,0x581c87,.5,0)")&&!index.includes("color:0x7e22ce,emissive:0x581c87")&&index.includes("color:0xfff7ed,emissive:0xfacc15,emissiveIntensity:1"), "shared gold/petal standard materials, pulsing lamps unshared (step 745)");
check(index.includes("AREASHARE746 step746")&&index.includes("function farmMat(c,r=.85){return stdMat(c,r)}")&&index.includes("function macedoniaMat(c,r=.85){return stdMat(c,r)}")&&index.includes("blue=indiaMat(0x1e40af,.6).clone()")&&!index.includes("function farmMat(c,r=.85){return new THREE"), "67 area helpers share stdMat cache, India dome blue cloned (step 746)");
check(index.includes("SIGNMAT747 step747")&&index.includes("function signMat(txt,bg,fg,mode)")&&index.includes("signMat(st[0],'#991b1b','#fef2f2','d')")&&!index.includes("MeshBasicMaterial({map:signTex("), "258 sign materials shared via signMat cache (step 747)");
check(index.includes("SHOPSHARE748 step748")&&index.includes("_winShared.shopMat")&&index.includes("_plnGeo(Math.min(d*.92,9),1.5)"), "shopfront glass shared + sign geometry cached in building() (step 748)");
check(index.includes("PLAINSTD749 step749")&&index.includes("stdMat(0xd9a066,.7)")&&index.includes("stdMat(0x111827,1)")&&!index.includes("new THREE.MeshStandardMaterial({color:0xd9a066"), "plain duplicate standard materials via stdMat cache (step 749)");
check(index.includes("LOOPSTD750 step750")&&index.includes("stdMat(seatCols[r%4],.85)")&&index.includes("stdMat2(0x38bdf8,.12,0,0,.35)")&&!index.includes("new THREE.MeshStandardMaterial({color:stallCols"), "loop palette materials via stdMat cache (step 750)");
check(index.includes("PLAINSTD751 step751")&&index.includes("stdMat(0xffffff,.4)")&&index.includes("stdMat2(0x0ea5e9,.12,0,0,.35)")&&!index.includes("new THREE.MeshStandardMaterial({color:0x111827,roughness:.7})"), "plain duplicate materials via stdMat cache (step 751)");
check(!read("codemagic.yaml").includes("IOS_TRIM")&&read("codemagic.yaml").includes("npm run sync:ios"), "Codemagic iOS sync keeps full _4k/_nor/_rough textures, no trim (step 396)");
check(!read("packaging/build-www.js").includes("IOS_TRIM")&&read("packaging/build-www.js").includes("assets-manifest.json")&&read("packaging/build-www.js").includes("fetch-assets.js"), "build-www no trim: full textures bundled or split-manifest download (step 498)");
check(index.includes("no service worker in native app (step 352)"), "native iOS app never registers service worker (step 352)");
check(sw.includes("'./game.html'"), "PWA service worker precaches game.html for offline (step 352)");
check(index.includes("iOS resized texture decode (step 353)")&&index.includes("resizeWidth:maxDim"), "iOS textures decode at target size, no full 2048px bitmap (step 353)");
check(index.includes("iOS texture priority FIFO (step 353)")&&!index.includes("_texQ.unshift"), "iOS texture queue is diffuse-first FIFO, not LIFO (step 353)");
check(index.includes("iOS lifecycle guard (step 354)")&&index.includes("visibilitychange")&&index.includes("pagehide"), "backgrounding saves game and suspends audio (step 354)");
check(index.includes("webglcontextlost")&&index.includes("webglcontextrestored"), "GPU context loss shows notice and re-uploads on restore (step 354)");
check(index.includes("iOS audio on-demand only (step 355)")&&!index.includes("[...pri,...rest]"), "iOS queues only priority audio at startup (step 355)");
check((index.match(/if\(!buf\)\{ensureAudio\(key\);return null\}/g)||[]).length===5, "sample loops request their buffer on first need (step 355)");
check(index.includes("iOS sequential on-demand audio (step 356)")&&index.includes("ensureAudio(k,true)"), "iOS on-demand audio decodes one at a time via queue (step 356)");
check(index.includes("!audioQ.length||document.hidden")&&index.includes("pumpAudioQ()}}"), "audio pump pauses hidden and resumes on visible (step 356)");
check(index.includes("iOS HUD canvas throttle (step 357)")&&index.includes("_mapT+=_mapIv;drawMinimap()"), "iOS minimap throttled to 10Hz (step 357)");
check(index.includes("!S.walking&&S.cam===4")&&index.includes("_mirT+=1;drawMirrors()"), "iOS cabin canvases only in interior cam, mirrors 1Hz outside (step 357)");
check(index.includes("camera temp vectors (step 358)")&&index.includes("_camPos=new THREE.Vector3()"), "camera uses preallocated temp vectors (step 358)");
check(!index.includes("camPos=car.position.clone()")&&!index.includes("look=car.position.clone()"), "no per-frame camera Vector3 clones (step 358)");
check(index.includes("per-frame DOM guard (step 359)")&&index.includes("_cm!==_clockMin")&&index.includes("Math.abs(_wd-_wheelDeg)>.05"), "clock/wheel DOM writes only on change (step 359)");
check(!index.includes("prevPos=car.position.clone()"), "dead per-frame prevPos clone removed (step 359)");
check(index.includes("FPSFIX: 60fps default / 90 option")&&index.includes("fpsSel")&&!index.includes("30fps cap iOS"), "iOS 60/90 fps, no 10/30 caps (Issa request)");
check(index.includes("no idle menu return"), "idle/reload resumes play, no menu return");
check(index.includes("_menuT=0"), "menu throttle timestamp initialised (step 360)");
check(index.includes("interior texture cap (step 361)")&&index.includes("_inTex?384:(_mainTex?1024:768)")&&index.includes("_inTex?192:(_mainTex?768:384)"), "iOS cabin textures decode at half size, world full cap (step 361)");
check(!/asphalt|grass|brick|concrete|paving/.test((index.match(/_inTex=IS_IOS&&\/\^\(([^)]+)\)/)||[])[1]||"x"), "world textures not in the interior cap list (step 361)");
check(index.includes("ANISO8 step708")&&index.includes("IS_IOS?Math.min(a,8):a"), "texAniso capped at 8 on iOS, desktop 8/16 (step 708)");
check(!index.includes("t.anisotropy=8"), "no hardcoded anisotropy 8 left in canvas textures (step 362)");
check(index.includes("gamepad poll gate (step 363)")&&index.includes("S.padName||(_padT-=dt)<=0"), "gamepad poll gated: full rate only when connected, 1Hz discovery (step 363)");
check(index.includes("if(!S.padName)S.padName=gp.id.slice(0,42)"), "discovery probe latches pad name so polling stays full-rate (step 363)");
check(index.includes("cached control refs (step 364)")&&index.includes("_timeSel.value")&&index.includes("_ctlSel.value")&&index.includes("_sensEl.value"), "per-frame control lookups cached once (step 364)");
check(!index.includes("$('timeSel').value==='cycle'")&&!index.includes("+$('sens').value"), "no per-frame getElementById for time/sens in animate (step 364)");
check(index.includes("traffic-light lamp guard (step 365)")&&index.includes("_tlState=''"), "traffic-light lamps written only on state change, first frame paints (step 365)");
check(!index.includes("\n for(const k in trafficLight.lamps)"), "no unconditional per-frame lamp writes (step 365)");
check(index.includes("daylight lighting guard (step 366)")&&index.includes("_lightKey="), "daylight lighting written only on quantized change, first frame paints (step 366)");
check(index.includes("Math.round(dayF*256)"), "daylight guard quantizes dayF and keys weather/lightning (step 366)");
check(index.includes("tire spec hoist (step 367)")&&index.includes("ts=tireSpec()"), "tire spec read once per frame in animate (step 367)");
check(!index.includes("tireSpec().accel")&&!index.includes("tireSpec().grip")&&!index.includes("tireSpec().punct"), "no repeated tireSpec() lookups left in animate physics (step 367)");
check(index.includes("squared proximity (step 368)")&&index.includes("distanceToSquared(gasStation)<169")&&index.includes("distanceToSquared(garage)<196")&&index.includes("distanceToSquared(carWash)<121")&&index.includes("distanceToSquared(paidPark)<144"), "action-button proximity uses squared distances, no per-frame sqrt (step 368)");
check(!index.includes("distanceTo(gasStation)")&&!index.includes("distanceTo(garage)")&&!index.includes("distanceTo(carWash)")&&!index.includes("distanceTo(paidPark)"), "no sqrt proximity checks left for action buttons (step 368)");
check(index.includes("squared thresholds (step 369)")&&index.includes("d2<21.16")&&index.includes("dCar2<49")&&index.includes("cd2<42.25")&&index.includes("pd2>9025"), "traffic/animal/checkpoint/police thresholds use squared distances (step 369)");
check(!index.includes("const d=o.g.position.distanceTo")&&!index.includes("const dCar=a.g.position.distanceTo")&&!index.includes("const cd=car.position.distanceTo")&&!index.includes("const pd=police.position.distanceTo"), "no per-frame sqrt threshold checks left in animate (step 369)");
check(fs.existsSync(path.join(ROOT,"icons/icon-512.png"))&&fs.existsSync(path.join(ROOT,"icons/icon-192.png")), "flat-bottom wheel icon set present (step 370)");
check(index.includes("step 374: action DOM only on change")&&index.includes("setAb(null)"), "action button DOM guard (step 374)");
check(index.split("ab.textContent").length===2, "no unconditional action DOM write (step 374)");
check(index.includes("NETIDLE step609")&&index.includes("net.players.size===0"), "offline net tick skipped on iOS with no socket/players (step 609)");
check(index.includes("LAMPWRITE step610")&&index.includes("_lampWrite(car.userData.trunkLightMat"), "interior lamp writes gated on level change on iOS (step 610)");
check(index.includes("DRVAUDIOGATE step611")&&index.includes("S._drvKey===_dk"), "drive-sound audio writes gated on quantized input change on iOS (step 611)");
check(index.includes("GLOWIDLE step612")&&index.includes("S._fragKey===st.color"), "interior glow ticks skip material writes once settled off on iOS (step 612)");
check(index.includes("POSIDLE step613")&&index.includes("car.userData._trayW===S.trayPos")&&index.includes("car.userData._roofTintW===S.roofTint"), "settled tray/handle/shade/roof-tint ticks skip writes on iOS (step 613)");
check(index.includes("SEATIDLE step614")&&index.includes("car.userData._visorW===S.visorPos")&&index.includes("car.userData._legRestW=moving?undefined:S.legRestPos"), "settled visor/seat ticks skip writes on iOS (step 614)");
check(index.includes("CABINIDLE step615")&&index.includes("car.userData._beltPresW===S.beltPresPos")&&index.includes("car.userData._foldSeatW=moving?undefined:S.foldSeatPos"), "settled cabin ticks skip writes on iOS (step 615)");
check(index.includes("DRIVEIDLE step616")&&index.includes("car.userData._colW=r.moving?undefined:r.pos")&&index.includes("car.userData._revDipW=st.active?undefined:_dk"), "settled drive-position ticks skip writes on iOS (step 616)");
check(index.includes("SETTLEDIDLE step617")&&index.includes("car.userData._bayW=1")&&index.includes("ud._fridgeW=st.cooling?undefined:_frK"), "settled bay/cup/air/fridge/EPB ticks skip writes on iOS (step 617)");
check(index.includes("SETTLEDIDLE step618")&&index.includes("car.userData._kickW=inZone?undefined")&&index.includes("car.userData._beamW=_beamK"), "settled kick/fatigue/exhaust/beam/disc/phone-screen ticks skip writes on iOS (step 618)");
check(index.includes("SETTLEDIDLE2 step619")&&index.includes("car.userData._hbaW=S.beam===2?undefined")&&index.includes("g.userData._sgW=_sgK"), "settled high-beam/SOS/night-vision/radar-dot/street-gate ticks skip writes on iOS (step 619)");
check(index.includes("SETTLEDIDLE3 step620")&&index.includes("car.userData._chgW=_chgK")&&index.includes("ud._seatW=_seatSettled?_seatK:undefined"), "settled charge-ring/rear-map/seat-memory/air-purifier/HUD-off ticks skip writes on iOS (step 620)");
check(index.includes("AUDIOIDLE step621")&&index.includes("S._rgW=_rgK")&&index.includes("S._hillSlopeW=slope"), "settled regen/turbo audio, fog, hill slope and decayed glow skip writes on iOS (step 621)");
check(index.includes("HUDIDLE step622")&&index.includes("car.userData._hudK=_hudK")&&index.includes("lb.userData._lbK=_lbK"), "settled HUD, police lightbar, idle police, starlight and fragrance skip writes on iOS (step 622)");
check(index.includes("SETTLE623 step623")&&index.includes("mat._scColW")&&index.includes("car.userData._whW")&&index.includes("car.userData._aeroW"), "settled seat/wheel colour, flat-ground slope, parked wheels and aero wing skip writes on iOS (step 623)");
check(index.includes("SETTLE624 step624")&&index.includes("dv._smkW")&&index.includes("Math.abs(car.position.z+70)<.65"), "damage smoke, far speed bumps, settled parts and mirror fold skip work on iOS (step 624)");
check(index.includes("BLINK625 step625")&&index.includes("S._gearK")&&index.includes("S.windows[0]||S.windows[1]"), "steady signal blink, window checks and auto gear skip work on iOS (step 625)");
check(index.includes("SETTLE626 step626")&&index.includes("S._radioK")&&index.includes("window.__shEl"), "settled doors, playing radio, sensor HUD lookup and plane orbit skip work on iOS (step 626)");
check(index.includes("SETTLE627 step627")&&index.includes("S._engCar")&&index.includes("S._odoStr")&&index.includes("S._sunX"), "daylight key, playing engine sample, odo HUD string and sun follow skip work on iOS (step 627)");
check(index.includes("SETTLE628 step628")&&index.includes("_timeV")&&index.includes("_ctlV")&&index.includes("_sensV")&&index.includes("S._ccId")&&index.includes("S._tsI"), "cached control values and memoised car/tire lookups skip per-frame DOM/array work on iOS (step 628)");
check(index.includes("SETTLE629 step629")&&index.includes("_tWantMul")&&index.includes("Math.abs(q.lane-_olane)<=4.6"), "traffic weather multiplier once per frame and far-lane gap scan skipped on iOS (step 629)");
check(index.includes("SETTLE630 step630")&&index.includes("_tSigBlink")&&index.includes("_pSw")&&index.includes("_bFlap"), "traffic blink phase once per frame, pedestrian/bird sine reused (step 630)");
check(index.includes("SETTLE631 step631")&&index.includes("_sinH")&&index.includes("_wAbs")&&index.includes("_wSin"), "heading trig once per frame, walk speed/phase reused (step 631)");
check(index.includes("SETTLE632 step632")&&index.includes("_spdKmh0")&&index.includes("_absSpd")&&index.includes("_sensorAbs"), "speed magnitude once per same-frame cluster (step 632)");
check(index.includes("NUMKEY633 step633")&&index.includes("_lightsCar")&&index.includes("_whCar")&&index.includes("_sdTxt"), "numeric per-frame guard keys, no string building (step 633)");
check(index.includes("NUMKEY634 step634")&&index.includes("_hudK2")&&index.includes("_drvWeather")&&index.includes("_gpsKey")&&index.includes("_abTxt"), "numeric per-frame guard keys, GPS text built on change (step 634)");
check(index.includes("CABKEY635 step635")&&index.includes("_cabCar")&&index.includes("COMPTAG635 step635"), "numeric cabin guard key, far companion tag gated (step 635)");
check(index.includes("NUMKEY636 step636")&&index.includes("_foldSeatW2")&&index.includes("_hillKx")&&index.includes("_aeroW2"), "remaining per-frame guard keys numeric (step 636)");
check(index.includes("NUMKEY637 step637")&&index.includes("_frK=S.fridgeOn===false?-1")&&index.includes("_sgK=cur?null:(i<R.i?1:2)"), "last per-frame guard sentinels numeric (step 637)");
check(index.includes("DUPQUERY638 step638")&&index.includes("for(const c of _nearCols)")&&index.includes("const cd2=_ckd2"), "duplicate per-frame collider/checkpoint queries removed (step 638)");
check(index.includes("RAMPPRE639 step639")&&index.includes("const RAMP_PRE=RAMP_SEGS.map")&&index.includes("function groundH("), "ramp ground-height maths precomputed once (step 639)");
check(index.includes("BDREUSE640 step640")&&index.includes("const _bdOut={roll:0,pitch:0,heave:0}")&&index.includes("return _bdOut")&&index.includes("return _springOut"), "body-dynamics/spring results reused, no per-frame allocation (step 640)");
check(index.includes("CABINREUSE641 step641")&&index.includes("return _epbOut")&&index.includes("return _bolsterOut")&&index.includes("return _seatOut")&&index.includes("const _SEAT_P="), "cabin-state results reused, no per-frame allocation (step 641)");
check(index.includes("MIRRORREUSE642 step642")&&index.includes("return _revDipOut")&&index.includes("return _kickOut")&&index.includes("return _colOut")&&index.includes("return _pedalOut")&&index.includes("const _PEDAL_OFF="), "mirror/kick/column/pedal results reused, no per-frame allocation (step 642)");
check(index.includes("SEATREUSE643 step643")&&index.includes("return _foldSeatOut")&&index.includes("return _visorOut")&&index.includes("return _passSeatOut")&&index.includes("return _lumbarOut")&&index.includes("return _headrestOut")&&index.includes("return _legRestOut")&&index.includes("return _rearReclineOut"), "seat/visor step results reused, no per-frame allocation (step 643)");
check(index.includes("WHEELLOOP644 step644")&&index.includes("PADPREV644 step644")&&!index.includes("wheels.every")&&!index.includes("buttons.map"), "wheel loops + padPrev reuse, no per-frame closures (step 644)");
check(index.includes("BUMPLOOP645 step645")&&index.includes("SMOKELOOP645 step645")&&index.includes("POLWHEEL645 step645")&&!index.includes("bumpZ.forEach")&&!index.includes("dv.smoke.forEach"), "bump/smoke/police-wheel plain loops, no per-frame closures (step 645)");
check(index.includes("PARTLOOP646 step646")&&index.includes("DOORLOOP646 step646")&&index.includes("WIPERLOOP646 step646")&&index.includes("WINLOOP646 step646")&&index.includes("SCRATCHLOOP646 step646")&&index.includes("BEAMLOOP646 step646")&&!index.includes("S.winAnim.some")&&!index.includes("ud.doors.forEach")&&!index.includes("ud.wipers.forEach")&&!index.includes("ud.windows3d.forEach")&&!index.includes("dv.scratches.forEach"), "car-parts/windows/scratches/beams plain loops, no per-frame closures (step 646)");
check(index.includes("EXHLOOP647 step647")&&index.includes("EXHIN647 step647")&&index.includes("VAPORFIND647 step647")&&index.includes("VAPORUSER647 step647")&&index.includes("VAPORLOOP647 step647")&&!index.includes("exhFlames.forEach")&&!index.includes("pool.find(")&&!index.includes("pool.forEach"), "exhaust flames/vapor plain loops, reused input/userData, no per-frame closures (step 647)");
check(index.includes("BEAMLOOP648 step648")&&index.includes("BEAMIN648 step648")&&index.includes("BRAKEHEATIN648 step648")&&!index.includes("beams.forEach")&&!index.includes("adaptiveBeam({")&&!index.includes("brakeHeatStep(S.brakeHeat,{"), "beam/brake-heat plain loop, reused inputs, no per-frame closures (step 648)");
check(index.includes("RADARLOOP649 step649")&&index.includes("HARBORLOOP649 step649")&&!index.includes("boats.forEach")&&!index.includes("buoys.forEach"), "radar/harbor plain loops, no per-frame closures (step 649)");
check((index.match(/SAFETYLOOP650 step650/g)||[]).length===3, "AEB/blind-spot/cruise scans plain loops, no per-scan closures (step 650)");
check((index.match(/TICKLOOP651 step651/g)||[]).length===3, "cable cabins/desert flames/camels plain loops, no per-tick closures (step 651)");
check((index.match(/TICKLOOP652 step652/g)||[]).length===3, "turntables/palace guards/dino heads plain loops, no per-tick closures (step 652)");
check((index.match(/TICKLOOP653 step653/g)||[]).length===3, "ocean fish/ski cabins/ski skaters plain loops, no per-tick closures (step 653)");
check((index.match(/TICKLOOP654 step654/g)||[]).length===3, "farm animals/botanical flies/wheat animals plain loops, no per-tick closures (step 654)");
check((index.match(/FRAMELOOP655 step655/g)||[]).length===3, "per-frame peds/birds/animals plain loops, no per-frame closures (step 655)");
check((index.match(/TRAFFICLOOP656 step656/g)||[]).length===1&&index.includes("for(let _qi=0;_qi<traffic.length;_qi++)"), "per-frame traffic AI + gap scan plain loops, no per-frame closures (step 656)");
check((index.match(/PLACESLOOP657 step657/g)||[]).length===1&&index.includes("for(let i=0;i<places.length;i++){const p=places[i]"), "per-frame place signs/rings plain loop, no per-frame closure (step 657)");
check((index.match(/MAPFT658 step658/g)||[]).length===1&&index.includes("_mmG._ft0=_mmG.fillText.bind(_mmG)")&&index.includes("const _ft=g._ft0;g.fillText=_mmWrap"), "minimap bound fillText cached once, no re-bind per draw (step 658)");
check((index.match(/SAFESCAN659 step659/g)||[]).length===2&&!index.includes("traffic.forEach(tc=>scan(tc.g))")&&!index.includes("peds.forEach(pd=>scan(pd.g))"), "safety scans plain loops, no forEach closure per scan (step 659)");
check(index.includes("HBARADAR660 step660")&&!index.includes("radarCams.forEach(rc=>{const _rdx"), "high-beam/radar scans plain loops, no forEach closure per scan (step 660)");
check(index.includes("CULLLOOP661 step661")&&!index.includes("scene.children.forEach(o=>{if(o===car"), "light-cull plain loop, no forEach closure per pass (step 661)");
check(index.includes("CONELOOP662 step662")&&!index.includes("schoolCones.forEach(c=>{if(c.userData.cd")&&!index.includes("schoolCones.forEach(c=>{const u"), "school cone plain loops, no forEach closures per frame (step 662)");
check(index.includes("POISCACHE663 step663")&&!index.includes("mapPois().forEach")&&!index.includes("const pois=GPS_DESTS.map"), "world-map poi list cached and reused, plain loops at callers (step 663)");
check(index.includes("MINIMAPLOOP664 step664")&&!index.includes("houses.forEach(h=>{g.font")&&!index.includes("places.forEach(p=>{g.font")&&!index.includes("festStars.forEach(st=>{if(st.visible){g.font"), "minimap plain loops, no fresh closures per draw (step 664)");
check(index.includes("RACELOOP665 step665")&&!index.includes("R.rivals.filter")&&!index.includes("rv.g.userData.wheels.forEach"), "race plain loops, no filter/sort arrays per frame (step 665)");
check(index.includes("MIRROR1PASS666 step666")&&index.split("mirrorLocal(tc.g.position").length===2, "mirrors one traffic pass, L computed once (step 666)");
check(index.includes("CABSCREEN667 step667")&&!index.includes("colliders.forEach(c=>drawDot")&&!index.includes("traffic.forEach(tc=>{if(tc.g.visible)drawDot"), "cabin screen plain loops, no rot object (step 667)");
check(index.includes("TRAFFICH668 step668")&&!index.includes("q.dir===o.dir")&&!index.includes("(q.g.position.z-o.g.position.z)"), "traffic gap scan hoisted locals (step 668)");
check(index.includes("CABINLOOP669 step669")&&!index.includes("sideShades.forEach")&&!index.includes("mirrors.forEach")&&!index.includes("airbags.forEach")&&!index.includes("seatInserts.forEach")&&!index.includes("trayTables.forEach"), "cabin tick plain loops (step 669)");
check(index.includes("NETLOOP670 step670")&&!index.includes("net.players.forEach(rp=>{if(!rp.seen)")&&!index.includes("net.players.forEach(rp=>{g.fillStyle"), "online player plain iteration (step 670)");
check(index.includes("PARKLOOP671 step671")&&!index.includes("fountainJets.forEach")&&!index.includes("ducks.forEach")&&!index.includes("policeSuv.userData.wheels.forEach")&&!index.includes("dragCar.userData.wheels.forEach"), "park/police/drag plain loops (step 671)");
check(index.includes("ZOOFESTLOOP672 step672")&&!index.includes("streetGates.forEach((g,i)")&&!index.includes("ferris.children.forEach")&&!index.includes("balloons.forEach")&&!index.includes("zooAnimals.forEach")&&!index.includes("a.legs.forEach((leg"), "street/festival/zoo plain loops (step 672)");
check(index.includes("MIRRORPOOL673 step673")&&!index.includes("behind.sort((a,b)=>b.L.v-a.L.v).forEach")&&!index.includes("const behind=[];let blind")&&!index.includes("behind.push({L,col"), "mirror gradient/entry pooling (step 673)");
check(index.includes("FILMPOOL674 step674")&&!index.includes("const drawCar=(x,y,sc,col,pol)")&&!index.includes("[-32,32].forEach")&&!index.includes("const lines=['عيسى: ما حدا"), "cinema film gradient/painter pooling (step 674)");
check(index.includes("CABINDOT675 step675")&&!index.includes("const drawDot=(wx,wz,col,r)"), "cabin-screen dot painter pooling (step 675)");
check(index.includes("CLUSTER676 step676")&&!index.includes("const ev=curCar().electric")&&!index.includes("g.fillText(curCar().name,222,146)"), "cluster single abs/curCar lookup (step 676)");
check(index.includes("MINIMAP677 step677")&&!index.includes("const px=x=>cx+(x-foc.x)*scale")&&!index.includes("g.font='14px Arial';g.fillText('⚡'")&&!index.includes("g.font='17px Arial';g.fillText(S.owned[p.id]"), "minimap shared projectors + hoisted icon fonts (step 677)");
check(index.includes("MINIMAP678 step678")&&!index.includes("const a=ATMS[_ai];g.font='11px Arial'")&&!index.includes("const rv=S.race.rivals[_rvi];g.fillStyle='#ef4444'")&&!index.includes("g.fillStyle='#fff';g.font='bold 10px Arial';g.fillText(rp.name"), "minimap remaining loop fonts/fills hoisted (step 678)");
check(index.includes("REF679 step679")&&index.includes("twin black kidney grille")&&index.includes("red grille stripe")&&index.includes("color:0xf8fafc,top:52"), "reference white 330 black grille + GTI dot decal (step 679)");
check(index.includes("RGBPC680 step680")&&index.includes("three RGB fans")&&index.includes("ركن عيسى"), "Issa RGB PC corner in house bedroom (step 680)");
check(index.includes("HOUSEYARD681 step681")&&index.includes("stone well with posts")&&index.includes("external stairs up the front"), "Issa house yard/well/stairs reference (step 681)");
check(index.includes("RAINHOIST682 step682")&&index.includes("fall/wind/snow checked once per frame"), "rain/snow loop hoisted constants (step 682)");
check(index.includes("MAPCACHE683 step683")&&index.includes("minimap canvas/context/cull wrapper cached once"), "minimap canvas/context cached (step 683)");
check(index.includes("WHEELCACHE684 step684")&&index.includes("steering-wheel element cached once"), "steering-wheel element cached (step 684)");
check(index.includes("SMOKECACHE685 step685")&&index.includes("tire-smoke colour element cached once"), "tire-smoke colour element cached (step 685)");
check(index.includes("SENSORDIST686 step686")&&index.includes("parking-sensor traffic distance computed once"), "parking-sensor traffic distance computed once (step 686)");
check(index.includes("MISSIONDIST687 step687")&&index.includes("active-mission distance squared per frame"), "active-mission distance squared per frame (step 687)");
check(index.includes("RACEDIST688 step688")&&index.includes("race rival bump distance squared per frame"), "race rival bump distance squared per frame (step 688)");
check(index.includes("ISSA330GLB689 step689"), "Issa 330 GLB prepared, logo prims removed (step 689)");
{ const _mp = path.join(ROOT, "assets/models/issa330.glb"); if (fs.existsSync(_mp)) { const _b = fs.readFileSync(_mp); const _j = JSON.parse(_b.subarray(20, 20 + _b.readUInt32LE(12)).toString("utf8")); check(_b.length < 15000000 && !(_j.materials || []).some(m => /logo/i.test(m.name || "")), "issa330.glb under 15MB with no logo materials (step 689)"); } }
check(index.includes("RAWMODELS690 step690"), "raw Golf/moon/mango masters kept out of game dir (step 690)");
{ const _md = path.join(ROOT, "assets/models"); const _glbs = fs.existsSync(_md) ? fs.readdirSync(_md).filter(f => f.endsWith(".glb")) : []; check(_glbs.every(f => f === "issa330.glb" || f === "golf_gti.glb" || f === "moon.glb" || f === "mango_tree.glb"), "only optimized issa330/golf_gti/moon/mango_tree GLBs ship in assets/models, no raw GLBs (step 690-693)"); }
check(index.includes("GOLFGLB691 step691"), "Issa Golf GTI GLB repaired + badge prims removed (step 691)");
{ const _mp = path.join(ROOT, "assets/models/golf_gti.glb"); if (fs.existsSync(_mp)) { const _b = fs.readFileSync(_mp); const _j = JSON.parse(_b.subarray(20, 20 + _b.readUInt32LE(12)).toString("utf8")); check(_b.length < 12000000 && _b.readUInt32LE(8) === _b.length && !(_j.materials || []).some(m => /badge/i.test(m.name || "")), "golf_gti.glb complete, under 12MB, no badge materials (step 691)"); } }
check(index.includes("MOONGLB692 step692"), "Issa moon GLB optimized for iPhone (step 692)");
{ const _mp = path.join(ROOT, "assets/models/moon.glb"); if (fs.existsSync(_mp)) { const _b = fs.readFileSync(_mp); check(_b.length < 2000000 && _b.readUInt32LE(8) === _b.length, "moon.glb complete and under 2MB (step 692)"); } }
check(index.includes("MANGOGLB693 step693"), "Issa mango tree GLB optimized for iPhone (step 693)");
{ const _mp = path.join(ROOT, "assets/models/mango_tree.glb"); if (fs.existsSync(_mp)) { const _b = fs.readFileSync(_mp); check(_b.length < 8000000 && _b.readUInt32LE(8) === _b.length, "mango_tree.glb complete and under 8MB (step 693)"); } }
check(index.includes("GLBLOADER694 step694") && index.includes("function loadIssaModel"), "lazy GLB loader with procedural fallback (step 694)");
check(fs.existsSync(path.join(ROOT, "vendor/addons/loaders/GLTFLoader.js")) && fs.existsSync(path.join(ROOT, "vendor/addons/utils/BufferGeometryUtils.js")), "vendored GLTFLoader + BufferGeometryUtils present (step 694)");
check(index.includes("MOONSKY695 step695") && index.includes("assets/models/moon.glb"), "moon model placed in sky via lazy loader (step 695)");
check(index.includes("MODEL330696 step696") && index.includes("assets/models/issa330.glb"), "330 model placed on player car with procedural fallback (step 696)");
check(index.includes("MODELGOLF697 step697") && index.includes("assets/models/golf_gti.glb"), "Golf model placed on gti2015 with procedural fallback (step 697)");
check(index.includes("MODELWHEEL698 step698") && index.includes("issaModelWheels"), "model wheels spin and steer via car-space pivots (step 698)");
check(index.includes("MANGOTREE699 step699") && index.includes("mango_tree.glb"), "Issa mango tree placed sparse with procedural fallback (step 699)");
check(index.includes("TIDYBUILD700 step700") && index.includes("InstancedMesh(geo,mtl"), "tidy buildings: framed windows four faces instanced (step 700)");
check(index.includes("IOSENV702 step702") && index.includes("PMREMGenerator(renderer)"), "iOS environment lighting after first frame, reflections live (step 702)");
check(index.includes("BLOB703 step703") && index.includes("car.userData.blob"), "iOS contact shadow under player car, no shadow map (step 703)");
check(index.includes("IOSSKY704 step704") && index.includes("scene.background.setHSL"), "iOS sky follows day/night, not fixed night navy (step 704)");
check(index.includes("CLEAR705 step705") && index.includes("weather:'clear',") && index.includes('<option value="clear" selected>') && !index.includes("weather:'rain',"), "first open defaults to clear day, not rain fog (step 705)");
check(index.includes("AA706 step706") && index.includes("antialias:true") && index.includes("powerPreference:'high-performance'") && !index.includes("antialias:!IS_IOS") && !index.includes("low-power"), "iOS antialiasing on, no low-power GPU hint (step 706)");
check(index.includes("HAZE707 step707") && index.includes("fog:.0016") && index.includes("fog:.0032") && index.includes("fog:.02") && !index.includes("fog:.0028") && !index.includes("IS_IOS?.0038"), "clear-day haze lightened, fog weather kept (step 707)");
check(cm.split("decode-models.js").length===3 && read("packaging/decode-models.js").includes("MODELPACK701 step701") && JSON.parse(read("packaging/models/manifest.json"))["issa330.glb"].parts>=1, "model pack: GLB text chunks decoded in both Codemagic workflows (step 701)");
check(cm.includes("PREFLIGHT_SPLIT=1 node packaging/preflight.js"), "native split workflow runs preflight gate before assembling IPA (step 608)");
check(index.includes("CINEMABEAM step607")&&index.includes("S._projBeamOn!==_pb"), "cinema beam visibility written only on change on iOS (step 607)");
check(index.includes("AIRBAGIDLE step606")&&index.includes("(S.airbagT||0)<=0"), "airbag hidden-bag idle skipped on iOS with no deployment (step 606)");
check(index.includes("STADIUMIDLE step605")&&index.includes("ballVel.x===0&&ballVel.z===0"), "stadium stationary-ball idle skipped on iOS far away (step 605)");
check(index.includes("SHOWROOMIDLE step604")&&index.includes("S.testDrive||(Math.abs(car.position.x-SHOWROOM.x)<170"), "showroom turntable idle skipped on iOS far away with no test drive (step 604)");
check(index.includes("SCHOOLIDLE step603")&&index.includes("!S.school&&(Math.abs(car.position.x-SCHOOL.x)>=170"), "driving-school idle skipped on iOS far away with no session (step 603)");
check(index.includes("POLICEIDLE step602")&&index.includes("spikeT=Math.min(spikeT-dt,14)"), "police heli/SUV/spike idle skipped on iOS with no chase (step 602)");
check(index.includes("LICENSESCAN step601")&&index.includes("S._licAcc"), "license timers ~2Hz on iOS with accumulated dt (step 601)");
check(index.includes("FATIGUESCAN step600")&&index.includes("S._fatigueAcc"), "driver-attention check ~4Hz on iOS with accumulated dt (step 600)");
check(index.includes("AUTOLIGHTSCAN step599")&&index.includes("S._autoLightAcc"), "auto beam/wipers decision ~4Hz on iOS, wiper phase every frame (step 599)");
check(index.includes("LANESCAN step598")&&index.includes("S._laneAcc"), "highway lane check ~15Hz on iOS with accumulated dt, warn/correction unchanged (step 598)");
check(index.includes("RADARSCAN step597")&&index.includes("S._radarAcc"), "radar cameras scanned ~15Hz on iOS with accumulated dt, warn/fine unchanged (step 597)");
check(index.includes("ISASCAN step596")&&index.includes("S._isaAcc"), "speed-sign scan throttled on iOS, warn+limiter every frame from cache (step 596)");
check(index.includes("TPMSSCAN step595")&&index.includes("S._tpmsAcc"), "tire-pressure check throttled on iOS, flat change immediate (step 595)");
check(index.includes("AEBSCAN step594")&&index.includes("S._aebAcc"), "emergency-brake traffic scan throttled on iOS, braking cached (step 594)");
check(index.includes("NVSCAN step593")&&index.includes("S._nvAcc"), "night-vision ped scan throttled on iOS, warning cached (step 593)");
check(index.includes("HBASCAN step592")&&index.includes("S._hbaAcc"), "auto high-beam scan throttled on iOS, beam cached (step 592)");
check(index.includes("RCTASCAN step591")&&index.includes("S._rctaAcc"), "rear cross-traffic scan throttled on iOS, auto-brake cached (step 591)");
check(index.includes("ACCSCAN step590")&&index.includes("S._accAcc"), "adaptive-cruise scan throttled on iOS, braking cached (step 590)");
check(index.includes("BSMSCAN step589")&&index.includes("S._bsmAcc"), "blind-spot scan throttled on iOS, glow cached (step 589)");
check(index.includes("EXITSCAN step588")&&index.includes("S._exitAcc"), "ambient exit scan throttled on iOS, door guard instant (step 588)");
check(index.includes("AEBIDLE step587")&&index.includes("S._aebSkip"), "AEB traffic scan skipped while it cannot act (step 587)");
check(index.includes("SLOWTICK step586")&&index.includes("S._slowAcc"), "iOS non-driving place/job ticks every 3rd frame (step 586)");
check(index.includes("MATGATE step585")&&index.includes("damperBandMat._k"), "iOS steady damper/arb materials not rewritten every frame (step 585)");
check(index.includes("MAPIDLE step584")&&index.includes("_mapIv"), "iOS minimap redraws slower while parked (step 584)");
check(index.includes("CABINGATE step583")&&index.includes("_cabSettle"), "iOS settled cabin controls not rewritten every frame (step 583)");
check(index.includes("AUDIOGATE step582")&&index.includes("_audioKey"), "iOS engine-audio params quantized, written only on audible change (step 582)");
check(index.includes("LIGHTSGATE step581")&&index.includes("_lightsKey"), "iOS steady car lamps/beams not rewritten every frame (step 581)");
check(index.includes("PARTSGATE step580")&&index.includes("_partsMoving")&&index.includes("_mirCar"), "iOS settled car parts/wipers/windows/mirrors not rewritten every frame (step 580)");
check(index.includes("FARANIM3 step579")&&(index.match(/_animNear\(/g)||[]).length>=72, "iOS treasure/farm/cable/desert animations gated within 120m (step 579)");
check(index.includes("FARANIM2 step578")&&(index.match(/_animNear\(/g)||[]).length>=67, "iOS older place animations gated within 120m, 10 places (step 578)");
check(index.includes("FARANIM step577")&&(index.match(/_animNear\(/g)||[]).length>=51, "iOS far-area animations gated within 120m, 51 areas (step 577)");
check(index.includes("RECFPSTXT step576"), "recording+fps text written only on change on iOS (step 576)");
check(index.includes("PLANECABLETXT step575"), "plane+cable zone text written only on change on iOS (step 575)");
check(index.includes("DRAGTXT step574"), "drag zone text written only on change on iOS (step 574)");
check(index.includes("HUDPERFIELD step573")&&index.includes("paintHud("), "HUD DOM guard (step 375)");
check(!index.includes("$('speed').textContent")&&!index.includes("$('rpmfill').style.width"), "no unconditional HUD DOM write (step 375)");
check(index.includes("step 376: squared road checks")&&index.includes("orDist2<2116"), "squared road checks (step 376)");
check(!index.includes("Math.hypot(car.position.x-ph.x")&&!index.includes("Math.hypot(car.position.x-m.x"), "no per-frame road hypot (step 376)");
check(index.includes("step 377: squared radar check")&&index.includes("nd2<8100"), "squared radar check (step 377)");
check(!index.includes("Math.hypot(car.position.x-rc.x")&&!index.includes("Math.hypot(car.position.x-u.x"), "no per-frame radar/cone hypot (step 377)");
check(index.includes("step 378: squared chase checks")&&index.includes("d2<21.16")&&index.includes("d2>22500"), "squared chase/spike checks (step 378)");
check(!index.includes("Math.hypot(gx-policeSuv")&&!index.includes("Math.hypot(car.position.x-spikeStrip")&&!index.includes("Math.hypot(car.position.x-companion"), "no per-frame chase hypot (step 378)");
check(index.includes("step 379: squared reject before sqrt")&&index.includes("d2>1764"), "squared cabin-screen reject (step 379)");
check(!index.includes("Math.hypot(nx-a.home.x")&&!index.includes("Math.hypot(foc.x-b.g.position.x"), "no farm hypot (step 379)");
check(index.includes("step 380: squared pickup checks")&&index.includes("near2(foc.x,foc.z,st.position.x,st.position.z,11.56)"), "squared pickup checks (step 380)");
check(!index.includes("Math.hypot(foc.x-st.position.x")&&!index.includes("Math.hypot(f.x-sp.x,f.z-sp.z)<4.2")&&!index.includes("Math.hypot(foc.x-fl[0]")&&!index.includes("Math.hypot(foc.x-rg[0]")&&!index.includes("Math.hypot(foc.x-gt[0]"), "no pickup hypot (step 380)");
check(index.includes("step 381: squared job-spot checks")&&index.includes("near2(foc.x,foc.z,sp[0],sp[1],20.25)"), "squared job-spot checks (step 381)");
check(!index.includes("Math.hypot(foc.x-sp[0],foc.z-sp[1])<4.5"), "no job-spot hypot (step 381)");
check(index.includes("step 382: squared zone arrival checks"), "squared zone arrival checks (step 382)");
check(!/Math\.hypot\(foc\.x-[A-Z_]+\.x,foc\.z-[A-Z_]+\.z\)</.test(index), "no zone arrival hypot (step 382)");
check(index.includes("step 383: squared gate/boarding checks"), "squared gate/boarding checks (step 383)");
check(!index.includes("Math.hypot(car.position.x-g.x")&&!index.includes("Math.hypot(boatMesh.position.x-gt.x")&&!index.includes("Math.hypot(planeMesh.position.x-r.x")&&!index.includes("Math.hypot(player.position.x-CABLE"), "no gate/boarding hypot (step 383)");
check(index.includes("step 384: squared ground/animal/ball checks")&&index.includes("hx*hx+hz*hz>289")&&index.includes("bv2<.0036"), "squared ground/animal/ball checks (step 384)");
check(!index.includes("Math.hypot(x-px,z-pz)")&&!index.includes("Math.hypot(hx,hz)")&&!index.includes("Math.hypot(ballVel.x")&&!index.includes("Math.hypot(car.position.x-PASS_HOME.x"), "no ground/animal/ball hypot (step 384)");
check(index.includes("step 385: squared nearest search")&&index.includes("bd2<900")&&index.includes("d:Math.sqrt(bd2)"), "squared nearest search (step 385)");
check(!index.includes("Math.hypot(f.x-sp.x")&&!index.includes("Math.hypot(x-sl.x")&&!index.includes("Math.hypot(m.px(p.x)-mx"), "no nearest-search hypot (step 385)");
check(index.includes("step 386: head-index texture queue")&&index.includes("_texQHiHead<_texQHi.length")&&index.includes("_texQHead>=_texQ.length"), "head-index texture queue (step 386)");
check(!index.includes("_texQHi.shift()")&&!index.includes("_texQ.shift()"), "no texture-queue shift (step 386)");
check(index.includes("step 387: gameplay timers idle")&&index.includes("if(S.started&&!document.hidden)fn(...a)"), "gameplay timers gated on started+visible (step 387)");
check(index.indexOf("step 387")<index.indexOf("setInterval(champCheck"), "timer gate installed before first gameplay timer (step 387)");
check(index.includes("step 388: static .panel list cached")&&(index.match(/querySelectorAll\(\'\.panel\'\)/g)||[]).length===1, "panel list queried once and cached (step 388)");
check((index.match(/_panels\.forEach/g)||[]).length>=90, "panel hide-all sites reuse cached list (step 388)");
check(index.includes("step 389: $ lookup cached")&&index.includes("e.isConnected"), "element lookup cached with connected guard (step 389)");
check((index.match(/getElementById\(id\)/g)||[]).length===1, "single getElementById inside cached $ (step 389)");
check(index.includes("step 390: resize coalesced")&&index.includes("_rsPend"), "resize coalesced with unchanged-size guard (step 390)");
check((index.match(/renderer\.setSize\(/g)||[]).length===2, "setSize only at init and coalesced resize (step 390)");
check(index.includes("step 391: pedal rect measured once")&&index.includes("_pr=el.getBoundingClientRect()"), "pedal rect cached per press (step 391)");
check(!index.includes("const set=e=>{const r=el.getBoundingClientRect()"), "no per-move pedal layout read (step 391)");
check(index.includes("step 392: zone recomputed 4x/sec")&&index.includes("(_zoneT-=dt)<=0){_zoneT=.25;"), "zone label throttled to 4Hz (step 392)");
check(index.includes("step 393: finish table built once")&&index.includes("const PAINT_FINISHES=")&&!index.includes("const F={metal:"), "paint finish table hoisted out of per-frame call (step 393)");
check(index.includes("step 394: driving-state results reused")&&index.includes("const _tvOut=")&&index.includes("const _aeroOut=")&&index.includes("const _rsOut=")&&index.includes("const _dampOut=")&&index.includes("const _arbOut="), "driving-state result objects reused per frame (step 394)");
check(index.includes("step 395: exhaust/beam results reused")&&index.includes("const _exhOut=")&&index.includes("const _beamOut="), "exhaust/beam result objects reused per frame (step 395)");
check(index.includes("step 373: action focus once")&&index.includes("near2(fx,fz,BANK.x,BANK.z,256)"), "action zones light scan (step 373)");
check(!index.includes("Math.hypot((S.walking?player.position.x:car.position.x)"), "no unconditional action hypot (step 373)");
check(index.includes("step 372: squared near check")&&index.includes("step 372: zone DOM only on change"), "zone label light scan+HUD (step 372)");
check(!index.includes("Math.hypot(car.position.x-ZOO.x"), "no unconditional zone hypot (step 372)");
check(index.includes("step 371: squared pre-check")&&index.includes("step 371: DOM only on change"), "parking sensor light scan+HUD (step 371)");
check(!index.includes("if(o.g.visible)sensorD=Math.min"), "no unconditional sensor sqrt (step 371)");

check(index.includes("step 397: deferred world builds")&&index.includes("requestAnimationFrame(_runPendingBuilds)")&&(index.match(/_deferBuild\(build/g)||[]).length===228, "228 area builder entries deferred until scene exists, chunked after first frame (step 397)");
check(!/(?<![\w.])buildTreasure\(\);/.test(index)&&!/(?<![\w.])buildMacedonia\(\);/.test(index), "no top-level builder call before scene exists (step 397)");

check(index.includes('id="greeceBtn"')&&index.includes('id="greeceStats"'), "greece challenge button+stats exist for buildUI wiring (step 398)");
const _htmlIds=new Set([...index.matchAll(/id="([^"]+)"/g)].map(m=>m[1]));
const _unguardedMissing=[...new Set([...index.matchAll(/\$\('([^']+)'\)\./g)].map(m=>m[1]).filter(id=>!_htmlIds.has(id)))];
check(_unguardedMissing.length===0, `every unguarded $('id') exists in HTML, missing: ${_unguardedMissing.join(",")||"none"} (step 398)`);

check((index.match(/const det=/g)||[]).length===1&&index.indexOf("const det=")<index.indexOf("const creaseMat="), "det declared once before first use in makeCar, no TDZ opening throw (step 399)");

check(index.indexOf("mirrorGlassMat=null")<index.indexOf("mirrorGlassMat=mirrorGlassMat||"), "interior vars declared before first use in makeCar (step 399)");

check(index.includes("step 399d")&&index.indexOf("function groundH(")<index.indexOf("function init(){")&&index.indexOf("function policePlusTick(")<index.indexOf("function init(){"), "cat/groundH/policePlusTick reachable from animate, not trapped in init (step 399)");

check(index.indexOf("if(!plateTex)drawPlate()")>-1&&index.indexOf("if(!plateTex)drawPlate()")<index.indexOf("map:plateTex"), "plate/body/flag textures drawn before first car, no map:undefined white rectangles (step 400)");

check(index.indexOf("step 401:")>-1&&index.indexOf("step 401:")<index.indexOf('<script type="module">'), "early error banner before module, no silent black screen (step 401)");

check(index.includes("step 402: one decode at a time")&&index.includes("window._texBootUntil=performance.now()+20000"), "opening texture decode pacing on iOS, no trim (step 402)");

check(index.includes("_pendingBuilds.push(buildCinema,buildZooGrounds,...ZOO_ENCS.map")&&!index.includes("buildCinema();buildZoo();buildUI()"), "cinema zoo deferred opening, not sync in init (step 403)");

check(index.includes("setTimeout(loadAudioAssets,8000)")&&!index.includes("radioGain.connect(AC.destination);loadAudioAssets()"), "ios audio decode deferred opening, not in initAudio (step 404)");

check(index.includes("_pendingBuilds.push(_mkHwy)")&&index.includes("_pendingBuilds.push(_mkCity)")&&index.includes("if(IS_IOS)applyDensity()"), "ios traffic cars deferred opening, density re-applied per car (step 405)");

check(index.includes("_pendingBuilds.push(_buildMall)")&&index.includes("_pendingBuilds.push(_buildPark)")&&index.includes("_pendingBuilds.push(_buildSchoolCore,_buildSchoolConesCars,_buildSchoolInstructor)"), "ios mall park school deferred opening, progressive after first frame (step 406)");

check(index.includes("_pendingBuilds.push(_buildBackdropCore,_buildBeach,_buildAirport)"), "ios backdrop airport deferred opening, progressive after first frame (step 407)");

check(index.includes("_pendingBuilds.push(_buildStadiumPitch,_buildStadiumStands,_buildStadiumLightsBall,_buildMarkers,_buildFestivalCore,_buildFestivalLightsBalloons,_buildFestivalStageWheel)"), "ios stadium festival deferred opening, progressive after first frame (step 408)");

check(index.includes("_pendingBuilds.push(_buildHighwayCore,_buildRoughRoad,_buildNorthBridge)")&&index.includes("_pendingBuilds.push(_buildMarket,_buildBank,_buildShowroom)")&&index.includes("_pendingBuilds.push(_buildRestCore,_buildRestTerraceFuel,_buildRestTrucksBridge,_buildRadarsStation,_buildHarborCore,_buildHarborLighthouse,_buildHarborBoatsMarket)"), "ios highway east districts deferred opening, progressive after first frame (step 409)");

check(index.includes("_pendingBuilds.push(_buildAnimals,_buildOffroadCore,_buildOffroadCourse)"), "ios animals offroad deferred opening, progressive after first frame (step 410)");

check(index.includes("_pendingBuilds.push(_buildPoliceHeli,_buildSpikeSuv,_buildCheckpoint)"), "ios police extras deferred opening, progressive after first frame (step 411)");

check(index.includes("_pendingBuilds.push(_buildPedsBirds)"), "ios peds birds deferred opening, progressive after first frame (step 412)");

check(index.includes("step 424: one tree row per queue entry")&&index.includes("_treeBand(60,132)")&&index.includes("step 424: one pole per queue entry")&&index.includes("_poleBand(60,144)"), "ios far trees poles deferred opening, near spawn synchronous (step 413)");

check(index.includes("z>=85&&z<=105")&&index.includes("(IS_IOS?[16,17]")&&index.includes("step 424: one house per queue entry"), "ios far shops houses deferred opening, near spawn synchronous (step 414)");

check(index.includes("_pendingBuilds.push(_buildServices)"), "ios city services deferred opening (step 415)");

check(index.includes("_pendingBuilds.push(_buildCrossPuddles)"), "ios far road markings deferred opening (step 416)");

check(index.includes("_pendingBuilds.push(_buildPolice)"), "ios main police car deferred opening (step 417)");

check(index.includes("_pendingBuilds.push(_buildMosque)"), "ios mosque deferred opening (step 418)");
check(index.includes("_pendingBuilds.push(()=>_bump(-70))"), "ios far speed bump deferred opening (step 418)");

check(index.includes("_pendingBuilds.push(_buildChurch)"), "ios church deferred opening (step 419)");
check(index.includes("_pendingBuilds.push(_buildTrafficLight)"), "ios traffic light deferred opening (step 419)");

check(index.includes("step 420: outer near-spawn shop rows"), "ios outer shops deferred opening (step 420)");
check(index.includes("step 420: outer near-spawn houses"), "ios outer houses deferred opening (step 420)");

check(index.includes("step 421: MAT.forest has no readers"), "ios far material maps deferred opening (step 421)");
check(index.includes("step 421: far-area material maps upgrade"), "ios far material upgrade chunk (step 421)");

check(index.includes("step 422: iOS closest trees/lights synchronous"), "ios closest tree pole bands opening (step 422)");
check(index.includes("step 422: iOS closest poles synchronous"), "ios closest poles opening (step 422)");

check(index.includes("step 423: iOS first frame paints before progressive area builds"), "ios first frame before pending builds opening (step 423)");

check(index.includes("step 424: one house per queue entry")&&index.includes("step 424: one shop row per queue entry")&&index.includes("step 424: one pole per queue entry"), "ios grouped pending builds split opening (step 424)");

check(index.includes("_pendingBuilds.push(_buildRestCore,_buildRestTerraceFuel,_buildRestTrucksBridge,_buildRadarsStation,_buildHarborCore,_buildHarborLighthouse,_buildHarborBoatsMarket)")&&!index.includes("_buildRestHarbor"), "ios rest radars harbor split opening (step 425)");

check(index.includes("_pendingBuilds.push(_buildStadiumPitch,_buildStadiumStands,_buildStadiumLightsBall,_buildMarkers,_buildFestivalCore,_buildFestivalLightsBalloons,_buildFestivalStageWheel)")&&!index.includes("_buildStadiumFest"), "ios stadium markers festival split opening (step 426)");

check(index.includes("_pendingBuilds.push(_buildMarket,_buildBank,_buildShowroom)")&&!index.includes("_buildEastDistricts"), "ios market bank showroom split opening (step 427)");

check(index.includes("_pendingBuilds.push(_buildHighwayCore,_buildRoughRoad,_buildNorthBridge)")&&!index.includes("_pendingBuilds.push(_buildHighway)"), "ios highway rough road north bridge split opening (step 428)");

check(index.includes("_pendingBuilds.push(_buildRestCore,_buildRestTerraceFuel,_buildRestTrucksBridge,_buildRadarsStation,_buildHarborCore,_buildHarborLighthouse,_buildHarborBoatsMarket)"), "ios rest core terrace fuel trucks bridge split opening (step 429)");

check(index.includes("_pendingBuilds.push(_buildStadiumPitch,_buildStadiumStands,_buildStadiumLightsBall,_buildMarkers,_buildFestivalCore,_buildFestivalLightsBalloons,_buildFestivalStageWheel)"), "ios festival core lights balloons stage wheel split opening (step 430)");

check(index.includes("_pendingBuilds.push(_buildPoliceHeli,_buildSpikeSuv,_buildCheckpoint)"), "ios police heli spike suv checkpoint split opening (step 431)");

check(index.includes("_pendingBuilds.push(_buildAnimals,_buildOffroadCore,_buildOffroadCourse)"), "ios animals offroad core course split opening (step 432)");

check(index.includes("_pendingBuilds.push(_buildSchoolCore,_buildSchoolConesCars,_buildSchoolInstructor)"), "ios school core cones instructor split opening (step 433)");

check(index.includes("_pendingBuilds.push(_buildRestCore,_buildRestTerraceFuel,_buildRestTrucksBridge,_buildRadarsStation,_buildHarborCore,_buildHarborLighthouse,_buildHarborBoatsMarket)"), "ios harbor core lighthouse boats market split opening (step 434)");

check(index.includes("_pendingBuilds.push(_buildBackdropCore,_buildBeach,_buildAirport)"), "ios backdrop core beach airport split opening (step 435)");

check(index.includes("_pendingBuilds.push(_buildStadiumPitch,_buildStadiumStands,_buildStadiumLightsBall,_buildMarkers"), "ios stadium pitch stands lights ball split opening (step 436)");

check(index.includes("_pendingBuilds.push(buildCinema,buildZooGrounds,...ZOO_ENCS.map")&&index.includes("function buildZooEnclosure(kind,label,bg,i)"), "ios zoo grounds enclosure trees split opening (step 437)");

check(index.includes("setTimeout(step,IS_IOS?140:0)"), "ios pending build breather opening (step 438)");

check(index.includes("_deferBuild(buildSirkCore);_deferBuild(buildSirkActsCore);_deferBuild(buildSirkActsMid);_deferBuild(buildSirkActsYard);_deferBuild(buildSirkFair)")&&index.includes("function buildSirkCore(){")&&index.includes("function buildSirkActsCore(){")&&index.includes("function buildSirkFair(){")&&!index.includes("function buildSirk(){"), "circus split pending entries opening (step 439, acts re-split step 505)");

check(index.includes("_deferBuild(buildMontenegroCore);_deferBuild(buildMontenegroTowers);_deferBuild(buildMontenegroTown)")&&index.includes("function buildMontenegroCore(){")&&index.includes("function buildMontenegroTowers(){")&&index.includes("function buildMontenegroTown(){")&&!index.includes("function buildMontenegro(){"), "Montenegro split pending entries opening (step 440)");

check(index.includes("_deferBuild(buildMacedoniaCore);_deferBuild(buildMacedoniaTowers);_deferBuild(buildMacedoniaTown)")&&index.includes("function buildMacedoniaCore(){")&&index.includes("function buildMacedoniaTowers(){")&&index.includes("function buildMacedoniaTown(){")&&!index.includes("function buildMacedonia(){"), "Macedonia split pending entries opening (step 441)");

check(index.includes("_deferBuild(buildBulgariaCore);_deferBuild(buildBulgariaTowers);_deferBuild(buildBulgariaTown)")&&index.includes("function buildBulgariaCore(){")&&index.includes("function buildBulgariaTowers(){")&&index.includes("function buildBulgariaTown(){")&&!index.includes("function buildBulgaria(){"), "Bulgaria split pending entries opening (step 442)");

check(index.includes("_deferBuild(buildCroatiaCore);_deferBuild(buildCroatiaTowers);_deferBuild(buildCroatiaTown);_deferBuild(buildCroatiaTrees);_deferBuild(buildCroatiaKiosks)")&&index.includes("function buildCroatiaCore(){")&&index.includes("function buildCroatiaTowers(){")&&index.includes("function buildCroatiaTown(){")&&!index.includes("function buildCroatia(){"), "Croatia split pending entries opening (step 443)");

check(index.includes("_deferBuild(buildBritainCore);_deferBuild(buildBritainTowers);_deferBuild(buildBritainTown)")&&index.includes("function buildBritainCore(){")&&index.includes("function buildBritainTowers(){")&&index.includes("function buildBritainTown(){")&&!index.includes("function buildBritain(){"), "Britain split pending entries opening (step 444)");

check(index.includes("_deferBuild(buildRomaniaCore);_deferBuild(buildRomaniaTowers);_deferBuild(buildRomaniaTown);_deferBuild(buildRomaniaTrees);_deferBuild(buildRomaniaKiosks)")&&index.includes("function buildRomaniaCore(){")&&index.includes("function buildRomaniaTowers(){")&&index.includes("function buildRomaniaTown(){")&&!index.includes("function buildRomania(){"), "Romania split pending entries opening (step 445)");

check(index.includes("_deferBuild(buildHungaryCore);_deferBuild(buildHungaryTowers);_deferBuild(buildHungaryTown);_deferBuild(buildHungaryTrees);_deferBuild(buildHungaryKiosks)")&&index.includes("function buildHungaryCore(){")&&index.includes("function buildHungaryTowers(){")&&index.includes("function buildHungaryTown(){")&&!index.includes("function buildHungary(){"), "Hungary split pending entries opening (step 446)");

check(index.includes("_deferBuild(buildAlbaniaCore);_deferBuild(buildAlbaniaTowers);_deferBuild(buildAlbaniaTown)")&&index.includes("function buildAlbaniaCore(){")&&index.includes("function buildAlbaniaTowers(){")&&index.includes("function buildAlbaniaTown(){")&&!index.includes("function buildAlbania(){"), "Albania split pending entries opening (step 447)");

check(index.includes("_deferBuild(buildSerbiaCore);_deferBuild(buildSerbiaTowers);_deferBuild(buildSerbiaTown)")&&index.includes("function buildSerbiaCore(){")&&index.includes("function buildSerbiaTowers(){")&&index.includes("function buildSerbiaTown(){")&&!index.includes("function buildSerbia(){"), "Serbia split pending entries opening (step 448)");

check(index.includes("_deferBuild(buildSlovakCore);_deferBuild(buildSlovakTowers);_deferBuild(buildSlovakTown)")&&index.includes("function buildSlovakCore(){")&&index.includes("function buildSlovakTowers(){")&&index.includes("function buildSlovakTown(){")&&!index.includes("function buildSlovak(){"), "Slovak split pending entries opening (step 449)");

check(index.includes("_deferBuild(buildBosniaCore);_deferBuild(buildBosniaTowers);_deferBuild(buildBosniaTown)")&&index.includes("function buildBosniaCore(){")&&index.includes("function buildBosniaTowers(){")&&index.includes("function buildBosniaTown(){")&&!index.includes("function buildBosnia(){"), "Bosnia split pending entries opening (step 450)");

check(index.includes("_deferBuild(buildPolandCore);_deferBuild(buildPolandTowers);_deferBuild(buildPolandTown)")&&index.includes("function buildPolandCore(){")&&index.includes("function buildPolandTowers(){")&&index.includes("function buildPolandTown(){")&&!index.includes("function buildPoland(){"), "Poland split pending entries opening (step 451)");

check(index.includes("_deferBuild(buildFunfairCore);_deferBuild(buildFunfairRides);_deferBuild(buildFunfairArena)")&&index.includes("function buildFunfairCore(){")&&index.includes("function buildFunfairRides(){")&&index.includes("function buildFunfairArena(){")&&!index.includes("function buildFunfair(){"), "Funfair split pending entries opening (step 452)");

check(index.includes("_deferBuild(buildCzechCore);_deferBuild(buildCzechPlaza);_deferBuild(buildCzechStalls)")&&index.includes("function buildCzechCore(){")&&index.includes("function buildCzechPlaza(){")&&index.includes("function buildCzechStalls(){")&&!index.includes("function buildCzech(){"), "Czech split pending entries opening (step 453)");

check(index.includes("_deferBuild(buildSpainCore);_deferBuild(buildSpainPalace);_deferBuild(buildSpainStalls)")&&index.includes("function buildSpainCore(){")&&index.includes("function buildSpainPalace(){")&&index.includes("function buildSpainStalls(){")&&!index.includes("function buildSpain(){"), "Spain split pending entries opening (step 454)");

check(index.includes("_deferBuild(buildSpcityCore);_deferBuild(buildSpcityDomes);_deferBuild(buildSpcityRocks)")&&index.includes("function buildSpcityCore(){")&&index.includes("function buildSpcityDomes(){")&&index.includes("function buildSpcityRocks(){")&&!index.includes("function buildSpcity(){"), "Spcity split pending entries opening (step 455)");

check(index.includes("_deferBuild(buildRobotCore);_deferBuild(buildRobotFactory);_deferBuild(buildRobotYard)")&&index.includes("function buildRobotCore(){")&&index.includes("function buildRobotFactory(){")&&index.includes("function buildRobotYard(){")&&!index.includes("function buildRobot(){"), "Robot split pending entries opening (step 456)");

check(index.includes("_deferBuild(buildMusiqCore);_deferBuild(buildMusiqStage);_deferBuild(buildMusiqYard)")&&index.includes("function buildMusiqCore(){")&&index.includes("function buildMusiqStage(){")&&index.includes("function buildMusiqYard(){")&&!index.includes("function buildMusiq(){"), "Musiq split pending entries opening (step 457)");

check(index.includes("_deferBuild(buildJalidCore);_deferBuild(buildJalidLake);_deferBuild(buildJalidYard)")&&index.includes("function buildJalidCore(){")&&index.includes("function buildJalidLake(){")&&index.includes("function buildJalidYard(){")&&!index.includes("function buildJalid(){"), "Jalid split pending entries opening (step 458)");

check(index.includes("_deferBuild(buildOasisCore);_deferBuild(buildOasisPond);_deferBuild(buildOasisYard);_deferBuild(buildOasisYardMid);_deferBuild(buildOasisYardEnd)")&&index.includes("function buildOasisCore(){")&&index.includes("function buildOasisPond(){")&&index.includes("function buildOasisYard(){")&&!index.includes("function buildOasis(){"), "Oasis yard re-split pending entries opening (step 506)");

check(index.includes("_deferBuild(buildFinlandCore);_deferBuild(buildFinlandPlaza);_deferBuild(buildFinlandYard)")&&index.includes("function buildFinlandCore(){")&&index.includes("function buildFinlandPlaza(){")&&index.includes("function buildFinlandYard(){")&&!index.includes("function buildFinland(){"), "Finland split pending entries opening (step 460)");

check(index.includes("_deferBuild(buildIcelandCore);_deferBuild(buildIcelandPlaza);_deferBuild(buildIcelandYard)")&&index.includes("function buildIcelandCore(){")&&index.includes("function buildIcelandPlaza(){")&&index.includes("function buildIcelandYard(){")&&!index.includes("function buildIceland(){"), "Iceland split pending entries opening (step 461)");

check(index.includes("_deferBuild(buildDenmarkCore);_deferBuild(buildDenmarkPlaza);_deferBuild(buildDenmarkYard)")&&index.includes("function buildDenmarkCore(){")&&index.includes("function buildDenmarkPlaza(){")&&index.includes("function buildDenmarkYard(){")&&!index.includes("function buildDenmark(){"), "Denmark split pending entries opening (step 462)");

check(index.includes("_deferBuild(buildIrelandCore);_deferBuild(buildIrelandPlaza);_deferBuild(buildIrelandYard)")&&index.includes("function buildIrelandCore(){")&&index.includes("function buildIrelandPlaza(){")&&index.includes("function buildIrelandYard(){")&&!index.includes("function buildIreland(){"), "Ireland split pending entries opening (step 463)");

check(index.includes("_deferBuild(buildNorwayCore);_deferBuild(buildNorwayPlaza);_deferBuild(buildNorwayYard)")&&index.includes("function buildNorwayCore(){")&&index.includes("function buildNorwayPlaza(){")&&index.includes("function buildNorwayYard(){")&&!index.includes("function buildNorway(){"), "Norway split pending entries opening (step 464)");

check(index.includes("_deferBuild(buildSwedenCore);_deferBuild(buildSwedenPlaza);_deferBuild(buildSwedenYard)")&&index.includes("function buildSwedenCore(){")&&index.includes("function buildSwedenPlaza(){")&&index.includes("function buildSwedenYard(){")&&!index.includes("function buildSweden(){"), "Sweden split pending entries opening (step 465)");

check(index.includes("_deferBuild(buildCowboyCore);_deferBuild(buildCowboyMid);_deferBuild(buildCowboyYard)")&&index.includes("function buildCowboyCore(){")&&index.includes("function buildCowboyMid(){")&&index.includes("function buildCowboyYard(){")&&!index.includes("function buildCowboy(){"), "Cowboy split pending entries opening (step 466)");

check(index.includes("_deferBuild(buildChinaCore);_deferBuild(buildChinaMid);_deferBuild(buildChinaYard)")&&index.includes("function buildChinaCore(){")&&index.includes("function buildChinaMid(){")&&index.includes("function buildChinaYard(){")&&!index.includes("function buildChina(){"), "China split pending entries opening (step 467)");

check(index.includes("_deferBuild(buildFallsCore);_deferBuild(buildFallsMid);_deferBuild(buildFallsYard)")&&index.includes("function buildFallsCore(){")&&index.includes("function buildFallsMid(){")&&index.includes("function buildFallsYard(){")&&!index.includes("function buildFalls(){"), "Falls split pending entries opening (step 468)");

check(index.includes("_deferBuild(buildOlymCore);_deferBuild(buildOlymMid);_deferBuild(buildOlymYard)")&&index.includes("function buildOlymCore(){")&&index.includes("function buildOlymMid(){")&&index.includes("function buildOlymYard(){")&&!index.includes("function buildOlym(){"), "Olym split pending entries opening (step 469)");

check(index.includes("_deferBuild(buildIndiaCore);_deferBuild(buildIndiaMid);_deferBuild(buildIndiaYard)")&&index.includes("function buildIndiaCore(){")&&index.includes("function buildIndiaMid(){")&&index.includes("function buildIndiaYard(){")&&!index.includes("function buildIndia(){"), "India split pending entries opening (step 470)");

check(index.includes("_deferBuild(buildMagicCore);_deferBuild(buildMagicMid);_deferBuild(buildMagicYard)")&&index.includes("function buildMagicCore(){")&&index.includes("function buildMagicMid(){")&&index.includes("function buildMagicYard(){")&&!index.includes("function buildMagic(){"), "Magic split pending entries opening (step 471)");

check(index.includes("_deferBuild(buildItalyCore);_deferBuild(buildItalyMid);_deferBuild(buildItalyYard)")&&index.includes("function buildItalyCore(){")&&index.includes("function buildItalyMid(){")&&index.includes("function buildItalyYard(){")&&!index.includes("function buildItaly(){"), "Italy split pending entries opening (step 472)");

check(index.includes("_deferBuild(buildQalaaCore);_deferBuild(buildQalaaMid);_deferBuild(buildQalaaYard)")&&index.includes("function buildQalaaCore(){")&&index.includes("function buildQalaaMid(){")&&index.includes("function buildQalaaYard(){")&&!index.includes("function buildQalaa(){"), "Qalaa split pending entries opening (step 473)");

check(index.includes("_deferBuild(buildOrbitaCore);_deferBuild(buildOrbitaMid);_deferBuild(buildOrbitaYard)")&&index.includes("function buildOrbitaCore(){")&&index.includes("function buildOrbitaMid(){")&&index.includes("function buildOrbitaYard(){")&&!index.includes("function buildOrbita(){"), "Orbita split pending entries opening (step 474)");

check(index.includes("_deferBuild(buildPirateCore);_deferBuild(buildPirateMid);_deferBuild(buildPirateYard)")&&index.includes("function buildPirateCore(){")&&index.includes("function buildPirateMid(){")&&index.includes("function buildPirateYard(){")&&!index.includes("function buildPirate(){"), "Pirate split pending entries opening (step 475)");

check(index.includes("_deferBuild(buildWheatFarmCore);_deferBuild(buildWheatFarmMid);_deferBuild(buildWheatFarmYard)")&&index.includes("function buildWheatFarmCore(){")&&index.includes("function buildWheatFarmMid(){")&&index.includes("function buildWheatFarmYard(){")&&!index.includes("function buildWheatFarm(){"), "WheatFarm split pending entries opening (step 476)");

check(index.includes("_deferBuild(buildYabanCore);_deferBuild(buildYabanMid);_deferBuild(buildYabanYard)")&&index.includes("function buildYabanCore(){")&&index.includes("function buildYabanMid(){")&&index.includes("function buildYabanYard(){")&&!index.includes("function buildYaban(){"), "Yaban split pending entries opening (step 477)");

check(index.includes("_deferBuild(buildPharaCore);_deferBuild(buildPharaMid);_deferBuild(buildPharaYard)")&&index.includes("function buildPharaCore(){")&&index.includes("function buildPharaMid(){")&&index.includes("function buildPharaYard(){")&&!index.includes("function buildPhara(){"), "Phara split pending entries opening (step 478)");

check(index.includes("_deferBuild(buildPortugalCore);_deferBuild(buildPortugalGate);_deferBuild(buildPortugalTowers);_deferBuild(buildPortugalMid);_deferBuild(buildPortugalYard)")&&index.includes("function buildPortugalCore(){")&&index.includes("function buildPortugalMid(){")&&index.includes("function buildPortugalYard(){")&&!index.includes("function buildPortugal(){"), "Portugal split pending entries opening (step 479)");

check(index.includes("_deferBuild(buildSkiCore);_deferBuild(buildSkiMid);_deferBuild(buildSkiYard)")&&index.includes("function buildSkiCore(){")&&index.includes("function buildSkiMid(){")&&index.includes("function buildSkiYard(){")&&!index.includes("function buildSki(){"), "Ski split pending entries opening (step 480)");

check(index.includes("_deferBuild(buildBelgiumCore);_deferBuild(buildBelgiumMid);_deferBuild(buildBelgiumYard)")&&index.includes("function buildBelgiumCore(){")&&index.includes("function buildBelgiumMid(){")&&index.includes("function buildBelgiumYard(){")&&!index.includes("function buildBelgium(){"), "Belgium split pending entries opening (step 481)");

check(index.includes("_deferBuild(buildFranceCore);_deferBuild(buildFranceMid);_deferBuild(buildFranceYard)")&&index.includes("function buildFranceCore(){")&&index.includes("function buildFranceMid(){")&&index.includes("function buildFranceYard(){")&&!index.includes("function buildFrance(){"), "France split pending entries opening (step 482)");

check(index.includes("_deferBuild(buildFarmCore);_deferBuild(buildFarmMid);_deferBuild(buildFarmYard)")&&index.includes("function buildFarmCore(){")&&index.includes("function buildFarmMid(){")&&index.includes("function buildFarmYard(){")&&!index.includes("function buildFarm(){"), "Farm split pending entries opening (step 483)");

check(index.includes("_deferBuild(buildJapanCore);_deferBuild(buildJapanMid);_deferBuild(buildJapanYard)")&&index.includes("function buildJapanCore(){")&&index.includes("function buildJapanMid(){")&&index.includes("function buildJapanYard(){")&&!index.includes("function buildJapan(){"), "Japan split pending entries opening (step 484)");

check(index.includes("_deferBuild(buildPalaceCore);_deferBuild(buildPalaceMid);_deferBuild(buildPalaceYard)")&&index.includes("function buildPalaceCore(){")&&index.includes("function buildPalaceMid(){")&&index.includes("function buildPalaceYard(){")&&!index.includes("function buildPalace(){"), "Palace split pending entries opening (step 485)");

check(index.includes("_deferBuild(buildHollandCore);_deferBuild(buildHollandMid);_deferBuild(buildHollandYard)")&&index.includes("function buildHollandCore(){")&&index.includes("function buildHollandMid(){")&&index.includes("function buildHollandYard(){")&&!index.includes("function buildHolland(){"), "Holland split pending entries opening (step 486)");

check(index.includes("_deferBuild(buildAustriaCore);_deferBuild(buildAustriaMid);_deferBuild(buildAustriaYard)")&&index.includes("function buildAustriaCore(){")&&index.includes("function buildAustriaMid(){")&&index.includes("function buildAustriaYard(){")&&!index.includes("function buildAustria(){"), "Austria split pending entries opening (step 487)");

check(index.includes("_deferBuild(buildTurkeyCore);_deferBuild(buildTurkeyMid);_deferBuild(buildTurkeyYard)")&&index.includes("function buildTurkeyCore(){")&&index.includes("function buildTurkeyMid(){")&&index.includes("function buildTurkeyYard(){")&&!index.includes("function buildTurkey(){"), "Turkey split pending entries opening (step 488)");

check(index.includes("_deferBuild(buildHalwaCore);_deferBuild(buildHalwaMid);_deferBuild(buildHalwaYard)")&&index.includes("function buildHalwaCore(){")&&index.includes("function buildHalwaMid(){")&&index.includes("function buildHalwaYard(){")&&!index.includes("function buildHalwa(){"), "Halwa split pending entries opening (step 489)");

check(index.includes("_deferBuild(buildGermanyCore);_deferBuild(buildGermanyMid);_deferBuild(buildGermanyYard)")&&index.includes("function buildGermanyCore(){")&&index.includes("function buildGermanyMid(){")&&index.includes("function buildGermanyYard(){")&&!index.includes("function buildGermany(){"), "Germany split pending entries opening (step 490)");

check(index.includes("_deferBuild(buildMoroccoCore);_deferBuild(buildMoroccoMid);_deferBuild(buildMoroccoYard)")&&index.includes("function buildMoroccoCore(){")&&index.includes("function buildMoroccoMid(){")&&index.includes("function buildMoroccoYard(){")&&!index.includes("function buildMorocco(){"), "Morocco split pending entries opening (step 491)");

check(index.includes("_deferBuild(buildGmineCore);_deferBuild(buildGmineMid);_deferBuild(buildGmineYard)")&&index.includes("function buildGmineCore(){")&&index.includes("function buildGmineMid(){")&&index.includes("function buildGmineYard(){")&&!index.includes("function buildGmine(){"), "Gmine split pending entries opening (step 492)");

check(index.includes("_deferBuild(buildSwissCore);_deferBuild(buildSwissMid);_deferBuild(buildSwissYard)")&&index.includes("function buildSwissCore(){")&&index.includes("function buildSwissMid(){")&&index.includes("function buildSwissYard(){")&&!index.includes("function buildSwiss(){"), "Swiss split pending entries opening (step 493)");

check(index.includes("_deferBuild(buildGreeceCore);_deferBuild(buildGreeceMid);_deferBuild(buildGreeceYard)")&&index.includes("function buildGreeceCore(){")&&index.includes("function buildGreeceMid(){")&&index.includes("function buildGreeceYard(){")&&!index.includes("function buildGreece(){"), "Greece split pending entries opening (step 494)");

check(index.includes("_deferBuild(buildBotanicalCore);_deferBuild(buildBotanicalMid);_deferBuild(buildBotanicalYard)")&&index.includes("function buildBotanicalCore(){")&&index.includes("function buildBotanicalMid(){")&&index.includes("function buildBotanicalYard(){")&&!index.includes("function buildBotanical(){"), "Botanical split pending entries opening (step 495)");

check(index.includes("_deferBuild(buildVolcCore);_deferBuild(buildVolcMid);_deferBuild(buildVolcYard)")&&index.includes("function buildVolcCore(){")&&index.includes("function buildVolcMid(){")&&index.includes("function buildVolcYard(){")&&!index.includes("function buildVolc(){"), "Volcano split pending entries opening (step 496)");

check(index.includes("_deferBuild(buildCastleCore);_deferBuild(buildCastleMid);_deferBuild(buildCastleYard)")&&index.includes("function buildCastleCore(){")&&index.includes("function buildCastleMid(){")&&index.includes("function buildCastleYard(){")&&!index.includes("function buildCastle(){"), "Castle split pending entries opening (step 497)");

check(index.includes("_deferBuild(buildKartCore);_deferBuild(buildKartMid);_deferBuild(buildKartYard)")&&index.includes("function buildKartCore(){")&&index.includes("function buildKartMid(){")&&index.includes("function buildKartYard(){")&&!index.includes("function buildKart(){"), "Kart split pending entries opening (step 498)");

// --- opening crash root cause: UIScene life cycle (step 499) ---
check(read("packaging/native/App/Info.plist").includes("UIApplicationSceneManifest")&&read("packaging/native/App/Info.plist").includes("$(PRODUCT_MODULE_NAME).SceneDelegate"), "native Info.plist scene manifest + SceneDelegate (step 499)");
check(read("packaging/native/App/AppDelegate.swift").includes("class SceneDelegate: UIResponder, UIWindowSceneDelegate")&&read("packaging/native/App/AppDelegate.swift").includes("configurationForConnecting"), "native SceneDelegate owns window (step 499)");
check(read("packaging/ios/App/App/Info.plist").includes("UIApplicationSceneManifest")&&read("packaging/ios/App/App/Info.plist").includes("$(PRODUCT_MODULE_NAME).SceneDelegate"), "capacitor Info.plist scene manifest + SceneDelegate (step 499)");
check(read("packaging/ios/App/App/AppDelegate.swift").includes("class SceneDelegate: UIResponder, UIWindowSceneDelegate")&&read("packaging/ios/App/App/AppDelegate.swift").includes("configurationForConnecting"), "capacitor SceneDelegate owns window (step 499)");
check(read("packaging/native/gen_project.py").includes("IPHONEOS_DEPLOYMENT_TARGET = 17.0")&&!read("packaging/native/IssaCarGame.xcodeproj/project.pbxproj").includes("IPHONEOS_DEPLOYMENT_TARGET = 15.0"), "scene lifecycle pinned native+capacitor, native deployment 17 (step 499)");

// --- first-launch memory: streamed texture MD5 (step 500) ---
check(read("packaging/native/App/AppDelegate.swift").includes("hasher.update(data: chunk)")&&!read("packaging/native/App/AppDelegate.swift").includes("Data(contentsOf: tmp)"), "native first-launch MD5 streamed in chunks, no whole-file load (step 500)");

check(index.includes("_deferBuild(buildDesertCore);_deferBuild(buildDesertMid);_deferBuild(buildDesertYard)")&&index.includes("function buildDesertCore(){")&&index.includes("function buildDesertMid(){")&&index.includes("function buildDesertYard(){")&&!index.includes("function buildDesert(){"), "Desert split pending entries opening (step 501)");

check(index.includes("_deferBuild(buildOceanCore);_deferBuild(buildOceanMid);_deferBuild(buildOceanYard)")&&index.includes("function buildOceanCore(){")&&index.includes("function buildOceanMid(){")&&index.includes("function buildOceanYard(){")&&!index.includes("function buildOcean(){"), "Ocean split pending entries opening (step 502)");

check(index.includes("_deferBuild(buildObservatoryCore);_deferBuild(buildObservatoryMid);_deferBuild(buildObservatoryYard)")&&index.includes("function buildObservatoryCore(){")&&index.includes("function buildObservatoryMid(){")&&index.includes("function buildObservatoryYard(){")&&!index.includes("function buildObservatory(){"), "Observatory split pending entries opening (step 503)");

check(index.includes("_deferBuild(buildAquaCore);_deferBuild(buildAquaMid);_deferBuild(buildAquaYard)")&&index.includes("function buildAquaCore(){")&&index.includes("function buildAquaMid(){")&&index.includes("function buildAquaYard(){")&&!index.includes("function buildAqua(){"), "Aqua split pending entries opening (step 504)");

check(index.includes("_deferBuild(buildSirkActsCore);_deferBuild(buildSirkActsMid);_deferBuild(buildSirkActsYard)")&&index.includes("function buildSirkActsCore(){")&&index.includes("function buildSirkActsMid(){")&&index.includes("function buildSirkActsYard(){")&&!index.includes("function buildSirkActs(){"), "SirkActs split pending entries opening (step 505)");

check(index.includes("function carCardPic(c)")&&index.includes("function carHp(c)")&&index.includes("function carEngine(c)")&&index.includes("حصان")&&index.includes("المحرك:"), "car store card picture+engine+horsepower (step 516)");

check(index.includes("-webkit-user-select:none")&&index.includes("-webkit-touch-callout:none")&&index.includes("#rightCtl{direction:ltr}")&&index.includes("#brake{width:50px"), "pedals: no iOS text selection, brake smaller left, gas right (step 520)");

check(index.includes("DYNRES step521")&&index.includes("S._dynPR>.6")&&index.includes("S.fps>=55"), "dynamic resolution fps/heat relief, textures kept (step 521)");

check(index.includes("MOVECULL step522")&&index.includes("o.userData._cx+=_mx"), "moving traffic/police culling centre follows movement (step 522)");

check(index.includes("ANISO8 step708")&&index.includes("Math.min(texAniso(),8)")&&!index.includes("Math.min(a,4)"), "iOS anisotropy 8 both texture paths, low stays 2 (step 708)");

check(index.includes("TRAFFPAINT step524")&&index.includes("isTraffic&&IS_IOS"), "iOS traffic cars standard paint, player clearcoat kept (step 524)");

check(index.includes("DYNCLARITY step525")&&index.includes("const _cap=S.quality"), "iOS clarity headroom above base only at sustained high fps (step 525)");

check(index.includes("TRAFFTRIM step526")&&index.includes("const _liteTrim=isTraffic&&IS_IOS"), "iOS traffic trim/glass standard material, 330 keeps clearcoat (step 526)");

check(index.includes("SETLAG step527")&&index.includes("if(!IS_IOS)scene.traverse"), "iOS applyQuality skips no-op texture-swap traverse, settings lag (step 527)");

check(index.includes("SETLAG2 step528")&&index.includes("requestAnimationFrame(()=>setTimeout(saveGame,0))"), "iOS applyQuality defers big save past next frame, settings lag (step 528)");

check(index.includes("QUALMED step529")&&index.includes("issaQualityMedV1")&&!index.includes("?'low':d.quality"), "iOS respects saved quality, one-time forced-low to med migration, clarity (step 529)");

check(index.includes("CTXPAUSE step530")&&index.includes("window.__issaCtxLost=true")&&index.includes("window.__issaCtxLost=false"), "animate pauses on GL context loss, resumes in place, no reload-to-menu (step 530)");

check(index.includes("MENUHEAT step531")&&index.includes("S.started?1000/(S.fpsTarget||60)-1:100"), "iOS menu renders ~10fps before play, full fps target in game (step 531)");

check(index.includes("CULLSMALL step532")&&index.includes("if(n<10)")&&index.includes("_lcHidden"), "iOS distance culling covers small far groups and respects game-hidden groups (step 532)");

check(index.includes("SENSORGRID step540")&&index.includes("if(dx>9)continue"), "parking-sensor scan skips far colliders, no map-wide hypot per frame (step 533, grid step 540)");

check(index.includes("TRAFFICGC step534")&&!index.includes("const see="), "traffic AI inlined, no per-car closure allocation per frame (step 534)");

check(index.includes("HUDPERFIELD step573"), "HUD elements written per-field only on change (step 573)");
check(index.includes("FARMTXT step572"), "farm zone DOM written only on change on iOS (step 572)");
check(index.includes("CULLBATCH step571"), "cull classification batched 12/pass on iOS (step 571)");
check(index.includes("RACETXT step570"), "race zone DOM written only on change on iOS (step 570)");
check(index.includes("SCHOOLTXT step569"), "school zone DOM written only on change on iOS (step 569)");
check(index.includes("ZOOTXT step568"), "zoo zone DOM written only on change on iOS (step 568)");
check(index.includes("FESTTXT step567"), "festival zone DOM written only on change on iOS (step 567)");
check(index.includes("TAXITXT step566"), "taxi-job zone DOM written only on change on iOS (step 566)");
check(index.includes("DELIVTXT step565"), "delivery-job zone DOM written only on change on iOS (step 565)");
check(index.includes("TRUCKTXT step564"), "truck-job zone DOM written only on change on iOS (step 564)");
check(index.includes("STREETTXT step563"), "street-race zone DOM written only on change on iOS (step 563)");
check(index.includes("DRIFTTXT step562"), "drift zone DOM written only on change on iOS (step 562)");
check(index.includes("PARKTXT step561"), "parking zone DOM written only on change on iOS (step 561)");
check(index.includes("GPSARROW step560"), "GPS arrow transform written only on degree change on iOS (step 560)");
check(index.includes("EVTTXT step559"), "event bar text written only on change on iOS (step 559)");
check(index.includes("GPSTXT step558"), "GPS bar text written only on change on iOS (step 558)");
check(index.includes("POLICEFAR step557"), "far police lightbar visuals skipped on iOS (step 557)");
check(index.includes("CHECKFAR step556"), "far checkpoint visuals skipped on iOS (step 556)");
check(index.includes("LAMPTHROTTLE step555"), "interior lamp-level setters every 3rd frame on iOS (step 555)");
check(index.includes("DYNFAST step554"), "severe fps drop goes straight to resolution floor on iOS (step 554)");
check(index.includes("SIGNSTAGGER step553"), "near place signs staggered on iOS (step 553)");
check(index.includes("FAUNASTAGGER step552")&&index.includes("_bdt")&&index.includes("_adt"), "far birds/animals staggered on iOS (step 552)");
check(index.includes("PEDSTAGGER step551")&&index.includes("_pdt"), "far peds staggered on iOS (step 551)");
check(index.includes("TRAFFICSTAGGER step550")&&index.includes("_frameNo"), "far traffic AI staggered on iOS (step 550)");
check(index.includes("CULLSINGLE step549")&&index.includes("boundingSphere.radius"), "single-mesh top-level props distance-culled on iOS (step 549)");
check(index.includes("CULLTIER2 step548")&&index.includes("S._cullNear===2?140:S._cullNear?185:270")&&index.includes("lim=_limBase+o.userData._r")&&index.includes("CULLFOG step548"), "two-tier adaptive iOS cull distance under low fps, restores at high fps (steps 535/548)");

check(index.includes("GADGETTHROTTLE step536")&&index.includes("S._gadgetAcc")&&index.includes("tpmsTick(_gdt)"), "interior gadget ticks throttled on iOS with accumulated dt, safety ticks full-rate (step 536)");

check((index.match(/FARANIM step537/g)||[]).length===2&&(index.match(/FRAMELOOP655 step655/g)||[]).length===3&&index.includes("d2<19600")&&index.includes("dCar2<12100"), "far ped/bird/animal/traffic animation skipped on iOS, movement+collision unchanged (step 537)");

check(index.includes("SIGNFAR step538")&&index.includes("Math.abs(p.pos[0]-camera.position.x)>170"), "far place sign lookAt/ring pulse skipped on iOS, near signs unchanged (step 538)");

check(index.includes("COLGRID step539")&&index.includes("_nearColliders(car.position.x,car.position.z)")&&index.includes("_nearColliders(player.position.x,player.position.z)"), "car/walking collision uses spatial grid, not map-wide scan (step 539)");

check(index.includes("SENSORGRID step540")&&!index.includes("for(const c of colliders)"), "parking sensors use spatial grid, no map-wide collider scan left (step 540)");

check(index.includes("ACTZONE step541")&&index.includes("_actT=.1"), "action zones 10Hz on iOS, not every frame (step 541)");

check(index.includes("AMBIENTFAR step542")&&index.includes("_festNear")&&index.includes("S._filmDrawT>=1/15"), "far ambient animation + cinema redraw gated on iOS, not every frame (step 542)");

check(index.includes("MAPCULL step543")&&index.includes("g.fillText=_ft"), "minimap off-canvas icons culled, fillText restored (step 543)");

check(index.includes("SIRENIDLE step544")&&index.includes("S._sirenZeroed=!sh.siren"), "idle siren/horn audio skipped on iOS after zeroing (step 544)");

check(index.includes("PAINTGATE step545")&&index.includes("dv._k!==Math.round(d)"), "paint/damage visibility writes gated on change on iOS (step 545)");

check(index.includes("POTGATE step546")&&index.includes("MUDGATE step546"), "pothole/mud scans gated to their areas on iOS (step 546)");

check(index.includes("SMOKEGATE step547")&&index.includes("__smokeLive"), "tire-smoke pool scan skipped on iOS when idle (step 547)");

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
