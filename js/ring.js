// The boxing ring, the opponent, and the player's own gloves.
import * as T from '../vendor/three.min.js';

const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));
const mat = (color, roughness = 0.6) => new T.MeshStandardMaterial({ color, roughness });
const mesh = (parent, geo, m, x, y, z) => { const o = new T.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = true; parent.add(o); return o; };

const FOE_Z = -2.35;
const WAY = { left: -1, right: 1 }; // the player's side = screen side

export class Ring {
  constructor(scene) {
    this.group = new T.Group();
    this.group.visible = false;
    scene.add(this.group);
    this.time = 0;
    this.buildRing();
    this.buildFoe();
    this.buildGloves();
    this.buildStars();
    this.reset();
  }

  buildRing() {
    const floor = mesh(this.group, new T.BoxGeometry(7.4, 0.12, 6.4), mat('#e9e1cd', 0.9), 0, 0.06, -1.9);
    floor.receiveShadow = true;
    mesh(this.group, new T.BoxGeometry(7.6, 0.1, 6.6), mat('#14241c'), 0, 0.03, -1.9);
    const ropes = ['#ff4b2b', '#f6f1e3', '#ffd21f'];
    for (const x of [-3.4, 3.4]) {
      mesh(this.group, new T.CylinderGeometry(0.07, 0.07, 1.5, 12), mat('#2b3140'), x, 0.8, -4.8);
      for (let i = 0; i < 3; i++) mesh(this.group, new T.CylinderGeometry(0.024, 0.024, 6, 8), mat(ropes[i]), x, 0.62 + i * 0.38, -1.8).rotation.x = Math.PI / 2;
      mesh(this.group, new T.BoxGeometry(0.2, 1.05, 0.2), mat(x < 0 ? '#ff4b2b' : '#2f6fd6'), x * 0.97, 0.98, -4.7);
    }
    for (let i = 0; i < 3; i++) mesh(this.group, new T.CylinderGeometry(0.024, 0.024, 6.8, 8), mat(ropes[i]), 0, 0.62 + i * 0.38, -4.8).rotation.z = Math.PI / 2;
  }

  buildFoe() {
    const vest = mat('#2f6fd6', 0.7), shorts = mat('#14241c', 0.7), skin = mat('#e0ab7d', 0.7), glove = mat('#2456b8', 0.35), white = mat('#f6f1e3');
    const f = this.foe = new T.Group();
    f.position.set(0, 0.12, FOE_Z);
    this.group.add(f);
    const b = this.body = new T.Group(); // leans and sways from the hips
    b.position.y = 0.92;
    f.add(b);
    mesh(b, new T.CapsuleGeometry(0.21, 0.32, 6, 16), vest, 0, 0.3, 0).scale.set(1.18, 1, 0.8);
    mesh(b, new T.CapsuleGeometry(0.2, 0.1, 6, 16), shorts, 0, -0.04, 0).scale.set(1.08, 1, 0.85);
    mesh(b, new T.CylinderGeometry(0.212, 0.212, 0.07, 20), white, 0, 0.07, 0).scale.set(1.12, 1, 0.85);
    mesh(b, new T.CylinderGeometry(0.075, 0.085, 0.14, 12), skin, 0, 0.66, 0);
    this.legs = [-1, 1].map((s) => {
      const g = new T.Group(); g.position.set(s * 0.13, 0.9, 0); g.rotation.z = s * 0.14; f.add(g);
      mesh(g, new T.CapsuleGeometry(0.1, 0.24, 4, 12), shorts, 0, -0.16, 0);
      mesh(g, new T.CapsuleGeometry(0.075, 0.3, 4, 12), skin, 0, -0.52, 0);
      mesh(g, new T.CapsuleGeometry(0.08, 0.1, 4, 12), white, 0, -0.74, 0);
      mesh(g, new T.BoxGeometry(0.13, 0.09, 0.27), white, 0, -0.85, 0.05);
      return g;
    });

    // Head on a spring neck, so a hit bobbles it.
    this.head = new T.Group(); this.head.position.set(0, 0.7, 0); b.add(this.head);
    this.plainHead = new T.Group(); this.head.add(this.plainHead);
    const dark = mat('#2a1a14');
    mesh(this.plainHead, new T.SphereGeometry(0.165, 24, 20), skin, 0, 0.16, 0);
    mesh(this.plainHead, new T.SphereGeometry(0.182, 24, 14, 0, 7, 0, 1.2), glove, 0, 0.18, -0.012);
    for (const s of [-1, 1]) {
      mesh(this.plainHead, new T.SphereGeometry(0.06, 14, 12), glove, s * 0.16, 0.13, 0.01).scale.set(0.6, 1.3, 1.1);
      mesh(this.plainHead, new T.SphereGeometry(0.021, 10, 10), dark, s * 0.058, 0.175, 0.153);
      const brow = mesh(this.plainHead, new T.BoxGeometry(0.066, 0.014, 0.02), dark, s * 0.06, 0.218, 0.152); brow.rotation.z = s * 0.3;
    }
    mesh(this.plainHead, new T.BoxGeometry(0.07, 0.012, 0.02), dark, 0, 0.085, 0.147);

    // Arms: two segments that reach for a target.
    this.arms = [-1, 1].map((s) => ({
      s, at: new T.Vector3(), to: new T.Vector3(),
      upper: mesh(b, new T.CapsuleGeometry(0.062, 0.18, 4, 12), skin, 0, 0, 0),
      fore: mesh(b, new T.CapsuleGeometry(0.055, 0.18, 4, 12), skin, 0, 0, 0),
      glove: mesh(b, new T.SphereGeometry(0.125, 20, 16), glove, 0, 0, 0),
      cuff: mesh(b, new T.CylinderGeometry(0.075, 0.08, 0.07, 14), white, 0, 0, 0),
    }));
  }

