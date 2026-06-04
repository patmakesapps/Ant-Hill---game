const canvas = document.querySelector("#game");
const ctx = canvas.getContext("2d");
const joinForm = document.querySelector("#join");
const nameInput = document.querySelector("#name");
const scoreboard = document.querySelector("#scoreboard");
const statusText = document.querySelector("#status");
const healthFill = document.querySelector("#healthFill");
const waveText = document.querySelector("#wave");
const antCountText = document.querySelector("#antCount");
const toast = document.querySelector("#toast");
const lobby = document.querySelector("#lobby");
const lobbyPlayers = document.querySelector("#lobbyPlayers");
const lobbyHint = document.querySelector("#lobbyHint");
const startBtn = document.querySelector("#startBtn");

const ground = new Image();
ground.src = "/assets/ground.png";
const antImage = new Image();
antImage.src = "/assets/ant.png";
ground.addEventListener("load", () => (ground.ready = true));
antImage.addEventListener("load", () => (antImage.ready = true));

const playerKey = "antHillSmash.player";
const playerNameKey = "antHillSmash.name";
const ANT_SPRITE_ROTATION = -Math.PI / 4;
let playerId = localStorage.getItem(playerKey);
let state = null;
let view = { scale: 1, offsetX: 0, offsetY: 0, width: 1600, height: 900 };
let pointer = null;
let floaters = [];
let particles = [];
let events = null;
let lastFrame = performance.now();

nameInput.value = localStorage.getItem(playerNameKey) || "";

function myColor() {
  if (!state || !playerId) return "#fff7d6";
  const me = state.players.find((p) => p.id === playerId);
  return me ? me.color : "#fff7d6";
}

function fitCanvas() {
  const rect = canvas.getBoundingClientRect();
  const dpr = Math.max(1, window.devicePixelRatio || 1);
  const targetWidth = Math.round(rect.width * dpr);
  const targetHeight = Math.round(rect.height * dpr);
  if (canvas.width !== targetWidth || canvas.height !== targetHeight) {
    canvas.width = targetWidth;
    canvas.height = targetHeight;
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  if (!state) return;
  const sx = rect.width / state.world.width;
  const sy = rect.height / state.world.height;
  view.scale = Math.min(sx, sy);
  view.width = rect.width;
  view.height = rect.height;
  view.offsetX = (rect.width - state.world.width * view.scale) / 2;
  view.offsetY = (rect.height - state.world.height * view.scale) / 2;
}

function screenToWorld(clientX, clientY) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: (clientX - rect.left - view.offsetX) / view.scale,
    y: (clientY - rect.top - view.offsetY) / view.scale,
    sx: clientX - rect.left,
    sy: clientY - rect.top,
  };
}

/* ---------- Effects ---------- */

function spawnParticle(p) {
  particles.push({
    x: p.x,
    y: p.y,
    vx: p.vx,
    vy: p.vy,
    life: 0,
    maxLife: p.maxLife,
    size: p.size,
    color: p.color,
    gravity: p.gravity || 0,
    drag: p.drag ?? 0.9,
    shape: p.shape || "dot",
    spin: p.spin || 0,
    angle: p.angle || 0,
  });
}

function ring(x, y, color) {
  particles.push({
    x,
    y,
    vx: 0,
    vy: 0,
    life: 0,
    maxLife: 0.4,
    size: 6,
    color,
    gravity: 0,
    drag: 1,
    shape: "ring",
    grow: 120,
  });
}

function burst(x, y, count, colors, opts = {}) {
  const speed = opts.speed || 220;
  for (let i = 0; i < count; i++) {
    const a = Math.random() * Math.PI * 2;
    const s = speed * (0.35 + Math.random() * 0.65);
    spawnParticle({
      x,
      y,
      vx: Math.cos(a) * s,
      vy: Math.sin(a) * s - (opts.lift || 0),
      maxLife: (opts.life || 0.6) * (0.6 + Math.random() * 0.6),
      size: (opts.size || 5) * (0.6 + Math.random() * 0.9),
      color: colors[(Math.random() * colors.length) | 0],
      gravity: opts.gravity ?? 520,
      drag: opts.drag ?? 0.88,
      shape: opts.shape || "dot",
      spin: (Math.random() - 0.5) * 12,
      angle: Math.random() * Math.PI,
    });
  }
}

