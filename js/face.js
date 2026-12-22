// Turns a photo into a head cut-out for the game characters. Runs on the
// device: the photo is never sent anywhere.
//
// 1. find the face (also small ones, by looking again at parts of the photo)
// 2. turn the head upright and crop around it
// 3. cut the person out of the background and drop everything below the jaw
const BASE = new URL('../vendor/mediapipe/', import.meta.url).href;
const MAX_SIDE = 1600, SIZE = 384;

async function build() {
  const { FaceLandmarker, ImageSegmenter } = await import('../vendor/mediapipe/vision_bundle.mjs');
  const fileset = { wasmLoaderPath: BASE + 'vision_wasm_internal.js', wasmBinaryPath: BASE + 'vision_wasm_internal.wasm' };
  const finder = await FaceLandmarker.createFromOptions(fileset, {
    baseOptions: { modelAssetPath: BASE + 'face_landmarker.task', delegate: 'CPU' },
    runningMode: 'IMAGE', numFaces: 6, minFaceDetectionConfidence: 0.4,
  });
  const cutter = await ImageSegmenter.createFromOptions(fileset, {
    baseOptions: { modelAssetPath: BASE + 'selfie_segmenter.tflite', delegate: 'CPU' },
    runningMode: 'IMAGE', outputConfidenceMasks: true, outputCategoryMask: false,
  });
  // The outline comes as unordered pairs; walk them into a loop.
  const next = new Map(FaceLandmarker.FACE_LANDMARKS_FACE_OVAL.map((c) => [c.start, c.end]));
  const oval = [];
  for (let i = next.keys().next().value; next.has(i) && !oval.includes(i); i = next.get(i)) oval.push(i);
  return { finder, cutter, oval };
}

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h));
  return c;
}

async function open(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image(); // an <img> applies the photo's own rotation
    img.src = url;
    await img.decode();
    const s = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
    const c = canvas(img.naturalWidth * s, img.naturalHeight * s);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return c;
  } finally { URL.revokeObjectURL(url); }
}

function findFaces({ finder, oval }, photo) {
  const found = [];
  const look = (x, y, w, h) => {
    const part = canvas(w, h);
    part.getContext('2d').drawImage(photo, -x, -y);
    for (const lm of finder.detect(part).faceLandmarks) {
      const at = (i) => ({ x: x + lm[i].x * part.width, y: y + lm[i].y * part.height });
      const face = { oval: oval.map(at), top: at(10), chin: at(152), eyes: [at(33), at(263)] };
      face.x = (face.top.x + face.chin.x) / 2; face.y = (face.top.y + face.chin.y) / 2;
      face.size = Math.hypot(face.top.x - face.chin.x, face.top.y - face.chin.y);
      if (face.size < 24) continue; // too few pixels to be worth pasting
      if (!found.some((f) => Math.hypot(f.x - face.x, f.y - face.y) < Math.max(f.size, face.size) * 0.5)) found.push(face);
    }
  };
  const { width: W, height: H } = photo;
  look(0, 0, W, H);
  // Full-body and group photos: the face is too small at first glance.
  for (const n of [2, 4]) {
    if (found.length) break;
    const side = Math.max(W, H) / n;
    if (side < 120) break;
    for (let y = 0; y < H - side / 4; y += side / 2) for (let x = 0; x < W - side / 4; x += side / 2) look(x, y, Math.min(side, W - x), Math.min(side, H - y));
  }
  return found.sort((a, b) => b.size - a.size).slice(0, 6);
}

