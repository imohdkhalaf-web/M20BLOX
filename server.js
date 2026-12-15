
const express = require("express");
const http = require("http");
const { WebSocketServer } = require("ws");
const crypto = require("crypto");
const app = express();
app.get("/debug", (req, res) => {
  const fs = require("fs");
  res.json({
    publicExists: fs.existsSync(__dirname + "/public"),
    indexExists: fs.existsSync(__dirname + "/public/index.html")
  });
});

app.use(express.static(__dirname + "/public"));

const server = http.createServer(app);
const wss = new WebSocketServer({
  server,
  maxPayload: 2048
});

const players = new Map();
const phrases = [
  "Hello!",
  "Nice jump!",
  "Good game!",
  "Follow me!"
];

function broadcast(data) {
  for (const client of wss.clients) {
    if (client.readyState === 1) {
      client.send(JSON.stringify(data));
    }
  }
}

wss.on("connection", ws => {
  const id = crypto.randomUUID();
  let lastChat = 0;
  ws.send(JSON.stringify({type:"id", id}));

  ws.on("message", raw => {
    try {
      const m = JSON.parse(raw);

      if (m.type === "join" && !players.has(id)) {
        players.set(id, {
          id,
          name: String(m.name || "Player")
            .replace(/[^a-zA-Z0-9_]/g,"")
            .slice(0,18) || "Player",
          color: /^#[0-9a-f]{6}$/i.test(m.color)
            ? m.color : "#2878ff",
          x: 50,
          y: 300
        });
      }

      const p = players.get(id);
      if (!p) return;

      if (m.type === "move" &&
          Number.isFinite(m.x) &&
          Number.isFinite(m.y)) {
        p.x = Math.max(0, Math.min(2400,m.x));
        p.y = Math.max(-200, Math.min(700,m.y));
      }

      if (m.type === "chat" &&
          phrases.includes(m.text) &&
          Date.now() - lastChat > 1000) {
        lastChat = Date.now();
        broadcast({
          type:"chat",
          name:p.name,
          text:m.text
        });
      }
    } catch {}
  });

  ws.on("close", () => players.delete(id));
  ws.on("error", () => players.delete(id));
});

setInterval(() => {
  broadcast({
    type:"state",
    players:[...players.values()]
  });
}, 50);

server.listen(process.env.PORT || 3000, "0.0.0.0", () => {
  console.log("M20BLOX ONLINE!");
});
