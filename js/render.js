// Canvas renderer. All art is drawn procedurally; there are no image assets.

import {
  W, H, FLOOR_Y, PLATFORMS, LANTERNS, PILES, SHRINES, BELL, SIZES, TUNING,
  TEAM_NAMES, LANTERN_SLOTS, KEEPER_LIVES,
} from './level.js';

export const TEAM_COLORS = ['#ff7a4d', '#3fd0c9'];
const TEAM_DARK = ['#8f3a22', '#1c726e'];
const SPARK = '#ffe9a3';
const BRASS = '#d9a441';
const INK = '#141627';
const REASONS = {
  harvest: 'Harvest — the lantern is full',
  duel: 'Duel — the rival Keeper has fallen',
  toll: 'Toll — the Great Bell is home',
};

const TAU = Math.PI * 2;

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

function glow(ctx, x, y, r, color, alpha = 1) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, color);
  g.addColorStop(1, 'transparent');
  ctx.globalAlpha = alpha;
  ctx.fillStyle = g;
  ctx.fillRect(x - r, y - r, r * 2, r * 2);
  ctx.globalAlpha = 1;
}

function spark(ctx, x, y, r = 3) {
  glow(ctx, x, y, r * 3.5, 'rgba(255, 220, 130, 0.55)');
  ctx.fillStyle = SPARK;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.fill();
}

// --- Static scenery, painted once ---------------------------------------------

function paintBackdrop() {
  const canvas = document.createElement('canvas');
  canvas.width = W * 2;
  canvas.height = H * 2;
  const ctx = canvas.getContext('2d');
  ctx.scale(2, 2);

  const sky = ctx.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, '#0b0d1f');
  sky.addColorStop(0.6, '#1a1838');
  sky.addColorStop(1, '#2a1f3f');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, H);

  // Stars from a fixed seed so every player sees the same sky.
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 140; i++) {
    ctx.globalAlpha = 0.25 + rnd() * 0.6;
    ctx.fillStyle = rnd() < 0.15 ? SPARK : '#cfd6ff';
    ctx.fillRect(rnd() * W, rnd() * (FLOOR_Y - 40), 1.2, 1.2);
  }
  ctx.globalAlpha = 1;

  // Distant hills.
  ctx.fillStyle = '#17142e';
  ctx.beginPath();
  ctx.moveTo(0, FLOOR_Y);
  for (let x = 0; x <= W; x += 20) ctx.lineTo(x, FLOOR_Y - 50 - Math.sin(x / 90) * 28 - Math.sin(x / 37) * 9);
  ctx.lineTo(W, FLOOR_Y);
  ctx.fill();

  // Team-tinted halves.
  glow(ctx, 150, 260, 380, 'rgba(255, 122, 77, 0.08)');
  glow(ctx, W - 150, 260, 380, 'rgba(63, 208, 201, 0.08)');

  for (const p of PLATFORMS) {
    const h = p.floor ? H - FLOOR_Y : 11;
    ctx.fillStyle = '#34395a';
    roundRect(ctx, p.x, p.y, p.w, h, p.floor ? 0 : 4);
    ctx.fill();
    ctx.fillStyle = '#7d86b3';
    ctx.fillRect(p.x + (p.floor ? 0 : 2), p.y, p.w - (p.floor ? 0 : 4), 2);
  }

  // Bell rail and the two belfries it can be pushed to.
  ctx.fillStyle = '#5a4a2c';
  ctx.fillRect(BELL.homeX[0], FLOOR_Y + 3, BELL.homeX[1] - BELL.homeX[0], 2);
  BELL.homeX.forEach((x, team) => {
    ctx.fillStyle = TEAM_DARK[team];
    ctx.fillRect(x - 16, FLOOR_Y - 46, 4, 46);
    ctx.fillRect(x + 12, FLOOR_Y - 46, 4, 46);
    ctx.fillStyle = TEAM_COLORS[team];
    ctx.beginPath();
    ctx.moveTo(x - 20, FLOOR_Y - 46);
    ctx.lineTo(x, FLOOR_Y - 62);
    ctx.lineTo(x + 20, FLOOR_Y - 46);
    ctx.fill();
  });
  return canvas;
}

