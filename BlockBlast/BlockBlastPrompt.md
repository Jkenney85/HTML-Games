# Project Role & Objective
You are an expert HTML5 game developer and software architect. Build a faithful, highly polished clone of the mobile puzzle game **"Block Blast!"** (Classic Endless Mode) as a modular, multi-file **Progressive Web App (PWA)** using **Vanilla HTML5, CSS3, and ES6 JavaScript modules** (zero build tools or external frameworks required).

The game must run smoothly at 60fps and feel native across **iPhone, iPad, and macOS Safari/Chrome**, with clean, decoupled architecture designed so **Adventure Mode** (levels, pre-filled grids, gem/ice obstacles) and **extra polish** (Web Audio synth SFX, themes, power-ups) can be easily added in future iterations.

---

# 1. File & Folder Architecture
Organize the codebase cleanly into the following modular structure:
```text
block-blast/
├── index.html          # Main entry point, semantic layout, PWA meta tags
├── manifest.json       # PWA manifest for "Add to Home Screen" on iOS/iPadOS/macOS
├── sw.js               # Basic service worker for offline caching
├── css/
│   ├── main.css        # CSS variables (themes), responsive layout, safe-area insets
│   └── animations.css  # Keyframes for line clears, combo popups, screen shake
└── js/
    ├── main.js         # App initialization, viewport scaling, PWA registration
    ├── config.js       # Grid size (8x8), color palette, scoring rules, touch offsets
    ├── shapes.js       # Polyomino definitions (1x1 up to 3x3, L-shapes, T-shapes, lines) & weighted RNG
    ├── engine.js       # Pure game state & logic (placement validation, line clearing, combos, game-over detection)
    ├── renderer.js     # HTML5 Canvas or DOM-grid rendering, ghost preview, particle effects
    ├── input.js        # Unified Pointer/Touch/Mouse handler with mobile vertical offset drag
    └── storage.js      # localStorage wrapper for High Score & saved active game state
Use code with caution.

2. Core Gameplay Mechanics ("Block Blast!" Rules)

Implement the exact rules and feel of Block Blast!:
1. The Board: An 8x8 grid.
2. Piece Tray: Three random polyomino pieces are spawned at the bottom tray at a time. New pieces only spawn once all 3 pieces in the current tray have been placed on the board.
3. Smart Piece Spawning (Fairness): Use a weighted random generator that includes standard Block Blast! shapes (1x1, 1x2, 1x3, 1x4, 1x5, 2x2, 3x3, 2x3, 3x2, small/big L-shapes, T-shapes, S/Z-shapes, diagonal 2/3 blocks). Ensure at least one spawned piece in a new set of 3 can fit on the current board if space exists.
4. Placement & Clearing:
	• Dropping a piece onto valid empty cells locks it into the grid.
	• Immediately check for any completed rows (8 horizontal) and/or columns (8 vertical).
	• Simultaneous Multi-Line Clears: Rows and columns clear simultaneously (crucial for cross-clears where a row and column intersect).
5. Scoring & Combo System:
	• Placement Points: Award points equal to the number of blocks in the placed piece (e.g., +4 for a 2x2).
	• Line Clear Points: Base clear score (e.g., 10 points per cleared line) multiplied when clearing 2, 3, 4+ lines in a single move.
	• Combo Streak: Placing consecutive pieces that result in at least one line clear increments a comboCount multiplier. If a piece is placed without clearing a line (or within a grace window of moves matching the mobile game—make the grace window configurable in config.js, defaulting to 3 moves), reset the combo streak.
6. Game Over Detection:
	• After every placement (and after any line clears finish), check if any remaining piece in the tray can legally fit anywhere on the 8x8 board.
	• Dim/desaturate pieces in the tray that currently have no valid moves.
	• If none of the remaining tray pieces can fit, trigger a smooth Game Over state displaying Final Score, Best Score, and an instant "Play Again" button.

3. Cross-Device Controls & UX (iPhone, iPad, MacBook)

1. Mobile Offset Drag (Crucial):
	• On touch devices (pointerType === 'touch'), when the user grabs a piece from the tray, smoothly animate the piece upward by a configurable vertical offset (e.g., ~80px–100px above the finger) so the user's thumb never obscures the blocks while aiming.
	• On desktop mouse/trackpad (pointerType === 'mouse'), keep the piece centered directly under the cursor (offset = 0).
2. Grid Ghost Preview & Clear Highlight:
	• As the dragged piece hovers over valid grid cells, render a translucent ghost preview snapped to the exact target cells.
	• Proactive Line Highlight: If dropping the piece at the hovered position would complete one or more rows/columns, highlight those entire rows/columns on the board in the dragged piece's color so the player gets immediate visual feedback before releasing.
3. Responsive Apple Viewport & PWA Polish:
	• Prevent rubber-band scrolling, pull-to-refresh, and pinch-zoom (touch-action: none; user-select: none; overflow: hidden;).
	• Respect env(safe-area-inset-top) and env(safe-area-inset-bottom) for iPhone notches/Dynamic Island and Home Indicator.
	• Scale the board cleanly from narrow iPhone portrait screens up to iPad split-view and MacBook desktop windows.

4. Visual Polish & Extensibility Hooks

• Visual Style: Rich dark-navy/slate background (#121826), subtle recessed 8x8 grid cells, and vibrant glossy/beveled jewel-toned blocks (Red, Orange, Yellow, Green, Cyan, Blue, Purple).
• Juice & Feedback: Include lightweight particle bursts on line clears, floating score/combo text popups ("Combo x3!", "Great!", "Amazing!"), and subtle board pulse/shake on multi-line clears.
• Future-Proofing for Adventure Mode & Polish:
	• Keep engine.js completely decoupled from DOM/Canvas rendering.
	• Structure grid cells as objects ({ filled: boolean, color: string | null, obstacle: null, item: null }) rather than simple booleans so Adventure Mode obstacles (ice, crates, gems) can be added cleanly later.
	• Create a stub js/audio.js module with clean event hooks (onPickup, onPlace, onClear, onCombo, onGameOver) ready for Web Audio API sound effects later.

Implementation Instructions

1. Start by creating the complete folder structure and writing every file in full—do not leave placeholder // TODO logic for core gameplay.
2. Ensure index.html can be opened directly or served via any static HTTP server (e.g., VS Code Live Server) with zero console errors.
3. Briefly explain how to test it locally and how to add it to an iPhone/iPad Home Screen via Safari.

***