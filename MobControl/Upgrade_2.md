# Project Role & Objective
You are an expert HTML5 game developer and UI/UX designer. Complete the **"Mob Control"** modular Vanilla JavaScript PWA (`mob-control/`) with **Part 3 Meta-Progression & Visual Polish**: **Post-Victory Brick Collection**, an **Upgrade Shop** (Cannon, Mobs, Champions, Ultimate), and **Unlockable Visual Themes**.

Preserve the existing modular architecture (`js/main.js`, `js/config.js`, `js/levels.js`, `js/entities.js`, `js/physics.js`, `js/renderer.js`, `js/input.js`, `js/audio.js`, `js/storage.js`), 60fps performance, and responsive Apple PWA experience across **iPhone, iPad, and MacBook**.

---

# 1. Post-Victory Brick Collection & Stage Rewards
Recreate the rewarding *Mob Control* end-of-stage looting sequence:
1. **Victory Surge & Brick Drops:**
   - When the Enemy Base reaches `0 HP`, trigger a **3-second Victory Surge** where all remaining Blue units and Champions on the field rush into the crumbling Enemy Base ruins.
   - Each surviving unit reaching the ruins converts into **Bricks** (1 Brick per normal stickman, 5 Bricks per Champion), launching arcing golden-orange brick icons into a live counter on the Victory screen (accompanied by rapid ascending Web Audio coin/brick pickup chimes).
   - Also award a smaller Brick payout in **Endless Survival Mode** proportional to enemies defeated and survival time.
2. **Persistent Currency (`js/storage.js`):**
   - Store the player's total **Bricks** balance, current **Upgrade Levels**, and **Unlocked/Active Themes** in `localStorage`.

---

# 2. Cannon, Mob, Champion & Ultimate Upgrade Shop
Add an **Upgrades** modal/drawer accessible from the Title Screen and Victory Screen, featuring clean mobile-friendly cards with current level, stat preview, and Brick cost:
1. **Cannon Fire Rate (`fireRateLevel`):**
   - Increases units fired per second (e.g., from `4.0/s` up to `10.0/s`) and upgrades the cannon's visual barrel trim (bronze -> silver -> gold -> neon).
2. **Mob Power & Speed (`mobLevel`):**
   - Increases Blue unit movement speed and gives regular units a scaling chance to spawn as **Armored Units** (`2 HP`, surviving two Red enemy hits instead of one).
3. **Champion Strength (`championLevel`):**
   - Increases Champion starting HP (e.g., `25` -> `30` -> `35`...) and reduces the charge required to launch a Champion.
4. **Ultimate Payload (`ultimateLevel`):**
   - Increases the number of rockets fired during **Rocket Barrage** and expands their blast radius.
5. **Balanced Scaling Formula:**
   - Use a clear exponential/polynomial cost curve in `config.js` (e.g., `baseCost * Math.pow(1.35, level - 1)`) so early upgrades feel snappy after 1–2 stages while higher levels give long-term progression.

---

# 3. Custom Visual Themes (`css/main.css` & `js/renderer.js`)
Add a **Themes** tab inside the Upgrade/Customization menu allowing players to switch the entire arena, unit, and UI color palette on the fly (with 1 default theme unlocked and 3+ themes unlockable using Bricks):
1. **Classic Arena (Default - Free):** Bright sky-blue track, cobalt Blue mobs, crimson Red enemies, warm sunlit shadows.
2. **Neon Cyber (Unlockable):** Dark obsidian grid track with glowing cyan/magenta neon borders, electric-cyan Blue mobs, hot-pink Red enemies, and glowing laser gates.
3. **Desert Temple (Unlockable):** Warm sandstone track, turquoise Blue mobs, terracotta/obsidian Red enemies, golden pyramid-style bases.
4. **Arctic Frost (Unlockable):** Icy glacier track with subtle snow particles, frost-blue mobs, volcanic-orange Red enemies, crystalline gates.

---

# 4. Polish, Haptics & PWA Finishing Touches
- **Tactile Feedback:** Trigger `navigator.vibrate(15)` (where supported) on Champion launches, Rocket explosions, and Victory sweeps, paired with subtle CSS/Canvas micro-animations on button presses and upgrade purchases.
- **Audio Hooks (`js/audio.js`):** Add synthesized Web Audio chimes for `onBrickCollect` (rapid pitch-climbing tick) and `onUpgradePurchase` (triumphant power-up chord).
- **Clean Responsive Layout:** Ensure the Upgrades & Themes drawer scrolls smoothly inside `100dvh` with `env(safe-area-inset-bottom)` padding so no buttons are ever cut off on iPhone, iPad, or MacBook.

---

# Implementation Instructions
1. Review the existing `mob-control/` files so all new state variables (`bricks`, `upgrades`, `activeTheme`, `unlockedThemes`) integrate seamlessly with `storage.js`, `config.js`, and `renderer.js`.
2. Write every updated or new file in full—do not leave placeholder `// TODO` logic.
3. Confirm that existing save data from Part 1/Part 2 migrates gracefully (defaulting new fields like `bricks: 0` and level `1` upgrades if missing in `localStorage`).