function floatText(x, y, text, color, big) {
  floaters.push({
    x,
    y,
    text,
    color,
    born: performance.now(),
    life: big ? 1100 : 850,
    big: Boolean(big),
  });
}

// A satisfying squish: dark ant gibs + food bits + shockwave ring + popping score.
function effectSquish(fx) {
  const gib = ["#3a2418", "#241108", "#4a2c1a", "#1c0f08"];
  burst(fx.x, fx.y, fx.elite ? 22 : 14, gib, {
    speed: fx.elite ? 280 : 220,
    size: fx.elite ? 7 : 5,
    life: 0.7,
    gravity: 560,
  });
  if (fx.food) {
    burst(fx.x, fx.y, 8, [fx.food.color, "#ffffff"], {
      speed: 180,
      size: 4,
      life: 0.55,
      gravity: 480,
    });
  }
  ring(fx.x, fx.y, fx.elite ? "#ffdb5c" : "#ffe9b0");
  const label = fx.food ? `+${fx.points} ${fx.food.label}!` : `+${fx.points}`;
  floatText(fx.x, fx.y, label, fx.color || "#fff2c2", true);
}

// Dirt impact when a shot misses the ground.
function effectDirt(x, y) {
  const palette = ["#6f4b25", "#5a3a1c", "#8a5f30", "#4a2f17", "#9a6b38"];
  for (let i = 0; i < 9; i++) {
    const a = -Math.PI / 2 + (Math.random() - 0.5) * 1.6;
    const s = 120 * (0.4 + Math.random());
    spawnParticle({
      x,
      y,
      vx: Math.cos(a) * s,
      vy: Math.sin(a) * s,
      maxLife: 0.5 * (0.6 + Math.random()),
      size: 3 + Math.random() * 3,
      color: palette[(Math.random() * palette.length) | 0],
      gravity: 620,
      drag: 0.9,
    });
  }
  particles.push({
    x,
    y,
    vx: 0,
    vy: 0,
    life: 0,
    maxLife: 0.45,
    size: 10,
    color: "rgba(20,12,6,0.5)",
    drag: 1,
    shape: "crater",
    grow: 40,
  });
}

// Red breach dust when an ant reaches the hill.
function effectBreach(fx) {
  burst(fx.x, fx.y, fx.elite ? 18 : 12, ["#e95a4b", "#ff8a5b", "#b33", "#7a2018"], {
    speed: 200,
    size: 6,
    life: 0.7,
    gravity: 380,
    lift: 60,
  });
  ring(fx.x, fx.y, "#ff6f5e");
}

function handleFx(fx) {
  if (!fx || !fx.kind) return;
  if (fx.kind === "squish") effectSquish(fx);
  else if (fx.kind === "breach") effectBreach(fx);
}

function updateParticles(dt) {
  for (const p of particles) {
    p.life += dt;
    if (p.grow) p.size += p.grow * dt;
    p.vy += p.gravity * dt;
    p.vx *= Math.pow(p.drag, dt * 60);
    p.vy *= Math.pow(p.drag, dt * 60);
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.angle += p.spin * dt;
  }
  particles = particles.filter((p) => p.life < p.maxLife);
}

function drawParticles() {
  for (const p of particles) {
    const t = p.life / p.maxLife;
    const alpha = 1 - t;
    ctx.globalAlpha = Math.max(0, alpha);
    if (p.shape === "ring") {
      ctx.strokeStyle = p.color;
      ctx.lineWidth = 4 * (1 - t);
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.stroke();
    } else if (p.shape === "crater") {
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, p.size, p.size * 0.5, 0, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillStyle = p.color;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.angle);
      ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size);
      ctx.restore();
    }
  }
  ctx.globalAlpha = 1;
}

/* ---------- Drawing ---------- */

