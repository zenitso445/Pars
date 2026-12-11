// سرور بازی «فرزند پارس» — نسخه‌ی ۸
// دو اتاق ۷ نفره. هر کشور ۳ بازیکن. شاه، شورش، پزشک، بیمارستان و فتح کشور سمت سرور کنترل می‌شن.
const express = require('express');
const http = require('http');
const path = require('path');
const fs = require('fs');
const { WebSocketServer } = require('ws');

const MAX = 7, PER_COUNTRY = 3;
const CIDS = ['pars', 'arab', 'greece', 'egypt', 'italy', 'india', 'china', 'carthage'];
const MIN5 = 5 * 60 * 1000;

const mkK = () => { const K = {}; for (const c of CIDS) K[c] = { king: null, kname: '', sat: 62, army: 30, tax: 1, owner: c, lock: 0, rebel: null, chief: null, clinics: [], docs: [], botT: 0 }; return K; };
const mkRoom = () => ({ p: new Map(), K: mkK(), homes: new Map(), cool: new Map(), botT: 0 });
const rooms = { room1: mkRoom(), room2: mkRoom() };

const app = express();
// بزرگ‌ترین فایل html توی public یا ریشه، بازیه
function findGame() {
  const dirs = [path.join(__dirname, 'public'), __dirname];
  let best = null, size = 0;
  for (const d of dirs) {
    let files = []; try { files = fs.readdirSync(d); } catch { }
    for (const f of files) if (f.toLowerCase().endsWith('.html')) {
      const p = path.join(d, f); let s = 0; try { s = fs.statSync(p).size; } catch { }
      if (s > size) { size = s; best = p; }
    }
  }
  return best;
}
app.get('/health', (req, res) => res.send('ok'));
app.get('/', (req, res) => { const g = findGame(); if (!g) return res.send('server ok - no html found (فایل بازی باید public/index.html باشه)'); res.sendFile(g); });
app.get('/naruto', (req, res) => res.sendFile(path.join(__dirname, 'public', 'naruto.html')));
app.use(express.static(path.join(__dirname, 'public')));
const server = http.createServer(app);
const wss = new WebSocketServer({ noServer: true, maxPayload: 40000 });
const nwss = new WebSocketServer({ noServer: true, maxPayload: 8000 });
server.on('upgrade', (req, sock, head) => {
  const u = (req.url || '/').split('?')[0];
  const w = u === '/n' ? nwss : wss;
  w.handleUpgrade(req, sock, head, (ws) => w.emit('connection', ws, req));
});

const counts = () => ({ room1: rooms.room1.p.size, room2: rooms.room2.p.size, max: MAX });
const send = (ws, m) => { if (ws.readyState === 1) ws.send(JSON.stringify(m)); };
const bcast = (R, m, except) => { for (const p of R.p.values()) if (p !== except) send(p, m); };
let nextId = 1;

const pubK = (c, k) => ({ t: 'k', c, king: k.king, kname: k.kname, sat: k.sat, army: k.army, tax: k.tax, owner: k.owner, lock: k.lock, rebel: k.rebel ? { id: k.rebel.id, name: k.rebel.name } : null, chief: k.chief, clinics: k.clinics });
const pushK = (R, c) => bcast(R, pubK(c, R.K[c]));
const fullK = (R) => { const o = {}; for (const c of CIDS) { const m = pubK(c, R.K[c]); delete m.t; delete m.c; o[c] = m; } return o; };
const inC = (R, c) => [...R.p.values()].filter(p => p.c === c);