let backdrop = null;

// --- Scenery with state ---------------------------------------------------------

function drawLantern(ctx, team, filled, t) {
  const { x, y } = LANTERNS[team];
  const w = 76;
  const h = 46;
  const top = y - h - 6;
  if (filled > 0) glow(ctx, x, top + h / 2, 50 + filled * 4, 'rgba(255, 220, 130, 0.22)');
  ctx.fillStyle = TEAM_DARK[team];
  ctx.fillRect(x - 4, top - 8, 8, 8);
  ctx.fillRect(x - w / 2 + 4, y - 6, 6, 6);
  ctx.fillRect(x + w / 2 - 10, y - 6, 6, 6);
  ctx.fillStyle = 'rgba(12, 13, 30, 0.85)';
  ctx.strokeStyle = TEAM_COLORS[team];
  ctx.lineWidth = 2;
  roundRect(ctx, x - w / 2, top, w, h, 9);
  ctx.fill();
  ctx.stroke();
  for (let i = 0; i < LANTERN_SLOTS; i++) {
    const sx = x - 27 + (i % 6) * 10.8;
    const sy = top + 15 + Math.floor(i / 6) * 16;
    if (i < filled) {
      spark(ctx, sx, sy, 3 + Math.sin(t / 300 + i) * 0.4);
    } else {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(sx, sy, 3, 0, TAU);
      ctx.stroke();
    }
  }
}

function drawPile(ctx, pile, count) {
  const { x, y } = pile;
  ctx.fillStyle = '#254a3c';
  for (const [dx, r] of [[-9, 8], [0, 11], [9, 8]]) {
    ctx.beginPath();
    ctx.arc(x + dx, y, r, Math.PI, TAU);
    ctx.fill();
  }
  const spots = [[-9, -4], [0, -8], [9, -4], [-4, -3], [5, -3]];
  for (let i = 0; i < count; i++) spark(ctx, x + spots[i][0], y + spots[i][1], 2.4);
}

function drawShrine(ctx, shrine, cooldown, owner) {
  const { x, y, kind } = shrine;
  const ready = cooldown === 0;
  const color = kind === 'blade' ? '#e9ecff' : '#a8f0c6';
  if (ready) glow(ctx, x, y - 22, 34, kind === 'blade' ? 'rgba(200,210,255,0.25)' : 'rgba(150,240,190,0.25)');
  if (owner >= 0) {
    // Claimed: a pennant in the owning team's colour.
    ctx.fillStyle = TEAM_COLORS[owner];
    ctx.fillRect(x - 1, y - 52, 2, 13);
    ctx.beginPath();
    ctx.moveTo(x + 1, y - 52);
    ctx.lineTo(x + 12, y - 48);
    ctx.lineTo(x + 1, y - 44);
    ctx.fill();
  }
  ctx.strokeStyle = !ready ? '#565b7c' : owner >= 0 ? TEAM_COLORS[owner] : color;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(x - 15, y);
  ctx.lineTo(x - 15, y - 24);
  ctx.arc(x, y - 24, 15, Math.PI, TAU);
  ctx.lineTo(x + 15, y);
  ctx.stroke();
  ctx.lineWidth = 2;
  ctx.beginPath();
  if (kind === 'blade') {
    ctx.moveTo(x, y - 34);
    ctx.lineTo(x, y - 10);
    ctx.moveTo(x - 5, y - 16);
    ctx.lineTo(x + 5, y - 16);
  } else {
    for (const dy of [-28, -21, -14]) {
      ctx.moveTo(x - 7, y + dy);
      ctx.quadraticCurveTo(x, y + dy - 5, x + 7, y + dy);
    }
  }
  ctx.stroke();
}