function drawHill(hill) {
  const grd = ctx.createRadialGradient(hill.x - 18, hill.y - 20, 8, hill.x, hill.y, hill.radius);
  grd.addColorStop(0, "#8a5a2d");
  grd.addColorStop(0.58, "#5b351f");
  grd.addColorStop(1, "#2f1c12");
  ctx.fillStyle = grd;
  ctx.beginPath();
  ctx.ellipse(hill.x, hill.y, hill.radius * 1.35, hill.radius, -0.12, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "#1b120d";
  ctx.beginPath();
  ctx.ellipse(hill.x + 6, hill.y + 4, hill.radius * 0.58, hill.radius * 0.34, -0.08, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = "rgba(255, 221, 141, 0.22)";
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.ellipse(hill.x - 12, hill.y - 12, hill.radius * 0.98, hill.radius * 0.62, -0.12, Math.PI * 1.02, Math.PI * 1.72);
  ctx.stroke();
}

function drawFood(food, x, y, scale) {
  if (!food) return;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(-0.4);
  ctx.fillStyle = food.color;
  ctx.strokeStyle = "rgba(54, 35, 18, 0.72)";
  ctx.lineWidth = 2 / scale;

  if (food.key === "leaf") {
    ctx.beginPath();
    ctx.ellipse(0, 0, 12, 6, -0.65, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = "rgba(255,255,255,0.38)";
    ctx.beginPath();
    ctx.moveTo(-8, 4);
    ctx.lineTo(9, -5);
    ctx.stroke();
  } else if (food.key === "berry") {
    ctx.beginPath();
    ctx.arc(0, 0, 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "rgba(255,255,255,0.7)";
    ctx.beginPath();
    ctx.arc(-3, -3, 2, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.beginPath();
    ctx.roundRect(-9, -6, 18, 12, 4);
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
}

function drawAnt(ant) {
  ctx.save();
  ctx.translate(ant.x, ant.y);
  ctx.rotate(ant.angle + ANT_SPRITE_ROTATION);

  const size = ant.radius * (ant.elite ? 3.2 : 2.8);
  ctx.globalAlpha = 0.22;
  ctx.fillStyle = "#000";
  ctx.beginPath();
  ctx.ellipse(4, ant.radius * 0.72, ant.radius * 0.82, ant.radius * 0.34, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = 1;

  drawFood(ant.food, 0, -size * 0.45, 1);

  if (antImage.ready) {
    ctx.drawImage(antImage, -size / 2, -size / 2, size, size);
  } else {
    ctx.fillStyle = "#2e1d17";
    ctx.beginPath();
    ctx.ellipse(0, 0, ant.radius * 0.7, ant.radius * 1.2, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  if (ant.elite) {
    ctx.strokeStyle = "rgba(255, 219, 92, 0.86)";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(0, 0, ant.radius + 6, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();
}

// A labelled crosshair target, drawn in a player's color with their name above it.
function drawTarget(x, y, color, name, isSelf) {
  ctx.save();
  ctx.translate(x, y);

  ctx.strokeStyle = color;
  ctx.lineWidth = isSelf ? 3.5 : 2.5;
  ctx.globalAlpha = isSelf ? 1 : 0.85;
  ctx.beginPath();
  ctx.arc(0, 0, 26, 0, Math.PI * 2);
  ctx.moveTo(-34, 0);
  ctx.lineTo(-14, 0);
  ctx.moveTo(14, 0);
  ctx.lineTo(34, 0);
  ctx.moveTo(0, -34);
  ctx.lineTo(0, -14);
  ctx.moveTo(0, 14);
  ctx.lineTo(0, 34);
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(0, 0, 2.5, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();

  if (name) {
    ctx.globalAlpha = 1;
    ctx.font = "800 18px system-ui";
    ctx.textAlign = "center";
    const w = ctx.measureText(name).width + 14;
    const ty = -44;
    ctx.fillStyle = "rgba(15, 12, 8, 0.7)";
    if (ctx.roundRect) {
      ctx.beginPath();
      ctx.roundRect(-w / 2, ty - 16, w, 22, 6);
      ctx.fill();
    }
    ctx.fillStyle = color;
    ctx.fillText(name, 0, ty);
  }
  ctx.restore();
}

function drawCursors() {
  if (!state) return;
  // Other players' targets.
  for (const c of state.cursors || []) {
    if (c.id === playerId) continue;
    drawTarget(c.x, c.y, c.color, c.name, false);
  }
  // Own target on top, following the local pointer for zero latency.
  if (pointer && playerId) {
    drawTarget(pointer.x, pointer.y, myColor(), null, true);
  }
}

function drawFloaters() {
  const nowMs = performance.now();
  for (const f of floaters) {
    const age = nowMs - f.born;
    const t = age / f.life;
    const alpha = Math.max(0, 1 - t);
    const pop = f.big ? 1 + Math.max(0, 0.5 - t) * 1.2 : 1;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(f.x, f.y - age * 0.05);
    ctx.scale(pop, pop);
    ctx.font = f.big ? "900 30px system-ui" : "800 24px system-ui";
    ctx.textAlign = "center";
    ctx.lineWidth = 5;
    ctx.strokeStyle = "rgba(20, 12, 6, 0.85)";
    ctx.strokeText(f.text, 0, 0);
    ctx.fillStyle = f.color;
    ctx.fillText(f.text, 0, 0);
    ctx.restore();
  }
  floaters = floaters.filter((f) => nowMs - f.born < f.life);
}

function render() {
  requestAnimationFrame(render);
  const nowMs = performance.now();
  const dt = Math.min(0.05, (nowMs - lastFrame) / 1000);
  lastFrame = nowMs;

  const rect = canvas.getBoundingClientRect();
  ctx.clearRect(0, 0, rect.width, rect.height);
  if (!state) return;

  updateParticles(dt);

  ctx.save();
  ctx.translate(view.offsetX, view.offsetY);
  ctx.scale(view.scale, view.scale);

  const pattern = ground.ready ? ctx.createPattern(ground, "repeat") : null;
  ctx.fillStyle = pattern || "#6f4b25";
  ctx.fillRect(0, 0, state.world.width, state.world.height);

  ctx.fillStyle = "rgba(0, 0, 0, 0.18)";
  ctx.fillRect(0, 0, state.world.width, state.world.height);

  drawHill(state.hill);
  for (const ant of state.ants) drawAnt(ant);
  drawParticles();
  drawCursors();
  drawFloaters();

  if (state.phase === "gameover") {
    ctx.fillStyle = "rgba(21, 16, 12, 0.72)";
    ctx.fillRect(0, 0, state.world.width, state.world.height);
    ctx.fillStyle = "#fff2c2";
    ctx.font = "900 64px system-ui";
    ctx.textAlign = "center";
    ctx.fillText("HILL OVERRUN", state.world.width / 2, state.world.height / 2 - 18);
    ctx.font = "700 24px system-ui";
    ctx.fillText("Returning to lobby...", state.world.width / 2, state.world.height / 2 + 32);
  }

  ctx.restore();
}

/* ---------- HUD / Lobby ---------- */

function updateHud() {
  if (!state) return;

  if (!playerId) {
    statusText.textContent = "Enter a name to join.";
  } else if (state.phase === "lobby") {
    statusText.textContent = "In the lobby. Hit Start when everyone's in.";
  } else if (state.phase === "playing") {
    statusText.textContent = "Click ants before they reach the hill!";
  } else {
    statusText.textContent = "Round over.";
  }

  healthFill.style.width = `${state.hillHealth}%`;
  waveText.textContent = state.wave;
  antCountText.textContent = state.ants.length;

  scoreboard.innerHTML = "";
  for (const player of state.players) {
    const li = document.createElement("li");
    li.innerHTML = `
      <span class="dot" style="background:${player.color}"></span>
      <span><strong></strong><small>${player.squishes} squishes · streak ${player.streak}</small></span>
      <span class="score">${player.score}</span>
    `;
    li.querySelector("strong").textContent = player.name;
    scoreboard.appendChild(li);
  }

  updateLobby();
}

function updateLobby() {
  const inGame = Boolean(playerId);
  const showLobby = inGame && (state.phase === "lobby" || state.phase === "gameover");
  lobby.classList.toggle("hidden", !showLobby);
  if (!showLobby) return;

  lobbyPlayers.innerHTML = "";
  for (const player of state.players) {
    const li = document.createElement("li");
    const dot = document.createElement("span");
    dot.className = "dot";
    dot.style.background = player.color;
    const nm = document.createElement("span");
    nm.textContent = player.name + (player.id === playerId ? " (you)" : "");
    li.append(dot, nm);
    lobbyPlayers.appendChild(li);
  }

  if (state.phase === "gameover") {
    lobbyHint.textContent = "Round over — start again when ready.";
    startBtn.textContent = "Play Again";
  } else {
    lobbyHint.textContent = `${state.players.length} player${state.players.length === 1 ? "" : "s"} ready. Anyone can start.`;
    startBtn.textContent = "Start Game";
  }
}

function showToast(text, x, y) {
  toast.textContent = text;
  toast.style.left = `${x}px`;
  toast.style.top = `${y}px`;
  toast.classList.add("show");
  window.clearTimeout(showToast.timer);
  showToast.timer = window.setTimeout(() => toast.classList.remove("show"), 480);
}

function findTargetAnt(worldPoint) {
  if (!state) return null;
  let best = null;
  let bestDistance = Infinity;
  for (const ant of state.ants) {
    const distance = Math.hypot(worldPoint.x - ant.x, worldPoint.y - ant.y);
    const visualRadius = ant.radius * (ant.elite ? 2.05 : 1.9);
    if (distance <= visualRadius && distance < bestDistance) {
      best = ant;
      bestDistance = distance;
    }
  }
  return best;
}

/* ---------- Networking ---------- */

async function join(name) {
  const response = await fetch("/api/join", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ id: playerId, name }),
  });
  const data = await response.json();
  playerId = data.id;
  localStorage.setItem(playerKey, playerId);
  localStorage.setItem(playerNameKey, name);
  state = data.state;
  joinForm.classList.add("hidden");
  connectEvents();
  fitCanvas();
  updateHud();
}

async function startGame() {
  if (!playerId) return;
  particles = [];
  floaters = [];
  await fetch("/api/start", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ playerId }),
  }).catch(() => {});
}

async function squish(worldPoint) {
  if (!playerId || !state || state.phase !== "playing") return;
  const targetAnt = findTargetAnt(worldPoint);
  const response = await fetch("/api/squish", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ playerId, x: worldPoint.x, y: worldPoint.y, antId: targetAnt?.id }),
  });
  const result = await response.json();
  if (!result.ok) {
    // Missed shot kicks up dirt right where they clicked.
    effectDirt(worldPoint.x, worldPoint.y);
    showToast("miss", worldPoint.sx, worldPoint.sy);
  }
  // Hits are drawn from the broadcast fx so the whole room sees them.
}

let lastCursorSent = 0;
function sendCursor(worldPoint) {
  if (!playerId) return;
  const t = performance.now();
  if (t - lastCursorSent < 60) return;
  lastCursorSent = t;
  fetch("/api/cursor", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ playerId, x: worldPoint.x, y: worldPoint.y }),
  }).catch(() => {});
}

