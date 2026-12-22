// Ball flight, goal frame and goalkeeper. Pure logic in metres and seconds.
// The ball starts at the origin, the goal line is at z = -11.

export const GOAL = { z: -11, half: 3.66, height: 2.44, depth: 1.9, post: 0.06 };
export const BALL_R = 0.11;
const G = 9.81;
const KEEPER_Z = GOAL.z + 0.45;

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
const gauss = (rnd) => (rnd() + rnd() + rnd() - 1.5) / 0.5; // roughly unit variance

export const KEEPERS = {
  easy:   { name: '新手', react: 0.24, dive: 0.5, error: 0.7, wrong: 0.32, reach: 2.0 },
  pro:    { name: '職業', react: 0.18, dive: 0.42, error: 0.5, wrong: 0.2, reach: 2.15 },
  legend: { name: '傳奇', react: 0.14, dive: 0.38, error: 0.3, wrong: 0.08, reach: 2.3 },
};

/** Where a kick is heading: the point it would cross on the goal line. */
export function aimPoint({ aim, height, power }, targets = null) {
  // Ordinary kicks stay on frame; only a flat-out kick to the very edge can miss.
  const wild = (v) => Math.max(0, v - 0.9) * power;
  let x = Math.sign(aim) * (Math.pow(Math.abs(aim), 0.9) * 3.4 + wild(Math.abs(aim)) * 5);
  let y = 0.25 + height * 1.9 + wild(height) * 6;
  if (targets) {
    // Target practice is more fun when near misses are nudged in.
    let best = null;
    for (const t of targets) {
      const d = Math.hypot(t.x - x, t.y - y);
      if (d < 1.5 && (!best || d < best.d)) best = { d, t };
    }
    if (best) { x = lerp(x, best.t.x, 0.45); y = lerp(y, best.t.y, 0.45); }
  }
  return { x, y };
}

export function launch(kick, targets) {
  const p = aimPoint(kick, targets);
  const speed = 15 + 17 * Math.pow(kick.power, 0.85);
  const T = Math.hypot(GOAL.z, p.x) / speed;
  const curl = (kick.foot === 'left' ? 1 : -1) * 2.2 * kick.power; // m/s² sideways
  return {
    pos: { x: 0, y: BALL_R, z: 0 },
    vel: {
      x: p.x / T - 0.5 * curl * T,
      y: (Math.max(p.y, BALL_R) - BALL_R + 0.5 * G * T * T) / T,
      z: GOAL.z / T,
    },
    curl, T, aim: p, kmh: Math.round(speed * 3.6),
  };
}

export class Shot {
  /** @param keeper a Keeper or null */
  constructor(kick, { keeper = null, targets = null } = {}) {
    const l = launch(kick, targets);
    Object.assign(this, l);
    this.keeper = keeper;
    this.targets = targets;
    this.t = 0;
    this.result = null;      // 'goal' | 'save' | 'post' | 'miss'
    this.crossed = null;     // where it crossed the goal line
    this.target = null;      // target hit, if any
    this.inNet = false;
    this.hitFrame = false;
    this.touched = false;
    this.events = [];        // things the view and sound react to
    keeper?.react(l);
  }

  step(dt) {
    const { pos: p, vel: v } = this;
    this.t += dt;
    const prevZ = p.z;
    if (!this.touched && !this.inNet && p.z > GOAL.z) v.x += this.curl * dt;
    v.y -= G * dt;
    p.x += v.x * dt; p.y += v.y * dt; p.z += v.z * dt;

    if (p.y < BALL_R) {
      p.y = BALL_R;
      if (v.y < -1.2) this.events.push({ type: 'bounce', v: -v.y });
      v.y = v.y < -0.6 ? -v.y * 0.55 : 0;
      const drag = Math.exp(-1.1 * dt);
      v.x *= drag; v.z *= drag;
    }

    this.keeper?.step(dt);
    if (this.keeper && !this.touched && !this.inNet) this.hitKeeper();
    if (!this.inNet) this.hitWoodwork();

    if (!this.inNet && prevZ > GOAL.z - BALL_R && p.z <= GOAL.z - BALL_R) {
      this.crossed = { x: p.x, y: p.y };
      if (Math.abs(p.x) < GOAL.half && p.y < GOAL.height) {
        this.inNet = true;
        this.result = 'goal';
        if (this.targets) {
          this.target = this.targets.find((t) => Math.hypot(t.x - p.x, t.y - p.y) < t.r + BALL_R) ?? null;
        }
        this.events.push({ type: 'goal' });
      } else this.finish('miss');
    }
    if (this.inNet) this.hitNet();
    else if (p.z < GOAL.z - 5) { p.z = GOAL.z - 5; v.z = Math.abs(v.z) * 0.25; v.x *= 0.5; }

    if (!this.result) {
      const away = this.touched || this.hitFrame;
      if (away && (v.z > -0.5 && p.z > GOAL.z + 0.6)) this.finish(this.touched ? 'save' : 'post');
      else if (this.t > 3.2) this.finish(this.touched ? 'save' : this.hitFrame ? 'post' : 'miss');
    }
  }

  finish(result) {
    if (this.result) return;
    this.result = this.touched && result !== 'goal' ? 'save' : result;
    if (this.hitFrame && result === 'miss') this.result = 'post';
    this.events.push({ type: this.result });
  }

