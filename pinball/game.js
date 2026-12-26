// Pinball: one table, two flippers, three balls.
const GAME_ID = "pinball";

// --- Logic (no DOM; testable with node) ---------------------------------
// Coordinates are canvas pixels (y points down), speeds px/s, angles radians from +x, clockwise on screen.

const W = 360;
const H = 540;
const GRAVITY = 900;
const MAX_SPEED = 1500;
const BALL_R = 10;
const DRAIN_Y = 528;
const DT = 1 / 120; // one tick
const SUBSTEPS = 4;
const BALLS = 3;
const CENTER_X = 166; // middle of the playfield (left wall to launch lane)
const LANE_X = 322; // inner wall of the launch lane
const START = { x: 336, y: 515 }; // ball resting on the lane floor
const CHARGE_TIME = 1.2;
const PLUNGE_MIN = 1000;
const PLUNGE_EXTRA = 400;

const deg = (a) => (a * Math.PI) / 180;
const seg = (x1, y1, x2, y2, e = 0.45) => ({ x1, y1, x2, y2, e });

const WALLS = [
  seg(10, 10, 290, 10), // top
  seg(10, 10, 10, 380), // left
  seg(350, 70, 350, 525), // right
  seg(10, 380, 80, 423), // left funnel, ends flush on the flipper
  seg(LANE_X, 375, 280, 423), // right funnel
  seg(LANE_X, 110, LANE_X, 525), // launch lane, inner wall
  seg(LANE_X, 525, 350, 525), // launch lane, floor
  seg(290, 10, 350, 70, 0.8), // deflector: turns a plunged ball into the playfield
];
const SLINGS = [seg(40, 328, 86, 392), seg(288, 336, 252, 392)];
const SLING_R = 4;
const BUMPERS = [{ x: 116, y: 150, r: 22 }, { x: 216, y: 150, r: 22 }, { x: 166, y: 228, r: 22 }];
const TARGETS = [170, 210, 250].map((y) => ({ x: 42, y, r: 9 })).concat([170, 210, 250].map((y) => ({ x: 290, y, r: 9 })));

const FLIPPER_LEN = 105;
const FLIPPER_R = 7;
const FLIPPER_SPEED = 14; // rad/s
const FLIPPER_MAX_KICK = 1200; // px/s: fastest ball a swinging flipper produces
const FLIPPERS = [
  { x: 80, y: 430, rest: deg(45), active: deg(-25) },
  { x: 280, y: 430, rest: deg(135), active: deg(205) },
];

const SCORE = { bumper: 100, target: 250, bonus: 1000, sling: 50 };

function createState() {
  return {
    ball: { x: START.x, y: START.y, vx: 0, vy: 0, r: BALL_R },
    ballsLeft: BALLS,
    score: 0,
    phase: "launch", // launch | play | over
    charging: false,
    charge: 0, // seconds, up to CHARGE_TIME
    targets: TARGETS.map(() => false), // true = knocked down
    cooldown: { bumpers: BUMPERS.map(() => 0), slings: SLINGS.map(() => 0) },
    flippers: FLIPPERS.map((f) => ({ angle: f.rest, omega: 0, up: false })),
    bonusFlash: 0,
    still: { x: START.x, y: START.y, time: 0, cradle: 0, nudged: false },
  };
}

const plungePower = (state) => Math.min(1, state.charge / CHARGE_TIME);
const flipperTip = (i, angle) => ({ x: FLIPPERS[i].x + FLIPPER_LEN * Math.cos(angle), y: FLIPPERS[i].y + FLIPPER_LEN * Math.sin(angle) });

function closestOnSegment(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const t = Math.min(1, Math.max(0, ((px - x1) * dx + (py - y1) * dy) / (dx * dx + dy * dy || 1)));
  return { x: x1 + t * dx, y: y1 + t * dy };
}

// Pushes the ball out of a circle of radius `radius` around (px, py). Returns the contact normal, or null without contact.
function separate(ball, px, py, radius) {
  const dx = ball.x - px;
  const dy = ball.y - py;
  const min = ball.r + radius;
  const d2 = dx * dx + dy * dy;
  if (d2 >= min * min) return null;
  const d = Math.sqrt(d2);
  const nx = d > 1e-6 ? dx / d : 0;
  const ny = d > 1e-6 ? dy / d : -1;
  ball.x = px + nx * min;
  ball.y = py + ny * min;
  return { nx, ny };
}

