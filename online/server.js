// Issa car game — online server (zero dependencies, plain Node >= 18).
// Run:  node online/server.js [port]        (default 8787, or $PORT when hosted)
// Serves the game itself too: open http://localhost:8787/ and online just works.
// Deploy: see online/DEPLOY.md (Dockerfile / render.yaml at game root).
// Rooms hold at most 20 players; extra players spill into the next room.
// Protocol (JSON text frames):
//   client -> {type:'hello',name} | {type:'state',x,z,heading,speed,carId,color,walking}
//             {type:'chat',text}  | {type:'invite',to,kind,place} | {type:'trade',to,kind,carId,price}
//             {type:'voice',on}   | {type:'signal',to,data}  (WebRTC voice signalling)
//             {type:'claimHouse',house} | {type:'releaseHouse',house}  (server-side ownership)
//             {type:'claimCar',car} | {type:'releaseCar',car}  (server-side car collection)
//             {type:'score',kind,value} | {type:'getBoard'}  (global leaderboard)
//   server -> {type:'board',boards:{kind:[{name,value}...]}} top 10 per kind.
//   server -> {type:'welcome',id,room,players:[{id,name,state}]}
//             {type:'join',id,name} | {type:'state',id,...} | {type:'chat',id,name,text}
//             {type:'leave',id} | {type:'invite',from,name,kind,place} | {type:'trade',from,name,kind,carId,price}
//             {type:'full'} (never sent: rooms auto-create instead)
//             welcome also carries houses:{houseId:ownerName} + myCars:[carId] for this player;
//             {type:'houseClaim',house,owner,ok?} | {type:'carSync',name,cars:[carId]} after a trade
//             {type:'houseRelease',house,owner} broadcast to every room.
'use strict';
const http = require('http');
const crypto = require('crypto');

const PORT = parseInt(process.argv[2] || process.env.PORT || '8787', 10);
const MAX_PER_ROOM = 20;
// Keepalive: ping every client; reap ones silent past the timeout so a
// phone that loses signal frees its room slot instead of ghosting forever.
const KEEPALIVE_MS = parseInt(process.env.KEEPALIVE_MS || '25000', 10);
const CLIENT_TIMEOUT_MS = parseInt(process.env.CLIENT_TIMEOUT_MS || '70000', 10);
const MAX_FRAG_BYTES = 1048576;
const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

let nextId = 1;
const rooms = new Map(); // roomId -> Map(id -> client)

// Server-side house ownership: houseId -> owner name, persisted next to this file
// so a bought house stays bought across server restarts. Global across rooms.
const fs = require('fs');
const path = require('path');
const OWNERS_FILE = path.join(__dirname, 'owners.json');
let houseOwners = {};
let carOwners = {}; // player name -> [carId, ...] personal collection, persisted
let scores = {}; // kind -> {playerName: bestValue}, persisted global leaderboard
const SCORE_KINDS = ['level', 'drift', 'dragWins', 'raceWins', 'odo', 'taxi', 'delivery'];
try {
  const raw = JSON.parse(fs.readFileSync(OWNERS_FILE, 'utf8')) || {};
  if (raw.houses || raw.cars || raw.scores) { houseOwners = raw.houses || {}; carOwners = raw.cars || {}; scores = raw.scores || {}; }
  else houseOwners = raw; // old flat format: houses only
} catch (e) { houseOwners = {}; carOwners = {}; scores = {}; }
function gameVersion() { // real version from ../version.json, never stale
  try { return JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'version.json'), 'utf8')).version || 'unknown'; }
  catch (e) { return 'unknown'; }
}
function boardData() {
  const boards = {};
  for (const kind of SCORE_KINDS) {
    boards[kind] = Object.entries(scores[kind] || {})
      .map(([name, value]) => ({ name, value }))
      .sort((a, b) => b.value - a.value).slice(0, 10);
  }
  return boards;
}
function saveOwners() {
  try { fs.writeFileSync(OWNERS_FILE, JSON.stringify({ houses: houseOwners, cars: carOwners, scores }, null, 1)); } catch (e) { /* read-only fs */ }
}
const pendingTrades = new Map(); // sellerId -> {buyerId, carId, price}
const pendingTunes = new Map(); // mechanicId -> {clientId, service, price}
function broadcastAll(obj, exceptId) {
  for (const members of rooms.values())
    for (const [id, c] of members) if (id !== exceptId) send(c, obj);
}

