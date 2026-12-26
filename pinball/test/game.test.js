const test = require("node:test");
const assert = require("node:assert");
const g = require("../game.js");

const run = (state, seconds, input = {}) => {
  for (let i = 0; i < Math.round(seconds / g.DT); i++) g.tick(state, input);
  return state;
};
// A ball in play at a given place and speed.
const at = (x, y, vx = 0, vy = 0) => {
  const s = g.createState();
  s.phase = "play";
  Object.assign(s.ball, { x, y, vx, vy });
  Object.assign(s.still, { x, y });
  return s;
};

test("new state: three balls, ball on the plunger, all targets standing", () => {
  const s = g.createState();
  assert.strictEqual(s.phase, "launch");
  assert.strictEqual(s.ballsLeft, 3);
  assert.strictEqual(s.score, 0);
  assert.deepStrictEqual([s.ball.x, s.ball.y], [g.START.x, g.START.y]);
  assert.ok(s.targets.every((down) => !down));
});

test("plunger: power grows while held, caps at full, release launches", () => {
  const s = run(g.createState(), 0.6, { plunge: true });
  assert.ok(Math.abs(g.plungePower(s) - 0.5) < 0.02);
  run(s, 2, { plunge: true });
  assert.strictEqual(g.plungePower(s), 1);
  g.tick(s);
  assert.strictEqual(s.phase, "play");
  assert.strictEqual(s.ball.vy, -1450);
});

test("gravity pulls the ball down", () => {
  const s = at(110, 300);
  run(s, 0.1);
  assert.ok(Math.abs(s.ball.vy - g.GRAVITY * 0.1) < 1);
  assert.ok(s.ball.y > 300);
});

test("walls bounce the ball back", () => {
  const s = at(30, 350, -600);
  run(s, 0.05);
  assert.ok(s.ball.vx > 0);
  assert.ok(s.ball.x >= 10 + g.BALL_R - 0.01);
});

test("a bumper scores 100 once per cooldown and kicks the ball away", () => {
  const b = g.BUMPERS[3];
  const s = at(b.x, b.y - b.r - g.BALL_R - 1, 0, 200);
  run(s, 0.05);
  assert.strictEqual(s.score, g.SCORE.bumper);
  assert.ok(s.ball.vy < -250);
});

test("a target scores 250, falls and lets the ball pass afterwards", () => {
  const t = g.TARGETS[0];
  const s = at(t.x + 25, t.y, -300);
  run(s, 0.05);
  assert.strictEqual(s.score, g.SCORE.target);
  assert.strictEqual(s.targets[0], true);
  Object.assign(s.ball, { x: t.x, y: t.y, vx: 0, vy: 0 });
  g.tick(s);
  assert.strictEqual(s.score, g.SCORE.target);
});

test("all six targets down: bonus and reset", () => {
  const t = g.TARGETS[5];
  const s = at(t.x - 25, t.y, 300);
  s.targets = s.targets.map((_, i) => i !== 5);
  run(s, 0.05);
  assert.strictEqual(s.score, g.SCORE.target + g.SCORE.bonus);
  assert.ok(s.targets.every((down) => !down));
});

test("draining costs a ball, the third one ends the game", () => {
  const s = at(180, g.DRAIN_Y - 1, 0, 300);
  run(s, 0.05);
  assert.strictEqual(s.ballsLeft, 2);
  assert.strictEqual(s.phase, "launch");
  for (let i = 0; i < 2; i++) {
    s.phase = "play";
    Object.assign(s.ball, { x: 180, y: g.DRAIN_Y - 1, vy: 300 });
    run(s, 0.05);
  }
  assert.strictEqual(s.ballsLeft, 0);
  assert.strictEqual(s.phase, "over");
  run(s, 1, { plunge: true });
  assert.strictEqual(s.phase, "over");
});

test("flippers move to the active angle and back, and hit the ball upwards", () => {
  const s = at(130, 550);
  run(s, 0.15, { left: true });
  assert.strictEqual(s.flippers[0].angle, g.FLIPPERS[0].active);
  assert.strictEqual(s.flippers[1].angle, g.FLIPPERS[1].rest);
  assert.ok(s.ball.vy < -500, `kicked up, vy=${s.ball.vy}`);
  run(s, 0.15);
  assert.strictEqual(s.flippers[0].angle, g.FLIPPERS[0].rest);
});

test("the deflector turns a plunged ball into the playfield", () => {
  const s = run(g.createState(), 2, { plunge: true });
  let entered = false;
  for (let i = 0; i < 240; i++) {
    g.tick(s);
    if (s.ball.x < g.LANE_X - g.BALL_R) entered = true;
  }
  assert.ok(entered);
});

