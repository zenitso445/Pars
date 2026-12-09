const express = require('express');
const http = require('http');
const WebSocket = require('ws');
const path = require('path');

const app = express();
const server = http.createServer(app);
const wss = new WebSocket.Server({ server });

app.use(express.static(path.join(__dirname, 'public')));

const MAX_PLAYERS = 7;
const rooms = { room1: [], room2: [] };

wss.on('connection', (ws) => {
  ws.on('message', (message) => {
    let data;
    try { data = JSON.parse(message); } catch (e) { return; }

    if (data.type === 'join') {
      let assignedRoom = null;
      if (rooms.room1.length < MAX_PLAYERS) assignedRoom = 'room1';
      else if (rooms.room2.length < MAX_PLAYERS) assignedRoom = 'room2';
      else {
        ws.send(JSON.stringify({ type: 'error', message: 'سرورها پر شدن!' }));
        return;
      }
      ws.room = assignedRoom;
      rooms[assignedRoom].push(ws);

      ws.send(JSON.stringify({ type: 'joined', room: assignedRoom, players: rooms[assignedRoom].length }));
      rooms[assignedRoom].forEach(client => {
        if (client.readyState === WebSocket.OPEN) {
          client.send(JSON.stringify({ type: 'update', room: assignedRoom, players: rooms[assignedRoom].length }));
        }
      });
    }
    if (data.type === 'action' && ws.room) {
      rooms[ws.room].forEach(client => {
        if (client !== ws && client.readyState === WebSocket.OPEN) client.send(message);
      });
    }
  });

  ws.on('close', () => {
    if (ws.room) {
      rooms[ws.room] = rooms[ws.room].filter(client => client !== ws);
      rooms[ws.room].forEach(client => {
        if (client.readyState === WebSocket.OPEN) {
          client.send(JSON.stringify({ type: 'update', room: ws.room, players: rooms[ws.room].length }));
        }
      });
    }
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`Server is running on port ${PORT}`));
