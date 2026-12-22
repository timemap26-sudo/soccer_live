import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PunchDetector } from '../js/punch.js';
import { DODGE } from '../js/fight.js';

// Landmarks recorded from a rendered, animated figure that boxes at a tablet:
// random camera height, distance, body angle, stance and speed. None of these
// clips were used for tuning.
const { indices, clips } = JSON.parse(readFileSync(new URL('./fixtures/boxing.json', import.meta.url)));

function replay(clip, keep = () => true) {
  const d = new PunchDetector(), punches = [], track = [];
  clip.frames.forEach(([t, pts], n) => {
    if (!keep(n)) return;
    let lm = null, world = null;
    if (pts) {
      lm = Array.from({ length: 33 }, () => ({ x: 0, y: 0, z: 0, visibility: 0 }));
      world = Array.from({ length: 33 }, () => ({ x: 0, y: 0, z: 0 }));
      indices.forEach((i, k) => { const [x, y, visibility, wx, wy, wz] = pts[k]; lm[i] = { x, y, z: 0, visibility }; world[i] = { x: wx, y: wy, z: wz }; });
    }
    const p = d.update(t, lm, world, 4 / 3);
    if (p && t > 400) punches.push({ t, ...p });
    track.push({ t, guard: d.guard, lean: d.lean, up: d.handsUp });
  });
  return { punches, track };
}

for (const [name, keep, need] of [['30 fps', undefined, 0.75], ['15 fps', (n) => n % 2 === 0, 0.7]]) {
  test(`punches are seen, with the right fist, at ${name}`, () => {
    let thrown = 0, seen = 0, wrong = 0, extra = 0;
    for (const c of clips.filter((q) => q.kind === 'punch')) {
      const { punches } = replay(c, keep), used = new Set();
      for (const p of c.punches) {
        thrown++;
        const i = punches.findIndex((q, j) => !used.has(j) && q.t > p.t - 40 && q.t < p.t + c.window[0] * 1000 + c.window[1] * 600 + 120);
        if (i < 0) continue;
        used.add(i); seen++;
        if (punches[i].side !== p.side) wrong++;
      }
      extra += punches.length - used.size;
    }
    console.log({ name, thrown, seen, wrong, extra });
    assert.ok(seen / thrown >= need, `${seen}/${thrown} seen`);
    assert.ok(wrong <= 2, `${wrong} with the wrong fist`);
    assert.ok(extra <= thrown * 0.2, `${extra} extra`);
  });
}

test('resting, raising, lowering and leaning are not punches', () => {
  const n = clips.filter((c) => c.kind !== 'punch').reduce((sum, c) => sum + replay(c).punches.length, 0);
  assert.ok(n <= 1, `${n} false punches`);
});

test('a raised guard is recognised, hanging arms are not', () => {
  const share = (c) => { const t = replay(c).track.filter((q) => q.t > 300); return t.filter((q) => q.guard).length / t.length; };
  for (const c of clips.filter((q) => q.kind === 'guard')) assert.ok(share(c) > 0.9);
  for (const c of clips.filter((q) => q.kind === 'rest')) assert.ok(share(c) < 0.05);
});

test('leaning is read towards the correct side', () => {
  for (const c of clips.filter((q) => q.lean)) {
    // The clip leans towards picture right, which is the player's left.
    const peak = replay(c).track.filter((q) => q.t > 850 && q.t < 1500).reduce((a, q) => (Math.abs(q.lean) > Math.abs(a) ? q.lean : a), 0);
    assert.ok(peak * -c.lean > DODGE, `${c.lean}: ${peak}`);
  }
});

test('both hands high is noticed', () => {
  assert.ok(replay(clips.find((c) => c.kind === 'up')).track.some((q) => q.up));
});

test('standing still is not a dodge', () => {
  for (const c of clips.filter((q) => !q.lean && ['guard', 'rest'].includes(q.kind))) {
    assert.ok(replay(c).track.filter((q) => q.t > 400).every((q) => Math.abs(q.lean) < DODGE));
  }
});