  buildGloves() {
    const red = mat('#ff4b2b', 0.35), white = mat('#f6f1e3');
    this.mine = [-1, 1].map((s) => {
      const g = new T.Group();
      mesh(g, new T.SphereGeometry(0.1, 20, 16), red, 0, 0, 0).scale.set(1, 0.95, 1.2);
      mesh(g, new T.SphereGeometry(0.045, 14, 10), red, -s * 0.085, 0.02, 0.02).scale.set(0.8, 0.9, 1.5);
      const cuff = mesh(g, new T.CylinderGeometry(0.066, 0.075, 0.12, 16), white, 0, 0, 0.14); cuff.rotation.x = Math.PI / 2;
      g.traverse((o) => { o.castShadow = false; });
      this.group.add(g);
      return { s, g, out: 0, at: new T.Vector3(s * 0.3, 1.1, 0) };
    });
  }

  // Comic stars where a punch lands, and circling a floored opponent.
  buildStars() {
    const p = new T.Shape();
    for (let i = 0; i < 10; i++) { const r = i % 2 ? 0.042 : 0.1, a = (i / 10) * Math.PI * 2 + Math.PI / 2; p[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r); }
    const geo = new T.ShapeGeometry(p);
    this.stars = Array.from({ length: 14 }, (_, i) => {
      const m = new T.Mesh(geo, new T.MeshBasicMaterial({ color: i % 3 ? '#ffd21f' : '#ffffff', transparent: true, side: T.DoubleSide, toneMapped: false, depthTest: false }));
      m.visible = false; m.renderOrder = 5; this.group.add(m);
      return { m, v: new T.Vector3(), life: 0 };
    });
    this.nextStar = 0;
  }

  setFace(face) {
    if (this.face) { this.head.remove(this.face); this.face = null; }
    this.plainHead.visible = !face;
    if (face) { this.face = face; face.position.set(0, 0.2, 0.13); this.head.add(face); }
  }

  reset() {
    this.sway = 0; this.fall = 0; this.down = false;
    this.nod = new T.Vector2(); this.nodV = new T.Vector2();
    this.flinch = 0; this.lean = 0; this.kick = 0; this.camHurt = 0; this.guard = false;
    for (const s of this.stars) { s.life = 0; s.m.visible = false; }
    for (const m of this.mine) m.out = 0;
  }

