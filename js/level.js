// Arena layout and tuning. Everything here is plain data shared by the
// simulation, the bots and the renderer.

export const W = 960;
export const H = 540;
export const FLOOR_Y = 510;
export const TICK_RATE = 60;

export const TEAM_NAMES = ['Ember', 'Tide'];
export const SEATS_PER_TEAM = 5;
export const SEAT_COUNT = 10;
export const LANTERN_SLOTS = 12;
export const KEEPER_LIVES = 3;

export const TUNING = {
  gravity: 0.35,
  maxFall: 7.5,
  spriteSpeed: 2.4,
  swiftSpeed: 3.3,
  jump: 7.2,
  flierSpeed: 2.9,
  keeperSpeed: 3.2,
  flierGravity: 0.3,
  flierMaxFall: 5,
  flap: 5.2,
  dive: 8.5,
  attackTicks: 10,
  attackCooldown: 28,
  attackReach: 16,
  kneelTicks: 50,
  shrineCooldown: 300,
  claimLock: 600, // ticks a freshly claimed shrine resists being re-claimed
  pileMax: 3,
  pileRegrow: 480,
  bellSpeed: 0.25,
  respawnTicks: 150,
  keeperRespawnTicks: 120,
  invulnTicks: 120,
  countdownTicks: 180,
};

export const SIZES = {
  sprite: { w: 16, h: 22 },
  vanguard: { w: 18, h: 24 },
  keeper: { w: 22, h: 30 },
};

const mirrorX = (x, w = 0) => W - x - w;

// One-way platforms: actors land on top and pass through from below.
// Index 0 is the floor. The left half is authored and then mirrored.
const LEFT_PLATFORMS = [
  [120, 450, 140],
  [30, 390, 80],
  [270, 390, 110],
  [140, 330, 110],
  [30, 270, 90],
  [290, 270, 110],
  [150, 210, 110],
  [30, 150, 100],
  [270, 150, 150],
];
const CENTER_PLATFORMS = [
  [400, 450, 160],
  [420, 330, 120],
  [430, 210, 100],
  [410, 90, 140],
];

export const PLATFORMS = [
  { x: 0, y: FLOOR_Y, w: W, floor: true },
  ...LEFT_PLATFORMS.map(([x, y, w]) => ({ x, y, w })),
  ...LEFT_PLATFORMS.map(([x, y, w]) => ({ x: mirrorX(x, w), y, w })),
  ...CENTER_PLATFORMS.map(([x, y, w]) => ({ x, y, w })),
];

export function platformAt(x, y) {
  return PLATFORMS.findIndex((p) => p.y === y && x >= p.x && x <= p.x + p.w);
}

const spot = (x, y) => ({ x, y, plat: platformAt(x, y) });

// Each team's lantern: fill all of its slots with sparks for a Harvest win.
export const LANTERNS = [spot(345, 150), spot(mirrorX(345), 150)];

// Spark piles regrow over time. Two per side plus two contested ones.
export const PILES = [
  spot(150, FLOOR_Y),
  spot(195, 330),
  spot(mirrorX(150), FLOOR_Y),
  spot(mirrorX(195), 330),
  spot(480, 330),
  spot(480, 450),
];

// Shrines: kneel here holding a spark to trade it for an upgrade.
export const SHRINES = [
  { kind: 'blade', ...spot(325, 390) },
  { kind: 'blade', ...spot(mirrorX(325), 390) },
  { kind: 'gale', ...spot(480, 90) },
];

// The Great Bell rides a rail along the floor. Push it home for a Toll win.
export const BELL = { startX: W / 2, homeX: [60, W - 60], dir: [-1, 1] };

export const SPAWNS = [0, 1].map((team) => {
  const m = (x) => (team === 0 ? x : mirrorX(x));
  return {
    keeper: { x: m(80), y: 150 },
    sprites: [45, 65, 85, 105].map((x) => ({ x: m(x), y: 270 })),
  };
});

export const seatTeam = (seat) => (seat < SEATS_PER_TEAM ? 0 : 1);
export const seatIsKeeper = (seat) => seat % SEATS_PER_TEAM === 0;

/** Shortest signed horizontal distance from a to b on the wrapping arena. */
export function wrapDx(a, b) {
  let d = (b - a) % W;
  if (d > W / 2) d -= W;
  if (d < -W / 2) d += W;
  return d;
}