// Reflects the velocity relative to a surface moving with (sx, sy). Returns the impact speed (0 if already separating).
function bounce(ball, n, e, sx = 0, sy = 0) {
  const vn = (ball.vx - sx) * n.nx + (ball.vy - sy) * n.ny;
  if (vn >= 0) return 0;
  const k = (1 + (-vn < 60 ? 0 : e)) * vn; // slow contacts do not bounce, so the ball can rest and roll
  ball.vx -= k * n.nx;
  ball.vy -= k * n.ny;
  return -vn;
}

function hitSegment(ball, s, radius = 0) {
  const p = closestOnSegment(ball.x, ball.y, s.x1, s.y1, s.x2, s.y2);
  const n = separate(ball, p.x, p.y, radius);
  return n && { ...n, impact: bounce(ball, n, s.e) };
}

// Sets the speed along the contact normal to `out` (bumpers and slingshots add energy).
function kick(ball, n, out) {
  const vn = ball.vx * n.nx + ball.vy * n.ny;
  ball.vx += (out - vn) * n.nx;
  ball.vy += (out - vn) * n.ny;
}

function clampSpeed(ball, max) {
  const v = Math.hypot(ball.vx, ball.vy);
  if (v > max) {
    ball.vx *= max / v;
    ball.vy *= max / v;
  }
}

function moveFlipper(flipper, i, up, h) {
  const f = FLIPPERS[i];
  const goal = up ? f.active : f.rest;
  const max = FLIPPER_SPEED * h;
  const delta = Math.min(max, Math.max(-max, goal - flipper.angle));
  flipper.angle += delta;
  flipper.omega = delta / h;
  flipper.up = up;
}

function hitFlipper(ball, flipper, i) {
  const f = FLIPPERS[i];
  const tip = flipperTip(i, flipper.angle);
  const p = closestOnSegment(ball.x, ball.y, f.x, f.y, tip.x, tip.y);
  const n = separate(ball, p.x, p.y, FLIPPER_R);
  if (!n) return;
  // Surface velocity of the contact point: omega x r.
  const sx = -flipper.omega * (p.y - f.y);
  const sy = flipper.omega * (p.x - f.x);
  if (bounce(ball, n, flipper.omega ? 0.15 : 0.3, sx, sy) && flipper.omega) clampSpeed(ball, FLIPPER_MAX_KICK);
}

function collide(state) {
  const { ball, cooldown } = state;
  for (const w of WALLS) hitSegment(ball, w);
  SLINGS.forEach((s, i) => {
    const hit = hitSegment(ball, s, SLING_R);
    if (hit && hit.impact > 80 && cooldown.slings[i] <= 0) {
      kick(ball, hit, 320);
      state.score += SCORE.sling;
      cooldown.slings[i] = 0.2;
    }
  });
  BUMPERS.forEach((b, i) => {
    const n = separate(ball, b.x, b.y, b.r);
    if (!n) return;
    const impact = bounce(ball, n, 0.9);
    kick(ball, n, Math.min(900, Math.max(320, impact * 0.9)));
    if (cooldown.bumpers[i] <= 0) {
      state.score += SCORE.bumper;
      cooldown.bumpers[i] = 0.3;
    }
  });
  TARGETS.forEach((t, i) => {
    if (state.targets[i]) return; // knocked down: the ball rolls over it
    const n = separate(ball, t.x, t.y, t.r);
    if (!n) return;
    bounce(ball, n, 0.6);
    state.targets[i] = true;
    state.score += SCORE.target;
    if (state.targets.every(Boolean)) {
      state.score += SCORE.bonus;
      state.targets.fill(false);
      state.bonusFlash = 1.5;
    }
  });
  state.flippers.forEach((f, i) => hitFlipper(ball, f, i));
}

function resetBall(state) {
  Object.assign(state.ball, START, { vx: 0, vy: 0 });
  state.phase = "launch";
  state.charging = false;
  state.charge = 0;
}

function drain(state) {
  state.ballsLeft -= 1;
  if (state.ballsLeft > 0) resetBall(state);
  else state.phase = "over";
}

