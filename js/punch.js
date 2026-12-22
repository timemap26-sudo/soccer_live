// Turns a stream of body landmarks into boxing moves. Pure logic: no DOM, no camera.
//
// A straight punch goes towards the lens, where one camera sees depth poorly.
// What it does see: one fist suddenly travels while the other stays home, and
// the elbow swings up behind it. So a punch is a burst of both, measured against
// the shoulders and in shoulder widths, that starts from a raised fist. The fist then has to come
// home before it can score again, so pulling it back is not a second punch.

// Tuned against recorded landmark streams.
export const PUNCH = {
  window: 130,   // ms over which the burst is measured
  path: 0.9,     // travel within that window, shoulder widths (picture + reach)
  lead: 2.2,     // how much more than the other fist
  reach: 0.6,    // weight of the arm straightening, which is what a jab shows
  elbow: 3,      // weight of the elbow coming up, the clearest sign of a jab
  rest: 240,     // ms before the same fist can score again
  home: 0.25,    // how near its starting place counts as back home
  calm: 0.2,     // or: how little travel counts as having settled somewhere new
  up: 0.5,       // a fist higher than this (shoulder widths under the shoulders) is raised
  gap: 170,      // ms between punches of different fists
  low: 1.25,     // below this (shoulder widths under the shoulders) hands are down
};

const SHOULDER = [12, 11], ELBOW = [14, 13], WRIST = [16, 15], HIP = [24, 23]; // [right, left]
const median = (a) => [...a].sort((p, q) => p - q)[a.length >> 1];
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

export class PunchDetector {
  constructor(sensitivity = 1) { this.sensitivity = sensitivity; this.reset(); }

  reset() {
    this.hist = [];
    this.window = PUNCH.window;
    this.last = [-1e9, -1e9];
    this.since = [0, 0];     // travel counts from here on
    this.home = [null, null]; // set while a fist is out, until it is back
    this.body = { ok: false, reason: 'none' };
    this.guard = false;
    this.lean = 0;          // -1..1, + = the player's right = screen right
    this.centre = null;     // where the head is when standing upright
    this.handsUp = false;
    this.ready = false;
    this.upSince = 0;
  }

  /** Feed one frame. Returns a punch {side:'left'|'right', power} or null. */
  update(t, lm, world, aspect = 4 / 3) {
    this.body = this.checkBody(lm);
    if (!lm || !world || !this.body.ok) {
      // Ride out a blink of the tracker.
      if (this.hist.length && t - this.hist.at(-1).t < 220) { this.body = { ok: true, reason: '' }; return null; }
      this.guard = this.handsUp = this.ready = false;
      this.lean = 0;
      this.hist = this.hist.filter((h) => t - h.t < 300);
      return null;
    }
    const f = this.sample(t, lm, world, aspect);
    this.hist.push(f);
    // A slow device needs a longer window to see the same burst.
    const gaps = this.hist.slice(-8).map((h, i, a) => (i ? h.t - a[i - 1].t : 33));
    this.window = Math.max(PUNCH.window, Math.min(260, 3.2 * median(gaps)));
    while (t - this.hist[0].t > 1200) this.hist.shift();
    this.pose(t, f);
    return this.punch(t, f);
  }

  checkBody(lm) {
    if (!lm) return { ok: false, reason: 'none' };
    const seen = (i) => (lm[i].visibility ?? 1) > 0.5 && lm[i].y > -0.02 && lm[i].y < 1.02 && lm[i].x > -0.02 && lm[i].x < 1.02;
    if (!seen(0)) return { ok: false, reason: 'head' };
    if (!SHOULDER.every(seen)) return { ok: false, reason: 'side' };
    const w = Math.abs(lm[11].x - lm[12].x);
    if (w > 0.42) return { ok: false, reason: 'near' };
    if (w < 0.045) return { ok: false, reason: 'far' };
    if (HIP.every((i) => lm[i].y > 1.12)) return { ok: false, reason: 'near' };
    return { ok: true, reason: '' };
  }

