
const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const path = require("path");

const {
  clerkMiddleware,
  clerkClient,
  getAuth
} = require("@clerk/express");

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(clerkMiddleware());

app.get("/api/config", (req, res) => {
  res.json({
    publishableKey: process.env.CLERK_PUBLISHABLE_KEY
  });
});

app.get("/api/account", (req, res) => {
  const auth = getAuth(req);

  if (!auth.userId) {
    return res.status(401).json({
      error: "Sign in required"
    });
  }

  res.json({
    signedIn: true,
    playerId: auth.userId
  });
});

app.use(express.static(path.join(__dirname, "public")));

const players = {};
const maps = {};
const games = ["obby", "speed", "tower", "coin"];

// Clerk multiplayer authentication
io.use(async (socket, next) => {
  try {
    const token = socket.handshake.auth?.token;

    
if (!token) {
  socket.data.isGuest = true;
  socket.data.guestName =
    "Guest_" + Math.floor(1000 + Math.random() * 9000);
  return next();
}

if (typeof token !== "string") {
  return next(new Error("Invalid token"));
}

    }

    const request = new Request(
      "https://m20blox.onrender.com/",
      {
        headers: {
          Authorization: `Bearer ${token}`
        }
      }
    );

    const state = await clerkClient.authenticateRequest(
      request,
      {
        authorizedParties: [
          "https://m20blox.onrender.com"
        ]
      }
    );

    const auth = state.toAuth();

    if (!auth?.userId) {
      return next(new Error("Invalid account"));
    }

    socket.data.userId = auth.userId;

    next();
  } catch (error) {
    next(new Error("Authentication failed"));
  }
});

function updateCounts() {
  const counts = {};

  Object.values(players).forEach(p => {
    counts[p.game] = (counts[p.game] || 0) + 1;
  });

  io.emit("counts", {
    total: io.sockets.sockets.size,
    games: counts
  });
}

io.on("connection", socket => {
  updateCounts();
  socket.emit("maps", maps);

  socket.on("joinGame", data => {
    if (!data || typeof data.game !== "string") return;

    if (!games.includes(data.game) &&
        !Object.hasOwn(maps, data.game)) return;

    if (players[socket.id]) {
      socket.leave(players[socket.id].game);
    }

    players[socket.id] = {
      id: socket.id,
      
name: socket.data.isGuest
  ? socket.data.guestName
  : String(data.name || "Player").slice(0, 20),

      game: data.game,
      x: 40,
      y: 240
    };

    socket.join(data.game);
    updateCounts();
  });

  socket.on("move", data => {
    const p = players[socket.id];

    if (!p || !data) return;
    if (!Number.isFinite(data.x) ||
        !Number.isFinite(data.y)) return;

    p.x = Math.max(0, Math.min(780, data.x));
    p.y = Math.max(0, Math.min(480, data.y));
  });

  socket.on("leaveGame", () => {
    if (players[socket.id]) {
      socket.leave(players[socket.id].game);
      delete players[socket.id];
    }

    updateCounts();
  });

  socket.on("publish", data => {
if (socket.data.isGuest) {
  return socket.emit("publishDenied");
}

    if (!data || !Array.isArray(data.blocks)) return;
    if (Object.keys(maps).length >= 100) return;

    const id = "custom_" + Date.now() + "_" +
      Math.random().toString(36).slice(2, 8);

    maps[id] = {
      name: String(data.name || "My Game").slice(0, 30),
      blocks: data.blocks.slice(0, 200)
        .filter(b => b && Number.isFinite(b.x)
          && Number.isFinite(b.y))
        .map(b => ({
          x: Math.max(0, Math.min(780, b.x)),
          y: Math.max(0, Math.min(480, b.y))
        }))
    };

    io.emit("maps", maps);
    socket.emit("published", id);
  });

  socket.on("disconnect", () => {
    delete players[socket.id];
    updateCounts();
  });
});

setInterval(() => {
  for (const game of [...games, ...Object.keys(maps)]) {
    io.to(game).emit("players",
      Object.values(players).filter(p => p.game === game)
    );
  }
}, 50);

server.listen(process.env.PORT || 3000, () => {
  console.log("M20BLOX 2.0 ONLINE!");
  console.log("Clerk authentication enabled");
});
