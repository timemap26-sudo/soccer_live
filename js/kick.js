// Turns a stream of body landmarks into kicks. Pure logic: no DOM, no camera.
//
// The player faces the camera, so a kick mostly travels along the depth axis,
// which a single camera sees poorly. So we lean on what it does see well:
//   which leg   - the standing foot stays put in the picture, the other does not
//   back/front  - drawn back, the shin folds up behind the knee; struck forward,
//                 the thigh comes up and the shin hangs below it
//   direction   - sideways travel against the shoulders once the leg is fully
//                 out, scaled by how far out that is: a low kick reaches less
//                 far, so the same angle moves the foot less

// Tuned against recorded landmark streams. Lengths are in leg lengths.
export const TUNE = {
  path: 0.36,        // how far the ankle must travel in the picture
  lead: 1.35,        // how much more than the standing foot
  away: 0.1,         // how far from rest it must end up
  speed: 1.9,        // peak speed, leg lengths per second
  front: 0.1,        // margin of the back/front test
  depth: 2.5,        // weight of the (noisy) depth estimate in that test
  out: 0.2,          // how much further out than when standing, to commit
  strike: 0.25,      // swing needed to count; less is still the wind-up
  stand: 0.7,        // shorter leg over longer leg that still counts as standing
  fold: 0.04,        // a leg this much shorter than at rest is being drawn back
  settle: 0.25,      // decide once the foot slows to this share of its peak
};

const NOSE = 0, SHOULDER = [11, 12], WRIST = [15, 16], HIP = [23, 24], KNEE = [25, 26], ANKLE = [27, 28];

export const SENSITIVITY = { kid: 1.15, normal: 1, strong: 0.85 };

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const median = (a) => [...a].sort((p, q) => p - q)[a.length >> 1];

const STILL_WINDOW = 330;   // ms of calm needed to learn the standing pose
const REST_VALID = 1800;    // ms a learnt stance stays usable (allows a run-up step)
const SWING_WINDOW = 300;   // ms over which the lunge is measured
const PATH_WINDOW = 330;    // ms over which the legs are compared
const FOLLOW_MAX = 230;     // ms after which we stop waiting for the leg to settle
const COOLDOWN = 700;
const AIM = { side: 35, low: 32, inward: 5 };
const FULL_AIM = 33;         // degrees that send the ball to the corner
const WILD_AIM = 46;         // degrees beyond which it may go wide

export class KickDetector {
  constructor(sensitivity = 1) {
    this.sensitivity = sensitivity;
    this.reset();
  }

  reset() {
    this.hist = [];
    this.rest = null;
    this.pending = null;
    this.lastKick = -Infinity;
    this.body = { ok: false, reason: 'none' };
    this.handsUp = false;
    this.ready = false;
  }

  /**
   * @param t     time in ms
   * @param lm    33 image landmarks (0..1), or undefined when nobody is found
   * @param world 33 world landmarks (metres, origin at the hips)
   * @param aspect video width / height
   * @returns {null | {aim:number, height:number, power:number, foot:'left'|'right'}}
   *          aim is -1 (screen left, mirrored) .. 1, height and power are 0..1
   */
  update(t, lm, world, aspect) {
    this.body = checkBody(lm);
    if (!lm || !world || this.body.reason === 'none') {
      this.ready = false;
      this.handsUp = false;
      if (this.hist.length && t - this.hist.at(-1).t > 500) { this.hist = []; this.rest = null; }
      return null;
    }
    this.handsUp = WRIST.every((i) => lm[i].y < lm[NOSE].y - 0.02 && (lm[i].visibility ?? 1) > 0.4);

    const X = (i) => lm[i].x * aspect, Y = (i) => lm[i].y;
    const leg = Math.max(...[0, 1].map((s) => Math.hypot(X(HIP[s]) - X(ANKLE[s]), Y(HIP[s]) - Y(ANKLE[s]))));
    if (leg < 0.05) return null;
    const mid = (pair, f) => (f(pair[0]) + f(pair[1])) / 2;
    const hipX = mid(HIP, X), shoulderX = mid(SHOULDER, X), hipZ = mid(HIP, (i) => world[i].z);
    // Measure with the standing leg length: a kick itself distorts it.
    const unit = this.rest?.leg ?? leg;
    const foot = [0, 1].map((s) => ({
      x: -(X(ANKLE[s]) - hipX) / leg,                 // mirrored: + is the player's right
      r: (Y(ANKLE[1 - s]) - Y(ANKLE[s])) / leg,       // height above the other foot
      z: (world[ANKLE[s]].z - hipZ) / 0.85,           // + is behind the body
      side: -(X(ANKLE[s]) - shoulderX) / unit,
      drop: (Y(ANKLE[s]) - Y(HIP[s])) / unit,         // hip to ankle, downwards
      thigh: (Y(KNEE[s]) - Y(HIP[s])) / unit,         // hip to knee, downwards
      px: X(ANKLE[s]) / unit, py: Y(ANKLE[s]) / unit,
    }));
    const now = { t, foot, hipX: hipX / leg, leg };
    this.hist.push(now);
    while (this.hist[0].t < t - 700) this.hist.shift();

    this.learnStance(t);
    this.ready = !!this.rest && t - this.rest.t < REST_VALID && t - this.lastKick > COOLDOWN && this.body.ok;

    if (this.pending) return this.follow(now);
    if (!this.rest || t - this.rest.t > REST_VALID || t - this.lastKick < COOLDOWN) return null;

    const c = this.candidate(now);
    if (c) this.pending = { t0: t, ...c };
    return null;
  }

