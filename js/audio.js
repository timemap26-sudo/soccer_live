// All sound is synthesised, so there is nothing to download.
let ctx, master;
export let muted = false;

export function unlock() {
  if (ctx) { ctx.resume(); return; }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  ctx = new AC();
  master = ctx.createGain();
  master.gain.value = muted ? 0 : 0.8;
  master.connect(ctx.destination);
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

// A soft pea-less whistle: two close sines, gently beating.
function whistle(delay, dur) {
  tone('sine', 2100, 2060, dur, 0.07, delay);
  tone('sine', 2128, 2088, dur, 0.05, delay);
}

const sounds = {
  kick: (p) => { tone('sine', 190, 48, 0.17, 0.5 + p * 0.45); },
  whistle: () => { whistle(0, 0.14); whistle(0.2, 0.36); },
  goal: () => { [523, 659, 784, 1047].forEach((f, i) => tone('triangle', f, f, 0.28, 0.13, i * 0.085)); },
  save: () => { tone('sine', 130, 60, 0.13, 0.6); },
  clang: () => { tone('triangle', 1180, 1150, 0.7, 0.3); tone('sine', 1890, 1870, 0.5, 0.16); },
  miss: () => tone('sine', 330, 220, 0.3, 0.14),
  bounce: () => tone('sine', 120, 60, 0.07, 0.16),
  target: (n) => [0, 1, 2].forEach((i) => tone('triangle', 660 * 1.26 ** i * 1.06 ** n, 660 * 1.26 ** i * 1.06 ** n, 0.18, 0.18, i * 0.06)),
  tick: () => tone('sine', 880, 880, 0.08, 0.14),
  go: () => tone('sine', 1320, 1320, 0.22, 0.18),
  punch: (p) => { tone('sine', 170, 52, 0.12, 0.45 + p * 0.45); tone('triangle', 420, 180, 0.05, 0.12); },
  block: () => tone('sine', 210, 130, 0.09, 0.4),
  ouch: () => tone('sine', 120, 45, 0.24, 0.8),
  tell: () => tone('sine', 520, 780, 0.12, 0.12),
  dodge: () => { tone('triangle', 660, 660, 0.1, 0.13); tone('triangle', 990, 990, 0.16, 0.13, 0.07); },
  bell: () => [0, 0.24].forEach((d) => { tone('sine', 1046, 1042, 0.9, 0.2, d); tone('sine', 2637, 2630, 0.4, 0.06, d); }),
  end: () => { whistle(0, 0.2); whistle(0.28, 0.2); whistle(0.56, 0.6); },
};

export function play(name, arg = 0) {
  if (ctx && !muted && ctx.state === 'running') sounds[name](arg);
}
