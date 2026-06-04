const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

const PORT = Number(process.env.PORT || 8080);
const HOST = process.env.HOST || "0.0.0.0";
const TICK_MS = 50;
const WORLD = { width: 1600, height: 900 };
const HILL = { x: WORLD.width * 0.5, y: WORLD.height * 0.52, radius: 78 };
const PUBLIC_DIR = path.join(__dirname, "public");

// Game phases: "lobby" (waiting for players, no ants), "playing", "gameover".
const PHASE = { LOBBY: "lobby", PLAYING: "playing", GAMEOVER: "gameover" };

const mime = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".png": "image/png",
  ".ico": "image/x-icon",
};

const players = new Map();
const clients = new Set();
let ants = [];
let hillHealth = 100;
let wave = 1;
let nextAntId = 1;
let lastSpawn = 0;
let gameOverAt = 0;
let phase = PHASE.LOBBY;
let startedAt = 0;
let startedBy = "";

const foodTypes = [
  { key: "crumb", label: "Crumb", color: "#f8d56b", bonus: 6, size: 0.75 },
  { key: "berry", label: "Berry", color: "#d9476f", bonus: 12, size: 0.9 },
  { key: "leaf", label: "Leaf", color: "#67c65b", bonus: 18, size: 1.05 },
];

function now() {
  return Date.now();
}

function makeId(prefix) {
  return `${prefix}_${crypto.randomBytes(8).toString("hex")}`;
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function dist(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function hitRadius(ant) {
  return ant.radius * (ant.elite ? 2.05 : 1.9);
}

function rand(min, max) {
  return min + Math.random() * (max - min);
}

function spawnAnt() {
  const edge = Math.floor(Math.random() * 4);
  let x = 0;
  let y = 0;

  if (edge === 0) {
    x = rand(-80, WORLD.width + 80);
    y = -70;
  } else if (edge === 1) {
    x = WORLD.width + 70;
    y = rand(-80, WORLD.height + 80);
  } else if (edge === 2) {
    x = rand(-80, WORLD.width + 80);
    y = WORLD.height + 70;
  } else {
    x = -70;
    y = rand(-80, WORLD.height + 80);
  }

  const foodRoll = Math.random();
  let food = null;
  if (foodRoll > 0.58) {
    food = foodTypes[Math.floor(Math.random() * foodTypes.length)];
  }

  const elite = Math.random() < Math.min(0.08 + wave * 0.01, 0.22);
  const radius = elite ? 30 : 24;

  ants.push({
    id: nextAntId++,
    x,
    y,
    wobble: rand(0, Math.PI * 2),
    speed: rand(58, 82) + wave * 2.6 + (food ? 9 : 0) + (elite ? 16 : 0),
    radius,
    points: (elite ? 18 : 10) + (food ? food.bonus : 0),
    food,
    elite,
    bornAt: now(),
  });
}

function resetGame() {
  ants = [];
  hillHealth = 100;
  wave = 1;
  nextAntId = 1;
  lastSpawn = 0;
  gameOverAt = 0;
  for (const player of players.values()) {
    player.score = 0;
    player.squishes = 0;
    player.streak = 0;
  }
}

function startGame(starterName) {
  resetGame();
  phase = PHASE.PLAYING;
  startedAt = now();
  startedBy = starterName || "";
}

function endToLobby() {
  phase = PHASE.LOBBY;
  ants = [];
  gameOverAt = 0;
  startedBy = "";
}

function tick() {
  const t = now();

  // Keep connected players alive so idle (non-clicking) viewers aren't dropped.
  for (const client of clients) {
    if (client._pid) {
      const p = players.get(client._pid);
      if (p) p.lastSeen = t;
    }
  }

  if (phase === PHASE.GAMEOVER) {
    if (gameOverAt && t - gameOverAt > 4500) endToLobby();
  }

  if (phase === PHASE.PLAYING) {
    const spawnEvery = clamp(820 - wave * 32, 260, 820);

    if (t - lastSpawn > spawnEvery) {
      lastSpawn = t;
      spawnAnt();
      if (wave > 4 && Math.random() < 0.18) spawnAnt();
    }

    // Wave up roughly every 15s of active play.
    const elapsed = t - startedAt;
    const targetWave = 1 + Math.floor(elapsed / 15000);
    if (targetWave > wave) wave = targetWave;

    ants = ants.filter((ant) => {
      const dx = HILL.x - ant.x;
      const dy = HILL.y - ant.y;
      const len = Math.hypot(dx, dy) || 1;
      const wobble = Math.sin(t / 280 + ant.wobble) * 0.34;
      const nx = dx / len;
      const ny = dy / len;
      const px = -ny;
      const py = nx;
      const step = ant.speed * (TICK_MS / 1000);

      ant.x += (nx + px * wobble) * step;
      ant.y += (ny + py * wobble) * step;
      ant.angle = Math.atan2(ny, nx) + Math.PI / 2;

      if (dist(ant, HILL) <= HILL.radius - 8) {
        hillHealth = clamp(hillHealth - (ant.elite ? 9 : 5) - (ant.food ? 2 : 0), 0, 100);
        broadcastFx({ kind: "breach", x: ant.x, y: ant.y, elite: ant.elite });
        if (hillHealth <= 0) {
          phase = PHASE.GAMEOVER;
          gameOverAt = t;
        }
        return false;
      }

      return true;
    });
  }

  for (const [id, player] of players) {
    if (t - player.lastSeen > 20000) {
      players.delete(id);
    }
  }

  broadcast();
}

function publicState() {
  return {
    world: WORLD,
    hill: HILL,
    hillHealth,
    wave,
    phase,
    startedBy,
    gameOver: phase === PHASE.GAMEOVER,
    ants: ants.map((ant) => ({
      id: ant.id,
      x: Math.round(ant.x),
      y: Math.round(ant.y),
      angle: ant.angle || 0,
      radius: ant.radius,
      points: ant.points,
      food: ant.food,
      elite: ant.elite,
    })),
    players: [...players.values()]
      .sort((a, b) => b.score - a.score || b.squishes - a.squishes)
      .map((player) => ({
        id: player.id,
        name: player.name,
        color: player.color,
        score: player.score,
        squishes: player.squishes,
        streak: player.streak,
      })),
    cursors: [...players.values()]
      .filter((player) => player.cursor && now() - player.cursor.at < 2000)
      .map((player) => ({
        id: player.id,
        name: player.name,
        color: player.color,
        x: Math.round(player.cursor.x),
        y: Math.round(player.cursor.y),
      })),
  };
}

function broadcast() {
  const payload = `data: ${JSON.stringify({ type: "state", state: publicState() })}\n\n`;
  for (const client of clients) {
    client.write(payload);
  }
}

function broadcastFx(fx) {
  const payload = `data: ${JSON.stringify({ type: "fx", fx })}\n\n`;
  for (const client of clients) {
    client.write(payload);
  }
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(body),
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let body = "";
    req.on("data", (chunk) => {
      body += chunk;
      if (body.length > 50_000) req.destroy();
    });
    req.on("end", () => {
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch (error) {
        reject(error);
      }
    });
    req.on("error", reject);
  });
}

