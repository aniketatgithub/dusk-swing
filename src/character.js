// Articulated low-poly character built from primitives, posed procedurally
// per simulation state. Original design: teal hoodie, coral scarf, goggles.
import * as THREE from 'three';

const MAT = {
  hoodie: new THREE.MeshLambertMaterial({ color: 0x1f8a8c }),
  pants: new THREE.MeshLambertMaterial({ color: 0x2c2a4a }),
  skin: new THREE.MeshLambertMaterial({ color: 0xe8b08a }),
  scarf: new THREE.MeshLambertMaterial({ color: 0xff5f45, side: THREE.DoubleSide }),
  shoe: new THREE.MeshLambertMaterial({ color: 0xf5f0e6 }),
  goggle: new THREE.MeshLambertMaterial({ color: 0xffd23f }),
};

function limb(r, len, mat) {
  const g = new THREE.Group();
  const m = new THREE.Mesh(new THREE.CapsuleGeometry(r, len, 3, 8), mat);
  m.position.y = -len / 2;
  g.add(m);
  return g;
}

export class Character {
  constructor(scene) {
    this.root = new THREE.Group();          // at player position (feet-ish)
    this.body = new THREE.Group();          // lean/roll applied here
    this.root.add(this.body);

    const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.34, 0.62, 4, 10), MAT.hoodie);
    torso.position.y = 1.05; this.body.add(torso);
    const hips = new THREE.Mesh(new THREE.SphereGeometry(0.32, 10, 8), MAT.pants);
    hips.position.y = 0.62; hips.scale.y = 0.8; this.body.add(hips);

    this.head = new THREE.Group(); this.head.position.y = 1.72;
    const skull = new THREE.Mesh(new THREE.SphereGeometry(0.27, 12, 10), MAT.skin);
    this.head.add(skull);
    const hood = new THREE.Mesh(new THREE.SphereGeometry(0.30, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.62), MAT.hoodie);
    hood.position.set(0, 0.05, 0.05); hood.rotation.x = -0.35; this.head.add(hood);
    const goggles = new THREE.Mesh(new THREE.TorusGeometry(0.20, 0.055, 8, 18), MAT.goggle);
    goggles.position.set(0, 0.04, -0.13); goggles.rotation.x = Math.PI / 2 - 0.25; this.head.add(goggles);
    this.body.add(this.head);

    this.armL = limb(0.11, 0.52, MAT.hoodie); this.armL.position.set(-0.42, 1.38, 0);
    this.armR = limb(0.11, 0.52, MAT.hoodie); this.armR.position.set(0.42, 1.38, 0);
    this.legL = limb(0.13, 0.55, MAT.pants); this.legL.position.set(-0.18, 0.62, 0);
    this.legR = limb(0.13, 0.55, MAT.pants); this.legR.position.set(0.18, 0.62, 0);
    for (const arm of [this.armL, this.armR]) {
      const hand = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 8), MAT.skin);
      hand.position.y = -0.62; arm.add(hand);
    }
    for (const leg of [this.legL, this.legR]) {
      const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.11, 0.34), MAT.shoe);
      shoe.position.set(0, -0.68, -0.07); leg.add(shoe);
    }
    this.body.add(this.armL, this.armR, this.legL, this.legR);

    // Scarf: chain of segments trailing behind, simulated in update().
    this.scarfSegs = [];
    let parent = this.body, y = 1.52;
    for (let i = 0; i < 5; i++) {
      const seg = new THREE.Group();
      seg.position.set(0, i === 0 ? y : 0, i === 0 ? 0.22 : 0.30);
      const cloth = new THREE.Mesh(new THREE.PlaneGeometry(0.30 - i * 0.03, 0.32), MAT.scarf);
      cloth.position.z = 0.15; cloth.rotation.x = Math.PI / 2;
      seg.add(cloth); parent.add(seg);
      this.scarfSegs.push(seg); parent = seg;
    }
    this.root.scale.setScalar(1.28);
    scene.add(this.root);
    this.phase = 0;
  }

  // pose: {state, vel, anchorSide, time}
  update(pos, vel, state, anchorSide, dt, time) {
    this.root.position.set(pos.x, pos.y - 1.0, pos.z);
    const speed = Math.hypot(vel.x, vel.y, vel.z);
    // Face velocity (mostly forward), lean into motion.
    const yaw = Math.atan2(-vel.x, -vel.z);
    this.root.rotation.y = yaw;
    const pitch = THREE.MathUtils.clamp(Math.atan2(-vel.y, Math.max(8, -vel.z)) * 0.55, -0.7, 0.9);
    this.phase += dt * (4 + speed * 0.35);
    const t = this.phase;
    const L = THREE.MathUtils.lerp;
    const set = (obj, x, z = 0) => { obj.rotation.x = L(obj.rotation.x, x, 0.35); obj.rotation.z = L(obj.rotation.z, z, 0.35); };

    if (state === 'swing') {
      this.body.rotation.x = L(this.body.rotation.x, pitch - 0.25, 0.2);
      this.body.rotation.z = L(this.body.rotation.z, -anchorSide * 0.28, 0.2);
      const grip = anchorSide > 0 ? this.armR : this.armL;
      const free = anchorSide > 0 ? this.armL : this.armR;
      set(grip, Math.PI * 0.96, anchorSide * -0.25);           // arm up to rope
      set(free, Math.sin(t * 0.7) * 0.5 + 0.6, (anchorSide > 0 ? -1 : 1) * 0.7);
      set(this.legL, 0.55 + Math.sin(t) * 0.25);                // legs trailing
      set(this.legR, 0.75 + Math.cos(t) * 0.25);
    } else if (state === 'run') {
      this.body.rotation.x = L(this.body.rotation.x, -0.32, 0.2);
      this.body.rotation.z = L(this.body.rotation.z, 0, 0.2);
      set(this.armL, Math.sin(t * 2.2) * 0.95); set(this.armR, -Math.sin(t * 2.2) * 0.95);
      set(this.legL, -Math.sin(t * 2.2) * 1.05); set(this.legR, Math.sin(t * 2.2) * 1.05);
      this.root.position.y += Math.abs(Math.sin(t * 2.2)) * 0.09;
    } else if (state === 'wall') {
      this.body.rotation.x = L(this.body.rotation.x, -0.15, 0.2);
      this.body.rotation.z = L(this.body.rotation.z, anchorSide * 0.5, 0.2);
      set(this.armL, Math.sin(t * 2.6) * 1.2 - 1.4); set(this.armR, -Math.sin(t * 2.6) * 1.2 - 1.4);
      set(this.legL, -Math.sin(t * 2.6) * 0.9); set(this.legR, Math.sin(t * 2.6) * 0.9);
    } else if (vel.y < -18) {                                  // dive tuck
      this.body.rotation.x = L(this.body.rotation.x, 0.85, 0.18);
      this.body.rotation.z = L(this.body.rotation.z, 0, 0.18);
      set(this.armL, 2.7, -0.25); set(this.armR, 2.7, 0.25);
      set(this.legL, 0.25); set(this.legR, 0.4);
    } else {                                                    // freefall spread
      this.body.rotation.x = L(this.body.rotation.x, pitch, 0.15);
      this.body.rotation.z = L(this.body.rotation.z, THREE.MathUtils.clamp(-vel.x * 0.012, -0.5, 0.5), 0.15);
      set(this.armL, 0.5 + Math.sin(time * 3.1) * 0.18, -1.05);
      set(this.armR, 0.5 + Math.cos(time * 2.7) * 0.18, 1.05);
      set(this.legL, 0.45 + Math.sin(time * 2.3) * 0.15, -0.18);
      set(this.legR, 0.6 + Math.cos(time * 2.9) * 0.15, 0.18);
    }
    // Scarf streams with speed + flutter.
    const stream = THREE.MathUtils.clamp(speed / 42, 0.15, 1.25);
    this.scarfSegs.forEach((seg, i) => {
      seg.rotation.x = L(seg.rotation.x, -0.25 * stream + Math.sin(time * 9 - i * 1.1) * 0.16 * stream, 0.4);
      seg.rotation.y = Math.sin(time * 6.3 - i * 0.9) * 0.13 * stream;
    });
  }
}
