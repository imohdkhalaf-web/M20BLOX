
'use strict';

const express = require('express');
const http = require('http');
const { WebSocketServer } = require('ws');
const crypto = require('crypto');
const path = require('path');

const app = express();
app.use(express.static(path.join(__dirname, 'public')));

const server = http.createServer(app);
const wss = new WebSocketServer({
  noServer: true,
  maxPayload: 2048
});

const players = new Map();

const phrases = new Set([
  'Hello!',
  'Nice jump!',
  'Good game!',
  'Follow me!'
]);

const clamp = (v, a, b) =>
  Math.max(a, Math.min(b, v));

const json = (socket, data) => {
  if (socket.readyState === 1 &&
      socket.bufferedAmount < 65536) {
    socket.send(JSON.stringify(data));
  }
};

app.get('/health', (req, res) => {
  res.json({
    ok: true,
    players: players.size,
    version: '3D'
  });
});

server.on('upgrade', (req, socket, head) => {
  const pathname = new URL(
    req.url,
    'http://localhost'
  ).pathname;

  if (pathname !== '/3d' && pathname !== '/') {
    socket.destroy();
    return;
  }

  wss.handleUpgrade(req, socket, head, ws => {
    wss.emit('connection', ws, pathname);
  });
});

function sameRoom(a, b) {
  return a.mode === b.mode &&
         a.course === b.course;
}

wss.on('connection', (ws, pathname) => {
  const id = crypto.randomUUID();

  let p = null;
  let lastChat = 0;
  let lastMove = 0;

  ws.isAlive = true;

  ws.on('pong', () => {
    ws.isAlive = true;
  });

  ws.on('error', () => {});

  json(ws, { type: 'id', id });

  ws.on('message', raw => {
    let m;

    try {
      m = JSON.parse(raw);
    } catch {
      return;
    }

    if (!m || typeof m !== 'object') return;

    if (m.type === 'join' && !p) {
      const mode =
        pathname === '/3d' ? '3d' : 'legacy';

      const course =
        mode === '3d' && Number.isInteger(m.course)
          ? clamp(m.course, 0, 3)
          : 0;

      p = {
        id,
        mode,
        course,
        name: String(m.name || 'Player')
          .replace(/[^a-zA-Z0-9_]/g, '')
          .slice(0, 18) || 'Player',

        color: /^#[0-9a-f]{6}$/i.test(m.color)
          ? m.color
          : '#f8404f',

        x: mode === '3d' ? 0 : 50,
        y: mode === '3d' ? 0 : 300,
        z: 0,
        dir: 0
      };

      players.set(id, { ws, p });

    } else if (
      p &&
      m.type === 'move' &&
      Number.isFinite(m.x) &&
      Number.isFinite(m.y)
    ) {
      const now = Date.now();

      if (now - lastMove < 25) return;

      lastMove = now;

      if (p.mode === '3d') {
        if (!Number.isFinite(m.z)) return;

        p.x = clamp(m.x, -160, 160);
        p.y = clamp(m.y, -20, 40);
        p.z = clamp(m.z, -240, 30);

        p.dir = Number.isFinite(m.dir)
          ? m.dir % (Math.PI * 2)
          : 0;

      } else {
        p.x = clamp(m.x, 0, 2400);
        p.y = clamp(m.y, -200, 700);
      }

    } else if (
      p &&
      m.type === 'chat' &&
      phrases.has(m.text) &&
      Date.now() - lastChat > 1000
    ) {
      lastChat = Date.now();

      for (const { ws: client, p: peer }
        of players.values()) {

        if (sameRoom(p, peer)) {
          json(client, {
            type: 'chat',
            name: p.name,
            text: m.text
          });
        }
      }
    }
  });

  ws.on('close', () => {
    players.delete(id);
  });
});

setInterval(() => {
  const rooms = new Map();

  for (const { p } of players.values()) {
    const key = p.mode + ':' + p.course;

    if (!rooms.has(key)) {
      rooms.set(key, []);
    }

    rooms.get(key).push(p);
  }

  for (const { ws, p } of players.values()) {
    json(ws, {
      type: 'state',
      players: rooms.get(p.mode + ':' + p.course)
    });
  }
}, 50).unref();

setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.isAlive) {
      ws.terminate();
      continue;
    }

    ws.isAlive = false;
    ws.ping();
  }
}, 30000).unref();

server.listen(
  process.env.PORT || 3000,
  '0.0.0.0',
  () => console.log('M20BLOX 3D SERVER ONLINE!')
);
