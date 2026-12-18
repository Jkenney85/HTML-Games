# Swarm Surge

An original crowd-runner arcade game, built as an installable PWA. It uses vanilla HTML5 Canvas, CSS and ES modules, with no build step and no dependencies.

Hold to fire a stream of teal pod runners. Steer them through **×N** and **+N** gates to multiply the swarm. Units leave from the tip of the barrel and arc down onto a narrow lane. Each one deals 1 damage per hit. It trades blows with enemies and deals 1 damage when it reaches the enemy fortress. A **+N** gate pays out N bonus units, then fades for a moment while it recharges; **×N** gates work all the time.

Enemies come in four sizes, with health to match. Bigger ones are slower, take more hits and do more damage to your base:

| Enemy | HP | Base damage |
|---|---|---|
| Small | 1 | 1 |
| Medium | 3 | 3 |
| Large | 8 | 8 |
| Giant | 20 | 20 |

Each stage opens with small enemies and brings in the bigger sizes over its first waves.

## Powers and hazards

- **Champions.** Every gate clone and every enemy you defeat fills the gold bar, which is built into the cannon and shown in the bottom-left HUD. When the bar is full, the cannon glows gold. **Release** your hold, press **Shift** or tap the gold bar to launch a giant crowned Champion. It has 25 HP and ploughs through enemies, losing 1 HP for each one it crushes. Gates clone it, up to 8 Champions at a time. When it reaches the fortress, it deals damage equal to its remaining HP.
- **Rocket Barrage.** This fills more slowly, from kills and base hits. When the bottom-right rocket button pulses, tap it or press **E** / **Enter**. Over 2.5 s, 8–12 rockets fall on target reticles in the upper half of the arena. Their shockwaves wipe out enemy clusters, and three rockets hit the fortress directly.
- **Obstacles** appear from Stage 3, in procedural stages, and in Endless after a few gate shifts.
  - **Bumper pillars** split streams around them.
  - **Paddle spinners** knock units sideways.
  - **Saw spinners**, marked with red dashes, destroy normal units. Champions get knocked back and lose 2 HP.
- **Red gates** appear in later stages: **−N** swallows up to N units and refills over time, and **÷2** destroys every second unit. Champions survive them but lose HP.

## Bricks, upgrades and themes

- **Victory Surge.** When the fortress falls, it crumbles into ruins, and for 3 seconds every surviving unit rushes in. Each one becomes Bricks: 1 per unit, 5 per Champion. The bricks arc into a live counter at the top of the screen. Endless runs pay Bricks for kills and survival time, and a lost Campaign stage pays a small consolation.
- **Upgrades & Themes.** Open it from the title screen or the victory screen. Upgrade costs follow `baseCost × 1.35^(level − 1)`.

| Upgrade | Effect |
|---|---|
| Cannon Fire Rate | 5.0 to 10.0 shots/s. The barrel trim goes bronze, silver, gold, then neon |
| Mob Power & Speed | Up to +36% unit speed, and up to a 45% chance to fire Armored units (2 HP) |
| Champion Strength | 25 to 70 HP, and the gold bar fills up to about 40% faster |
| Ultimate Payload | Up to 7 more rockets, and up to a 56% wider blast |

- **Themes:**
  - **Classic Arena** (default, free): sky-blue track, cobalt crowd, crimson enemies.
  - **Sunset Dunes** (free): the original look.
  - **Desert Temple** (400 Bricks): sandstone track, golden pyramid base.
  - **Arctic Frost** (600 Bricks): icy track, snow, crystal gates.
  - **Neon Cyber** (800 Bricks): obsidian grid, neon borders, laser gates.
- **Haptics.** A short vibration on Champion launches, rocket blasts, the victory sweep and purchases, where the browser supports it. Android Chrome does; iOS Safari ignores it.
- **Saves.** Bricks, upgrade levels and themes are stored in `localStorage` with the rest of your progress. Saves from earlier versions load with 0 Bricks, level-1 upgrades and the Classic theme.

## Modes

- **Campaign:** five training stages (central ×2, sliding +10, split ×2/+15, stacked moving gates, fast twin gates), then an endless run of seeded procedural stages. Base HP rises, waves come faster and bigger, and the share of larger enemies grows. Stages run about 40 s to 2 minutes, with a few hundred to over a thousand enemies, and later stages expect some upgrades. You win when the fortress reaches 0 HP and lose when an enemy crosses the dashed defense line. Progress is saved, and you can replay any unlocked stage from the menu.
- **Endless Survival:** waves keep growing, and every 18 s the gates glide to a new layout with new values. The run tracks units spawned, enemies defeated, survival time and your best score.

