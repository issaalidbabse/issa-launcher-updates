// Online groundwork (not connected to a live server yet).
// Protocol target: 20 players per server, name above car, voice chat later,
// houses/businesses/cars saved server-side, friends + invites.
// Message types: hello, welcome, state (pos/heading/speed/carId), chat,
// buy (house/business), trade (car sale between players), invite, leave.
export class IssaOnlineClient {
  constructor(url, playerName) {
    this.url = url; this.playerName = playerName;
    this.ws = null; this.players = new Map(); this.handlers = {};
  }
  on(type, fn) { this.handlers[type] = fn; }
  connect() {
    this.ws = new WebSocket(this.url);
    this.ws.onopen = () => this.send({ type: 'hello', name: this.playerName });
    this.ws.onmessage = (e) => {
      let m; try { m = JSON.parse(e.data); } catch { return; }
      if (m.type === 'state' && m.id) this.players.set(m.id, m);
      if (m.type === 'leave') this.players.delete(m.id);
      if (this.handlers[m.type]) this.handlers[m.type](m);
    };
  }
  send(obj) { if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify(obj)); }
  sendState(s) { this.send({ type: 'state', ...s }); }
  close() { if (this.ws) this.ws.close(); }
}
