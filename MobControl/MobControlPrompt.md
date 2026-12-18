# Project Role & Objective
You are an expert HTML5 game developer and physics programmer. Build a faithful, high-performance clone of the mobile arcade game **"Mob Control"** as a modular, multi-file **Progressive Web App (PWA)** using **Vanilla HTML5 Canvas, CSS3, and ES6 JavaScript modules** (zero build tools or external frameworks required).

The game must maintain a smooth **60fps** even with **300+ active units** on screen, feel native across **iPhone, iPad, and macOS Safari/Chrome**, and feature a decoupled architecture so **Champions (Giant units), Ultimates (Rocket Barrage), obstacles (rotating blades/bumpers), and card/coin upgrades** can be cleanly added in future iterations.

---

# 1. File & Folder Architecture
Organize the codebase cleanly into the following modular structure:
```text
mob-control/
├── index.html          # Entry point, HUD overlays (mode selector, level/score, base HP), PWA meta tags
├── manifest.json       # PWA manifest for "Add to Home Screen" on iOS/iPadOS/macOS
├── sw.js               # Service worker for offline caching
├── css/
│   └── main.css        # Responsive full-viewport canvas styling, safe-area insets, clean mobile UI
└── js/
    ├── main.js         # App bootstrap, mode switching, fixed-timestep game loop, PWA registration
    ├── config.js       # Tuning constants (fire rate, unit speed, crowd separation radius, colors)
    ├── levels.js       # Hand-crafted starter stages + procedural level & endless wave generator
    ├── entities.js     # Data structures & object pooling for Player/Enemy Units, Gates, Cannon, Bases
    ├── physics.js      # Spatial hash grid for fast crowd separation, gate triggers, & 1v1 combat
    ├── renderer.js     # 2.5D angled perspective HTML5 Canvas renderer, shadows, particles, floating numbers
    ├── input.js        # Unified Pointer/Touch/Mouse hold-to-fire + horizontal drag & keyboard controls
    ├── audio.js        # Stubbed Web Audio API hooks (onFire, onGateMultiply, onClash, onBaseHit, onWin)
    └── storage.js      # localStorage wrapper for Level progress & Endless High Score
Use code with caution.

2. Core Gameplay Mechanics ("Mob Control" Rules)

Implement the core Mob Control arcade loop with two selectable game modes on the title/pause overlay:

Game Modes

1. Level Progression Mode:
	• Starts with 5 hand-crafted introductory stages teaching core mechanics (Stage 1: central x2 gate; Stage 2: side-to-side oscillating +10 gate; Stage 3: dual split x2 and +15 gates; Stage 4: staggered moving gates; Stage 5: fast dual oscillating gates) and transitions seamlessly into infinite procedurally generated stages with scaling enemy base HP, faster enemy wave intervals, and varied gate layouts.
	• Win Condition: Deplete the Enemy Base's HP bar to 0.
	• Lose Condition: Any Red Enemy unit crosses the player's bottom defense line.
2. Endless Survival Mode:
	• A continuous survival run where the enemy base periodically spawns increasingly large waves of Red enemies while multiplier gates shift positions and values over time.
	• Tracks Total Units Spawned, Enemies Defeated, Survival Time, and Best Score.

Core Systems

1. Player Cannon & Firing:
	• Positioned on a horizontal track at the bottom of the lane.
	• Hold-to-Fire: Holding touch/mouse down (or Spacebar) continuously fires Blue stickman units forward at a steady cadence, complete with a subtle cannon recoil squash-and-stretch animation.
2. Multiplier Gates (xN and +N):
	• Translucent glowing blue/cyan rectangular gates spanning portions of the lane (static or oscillating smoothly left-to-right).
	• Per-Unit Pass Tracking: Each individual Blue unit carries a Set (or bitmask) of gateIDs it has already passed through so a single unit never triggers the same gate twice, while spawned clones inherit that gateID so they don't immediately re-trigger the gate they just emerged from.
	• Multiplication Math: Passing through a +10 gate spawns 10 additional Blue units fanned slightly around the trigger point; passing through an x2 gate spawns 1 additional clone per incoming unit (doubling the stream).
3. High-Performance Crowd Physics & 1-to-1 Combat:
	• Spatial Hash Grid (physics.js): Partition the lane into grid cells so 300+ units perform soft boids-style separation (preventing stacked clumping into a single dot) and enemy collision checks in $O(N)$ time at 60fps.
	• Combat: When a Blue unit touches a Red enemy unit, both are removed in a crisp color-coded pop/particle burst (1-to-1 trade).
	• Base Damage: Blue units reaching the Enemy Base deal 1 damage each (decrementing the floating HP counter above the base with a hit flash) and despawn on impact.

3. 2.5D Perspective & Cross-Device Controls

1. 2.5D Angled Overhead Perspective:
	• Render the arena as a clean, bright vertical track with trapezoidal/perspective lane borders, subtle depth scaling (units slightly smaller near the top Enemy Base, slightly larger near the bottom Player Cannon), drop shadows beneath units, and 3D-extruded low-poly/capsule stickmen with bobbing run animations.
2. Touch & Desktop Controls:
	• Touch / Mouse Drag: Touching and holding anywhere on the screen immediately begins firing AND maps horizontal finger/cursor movement directly (1:1 responsive tracking) to the cannon's X position within track bounds. Releasing stops firing.
	• Keyboard Fallback (MacBook): Support ArrowLeft/ArrowRight (or A/D) to move and Space to fire.
3. Apple Device Viewport & PWA Polish:
	• Lock viewport scaling and prevent pull-to-refresh/rubber-band scrolling (touch-action: none; user-select: none; overflow: hidden;).
	• Respect env(safe-area-inset-top) and env(safe-area-inset-bottom) for iPhone notches/Dynamic Island and Home Indicator.

4. Extensibility Hooks for Future Updates

Design entities.js and physics.js so future features plug in cleanly without rewriting the engine:
• Support a unit.type property ('normal', 'champion') with configurable radius, hp, and damage multipliers so giant Champions can be added later.
• Support a chargeMeter variable (0 to 100) incremented on enemy kills/gate passes, ready to wire up to a Champion/Ultimate button later.
• Keep audio.js cleanly hooked into all game events so Web Audio synthesized SFX can be dropped in anytime.

Implementation Instructions

1. Create the complete directory structure and write every file in full—no placeholder // TODO logic for core gameplay or physics.
2. Ensure index.html runs smoothly via any static local server (e.g., VS Code Live Server) with zero console errors.
3. Include a brief guide at the end explaining how to test locally and install it onto an iPhone/iPad Home Screen via Safari.