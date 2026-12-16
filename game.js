import * as THREE from 'three';

// ---------- renderer / scene ----------
const canvas = document.getElementById('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
const isCoarse = matchMedia('(pointer: coarse)').matches;
renderer.setPixelRatio(Math.min(devicePixelRatio, isCoarse ? 1.75 : 2));
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x2a1450);
scene.fog = new THREE.Fog(0x59306e, 90, 340);
const camera = new THREE.PerspectiveCamera(66, 1, 0.1, 600);

scene.add(new THREE.HemisphereLight(0xffc490, 0x3a2060, 1.5));
const sun = new THREE.DirectionalLight(0xff9a5c, 2.0);
sun.position.set(-60, 80, -120);
scene.add(sun);

// gradient sky dome (cheap shader)
const sky = new THREE.Mesh(
  new THREE.SphereGeometry(480, 24, 16),
  new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    vertexShader: 'varying vec3 vP; void main(){ vP=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
    fragmentShader: `varying vec3 vP;
      void main(){ float h = normalize(vP).y;
        vec3 top=vec3(0.10,0.05,0.30), mid=vec3(0.55,0.20,0.48), low=vec3(1.0,0.48,0.25);
        vec3 c = h>0.25 ? mix(mid,top,smoothstep(0.25,0.85,h)) : mix(low,mid,smoothstep(-0.08,0.25,h));
        gl_FragColor=vec4(c,1.0); }`
  })
);
scene.add(sky);

// sun disc sprite
function discTexture(inner, outer) {
  const cv = document.createElement('canvas'); cv.width = cv.height = 128;
  const g = cv.getContext('2d');
  const grad = g.createRadialGradient(64, 64, 4, 64, 64, 64);
  grad.addColorStop(0, inner); grad.addColorStop(0.35, outer); grad.addColorStop(1, 'rgba(255,120,60,0)');
  g.fillStyle = grad; g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(cv);
}
const sunSprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: discTexture('#fff3d6', 'rgba(255,150,80,.85)'), fog: false, depthWrite: false }));
sunSprite.scale.setScalar(190);
scene.add(sunSprite);

// ---------- city (instanced, recycled rows) ----------
const BLOCK = 44, FOOT = 27, COLS = isCoarse ? 9 : 11, ROWS = isCoarse ? 16 : 20;
function windowTexture() {
  const cv = document.createElement('canvas'); cv.width = 128; cv.height = 256;
  const g = cv.getContext('2d');
  g.fillStyle = '#9a86b8'; g.fillRect(0, 0, 128, 256);
  for (let y = 8; y < 248; y += 16) for (let x = 8; x < 120; x += 16) {
    const lit = Math.random();
    g.fillStyle = lit > 0.45 ? (lit > 0.85 ? '#ffe9b0' : '#ffb37a') : 'rgba(255,255,255,.07)';
    g.fillRect(x, y, 9, 10);
  }
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(3, 7);
  return t;
}
const buildingGeo = new THREE.BoxGeometry(1, 1, 1);
buildingGeo.translate(0, 0.5, 0);
const buildingMat = new THREE.MeshLambertMaterial({ map: windowTexture() });
const COUNT = COLS * ROWS;
const city = new THREE.InstancedMesh(buildingGeo, buildingMat, COUNT);
city.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
scene.add(city);

const palette = [0xc9a0dc, 0xa884cc, 0xdc9ec4, 0x9484d4, 0xe0a8a0, 0xb49ae0].map(c => new THREE.Color(c));
const buildings = []; // {x,z,w,d,h,row}
const dummy = new THREE.Object3D();
let frontRowZ = 0; // z of the furthest generated row (most negative)

