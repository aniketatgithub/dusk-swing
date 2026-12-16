import * as THREE from 'three';

// ================= Dusk Swing v2 =================
// Original phone-first swinging game. Static, no backend.

// ---------- renderer / scene ----------
const canvas = document.getElementById('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
const isCoarse = matchMedia('(pointer: coarse)').matches;
let pixelRatio = Math.min(devicePixelRatio || 1, isCoarse ? 1.75 : 2);
renderer.setPixelRatio(pixelRatio);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.12;

const scene = new THREE.Scene();
const FOG_COLOR = new THREE.Color(0x8a4a72);
scene.fog = new THREE.Fog(FOG_COLOR, 120, 520);
const camera = new THREE.PerspectiveCamera(68, 1, 0.1, 1400);

scene.add(new THREE.HemisphereLight(0xffd9b0, 0x4a2a72, 1.35));
const sunLight = new THREE.DirectionalLight(0xffb37a, 2.4);
sunLight.position.set(-140, 90, -260);
scene.add(sunLight);
const fill = new THREE.DirectionalLight(0x7a9ae0, 0.5);
fill.position.set(120, 60, 160);
scene.add(fill);

// ---------- sky dome with sun glow + stars ----------
const sky = new THREE.Mesh(
  new THREE.SphereGeometry(900, 32, 20),
  new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    vertexShader: 'varying vec3 vDir; void main(){ vDir = normalize(position); vec4 mv = modelViewMatrix * vec4(position,1.0); gl_Position = projectionMatrix * mv; }',
    fragmentShader: `
      varying vec3 vDir;
      float hash(vec3 p){ p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
      void main(){
        vec3 d = normalize(vDir);
        float h = d.y;
        vec3 zenith = vec3(0.13,0.10,0.38);
        vec3 mid    = vec3(0.55,0.24,0.55);
        vec3 horizon= vec3(1.00,0.52,0.30);
        vec3 below  = vec3(0.36,0.18,0.38);
        vec3 c = h > 0.0
          ? mix(horizon, mid, smoothstep(0.0, 0.28, h))
          : mix(horizon, below, smoothstep(0.0, -0.25, h));
        c = mix(c, zenith, smoothstep(0.22, 0.75, h));
        // sun toward -z, slightly left, low
        vec3 sunDir = normalize(vec3(-0.38, 0.10, -1.0));
        float s = max(dot(d, sunDir), 0.0);
        c += vec3(1.0,0.55,0.28) * pow(s, 22.0) * 0.42;
        c += vec3(1.0,0.72,0.42) * pow(s, 160.0) * 0.75;
        c += vec3(1.0,0.85,0.62) * smoothstep(0.99955, 0.99985, s) * 1.1;
        // stars fading in up high
        vec3 cell = floor(d * 220.0);
        float star = step(0.9985, hash(cell)) * smoothstep(0.35, 0.8, h);
        c += vec3(star) * 0.7;
        gl_FragColor = vec4(c, 1.0);
      }`
  })
);
scene.add(sky);

