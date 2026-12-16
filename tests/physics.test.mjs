import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Sim, State } from '../src/physics.js';
import { TUNING as T } from '../src/tuning.js';
import { buildingAt, orbsInSegment } from '../src/city.js';
import { runPolicy } from '../tools/simulate.mjs';

const idle = { hold: false, steer: 0, dive: false };
function stepN(sim, input, seconds) {
  for (let t = 0; t < seconds; t += T.fixedDt) { sim.step(input); sim.events.length = 0; }
}

test('pendulum: speed builds through the bottom of the arc', () => {
  const sim = new Sim(1337);
  sim.pos = { x: 0, y: 40, z: 0 }; sim.vel = { x: 0, y: 0, z: -20 };
  sim.updatePreview();
  assert.ok(sim.preview, 'anchor preview exists');
  sim.attach(sim.preview);
  const v0 = sim.speed();
  let vmax = 0;
  for (let t = 0; t < 1.2 && sim.state === State.SWING; t += T.fixedDt) {
    sim.step({ hold: true, steer: 0, dive: false }); sim.events.length = 0;
    vmax = Math.max(vmax, sim.speed());
  }
  assert.ok(vmax > v0 + 4, `speed built ${v0.toFixed(1)} -> ${vmax.toFixed(1)}`);
});

test('rope constraint: player never exceeds rope length from anchor', () => {
  const sim = new Sim(42);
  sim.pos = { x: 0, y: 42, z: 0 }; sim.vel = { x: 4, y: 2, z: -26 };
  sim.updatePreview(); sim.attach(sim.preview);
  for (let t = 0; t < 2 && sim.state === State.SWING; t += T.fixedDt) {
    sim.step({ hold: true, steer: 0.3, dive: false }); sim.events.length = 0;
    if (sim.anchor) {
      const d = Math.hypot(sim.pos.x - sim.anchor.x, sim.pos.y - sim.anchor.y, sim.pos.z - sim.anchor.z);
      assert.ok(d <= sim.ropeLen + 0.6, `rope stretched: ${d} > ${sim.ropeLen}`);
    }
  }
});

test('release preserves momentum (no velocity snap)', () => {
  const sim = new Sim(1337);
  sim.pos = { x: 0, y: 40, z: 0 }; sim.vel = { x: 2, y: 6, z: -34 };
  sim.updatePreview(); sim.attach(sim.preview);
  stepN(sim, { hold: true, steer: 0, dive: false }, 0.8);
  const before = { ...sim.vel };
  sim.release(false);
  assert.deepEqual(sim.vel, before, 'release must not change velocity');
});

test('arc quality rises as player passes the anchor', () => {
  const sim = new Sim(1);
  sim.anchor = { x: 19, y: 70, z: -50, side: 1 }; sim.ropeLen = 40;
  sim.vel = { x: 0, y: 0, z: -30 };
  sim.pos = { x: 0, y: 40, z: -20 }; const early = sim.arcQuality();
  sim.pos = { x: 0, y: 40, z: -75 }; const late = sim.arcQuality();
  assert.ok(late > early + 0.3, `${early} -> ${late}`);
});

test('dive exit converts downward speed into forward speed', () => {
  const sim = new Sim(7);
  sim.pos = { x: 0, y: 80, z: 0 }; sim.vel = { x: 0, y: -40, z: -30 };
  sim.step({ hold: false, steer: 0, dive: true }); sim.events.length = 0;
  const vzBefore = sim.vel.z;
  stepN(sim, { hold: false, steer: 0, dive: false }, 0.3); // gradual conversion window
  assert.ok(sim.vel.z < vzBefore - 3, `vz ${vzBefore} -> ${sim.vel.z}`);
  assert.ok(sim.vel.y > -42, 'fall softened on dive exit');
});

test('steering accelerates laterally in air', () => {
  const sim = new Sim(7);
  sim.pos = { x: 0, y: 80, z: 0 }; sim.vel = { x: 0, y: 0, z: -30 };
  stepN(sim, { hold: false, steer: 1, dive: false }, 0.5);
  assert.ok(sim.vel.x > 12, `vx=${sim.vel.x}`);
});

test('anchor aim-assist picks ahead+above, alternates sides', () => {
  const sim = new Sim(1337);
  sim.pos = { x: 0, y: 45, z: 0 }; sim.vel = { x: 0, y: 0, z: -30 };
  const a = sim.findAnchor();
  assert.ok(a && a.z < sim.pos.z - 8 && a.y > sim.pos.y - 2);
  sim.lastSide = a.side;
  const b = sim.findAnchor();
  assert.notEqual(b.side, a.side, 'next anchor alternates side');
});

