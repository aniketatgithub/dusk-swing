// Pure simulation core: no DOM, no Three.js, no Math.random, no Date.
// Fixed-step, deterministic given (seed, input sequence). Rendering reads
// state; it never writes it. Unit-tested in tests/physics.test.mjs.
import { TUNING as T } from './tuning.js';
import { clamp } from './rng.js';
import { anchorCandidates, buildingsNear, orbsInSegment, ORB_SEGMENT } from './city.js';

export const State = { AIR: 'air', SWING: 'swing', WALL: 'wall', RUN: 'run', DEAD: 'dead' };

export class Sim {
  constructor(seed = 1337) {
    this.seed = seed;
    this.reset();
  }

  reset() {
    this.pos = { x: 0, y: 52, z: 6 };
    this.prevPos = { ...this.pos };
    this.vel = { x: 0, y: 0, z: -30 };
    this.state = State.AIR;
    this.time = 0;
    this.anchor = null;          // {x,y,z,side,building}
    this.preview = null;         // next anchor the reticle shows
    this.ropeLen = 0;
    this.ropeTarget = 0;
    this.steer = 0;              // smoothed steering (force input, never positional)
    this.diveExit = null;        // {dvz, t} gradual dive-exit conversion
    this.swingTime = 0;
    this.wallTime = 0;
    this.wallSide = 0;           // sign of wall face normal x (side walls)
    this.wallNormal = { x: 0, z: 0 };
    this.wallBuilding = null;
    this.wallIgnore = null; this.wallIgnoreUntil = 0;
    this.runBuilding = null;
    this.lastSide = 0;
    this.prevHold = false;
    this.pressBufferedAt = -99;  // time of last unconsumed hold press
    this.attachReadyAt = 0;
    this.holdAttachArmed = false; // attach while holding (after roof jump)
    this.diving = false;
    this.stallTime = 0;
    this.distance = 0;
    this.orbsCollected = 0;
    this.score = 0;
    this.combo = 0;
    this.comboExpiresAt = 0;
    this.collectedOrbs = new Set();
    this.events = [];            // drained by presentation layer each frame
    this.stats = { swings: 0, releases: 0, perfect: 0, deaths: 0, maxSpeed: 0, swingDurations: [] };
    this.updatePreview();
  }

  speed() { return Math.hypot(this.vel.x, this.vel.y, this.vel.z); }
  forwardSpeed() { return -this.vel.z; }

  // ---- anchor aim-assist -------------------------------------------------
  scoreAnchor(a) {
    const A = T.anchor;
    const ahead = this.pos.z - a.z;
    const above = a.y - this.pos.y;
    const side = Math.abs(a.x - this.pos.x);
    let s = (ahead - A.idealAhead) ** 2 * 1.4
          + (above - A.idealAbove) ** 2 * 2.2
          + (side - A.idealSide) ** 2 * 1.1;
    if (above < 2) s += A.belowPenalty + (2 - above) * 120;
    if (side < 6) s += A.deadAheadPenalty;               // dead-ahead = face-plant arc
    if (this.lastSide !== 0 && a.side === this.lastSide) s += A.alternateSideBonus;
    return s;
  }

  findAnchor() {
    const A = T.anchor;
    let best = null, bestScore = Infinity;
    for (const a of anchorCandidates(this.seed, this.pos, A.maxAhead)) {
      const ahead = this.pos.z - a.z;
      if (ahead < A.minAhead || ahead > A.maxAhead) continue;
      if (a.y - this.pos.y < A.minAbove) continue;
      const d = Math.hypot(a.x - this.pos.x, a.y - this.pos.y, a.z - this.pos.z);
      if (d > A.maxDist || d < 14) continue;
      const s = this.scoreAnchor(a);
      if (s < bestScore) { bestScore = s; best = a; }
    }
    return best;
  }

  updatePreview() {
    this.preview = (this.state === State.AIR || this.state === State.RUN) ? this.findAnchor() : null;
  }