function normalizeName(value) {
  return String(value || "Player")
    .replace(/[^\w .-]/g, "")
    .trim()
    .slice(0, 18) || "Player";
}

const PLAYER_COLORS = [
  "#f97316", // orange
  "#38bdf8", // sky
  "#22c55e", // green
  "#e879f9", // magenta
  "#facc15", // yellow
  "#fb7185", // rose
  "#a78bfa", // violet
  "#2dd4bf", // teal
];

// Give every player a distinct color where possible: pick the least-used color,
// breaking ties with a stable hash of the player so reloads stay consistent.
function assignColor(seed) {
  const used = new Map();
  for (const color of PLAYER_COLORS) used.set(color, 0);
  for (const player of players.values()) {
    if (used.has(player.color)) used.set(player.color, used.get(player.color) + 1);
  }
  let hash = 0;
  for (const char of seed) hash = (hash + char.charCodeAt(0)) % PLAYER_COLORS.length;

  let pick = PLAYER_COLORS[hash];
  let pickCount = Infinity;
  for (let i = 0; i < PLAYER_COLORS.length; i++) {
    const color = PLAYER_COLORS[(hash + i) % PLAYER_COLORS.length];
    const count = used.get(color);
    if (count < pickCount) {
      pick = color;
      pickCount = count;
    }
  }
  return pick;
}

