// Fetches the big recognition files with progress. A transfer that stalls is
// restarted, and everything fetched is shared between the camera and the photos.
const BASE = new URL('../vendor/mediapipe/', import.meta.url).href;
const SIZE = {
  'vision_wasm_internal.wasm': 13793926, 'pose_landmarker_lite.task': 5777746,
  'face_landmarker.task': 3758596, 'selfie_segmenter.tflite': 249537,
};
const STALL = 8000, TRIES = 4;
const kept = new Map(); // name -> { got, promise }

async function attempt(name, entry) {
  const stop = new AbortController();
  let timer;
  const alive = () => { clearTimeout(timer); timer = setTimeout(() => stop.abort(), STALL); };
  try {
    alive();
    const res = await fetch(BASE + name, { signal: stop.signal });
    if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`);
    const reader = res.body.getReader(), parts = [];
    entry.got = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(value); entry.got += value.length;
      alive();
    }
    return new Blob(parts, { type: name.endsWith('.wasm') ? 'application/wasm' : 'application/octet-stream' });
  } finally { clearTimeout(timer); }
}

function get(name) {
  if (!kept.has(name)) {
    const entry = { got: 0 };
    entry.promise = (async () => {
      for (let i = 1; ; i++) {
        try { return await attempt(name, entry); }
        catch (e) { if (i >= TRIES) throw e; console.warn(`${name}: retrying`, e.message); }
      }
    })();
    entry.promise.catch(() => kept.delete(name)); // a later try starts afresh
    kept.set(name, entry);
  }
  return kept.get(name);
}

/** @returns {Promise<{fileset, models: Uint8Array[]}>} what MediaPipe needs to start the given models */
export async function loadFiles(models, onProgress = () => {}) {
  const names = ['vision_wasm_internal.wasm', ...models], entries = names.map(get);
  const total = names.reduce((s, n) => s + SIZE[n], 0);
  const timer = setInterval(() => onProgress(Math.min(1, entries.reduce((s, e) => s + e.got, 0) / total)), 100);
  try {
    const [wasm, ...rest] = await Promise.all(entries.map((e) => e.promise));
    onProgress(1);
    return {
      fileset: { wasmLoaderPath: BASE + 'vision_wasm_internal.js', wasmBinaryPath: URL.createObjectURL(wasm) },
      models: await Promise.all(rest.map(async (b) => new Uint8Array(await b.arrayBuffer()))),
    };
  } finally { clearInterval(timer); }
}