function drawBell(ctx, bell, t) {
  const x = bell.x;
  const y = FLOOR_Y;
  const swing = bell.rider >= 0 ? Math.sin(t / 140) * 0.12 : 0;
  ctx.fillStyle = '#4a3b22';
  roundRect(ctx, x - 20, y - 12, 40, 8, 3);
  ctx.fill();
  ctx.fillStyle = '#8a7a58';
  for (const dx of [-13, 13]) {
    ctx.beginPath();
    ctx.arc(x + dx, y - 3, 4, 0, TAU);
    ctx.fill();
  }
  ctx.save();
  ctx.translate(x, y - 44);
  ctx.rotate(swing);
  glow(ctx, 0, 16, 30, 'rgba(217, 164, 65, 0.25)');
  ctx.fillStyle = BRASS;
  ctx.beginPath();
  ctx.moveTo(-4, 0);
  ctx.quadraticCurveTo(-13, 6, -13, 24);
  ctx.lineTo(-17, 31);
  ctx.lineTo(17, 31);
  ctx.lineTo(13, 24);
  ctx.quadraticCurveTo(13, 6, 4, 0);
  ctx.fill();
  ctx.fillStyle = '#7a5a1c';
  ctx.beginPath();
  ctx.arc(0, 33, 3, 0, TAU);
  ctx.fill();
  ctx.restore();
}

// --- Characters -----------------------------------------------------------------

function drawWings(ctx, w, h, flap, color) {
  ctx.fillStyle = color;
  ctx.globalAlpha *= 0.75;
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(side * w * 0.3, -h * 0.62);
    ctx.quadraticCurveTo(side * (w * 0.9 + 6), -h * 0.9 - flap * 9, side * (w * 0.7 + 8), -h * 0.45 + flap * 6);
    ctx.quadraticCurveTo(side * w * 0.6, -h * 0.4, side * w * 0.3, -h * 0.42);
    ctx.fill();
  }
  ctx.globalAlpha /= 0.75;
}

function drawActor(ctx, a, t, label, isMe) {
  const { w, h } = SIZES[a.form];
  const color = TEAM_COLORS[a.team];
  const flier = a.form !== 'sprite';
  ctx.save();
  ctx.translate(a.x, a.y);
  if (a.invuln && Math.floor(t / 90) % 2) ctx.globalAlpha = 0.35;

  if (isMe) {
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.moveTo(-5, -h - 17);
    ctx.lineTo(5, -h - 17);
    ctx.lineTo(0, -h - 10);
    ctx.fill();
  }
  if (label) {
    ctx.font = '600 9px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.fillText(label, 0, -h - (isMe ? 21 : 12));
  }

  ctx.scale(a.face, 1);
  if (a.dive) ctx.rotate(0.5);
  const kneeling = a.kneel > 0;
  const bob = a.grounded && !kneeling ? 0 : Math.sin(t / 120 + a.id) * 1.2;
  ctx.translate(0, bob + (kneeling ? 3 : 0));

  if (flier) {
    const flap = a.grounded ? 0.2 : Math.sin(t / 45 + a.id * 2);
    drawWings(ctx, w, h, flap, a.keeper ? '#fff3d6' : '#dfe6ff');
  }

  // Body: a hooded figure with a dark visor.
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(-w / 2, 0);
  ctx.lineTo(-w / 2, -h * 0.55);
  ctx.quadraticCurveTo(-w / 2, -h, 0, -h);
  ctx.quadraticCurveTo(w / 2, -h, w / 2, -h * 0.55);
  ctx.lineTo(w / 2, 0);
  ctx.quadraticCurveTo(w / 4, -4, 0, 0);
  ctx.quadraticCurveTo(-w / 4, -4, -w / 2, 0);
  ctx.fill();
  ctx.fillStyle = INK;
  roundRect(ctx, -w * 0.22, -h * 0.74, w * 0.66, h * 0.3, 4);
  ctx.fill();
  ctx.fillStyle = SPARK;
  ctx.fillRect(w * 0.02, -h * 0.64, 2, 3);
  ctx.fillRect(w * 0.24, -h * 0.64, 2, 3);

  if (a.keeper) {
    // Crown of three flames.
    ctx.fillStyle = SPARK;
    for (const [dx, s] of [[-6, 6], [0, 9], [6, 6]]) {
      ctx.beginPath();
      ctx.moveTo(dx - 3, -h + 2);
      ctx.lineTo(dx, -h - s - Math.sin(t / 80 + dx) * 1.5);
      ctx.lineTo(dx + 3, -h + 2);
      ctx.fill();
    }
  }
  if (a.swift) {
    ctx.strokeStyle = '#a8f0c6';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (const dy of [-3, -8]) {
      ctx.moveTo(-w / 2 - 2, dy);
      ctx.lineTo(-w / 2 - 8, dy);
    }
    ctx.stroke();
  }
  if (flier) {
    // Blade: held upright, thrust forward while attacking.
    ctx.strokeStyle = '#f4f6ff';
    ctx.lineWidth = 2.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    if (a.atk) {
      ctx.moveTo(w * 0.3, -h * 0.4);
      ctx.lineTo(w / 2 + TUNING.attackReach, -h * 0.45);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,0.5)';
      ctx.beginPath();
      ctx.arc(w * 0.3, -h * 0.45, TUNING.attackReach + 4, -0.7, 0.7);
    } else {
      ctx.moveTo(w * 0.45, -h * 0.3);
      ctx.lineTo(w * 0.7, -h * 0.95);
    }
    ctx.stroke();
  }
  if (a.carry) spark(ctx, 0, -h - 6, 3.2);
  if (kneeling) {
    ctx.strokeStyle = SPARK;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(0, -h - 8, 8, -Math.PI / 2, -Math.PI / 2 + (a.kneel / TUNING.kneelTicks) * TAU);
    ctx.stroke();
  }
  ctx.restore();
}