  hitKeeper() {
    const { pos: p, vel: v } = this;
    if (Math.abs(p.z - KEEPER_Z) > 0.3 || v.z > 0) return;
    const c = this.keeper.closest(p.x, p.y);
    if (c.d > BALL_R + c.r) return;
    this.touched = true;
    const nx = (p.x - c.x) / (c.d || 1), ny = (p.y - c.y) / (c.d || 1);
    v.z = Math.abs(v.z) * 0.28;
    v.x = v.x * 0.25 + nx * 3.2;
    v.y = v.y * 0.2 + Math.max(ny, 0) * 2.5 + 0.8;
    p.z = KEEPER_Z + 0.32;
    this.events.push({ type: 'touch' });
  }

  hitWoodwork() {
    const { pos: p, vel: v } = this;
    const reach = BALL_R + GOAL.post, dz = p.z - GOAL.z;
    if (Math.abs(dz) > reach) return;
    const bounce = (nx, ny, nz, depth) => {
      const dot = v.x * nx + v.y * ny + v.z * nz;
      if (dot >= 0) return;
      v.x -= 1.65 * dot * nx; v.y -= 1.65 * dot * ny; v.z -= 1.65 * dot * nz;
      p.x += nx * depth; p.y += ny * depth; p.z += nz * depth;
      this.hitFrame = true;
      this.events.push({ type: 'clang' });
    };
    for (const side of [-1, 1]) {
      const dx = p.x - side * (GOAL.half + GOAL.post), d = Math.hypot(dx, dz);
      if (p.y < GOAL.height + 0.1 && d < reach) bounce(dx / d, 0, dz / d, reach - d);
    }
    const dy = p.y - (GOAL.height + GOAL.post), d = Math.hypot(dy, dz);
    if (Math.abs(p.x) < GOAL.half + 0.1 && d < reach) bounce(0, dy / d, dz / d, reach - d);
  }

  hitNet() {
    const { pos: p, vel: v } = this;
    const back = GOAL.z - GOAL.depth + BALL_R + p.y * 0.35;
    if (p.z < back) {
      if (v.z < -2) this.events.push({ type: 'net', x: p.x, y: p.y, v: -v.z });
      p.z = back; v.z = Math.abs(v.z) * 0.07; v.x *= 0.3; v.y *= 0.4;
    }
    const w = GOAL.half - BALL_R;
    if (Math.abs(p.x) > w) { p.x = Math.sign(p.x) * w; v.x *= -0.15; }
    if (p.y > GOAL.height - BALL_R) { p.y = GOAL.height - BALL_R; v.y = Math.min(0, v.y); }
    if (p.z > GOAL.z - 0.3 && v.z > 0) v.z = 0;
  }
}

/** A keeper is a leaning line from the feet to the fingertips. */
export class Keeper {
  constructor(level = 'easy', rnd = Math.random) {
    this.level = KEEPERS[level];
    this.rnd = rnd;
    this.reset();
  }

  reset() {
    this.t = 0;
    this.plan = null;
    this.pose = { x: 0, y: 0, lean: 0, arms: 0, crouch: 0 };
  }

  react(shot) {
    const L = this.level, r = this.rnd;
    let x = shot.aim.x + gauss(r) * L.error * 0.6;
    let y = clamp(shot.aim.y + gauss(r) * L.error * 0.4, 0.2, 2.5);
    if (r() < L.wrong) x = Math.abs(shot.aim.x) < 0.8 ? (r() < 0.5 ? -1 : 1) * 2.2 : -x * 0.8;
    const side = Math.sign(x) || 1, far = clamp(Math.abs(x), 0, 3.5);
    let lean, base, lift = 0, crouch = 0;
    if (far < 0.75) {
      lean = side * 0.08; base = x; crouch = y < 0.9 ? 1 : 0;
    } else {
      const low = 1 - clamp((y - 0.3) / 1.8, 0, 1);
      lean = side * lerp(0.7, 1.45, clamp(0.25 + (far - 0.75) / 3.2 + low * 0.45, 0, 1));
      const hand = L.reach;
      base = side * clamp(far - hand * Math.sin(Math.abs(lean)), -0.1, 1.5);
      lift = clamp(y - hand * Math.cos(lean), 0.12, 0.75);
    }
    this.t = 0;
    this.plan = { lean, base, lift, crouch };
  }

  step(dt) {
    if (!this.plan) return;
    this.t += dt;
    const { react, dive } = this.level, p = this.plan;
    const k = smooth((this.t - react) / dive);
    const after = Math.max(0, this.t - react - dive);
    const fall = Math.abs(p.lean) > 0.3 ? smooth(after / 0.4) : 0;
    this.pose = {
      x: p.base * k,
      y: lerp(p.lift * k, 0.16, fall),
      lean: lerp(p.lean * k, Math.sign(p.lean) * 1.5, fall),
      arms: k,
      crouch: p.crouch * k,
    };
  }

  // Closest point of the body to (x, y), with the body's half-width there.
  closest(x, y) {
    const { x: bx, y: by, lean, arms, crouch } = this.pose;
    const len = lerp(1.75, this.level.reach, arms) * (1 - 0.45 * crouch);
    const dx = Math.sin(lean), dy = Math.cos(lean);
    const s = clamp((x - bx) * dx + (y - by) * dy, 0, len);
    const cx = bx + dx * s, cy = by + dy * s;
    return { x: cx, y: cy, d: Math.hypot(x - cx, y - cy), r: s < 1.5 ? 0.24 : 0.19 };
  }
}