function roomForNewPlayer() {
  for (const [rid, members] of rooms) if (members.size < MAX_PER_ROOM) return rid;
  const rid = 'room-' + (rooms.size + 1) + '-' + Date.now().toString(36);
  rooms.set(rid, new Map());
  return rid;
}

function encodeFrame(text) {
  const payload = Buffer.from(text, 'utf8');
  const len = payload.length;
  let head;
  if (len < 126) { head = Buffer.alloc(2); head[1] = len; }
  else if (len < 65536) { head = Buffer.alloc(4); head[1] = 126; head.writeUInt16BE(len, 2); }
  else { head = Buffer.alloc(10); head[1] = 127; head.writeBigUInt64BE(BigInt(len), 2); }
  head[0] = 0x81; // FIN + text
  return Buffer.concat([head, payload]);
}

function send(client, obj) {
  if (client.sock.destroyed) return;
  try { client.sock.write(encodeFrame(JSON.stringify(obj))); } catch (e) { /* dropped */ }
}

function broadcast(roomId, obj, exceptId) {
  const members = rooms.get(roomId);
  if (!members) return;
  for (const [id, c] of members) if (id !== exceptId) send(c, obj);
}

function dropClient(client) {
  if (client.gone) return;
  client.gone = true;
  const members = rooms.get(client.room);
  if (members) {
    members.delete(client.id);
    broadcast(client.room, { type: 'leave', id: client.id });
    if (members.size === 0) rooms.delete(client.room);
  }
  try { client.sock.destroy(); } catch (e) { /* already gone */ }
}