function placeBuilding(i, col, rowZ) {
  const x = (col - (COLS - 1) / 2) * BLOCK + (Math.random() - 0.5) * 6;
  const centerBoost = 1 - Math.abs(col - (COLS - 1) / 2) / COLS;
  const h = 24 + Math.random() * 48 * (0.55 + centerBoost);
  const w = FOOT * (0.8 + Math.random() * 0.35);
  buildings[i] = { x, z: rowZ, w, d: w, h };
  dummy.position.set(x, 0, rowZ);
  dummy.scale.set(w, h, w);
  dummy.rotation.set(0, 0, 0);
  dummy.updateMatrix();
  city.setMatrixAt(i, dummy.matrix);
  city.setColorAt(i, palette[(Math.random() * palette.length) | 0]);
}
function buildCity() {
  let i = 0;
  for (let r = 0; r < ROWS; r++) {
    const rowZ = 30 - r * BLOCK;
    for (let c = 0; c < COLS; c++) placeBuilding(i++, c, rowZ);
    frontRowZ = rowZ;
  }
  city.instanceMatrix.needsUpdate = true;
  if (city.instanceColor) city.instanceColor.needsUpdate = true;
}
buildCity();

// ground (streets) follows player
const ground = new THREE.Mesh(
  new THREE.PlaneGeometry(700, 900),
  new THREE.MeshLambertMaterial({ color: 0x1d0f38 })
);
ground.rotation.x = -Math.PI / 2;
scene.add(ground);

// ---------- player ----------
const player = new THREE.Group();
const suit = new THREE.MeshLambertMaterial({ color: 0x12c2b8 });
const dark = new THREE.MeshLambertMaterial({ color: 0x173a5e });
const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.42, 0.95, 4, 10), suit);
const head = new THREE.Mesh(new THREE.SphereGeometry(0.36, 14, 12), new THREE.MeshLambertMaterial({ color: 0xf2c49b }));
head.position.y = 1.05;
const cap = new THREE.Mesh(new THREE.SphereGeometry(0.39, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshLambertMaterial({ color: 0xff7a45 }));
cap.position.y = 1.1;
const scarf = new THREE.Mesh(new THREE.ConeGeometry(0.3, 1.5, 8), new THREE.MeshLambertMaterial({ color: 0xffd23f }));
scarf.position.set(0, 0.75, 0.75); scarf.rotation.x = Math.PI / 2.4;
player.add(body, head, cap, scarf);
scene.add(player);

const blob = new THREE.Mesh(new THREE.CircleGeometry(1.1, 20),
  new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.35, depthWrite: false }));
blob.rotation.x = -Math.PI / 2; blob.position.y = 0.06;
scene.add(blob);

// rope
const ropeGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
const rope = new THREE.Line(ropeGeo, new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9 }));
rope.visible = false; rope.frustumCulled = false;
scene.add(rope);

// ---------- orbs ----------
const ORBS = 10;
const orbMesh = new THREE.InstancedMesh(
  new THREE.SphereGeometry(1.15, 16, 12),
  new THREE.MeshBasicMaterial({ color: 0xffd23f }), ORBS);
orbMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
scene.add(orbMesh);
const orbs = [];
let orbCursorZ = -70;
function spawnOrb(o, z) {
  o.pos.set((Math.random() - 0.5) * 90, 24 + Math.random() * 42, z);
  o.taken = false;
}
for (let i = 0; i < ORBS; i++) { const o = { pos: new THREE.Vector3(), taken: false }; spawnOrb(o, orbCursorZ); orbCursorZ -= 55 + Math.random() * 35; orbs.push(o); }

// ---------- audio (synth, no assets) ----------
let audio = null, muted = false;
function beep(freq, dur, type = 'sine', gain = 0.12, slide = 0) {
  if (muted) return;
  try {
    audio = audio || new (window.AudioContext || window.webkitAudioContext)();
    const o = audio.createOscillator(), g = audio.createGain();
    o.type = type; o.frequency.value = freq;
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(40, freq + slide), audio.currentTime + dur);
    g.gain.setValueAtTime(gain, audio.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + dur);
    o.connect(g).connect(audio.destination); o.start(); o.stop(audio.currentTime + dur);
  } catch (e) { /* audio unavailable */ }
}

