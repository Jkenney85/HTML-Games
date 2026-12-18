# Project Role & Objective
You are an expert HTML5 game developer and audio/physics programmer. Upgrade the existing **"Mob Control"** modular Vanilla JavaScript PWA (`mob-control/`) with **Part 2 Gameplay Mechanics & Juice**: **Champions**, the **Rocket Barrage Ultimate**, **Arena Obstacles**, and **Web Audio API Synthesized Sound Effects**.

Preserve the existing folder structure (`js/main.js`, `js/config.js`, `js/levels.js`, `js/entities.js`, `js/physics.js`, `js/renderer.js`, `js/input.js`, `js/audio.js`, `js/storage.js`), 60fps spatial-hash performance, and cross-device Apple PWA compatibility (iPhone, iPad, MacBook).

---

# 1. Champions System (Giant Units)
Activate and expand the `chargeMeter` and `unit.type === 'champion'` hooks from Part 1:
1. **Charging & Firing:**
   - Every Blue unit spawned through a multiplier gate or Enemy unit defeated fills a **Golden Champion Charge Bar** integrated cleanly into the player's cannon and bottom HUD.
   - When the charge bar reaches **100%**, the cannon glows gold. **Releasing** touch/mouse (or pressing `Shift` / tapping a dedicated Champion trigger) launches a **Giant Champion** down the lane and resets the bar to `0%`.
2. **Champion Stats & Behavior:**
   - **Size & Visuals:** ~2.5x larger radius and height than standard stickmen, golden/armored helmet or crown styling, heavy footsteps, and a distinct floating HP badge above its head.
   - **Combat & Gate Interaction:** Champions have **25 HP** (configurable in `config.js`). Instead of dying 1-for-1 against Red enemies, a Champion plows straight through Red units—deducting `1 HP` per enemy crushed while sending enemy particles flying.
   - **Gate Cloning:** Passing a Champion through a multiplier gate clones it (capping max active Champions on screen at `8` to preserve balance and clarity).
   - **Base Damage:** Reaching the Enemy Base deals heavy damage equal to the Champion's **remaining HP** (e.g., a Champion arriving with 18 HP deals 18 damage to the base).

---

# 2. Rocket Barrage Ultimate
Add a secondary **Ultimate Ability** that charges alongside combat:
1. **Ultimate Charge & HUD Button:**
   - Fills more slowly than the Champion bar (via enemy kills and base hits).
   - When full (`100%`), display an interactive, pulsing **Rocket Barrage** button in the bottom corner (positioned cleanly above `env(safe-area-inset-bottom)` for one-thumb mobile access, or triggered with `E`/`Enter` on Mac).
2. **Barrage Execution:**
   - Activating triggers a 2.5-second aerial bombardment: **8–12 rockets** streak down from above with target reticles on the upper half of the arena, exploding in AoE shockwaves that wipe out clusters of Red enemies and deal direct explosive damage to the Enemy Base, accompanied by subtle camera shake.

---

# 3. Arena Obstacles (`js/levels.js` & `js/physics.js`)
Introduce dynamic hazards into Stages 3+ and procedural/endless waves:
1. **Rotating Spinner Blades:**
   - Central or offset circular hubs with 2–4 rotating arms placed mid-lane.
   - **Physics:** Units colliding with a spinning blade arm are either knocked laterally along the blade's tangent or eliminated in a spark burst, forcing players to time their shots or aim around the sweep.
2. **Bumper Pillars:**
   - Static circular rubberized pillars that deflect passing Blue and Red units smoothly around them, splitting crowd streams into multiple paths toward different multiplier gates.
3. **Enemy Multiplier Gates (Red Gates / Shrinkers):**
   - Occasional red `-5` or `/2` hazard gates in higher levels that subtract or halve Blue units passing through them, rewarding precision aiming.

---

# 4. Procedural Web Audio Sound Effects (`js/audio.js`)
Replace the stubbed hooks in `js/audio.js` with zero-dependency **Web Audio API synthesized sound effects** (no external `.mp3`/`.wav` files needed):
- **iOS/Safari Audio Unlock:** Automatically unlock and resume `AudioContext` on the user's first `pointerdown` or `keydown` event.
- **Mute Toggle:** Add a clean speaker mute/unmute icon button in the top HUD that persists in `localStorage`.
- **Synthesized SFX:**
  - `onFire`: Soft, punchy low-pass pneumatic pop (pitch-varied slightly so rapid fire never sounds robotic).
  - `onGateMultiply`: Bright, ascending crystalline chime whose pitch scales slightly with rapid consecutive triggers.
  - `onClash`: Crisp, subtle percussive snap (throttled to max ~15 triggers/sec so massive 300-unit battles don't clip audio).
  - `onChampionLaunch`: Deep brassy synth horn / power-up chord.
  - `onRocketExplosion`: Filtered white-noise boom with a sub-bass drop.
  - `onBaseHit` & `onWin`: Satisfying thud on base impact and an upbeat celebratory arpeggio fanfare on stage clear.

---

# Implementation Instructions
1. Inspect the existing files in `mob-control/` first so all new properties, entity pools, and UI elements integrate seamlessly with your current code.
2. Update `config.js`, `entities.js`, `physics.js`, `levels.js`, `renderer.js`, `input.js`, `audio.js`, and `index.html` / `css/main.css` in full—do not leave placeholder `// TODO` stubs.
3. Verify that 300+ units, multiple Champions, spinning obstacles, and Web Audio SFX run smoothly at 60fps with zero console errors on both desktop and mobile Safari.