// کشور و خونه‌ی بازیکن
function assignHome(R, name, hint) {
  const have = R.homes.get(name);
  if (have) return have;
  const names = (c) => [...R.homes.entries()].filter(([, v]) => v.c === c).map(([n]) => n);
  let c = null;
  if (CIDS.includes(hint) && names(hint).length < PER_COUNTRY) c = hint;
  if (!c) {
    const opts = CIDS.filter(x => names(x).length < PER_COUNTRY);
    const list = opts.length ? opts : CIDS;
    const ws = list.map(x => ([1, 3, 3, 1][Math.min(3, names(x).length)]) * (x === 'pars' ? 2 : 1));
    let r = Math.random() * ws.reduce((a, b) => a + b, 0);
    c = list[0]; for (let i = 0; i < list.length; i++) { r -= ws[i]; if (r <= 0) { c = list[i]; break; } }
  }
  const used = new Set([...R.homes.values()].filter(v => v.c === c).map(v => v.h));
  let h = 0; while (used.has(h)) h++;
  const v = { c, h }; R.homes.set(name, v); return v;
}
const kingOf = (R, ws) => CIDS.find(c => R.K[c].king === ws.id);

wss.on('connection', (ws) => {
  ws.id = nextId++; ws.room = null; ws.alive = true; ws.on('pong', () => (ws.alive = true));
  send(ws, { t: 'rooms', ...counts() });

  ws.on('message', (raw) => {
    let m; try { m = JSON.parse(raw); } catch { return; }
    if (m.t === 'rooms') return send(ws, { t: 'rooms', ...counts() });
    if (m.t === 'join') {
      const R = rooms[m.room];
      if (!R || ws.room) return send(ws, { t: 'error', msg: 'اتاق پیدا نشد' });
      const name = String(m.name || 'بازیکن').slice(0, 14);
      if ([...R.p.values()].some(p => p.name === name)) return send(ws, { t: 'error', msg: 'یه نفر با این اسم توی اتاقه. اسم دیگه‌ای بنویس.' });
      if (R.p.size >= MAX) return send(ws, { t: 'full' });
      ws.room = m.room; ws.name = name;
      const home = assignHome(R, name, m.home); ws.c = home.c; ws.h = home.h;
      // شاهی که برگشته
      const k = R.K[ws.c];
      if (k.kname === name) { k.king = ws.id; }
      R.p.set(ws.id, ws);
      send(ws, { t: 'welcome', id: ws.id, room: m.room, c: ws.c, h: ws.h, K: fullK(R), players: [...R.p.values()].filter(p => p !== ws).map(p => ({ id: p.id, name: p.name, c: p.c, s: p.state })) });
      bcast(R, { t: 'join', id: ws.id, name: ws.name, c: ws.c }, ws);
      if (k.king === ws.id) pushK(R, ws.c);
      return;
    }
    if (!ws.room) return;
    const R = rooms[ws.room], now = Date.now();

    if (m.t === 's') { ws.state = m.s; bcast(R, { t: 's', id: ws.id, s: m.s }, ws); return; }
    if (m.t === 'hit') { const p = R.p.get(m.to); if (p) send(p, { t: 'hit', from: ws.id, d: Math.min(40, +m.d || 5) }); return; }
    if (m.t === 'chat') { const text = String(m.text || '').slice(0, 80); bcast(R, { t: 'chat', id: ws.id, name: ws.name, text }); return; }

    // ----- شورش -----
    if (m.t === 'rb') {
      const c = ws.c, k = R.K[c];
      if (m.a === 'start') {
        const no = (why) => send(ws, { t: 'rbno', why });
        if (k.king === ws.id) return no('تو خودت شاهی!');
        if (k.rebel) return no('الان یه نفر دیگه توی کشورت شورش کرده. صبر کن.');
        if (k.lock > now) return no('تا ' + Math.ceil((k.lock - now) / 1000) + ' ثانیه‌ی دیگه توی این کشور شورش ممنوعه (بعد از هر شورش ۵ دقیقه آرامش).');
        if ((R.cool.get(ws.name) || 0) > now) return no('خودت تازه شورش کردی؛ ' + Math.ceil((R.cool.get(ws.name) - now) / 1000) + ' ثانیه‌ی دیگه.');
        if (k.sat >= 88) return no('مردم از شاه خیلی راضی‌ان؛ هیچ‌کس همراهت نمی‌شه.');
        k.rebel = { id: ws.id, name: ws.name, helpers: [], t: now };
        send(ws, { t: 'rbok' });
        for (const p of inC(R, c)) if (p !== ws) send(p, { t: 'rbask', id: ws.id, name: ws.name });
        pushK(R, c);
      } else if (m.a === 'join') {
        if (k.rebel && k.rebel.id !== ws.id && !k.rebel.helpers.includes(ws.id)) {
          k.rebel.helpers.push(ws.id);
          const r = R.p.get(k.rebel.id); if (r) send(r, { t: 'rbhelp', name: ws.name });
        }
      } else if (m.a === 'end') {
        if (!k.rebel || k.rebel.id !== ws.id) return;
        k.rebel = null; k.lock = now + MIN5; R.cool.set(ws.name, now + MIN5);
        if (m.win) {
          const old = k.king && k.king !== ws.id ? R.p.get(k.king) : null;
          if (old) send(old, { t: 'dethrone', c });
          k.king = ws.id; k.kname = ws.name; k.sat = 55; k.army = 30; k.tax = 1; k.owner = c; k.chief = null;
        }
        pushK(R, c);
      }
      return;
    }
    // ----- اطلاعات شاه -----
    if (m.t === 'kd') {
      const c = kingOf(R, ws); if (!c) return; const k = R.K[c];
      k.sat = Math.max(0, Math.min(100, +m.sat || 0)); k.army = Math.max(0, Math.min(500, +m.army || 0)); k.tax = [0, 1, 2].includes(+m.tax) ? +m.tax : 1;
      pushK(R, c); return;
    }
    // ----- شغل پزشک: هر کشور ۲ نفر -----
    if (m.t === 'cr') {
      const k = R.K[ws.c];
      if (m.k === 'doctor') {
        if (!k.docs.includes(ws.id) && k.docs.length >= 2) return send(ws, { t: 'cr', ok: false, k: 'doctor' });
        if (!k.docs.includes(ws.id)) k.docs.push(ws.id);
        send(ws, { t: 'cr', ok: true, k: 'doctor' });
      } else { k.docs = k.docs.filter(i => i !== ws.id); }
      return;
    }
    // ----- ساخت بیمارستان (فقط رئیس پزشکان، حداکثر ۱۰) -----
    if (m.t === 'cl') {
      const k = R.K[ws.c];
      if (k.chief !== ws.id || k.clinics.length >= 10) return;
      const x = +m.x, z = +m.z; if (!isFinite(x) || !isFinite(z)) return;
      k.clinics.push({ x: Math.round(x), z: Math.round(z), by: ws.name }); pushK(R, ws.c); return;
    }
    // ----- فتح کشور -----
    if (m.t === 'conq') {
      const c = String(m.c); if (!R.K[c] || c === ws.c) return; const k = R.K[c];
      const old = k.king && k.king !== ws.id ? R.p.get(k.king) : null; if (old) send(old, { t: 'dethrone', c });
      k.king = ws.id; k.kname = ws.name; k.owner = ws.c; k.rebel = null; k.sat = 50; k.lock = now + MIN5; k.chief = null;
      pushK(R, c); return;
    }
    // ----- رویدادهای عمومی -----
    if (m.t === 'ev') {
      if (m.k === 'chief') {
        const c = kingOf(R, ws); if (!c) return; const k = R.K[c], to = +m.to;
        if (!R.p.has(to) || R.p.get(to).c !== c) return;
        if (m.on) k.chief = to; else if (k.chief === to) k.chief = null;
        pushK(R, c);
      }
      const ev = { ...m, from: ws.id, name: m.name || ws.name };
      for (const p of R.p.values()) if (p !== ws && (!m.to || m.to === p.id)) send(p, ev);
      return;
    }
  });

  ws.on('close', () => {
    if (!ws.room) return;
    const R = rooms[ws.room]; R.p.delete(ws.id);
    for (const c of CIDS) {
      const k = R.K[c];
      k.docs = k.docs.filter(i => i !== ws.id);
      let ch = false;
      if (k.rebel && k.rebel.id === ws.id) { k.rebel = null; k.lock = Date.now() + MIN5; ch = true; }
      if (k.king === ws.id) { k.king = null; if (c !== ws.c) { k.kname = ''; } ch = true; }
      if (k.chief === ws.id) { k.chief = null; ch = true; }
      if (ch) pushK(R, c);
    }
    bcast(R, { t: 'leave', id: ws.id });
  });
});

