// Every feel constant in one place. Physics reads only this object, so a
// tuning pass never requires hunting through gameplay code.
export const TUNING = {
  fixedDt: 1 / 120,
  gravity: 26,

  // Grapple / pendulum
  anchor: {
    minAhead: 8, maxAhead: 78, maxDist: 84, minAbove: -2,
    idealAhead: 41, idealAbove: 20, idealSide: 16,
    alternateSideBonus: 260,       // score units (lower is better)
    belowPenalty: 900, deadAheadPenalty: 500,
  },
  rope: { scale: 0.80, min: 23, max: 43, reelRate: 3.0, minReeled: 20 },
  swing: {
    pump: 6.5, pumpLowSpeed: 1.8, pumpLowSpeedAt: 22,
    forwardDrive: 6, steer: 34, orbitDamp: 1.6,
    maxTime: 2.4, stuckSpeed: 9, stuckAfter: 0.85,
    autoReleaseAhead: 0.88,        // fraction of rope length past anchor
  },
  release: {
    mulBase: 1.02, mulArc: 0.09,  // velocity multiplier by arc quality u
    upBase: 2, upArc: 7,      // vy bonus
    fwdBase: 2, fwdArc: 5.5,      // extra forward speed
    perfectU: 0.8, rescueU: 0.4,
  },

  // Air / dive
  air: {
    steer: 58, drag: 0.034, maxSpeed: 62,
    driveTarget: 28, driveRampPerKm: 6, driveMax: 42, driveAccel: 26,
    terminalFall: -52,
  },
  dive: { gravityMul: 2.1, forwardAccel: 34, terminalFall: -74, exitConvert: 0.38, exitVyKeep: 0.5 },

  // Surfaces
  wall: { minSpeed: 11, climbVy: 7, maxTime: 1.25, jumpOffVx: 13, jumpOffVy: 13 },
  roof: { runTarget: 38, accel: 42, steer: 52, jumpVy: 16, jumpFwd: 7 },
  ground: { bounceKeep: 0.46, bounceMin: 9, speedCost: 0.7, deadSpeed: 10 },
  stall: { minForward: 6, after: 2.2 },

  // Input forgiveness
  input: { pressBuffer: 0.38, attachCooldown: 0.3 },

  // Orbs / score
  orbs: { collectRadius: 5.2, comboWindow: 6, basePoints: 10, maxComboMul: 8, speedKick: 1.6 },
};
