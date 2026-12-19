// The arena as a Flanvas display list. Flanvas (vendor/flanvas.js) is an
// ActionScript-3-style API for the canvas: every piece of scenery and every
// character is a Sprite or Shape that is built once and then moved, shown,
// hidden or tweened each frame. All art is drawn in code; there are no images.

import {
  W, H, FLOOR_Y, PLATFORMS, LANTERNS, PILES, SHRINES, BELL, SIZES, TUNING,
  TEAM_NAMES, LANTERN_SLOTS, KEEPER_LIVES,
} from './level.js';

const {
  Sprite, Shape, Bitmap, BitmapData, Matrix, TextField, TextFormat, GradientType,
} = window.flanvas;
const { Tweener } = window;

const TEAM_COLORS = [0xff7a4d, 0x3fd0c9];
const TEAM_DARK = [0x8f3a22, 0x1c726e];
const SPARK = 0xffe9a3;
const GLOW = 0xffdc82;
const BRASS = 0xd9a441;
const INK = 0x141627;
const WHITE = 0xffffff;
const REASONS = {
  harvest: 'Harvest — the lantern is full',
  duel: 'Duel — the rival Keeper has fallen',
  toll: 'Toll — the Great Bell is home',
};
const DEG = 180 / Math.PI;

// --- Drawing helpers ------------------------------------------------------------

function glow(g, x, y, r, color, alpha) {
  const box = new Matrix().createGradientBox(r * 2, r * 2, 0, x - r, y - r);
  g.beginGradientFill(GradientType.RADIAL, [color, color], [alpha, 0], [0, 255], box);
  g.drawCircle(x, y, r);
  g.endFill();
}

function sparkShape(r = 3) {
  const s = new Shape();
  glow(s.graphics, 0, 0, r * 3.5, GLOW, 0.55);
  s.graphics.beginFill(SPARK);
  s.graphics.drawCircle(0, 0, r);
  s.graphics.endFill();
  return s;
}

function label(size, color, bold = true) {
  const tf = new TextField();
  tf.defaultTextFormat = new TextFormat('Arial', size, color, bold);
  tf.autoSize = 'left';
  tf.selectable = false;
  tf.mouseEnabled = false;
  return tf;
}

/** Set a text field's text and place it relative to an anchor x. */
function setText(tf, text, anchorX, align = 'center') {
  if (tf.text !== text) tf.text = text;
  const w = tf.width;
  tf.x = align === 'center' ? anchorX - w / 2 : align === 'right' ? anchorX - w : anchorX;
}

// --- Static scenery ---------------------------------------------------------------

function buildBackdrop() {
  const art = new Sprite();
  const g = art.graphics;

  const sky = new Matrix().createGradientBox(W, H, Math.PI / 2, 0, 0);
  g.beginGradientFill(GradientType.LINEAR, [0x0b0d1f, 0x1a1838, 0x2a1f3f], [1, 1, 1], [0, 153, 255], sky);
  g.drawRect(0, 0, W, H);
  g.endFill();

  // Stars from a fixed seed so every player sees the same sky.
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 140; i++) {
    const alpha = 0.25 + rnd() * 0.6;
    g.beginFill(rnd() < 0.15 ? SPARK : 0xcfd6ff, alpha);
    g.drawRect(rnd() * W, rnd() * (FLOOR_Y - 40), 1.2, 1.2);
    g.endFill();
  }

  // Distant hills.
  g.beginFill(0x17142e);
  g.moveTo(0, FLOOR_Y);
  for (let x = 0; x <= W; x += 20) g.lineTo(x, FLOOR_Y - 50 - Math.sin(x / 90) * 28 - Math.sin(x / 37) * 9);
  g.lineTo(W, FLOOR_Y);
  g.endFill();

  // Team-tinted halves.
  glow(g, 150, 260, 380, TEAM_COLORS[0], 0.08);
  glow(g, W - 150, 260, 380, TEAM_COLORS[1], 0.08);

  for (const p of PLATFORMS) {
    g.beginFill(0x34395a);
    if (p.floor) g.drawRect(p.x, p.y, p.w, H - FLOOR_Y);
    else g.drawRoundRect(p.x, p.y, p.w, 11, 8, 8);
    g.endFill();
    g.beginFill(0x7d86b3);
    g.drawRect(p.x + (p.floor ? 0 : 2), p.y, p.w - (p.floor ? 0 : 4), 2);
    g.endFill();
  }

  // Bell rail and the two belfries it can be pushed to.
  g.beginFill(0x5a4a2c);
  g.drawRect(BELL.homeX[0], FLOOR_Y + 3, BELL.homeX[1] - BELL.homeX[0], 2);
  g.endFill();
  BELL.homeX.forEach((x, team) => {
    g.beginFill(TEAM_DARK[team]);
    g.drawRect(x - 16, FLOOR_Y - 46, 4, 46);
    g.drawRect(x + 12, FLOOR_Y - 46, 4, 46);
    g.endFill();
    g.beginFill(TEAM_COLORS[team]);
    g.moveTo(x - 20, FLOOR_Y - 46);
    g.lineTo(x, FLOOR_Y - 62);
    g.lineTo(x + 20, FLOOR_Y - 46);
    g.endFill();
  });

  // The scenery never changes, so flatten it to one bitmap at 2x.
  const pixels = new BitmapData(W * 2, H * 2, true, 0);
  pixels.draw(art, new Matrix(2, 0, 0, 2, 0, 0));
  const bitmap = new Bitmap(pixels, 'auto', true);
  bitmap.scaleX = bitmap.scaleY = 0.5;
  return bitmap;
}

