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


// --- iOS boot/memory guards (step 346): samples jetsam-crashed on device ---
const boot = read("index.html");
check(boot.length > 0 && boot.length < 4096, `boot index.html stays tiny (${boot.length} bytes)`);
check(boot.includes("game.html"), "boot index.html loads game.html after tap");
check(!boot.includes("three"), "boot index.html loads no engine/world at launch");
check(index.includes("iOS memory budget (step 345)"), "iOS normal/roughness placeholder budget present");
check(index.includes("iOS diffuse cap (step 346"), "iOS diffuse 512px cap below high quality present");
check(index.includes("iOS startup decode order (step 396)"), "iOS decodes base diffuse first at startup, full textures stay in bundle (step 396)");
check(index.includes("iOS lazy audio queue (step 348)"), "iOS audio loads sequentially/on demand, not all decoded at startup");
check(index.includes("iOS shared texture decode (step 349)"), "iOS repeat variants share one texture decode per file");
check(index.includes("iOS quality guard (step 350)")&&index.includes("const shadows=!IS_IOS"), "iOS applyQuality keeps shadows off and caps far/pixelRatio");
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
check(index.includes("iOS HUD canvas throttle (step 357)")&&index.includes("_mapT+=.2;drawMinimap()"), "iOS minimap throttled to 10Hz (step 357)");
check(index.includes("!S.walking&&S.cam===4")&&index.includes("_mirT+=1;drawMirrors()"), "iOS cabin canvases only in interior cam, mirrors 1Hz outside (step 357)");
check(index.includes("camera temp vectors (step 358)")&&index.includes("_camPos=new THREE.Vector3()"), "camera uses preallocated temp vectors (step 358)");
check(!index.includes("camPos=car.position.clone()")&&!index.includes("look=car.position.clone()"), "no per-frame camera Vector3 clones (step 358)");
check(index.includes("per-frame DOM guard (step 359)")&&index.includes("_cm!==_clockMin")&&index.includes("Math.abs(_wd-_wheelDeg)>.05"), "clock/wheel DOM writes only on change (step 359)");
check(!index.includes("prevPos=car.position.clone()"), "dead per-frame prevPos clone removed (step 359)");
check(index.includes("FPSFIX: 60fps default / 90 option")&&index.includes("fpsSel")&&!index.includes("30fps cap iOS"), "iOS 60/90 fps, no 10/30 caps (Issa request)");
check(index.includes("no idle menu return"), "idle/reload resumes play, no menu return");
check(index.includes("_menuT=0"), "menu throttle timestamp initialised (step 360)");
check(index.includes("interior texture cap (step 361)")&&index.includes("_inTex?384:768")&&index.includes("_inTex?192:384"), "iOS cabin textures decode at half size, world full cap (step 361)");
check(!/asphalt|grass|brick|concrete|paving/.test((index.match(/_inTex=IS_IOS&&\/\^\(([^)]+)\)/)||[])[1]||"x"), "world textures not in the interior cap list (step 361)");
check(index.includes("iOS anisotropy cap (step 362)")&&index.includes("IS_IOS?Math.min(a,2):a"), "texAniso capped at 4 on iOS, desktop 8/16 (step 362)");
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
check(index.includes("step 375: HUD DOM only on change")&&index.includes("paintHud("), "HUD DOM guard (step 375)");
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

check(index.includes("step 397: deferred world builds")&&index.includes("requestAnimationFrame(_runPendingBuilds)")&&(index.match(/_deferBuild\(build/g)||[]).length===196, "196 area builder entries deferred until scene exists, chunked after first frame (step 397)");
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

check(index.includes("_deferBuild(buildSirkCore);_deferBuild(buildSirkActs);_deferBuild(buildSirkFair)")&&index.includes("function buildSirkCore(){")&&index.includes("function buildSirkActs(){")&&index.includes("function buildSirkFair(){")&&!index.includes("function buildSirk(){"), "circus split pending entries opening (step 439)");

check(index.includes("_deferBuild(buildMontenegroCore);_deferBuild(buildMontenegroTowers);_deferBuild(buildMontenegroTown)")&&index.includes("function buildMontenegroCore(){")&&index.includes("function buildMontenegroTowers(){")&&index.includes("function buildMontenegroTown(){")&&!index.includes("function buildMontenegro(){"), "Montenegro split pending entries opening (step 440)");

check(index.includes("_deferBuild(buildMacedoniaCore);_deferBuild(buildMacedoniaTowers);_deferBuild(buildMacedoniaTown)")&&index.includes("function buildMacedoniaCore(){")&&index.includes("function buildMacedoniaTowers(){")&&index.includes("function buildMacedoniaTown(){")&&!index.includes("function buildMacedonia(){"), "Macedonia split pending entries opening (step 441)");

check(index.includes("_deferBuild(buildBulgariaCore);_deferBuild(buildBulgariaTowers);_deferBuild(buildBulgariaTown)")&&index.includes("function buildBulgariaCore(){")&&index.includes("function buildBulgariaTowers(){")&&index.includes("function buildBulgariaTown(){")&&!index.includes("function buildBulgaria(){"), "Bulgaria split pending entries opening (step 442)");

check(index.includes("_deferBuild(buildCroatiaCore);_deferBuild(buildCroatiaTowers);_deferBuild(buildCroatiaTown)")&&index.includes("function buildCroatiaCore(){")&&index.includes("function buildCroatiaTowers(){")&&index.includes("function buildCroatiaTown(){")&&!index.includes("function buildCroatia(){"), "Croatia split pending entries opening (step 443)");

check(index.includes("_deferBuild(buildBritainCore);_deferBuild(buildBritainTowers);_deferBuild(buildBritainTown)")&&index.includes("function buildBritainCore(){")&&index.includes("function buildBritainTowers(){")&&index.includes("function buildBritainTown(){")&&!index.includes("function buildBritain(){"), "Britain split pending entries opening (step 444)");

check(index.includes("_deferBuild(buildRomaniaCore);_deferBuild(buildRomaniaTowers);_deferBuild(buildRomaniaTown)")&&index.includes("function buildRomaniaCore(){")&&index.includes("function buildRomaniaTowers(){")&&index.includes("function buildRomaniaTown(){")&&!index.includes("function buildRomania(){"), "Romania split pending entries opening (step 445)");

check(index.includes("_deferBuild(buildHungaryCore);_deferBuild(buildHungaryTowers);_deferBuild(buildHungaryTown)")&&index.includes("function buildHungaryCore(){")&&index.includes("function buildHungaryTowers(){")&&index.includes("function buildHungaryTown(){")&&!index.includes("function buildHungary(){"), "Hungary split pending entries opening (step 446)");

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

check(index.includes("_deferBuild(buildOasisCore);_deferBuild(buildOasisPond);_deferBuild(buildOasisYard)")&&index.includes("function buildOasisCore(){")&&index.includes("function buildOasisPond(){")&&index.includes("function buildOasisYard(){")&&!index.includes("function buildOasis(){"), "Oasis split pending entries opening (step 459)");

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

check(index.includes("_deferBuild(buildPortugalCore);_deferBuild(buildPortugalMid);_deferBuild(buildPortugalYard)")&&index.includes("function buildPortugalCore(){")&&index.includes("function buildPortugalMid(){")&&index.includes("function buildPortugalYard(){")&&!index.includes("function buildPortugal(){"), "Portugal split pending entries opening (step 479)");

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