function handleMessage(client, text) {
  let m;
  try { m = JSON.parse(text); } catch (e) { return; }
  if (!m || typeof m.type !== 'string') return;
  if (m.type === 'hello') {
    client.name = String(m.name || 'لاعب').slice(0, 24);
    const members = rooms.get(client.room);
    const roster = [];
    for (const [id, c] of members) {
      if (id !== client.id && c.name) roster.push({ id, name: c.name, state: c.state || null });
    }
    send(client, { type: 'welcome', id: client.id, room: client.room, max: MAX_PER_ROOM, players: roster, houses: houseOwners, myCars: carOwners[client.name] || [] });
    broadcast(client.room, { type: 'join', id: client.id, name: client.name }, client.id);
    return;
  }
  if (!client.name) return; // must say hello first
  if (m.type === 'score' || m.type === 'getBoard') {
    if (m.type === 'score' && SCORE_KINDS.includes(m.kind)) {
      const v = Math.max(0, Math.min(100000000, Math.round(+m.value || 0)));
      const tbl = scores[m.kind] || (scores[m.kind] = {});
      if (v > (tbl[client.name] || 0)) { tbl[client.name] = v; saveOwners(); }
    }
    send(client, { type: 'board', boards: boardData() });
    return;
  }
  if (m.type === 'state') {
    const st = {
      x: +m.x || 0, z: +m.z || 0, heading: +m.heading || 0,
      speed: +m.speed || 0, carId: String(m.carId || 'issa330').slice(0, 32),
      color: String(m.color || '#123a7a').slice(0, 16), walking: !!m.walking,
    };
    client.state = st;
    broadcast(client.room, Object.assign({ type: 'state', id: client.id, name: client.name }, st), client.id);
  } else if (m.type === 'chat') {
    const txt = String(m.text || '').slice(0, 200).trim();
    if (txt) broadcast(client.room, { type: 'chat', id: client.id, name: client.name, text: txt });
  } else if (m.type === 'voice') {
    broadcast(client.room, { type: 'voice', from: client.id, name: client.name, on: !!m.on }, client.id);
  } else if (m.type === 'signal') {
    const members = rooms.get(client.room);
    const target = members && members.get(+m.to);
    if (target && m.data && JSON.stringify(m.data).length < 20000) {
      send(target, { type: 'signal', from: client.id, name: client.name, data: m.data });
    }
  } else if (m.type === 'claimHouse' || m.type === 'releaseHouse') {
    const house = String(m.house || '');
    if (!/^house\d{1,3}$/.test(house)) return;
    const cur = houseOwners[house];
    if (m.type === 'claimHouse') {
      if (!cur || cur === client.name) {
        houseOwners[house] = client.name; saveOwners();
        send(client, { type: 'houseClaim', house, owner: client.name, ok: true });
        if (cur !== client.name) broadcastAll({ type: 'houseClaim', house, owner: client.name }, client.id);
      } else {
        send(client, { type: 'houseClaim', house, owner: cur, ok: false });
      }
    } else if (cur === client.name) {
      delete houseOwners[house]; saveOwners();
      broadcastAll({ type: 'houseRelease', house, owner: client.name });
    }
  } else if (m.type === 'claimCar' || m.type === 'releaseCar') {
    const car = String(m.car || '');
    if (!/^[a-z0-9]{2,32}$/.test(car)) return;
    const mine = carOwners[client.name] || (carOwners[client.name] = []);
    if (m.type === 'claimCar') { if (!mine.includes(car)) { mine.push(car); saveOwners(); } }
    else {
      const i = mine.indexOf(car);
      if (i >= 0) { mine.splice(i, 1); saveOwners(); }
    }
    send(client, { type: 'carSync', name: client.name, cars: mine });
  } else if (m.type === 'invite' || m.type === 'trade' || m.type === 'tune') {
    const members = rooms.get(client.room);
    const target = members && members.get(+m.to);
    if (target) {
      // Server-side trade transfer: an offer records the pending sale; the
      // buyer's accept moves the car between the two collections for real.
      if (m.type === 'trade') {
        const kind = ['offer', 'accept', 'decline'].includes(m.kind) ? m.kind : 'offer';
        const carId = m.carId ? String(m.carId).slice(0, 32) : '';
        if (kind === 'offer' && carId) {
          pendingTrades.set(client.id, { buyerId: target.id, carId,
            price: Math.max(0, Math.min(10000000, Math.round(+m.price || 0))) });
        } else if (kind === 'accept') {
          const pend = pendingTrades.get(target.id); // target = seller
          if (pend && pend.buyerId === client.id && pend.carId === carId) {
            pendingTrades.delete(target.id);
            const sellerCars = carOwners[target.name] || (carOwners[target.name] = []);
            const si = sellerCars.indexOf(carId);
            if (si >= 0) sellerCars.splice(si, 1);
            const buyerCars = carOwners[client.name] || (carOwners[client.name] = []);
            if (!buyerCars.includes(carId)) buyerCars.push(carId);
            saveOwners();
            send(client, { type: 'carSync', name: client.name, cars: buyerCars });
            send(target, { type: 'carSync', name: target.name, cars: sellerCars });
          }
        } else if (kind === 'decline') {
          const pend = pendingTrades.get(target.id);
          if (pend && pend.buyerId === client.id) pendingTrades.delete(target.id);
        }
      }
      if (m.type === 'tune') {
        const kind = ['offer', 'accept', 'decline'].includes(m.kind) ? m.kind : 'offer';
        const service = ['paint','spoiler','engine','brakes','repair','full'].includes(m.service) ? m.service : 'paint';
        if (kind === 'offer') {
          pendingTunes.set(client.id, { clientId: target.id, service,
            price: Math.max(0, Math.min(10000000, Math.round(+m.price || 0))) });
        } else if (kind === 'accept' || kind === 'decline') {
          const pend = pendingTunes.get(target.id); // target = mechanic
          if (!pend || pend.clientId !== client.id) return; // no real offer, ignore
          pendingTunes.delete(target.id);
        }
      }
      send(target, {
        type: m.type, from: client.id, name: client.name,
        kind: ['offer', 'accept', 'decline'].includes(m.kind) ? m.kind : 'offer',
        place: m.place ? String(m.place).slice(0, 16) : undefined,
        carId: m.carId ? String(m.carId).slice(0, 32) : undefined,
        price: Math.max(0, Math.min(10000000, Math.round(+m.price || 0))),
        service: ['paint','spoiler','engine','brakes','repair','full'].includes(m.service) ? m.service : undefined,
        color: /^#[0-9a-fA-F]{6}$/.test(String(m.color || '')) ? m.color : undefined,
      });
    }
  }
}