// --- Scenery with state -------------------------------------------------------------

class ShrineView extends Sprite {
  constructor(shrine) {
    super();
    this.kind = shrine.kind;
    this.x = shrine.x;
    this.y = shrine.y;
    this._key = null;
  }

  update(cooldown, owner) {
    const ready = cooldown === 0;
    const key = `${ready}/${owner}`;
    if (key === this._key) return;
    this._key = key;

    const base = this.kind === 'blade' ? 0xe9ecff : 0xa8f0c6;
    const color = !ready ? 0x565b7c : owner >= 0 ? TEAM_COLORS[owner] : base;
    const g = this.graphics;
    g.clear();
    if (ready) glow(g, 0, -22, 34, base, 0.25);
    if (owner >= 0) {
      // Claimed: a pennant in the owning team's colour.
      g.beginFill(TEAM_COLORS[owner]);
      g.drawRect(-1, -52, 2, 13);
      g.moveTo(1, -52);
      g.lineTo(12, -48);
      g.lineTo(1, -44);
      g.endFill();
    }
    g.lineStyle(3, color);
    g.moveTo(-15, 0);
    g.lineTo(-15, -24);
    g.cubicCurveTo(-15, -44, 15, -44, 15, -24);
    g.lineTo(15, 0);
    g.lineStyle(2, color);
    if (this.kind === 'blade') {
      g.moveTo(0, -34);
      g.lineTo(0, -10);
      g.moveTo(-5, -16);
      g.lineTo(5, -16);
    } else {
      for (const dy of [-28, -21, -14]) {
        g.moveTo(-7, dy);
        g.curveTo(0, dy - 5, 7, dy);
      }
    }
    g.lineStyle();
  }
}

class PileView extends Sprite {
  constructor(pile) {
    super();
    this.x = pile.x;
    this.y = pile.y;
    const g = this.graphics;
    g.beginFill(0x254a3c);
    for (const [dx, r] of [[-9, 8], [0, 11], [9, 8]]) {
      g.moveTo(dx - r, 0);
      g.cubicCurveTo(dx - r, -r * 1.33, dx + r, -r * 1.33, dx + r, 0);
      g.lineTo(dx - r, 0);
    }
    g.endFill();
    this.sparks = [[-9, -4], [0, -8], [9, -4], [-4, -3], [5, -3]].map(([x, y]) => {
      const s = sparkShape(2.4);
      s.x = x;
      s.y = y;
      this.addChild(s);
      return s;
    });
  }

  update(count) {
    this.sparks.forEach((s, i) => (s.visible = i < count));
  }
}