  attach(anchor) {
    this.anchor = anchor;
    this.lastSide = anchor.side;
    const d = Math.hypot(anchor.x - this.pos.x, anchor.y - this.pos.y, anchor.z - this.pos.z);
    // Rope starts exactly at attach distance: clicking never moves the
    // character. It then reels in smoothly toward the target length.
    this.ropeLen = d;
    this.ropeTarget = clamp(d * T.rope.scale, T.rope.min, T.rope.max);
    this.state = State.SWING;
    this.swingTime = 0;
    this.stats.swings++;
    this.pressBufferedAt = -99;
    this.holdAttachArmed = false;
    this.events.push({ type: 'attach', anchor });
  }

  // Arc quality 0..1: how far past the anchor (forward) the player is,
  // blended with upward velocity. Pure function, unit-tested.
  arcQuality() {
    if (!this.anchor) return 0;
    const fwd = (this.anchor.z - this.pos.z) / Math.max(this.ropeLen, 1);
    const up = clamp(this.vel.y / 22, -0.4, 0.6);
    return clamp(0.55 + fwd * 0.75 + up * 0.35, 0, 1);
  }


  release(rescue = false) {
    if (this.state !== State.SWING) return;
    let u = this.arcQuality();
    if (rescue) u = Math.max(u, T.release.rescueU);
    // Momentum only: releasing never snaps velocity. Speed is built by
    // gravity, pumping and reel-in during the swing itself.
    this.stats.releases++;
    this.stats.swingDurations.push(this.swingTime);
    if (u >= T.release.perfectU) this.stats.perfect++;
    this.events.push({ type: 'release', u, perfect: u >= T.release.perfectU });
    const sp = this.speed();
    if (sp > T.air.maxSpeed) { const s = T.air.maxSpeed / sp; this.vel.x *= s; this.vel.y *= s; this.vel.z *= s; }
    this.anchor = null;
    this.state = State.AIR;
    this.attachReadyAt = this.time + T.input.attachCooldown;
  }

  die() {
    if (this.state === State.DEAD) return;
    this.state = State.DEAD;
    this.stats.deaths++;
    this.events.push({ type: 'death' });
  }

  // ---- main step ----------------------------------------------------------
  // input: { hold:boolean, steer:-1..1, dive:boolean }
  step(input, dt = T.fixedDt) {
    if (this.state === State.DEAD) return;
    this.prevPos = { ...this.pos };
    this.time += dt;
    const holdPressed = input.hold && !this.prevHold;
    const holdReleased = !input.hold && this.prevHold;
    if (holdPressed) { this.pressBufferedAt = this.time; if (this.state === State.AIR) this.holdAttachArmed = true; }
    if (holdReleased) this.holdAttachArmed = false;
    const buffered = this.time - this.pressBufferedAt <= T.input.pressBuffer;

    // Dive exit conversion (before state logic so it applies in air/swing).
    const wantDive = !!input.dive && this.state === State.AIR;
    if (this.diving && !wantDive && this.vel.y < -14) {
      // Convert fall to forward speed gradually over ~0.3s (force, not snap).
      this.diveExit = { rate: Math.abs(this.vel.y) * T.dive.exitConvert / 0.3, t: 0.3 };
      this.events.push({ type: 'diveExit' });
    }
    this.diving = wantDive;

    if (holdReleased && this.state === State.SWING) this.release(false);

    // Steering is a smoothed force input: drag/key changes ramp in over
    // ~0.3s, they never reposition the character.
    const steerDelta = clamp((input.steer || 0) - this.steer, -dt * T.input.steerRate, dt * T.input.steerRate);
    this.steer += steerDelta;
    const inp = { ...input, steer: this.steer };
    switch (this.state) {
      case State.SWING: this.stepSwing(inp, dt); break;
      case State.WALL: this.stepWall(inp, dt, holdPressed); break;
      case State.RUN: this.stepRun(inp, dt, holdPressed); break;
      default: this.stepAir(inp, dt);
    }

    // Attach: buffered press (or armed hold after a roof jump) in air.
    // A press is never whiffed: it stays buffered until an anchor exists.
    if (this.state === State.AIR && this.time >= this.attachReadyAt
        && (buffered || (input.hold && this.holdAttachArmed))) {
      const a = this.findAnchor();
      if (a) this.attach(a);
    }

    this.collide(dt);
    { const sp = this.speed(); if (sp > T.air.maxSpeed + 6) { const s = (T.air.maxSpeed + 6) / sp; this.vel.x *= s; this.vel.y *= s; this.vel.z *= s; } }
    this.collectOrbs();
    this.distance = Math.max(this.distance, -this.pos.z);
    this.stats.maxSpeed = Math.max(this.stats.maxSpeed, this.speed());

    // Stall death: only a genuine dead stop ends the run.
    if (this.forwardSpeed() < T.stall.minForward && this.state !== State.SWING) {
      this.stallTime += dt;
      if (this.stallTime > T.stall.after) this.die();
    } else this.stallTime = 0;

    if (this.combo > 0 && this.time > this.comboExpiresAt) this.combo = 0;
    this.prevHold = !!input.hold;
    this.updatePreview();
  }

