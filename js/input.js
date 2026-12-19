// Keyboard and touch input, reduced to the simulation's IN bitmask.
// Keys arrive as Flanvas KeyboardEvents on the stage, which only fire while
// the game (not a text box) has focus.

import { IN } from './sim.js';

const { stage, Keyboard, KeyboardEvent: StageKey } = window.flanvas;

const KEYS = {
  [Keyboard.LEFT]: IN.LEFT, [Keyboard.A]: IN.LEFT,
  [Keyboard.RIGHT]: IN.RIGHT, [Keyboard.D]: IN.RIGHT,
  [Keyboard.DOWN]: IN.DOWN, [Keyboard.S]: IN.DOWN,
  [Keyboard.UP]: IN.JUMP, [Keyboard.W]: IN.JUMP, [Keyboard.SPACE]: IN.JUMP,
  [Keyboard.J]: IN.ATTACK, [Keyboard.X]: IN.ATTACK, [Keyboard.SHIFT]: IN.ATTACK,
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

export function initInput(touchRoot) {
  stage.addEventListener(StageKey.KEY_DOWN, (e) => {
    const bit = KEYS[e.keyCode];
    if (bit && !e.ctrlKey && !e.altKey && !e.commandKey) set(bit, true);
  });
  stage.addEventListener(StageKey.KEY_UP, (e) => {
    const bit = KEYS[e.keyCode];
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