async function routeApi(req, res) {
  if (req.url === "/api/join" && req.method === "POST") {
    const body = await readBody(req);
    const id = typeof body.id === "string" && body.id.startsWith("player_") ? body.id : makeId("player");
    const name = normalizeName(body.name);
    const existing = players.get(id);
    players.set(id, {
      id,
      name,
      color: existing?.color || assignColor(id + name),
      score: existing?.score || 0,
      squishes: existing?.squishes || 0,
      streak: existing?.streak || 0,
      cursor: existing?.cursor || null,
      lastSeen: now(),
    });
    sendJson(res, 200, { id, state: publicState() });
    return;
  }

  if (req.url === "/api/start" && req.method === "POST") {
    const body = await readBody(req);
    const player = players.get(body.playerId);
    if (!player) {
      sendJson(res, 409, { ok: false, error: "join first" });
      return;
    }
    player.lastSeen = now();
    if (phase !== PHASE.PLAYING) {
      startGame(player.name);
      broadcast();
    }
    sendJson(res, 200, { ok: true, state: publicState() });
    return;
  }

  if (req.url === "/api/cursor" && req.method === "POST") {
    const body = await readBody(req);
    const player = players.get(body.playerId);
    if (!player) {
      sendJson(res, 409, { ok: false });
      return;
    }
    player.lastSeen = now();
    const x = Number(body.x);
    const y = Number(body.y);
    if (Number.isFinite(x) && Number.isFinite(y)) {
      player.cursor = { x, y, at: now() };
    } else {
      player.cursor = null;
    }
    sendJson(res, 200, { ok: true });
    return;
  }

  if (req.url === "/api/squish" && req.method === "POST") {
    const body = await readBody(req);
    const player = players.get(body.playerId);
    if (!player || phase !== PHASE.PLAYING) {
      sendJson(res, 409, { ok: false });
      return;
    }

    player.lastSeen = now();
    const click = { x: Number(body.x), y: Number(body.y) };
    let hitIndex = -1;
    let best = Infinity;
    const requestedAntId = Number(body.antId);

    if (Number.isFinite(requestedAntId)) {
      const requestedIndex = ants.findIndex((ant) => ant.id === requestedAntId);
      if (requestedIndex >= 0 && dist(click, ants[requestedIndex]) <= hitRadius(ants[requestedIndex]) + 18) {
        hitIndex = requestedIndex;
      }
    }

    if (hitIndex < 0) {
      ants.forEach((ant, index) => {
        const d = dist(click, ant);
        if (d <= hitRadius(ant) && d < best) {
          hitIndex = index;
          best = d;
        }
      });
    }

    if (hitIndex >= 0) {
      const [ant] = ants.splice(hitIndex, 1);
      player.streak += 1;
      const streakBonus = Math.min(player.streak - 1, 8);
      const points = ant.points + streakBonus;
      player.score += points;
      player.squishes += 1;
      sendJson(res, 200, { ok: true, points, food: ant.food, streak: player.streak });
      // Tell every client so the squish splat shows for the whole room.
      broadcastFx({
        kind: "squish",
        x: ant.x,
        y: ant.y,
        points,
        elite: ant.elite,
        food: ant.food,
        color: player.color,
      });
      broadcast();
      return;
    }

    player.streak = 0;
    sendJson(res, 200, { ok: false });
    broadcast();
    return;
  }

  if (req.url.startsWith("/api/events") && req.method === "GET") {
    res.writeHead(200, {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-cache, no-transform",
      connection: "keep-alive",
      "x-accel-buffering": "no",
    });
    const url = new URL(req.url, `http://${req.headers.host}`);
    const pid = url.searchParams.get("pid");
    if (pid) {
      res._pid = pid;
      const p = players.get(pid);
      if (p) p.lastSeen = now();
    }
    clients.add(res);
    res.write(`data: ${JSON.stringify({ type: "state", state: publicState() })}\n\n`);
    req.on("close", () => clients.delete(res));
    return;
  }

  sendJson(res, 404, { error: "Not found" });
}

function serveStatic(req, res) {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const requested = url.pathname === "/" ? "/index.html" : decodeURIComponent(url.pathname);
  const filePath = path.normalize(path.join(PUBLIC_DIR, requested));

  if (!filePath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    res.end("Forbidden");
    return;
  }

  fs.readFile(filePath, (error, data) => {
    if (error) {
      res.writeHead(404);
      res.end("Not found");
      return;
    }

    res.writeHead(200, {
      "content-type": mime[path.extname(filePath)] || "application/octet-stream",
      "cache-control": "no-cache",
    });
    res.end(data);
  });
}

const server = http.createServer((req, res) => {
  if (req.url.startsWith("/api/")) {
    routeApi(req, res).catch((error) => {
      console.error(error);
      sendJson(res, 500, { error: "Server error" });
    });
    return;
  }

  serveStatic(req, res);
});

setInterval(tick, TICK_MS);

server.listen(PORT, HOST, () => {
  console.log(`Ant Hill Smash running at http://localhost:${PORT}`);
  console.log(`LAN players can join at http://<this-computer-ip>:${PORT}`);
});
