// Turns a stream of body landmarks into kicks. Pure logic: no DOM, no camera.
//
// The player faces the camera, so a kick mostly travels along the depth axis.
// For each foot we remember where it rests while the player stands still, then
// look for a quick lunge in front of that spot. Which way the foot ends up
// sideways gives the direction, how fast it got there the power, and how far it
// rises above the standing foot the height.

// Thresholds, in leg lengths. Tuned against recorded landmark streams.
export const TUNE = { front: 0.1, lunge: 0.62, reachOut: 0.32, reachTravel: 0.36, loftLift: 0.2, loftTravel: 0.33, loftFront: -0.1, lift: -0.2, squat: 0.86 };

const NOSE = 0, WRIST = [15, 16], HIP = [23, 24], ANKLE = [27, 28];

export const SENSITIVITY = { kid: 1.15, normal: 1, strong: 0.85 };

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const median = (a) => [...a].sort((p, q) => p - q)[a.length >> 1];

const STILL_WINDOW = 330;   // ms of calm needed to learn the standing pose
const REST_VALID = 1800;    // ms a learnt stance stays usable (allows a run-up step)
const SWING_WINDOW = 300;   // ms over which the lunge is measured
const FOLLOW = 90;          // ms we keep watching after the last peak
const FOLLOW_MAX = 260;
const COOLDOWN = 700;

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
    const hipX = (X(HIP[0]) + X(HIP[1])) / 2;
    const hipZ = (world[HIP[0]].z + world[HIP[1]].z) / 2;
    const foot = [0, 1].map((s) => ({
      x: -(X(ANKLE[s]) - hipX) / leg,                 // mirrored: + is the player's right
      r: (Y(ANKLE[1 - s]) - Y(ANKLE[s])) / leg,       // height above the other foot
      z: (world[ANKLE[s]].z - hipZ) / 0.85,           // + is behind the body
        }));
    const now = { t, foot, hipX: hipX / leg, leg };
    this.hist.push(now);
    while (this.hist[0].t < t - 700) this.hist.shift();

    this.learnStance(t);
    this.ready = !!this.rest && t - this.rest.t < REST_VALID && t - this.lastKick > COOLDOWN && this.body.ok;

    if (this.pending) return this.follow(now);
    if (!this.rest || t - this.rest.t > REST_VALID || t - this.lastKick < COOLDOWN) return null;

    const c = this.candidate(now);
    if (c) this.pending = { t0: t, tPeak: t, ...c };
    return null;
  }

  // The foot that currently looks most like it is striking, if any.
  candidate(now) {
    // Squatting or bowing shortens both legs while the feet stay level.
    const level = [0, 1].every((s) => Math.abs(now.foot[s].r - this.rest.foot[s].r) < 0.15);
    if (level && now.leg < this.rest.leg * TUNE.squat) return null;
    const need = 1 / this.sensitivity;
    let best = null;
    for (const s of [0, 1]) {
      const m = this.measure(now, s);
      if (m.lift < TUNE.lift) continue;                  // the other leg is the one in the air
      const lunge = m.front > TUNE.front && m.travel + m.front > TUNE.lunge * need;
      const reach = m.front > 0.02 && m.out > TUNE.reachOut * need && m.travel > TUNE.reachTravel * need;
      const loft = m.lift > TUNE.loftLift && m.front > TUNE.loftFront && m.travel > TUNE.loftTravel * need;
      if (!lunge && !reach && !loft) continue;
      const score = m.travel + m.out * 0.6 + m.lift * 0.5;
      if (!best || score > best.score) best = { s, m, score };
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
    return { front: b.z - f.z, travel, x, r: f.r, lift, out: Math.hypot(x, Math.max(0, lift)) };
  }

  // Keep watching for a moment: the first frames of a swing are the least reliable.
  follow(now) {
    const p = this.pending, c = this.candidate(now);
    if (c && c.score > p.score) {
      if (c.s !== p.s) p.m = c.m;                    // we had been tracking the wrong leg
      p.s = c.s; p.score = c.score; p.tPeak = now.t;
    }
    const m = this.measure(now, p.s);
    p.m.travel = Math.max(p.m.travel, m.travel);
    p.m.r = Math.max(p.m.r, m.r);
    p.m.x = m.x;                                     // where the foot ends up is what aims
    if (now.t - p.tPeak < FOLLOW && now.t - p.t0 < FOLLOW_MAX) return null;
    this.pending = null;
    if (!c && m.front < 0.03 && m.out < 0.2) return null; // it fell back: just a wobble
    this.lastKick = now.t;
    this.rest.t = -Infinity;                         // must stand still again before the next one
    return {
      aim: clamp(p.m.x / 0.54, -1, 1),
      height: clamp((p.m.r + 0.02) / 0.95, 0, 1),
      power: clamp((p.m.travel * this.sensitivity - 0.25) / 0.5, 0, 1),
      foot: p.s === 0 ? 'left' : 'right',
    };
  }

  learnStance(t) {
    let w = this.hist.filter((h) => h.t >= t - STILL_WINDOW);
    if (w.length < 4) w = this.hist.slice(-4);       // slow device: look further back instead
    if (w.length < 4 || t - w[0].t < STILL_WINDOW * 0.6) return;
    const spread = (get) => { const v = w.map(get); return Math.max(...v) - Math.min(...v); };
    const calm = [0, 1].every((s) =>
      spread((h) => h.foot[s].x) < 0.1 && spread((h) => h.foot[s].r) < 0.11 && spread((h) => h.foot[s].z) < 0.24)
      && spread((h) => h.hipX) < 0.16;
    // Both feet on the floor, otherwise a raised leg would be learnt as "rest".
    const grounded = [0, 1].every((s) => median(w.map((h) => h.foot[s].r)) < 0.3 && median(w.map((h) => Math.abs(h.foot[s].x))) < 0.4);
    if (!calm || !grounded) return;
    this.rest = {
      t,
      leg: median(w.map((h) => h.leg)),
      foot: [0, 1].map((s) => Object.fromEntries(['x', 'r', 'z'].map((k) => [k, median(w.map((h) => h.foot[s][k]))]))),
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