  sample(t, lm, world, aspect) {
    // The model sometimes thinks it sees a back and swaps left and right. The
    // player always faces the screen, so the right shoulder is on the left.
    const swap = lm[12].x > lm[11].x;
    const at = (ids, s) => ids[swap ? 1 - s : s];
    const raw = Math.hypot((lm[11].x - lm[12].x) * aspect, lm[11].y - lm[12].y);
    const width = median([...this.hist.slice(-14).map((h) => h.raw), raw]);
    const mx = (lm[11].x + lm[12].x) / 2, my = (lm[11].y + lm[12].y) / 2;
    const fists = [0, 1].map((s) => {
      const p = lm[at(WRIST, s)], a = world[at(SHOULDER, s)], b = world[at(ELBOW, s)], c = world[at(WRIST, s)];
      const e = lm[at(ELBOW, s)];
      const d = (u, v) => Math.hypot(u.x - v.x, u.y - v.y, u.z - v.z);
      return {
        x: ((mx - p.x) * aspect) / width, // mirrored: + = the player's right
        y: (p.y - my) / width,            // + = below the shoulders
        elbow: (e.y - my) / width,
        reach: d(a, c) / (d(a, b) + d(b, c) || 1),
      };
    });
    const hx = (lm[23].x + lm[24].x) / 2;
    // A frame whose shoulders collapse or jump is a tracking slip, not a move.
    const slip = raw < width * 0.6 || raw > width * 1.6;
    return { t, raw, width, swap, slip, fists, head: { x: lm[0].x, y: lm[0].y }, noseY: (lm[0].y - my) / width, tilt: ((hx - lm[0].x) * aspect) / width };
  }

  pose(t, f) {
    const w = this.hist.filter((h) => t - h.t <= 170 && !h.slip);
    if (w.length < 2) return;
    const m = (fn) => median(w.map(fn));
    const up = [0, 1].map((s) => m((h) => h.fists[s].y));
    const x = [0, 1].map((s) => m((h) => Math.abs(h.fists[s].x)));
    this.guard = up.every((y) => y < 0.45 && y > -1.6) && x.every((v) => v < 1.15);
    const above = up.every((y) => y < m((h) => h.noseY) - 0.45);
    if (!above) this.upSince = 0; else this.upSince ||= t;
    this.handsUp = above;
    if (above) this.guard = false;
    const tilt = m((h) => h.tilt);
    // The upright pose drifts slowly, so standing askew does not count as a dodge.
    this.centre = this.centre === null ? tilt : this.centre + (tilt - this.centre) * (Math.abs(tilt - this.centre) < 0.2 ? 0.04 : 0.008);
    this.lean = clamp((tilt - this.centre) / 0.45, -1, 1);
    this.ready = this.body.ok && this.guard;
  }

  /** How far each fist travelled lately. */
  travel(t, s, since = 0) {
    const w = this.hist.filter((h) => t - h.t <= this.window && h.t >= since && !h.slip);
    let path = 0, peak = 0;
    for (let i = 1; i < w.length; i++) {
      const a = w[i - 1].fists[s], b = w[i].fists[s];
      let d = Math.hypot(b.x - a.x, b.y - a.y, (b.reach - a.reach) * PUNCH.reach);
      if (w[i].swap !== w[i - 1].swap) d *= 0.3; // the labels flipped, the fists did not fly
      d = Math.min(d, 0.9);
      path += d;
      peak = Math.max(peak, (d / Math.max(12, w[i].t - w[i - 1].t)) * 1000);
    }
    const rise = w.length > 1 ? Math.max(0, Math.max(w[0].fists[s].elbow, w[1].fists[s].elbow) - w.at(-1).fists[s].elbow) : 0;
    return { path: path + PUNCH.elbow * rise, peak };
  }

  /** Where the fist was held just before now. */
  held(t, s) {
    const w = this.hist.filter((h) => t - h.t >= 100 && t - h.t <= 450 && !h.slip);
    return w.length ? { x: median(w.map((h) => h.fists[s].x)), y: median(w.map((h) => h.fists[s].y)) } : null;
  }

  comeHome(t, f) {
    for (const s of [0, 1]) {
      const h = this.home[s];
      if (!h || f.slip || t - this.last[s] < 100) continue;
      const back = Math.hypot(f.fists[s].x - h.x, f.fists[s].y - h.y) < PUNCH.home && t - this.last[s] >= PUNCH.rest * 0.7;
      if (back || (t - this.last[s] > this.window && this.travel(t, s).path < PUNCH.calm)) { this.home[s] = null; this.since[s] = t; }
    }
  }

  punch(t, f) {
    this.comeHome(t, f);
    if (f.slip || this.hist.length < 4 || this.handsUp) return null;
    const go = [0, 1].map((s) => this.travel(t, s, this.since[s]));
    const s = go[0].path > go[1].path && !this.home[0] || this.home[1] ? 0 : 1, me = go[s], other = go[1 - s];
    if (this.home[s]) return null;
    if (me.path * this.sensitivity < PUNCH.path || me.path < (this.home[1 - s] ? 0 : other.path) * PUNCH.lead) return null;
    // Raising, dropping or swinging the hands is not a punch.
    const from = this.held(t, s);
    if (!from || from.y > PUNCH.up || f.fists[s].y > PUNCH.low) return null;
    if (t - this.last[s] < PUNCH.rest || t - this.last[1 - s] < PUNCH.gap) return null;
    this.last[s] = t;
    this.home[s] = from;
    return { side: s === 0 ? 'right' : 'left', power: clamp((me.peak * this.sensitivity - 3) / 12, 0, 1) };
  }
}