class LanternView extends Sprite {
  constructor(team) {
    super();
    const { x, y } = LANTERNS[team];
    const w = 76;
    const h = 46;
    this.x = x;
    this.y = y - h / 2 - 6;
    this.filled = 0;

    this.halo = new Shape();
    glow(this.halo.graphics, 0, 0, 100, GLOW, 0.22);
    this.addChild(this.halo);

    const frame = new Shape();
    const g = frame.graphics;
    g.beginFill(TEAM_DARK[team]);
    g.drawRect(-4, -h / 2 - 8, 8, 8);
    g.drawRect(-w / 2 + 4, h / 2, 6, 6);
    g.drawRect(w / 2 - 10, h / 2, 6, 6);
    g.endFill();
    g.lineStyle(2, TEAM_COLORS[team]);
    g.beginFill(0x0c0d1e, 0.85);
    g.drawRoundRect(-w / 2, -h / 2, w, h, 18, 18);
    g.endFill();
    g.lineStyle(1, WHITE, 0.22);
    for (let i = 0; i < LANTERN_SLOTS; i++) g.drawCircle(...this.slot(i), 3);
    g.lineStyle();
    this.addChild(frame);

    this.sparks = [];
    for (let i = 0; i < LANTERN_SLOTS; i++) {
      const s = sparkShape(3);
      [s.x, s.y] = this.slot(i);
      s.visible = false;
      this.addChild(s);
      this.sparks.push(s);
    }
  }

  slot(i) {
    return [-27 + (i % 6) * 10.8, -8 + Math.floor(i / 6) * 16];
  }

  update(filled, time) {
    if (filled > this.filled && filled > 0) {
      // A spark just landed: pop it in.
      const s = this.sparks[filled - 1];
      s.scaleX = s.scaleY = 2.6;
      Tweener.addTween(s, { scaleX: 1, scaleY: 1, time: 0.45, transition: 'easeOutBack' });
    }
    this.filled = filled;
    this.sparks.forEach((s, i) => (s.visible = i < filled));
    this.halo.visible = filled > 0;
    this.halo.scaleX = this.halo.scaleY = (50 + filled * 4) / 100 + Math.sin(time / 400) * 0.02;
  }
}

class BellView extends Sprite {
  constructor() {
    super();
    this.y = FLOOR_Y;
    const g = this.graphics;
    g.beginFill(0x4a3b22);
    g.drawRoundRect(-20, -12, 40, 8, 6, 6);
    g.endFill();
    g.beginFill(0x8a7a58);
    g.drawCircle(-13, -3, 4);
    g.drawCircle(13, -3, 4);
    g.endFill();

    this.bell = new Shape();
    this.bell.y = -44;
    const b = this.bell.graphics;
    glow(b, 0, 16, 30, BRASS, 0.25);
    b.beginFill(BRASS);
    b.moveTo(-4, 0);
    b.curveTo(-13, 6, -13, 24);
    b.lineTo(-17, 31);
    b.lineTo(17, 31);
    b.lineTo(13, 24);
    b.curveTo(13, 6, 4, 0);
    b.endFill();
    b.beginFill(0x7a5a1c);
    b.drawCircle(0, 33, 3);
    b.endFill();
    this.addChild(this.bell);
  }

  update(bell, time) {
    this.x = bell.x;
    this.bell.rotation = bell.rider >= 0 ? Math.sin(time / 140) * 0.12 * DEG : 0;
  }
}

// --- Characters -----------------------------------------------------------------

class ActorView extends Sprite {
  constructor(seat, team, keeper) {
    super();
    this.seat = seat;
    this.team = team;
    this.keeper = keeper;
    this.form = null;

    this.marker = new Shape();
    this.marker.graphics.beginFill(WHITE);
    this.marker.graphics.moveTo(-5, -7);
    this.marker.graphics.lineTo(5, -7);
    this.marker.graphics.lineTo(0, 0);
    this.marker.graphics.endFill();
    this.tag = label(9, WHITE);
    this.tag.alpha = 0.85;

    // Everything that flips with the facing direction lives in `pose`.
    this.pose = new Sprite();
    this.wings = [new Shape(), new Shape()];
    this.body = new Shape();
    this.swift = new Shape();
    this.blade = new Shape();
    this.thrust = new Shape();
    this.carry = sparkShape(3.2);
    this.ring = new Shape();
    this._ringProgress = 0;
    for (const part of [...this.wings, this.body, this.swift, this.blade, this.thrust, this.carry, this.ring]) {
      this.pose.addChild(part);
    }
    this.addChild(this.pose);
    this.addChild(this.marker);
    this.addChild(this.tag);
  }