// Incremental WebSocket frame parser for one socket (client frames are masked).
function feedFrames(client, chunk) {
  client.buf = Buffer.concat([client.buf, chunk]);
  for (;;) {
    const b = client.buf;
    if (b.length < 2) return;
    const fin = (b[0] & 0x80) !== 0;
    const opcode = b[0] & 0x0f;
    const masked = (b[1] & 0x80) !== 0;
    let len = b[1] & 0x7f;
    let off = 2;
    if (len === 126) { if (b.length < off + 2) return; len = b.readUInt16BE(off); off += 2; }
    else if (len === 127) {
      if (b.length < off + 8) return;
      const big = b.readBigUInt64BE(off); off += 8;
      if (big > 1048576n) { dropClient(client); return; }
      len = Number(big);
    }
    let mask = null;
    if (masked) { if (b.length < off + 4) return; mask = b.slice(off, off + 4); off += 4; }
    if (b.length < off + len) return;
    let payload = b.slice(off, off + len);
    client.buf = b.slice(off + len);
    if (mask) {
      payload = Buffer.from(payload);
      for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i % 4];
    }
    client.lastSeen = Date.now();
    if (opcode === 0x8) { dropClient(client); return; }            // close
    if (opcode === 0xA) continue;                                   // pong (keepalive reply)
    if (opcode === 0x9) {                                            // ping -> pong
      const pong = Buffer.concat([Buffer.from([0x8a, payload.length]), payload]);
      try { client.sock.write(pong); } catch (e) { dropClient(client); return; }
      continue;
    }
    if (opcode === 0x1 || opcode === 0x0) {                          // text / continuation
      client.frag = (client.frag || '') + payload.toString('utf8');
      if (client.frag.length > MAX_FRAG_BYTES) { dropClient(client); return; }
      if (fin) { const text = client.frag; client.frag = ''; handleMessage(client, text); }
    }
  }
}

