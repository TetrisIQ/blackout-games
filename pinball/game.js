// Pinball: one table on two levels, three flippers, three balls.
const GAME_ID = "pinball";

// --- Logic (no DOM; testable with node) ---------------------------------
// Coordinates are canvas pixels (y points down), speeds px/s, angles radians from +x, clockwise on screen.

const W = 360;
const H = 640;
const GRAVITY = 900;
const MAX_SPEED = 1500;
const BALL_R = 10;
const DRAIN_Y = 628;
const DECK_EXIT_Y = 208; // a ball on the upper deck that falls below this takes the return rail
const DT = 1 / 120; // one tick
const SUBSTEPS = 4;
const BALLS = 3;
const CENTER_X = 166; // middle of the playfield (left wall to launch lane)
const LANE_X = 322; // inner wall of the launch lane
const START = { x: 336, y: 615 }; // ball resting on the lane floor
const CHARGE_TIME = 1.2;
const PLUNGE_MIN = 1150;
const PLUNGE_EXTRA = 300;

// The table has two levels: z = 0 is the playfield, z = 1 the raised deck at the upper left.
const deg = (a) => (a * Math.PI) / 180;
const seg = (x1, y1, x2, y2, e = 0.45, z = 0) => ({ x1, y1, x2, y2, e, z });
const deck = (x1, y1, x2, y2) => seg(x1, y1, x2, y2, 0.45, 1);

const WALLS = [
  seg(10, 10, 290, 10), // top
  seg(10, 10, 10, 480), // left
  seg(350, 70, 350, 625), // right
  seg(10, 372, 28, 396), // bump that steers balls running down the wall away from the out lane
  seg(34, 416, 34, 480), // left out lane: its divider
  seg(34, 480, 77, 523), // left funnel, ends flush on the flipper
  seg(LANE_X, 372, 304, 396), // and the same bump on the right
  seg(298, 416, 298, 480), // right out lane: its divider
  seg(298, 480, 255, 523), // right funnel
  seg(LANE_X, 130, LANE_X, 625), // launch lane, inner wall
  seg(LANE_X, 625, 350, 625), // launch lane, floor
  seg(290, 10, 350, 70, 0.8), // deflector: turns a plunged ball into the playfield
  deck(16, 24, 148, 24),
  deck(148, 24, 164, 40),
  deck(16, 24, 16, 160),
  deck(16, 160, 30, 172),
  deck(164, 40, 164, 140),
  deck(164, 140, 110, 194),
  deck(110, 194, 110, 224), // side of the exit chute
];
const SLINGS = [seg(64, 416, 96, 470), seg(268, 416, 236, 470)];
const SLING_R = 4;
const BUMPERS = [
  { x: 206, y: 128, r: 19, z: 0 }, { x: 276, y: 136, r: 19, z: 0 }, { x: 240, y: 190, r: 19, z: 0 }, { x: 160, y: 318, r: 21, z: 0 },
  { x: 60, y: 92, r: 13, z: 1 }, { x: 118, y: 108, r: 13, z: 1 },
];
const TARGETS = [254, 290, 326].map((y) => ({ x: 58, y, r: 9 })).concat([254, 290, 326].map((y) => ({ x: 296, y, r: 9 })));
const ROLLOVERS = [48, 90, 132].map((x) => ({ x, y: 48, r: 11, z: 1 })); // lanes on the deck: light all three
const PADS = [ // accelerators: shoot the ball in their direction
  { x: 104, y: 394, r: 15, dx: 0.34, dy: -0.94 },
  { x: 232, y: 394, r: 15, dx: -0.34, dy: -0.94 },
];
const PAD_SPEED = 800;
const HOLE = { x: 160, y: 242, r: 15 }; // black hole: holds the ball, then throws it out
const HOLE_TIME = 0.9;
const SPINNER = { x: 206, y: 50, half: 30 }; // gate across the top lane
const RAMP = { x: 252, y: 362, r: 20, min: 250 }; // ramp mouth: needs this much upward speed
const PATHS = {
  ramp: { // playfield -> deck
    points: [[252, 362], [262, 290], [268, 200], [256, 108], [222, 68], [184, 60], [144, 72]],
    z: 1, vx: -200, vy: 40,
  },
  back: { // deck -> left inlane
    points: [[92, 214], [58, 224], [28, 260], [20, 330], [48, 400], [50, 450]],
    z: 0, vx: 0, vy: 120,
  },
};

// Round off the corners of the ramp and rail (Chaikin), keeping both ends.
for (const path of Object.values(PATHS)) {
  for (let pass = 0; pass < 3; pass++) {
    const p = path.points;
    const out = [p[0]];
    for (let i = 1; i < p.length; i++) {
      const mix = (t) => [p[i - 1][0] + (p[i][0] - p[i - 1][0]) * t, p[i - 1][1] + (p[i][1] - p[i - 1][1]) * t];
      out.push(mix(0.25), mix(0.75));
    }
    out.push(p[p.length - 1]);
    path.points = out;
  }
}

// Under the upper level sits a hidden bumper: a ball shot in from below vanishes and comes back somewhere else.
const CAVE = [[0, 0], [168, 0], [168, 135], [125, 175], [0, 165]]; // footprint the deck covers
const CAVE_TIME = [0.25, 2.2]; // seconds, random in this range
const CAVE_EXITS = [ // where it comes out again, and the range of directions (degrees, clockwise from right)
  { x: 188, y: 88, from: -10, to: 45 },
  { x: 132, y: 212, from: 35, to: 100 },
  { x: 40, y: 232, from: 45, to: 80 },
];
const CAVE_SPEED = [380, 650];

const FLIPPER_SPEED = 15.5; // rad/s
const FLIPPER_MAX_KICK = 1250; // px/s: fastest ball a swinging flipper produces
const FLIPPERS = [
  { x: 77, y: 530, len: 88, r: 7, rest: deg(45), active: deg(-38), side: "left", z: 0 },
  { x: 255, y: 530, len: 88, r: 7, rest: deg(135), active: deg(218), side: "right", z: 0 },
  { x: 30, y: 172, len: 52, r: 5, rest: deg(30), active: deg(-30), side: "left", z: 1 },
];

const SCORE = { bumper: 100, target: 250, bonus: 1000, sling: 50, pad: 200, hole: 750, spin: 25, rollover: 150, lanes: 1000, ramp: 500, jackpot: 5000, cave: 300 };
const JACKPOT_EVERY = 3; // every third ramp
const MAX_MULTIPLIER = 5;

const cooldowns = () => ({
  bumpers: BUMPERS.map(() => 0), slings: SLINGS.map(() => 0), pads: PADS.map(() => 0),
  rollovers: ROLLOVERS.map(() => 0), hole: 0, spinner: 0, ramp: 0, cave: 0,
});

function createState(random = Math.random) {
  return {
    random,
    under: false, // the ball is below the upper level
    hidden: 0, // seconds the hidden bumper still keeps the ball
    ball: { x: START.x, y: START.y, vx: 0, vy: 0, r: BALL_R, z: 0 },
    ballsLeft: BALLS,
    score: 0,
    multiplier: 1,
    ramps: 0, // ramp shots with this ball
    phase: "launch", // launch | play | over
    charging: false,
    charge: 0, // seconds, up to CHARGE_TIME
    targets: TARGETS.map(() => false), // true = knocked down
    lanes: ROLLOVERS.map(() => false), // true = lit
    path: null, // { name, d, speed } while the ball runs on a ramp or rail
    held: 0, // seconds the black hole still holds the ball
    throws: 0,
    spins: 0, // half turns the spinner still has to make
    spinTimer: 0,
    cooldown: cooldowns(),
    flippers: FLIPPERS.map((f) => ({ angle: f.rest, omega: 0, up: false })),
    events: [], // names of what just happened, for the sound; the browser empties it
    message: "",
    flash: 0, // seconds the message is shown
    still: { x: START.x, y: START.y, time: 0, cradle: 0, nudged: false },
  };
}