// نگهبان: شورش‌های گیر‌کرده، رضایت کشورهای بدون شاه، بیمارستان‌های بات
setInterval(() => {
  const now = Date.now();
  for (const R of Object.values(rooms)) {
    for (const c of CIDS) {
      const k = R.K[c]; let ch = false;
      if (k.rebel && now - k.rebel.t > 15 * 60 * 1000) { k.rebel = null; k.lock = now + MIN5; ch = true; }
      if (!k.king) { const d = (62 - k.sat) * .1 + (Math.random() - .5) * 2; k.sat = Math.max(20, Math.min(95, Math.round((k.sat + d) * 10) / 10)); ch = true; }
      if (!k.chief && k.clinics.length < 4 && inC(R, c).length && now - (k.botT || 0) > 4 * 60 * 1000) {
        k.clinics.push({ bot: true, i: k.clinics.length }); k.botT = now; ch = true;
      }
      if (ch) pushK(R, c);
    }
  }
}, 60000);

// قطع‌شدن‌های بی‌صدا رو پاک می‌کنه
setInterval(() => { for (const ws of wss.clients) { if (!ws.alive) { ws.terminate(); continue; } ws.alive = false; ws.ping(); } }, 15000);


// ===== بازی نبرد قلمروها (مسیر /n) =====
const NROOMS = [new Map(), new Map()], NMAX = 10;
let nid = 1;
const nsend = (ws, m) => { if (ws.readyState === 1) ws.send(JSON.stringify(m)); };
nwss.on('connection', (ws) => {
  ws.alive = true; ws.on('pong', () => { ws.alive = true; });
  let room = null, me = null;
  ws.on('message', (raw) => {
    let m; try { m = JSON.parse(raw); } catch (e) { return; }
    if (!me) {
      if (m.t !== 'join') return;
      room = NROOMS.find(r => r.size < NMAX);
      if (!room) { nsend(ws, { t: 'full' }); ws.close(); return; }
      me = { id: nid++, name: String(m.name || 'Player').slice(0, 14), ch: (m.ch | 0) % 7, ws };
      nsend(ws, { t: 'welcome', id: me.id, players: [...room.values()].map(p => ({ id: p.id, name: p.name, ch: p.ch })) });
      for (const p of room.values()) nsend(p.ws, { t: 'pj', id: me.id, name: me.name, ch: me.ch });
      room.set(me.id, me); return;
    }
    if (m.t === 's' || m.t === 'fx' || m.t === 'ev') {
      if (m.t === 'ev') { m.txt = String(m.txt || '').slice(0, 60); }
      m.id = me.id;
      for (const p of room.values()) if (p !== me) nsend(p.ws, m);
    } else if (m.t === 'hit') {
      const to = room.get(m.to); if (!to) return;
      const d = Math.max(0, Math.min(150, +m.d || 0));
      nsend(to.ws, { t: 'hit', from: me.id, d, kx: +m.kx || 0, kz: +m.kz || 0, kv: +m.kv || 0, st: Math.min(2, +m.st || 0) });
    }
  });
  const bye = () => { if (room && me) { room.delete(me.id); for (const p of room.values()) nsend(p.ws, { t: 'pl', id: me.id }); me = null; } };
  ws.on('close', bye); ws.on('error', bye);
});
setInterval(() => { for (const ws of nwss.clients) { if (!ws.alive) { ws.terminate(); continue; } ws.alive = false; ws.ping(); } }, 15000);

server.listen(process.env.PORT || 3000, () => console.log('Pars server v8 up'));