test("even the weakest plunge reaches the playfield", () => {
  const s = g.createState();
  g.tick(s, { plunge: true });
  let entered = false;
  for (let i = 0; i < 240; i++) {
    g.tick(s);
    if (s.ball.x < g.LANE_X - g.BALL_R) entered = true;
  }
  assert.ok(entered);
});

test("a ball rolling back into the lane returns to the plunger", () => {
  const s = at(336, 300, 0, 100);
  g.tick(s);
  assert.strictEqual(s.phase, "launch");
  assert.strictEqual(s.ballsLeft, 3);
});

test("safety net: a still ball is nudged, then returned to the plunger", () => {
  const s = at(110, 300);
  const hold = () => { Object.assign(s.ball, { x: 110, y: 300, vx: 0, vy: 0 }); g.tick(s); };
  let nudged = false;
  for (let t = 0; t < 1.1; t += g.DT) { hold(); nudged = nudged || s.still.nudged; }
  assert.ok(nudged);
  for (let t = 0; t < 2.1 && s.phase === "play"; t += g.DT) hold();
  assert.strictEqual(s.phase, "launch");
});

test("a ball balanced on a flipper pivot does not stay there", () => {
  for (const f of g.FLIPPERS.slice(0, 2)) {
    const s = at(f.x, f.y - g.BALL_R - f.r);
    run(s, 2.5);
    assert.ok(s.phase !== "play" || Math.abs(s.ball.x - f.x) > 6, `stuck on pivot ${f.x}`);
  }
});

test("a ball cradled on a raised flipper is not nudged", () => {
  const s = at(100, 480);
  s.flippers[0].angle = g.FLIPPERS[0].active; // already raised: a swinging flipper would hit the ball away
  run(s, 2.5, { left: true });
  assert.strictEqual(s.phase, "play");
  assert.strictEqual(s.still.nudged, false);
});

const onDeck = (x, y, vx = 0, vy = 0) => {
  const s = at(x, y, vx, vy);
  s.ball.z = 1;
  return s;
};
const until = (s, done, seconds = 5) => {
  for (let i = 0; i < seconds / g.DT && !done(); i++) g.tick(s);
  return done();
};

test("a shot into the ramp mouth ends up on the upper deck", () => {
  const s = at(g.RAMP.x, g.RAMP.y + 12, 0, -600);
  g.tick(s);
  assert.strictEqual(s.path.name, "ramp");
  assert.strictEqual(s.score, g.SCORE.ramp);
  assert.ok(until(s, () => !s.path));
  assert.strictEqual(s.ball.z, 1);
  assert.ok(s.ball.x < 164 && s.ball.y < 100);
});

test("a slow ball rolls over the ramp mouth", () => {
  const s = at(g.RAMP.x, g.RAMP.y, 0, -100);
  g.tick(s);
  assert.strictEqual(s.path, null);
});

test("every third ramp is a jackpot", () => {
  const s = at(g.RAMP.x, g.RAMP.y + 12, 0, -600);
  s.ramps = 2;
  g.tick(s);
  assert.strictEqual(s.score, g.SCORE.jackpot);
});

test("leaving the deck takes the rail back to the left inlane", () => {
  const s = onDeck(92, g.DECK_EXIT_Y - 1, 0, 200);
  run(s, 0.05);
  assert.strictEqual(s.path.name, "back");
  assert.ok(until(s, () => !s.path));
  assert.strictEqual(s.ball.z, 0);
  assert.ok(s.ball.x > 34 && s.ball.x < 64 && s.ball.y > 430, "into the in lane, not the out lane");
  assert.strictEqual(s.ballsLeft, 3);
});

test("the two levels do not collide with each other", () => {
  const b = g.BUMPERS.find((o) => o.z === 1);
  const s = at(b.x, b.y);
  g.tick(s);
  assert.strictEqual(s.score, 0);
});

test("three lit lanes raise the multiplier, a lost ball resets it", () => {
  const s = onDeck(g.ROLLOVERS[2].x, g.ROLLOVERS[2].y);
  s.lanes = [true, true, false];
  g.tick(s);
  assert.strictEqual(s.multiplier, 2);
  assert.ok(s.lanes.every((lit) => !lit));
  Object.assign(s.ball, { x: 180, y: g.DRAIN_Y - 1, vy: 300, z: 0 });
  run(s, 0.05);
  assert.strictEqual(s.multiplier, 1);
});

test("the multiplier counts for points", () => {
  const b = g.BUMPERS[3];
  const s = at(b.x, b.y - b.r - g.BALL_R - 1, 0, 200);
  s.multiplier = 3;
  run(s, 0.05);
  assert.strictEqual(s.score, 3 * g.SCORE.bumper);
});

