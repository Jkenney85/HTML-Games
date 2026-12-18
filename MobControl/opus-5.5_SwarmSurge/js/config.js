// Tuning constants for Swarm Surge.
// World space is a flat rectangle W wide and L long; y grows toward the player.
// The renderer adds the 2.5D perspective, so gameplay code never deals with it.

export const WORLD = Object.freeze({
  W: 200,            // lane width (world units); level layouts are authored at 400 and scaled
  L: 1000,           // lane length (world units)
  BASE_Y: 64,        // centre line of the enemy base
  BASE_DEPTH: 40,    // base footprint depth (front face at BASE_Y + BASE_DEPTH/2)
  BASE_W: 116,       // base footprint width
  CANNON_Y: 930,     // cannon rail
  DEFENSE_Y: 888,    // enemy units crossing this line end the run
  TRACK_PAD: 6,      // inner padding of the lane walls
});

export const TEAM = Object.freeze({ PLAYER: 0, ENEMY: 1 });

export const CONFIG = Object.freeze({
  // Loop
  STEP: 1 / 60,
  MAX_STEPS_PER_FRAME: 5,

  // Cannon (fire rate comes from the Cannon upgrade, see UPGRADES)
  CANNON_KEY_SPEED: 430,     // world units / second with arrow keys
  CANNON_MARGIN: 20,
  LANE_FILL: 0.5,            // share of the screen width the lane may use
  MUZZLE_OFFSET: 12,         // spawn point just ahead of the cannon on the floor...
  MUZZLE_HEIGHT: 50,         // ...lifted to the barrel tip, then arcing down (visual height)
  MUZZLE_LIFT: 70,           // initial upward speed of a launched unit
  LAUNCH_GRAVITY: 820,
  LAUNCH_BOOST: 1.7,         // fired units leave the barrel this much faster than they run

  // Units
  POOL_SIZE: 1100,
  MAX_PLAYER_UNITS: 600,
  MAX_ENEMY_UNITS: 360,
  PLAYER_SPEED: 125,
  ENEMY_SPEED: 58,
  STEER_RESPONSE: 7,         // how quickly velocity eases toward the desired velocity
  BASE_HOMING_Y: 360,        // below this y, player units curve toward the base
  ENEMY_AIM: 0.22,           // how strongly enemies drift toward the cannon
  CLASH_COOLDOWN: 0.22,      // seconds two surviving fighters ignore each other after a hit

  // Crowd physics
  CELL_SIZE: 17,             // spatial hash cell (>= 2 * normal radius)
  SEPARATION_SLACK: 1.08,    // personal-space multiplier for same-team units
  SEPARATION_RELAX: 0.42,    // position-based push factor per step

  // Gates
  GATE_THICKNESS: 12,
  GATE_HEIGHT: 32,
  ADD_GATE_RECHARGE: 0.6,    // seconds a '+N' gate rests after paying out its N units           // visual panel height
  GATE_SPAWN_FAN: 14,        // how far clones fan out horizontally
  MAX_GATES: 30,             // fits a 32-bit pass mask
  SHRINK_SUB_REFILL: 0.22,   // a "-N" gate regains one bite every this many seconds

  // Champion charge (gold bar): gate clones and kills
  CHARGE_PER_GATE_CLONE: 0.16,   // per clone, counting at most 3 clones per gate pass
  CHARGE_PER_KILL: 0.7,
  CHARGE_PER_BASE_HIT: 0.05,

  // Rocket Barrage charge: fills more slowly, from kills and base hits only
  ULT_PER_KILL: 0.32,
  ULT_PER_BASE_HIT: 0.06,

  // Effects
  MAX_PARTICLES: 1400,
  MAX_FLOATERS: 56,
  MAX_RINGS: 24,

  // Perspective
  PERSPECTIVE_TOP_SCALE: 0.58, // unit scale at the enemy base relative to the cannon
  MAX_DPR: 2,
});

// Giant Champions launched from a full gold bar.
export const CHAMPION = Object.freeze({
  HP: 25,              // also the base damage it deals if it arrives untouched
  MAX_ACTIVE: 8,       // cap on player Champions on the field (gate clones included)
  RADIUS_MUL: 2.1,     // relative to a normal unit
  DAMAGE: 4,           // damage dealt per clash (one-shots normal enemies, chews brutes)
  BLADE_DAMAGE: 2,     // HP lost when a lethal blade clips it (it is knocked, not killed)
});

