// Tiny synthesized sound effects. No audio files.

let ctx = null;
let muted = localStorage.getItem('lanternfall.muted') === '1';

export const isMuted = () => muted;

export function setMuted(value) {
  muted = value;
  localStorage.setItem('lanternfall.muted', value ? '1' : '0');
}

/** Browsers only allow audio after a user gesture; call this from one. */
export function unlockAudio() {
  if (!ctx) {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (AudioCtx) ctx = new AudioCtx();
  }
  if (ctx?.state === 'suspended') ctx.resume();
}

function tone(freq, duration, { type = 'sine', gain = 0.08, slide = 0, delay = 0 } = {}) {
  if (!ctx || muted || ctx.state !== 'running') return;
  const t = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const amp = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  if (slide) osc.frequency.exponentialRampToValueAtTime(freq * slide, t + duration);
  amp.gain.setValueAtTime(gain, t);
  amp.gain.exponentialRampToValueAtTime(0.0001, t + duration);
  osc.connect(amp).connect(ctx.destination);
  osc.start(t);
  osc.stop(t + duration);
}

const SOUNDS = {
  pickup: () => tone(880, 0.07, { type: 'triangle', gain: 0.04 }),
  deposit: () => {
    tone(660, 0.1, { type: 'triangle' });
    tone(990, 0.14, { type: 'triangle', delay: 0.08 });
  },
  upgrade: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.12, { type: 'square', gain: 0.04, delay: i * 0.06 })),
  swing: () => tone(520, 0.06, { type: 'sawtooth', gain: 0.025, slide: 0.5 }),
  clash: () => tone(1500, 0.09, { type: 'square', gain: 0.05, slide: 0.7 }),
  kill: () => tone(220, 0.25, { type: 'sawtooth', gain: 0.07, slide: 0.3 }),
  claim: () => {
    tone(440, 0.12, { type: 'triangle', gain: 0.06 });
    tone(587, 0.18, { type: 'triangle', gain: 0.06, delay: 0.1 });
  },
  mount: () => tone(392, 0.4, { type: 'sine', gain: 0.07 }),
  go: () => tone(784, 0.3, { type: 'square', gain: 0.05 }),
  win: () => [392, 523, 659, 784, 1047].forEach((f, i) => tone(f, 0.3, { type: 'triangle', delay: i * 0.12 })),
};

export function playEvents(events) {
  for (const ev of events) SOUNDS[ev.e]?.();
}