// ---------- state ----------
const pos = new THREE.Vector3(22, 66, 16);
const vel = new THREE.Vector3(0, 0, -26);
let anchor = null, ropeLen = 0, holding = false, diving = false, steer = 0;
let playing = false, paused = false, orbCount = 0, elapsed = 0, hintTimer = 0;
const best = +(localStorage.getItem('dusk-swing-best') || 0);
document.getElementById('best').textContent = best ? `Best run: ${best} orbs` : '';
const $ = id => document.getElementById(id);
const toast = msg => { const t = $('toast'); t.textContent = msg; t.style.opacity = 1; setTimeout(() => t.style.opacity = 0, 900); };

function reset() {
  pos.set(22, 66, 16); vel.set(0, 0, -26);
  anchor = null; orbCount = 0; elapsed = 0; orbCursorZ = -70;
  for (const o of orbs) { spawnOrb(o, orbCursorZ); orbCursorZ -= 55 + Math.random() * 35; }
  buildCity();
  updateHud();
}
function updateHud() {
  $('orbs').textContent = orbCount;
  const s = Math.floor(elapsed);
  $('time').textContent = `${(s / 60) | 0}:${String(s % 60).padStart(2, '0')}`;
}

function findAnchor() {
  // best rooftop ahead + above within range
  let bestB = null, bestScore = -1e9;
  for (const b of buildings) {
    const dz = pos.z - b.z; // building ahead => dz > 0 (moving -z)
    if (dz < 4 || dz > 85) continue;
    const dx = b.x - pos.x;
    if (Math.abs(dx) > 55) continue;
    const topY = b.h + 2;
    if (topY < pos.y - 6) continue;
    const dist = Math.hypot(dx, dz, topY - pos.y);
    if (dist > 95) continue;
    const score = dz * 1.4 - Math.abs(dx) * 0.9 - dist * 0.35 + Math.min(topY - pos.y, 30) * 0.5;
    if (score > bestScore) { bestScore = score; bestB = { x: b.x, y: topY, z: b.z }; }
  }
  return bestB;
}
function grapple() {
  const a = findAnchor();
  if (!a) return;
  anchor = new THREE.Vector3(a.x, a.y, a.z);
  ropeLen = Math.max(14, pos.distanceTo(anchor) * 0.96);
  rope.visible = true;
  beep(880, 0.08, 'triangle', 0.06, 500);
}
function release(boost) {
  if (anchor && boost) {
    vel.multiplyScalar(1.12);
    vel.y += 4.5;
    beep(520, 0.16, 'sine', 0.05, 420);
  }
  anchor = null; rope.visible = false;
}

// ---------- input ----------
let dragX = null;
addEventListener('pointerdown', e => {
  if (e.target.closest('button') || !playing || paused) return;
  holding = true; dragX = e.clientX;
  if (!anchor) grapple();
});
addEventListener('pointermove', e => {
  if (dragX === null) return;
  steer = THREE.MathUtils.clamp((e.clientX - dragX) / 90, -1, 1);
});
const endPointer = () => { if (holding) release(true); holding = false; dragX = null; steer = 0; };
addEventListener('pointerup', endPointer);
addEventListener('pointercancel', endPointer);

const diveBtn = $('dive');
diveBtn.addEventListener('pointerdown', e => { e.stopPropagation(); diving = true; });
for (const ev of ['pointerup', 'pointerleave', 'pointercancel'])
  diveBtn.addEventListener(ev, () => diving = false);

const keys = {};
addEventListener('keydown', e => {
  keys[e.code] = true;
  if (e.code === 'Space' && playing && !paused && !holding) { holding = true; if (!anchor) grapple(); e.preventDefault(); }
});
addEventListener('keyup', e => {
  keys[e.code] = false;
  if (e.code === 'Space' && holding) { release(true); holding = false; }
});

$('play').onclick = () => { $('overlay').classList.add('hidden'); playing = true; beep(660, 0.12, 'triangle', 0.08, 330); };
$('restart').onclick = () => { reset(); toast('↻'); };
$('pause').onclick = e => { paused = !paused; e.target.textContent = paused ? '▶' : '⏸'; };
$('mute').onclick = e => { muted = !muted; e.target.textContent = muted ? '🔇' : '🔊'; };

function resize() {
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize); resize();