// Rocket Barrage ultimate.
export const BARRAGE = Object.freeze({
  DURATION: 2.5,       // seconds over which rockets land
  MIN_ROCKETS: 8,
  MAX_ROCKETS: 12,
  BASE_ROCKETS: 3,     // rockets aimed straight at the enemy base
  FALL_TIME: 0.6,      // reticle-to-impact time for each rocket
  RADIUS: 30,          // shockwave radius (world units)
  BLAST_DAMAGE: 6,     // damage to every enemy caught in a blast (kills Small and Medium)
  BASE_DAMAGE: 15,     // per rocket that lands on the base
});

// Unit archetypes. Base damage for Champions is their remaining HP.
// Enemies come in four sizes, with health to match: normal (1 HP), brute (3),
// heavy (8) and giant (20).
const NORMAL_R = 7.5;
export const UNIT_TYPES = Object.freeze({
  normal:   Object.freeze({ radius: NORMAL_R, hp: 1, damage: 1, baseDamage: 1, speedMul: 1.0, mass: 1 }),
  armored:  Object.freeze({ radius: NORMAL_R * 1.08, hp: 2, damage: 1, baseDamage: 1, speedMul: 1.0, mass: 1.3 }),
  champion: Object.freeze({ radius: NORMAL_R * CHAMPION.RADIUS_MUL, hp: CHAMPION.HP, damage: CHAMPION.DAMAGE,
                            baseDamage: 0, baseDamageFromHp: true, speedMul: 0.62, mass: 12, heavy: true }),
  brute:    Object.freeze({ radius: 9.5, hp: 3,  damage: 1, baseDamage: 3,  speedMul: 0.85, mass: 3 }),
  heavy:    Object.freeze({ radius: 12.5, hp: 8, damage: 1, baseDamage: 8,  speedMul: 0.7,  mass: 7 }),
  giant:    Object.freeze({ radius: 16, hp: 20,  damage: 1, baseDamage: 20, speedMul: 0.55, mass: 14 }),
});

// --------------------------------------------------------------- Themes ----
// Each theme is a full palette plus a few style switches the renderer reads.
// COLORS (below) is the live palette: applyTheme() in renderer.js copies the
// active theme into it, so every draw call picks up the change at once.

const COMMON = {
  gold: '#ffc23d', goldDark: '#c98a12', goldLight: '#fff0a8',
  gateText: '#ffffff',
  bumper: '#b45cff', bumperDark: '#7a2fc0', bumperLight: '#e2b8ff',
  paddle: '#8c76b3', saw: '#d9dde6', sawDark: '#7c8496', hazard: '#ff3d5e',
  reticle: '#ff3d5e', brick: '#f08a2c', brickDark: '#b55a14',
  shadow: '60,30,70',          // rgb of floor shadows
  grid: null,                  // colour of a floor grid (Neon)
  snow: false,                 // drifting snow (Arctic)
  glow: false,                 // neon glow on walls, gates and base
  baseStyle: 'fortress',       // fortress | pyramid | neon
  gateStyle: 'glass',          // glass | laser | crystal
};

