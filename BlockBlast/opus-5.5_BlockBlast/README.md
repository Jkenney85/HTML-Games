# Prism Grid

An original 8×8 block-puzzle game: drag pieces onto the board, fill rows and columns to clear them, and chain clears for combos. It has three modes:

- **Classic:** endless play for a high score.
- **Adventure:** 15 hand-built levels, then endlessly generated ones, with gems to collect, ice to crack and crates to smash.
- **Daily Challenge:** one new board a day. Everyone gets the same board, goals and piece sequence on the same date.

Power-ups (Rotate, Hammer, Reroll), a Stars currency and four unlockable themes sit on top of all three.

It's a vanilla HTML/CSS/ES-module PWA with no build step and no audio files: every sound is synthesized with the Web Audio API.

## Run locally

ES modules don't load from `file://` in Chrome, so serve the folder:

```bash
cd BlockBlast/opus-5.5_BlockBlast
python3 -m http.server 8000
```

Open http://localhost:8000. Any static server works, including VS Code Live Server.

### Play on an iPhone / iPad on the same Wi-Fi

1. Start the server bound to all interfaces: `python3 -m http.server 8000 --bind 0.0.0.0`
2. Find your computer's LAN IP (for example `192.168.1.20`) and open `http://192.168.1.20:8000` in Safari.
3. Tap **Share → Add to Home Screen**. It launches full-screen with its own icon.

Offline play needs HTTPS or `localhost`. Over a plain LAN IP the game works, but it won't cache for offline use. For a true offline install, host the folder on an HTTPS static host such as GitHub Pages or Netlify.

Sound starts on your first tap or key press (iOS requires a gesture). On iPhone, the ringer/silent switch also mutes Web Audio.

## Run in Docker

The image is a small, non-root nginx (`nginxinc/nginx-unprivileged:stable-alpine`) that serves the static files on container port **8080**.

With Docker Compose:

```bash
cd BlockBlast/opus-5.5_BlockBlast
docker compose up -d --build
```

Open http://localhost:8080. To use another host port, set `PRISM_GRID_PORT`, for example `PRISM_GRID_PORT=9000 docker compose up -d --build`. Stop it with `docker compose down`.

Or with plain Docker:

```bash
docker build -t prism-grid .
docker run -d --name prism-grid -p 8080:8080 --restart unless-stopped prism-grid
```

What the container does:

| File | Purpose |
|---|---|
| `Dockerfile` | Copies only the game files (`index.html`, `manifest.json`, `sw.js`, `css/`, `js/`, `icons/`) into the image, with a built-in `HEALTHCHECK` |
| `docker/nginx.conf` | gzip; `no-cache` on `index.html`, `sw.js` and the manifest so updates reach players; correct `application/manifest+json` type; short revalidated cache for JS/CSS/icons; `/healthz` endpoint |
| `docker-compose.yml` | Port mapping, auto-restart, read-only root filesystem with a `/tmp` tmpfs, `no-new-privileges` |
| `.dockerignore` | Keeps the README and Docker files out of the image |

After you change the game, rebuild with `docker compose up -d --build`. Also bump `CACHE_NAME` in `sw.js` so installed copies refresh.

The same offline rule applies: the service worker (offline play) only runs on `localhost` or HTTPS. From other devices on your network the game plays fine over `http://<your-ip>:8080`, but it won't install for offline use unless you put it behind HTTPS (for example a reverse proxy such as Caddy or Traefik).

## Controls

| Action | Touch | Mac |
|---|---|---|
| Place a piece | Drag from the tray (the piece floats above your finger) | Drag with mouse/trackpad |
| Cancel a drag | Drag back off the board | `Esc` |
| Menu / pause | ☰ button | `Esc` |
| Mute | Speaker button | `M` |
| Rotate a piece | Tap **Rotate**, then tap a tray piece | Press `R` while hovering over or dragging a piece (or tap the tool) |
| Hammer | Tap **Hammer**, then tap (or press and slide to aim) a board cell | Tap the tool or press `H`, then click a cell |
| Reroll the tray | Tap **Reroll** | `N` |
| Disarm a tool | Tap it again | `Esc` |
| Themes | Palette button (toolbar or menu) | Same |

## Power-ups

The toolbar under the tray holds three tools. The badge shows your charges; a gold **+** means you can buy one with Stars.

| Tool | Effect | Cost |
|---|---|---|
| **Rotate** | Turns a tray piece 90° clockwise with a spring animation. One charge unlocks turning *that piece* as often as you like until it's placed (a small gold badge marks it). | 3 ★ |
| **Hammer** | Smashes the 3×3 area around the cell you tap: clears blocks, shatters ice, breaks crates and collects any gems inside. Doesn't use a move. | 6 ★ |
| **Reroll** | Discards the remaining pieces and deals three new ones that all fit somewhere. | 4 ★ |

New players start with 2 Rotate, 1 Hammer and 1 Reroll. **Rescue:** when the board locks up and a power-up could still save the run, the game pauses with an *Out of space!* banner and highlights only the tools that would help. Use one, or tap **Give up**. A locked board you close the app on is kept, so you can rescue it later.

## Stars

| Source | Stars |
|---|---|
| Classic: every 1,000 points in a run | +1 |
| Classic: combo ×5, ×10, ×15… | +1 |
| Adventure: first clear of a level / replay | +3 / +1 |
| Daily: first completion of the day | +5, plus +1 per extra streak day (max +5) |