// ---------- physics + loop ----------
const GRAV = 34, tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3();
let last = performance.now(), camPos = new THREE.Vector3(22, 74, 40);

function step(dt) {
  elapsed += dt;
  const keySteer = (keys.KeyA || keys.ArrowLeft ? -1 : 0) + (keys.KeyD || keys.ArrowRight ? 1 : 0);
  const s = keySteer || steer;
  const divingNow = diving || keys.ShiftLeft || keys.ShiftRight;

  vel.y -= GRAV * dt * (divingNow ? 2.1 : 1);
  // steering: lateral accel perpendicular to travel
  tmp.set(vel.x, 0, vel.z).normalize();
  vel.x += -tmp.z * s * 42 * dt;
  vel.z += tmp.x * s * 42 * dt;
  // gentle forward drive so the run never stalls
  if (vel.z > -24) vel.z -= 14 * dt;
  // drag
  vel.multiplyScalar(Math.max(0, 1 - 0.055 * dt));
  const speed = vel.length();
  if (speed > 88) vel.multiplyScalar(88 / speed);

  pos.addScaledVector(vel, dt);

  // pendulum constraint
  if (anchor) {
    tmp.copy(pos).sub(anchor);
    const d = tmp.length();
    if (d > ropeLen) {
      tmp.multiplyScalar(ropeLen / d);
      pos.copy(anchor).add(tmp);
      tmp.normalize();
      const radial = vel.dot(tmp);
      if (radial > 0) vel.addScaledVector(tmp, -radial);
      // pump: swinging adds energy
      vel.addScaledVector(tmp2.copy(vel).normalize(), 9 * dt);
    }
    if (pos.z < anchor.z - 26) release(true); // swung past anchor: auto-release with boost
  } else if (holding) {
    grapple(); // keep trying while held
  }

  // building collision (AABB push-out, nearby only)
  for (const b of buildings) {
    if (Math.abs(b.z - pos.z) > 30 || Math.abs(b.x - pos.x) > 30) continue;
    const hw = b.w / 2 + 0.7;
    if (Math.abs(pos.x - b.x) < hw && Math.abs(pos.z - b.z) < hw && pos.y < b.h + 0.7) {
      if (pos.y > b.h - 3 && vel.y <= 0) { // land on roof, slide off
        pos.y = b.h + 0.7; vel.y = Math.max(vel.y, 2);
      } else {
        const pushX = (hw - Math.abs(pos.x - b.x)) * Math.sign(pos.x - b.x || 1);
        const pushZ = (hw - Math.abs(pos.z - b.z)) * Math.sign(pos.z - b.z || 1);
        if (Math.abs(pushX) < Math.abs(pushZ)) { pos.x += pushX; vel.x *= -0.25; }
        else { pos.z += pushZ; vel.z *= -0.25; }
        vel.multiplyScalar(0.82);
      }
    }
  }
  // ground: bounce up, lose speed
  if (pos.y < 1.2) {
    pos.y = 1.2;
    vel.y = Math.abs(vel.y) * 0.45 + 7;
    vel.x *= 0.7; vel.z *= 0.7;
    beep(140, 0.14, 'square', 0.05, -60);
  }
  pos.x = THREE.MathUtils.clamp(pos.x, -150, 150);

  // recycle city rows behind -> ahead
  let moved = false;
  for (let i = 0; i < buildings.length; i++) {
    if (buildings[i].z > pos.z + 90) {
      frontRowZ -= BLOCK;
      // recycle whole row at once by column
      const col = i % COLS;
      placeBuilding(i, col, frontRowZ + (COLS - 1 - col) * 0); // same row z for the row's buildings as they recycle
      buildings[i].z = frontRowZ;
      dummy.position.set(buildings[i].x, 0, frontRowZ);
      dummy.scale.set(buildings[i].w, buildings[i].h, buildings[i].w);
      dummy.rotation.set(0, 0, 0); dummy.updateMatrix();
      city.setMatrixAt(i, dummy.matrix);
      moved = true;
    }
  }
  if (moved) { city.instanceMatrix.needsUpdate = true; if (city.instanceColor) city.instanceColor.needsUpdate = true; }

  // orbs
  for (const o of orbs) {
    if (!o.taken && pos.distanceTo(o.pos) < 5.2) {
      o.taken = true; orbCount++;
      vel.multiplyScalar(1.05); vel.y += 2;
      beep(990 + (orbCount % 8) * 90, 0.14, 'triangle', 0.1, 300);
      toast(`✦ ${orbCount}`);
      if (orbCount > best) localStorage.setItem('dusk-swing-best', orbCount);
      updateHud();
    }
    if (o.pos.z > pos.z + 30) { spawnOrb(o, Math.min(orbCursorZ, pos.z - 260)); orbCursorZ = o.pos.z - 55 - Math.random() * 35; }
  }
  updateHud();
}