  stepSwing(input, dt) {
    this.swingTime += dt;
    const v = this.vel, p = this.pos, a = this.anchor;
    v.y -= T.gravity * dt;
    // Pump: tangential acceleration along velocity, stronger when slow and
    // near the bottom of the arc — this is what makes speed build.
    const rx = p.x - a.x, ry = p.y - a.y, rz = p.z - a.z;
    const rl = Math.hypot(rx, ry, rz) || 1;
    const speed = this.speed();
    if (speed > 1) {
      const bottomness = clamp(-ry / rl, 0, 1);
      const lowBoost = speed < T.swing.pumpLowSpeedAt ? T.swing.pumpLowSpeed : 1;
      const pump = T.swing.pump * lowBoost * (0.35 + 0.65 * bottomness);
      v.x += (v.x / speed) * pump * dt;
      v.y += (v.y / speed) * pump * dt;
      v.z += (v.z / speed) * pump * dt;
    }
    v.z -= T.swing.forwardDrive * dt;
    v.x += input.steer * T.swing.steer * dt;
    // Damp sideways orbit so arcs stay readable.
    v.x *= Math.exp(-T.swing.orbitDamp * dt * 0.35);

    p.x += v.x * dt; p.y += v.y * dt; p.z += v.z * dt;

    // Reel in, then taut-rope constraint (only when rope is stretched).
    const reel = this.ropeLen > this.ropeTarget ? T.rope.reelRate : T.rope.slowReelRate;
    this.ropeLen = Math.max(T.rope.minReeled, this.ropeLen - reel * dt);
    const dx = p.x - a.x, dy = p.y - a.y, dz = p.z - a.z;
    const d = Math.hypot(dx, dy, dz);
    if (d > this.ropeLen) {
      const s = this.ropeLen / d;
      p.x = a.x + dx * s; p.y = a.y + dy * s; p.z = a.z + dz * s;
      const nx = dx / d, ny = dy / d, nz = dz / d;
      const radial = v.x * nx + v.y * ny + v.z * nz;
      if (radial > 0) { v.x -= radial * nx; v.y -= radial * ny; v.z -= radial * nz; }
    }

    const sp2 = this.speed();
    if (sp2 > T.air.maxSpeed) { const s = T.air.maxSpeed / sp2; v.x *= s; v.y *= s; v.z *= s; }
    // Anti-stuck exits: every swing ends, one way or another.
    const aheadFrac = (a.z - p.z) / Math.max(this.ropeLen, 1);
    if (this.swingTime > T.swing.maxTime || aheadFrac > T.swing.autoReleaseAhead
        || (this.swingTime > T.swing.stuckAfter && this.speed() < T.swing.stuckSpeed)) {
      this.release(true);
    }
  }

  stepAir(input, dt) {
    const v = this.vel, p = this.pos;
    const g = T.gravity * (this.diving ? T.dive.gravityMul : 1);
    v.y -= g * dt;
    v.x += input.steer * T.air.steer * dt;
    // Forward drive toward a target that ramps with distance (difficulty).
    const target = Math.min(T.air.driveMax, T.air.driveTarget + (this.distance / 1000) * T.air.driveRampPerKm);
    if (this.forwardSpeed() < target) v.z -= T.air.driveAccel * dt;
    if (this.diving) v.z -= T.dive.forwardAccel * dt;
    if (this.diveExit) {
      v.z -= this.diveExit.rate * dt;
      v.y += Math.abs(v.y) * (1 - T.dive.exitVyKeep) * dt / 0.3 * 0.5;
      this.diveExit.t -= dt;
      if (this.diveExit.t <= 0) this.diveExit = null;
    }
    const dragK = Math.exp(-T.air.drag * this.speed() * dt);
    v.x *= dragK; v.z *= dragK;
    v.y = Math.max(v.y, this.diving ? T.dive.terminalFall : T.air.terminalFall);
    const sp = this.speed();
    if (sp > T.air.maxSpeed) { const s = T.air.maxSpeed / sp; v.x *= s; v.y *= s; v.z *= s; }
    p.x += v.x * dt; p.y += v.y * dt; p.z += v.z * dt;
    // Soft avenue walls: steer back toward the corridor, never a hard stop.
    if (Math.abs(p.x) > 46) v.x -= Math.sign(p.x) * 70 * dt;
  }

