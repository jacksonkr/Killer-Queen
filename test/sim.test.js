import test from 'node:test';
import assert from 'node:assert/strict';

import { PLATFORMS, LANTERNS, PILES, SHRINES, BELL, FLOOR_Y, TUNING, LANTERN_SLOTS } from '../js/level.js';
import { createState, step, packState, unpackState, IN } from '../js/sim.js';
import { NEXT_HOP, botInput, createBotMemory } from '../js/bots.js';

const idle = () => new Array(10).fill(0);

function startedState(seed = 1) {
  const state = createState(seed);
  while (state.phase === 'countdown') step(state, idle());
  return state;
}

function runBots(state, maxTicks, seats = state.actors.map((a) => a.id)) {
  const mems = state.actors.map(createBotMemory);
  for (let i = 0; i < maxTicks && state.phase !== 'over'; i++) {
    const inputs = idle();
    for (const id of seats) inputs[id] = botInput(state, state.actors[id], mems[id]);
    step(state, inputs);
  }
  return state;
}

test('every level object sits on a platform', () => {
  for (const o of [...LANTERNS, ...PILES, ...SHRINES]) assert.ok(o.plat >= 0, JSON.stringify(o));
});

test('bots can route between any two platforms', () => {
  PLATFORMS.forEach((_, from) => {
    PLATFORMS.forEach((_, to) => {
      if (from === to) return;
      for (const table of NEXT_HOP) assert.ok(table[from][to], `no route ${from} -> ${to}`);
    });
  });
});

test('countdown leads into play', () => {
  const state = createState();
  for (let i = 0; i < TUNING.countdownTicks; i++) step(state, idle());
  assert.equal(state.phase, 'play');
});

test('a harvesting bot fills the lantern on its own', () => {
  const state = runBots(startedState(), 60 * 240, [1]);
  assert.equal(state.reason, 'harvest');
  assert.equal(state.winner, 0);
  assert.equal(state.lantern[0], LANTERN_SLOTS);
});

test('a bot can reach a shrine and become a vanguard', () => {
  const state = startedState();
  const mems = state.actors.map(createBotMemory);
  for (let i = 0; i < 60 * 40 && state.actors[3].form !== 'vanguard'; i++) {
    const inputs = idle();
    inputs[3] = botInput(state, state.actors[3], mems[3]);
    step(state, inputs);
  }
  assert.equal(state.actors[3].form, 'vanguard');
  assert.equal(state.actors[3].carry, false);
});

test('pushing the bell home wins by toll', () => {
  const state = runBots(startedState(), 60 * 120, [9]);
  assert.equal(state.reason, 'toll');
  assert.equal(state.winner, 1);
  assert.equal(state.bell.x, BELL.homeX[1]);
});

test('a keeper that loses every life loses the duel', () => {
  const state = startedState();
  const [ember, tide] = [state.actors[0], state.actors[5]];
  for (let life = 3; life > 0; life--) {
    assert.equal(state.lives[1], life);
    while (!tide.alive || tide.invuln > 0) step(state, idle());
    Object.assign(ember, { x: tide.x - 20, y: tide.y, vy: 0, face: 1, cd: 0, atk: 0 });
    const inputs = idle();
    inputs[0] = IN.ATTACK;
    step(state, inputs);
    assert.equal(tide.alive, false);
  }
  assert.equal(state.phase, 'over');
  assert.equal(state.reason, 'duel');
  assert.equal(state.winner, 0);
});

test('two fighters striking head-on parry instead of dying', () => {
  const state = startedState();
  const [ember, tide] = [state.actors[0], state.actors[5]];
  tide.invuln = 0;
  ember.invuln = 0;
  Object.assign(ember, { x: 400, y: 300, face: 1 });
  Object.assign(tide, { x: 424, y: 300, face: -1 });
  const inputs = idle();
  inputs[0] = inputs[5] = IN.ATTACK;
  step(state, inputs);
  assert.ok(ember.alive && tide.alive);
  assert.ok(state.events.some((e) => e.e === 'clash'));
});

test('a diving keeper defeats what it lands on', () => {
  const state = startedState();
  const keeper = state.actors[0];
  const victim = state.actors[6];
  victim.invuln = 0;
  Object.assign(victim, { x: 600, y: FLOOR_Y, grounded: true });
  Object.assign(keeper, { x: 600, y: FLOOR_Y - 60, vy: 0 });
  const inputs = idle();
  inputs[0] = IN.DOWN;
  for (let i = 0; i < 10 && victim.alive; i++) step(state, inputs);
  assert.equal(victim.alive, false);
  assert.equal(keeper.alive, true);
});

test('sprites cannot be hurt while freshly respawned', () => {
  const state = startedState();
  const victim = state.actors[6];
  victim.invuln = 30;
  Object.assign(state.actors[0], { x: victim.x - 20, y: victim.y, face: 1 });
  const inputs = idle();
  inputs[0] = IN.ATTACK;
  step(state, inputs);
  assert.equal(victim.alive, true);
});

test('a claimed shrine only serves the team that claimed it', () => {
  const state = startedState();
  const shrine = SHRINES[0];
  Object.assign(state.actors[5], { x: shrine.x, y: shrine.y - 10, vy: 0 });
  step(state, idle());
  assert.equal(state.shrineOwner[0], 1);

  const kneel = (id) => {
    const a = state.actors[id];
    Object.assign(a, { x: shrine.x, y: shrine.y, vy: 0, grounded: true, plat: shrine.plat, carry: true });
    const inputs = idle();
    inputs[id] = IN.DOWN;
    for (let i = 0; i <= TUNING.kneelTicks; i++) step(state, inputs);
    return a.form;
  };
  state.actors[5].x = 700; // move the Keeper away so it can't interfere
  assert.equal(kneel(1), 'sprite');
  assert.equal(kneel(6), 'vanguard');
});

test('snapshots survive a JSON round trip', () => {
  const state = runBots(startedState(7), 600);
  const view = unpackState(JSON.parse(JSON.stringify(packState(state))));
  assert.equal(view.tick, state.tick);
  assert.deepEqual(view.lantern, state.lantern);
  assert.deepEqual(view.shrineOwner, state.shrineOwner);
  assert.equal(view.bell.rider, state.bell.rider);
  state.actors.forEach((a, i) => {
    const v = view.actors[i];
    assert.ok(Math.abs(v.x - a.x) < 0.06 && Math.abs(v.y - a.y) < 0.06);
    for (const k of ['team', 'keeper', 'form', 'face', 'alive', 'carry', 'swift', 'riding']) {
      assert.equal(v[k], a[k], `${k} of actor ${i}`);
    }
  });
});

test('full bot matches always finish and are deterministic', () => {
  const reasons = {};
  for (let seed = 1; seed <= 12; seed++) {
    const state = runBots(startedState(seed), 60 * 60 * 10);
    assert.equal(state.phase, 'over', `seed ${seed} never finished`);
    reasons[state.reason] = (reasons[state.reason] || 0) + 1;
    const again = runBots(startedState(seed), 60 * 60 * 10);
    assert.equal(again.tick, state.tick);
    assert.equal(again.winner, state.winner);
  }
  console.log('bot match outcomes:', reasons);
});