export const THEMES = Object.freeze({
  classic: {
    name: 'Classic Arena', cost: 0,
    blurb: 'Sky-blue track, cobalt crowd, crimson foes, warm sunlit shadows.',
    palette: {
      ...COMMON,
      bgTop: '#9fd8ff', bgBottom: '#d9f1ff', ground: '#8fd18b',
      trackNear: '#e3f4ff', trackFar: '#b3dcfa', trackStripe: 'rgba(30, 90, 170, 0.07)',
      wallTop: '#ffffff', wallSide: '#8fb8dc', rail: '#3f5f94', defense: '#e0283c',
      player: '#2b5cff', playerDark: '#1a3aa8', playerLight: '#a4b9ff',
      enemy: '#e0283c', enemyDark: '#99121f', enemyLight: '#ff9aa6', visor: '#1c2540',
      gateMul: '#33d1ff', gateAdd: '#7a8cff', gateBad: '#ff3d5e',
      base: '#d9474a', baseDark: '#962a2c', baseTop: '#ff8f8f',
      cannon: '#24324f', cannonAccent: '#2b5cff',
      shadow: '110,70,20',
    },
    ui: { bg: '#cdeeff', ink: '#1f2a44', inkSoft: '#56658a', card: 'rgba(250,253,255,0.95)' },
  },
  sunset: {
    name: 'Sunset Dunes', cost: 0,
    blurb: 'The original warm sunset look: teal pods against coral raiders.',
    palette: {
      ...COMMON,
  bgTop: '#ffe7c7',
  bgBottom: '#ffd0b0',
  ground: '#f6c49c',
  trackNear: '#fdf6ec',
  trackFar: '#efe6f5',
  trackStripe: 'rgba(120, 90, 160, 0.06)',
  wallTop: '#b9a6d6',
  wallSide: '#8c76b3',
  rail: '#6a5a8c',
  defense: '#ff5a6e',

  player: '#16c2c9',
  playerDark: '#0b8790',
  playerLight: '#8ff3f4',
  enemy: '#ff6a4d',
  enemyDark: '#c23a26',
  enemyLight: '#ffc0a8',
  visor: '#263043',
  gold: '#ffc23d',
  goldDark: '#c98a12',
  goldLight: '#fff0a8',

  gateMul: '#2fd8ff',
  gateAdd: '#5c8bff',
  gateBad: '#ff3d5e',
  gateText: '#ffffff',

  bumper: '#b45cff',
  bumperDark: '#7a2fc0',
  bumperLight: '#e2b8ff',
  paddle: '#8c76b3',
  saw: '#d9dde6',
  sawDark: '#7c8496',
  hazard: '#ff3d5e',

  base: '#f2785c',
  baseDark: '#b84a35',
  baseTop: '#ffa58a',

  cannon: '#2a3550',
  cannonAccent: '#16c2c9',
  reticle: '#ff3d5e',
    },
    ui: { bg: '#ffd9b8', ink: '#2a2140', inkSoft: '#6d5f88', card: 'rgba(255,250,244,0.94)' },
  },
  desert: {
    name: 'Desert Temple', cost: 400,
    blurb: 'Warm sandstone, turquoise crowd, terracotta raiders, a golden pyramid.',
    palette: {
      ...COMMON,
      bgTop: '#ffd59a', bgBottom: '#f7c07a', ground: '#e0ad62',
      trackNear: '#f6e0b4', trackFar: '#e8c58c', trackStripe: 'rgba(140, 90, 30, 0.09)',
      wallTop: '#d9ab68', wallSide: '#9c6f38', rail: '#7a5228', defense: '#c8553a',
      player: '#18c7b8', playerDark: '#0c8378', playerLight: '#93f2e8',
      enemy: '#c8553a', enemyDark: '#3a2420', enemyLight: '#f0a58a', visor: '#2a1d14',
      gateMul: '#3fe0d0', gateAdd: '#5ca0ff', gateBad: '#e0403a',
      base: '#e8b84a', baseDark: '#a87a20', baseTop: '#ffe08a',
      cannon: '#3d2c1e', cannonAccent: '#18c7b8',
      shadow: '120,70,20', baseStyle: 'pyramid',
    },
    ui: { bg: '#f7d39c', ink: '#3a2414', inkSoft: '#8a6440', card: 'rgba(255,248,236,0.95)' },
  },
  arctic: {
    name: 'Arctic Frost', cost: 600,
    blurb: 'Icy glacier track with drifting snow, frost-blue crowd, volcanic raiders, crystal gates.',
    palette: {
      ...COMMON,
      bgTop: '#cfeaff', bgBottom: '#f2faff', ground: '#ffffff',
      trackNear: '#f1f9ff', trackFar: '#cfe6f8', trackStripe: 'rgba(80, 140, 200, 0.08)',
      wallTop: '#ffffff', wallSide: '#a6c8e4', rail: '#5a7fa8', defense: '#ff6a1a',
      player: '#4aa8ff', playerDark: '#2468b8', playerLight: '#cfe9ff',
      enemy: '#ff6a1a', enemyDark: '#a83a08', enemyLight: '#ffc28a', visor: '#1e2a3c',
      gateMul: '#7fe7ff', gateAdd: '#a5b8ff', gateBad: '#ff5a3a',
      base: '#596276', baseDark: '#2f3544', baseTop: '#8a96b0',
      cannon: '#2b3850', cannonAccent: '#4aa8ff',
      shadow: '40,80,130', snow: true, gateStyle: 'crystal',
    },
    ui: { bg: '#e3f3ff', ink: '#1c2c44', inkSoft: '#5a7090', card: 'rgba(250,253,255,0.95)' },
  },
  neon: {
    name: 'Neon Cyber', cost: 800,
    blurb: 'Obsidian grid, cyan and magenta neon borders, glowing laser gates.',
    palette: {
      ...COMMON,
      bgTop: '#0a0618', bgBottom: '#160a2e', ground: '#06040f',
      trackNear: '#16132a', trackFar: '#0b0918', trackStripe: 'rgba(0, 240, 255, 0.035)',
      wallTop: '#ff2bd6', wallSide: '#3a0b4a', rail: '#00f0ff', defense: '#ff2b8a',
      player: '#00e5ff', playerDark: '#008ca3', playerLight: '#c0ffff',
      enemy: '#ff2b8a', enemyDark: '#9e0c55', enemyLight: '#ffb0d8', visor: '#05030c',
      gateMul: '#00f0ff', gateAdd: '#8a6cff', gateBad: '#ff2b5a',
      base: '#2a0d36', baseDark: '#14061c', baseTop: '#ff2bd6',
      cannon: '#1a1530', cannonAccent: '#00f0ff',
      shadow: '0,0,0', grid: 'rgba(0, 240, 255, 0.16)', glow: true, baseStyle: 'neon', gateStyle: 'laser',
    },
    ui: { bg: '#0d0820', ink: '#1a1330', inkSoft: '#5c4f80', card: 'rgba(246,244,255,0.96)' },
  },
});

