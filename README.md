# HTML Games

A collection of browser games built by AI models from written prompts. Each game folder holds the prompt (plus any follow-up upgrade prompts) and the game each model built from it. Every game runs in a plain web browser with no frameworks, build tools or downloaded assets. Graphics are drawn in code, and sound is synthesized with the Web Audio API.

The repository works as a side-by-side comparison: the same brief goes to different models, and you can play the results.

## Contents

| Folder | Prompt | Builds | What it is |
|---|---|---|---|
| [`SnakeGame/`](SnakeGame/) | [`SnakePrompt.md`](SnakeGame/SnakePrompt.md) | 5 single-file versions | Classic Snake in one standalone HTML file |
| [`BlockBlast/`](BlockBlast/) | [`BlockBlastPrompt.md`](BlockBlast/BlockBlastPrompt.md) + 2 upgrades | [Prism Grid](BlockBlast/opus-5.5_BlockBlast/) | 8×8 block-puzzle PWA |
| [`MobControl/`](MobControl/) | [`MobControlPrompt.md`](MobControl/MobControlPrompt.md) + 2 upgrades | [Swarm Surge](MobControl/opus-5.5_SwarmSurge/) | Crowd-cannon arcade PWA |

### Snake

The brief asks for a complete Snake game in a single HTML file with inline CSS and JS. It includes a fixed-timestep loop, buffered input, wrap-around walls, touch controls, a saved high score and synthesized sound. Each file name starts with the model that produced it:

- [`opus-5.5_Snake.html`](SnakeGame/opus-5.5_Snake.html)
- [`gpt-6.3-astra_Snake.html`](SnakeGame/gpt-6.3-astra_Snake.html)
- [`gpt-oss-20b_Snake.html`](SnakeGame/gpt-oss-20b_Snake.html)
- [`qwen4-35B_Snake.html`](SnakeGame/qwen4-35B_Snake.html)
- [`gemma-4-12b_Snake.html`](SnakeGame/gemma-4-12b_Snake.html)

### Prism Grid (BlockBlast)

Drag pieces onto an 8×8 board and fill rows and columns to clear them. It was built in three stages, one per prompt:

1. **Base game** (`BlockBlastPrompt.md`): Classic endless mode, as an installable PWA.
2. **Upgrade 1** (`Upgrade_1.md`): Adventure mode, with levels, gems, ice and crates, plus synthesized sound.
3. **Upgrade 2** (`Upgrade_2.md`): Rotate, Hammer and Reroll power-ups, a Daily Challenge and unlockable themes.

See its [README](BlockBlast/opus-5.5_BlockBlast/README.md) for details.

### Swarm Surge (MobControl)

Hold to fire a stream of units from a cannon. Steer them through multiplier gates and overwhelm the enemy base before its waves break through. Like Prism Grid, it was built in three stages:

1. **Base game** (`MobControlPrompt.md`): crowd physics for hundreds of units, ×N/+N gates, Campaign and Endless modes.
2. **Upgrade 1** (`Upgrade_1.md`): Champions, the Rocket Barrage ultimate, obstacles and synthesized sound.
3. **Upgrade 2** (`Upgrade_2.md`): Brick rewards, an upgrade shop, unlockable themes and haptics.

See its [README](MobControl/opus-5.5_SwarmSurge/README.md) for details.

Prism Grid and Swarm Surge are original games inspired by the genres named in their prompts. They use their own names, art and levels.

## Layout

```text
<GameFolder>/
├── <Game>Prompt.md          # the original brief
├── Upgrade_1.md, ...        # follow-up briefs, applied in order (when present)
└── <model>_<Name>/          # one model's build (a folder or a single .html file)
```

The prefix of each build (`opus-5.5_`, `gpt-oss-20b_`, …) names the model that wrote it. To add a game, make a new folder with its prompt and put each model's output beside it, following the same naming.

## Running the games

**Snake:** open any `.html` file in `SnakeGame/` directly in a browser.

**Prism Grid and Swarm Surge** use ES modules and a service worker, so they must be served over HTTP rather than opened from `file://`. You can serve one with Python:

```bash
cd MobControl/opus-5.5_SwarmSurge
python3 -m http.server 8000
```

Then open http://localhost:8000.

Or run one in Docker. Each game ships an nginx image and a compose file:

```bash
cd BlockBlast/opus-5.5_BlockBlast && docker compose up -d --build     # http://localhost:8080
cd MobControl/opus-5.5_SwarmSurge && docker compose up -d --build    # http://localhost:8081
```

To use different host ports, set `PRISM_GRID_PORT` or `SWARM_SURGE_PORT`, for example `SWARM_SURGE_PORT=9000 docker compose up -d`.

Both games are installable PWAs and work offline after the first visit. After you change their code, reload twice: the service worker serves the cached version first and picks up the new files in the background.

`.claude/launch.json` defines local preview servers (`prism-grid` on port 8765, `swarm-surge` on port 8766) for Claude Code's browser preview.