test("a boost pad shoots the ball up, then rests", () => {
  const p = g.PADS[0];
  const s = at(p.x, p.y, 0, 200);
  g.tick(s);
  assert.ok(s.ball.vy < -600);
  assert.strictEqual(s.score, g.SCORE.pad);
  Object.assign(s.ball, { x: p.x, y: p.y, vx: 0, vy: 200 });
  g.tick(s);
  assert.strictEqual(s.score, g.SCORE.pad);
});

test("the black hole holds the ball and throws it out again", () => {
  const s = at(g.HOLE.x, g.HOLE.y);
  g.tick(s);
  assert.ok(s.held > 0);
  assert.strictEqual(s.score, g.SCORE.hole);
  assert.ok(until(s, () => s.held === 0, 2));
  assert.ok(s.ball.vy < 0);
});

test("the spinner pays for its turns", () => {
  const s = at(g.SPINNER.x + 6, g.SPINNER.y, -500);
  run(s, 1.2);
  assert.ok(s.score >= 5 * g.SCORE.spin, `score ${s.score}`);
});

test("the deck flipper follows the left key", () => {
  const s = at(110, 300);
  run(s, 0.15, { left: true });
  assert.strictEqual(s.flippers[2].angle, g.FLIPPERS[2].active);
});

test("the logic names what happened, for the sound", () => {
  const b = g.BUMPERS[3];
  const s = at(b.x, b.y - b.r - g.BALL_R - 1, 0, 200);
  run(s, 0.05, { left: true });
  assert.ok(s.events.includes("bumper"));
  assert.ok(s.events.includes("flipper"));
  run(s, 30, { left: true });
  assert.ok(s.events.length <= 20, "the list does not grow without a listener");
});

test("a ball shot under the deck vanishes and comes back after a random while", () => {
  const results = [0.01, 0.5, 0.99].map((value) => {
    const s = at(120, 185, 0, -500);
    s.random = () => value;
    assert.ok(until(s, () => s.hidden > 0, 0.2));
    assert.strictEqual(s.score, g.SCORE.cave);
    const wait = s.hidden;
    assert.ok(wait >= g.CAVE_TIME[0] && wait <= g.CAVE_TIME[1]);
    assert.ok(until(s, () => s.hidden === 0, 3));
    assert.strictEqual(s.ball.z, 0);
    assert.ok(g.CAVE_EXITS.some((e) => Math.hypot(e.x - s.ball.x, e.y - s.ball.y) < 1));
    assert.ok(Math.hypot(s.ball.vx, s.ball.vy) >= 380);
    return [wait, s.ball.x];
  });
  assert.strictEqual(new Set(results.map(String)).size, 3);
});

test("a ball dropping in from the top lane rolls through under the deck", () => {
  const s = at(190, 80, -500, 50);
  run(s, 0.2);
  assert.ok(s.ball.x < 160);
  assert.strictEqual(s.hidden, 0);
});

test("with both flippers raised a ball can still drain through the middle", () => {
  const [left, right] = [0, 1].map((i) => g.flipperTip(i, g.FLIPPERS[i].active));
  assert.ok(right.x - left.x - 2 * g.FLIPPERS[0].r > 2 * g.BALL_R + 3, "gap between the tips");
  const s = at((left.x + right.x) / 2, 420);
  s.flippers.forEach((f, i) => { f.angle = g.FLIPPERS[i].active; });
  for (let i = 0; i < 2 / g.DT && s.ballsLeft === 3; i++) g.tick(s, { left: true, right: true });
  assert.strictEqual(s.ballsLeft, 2);
});

test("both out lanes lead straight out, even with the flippers up", () => {
  for (const x of g.OUT_LANES) {
    const s = at(x, 450);
    for (let i = 0; i < 2 / g.DT && s.ballsLeft === 3; i++) g.tick(s, { left: true, right: true });
    assert.strictEqual(s.ballsLeft, 2, `lane at ${x}`);
    assert.strictEqual(s.message, "OUT LANE");
  }
});

test("long random play stays finite, inside the table and ends", () => {
  let seed = 11;
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
  const s = g.createState();
  const input = {};
  let ticks = 0;
  for (; ticks < 120 * 1200 && s.phase !== "over"; ticks++) {
    if (ticks % 12 === 0) Object.assign(input, { left: rnd() < 0.3, right: rnd() < 0.3, plunge: rnd() < 0.7 });
    g.tick(s, input);
    assert.ok(Number.isFinite(s.ball.x + s.ball.y + s.ball.vx + s.ball.vy));
    assert.ok(s.ball.x > 0 && s.ball.x < g.W && s.ball.y > 0 && s.ball.y < g.H, `out at ${s.ball.x},${s.ball.y}`);
    assert.ok(Math.hypot(s.ball.vx, s.ball.vy) <= g.MAX_SPEED + 1);
  }
  assert.strictEqual(s.phase, "over");
});