const plungePower = (state) => Math.min(1, state.charge / CHARGE_TIME);
const flipperTip = (i, angle) => ({ x: FLIPPERS[i].x + FLIPPERS[i].len * Math.cos(angle), y: FLIPPERS[i].y + FLIPPERS[i].len * Math.sin(angle) });
function emit(state, name) {
  if (state.events.length < 20) state.events.push(name);
}
const add = (state, points) => { state.score += points * state.multiplier; };
function announce(state, message) {
  state.message = message;
  state.flash = 1.5;
}

function inPolygon(x, y, points) {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [xi, yi] = points[i];
    const [xj, yj] = points[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

const between = (random, [from, to]) => from + random() * (to - from);

function throwFromCave(state) {
  const exit = CAVE_EXITS[Math.floor(state.random() * CAVE_EXITS.length)];
  const angle = deg(between(state.random, [exit.from, exit.to]));
  const speed = between(state.random, CAVE_SPEED);
  Object.assign(state.ball, { x: exit.x, y: exit.y, vx: speed * Math.cos(angle), vy: speed * Math.sin(angle) });
  state.under = false;
  state.cooldown.cave = 1.5;
  emit(state, "eject");
  resetStill(state);
}

function pathPoint(name, d) {
  const p = PATHS[name].points;
  for (let i = 1; i < p.length; i++) {
    const len = Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]);
    if (d <= len) {
      const t = d / len;
      return { x: p[i - 1][0] + (p[i][0] - p[i - 1][0]) * t, y: p[i - 1][1] + (p[i][1] - p[i - 1][1]) * t };
    }
    d -= len;
  }
  return null; // past the end
}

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

function moveFlippers(state, input, h) {
  state.flippers.forEach((flipper, i) => {
    const f = FLIPPERS[i];
    const up = Boolean(input[f.side]);
    const goal = up ? f.active : f.rest;
    const max = FLIPPER_SPEED * h;
    const delta = Math.min(max, Math.max(-max, goal - flipper.angle));
    flipper.angle += delta;
    flipper.omega = delta / h;
    if (up && !flipper.up && !f.z) emit(state, "flipper");
    flipper.up = up;
  });
}

function hitFlipper(ball, flipper, i) {
  const f = FLIPPERS[i];
  const tip = flipperTip(i, flipper.angle);
  const p = closestOnSegment(ball.x, ball.y, f.x, f.y, tip.x, tip.y);
  const n = separate(ball, p.x, p.y, f.r);
  if (!n) return;
  // Surface velocity of the contact point: omega x r.
  const sx = -flipper.omega * (p.y - f.y);
  const sy = flipper.omega * (p.x - f.x);
  if (bounce(ball, n, flipper.omega ? 0.15 : 0.3, sx, sy) && flipper.omega) clampSpeed(ball, FLIPPER_MAX_KICK);
}

const near = (ball, o) => Math.hypot(ball.x - o.x, ball.y - o.y) < o.r;

function collide(state) {
  const { ball, cooldown } = state;
  for (const w of WALLS) {
    if (w.z !== ball.z) continue;
    const hit = hitSegment(ball, w);
    if (hit && hit.impact > 220) emit(state, "wall");
  }
  BUMPERS.forEach((b, i) => {
    if (b.z !== ball.z) return;
    const n = separate(ball, b.x, b.y, b.r);
    if (!n) return;
    const impact = bounce(ball, n, 0.9);
    kick(ball, n, Math.min(900, Math.max(b.z ? 220 : 320, impact * 0.9)));
    if (Math.abs(n.nx) < 0.1) ball.vx += n.nx < 0 ? -40 : 40; // never bounce straight up and down forever
    if (cooldown.bumpers[i] <= 0) {
      add(state, SCORE.bumper);
      emit(state, "bumper");
      cooldown.bumpers[i] = 0.3;
    }
  });
  state.flippers.forEach((f, i) => { if (FLIPPERS[i].z === ball.z) hitFlipper(ball, f, i); });
  if (ball.z === 1) return;
  SLINGS.forEach((s, i) => {
    const hit = hitSegment(ball, s, SLING_R);
    if (hit && hit.ny < 0 && hit.impact > 80 && cooldown.slings[i] <= 0) { // only the face toward the playfield kicks
      kick(ball, hit, 320);
      add(state, SCORE.sling);
      emit(state, "sling");
      cooldown.slings[i] = 0.2;
    }
  });
  TARGETS.forEach((t, i) => {
    if (state.targets[i]) return; // knocked down: the ball rolls over it
    const n = separate(ball, t.x, t.y, t.r);
    if (!n) return;
    bounce(ball, n, 0.6);
    state.targets[i] = true;
    add(state, SCORE.target);
    emit(state, "target");
    if (state.targets.every(Boolean)) {
      add(state, SCORE.bonus);
      emit(state, "bonus");
      state.targets.fill(false);
      announce(state, "TARGET BONUS!");
    }
  });
}

// Things the ball rolls over or into: they do not bounce it.
function sensors(state) {
  const { ball, cooldown } = state;
  if (ball.z === 1) {
    ROLLOVERS.forEach((r, i) => {
      if (cooldown.rollovers[i] > 0 || !near(ball, r)) return;
      cooldown.rollovers[i] = 0.5;
      state.lanes[i] = true;
      add(state, SCORE.rollover);
      emit(state, "rollover");
      if (!state.lanes.every(Boolean)) return;
      state.lanes.fill(false);
      add(state, SCORE.lanes);
      emit(state, "bonus");
      state.multiplier = Math.min(MAX_MULTIPLIER, state.multiplier + 1);
      announce(state, `MULTIPLIER x${state.multiplier}`);
    });
    return;
  }
  // Only a ball entering from below is caught; one that drops in from the top lane just rolls through, unseen.
  const under = inPolygon(ball.x, ball.y, CAVE);
  const entering = under && !state.under;
  state.under = under;
  if (entering && ball.vy < -60 && cooldown.cave <= 0) {
    ball.vx = 0;
    ball.vy = 0;
    state.hidden = between(state.random, CAVE_TIME);
    add(state, SCORE.cave);
    emit(state, "cave");
    announce(state, "SECRET BUMPER");
    return;
  }
  PADS.forEach((p, i) => {
    if (cooldown.pads[i] > 0 || !near(ball, p)) return;
    cooldown.pads[i] = 3; // long, so a ball can never bounce on a pad forever
    ball.vx = p.dx * PAD_SPEED;
    ball.vy = p.dy * PAD_SPEED;
    add(state, SCORE.pad);
    emit(state, "pad");
  });
  if (cooldown.spinner <= 0 && Math.abs(ball.x - SPINNER.x) < 8 && Math.abs(ball.y - SPINNER.y) < SPINNER.half) {
    cooldown.spinner = 0.4;
    state.spins = Math.min(12, Math.floor(Math.hypot(ball.vx, ball.vy) / 60));
  }
  if (cooldown.ramp <= 0 && ball.vy < -RAMP.min && near(ball, RAMP)) {
    cooldown.ramp = 1;
    state.path = { name: "ramp", d: 0, speed: Math.min(900, Math.max(550, -ball.vy)) };
    state.ramps += 1;
    emit(state, state.ramps % JACKPOT_EVERY ? "ramp" : "jackpot");
    if (state.ramps % JACKPOT_EVERY === 0) {
      add(state, SCORE.jackpot);
      announce(state, "JACKPOT!");
    } else {
      add(state, SCORE.ramp);
      announce(state, `RAMP ${state.ramps % JACKPOT_EVERY} / ${JACKPOT_EVERY}`);
    }
  }
  if (cooldown.hole <= 0 && near(ball, HOLE)) {
    Object.assign(ball, { x: HOLE.x, y: HOLE.y, vx: 0, vy: 0 });
    state.held = HOLE_TIME;
    add(state, SCORE.hole);
    emit(state, "hole");
    announce(state, "BLACK HOLE");
  }
}

