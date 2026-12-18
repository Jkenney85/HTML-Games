# Project Role & Objective
You are an expert HTML5 game developer and UI/UX designer. Complete the **"Block Blast!"** modular Vanilla JavaScript PWA (`block-blast/`) with **Part 3 Polish & Meta-Features**: **Tactical Power-Ups** (Rotate, Hammer, Tray Reroll), a deterministic **Daily Challenge Mode**, and **Custom Visual Themes**.

Preserve the existing modular architecture (`js/main.js`, `js/config.js`, `js/shapes.js`, `js/engine.js`, `js/renderer.js`, `js/input.js`, `js/levels.js`, `js/audio.js`, `js/storage.js`, `css/main.css`, `css/animations.css`, `index.html`), 60fps performance, and responsive Apple PWA compatibility across **iPhone, iPad, and MacBook**.

---

# 1. Tactical Power-Ups (`js/engine.js`, `js/input.js`, `js/renderer.js`)
Add a sleek **Power-Up Toolbar** beneath the piece tray (positioned cleanly above `env(safe-area-inset-bottom)`) with three strategic tools earned via gameplay milestones/combos or replenished per run:
1. **Rotate Piece (`rotate`):**
   - Tapping the Rotate button activates Rotate Mode (or rotates a selected tray piece 90° clockwise with a smooth spring animation).
   - Works seamlessly on both touch (tap tool -> tap tray piece) and desktop (click or press `R` while hovering/dragging a piece).
2. **Hammer / Bomb Smash (`hammer`):**
   - Tapping the Hammer button enters targeting mode with a glowing reticle over the 8x8 grid.
   - Tapping any grid cell smashes a **3x3 area** centered on that cell—clearing filled blocks, cracking/destroying Ice, and breaking Wooden Crates (while safely collecting any Gems in the blast radius).
3. **Tray Reroll (`reroll`):**
   - Immediately discards the remaining pieces in the current tray and deals 3 fresh, guaranteed-playable pieces.
4. **Balanced Economy:**
   - Award **Stars / Coins** during Classic high-score milestones, Adventure level clears, and Daily Challenges so players can replenish power-up charges or unlock themes without disrupting core gameplay balance.

---

# 2. Deterministic Daily Challenge Mode (`js/daily.js` & `js/storage.js`)
Add a **Daily Challenge** card to the main menu alongside Classic and Adventure Modes:
1. **Date-Seeded PRNG (`js/daily.js`):**
   - Implement a lightweight deterministic seeded random number generator (e.g., Mulberry32) seeded from the user's local calendar date (`YYYY-MM-DD`).
   - Every player on the same calendar day gets the exact same **starting pre-filled board**, **gem/clear objective**, and **identical sequence of spawned tray pieces**.
2. **Calendar Streak & Completion Badge:**
   - Track completed dates and the player's **Current Daily Streak** in `localStorage`.
   - Display a compact monthly check-mark calendar badge on the Daily Challenge card and award a bonus Star payout upon completion.

---

# 3. Custom Visual Themes (`css/main.css` & `js/renderer.js`)
Add a **Themes** drawer/modal accessible from the top menu allowing players to switch the entire board, block shading, and UI palette immediately (with Classic default unlocked and 3+ themes unlockable with earned Stars):
1. **Classic Jewel (Default - Free):** Deep navy slate board (`#121826`) with vibrant glossy beveled jewel blocks.
2. **Cozy Woodcraft (Unlockable):** Warm walnut/oak wooden board frame, carved maple/mahogany/cedar grain blocks, and soft warm drop shadows.
3. **Neon Arcade (Unlockable):** Pitch-black grid with glowing cyber-grid lines, luminous neon blocks with outer bloom, and electric particle trails.
4. **Pastel Matcha (Unlockable):** Soft cream/sage minimalist board with matte tactile ceramic blocks (matcha green, sakura pink, yuzu yellow, sky blue).

---

# 4. Mobile Polish, Haptics & Audio Finishing Touches
- **Haptic Feedback:** Trigger subtle `navigator.vibrate()` pulses (where supported) on piece snap, Hammer smash, Rotate click, and Daily Challenge completion.
- **Audio Hooks (`js/audio.js`):** Add synthesized Web Audio effects for `onRotate` (crisp mechanical click), `onHammerSmash` (punchy low-end thump + crackle), `onReroll` (quick card-shuffle whoosh), and `onThemeUnlock` (bright chime).
- **Save Data Migration:** Ensure existing `localStorage` data from Part 1 and Part 2 migrates cleanly without errors by providing safe defaults for `stars`, `powerUps`, `dailyHistory`, `activeTheme`, and `unlockedThemes`.

---

# Implementation Instructions
1. Inspect the existing `block-blast/` files first so all new power-up interactions, Daily Challenge seeding, and theme variables integrate cleanly with `engine.js`, `renderer.js`, `input.js`, and `storage.js`.
2. Write every updated or new file in full—do not leave placeholder `// TODO` stubs.
3. Verify that switching themes, using power-ups in both Classic and Adventure modes, and playing the Daily Challenge run smoothly at 60fps across iPhone, iPad, and MacBook viewports.
