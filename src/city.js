// Pure procedural city. Layout is designed around the swing corridor:
// a wide avenue at x=0 flanked by inner towers whose top inner corners are
// the grapple anchors. Building heights vary smoothly (neighbour-averaged
// hash) so anchors form a readable rhythm instead of random spikes.
import { hash01, lerp } from './rng.js';

export const ROW_SPACING = 42;          // metres between building rows
export const COLUMNS = [                // x centre, width
  { x: -98, w: 30 }, { x: -65, w: 28 }, { x: -33, w: 28 },
  { x: 33, w: 28 }, { x: 65, w: 28 }, { x: 98, w: 30 },
];
export const INNER_FACE = 19;           // |x| of inner towers' avenue face
export const BUILDING_DEPTH = 31;

function rawHeight(seed, col, row) {
  const inner = col === 2 || col === 3;
  const r = hash01(seed, col, row, 7);
  // Inner towers: 34-72m (swing corridor). Outer: taller backdrop.
  return inner ? lerp(46, 79, r) : lerp(52, 102, r);
}

export function buildingAt(seed, col, row) {
  const c = COLUMNS[col];
  // Smooth heights along z so consecutive anchors don't jump wildly.
  const h = 0.5 * rawHeight(seed, col, row)
          + 0.25 * rawHeight(seed, col, row - 1)
          + 0.25 * rawHeight(seed, col, row + 1);
  const z = -row * ROW_SPACING;
  return {
    col, row, x: c.x, z, w: c.w, d: BUILDING_DEPTH, h,
    minX: c.x - c.w / 2, maxX: c.x + c.w / 2,
    minZ: z - BUILDING_DEPTH / 2, maxZ: z + BUILDING_DEPTH / 2,
    seed: hash01(seed, col, row, 13),
  };
}

export const rowOf = z => Math.round(-z / ROW_SPACING);

// Buildings whose AABBs could touch a sphere at (x,y,z) radius r.
export function buildingsNear(seed, x, z, r = 4) {
  const out = [];
  const rowC = rowOf(z), span = Math.ceil((r + BUILDING_DEPTH / 2) / ROW_SPACING) + 1;
  for (let col = 0; col < COLUMNS.length; col++) {
    const c = COLUMNS[col];
    if (x + r < c.x - c.w / 2 || x - r > c.x + c.w / 2) continue;
    for (let row = rowC - span; row <= rowC + span; row++) out.push(buildingAt(seed, col, row));
  }
  return out;
}

// Grapple anchor candidates: top inner corners of the two avenue columns.
export function anchorCandidates(seed, pos, maxAhead) {
  const out = [];
  const rowStart = rowOf(pos.z) - 1;
  const rows = Math.ceil(maxAhead / ROW_SPACING) + 2;
  for (const col of [2, 3]) {
    const sign = col === 2 ? -1 : 1;
    for (let i = 0; i < rows; i++) {
      const b = buildingAt(seed, col, rowStart + i);
      out.push({
        x: sign * (INNER_FACE + 0.6), y: b.h + 1.2, z: b.z,
        side: sign, building: b,
      });
    }
  }
  return out;
}

// Orb chains lie on natural swing lines: a shallow arc across the avenue
// every ~170m, alternating sweep direction.
export const ORB_SEGMENT = 170;
export function orbsInSegment(seed, seg) {
  const orbs = [];
  const dir = hash01(seed, seg, 3, 21) > 0.5 ? 1 : -1;
  const baseY = lerp(29, 41, hash01(seed, seg, 5, 23));
  const z0 = -seg * ORB_SEGMENT - 110;
  for (let i = 0; i < 5; i++) {
    const t = i / 4;
    orbs.push({
      id: seg * 5 + i,
      x: dir * lerp(-13, 13, t),
      y: baseY + Math.sin(t * Math.PI) * 7 - t * 3,
      z: z0 - i * 15,
    });
  }
  return orbs;
}
