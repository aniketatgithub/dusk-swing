// Game orchestration: fixed-step simulation (120Hz) decoupled from render,
// interpolated player position, adaptive pixel ratio, event -> feedback.
import * as THREE from 'three';
import { Sim, State } from './physics.js';
import { TUNING } from './tuning.js';
import { Input, haptic } from './input.js';
import { AudioEngine } from './audio.js';
import { Character } from './character.js';
import { World } from './world.js';
import { ChaseCamera } from './camera.js';
import { UI } from './ui.js';

const params = new URLSearchParams(location.search);
const SEED = params.has('seed') ? Number(params.get('seed')) : (Date.now() % 100000);
const AUTOPILOT = params.has('auto');       // QA / demo mode

const canvas = document.getElementById('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
const coarse = matchMedia('(pointer: coarse)').matches;
let pixelRatio = Math.min(devicePixelRatio || 1, coarse ? 1.8 : 2);
renderer.setPixelRatio(pixelRatio);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.12;

const scene = new THREE.Scene();
const sim = new Sim(SEED);
const world = new World(scene, SEED);
const character = new Character(scene);
const chase = new ChaseCamera();
const audio = new AudioEngine();

let phase = AUTOPILOT ? 'playing' : 'title';   // title | playing | paused | over
let runTime = 0;
let hintUntil = 0;
let best = null;
try { best = JSON.parse(localStorage.getItem('dusk-swing-best') || 'null'); } catch { best = null; }

const ui = new UI({
  onPlay: startRun,
  onPause: togglePause,
  onRestart: () => { if (phase === 'playing' || phase === 'paused' || phase === 'over') startRun(); },
  onMute: () => { audio.ensure(); ui.toast(audio.toggleMute() ? 'Muted' : 'Sound on'); },
  onShare: shareScore,
});
ui.showBest(best);
ui.setPhase(phase);

const input = new Input(canvas, document.getElementById('dive'), {
  onFirstTouch: () => audio.ensure(),
  onPause: togglePause,
  onRestart: () => { if (phase !== 'title') startRun(); },
  onMute: () => { audio.ensure(); ui.toast(audio.toggleMute() ? 'Muted' : 'Sound on'); },
});

function startRun() {
  audio.ensure();
  sim.reset();
  runTime = 0;
  hintUntil = performance.now() + 5200;
  phase = 'playing';
  ui.setPhase(phase);
  chase.snapTo(sim.pos);
}
function togglePause() {
  if (phase === 'playing') { phase = 'paused'; ui.setPhase(phase); audio.setWind(0); }
  else if (phase === 'paused') { phase = 'playing'; ui.setPhase(phase); }
}
function gameOver() {
  phase = 'over';
  const result = { distance: Math.floor(sim.distance), score: sim.score, orbs: sim.orbsCollected };
  const isBest = !best || result.score > best.score || (result.score === best.score && result.distance > best.distance);
  if (isBest) {
    best = result;
    try { localStorage.setItem('dusk-swing-best', JSON.stringify(best)); } catch { /* private mode */ }
    ui.showBest(best);
  }
  ui.showFinal(sim, runTime, isBest);
  ui.setPhase(phase);
  audio.death(); audio.setWind(0);
  haptic([60, 40, 90]);
}
async function shareScore() {
  const text = `Dusk Swing: ${Math.floor(sim.distance)}m, ${sim.score} pts, ${sim.orbsCollected} orbs. Hold to swing, release to fly:`;
  const url = 'https://aniketatgithub.github.io/dusk-swing/';
  try {
    if (navigator.share) await navigator.share({ title: 'Dusk Swing', text, url });
    else { await navigator.clipboard.writeText(`${text} ${url}`); ui.toast('Copied!'); }
  } catch { /* user cancelled */ }
}

// Skilled autopilot: title-screen demo + QA mode. Same policy the
// simulation tests use, so what you see is what the tests prove.
let autoHold = false;
function autopilotInput() {
  if ((sim.state === State.AIR || sim.state === State.RUN || sim.state === State.WALL) && !autoHold && sim.vel.y < 6) autoHold = true;
  else if (sim.state === State.SWING && sim.anchor && (sim.anchor.z - sim.pos.z) / sim.ropeLen > 0.45) autoHold = false;
  return {
    hold: autoHold,
    steer: Math.max(-1, Math.min(1, -sim.pos.x / 18 - sim.vel.x / 40)),
    dive: sim.pos.y > 62 && sim.vel.y < -4,
  };
}

function handleEvents() {
  for (const e of sim.events) {
    switch (e.type) {
      case 'attach': audio.attach(); haptic(12); break;
      case 'release':
        audio.release(e.perfect);
        if (e.perfect) { ui.toast('PERFECT RELEASE'); haptic([18, 30, 18]); }
        world.burst(sim.pos, e.perfect ? 16 : 6, 6, 4);
        break;
      case 'orb':
        audio.orb(e.combo); haptic(10);
        world.burst(e.orb, 14, 8, 6);
        if (e.combo >= 3) ui.toast(`×${Math.min(e.combo, 8)} COMBO`);
        break;
      case 'bounce': audio.bounce(); chase.addShake(0.35); world.burst(sim.pos, 12, 9, 7); haptic(45); break;
      case 'land': case 'wallRun': audio.land(); break;
      case 'diveExit': world.burst(sim.pos, 8, 5, 3); break;
      case 'death': if (phase === 'playing') gameOver(); break;
    }
  }
  sim.events.length = 0;
}

function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h, false);
  chase.resize(w, h);
}
addEventListener('resize', resize);
addEventListener('orientationchange', () => setTimeout(resize, 60));
resize();
chase.snapTo(sim.pos);