// --- Particles ------------------------------------------------------------------

const particles = [];

function burst(x, y, color, count, speed = 2.2) {
  for (let i = 0; i < count; i++) {
    const ang = Math.random() * TAU;
    const v = speed * (0.4 + Math.random());
    particles.push({ x, y, vx: Math.cos(ang) * v, vy: Math.sin(ang) * v - 0.6, life: 1, color });
  }
}

/** Turn simulation events into particle effects. */
export function spawnEffects(events, view) {
  for (const ev of events) {
    const a = ev.id >= 0 ? view.actors[ev.id] : null;
    const team = a ? a.team : 0;
    if (ev.e === 'kill') burst(ev.x, ev.y - 10, TEAM_COLORS[team], 18, 3);
    else if (ev.e === 'deposit') burst(LANTERNS[ev.team].x, LANTERNS[ev.team].y - 30, SPARK, 10);
    else if (ev.e === 'pickup') burst(ev.x, ev.y - 20, SPARK, 4, 1.2);
    else if (ev.e === 'upgrade') burst(ev.x, ev.y - 14, '#ffffff', 22, 2.6);
    else if (ev.e === 'claim') burst(ev.x, ev.y - 14, TEAM_COLORS[ev.team], 14, 2.4);
    else if (ev.e === 'clash') burst(ev.x, ev.y - 14, '#ffffff', 8, 3.2);
    else if (ev.e === 'respawn') burst(ev.x, ev.y - 10, TEAM_COLORS[team], 8, 1.4);
    else if (ev.e === 'win') {
      for (let i = 0; i < 6; i++) burst(120 + Math.random() * (W - 240), 120 + Math.random() * 200, TEAM_COLORS[ev.team], 24, 3.4);
    }
  }
}

function drawParticles(ctx, dt) {
  const k = dt / 16.7;
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.x += p.vx * k;
    p.y += p.vy * k;
    p.vy += 0.06 * k;
    p.life -= 0.022 * k;
    if (p.life <= 0) {
      particles.splice(i, 1);
      continue;
    }
    ctx.globalAlpha = p.life;
    ctx.fillStyle = p.color;
    ctx.fillRect(p.x - 1.5, p.y - 1.5, 3, 3);
  }
  ctx.globalAlpha = 1;
}

