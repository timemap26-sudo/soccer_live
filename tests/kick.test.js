// Clips are pose landmarks tracked on an animated 3D figure whose kick angle
// is known: kick_<camera height>_<leg>_<angle>_<strength>. A negative angle
// goes to the player's right, which is the right of the mirrored screen.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { KickDetector, checkBody } from '../js/kick.js';

const { indices, clips, natural } = JSON.parse(readFileSync(new URL('./fixtures/landmarks.json', import.meta.url)));

function replay(name, sensitivity = 1, frames = clips[name]) {
  const d = new KickDetector(sensitivity), kicks = [];
  let ready = false, hands = 0;
  for (const frame of frames) {
    if (!frame) continue;
    const lm = [], world = [];
    frame[1].forEach(([x, y, visibility, z], i) => { lm[indices[i]] = { x, y, visibility }; world[indices[i]] = { z }; });
    const k = d.update(frame[0], lm, world, 4 / 3);
    ready ||= d.ready;
    hands += d.handsUp;
    if (k) kicks.push(k);
  }
  return { kicks, ready, hands };
}

for (const name of Object.keys(clips)) {
  if (name.startsWith('kick')) {
    const [, , leg, angle] = name.split('_');
    test(name, () => {
      const { kicks } = replay(name);
      assert.equal(kicks.length, 1);
      assert.equal(kicks[0].foot, leg.toLowerCase());
      assert.ok(kicks[0].aim * -Math.sign(angle) > 0.15, `aim ${kicks[0].aim}`);
    });
  } else {
    test(`${name} is not a kick`, () => assert.equal(replay(name).kicks.length, 0));
  }
}

test('standing still gets the player ready', () => assert.ok(replay('no_table_idle').ready));
test('both hands up is noticed', () => assert.ok(replay('no_table_hands').hands > 20));
test('nobody in view', () => {
  assert.equal(checkBody(undefined).reason, 'none');
  assert.equal(new KickDetector().update(0, undefined, undefined, 1.33), null);
});

// Kicks with random angle, height, speed, wind-up (some pause drawn back), follow-through across the
// body, weight shift, standing spot and camera position.
test('direction follows the kick for natural, varied kicks', () => {
  const err = [];
  let missed = 0, wrongSide = 0;
  for (const { angle, frames } of natural) {
    const end = frames.at(-1);
    const held = Array.from({ length: 10 }, (_, i) => [end[0] + (i + 1) * 33, end[1]]); // hold the final pose
    const [k] = replay('', 1, [...frames, ...held]).kicks;
    if (!k) { missed++; continue; }
    err.push(Math.abs(Math.max(-1, Math.min(1, angle / 33)) - k.aim));
    if (Math.abs(angle) > 10 && k.aim * angle <= 0) wrongSide++;
  }
  err.sort((a, b) => a - b);
  const median = err[err.length >> 1];
  console.log({ kicks: natural.length, missed, wrongSide, median: median.toFixed(2) });
  assert.ok(median < 0.22, `median error ${median}`);
  assert.ok(wrongSide <= 1, `${wrongSide} went to the wrong side`);
  assert.ok(missed <= natural.length * 0.3, `${missed} missed`);
});