// Static game hosting: one deployment serves the game AND the online socket,
// so the game can default to same-origin wss:// with no address to type.
// GAME_DIR defaults to the folder above online/ (the game root).
const GAME_DIR = process.env.GAME_DIR ? path.resolve(process.env.GAME_DIR) : path.resolve(__dirname, '..');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.hdr': 'application/octet-stream', '.txt': 'text/plain; charset=utf-8', '.ico': 'image/x-icon', '.svg': 'image/svg+xml', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wav': 'audio/wav', '.m4a': 'audio/mp4' };
function healthJson() {
  let players = 0;
  for (const members of rooms.values()) players += members.size;
  return { ok: true, game: 'issa-car-game', version: gameVersion(), players, rooms: rooms.size, maxPerRoom: MAX_PER_ROOM, housesOwned: Object.keys(houseOwners).length, carCollections: Object.keys(carOwners).length, scoreKinds: Object.keys(scores).length };
}
function serveStatic(req, res, urlPath) {
  let rel;
  try { rel = decodeURIComponent(urlPath); } catch (e) { res.writeHead(400); res.end('bad path'); return; }
  if (rel === '/' || rel === '') rel = '/index.html';
  const file = path.resolve(GAME_DIR, '.' + rel);
  // Traversal guard + never serve server internals / owner data.
  const relToGame = path.relative(GAME_DIR, file);
  if (relToGame.startsWith('..') || path.isAbsolute(relToGame) ||
      relToGame.startsWith('online' + path.sep) || relToGame.startsWith('packaging' + path.sep)) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('مش موجود'); return;
  }
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('مش موجود'); return; }
    const ext = path.extname(file).toLowerCase();
    const noCache = ext === '.html' || path.basename(file) === 'version.json' || path.basename(file) === 'sw.js';
    const headers = {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Cache-Control': noCache ? 'no-cache' : 'public, max-age=86400',
      'X-Content-Type-Options': 'nosniff',
      'Accept-Ranges': 'bytes',
    };
    // Range support: iOS Safari refuses/seeks badly on audio without 206.
    const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
    if (range && (range[1] || range[2])) {
      let start = range[1] ? parseInt(range[1], 10) : Math.max(0, st.size - parseInt(range[2], 10));
      let end = range[1] && range[2] ? Math.min(parseInt(range[2], 10), st.size - 1) : st.size - 1;
      if (start > end || start >= st.size) {
        res.writeHead(416, { 'Content-Range': 'bytes */' + st.size }); res.end(); return;
      }
      headers['Content-Range'] = 'bytes ' + start + '-' + end + '/' + st.size;
      headers['Content-Length'] = end - start + 1;
      res.writeHead(206, headers);
      if (req.method === 'HEAD') { res.end(); return; }
      fs.createReadStream(file, { start, end }).pipe(res);
      return;
    }
    headers['Content-Length'] = st.size;
    res.writeHead(200, headers);
    if (req.method === 'HEAD') { res.end(); return; }
    fs.createReadStream(file).pipe(res);
  });
}
const server = http.createServer((req, res) => {
  const urlPath = (req.url || '/').split('?')[0];
  if (urlPath === '/healthz' || urlPath === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(healthJson())); return;
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); res.end(); return; }
  serveStatic(req, res, urlPath);
});

server.on('upgrade', (req, sock) => {
  const key = req.headers['sec-websocket-key'];
  if (!key) { sock.destroy(); return; }
  const accept = crypto.createHash('sha1').update(key + GUID).digest('base64');
  sock.write(
    'HTTP/1.1 101 Switching Protocols\r\n' +
    'Upgrade: websocket\r\nConnection: Upgrade\r\n' +
    'Sec-WebSocket-Accept: ' + accept + '\r\n\r\n');
  const client = {
    id: nextId++, name: null, state: null, sock,
    room: roomForNewPlayer(), buf: Buffer.alloc(0), frag: '', gone: false,
    lastSeen: Date.now(),
  };
  rooms.get(client.room).set(client.id, client);
  sock.on('data', (chunk) => feedFrames(client, chunk));
  sock.on('close', () => dropClient(client));
  sock.on('error', () => dropClient(client));
});

const keepalive = setInterval(() => {
  const now = Date.now();
  for (const members of rooms.values()) {
    for (const client of [...members.values()]) {
      if (now - client.lastSeen > CLIENT_TIMEOUT_MS) { dropClient(client); continue; }
      try { client.sock.write(Buffer.from([0x89, 0x00])); } // WS ping, empty payload
      catch (e) { dropClient(client); }
    }
  }
}, KEEPALIVE_MS);
keepalive.unref();

server.listen(PORT, () => {
  console.log('Issa car game on http://localhost:' + PORT + '/ (game + online, rooms of ' + MAX_PER_ROOM + ', health at /healthz)');
});
