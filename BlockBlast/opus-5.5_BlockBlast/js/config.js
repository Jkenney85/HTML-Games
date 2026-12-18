/**
 * config.js — every tunable number in one place.
 * Nothing here touches the DOM, so the engine can import it safely.
 */

export const CONFIG = Object.freeze({
  GAME_NAME: 'Prism Grid',
  VERSION: '3.0.0',

  /* ---------- Board & tray ---------- */
  GRID_SIZE: 8,
  TRAY_SIZE: 3,

  /* Jewel-toned block palette (base colours; bevels are derived in the renderer). */
  COLORS: Object.freeze([
    '#e8433f', // red
    '#f28a1d', // orange
    '#f5c623', // yellow
    '#3cc35b', // green
    '#22c3d8', // cyan
    '#3a6ff0', // blue
    '#9a4fe0', // purple
  ]),
  GAME_OVER_COLOR: '#4d5668',
  GEM_COLOR: '#ff4fa3',

  /* ---------- Scoring ---------- */
  SCORING: Object.freeze({
    POINTS_PER_BLOCK: 1,          // placement points = blocks in piece × this
    LINE_BASE: 10,                // points per cleared line before multipliers
    // Multiplier applied when clearing N lines in a single move (index = N).
    // Lines beyond the table use the last entry.
    MULTI_LINE_MULTIPLIER: Object.freeze([0, 1, 2, 3, 4, 5, 6]),
    // Combo multiplier = 1 + (comboCount - 1) × step   (first clear = ×1)
    COMBO_MULTIPLIER_STEP: 1,
    ALL_CLEAR_BONUS: 300,         // awarded when a move leaves the board empty
    GEM_POINTS: 25,               // per gem collected (Adventure)
    CRATE_POINTS: 10,             // per crate smashed (Adventure)
    ICE_POINTS: 5,                // per ice layer cracked (Adventure)
  }),

  /**
   * Combo grace window. The streak survives up to (GRACE - 1) consecutive
   * placements that clear nothing; the GRACE-th miss in a row resets it.
   * Set to 1 for a strict "clear every move" combo.
   */
  COMBO_GRACE_MOVES: 3,

  /* ---------- Obstacles ---------- */
  ICE_HP: 2,                      // 2 = one clear melts the ice, a second clears the block

  /* ---------- Piece spawning ---------- */
  SPAWN: Object.freeze({
    MAX_FAIR_ATTEMPTS: 40,        // re-rolls before forcing a guaranteed-fit piece
    AVOID_TRIPLE_DUPLICATES: true,
    // Chance that a new tray is nudged to include a piece that can complete a line.
    CLASSIC_ASSIST: 0,
    ADVENTURE_ASSIST: 0.3,
    // Adventure: every piece in a new set must fit somewhere (obstacle boards are cramped).
    ADVENTURE_ALL_FIT: true,
  }),

  /* ---------- Adventure ---------- */
  ADVENTURE: Object.freeze({
    LEVEL_GRID_MIN: 15,           // level-select always shows at least this many
    LEVEL_GRID_LOOKAHEAD: 2,      // locked levels shown past the newest unlock
  }),

  /* ---------- Input ---------- */
  INPUT: Object.freeze({
    TOUCH_DRAG_OFFSET_Y: 90,      // px the piece floats above a finger (centre)
    TOUCH_MIN_CLEARANCE: 26,      // px kept between finger and the piece's bottom edge
    PEN_DRAG_OFFSET_Y: 30,
    MOUSE_DRAG_OFFSET_Y: 0,       // desktop: piece centred under the cursor
    LIFT_DURATION_MS: 140,
    RETURN_DURATION_MS: 220,
  }),

  /* ---------- Animation timings ---------- */
  ANIM: Object.freeze({
    CLEAR_DURATION_MS: 380,
    CLEAR_STAGGER_MS: 26,         // per cell of distance from the placed piece
    PLACE_POP_MS: 200,
    ICE_CRACK_MS: 420,
    SCORE_COUNT_MS: 450,
    GAME_OVER_ROW_DELAY_MS: 70,
    GAME_OVER_OVERLAY_DELAY_MS: 1100,
    LEVEL_WIN_OVERLAY_DELAY_MS: 1300,
    GEM_FLIGHT_MS: 700,
    GEM_FLIGHT_STAGGER_MS: 90,
    TRAY_SPAWN_STAGGER_MS: 70,
  }),

  /* ---------- Effects ---------- */
  FX: Object.freeze({
    PARTICLES_PER_CELL: 7,
    MAX_PARTICLES: 900,
    GRAVITY: 1400,                // px / s²
    CONFETTI: 140,
  }),

  /* ---------- Audio ---------- */
  AUDIO: Object.freeze({
    MASTER_VOLUME: 0.55,
  }),

  /* Praise text keyed by lines cleared in one move (largest match wins). */
  PRAISE: Object.freeze([
    { lines: 2, text: 'Great!' },
    { lines: 3, text: 'Amazing!' },
    { lines: 4, text: 'Incredible!' },
    { lines: 5, text: 'Unreal!' },
  ]),

  /* ---------- Layout ---------- */
  LAYOUT: Object.freeze({
    MAX_BOARD_PX: 600,
    MIN_BOARD_PX: 240,
    TRAY_HEIGHT_RATIO: 0.36,      // tray height as a fraction of board size
    STAGE_GAP_PX: 14,
    BOARD_PADDING_RATIO: 0.028,
    CELL_INSET_RATIO: 0.035,      // gap around each block, as fraction of a cell
    TRAY_CELL_MAX_SCALE: 0.6,     // tray blocks are at most this × board cell
  }),

  /* ---------- Power-ups ---------- */
  POWERUPS: Object.freeze({
    ORDER: Object.freeze(['rotate', 'hammer', 'reroll']),
    NAMES: Object.freeze({ rotate: 'Rotate', hammer: 'Hammer', reroll: 'Reroll' }),
    KEYS: Object.freeze({ rotate: 'R', hammer: 'H', reroll: 'N' }),
    START: Object.freeze({ rotate: 2, hammer: 1, reroll: 1 }),   // new / migrated players
    COST: Object.freeze({ rotate: 3, hammer: 6, reroll: 4 }),    // stars per charge
    MAX: 9,                                                      // inventory cap per tool
    DAILY_CHARGES: Object.freeze({ rotate: 1, hammer: 1, reroll: 1 }), // fixed per Daily run
    HAMMER_BLOCK_POINTS: 2,                                      // per block smashed
  }),

  /* ---------- Stars (soft currency) ---------- */
  STARS: Object.freeze({
    CLASSIC_MILESTONE: 1000,      // +1 star each time a Classic run passes a multiple of this
    COMBO_STAR_EVERY: 5,          // +1 star at combo ×5, ×10, ×15…
    LEVEL_FIRST_CLEAR: 3,
    LEVEL_REPLAY: 1,
    DAILY_BASE: 5,
    DAILY_STREAK_BONUS_MAX: 5,    // +1 per consecutive day after the first, capped
  }),

  /* ---------- Daily Challenge ---------- */
  DAILY: Object.freeze({
    BASE_DIFFICULTY: 2,           // Monday; generator difficulty (same scale as levels 16+)
    WEEKDAY_RAMP: 1,              // +1 per weekday, so Sunday is the hardest
    SEED_SALT: 'prismgrid-daily',
  }),

  /* ---------- Themes ---------- */
  // palette[i] replaces COLORS[i] on screen; the engine always stores COLORS values.
  THEMES: Object.freeze([
    Object.freeze({
      id: 'jewel', name: 'Classic Jewel', cost: 0, style: 'jewel',
      blurb: 'Deep navy slate with glossy bevelled jewels.',
      palette: ['#e8433f', '#f28a1d', '#f5c623', '#3cc35b', '#22c3d8', '#3a6ff0', '#9a4fe0'],
      gameOver: '#4d5668', highlight: '#ffffff', metaColor: '#121826',
    }),
    Object.freeze({
      id: 'wood', name: 'Cozy Woodcraft', cost: 15, style: 'wood',
      blurb: 'Walnut frame and carved maple, cedar and mahogany blocks.',
      palette: ['#a4472f', '#c7703f', '#e2b877', '#9aa05a', '#d09a5e', '#6b4226', '#7c2f22'],
      gameOver: '#6e6256', highlight: '#ffe7c2', metaColor: '#2a1a10',
    }),
    Object.freeze({
      id: 'neon', name: 'Neon Arcade', cost: 25, style: 'neon',
      blurb: 'Pitch-black cyber grid, luminous blocks and electric trails.',
      palette: ['#ff3355', '#ff8a00', '#ffe600', '#39ff14', '#00f0ff', '#3d7bff', '#c23bff'],
      gameOver: '#2b3140', highlight: '#00f0ff', metaColor: '#020306',
    }),
    Object.freeze({
      id: 'matcha', name: 'Pastel Matcha', cost: 20, style: 'matte',
      blurb: 'Soft cream and sage with matte ceramic tiles.',
      palette: ['#f2a7b8', '#f4b183', '#f5d76e', '#9fbf7f', '#9fd8c8', '#8ec5e8', '#b9a6e0'],
      gameOver: '#cfcabb', highlight: '#5d7d42', metaColor: '#efeadb',
    }),
  ]),

  /* ---------- Haptics (navigator.vibrate patterns, ms) ---------- */
  HAPTICS: Object.freeze({
    SNAP: 12,
    CLEAR: [0, 18, 30, 18],
    ROTATE: 8,
    HAMMER: [0, 35, 40, 60],
    REROLL: [0, 10, 25, 10],
    DAILY: [0, 30, 60, 30, 60, 90],
  }),

  STORAGE_PREFIX: 'prismgrid.',
  SAVE_VERSION: 3,                // v1 (Classic-only) and v2 saves are still accepted
  STORAGE_SCHEMA: 3,
});