function resetStill(state) {
  Object.assign(state.still, { x: state.ball.x, y: state.ball.y, time: 0, cradle: 0, nudged: false });
}

function resetBall(state) {
  Object.assign(state.ball, START, { vx: 0, vy: 0, z: 0 });
  state.phase = "launch";
  state.charging = false;
  state.charge = 0;
  state.path = null;
  state.held = 0;
  state.hidden = 0;
  state.under = false;
}

const OUT_LANES = [22, 310]; // x of the two lanes at the sides that lead straight out
function drain(state) {
  if (state.ball.x < 34 || state.ball.x > 298) announce(state, "OUT LANE");
  state.ballsLeft -= 1;
  emit(state, state.ballsLeft > 0 ? "drain" : "over");
  state.multiplier = 1;
  state.ramps = 0;
  state.lanes.fill(false);
  if (state.ballsLeft > 0) resetBall(state);
  else state.phase = "over";
}

// A ball held on a raised flipper is the player's choice (a "cradle"), not a stuck ball.
function cradled(state) {
  return state.flippers.some((f, i) => {
    const flipper = FLIPPERS[i];
    if (!f.up || flipper.z !== state.ball.z) return false;
    const tip = flipperTip(i, f.angle);
    const p = closestOnSegment(state.ball.x, state.ball.y, flipper.x, flipper.y, tip.x, tip.y);
    return Math.hypot(state.ball.x - p.x, state.ball.y - p.y) < BALL_R + flipper.r + 3;
  });
}

// Safety net against soft locks: nudge a ball that does not move for 1 s, take it back to the plunger after 3 s.
function unstick(state, dt) {
  const { ball, still } = state;
  if (Math.hypot(ball.x - still.x, ball.y - still.y) > 6) {
    resetStill(state);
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
    ball.vx = ball.x < (ball.z ? 90 : CENTER_X) ? 180 : -180;
    ball.vy = -250;
  }
}

function timers(state) {
  const c = state.cooldown;
  for (const k of Object.keys(c)) c[k] = Array.isArray(c[k]) ? c[k].map((t) => Math.max(0, t - DT)) : Math.max(0, c[k] - DT);
  state.flash = Math.max(0, state.flash - DT);
  if (state.spins > 0) {
    state.spinTimer += DT;
    if (state.spinTimer >= 0.08) {
      state.spinTimer = 0;
      state.spins -= 1;
      add(state, SCORE.spin);
      emit(state, "spin");
    }
  }
}

// Ramp, rail and black hole move the ball themselves. Returns true while they do.
function guided(state, input) {
  const { ball } = state;
  if (!state.path && state.held <= 0 && state.hidden <= 0) return false;
  moveFlippers(state, input, DT);
  if (state.hidden > 0) {
    state.hidden -= DT;
    if (state.hidden <= 0) {
      state.hidden = 0;
      throwFromCave(state);
    }
    return true;
  }
  if (state.held > 0) {
    state.held -= DT;
    if (state.held <= 0) {
      state.held = 0;
      state.throws += 1;
      emit(state, "eject");
      ball.vx = state.throws % 2 ? 230 : -230;
      ball.vy = -520;
      state.cooldown.hole = 2.5;
      resetStill(state);
    }
    return true;
  }
  const path = state.path;
  path.speed = Math.max(280, path.speed - 350 * DT);
  path.d += path.speed * DT;
  const p = pathPoint(path.name, path.d);
  if (p) {
    Object.assign(ball, p);
    return true;
  }
  const { points, z, vx, vy } = PATHS[path.name];
  const [x, y] = points[points.length - 1];
  Object.assign(ball, { x, y, z, vx, vy });
  state.path = null;
  resetStill(state);
  return true;
}

// Advances the game by one tick (DT). input: { left, right, plunge } = keys held down.
function tick(state, input = {}) {
  const h = DT / SUBSTEPS;
  const { ball } = state;
  if (state.phase === "over") return state;
  timers(state);

  if (state.phase === "launch") {
    moveFlippers(state, input, DT);
    if (input.plunge) {
      state.charging = true;
      state.charge = Math.min(CHARGE_TIME, state.charge + DT);
    } else if (state.charging) {
      ball.vy = -(PLUNGE_MIN + PLUNGE_EXTRA * plungePower(state));
      state.phase = "play";
      emit(state, "plunge");
      state.charging = false;
      state.charge = 0;
      resetStill(state);
    }
    return state;
  }

  if (guided(state, input)) return state;

  for (let s = 0; s < SUBSTEPS; s++) {
    moveFlippers(state, input, h);
    ball.vy += GRAVITY * h;
    clampSpeed(ball, MAX_SPEED);
    ball.x += ball.vx * h;
    ball.y += ball.vy * h;
    collide(state);
    clampSpeed(ball, MAX_SPEED);
    sensors(state);
    if (state.path || state.held > 0 || state.hidden > 0) return state;
    if (ball.z === 1 && ball.y > DECK_EXIT_Y) {
      state.path = { name: "back", d: 0, speed: 320 };
      return state;
    }
    if (ball.y > DRAIN_Y) {
      drain(state);
      return state;
    }
  }
  if (ball.x > LANE_X && ball.y > 250 && ball.vy >= 0) resetBall(state); // rolled back into the launch lane
  else unstick(state, DT);
  return state;
}