export const THEME_ORDER = ['classic', 'sunset', 'desert', 'arctic', 'neon'];
export const DEFAULT_THEME = 'classic';
export const FREE_THEMES = THEME_ORDER.filter((id) => THEMES[id].cost === 0);

/** The live palette (mutated by applyTheme). Starts as the default theme. */
export const COLORS = { ...THEMES[DEFAULT_THEME].palette };

// ------------------------------------------------------------- Upgrades ----
// Cost to buy the next level: round(baseCost * growth^(level - 1)).

export const UPGRADE_GROWTH = 1.35;

export const UPGRADES = Object.freeze({
  fireRate: {
    key: 'fireRateLevel', name: 'Cannon Fire Rate', icon: 'cannon', maxLevel: 11, baseCost: 60,
    fireRate: (lvl) => 5 + (lvl - 1) * 0.5,                       // 5.0 -> 10.0 units / s
    describe: (lvl) => `${(5 + (lvl - 1) * 0.5).toFixed(1)}/s`,
    trim: (lvl) => (lvl >= 10 ? 'neon' : lvl >= 7 ? 'gold' : lvl >= 4 ? 'silver' : 'bronze'),
  },
  mob: {
    key: 'mobLevel', name: 'Mob Power & Speed', icon: 'mob', maxLevel: 10, baseCost: 80,
    speedMul: (lvl) => 1 + (lvl - 1) * 0.04,                      // up to +36% speed
    armorChance: (lvl) => (lvl - 1) * 0.05,                       // up to 45% Armored (2 HP)
    describe: (lvl) => `+${Math.round((lvl - 1) * 4)}% speed · ${Math.round((lvl - 1) * 5)}% armored`,
  },
  champion: {
    key: 'championLevel', name: 'Champion Strength', icon: 'champion', maxLevel: 10, baseCost: 100,
    hp: (lvl) => CHAMPION.HP + (lvl - 1) * 5,                    // 25 -> 70 HP
    chargeNeeded: (lvl) => 100 - (lvl - 1) * 4.5,                 // 100% -> 59.5% of the bar's work
    describe: (lvl) => `${CHAMPION.HP + (lvl - 1) * 5} HP · ${Math.round(100 - (lvl - 1) * 4.5)}% charge`,
  },
  ultimate: {
    key: 'ultimateLevel', name: 'Ultimate Payload', icon: 'rocket', maxLevel: 8, baseCost: 120,
    rockets: (lvl) => [BARRAGE.MIN_ROCKETS + (lvl - 1), BARRAGE.MAX_ROCKETS + (lvl - 1)],
    radius: (lvl) => BARRAGE.RADIUS * (1 + (lvl - 1) * 0.08),
    describe: (lvl) => `${BARRAGE.MIN_ROCKETS + lvl - 1}–${BARRAGE.MAX_ROCKETS + lvl - 1} rockets · ${Math.round(BARRAGE.RADIUS * (1 + (lvl - 1) * 0.08))} blast`,
  },
});

export const ENEMY_TYPES = ['normal', 'brute', 'heavy', 'giant'];

export const UPGRADE_ORDER = ['fireRate', 'mob', 'champion', 'ultimate'];

export function upgradeCost(id, level) {
  const u = UPGRADES[id];
  if (level >= u.maxLevel) return Infinity;
  return Math.round(u.baseCost * Math.pow(UPGRADE_GROWTH, level - 1));
}

// ---------------------------------------------------------------- Bricks ----

export const BRICKS = Object.freeze({
  PER_UNIT: 1,            // each surviving unit reaching the ruins
  PER_CHAMPION: 5,
  SURGE_TIME: 3,          // seconds of Victory Surge
  ENDLESS_PER_KILL: 0.25, // Endless payout
  ENDLESS_PER_SECOND: 0.5,
  CONSOLATION_PER_KILL: 1 / 6,   // small payout for a lost Campaign stage
});

export const CANNON_TRIM = Object.freeze({
  bronze: '#c98a4a', silver: '#d4dbe6', gold: '#ffc23d', neon: '#3cf7ff',
});