// soft round sprite texture (glows, clouds, particles)
function glowTexture(stops) {
  const cv = document.createElement('canvas'); cv.width = cv.height = 128;
  const g = cv.getContext('2d');
  const grad = g.createRadialGradient(64, 64, 2, 64, 64, 64);
  for (const [o, c] of stops) grad.addColorStop(o, c);
  g.fillStyle = grad; g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
const glowTex = glowTexture([[0, 'rgba(255,255,255,1)'], [0.25, 'rgba(255,220,160,.85)'], [1, 'rgba(255,160,80,0)']]);

// clouds: soft pink billboards drifting, wrapped around player
const clouds = [];
{
  const cloudTex = glowTexture([[0, 'rgba(255,214,196,.55)'], [0.55, 'rgba(255,170,170,.28)'], [1, 'rgba(255,150,170,0)']]);
  for (let i = 0; i < 34; i++) {
    const m = new THREE.SpriteMaterial({ map: cloudTex, transparent: true, depthWrite: false, fog: false, opacity: 0.28 + Math.random() * 0.3 });
    const sp = new THREE.Sprite(m);
    const w = 130 + Math.random() * 220;
    sp.scale.set(w, w * 0.26, 1);
    sp.position.set((Math.random() - 0.5) * 700, 120 + Math.random() * 130, -Math.random() * 800);
    scene.add(sp); clouds.push(sp);
  }
}

// ---------- city: instanced buildings, procedural facade shader ----------
const BLOCK = 46, COLS = isCoarse ? 9 : 11, ROWS = isCoarse ? 18 : 22;
const COUNT = COLS * ROWS;
const buildingGeo = new THREE.BoxGeometry(1, 1, 1);
buildingGeo.translate(0, 0.5, 0);

const buildingUniforms = {
  uSunDir: { value: new THREE.Vector3(-0.38, 0.35, -1).normalize() },
  uFogColor: { value: FOG_COLOR },
  uFogNear: { value: 120 }, uFogFar: { value: 520 },
  uCamPos: { value: new THREE.Vector3() },
};
const buildingMat = new THREE.ShaderMaterial({
  uniforms: buildingUniforms,
  vertexShader: `
    varying vec3 vLocal; varying vec3 vScale; varying vec3 vNormalW; varying vec3 vWorld; varying float vSeed;
    void main(){
      vLocal = position;
      vec4 wp = instanceMatrix * vec4(position, 1.0);
      vScale = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
      vSeed = fract(instanceMatrix[3].x * 0.173 + instanceMatrix[3].z * 0.311);
      vNormalW = normalize(mat3(instanceMatrix) * normal);
      vec4 world = modelMatrix * wp;
      vWorld = world.xyz;
      gl_Position = projectionMatrix * viewMatrix * world;
    }`,
  fragmentShader: `
    varying vec3 vLocal; varying vec3 vScale; varying vec3 vNormalW; varying vec3 vWorld; varying float vSeed;
    uniform vec3 uSunDir; uniform vec3 uFogColor; uniform float uFogNear; uniform float uFogFar; uniform vec3 uCamPos;
    float hash(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
    void main(){
      vec3 n = normalize(vNormalW);
      // per-building facade tint from a dusk palette
      vec3 palette[6];
      palette[0]=vec3(0.62,0.42,0.58); palette[1]=vec3(0.48,0.36,0.62); palette[2]=vec3(0.72,0.46,0.52);
      palette[3]=vec3(0.40,0.34,0.58); palette[4]=vec3(0.78,0.55,0.46); palette[5]=vec3(0.55,0.44,0.68);
      vec3 base = palette[int(vSeed * 5.99)];
      float sunAmt = clamp(dot(n, uSunDir), 0.0, 1.0);
      vec3 col;
      if (n.y > 0.5) {
        // roof: warm dark slab, parapet edge, subtle panel lines
        col = base * 0.55 + vec3(0.10,0.05,0.04);
        vec2 e = abs(vLocal.xz);
        float parapet = smoothstep(0.44, 0.5, max(e.x, e.y));
        col += vec3(1.0,0.62,0.38) * parapet * 0.35;
        float panel = step(0.96, fract(vLocal.x * vScale.x / 4.0)) + step(0.96, fract(vLocal.z * vScale.z / 4.0));
        col *= 1.0 - panel * 0.12;
        col *= 0.75 + 0.55 * sunAmt;
      } else {
        // facade with real window grid in metres
        float u = (abs(n.x) > 0.5 ? vLocal.z * vScale.z : vLocal.x * vScale.x);
        float v = vLocal.y * vScale.y;
        vec2 cell = vec2(floor(u / 2.05), floor(v / 3.0));
        vec2 f = vec2(fract(u / 2.05), fract(v / 3.0));
        float win = step(0.22, f.x) * step(f.x, 0.78) * step(0.25, f.y) * step(f.y, 0.82);
        float groundFloor = step(v, 4.2);
        win = max(win, groundFloor * step(0.12, f.x) * step(f.x, 0.88) * step(0.15, f.y) * step(f.y, 0.9));
        float r = hash(cell + vSeed * 91.7);
        vec3 litWarm = vec3(1.0, 0.72, 0.38) * (1.1 + r * 0.7);
        vec3 litCool = vec3(0.65, 0.82, 1.0) * 0.9;
        vec3 winCol = r > 0.82 ? litCool : litWarm;
        float lit = step(0.42, r);
        float aa = clamp(fwidth(u) * 0.45 + fwidth(v) * 0.45, 0.0, 1.0);
        vec3 glass = mix(vec3(0.16,0.14,0.30), winCol, lit);
        float shade = 0.42 + 0.85 * sunAmt;
        float ao = mix(0.55, 1.0, clamp(v / 26.0, 0.0, 1.0));
        vec3 wall = base * shade * ao;
        // cornice band near top
        wall += vec3(1.0,0.6,0.4) * smoothstep(0.965, 1.0, vLocal.y) * 0.28;
        vec3 avgGlass = mix(vec3(0.16,0.14,0.30), vec3(0.95,0.66,0.36), 0.5);
        col = mix(wall, mix(glass, avgGlass, aa) * (0.55 + 0.45 * shade), win * (1.0 - aa * 0.55));
      }
      float dist = length(vWorld - uCamPos);
      col = mix(col, uFogColor, smoothstep(uFogNear, uFogFar, dist));
      gl_FragColor = vec4(col, 1.0);
    }`
});
const city = new THREE.InstancedMesh(buildingGeo, buildingMat, COUNT);
city.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
city.frustumCulled = false;
scene.add(city);

// rooftop props (AC boxes, water towers) — second instanced mesh
const propGeo = new THREE.BoxGeometry(1, 1, 1); propGeo.translate(0, 0.5, 0);
const props = new THREE.InstancedMesh(propGeo, new THREE.MeshLambertMaterial({ color: 0x8a5f7a }), COUNT);
props.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
props.frustumCulled = false;
scene.add(props);

// antenna beacons: glowing red dots on tall roofs
const beaconGeo = new THREE.SphereGeometry(0.55, 8, 6);
const beacons = new THREE.InstancedMesh(beaconGeo, new THREE.MeshBasicMaterial({ color: 0xff4455 }), COUNT);
beacons.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
beacons.frustumCulled = false;
scene.add(beacons);

const buildings = new Array(COUNT);
const dummy = new THREE.Object3D();
let frontRowZ = 0;
const rand = (a, b) => a + Math.random() * (b - a);

function placeBuilding(i, col, rowZ, maxH = 999) {
  const center = (COLS - 1) / 2;
  const x = (col - center) * BLOCK + rand(-4, 4);
  const centerBoost = 1 - Math.abs(col - center) / (COLS * 0.75);
  const h = Math.min(maxH, rand(34, 66) + Math.max(0, centerBoost) * rand(10, 52));
  const w = rand(24, 33), d = rand(24, 33);
  buildings[i] = { x, z: rowZ, w, d, h, col };
  dummy.position.set(x, 0, rowZ); dummy.scale.set(w, h, d); dummy.rotation.set(0, 0, 0);
  dummy.updateMatrix(); city.setMatrixAt(i, dummy.matrix);
  // rooftop prop
  const pw = rand(2.2, 4.6);
  dummy.position.set(x + rand(-w / 4, w / 4), h, rowZ + rand(-d / 4, d / 4));
  dummy.scale.set(pw, rand(1.2, 2.4), pw); dummy.updateMatrix();
  props.setMatrixAt(i, dummy.matrix);
  // beacon on tall buildings, hidden otherwise
  dummy.position.set(x, h + rand(2, 5), rowZ);
  dummy.scale.setScalar(h > 62 ? 1 : 0.001); dummy.updateMatrix();
  beacons.setMatrixAt(i, dummy.matrix);
}
function buildCity(startZ) {
  let i = 0;
  for (let r = 0; r < ROWS; r++) {
    const rowZ = startZ - r * BLOCK;
    for (let c = 0; c < COLS; c++) placeBuilding(i++, c, rowZ, (r < 4 && Math.abs(c - (COLS - 1) / 2) <= 1) ? 44 : 999);
    frontRowZ = rowZ;
  }
  city.instanceMatrix.needsUpdate = true;
  props.instanceMatrix.needsUpdate = true;
  beacons.instanceMatrix.needsUpdate = true;
}
// recycle whole rows: when a row falls behind, move it to the front
function recycleCity(playerZ) {
  let moved = false;
  for (let r = 0; r < ROWS; r++) {
    const rowStart = r * COLS;
    if (buildings[rowStart].z > playerZ + BLOCK * 2.2) {
      frontRowZ -= BLOCK;
      for (let c = 0; c < COLS; c++) placeBuilding(rowStart + c, c, frontRowZ);
      moved = true;
    }
  }
  if (moved) {
    city.instanceMatrix.needsUpdate = true;
    props.instanceMatrix.needsUpdate = true;
    beacons.instanceMatrix.needsUpdate = true;
  }
}

// ---------- streets ----------
function streetTexture() {
  const cv = document.createElement('canvas'); cv.width = cv.height = 512;
  const g = cv.getContext('2d');
  g.fillStyle = '#2c1a44'; g.fillRect(0, 0, 512, 512);            // asphalt violet
  g.fillStyle = '#3d2560'; g.fillRect(28, 28, 456, 456);           // block pavement
  g.fillStyle = '#241238'; g.fillRect(52, 52, 408, 408);
  // lane dashes on the roads (edges of tile)
  g.fillStyle = 'rgba(255,205,130,.85)';
  for (let i = 0; i < 512; i += 64) { g.fillRect(i + 8, 12, 34, 5); g.fillRect(12, i + 8, 5, 34); }
  // streetlight glow dots
  for (const [x, y] of [[24, 24], [488, 24], [24, 488], [488, 488], [256, 24], [24, 256]]) {
    const gr = g.createRadialGradient(x, y, 1, x, y, 34);
    gr.addColorStop(0, 'rgba(255,190,110,.95)'); gr.addColorStop(1, 'rgba(255,160,80,0)');
    g.fillStyle = gr; g.beginPath(); g.arc(x, y, 34, 0, 7); g.fill();
  }
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
const streetTex = streetTexture();
streetTex.repeat.set(16, 22);
const ground = new THREE.Mesh(
  new THREE.PlaneGeometry(BLOCK * 16, BLOCK * 22),
  new THREE.MeshBasicMaterial({ map: streetTex })
);
ground.rotation.x = -Math.PI / 2;
scene.add(ground);

// distant skyline silhouette ring (static relative to player, cheap depth)
{
  const silGeo = new THREE.BoxGeometry(1, 1, 1); silGeo.translate(0, 0.5, 0);
  const sil = new THREE.InstancedMesh(silGeo, new THREE.MeshBasicMaterial({ color: 0x4a2560, fog: true }), 90);
  for (let i = 0; i < 90; i++) {
    const side = i % 2 ? 1 : -1;
    dummy.position.set(side * rand(300, 520), 0, -rand(0, 900) + 120);
    dummy.scale.set(rand(50, 110), rand(70, 230), rand(50, 110));
    dummy.rotation.set(0, 0, 0); dummy.updateMatrix();
    sil.setMatrixAt(i, dummy.matrix);
  }
  sil.frustumCulled = false;
  sil.name = 'skyline';
  scene.add(sil);
  var skyline = sil;
}

// ---------- character: articulated low-poly runner ----------
const player = new THREE.Group();
const suitMat = new THREE.MeshLambertMaterial({ color: 0x0fb5ae });
const suitDark = new THREE.MeshLambertMaterial({ color: 0x0a6e7a });
const skinMat = new THREE.MeshLambertMaterial({ color: 0xf2c49b });
const accentMat = new THREE.MeshLambertMaterial({ color: 0xff6a3d });
const hairMat = new THREE.MeshLambertMaterial({ color: 0x2a1a3a });

function limb(r, len, mat) {
  const pivot = new THREE.Group();
  const m = new THREE.Mesh(new THREE.CapsuleGeometry(r, len, 3, 8), mat);
  m.position.y = -len / 2;
  pivot.add(m);
  return pivot;
}
const hips = new THREE.Group(); hips.position.y = 0.95; player.add(hips);
const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.30, 0.58, 4, 10), suitMat);
torso.position.y = 0.42; torso.scale.set(1.15, 1, 0.8); hips.add(torso);
const chestStripe = new THREE.Mesh(new THREE.TorusGeometry(0.35, 0.035, 8, 18), accentMat);
chestStripe.position.y = 0.55; chestStripe.rotation.x = Math.PI / 2; chestStripe.scale.set(1.1, 0.85, 1); hips.add(chestStripe);
const headG = new THREE.Group(); headG.position.y = 1.02; hips.add(headG);
const head = new THREE.Mesh(new THREE.SphereGeometry(0.34, 16, 12), skinMat); headG.add(head);
const hair = new THREE.Mesh(new THREE.SphereGeometry(0.335, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), hairMat);
hair.position.y = 0.045; hair.rotation.x = -0.25; headG.add(hair);
const goggles = new THREE.Mesh(new THREE.TorusGeometry(0.30, 0.055, 8, 20), accentMat);
goggles.rotation.x = Math.PI / 2 - 0.12; goggles.position.y = 0.05; headG.add(goggles);
// scarf: two trailing ribbons
const scarfMat = new THREE.MeshLambertMaterial({ color: 0xffd23f, side: THREE.DoubleSide });
const scarf = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 1.25, 1, 6), scarfMat);
scarf.position.set(0, 0.82, 0.34); hips.add(scarf);
const armL = limb(0.13, 0.60, suitMat); armL.position.set(-0.43, 0.72, 0); hips.add(armL);
const armR = limb(0.13, 0.60, suitMat); armR.position.set(0.43, 0.72, 0); hips.add(armR);
const handL = new THREE.Mesh(new THREE.SphereGeometry(0.13, 10, 8), skinMat); handL.position.y = -0.62; armL.add(handL);
const handR = handL.clone(); armR.add(handR);
const legL = limb(0.145, 0.58, suitDark); legL.position.set(-0.2, 0.02, 0); hips.add(legL);
const legR = limb(0.145, 0.58, suitDark); legR.position.set(0.2, 0.02, 0); hips.add(legR);
for (const leg of [legL, legR]) {
  const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.13, 0.36), accentMat);
  shoe.position.set(0, -0.72, -0.07); leg.add(shoe);
}
player.scale.setScalar(1.25);
scene.add(player);

