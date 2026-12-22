// All sound is synthesised, so there is nothing to download.
let ctx, master, crowd, noise;
export let muted = false;

export function unlock() {
  if (ctx) { ctx.resume(); return; }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  ctx = new AC();
  master = ctx.createGain();
  master.gain.value = muted ? 0 : 0.8;
  master.connect(ctx.destination);
  noise = ctx.createBuffer(1, ctx.sampleRate * 4, ctx.sampleRate);
  const d = noise.getChannelData(0);
  let b = 0;
  for (let i = 0; i < d.length; i++) { b = 0.97 * b + 0.03 * (Math.random() * 2 - 1); d[i] = b * 6 + (Math.random() * 2 - 1) * 0.15; }
  const src = ctx.createBufferSource();
  src.buffer = noise; src.loop = true;
  const band = ctx.createBiquadFilter();
  band.type = 'bandpass'; band.frequency.value = 620; band.Q.value = 0.5;
  crowd = ctx.createGain();
  crowd.gain.value = 0.05;
  src.connect(band).connect(crowd).connect(master);
  src.start();
  ctx.resume();
}

export function setMuted(m) {
  muted = m;
  if (master) master.gain.setTargetAtTime(m ? 0 : 0.8, ctx.currentTime, 0.03);
}

function env(g, peak, attack, decay, at = ctx.currentTime) {
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(peak, at + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, at + attack + decay);
}

function tone(type, f0, f1, dur, peak, delay = 0) {
  const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime + delay;
  o.type = type;
  o.frequency.setValueAtTime(f0, t);
  o.frequency.exponentialRampToValueAtTime(f1, t + dur);
  env(g, peak, 0.004, dur, t);
  o.connect(g).connect(master);
  o.start(t); o.stop(t + dur + 0.05);
}

function hiss(freq, q, dur, peak) {
  const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
  s.buffer = noise; f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q;
  env(g, peak, 0.005, dur);
  s.connect(f).connect(g).connect(master);
  s.start(0, Math.random() * 2, dur + 0.1);
}

function swell(level, rise, hold, fall) {
  const t = ctx.currentTime, g = crowd.gain;
  g.cancelScheduledValues(t);
  g.setTargetAtTime(level, t, rise);
  g.setTargetAtTime(0.05, t + hold, fall);
}

const sounds = {
  kick: (p) => { tone('sine', 190, 48, 0.17, 0.5 + p * 0.45); hiss(1500, 0.8, 0.06, 0.5); swell(0.12, 0.1, 0.4, 0.5); },
  whistle: () => { for (const [d, l] of [[0, 0.12], [0.18, 0.32]]) { tone('square', 2350, 2300, l, 0.05, d); tone('square', 2440, 2400, l, 0.05, d); } },
  goal: () => { swell(0.62, 0.12, 1.5, 0.9); hiss(900, 0.6, 0.35, 0.4); [523, 659, 784, 1047].forEach((f, i) => tone('triangle', f, f, 0.28, 0.13, i * 0.085)); },
  save: () => { tone('sine', 130, 60, 0.13, 0.6); swell(0.24, 0.08, 0.6, 0.6); },
  clang: () => { tone('triangle', 1180, 1150, 0.7, 0.3); tone('sine', 1890, 1870, 0.5, 0.16); swell(0.26, 0.08, 0.6, 0.6); },
  miss: () => swell(0.18, 0.1, 0.5, 0.7),
  bounce: () => tone('sine', 120, 60, 0.07, 0.16),
  target: (n) => [0, 1, 2].forEach((i) => tone('triangle', 660 * 1.26 ** i * 1.06 ** n, 660 * 1.26 ** i * 1.06 ** n, 0.18, 0.18, i * 0.06)),
  tick: () => tone('sine', 880, 880, 0.08, 0.14),
  go: () => tone('sine', 1320, 1320, 0.22, 0.18),
  end: () => { [0, 0.28, 0.56].forEach((d, i) => { tone('square', 2350, 2300, i === 2 ? 0.55 : 0.18, 0.05, d); tone('square', 2440, 2400, i === 2 ? 0.55 : 0.18, 0.05, d); }); swell(0.4, 0.2, 1.4, 0.9); },
};

export function play(name, arg = 0) {
  if (ctx && !muted && ctx.state === 'running') sounds[name](arg);
}