// A ball held on a raised flipper is the player's choice (a "cradle"), not a stuck ball.
function cradled(state) {
  return state.flippers.some((f, i) => {
    if (!f.up) return false;
    const tip = flipperTip(i, f.angle);
    const p = closestOnSegment(state.ball.x, state.ball.y, FLIPPERS[i].x, FLIPPERS[i].y, tip.x, tip.y);
    return Math.hypot(state.ball.x - p.x, state.ball.y - p.y) < BALL_R + FLIPPER_R + 3;
  });
}

// Safety net against soft locks: nudge a ball that does not move for 1 s, take it back to the plunger after 3 s.
function unstick(state, dt) {
  const { ball, still } = state;
  if (Math.hypot(ball.x - still.x, ball.y - still.y) > 6) {
    Object.assign(still, { x: ball.x, y: ball.y, time: 0, cradle: 0, nudged: false });
    return;
  }
  if (cradled(state)) {
    still.time = 0;
    still.cradle += dt;
    if (still.cradle >= 8) resetBall(state);
    return;
  }
  still.time += dt;
  if (still.time >= 3) resetBall(state);
  else if (still.time >= 1 && !still.nudged) {
    still.nudged = true;
    ball.vx = ball.x < CENTER_X ? 180 : -180;
    ball.vy = -250;
  }
}

// Advances the game by one tick (DT). input: { left, right, plunge } = keys held down.
function tick(state, input = {}) {
  const h = DT / SUBSTEPS;
  const { ball, cooldown } = state;
  if (state.phase === "over") return state;
  cooldown.bumpers = cooldown.bumpers.map((t) => Math.max(0, t - DT));
  cooldown.slings = cooldown.slings.map((t) => Math.max(0, t - DT));
  state.bonusFlash = Math.max(0, state.bonusFlash - DT);

  if (state.phase === "launch") {
    state.flippers.forEach((f, i) => moveFlipper(f, i, Boolean(i ? input.right : input.left), DT));
    if (input.plunge) {
      state.charging = true;
      state.charge = Math.min(CHARGE_TIME, state.charge + DT);
    } else if (state.charging) {
      ball.vy = -(PLUNGE_MIN + PLUNGE_EXTRA * plungePower(state));
      state.phase = "play";
      state.charging = false;
      state.charge = 0;
      Object.assign(state.still, { x: ball.x, y: ball.y, time: 0, cradle: 0, nudged: false });
    }
    return state;
  }

  for (let s = 0; s < SUBSTEPS; s++) {
    state.flippers.forEach((f, i) => moveFlipper(f, i, Boolean(i ? input.right : input.left), h));
    ball.vy += GRAVITY * h;
    clampSpeed(ball, MAX_SPEED);
    ball.x += ball.vx * h;
    ball.y += ball.vy * h;
    collide(state);
    clampSpeed(ball, MAX_SPEED);
    if (ball.y > DRAIN_Y) {
      drain(state);
      return state;
    }
  }
  if (ball.x > LANE_X && ball.y > 150 && ball.vy >= 0) resetBall(state); // rolled back into the launch lane
  else unstick(state, DT);
  return state;
}

if (typeof module !== "undefined") {
  module.exports = {
    W, H, GRAVITY, MAX_SPEED, BALL_R, DRAIN_Y, DT, BALLS, LANE_X, START, CHARGE_TIME, SCORE,
    WALLS, SLINGS, BUMPERS, TARGETS, FLIPPERS, FLIPPER_LEN, FLIPPER_R,
    createState, tick, plungePower, flipperTip,
  };
}

// --- Browser: input, rendering, loop ------------------------------------