Spend them on power-up charges (from the toolbar) and on themes.

## Daily Challenge

`js/daily.js` turns the local date (`YYYY-MM-DD`) into a seed with FNV-1a and feeds it to a Mulberry32 PRNG. The board comes from the same generator as procedural Adventure levels. Each set of three pieces uses its own stream, seeded from `date + set number`, so the sequence matches for everyone no matter how their board looks. (The fairness rule only swaps a piece that can't fit anywhere.) Difficulty and targets ramp from Monday to Sunday.

Every Daily run gets the same fixed power-ups: 1 Rotate, 1 Hammer and 1 Reroll. Your own inventory and Stars aren't used, so scores stay comparable. The Daily tab shows today's goals, your current and best streak, and a month calendar with a check mark on every completed day. The streak counts consecutive days; it isn't broken until a whole day is missed.

## Themes

| Theme | Cost | Look |
|---|---|---|
| Classic Jewel | free | Navy slate board, glossy bevelled jewels |
| Cozy Woodcraft | 15 ★ | Walnut frame, carved wood-grain blocks |
| Neon Arcade | 25 ★ | Black cyber grid, glowing outlined blocks, electric spark trails |
| Pastel Matcha | 20 ★ | Cream and sage, soft matte ceramic tiles |

A theme changes the board, block shading, particles and the whole UI palette at once: CSS variables plus renderer sprite and background painters. The theme cards preview each look.

## Haptics

On devices with the Vibration API (Android Chrome), there are short pulses on snapping a piece, line clears, Rotate, Hammer, Reroll, unlocking a theme and completing a Daily. iOS Safari doesn't expose vibration, so it's silently skipped there.

## Adventure Mode

| Thing | Rule |
|---|---|
| **Gem** | Sits inside a block or on an empty cell. Cover an empty-cell gem with a piece, then clear any line through it to collect it. |
| **Ice** | A frosted block. The first clear through it melts the ice and leaves a normal block; a second clear removes the block. |
| **Crate** | Pieces can't go on it. It smashes when a line passes through it **or** a row/column right next to it is cleared. |
| **Objectives** | Collect *N* gems and/or reach a score. Some levels have a move limit. |

While you drag, the preview highlights the lines that would clear, pulses the gems you'd collect, and glows the crates that would smash.

Progress (unlocked level, best score per level) and the in-progress level are saved. Generated levels (16+) are seeded, so level 23 is always the same board.

### Writing levels (`js/levels.js`)

```js
{
  title: 'Frozen Vault',
  objectives: [gems(6)],          // or score(800), or both
  moveLimit: 0,                   // 0 = unlimited
  rows: [                         // . empty   R O Y G C B P colour
    '##....##',                   // * gem in block   + gem on empty cell
    '#$....$#',                   // # ice   $ ice with gem   X crate
    ...
  ],
}
```

No row or column may start fully occupied. A gem target can't exceed the number of gems on the board.

## Layout

| File | Role |
|---|---|
| `js/config.js` | Grid, palette, scoring (incl. gem/crate/ice points), combo grace, spawn fairness, timings, volume |
| `js/shapes.js` | 15 base polyominoes → 41 orientations, rotation lookup, Mulberry32 + string hash, fair tray generation |
| `js/engine.js` | Pure rules for all modes: placement, clears, ice/crates/gems, scoring, combos, objectives, win/lose, power-ups (`rotatePiece`, `smash`, `reroll`), seeded Daily trays, save/restore |
| `js/levels.js` | 15 hand-built levels + seeded board generator (shared with the Daily) |
| `js/daily.js` | Date → seed → Daily board, goals and tray streams; streaks; month calendar |
| `js/renderer.js` | Themed block/board painters, cached sprites, ghost + clear preview, hammer reticle and shockwave, particles (sparks in Neon), gem flights, HUD, toolbar, toasts |
| `js/input.js` | Pointer Events drag (touch lifts the piece above the finger), rotate-tap vs drag, hammer aiming, `R` key |
| `js/audio.js` | Synthesized SFX (now including rotate, hammer, reroll, theme unlock and star pings) + haptics helper |
| `js/storage.js` | localStorage with step-by-step schema migration: bests, runs per mode, progress, stars, power-ups, themes, daily history |
| `js/main.js` | App flow: menu, modes, Daily card, Themes drawer, power-up economy, rescue state, results |

## Scoring

- Placement: +1 per block.
- Clears: `10 × lines × lines × combo`.
- Combo: each clearing move raises the streak. It resets after `COMBO_GRACE_MOVES` (default 3) misses in a row.
- Board clear: +300. Gem +25, crate +10, ice layer +5.

## Fairness

Every new set of three pieces includes at least one that fits. In Adventure, *every* piece in the set is guaranteed to fit somewhere, because obstacle boards are cramped. Sometimes a piece that can complete a line is also swapped in (`SPAWN.ADVENTURE_ASSIST`).

## Upgrading

Storage migrates one schema step at a time, so nothing is lost:

- **v1 → v2:** your Classic best score and in-progress Classic run carry over unchanged. Old saves load as Classic games.
- **v2 → v3 (this version):** adds safe defaults: `stars` 0, `powerups` {rotate 2, hammer 1, reroll 1}, `themes` {active Classic Jewel}, and an empty `daily.history`. Every getter also tolerates missing or corrupt values.