  /** The player's punch. */
  swing(side, landed, power) {
    const w = WAY[side];
    this.mine[w < 0 ? 0 : 1].out = 1;
    if (!landed) return;
    this.nodV.x -= 5 + 5 * power;      // back
    this.nodV.y -= w * (5 + 6 * power); // and away from the fist
    this.flinch = 1;
    const at = new T.Vector3(w * 0.12, 1.85, FOE_Z + 0.35);
    for (let i = 0; i < 4 + Math.round(power * 3); i++) {
      const s = this.stars[this.nextStar++ % this.stars.length], a = Math.random() * 7;
      s.m.position.copy(at); s.life = 0.55; s.m.visible = true;
      s.v.set(Math.cos(a) * 1.9, Math.sin(a) * 1.9 + 0.5, 0.4);
      s.m.scale.setScalar(0.7 + Math.random() * 0.8);
    }
  }

  hurt(side) { this.camHurt = 1; this.kick = WAY[side]; }

  update(dt, camera, fight, me) {
    this.time += dt;
    const t = this.time, idle = !fight || fight.state === 'idle';
    const state = fight?.result ? 'over' : fight?.state ?? 'idle';
    this.down = fight?.result === 'ko';
    this.fall = damp(this.fall, this.down ? 1 : 0, 5, dt);
    this.flinch = damp(this.flinch, 0, 7, dt);

    // Opponent's body
    const bob = Math.abs(Math.sin(t * 4.2)) * 0.035 * (1 - this.fall);
    const tell = state === 'tell' ? Math.min(1, fight.t / 0.22) : 0;
    const hit = state === 'strike' ? Math.min(1, fight.t / 0.12) : state === 'open' ? Math.max(0, 1 - fight.t / 0.28) : 0;
    const w = fight?.side ? WAY[fight.side] : 0;
    this.sway = damp(this.sway, idle ? Math.sin(t * 1.3) * 0.16 : 0, 4, dt);
    this.foe.position.set(this.sway, 0.12 + bob - 0.62 * this.fall, FOE_Z - this.flinch * 0.12 + hit * 0.35 - this.fall * 0.5);
    this.body.rotation.set(-0.22 * this.flinch + 0.1 * tell + 0.12 * hit - 0.3 * this.fall, w * (0.45 * tell - 0.35 * hit), w * 0.12 * tell);
    this.legs.forEach((l, i) => { l.rotation.x = -1.35 * this.fall + (i ? 0.12 : -0.18) * (1 - this.fall); });

    // Head: a damped spring
    this.nodV.x += (-this.nod.x * 190 - this.nodV.x * 11) * dt;
    this.nodV.y += (-this.nod.y * 190 - this.nodV.y * 11) * dt;
    this.nod.addScaledVector(this.nodV, dt);
    this.head.rotation.set(this.nod.x * 0.8, 0, this.nod.y * 0.9 + Math.sin(t * 2.1) * 0.04 + this.fall * Math.sin(t * 2.4) * 0.12);

    // Opponent's arms
    const cover = !!fight?.covering && idle;
    for (const a of this.arms) {
      const mine = w === a.s;
      if (this.fall > 0.3) a.to.set(a.s * 0.42, -0.1, 0.18);
      else if (state === 'over') a.to.set(a.s * 0.4, 1.12 + Math.sin(t * 6 + a.s) * 0.05, 0.1);
      else if (mine && tell) a.to.set(a.s * 0.5, 0.72 + Math.sin(t * 34) * 0.012, -0.12);
      else if (mine && hit > 0.4) a.to.set(a.s * 0.06, 0.72, 1.0);
      else if (cover) a.to.set(a.s * 0.115, 0.8, 0.33);
      else if (state === 'open') a.to.set(a.s * 0.36, 0.28, 0.24);
      else a.to.set(a.s * 0.3, 0.52 + Math.sin(t * 4.2 + a.s) * 0.025, 0.32);
      a.at.lerp(a.to, 1 - Math.exp(-(mine && hit > 0.4 ? 34 : 13) * dt));
      this.poseArm(a);
    }

    // The player's view and gloves
    const punching = this.mine.some((m) => m.out > 0.25);
    this.lean = damp(this.lean, me.lean, 12, dt);
    this.camHurt = damp(this.camHurt, 0, 5, dt);
    camera.position.set(this.lean * 0.42 - this.kick * 0.07 * this.camHurt, 1.68 - Math.abs(this.lean) * 0.12 + Math.sin(t * 2) * 0.008, 0.12 + this.camHurt * 0.12);
    camera.lookAt(this.lean * 0.12, 1.5 - 0.35 * this.fall, FOE_Z);
    camera.rotation.z -= this.lean * 0.1 + this.kick * this.camHurt * 0.09;
    for (const m of this.mine) {
      m.out = damp(m.out, 0, m.out > 0.55 ? 5.5 : 9, dt);
      const o = Math.min(1, m.out * 1.35), up = me.guard && !punching;
      const goal = new T.Vector3(
        T.MathUtils.lerp(m.s * (up ? 0.2 : 0.33), m.s * 0.07, o),
        T.MathUtils.lerp(up ? -0.13 : -0.3, 0.17, o) + Math.sin(t * 4 + m.s) * 0.006,
        T.MathUtils.lerp(up ? -0.62 : -0.72, -1.75, o));
      m.at.lerp(goal, 1 - Math.exp(-28 * dt));
      m.g.position.copy(m.at).applyEuler(camera.rotation).add(camera.position);
      m.g.quaternion.copy(camera.quaternion);
      m.g.rotateX(up ? 0.9 : 0.25 * (1 - o)); m.g.rotateY(m.s * 0.25 * (1 - o));
    }

    // Stars
    this.stars.forEach((s, i) => {
      if (this.down && this.fall > 0.7) {
        const on = i < 5, a = t * 2.6 + (i / 5) * Math.PI * 2;
        s.m.visible = on;
        if (on) { this.head.getWorldPosition(s.m.position); s.m.position.add(new T.Vector3(Math.cos(a) * 0.32, 0.5 + Math.sin(a) * 0.05, Math.sin(a) * 0.2)); s.m.scale.setScalar(0.62); s.m.rotation.z = a; s.m.material.opacity = 1; }
        return;
      }
      if (!s.m.visible) return;
      s.life -= dt;
      s.m.position.addScaledVector(s.v, dt);
      s.v.multiplyScalar(Math.exp(-3 * dt));
      s.m.rotation.z += dt * 5;
      s.m.material.opacity = Math.min(1, Math.max(0, s.life / 0.25));
      if (s.life <= 0) s.m.visible = false;
    });
  }