  // Distance each ankle covered in the picture lately, and its speeds.
  motion(now) {
    const w = this.hist.filter((h) => h.t >= now.t - PATH_WINDOW);
    return [0, 1].map((s) => {
      let path = 0, peak = 0, speed = 0;
      for (let i = 1; i < w.length; i++) {
        const a = w[i - 1].foot[s], b = w[i].foot[s], dt = Math.max(8, w[i].t - w[i - 1].t) / 1000;
        const d = Math.hypot(b.px - a.px, b.py - a.py);
        path += d;
        speed = d / dt;
        peak = Math.max(peak, speed);
      }
      return { path, peak, speed };
    });
  }

  // The foot that is out in front after a swing, if any.
  candidate(now) {
    // Squatting or bowing shortens both legs while the feet stay level.
    const level = [0, 1].every((s) => Math.abs(now.foot[s].r - this.rest.foot[s].r) < 0.15);
    if (level && now.leg < this.rest.leg * 0.86) return null;
    const need = 1 / this.sensitivity;
    const mo = this.motion(now);
    const pose = (f) => 8.95 * f.drop - 15.4 * f.thigh - 1.17;
    const front = [0, 1].map((s) => pose(now.foot[s]) + TUNE.depth * (this.rest.foot[s].z - now.foot[s].z));
    let best = null;
    for (const s of [0, 1]) {
      const o = 1 - s, m = mo[s], f = now.foot[s], b = this.rest.foot[s];
      if (m.path < TUNE.path * need || m.peak < TUNE.speed * need || front[s] < TUNE.front) continue;
      // The standing ankle barely moves; a leg held high in front is just as clear.
      const raised = front[s] > 1.2 && front[s] > front[o] + 1.2;
      if (m.path < mo[o].path * TUNE.lead && !raised) continue;
      const away = Math.hypot(f.side - b.side, f.drop - b.drop, f.thigh - b.thigh, 0.6 * Math.max(0, b.z - f.z));
      if (away < TUNE.away * need) continue;
      const score = m.path + away;
      if (!best || score > best.score) best = { s, score, away, out: pose(f) - pose(b) };
    }
    return best;
  }

  // How far foot s has moved from its rest spot, and how fast it got there.
  measure(now, s) {
    const f = now.foot[s], b = this.rest.foot[s];
    let travel = 0;
    for (const h of this.hist) {
      if (h.t < now.t - SWING_WINDOW || h === now) continue;
      const g = h.foot[s];
      const fwd = g.z - f.z;
      if (fwd > 0.05) travel = Math.max(travel, Math.hypot(fwd, f.x - g.x, (f.r - g.r) * 0.6));
    }
    const x = f.x - b.x, lift = f.r - b.r;
    return { front: b.z - f.z, travel, x, r: f.r, lift };
  }