document.addEventListener('visibilitychange', () => {
  if (document.hidden && phase === 'playing') togglePause();
});

// Adaptive quality: if frames run long, step pixel ratio down (never up
// mid-run, avoids oscillation).
let frameEma = 16, qualityCooldown = 0;
function adaptQuality(frameMs, now) {
  frameEma = frameEma * 0.95 + frameMs * 0.05;
  if (now < qualityCooldown) return;
  if (frameEma > 21 && pixelRatio > 1) {
    pixelRatio = Math.max(1, pixelRatio - 0.25);
    renderer.setPixelRatio(pixelRatio);
    resize();
    qualityCooldown = now + 4000;
    frameEma = 16;
  }
}

const renderPos = new THREE.Vector3();
let last = performance.now(), accumulator = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const frameMs = Math.min(100, now - last);
  last = now;
  adaptQuality(frameMs, now);

  if (phase === 'playing' || phase === 'title') {
    accumulator += frameMs / 1000;
    let steps = 0;
    while (accumulator >= TUNING.fixedDt && steps < 14) {
      const inp = (phase === 'title' || AUTOPILOT) ? autopilotInput() : input.snapshot();
      sim.step(inp);
      if (phase === 'playing') runTime += TUNING.fixedDt;
      accumulator -= TUNING.fixedDt;
      steps++;
    }
    if (steps === 14) accumulator = 0;   // tab was asleep; don't spiral
    handleEvents();
    if (phase === 'title' && sim.state === State.DEAD) sim.reset();
  }

  // Interpolate between fixed steps for smooth motion at any refresh rate.
  const alpha = Math.min(1, accumulator / TUNING.fixedDt);
  renderPos.set(
    sim.prevPos.x + (sim.pos.x - sim.prevPos.x) * alpha,
    sim.prevPos.y + (sim.pos.y - sim.prevPos.y) * alpha,
    sim.prevPos.z + (sim.pos.z - sim.prevPos.z) * alpha);

  const time = now / 1000;
  character.update(renderPos, sim.vel, sim.state, sim.anchor?.side ?? sim.wallSide, frameMs / 1000, time);
  chase.update(renderPos, sim.vel, frameMs / 1000, phase === 'title');
  world.update(sim, renderPos, chase.cam.position, frameMs / 1000, time);
  if (phase === 'playing') {
    ui.update(sim, runTime, now < hintUntil);
    audio.setWind(Math.min(1, sim.speed() / 58));
  }
  renderer.render(scene, chase.cam);
}
requestAnimationFrame(frame);

// Headless QA hooks (read-only snapshot; harmless in production).
window.__game = {
  snapshot: () => ({
    phase, state: sim.state, pos: { ...sim.pos }, vel: { ...sim.vel },
    distance: sim.distance, score: sim.score, orbs: sim.orbsCollected,
    swings: sim.stats.swings, speed: sim.speed(),
  }),
  start: startRun,
};

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').catch(() => { /* offline is optional */ });
}