test('no whiffed holds: press with no anchor attaches when one appears', () => {
  const sim = new Sim(2026);
  sim.pos = { x: 0, y: 95, z: 6 }; sim.vel = { x: 0, y: 0, z: -30 }; // too high: no anchor
  assert.equal(sim.findAnchor(), null);
  let attached = false;
  for (let t = 0; t < 4 && !attached; t += T.fixedDt) {
    sim.step({ hold: true, steer: 0, dive: false });
    attached = sim.events.some(e => e.type === 'attach');
    sim.events.length = 0;
  }
  assert.ok(attached, 'held press eventually grapples');
});

test('roof landing enters run, hold jumps, run-off exits to air', () => {
  const sim = new Sim(1337);
  const b = buildingAt(1337, 3, 4);
  sim.pos = { x: b.x, y: b.h + 3, z: b.z + 8 }; sim.vel = { x: 0, y: -12, z: -25 };
  stepN(sim, idle, 0.6);
  assert.equal(sim.state, State.RUN);
  sim.step({ hold: true, steer: 0, dive: false }); sim.events.length = 0;
  assert.ok(sim.state === State.AIR || sim.state === State.SWING, 'jump leaves the roof (grapple may catch immediately)');
  assert.ok(sim.vel.y > 4, 'roof jump launches');
});

test('front-face impact wall-climbs instead of dead-stopping', () => {
  const sim = new Sim(1337);
  const b = buildingAt(1337, 3, 4);
  sim.pos = { x: b.x, y: b.h - 14, z: b.maxZ + 6 }; sim.vel = { x: 0, y: -2, z: -34 };
  stepN(sim, idle, 0.5);
  assert.equal(sim.state, State.WALL);
  stepN(sim, idle, 3); // climb tops out or times out — either way, exits
  assert.notEqual(sim.state, State.WALL);
  assert.notEqual(sim.state, State.DEAD);
});

test('street bounce costs speed but only a dead stop kills', () => {
  const sim = new Sim(1337);
  sim.pos = { x: 0, y: 4, z: 0 }; sim.vel = { x: 0, y: -30, z: -36 };
  stepN(sim, idle, 0.4);
  assert.notEqual(sim.state, State.DEAD);
  assert.ok(sim.vel.y > 0 || sim.pos.y > 2, 'bounced back up');
});

test('every state has an exit (no stuck states)', () => {
  // Swing: hold forever -> auto-release.
  const s1 = new Sim(99);
  s1.pos = { x: 0, y: 42, z: 0 }; s1.vel = { x: 0, y: 0, z: -24 };
  s1.updatePreview(); s1.attach(s1.preview);
  stepN(s1, { hold: true, steer: 0, dive: false }, T.swing.maxTime + 0.5);
  assert.notEqual(s1.state, State.SWING);
  // Wall: no input -> timeout/top-out exit.
  const s2 = new Sim(99);
  const b = buildingAt(99, 2, 3);
  s2.pos = { x: b.maxX + 3, y: b.h - 20, z: b.z }; s2.vel = { x: -20, y: 0, z: -28 };
  stepN(s2, idle, 0.4);
  if (s2.state === State.WALL) { stepN(s2, idle, T.wall.maxTime + 1); assert.notEqual(s2.state, State.WALL); }
  // Run: no input -> runs off the roof edge.
  const s3 = new Sim(99);
  s3.pos = { x: b.x, y: b.h + 2, z: b.z + 10 }; s3.vel = { x: 0, y: -8, z: -30 };
  stepN(s3, idle, 0.5);
  if (s3.state === State.RUN) {
    // Roof-to-roof chaining is legitimate; assert it leaves the first roof.
    const first = s3.runBuilding; let left = false;
    for (let t = 0; t < 4 && !left; t += T.fixedDt) {
      s3.step(idle); s3.events.length = 0;
      if (s3.state !== State.RUN || s3.runBuilding !== first) left = true;
    }
    assert.ok(left, 'run exits the starting roof');
  }
});

test('orb chains are deterministic and collectible on the swing line', () => {
  assert.deepEqual(orbsInSegment(5, 3), orbsInSegment(5, 3));
  const sim = new Sim(5);
  const orb = orbsInSegment(5, 0)[2];
  sim.pos = { x: orb.x, y: orb.y, z: orb.z + 3 }; sim.vel = { x: 0, y: 0, z: -30 };
  stepN(sim, idle, 0.3);
  assert.ok(sim.orbsCollected >= 1 && sim.score > 0);
});