  // The leg is coming through: wait until it is fully out, then read it.
  follow(now) {
    const p = this.pending, c = this.candidate(now);
    if (c && c.s !== p.s) { Object.assign(p, c); p.travel = p.r = 0; }
    const m = this.measure(now, p.s), mo = this.motion(now)[p.s];
    p.travel = Math.max(p.travel ?? 0, m.travel);
    p.r = Math.max(p.r ?? -1, m.r);
    p.misses = c ? 0 : (p.misses ?? 0) + 1;
    if (p.misses > 2) { this.pending = null; return null; } // it fell back: just a wobble
    if (now.t - p.t0 < FOLLOW_MAX && (!c || mo.speed > mo.peak * TUNE.settle)) return null;
    this.pending = null;
    // Too faint, or the leg is no further out than when standing: still winding up,
    // perhaps pausing there. Let the real strike trigger again.
    if ((c?.out ?? -9) < TUNE.out || Math.max(p.travel, c?.away ?? 0) < TUNE.strike * (1 / this.sensitivity)) return null;
    this.lastKick = now.t;
    this.rest.t = -Infinity;                         // must stand still again before the next one
    const angle = this.angle(now, p.s);
    const edge = Math.abs(angle) > WILD_AIM ? 1 : 0.92; // a corner kick should fit inside the post
    return {
      aim: clamp(angle / FULL_AIM, -edge, edge),
      height: clamp((p.r + 0.02) / 0.95, 0, 1),
      power: clamp((p.travel * this.sensitivity - 0.25) / 0.5, 0, 1),
      foot: p.s === 0 ? 'left' : 'right',
    };
  }

  // Kick direction in degrees from straight at the camera, + is the player's right.
  angle(now, s) {
    const f = now.foot[s], x = f.side - this.rest.foot[s].side;
    const inward = s === 1 ? AIM.inward : -AIM.inward; // a leg naturally wraps across the body
    // tanh: a foot close to the lens looks further out than it is.
    return Math.tanh(2 * x) * (AIM.side + AIM.low * clamp(f.thigh, 0, 0.55)) + inward;
  }

  learnStance(t) {
    let w = this.hist.filter((h) => h.t >= t - STILL_WINDOW);
    if (w.length < 4) w = this.hist.slice(-4);       // slow device: look further back instead
    if (w.length < 4 || t - w[0].t < STILL_WINDOW * 0.6) return;
    // Ignore the single worst frame at either end: tracking flickers now and then.
    const spread = (get) => { const v = w.map(get).sort((p, q) => p - q), cut = v.length > 6 ? 1 : 0; return v.at(-1 - cut) - v[cut]; };
    const calm = [0, 1].every((s) => spread((h) => h.foot[s].x) < 0.11 && spread((h) => h.foot[s].r) < 0.12)
      && spread((h) => h.hipX) < 0.16;
    // Both feet on the floor, one in front of the other is fine.
    const reach = [0, 1].map((s) => median(w.map((h) => h.foot[s].drop)));
    const grounded = Math.min(...reach) > TUNE.stand * Math.max(...reach)
      && [0, 1].every((s) => median(w.map((h) => Math.abs(h.foot[s].x))) < 0.4);
    // A player who pauses with the leg drawn back is calm too. Learning that as
    // "rest" would throw off the angle, so a leg folding up keeps the old stance.
    const folded = this.rest && t - this.rest.t < REST_VALID
      && [0, 1].some((s) => reach[s] < this.rest.foot[s].drop - TUNE.fold);
    if (!calm || !grounded || folded) return;
    this.rest = {
      t,
      leg: median(w.map((h) => h.leg)),
      foot: [0, 1].map((s) => Object.fromEntries(['x', 'r', 'z', 'side', 'drop', 'thigh'].map((k) => [k, median(w.map((h) => h.foot[s][k]))]))),
    };
  }
}

export function checkBody(lm) {
  if (!lm) return { ok: false, reason: 'none' };
  const vis = (i) => lm[i].visibility ?? 1;
  if (HIP.some((i) => vis(i) < 0.4)) return { ok: false, reason: 'none' };
  const feet = Math.max(lm[ANKLE[0]].y, lm[ANKLE[1]].y);
  if (feet > 0.985 || ANKLE.some((i) => vis(i) < 0.35)) return { ok: false, reason: 'feet' };
  if (lm[NOSE].y < 0.01) return { ok: false, reason: 'head' };
  const mid = (lm[HIP[0]].x + lm[HIP[1]].x) / 2;
  if (mid < 0.2 || mid > 0.8) return { ok: false, reason: 'side' };
  if (feet - lm[NOSE].y < 0.32) return { ok: false, reason: 'far' };
  return { ok: true, reason: 'ok' };
}
