const express = require('express');
const http = require('http');
const path = require('path');
const fs = require('fs');
const { WebSocketServer } = require('ws');

const MAX = 7;
const rooms = { room1: new Map(), room2: new Map() };
const app = express();
function findGame() {
  let best = null, size = 0;
  for (const d of [path.join(__dirname, 'public'), __dirname]) {
    let files = []; try { files = fs.readdirSync(d); } catch (e) {}
    for (const f of files) {
      if (!/\.html$/i.test(f)) continue;
      const p = path.join(d, f), s = fs.statSync(p).size;
      if (s > size) { size = s; best = p; }
    }
  }
  return best;
}
app.get('/health', (req, res) => res.send('ok'));
app.get('/', (req, res) => {
  const f = findGame();
  if (f) res.sendFile(f); else res.send('no html found');
});
const server = http.createServer(app);
const wss = new WebSocketServer({ server });

const counts = () => ({ room1: rooms.room1.size, room2: rooms.room2.size, max: MAX });
const send = (ws, m) => { if (ws.readyState === 1) ws.send(JSON.stringify(m)); };
let nextId = 1;

wss.on('connection', (ws) => {
  ws.id = nextId++; ws.room = null;
  ws.alive = true; ws.on('pong', () => (ws.alive = true));
  send(ws, { t: 'rooms', ...counts() });
  ws.on('message', (raw) => {
    let m; try { m = JSON.parse(raw); } catch { return; }
    if (m.t === 'rooms') return send(ws, { t: 'rooms', ...counts() });
    if (m.t === 'join') {
      const r = rooms[m.room];
      if (!r || ws.room) return send(ws, { t: 'error', msg: 'اتاق پیدا نشد' });
      if (r.size >= MAX) return send(ws, { t: 'full' });
      ws.room = m.room; ws.name = String(m.name || 'بازیکن').slice(0, 14);
      r.set(ws.id, ws);
      send(ws, { t: 'welcome', id: ws.id, room: m.room, players: [...r.values()].filter(p => p !== ws).map(p => ({ id: p.id, name: p.name, s: p.state })) });
      for (const p of r.values()) if (p !== ws) send(p, { t: 'join', id: ws.id, name: ws.name });
      return;
    }
    if (!ws.room) return;
    const r = rooms[ws.room];
    if (m.t === 's') { ws.state = m.s; for (const p of r.values()) if (p !== ws) send(p, { t: 's', id: ws.id, s: m.s }); }
    else if (m.t === 'hit') { const p = r.get(m.to); if (p) send(p, { t: 'hit', from: ws.id, d: Math.min(40, +m.d || 5) }); }
    else if (m.t === 'ev') { for (const p of r.values()) if (p !== ws && (!m.to || m.to === p.id)) send(p, { ...m, from: ws.id }); }
    else if (m.t === 'chat') { const text = String(m.text || '').slice(0, 80); for (const p of r.values()) send(p, { t: 'chat', id: ws.id, name: ws.name, text }); }
  });
  ws.on('close', () => {
    if (!ws.room) return;
    const r = rooms[ws.room]; r.delete(ws.id);
    for (const p of r.values()) send(p, { t: 'leave', id: ws.id });
  });
});

setInterval(() => { for (const ws of wss.clients) { if (!ws.alive) { ws.terminate(); continue; } ws.alive = false; ws.ping(); } }, 15000);
server.listen(process.env.PORT || 3000, () => console.log('Pars server up'));