  /** Redraw the parts whose shape depends on the form (sprite, vanguard, keeper). */
  setForm(form) {
    if (form === this.form) return;
    this.form = form;
    const { w, h } = SIZES[form];
    const flier = form !== 'sprite';
    this.w = w;
    this.h = h;

    const g = this.body.graphics;
    g.clear();
    g.beginFill(TEAM_COLORS[this.team]);
    g.moveTo(-w / 2, 0);
    g.lineTo(-w / 2, -h * 0.55);
    g.curveTo(-w / 2, -h, 0, -h);
    g.curveTo(w / 2, -h, w / 2, -h * 0.55);
    g.lineTo(w / 2, 0);
    g.curveTo(w / 4, -4, 0, 0);
    g.curveTo(-w / 4, -4, -w / 2, 0);
    g.endFill();
    g.beginFill(INK);
    g.drawRoundRect(-w * 0.22, -h * 0.74, w * 0.66, h * 0.3, 8, 8);
    g.endFill();
    g.beginFill(SPARK);
    g.drawRect(w * 0.02, -h * 0.64, 2, 3);
    g.drawRect(w * 0.24, -h * 0.64, 2, 3);
    if (this.keeper) {
      // Crown of three flames.
      for (const [dx, s] of [[-6, 6], [0, 9], [6, 6]]) {
        g.moveTo(dx - 3, -h + 2);
        g.lineTo(dx, -h - s);
        g.lineTo(dx + 3, -h + 2);
      }
    }
    g.endFill();

    this.wings.forEach((wing, i) => {
      const side = i ? 1 : -1;
      wing.visible = flier;
      wing.x = side * w * 0.3;
      wing.y = -h * 0.55;
      wing.scaleX = side;
      wing.alpha = 0.75;
      const wg = wing.graphics;
      wg.clear();
      wg.beginFill(this.keeper ? 0xfff3d6 : 0xdfe6ff);
      wg.moveTo(0, -h * 0.07);
      wg.curveTo(w * 0.6 + 6, -h * 0.35, w * 0.4 + 8, h * 0.1);
      wg.curveTo(w * 0.3, h * 0.15, 0, h * 0.13);
      wg.endFill();
    });

    const sg = this.swift.graphics;
    sg.clear();
    sg.lineStyle(1.5, 0xa8f0c6);
    for (const dy of [-3, -8]) {
      sg.moveTo(-w / 2 - 2, dy);
      sg.lineTo(-w / 2 - 8, dy);
    }

    // Blade: held upright, thrust forward while attacking.
    const bg = this.blade.graphics;
    bg.clear();
    bg.lineStyle(2.5, 0xf4f6ff);
    bg.moveTo(w * 0.45, -h * 0.3);
    bg.lineTo(w * 0.7, -h * 0.95);
    const tg = this.thrust.graphics;
    const reach = TUNING.attackReach;
    tg.clear();
    tg.lineStyle(2.5, 0xf4f6ff);
    tg.moveTo(w * 0.3, -h * 0.4);
    tg.lineTo(w / 2 + reach, -h * 0.45);
    tg.lineStyle(2, WHITE, 0.5);
    tg.moveTo(w * 0.3 + (reach + 4) * Math.cos(-0.7), -h * 0.45 + (reach + 4) * Math.sin(-0.7));
    tg.curveTo(w * 0.3 + (reach + 4) * 1.08, -h * 0.45,
      w * 0.3 + (reach + 4) * Math.cos(0.7), -h * 0.45 + (reach + 4) * Math.sin(0.7));

    this.carry.y = -h - 6;
    this.ring.y = -h - 8;
    this.marker.y = -h - 10;
  }

  update(a, time, name, isMe) {
    this.visible = a.alive;
    if (!a.alive) return;
    this.setForm(a.form);
    const flier = a.form !== 'sprite';
    const kneeling = a.kneel > 0;

    this.x = a.x;
    this.y = a.y;
    this.alpha = a.invuln && Math.floor(time / 90) % 2 ? 0.35 : 1;

    const bob = a.grounded && !kneeling ? 0 : Math.sin(time / 120 + a.id) * 1.2;
    this.pose.scaleX = a.face;
    this.pose.rotation = a.dive ? 0.5 * DEG * a.face : 0;
    this.pose.y = bob + (kneeling ? 3 : 0);

    if (flier) {
      const flap = a.grounded ? 0.2 : Math.sin(time / 45 + a.id * 2);
      this.wings[0].rotation = flap * 28;
      this.wings[1].rotation = -flap * 28;
    }
    this.swift.visible = a.swift;
    this.blade.visible = flier && !a.atk;
    this.thrust.visible = flier && !!a.atk;
    this.carry.visible = a.carry;

    this.ring.visible = kneeling;
    if (kneeling && a.kneel !== this._ringProgress) {
      this._ringProgress = a.kneel;
      const g = this.ring.graphics;
      const sweep = (a.kneel / TUNING.kneelTicks) * Math.PI * 2;
      g.clear();
      g.lineStyle(2.5, SPARK);
      g.moveTo(0, -8);
      for (let t = 0.2; t < sweep; t += 0.2) g.lineTo(Math.sin(t) * 8, -Math.cos(t) * 8);
      g.lineTo(Math.sin(sweep) * 8, -Math.cos(sweep) * 8);
    }

    this.marker.visible = isMe;
    this.tag.visible = !!name;
    if (name) {
      setText(this.tag, name, 0);
      this.tag.y = -this.h - (isMe ? 32 : 24);
    }
  }
}

