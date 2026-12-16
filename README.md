# Dusk Swing

**▶ Play: https://aniketatgithub.github.io/dusk-swing/?v=5**

A free, phone-first browser game. Swing between rooftops over a stylized sunset
city, chase the orbs, keep your speed. No sign-up, no install, instant
load — it also installs as a PWA if you want it on your home screen.

An original game inspired by the swinging-game genre. No affiliation with any
film or comics franchise.

## Controls

| | Phone | Desktop |
|---|---|---|
| Swing (grapple) | **Hold** anywhere | Hold **Space** |
| Release / fly | Let go | Release Space |
| Steer | Drag left / right | **A** / **D** or arrows |
| Dive | **DIVE** button | **Shift** |
| Pause / mute / restart | Top-right buttons | **P** / **M** / **R** |

The yellow reticle previews your next anchor — a press is never whiffed: hold
and the grapple fires the moment a good anchor exists. The rope attaches at exactly your distance from the anchor and reels in
smoothly — clicking never moves you. Release at the top of the arc and your
momentum does the rest ("PERFECT RELEASE" when you nail it). Ending a dive
converts downward speed into forward speed. Walls are for wall-running and
climbing, roofs for running, and the street bounces you back up at a speed
cost — only a dead stop ends the run. Orbs sit on natural swing lines and
chain into combos; your best run is saved on-device and shareable from the
game-over screen.

## v5.0 — input never repositions you

v4's click attached a rope shorter than the distance to the anchor, so the
constraint yanked the character toward the anchor in one step. v5: rope
starts at exact attach distance and reels in smoothly, release preserves
momentum exactly, steering ramps in as a smoothed force, dive-exit
conversion is gradual. A regression test asserts per-step position
continuity under adversarial tap/drag/dive sequences.

## v4.0 — bottom-up rebuild

v1–v3 were one 1,000-line `game.js`. v4 rebuilt the core properly:

```
src/tuning.js     every feel constant in one object
src/rng.js        deterministic hashing (no Math.random in the sim)
src/city.js       pure procedural city: buildingAt(seed,col,row), anchors, orbs
src/physics.js    pure simulation core — no DOM, no Three.js, fixed-step 120Hz
src/input.js      multi-touch hold/drag/dive + keys + haptics
src/audio.js      synth wind/blips, zero audio assets
src/character.js  articulated character, procedural poses, scarf
src/world.js      instanced city + facade shader, sky, orbs, rope, particles
src/camera.js     velocity-anticipating chase camera, speed FOV
src/ui.js         HUD / title / pause / game-over / share
src/main.js       fixed-step loop decoupled from render, interpolation,
                  adaptive pixel ratio, title-screen autopilot demo
tests/            node:test unit tests for the physics core
tools/            scripted-play simulation + headless QA (screenshots/touch)
```

The city is a pure function of `(seed, column, row)` — physics, rendering and
tests always agree, and nothing needs recycling state. The avenue layout is
designed around the swing corridor: inner towers' top corners are the grapple
anchors, heights vary smoothly so anchors form a readable rhythm.

**Proven by simulation before visuals** (`node tools/simulate.mjs`, 90s runs
through the real physics, 5 seeds):

| policy | distance | avg speed | swings | deaths |
|---|---|---|---|---|
| naive (fixed hold/release rhythm) | 2.6–2.9 km | 34–38 m/s | ~44 | 0 |
| skilled (release at arc top) | 3.5–3.6 km | 42–44 m/s | 46–54 | 0 |

(v5 numbers: rope attaches at true distance and release is momentum-only —
no teleport on click, no velocity snap on release; v4's longer distances
included both.) Swing cadence ~1.2–1.5s per skilled swing, releases
average +13–18 m/s upward. Unit tests
(`node --test tests/physics.test.mjs`, 18 tests) cover pendulum
speed build, rope constraint, position continuity under adversarial
click/drag/dive input, momentum-preserving release, dive conversion, steering,
anchor aim-assist/alternation, no-whiffed-holds, roof/wall/street behaviour,
state-machine exits (no stuck states), determinism, and the scripted-play
thresholds above. Headless QA (`node tools/qa.cjs`) drives iPhone
portrait/landscape, simulated touch, and asserts zero console errors.

## Tech

- [Three.js](https://threejs.org) r160 (vendored minified module, MIT) + vanilla JS, no build step, zero external requests
- One `InstancedMesh` for all buildings + facade shader (metre-sized lit
  windows), gradient sky shader with sun/stars, fog depth, blob shadow
- Perf budget for mid phones: pixel-ratio cap with adaptive step-down,
  instancing everywhere, fixed particle pool, no per-frame allocations in
  the hot loop, no shadow maps
- PWA: manifest + network-first service worker, works offline after first load

## Hosting & scale

100% static — HTML/JS/images only, **no backend**. Currently on GitHub Pages
($0). A static site scales by CDN: moving to Cloudflare Pages (free tier,
global edge cache) is a DNS change, and the same files can absorb effectively
unlimited players because every visitor just downloads ~700 KB of static
files (mostly the vendored Three.js module), cached by the service worker
after first load. Scores are `localStorage`-only; a global leaderboard later
fits a free-tier serverless function + KV store without changing the game.
(Cloudflare migration + custom domain are pending the owner's decision.)

## Run locally

```sh
python3 -m http.server 8000
# open http://localhost:8000   (?seed=42 for a fixed city, ?auto=1 for autopilot)
node --test tests/physics.test.mjs
node tools/simulate.mjs
```

## License

MIT — see [LICENSE](LICENSE).
