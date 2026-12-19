// The game simulation. Pure and DOM-free: the host runs it, bots read it and
// tests drive it headlessly. One call to step() advances one 60 Hz tick.

import {
  W, FLOOR_Y, PLATFORMS, LANTERNS, PILES, SHRINES, BELL, SPAWNS, SIZES, TUNING,
  SEAT_COUNT, SEATS_PER_TEAM, LANTERN_SLOTS, KEEPER_LIVES,
  seatTeam, seatIsKeeper, wrapDx,
} from './level.js';

// Input bitmask, one integer per seat per tick.
export const IN = { LEFT: 1, RIGHT: 2, DOWN: 4, JUMP: 8, ATTACK: 16 };

export const isFighter = (a) => a.form !== 'sprite';

function spawnPoint(seat) {
  const spawns = SPAWNS[seatTeam(seat)];
  return seatIsKeeper(seat) ? spawns.keeper : spawns.sprites[(seat % SEATS_PER_TEAM) - 1];
}

function placeAtSpawn(a) {
  const p = spawnPoint(a.id);
  a.x = p.x;
  a.y = p.y;
  a.vy = 0;
  a.push = 0;
  a.face = a.team === 0 ? 1 : -1;
  a.grounded = false;
  a.plat = -1;
  a.form = a.keeper ? 'keeper' : 'sprite';
  a.carry = false;
  a.swift = false;
  a.riding = false;
  a.atk = 0;
  a.cd = 0;
  a.dive = false;
  a.kneel = 0;
  a.alive = true;
  a.respawn = 0;
}

export function createState(seed = 1) {
  const actors = [];
  for (let id = 0; id < SEAT_COUNT; id++) {
    const a = { id, team: seatTeam(id), keeper: seatIsKeeper(id), invuln: 0 };
    placeAtSpawn(a);
    actors.push(a);
  }
  return {
    tick: 0,
    phase: 'countdown',
    phaseTick: 0,
    winner: -1,
    reason: null,
    seed: seed >>> 0,
    actors,
    piles: PILES.map(() => TUNING.pileMax),
    pileTimers: PILES.map(() => 0),
    lantern: [0, 0],
    lives: [KEEPER_LIVES, KEEPER_LIVES],
    bell: { x: BELL.startX, rider: -1 },
    shrines: SHRINES.map(() => 0), // cooldown ticks
    shrineOwner: SHRINES.map(() => -1), // -1 = unclaimed, open to both teams
    shrineLock: SHRINES.map(() => 0), // ticks until the owner can change again
    events: [],
  };
}