const blob = new THREE.Mesh(new THREE.CircleGeometry(1.15, 20),
  new THREE.MeshBasicMaterial({ color: 0x12042a, transparent: true, opacity: 0.4, depthWrite: false }));
blob.rotation.x = -Math.PI / 2;
scene.add(blob);

// grapple rope: real cylinder, not a 1px line
const rope = new THREE.Mesh(
  new THREE.CylinderGeometry(0.045, 0.045, 1, 6, 1, true),
  new THREE.MeshBasicMaterial({ color: 0xfff2d8 })
);
rope.visible = false; rope.frustumCulled = false;
scene.add(rope);
const anchorGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0xffd9a0, transparent: true, depthWrite: false }));
anchorGlow.scale.setScalar(2.8); anchorGlow.visible = false;
scene.add(anchorGlow);
// target reticle shown while holding but before attach / for next anchor
const reticle = new THREE.Mesh(new THREE.RingGeometry(1.1, 1.45, 28),
  new THREE.MeshBasicMaterial({ color: 0xffd23f, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false }));
reticle.visible = false;
scene.add(reticle);

// ---------- orbs with halo + light pillar ----------
const ORBS = 9;
const orbGroup = new THREE.Group(); scene.add(orbGroup);
const orbCoreGeo = new THREE.SphereGeometry(0.95, 18, 14);
const orbCoreMat = new THREE.MeshBasicMaterial({ color: 0xffd23f });
const orbRingGeo = new THREE.TorusGeometry(1.55, 0.09, 8, 28);
const orbRingMat = new THREE.MeshBasicMaterial({ color: 0xff9a3d });
const pillarGeo = new THREE.CylinderGeometry(0.5, 1.4, 60, 10, 1, true);
const pillarMat = new THREE.MeshBasicMaterial({ color: 0xffc95e, transparent: true, opacity: 0.13, depthWrite: false, side: THREE.DoubleSide });
const orbs = [];
let orbCursorZ = -90;
function spawnOrb(o, z) {
  o.pos.set(rand(-52, 52), rand(38, 82), z);
  o.taken = false;
  o.group.visible = true;
}
for (let i = 0; i < ORBS; i++) {
  const g = new THREE.Group();
  const core = new THREE.Mesh(orbCoreGeo, orbCoreMat);
  const ring = new THREE.Mesh(orbRingGeo, orbRingMat);
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0xffc95e, transparent: true, depthWrite: false, opacity: 0.95 }));
  halo.scale.setScalar(9);
  const pillar = new THREE.Mesh(pillarGeo, pillarMat); pillar.position.y = -30;
  g.add(core, ring, halo, pillar);
  orbGroup.add(g);
  const o = { pos: new THREE.Vector3(), taken: false, group: g, ring, core };
  spawnOrb(o, orbCursorZ); orbCursorZ -= rand(70, 115);
  orbs.push(o);
}

