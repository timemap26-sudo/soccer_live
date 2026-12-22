import * as T from '../vendor/three.min.js';
import { GOAL, BALL_R } from './physics.js';
import { Ring } from './ring.js';

const rand = (a, b) => a + Math.random() * (b - a);
const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));

function canvasTexture(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new T.CanvasTexture(c);
  t.colorSpace = T.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

export class Stadium {
  constructor(canvas) {
    this.renderer = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.toneMapping = T.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.scene = new T.Scene();
    this.scene.fog = new T.Fog(0x7a4a5c, 34, 90);
    this.camera = new T.PerspectiveCamera(38, 1, 0.1, 200);
    this.time = 0;
    this.shake = 0;
    this.follow = 0;       // 0 = behind the ball, 1 = pushed towards the goal
    this.followTo = 0;
    this.hype = { value: 0.12 };
    this.clock = { value: 0 };

    this.buildSky();
    this.buildLights();
    this.buildPitch();
    this.buildStands();
    this.buildGoal();
    this.buildScreen();
    this.buildBall();
    this.buildKeeper();
    this.buildConfetti();
    this.ring3d = new Ring(this.scene);
    this.boxing = false;
    this.face = null;
    this.targets = [];
    this.resize();
  }

  resize() {
    const w = innerWidth, h = innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    // Keep the whole goal in view on tall screens.
    const need = 2 * Math.atan(5.4 / 17.6);
    const vertical = 2 * Math.atan(Math.tan(need / 2) / this.camera.aspect);
    this.camera.fov = this.boxing ? Math.max(48, Math.min(66, 58 / this.camera.aspect)) : Math.max(39, T.MathUtils.radToDeg(vertical));
    this.camera.updateProjectionMatrix();
    this.frameBeside(this.panel);
  }

  /** Re-centre the view in what is left of the window beside a panel. */
  frameBeside(panel) {
    this.panel = panel;
    const w = innerWidth, h = innerHeight;
    if (!panel) { this.camera.clearViewOffset(); return; }
    const r = panel.getBoundingClientRect();
    if (r.width < w * 0.7) this.camera.setViewOffset(w, h, -r.right / 2, 0, w, h);
    // On tall screens the panel sits below: keep the opponent's face in the gap above it.
    else this.camera.setViewOffset(w, h, 0, this.boxing ? Math.max(0, h * 0.36 - r.top * 0.52) : (h - r.top) * 0.7, w, h);
  }

  // ---------- set dressing ----------

  buildSky() {
    const tex = canvasTexture(4, 512, (g, w, h) => {
      const s = g.createLinearGradient(0, 0, 0, h);
      s.addColorStop(0, '#141a45'); s.addColorStop(0.28, '#39306e');
      s.addColorStop(0.4, '#a04a6b'); s.addColorStop(0.48, '#f08a55'); s.addColorStop(0.54, '#ffc37a');
      s.addColorStop(1, '#ffc37a');
      g.fillStyle = s; g.fillRect(0, 0, w, h);
    });
    const sky = new T.Mesh(new T.SphereGeometry(120, 24, 24), new T.MeshBasicMaterial({ map: tex, side: T.BackSide, fog: false, toneMapped: false }));
    this.scene.add(sky);
  }

  buildLights() {
    this.scene.add(new T.HemisphereLight(0xcfd8ff, 0x3c6a35, 1.5));
    const key = new T.DirectionalLight(0xfff1d6, 2.6);
    key.position.set(-7, 14, 4);
    key.target.position.set(0, 0, -7);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    Object.assign(key.shadow.camera, { left: -8, right: 8, top: 10, bottom: -8, near: 1, far: 34 });
    key.shadow.bias = -0.0008;
    this.scene.add(key, key.target);
    const warm = new T.DirectionalLight(0xff9a5c, 0.9);
    warm.position.set(6, 5, -20);
    this.scene.add(warm);
  }

  buildPitch() {
    const S = 60, N = 2048, px = (m) => (m / S) * N;
    const tex = canvasTexture(N, N, (g) => {
      // Canvas x = world x, canvas y = world z, centred on z = -11.
      for (let i = 0; i < 20; i++) {
        g.fillStyle = i % 2 ? '#2f8a3c' : '#277a34';
        g.fillRect(0, px(i * 3), N, px(3) + 1);
      }
      for (let i = 0; i < 60000; i++) {
        g.fillStyle = Math.random() < 0.5 ? 'rgba(10,50,15,.16)' : 'rgba(190,235,130,.09)';
        g.fillRect(Math.random() * N, Math.random() * N, 1.5, rand(2, 6));
      }
      const X = (x) => N / 2 + px(x), Z = (z) => N / 2 + px(z - GOAL.z);
      g.strokeStyle = g.fillStyle = 'rgba(248,250,240,.93)';
      g.lineWidth = px(0.12);
      const line = (x1, z1, x2, z2) => { g.beginPath(); g.moveTo(X(x1), Z(z1)); g.lineTo(X(x2), Z(z2)); g.stroke(); };
      line(-30, GOAL.z, 30, GOAL.z);
      for (const [w, d] of [[9.16, 5.5], [20.16, 16.5]]) {
        line(-w, GOAL.z, -w, GOAL.z + d); line(w, GOAL.z, w, GOAL.z + d); line(-w, GOAL.z + d, w, GOAL.z + d);
      }
      g.beginPath(); g.arc(X(0), Z(0), px(0.13), 0, 7); g.fill();
    });
    const pitch = new T.Mesh(new T.PlaneGeometry(S, S), new T.MeshStandardMaterial({ map: tex, roughness: 0.95 }));
    pitch.rotation.x = -Math.PI / 2;
    pitch.position.z = GOAL.z;
    pitch.receiveShadow = true;
    this.scene.add(pitch);

    const boards = canvasTexture(2048, 96, (g, w, h) => {
      const words = ['隔空射門', 'KICK THE AIR', '站穩　瞄準　踢', 'SOCCER LIVE'];
      const bg = ['#ff4b2b', '#f6f1e3', '#14241c', '#ffd21f'], fg = ['#fff', '#14241c', '#ffd21f', '#14241c'];
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.font = '900 56px "PingFang TC","Noto Sans TC",sans-serif';
      words.forEach((t, i) => {
        g.fillStyle = bg[i]; g.fillRect((i * w) / 4, 0, w / 4, h);
        g.fillStyle = fg[i]; g.fillText(t, ((i + 0.5) * w) / 4, h / 2 + 4, w / 4 - 40);
      });
    });
    const board = new T.Mesh(new T.BoxGeometry(34, 0.95, 0.15), new T.MeshBasicMaterial({ map: boards }));
    board.position.set(0, 0.48, GOAL.z - 5.4);
    this.scene.add(board);
  }

  buildStands() {
    const rows = 13, stepZ = 0.95, stepY = 0.5, z0 = GOAL.z - 7.5, width = 46;
    const concrete = new T.MeshStandardMaterial({ color: 0x3a3550, roughness: 1 });
    const seats = [];
    for (let r = 0; r < rows; r++) {
      const y = 1.0 + r * stepY, z = z0 - r * stepZ;
      const step = new T.Mesh(new T.BoxGeometry(width, 0.5, stepZ), concrete);
      step.position.set(0, y - 0.25, z);
      this.scene.add(step);
      for (let x = -width / 2 + 0.4; x < width / 2; x += 0.62) {
        if (Math.random() < 0.9) seats.push([x + rand(-0.1, 0.1), y, z + rand(-0.1, 0.1)]);
      }
    }
    const jump = (m) => {
      m.onBeforeCompile = (s) => {
        s.uniforms.uTime = this.clock; s.uniforms.uHype = this.hype;
        s.vertexShader = s.vertexShader
          .replace('#include <common>', '#include <common>\nuniform float uTime; uniform float uHype;')
          .replace('#include <begin_vertex>', `#include <begin_vertex>
            float ph = instanceMatrix[3].x * 2.7 + instanceMatrix[3].z * 5.1;
            transformed.y += abs(sin(uTime * (5.0 + fract(ph) * 2.5) + ph)) * uHype * 0.55;`);
      };
      return m;
    };
    const body = new T.InstancedMesh(new T.CapsuleGeometry(0.2, 0.36, 2, 6).translate(0, 0.38, 0), jump(new T.MeshLambertMaterial()), seats.length);
    const head = new T.InstancedMesh(new T.SphereGeometry(0.135, 7, 6).translate(0, 0.9, 0), jump(new T.MeshLambertMaterial()), seats.length);
    const shirts = ['#ff4b2b', '#ff4b2b', '#ffd21f', '#f6f1e3', '#f6f1e3', '#2f6fd6', '#1d2b45', '#e8e0cc'].map((c) => new T.Color(c).multiplyScalar(0.42));
    const skin = ['#f2c9a1', '#d9a477', '#8f5f3f', '#efbd8e'].map((c) => new T.Color(c).multiplyScalar(0.5));
    const m = new T.Matrix4();
    seats.forEach(([x, y, z], i) => {
      m.makeTranslation(x, y, z);
      body.setMatrixAt(i, m); head.setMatrixAt(i, m);
      body.setColorAt(i, shirts[(Math.random() * shirts.length) | 0]);
      head.setColorAt(i, skin[(Math.random() * skin.length) | 0]);
    });
    this.scene.add(body, head);

    const glow = canvasTexture(128, 128, (g) => {
      const r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
      r.addColorStop(0, 'rgba(255,250,230,1)'); r.addColorStop(0.18, 'rgba(255,240,205,.75)'); r.addColorStop(1, 'rgba(255,220,170,0)');
      g.fillStyle = r; g.fillRect(0, 0, 128, 128);
    });
    for (const x of [-14.5, 14.5]) {
      const pole = new T.Mesh(new T.CylinderGeometry(0.18, 0.28, 14, 8), concrete);
      pole.position.set(x, 7, -33);
      this.scene.add(pole);
      for (let i = 0; i < 6; i++) {
        const s = new T.Sprite(new T.SpriteMaterial({ map: glow, depthWrite: false, fog: false, toneMapped: false }));
        s.position.set(x + ((i % 3) - 1) * 1.1, 13.6 + (i > 2 ? 1 : 0), -32.5);
        s.scale.setScalar(2.1);
        this.scene.add(s);
      }
    }
  }

  buildGoal() {
    const white = new T.MeshStandardMaterial({ color: 0xffffff, roughness: 0.35 });
    const R = GOAL.post, H = GOAL.height, W = GOAL.half;
    this.goalParts = [];
    const bar = (len, x, y, rot) => {
      const b = new T.Mesh(new T.CylinderGeometry(R, R, len, 16), white);
      b.position.set(x, y, GOAL.z);
      if (rot) b.rotation.z = Math.PI / 2;
      b.castShadow = true;
      this.goalParts.push(b);
      this.scene.add(b);
    };
    bar(H + R, -W - R, (H + R) / 2); bar(H + R, W + R, (H + R) / 2); bar(2 * W + 4 * R, 0, H + R, true);

    const pts = [];
    const back = (x, y) => [x, y, GOAL.z - GOAL.depth + y * 0.35];
    const seg = (a, b) => pts.push(...a, ...b);
    const nx = 36, ny = 12;
    this.netBack = 0;
    for (let i = 0; i <= nx; i++) for (let j = 0; j < ny; j++) {
      const x = -W + (2 * W * i) / nx;
      seg(back(x, (H * j) / ny), back(x, (H * (j + 1)) / ny));
    }
    for (let j = 0; j <= ny; j++) for (let i = 0; i < nx; i++) {
      const y = (H * j) / ny;
      seg(back(-W + (2 * W * i) / nx, y), back(-W + (2 * W * (i + 1)) / nx, y));
    }
    this.netBack = pts.length / 3;
    for (const s of [-1, 1]) {
      for (let j = 0; j <= ny; j++) { const y = (H * j) / ny; seg([s * W, y, GOAL.z], back(s * W, y)); }
      for (let k = 1; k < 8; k++) seg([s * W, 0, GOAL.z - (GOAL.depth * k) / 8], [s * W, H, GOAL.z - ((GOAL.depth - H * 0.35) * k) / 8]);
    }
    for (let i = 0; i <= nx; i++) { const x = -W + (2 * W * i) / nx; seg([x, H, GOAL.z], back(x, H)); }
    for (let k = 1; k < 5; k++) { const z = GOAL.z - ((GOAL.depth - H * 0.35) * k) / 5; seg([-W, H, z], [W, H, z]); }
    const geo = new T.BufferGeometry();
    this.netRest = new Float32Array(pts);
    geo.setAttribute('position', new T.BufferAttribute(new Float32Array(pts), 3));
    this.net = new T.LineSegments(geo, new T.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.5 }));
    this.net.frustumCulled = false;
    this.scene.add(this.net);
    this.netHit = null;
  }

  // The big screen shows the player live.
  buildScreen() {
    this.screenCanvas = document.createElement('canvas');
    this.screenCanvas.width = 640; this.screenCanvas.height = 360;
    this.screenTex = new T.CanvasTexture(this.screenCanvas);
    this.screenTex.colorSpace = T.SRGBColorSpace;
    this.screenTex.generateMipmaps = false;
    this.screenTex.minFilter = T.LinearFilter;
    const W = 12.2, H = (W * 9) / 16, y = 11.2, z = -32;
    const frame = new T.Mesh(new T.BoxGeometry(W + 0.7, H + 0.7, 0.6), new T.MeshStandardMaterial({ color: 0x14161f, roughness: 0.6 }));
    frame.position.set(0, y, z - 0.35);
    const screen = new T.Mesh(new T.PlaneGeometry(W, H), new T.MeshBasicMaterial({ map: this.screenTex, toneMapped: false, fog: false }));
    screen.position.set(0, y, z);
    this.scene.add(frame, screen);
    for (const x of [-4.5, 4.5]) {
      const leg = new T.Mesh(new T.BoxGeometry(0.4, 9, 0.4), frame.material);
      leg.position.set(x, 3.8, z - 0.5);
      this.scene.add(leg);
    }
  }

  buildBall() {
    const tex = canvasTexture(1024, 512, (g, w, h) => {
      // Truncated icosahedron: 12 black pentagons and 20 white hexagons.
      const p = (1 + Math.sqrt(5)) / 2, v = [];
      for (const a of [-1, 1]) for (const b of [-p, p]) v.push([0, a, b], [a, b, 0], [b, 0, a]);
      const n = v.map((q) => { const l = Math.hypot(...q); return q.map((c) => c / l); });
      const f = [];
      for (let i = 0; i < 12; i++) for (let j = i + 1; j < 12; j++) for (let k = j + 1; k < 12; k++) {
        const d = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
        if (d(n[i], n[j]) > 0.4 && d(n[j], n[k]) > 0.4 && d(n[i], n[k]) > 0.4) {
          const c = [0, 1, 2].map((q) => n[i][q] + n[j][q] + n[k][q]), l = Math.hypot(...c);
          f.push(c.map((q) => q / l));
        }
      }
      const cells = [...n.map((c) => [c, 0.045, 1]), ...f.map((c) => [c, 0, 0])];
      const img = g.createImageData(w, h);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const th = (y / h) * Math.PI, ph = (x / w) * 2 * Math.PI, s = Math.sin(th);
        const dx = s * Math.cos(ph), dy = Math.cos(th), dz = s * Math.sin(ph);
        let a = 9, b = 9, black = 0;
        for (const [c, off, dark] of cells) {
          const d = Math.acos(Math.min(1, dx * c[0] + dy * c[1] + dz * c[2])) + off;
          if (d < a) { b = a; a = d; black = dark; } else if (d < b) b = d;
        }
        const seam = Math.min(1, (b - a) / 0.03), base = black ? 26 : 246, o = (y * w + x) * 4;
        const c = base * seam + 70 * (1 - seam);
        img.data[o] = c; img.data[o + 1] = c; img.data[o + 2] = c + 3; img.data[o + 3] = 255;
      }
      g.putImageData(img, 0, 0);
    });
    this.ball = new T.Mesh(new T.SphereGeometry(BALL_R * 1.25, 32, 24), new T.MeshStandardMaterial({ map: tex, roughness: 0.42 }));
    this.ball.castShadow = true;
    this.scene.add(this.ball);
    this.trail = Array.from({ length: 16 }, (_, i) => {
      const m = new T.Mesh(new T.SphereGeometry(BALL_R * (1.1 - i * 0.045), 10, 8), new T.MeshBasicMaterial({ color: 0xffe9a8, transparent: true, opacity: 0.3 * (1 - i / 16), depthWrite: false }));
      m.visible = false;
      this.scene.add(m);
      return m;
    });
    this.trailPts = [];
    this.ringMat = new T.MeshBasicMaterial({ color: 0xffd21f, transparent: true, opacity: 0, depthWrite: false });
    this.ring = new T.Mesh(new T.RingGeometry(0.24, 0.3, 40), this.ringMat);
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.position.y = 0.02;
    this.scene.add(this.ring);
    this.ringOn = false;
    this.placeBall();
  }

  buildKeeper() {
    const mat = (c, r = 0.7) => new T.MeshStandardMaterial({ color: c, roughness: r });
    const jersey = mat('#ffd21f'), shorts = mat('#14241c'), skin = mat('#e0ab7d'), hair = mat('#2a1a14'), glove = mat('#ff4b2b'), white = mat('#f6f1e3');
    const k = this.keeper = new T.Group();
    const add = (parent, geo, m, x, y, z) => { const o = new T.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = true; parent.add(o); return o; };
    this.kBody = new T.Group();
    k.add(this.kBody);
    const torso = add(this.kBody, new T.CapsuleGeometry(0.2, 0.36, 6, 14), jersey, 0, 1.18, 0);
    torso.scale.set(1.15, 1, 0.78);
    add(this.kBody, new T.CapsuleGeometry(0.19, 0.1, 6, 14), shorts, 0, 0.86, 0).scale.set(1.05, 1, 0.8);
    add(this.kBody, new T.CylinderGeometry(0.07, 0.08, 0.12, 10), skin, 0, 1.56, 0);
    this.kHead = new T.Group();
    this.kBody.add(this.kHead);
    add(this.kHead, new T.SphereGeometry(0.145, 18, 16), skin, 0, 1.72, 0);
    add(this.kHead, new T.SphereGeometry(0.152, 18, 12, 0, 7, 0, 1.45), hair, 0, 1.745, -0.015);
    for (const x of [-0.05, 0.05]) add(this.kHead, new T.SphereGeometry(0.018, 8, 8), hair, x, 1.725, 0.135);
    const num = new T.Mesh(new T.PlaneGeometry(0.24, 0.24), new T.MeshBasicMaterial({ transparent: true, map: canvasTexture(128, 128, (g) => {
      g.fillStyle = '#14241c'; g.font = '900 120px "DIN Condensed","Arial Narrow",sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('1', 64, 72);
    }) }));
    num.position.set(0, 1.24, 0.172);
    this.kBody.add(num);
    const limb = (x, y, len, r, m1, m2, end) => {
      const g = new T.Group();
      g.position.set(x, y, 0);
      add(g, new T.CapsuleGeometry(r, len * 0.36, 4, 10), m1, 0, -len * 0.25, 0);
      add(g, new T.CapsuleGeometry(r * 0.85, len * 0.36, 4, 10), m2, 0, -len * 0.7, 0);
      end(g, len);
      this.kBody.add(g);
      return g;
    };
    this.arms = [-1, 1].map((s) => limb(s * 0.27, 1.42, 0.56, 0.065, jersey, jersey, (g, l) => add(g, new T.SphereGeometry(0.105, 12, 10), glove, 0, -l - 0.05, 0).scale.set(1, 1.25, 0.6)));
    this.legs = [-1, 1].map((s) => limb(s * 0.12, 0.84, 0.76, 0.085, skin, white, (g, l) => add(g, new T.BoxGeometry(0.11, 0.08, 0.27), shorts, 0, -l - 0.02, 0.06)));
    k.position.z = GOAL.z + 0.45;
    this.scene.add(k);
  }

  buildConfetti() {
    const n = this.confN = 160;
    this.conf = new T.InstancedMesh(new T.PlaneGeometry(0.09, 0.14), new T.MeshBasicMaterial({ side: T.DoubleSide }), n);
    this.conf.frustumCulled = false;
    this.conf.visible = false;
    const cols = ['#ff4b2b', '#ffd21f', '#f6f1e3', '#2f6fd6'].map((c) => new T.Color(c));
    for (let i = 0; i < n; i++) this.conf.setColorAt(i, cols[i % 4]);
    this.confP = [];
    this.scene.add(this.conf);
  }

  // ---------- things the game drives ----------

  placeBall() {
    this.ball.position.set(0, BALL_R * 1.25, 0);
    this.ball.rotation.set(0.5, 0.4, 0);
    this.trailPts.length = 0;
    this.trail.forEach((t) => { t.visible = false; });
    this.followTo = 0;
  }

  moveBall(pos, vel, dt) {
    const b = this.ball;
    b.position.set(pos.x, pos.y + BALL_R * 0.25, pos.z);
    const speed = Math.hypot(vel.x, vel.y, vel.z);
    if (speed > 0.2) {
      const axis = new T.Vector3(vel.z, 0.15 * speed, -vel.x).normalize();
      b.rotateOnWorldAxis(axis, Math.min(speed, 18) * dt * 1.6);
    }
    this.trailPts.unshift(b.position.clone());
    this.trailPts.length = Math.min(this.trailPts.length, 40);
    this.trail.forEach((t, i) => {
      const p = this.trailPts[i + 1];
      t.visible = !!p && speed > 9;
      if (p) t.position.copy(p);
    });
  }

  showKeeper(on) { this.keeper.visible = on; }

  /** Swap the pitch in front of the stands for a boxing ring, or back. */
  setBoxing(on) {
    if (this.boxing === on) return;
    this.boxing = on;
    this.ring3d.group.visible = on;
    for (const o of [this.net, this.ball, this.ring, ...this.goalParts]) o.visible = !on;
    if (on) this.trail.forEach((t) => { t.visible = false; });
    this.resize();
  }

  /** Paste a cut-out head (a canvas or image) on the opponents. null = their own heads. */
  setFace(img) {
    if (this.face) { this.face.dispose(); this.face = null; }
    this.kFace?.removeFromParent();
    this.kHead.visible = !img;
    let cutout = () => null;
    if (img) {
      const map = this.face = new T.CanvasTexture(img);
      map.colorSpace = T.SRGBColorSpace;
      map.anisotropy = 8;
      const material = new T.MeshBasicMaterial({ map, alphaTest: 0.5, side: T.DoubleSide, toneMapped: false });
      cutout = (h) => new T.Mesh(new T.PlaneGeometry((h * img.width) / img.height, h), material);
      this.kFace = cutout(0.5);
      this.kFace.position.set(0, 1.8, 0.13);
      this.kBody.add(this.kFace);
    }
    this.ring3d.setFace(cutout(0.6));
  }

  poseKeeper(p, idle) {
    const t = this.time, bob = idle ? Math.sin(t * 5) * 0.03 : 0, sway = idle ? Math.sin(t * 1.7) * 0.28 : 0;
    this.keeper.position.x = p.x + sway;
    this.keeper.position.y = p.y + Math.max(0, bob);
    this.keeper.rotation.z = -p.lean;
    this.kBody.scale.y = 1 - 0.32 * p.crouch - (idle ? 0.04 + bob * 0.5 : 0);
    this.arms.forEach((a, i) => {
      const s = i ? 1 : -1, low = p.crouch;
      const ready = 0.95 + Math.sin(t * 5 + i) * 0.06;
      a.rotation.z = s * T.MathUtils.lerp(ready, low ? 0.25 : 2.95, p.arms);
      a.rotation.x = -0.45 * (1 - p.arms) - low * 0.6;
    });
    this.legs.forEach((l, i) => {
      const s = i ? 1 : -1;
      l.rotation.z = s * (0.16 + 0.12 * p.arms * Math.min(1, Math.abs(p.lean)));
      l.rotation.x = p.arms * Math.min(1, Math.abs(p.lean)) * (s * Math.sign(p.lean || 1) > 0 ? -0.5 : 0.15);
    });
  }

  setTargets(list) {
    for (const t of this.targets) { this.scene.remove(t.mesh); t.mesh.material.map.dispose(); t.mesh.material.dispose(); }
    this.targets = list.map((t) => {
      const map = canvasTexture(256, 256, (g) => {
        const rings = ['#f6f1e3', '#ff4b2b', '#f6f1e3'];
        rings.forEach((c, i) => { g.fillStyle = c; g.beginPath(); g.arc(128, 128, 126 - i * 24, 0, 7); g.fill(); });
        g.fillStyle = '#14241c'; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.font = '900 84px "DIN Condensed","Avenir Next Condensed","Arial Narrow",sans-serif';
        g.fillText(t.points, 128, 136);
      });
      const mesh = new T.Mesh(new T.CircleGeometry(t.r, 40), new T.MeshBasicMaterial({ map, transparent: true, toneMapped: false }));
      mesh.position.set(t.x, t.y, GOAL.z + 0.02);
      mesh.scale.setScalar(0.01);
      this.scene.add(mesh);
      return { mesh, data: t };
    });
  }

  strikeNet(x, y, v) { this.netHit = { x, y, a: Math.min(0.75, v * 0.035), t: 0 }; }

  cheer(level) { this.hype.value = Math.max(this.hype.value, level); }

  burst(x, y) {
    this.confP = Array.from({ length: this.confN }, () => ({
      p: new T.Vector3(x + rand(-1, 1), y + rand(0, 0.6), GOAL.z + rand(-0.2, 0.8)),
      v: new T.Vector3(rand(-4, 4), rand(2, 7.5), rand(-0.5, 4.5)), r: rand(0, 6), w: rand(-9, 9),
    }));
    this.conf.visible = true;
    this.confT = 0;
  }

  /** Project a goal-plane point to CSS pixels. */
  toScreen(x, y, z = GOAL.z) {
    const v = new T.Vector3(x, y, z).project(this.camera);
    return { x: (v.x + 1) / 2 * innerWidth, y: (1 - v.y) / 2 * innerHeight };
  }

  refreshScreen() { this.screenTex.needsUpdate = true; }

  render(dt) {
    this.time += dt;
    this.clock.value = this.time;
    this.hype.value = damp(this.hype.value, 0.12, 0.8, dt);
    this.shake = damp(this.shake, 0, 6, dt);
    this.follow = damp(this.follow, this.followTo, this.followTo ? 2.6 : 5, dt);

    const f = this.follow, c = this.camera;
    if (this.boxing) {
      this.ring3d.update(dt, c, this.fight, this.me ?? { guard: false, lean: 0 });
      this.renderer.render(this.scene, c);
      return;
    }
    c.position.set(
      Math.sin(this.time * 0.35) * 0.06 + this.ball.position.x * 0.12 * f + rand(-1, 1) * this.shake,
      1.75 + rand(-1, 1) * this.shake, 6.6 - (c.aspect < 1 ? 2 : 4.8) * f);
    c.lookAt(this.ball.position.x * 0.12 * f, 2.2 - 0.35 * f, GOAL.z);

    this.ringMat.opacity = damp(this.ringMat.opacity, this.ringOn ? 0.85 : 0, 10, dt);
    this.ring.scale.setScalar(1 + (this.ringOn ? 0.18 * Math.sin(this.time * 6) : 0));

    for (const { mesh, data } of this.targets) {
      const k = data.hit ? 0 : 1;
      mesh.scale.setScalar(Math.max(0.001, damp(mesh.scale.x, k, 11, dt)));
      mesh.position.x = data.x; mesh.position.y = data.y;
    }

    if (this.netHit) {
      const h = this.netHit, pos = this.net.geometry.attributes.position, r = this.netRest;
      h.t += dt;
      const a = h.a * (Math.exp(-3.2 * h.t) * Math.cos(13 * h.t) * 0.7 + 0.3 * Math.exp(-1.2 * h.t));
      for (let i = 0; i < this.netBack; i++) {
        const dx = r[i * 3] - h.x, dy = r[i * 3 + 1] - h.y;
        pos.array[i * 3 + 2] = r[i * 3 + 2] - a * Math.exp(-(dx * dx + dy * dy) / 0.7);
      }
      pos.needsUpdate = true;
      if (h.t > 4) this.netHit = null;
    }

    if (this.conf.visible) {
      this.confT += dt;
      const m = new T.Matrix4(), q = new T.Quaternion(), e = new T.Euler(), one = new T.Vector3(1, 1, 1);
      this.confP.forEach((o, i) => {
        o.v.y -= 5.5 * dt; o.v.multiplyScalar(Math.exp(-1.1 * dt));
        o.p.addScaledVector(o.v, dt);
        if (o.p.y < 0.03) { o.p.y = 0.03; o.v.set(0, 0, 0); o.w = 0; }
        o.r += o.w * dt;
        m.compose(o.p, q.setFromEuler(e.set(o.r, o.r * 0.7, o.r * 0.4)), one);
        this.conf.setMatrixAt(i, m);
      });
      this.conf.instanceMatrix.needsUpdate = true;
      if (this.confT > 5) this.conf.visible = false;
    }
    this.renderer.render(this.scene, c);
  }
}