// --- Particles ------------------------------------------------------------------

class ParticleLayer extends Sprite {
  constructor() {
    super();
    this.live = [];
    this.pool = [];
  }

  burst(x, y, color, count, speed = 2.2) {
    for (let i = 0; i < count; i++) {
      const p = this.pool.pop() ?? new Shape();
      p.graphics.clear();
      p.graphics.beginFill(color);
      p.graphics.drawRect(-1.5, -1.5, 3, 3);
      p.graphics.endFill();
      const angle = Math.random() * Math.PI * 2;
      const v = speed * (0.4 + Math.random());
      p.x = x;
      p.y = y;
      p.vx = Math.cos(angle) * v;
      p.vy = Math.sin(angle) * v - 0.6;
      p.life = 1;
      this.addChild(p);
      this.live.push(p);
    }
  }

  update(dt) {
    const k = dt / 16.7;
    for (let i = this.live.length - 1; i >= 0; i--) {
      const p = this.live[i];
      p.x += p.vx * k;
      p.y += p.vy * k;
      p.vy += 0.06 * k;
      p.life -= 0.022 * k;
      if (p.life <= 0) {
        this.removeChild(p);
        this.live.splice(i, 1);
        this.pool.push(p);
      } else {
        p.alpha = p.life;
      }
    }
  }
}

// --- HUD ------------------------------------------------------------------------

class Hud extends Sprite {
  constructor() {
    super();
    this.teams = [0, 1].map((team) => {
      const left = team === 0;
      const dir = left ? 1 : -1;
      const edge = left ? 14 : W - 14;
      const name = label(12, TEAM_COLORS[team]);
      name.y = 7;
      setText(name, TEAM_NAMES[team].toUpperCase(), edge, left ? 'left' : 'right');
      const count = label(12, SPARK);
      count.y = 7;
      const pips = [];
      for (let i = 0; i < KEEPER_LIVES; i++) {
        const pip = new Shape();
        pip.graphics.beginFill(TEAM_COLORS[team]);
        pip.graphics.moveTo(-4, 6);
        pip.graphics.lineTo(0, -6);
        pip.graphics.lineTo(4, 6);
        pip.graphics.endFill();
        pip.x = edge + dir * (62 + i * 13);
        pip.y = 15;
        this.addChild(pip);
        pips.push(pip);
      }
      this.addChild(name);
      this.addChild(count);
      return { count, pips, anchor: edge + dir * 104, align: left ? 'left' : 'right' };
    });
  }

  update(view) {
    this.teams.forEach((t, team) => {
      setText(t.count, `${view.lantern[team]}/${LANTERN_SLOTS}`, t.anchor, t.align);
      t.pips.forEach((pip, i) => (pip.alpha = i < view.lives[team] ? 1 : 0.2));
    });
  }
}

class Banner extends Sprite {
  constructor() {
    super();
    this.count = label(96, WHITE);
    this.count.alpha = 0.9;
    this.count.y = H / 2 - 62;
    this.addChild(this.count);

    this.result = new Sprite();
    this.result.x = W / 2;
    this.result.y = H / 2 - 5;
    this.result.graphics.beginFill(0x080916, 0.72);
    this.result.graphics.drawRect(-W / 2, -59, W, 118);
    this.result.graphics.endFill();
    this.titles = TEAM_NAMES.map((team, i) => {
      const tf = label(46, TEAM_COLORS[i]);
      setText(tf, `${team.toUpperCase()} WINS`, 0);
      tf.y = -50;
      this.result.addChild(tf);
      return tf;
    });
    this.reason = label(16, 0xe8eaff, false);
    this.reason.y = 14;
    this.result.addChild(this.reason);
    this.addChild(this.result);
    this._shown = null;
  }

