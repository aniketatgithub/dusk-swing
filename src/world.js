// Rendering only. Reads simulation state + the pure city function; owns no
// gameplay state. Buildings: one InstancedMesh windowed around the player
// (matrices refreshed only when the row window moves), facade shader with
// metre-sized lit windows, fog for depth. No per-frame allocations in the
// hot loop (scratch objects reused).
import * as THREE from 'three';
import { COLUMNS, ROW_SPACING, buildingAt, orbsInSegment, ORB_SEGMENT, rowOf } from './city.js';

const FOG_COLOR = new THREE.Color(0x8a4a72);
const ROWS_AHEAD = 16, ROWS_BEHIND = 3;
const ROWS = ROWS_AHEAD + ROWS_BEHIND;
const COUNT = COLUMNS.length * ROWS;

function glowTexture(stops) {
  const cv = document.createElement('canvas'); cv.width = cv.height = 128;
  const g = cv.getContext('2d');
  const grad = g.createRadialGradient(64, 64, 2, 64, 64, 64);
  for (const [o, c] of stops) grad.addColorStop(o, c);
  g.fillStyle = grad; g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class World {
  constructor(scene, seed) {
    this.seed = seed;
    this.windowRow = null;
    scene.fog = new THREE.Fog(FOG_COLOR, 130, 560);
    scene.add(new THREE.HemisphereLight(0xffd9b0, 0x4a2a72, 1.35));
    const sun = new THREE.DirectionalLight(0xffb37a, 2.4);
    sun.position.set(-140, 90, -260); scene.add(sun);
    const fill = new THREE.DirectionalLight(0x7a9ae0, 0.5);
    fill.position.set(120, 60, 160); scene.add(fill);

    // Sky dome: gradient + sun glow + stars.
    this.sky = new THREE.Mesh(
      new THREE.SphereGeometry(950, 32, 20),
      new THREE.ShaderMaterial({
        side: THREE.BackSide, depthWrite: false, fog: false,
        vertexShader: 'varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
        fragmentShader: `
          varying vec3 vDir;
          float hash(vec3 p){ p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
          void main(){
            vec3 d = normalize(vDir); float h = d.y;
            vec3 zenith = vec3(0.12,0.09,0.37), mid = vec3(0.55,0.24,0.55);
            vec3 horizon = vec3(1.00,0.52,0.30), below = vec3(0.34,0.17,0.37);
            vec3 c = h > 0.0 ? mix(horizon, mid, smoothstep(0.0,0.28,h))
                             : mix(horizon, below, smoothstep(0.0,-0.25,h));
            c = mix(c, zenith, smoothstep(0.22,0.75,h));
            vec3 sunDir = normalize(vec3(-0.38,0.10,-1.0));
            float s = max(dot(d, sunDir), 0.0);
            c += vec3(1.0,0.55,0.28) * pow(s,22.0) * 0.42;
            c += vec3(1.0,0.72,0.42) * pow(s,160.0) * 0.75;
            c += vec3(1.0,0.86,0.63) * smoothstep(0.99955,0.99985,s) * 1.15;
            float star = step(0.9985, hash(floor(d*220.0))) * smoothstep(0.35,0.8,h);
            c += vec3(star) * 0.7;
            gl_FragColor = vec4(c,1.0);
          }`,
      }));
    scene.add(this.sky);

    this.glowTex = glowTexture([[0, 'rgba(255,255,255,1)'], [0.25, 'rgba(255,220,160,.85)'], [1, 'rgba(255,160,80,0)']]);

    // Clouds.
    this.clouds = [];
    const cloudTex = glowTexture([[0, 'rgba(255,214,196,.55)'], [0.55, 'rgba(255,170,170,.28)'], [1, 'rgba(255,150,170,0)']]);
    for (let i = 0; i < 30; i++) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: cloudTex, transparent: true, depthWrite: false, fog: false, opacity: 0.25 + (i % 5) * 0.07 }));
      const w = 140 + (i * 67) % 230;
      sp.scale.set(w, w * 0.26, 1);
      sp.position.set(((i * 173) % 700) - 350, 125 + (i * 41) % 130, -(i * 97) % 850);
      scene.add(sp); this.clouds.push(sp);
    }

    // Buildings (instanced, facade shader).
    const geo = new THREE.BoxGeometry(1, 1, 1); geo.translate(0, 0.5, 0);
    this.buildingUniforms = {
      uSunDir: { value: new THREE.Vector3(-0.38, 0.35, -1).normalize() },
      uFogColor: { value: FOG_COLOR }, uFogNear: { value: 130 }, uFogFar: { value: 560 },
      uCamPos: { value: new THREE.Vector3() },
    };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.buildingUniforms,
      vertexShader: `
        varying vec3 vLocal; varying vec3 vScale; varying vec3 vNormalW; varying vec3 vWorld; varying float vSeed;
        void main(){
          vLocal = position;
          vec4 wp = instanceMatrix * vec4(position,1.0);
          vScale = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
          vSeed = fract(instanceMatrix[3].x * 0.173 + instanceMatrix[3].z * 0.311);
          vNormalW = normalize(mat3(instanceMatrix) * normal);
          vec4 world = modelMatrix * wp; vWorld = world.xyz;
          gl_Position = projectionMatrix * viewMatrix * world;
        }`,
      fragmentShader: `
        varying vec3 vLocal; varying vec3 vScale; varying vec3 vNormalW; varying vec3 vWorld; varying float vSeed;
        uniform vec3 uSunDir; uniform vec3 uFogColor; uniform float uFogNear; uniform float uFogFar; uniform vec3 uCamPos;
        float hash(vec2 p){ vec3 p3 = fract(vec3(p.xyx)*0.1031); p3 += dot(p3,p3.yzx+33.33); return fract((p3.x+p3.y)*p3.z); }
        void main(){
          vec3 n = normalize(vNormalW);
          vec3 palette[6];
          palette[0]=vec3(0.62,0.42,0.58); palette[1]=vec3(0.48,0.36,0.62); palette[2]=vec3(0.72,0.46,0.52);
          palette[3]=vec3(0.40,0.34,0.58); palette[4]=vec3(0.78,0.55,0.46); palette[5]=vec3(0.55,0.44,0.68);
          vec3 base = palette[int(vSeed*5.99)];
          float sunAmt = clamp(dot(n,uSunDir),0.0,1.0);
          vec3 col;
          if (n.y > 0.5) {
            col = base*0.55 + vec3(0.10,0.05,0.04);
            vec2 e = abs(vLocal.xz);
            col += vec3(1.0,0.62,0.38) * smoothstep(0.44,0.5,max(e.x,e.y)) * 0.35;
            float panel = step(0.96,fract(vLocal.x*vScale.x/4.0)) + step(0.96,fract(vLocal.z*vScale.z/4.0));
            col *= 1.0 - panel*0.12;
            col *= 0.75 + 0.55*sunAmt;
          } else {
            float u = (abs(n.x) > 0.5 ? vLocal.z*vScale.z : vLocal.x*vScale.x);
            float v = vLocal.y*vScale.y;
            vec2 cell = vec2(floor(u/2.05), floor(v/3.0));
            vec2 f = vec2(fract(u/2.05), fract(v/3.0));
            float win = step(0.22,f.x)*step(f.x,0.78)*step(0.25,f.y)*step(f.y,0.82);
            win = max(win, step(v,4.2)*step(0.12,f.x)*step(f.x,0.88)*step(0.15,f.y)*step(f.y,0.9));
            float r = hash(cell + vSeed*91.7);
            vec3 winCol = r > 0.82 ? vec3(0.65,0.82,1.0)*0.9 : vec3(1.0,0.72,0.38)*(1.1+r*0.7);
            vec3 glass = mix(vec3(0.16,0.14,0.30), winCol, step(0.42,r));
            float shade = 0.42 + 0.85*sunAmt;
            float ao = mix(0.55,1.0,clamp(v/26.0,0.0,1.0));
            vec3 wall = base*shade*ao;
            wall += vec3(1.0,0.6,0.4) * smoothstep(0.965,1.0,vLocal.y) * 0.28;
            float aa = clamp(fwidth(u)*0.45 + fwidth(v)*0.45, 0.0, 1.0);
            vec3 avgGlass = mix(vec3(0.16,0.14,0.30), vec3(0.95,0.66,0.36), 0.5);
            col = mix(wall, mix(glass,avgGlass,aa)*(0.55+0.45*shade), win*(1.0-aa*0.55));
          }
          float dist = length(vWorld - uCamPos);
          col = mix(col, uFogColor, smoothstep(uFogNear,uFogFar,dist));
          gl_FragColor = vec4(col,1.0);
        }`,
    });
    this.city = new THREE.InstancedMesh(geo, mat, COUNT);
    this.city.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.city.frustumCulled = false;
    scene.add(this.city);

    // Rooftop props (AC boxes / water towers), second instanced mesh.
    const propGeo = new THREE.BoxGeometry(1, 1, 1); propGeo.translate(0, 0.5, 0);
    this.props = new THREE.InstancedMesh(propGeo, new THREE.MeshLambertMaterial({ color: 0x8a5f7a }), COUNT);
    this.props.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.props.frustumCulled = false;
    scene.add(this.props);

    // Antenna beacons.
    this.beacons = new THREE.InstancedMesh(
      new THREE.SphereGeometry(0.42, 8, 8),
      new THREE.MeshBasicMaterial({ color: 0xff4455 }), COUNT);
    this.beacons.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.beacons.frustumCulled = false;
    scene.add(this.beacons);

    // Street: avenue plane with canvas texture (lanes + streetlight glow).
    this.street = new THREE.Mesh(
      new THREE.PlaneGeometry(300, 900),
      new THREE.MeshBasicMaterial({ map: this.streetTexture(), fog: true }));
    this.street.rotation.x = -Math.PI / 2;
    scene.add(this.street);

    // Orbs: instanced spheres + halo sprites.
    this.orbMesh = new THREE.InstancedMesh(
      new THREE.SphereGeometry(0.85, 14, 12),
      new THREE.MeshBasicMaterial({ color: 0xffd23f }), 20);
    this.orbMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.orbMesh.frustumCulled = false;
    scene.add(this.orbMesh);
    this.orbHalos = [];
    for (let i = 0; i < 20; i++) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex, transparent: true, depthWrite: false, opacity: 0.85 }));
      sp.scale.set(6, 6, 1); scene.add(sp); this.orbHalos.push(sp);
    }

    // Rope: cylinder between hand and anchor + anchor glow + preview reticle.
    this.rope = new THREE.Mesh(
      new THREE.CylinderGeometry(0.055, 0.055, 1, 6),
      new THREE.MeshBasicMaterial({ color: 0xfff2dd }));
    this.rope.visible = false; scene.add(this.rope);
    this.anchorGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex, transparent: true, depthWrite: false }));
    this.anchorGlow.scale.set(4.5, 4.5, 1); this.anchorGlow.visible = false; scene.add(this.anchorGlow);
    this.reticle = new THREE.Mesh(
      new THREE.RingGeometry(1.15, 1.45, 28),
      new THREE.MeshBasicMaterial({ color: 0xffd23f, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false }));
    this.reticle.visible = false; scene.add(this.reticle);

    // Blob shadow.
    this.shadow = new THREE.Mesh(
      new THREE.CircleGeometry(1.1, 20),
      new THREE.MeshBasicMaterial({ color: 0x14082a, transparent: true, opacity: 0.35, depthWrite: false }));
    this.shadow.rotation.x = -Math.PI / 2; scene.add(this.shadow);

    // Particles: fixed pool, ring buffer.
    this.pCount = 320; this.pHead = 0;
    this.pPos = new Float32Array(this.pCount * 3);
    this.pVel = new Float32Array(this.pCount * 3);
    this.pLife = new Float32Array(this.pCount);
    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute('position', new THREE.BufferAttribute(this.pPos, 3).setUsage(THREE.DynamicDrawUsage));
    this.particles = new THREE.Points(pGeo, new THREE.PointsMaterial({
      map: this.glowTex, size: 1.5, transparent: true, depthWrite: false,
      color: 0xffc98a, blending: THREE.AdditiveBlending, sizeAttenuation: true,
    }));
    this.particles.frustumCulled = false;
    scene.add(this.particles);
    for (let i = 0; i < this.pCount; i++) this.pPos[i * 3 + 1] = -100;

    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion();
    this._v = new THREE.Vector3(); this._s = new THREE.Vector3();
    this._up = new THREE.Vector3(0, 1, 0);
  }

  streetTexture() {
    const cv = document.createElement('canvas'); cv.width = 512; cv.height = 512;
    const g = cv.getContext('2d');
    g.fillStyle = '#241a3e'; g.fillRect(0, 0, 512, 512);
    // avenue (centre band maps to |x|<19 of 300m plane -> px 112..144)
    g.fillStyle = '#2e2450'; g.fillRect(216, 0, 80, 512);
    g.fillStyle = 'rgba(255,210,120,.85)';
    for (let y = 0; y < 512; y += 64) { g.fillRect(254, y, 4, 30); }
    g.fillStyle = 'rgba(255,170,90,.5)';
    for (let y = 16; y < 512; y += 84) { g.beginPath(); g.arc(220, y, 4, 0, 7); g.arc(292, y, 4, 0, 7); g.fill(); }
    const t = new THREE.CanvasTexture(cv);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(1, 44);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }

  burst(at, n, spread = 7, up = 5) {
    for (let i = 0; i < n; i++) {
      const j = this.pHead; this.pHead = (this.pHead + 1) % this.pCount;
      this.pPos[j * 3] = at.x; this.pPos[j * 3 + 1] = at.y; this.pPos[j * 3 + 2] = at.z;
      this.pVel[j * 3] = (Math.random() - 0.5) * spread;
      this.pVel[j * 3 + 1] = Math.random() * up;
      this.pVel[j * 3 + 2] = (Math.random() - 0.5) * spread;
      this.pLife[j] = 0.55 + Math.random() * 0.4;
    }
  }

  refreshCity(centerRow) {
    let idx = 0;
    for (let r = 0; r < ROWS; r++) {
      const row = centerRow - ROWS_BEHIND + r;
      for (let col = 0; col < COLUMNS.length; col++, idx++) {
        const b = buildingAt(this.seed, col, row);
        this._m.compose(this._v.set(b.x, 0, b.z), this._q.identity(), this._s.set(b.w, b.h, b.d));
        this.city.setMatrixAt(idx, this._m);
        // prop on some roofs
        const hasProp = b.seed > 0.45;
        const pw = hasProp ? 3 + b.seed * 5 : 0.001;
        this._m.compose(
          this._v.set(b.x + (b.seed - 0.5) * b.w * 0.5, b.h, b.z + (b.seed - 0.35) * b.d * 0.5),
          this._q, this._s.set(pw, hasProp ? 2 + b.seed * 3.4 : 0.001, pw));
        this.props.setMatrixAt(idx, this._m);
        const hasBeacon = b.seed > 0.72;
        this._m.compose(
          this._v.set(b.x, hasBeacon ? b.h + 3.4 : -50, b.z),
          this._q, this._s.set(1, 1, 1));
        this.beacons.setMatrixAt(idx, this._m);
      }
    }
    this.city.instanceMatrix.needsUpdate = true;
    this.props.instanceMatrix.needsUpdate = true;
    this.beacons.instanceMatrix.needsUpdate = true;
  }

  // sim: Sim, renderPos: interpolated player position, camPos for fog uniform
  update(sim, renderPos, camPos, dt, time) {
    const centerRow = rowOf(renderPos.z);
    if (centerRow !== this.windowRow) { this.windowRow = centerRow; this.refreshCity(centerRow); }
    this.buildingUniforms.uCamPos.value.copy(camPos);
    this.sky.position.copy(camPos);
    this.street.position.set(0, 0.02, renderPos.z - 330);
    this.beacons.material.color.setScalar(0).offsetHSL(0.985, 0.85, 0.35 + 0.25 * Math.sin(time * 4));
    for (const c of this.clouds) {
      if (c.position.z > renderPos.z + 120) c.position.z -= 900;
      if (c.position.z < renderPos.z - 900) c.position.z += 900;
    }

    // Orbs in the next few segments.
    let oi = 0;
    const seg = Math.max(0, Math.floor((-renderPos.z - 40) / ORB_SEGMENT));
    for (let s = seg; s < seg + 4 && oi < 20; s++) {
      for (const o of orbsInSegment(this.seed, s)) {
        if (oi >= 20) break;
        const gone = sim.collectedOrbs.has(o.id) || o.z > renderPos.z + 14;
        const bob = Math.sin(time * 2.6 + o.id) * 0.55;
        const scale = gone ? 0.001 : 1 + Math.sin(time * 4 + o.id * 1.7) * 0.13;
        this._m.compose(this._v.set(o.x, o.y + bob, o.z), this._q.identity(), this._s.set(scale, scale, scale));
        this.orbMesh.setMatrixAt(oi, this._m);
        const halo = this.orbHalos[oi];
        halo.visible = !gone;
        halo.position.set(o.x, o.y + bob, o.z);
        oi++;
      }
    }
    for (; oi < 20; oi++) {
      this._m.compose(this._v.set(0, -100, 0), this._q, this._s.set(0.001, 0.001, 0.001));
      this.orbMesh.setMatrixAt(oi, this._m);
      this.orbHalos[oi].visible = false;
    }
    this.orbMesh.instanceMatrix.needsUpdate = true;

    // Rope + anchor glow / preview reticle.
    if (sim.state === 'swing' && sim.anchor) {
      const a = sim.anchor;
      this._v.set(a.x - renderPos.x, a.y - (renderPos.y + 0.9), a.z - renderPos.z);
      const len = this._v.length();
      this.rope.visible = true;
      this.rope.position.set(
        (a.x + renderPos.x) / 2, (a.y + renderPos.y + 0.9) / 2, (a.z + renderPos.z) / 2);
      this.rope.scale.set(1, len, 1);
      this.rope.quaternion.setFromUnitVectors(this._up, this._v.normalize());
      this.anchorGlow.visible = true;
      this.anchorGlow.position.set(a.x, a.y, a.z);
      this.reticle.visible = false;
    } else {
      this.rope.visible = false; this.anchorGlow.visible = false;
      if (sim.preview) {
        this.reticle.visible = true;
        this.reticle.position.set(sim.preview.x, sim.preview.y, sim.preview.z);
        this.reticle.lookAt(camPos);
        const s = 1 + Math.sin(time * 6) * 0.14;
        this.reticle.scale.set(s, s, s);
      } else this.reticle.visible = false;
    }

    // Blob shadow on street or roof below (approx: street, fade with height).
    this.shadow.position.set(renderPos.x, 0.15, renderPos.z);
    const hFrac = THREE.MathUtils.clamp(1 - renderPos.y / 90, 0.08, 1);
    this.shadow.scale.setScalar(0.6 + hFrac);
    this.shadow.material.opacity = 0.38 * hFrac;

    // Particles.
    for (let i = 0; i < this.pCount; i++) {
      if (this.pLife[i] <= 0) continue;
      this.pLife[i] -= dt;
      this.pVel[i * 3 + 1] -= 9 * dt;
      this.pPos[i * 3] += this.pVel[i * 3] * dt;
      this.pPos[i * 3 + 1] += this.pVel[i * 3 + 1] * dt;
      this.pPos[i * 3 + 2] += this.pVel[i * 3 + 2] * dt;
      if (this.pLife[i] <= 0) this.pPos[i * 3 + 1] = -100;
    }
    this.particles.geometry.attributes.position.needsUpdate = true;
  }
}