  poseArm(a) {
    const from = new T.Vector3(a.s * 0.27, 0.5, 0), L1 = 0.29, L2 = 0.28;
    const d = a.at.clone().sub(from), full = d.length(), len = Math.min(full, 1.1);
    d.normalize();
    // Out of reach: stretch, cartoon style.
    const k = Math.max(1, len / (L1 + L2 - 0.01)), l1 = L1 * k, l2 = L2 * k;
    const x = (l1 * l1 - l2 * l2 + len * len) / (2 * len), h = Math.sqrt(Math.max(0, l1 * l1 - x * x));
    const pole = new T.Vector3(a.s * 0.7, -1, -0.1); pole.addScaledVector(d, -pole.dot(d)).normalize();
    const elbow = from.clone().addScaledVector(d, x).addScaledVector(pole, h), end = from.clone().addScaledVector(d, len);
    const span = (m, p, q, rest) => {
      m.position.copy(p).add(q).multiplyScalar(0.5);
      const v = q.clone().sub(p); m.scale.y = v.length() / rest;
      m.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), v.normalize());
    };
    span(a.upper, from, elbow, 0.29); span(a.fore, elbow, end, 0.29);
    a.cuff.position.copy(end); a.cuff.quaternion.copy(a.fore.quaternion);
    a.glove.position.copy(end).addScaledVector(end.clone().sub(elbow).normalize(), 0.1);
  }
}