  stepWall(input, dt, holdPressed) {
    const v = this.vel, p = this.pos, b = this.wallBuilding;
    this.wallTime += dt;
    v.y += (T.wall.climbVy - v.y) * Math.min(1, dt * 6);   // climb
    if (this.wallNormal.x !== 0) {                          // side wall: run along z
      v.z -= 10 * dt; p.z += v.z * dt; p.x += v.x * dt; v.x *= Math.exp(-8 * dt);
    } else {                                                // front face: strafe with steer
      v.x += input.steer * 40 * dt; v.x *= Math.exp(-3 * dt);
      p.x += v.x * dt; v.z *= Math.exp(-8 * dt);
    }
    p.y += v.y * dt;
    if (b && p.y >= b.h + 0.6) {                            // topped out -> roof run
      p.y = b.h + 1.1; v.y = 0; v.z = Math.min(v.z, -18);
      this.state = State.RUN; this.runBuilding = b; this.wallBuilding = null;
    this.wallIgnore = null; this.wallIgnoreUntil = 0;
      this.events.push({ type: 'land' });
      return;
    }
    const pastEdge = b && (this.wallNormal.x !== 0
      ? (p.z < b.minZ - 1 || p.z > b.maxZ + 1)
      : (p.x < b.minX - 1 || p.x > b.maxX + 1));
    const steerAway = this.wallNormal.x !== 0 && input.steer * this.wallNormal.x < -0.5;
    if (holdPressed || steerAway || pastEdge || this.wallTime > T.wall.maxTime) {
      v.x += this.wallNormal.x * T.wall.jumpOffVx;
      if (this.wallNormal.z !== 0) v.z = Math.min(v.z, -16); // kick forward off the face
      v.y = Math.max(v.y, T.wall.jumpOffVy);
      this.state = State.AIR; this.wallBuilding = null;
    this.wallIgnore = null; this.wallIgnoreUntil = 0;
      this.events.push({ type: 'wallJump' });
    }
  }

  stepRun(input, dt, holdPressed) {
    const v = this.vel, p = this.pos, b = this.runBuilding;
    if (!b) { this.state = State.AIR; return; }
    v.x += input.steer * T.roof.steer * dt;
    v.x *= Math.exp(-3 * dt);
    if (this.forwardSpeed() < T.roof.runTarget) v.z -= T.roof.accel * dt;
    p.x += v.x * dt; p.z += v.z * dt; p.y = b.h + 1.1; v.y = 0;
    const offRoof = p.x < b.minX - 0.5 || p.x > b.maxX + 0.5 || p.z < b.minZ - 0.5 || p.z > b.maxZ + 0.5;
    if (holdPressed) {
      v.y = T.roof.jumpVy; v.z -= T.roof.jumpFwd;
      this.state = State.AIR;
      this.holdAttachArmed = true;   // keep holding -> grapple mid-jump
      this.events.push({ type: 'roofJump' });
    } else if (offRoof) {
      this.state = State.AIR;
      this.events.push({ type: 'runOff' });
    }
  }