function render(now) {
  requestAnimationFrame(render);
  const dt = Math.min(0.033, (now - last) / 1000); last = now;
  if (playing && !paused) {
    step(dt);
    hintTimer += dt;
    if (hintTimer > 7) $('hint').style.opacity = 0;
  }
  // player pose
  player.position.copy(pos);
  player.rotation.order = 'YXZ';
  player.rotation.y = Math.atan2(-vel.x, -vel.z);
  player.rotation.x = THREE.MathUtils.clamp(Math.atan2(-vel.y, Math.hypot(vel.x, vel.z)), -0.85, 0.85) * 0.75;
  player.rotation.z = THREE.MathUtils.clamp(-steer * 0.5, -0.6, 0.6);
  scarf.rotation.x = Math.PI / 2.4 + Math.sin(now / 90) * 0.18;
  blob.position.set(pos.x, 0.06, pos.z);
  blob.material.opacity = THREE.MathUtils.clamp(0.4 - pos.y / 220, 0.05, 0.4);
  if (anchor) {
    const p = ropeGeo.attributes.position;
    p.setXYZ(0, pos.x, pos.y + 0.8, pos.z);
    p.setXYZ(1, anchor.x, anchor.y, anchor.z);
    p.needsUpdate = true;
  }
  // orbs (pulse + hide taken)
  const pulse = 1 + Math.sin(now / 240) * 0.18;
  orbs.forEach((o, i) => {
    dummy.position.copy(o.pos);
    dummy.scale.setScalar(o.taken ? 0.001 : pulse);
    dummy.rotation.set(0, now / 600, 0);
    dummy.updateMatrix();
    orbMesh.setMatrixAt(i, dummy.matrix);
  });
  orbMesh.instanceMatrix.needsUpdate = true;

  // camera: chase behind velocity, FOV kick with speed
  const speed = vel.length();
  tmp.copy(vel).setY(0).normalize();
  tmp2.copy(pos).addScaledVector(tmp, -16).add(new THREE.Vector3(0, 5.5, 0));
  camPos.lerp(tmp2, 1 - Math.pow(0.0015, dt));
  camera.position.copy(camPos);
  tmp.copy(pos).addScaledVector(vel, 0.35); tmp.y += 1.5;
  camera.lookAt(tmp);
  const targetFov = (camera.aspect < 1 ? 78 : 66) + THREE.MathUtils.clamp((speed - 30) * 0.45, 0, 20);
  if (Math.abs(camera.fov - targetFov) > 0.1) { camera.fov += (targetFov - camera.fov) * 0.06; camera.updateProjectionMatrix(); }

  sky.position.copy(camera.position);
  sunSprite.position.set(camera.position.x - 130, 95, camera.position.z - 420);
  ground.position.set(pos.x, 0, pos.z - 220);
  renderer.render(scene, camera);
}
reset();
requestAnimationFrame(render);

// ?demo=1 — hands-free attract mode (also used for screenshots/QA)
if (new URLSearchParams(location.search).has('demo')) {
  $('overlay').classList.add('hidden');
  playing = true;
  setInterval(() => {
    if (!anchor) { holding = true; grapple(); }
    else if (pos.z < anchor.z + 6) { release(true); holding = false; }
  }, 420);
}

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
