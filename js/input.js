// Keyboard and touch input, reduced to the simulation's IN bitmask.

import { IN } from './sim.js';

const KEYS = {
  ArrowLeft: IN.LEFT, KeyA: IN.LEFT,
  ArrowRight: IN.RIGHT, KeyD: IN.RIGHT,
  ArrowDown: IN.DOWN, KeyS: IN.DOWN,
  ArrowUp: IN.JUMP, KeyW: IN.JUMP, Space: IN.JUMP,
  KeyJ: IN.ATTACK, KeyX: IN.ATTACK, ShiftLeft: IN.ATTACK, ShiftRight: IN.ATTACK,
};
const EDGE_BITS = IN.JUMP | IN.ATTACK;

let held = 0;
let pressed = 0;

function set(bit, down) {
  if (down) {
    if (!(held & bit)) pressed |= bit & EDGE_BITS;
    held |= bit;
  } else {
    held &= ~bit;
  }
}

const typing = (e) => e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement;

export function initInput(touchRoot) {
  window.addEventListener('keydown', (e) => {
    const bit = KEYS[e.code];
    if (!bit || typing(e) || e.ctrlKey || e.metaKey || e.altKey) return;
    e.preventDefault();
    if (!e.repeat) set(bit, true);
  });
  window.addEventListener('keyup', (e) => {
    const bit = KEYS[e.code];
    if (bit) set(bit, false);
  });
  window.addEventListener('blur', () => {
    held = 0;
  });

  for (const button of touchRoot.querySelectorAll('[data-in]')) {
    const bit = IN[button.dataset.in];
    const down = (e) => {
      e.preventDefault();
      button.setPointerCapture?.(e.pointerId);
      set(bit, true);
    };
    const up = () => set(bit, false);
    button.addEventListener('pointerdown', down);
    button.addEventListener('pointerup', up);
    button.addEventListener('pointercancel', up);
    button.addEventListener('contextmenu', (e) => e.preventDefault());
  }
}

/** Held directions plus any jump/attack presses since the last call. */
export function takeInput() {
  const held_ = held & ~EDGE_BITS;
  const edges = pressed;
  pressed = 0;
  return { held: held_, pressed: edges };
}