function cutOut({ cutter }, photo, face) {
  // Upright crop with the head filling about two thirds of it. Hair needs room.
  const tilt = Math.atan2(face.eyes[1].y - face.eyes[0].y, face.eyes[1].x - face.eyes[0].x);
  const s = (SIZE * 0.5) / face.size, cx = SIZE / 2, cy = SIZE * 0.56;
  const place = (g) => { g.translate(cx, cy); g.rotate(-tilt); g.scale(s, s); g.translate(-face.x, -face.y); };
  const crop = canvas(SIZE, SIZE), g = crop.getContext('2d', { willReadFrequently: true });
  g.fillStyle = '#808080'; g.fillRect(0, 0, SIZE, SIZE);
  place(g);
  g.imageSmoothingQuality = 'high';
  g.drawImage(photo, 0, 0);
  g.resetTransform();

  // What may stay: the face itself, plus a rounded area above the jaw for hair and ears.
  const shape = canvas(SIZE, SIZE), m = shape.getContext('2d', { willReadFrequently: true });
  const c = Math.cos(-tilt), n = Math.sin(-tilt);
  const pts = face.oval.map((p) => ({ x: cx + s * ((p.x - face.x) * c - (p.y - face.y) * n), y: cy + s * ((p.x - face.x) * n + (p.y - face.y) * c) }));
  const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
  const l = Math.min(...xs), r = Math.max(...xs), t = Math.min(...ys), b = Math.max(...ys);
  m.filter = 'none';
  m.fillStyle = '#fff'; m.strokeStyle = '#fff'; m.lineJoin = 'round'; m.lineWidth = SIZE * 0.018;
  m.beginPath(); pts.forEach((p, i) => (i ? m.lineTo(p.x, p.y) : m.moveTo(p.x, p.y))); m.closePath(); m.fill(); m.stroke();
  const jaw = t + (b - t) * 0.72;
  m.beginPath(); m.ellipse((l + r) / 2, jaw, (r - l) * 0.72, jaw - SIZE * 0.02, 0, Math.PI, 2 * Math.PI); m.fill();
  m.beginPath(); m.ellipse((l + r) / 2, jaw, (r - l) * 0.72, (b - t) * 0.12, 0, 0, Math.PI); m.fill();
  const allowed = m.getImageData(0, 0, SIZE, SIZE).data;
  m.clearRect(0, 0, SIZE, SIZE);
  m.beginPath(); pts.forEach((p, i) => (i ? m.lineTo(p.x, p.y) : m.moveTo(p.x, p.y))); m.closePath(); m.fill();
  const inFace = m.getImageData(0, 0, SIZE, SIZE).data;

  const res = cutter.segment(crop), masks = res.confidenceMasks, mask = masks[masks.length - 1];
  const person = mask.getAsFloat32Array(), mw = mask.width, mh = mask.height;
  const px = g.getImageData(0, 0, SIZE, SIZE), a = new Float32Array(SIZE * SIZE);
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
    const i = y * SIZE + x, p = person[Math.floor((y * mh) / SIZE) * mw + Math.floor((x * mw) / SIZE)];
    const sharp = Math.min(1, Math.max(0, (p - 0.35) / 0.4));
    a[i] = Math.max(inFace[i * 4 + 3] / 255, Math.min(allowed[i * 4 + 3] / 255, sharp));
  }
  res.close();
  // Soften the edge by a pixel or two.
  let x0 = SIZE, x1 = 0, y0 = SIZE, y1 = 0;
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
    let sum = 0, k = 0;
    for (let v = -1; v <= 1; v++) for (let u = -1; u <= 1; u++) {
      const yy = y + v, xx = x + u;
      if (yy >= 0 && xx >= 0 && yy < SIZE && xx < SIZE) { sum += a[yy * SIZE + xx]; k++; }
    }
    const v = sum / k;
    px.data[(y * SIZE + x) * 4 + 3] = v * 255;
    if (v > 0.5) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  }
  g.putImageData(px, 0, 0);

  // Trim, then add the white sticker border.
  const w = x1 - x0 + 1, h = y1 - y0 + 1, pad = Math.round(SIZE * 0.03);
  const out = canvas(w + pad * 2, h + pad * 2), o = out.getContext('2d');
  const white = canvas(w, h), wg = white.getContext('2d');
  wg.drawImage(crop, -x0, -y0);
  wg.globalCompositeOperation = 'source-in'; wg.fillStyle = '#fff'; wg.fillRect(0, 0, w, h);
  for (let i = 0; i < 24; i++) { const q = (i / 24) * 2 * Math.PI; o.drawImage(white, pad + Math.cos(q) * pad * 0.7, pad + Math.sin(q) * pad * 0.7); }
  o.drawImage(crop, pad - x0, pad - y0);
  return out;
}

/** Every head in the photo, biggest first, as transparent canvases. */
export async function headsFrom(file) {
  const photo = await open(file), t = await build();
  try { return findFaces(t, photo).map((f) => cutOut(t, photo, f)); }
  finally { t.finder.close(); t.cutter.close(); } // the game needs the memory more
}