test('determinism: same seed + inputs = same trajectory', () => {
  const run = () => {
    const sim = new Sim(777); let hold = false;
    for (let t = 0; t < 30; t += T.fixedDt) {
      if (sim.state === State.AIR && !hold && sim.vel.y < 6) hold = true;
      else if (sim.state === State.SWING && sim.arcQuality() > 0.82) hold = false;
      sim.step({ hold, steer: Math.sin(t) * 0.5, dive: false }); sim.events.length = 0;
    }
    return [sim.pos.x, sim.pos.y, sim.pos.z, sim.score];
  };
  assert.deepEqual(run(), run());
});

test('scripted play: naive progresses, skilled flies (90s, 5 seeds)', () => {
  for (const seed of [1337, 42, 777, 2026, 99]) {
    const n = runPolicy(seed, 90, 'naive');
    assert.equal(n.deaths, 0, `naive seed ${seed} died`);
    assert.ok(n.distance > 2500, `naive seed ${seed} only ${n.distance}m`);
    const s = runPolicy(seed, 90, 'skilled');
    assert.equal(s.deaths, 0, `skilled seed ${seed} died`);
    assert.ok(s.distance > n.distance, `skilled should beat naive (${s.distance} vs ${n.distance})`);
    assert.ok(s.avgReleaseVy > 8, `skilled releases upward (${s.avgReleaseVy})`);
    assert.ok(s.avgSwing > 0.7 && s.avgSwing < 1.8, `swing cadence ${s.avgSwing}s`);
  }
});

test('clicking never repositions the character (position continuity)', () => {
  // Regression: attach used to set ropeLen=0.8*distance (clamped <=43m)
  // with anchors up to 84m away, so the rope constraint yanked the
  // character up to ~28m toward the anchor in a single step on click.
  for (const seed of [1337, 42, 777, 2026, 99]) {
    const sim = new Sim(seed);
    let maxExcess = 0;
    for (let i = 0; i < 120 * 30; i++) {
      const before = { ...sim.pos };
      const speedBefore = sim.speed();
      // Adversarial input: tap cycles, instant full drag-steer flips,
      // dive toggles (second finger) mid-swing and mid-flight.
      const hold = (i % 170) > 60;
      const steer = (i % 240) < 120 ? 1 : -1;
      const dive = (i % 300) > 260;
      sim.step({ hold, steer, dive }); sim.events.length = 0;
      const moved = Math.hypot(sim.pos.x - before.x, sim.pos.y - before.y, sim.pos.z - before.z);
      // Integration + bounded collision resolution (<=0.85m) is all that
      // may ever move the character in one step.
      const bound = Math.max(speedBefore, sim.speed()) * T.fixedDt + 0.85;
      maxExcess = Math.max(maxExcess, moved - bound);
      assert.ok(moved <= bound, `seed ${seed} step ${i}: moved ${moved.toFixed(2)}m, bound ${bound.toFixed(2)}m`);
      if (sim.state === State.DEAD) break;
    }
    assert.ok(maxExcess <= 0, `seed ${seed} excess ${maxExcess}`);
  }
});

test('rope starts at attach distance and reels in smoothly', () => {
  const sim = new Sim(1337);
  sim.pos = { x: 0, y: 40, z: 0 }; sim.vel = { x: 0, y: 0, z: -30 };
  sim.updatePreview();
  const a = sim.preview;
  const d = Math.hypot(a.x - sim.pos.x, a.y - sim.pos.y, a.z - sim.pos.z);
  sim.attach(a);
  assert.ok(Math.abs(sim.ropeLen - d) < 1e-9, `ropeLen ${sim.ropeLen} != attach distance ${d}`);
  let prevRope = sim.ropeLen;
  for (let t = 0; t < 1 && sim.state === State.SWING; t += T.fixedDt) {
    sim.step({ hold: true, steer: 0, dive: false }); sim.events.length = 0;
    assert.ok(prevRope - sim.ropeLen <= T.rope.reelRate * T.fixedDt + 1e-9, 'reel-in is gradual');
    prevRope = sim.ropeLen;
  }
});

test('steering ramps in as a force, never snaps', () => {
  const sim = new Sim(7);
  sim.pos = { x: 0, y: 80, z: 0 }; sim.vel = { x: 0, y: 0, z: -30 };
  sim.step({ hold: false, steer: 1, dive: false }); sim.events.length = 0;
  assert.ok(Math.abs(sim.vel.x) < 0.2, `first-step vx ${sim.vel.x} should be tiny (smoothed steer)`);
  stepN(sim, { hold: false, steer: 1, dive: false }, 0.5);
  assert.ok(sim.vel.x > 12, 'full steering authority after ramp');
});
