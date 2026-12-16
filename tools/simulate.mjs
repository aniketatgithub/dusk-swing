// Scripted-play simulation through the real physics core.
// naive: fixed hold/release rhythm, no steering skill.
// skilled: releases at arc quality >0.82, dives when high, steers to centre.
import { Sim, State } from '../src/physics.js';

export function runPolicy(seed, seconds, policy) {
  const sim = new Sim(seed);
  const dt = 1 / 120;
  let hold = false, phase = 0, airTime = 0, swingTime = 0, speedSum = 0, samples = 0;
  const releaseVy = [];
  for (let t = 0; t < seconds; t += dt) {
    let steer = 0, dive = false;
    if (policy === 'naive') {
      phase += dt;
      if (!hold && phase > 0.65) { hold = true; phase = 0; }
      else if (hold && phase > 1.35) { hold = false; phase = 0; }
      steer = Math.sin(t * 0.7) * 0.4;
    } else {
      if (sim.state === State.AIR || sim.state === State.RUN || sim.state === State.WALL) {
        if (!hold && sim.vel.y < 6) hold = true;
        dive = sim.pos.y > 62 && sim.vel.y < -4;
      } else if (sim.state === State.SWING) {
        if (sim.anchor && (sim.anchor.z - sim.pos.z) / sim.ropeLen > 0.45) hold = false; // release past the anchor, top of arc
      }
      steer = Math.max(-1, Math.min(1, -sim.pos.x / 18 - sim.vel.x / 40));
    }
    const wasSwing = sim.state === State.SWING;
    sim.step({ hold, steer, dive }, dt);
    if (wasSwing && sim.state !== State.SWING) releaseVy.push(sim.vel.y);
    if (sim.state === State.AIR) airTime += dt;
    if (sim.state === State.SWING) swingTime += dt;
    speedSum += sim.speed(); samples++;
    sim.events.length = 0;
    if (sim.state === State.DEAD) break;
  }
  const durs = sim.stats.swingDurations;
  return {
    seed, policy, distance: Math.round(sim.distance), time: +sim.time.toFixed(1),
    avgSpeed: +(speedSum / samples).toFixed(1), maxSpeed: +sim.stats.maxSpeed.toFixed(1),
    swings: sim.stats.swings, releases: sim.stats.releases, perfect: sim.stats.perfect,
    deaths: sim.stats.deaths, orbs: sim.orbsCollected, score: sim.score,
    avgSwing: durs.length ? +(durs.reduce((a, b) => a + b, 0) / durs.length).toFixed(2) : 0,
    airFrac: +(airTime / sim.time).toFixed(2),
    avgReleaseVy: releaseVy.length ? +(releaseVy.reduce((a, b) => a + b, 0) / releaseVy.length).toFixed(1) : 0,
    endState: sim.state,
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  for (const policy of ['naive', 'skilled'])
    for (const seed of [1337, 42, 777, 2026, 99])
      console.log(JSON.stringify(runPolicy(seed, 90, policy)));
}