function handleMessage(msg) {
  if (msg.type === "fx") {
    handleFx(msg.fx);
  } else if (msg.type === "state") {
    state = msg.state;
    fitCanvas();
    updateHud();
  }
}

function connectEvents() {
  if (events) events.close();
  const url = playerId ? `/api/events?pid=${encodeURIComponent(playerId)}` : "/api/events";
  events = new EventSource(url);
  events.onmessage = (event) => {
    try {
      handleMessage(JSON.parse(event.data));
    } catch (_) {
      /* ignore malformed frame */
    }
  };
  events.onerror = () => {
    statusText.textContent = "Connection lost. Reconnecting...";
  };
}

/* ---------- Input ---------- */

joinForm.addEventListener("submit", (event) => {
  event.preventDefault();
  join(nameInput.value || "Player").catch(() => {
    statusText.textContent = "Could not join.";
  });
});

startBtn.addEventListener("click", () => startGame());

canvas.addEventListener("pointermove", (event) => {
  pointer = screenToWorld(event.clientX, event.clientY);
  sendCursor(pointer);
});

canvas.addEventListener("pointerleave", () => {
  pointer = null;
});

canvas.addEventListener("pointerdown", (event) => {
  event.preventDefault();
  const point = screenToWorld(event.clientX, event.clientY);
  pointer = point;
  sendCursor(point);
  squish(point);
});

window.addEventListener("resize", fitCanvas);

connectEvents();

if (playerId && nameInput.value) {
  join(nameInput.value).catch(() => {});
}

fitCanvas();
render();
