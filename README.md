# Dusk Swing

**▶ Play: https://aniketatgithub.github.io/dusk-swing/**

A free, phone-first browser game. Swing between rooftops over a stylized sunset
city, chase the glowing orbs, keep your speed. No sign-up, no install, instant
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
| Pause / mute / restart | Top-right buttons | Same |

Releasing at the top of the arc gives a boost (the yellow reticle previews
your next anchor). Ending a dive converts downward speed into forward speed.
Walls are for wall-running, roofs for running, and the street bounces you
back up at a speed cost — only a dead stop ends the run. Orbs sit on natural
swing lines and add speed and score; your best run is saved on-device.

**v3.0 (mechanics overhaul):** anchor aim-assist scoring (ahead + above +
slightly to the side, alternating), reel-in rope with swing pumping and
forward drive, anti-stuck auto-release, wall-run/roof-run/street-bounce,
dive-boost conversion, speed-aware camera. All feel constants live in the
`TUNING` object at the top of `game.js`. Scripted-play simulation through
the real physics (90s runs): naive hold/release play covers ~2.2–2.7km at
~30–36 m/s average with zero deaths; v2 managed 141m before hanging
motionless on a facade.

## Tech

- [Three.js](https://threejs.org) r160 (vendored minified module, MIT) + vanilla JS, no build step, zero external requests
- Procedural endless city: one `InstancedMesh` for all buildings, rows recycle
  ahead of the player; canvas-generated window texture; gradient sky shader
- Pendulum-constraint grapple physics, AABB rooftop collision, chase camera
  with speed FOV kick
- Adaptive quality: pixel-ratio cap and building density by device class,
  no shadow maps (blob shadow), synth audio (zero audio assets)
- PWA: manifest + service worker, works offline after first load

## Hosting & scale

100% static — HTML/JS/images only, **no backend**. Currently on GitHub Pages
($0). A static site scales by CDN: moving to Cloudflare Pages (free tier,
global edge cache) is a DNS change, and the same files can absorb effectively
unlimited players because every visitor just downloads ~700 KB of static
files (mostly the vendored Three.js module), cached by the service worker
after first load. Scores are `localStorage`-only in v1; a global
leaderboard later fits a free-tier serverless function + KV store without
changing the game.

## Run locally

```sh
python3 -m http.server 8000
# open http://localhost:8000
```

## License

MIT — see [LICENSE](LICENSE).

## v2.0 overhaul (Dec 15, 2026)

Rebuilt after playtest feedback ("looks like shit and full of bugs" — fair):
procedural facade shader with real lit windows, articulated character with
swing/freefall/dive/run animation, cylinder rope with anchor glow + target
reticle, orb halos/light pillars/magnet, particles + wind streaks + synth
wind audio, building-aware camera, fixed-timestep physics (no slow-mo, no
tunneling), multi-touch dive, game-over/best-run flow, network-first service
worker so updates reach players.