// ---------- particles: bursts + speed streaks ----------
const P_COUNT = 260;
const pGeo = new THREE.BufferGeometry();
const pPos = new Float32Array(P_COUNT * 3);
const pVel = new Float32Array(P_COUNT * 3);
const pLife = new Float32Array(P_COUNT);
pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
const particles = new THREE.Points(pGeo, new THREE.PointsMaterial({
  map: glowTex, color: 0xffd9a0, size: 0.85, transparent: true, opacity: 0.9,
  depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true,
}));
particles.frustumCulled = false;
scene.add(particles);
let pCursor = 0;
function burst(at, n, spread, up, color) {
  particles.material.color.set(color);
  for (let k = 0; k < n; k++) {
    const i = pCursor = (pCursor + 1) % P_COUNT;
    pPos.set([at.x, at.y, at.z], i * 3);
    pVel.set([rand(-spread, spread), rand(-spread * 0.4, up), rand(-spread, spread)], i * 3);
    pLife[i] = rand(0.4, 0.9);
  }
}
function stepParticles(dt) {
  for (let i = 0; i < P_COUNT; i++) {
    if (pLife[i] <= 0) { pPos[i * 3 + 1] = -999; continue; }
    pLife[i] -= dt;
    pVel[i * 3 + 1] -= 14 * dt;
    pPos[i * 3] += pVel[i * 3] * dt;
    pPos[i * 3 + 1] += pVel[i * 3 + 1] * dt;
    pPos[i * 3 + 2] += pVel[i * 3 + 2] * dt;
  }
  pGeo.attributes.position.needsUpdate = true;
}
// wind streaks around camera at speed
const S_COUNT = 90;
const sGeo = new THREE.BufferGeometry();
const sPos = new Float32Array(S_COUNT * 3);
sGeo.setAttribute('position', new THREE.BufferAttribute(sPos, 3));
const streaks = new THREE.Points(sGeo, new THREE.PointsMaterial({
  color: 0xffe9d2, size: 0.55, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending,
}));
streaks.frustumCulled = false;
scene.add(streaks);
for (let i = 0; i < S_COUNT; i++) sPos.set([rand(-26, 26), rand(-14, 18), rand(-70, 6)], i * 3);

// ---------- audio (synth, resumed on gesture) ----------
let audio = null, muted = false, windGain = null;
function ensureAudio() {
  if (audio) { if (audio.state === 'suspended') audio.resume().catch(() => {}); return; }
  try {
    audio = new (window.AudioContext || window.webkitAudioContext)();
    const len = audio.sampleRate * 2;
    const buf = audio.createBuffer(1, len, audio.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < len; i++) ch[i] = Math.random() * 2 - 1;
    const src = audio.createBufferSource(); src.buffer = buf; src.loop = true;
    const filt = audio.createBiquadFilter(); filt.type = 'bandpass'; filt.frequency.value = 700; filt.Q.value = 0.6;
    windGain = audio.createGain(); windGain.gain.value = 0;
    src.connect(filt).connect(windGain).connect(audio.destination);
    src.start();
  } catch (e) { audio = null; }
}
function beep(freq, dur, type = 'sine', gain = 0.12, slide = 0) {
  if (muted || !audio) return;
  try {
    const o = audio.createOscillator(), g = audio.createGain();
    o.type = type; o.frequency.value = freq;
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(40, freq + slide), audio.currentTime + dur);
    g.gain.setValueAtTime(gain, audio.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + dur);
    o.connect(g).connect(audio.destination); o.start(); o.stop(audio.currentTime + dur);
  } catch (e) { /* ignore */ }
}