/** Deterministic RNG (mulberry32) stored in the state, used by bots. */
export function rand(state) {
  state.seed = (state.seed + 0x6d2b79f5) >>> 0;
  let t = state.seed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/** A shrine serves everyone until a Keeper claims it for their team. */
export const shrineOpenTo = (state, n, team) =>
  state.shrineOwner[n] < 0 || state.shrineOwner[n] === team;

const emit = (state, e, a, extra) =>
  state.events.push({ e, id: a ? a.id : -1, x: a ? a.x : 0, y: a ? a.y : 0, ...extra });

function win(state, team, reason) {
  if (state.phase === 'over') return;
  state.phase = 'over';
  state.phaseTick = 0;
  state.winner = team;
  state.reason = reason;
  state.events.push({ e: 'win', team, reason });
}

function dismount(state, a) {
  if (!a.riding) return;
  a.riding = false;
  if (state.bell.rider === a.id) state.bell.rider = -1;
}

function kill(state, victim, killer) {
  if (!victim.alive) return;
  emit(state, 'kill', victim, { by: killer.id });
  dismount(state, victim);
  victim.alive = false;
  victim.carry = false;
  victim.atk = 0;
  victim.dive = false;
  victim.kneel = 0;
  if (victim.keeper) {
    state.lives[victim.team]--;
    if (state.lives[victim.team] <= 0) {
      victim.respawn = -1;
      win(state, killer.team, 'duel');
      return;
    }
    victim.respawn = TUNING.keeperRespawnTicks;
  } else {
    victim.respawn = TUNING.respawnTicks;
  }
}

function near(a, target, rx, up, down = 4) {
  return Math.abs(wrapDx(a.x, target.x)) < rx && a.y >= target.y - up && a.y <= target.y + down;
}

function moveRider(state, a, input) {
  const bell = state.bell;
  if (input & IN.JUMP) {
    dismount(state, a);
    a.vy = -TUNING.jump;
    a.grounded = false;
    a.plat = -1;
    return;
  }
  const dir = BELL.dir[a.team];
  if (input & (dir < 0 ? IN.LEFT : IN.RIGHT)) {
    bell.x += dir * TUNING.bellSpeed * (a.swift ? 1.4 : 1);
    a.face = dir;
  }
  a.x = bell.x;
  a.y = FLOOR_Y - 16;
  a.vy = 0;
  const home = BELL.homeX[a.team];
  if ((dir < 0 && bell.x <= home) || (dir > 0 && bell.x >= home)) {
    bell.x = home;
    win(state, a.team, 'toll');
  }
}

function moveActor(state, a, input) {
  const T = TUNING;
  const size = SIZES[a.form];
  const flier = isFighter(a);
  const kneeling = !flier && a.grounded && (input & IN.DOWN) !== 0;
  const dir = kneeling ? 0 : (input & IN.RIGHT ? 1 : 0) - (input & IN.LEFT ? 1 : 0);
  if (dir) a.face = dir;

  const speed = a.keeper ? T.keeperSpeed : flier ? T.flierSpeed : a.swift ? T.swiftSpeed : T.spriteSpeed;

  if (flier) {
    if (input & IN.JUMP) a.vy = -T.flap;
    a.dive = a.keeper && !a.grounded && (input & IN.DOWN) !== 0;
    a.vy = a.dive ? T.dive : Math.min(a.vy + T.flierGravity, T.flierMaxFall);
    if (a.cd > 0) a.cd--;
    if (a.atk > 0) a.atk--;
    if (input & IN.ATTACK && a.cd === 0) {
      a.atk = T.attackTicks;
      a.cd = T.attackCooldown;
      a.push += a.face * 3;
      emit(state, 'swing', a);
    }
  } else {
    if (input & IN.JUMP && a.grounded && !kneeling) a.vy = -T.jump;
    a.vy = Math.min(a.vy + T.gravity, T.maxFall);
  }

  const prevY = a.y;
  a.x = (((a.x + dir * speed + a.push) % W) + W) % W;
  a.push *= 0.8;
  if (Math.abs(a.push) < 0.1) a.push = 0;
  a.y += a.vy;

  if (a.y - size.h < 0) {
    a.y = size.h;
    a.vy = Math.max(a.vy, 0.5);
  }

  a.grounded = false;
  a.plat = -1;
  if (a.vy >= 0) {
    for (let i = 0; i < PLATFORMS.length; i++) {
      const p = PLATFORMS[i];
      if (prevY > p.y || a.y < p.y) continue;
      if (!p.floor && (a.x + size.w / 2 <= p.x || a.x - size.w / 2 >= p.x + p.w)) continue;
      a.y = p.y;
      a.vy = 0;
      a.grounded = true;
      a.plat = i;
      a.dive = false;
      break;
    }
  }

  if (a.keeper) {
    SHRINES.forEach((s, n) => {
      if (state.shrineOwner[n] !== a.team && state.shrineLock[n] === 0 && near(a, s, 18, 44)) {
        state.shrineOwner[n] = a.team;
        state.shrineLock[n] = TUNING.claimLock;
        emit(state, 'claim', a, { team: a.team });
      }
    });
  }
  if (flier) return;

  // Sprite interactions: pick up, deposit, kneel at a shrine, mount the bell.
  if (!a.carry) {
    const i = PILES.findIndex((p, n) => state.piles[n] > 0 && near(a, p, 16, 26));
    if (i >= 0) {
      state.piles[i]--;
      a.carry = true;
      emit(state, 'pickup', a);
    }
  } else if (state.lantern[a.team] < LANTERN_SLOTS && near(a, LANTERNS[a.team], 40, 40)) {
    a.carry = false;
    state.lantern[a.team]++;
    emit(state, 'deposit', a, { team: a.team });
    if (state.lantern[a.team] >= LANTERN_SLOTS) win(state, a.team, 'harvest');
  }

  let kneelProgress = 0;
  if (kneeling) {
    if (a.carry) {
      const i = SHRINES.findIndex(
        (s, n) => state.shrines[n] === 0 && shrineOpenTo(state, n, a.team) &&
          a.plat === s.plat && Math.abs(a.x - s.x) < 20,
      );
      const kind = i >= 0 ? SHRINES[i].kind : null;
      if (kind === 'blade' || (kind === 'gale' && !a.swift)) {
        kneelProgress = a.kneel + 1;
        if (kneelProgress >= T.kneelTicks) {
          kneelProgress = 0;
          a.carry = false;
          state.shrines[i] = T.shrineCooldown;
          if (kind === 'blade') a.form = 'vanguard';
          else a.swift = true;
          emit(state, 'upgrade', a, { kind });
        }
      }
    }
    if (!kneelProgress && a.form === 'sprite' && state.bell.rider < 0 && a.plat === 0 &&
        Math.abs(a.x - state.bell.x) < 22) {
      a.riding = true;
      state.bell.rider = a.id;
      emit(state, 'mount', a);
    }
  }
  a.kneel = kneelProgress;
}

function boxesOverlap(a, b) {
  return a.l < b.r && a.r > b.l && a.t < b.b && a.b > b.t;
}

function bodyBox(a, x = a.x) {
  const s = SIZES[a.form];
  return { l: x - s.w / 2, r: x + s.w / 2, t: a.y - s.h, b: a.y };
}

function resolveCombat(state) {
  const kills = [];
  for (const a of state.actors) {
    if (!a.alive || !isFighter(a)) continue;
    const s = SIZES[a.form];
    let strike = null;
    if (a.atk > 0) {
      const reach = s.w / 2 + TUNING.attackReach;
      strike = {
        l: a.face > 0 ? a.x : a.x - reach,
        r: a.face > 0 ? a.x + reach : a.x,
        t: a.y - s.h - 2,
        b: a.y + 2,
      };
    }
    const stomp = a.dive
      ? { l: a.x - s.w / 2 - 2, r: a.x + s.w / 2 + 2, t: a.y - s.h / 2, b: a.y + 8 }
      : null;
    if (!strike && !stomp) continue;

    for (const e of state.actors) {
      if (e.team === a.team || !e.alive || e.invuln > 0) continue;
      const dx = wrapDx(a.x, e.x);
      const box = bodyBox(e, a.x + dx);
      if (stomp && e.y > a.y - 6 && boxesOverlap(stomp, box)) {
        kills.push([e, a]);
        a.vy = -TUNING.flap * 0.8;
        a.dive = false;
        continue;
      }
      if (strike && a.atk > 0 && boxesOverlap(strike, box)) {
        const parried = isFighter(e) && e.atk > 0 && Math.sign(-dx) === e.face;
        if (parried) {
          a.atk = 0;
          e.atk = 0;
          a.push = -a.face * 5;
          e.push = -e.face * 5;
          emit(state, 'clash', a);
        } else {
          kills.push([e, a]);
        }
      }
    }
  }
  for (const [victim, killer] of kills) kill(state, victim, killer);
}

/**
 * Advance the game by one tick.
 * @param state  from createState()
 * @param inputs array of IN bitmasks indexed by seat
 */
export function step(state, inputs) {
  state.tick++;
  state.phaseTick++;

  if (state.phase === 'countdown') {
    if (state.phaseTick >= TUNING.countdownTicks) {
      state.phase = 'play';
      state.phaseTick = 0;
      state.events.push({ e: 'go' });
    }
    return;
  }
  if (state.phase === 'over') return;

  for (let i = 0; i < state.piles.length; i++) {
    if (state.piles[i] >= TUNING.pileMax) {
      state.pileTimers[i] = 0;
    } else if (++state.pileTimers[i] >= TUNING.pileRegrow) {
      state.pileTimers[i] = 0;
      state.piles[i]++;
    }
  }
  for (let i = 0; i < state.shrines.length; i++) {
    if (state.shrines[i] > 0) state.shrines[i]--;
    if (state.shrineLock[i] > 0) state.shrineLock[i]--;
  }

  // Shuffle which end updates first so neither team wins every same-tick tie.
  const n = state.actors.length;
  const reverse = rand(state) < 0.5;
  for (let i = 0; i < n; i++) {
    const a = state.actors[reverse ? n - 1 - i : i];
    const input = inputs[a.id] | 0;
    if (!a.alive) {
      if (a.respawn > 0 && --a.respawn === 0) {
        placeAtSpawn(a);
        a.invuln = TUNING.invulnTicks;
        emit(state, 'respawn', a);
      }
      continue;
    }
    if (a.invuln > 0) a.invuln--;
    if (a.riding) moveRider(state, a, input);
    else moveActor(state, a, input);
    if (state.phase === 'over') return;
  }

  resolveCombat(state);
}

// --- Network snapshots -----------------------------------------------------
// A snapshot carries everything the renderer needs in a compact array form.

const FLAG = {
  alive: 1, right: 2, grounded: 4, carry: 8, vanguard: 16,
  swift: 32, riding: 64, atk: 128, dive: 256, invuln: 512,
};
const r1 = (n) => Math.round(n * 10) / 10;

export function packState(state) {
  return {
    k: state.tick,
    ph: state.phase,
    pt: state.phaseTick,
    w: state.winner,
    r: state.reason,
    a: state.actors.map((a) => [
      r1(a.x),
      r1(a.y),
      (a.alive ? FLAG.alive : 0) | (a.face > 0 ? FLAG.right : 0) | (a.grounded ? FLAG.grounded : 0) |
        (a.carry ? FLAG.carry : 0) | (a.form === 'vanguard' ? FLAG.vanguard : 0) |
        (a.swift ? FLAG.swift : 0) | (a.riding ? FLAG.riding : 0) | (a.atk > 0 ? FLAG.atk : 0) |
        (a.dive ? FLAG.dive : 0) | (a.invuln > 0 ? FLAG.invuln : 0),
      a.kneel,
    ]),
    p: state.piles,
    l: state.lantern,
    v: state.lives,
    b: [r1(state.bell.x), state.bell.rider],
    s: state.shrines,
    o: state.shrineOwner,
  };
}

export function unpackState(snap) {
  return {
    tick: snap.k,
    phase: snap.ph,
    phaseTick: snap.pt,
    winner: snap.w,
    reason: snap.r,
    actors: snap.a.map(([x, y, f, kneel], id) => ({
      id,
      team: seatTeam(id),
      keeper: seatIsKeeper(id),
      form: seatIsKeeper(id) ? 'keeper' : f & FLAG.vanguard ? 'vanguard' : 'sprite',
      x,
      y,
      face: f & FLAG.right ? 1 : -1,
      alive: !!(f & FLAG.alive),
      grounded: !!(f & FLAG.grounded),
      carry: !!(f & FLAG.carry),
      swift: !!(f & FLAG.swift),
      riding: !!(f & FLAG.riding),
      atk: f & FLAG.atk ? 1 : 0,
      dive: !!(f & FLAG.dive),
      invuln: f & FLAG.invuln ? 1 : 0,
      kneel,
    })),
    piles: snap.p,
    lantern: snap.l,
    lives: snap.v,
    bell: { x: snap.b[0], rider: snap.b[1] },
    shrines: snap.s,
    shrineOwner: snap.o,
  };
}
