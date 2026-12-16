// Chase camera: anticipates velocity, pulls back + widens FOV with speed,
// stays out of the avenue walls, never clips below street level.
import * as THREE from 'three';

export class ChaseCamera {
  constructor() {
    this.cam = new THREE.PerspectiveCamera(68, 1, 0.1, 1600);
    this.pos = new THREE.Vector3(0, 58, 26);
    this.look = new THREE.Vector3(0, 48, -30);
    this.shake = 0;
    this._desired = new THREE.Vector3();
    this._lookTarget = new THREE.Vector3();
  }
  resize(w, h) { this.cam.aspect = w / h; this.cam.updateProjectionMatrix(); }
  addShake(amount) { this.shake = Math.min(0.7, this.shake + amount); }
  snapTo(playerPos) {
    this.pos.set(playerPos.x * 0.55, playerPos.y + 7, playerPos.z + 19);
    this.look.set(playerPos.x, playerPos.y + 2, playerPos.z - 24);
  }
  update(playerPos, vel, dt, titleMode = false) {
    const speed = Math.hypot(vel.x, vel.y, vel.z);
    const back = titleMode ? 27 : 13.5 + Math.min(7.5, speed * 0.14);
    const up = titleMode ? 9 : 4.6 + Math.min(3, speed * 0.045);
    this._desired.set(
      THREE.MathUtils.clamp(playerPos.x * 0.58 + vel.x * 0.10, -26, 26),
      Math.max(4.5, playerPos.y + up),
      playerPos.z + back);
    const k = 1 - Math.exp(-dt * (titleMode ? 1.6 : 5.2));
    this.pos.lerp(this._desired, k);
    this._lookTarget.set(
      playerPos.x + vel.x * 0.22,
      playerPos.y + 1.6 + vel.y * 0.10,
      playerPos.z - 20 + vel.z * 0.28);
    this.look.lerp(this._lookTarget, 1 - Math.exp(-dt * 7));
    this.cam.position.copy(this.pos);
    if (this.shake > 0.003) {
      this.cam.position.x += (Math.random() - 0.5) * this.shake;
      this.cam.position.y += (Math.random() - 0.5) * this.shake;
      this.shake *= Math.exp(-dt * 7);
    }
    this.cam.lookAt(this.look);
    const targetFov = titleMode ? 62 : 66 + Math.min(15, Math.max(0, speed - 26) * 0.42);
    if (Math.abs(this.cam.fov - targetFov) > 0.05) {
      this.cam.fov += (targetFov - this.cam.fov) * Math.min(1, dt * 4);
      this.cam.updateProjectionMatrix();
    }
  }
}