// ---------- state ----------
const $ = id => document.getElementById(id);
const pos = new THREE.Vector3(0, 84, 20);
const vel = new THREE.Vector3(0, 0, -30);
let anchor = null, ropeLen = 0, holding = false, diving = false, steer = 0;
let state = 'title'; // title | playing | paused | over
let orbCount = 0, elapsed = 0, distance = 0, hintTimer = 0, combo = 0, comboTimer = 0;
let startZ = pos.z, swingSide = 1, runPhase = 0, shake = 0;
let best = +(localStorage.getItem('dusk-swing-best') || 0);
let bestDist = +(localStorage.getItem('dusk-swing-best-dist') || 0);
if (best) $('best').textContent = `Best: ✦ ${best} orbs · ${bestDist}m`;

let toastTimer = 0;
function toast(msg) {
  const t = $('toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 850);
}
let lastHud = '';
function updateHud() {
  const s = Math.floor(elapsed);
  const key = `${orbCount}|${Math.floor(distance)}|${s}|${Math.round(vel.length() * 3.6)}`;
  if (key === lastHud) return; lastHud = key;
  $('orbs').textContent = orbCount;
  $('dist').textContent = Math.floor(distance);
  $('time').textContent = `${(s / 60) | 0}:${String(s % 60).padStart(2, '0')}`;
  $('kmh').textContent = Math.round(vel.length() * 3.6);
}

function reset() {
  pos.set(0, 84, 20); vel.set(0, 2, -32);
  anchor = null; rope.visible = false; anchorGlow.visible = false;
  orbCount = 0; elapsed = 0; distance = 0; startZ = pos.z; combo = 0; hintTimer = 0;
  orbCursorZ = -90;
  for (const o of orbs) { spawnOrb(o, orbCursorZ); orbCursorZ -= rand(70, 115); }
  buildCity(46);
  camPos.set(0, 90, 38); camLook.set(0, 82, -10);
  $('hint').style.opacity = '';
  lastHud = ''; updateHud();
}
function startGame() {
  ensureAudio();
  reset();
  state = 'playing';
  document.body.classList.add('playing');
  $('title').classList.add('hidden');
  $('over').classList.add('hidden');
  $('paused').classList.add('hidden');
  beep(660, 0.14, 'triangle', 0.09, 330);
}
function gameOver() {
  state = 'over';
  shake = 1;
  burst(pos, 46, 9, 12, 0xff9a6a);
  beep(160, 0.4, 'square', 0.12, -110);
  if (navigator.vibrate && navigator.userActivation?.hasBeenActive) navigator.vibrate(120);
  const d = Math.floor(distance);
  const newBest = orbCount > best || d > bestDist;
  if (orbCount > best) { best = orbCount; localStorage.setItem('dusk-swing-best', best); }
  if (d > bestDist) { bestDist = d; localStorage.setItem('dusk-swing-best-dist', bestDist); }
  $('finalStats').innerHTML =
    `✦ ${orbCount} orbs &nbsp;·&nbsp; ${d}m &nbsp;·&nbsp; ${$('time').textContent}` +
    (newBest ? '<br><span style="color:#ffd23f">New best!</span>' : `<br>Best: ✦ ${best} · ${bestDist}m`);
  setTimeout(() => { if (state === 'over') $('over').classList.remove('hidden'); }, 650);
  document.body.classList.remove('playing');
}

// ---------- grapple targeting ----------
const tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3(), tmp3 = new THREE.Vector3();
function findAnchor() {
  let bestB = null, bestScore = -1e9;
  for (const b of buildings) {
    const dz = pos.z - b.z;                    // ahead = positive (moving -z)
    if (dz < 6 || dz > 78) continue;
    const dx = b.x - pos.x;
    if (Math.abs(dx) > 58) continue;
    const topY = b.h + 1.5;
    if (topY < pos.y - 10) continue;
    const dist = Math.hypot(dx, dz, topY - pos.y);
    if (dist > 92) continue;
    // prefer ahead, high, and alternating sides for a natural swing rhythm
    const sideBonus = Math.sign(dx || 1) === swingSide ? 7 : 0;
    const score = dz * 1.25 - Math.abs(dx) * 0.75 - dist * 0.3 + Math.min(topY - pos.y, 34) * 0.55 + sideBonus;
    if (score > bestScore) {
      bestScore = score;
      // anchor on the roof edge facing the player, not the building centre
      bestB = {
        x: b.x - Math.sign(dx || 1) * Math.min(Math.abs(dx), b.w / 2 - 1.5),
        y: topY,
        z: b.z + Math.min(dz, b.d / 2 - 1.5),
      };
    }
  }
  return bestB;
}
function grapple() {
  const a = findAnchor();
  if (!a) return false;
  anchor = new THREE.Vector3(a.x, a.y, a.z);
  ropeLen = THREE.MathUtils.clamp(pos.distanceTo(anchor) * 0.94, 15, 78);
  swingSide *= -1;
  rope.visible = true; anchorGlow.visible = true;
  anchorGlow.position.copy(anchor);
  beep(920, 0.07, 'triangle', 0.05, 520);
  if (navigator.vibrate && navigator.userActivation?.hasBeenActive) navigator.vibrate(8);
  return true;
}
function release(withBoost) {
  if (anchor && withBoost) {
    const up = THREE.MathUtils.clamp(vel.y / 26, 0, 1);   // reward top-of-arc releases
    vel.multiplyScalar(1.05 + up * 0.16);
    vel.y += 2.5 + up * 6;
    if (up > 0.55) { toast('PERFECT RELEASE'); beep(740, 0.2, 'sine', 0.07, 560); }
    else beep(520, 0.14, 'sine', 0.04, 380);
  }
  anchor = null; rope.visible = false; anchorGlow.visible = false;
}

// ---------- input (multi-touch safe: swing finger + dive finger) ----------
const pointers = new Map(); // id -> {role, x}
addEventListener('pointerdown', e => {
  ensureAudio();
  if (e.target.closest('button') || state !== 'playing') return;
  pointers.set(e.pointerId, { role: 'swing', x: e.clientX });
  holding = true;
  if (!anchor) grapple();
});
addEventListener('pointermove', e => {
  const p = pointers.get(e.pointerId);
  if (!p || p.role !== 'swing') return;
  steer = THREE.MathUtils.clamp((e.clientX - p.x) / 80, -1, 1);
});
function endPointer(e) {
  const p = pointers.get(e.pointerId);
  if (!p) return;
  pointers.delete(e.pointerId);
  if (p.role === 'swing' && ![...pointers.values()].some(q => q.role === 'swing')) {
    if (holding && state === 'playing') release(true);
    holding = false; steer = 0;
  }
}
addEventListener('pointerup', endPointer);
addEventListener('pointercancel', endPointer);
addEventListener('contextmenu', e => e.preventDefault());

const diveBtn = $('dive');
diveBtn.addEventListener('pointerdown', e => {
  e.preventDefault(); e.stopPropagation();
  pointers.set(e.pointerId, { role: 'dive', x: e.clientX });
  diving = true; diveBtn.classList.add('on');
  if (anchor) release(false); // dive cuts the rope
});
for (const ev of ['pointerup', 'pointerleave', 'pointercancel'])
  diveBtn.addEventListener(ev, e => { diving = false; diveBtn.classList.remove('on'); pointers.delete(e.pointerId); });

const keys = {};
addEventListener('keydown', e => {
  keys[e.code] = true;
  if (e.code === 'Space') {
    e.preventDefault(); ensureAudio();
    if (state === 'title' || state === 'over') startGame();
    else if (state === 'playing' && !holding) { holding = true; if (!anchor) grapple(); }
  }
  if (e.code === 'KeyP' || e.code === 'Escape') togglePause();
});
addEventListener('keyup', e => {
  keys[e.code] = false;
  if (e.code === 'Space' && holding) { if (state === 'playing') release(true); holding = false; }
});

function togglePause() {
  if (state === 'playing') { state = 'paused'; $('paused').classList.remove('hidden'); }
  else if (state === 'paused') { state = 'playing'; $('paused').classList.add('hidden'); }
}
$('play').onclick = startGame;
$('again').onclick = startGame;
$('resume').onclick = togglePause;
$('restart').onclick = () => { if (state === 'playing' || state === 'paused') startGame(); };
$('pause').onclick = togglePause;
$('mute').onclick = e => {
  muted = !muted;
  e.currentTarget.style.opacity = muted ? 0.45 : 1;
  if (windGain) windGain.gain.value = 0;
};
document.addEventListener('visibilitychange', () => {
  if (document.hidden && state === 'playing') togglePause();
});

function resize() {
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
addEventListener('orientationchange', () => setTimeout(resize, 60));
resize();

// ---------- physics (fixed-step accumulator, no slow-mo, no tunneling) ----------
const GRAV = 32;
let grounded = false;
function step(dt) {
  elapsed += dt;
  distance = Math.max(distance, startZ - pos.z);
  const keySteer = (keys.KeyA || keys.ArrowLeft ? -1 : 0) + (keys.KeyD || keys.ArrowRight ? 1 : 0);
  const s = keySteer || steer;
  const divingNow = diving || keys.ShiftLeft || keys.ShiftRight;

  vel.y -= GRAV * dt * (divingNow ? 2.3 : 1);
  // air control: lateral, plus gentle forward drive so a run never stalls
  vel.x += s * (anchor ? 26 : 46) * dt;
  if (!anchor && vel.z > -30) vel.z -= 20 * dt;
  if (divingNow) vel.z -= 16 * dt;
  vel.multiplyScalar(Math.max(0, 1 - (divingNow ? 0.02 : 0.045) * dt));
  const speed = vel.length();
  if (speed > 80) vel.multiplyScalar(80 / speed);

  pos.addScaledVector(vel, dt);
  grounded = false;

  // pendulum constraint + reel-in + pump
  if (anchor) {
    ropeLen = Math.max(15, ropeLen - 2.6 * dt);
    tmp.copy(pos).sub(anchor);
    const d = tmp.length();
    if (d > ropeLen) {
      tmp.multiplyScalar(ropeLen / d);
      pos.copy(anchor).add(tmp);
      tmp.normalize();
      const radial = vel.dot(tmp);
      if (radial > 0) vel.addScaledVector(tmp, -radial);
      vel.addScaledVector(tmp2.copy(vel).normalize(), 11 * dt); // pump
    }
    if (pos.z < anchor.z - 20) release(true); // swung past: auto-release
  } else if (holding) {
    grapple(); // keep trying while held (reticle shows the target meanwhile)
  }

  // building collision: slide along walls, run on roofs
  for (const b of buildings) {
    if (Math.abs(b.z - pos.z) > 34 || Math.abs(b.x - pos.x) > 34) continue;
    const hw = b.w / 2 + 0.65, hd = b.d / 2 + 0.65;
    const dx = pos.x - b.x, dz = pos.z - b.z;
    if (Math.abs(dx) < hw && Math.abs(dz) < hd && pos.y < b.h + 0.65) {
      if (pos.y > b.h - 2.6 && vel.y <= 1) {
        pos.y = b.h + 0.65;
        if (vel.y < -14) { burst(pos, 10, 4, 3, 0xd9b8ff); beep(200, 0.1, 'triangle', 0.06, -60); }
        vel.y = 0; grounded = true;
        if (holding && !anchor) { vel.y = 13; vel.z -= 6; grapple(); } // rooftop hop into swing
      } else {
        const pushX = (hw - Math.abs(dx)) * Math.sign(dx || 1);
        const pushZ = (hd - Math.abs(dz)) * Math.sign(dz || 1);
        if (Math.abs(pushX) < Math.abs(pushZ)) { pos.x += pushX; if (Math.sign(vel.x) !== Math.sign(pushX)) vel.x *= -0.18; }
        else { pos.z += pushZ; if (Math.sign(vel.z) !== Math.sign(pushZ)) vel.z *= -0.18; }
        vel.multiplyScalar(0.94);
        if (Math.random() < 0.012) burst(pos, 2, 2.5, 2, 0xffc9a0);
      }
    }
  }
  if (pos.y <= 1.1) { pos.y = 1.1; gameOver(); return; }
  pos.x = THREE.MathUtils.clamp(pos.x, -165, 165);
  if (Math.abs(pos.x) >= 165) vel.x *= -0.4;

  recycleCity(pos.z);

  // orbs: generous magnet so near-misses still feel good
  comboTimer -= dt; if (comboTimer <= 0) combo = 0;
  for (const o of orbs) {
    if (!o.taken) {
      const d = pos.distanceTo(o.pos);
      if (d < 9 && d > 0.01) o.pos.lerp(pos, (1 - d / 9) * 0.35); // magnet pull
      if (d < 4.6) {
        o.taken = true; o.group.visible = false;
        orbCount++; combo++; comboTimer = 4;
        vel.multiplyScalar(1.045); vel.y += 2.2;
        burst(o.pos, 26, 6, 7, 0xffd23f);
        beep(880 + Math.min(combo, 10) * 70, 0.16, 'triangle', 0.1, 340);
        toast(combo >= 3 ? `✦ ${orbCount}  ×${combo} combo` : `✦ ${orbCount}`);
        if (navigator.vibrate && navigator.userActivation?.hasBeenActive) navigator.vibrate(15);
      }
    }
    if (o.pos.z > pos.z + 34) { spawnOrb(o, Math.min(orbCursorZ, pos.z - 300)); orbCursorZ = o.pos.z - rand(70, 115); }
  }
  updateHud();
}

// ---------- camera + character animation + render ----------
const camPos = new THREE.Vector3(0, 78, 38);
const camLook = new THREE.Vector3(0, 70, -10);
let last = performance.now(), accumulator = 0, fpsTime = 0, fpsFrames = 0;
const STEP = 1 / 120;

function animateCharacter(now, dt) {
  const speed = vel.length();
  player.position.copy(pos);
  player.rotation.order = 'YXZ';
  const targetYaw = Math.atan2(-vel.x, -vel.z);
  let yawDiff = targetYaw - player.rotation.y;
  while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
  while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
  player.rotation.y += yawDiff * Math.min(1, dt * 7);
  const pitch = THREE.MathUtils.clamp(Math.atan2(-vel.y, Math.max(6, Math.hypot(vel.x, vel.z))), -1, 1);
  player.rotation.x += (pitch * 0.72 - player.rotation.x) * Math.min(1, dt * 6);
  const roll = THREE.MathUtils.clamp(-steer * 0.55 - vel.x * 0.006, -0.75, 0.75);
  player.rotation.z += (roll - player.rotation.z) * Math.min(1, dt * 6);

  const t = now / 1000;
  if (anchor) {
    // one arm up gripping the rope, body arched, legs trailing with a kick
    armR.rotation.x += (-2.9 - armR.rotation.x) * Math.min(1, dt * 10);
    armR.rotation.z = -0.25;
    armL.rotation.x = Math.sin(t * 3.2) * 0.5 - 0.4;
    armL.rotation.z = 0.7;
    legL.rotation.x = 0.55 + Math.sin(t * 4.1) * 0.35;
    legR.rotation.x = 0.25 + Math.cos(t * 3.7) * 0.35;
    hips.rotation.x = -0.18;
  } else if (grounded) {
    runPhase += dt * speed * 0.55;
    legL.rotation.x = Math.sin(runPhase) * 1.0;
    legR.rotation.x = Math.sin(runPhase + Math.PI) * 1.0;
    armL.rotation.x = Math.sin(runPhase + Math.PI) * 0.9;
    armR.rotation.x = Math.sin(runPhase) * 0.9;
    armL.rotation.z = 0.15; armR.rotation.z = -0.15;
    hips.rotation.x = 0.22;
    hips.position.y = 0.95 + Math.abs(Math.sin(runPhase)) * 0.09;
  } else if (diving || keys.ShiftLeft) {
    armL.rotation.x = armR.rotation.x = 2.6; // arms swept back, head-first tuck
    armL.rotation.z = 0.3; armR.rotation.z = -0.3;
    legL.rotation.x = legR.rotation.x = -0.15;
    hips.rotation.x = 0.35;
  } else {
    // freefall: arms spread like wings, legs cycling slowly
    const flap = Math.sin(t * 5.5) * 0.22;
    armL.rotation.z = 1.25 + flap; armR.rotation.z = -1.25 - flap;
    armL.rotation.x = armR.rotation.x = -0.25;
    legL.rotation.x = Math.sin(t * 4.4) * 0.45;
    legR.rotation.x = Math.sin(t * 4.4 + Math.PI) * 0.45;
    hips.rotation.x = 0.05;
  }
  if (!grounded) hips.position.y = 0.95;
  headG.rotation.x = -player.rotation.x * 0.55;
  // scarf streams behind, waving with speed
  scarf.rotation.x = 1.32 + Math.sin(t * 9) * 0.14 + THREE.MathUtils.clamp(speed / 160, 0, 0.5);
  scarf.rotation.y = Math.sin(t * 7.3) * 0.3;
}

function render(now) {
  requestAnimationFrame(render);
  let frameDt = Math.min(0.1, (now - last) / 1000); last = now;

  // adaptive quality: drop pixel ratio if the phone is struggling
  fpsTime += frameDt; fpsFrames++;
  if (fpsTime > 2.5) {
    const fps = fpsFrames / fpsTime;
    if (fps < 42 && pixelRatio > 1.25) { pixelRatio = Math.max(1.25, pixelRatio - 0.35); renderer.setPixelRatio(pixelRatio); resize(); }
    fpsTime = 0; fpsFrames = 0;
  }

  if (state === 'playing') {
    accumulator += frameDt;
    let n = 0;
    while (accumulator >= STEP && n < 14) { step(STEP); accumulator -= STEP; n++; if (state !== 'playing') break; }
    if (n === 14) accumulator = 0;
    hintTimer += frameDt;
    if (hintTimer > 6.5) $('hint').style.opacity = 0;
  } else if (state === 'title') {
    // slow attract drift over the city
    pos.z -= frameDt * 9; pos.y = 86 + Math.sin(now / 2600) * 5; pos.x = Math.sin(now / 4200) * 22;
    vel.set(Math.cos(now / 4200) * 6, 0, -26);
    recycleCity(pos.z);
    if (pos.z < -600) { pos.z = 20; buildCity(46); }
  }
  stepParticles(frameDt);
  shake = Math.max(0, shake - frameDt * 1.8);

  animateCharacter(now, Math.min(frameDt, 0.05));

  // rope cylinder between hand and anchor
  if (anchor) {
    tmp.set(pos.x, pos.y + 2.1, pos.z);
    tmp2.copy(anchor).sub(tmp);
    const len = tmp2.length();
    rope.position.copy(tmp).addScaledVector(tmp2, 0.5);
    rope.scale.set(1, len, 1);
    rope.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), tmp2.normalize());
    anchorGlow.material.opacity = 0.75 + Math.sin(now / 90) * 0.25;
  }
  // reticle: show where the next grapple will land while holding
  if (state === 'playing' && holding && !anchor) {
    const a = findAnchor();
    if (a) { reticle.visible = true; reticle.position.set(a.x, a.y, a.z); reticle.lookAt(camera.position); }
    else reticle.visible = false;
  } else reticle.visible = false;

  // orbs bob/spin
  for (const o of orbs) {
    o.group.position.set(o.pos.x, o.pos.y + Math.sin(now / 380 + o.pos.z) * 0.7, o.pos.z);
    o.ring.rotation.x = now / 700; o.ring.rotation.y = now / 520;
    const pulse = 1 + Math.sin(now / 230 + o.pos.z) * 0.14;
    o.core.scale.setScalar(pulse);
  }
  // beacons blink
  beacons.material.color.setHex(Math.sin(now / 420) > 0 ? 0xff4455 : 0x881122);

  // blob shadow on street or nearest roof below
  let shadowY = 0.07;
  for (const b of buildings) {
    if (Math.abs(pos.x - b.x) < b.w / 2 && Math.abs(pos.z - b.z) < b.d / 2 && b.h < pos.y)
      shadowY = Math.max(shadowY, b.h + 0.07);
  }
  blob.position.set(pos.x, shadowY, pos.z);
  const hAbove = pos.y - shadowY;
  blob.material.opacity = THREE.MathUtils.clamp(0.42 - hAbove / 190, 0.04, 0.42);
  blob.scale.setScalar(THREE.MathUtils.clamp(1 + hAbove / 55, 1, 2.4));

  // camera: close chase, damped, building-aware, speed FOV + shake
  const portrait = camera.aspect < 1;
  const back = portrait ? 11.5 : 10.5, up = portrait ? 3.7 : 3.2;
  tmp.copy(vel).setY(0);
  if (tmp.lengthSq() < 4) tmp.set(0, 0, -1); else tmp.normalize();
  tmp2.copy(pos).addScaledVector(tmp, -back); tmp2.y = pos.y + up;
  const damp = 1 - Math.exp(-frameDt * 4.6);
  camPos.lerp(tmp2, damp);
  // keep camera out of buildings: march from player to camera, stop at first wall
  {
    let frac = 1;
    for (let i = 2; i <= 14; i++) {
      const f = i / 14;
      const px = pos.x + (camPos.x - pos.x) * f;
      const py = pos.y + 2 + (camPos.y - pos.y - 2) * f;
      const pz = pos.z + (camPos.z - pos.z) * f;
      let inside = false;
      for (const b of buildings) {
        if (Math.abs(px - b.x) < b.w / 2 + 0.9 && Math.abs(pz - b.z) < b.d / 2 + 0.9 && py < b.h + 0.9) { inside = true; break; }
      }
      if (inside) { frac = Math.max(0.18, (i - 1) / 14); break; }
    }
    if (frac < 1) {
      camPos.x = pos.x + (camPos.x - pos.x) * frac;
      camPos.y = pos.y + 2 + (camPos.y - pos.y - 2) * frac;
      camPos.z = pos.z + (camPos.z - pos.z) * frac;
    }
  }
  camera.position.copy(camPos);
  if (shake > 0) camera.position.y += (Math.random() - 0.5) * shake * 1.6;
  tmp3.copy(pos).addScaledVector(vel, 0.28); tmp3.y += 1.6;
  camLook.lerp(tmp3, 1 - Math.exp(-frameDt * 7));
  camera.lookAt(camLook);
  camera.rotation.z += THREE.MathUtils.clamp(-steer * 0.06, -0.06, 0.06);
  const speed = vel.length();
  const targetFov = (portrait ? 76 : 66) + THREE.MathUtils.clamp((speed - 32) * 0.42, 0, 18);
  camera.fov += (targetFov - camera.fov) * Math.min(1, frameDt * 3.5);
  camera.updateProjectionMatrix();

  // world dressing follows the player
  sky.position.copy(camera.position);
  buildingUniforms.uCamPos.value.copy(camera.position);
  ground.position.set(Math.round(pos.x / BLOCK) * BLOCK, 0, Math.round((pos.z - 260) / BLOCK) * BLOCK);
  skyline.position.z = pos.z;
  for (const c of clouds) {
    c.position.x += frameDt * 2.2;
    if (c.position.z > pos.z + 160) { c.position.z = pos.z - rand(650, 850); c.position.x = pos.x + rand(-380, 380); }
    if (c.position.x > pos.x + 460) c.position.x = pos.x - 460;
  }
  // wind streaks + audio by speed
  streaks.material.opacity = THREE.MathUtils.clamp((speed - 42) / 130, 0, 0.55);
  if (streaks.material.opacity > 0) {
    for (let i = 0; i < S_COUNT; i++) {
      sPos[i * 3 + 2] += speed * frameDt * 1.15;
      if (sPos[i * 3 + 2] > 8) sPos.set([pos.x + rand(-26, 26), pos.y + rand(-14, 18), pos.z - rand(50, 85)], i * 3);
    }
    sGeo.attributes.position.needsUpdate = true;
  }
  if (windGain && !muted) windGain.gain.value += ((state === 'playing' ? THREE.MathUtils.clamp((speed - 24) / 420, 0, 0.16) : 0) - windGain.gain.value) * 0.08;

  renderer.render(scene, camera);
}
reset();
state = 'title';
requestAnimationFrame(render);

// ?demo=1 — hands-free attract mode (screenshots/QA + title backdrop proof)
if (new URLSearchParams(location.search).has('demo')) {
  startGame();
  setInterval(() => {
    if (state !== 'playing') { startGame(); return; }
    if (!anchor && vel.y < 9) { holding = true; grapple(); }
    else if (anchor && (pos.z < anchor.z + 16 || vel.y > 12)) { release(true); holding = false; }
    steer = THREE.MathUtils.clamp(-pos.x / 45, -0.7, 0.7);
  }, 380);
}

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
