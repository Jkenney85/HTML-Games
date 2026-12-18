# Project Role & Objective
You are an expert HTML5 game developer and audio programmer. Upgrade the existing **"Block Blast!"** modular Vanilla JavaScript PWA (`block-blast/`) with **Part 2 Features**: **Adventure Mode** (structured levels with pre-filled boards, gem/item collection goals, and interactive obstacles), **Mode Switching**, and **Procedural Web Audio API Sound Effects**.

Preserve the existing folder structure (`js/main.js`, `js/config.js`, `js/shapes.js`, `js/engine.js`, `js/renderer.js`, `js/input.js`, `js/storage.js`, `js/audio.js`, `css/main.css`, `css/animations.css`, `index.html`), 60fps smoothness, and responsive Apple PWA experience across **iPhone, iPad, and MacBook**.

---

# 1. Mode Selection & Adventure Progression (`js/levels.js` & `js/storage.js`)
Add a clean **Mode Selector** on the start/pause menu allowing players to switch seamlessly between **Classic Endless Mode** and **Adventure Mode**:
1. **Adventure Level Architecture (`js/levels.js`):**
   - Create a dedicated `js/levels.js` module containing **15 hand-crafted introductory Adventure levels** followed by a **procedural Adventure level generator** so players never run out of stages.
   - Each level definition specifies:
     - `levelNumber` & `title`
     - `initialGrid`: Pre-placed colored blocks and obstacles on the 8x8 board.
     - `objectives`: One or more clear goals—either **Score Target** (e.g., reach `1,500` points) or **Collectible Gems/Items** (e.g., collect `12` embedded Gems by clearing the rows/columns containing them).
     - `moveLimit` (optional on select challenge levels, or unlimited moves until board-lock).
2. **Adventure HUD & Victory Flow:**
   - Replace the Classic score-only header during Adventure Mode with a compact **Level & Objective Tracker** (showing remaining Gems with crisp icons or a Score progress bar, plus remaining moves if applicable).
   - Completing all objectives triggers a celebratory **Level Complete** overlay with a **Next Level** button and saves unlocked Adventure progress to `localStorage`.

---

# 2. Interactive Grid Obstacles & Collectibles (`js/engine.js` & `js/renderer.js`)
Activate the `{ filled, color, obstacle, item }` cell object structure designed in Part 1 to support authentic *Block Blast!* Adventure mechanics:
1. **Collectible Gems (`item: 'gem'`):**
   - Embedded inside pre-placed blocks or resting on empty cells.
   - Clearing a row or column passing through a Gem cell collects the Gem, flying a sparkling gem icon up into the HUD objective counter.
2. **Ice Blocks (`obstacle: 'ice'`, `hp: 2`):**
   - Translucent frosted overlay on a filled block.
   - The first line clear passing through an Ice cell cracks and melts the ice (`hp: 2 -> 1`), leaving a normal colored block behind; a second line clear clears the block completely.
3. **Wooden Crates (`obstacle: 'crate'`):**
   - Solid blocker tiles that cannot be placed over.
   - **Adjacent Clear Rule:** Unlike standard blocks, Crates are smashed and removed whenever a row or column **directly adjacent** (orthogonally) to the crate is cleared—or when a line passes directly through them.
4. **Smart Tray Fairness for Adventure:**
   - Update `shapes.js` so piece spawning respects pre-filled obstacles and ensures at least one piece in every set of 3 can legally fit on the current board whenever open space exists.

---

# 3. Procedural Web Audio Sound Effects (`js/audio.js`)
Replace the stubbed hooks in `js/audio.js` with zero-dependency **Web Audio API synthesized sound effects** (no external audio files required):
- **iOS/Safari Audio Unlock:** Automatically unlock and resume `AudioContext` on the user's first `pointerdown` or `keydown` event.
- **Mute Toggle:** Add a subtle speaker mute/unmute icon button in the top HUD and persist the preference in `localStorage`.
- **Synthesized SFX:**
  - `onPickup`: Soft, crisp wooden/glass tactile tap when grabbing a piece from the tray.
  - `onPlace`: Warm, low-pitched percussive thud when snapping a piece onto the 8x8 grid.
  - `onClear`: Shimmering harmonic chord sweep; multi-line clears (2, 3, 4+ lines) layer richer, higher-octave chimes.
  - `onCombo`: Ascending musical pentatonic chime whose pitch climbs higher with each consecutive `comboCount` (`x2`, `x3`, `x4`...).
  - `onObstacleHit` / `onGemCollect`: Crisp ice-shatter/wood-crack transient for obstacles and a bright sparkling bell ping for collected gems.
  - `onLevelWin` & `onGameOver`: Upbeat celebratory marimba/synth arpeggio on Adventure level clear, and a gentle descending tone on Game Over.

---

# Implementation Instructions
1. Inspect the existing `block-blast/` files first so all new Adventure states, cell rendering layers (ice overlays, crate textures, gem icons), and audio hooks integrate cleanly without breaking Classic Endless Mode.
2. Write every updated or new file in full (`js/levels.js`, `js/engine.js`, `js/renderer.js`, `js/shapes.js`, `js/audio.js`, `js/storage.js`, `js/main.js`, `index.html`, `css/main.css`)—do not leave placeholder `// TODO` stubs.
3. Ensure existing Classic Mode high scores and saved states in `localStorage` migrate smoothly without errors.