## Controls

| Input | Action |
|---|---|
| Touch / mouse: hold anywhere | Fire |
| Drag left / right while holding | Move the cannon (1:1 with your finger) |
| ← → or A / D | Move |
| Space (or ↑ / W) | Fire |
| Release the hold, or Shift | Launch a Champion (when the gold bar is full) |
| E / Enter, or the rocket button | Rocket Barrage (when charged) |
| P or Esc | Pause |

Add `?debug` to the URL to show an FPS and unit counter.

## Project layout

```text
index.html        entry point, HUD and overlays, PWA meta tags
manifest.json     PWA manifest
sw.js             service worker (offline, stale-while-revalidate)
css/main.css      full-viewport canvas, safe-area insets, UI
js/main.js        bootstrap, modes, fixed-timestep loop, HUD, SW registration
js/config.js      tuning constants, unit archetypes, colours
js/levels.js      starter stages, procedural stages, wave + Endless directors
js/entities.js    unit pool, gates, base, cannon, particle/floater pools
js/physics.js     spatial hash, separation, 1-to-1 combat, gates, base damage
js/renderer.js    2.5D perspective renderer with pre-rendered sprite frames
js/input.js       pointer + keyboard input
js/audio.js       Web Audio hooks (onFire, onGateMultiply, onClash, onBaseHit, onWin…)
js/storage.js     localStorage progress, records, Bricks, upgrades, themes (with migration)
js/shop.js        Upgrades & Themes drawer
icons/            SVG + PNG app icons
Dockerfile, docker/nginx.conf, docker-compose.yml
```

### Tuning

- `UPGRADES`, `UPGRADE_GROWTH`, `BRICKS` and `THEMES` in `config.js` set upgrade effects and costs, payouts, and theme palettes.
- `CHAMPION` and `BARRAGE` in `config.js` hold the Champion HP, the active cap, rocket count and timing, blast radius and damage values.
- `UNIT_TYPES` defines the units: `normal`, `armored`, `champion` and the enemy sizes `brute`, `heavy` and `giant` (radius, HP, damage, base damage, speed and mass). Each stage's `waves.mix` sets the odds of each enemy size.
- `WORLD.W` is the lane width, and `CONFIG.LANE_FILL` is how much of the screen width it may take. Level layouts are written at 400 wide and scaled to fit. `MUZZLE_HEIGHT`, `MUZZLE_LIFT` and `LAUNCH_BOOST` shape the arc out of the barrel. `ADD_GATE_RECHARGE` sets how long a +N gate rests.
- The `CHARGE_*` and `ULT_*` values in `config.js` set how fast the two bars fill.
- All game events go through `Physics.hooks` and the `audio` object. Every sound is synthesized with the Web Audio API (no audio files), rate-limited, and passed through a compressor. The audio unlocks on the first touch or key press, as iOS requires.

## Run locally

Any static server works. ES modules and the service worker won't run from `file://`.

```bash
python3 -m http.server 8000
```

Then open http://localhost:8000.

## Run in Docker

```bash
docker compose up -d --build
```

Then open http://localhost:8081. To use another port, set `SWARM_SURGE_PORT=9000` before the command. You can also run the image without Compose:

```bash
docker build -t swarm-surge .
```

```bash
docker run -d --name swarm-surge -p 8081:8080 swarm-surge
```

The image is `nginx-unprivileged` (runs as a non-root user and listens on port 8080 inside the container). It has a `/healthz` health check.

## Install on iPhone / iPad

iOS only installs PWAs from a secure origin: `https://`, or `localhost` on the device itself. To test from your phone:

1. Serve the game over HTTPS. You could put the Docker container behind a reverse proxy with a certificate, or use a tunnel such as `cloudflared tunnel --url http://localhost:8081`.
2. Open the URL in **Safari** on the iPhone or iPad.
3. Tap **Share** → **Add to Home Screen** → **Add**.
4. Launch it from the Home Screen icon. It runs full-screen, respects the notch and home indicator, and works offline after the first load.

On a Mac, you can install it the same way: Safari's **File → Add to Dock**, or Chrome's install icon in the address bar.
