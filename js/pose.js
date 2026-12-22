// Camera stream + on-device body tracking (MediaPipe Pose Landmarker).
const BASE = new URL('../vendor/mediapipe/', import.meta.url).href;
const FILES = { wasm: ['vision_wasm_internal.wasm', 13793926], model: ['pose_landmarker_lite.task', 5777746] };

const BONES = [[11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 24], [23, 25], [25, 27], [24, 26], [26, 28], [27, 31], [28, 32]];

async function download(onProgress) {
  const total = FILES.wasm[1] + FILES.model[1];
  let done = 0;
  const get = async (name) => {
    const res = await fetch(BASE + name);
    if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`);
    const reader = res.body.getReader(), parts = [];
    for (;;) {
      const { done: end, value } = await reader.read();
      if (end) break;
      parts.push(value); done += value.length;
      onProgress(Math.min(1, done / total));
    }
    return new Blob(parts, { type: name.endsWith('.wasm') ? 'application/wasm' : 'application/octet-stream' });
  };
  return Promise.all([get(FILES.wasm[0]), get(FILES.model[0])]);
}

export class Tracker {
  constructor(video) {
    this.video = video;
    this.facing = 'user';
    this.landmarks = null;
    this.world = null;
    this.paused = false;
    this.onframe = null;
    this.loading = null;
  }

  get aspect() { return this.video.videoWidth / this.video.videoHeight || 4 / 3; }

  async openCamera(facing = this.facing) {
    if (!navigator.mediaDevices?.getUserMedia) throw Object.assign(new Error('no camera api'), { name: 'NotSupportedError' });
    this.closeCamera();
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      // 4:3 is the full sensor: the tallest view, so feet fit sooner.
      video: { facingMode: facing, width: { ideal: 960 }, height: { ideal: 720 }, frameRate: { ideal: 30 } },
    });
    this.facing = facing;
    this.stream = stream;
    this.video.srcObject = stream;
    await this.video.play();
    this.startLoop();
  }

  closeCamera() {
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.landmarks = this.world = null;
    this.loopId = (this.loopId ?? 0) + 1;
  }

  /** Safe to call twice; retries after a failure. */
  load(onProgress = () => {}) {
    this.loading ??= this.build(onProgress).catch((e) => { this.loading = null; throw e; });
    return this.loading;
  }

  async build(onProgress) {
    const [{ PoseLandmarker }, [wasm, model]] = await Promise.all([import('../vendor/mediapipe/vision_bundle.mjs'), download(onProgress)]);
    const fileset = { wasmLoaderPath: BASE + 'vision_wasm_internal.js', wasmBinaryPath: URL.createObjectURL(wasm) };
    const modelAssetBuffer = new Uint8Array(await model.arrayBuffer());
    const make = (delegate) => PoseLandmarker.createFromOptions(fileset, {
      baseOptions: { modelAssetBuffer: modelAssetBuffer.slice(), delegate },
      runningMode: 'VIDEO', numPoses: 1,
      minPoseDetectionConfidence: 0.5, minPosePresenceConfidence: 0.5, minTrackingConfidence: 0.5,
    });
    // ?cpu helps when a browser's GPU path misbehaves.
    const cpu = new URLSearchParams(location.search).has('cpu');
    try { this.delegate = cpu ? 'CPU' : 'GPU'; this.landmarker = await make(this.delegate); }
    catch (e) { console.warn('GPU delegate unavailable, using CPU', e); this.landmarker = await make('CPU'); this.delegate = 'CPU'; }
  }

  startLoop() {
    const id = this.loopId = (this.loopId ?? 0) + 1, v = this.video;
    let last = -1, lastTs = 0;
    const next = () => (v.requestVideoFrameCallback ? v.requestVideoFrameCallback(tick) : requestAnimationFrame(tick));
    const tick = () => {
      if (id !== this.loopId) return;
      if (v.readyState >= 2 && v.currentTime !== last) {
        last = v.currentTime;
        const t = performance.now();
        if (this.landmarker && !this.paused) {
          lastTs = Math.max(lastTs + 1, t);
          try {
            const r = this.landmarker.detectForVideo(v, lastTs);
            this.landmarks = r.landmarks[0] ?? null;
            this.world = r.worldLandmarks[0] ?? null;
          } catch (e) { console.warn(e); this.landmarks = this.world = null; }
        }
        this.onframe?.(t);
      }
      next();
    };
    next();
  }

  /** Mirrored video, whole frame visible, with the tracked skeleton on top. */
  draw(canvas, { skeleton = true, colour = '#ffd21f', backdrop = '#0d1812', dots = [27, 28] } = {}) {
    const g = canvas.getContext('2d'), W = canvas.width, H = canvas.height, v = this.video;
    if (!v.videoWidth) { g.fillStyle = backdrop; g.fillRect(0, 0, W, H); return; }
    const s = Math.min(W / v.videoWidth, H / v.videoHeight), w = v.videoWidth * s, h = v.videoHeight * s;
    const ox = (W - w) / 2, oy = (H - h) / 2;
    if (ox > 0.5 || oy > 0.5) { g.fillStyle = backdrop; g.fillRect(0, 0, W, H); }
    g.save();
    g.translate(W, 0); g.scale(-1, 1);
    g.drawImage(v, ox, oy, w, h);
    if (skeleton && this.landmarks) {
      const P = (i) => [ox + this.landmarks[i].x * w, oy + this.landmarks[i].y * h];
      const u = Math.max(2, H / 110);
      g.lineCap = 'round';
      g.lineWidth = u; g.strokeStyle = colour;
      g.beginPath();
      for (const [a, b] of BONES) { g.moveTo(...P(a)); g.lineTo(...P(b)); }
      g.stroke();
      g.fillStyle = '#ff4b2b';
      for (const i of dots) { g.beginPath(); g.arc(...P(i), u * 2.4, 0, 7); g.fill(); }
    }
    g.restore();
  }
}