if (typeof module !== "undefined") {
  module.exports = {
    W, H, GRAVITY, MAX_SPEED, BALL_R, DRAIN_Y, DECK_EXIT_Y, DT, BALLS, LANE_X, START, CHARGE_TIME, SCORE, JACKPOT_EVERY,
    WALLS, SLINGS, BUMPERS, TARGETS, ROLLOVERS, PADS, HOLE, SPINNER, RAMP, PATHS, FLIPPERS, CAVE, CAVE_TIME, CAVE_EXITS, OUT_LANES,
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
    for (const k of ["board", "text", "accent", "overlay", "rail-dark", "rail", "rail-light", "ball", "ball-dark", "flipper", "flipper-light", "bumper", "bumper-light", "target", "sling", "lamp", "deck", "deck-edge", "pad", "hole", "cab", "cab-light"]) PAL[k] = cs.getPropertyValue(`--t-${k}`).trim();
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
  const scale = Math.min(3, window.devicePixelRatio || 1); // sharp on dense screens

  // --- Camera: the logic is flat (x, y); the picture tilts that plane and gives everything a height h. ---
  const TILT = deg(40);
  const EYE = 900; // camera distance, also the focal length
  const COS = Math.cos(TILT);
  const SIN = Math.sin(TILT);
  const RIM = 30; // cabinet walls above the playfield
  const APRON = 62; // cabinet front below it
  const DECK_H = 40; // height of the upper level
  const raw = (x, y, h) => {
    const v = y - H / 2;
    const k = EYE / (EYE - v * SIN - h * COS);
    return { x: (x - W / 2) * k, y: (v * COS - h * SIN) * k, k };
  };
  const LEGS = 60; // screen length of the front legs
  const corners = [];
  for (const x of [-16, W + 16]) for (const y of [-16, H + 16]) for (const h of [-APRON, RIM + 14]) corners.push(raw(x, y, h));
  const minX = Math.min(...corners.map((p) => p.x)) - 6;
  const minY = Math.min(...corners.map((p) => p.y)) - 2;
  const VIEW_W = Math.ceil(Math.max(...corners.map((p) => p.x)) + 6 - minX);
  const VIEW_H = Math.ceil(Math.max(...corners.map((p) => p.y)) + LEGS + 20 - minY);
  const project = (x, y, h = 0) => {
    const p = raw(x, y, h);
    return { x: p.x - minX, y: p.y - minY, k: p.k };
  };
  canvas.width = Math.round(VIEW_W * scale);
  canvas.height = Math.round(VIEW_H * scale);
  canvas.style.aspectRatio = `${VIEW_W} / ${VIEW_H}`;
  const layer = () => {
    const c = document.createElement("canvas");
    c.width = canvas.width;
    c.height = canvas.height;
    return c;
  };
  let back = null; // cached: legs, back wall, printed playfield, side walls
  let front = null; // cached: side rails and cabinet front, above everything on the table
  const art = new Image(); // the printed playfield; until it has loaded the plain board colour shows
  art.onload = () => { back = null; };
  art.src = "assets/playfield.svg";
  const calm = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
  const trail = []; // last ball positions
  let popups = []; // floating "+100"
  let shownScore = 0;
  const scoreEl = document.getElementById("score");
  const bestEl = document.getElementById("best");
  const ballsEl = document.getElementById("balls");
  const multiEl = document.getElementById("multi");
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
    trail.length = 0;
    popups = [];
    shownScore = 0;
    releaseAll();
    startRound();
  }

  let pen = ctx; // the layer being painted

  function trace(points) {
    pen.beginPath();
    for (const [x, y, h] of points) {
      const p = project(x, y, h);
      pen.lineTo(p.x, p.y);
    }
  }

  function poly(points, fill, stroke, width = 1) {
    trace(points);
    pen.closePath();
    if (fill) {
      pen.fillStyle = fill;
      pen.fill();
    }
    if (stroke) {
      pen.strokeStyle = stroke;
      pen.lineWidth = width;
      pen.stroke();
    }
  }

  function line3(a, b, color, width) {
    trace([a, b]);
    pen.strokeStyle = color;
    pen.lineWidth = width * project(a[0], a[1], a[2]).k;
    pen.stroke();
  }

  // A flat circle on a plane at height h (an ellipse on screen).
  function disc(x, y, h, r, fill) {
    const p = project(x, y, h);
    pen.beginPath();
    pen.ellipse(p.x, p.y, r * p.k, r * p.k * COS, 0, 0, Math.PI * 2);
    pen.fillStyle = fill;
    pen.fill();
  }

  // A lit dome: highlight at the upper left.
  function dome(x, y, h, r, light, dark) {
    const p = project(x, y, h);
    const R = r * p.k;
    const g = pen.createRadialGradient(p.x - R * 0.35, p.y - R * 0.35, R * 0.1, p.x, p.y, R);
    g.addColorStop(0, light);
    g.addColorStop(1, dark);
    disc(x, y, h, r, g);
  }

  function sphere(p, r, light, dark) {
    const g = pen.createRadialGradient(p.x - r * 0.35, p.y - r * 0.4, r * 0.1, p.x, p.y, r);
    g.addColorStop(0, light);
    g.addColorStop(1, dark);
    pen.beginPath();
    pen.arc(p.x, p.y, r, 0, Math.PI * 2);
    pen.fillStyle = g;
    pen.fill();
  }

  // A standing cylinder from h0 to h1.
  function cylinder(x, y, h0, h1, r, side, shine) {
    const a = project(x, y, h0);
    const b = project(x, y, h1);
    const g = pen.createLinearGradient(a.x - r * a.k, 0, a.x + r * a.k, 0);
    g.addColorStop(0, side);
    g.addColorStop(0.35, shine);
    g.addColorStop(1, side);
    disc(x, y, h0, r, side);
    pen.beginPath();
    pen.moveTo(a.x - r * a.k, a.y);
    pen.lineTo(b.x - r * b.k, b.y);
    pen.lineTo(b.x + r * b.k, b.y);
    pen.lineTo(a.x + r * a.k, a.y);
    pen.closePath();
    pen.fillStyle = g;
    pen.fill();
  }

  function glow(color, blur) {
    pen.shadowColor = color;
    pen.shadowBlur = blur * scale;
  }

  // A wall standing on a level: face plus a chrome top edge.
  function wall(w, base, height) {
    poly([[w.x1, w.y1, base], [w.x2, w.y2, base], [w.x2, w.y2, base + height], [w.x1, w.y1, base + height]], PAL["rail-dark"]);
    poly([[w.x1, w.y1, base + height * 0.45], [w.x2, w.y2, base + height * 0.45], [w.x2, w.y2, base + height], [w.x1, w.y1, base + height]], PAL.rail);
    line3([w.x1, w.y1, base + height], [w.x2, w.y2, base + height], PAL["rail-light"], 2);
    for (const [x, y] of [[w.x1, w.y1], [w.x2, w.y2]]) {
      cylinder(x, y, base, base + height + 2, 3, PAL["rail-dark"], PAL["rail-light"]);
      dome(x, y, base + height + 2, 3, PAL["rail-light"], PAL.rail);
    }
  }

  // --- Cached layers ---
  function paintBack() {
    back = layer();
    pen = back.getContext("2d");
    pen.setTransform(scale, 0, 0, scale, 0, 0);
    pen.lineCap = "round";
    // soft shadow on the floor of the room and the four legs
    const feet = project(W / 2, H + 16, -APRON);
    pen.save();
    pen.translate(feet.x, feet.y + LEGS - 4);
    pen.scale(1, 0.055);
    const shade = pen.createRadialGradient(0, 0, 10, 0, 0, VIEW_W * 0.52);
    shade.addColorStop(0, PAL.overlay);
    shade.addColorStop(1, "transparent");
    pen.fillStyle = shade;
    pen.fillRect(-VIEW_W, -VIEW_W, VIEW_W * 2, VIEW_W * 2);
    pen.restore();
    const leg = (x, y, length, width) => {
      const p = project(x, y, -APRON + 6);
      const g = pen.createLinearGradient(p.x - width, 0, p.x + width, 0);
      g.addColorStop(0, PAL["rail-dark"]);
      g.addColorStop(0.4, PAL["rail-light"]);
      g.addColorStop(1, PAL["rail-dark"]);
      pen.fillStyle = g;
      pen.beginPath();
      pen.moveTo(p.x - width, p.y);
      pen.lineTo(p.x + width, p.y);
      pen.lineTo(p.x + width * 0.6, p.y + length);
      pen.lineTo(p.x - width * 0.6, p.y + length);
      pen.fill();
      pen.fillStyle = PAL["rail-dark"];
      pen.fillRect(p.x - width, p.y + length - 2, width * 2, 6);
    };
    for (const x of [22, W - 22]) leg(x, H - 130, LEGS * 0.8, 6);
    for (const x of [4, W - 4]) leg(x, H + 12, LEGS, 9);
    // back wall
    poly([[-16, -16, -20], [W + 16, -16, -20], [W + 16, -16, RIM + 12], [-16, -16, RIM + 12]], PAL.cab, PAL["rail-light"], 1.5);
    // the printed playfield, strip by strip into the tilted plane
    poly([[0, 0, 0], [W, 0, 0], [W, H, 0], [0, H, 0]], PAL.board);
    if (art.complete && art.naturalWidth) {
      const flat = document.createElement("canvas");
      flat.width = W * 3;
      flat.height = H * 3;
      flat.getContext("2d").drawImage(art, 0, 0, flat.width, flat.height);
      for (let y = 0; y < H; y += 2) {
        const top = project(0, y, 0);
        const low = project(0, y + 2, 0);
        const width = W * (top.k + low.k) / 2;
        pen.drawImage(flat, 0, y * 3, W * 3, 6, VIEW_W / 2 - (VIEW_W / 2 - (top.x + low.x) / 2), top.y, width, low.y - top.y + 0.6);
      }
    }
    // inside faces of the cabinet walls
    for (const x of [0, W]) {
      poly([[x, 0, 0], [x, H, 0], [x, H, RIM], [x, 0, RIM]], PAL.cab);
      line3([x, 0, RIM * 0.5], [x, H, RIM * 0.5], PAL.bumper, 2.5);
    }
    poly([[0, 0, 0], [W, 0, 0], [W, 0, RIM], [0, 0, RIM]], PAL.cab);
    pen = ctx;
  }

  function paintFront() {
    front = layer();
    pen = front.getContext("2d");
    pen.setTransform(scale, 0, 0, scale, 0, 0);
    pen.lineCap = "round";
    for (const [inner, outer] of [[0, -16], [W, W + 16]]) { // side rails of the cabinet
      poly([[inner, -16, RIM], [outer, -16, RIM], [outer, H + 16, RIM], [inner, H + 16, RIM]], PAL["cab-light"]);
      line3([inner, -16, RIM], [inner, H + 16, RIM], PAL.rail, 2);
      line3([outer, -16, RIM], [outer, H + 16, RIM], PAL["rail-dark"], 2.5);
    }
    const face = [[-16, H + 16, RIM], [W + 16, H + 16, RIM], [W + 16, H + 16, -APRON], [-16, H + 16, -APRON]];
    poly(face, PAL.cab, PAL["rail-light"], 2);
    pen.save();
    trace(face);
    pen.clip();
    for (let x = -40; x < W + 40; x += 34) poly([[x, H + 16, RIM], [x + 15, H + 16, RIM], [x + 45, H + 16, -APRON], [x + 30, H + 16, -APRON]], PAL["cab-light"]);
    pen.restore();
    // lockdown bar, coin door and start button
    poly([[-16, H - 2, RIM], [W + 16, H - 2, RIM], [W + 16, H + 18, RIM], [-16, H + 18, RIM]], PAL["cab-light"], PAL.rail, 1.5);
    const y = H + 16;
    poly([[140, y, 10], [220, y, 10], [220, y, -46], [140, y, -46]], PAL["rail-dark"], PAL.rail, 2);
    for (const x of [158, 190]) poly([[x, y, -4], [x + 12, y, -4], [x + 12, y, -30], [x, y, -30]], PAL.flipper, PAL["rail-light"], 1);
    for (const x of [42, W - 42]) {
      const p = project(x, y, -18);
      sphere(p, 13 * p.k, PAL["rail-light"], PAL["rail-dark"]);
      sphere(p, 9 * p.k, PAL["flipper-light"], PAL.flipper);
    }
    pen = ctx;
  }

  // --- Things on the playfield ---
  function chevron(x, y, angle, size, color) {
    const c = Math.cos(angle);
    const n = Math.sin(angle);
    const at = (u, v) => [x + u * c - v * n, y + u * n + v * c, 1];
    trace([at(-size, size * 0.6), at(0, -size * 0.5), at(size, size * 0.6)]);
    pen.strokeStyle = color;
    pen.lineWidth = 3.5;
    pen.stroke();
  }

  // Lamps running up both sides of the table.
  function drawLamps(now) {
    const step = calm ? 0 : Math.floor(now / 160);
    for (let k = 0; k < 15; k++) {
      const on = (k + step) % 3 === 0;
      if (on) glow(PAL.lamp, 8);
      for (const x of [4.5, 355.5]) disc(x, 90 + k * 36, 1, 3, on ? PAL.lamp : PAL["rail-dark"]);
      pen.shadowBlur = 0;
    }
  }

  function drawPads(now) {
    PADS.forEach((p, i) => {
      const ready = state.cooldown.pads[i] <= 0;
      const angle = Math.atan2(p.dx, -p.dy);
      disc(p.x, p.y, 0, p.r + 3, PAL.overlay);
      const step = calm ? 0 : Math.floor(now / 110) % 3;
      for (let k = 0; k < 3; k++) {
        const lit = ready && (calm || k === step);
        if (lit) glow(PAL.pad, 10);
        const d = (k - 1) * 9;
        chevron(p.x + p.dx * d, p.y + p.dy * d, angle, 10, ready ? PAL.pad : PAL.rail);
        pen.shadowBlur = 0;
      }
    });
  }

  function drawHole(now) {
    const busy = state.held > 0;
    cylinder(HOLE.x, HOLE.y, 0, 5, HOLE.r + 6, PAL["rail-dark"], PAL.rail);
    dome(HOLE.x, HOLE.y, 5, HOLE.r + 6, PAL["rail-light"], PAL.rail);
    disc(HOLE.x, HOLE.y, 5, HOLE.r, PAL.hole);
    const turn = calm ? 0 : now / (busy ? 90 : 400);
    glow(PAL["deck-edge"], busy ? 16 : 6);
    pen.lineWidth = 2;
    pen.strokeStyle = PAL["deck-edge"];
    const p = project(HOLE.x, HOLE.y, 5);
    for (let k = 0; k < 3; k++) { // swirl
      const r = (5 + k * 4) * p.k;
      pen.beginPath();
      pen.ellipse(p.x, p.y, r, r * COS, 0, turn + k * 2.1, turn + k * 2.1 + 2.4);
      pen.stroke();
    }
    pen.shadowBlur = 0;
  }

  function drawOutLanes(now) {
    const lit = calm || Math.floor(now / 400) % 2;
    for (const x of OUT_LANES) {
      if (lit) glow(PAL.flipper, 10);
      for (const y of [478, 496]) chevron(x, y, Math.PI, 7, PAL.flipper);
      pen.shadowBlur = 0;
    }
  }

  function drawMouth(now) {
    const step = calm ? 0 : Math.floor(now / 200) % 3;
    for (let k = 0; k < 3; k++) {
      if (k === step) glow(PAL.lamp, 10);
      chevron(RAMP.x + 9 + k, RAMP.y + 44 - k * 13, 0.08, 9, k === step ? PAL.lamp : PAL.rail);
      pen.shadowBlur = 0;
    }
    const jackpot = state.ramps % JACKPOT_EVERY;
    for (let k = 0; k < JACKPOT_EVERY; k++) disc(RAMP.x - 2 + k * 12, RAMP.y + 60, 1, 4.5, k < jackpot ? PAL.lamp : PAL["rail-dark"]);
  }

  function drawSling(s, i) {
    const hit = state.cooldown.slings[i] > 0;
    const bx = (s.x1 + s.x2) / 2 + (i ? 10 : -10); // back corner of the plastic, on the wall side
    const by = (s.y1 + s.y2) / 2 + 7;
    const corners_ = [[s.x1, s.y1], [s.x2, s.y2], [bx, by]];
    for (const [x, y] of corners_) cylinder(x, y, 0, 18, 4, PAL["rail-dark"], PAL["rail-light"]);
    if (hit) glow(PAL.lamp, 14);
    line3([s.x1, s.y1, 9], [s.x2, s.y2, 9], hit ? PAL.lamp : PAL["rail-light"], hit ? 11 : 7);
    pen.shadowBlur = 0;
    pen.globalAlpha = hit ? 0.95 : 0.7;
    poly(corners_.map(([x, y]) => [x, y, 18]), PAL.sling, PAL["rail-light"], 1);
    pen.globalAlpha = 1;
    for (const [x, y] of corners_) dome(x, y, 19, 3.5, PAL["rail-light"], PAL["rail-dark"]);
  }

  function drawBumper(b, i) {
    const base = b.z ? DECK_H : 0;
    const hit = state.cooldown.bumpers[i] > 0.15;
    disc(b.x + 4, b.y + 4, base + 0.5, b.r + 2, PAL.overlay);
    cylinder(b.x, b.y, base, base + 6, b.r, PAL["rail-dark"], PAL["rail-light"]); // metal skirt
    disc(b.x, b.y, base + 6, b.r, PAL.rail);
    cylinder(b.x, b.y, base + 6, base + 16, b.r * 0.55, PAL["rail-dark"], hit ? PAL.lamp : PAL["bumper-light"]); // lamp body
    const top = base + (hit ? 19 : 22);
    cylinder(b.x, b.y, top - 6, top, b.r * 0.9, hit ? PAL.lamp : PAL.bumper, hit ? PAL["rail-light"] : PAL["bumper-light"]);
    if (hit) glow(PAL.lamp, 26);
    dome(b.x, b.y, top, b.r * 0.9, hit ? PAL["rail-light"] : PAL["bumper-light"], hit ? PAL.lamp : PAL.bumper);
    pen.shadowBlur = 0;
    const star = [];
    for (let k = 0; k < 10; k++) {
      const a = -Math.PI / 2 + (k * Math.PI) / 5;
      const r = (k % 2 ? 0.22 : 0.55) * b.r;
      star.push([b.x + r * Math.cos(a), b.y + r * Math.sin(a), top + 1]);
    }
    poly(star, hit ? PAL.bumper : PAL["rail-light"]);
  }

  function drawTarget(t, i) {
    disc(t.x, t.y, 0.5, t.r + 2, PAL["rail-dark"]);
    if (state.targets[i]) {
      disc(t.x, t.y, 1, 3, PAL.lamp);
      return;
    }
    cylinder(t.x, t.y, 0, 14, t.r, PAL["rail-dark"], PAL.target);
    glow(PAL.target, 8);
    dome(t.x, t.y, 14, t.r, PAL["rail-light"], PAL.target);
    pen.shadowBlur = 0;
  }

  function drawFlipper(f, i) {
    const { x, y, len, r, z } = FLIPPERS[i];
    const base = z ? DECK_H : 0;
    const c = Math.cos(f.angle);
    const n = Math.sin(f.angle);
    const outline = (wide, narrow, h) => { // tapered bat seen from above
      const pts = [];
      const put = (u, v) => pts.push([x + u * c - v * n, y + u * n + v * c, h]);
      for (let k = 0; k <= 8; k++) put(Math.cos(Math.PI / 2 + (k * Math.PI) / 8) * wide, Math.sin(Math.PI / 2 + (k * Math.PI) / 8) * wide);
      for (let k = 0; k <= 8; k++) put(len + Math.cos(-Math.PI / 2 + (k * Math.PI) / 8) * narrow, Math.sin(-Math.PI / 2 + (k * Math.PI) / 8) * narrow);
      return pts;
    };
    poly(outline(r + 3, r, base + 0.5).map(([px, py, h]) => [px + 5, py + 6, h]), PAL.overlay); // shadow
    for (let h = 2; h <= 12; h += 2) poly(outline(r + 1, r - 2, base + h), h < 8 ? PAL["rail-dark"] : PAL.bumper);
    for (let h = 7; h <= 10; h += 1.5) poly(outline(r + 3, r, base + h), PAL["rail-light"]); // rubber ring
    if (f.up) glow(PAL.flipper, 12);
    poly(outline(r, r - 3, base + 14), PAL.flipper);
    pen.shadowBlur = 0;
    line3([x + 4 * c, y + 4 * n, base + 14.5], [x + (len - 8) * c, y + (len - 8) * n, base + 14.5], PAL["flipper-light"], 2);
    cylinder(x, y, base + 12, base + 19, 4.5, PAL["rail-dark"], PAL["rail-light"]);
    dome(x, y, base + 19, 4.5, PAL["rail-light"], PAL.rail);
  }

  function drawSpinner() {
    const turn = state.spins > 0 ? state.spins * 1.6 + state.spinTimer * 40 : 0;
    const x = SPINNER.x;
    for (const dy of [-26, 26]) cylinder(x, SPINNER.y + dy, 0, 30, 3.5, PAL["rail-dark"], PAL["rail-light"]);
    line3([x, SPINNER.y - 26, 26], [x, SPINNER.y + 26, 26], PAL["rail-light"], 2);
    const swing = Math.sin(turn) * 9;
    const drop = Math.cos(turn) * 17;
    poly([[x, SPINNER.y - 20, 26], [x, SPINNER.y + 20, 26], [x + swing, SPINNER.y + 20, 26 - drop], [x + swing, SPINNER.y - 20, 26 - drop]], state.spins % 2 ? PAL.lamp : PAL.pad, PAL["rail-light"], 1);
  }

  // --- Upper level: a built-in mezzanine in the back left corner ---
  const DECK_SHAPE = [[2, 4], [160, 4], [174, 34], [174, 142], [118, 200], [112, 224], [72, 224], [2, 172]];
  const onPlane = (points, h) => points.map(([x, y]) => [x, y, h]);

  function drawDeck() {
    pen.globalAlpha = 0.45; // shadow it throws on the playfield
    poly(DECK_SHAPE.map(([x, y]) => [x + 10, y + 16, 1]), PAL["rail-dark"]);
    pen.globalAlpha = 1;
    for (const [x, y] of [[8, 166], [74, 216], [110, 216], [168, 138], [168, 40]]) cylinder(x, y, 0, DECK_H - 8, 4, PAL["rail-dark"], PAL["rail-light"]);
    // the slab: visible side faces, then the floor
    for (let i = 1; i < DECK_SHAPE.length; i++) {
      const [x1, y1] = DECK_SHAPE[i - 1];
      const [x2, y2] = DECK_SHAPE[i];
      poly([[x1, y1, DECK_H - 11], [x2, y2, DECK_H - 11], [x2, y2, DECK_H], [x1, y1, DECK_H]], PAL.cab, PAL.rail, 1);
    }
    poly(onPlane(DECK_SHAPE, DECK_H), PAL.deck, PAL["rail-light"], 2);
        // print: orbit rings, lanes and the multiplier
    for (const [r, color] of [[52, PAL["cab-light"]], [40, PAL.deck]]) disc(90, 100, DECK_H, r, color);
    for (const x of [69, 111]) line3([x, 32, DECK_H + 4], [x, 62, DECK_H + 4], PAL["rail-light"], 3);
    ROLLOVERS.forEach((r, i) => {
      if (state.lanes[i]) glow(PAL.lamp, 12);
      disc(r.x, r.y, DECK_H + 0.5, 8, state.lanes[i] ? PAL.lamp : PAL["rail-dark"]);
      pen.shadowBlur = 0;
    });
    const p = project(92, 152, DECK_H);
    pen.textAlign = "center";
    pen.font = `italic 900 ${Math.round(24 * p.k)}px "Arial Black", Arial, sans-serif`;
    pen.fillStyle = PAL.lamp;
    pen.fillText(`x${state.multiplier}`, p.x, p.y);
    for (const w of WALLS) if (w.z === 1) wall(w, DECK_H, 13);
  }

  // --- Ramp and return rail: chrome wire tracks that climb and drop between the levels ---
  const lengths = {};
  for (const [name, path] of Object.entries(PATHS)) {
    lengths[name] = path.points.reduce((sum, p, i) => (i ? sum + Math.hypot(p[0] - path.points[i - 1][0], p[1] - path.points[i - 1][1]) : 0), 0);
  }
  function trackHeight(name, d) {
    const t = Math.min(1, Math.max(0, d / lengths[name]));
    const smooth = t * t * (3 - 2 * t);
    if (name === "ramp") return DECK_H * smooth + 20 * Math.sin(Math.PI * t);
    return DECK_H * (1 - smooth);
  }

  function drawTrack(name) {
    const pts = [];
    for (let d = 0; d < lengths[name]; d += 8) pts.push({ ...pathPoint(name, d), h: trackHeight(name, d) });
    const side = (i, offset, lift) => {
      const a = pts[Math.max(0, i - 1)];
      const b = pts[Math.min(pts.length - 1, i + 1)];
      const l = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      return [pts[i].x - ((b.y - a.y) / l) * offset, pts[i].y + ((b.x - a.x) / l) * offset, pts[i].h + lift];
    };
    const rail = (offset, lift, color, width) => {
      trace(pts.map((_, i) => side(i, offset, lift)));
      pen.strokeStyle = color;
      pen.lineWidth = width;
      pen.stroke();
    };
    pen.lineJoin = "round";
    pen.globalAlpha = 0.3; // shadow on the playfield
    trace(pts.map((p) => [p.x + 8, p.y + 10, 1]));
    pen.strokeStyle = PAL["rail-dark"];
    pen.lineWidth = 20;
    pen.stroke();
    pen.globalAlpha = 1;
    for (let i = 6; i < pts.length; i += 12) cylinder(pts[i].x, pts[i].y, 0, Math.max(0, pts[i].h - 3), 2.5, PAL["rail-dark"], PAL.rail);
    for (let i = 0; i < pts.length; i += 2) line3(side(i, 11, 0), side(i, -11, 0), PAL.rail, 1.6);
    for (const offset of [-11, 11]) {
      rail(offset, 0, PAL["rail-dark"], 4);
      rail(offset, 0, PAL["rail-light"], 1.8);
      rail(offset, 9, PAL["rail-dark"], 3);
      rail(offset, 9, PAL.rail, 1.4);
    }
  }

  // --- Ball, plunger, texts ---
  function ballHeight() {
    if (state.path) return trackHeight(state.path.name, state.path.d);
    return state.ball.z ? DECK_H : 0;
  }

  function drawBall(alpha = 1) {
    if (state.held > 0 || state.hidden > 0) return; // inside the black hole or the hidden bumper
    const { x, y } = state.ball;
    const h = ballHeight();
    const p = project(x, y, h + BALL_R);
    const r = BALL_R * p.k;
    if (state.phase === "play" && !paused) trail.push(p);
    else if (state.phase !== "play") trail.length = 0;
    while (trail.length > 7) trail.shift();
    if (!calm) trail.forEach((q, k) => {
      pen.globalAlpha = k * 0.04 * alpha;
      sphere(q, r * (0.4 + k * 0.08), PAL.ball, PAL.ball);
    });
    pen.globalAlpha = 0.5 * alpha; // shadow on the level below the ball
    disc(x + 6, y + 7, (state.ball.z && !state.path ? DECK_H : 0) + 1, BALL_R, PAL["rail-dark"]);
    pen.globalAlpha = alpha;
    sphere(p, r, PAL.ball, PAL["ball-dark"]);
    sphere({ x: p.x - r * 0.35, y: p.y - r * 0.4 }, r * 0.2, PAL.ball, PAL.ball);
    pen.globalAlpha = 1;
  }

  function drawPlunger() {
    const launch = state.phase === "launch";
    const power = launch ? plungePower(state) : 0;
    const x = START.x;
    for (let k = 0; k <= 5; k++) disc(x, H - 14 + k * (2.4 - power), 4, 7 - k * 0.3, k % 2 ? PAL["rail-light"] : PAL.rail);
    if (!launch) return;
    for (let k = 0; k < 10; k++) { // power meter
      const lit = power * 10 > k;
      if (lit) glow(PAL.lamp, 8);
      const y = 612 - k * 10;
      poly([[304, y, 1], [316, y, 1], [316, y + 7, 1], [304, y + 7, 1]], lit ? (k > 6 ? PAL.flipper : PAL.lamp) : PAL["rail-dark"]);
      pen.shadowBlur = 0;
    }
  }

  function neon(text, y, size, color) {
    pen.textAlign = "center";
    pen.font = `italic 900 ${size}px "Arial Black", Arial, sans-serif`;
    pen.lineJoin = "round";
    pen.lineWidth = 5;
    pen.strokeStyle = PAL["rail-dark"];
    pen.strokeText(text, VIEW_W / 2, y);
    glow(color, 16);
    pen.fillStyle = color;
    pen.fillText(text, VIEW_W / 2, y);
    pen.shadowBlur = 0;
  }

  function drawPopups(dt) {
    if (state.score > shownScore) {
      const p = project(state.ball.x, state.ball.y, ballHeight() + 30);
      popups.push({ x: p.x, y: p.y, n: state.score - shownScore, age: 0 });
    }
    shownScore = state.score;
    popups = popups.filter((p) => p.age < 0.8);
    pen.textAlign = "center";
    pen.font = 'bold 17px "Arial Black", Arial, sans-serif';
    for (const p of popups) {
      pen.globalAlpha = 1 - p.age / 0.8;
      pen.lineWidth = 3;
      pen.strokeStyle = PAL["rail-dark"];
      const px = Math.min(VIEW_W - 30, Math.max(30, p.x));
      pen.strokeText(`+${p.n}`, px, p.y - p.age * 30);
      pen.fillStyle = PAL.lamp;
      pen.fillText(`+${p.n}`, px, p.y - p.age * 30);
      if (!paused) p.age += dt;
    }
    pen.globalAlpha = 1;
  }

  function overlay(title, hint) {
    poly([[0, 0, RIM], [W, 0, RIM], [W, H, RIM], [0, H, RIM]], PAL.overlay);
    neon(title, VIEW_H * 0.45, 38, PAL.lamp);
    pen.fillStyle = PAL.text;
    pen.font = "18px Arial, sans-serif";
    pen.fillText(hint, VIEW_W / 2, VIEW_H * 0.45 + 34);
  }

  function draw(now = 0, dt = 0) {
    if (!back) paintBack();
    if (!front) paintFront();
    pen = ctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(back, 0, 0);
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.lineCap = "round";
    drawLamps(now);
    drawPlunger();
    drawPads(now);
    drawOutLanes(now);
    drawMouth(now);
    for (const w of WALLS) if (w.z === 0) wall(w, 0, 15);
    // standing parts, far to near, with the ball between them
    const inPlay = state.phase !== "over";
    const onTop = state.ball.z === 1 || state.path;
    const things = [{ y: HOLE.y, draw: () => drawHole(now) }, { y: SPINNER.y, draw: drawSpinner }];
    SLINGS.forEach((sling, i) => things.push({ y: Math.max(sling.y1, sling.y2) - 20, draw: () => drawSling(sling, i) }));
    TARGETS.forEach((t, i) => things.push({ y: t.y, draw: () => drawTarget(t, i) }));
    BUMPERS.forEach((b, i) => { if (b.z === 0) things.push({ y: b.y, draw: () => drawBumper(b, i) }); });
    state.flippers.forEach((f, i) => { if (FLIPPERS[i].z === 0) things.push({ y: FLIPPERS[i].y - 4, draw: () => drawFlipper(f, i) }); });
    if (inPlay && !onTop) things.push({ y: state.ball.y, draw: () => drawBall() });
    things.sort((p, q) => p.y - q.y).forEach((thing) => thing.draw());
    drawDeck();
    BUMPERS.forEach((b, i) => { if (b.z === 1) drawBumper(b, i); });
    state.flippers.forEach((f, i) => { if (FLIPPERS[i].z === 1) drawFlipper(f, i); });
    drawTrack("back");
    drawTrack("ramp");
    if (inPlay && onTop) drawBall();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(front, 0, 0);
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    drawPopups(dt);
    if (state.flash > 0) neon(state.message, project(W / 2, 462, 30).y, 26, PAL.target);
    scoreEl.textContent = state.score;
    ballsEl.textContent = state.ballsLeft;
    multiEl.textContent = `x${state.multiplier}`;
    if (state.phase === "over") overlay("GAME OVER", `${state.score} points · R or tap`);
    else if (paused) overlay("PAUSED", "P or tap to continue");
  }

  // --- How to play: shown on the first visit, then from the button or with "?" ---
  const helpKey = `${GAME_ID}:help`;
  const helpEl = (id) => document.getElementById(id);
  const demo = (html) => `<p class="demo">${html}</p>`;
  const dot = (cls, ch = "&#9679;") => `<span class="${cls}">${ch}</span>`;
  const HELP = [
    {
      title: "Keep the ball in play",
      html: `<p>You have <b>3 balls</b>. A ball is lost when it falls between the two <b>flippers</b> or down an <b>out lane</b> at the far left or right. Hit it back up as long as you can.</p>
        ${demo(`${dot("flip", "&#9698;")} ${dot("ball")} ${dot("flip", "&#9699;")}`)}
        <p>Hold the plunger to charge it, let go to launch.</p>`,
    },
    {
      title: "Score points",
      html: `<p>${dot("bumper")} Bumper: <b>100</b> · ${dot("target")} Target: <b>250</b> · ${dot("sling", "&#9585;")} Slingshot: <b>50</b></p>
        <p>${dot("pad", "&#9650;")} <b>Boost arrows</b> shoot the ball up (200). The <b>black hole</b> holds it and throws it out (750). The <b>spinner</b> at the top pays for every turn.</p>
        <p>All <b>six targets</b> down: <b>1000</b> extra.</p>`,
    },
    {
      title: "Upper deck",
      html: `<p>Shoot up the <b>ramp</b> on the right (500) to reach the deck. Every <b>third ramp</b> is a <b>jackpot</b> of 5000.</p>
        <p>Light all <b>three lanes</b> up there to raise the <b>score multiplier</b>, up to x5. The left flipper key also moves the small deck flipper. A rail brings the ball back down.</p>
        <p>Shoot <b>under</b> the deck and a hidden bumper keeps the ball for a moment, then throws it out somewhere (300).</p>
        <p>A lost ball resets the multiplier.</p>`,
    },
    {
      title: "Controls",
      html: `<p><b>Keyboard:</b> <kbd>A</kbd> or <kbd>&larr;</kbd> left flipper, <kbd>L</kbd> or <kbd>&rarr;</kbd> right flipper, <kbd>Space</kbd> plunger, <kbd>P</kbd> pause, <kbd>M</kbd> sound on/off, <kbd>R</kbd> restart, <kbd>?</kbd> this guide.</p>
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
    document.querySelector("main").inert = true; // keep Tab and clicks inside the dialog
    helpEl("help-next").focus();
  }

  function helpNext() {
    if (helpIndex >= HELP.length - 1) closeHelp();
    else helpPage(helpIndex + 1);
  }

  function closeHelp() {
    helpOpen = false;
    helpEl("help").hidden = true;
    document.querySelector("main").inert = false;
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

  // --- Sound: synthesised with WebAudio; the context only starts after a key press or touch ---
  const muteKey = `${GAME_ID}:mute`;
  const soundButton = document.getElementById("btn-sound");
  let muted = false;
  try { muted = localStorage.getItem(muteKey) === "1"; } catch (e) { /* storage blocked */ }
  let audio = null;
  let master = null;
  let hiss = null;

  function unlockAudio() {
    const Context = window.AudioContext || window.webkitAudioContext;
    if (muted || !Context) return;
    if (!audio) {
      audio = new Context();
      master = audio.createGain();
      master.gain.value = 0.35;
      master.connect(audio.destination);
      hiss = audio.createBuffer(1, audio.sampleRate / 2, audio.sampleRate);
      const data = hiss.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    }
    if (audio.state === "suspended") audio.resume();
  }

  function envelope(node, at, length, volume) {
    const gain = audio.createGain();
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(volume, at + 0.005);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
    node.connect(gain);
    gain.connect(master);
  }

  // A note that may glide from one pitch to another.
  function tone(from, to, length, type, volume, delay = 0) {
    const at = audio.currentTime + delay;
    const osc = audio.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(from, at);
    osc.frequency.exponentialRampToValueAtTime(to, at + length);
    envelope(osc, at, length, volume);
    osc.start(at);
    osc.stop(at + length + 0.02);
  }

  // A short filtered noise burst: knocks, clicks and whooshes.
  function noise(length, frequency, volume, delay = 0) {
    const at = audio.currentTime + delay;
    const source = audio.createBufferSource();
    source.buffer = hiss;
    const filter = audio.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.value = frequency;
    source.connect(filter);
    envelope(filter, at, length, volume);
    source.start(at);
    source.stop(at + length + 0.02);
  }

  const arpeggio = (notes, step, type, volume) => notes.forEach((f, i) => tone(f, f, step * 1.6, type, volume, i * step));
  const SOUNDS = {
    flipper: () => { noise(0.05, 900, 0.9); tone(160, 70, 0.07, "square", 0.25); },
    wall: () => noise(0.03, 2500, 0.25),
    bumper: () => { tone(520, 180, 0.12, "square", 0.45); noise(0.06, 1500, 0.6); },
    sling: () => { tone(300, 650, 0.08, "sawtooth", 0.3); noise(0.04, 1200, 0.5); },
    target: () => { tone(880, 880, 0.09, "triangle", 0.6); tone(1320, 1320, 0.14, "triangle", 0.4, 0.04); },
    rollover: () => tone(1046, 1568, 0.12, "sine", 0.5),
    pad: () => { tone(220, 1400, 0.25, "sawtooth", 0.25); noise(0.2, 3000, 0.3); },
    spin: () => tone(1200, 900, 0.04, "square", 0.15),
    plunge: () => { noise(0.18, 700, 0.8); tone(110, 420, 0.2, "sawtooth", 0.3); },
    cave: () => { noise(0.1, 500, 0.9); tone(240, 90, 0.18, "square", 0.35); },
    hole: () => { tone(600, 60, 0.7, "sine", 0.6); tone(610, 63, 0.7, "triangle", 0.3); },
    eject: () => { tone(90, 700, 0.18, "square", 0.35); noise(0.1, 800, 0.7); },
    ramp: () => arpeggio([523, 659, 784, 1046], 0.07, "square", 0.2),
    bonus: () => arpeggio([784, 988, 1175, 1568], 0.09, "triangle", 0.5),
    jackpot: () => arpeggio([523, 659, 784, 1046, 784, 1046, 1319, 1568], 0.09, "square", 0.25),
    drain: () => arpeggio([392, 311, 262], 0.14, "sawtooth", 0.2),
    over: () => arpeggio([392, 330, 262, 196, 131], 0.2, "sawtooth", 0.22),
  };

  function playEvents() {
    const names = new Set(state.events); // the same sound once per frame
    state.events.length = 0;
    if (muted || !audio || audio.state !== "running") return;
    for (const name of names) SOUNDS[name]();
  }

  function showSound() {
    soundButton.textContent = muted ? "Sound: off" : "Sound: on";
    soundButton.setAttribute("aria-pressed", String(!muted));
  }
  function toggleSound() {
    muted = !muted;
    try { localStorage.setItem(muteKey, muted ? "1" : "0"); } catch (e) { /* storage blocked */ }
    showSound();
    unlockAudio();
  }
  showSound();
  soundButton.addEventListener("click", () => { toggleSound(); soundButton.blur(); }); // Space stays the plunger
  for (const type of ["keydown", "pointerdown", "pointerup", "touchend"]) window.addEventListener(type, unlockAudio, true);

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
    else if (key === "m") toggleSound();
    else if (KEYS[key]) { if (!paused && !e.repeat) press(KEYS[key], key); }
    else return;
    e.preventDefault();
  });
  document.addEventListener("keyup", (e) => {
    const key = keyName(e);
    if (KEYS[key]) release(KEYS[key], key);
  });
  // Losing focus lets go of everything; a charging plunger is cancelled, not fired.
  window.addEventListener("blur", () => {
    releaseAll();
    state.charging = false;
    state.charge = 0;
  });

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
  window.addEventListener("pagehide", (e) => { if (!e.persisted) endRound(); }); // kept in the back-forward cache: the round goes on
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
    playEvents();
    saveBest();
    draw(now, elapsed);
    requestAnimationFrame(frame);
  }
  try { if (localStorage.getItem(helpKey) !== "1") showHelp(); } catch (e) { showHelp(); } // first visit
  requestAnimationFrame(frame);
}
