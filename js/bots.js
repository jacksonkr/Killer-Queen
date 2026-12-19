// Bots fill every seat no human has claimed. They read the simulation state
// and produce the same input bitmask a player would.

import { W, PLATFORMS, LANTERNS, PILES, SHRINES, BELL, SEATS_PER_TEAM, wrapDx } from './level.js';
import { IN, isFighter, rand, shrineOpenTo } from './sim.js';

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// --- Platform graph ----------------------------------------------------------
// Sprites can jump up one tier or walk off a ledge. NEXT_HOP[team][from][to]
// is the first move on the quickest route between two platforms. Each team
// gets its own table because routes through the enemy half cost a bit more.

function buildEdges() {
  const edges = PLATFORMS.map(() => []);
  PLATFORMS.forEach((A, a) => {
    PLATFORMS.forEach((B, b) => {
      const rise = A.y - B.y;
      if (a === b || rise <= 0 || rise > 66) return;
      const lo = Math.max(A.x, B.x);
      const hi = Math.min(A.x + A.w, B.x + B.w);
      if (hi - lo >= 24) {
        edges[a].push({ kind: 'up', to: b, lo: lo + 9, hi: hi - 9, aim: null });
        return;
      }
      const right = B.x > A.x;
      const gap = right ? B.x - (A.x + A.w) : A.x - (B.x + B.w);
      if (gap > 45) return;
      const launch = right ? A.x + A.w - 4 : A.x + 4;
      const aim = right ? B.x + 14 : B.x + B.w - 14;
      edges[a].push({ kind: 'up', to: b, lo: launch - 3, hi: launch + 3, aim });
    });
    if (A.floor) return;
    for (const side of [-1, 1]) {
      const edgeX = side < 0 ? A.x : A.x + A.w;
      // Step off and steer onto a ledge one tier down...
      PLATFORMS.forEach((B, b) => {
        const fall = B.y - A.y;
        if (B.floor || fall <= 0 || fall > 66) return;
        const gap = side < 0 ? edgeX - (B.x + B.w) : B.x - edgeX;
        const beyond = side < 0 ? B.x < edgeX - 8 : B.x + B.w > edgeX + 8;
        if (!beyond || gap > 40) return;
        const x = edgeX + side * 10;
        edges[a].push({ kind: 'drop', to: b, x, aim: clamp(x, B.x + 12, B.x + B.w - 12) });
      });
      // ...or fall straight down to whatever is below.
      const x = edgeX + side * 14;
      let to = 0;
      PLATFORMS.forEach((p, i) => {
        if (p.floor || p.y <= A.y || x < p.x - 9 || x > p.x + p.w + 9) return;
        if (to === 0 || p.y < PLATFORMS[to].y) to = i;
      });
      edges[a].push({ kind: 'drop', to, x, aim: x });
    }
  });
  return edges;
}

// Rough travel time in ticks, so mirrored routes cost the same on both sides.
function edgeCost(from, edge, team) {
  const A = PLATFORMS[from];
  const B = PLATFORMS[edge.to];
  const exitX = edge.kind === 'drop' ? edge.x : (edge.lo + edge.hi) / 2;
  const walk = A.floor ? 60 : Math.abs(exitX - (A.x + A.w / 2));
  const land = B.floor ? 0 : Math.abs((edge.aim ?? exitX) - (B.x + B.w / 2));
  const mid = B.x + B.w / 2;
  const enemyHalf = !B.floor && (team === 0 ? mid > W / 2 : mid < W / 2);
  return 20 + (walk + land) / 2.4 + Math.abs(A.y - B.y) / 4 + (enemyHalf ? 8 : 0);
}

function buildNextHop(edges, team) {
  return PLATFORMS.map((_, from) => {
    const first = new Array(PLATFORMS.length).fill(null);
    const dist = new Array(PLATFORMS.length).fill(Infinity);
    const done = new Set();
    dist[from] = 0;
    for (;;) {
      let at = -1;
      dist.forEach((d, i) => {
        if (!done.has(i) && d < Infinity && (at < 0 || d < dist[at])) at = i;
      });
      if (at < 0) break;
      done.add(at);
      for (const e of edges[at]) {
        const d = dist[at] + edgeCost(at, e, team);
        if (d < dist[e.to]) {
          dist[e.to] = d;
          first[e.to] = at === from ? e : first[at];
        }
      }
    }
    return first;
  });
}

// Tide's table is Ember's mirrored, so both teams take exactly mirrored routes.
function mirrorTable(table) {
  const twin = PLATFORMS.map((p) => PLATFORMS.findIndex((q) => q.y === p.y && q.x === W - p.x - p.w));
  const flip = (e) => e && {
    ...e,
    to: twin[e.to],
    ...(e.kind === 'up' ? { lo: W - e.hi, hi: W - e.lo } : { x: W - e.x }),
    aim: e.aim == null ? e.aim : W - e.aim,
  };
  return PLATFORMS.map((_, from) => PLATFORMS.map((_, to) => flip(table[twin[from]][twin[to]])));
}

const EMBER_ROUTES = buildNextHop(buildEdges(), 0);
export const NEXT_HOP = [EMBER_ROUTES, mirrorTable(EMBER_ROUTES)];

// --- Ground movement ---------------------------------------------------------

function steer(a, x, wrap) {
  const dx = wrap ? wrapDx(a.x, x) : x - a.x;
  if (Math.abs(dx) <= 1.3) return 0;
  return dx > 0 ? IN.RIGHT : IN.LEFT;
}

