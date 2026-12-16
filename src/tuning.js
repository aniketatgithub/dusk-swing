// Every feel constant in one place. Physics reads only this object, so a
// tuning pass never requires hunting through gameplay code.
export const TUNING = {
  fixedDt: 1 / 120,
  gravity: 26,

  // Grapple / pendulum
  anchor: {
    minAhead: 8, maxAhead: 78, maxDist: 64, minAbove: -2,
    idealAhead: 41, idealAbove: 20, idealSide: 16,
    alternateSideBonus: 260,       // score units (lower is better)
    belowPenalty: 900, deadAheadPenalty: 500,
  },
  rope: { scale: 0.65, min: 23, max: 43, reelRate: 14.0, slowReelRate: 2.0, minReeled: 20 },
  swing: {
    pump: 11, pumpLowSpeed: 1.8, pumpLowSpeedAt: 22,
    forwardDrive: 8, steer: 34, orbitDamp: 1.6,
    maxTime: 2.4, stuckSpeed: 9, stuckAfter: 0.85,
    autoReleaseAhead: 0.88,        // fraction of rope length past anchor
  },
  // Release is momentum-only (no velocity snap); these only grade it.
  release: { perfectU: 0.8, rescueU: 0.4 },

  // Air / dive
  air: {
    steer: 58, drag: 0.034, maxSpeed: 62,
    driveTarget: 28, driveRampPerKm: 6, driveMax: 42, driveAccel: 26,
    terminalFall: -52,
  },
  dive: { gravityMul: 2.1, forwardAccel: 34, terminalFall: -74, exitConvert: 0.6, exitVyKeep: 0.5 },

  // Surfaces
  wall: { minSpeed: 11, climbVy: 7, maxTime: 1.25, jumpOffVx: 13, jumpOffVy: 13 },
  roof: { runTarget: 38, accel: 42, steer: 52, jumpVy: 16, jumpFwd: 7 },
  ground: { bounceKeep: 0.46, bounceMin: 9, speedCost: 0.7, deadSpeed: 10 },
  stall: { minForward: 6, after: 2.2 },

  // Input forgiveness
  input: { pressBuffer: 0.38, attachCooldown: 0.3, steerRate: 6 },

  // Orbs / score
  orbs: { collectRadius: 5.2, comboWindow: 6, basePoints: 10, maxComboMul: 8, speedKick: 1.6 },
};