  // ---- collisions ---------------------------------------------------------
  collide() {
    const p = this.pos, v = this.vel, R = 0.9;
    // Street: bounce at a speed cost; death only on a dead stop.
    if (p.y < 1.2) {
      p.y = 1.2;
      if (this.state === State.SWING) this.release(true);
      const impact = Math.abs(v.y);
      v.y = Math.max(T.ground.bounceMin, impact * T.ground.bounceKeep);
      v.z *= T.ground.speedCost; v.x *= T.ground.speedCost;
      this.state = State.AIR;
      this.events.push({ type: 'bounce', impact });
      if (this.speed() < T.ground.deadSpeed) this.die();
      return;
    }
    for (const b of buildingsNear(this.seed, p.x, p.z, R)) {
      if (this.anchor && b === this.anchor.building) continue; // anchor tower exempt
      if (this.state === State.WALL && b === this.wallBuilding) continue; // climbing it
      if (b === this.wallIgnore && this.time < this.wallIgnoreUntil) continue; // just jumped off
      if (p.x < b.minX - R || p.x > b.maxX + R || p.z < b.minZ - R || p.z > b.maxZ + R) continue;
      if (p.y > b.h + R || p.y < 0) continue;
      const penTop = (b.h + R) - p.y;
      const penL = p.x - (b.minX - R), penR = (b.maxX + R) - p.x;
      const penBack = p.z - (b.minZ - R), penFront = (b.maxZ + R) - p.z;
      const minPen = Math.min(penTop, penL, penR, penBack, penFront);
      if (minPen === penTop && v.y <= 2) {
        // Land on roof.
        if (this.state === State.SWING) this.release(true);
        p.y = b.h + 1.1; v.y = 0;
        if (this.state !== State.RUN) this.events.push({ type: 'land' });
        this.state = State.RUN; this.runBuilding = b;
      } else if (minPen === penL || minPen === penR) {
        const side = minPen === penL ? -1 : 1;   // outward normal sign
        p.x = side < 0 ? b.minX - R : b.maxX + R;
        if (this.state === State.SWING && Math.abs(v.x) > 16) this.release(true);
        if (this.speed() > T.wall.minSpeed && this.state !== State.RUN) {
          if (this.state !== State.WALL) this.events.push({ type: 'wallRun' });
          this.state = State.WALL; this.wallSide = side; this.wallTime = 0;
          this.wallNormal = { x: side, z: 0 }; this.wallBuilding = b;
          if (this.anchor) { this.anchor = null; }
        }
        v.x = Math.max(0, v.x * side) * side;
      } else {
        // Front face: wall-climb it (never a repeated dead-stop trap).
        p.z = minPen === penFront ? b.maxZ + R : b.minZ - R;
        if (this.state === State.SWING) this.release(true);
        if (this.state !== State.RUN && this.speed() > T.wall.minSpeed) {
          this.state = State.WALL; this.wallTime = 0;
          this.wallNormal = { x: 0, z: minPen === penFront ? 1 : -1 };
          this.wallBuilding = b;
          v.z = 0; v.y = Math.max(v.y, 5);
          this.events.push({ type: 'wallRun' });
        } else {
          v.y = Math.max(v.y, 9); v.z = Math.min(v.z, -14);
          if (this.state !== State.RUN) this.state = State.AIR;
          this.events.push({ type: 'faceSlide' });
        }
      }
    }
    if (this.state === State.RUN && this.runBuilding) {
      const b = this.runBuilding;
      if (p.z < b.minZ - 0.5 || p.x < b.minX - 0.5 || p.x > b.maxX + 0.5) {
        this.state = State.AIR; this.runBuilding = null;
      }
    }
  }

  collectOrbs() {
    const seg = Math.max(0, Math.floor((-this.pos.z - 40) / ORB_SEGMENT));
    for (const s of [seg, seg + 1]) {
      for (const o of orbsInSegment(this.seed, s)) {
        if (this.collectedOrbs.has(o.id)) continue;
        const d = Math.hypot(o.x - this.pos.x, o.y - this.pos.y, o.z - this.pos.z);
        if (d < T.orbs.collectRadius) {
          this.collectedOrbs.add(o.id);
          this.orbsCollected++;
          this.combo = this.time <= this.comboExpiresAt ? this.combo + 1 : 1;
          this.comboExpiresAt = this.time + T.orbs.comboWindow;
          const pts = T.orbs.basePoints * Math.min(this.combo, T.orbs.maxComboMul);
          this.score += pts;
          this.vel.z -= T.orbs.speedKick;
          this.events.push({ type: 'orb', orb: o, combo: this.combo, pts });
        }
      }
    }
  }
}