function goTo(a, target, mem) {
  if (!a.grounded) return steer(a, mem.airX ?? target.x, false);
  mem.airX = null;
  if (a.plat === target.plat) return steer(a, target.x, a.plat === 0);
  const edge = NEXT_HOP[a.team][a.plat]?.[target.plat];
  if (!edge) return 0;
  if (edge.kind === 'drop') {
    mem.airX = edge.aim;
    return steer(a, edge.x, false);
  }
  if (a.x >= edge.lo && a.x <= edge.hi) {
    const B = PLATFORMS[edge.to];
    mem.airX = edge.aim ?? clamp(a.x, B.x + 12, B.x + B.w - 12);
    return IN.JUMP | steer(a, mem.airX, false);
  }
  return steer(a, (edge.lo + edge.hi) / 2, a.plat === 0);
}

const arrived = (a, target, r = 10) =>
  a.grounded && a.plat === target.plat && Math.abs(a.x - target.x) < r;

// --- Sprite jobs -------------------------------------------------------------

function pickPile(state, a, mem) {
  if (mem.pile != null && state.piles[mem.pile] > 0) return mem.pile;
  let best = 0;
  let bestCost = Infinity;
  PILES.forEach((p, i) => {
    const far = (p.x < 480) !== (a.team === 0) && p.x !== 480;
    const cost = Math.abs(wrapDx(a.x, p.x)) + Math.abs(a.y - p.y) * 1.2 +
      (state.piles[i] > 0 ? 0 : 2000) + (far ? 150 : 0) + rand(state) * 60;
    if (cost < bestCost) {
      bestCost = cost;
      best = i;
    }
  });
  mem.pile = best;
  return best;
}

function harvest(state, a, mem) {
  if (a.carry) {
    mem.pile = null;
    return goTo(a, LANTERNS[a.team], mem);
  }
  return goTo(a, PILES[pickPile(state, a, mem)], mem);
}

function spriteBot(state, a, mem) {
  if (a.riding) return BELL.dir[a.team] < 0 ? IN.LEFT : IN.RIGHT;
  const job = ['harvest', 'harvest', 'blade', 'bell'][(a.id % SEATS_PER_TEAM) - 1];

  if (job === 'blade') {
    if (!a.carry) return goTo(a, PILES[pickPile(state, a, mem)], mem);
    // Nearest blade shrine first; if the enemy Keeper holds both, just harvest.
    const open = [a.team, 1 - a.team].find((n) => shrineOpenTo(state, n, a.team));
    if (open === undefined) return harvest(state, a, mem);
    const shrine = SHRINES[open];
    return arrived(a, shrine) ? IN.DOWN : goTo(a, shrine, mem);
  }
  if (job === 'bell' && state.bell.rider < 0) {
    const bell = { x: state.bell.x, plat: 0 };
    return arrived(a, bell, 14) ? IN.DOWN : goTo(a, bell, mem);
  }
  return harvest(state, a, mem);
}

// --- Fliers ------------------------------------------------------------------

function pickEnemy(state, a) {
  let best = null;
  let bestScore = Infinity;
  for (const e of state.actors) {
    if (e.team === a.team || !e.alive || e.invuln > 0) continue;
    let score = Math.abs(wrapDx(a.x, e.x)) + Math.abs(a.y - e.y);
    if (e.riding) score -= 250;
    else if (e.carry) score -= 120;
    else if (e.form === 'vanguard') score -= 100;
    // Enemy keepers hit back: bots only pick that fight when little else is on.
    if (e.keeper) score += a.keeper ? 400 : 250;
    if (score < bestScore) {
      bestScore = score;
      best = e;
    }
  }
  // Keepers stay home unless something worth chasing is close.
  return a.keeper && bestScore > 260 ? null : best;
}

function flierBot(state, a) {
  const enemy = pickEnemy(state, a);
  const home = LANTERNS[a.team];
  // An idle Keeper claims (or takes back) the blade shrine on its own side.
  const claim = !enemy && a.keeper && state.shrineOwner[a.team] !== a.team && state.shrineLock[a.team] === 0
    ? SHRINES[a.team]
    : null;
  const tx = enemy ? enemy.x : claim ? claim.x : home.x + (a.team === 0 ? 1 : -1) * Math.sin(state.tick / 90) * 70;
  const ty = enemy ? enemy.y : claim ? claim.y - 8 : home.y - 50;
  const dx = wrapDx(a.x, tx);
  let input = 0;

  if (Math.abs(dx) > 3) input |= dx > 0 ? IN.RIGHT : IN.LEFT;
  if (a.y > ty + 6 && a.vy > -2 && rand(state) < 0.5) input |= IN.JUMP;
  if (enemy) {
    const dy = enemy.y - a.y;
    if (a.keeper && Math.abs(dx) < 12 && dy > 40 && dy < 200) input |= IN.DOWN;
    if (Math.abs(dx) < 30 && Math.abs(dy) < 22 && rand(state) < (a.keeper ? 0.4 : 0.1)) input |= IN.ATTACK;
  }
  return input;
}

export function createBotMemory() {
  return { airX: null, pile: null };
}

export function botInput(state, a, mem) {
  if (!a.alive || state.phase !== 'play') return 0;
  return isFighter(a) ? flierBot(state, a) : spriteBot(state, a, mem);
}