  update(view) {
    const counting = view.phase === 'countdown';
    const over = view.phase === 'over' && view.winner >= 0;
    this.count.visible = counting;
    this.result.visible = over;

    if (counting) {
      const left = String(Math.max(1, Math.ceil((TUNING.countdownTicks - view.phaseTick) / 60)));
      if (left !== this.count.text) {
        // Each new number fades in.
        this.count.alpha = 0.2;
        Tweener.addTween(this.count, { alpha: 0.9, time: 0.35, transition: 'easeOutCubic' });
      }
      setText(this.count, left, W / 2);
    }
    if (over && this._shown !== view.winner) {
      this.titles.forEach((tf, i) => (tf.visible = i === view.winner));
      setText(this.reason, REASONS[view.reason] || '', 0);
      this.result.scaleY = 0.2;
      this.result.alpha = 0;
      Tweener.addTween(this.result, { scaleY: 1, alpha: 1, time: 0.5, transition: 'easeOutBack' });
    }
    this._shown = over ? view.winner : null;
  }
}

// --- The arena ------------------------------------------------------------------

export class ArenaView extends Sprite {
  constructor() {
    super();
    this.mouseEnabled = this.mouseChildren = false;
    this.addChild(buildBackdrop());

    const layer = (views) => views.map((v) => this.addChild(v) && v);
    this.shrines = layer(SHRINES.map((s) => new ShrineView(s)));
    this.piles = layer(PILES.map((p) => new PileView(p)));
    this.lanterns = layer([0, 1].map((team) => new LanternView(team)));
    this.bell = this.addChild(new BellView());
    this.actors = null;
    this.actorLayer = this.addChild(new Sprite());
    this.particles = this.addChild(new ParticleLayer());
    this.hud = this.addChild(new Hud());
    this.banner = this.addChild(new Banner());
  }

  /**
   * Sync the display list with the game.
   * @param view  simulation state (host) or an unpacked snapshot (client)
   * @param opts  { time, dt, mySeat, labels: string|null per seat, attract }
   */
  update(view, { time, dt, mySeat, labels, attract }) {
    this.actors ??= view.actors.map((a) => this.actorLayer.addChild(new ActorView(a.id, a.team, a.keeper)));

    this.shrines.forEach((s, i) => s.update(view.shrines[i], view.shrineOwner[i]));
    this.piles.forEach((p, i) => p.update(view.piles[i]));
    this.lanterns.forEach((l, team) => l.update(view.lantern[team], time));
    this.bell.update(view.bell, time);
    view.actors.forEach((a) => {
      this.actors[a.id].update(a, time, labels[a.id], a.id === mySeat && !attract);
    });
    this.particles.update(dt);

    this.hud.visible = this.banner.visible = !attract;
    if (!attract) {
      this.hud.update(view);
      this.banner.update(view);
    }
  }

  /** Turn simulation events into particle effects. */
  spawnEffects(events, view) {
    const p = this.particles;
    for (const ev of events) {
      const a = ev.id >= 0 ? view.actors[ev.id] : null;
      const team = a ? a.team : 0;
      if (ev.e === 'kill') p.burst(ev.x, ev.y - 10, TEAM_COLORS[team], 18, 3);
      else if (ev.e === 'deposit') p.burst(LANTERNS[ev.team].x, LANTERNS[ev.team].y - 30, SPARK, 10);
      else if (ev.e === 'pickup') p.burst(ev.x, ev.y - 20, SPARK, 4, 1.2);
      else if (ev.e === 'upgrade') p.burst(ev.x, ev.y - 14, WHITE, 22, 2.6);
      else if (ev.e === 'claim') p.burst(ev.x, ev.y - 14, TEAM_COLORS[ev.team], 14, 2.4);
      else if (ev.e === 'clash') p.burst(ev.x, ev.y - 14, WHITE, 8, 3.2);
      else if (ev.e === 'respawn') p.burst(ev.x, ev.y - 10, TEAM_COLORS[team], 8, 1.4);
      else if (ev.e === 'win') {
        for (let i = 0; i < 6; i++) {
          p.burst(120 + Math.random() * (W - 240), 120 + Math.random() * 200, TEAM_COLORS[ev.team], 24, 3.4);
        }
      }
    }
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
