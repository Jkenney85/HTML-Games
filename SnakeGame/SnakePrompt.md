Build a complete browser Snake game in a single standalone HTML file (inline CSS and JS only, no external libraries or assets).
Core Mechanics
Fixed-timestep grid loop (e.g., 20x20) decoupled from display refresh rate, using requestAnimationFrame for rendering.
Input queue (buffer up to 2 pending turns per tick) so rapid key presses can't cause accidental 180-degree self-collisions.
Food spawns only on unoccupied cells (handle the full-board win state cleanly).
Wall collision and self-collision end the run; include a toggleable "wrap-around walls" mode.
Controls & UX
Arrow keys and WASD, Space to pause/resume, R or button to restart, plus touch swipe / on-screen D-pad for mobile.
Prevent arrow/space keys from scrolling the page.
Title overlay, HUD (score, persistent high score in localStorage, speed/level), muteable Web Audio synth SFX, and a game-over summary.
Polish & Quality
Crisp HiDPI (devicePixelRatio) canvas scaling, smooth interpolated movement or subtle segment trails, and no global namespace pollution.
Output only the runnable HTML file.