if (typeof document !== "undefined") {
  // --- Theme: follow the kit portal (data-theme on the page), else the saved kit choice, else the system ---
  const PAL = {};
  const root = document.documentElement;
  const systemDark = window.matchMedia ? matchMedia("(prefers-color-scheme: dark)") : null;

  function readPalette() {
    const cs = getComputedStyle(root);
    for (const k of ["board", "line", "text", "muted", "accent", "overlay", "wall", "ball", "flipper", "bumper", "target", "sling"]) PAL[k] = cs.getPropertyValue(`--${k}`).trim();
  }

  let lastAuto = root.hasAttribute("data-theme-auto") ? root.getAttribute("data-theme") : null; // set by the page's head script
  function autoTheme() {
    const now = root.getAttribute("data-theme");
    if (now && now !== lastAuto) return; // the portal's choice wins
    let saved = null;
    try { saved = localStorage.getItem("kit-theme"); } catch (e) { /* storage blocked */ }
    lastAuto = saved || (systemDark && systemDark.matches ? "dark" : "light");
    root.setAttribute("data-theme", lastAuto);
  }

  autoTheme();
  readPalette();
  if (systemDark && systemDark.addEventListener) systemDark.addEventListener("change", () => { autoTheme(); readPalette(); });
  if (typeof MutationObserver !== "undefined") new MutationObserver(readPalette).observe(root, { attributes: true, attributeFilter: ["data-theme"] });

  // --- Telemetry: opt-in through the game library (it sets kit-games:consent and uploads the queue); without it nothing is stored ---
  function track(event, props) {
    try {
      if (localStorage.getItem("kit-games:consent") !== "granted") return;
      const queue = JSON.parse(localStorage.getItem("kit-games:events") || "[]");
      queue.push({ event, properties: { game: GAME_ID, ...props }, timestamp: new Date().toISOString() });
      localStorage.setItem("kit-games:events", JSON.stringify(queue.slice(-500)));
    } catch (e) { /* storage blocked */ }
  }

  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");
  const scoreEl = document.getElementById("score");
  const bestEl = document.getElementById("best");
  const ballsEl = document.getElementById("balls");
  const bestKey = `${GAME_ID}:best`;

  let best = 0;
  try { best = Number(localStorage.getItem(bestKey) || 0); } catch (e) { /* storage blocked */ }
  bestEl.textContent = best;
  let state = createState();
  let paused = false;
  const held = { left: false, right: false, plunge: false };
  const sources = { left: new Set(), right: new Set(), plunge: new Set() }; // keys and pointers holding a control

  // One game_start / game_end per round; the outcome is read from the state when the round is left.
  let round = null;
  function startRound() {
    round = { active: 0 };
    track("game_start", {});
  }
  function endRound() {
    if (!round) return;
    const r = round;
    round = null;
    track("game_end", { outcome: state.phase === "over" ? "over" : "abandoned", score: state.score, active_s: Math.round(r.active * 10) / 10 });
  }
  startRound();

  function press(control, id) {
    sources[control].add(id);
    held[control] = true;
  }
  function release(control, id) {
    sources[control].delete(id);
    held[control] = sources[control].size > 0;
  }
  function releaseAll() {
    for (const k of Object.keys(sources)) sources[k].clear();
    held.left = held.right = held.plunge = false;
  }

  function saveBest() {
    if (state.score <= best) return;
    best = state.score;
    bestEl.textContent = best;
    try { localStorage.setItem(bestKey, best); } catch (e) { /* storage blocked */ }
  }

  // A charged plunger must not fire just because the game paused and the key was let go.
  function setPaused(value) {
    if (state.phase === "over") return;
    paused = value;
    releaseAll();
    state.charging = false;
    state.charge = 0;
  }

  function restart() {
    saveBest();
    endRound();
    state = createState();
    paused = false;
    releaseAll();
    startRound();
  }

  function line(s, color, width) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(s.x1, s.y1);
    ctx.lineTo(s.x2, s.y2);
    ctx.stroke();
  }

  function disc(x, y, r, color, hollow) {
    ctx.beginPath();
    ctx.arc(x, y, hollow ? r - 1 : r, 0, Math.PI * 2);
    if (hollow) {
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.stroke();
    } else {
      ctx.fillStyle = color;
      ctx.fill();
    }
  }

  function overlay(title, hint) {
    ctx.fillStyle = PAL.overlay;
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = PAL.text;
    ctx.textAlign = "center";
    ctx.font = "30px Georgia, serif";
    ctx.fillText(title, W / 2, H / 2 - 8);
    ctx.font = "16px Georgia, serif";
    ctx.fillText(hint, W / 2, H / 2 + 24);
  }

  function draw() {
    ctx.clearRect(0, 0, W, H);
    ctx.lineCap = "round";
    for (const w of WALLS) line(w, PAL.wall, 3);
    SLINGS.forEach((s, i) => line(s, PAL.sling, state.cooldown.slings[i] > 0 ? 12 : SLING_R * 2));
    BUMPERS.forEach((b, i) => {
      const hit = state.cooldown.bumpers[i] > 0.15;
      disc(b.x, b.y, b.r, PAL.bumper);
      disc(b.x, b.y, b.r - 8, hit ? PAL.ball : PAL.board);
      if (hit) disc(b.x, b.y, b.r + 6, PAL.bumper, true);
    });
    TARGETS.forEach((t, i) => disc(t.x, t.y, t.r, PAL.target, state.targets[i]));
    state.flippers.forEach((f, i) => {
      const tip = flipperTip(i, f.angle);
      line({ x1: FLIPPERS[i].x, y1: FLIPPERS[i].y, x2: tip.x, y2: tip.y }, PAL.flipper, FLIPPER_R * 2);
    });
    if (state.phase !== "over") disc(state.ball.x, state.ball.y, BALL_R, PAL.ball);
    if (state.phase === "launch") { // plunger power bar, left of the lane
      ctx.strokeStyle = PAL.muted;
      ctx.lineWidth = 1;
      ctx.strokeRect(308.5, 420.5, 8, 100);
      ctx.fillStyle = PAL.accent;
      const h = 100 * plungePower(state);
      ctx.fillRect(309, 520 - h, 7, h);
    }
    if (state.bonusFlash > 0) {
      ctx.fillStyle = PAL.accent;
      ctx.textAlign = "center";
      ctx.font = "22px Georgia, serif";
      ctx.fillText(`Target bonus +${SCORE.bonus}`, CENTER_X, 300);
    }
    scoreEl.textContent = state.score;
    ballsEl.textContent = state.ballsLeft;
    if (state.phase === "over") overlay("Game over", `${state.score} points · R or tap`);
    else if (paused) overlay("Paused", "P or tap to continue");
  }

  // --- How to play: shown on the first visit, then from the button or with "?" ---
  const helpKey = `${GAME_ID}:help`;
  const helpEl = (id) => document.getElementById(id);
  const demo = (html) => `<p class="demo">${html}</p>`;
  const dot = (cls, ch = "&#9679;") => `<span class="${cls}">${ch}</span>`;
  const HELP = [
    {
      title: "Keep the ball in play",
      html: `<p>You have <b>3 balls</b>. A ball is lost when it falls between the two <b>flippers</b>. Hit it back up as long as you can.</p>
        ${demo(`${dot("flip", "&#9698;")} ${dot("ball")} ${dot("flip", "&#9699;")}`)}
        <p>Hold the plunger to charge it, let go to launch.</p>`,
    },
    {
      title: "Score points",
      html: `<p>${dot("bumper")} Bumper: <b>100</b><br>${dot("target")} Target: <b>250</b><br>${dot("sling", "&#9585;")} Slingshot: <b>50</b></p>
        <p>Knock down <b>all six targets</b> for a bonus of <b>1000</b>. Then they stand up again.</p>
        <p>Your best score is saved in this browser.</p>`,
    },
    {
      title: "Controls",
      html: `<p><b>Keyboard:</b> <kbd>A</kbd> or <kbd>&larr;</kbd> left flipper, <kbd>L</kbd> or <kbd>&rarr;</kbd> right flipper, <kbd>Space</kbd> plunger, <kbd>P</kbd> pause, <kbd>R</kbd> restart, <kbd>?</kbd> this guide.</p>
        <p><b>Touch:</b> hold the left or right half of the table for the flippers and use the Plunge button.</p>
        <p>The game pauses when you leave the page.</p>`,
    },
  ];
  let helpOpen = false;
  let helpIndex = 0;
  let pausedByHelp = false;

  function helpPage(i) {
    helpIndex = Math.min(HELP.length - 1, Math.max(0, i));
    const page = HELP[helpIndex];
    helpEl("help-title").textContent = page.title;
    helpEl("help-body").innerHTML = page.html;
    helpEl("help-dots").innerHTML = HELP.map((_, k) => (k === helpIndex ? "<b>&#9679;</b>" : "&#9675;")).join("");
    helpEl("help-back").disabled = helpIndex === 0;
    helpEl("help-next").textContent = helpIndex === HELP.length - 1 ? "Let's play" : "Next";
  }

  function showHelp() {
    if (helpOpen) return;
    helpOpen = true;
    pausedByHelp = !paused; // the game waits behind the guide
    setPaused(true);
    helpPage(0);
    helpEl("help").hidden = false;
    helpEl("help-next").focus();
  }

  function helpNext() {
    if (helpIndex >= HELP.length - 1) closeHelp();
    else helpPage(helpIndex + 1);
  }

  function closeHelp() {
    helpOpen = false;
    helpEl("help").hidden = true;
    if (pausedByHelp) paused = false;
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); // Space is the plunger again
    try { localStorage.setItem(helpKey, "1"); } catch (e) { /* storage blocked */ }
  }

  // Returns true when the key was used by the guide.
  function helpHandleKey(e, key) {
    if (key === "?") { showHelp(); e.preventDefault(); return true; }
    if (!helpOpen) return false;
    const onButton = e.target && e.target.tagName === "BUTTON";
    if (key === "Escape") closeHelp();
    else if (onButton && (key === "Enter" || key === " ")) return true; // the button handles it
    else if (key === "ArrowRight" || key === "Enter" || key === " ") helpNext();
    else if (key === "ArrowLeft") helpPage(helpIndex - 1);
    else if (key === "Tab") return true; // move between the buttons
    e.preventDefault();
    return true;
  }

  helpEl("btn-help").addEventListener("click", showHelp);
  helpEl("help-back").addEventListener("click", () => helpPage(helpIndex - 1));
  helpEl("help-next").addEventListener("click", helpNext);
  helpEl("help-close").addEventListener("click", closeHelp);

  // --- Input ---
  const KEYS = { a: "left", ArrowLeft: "left", l: "right", ArrowRight: "right", " ": "plunge" };
  const keyName = (e) => (e.key.length === 1 ? e.key.toLowerCase() : e.key);

  document.addEventListener("keydown", (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const key = keyName(e);
    if (helpHandleKey(e, key)) return;
    if (key === " " && e.target && e.target.tagName === "BUTTON" && e.target.id !== "btn-plunge") return; // the focused button handles Space
    if (key === "r") restart();
    else if (key === "p") setPaused(!paused);
    else if (KEYS[key]) { if (!paused && !e.repeat) press(KEYS[key], key); }
    else return;
    e.preventDefault();
  });
  document.addEventListener("keyup", (e) => {
    const key = keyName(e);
    if (KEYS[key]) release(KEYS[key], key);
  });
  window.addEventListener("blur", releaseAll);

  // Touch / mouse: each half of the table holds one flipper (several fingers at once), a tap continues or restarts.
  canvas.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    if (state.phase === "over") { restart(); return; }
    if (paused) { setPaused(false); return; }
    const box = canvas.getBoundingClientRect();
    press(e.clientX - box.left < box.width / 2 ? "left" : "right", e.pointerId);
  });
  const plungeButton = document.getElementById("btn-plunge");
  plungeButton.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    if (!paused) press("plunge", e.pointerId);
  });
  // Keyboard use of the button (focus + Space/Enter) holds the plunger like the space bar.
  plungeButton.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.repeat && !paused) press("plunge", "button"); });
  plungeButton.addEventListener("keyup", (e) => { if (e.key === "Enter") release("plunge", "button"); });
  plungeButton.addEventListener("contextmenu", (e) => e.preventDefault());
  canvas.addEventListener("contextmenu", (e) => e.preventDefault());
  for (const type of ["pointerup", "pointercancel"]) {
    window.addEventListener(type, (e) => { for (const k of Object.keys(sources)) release(k, e.pointerId); });
  }
  document.getElementById("btn-pause").addEventListener("click", () => setPaused(!paused));
  document.getElementById("btn-restart").addEventListener("click", restart);
  window.addEventListener("pagehide", endRound);
  window.addEventListener("pageshow", (e) => { if (e.persisted && !round && state.phase !== "over") startRound(); });
  document.addEventListener("visibilitychange", () => { if (document.hidden) setPaused(true); });

  // --- Loop: fixed timestep with an accumulator ---
  let last = performance.now();
  let acc = 0;
  function frame(now) {
    const elapsed = Math.min(0.1, Math.max(0, (now - last) / 1000)); // a stalled tab does not fast-forward
    last = now;
    if (!paused && state.phase !== "over") {
      if (round) round.active += elapsed;
      acc += elapsed;
      while (acc >= DT && state.phase !== "over") {
        tick(state, held);
        acc -= DT;
      }
      if (state.phase === "over") endRound();
    } else {
      acc = 0;
    }
    saveBest();
    draw();
    requestAnimationFrame(frame);
  }
  try { if (localStorage.getItem(helpKey) !== "1") showHelp(); } catch (e) { showHelp(); } // first visit
  requestAnimationFrame(frame);
}