// --- HUD ------------------------------------------------------------------------

function drawHud(ctx, view) {
  ctx.font = '700 12px system-ui, sans-serif';
  ctx.textBaseline = 'middle';
  for (const team of [0, 1]) {
    const left = team === 0;
    const x = left ? 14 : W - 14;
    const dir = left ? 1 : -1;
    ctx.textAlign = left ? 'left' : 'right';
    ctx.fillStyle = TEAM_COLORS[team];
    ctx.fillText(TEAM_NAMES[team].toUpperCase(), x, 16);
    for (let i = 0; i < KEEPER_LIVES; i++) {
      ctx.globalAlpha = i < view.lives[team] ? 1 : 0.2;
      ctx.beginPath();
      const px = x + dir * (58 + i * 13);
      ctx.moveTo(px - 4, 21);
      ctx.lineTo(px, 9);
      ctx.lineTo(px + 4, 21);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    ctx.fillStyle = SPARK;
    ctx.fillText(`${view.lantern[team]}/${LANTERN_SLOTS}`, x + dir * 104, 16);
  }
  ctx.textBaseline = 'alphabetic';
}

function drawBanner(ctx, view) {
  ctx.textAlign = 'center';
  if (view.phase === 'countdown') {
    const left = Math.ceil((TUNING.countdownTicks - view.phaseTick) / 60);
    ctx.font = '800 96px system-ui, sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    ctx.fillText(String(Math.max(1, left)), W / 2, H / 2 + 20);
  } else if (view.phase === 'over' && view.winner >= 0) {
    ctx.fillStyle = 'rgba(8, 9, 22, 0.72)';
    ctx.fillRect(0, H / 2 - 64, W, 118);
    ctx.font = '800 46px system-ui, sans-serif';
    ctx.fillStyle = TEAM_COLORS[view.winner];
    ctx.fillText(`${TEAM_NAMES[view.winner].toUpperCase()} WINS`, W / 2, H / 2 - 6);
    ctx.font = '500 16px system-ui, sans-serif';
    ctx.fillStyle = '#e8eaff';
    ctx.fillText(REASONS[view.reason] || '', W / 2, H / 2 + 26);
  }
}

/**
 * Draw one frame.
 * @param view   simulation state (host) or an unpacked snapshot (client)
 * @param opts   { time, dt, mySeat, labels: string|null per seat, attract }
 */
export function render(ctx, view, opts) {
  const { time, dt, mySeat, labels, attract } = opts;
  backdrop ??= paintBackdrop();
  ctx.drawImage(backdrop, 0, 0, W, H);

  SHRINES.forEach((s, i) => drawShrine(ctx, s, view.shrines[i], view.shrineOwner[i]));
  PILES.forEach((p, i) => drawPile(ctx, p, view.piles[i]));
  drawLantern(ctx, 0, view.lantern[0], time);
  drawLantern(ctx, 1, view.lantern[1], time);
  drawBell(ctx, view.bell, time);

  for (const a of view.actors) {
    if (a.alive) drawActor(ctx, a, time, labels[a.id], a.id === mySeat && !attract);
  }
  drawParticles(ctx, dt);
  if (!attract) {
    drawHud(ctx, view);
    drawBanner(ctx, view);
  }
}

/** Blend two snapshots for smooth motion between network updates. */
export function interpolate(a, b, t) {
  if (!a || t >= 1) return b;
  const actors = b.actors.map((to, i) => {
    const from = a.actors[i];
    if (!from.alive || !to.alive || Math.abs(to.x - from.x) > W / 2) return to;
    return { ...to, x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t };
  });
  const bell = { ...b.bell, x: a.bell.x + (b.bell.x - a.bell.x) * t };
  return { ...b, actors, bell };
}
