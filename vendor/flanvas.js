/**
 * Flanvas - an ActionScript 3 style display list for the HTML5 canvas.
 *
 * Copyright (c) 2010-2026 Jackson Rollins and contributors
 *
 * Permission is hereby granted, free of charge, to any person
 * obtaining a copy of this software and associated documentation
 * files (the "Software"), to deal in the Software without
 * restriction, including without limitation the rights to use,
 * copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the
 * Software is furnished to do so, subject to the following
 * conditions:
 *
 * The above copyright notice and this permission notice shall be
 * included in all copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
 * EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES
 * OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND
 * NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT
 * HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY,
 * WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING
 * FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR
 * OTHER DEALINGS IN THE SOFTWARE.
 *
 * Usage (classic script tag; everything is also on window.flanvas):
 *
 *   <canvas id="myCanvas" width="550" height="400"></canvas>
 *   <script src="src/flanvas.js"></script>
 *   <script>
 *     stage.canvas = document.getElementById('myCanvas');
 *     var box = new Sprite();
 *     box.graphics.beginFill(0xff0000);
 *     box.graphics.drawRect(0, 0, 50, 50);
 *     box.graphics.endFill();
 *     stage.addChild(box);
 *   </script>
 */
(function (global) {
'use strict';

const VERSION = '0.5.0';
const DEG = Math.PI / 180;

/* ------------------------------------------------------------------ */
/* utilities                                                           */
/* ------------------------------------------------------------------ */

const startTime = Date.now();
function getTimer() { return Date.now() - startTime; }

function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }

const NAMED_COLORS = {
	black: 0x000000, white: 0xffffff, red: 0xff0000, green: 0x008000, lime: 0x00ff00,
	blue: 0x0000ff, yellow: 0xffff00, cyan: 0x00ffff, aqua: 0x00ffff, magenta: 0xff00ff,
	fuchsia: 0xff00ff, gray: 0x808080, grey: 0x808080, silver: 0xc0c0c0, maroon: 0x800000,
	olive: 0x808000, navy: 0x000080, purple: 0x800080, teal: 0x008080, orange: 0xffa500,
	transparent: 0x000000
};

/**
 * Parses any color format Flanvas accepts into {r, g, b, a} (a is 0..1).
 *
 * Numbers are 0xRRGGBB. For the legacy canvas-style API (fillStyle/strokeStyle)
 * numbers above 0xFFFFFF are read as 0xRRGGBBAA, which is how the original
 * Flanvas treated them. Strings may be '#RGB', '#RRGGBB', '#RRGGBBAA',
 * 'rgb(r,g,b)', 'rgba(r,g,b,a)' or a basic color name.
 */
function parseColor(val, alpha, legacyRGBA) {
	const out = { r: 0, g: 0, b: 0, a: alpha === undefined ? 1 : +alpha };
	if (val === undefined || val === null || val === '') return out;
	if (typeof val === 'number' || (typeof val === 'string' && /^\s*(0x)?[0-9a-f]+\s*$/i.test(val) && /^\s*0x/i.test(val))) {
		let n = typeof val === 'number' ? val : parseInt(val, 16);
		if (legacyRGBA && n > 0xffffff) {
			out.r = (n >>> 24) & 255; out.g = (n >>> 16) & 255; out.b = (n >>> 8) & 255;
			out.a *= (n & 255) / 255;
		} else {
			out.r = (n >> 16) & 255; out.g = (n >> 8) & 255; out.b = n & 255;
		}
		return out;
	}
	let s = String(val).trim().replace(/['"]/g, '').toLowerCase();
	if (s === 'transparent') { out.a = 0; return out; }
	if (s in NAMED_COLORS) return parseColor(NAMED_COLORS[s], out.a);
	if (s[0] === '#') {
		s = s.slice(1);
		if (s.length === 3 || s.length === 4) s = s.split('').map(c => c + c).join('');
		out.r = parseInt(s.substr(0, 2), 16) || 0;
		out.g = parseInt(s.substr(2, 2), 16) || 0;
		out.b = parseInt(s.substr(4, 2), 16) || 0;
		if (s.length >= 8) out.a *= parseInt(s.substr(6, 2), 16) / 255;
		return out;
	}
	const m = s.match(/rgba?\s*\(([^)]*)\)/);
	if (m) {
		const p = m[1].split(',').map(x => parseFloat(x));
		out.r = p[0] || 0; out.g = p[1] || 0; out.b = p[2] || 0;
		if (p.length > 3 && !isNaN(p[3])) out.a *= p[3];
	}
	return out;
}

function cssColor(r, g, b, a) {
	return 'rgba(' + Math.round(clamp(r, 0, 255)) + ',' + Math.round(clamp(g, 0, 255)) + ',' +
		Math.round(clamp(b, 0, 255)) + ',' + clamp(a, 0, 1) + ')';
}

/** Converts a color to an rgba() string. Kept for backwards compatibility. */
function rgba(val) {
	const c = parseColor(val, 1, true);
	return cssColor(c.r, c.g, c.b, c.a);
}

let measureCtx = null;
function scratchContext() {
	if (!measureCtx) {
		const c = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(1, 1) : document.createElement('canvas');
		measureCtx = c.getContext('2d');
	}
	measureCtx.setTransform(1, 0, 0, 1, 0, 0);
	return measureCtx;
}

function createCanvas(w, h) {
	const c = document.createElement('canvas');
	c.width = Math.max(1, Math.ceil(w));
	c.height = Math.max(1, Math.ceil(h));
	return c;
}

let traceTarget = null;
function trace() {
	const args = Array.prototype.slice.call(arguments);
	console.log.apply(console, args);
	const div = traceTarget || (MainTimeline.instance && MainTimeline.instance.traceDiv);
	if (div) {
		const line = document.createElement('div');
		line.textContent = args.map(String).join(' ');
		div.appendChild(line);
	}
}

/* ------------------------------------------------------------------ */
/* geometry                                                            */
/* ------------------------------------------------------------------ */

class Point {
	constructor(x = 0, y = 0) { this.x = +x; this.y = +y; }
	get length() { return Math.sqrt(this.x * this.x + this.y * this.y); }
	add(p) { return new Point(this.x + p.x, this.y + p.y); }
	subtract(p) { return new Point(this.x - p.x, this.y - p.y); }
	clone() { return new Point(this.x, this.y); }
	equals(p) { return p && p.x === this.x && p.y === this.y; }
	offset(dx, dy) { this.x += dx; this.y += dy; }
	normalize(len = 1) { const l = this.length; if (l) { this.x *= len / l; this.y *= len / l; } }
	setTo(x, y) { this.x = x; this.y = y; }
	toString() { return '(x=' + this.x + ', y=' + this.y + ')'; }
	static distance(a, b) { return Math.sqrt((a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y)); }
	static interpolate(a, b, f) { return new Point(b.x + (a.x - b.x) * f, b.y + (a.y - b.y) * f); }
	static polar(len, angle) { return new Point(len * Math.cos(angle), len * Math.sin(angle)); }
}

class Rectangle {
	constructor(x = 0, y = 0, width = 0, height = 0) { this.x = +x; this.y = +y; this.width = +width; this.height = +height; }
	get left() { return this.x; }
	get top() { return this.y; }
	get right() { return this.x + this.width; }
	get bottom() { return this.y + this.height; }
	get topLeft() { return new Point(this.x, this.y); }
	get bottomRight() { return new Point(this.right, this.bottom); }
	get size() { return new Point(this.width, this.height); }
	clone() { return new Rectangle(this.x, this.y, this.width, this.height); }
	contains(x, y) { return x >= this.x && x < this.right && y >= this.y && y < this.bottom; }
	containsPoint(p) { return this.contains(p.x, p.y); }
	containsRect(r) { return r.x >= this.x && r.y >= this.y && r.right <= this.right && r.bottom <= this.bottom; }
	equals(r) { return r && r.x === this.x && r.y === this.y && r.width === this.width && r.height === this.height; }
	isEmpty() { return this.width <= 0 || this.height <= 0; }
	setEmpty() { this.x = this.y = this.width = this.height = 0; }
	setTo(x, y, w, h) { this.x = x; this.y = y; this.width = w; this.height = h; }
	inflate(dx, dy) { this.x -= dx; this.y -= dy; this.width += dx * 2; this.height += dy * 2; }
	offset(dx, dy) { this.x += dx; this.y += dy; }
	intersects(r) { return !this.intersection(r).isEmpty(); }
	intersection(r) {
		const x = Math.max(this.x, r.x), y = Math.max(this.y, r.y);
		const w = Math.min(this.right, r.right) - x, h = Math.min(this.bottom, r.bottom) - y;
		return w > 0 && h > 0 ? new Rectangle(x, y, w, h) : new Rectangle();
	}
	union(r) {
		if (this.isEmpty()) return r.clone();
		if (r.isEmpty()) return this.clone();
		const x = Math.min(this.x, r.x), y = Math.min(this.y, r.y);
		return new Rectangle(x, y, Math.max(this.right, r.right) - x, Math.max(this.bottom, r.bottom) - y);
	}
	toString() { return '(x=' + this.x + ', y=' + this.y + ', w=' + this.width + ', h=' + this.height + ')'; }
}

/** Mutable min/max accumulator used for bounds math. */
class Bounds {
	constructor() { this.minX = Infinity; this.minY = Infinity; this.maxX = -Infinity; this.maxY = -Infinity; }
	add(x, y) {
		if (x < this.minX) this.minX = x; if (x > this.maxX) this.maxX = x;
		if (y < this.minY) this.minY = y; if (y > this.maxY) this.maxY = y;
	}
	addRect(r, m) {
		if (!r || r.minX === Infinity) return;
		if (!m) { this.add(r.minX, r.minY); this.add(r.maxX, r.maxY); return; }
		const pts = [[r.minX, r.minY], [r.maxX, r.minY], [r.maxX, r.maxY], [r.minX, r.maxY]];
		for (const p of pts) this.add(m.a * p[0] + m.c * p[1] + m.tx, m.b * p[0] + m.d * p[1] + m.ty);
	}
	inflate(n) { if (this.minX !== Infinity) { this.minX -= n; this.minY -= n; this.maxX += n; this.maxY += n; } }
	get empty() { return this.minX === Infinity; }
	toRectangle() { return this.empty ? new Rectangle() : new Rectangle(this.minX, this.minY, this.maxX - this.minX, this.maxY - this.minY); }
}

class Matrix {
	constructor(a = 1, b = 0, c = 0, d = 1, tx = 0, ty = 0) { this.a = a; this.b = b; this.c = c; this.d = d; this.tx = tx; this.ty = ty; }
	clone() { return new Matrix(this.a, this.b, this.c, this.d, this.tx, this.ty); }
	copyFrom(m) { this.a = m.a; this.b = m.b; this.c = m.c; this.d = m.d; this.tx = m.tx; this.ty = m.ty; return this; }
	setTo(a, b, c, d, tx, ty) { this.a = a; this.b = b; this.c = c; this.d = d; this.tx = tx; this.ty = ty; return this; }
	identity() { return this.setTo(1, 0, 0, 1, 0, 0); }
	/** Applies m after this matrix (AS3 semantics). */
	concat(m) {
		const a = this.a * m.a + this.b * m.c, b = this.a * m.b + this.b * m.d;
		const c = this.c * m.a + this.d * m.c, d = this.c * m.b + this.d * m.d;
		const tx = this.tx * m.a + this.ty * m.c + m.tx, ty = this.tx * m.b + this.ty * m.d + m.ty;
		return this.setTo(a, b, c, d, tx, ty);
	}
	invert() {
		const det = this.a * this.d - this.b * this.c;
		if (!det) return this.setTo(0, 0, 0, 0, -this.tx, -this.ty);
		const a = this.d / det, b = -this.b / det, c = -this.c / det, d = this.a / det;
		const tx = -(a * this.tx + c * this.ty), ty = -(b * this.tx + d * this.ty);
		return this.setTo(a, b, c, d, tx, ty);
	}
	translate(dx, dy) { this.tx += dx; this.ty += dy; return this; }
	scale(sx, sy) { return this.concat(new Matrix(sx, 0, 0, sy, 0, 0)); }
	rotate(angle) { const c = Math.cos(angle), s = Math.sin(angle); return this.concat(new Matrix(c, s, -s, c, 0, 0)); }
	createBox(sx, sy, rotation = 0, tx = 0, ty = 0) {
		const c = Math.cos(rotation), s = Math.sin(rotation);
		return this.setTo(sx * c, sx * s, -sy * s, sy * c, tx, ty);
	}
	/** Gradient boxes map the 1638.4 x 1638.4 gradient square onto width x height. */
	createGradientBox(width, height, rotation = 0, tx = 0, ty = 0) {
		this.createBox(width / 1638.4, height / 1638.4, rotation, tx + width / 2, ty + height / 2);
		return this;
	}
	transformPoint(p) { return new Point(this.a * p.x + this.c * p.y + this.tx, this.b * p.x + this.d * p.y + this.ty); }
	deltaTransformPoint(p) { return new Point(this.a * p.x + this.c * p.y, this.b * p.x + this.d * p.y); }
	toDOMMatrix() { return new DOMMatrix([this.a, this.b, this.c, this.d, this.tx, this.ty]); }
	toString() { return '(a=' + this.a + ', b=' + this.b + ', c=' + this.c + ', d=' + this.d + ', tx=' + this.tx + ', ty=' + this.ty + ')'; }
}

class ColorTransform {
	constructor(redMultiplier = 1, greenMultiplier = 1, blueMultiplier = 1, alphaMultiplier = 1,
		redOffset = 0, greenOffset = 0, blueOffset = 0, alphaOffset = 0) {
		this.redMultiplier = redMultiplier; this.greenMultiplier = greenMultiplier;
		this.blueMultiplier = blueMultiplier; this.alphaMultiplier = alphaMultiplier;
		this.redOffset = redOffset; this.greenOffset = greenOffset;
		this.blueOffset = blueOffset; this.alphaOffset = alphaOffset;
	}
	/** Setting color tints everything to that solid color, like AS3. */
	get color() { return (this.redOffset << 16) | (this.greenOffset << 8) | this.blueOffset; }
	set color(val) {
		const c = parseColor(val);
		this.redMultiplier = this.greenMultiplier = this.blueMultiplier = 0;
		this.redOffset = c.r; this.greenOffset = c.g; this.blueOffset = c.b;
	}
	clone() {
		return new ColorTransform(this.redMultiplier, this.greenMultiplier, this.blueMultiplier, this.alphaMultiplier,
			this.redOffset, this.greenOffset, this.blueOffset, this.alphaOffset);
	}
	/** this = this applied after `second` (second is the inner/child transform). */
	concat(second) {
		this.redOffset += second.redOffset * this.redMultiplier;
		this.greenOffset += second.greenOffset * this.greenMultiplier;
		this.blueOffset += second.blueOffset * this.blueMultiplier;
		this.alphaOffset += second.alphaOffset * this.alphaMultiplier;
		this.redMultiplier *= second.redMultiplier;
		this.greenMultiplier *= second.greenMultiplier;
		this.blueMultiplier *= second.blueMultiplier;
		this.alphaMultiplier *= second.alphaMultiplier;
		return this;
	}
	get isIdentity() {
		return this.redMultiplier === 1 && this.greenMultiplier === 1 && this.blueMultiplier === 1 && this.alphaMultiplier === 1 &&
			!this.redOffset && !this.greenOffset && !this.blueOffset && !this.alphaOffset;
	}
	get tintsColor() {
		return this.redMultiplier !== 1 || this.greenMultiplier !== 1 || this.blueMultiplier !== 1 ||
			this.redOffset || this.greenOffset || this.blueOffset;
	}
	/** Applies to r,g,b in 0..255 and a in 0..1; returns a css color. */
	css(r, g, b, a) {
		return cssColor(r * this.redMultiplier + this.redOffset, g * this.greenMultiplier + this.greenOffset,
			b * this.blueMultiplier + this.blueOffset, a * this.alphaMultiplier + this.alphaOffset / 255);
	}
	toString() {
		return '(redMultiplier=' + this.redMultiplier + ', greenMultiplier=' + this.greenMultiplier + ', blueMultiplier=' +
			this.blueMultiplier + ', alphaMultiplier=' + this.alphaMultiplier + ', redOffset=' + this.redOffset +
			', greenOffset=' + this.greenOffset + ', blueOffset=' + this.blueOffset + ', alphaOffset=' + this.alphaOffset + ')';
	}
}
const IDENTITY_CT = new ColorTransform();

class Transform {
	constructor(displayObject) { this._displayObject = displayObject; }
	get matrix() { return this._displayObject._getMatrix().clone(); }
	set matrix(m) { this._displayObject._setMatrix(m); }
	get colorTransform() { return this._displayObject._colorTransform.clone(); }
	set colorTransform(ct) { this._displayObject._colorTransform = ct ? ct.clone() : new ColorTransform(); }
	get concatenatedMatrix() { return this._displayObject._getConcatenatedMatrix(); }
	get concatenatedColorTransform() {
		const chain = [];
		for (let o = this._displayObject; o; o = o.parent) chain.unshift(o);
		const ct = new ColorTransform();
		for (const o of chain) ct.concat(o._getLocalColorTransform());
		return ct;
	}
	get pixelBounds() { return this._displayObject.getBounds(this._displayObject.stage || this._displayObject); }
}

/* ------------------------------------------------------------------ */
/* events                                                              */
/* ------------------------------------------------------------------ */

class FEvent {
	constructor(type, bubbles = false, cancelable = false) {
		this.type = type;
		this.bubbles = !!bubbles;
		this.cancelable = !!cancelable;
		this.target = null;
		this.currentTarget = null;
		this.eventPhase = 0;
		this._stop = false;
		this._stopNow = false;
		this._defaultPrevented = false;
	}
	clone() { const e = Object.create(Object.getPrototypeOf(this)); Object.assign(e, this); e.target = e.currentTarget = null; e._stop = e._stopNow = false; return e; }
	stopPropagation() { this._stop = true; }
	stopImmediatePropagation() { this._stop = this._stopNow = true; }
	preventDefault() { if (this.cancelable) this._defaultPrevented = true; }
	isDefaultPrevented() { return this._defaultPrevented; }
	toString() { return '[Event type="' + this.type + '" bubbles=' + this.bubbles + ']'; }
}
Object.assign(FEvent, {
	ACTIVATE: 'activate', ADDED: 'added', ADDED_TO_STAGE: 'addedToStage', CANCEL: 'cancel', CHANGE: 'change',
	CLOSE: 'close', COMPLETE: 'complete', DEACTIVATE: 'deactivate', ENTER_FRAME: 'enterFrame', EXIT_FRAME: 'exitFrame',
	FRAME_CONSTRUCTED: 'frameConstructed', INIT: 'init', OPEN: 'open', REMOVED: 'removed',
	REMOVED_FROM_STAGE: 'removedFromStage', RENDER: 'render', RESIZE: 'resize', SCROLL: 'scroll', SELECT: 'select',
	UNLOAD: 'unload', CAPTURING_PHASE: 1, AT_TARGET: 2, BUBBLING_PHASE: 3
});

class FMouseEvent extends FEvent {
	constructor(type, bubbles = true, cancelable = false, localX = NaN, localY = NaN, relatedObject = null,
		ctrlKey = false, altKey = false, shiftKey = false, buttonDown = false, delta = 0) {
		super(type, bubbles, cancelable);
		this.localX = localX; this.localY = localY; this.relatedObject = relatedObject;
		this.ctrlKey = ctrlKey; this.altKey = altKey; this.shiftKey = shiftKey;
		this.buttonDown = buttonDown; this.delta = delta;
		this.stageX = NaN; this.stageY = NaN;
		this.commandKey = false; this.controlKey = ctrlKey;
	}
}
Object.assign(FMouseEvent, {
	CLICK: 'click', DOUBLE_CLICK: 'doubleClick', MOUSE_DOWN: 'mouseDown', MOUSE_MOVE: 'mouseMove',
	MOUSE_OUT: 'mouseOut', MOUSE_OVER: 'mouseOver', MOUSE_UP: 'mouseUp', MOUSE_WHEEL: 'mouseWheel',
	ROLL_OUT: 'rollOut', ROLL_OVER: 'rollOver', RIGHT_CLICK: 'rightClick', RIGHT_MOUSE_DOWN: 'rightMouseDown',
	RIGHT_MOUSE_UP: 'rightMouseUp', MIDDLE_CLICK: 'middleClick', MIDDLE_MOUSE_DOWN: 'middleMouseDown',
	MIDDLE_MOUSE_UP: 'middleMouseUp', RELEASE_OUTSIDE: 'releaseOutside'
});

class FKeyboardEvent extends FEvent {
	constructor(type, bubbles = true, cancelable = false, charCode = 0, keyCode = 0, keyLocation = 0,
		ctrlKey = false, altKey = false, shiftKey = false, controlKey = false, commandKey = false) {
		super(type, bubbles, cancelable);
		this.charCode = charCode; this.keyCode = keyCode; this.keyLocation = keyLocation;
		this.ctrlKey = ctrlKey; this.altKey = altKey; this.shiftKey = shiftKey;
		this.controlKey = controlKey; this.commandKey = commandKey;
		this.key = '';
	}
}
Object.assign(FKeyboardEvent, { KEY_DOWN: 'keyDown', KEY_UP: 'keyUp' });

class FFocusEvent extends FEvent {
	constructor(type, bubbles = true, cancelable = false, relatedObject = null) {
		super(type, bubbles, cancelable);
		this.relatedObject = relatedObject;
	}
}
Object.assign(FFocusEvent, { FOCUS_IN: 'focusIn', FOCUS_OUT: 'focusOut' });

class IOErrorEvent extends FEvent {
	constructor(type, bubbles = false, cancelable = false, text = '') { super(type, bubbles, cancelable); this.text = text; }
}
IOErrorEvent.IO_ERROR = 'ioError';

class ProgressEvent extends FEvent {
	constructor(type, bubbles = false, cancelable = false, bytesLoaded = 0, bytesTotal = 0) {
		super(type, bubbles, cancelable); this.bytesLoaded = bytesLoaded; this.bytesTotal = bytesTotal;
	}
}
ProgressEvent.PROGRESS = 'progress';

class TimerEvent extends FEvent {}
Object.assign(TimerEvent, { TIMER: 'timer', TIMER_COMPLETE: 'timerComplete' });

// Objects with ENTER_FRAME listeners. AS3 sends ENTER_FRAME to every
// display object, on the display list or not, so this is a plain registry.
const enterFrameRegistry = new Set();

class EventDispatcher {
	constructor() { this._listeners = null; }

	addEventListener(type, listener, useCapture = false, priority = 0) {
		if (!type) throw new ArgumentError('parameter type must be specified');
		if (!listener) throw new ArgumentError('parameter listener must be specified');
		if (!this._listeners) this._listeners = {};
		const list = this._listeners[type] || (this._listeners[type] = []);
		for (const l of list) if (l.listener === listener && l.useCapture === !!useCapture) return;
		list.push({ listener, useCapture: !!useCapture, priority: +priority || 0 });
		list.sort((a, b) => b.priority - a.priority);
		if (type === FEvent.ENTER_FRAME) enterFrameRegistry.add(this);
	}

	removeEventListener(type, listener, useCapture = false) {
		const list = this._listeners && this._listeners[type];
		if (!list) return;
		for (let i = 0; i < list.length; ++i) {
			if (list[i].listener === listener && list[i].useCapture === !!useCapture) { list.splice(i, 1); break; }
		}
		if (!list.length) {
			delete this._listeners[type];
			if (type === FEvent.ENTER_FRAME) enterFrameRegistry.delete(this);
		}
	}

	hasEventListener(type) { return !!(this._listeners && this._listeners[type]); }

	willTrigger(type) {
		for (let o = this; o; o = o.parent) if (o.hasEventListener(type)) return true;
		return false;
	}

	dispatchEvent(event) {
		if (typeof event === 'string') event = new FEvent(event);
		else if (!(event instanceof FEvent)) event = Object.assign(new FEvent(event.type, event.bubbles, event.cancelable), { detail: event.detail });
		else if (event.target) event = event.clone();
		event.target = this;

		const ancestors = [];
		for (let p = this.parent; p; p = p.parent) ancestors.push(p);

		event.eventPhase = FEvent.CAPTURING_PHASE;
		for (let i = ancestors.length - 1; i >= 0 && !event._stop; --i) ancestors[i]._invoke(event, true);
		event.eventPhase = FEvent.AT_TARGET;
		if (!event._stop) this._invoke(event, false);
		if (event.bubbles) {
			event.eventPhase = FEvent.BUBBLING_PHASE;
			for (let i = 0; i < ancestors.length && !event._stop; ++i) ancestors[i]._invoke(event, false);
		}
		return !event._defaultPrevented;
	}

	_invoke(event, capture) {
		const list = this._listeners && this._listeners[event.type];
		if (!list) return;
		for (const l of list.slice()) {
			if (l.useCapture !== capture) continue;
			event.currentTarget = this;
			const fn = l.listener;
			try {
				if (Array.isArray(fn)) fn[0][fn[1]].call(fn[0], event); // legacy [object, 'method'] listeners
				else fn.call(this, event);
			} catch (e) {
				console.error(e);
			}
			if (event._stopNow) break;
		}
	}

	toString() { return '[object ' + this.constructor.name + ']'; }
}

/* ------------------------------------------------------------------ */
/* errors                                                              */
/* ------------------------------------------------------------------ */

class ArgumentError extends Error { constructor(msg) { super(msg); this.name = 'ArgumentError'; } }
class RangeError_ extends Error { constructor(msg) { super(msg); this.name = 'RangeError'; } }

/* ------------------------------------------------------------------ */
/* filters                                                             */
/* ------------------------------------------------------------------ */

/*
 * Filters work on an offscreen layer holding the whole rendered object (see
 * DisplayObject._renderFiltered), like Flash. Filter sizes are in stage pixels and do not
 * grow when the object is scaled. Blur amounts follow Flash's box blur: `quality` passes
 * of width blurX make a blur of about blurX * sqrt(quality / 12) standard deviation.
 */
class BitmapFilter {
	clone() { return Object.assign(Object.create(Object.getPrototypeOf(this)), this); }
	_margin(scale) { return 0; }
	_filter(src, scale) { return src; }
}

function blurSigma(bx, by, quality) { return (bx + by) / 2 * Math.sqrt(Math.max(1, quality || 1) / 12); }

function layerCanvas(w, h) {
	const c = typeof document !== 'undefined' ? document.createElement('canvas') : new OffscreenCanvas(w, h);
	c.width = w; c.height = h;
	return c;
}

/** Drop shadow and glow: a blurred, offset, colored copy of the layer's alpha. */
function shadowFilter(src, f, scale, dx, dy) {
	const w = src.width, h = src.height;
	let shape = src;
	if (f.inner) {
		// an inner shadow is the shadow of everything outside the object
		shape = layerCanvas(w, h);
		const s = shape.getContext('2d');
		s.fillRect(0, 0, w, h);
		s.globalCompositeOperation = 'destination-out';
		s.drawImage(src, 0, 0);
	}
	const c = parseColor(f.color);
	const sh = layerCanvas(w, h);
	const sc = sh.getContext('2d');
	// draw the shape out of view and let only its shadow fall on the canvas
	const far = w + 100;
	sc.shadowColor = cssColor(c.r, c.g, c.b, 1);
	sc.shadowBlur = 2 * blurSigma(f.blurX, f.blurY, f.quality) * scale;
	sc.shadowOffsetX = dx * scale + far;
	sc.shadowOffsetY = dy * scale;
	sc.drawImage(shape, -far, 0);
	sc.shadowColor = 'transparent';
	if (f.strength !== 1 && w * h) {
		const img = sc.getImageData(0, 0, w, h), d = img.data, k = Math.max(0, f.strength);
		for (let i = 3; i < d.length; i += 4) d[i] = Math.min(255, d[i] * k);
		sc.putImageData(img, 0, 0);
	}
	if (f.inner) { sc.globalCompositeOperation = 'destination-in'; sc.drawImage(src, 0, 0); }

	const out = layerCanvas(w, h);
	const o = out.getContext('2d');
	const showObject = !f.knockout && !f.hideObject;
	if (f.inner) {
		if (showObject) o.drawImage(src, 0, 0);
		o.globalAlpha = f.alpha;
		o.globalCompositeOperation = showObject ? 'source-atop' : 'source-over';
		o.drawImage(sh, 0, 0);
	} else {
		o.globalAlpha = f.alpha;
		o.drawImage(sh, 0, 0);
		o.globalAlpha = 1;
		if (f.knockout) { o.globalCompositeOperation = 'destination-out'; o.drawImage(src, 0, 0); }
		else if (showObject) o.drawImage(src, 0, 0);
	}
	return out;
}

class DropShadowFilter extends BitmapFilter {
	/**
	 * AS3 signature: (distance, angle, color, alpha, blurX, blurY, strength, quality, inner, knockout, hideObject).
	 * The original Flanvas signature (color, blur, offsetX, offsetY) is still accepted when the
	 * first argument is a color string.
	 */
	constructor(distance = 4, angle = 45, color = 0, alpha = 1, blurX = 4, blurY = 4, strength = 1, quality = 1, inner = false, knockout = false, hideObject = false) {
		super();
		if (typeof distance === 'string') {
			const c = parseColor(distance);
			const blur = arguments.length > 1 ? +angle : 2;
			const ox = arguments.length > 2 ? +color : 5, oy = arguments.length > 3 ? +alpha : 5;
			this.color = (c.r << 16) | (c.g << 8) | c.b; this.alpha = c.a;
			this.blurX = this.blurY = blur;
			this.distance = Math.sqrt(ox * ox + oy * oy);
			this.angle = Math.atan2(oy, ox) / DEG;
		} else {
			Object.assign(this, { distance, angle, color, alpha, blurX, blurY });
		}
		Object.assign(this, { strength, quality, inner, knockout, hideObject });
	}
	_margin(scale) { return (3 * blurSigma(this.blurX, this.blurY, this.quality) + this.distance) * scale; }
	_filter(src, scale) {
		return shadowFilter(src, this, scale, Math.cos(this.angle * DEG) * this.distance, Math.sin(this.angle * DEG) * this.distance);
	}
}

class GlowFilter extends BitmapFilter {
	constructor(color = 0xff0000, alpha = 1, blurX = 6, blurY = 6, strength = 2, quality = 1, inner = false, knockout = false) {
		super();
		Object.assign(this, { color, alpha, blurX, blurY, strength, quality, inner, knockout });
	}
	_margin(scale) { return 3 * blurSigma(this.blurX, this.blurY, this.quality) * scale; }
	_filter(src, scale) { return shadowFilter(src, this, scale, 0, 0); }
}

class BlurFilter extends BitmapFilter {
	constructor(blurX = 4, blurY = 4, quality = 1) { super(); Object.assign(this, { blurX, blurY, quality }); }
	_margin(scale) { return 3 * blurSigma(this.blurX, this.blurY, this.quality) * scale; }
	_filter(src, scale) {
		const sigma = blurSigma(this.blurX, this.blurY, this.quality) * scale;
		if (sigma <= 0) return src;
		const out = layerCanvas(src.width, src.height);
		const o = out.getContext('2d');
		if (!('filter' in o)) return src; // no canvas filter support (older Safari)
		o.filter = 'blur(' + sigma + 'px)';
		o.drawImage(src, 0, 0);
		return out;
	}
}

/** AS3 ColorMatrixFilter: a 4x5 matrix applied to straight (not premultiplied) RGBA. */
class ColorMatrixFilter extends BitmapFilter {
	constructor(matrix = null) {
		super();
		this.matrix = matrix || [1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0];
	}
	_filter(src) {
		const w = src.width, h = src.height;
		if (!w || !h) return src;
		const out = layerCanvas(w, h);
		const o = out.getContext('2d');
		o.drawImage(src, 0, 0);
		const img = o.getImageData(0, 0, w, h), d = img.data, m = this.matrix;
		for (let i = 0; i < d.length; i += 4) {
			const r = d[i], g = d[i + 1], b = d[i + 2], a = d[i + 3];
			d[i] = m[0] * r + m[1] * g + m[2] * b + m[3] * a + m[4];
			d[i + 1] = m[5] * r + m[6] * g + m[7] * b + m[8] * a + m[9];
			d[i + 2] = m[10] * r + m[11] * g + m[12] * b + m[13] * a + m[14];
			d[i + 3] = m[15] * r + m[16] * g + m[17] * b + m[18] * a + m[19];
		}
		o.putImageData(img, 0, 0);
		return out;
	}
}

/* ------------------------------------------------------------------ */
/* drawing constants                                                   */
/* ------------------------------------------------------------------ */

const CapStyle = { NONE: 'butt', BUTT: 'butt', ROUND: 'round', SQUARE: 'square' };
const JointStyle = { MITER: 'miter', ROUND: 'round', BEVEL: 'bevel' };
const LineCap = { BUTT: 'butt', ROUND: 'round', SQUARE: 'square' };
const LineJoin = { MITER: 'miter', ROUND: 'round', BEVEL: 'bevel' };
const LineScaleMode = { NORMAL: 'normal', NONE: 'none', VERTICAL: 'vertical', HORIZONTAL: 'horizontal' };
const GradientType = { LINEAR: 'linear', RADIAL: 'radial' };
const SpreadMethod = { PAD: 'pad', REFLECT: 'reflect', REPEAT: 'repeat' };
const InterpolationMethod = { RGB: 'rgb', LINEAR_RGB: 'linearRGB' };
const GraphicsPathCommand = { NO_OP: 0, MOVE_TO: 1, LINE_TO: 2, CURVE_TO: 3, WIDE_MOVE_TO: 4, WIDE_LINE_TO: 5, CUBIC_CURVE_TO: 6 };
const BlendMode = {
	NORMAL: 'normal', LAYER: 'layer', MULTIPLY: 'multiply', SCREEN: 'screen', LIGHTEN: 'lighten', DARKEN: 'darken',
	DIFFERENCE: 'difference', ADD: 'add', SUBTRACT: 'subtract', INVERT: 'invert', ALPHA: 'alpha', ERASE: 'erase',
	OVERLAY: 'overlay', HARDLIGHT: 'hardlight'
};
const BLEND_TO_COMPOSITE = {
	multiply: 'multiply', screen: 'screen', lighten: 'lighten', darken: 'darken', difference: 'difference',
	add: 'lighter', overlay: 'overlay', hardlight: 'hard-light', erase: 'destination-out'
};
const HALF_GRADIENT = 819.2; // half of the 1638.4px gradient square

/* ------------------------------------------------------------------ */
/* Graphics                                                            */
/* ------------------------------------------------------------------ */

/**
 * Fill/line style objects used internally:
 *   {type:'solid', r, g, b, a}
 *   {type:'linear'|'radial', stops:[[ratio0..1, r, g, b, a]], matrix:Matrix, spread, focal}
 *   {type:'bitmap', source:BitmapData|canvas|image, matrix:Matrix|null, repeat, smooth}
 * Line styles: {width, fill:<fill style>, caps, joints, miterLimit, scaleMode}
 */
function solidStyle(color, alpha, legacy) {
	const c = parseColor(color, alpha === undefined ? 1 : alpha, legacy);
	return { type: 'solid', r: c.r, g: c.g, b: c.b, a: c.a };
}

function gradientStyle(type, colors, alphas, ratios, matrix, spreadMethod, interpolationMethod, focalPointRatio) {
	if (!colors || !colors.length) throw new ArgumentError('colors must be an array of colors, eg [0xff0000, 0x0000ff]');
	const stops = [];
	for (let i = 0; i < colors.length; ++i) {
		const c = parseColor(colors[i]);
		const a = alphas && alphas[i] !== undefined ? +alphas[i] : 1;
		const r = ratios && ratios[i] !== undefined ? ratios[i] / 255 : (colors.length > 1 ? i / (colors.length - 1) : 0);
		stops.push([clamp(r, 0, 1), c.r, c.g, c.b, a]);
	}
	return {
		type: type === GradientType.RADIAL ? 'radial' : 'linear', stops,
		matrix: matrix ? matrix.clone() : new Matrix().createGradientBox(100, 100),
		spread: spreadMethod || SpreadMethod.PAD, interp: interpolationMethod || 'rgb', focal: +focalPointRatio || 0
	};
}

class GraphicsItem {
	constructor(cmds, fill, line) {
		this.cmds = cmds; this.fill = fill; this.line = line;
		this.d = null;           // optional SVG path data (used by the SWF converter)
		this._path = null; this._bounds = null; this._fillPaths = null;
		this.rule = 'evenodd';
	}
	get path() {
		if (!this._path) {
			if (this.d !== null) this._path = new Path2D(this.d);
			else {
				const p = new Path2D();
				for (const c of this.cmds) {
					switch (c[0]) {
						case 'M': p.moveTo(c[1], c[2]); break;
						case 'L': p.lineTo(c[1], c[2]); break;
						case 'Q': p.quadraticCurveTo(c[1], c[2], c[3], c[4]); break;
						case 'C': p.bezierCurveTo(c[1], c[2], c[3], c[4], c[5], c[6]); break;
						case 'A': p.arc(c[1], c[2], c[3], c[4], c[5], c[6]); break;
						case 'E': p.ellipse(c[1], c[2], c[3], c[4], 0, 0, Math.PI * 2); break;
						case 'R': p.rect(c[1], c[2], c[3], c[4]); break;
						case 'RR':
							if (p.roundRect) p.roundRect(c[1], c[2], c[3], c[4], [{ x: c[5], y: c[6] }]);
							else p.rect(c[1], c[2], c[3], c[4]);
							break;
						case 'Z': p.closePath(); break;
					}
				}
				this._path = p;
			}
		}
		return this._path;
	}
	get bounds() {
		if (!this._bounds) {
			const b = new Bounds();
			for (const c of this.cmds) {
				switch (c[0]) {
					case 'M': case 'L': b.add(c[1], c[2]); break;
					case 'Q': b.add(c[1], c[2]); b.add(c[3], c[4]); break;
					case 'C': b.add(c[1], c[2]); b.add(c[3], c[4]); b.add(c[5], c[6]); break;
					case 'A': b.add(c[1] - c[3], c[2] - c[3]); b.add(c[1] + c[3], c[2] + c[3]); break;
					case 'E': b.add(c[1] - c[3], c[2] - c[4]); b.add(c[1] + c[3], c[2] + c[4]); break;
					case 'R': case 'RR': b.add(c[1], c[2]); b.add(c[1] + c[3], c[2] + c[4]); break;
				}
			}
			if (this.line) b.inflate(Math.max(this.line.width, 1) / 2);
			this._bounds = b;
		}
		return this._bounds;
	}
}

class Graphics {
	constructor(owner) {
		this._owner = owner || null;
		this.clear();
	}

	get displayObject() { return this._owner; }
	set displayObject(o) { this._owner = o; }
	/** Retained draw items. Mostly useful for debugging. */
	get data() { return this._items; }

	clear() {
		this._items = [];
		this._cmds = [];
		this._fill = null;
		this._line = null;
		this._lastCmds = null;
		this._penX = this._penY = 0;
		this._explicitBounds = null;
		this._changed();
	}

	_changed() { this._boundsCache = null; }

	/** Ends the pending path, keeping it as a draw item with the current fill and line. */
	_flush() {
		if (this._cmds.length && (this._fill || this._line) && this._hasDrawing(this._cmds)) {
			this._items.push(new GraphicsItem(this._cmds, this._fill, this._line));
		}
		if (this._cmds.length) this._lastCmds = this._cmds;
		this._cmds = [];
		this._changed();
	}
	_hasDrawing(cmds) { for (const c of cmds) if (c[0] !== 'M' && c[0] !== 'Z') return true; return false; }
	_push(cmd) { this._cmds.push(cmd); this._changed(); }
	_ensureLine() { if (!this._line) this._line = { width: 1, fill: solidStyle(0), caps: 'round', joints: 'round', miterLimit: 3, scaleMode: 'normal' }; }

	/* --- AS3 drawing API --- */

	beginFill(color = 0, alpha = 1) {
		this._flush();
		this._fill = solidStyle(color, alpha);
		this._push(['M', this._penX, this._penY]);
	}
	beginGradientFill(type, colors, alphas, ratios, matrix = null, spreadMethod = 'pad', interpolationMethod = 'rgb', focalPointRatio = 0) {
		this._flush();
		this._fill = gradientStyle(type, colors, alphas, ratios, matrix, spreadMethod, interpolationMethod, focalPointRatio);
		this._push(['M', this._penX, this._penY]);
	}
	beginBitmapFill(bitmapData, matrix = null, repeat = true, smooth = false) {
		this._flush();
		this._fill = { type: 'bitmap', source: bitmapData, matrix: matrix ? matrix.clone() : null, repeat, smooth };
		this._push(['M', this._penX, this._penY]);
	}
	endFill() {
		this._flush();
		this._fill = null;
	}
	lineStyle(thickness, color = 0, alpha = 1, pixelHinting = false, scaleMode = 'normal', caps = null, joints = null, miterLimit = 3) {
		this._flush();
		if (thickness === undefined || thickness === null || isNaN(thickness)) { this._line = null; return; }
		if (thickness < 0) throw new ArgumentError('thickness cannot be a negative Number');
		// The original Flanvas signature was (thickness, color, alpha, scaleMode, caps, joints, miterLimit).
		if (typeof scaleMode === 'string' && (scaleMode in { butt: 1, round: 1, square: 1 })) { miterLimit = joints || 3; joints = caps; caps = scaleMode; scaleMode = 'normal'; }
		this._line = {
			width: +thickness, fill: solidStyle(color, alpha), caps: caps || 'round', joints: joints || 'round',
			miterLimit: +miterLimit || 3, scaleMode: scaleMode || 'normal'
		};
		this._push(['M', this._penX, this._penY]);
	}
	lineGradientStyle(type, colors, alphas, ratios, matrix = null, spreadMethod = 'pad', interpolationMethod = 'rgb', focalPointRatio = 0) {
		this._ensureLine();
		this._flush();
		this._line = Object.assign({}, this._line, { fill: gradientStyle(type, colors, alphas, ratios, matrix, spreadMethod, interpolationMethod, focalPointRatio) });
	}
	lineBitmapStyle(bitmapData, matrix = null, repeat = true, smooth = false) {
		this._ensureLine();
		this._flush();
		this._line = Object.assign({}, this._line, { fill: { type: 'bitmap', source: bitmapData, matrix: matrix ? matrix.clone() : null, repeat, smooth } });
	}
	moveTo(x, y) {
		if (isNaN(x) || isNaN(y)) throw new ArgumentError('moveTo requires numeric x and y');
		this._push(['M', +x, +y]); this._penX = +x; this._penY = +y;
	}
	lineTo(x, y) {
		if (isNaN(x) || isNaN(y)) throw new ArgumentError('lineTo requires numeric x and y');
		if (!this._cmds.length) this._push(['M', this._penX, this._penY]);
		this._push(['L', +x, +y]); this._penX = +x; this._penY = +y;
	}
	curveTo(controlX, controlY, anchorX, anchorY) {
		if (!this._cmds.length) this._push(['M', this._penX, this._penY]);
		this._push(['Q', +controlX, +controlY, +anchorX, +anchorY]); this._penX = +anchorX; this._penY = +anchorY;
	}
	cubicCurveTo(c1x, c1y, c2x, c2y, x, y) {
		if (!this._cmds.length) this._push(['M', this._penX, this._penY]);
		this._push(['C', +c1x, +c1y, +c2x, +c2y, +x, +y]); this._penX = +x; this._penY = +y;
	}
	drawRect(x, y, width, height) {
		if ([x, y, width, height].some(isNaN)) throw new ArgumentError('drawRect requires numeric arguments');
		this._push(['M', +x, +y]);
		this._push(['L', +x + +width, +y]);
		this._push(['L', +x + +width, +y + +height]);
		this._push(['L', +x, +y + +height]);
		this._push(['Z']);
		this._penX = +x; this._penY = +y;
	}
	drawRoundRect(x, y, width, height, ellipseWidth, ellipseHeight) {
		const rx = Math.min(Math.abs(width) / 2, (ellipseWidth || 0) / 2);
		const ry = Math.min(Math.abs(height) / 2, (ellipseHeight === undefined || isNaN(ellipseHeight) ? ellipseWidth || 0 : ellipseHeight) / 2);
		this._push(['M', +x + rx, +y]);
		this._push(['RR', +x, +y, +width, +height, rx, ry]);
		this._penX = +x; this._penY = +y;
	}
	drawCircle(x, y, radius) {
		if ([x, y, radius].some(isNaN)) throw new ArgumentError('drawCircle requires numeric arguments');
		this._push(['M', +x + +radius, +y]);
		this._push(['A', +x, +y, Math.abs(radius), 0, Math.PI * 2, false]);
		this._push(['Z']);
		this._penX = +x; this._penY = +y;
	}
	drawEllipse(x, y, width, height) {
		if ([x, y, width, height].some(isNaN)) throw new ArgumentError('drawEllipse requires numeric arguments');
		const rx = Math.abs(width) / 2, ry = Math.abs(height) / 2;
		this._push(['M', +x + width, +y + ry]);
		this._push(['E', +x + width / 2, +y + height / 2, rx, ry]);
		this._push(['Z']);
		this._penX = +x; this._penY = +y;
	}
	drawPath(commands, data, winding = 'evenOdd') {
		let i = 0;
		for (const cmd of commands) {
			switch (cmd) {
				case 1: case 4: if (cmd === 4) i += 2; this.moveTo(data[i++], data[i++]); break;
				case 2: case 5: if (cmd === 5) i += 2; this.lineTo(data[i++], data[i++]); break;
				case 3: this.curveTo(data[i++], data[i++], data[i++], data[i++]); break;
				case 6: this.cubicCurveTo(data[i++], data[i++], data[i++], data[i++], data[i++], data[i++]); break;
			}
		}
	}
	copyFrom(g) {
		this.clear();
		this._items = g._items.slice();
		this._cmds = g._cmds.slice();
		this._fill = g._fill; this._line = g._line;
		this._explicitBounds = g._explicitBounds;
	}

	/* --- canvas-style API kept from the original Flanvas --- */

	fillStyle(val) {
		if (val === undefined || val === null) val = 0;
		this._flush();
		this._fill = solidStyle(val, 1, true);
		return val;
	}
	strokeStyle(val) {
		if (val === undefined) return val;
		this._ensureLine();
		this._line = Object.assign({}, this._line, { fill: solidStyle(val, 1, true) });
		return val;
	}
	lineWidth(val = 1) { this._ensureLine(); this._line = Object.assign({}, this._line, { width: +val }); }
	lineCap(val) { this._ensureLine(); this._line = Object.assign({}, this._line, { caps: val }); }
	lineJoin(val) { this._ensureLine(); this._line = Object.assign({}, this._line, { joints: val }); }
	miterLimit(val) { this._ensureLine(); this._line = Object.assign({}, this._line, { miterLimit: +val }); }
	beginPath() { this._flush(); }
	closePath() { if (this._cmds.length) this._push(['Z']); }
	/** Fills the current path with the current fill style (canvas-style). */
	fill() {
		const cmds = this._cmds.length ? this._cmds : this._lastCmds;
		if (cmds && this._fill && this._hasDrawing(cmds)) this._items.push(new GraphicsItem(cmds, this._fill, null));
		this._lastCmds = cmds; this._cmds = []; this._changed();
	}
	/** Strokes the current path with the current line style (canvas-style). */
	stroke() {
		this._ensureLine();
		const cmds = this._cmds.length ? this._cmds : this._lastCmds;
		if (cmds && this._hasDrawing(cmds)) this._items.push(new GraphicsItem(cmds, null, this._line));
		this._lastCmds = cmds; this._cmds = []; this._changed();
	}
	arc(x, y, radius, startAngle = 0, endAngle = Math.PI * 2, anticlockwise = false) {
		this._push(['A', +x, +y, +radius, +startAngle, +endAngle, !!anticlockwise]);
		this._penX = x + Math.cos(endAngle) * radius; this._penY = y + Math.sin(endAngle) * radius;
	}
	bezierCurveTo(c1x, c1y, c2x, c2y, x, y) { this.cubicCurveTo(c1x, c1y, c2x, c2y, x, y); }
	quadraticCurveTo(cx, cy, x, y) { this.curveTo(cx, cy, x, y); }
	strokeRect(x, y, x2, y2) { this.beginPath(); this.drawRect(x, y, x2 - x, y2 - y); this.stroke(); }
	fillRect(x, y, w, h) { this.beginPath(); this.drawRect(x, y, w, h); this.fill(); }

	/* --- used by the SWF converter --- */

	/** Adds a ready-made item described by SVG path data. Items can be shared between instances. */
	_addItems(items, bounds) {
		this._flush();
		for (const it of items) this._items.push(it);
		if (bounds) this._explicitBounds = bounds;
		this._changed();
	}

	/* --- rendering --- */

	_allItems() {
		if (this._cmds.length && (this._fill || this._line) && this._hasDrawing(this._cmds)) {
			const pending = this._pendingItem;
			if (pending && pending.cmds === this._cmds && pending.fill === this._fill && pending.line === this._line && pending._len === this._cmds.length) {
				return this._items.concat([pending]);
			}
			const it = new GraphicsItem(this._cmds, this._fill, this._line);
			it._len = this._cmds.length;
			this._pendingItem = it;
			return this._items.concat([it]);
		}
		return this._items;
	}

	_getBounds() {
		if (this._explicitBounds) return this._explicitBounds;
		if (!this._boundsCache) {
			const b = new Bounds();
			for (const it of this._allItems()) b.addRect(it.bounds);
			this._boundsCache = b;
		}
		return this._boundsCache;
	}

	get isEmpty() { return !this._items.length && !(this._cmds.length && (this._fill || this._line)); }

	_render(ctx, m, ct, scale) {
		const items = this._allItems();
		for (const it of items) {
			if (it.fill) paintFill(ctx, it, it.fill, ct, m);
			if (it.line) paintLine(ctx, it, it.line, ct, m, scale);
		}
	}

	_hitTest(x, y) {
		const items = this._allItems();
		if (!items.length) return false;
		const b = this._getBounds();
		if (x < b.minX || x > b.maxX || y < b.minY || y > b.maxY) return false;
		const ctx = scratchContext();
		for (const it of items) {
			if (it.fill && ctx.isPointInPath(it.path, x, y, it.rule)) return true;
			if (it.line) {
				ctx.lineWidth = Math.max(it.line.width, 1);
				ctx.lineCap = it.line.caps; ctx.lineJoin = it.line.joints;
				if (ctx.isPointInStroke(it.path, x, y)) return true;
			}
		}
		return false;
	}

	/** Adds this graphics' fill areas to a clipping path in stage space. */
	_addClip(path, m) {
		const dm = new DOMMatrix([m.a, m.b, m.c, m.d, m.tx, m.ty]);
		for (const it of this._allItems()) if (it.fill) path.addPath(it.path, dm);
	}
}

function bitmapSourceOf(src) {
	if (!src) return null;
	if (src instanceof BitmapData) return src._canvas;
	return src;
}

/** Builds a canvas paint (color, gradient or pattern) for a style. Gradients are built in gradient space. */
function makePaint(ctx, style, ct) {
	switch (style.type) {
		case 'solid':
			return ct.css(style.r, style.g, style.b, style.a);
		case 'linear':
		case 'radial': {
			// Canvas gradients only pad, so reflect/repeat widen the gradient to hold many
			// periods (each still exactly one gradient square wide).
			const n = style.spread === 'pad' ? 0 : SPREAD_PERIODS;
			const g = style.type === 'linear'
				? ctx.createLinearGradient(-HALF_GRADIENT * (2 * n + 1), 0, HALF_GRADIENT * (2 * n + 1), 0)
				: ctx.createRadialGradient(style.focal * HALF_GRADIENT, 0, 0, 0, 0, HALF_GRADIENT * (n + 1));
			addGradientStops(g, style, ct);
			return g;
		}
		case 'bitmap': {
			const src = bitmapSourceOf(style.source);
			if (!src || !src.width) return 'rgba(0,0,0,0)';
			const p = ctx.createPattern(src, style.repeat ? 'repeat' : 'no-repeat');
			if (style.matrix && p.setTransform) p.setTransform(style.matrix.toDOMMatrix());
			return p;
		}
	}
	return 'rgba(0,0,0,0)';
}

const SPREAD_PERIODS = 16;

function addGradientStops(g, style, ct) {
	let stops = style.stops;
	// Flash samples the gradient into a 256 entry table: when several stops share ratio 0
	// the last of them wins, and when several share ratio 255 the first wins.
	while (stops.length > 1 && stops[0][0] <= 0 && stops[1][0] <= 0) stops = stops.slice(1);
	while (stops.length > 1 && stops[stops.length - 1][0] >= 1 && stops[stops.length - 2][0] >= 1) stops = stops.slice(0, -1);
	if (style.interp === 'linearRGB') stops = linearRGBStops(stops);
	if (style.spread !== 'pad') stops = expandSpread(stops, style.spread, style.type === 'radial');
	let last = -1;
	for (const s of stops) {
		// canvas needs non-decreasing offsets
		const off = Math.max(last, clamp(s[0], 0, 1));
		last = off;
		g.addColorStop(off, ct.css(s[1], s[2], s[3], s[4]));
	}
}

/** Lays out the stops for reflect/repeat over the widened gradient (see makePaint). */
function expandSpread(stops, spread, radial) {
	const n = SPREAD_PERIODS, out = [];
	// linear: periods -n..n across 2n+1 widths; radial: periods 0..n across n+1 radii
	const first = radial ? 0 : -n, count = radial ? n + 1 : 2 * n + 1;
	for (let k = first; k < first + count; ++k) {
		const flip = spread === 'reflect' && (k & 1);
		const seq = flip ? stops.slice().reverse().map(s => [1 - s[0]].concat(s.slice(1))) : stops;
		for (const s of seq) out.push([(k - first + s[0]) / count].concat(s.slice(1)));
	}
	return out;
}

/** Approximates linearRGB interpolation by adding intermediate stops computed in linear light. */
function linearRGBStops(stops) {
	const toLin = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
	const toSrgb = (c) => 255 * (c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055);
	const out = [];
	for (let i = 0; i < stops.length; ++i) {
		const a = stops[i], b = stops[i + 1];
		out.push(a);
		if (!b || b[0] <= a[0]) continue;
		for (let k = 1; k < 8; ++k) {
			const t = k / 8, mix = (j) => toSrgb(toLin(a[j]) * (1 - t) + toLin(b[j]) * t);
			out.push([a[0] + (b[0] - a[0]) * t, mix(1), mix(2), mix(3), a[4] + (b[4] - a[4]) * t]);
		}
	}
	return out;
}

function paintFill(ctx, item, style, ct, m) {
	if ((style.type === 'linear' || style.type === 'radial') && style.matrix) {
		const gm = style.matrix;
		const det = gm.a * gm.d - gm.b * gm.c;
		if (Math.abs(det) < 1e-12) {
			const s = style.stops[style.stops.length - 1];
			ctx.fillStyle = ct.css(s[1], s[2], s[3], s[4]);
			ctx.fill(item.path, item.rule);
			return;
		}
		// Draw the path in gradient space so the gradient can use any affine matrix.
		if (!item._gradPath || item._gradMatrix !== gm) {
			const inv = gm.clone().invert();
			const p = new Path2D();
			p.addPath(item.path, inv.toDOMMatrix());
			item._gradPath = p; item._gradMatrix = gm;
		}
		ctx.save();
		ctx.transform(gm.a, gm.b, gm.c, gm.d, gm.tx, gm.ty);
		ctx.fillStyle = makePaint(ctx, style, ct);
		ctx.fill(item._gradPath, item.rule);
		ctx.restore();
		return;
	}
	ctx.fillStyle = makePaint(ctx, style, ct);
	ctx.imageSmoothingEnabled = style.type !== 'bitmap' || style.smooth !== false;
	ctx.fill(item.path, item.rule);
}

function paintLine(ctx, item, line, ct, m, scale) {
	let w = line.width;
	// Non-scaling lines keep their width on screen; like Flash, nothing is thinner than one pixel.
	if (line.scaleMode === 'none') w = w / scale;
	else if (line.scaleMode === 'vertical') w = w * Math.hypot(m.c, m.d) / scale;
	else if (line.scaleMode === 'horizontal') w = w * Math.hypot(m.a, m.b) / scale;
	if (w * scale < 1) w = 1 / scale;
	ctx.lineWidth = w;
	ctx.lineCap = line.caps || 'round';
	ctx.lineJoin = line.joints || 'round';
	ctx.miterLimit = line.miterLimit || 3;
	const f = line.fill;
	if (f.type === 'linear' || f.type === 'radial') {
		// approximate: build the gradient along the transformed gradient axis
		const gm = f.matrix;
		let g;
		if (f.type === 'linear') {
			g = ctx.createLinearGradient(gm.a * -HALF_GRADIENT + gm.tx, gm.b * -HALF_GRADIENT + gm.ty, gm.a * HALF_GRADIENT + gm.tx, gm.b * HALF_GRADIENT + gm.ty);
		} else {
			const r = HALF_GRADIENT * Math.sqrt(Math.abs(gm.a * gm.d - gm.b * gm.c));
			g = ctx.createRadialGradient(gm.tx, gm.ty, 0, gm.tx, gm.ty, r);
		}
		addGradientStops(g, f.spread === 'pad' ? f : Object.assign({}, f, { spread: 'pad' }), ct); // spread is not applied to strokes
		ctx.strokeStyle = g;
	} else {
		ctx.strokeStyle = makePaint(ctx, f, ct);
	}
	ctx.stroke(item.path);
}

/* ------------------------------------------------------------------ */
/* display list                                                        */
/* ------------------------------------------------------------------ */

let instanceCount = 0;

class DisplayObject extends EventDispatcher {
	constructor() {
		super();
		this._x = 0; this._y = 0;
		this._scaleX = 1; this._scaleY = 1;
		this._rotation = 0;               // degrees
		this._skewX = 0; this._skewY = 0;  // radians, rotation is folded in when composing
		this._matrix = new Matrix();
		this._matrixDirty = false;
		this._alpha = 1;
		this._colorTransform = new ColorTransform();
		this._visible = true;
		this._name = 'instance' + (++instanceCount);
		this._parent = null;
		this._stage = null;
		this._filters = [];
		this._mask = null;
		this._maskOwner = null;
		this.blendMode = 'normal';
		this.cacheAsBitmap = false;
		this.opaqueBackground = null;
		this.scrollRect = null;
		this._depth = undefined;     // timeline depth (SWF)
		this._clipDepth = 0;         // timeline mask depth (SWF)
		this._show_bounding_box = false;
		this._show_origin = false;
		this._transform = new Transform(this);
	}

	/* --- transform properties --- */

	get x() { return this._x; }
	set x(v) { this._x = +v || 0; this._matrixDirty = true; }
	get y() { return this._y; }
	set y(v) { this._y = +v || 0; this._matrixDirty = true; }
	get scaleX() { return this._scaleX; }
	set scaleX(v) { if (isNaN(v)) throw new ArgumentError('scaleX must be a Number'); this._scaleX = +v; this._matrixDirty = true; }
	get scaleY() { return this._scaleY; }
	set scaleY(v) { if (isNaN(v)) throw new ArgumentError('scaleY must be a Number'); this._scaleY = +v; this._matrixDirty = true; }
	get rotation() { return this._rotation; }
	set rotation(v) {
		v = +v || 0;
		v = ((v + 180) % 360 + 360) % 360 - 180; // AS3 keeps rotation in -180..180
		const delta = (v - this._rotation) * DEG;
		this._skewX += delta; this._skewY += delta;
		this._rotation = v;
		this._matrixDirty = true;
	}
	get alpha() { return this._alpha; }
	set alpha(v) { if (isNaN(v)) throw new ArgumentError('alpha must be a Number'); this._alpha = +v; }
	get visible() { return this._visible; }
	set visible(v) { this._visible = !!v; }
	get name() { return this._name; }
	set name(v) {
		const p = this._parent;
		if (p && p[this._name] === this) delete p[this._name];
		this._name = String(v);
		if (p) exposeChildName(p, this);
	}
	get parent() { return this._parent; }
	set parent(v) { this._parent = v; } // kept for old code; prefer addChild/removeChild
	get stage() { return this._stage; }
	get root() {
		if (this._stage === this) return this;
		let o = this;
		while (o._parent && !(o._parent instanceof Stage)) o = o._parent;
		return o._parent ? o : (this._stage ? this._stage : o);
	}
	get transform() { return this._transform; }
	set transform(t) {
		if (t && t._displayObject && t._displayObject !== this) {
			this._setMatrix(t.matrix);
			this._colorTransform = t.colorTransform;
		}
	}
	get filters() { return this._filters.slice(); }
	set filters(arr) { this._filters = arr ? arr.slice() : []; }
	get mask() { return this._mask; }
	set mask(obj) {
		if (this._mask) this._mask._maskOwner = null;
		this._mask = obj || null;
		if (obj) obj._maskOwner = this;
	}
	get drawBoundingBox() { return this._show_bounding_box; }
	set drawBoundingBox(b) { this._show_bounding_box = !!b; }
	get drawOrigin() { return this._show_origin; }
	set drawOrigin(b) { this._show_origin = !!b; }

	_boundsInParent() { const b = new Bounds(); b.addRect(this._getLocalBounds(), this._getMatrix()); return b.toRectangle(); }
	get width() { return this._boundsInParent().width; }
	set width(v) {
		const w = this._getLocalBounds().toRectangle().width;
		if (w) { this.scaleX = v / w; } else if (+v === 0) { this.scaleX = 0; }
	}
	get height() { return this._boundsInParent().height; }
	set height(v) {
		const h = this._getLocalBounds().toRectangle().height;
		if (h) { this.scaleY = v / h; } else if (+v === 0) { this.scaleY = 0; }
	}

	get mouseX() { const s = this._stage || globalStage; return this.globalToLocal(new Point(s._mouseX, s._mouseY)).x; }
	get mouseY() { const s = this._stage || globalStage; return this.globalToLocal(new Point(s._mouseX, s._mouseY)).y; }

	/* legacy getters from the original API */
	get absX() { return this.localToGlobal(new Point(0, 0)).x; }
	get absY() { return this.localToGlobal(new Point(0, 0)).y; }
	get absAlpha() { let a = 1; for (let o = this; o; o = o._parent) a *= o._alpha; return a; }
	get absRotation() { let r = 0; for (let o = this; o; o = o._parent) r += o._rotation; return r; }
	get absScaleX() { let s = 1; for (let o = this; o; o = o._parent) s *= o._scaleX; return s; }
	get absScaleY() { let s = 1; for (let o = this; o; o = o._parent) s *= o._scaleY; return s; }
	invalidate() {}

	_getMatrix() {
		if (this._matrixDirty) {
			const m = this._matrix;
			m.a = this._scaleX * Math.cos(this._skewY);
			m.b = this._scaleX * Math.sin(this._skewY);
			m.c = -this._scaleY * Math.sin(this._skewX);
			m.d = this._scaleY * Math.cos(this._skewX);
			m.tx = this._x; m.ty = this._y;
			this._matrixDirty = false;
		}
		return this._matrix;
	}

	_setMatrix(m) {
		this._matrix.copyFrom(m);
		this._matrixDirty = false;
		this._x = m.tx; this._y = m.ty;
		this._skewY = Math.atan2(m.b, m.a);
		this._skewX = Math.atan2(-m.c, m.d);
		this._scaleX = Math.sqrt(m.a * m.a + m.b * m.b);
		this._scaleY = Math.sqrt(m.c * m.c + m.d * m.d);
		// keep a negative determinant on the y axis, like Flash
		if (m.a * m.d - m.b * m.c < 0) {
			this._scaleY = -this._scaleY;
			this._skewX = Math.atan2(m.c, -m.d);
		}
		this._rotation = this._skewY / DEG;
	}

	_getLocalColorTransform() {
		if (this._alpha === 1) return this._colorTransform;
		const ct = this._colorTransform.clone();
		ct.alphaMultiplier *= this._alpha;
		return ct;
	}

	_getConcatenatedMatrix() {
		const m = this._getMatrix().clone();
		for (let p = this._parent; p; p = p._parent) m.concat(p._getMatrix());
		return m;
	}

	localToGlobal(point) {
		if (!point) throw new ArgumentError('A Point is required');
		return this._getConcatenatedMatrix().transformPoint(point);
	}
	globalToLocal(point) {
		if (!point) throw new ArgumentError('A Point is required');
		return this._getConcatenatedMatrix().invert().transformPoint(point);
	}

	/** Bounds of this object's content in its own coordinate space. */
	_getLocalBounds() { return new Bounds(); }

	getBounds(targetCoordinateSpace) {
		const target = targetCoordinateSpace || this;
		let m;
		if (target === this) m = null;
		else if (target === this._parent) m = this._getMatrix();
		else m = this._getConcatenatedMatrix().concat(target._getConcatenatedMatrix().invert());
		const b = new Bounds();
		b.addRect(this._getLocalBounds(), m);
		return b.toRectangle();
	}
	getRect(target) { return this.getBounds(target); }

	hitTestPoint(x, y, shapeFlag = false) {
		if (!shapeFlag) {
			const stageObj = this._stage || this.root;
			return this.getBounds(stageObj).contains(x, y);
		}
		return this._hitTestGlobal(x, y);
	}
	hitTestObject(obj) {
		const s = this._stage || this.root;
		return this.getBounds(s).intersects(obj.getBounds(s));
	}
	_hitTestGlobal(x, y) {
		const p = this._getConcatenatedMatrix().invert().transformPoint(new Point(x, y));
		return this._hitTestLocal(p.x, p.y);
	}
	_hitTestLocal(x, y) { return false; }

	/* --- rendering --- */

	_render(ctx, pm, pct, base) {
		if (!this._visible || (this._maskOwner && !this._renderingMask) || this._clipDepth) return;
		const m = this._getMatrix().clone().concat(pm);
		const ct = pct.clone().concat(this._getLocalColorTransform());
		if (ct.alphaMultiplier <= 0 && ct.alphaOffset <= 0) return;

		const needsState = this._filters.length || this._mask || this.blendMode !== 'normal' || this.scrollRect;
		if (needsState) {
			ctx.save();
			const comp = BLEND_TO_COMPOSITE[this.blendMode];
			if (comp) ctx.globalCompositeOperation = comp;
			if (this._mask) clipTo(ctx, this._mask, base);
			if (this.scrollRect) {
				const r = this.scrollRect;
				const local = new Matrix(1, 0, 0, 1, -r.x, -r.y).concat(m);
				m.copyFrom(local);
				const clip = new Path2D();
				clip.rect(r.x, r.y, r.width, r.height);
				const p = new Path2D();
				p.addPath(clip, local.toDOMMatrix());
				ctx.setTransform(base.a, base.b, base.c, base.d, base.tx, base.ty);
				ctx.clip(p);
			}
		}

		if (this._filters.length) this._renderFiltered(ctx, m, ct, base);
		else this._renderBody(ctx, m, ct, base);

		if (needsState) ctx.restore();
		if (this._show_bounding_box || this._show_origin) this._renderDebug(ctx, m, base);
	}
	_renderBody(ctx, m, ct, base) {
		const full = m.clone().concat(base);
		ctx.setTransform(full.a, full.b, full.c, full.d, full.tx, full.ty);
		if (this.opaqueBackground !== null && this.opaqueBackground !== undefined) {
			const b = this._getLocalBounds();
			if (!b.empty) { ctx.fillStyle = rgba(this.opaqueBackground); ctx.fillRect(b.minX, b.minY, b.maxX - b.minX, b.maxY - b.minY); }
		}
		this._renderSelf(ctx, ct, full, Math.sqrt(Math.abs(full.a * full.d - full.b * full.c)) || 1);
		this._renderChildren(ctx, m, ct, base);
	}
	/** Renders into an offscreen layer (in device pixels), runs the filters on it, then draws it. */
	_renderFiltered(ctx, m, ct, base) {
		const scale = Math.sqrt(Math.abs(base.a * base.d - base.b * base.c)) || 1;
		let margin = 0;
		for (const f of this._filters) margin += f._margin ? f._margin(scale) : 0;
		margin = Math.ceil(margin);
		const b = new Bounds();
		b.addRect(this._getLocalBounds(), m.clone().concat(base));
		if (b.empty) return;
		const cw = ctx.canvas.width, ch = ctx.canvas.height;
		const x0 = Math.max(Math.floor(b.minX) - margin, -margin), y0 = Math.max(Math.floor(b.minY) - margin, -margin);
		const x1 = Math.min(Math.ceil(b.maxX) + margin, cw + margin), y1 = Math.min(Math.ceil(b.maxY) + margin, ch + margin);
		const w = x1 - x0, h = y1 - y0;
		if (w <= 0 || h <= 0) return;
		if (w * h > 16e6) { this._renderBody(ctx, m, ct, base); return; } // too big for a layer: skip filters
		let layer = layerCanvas(w, h);
		this._renderBody(layer.getContext('2d'), m, ct, base.clone().concat(new Matrix(1, 0, 0, 1, -x0, -y0)));
		for (const f of this._filters) if (f && f._filter) layer = f._filter(layer, scale);
		ctx.setTransform(1, 0, 0, 1, 0, 0);
		ctx.drawImage(layer, x0, y0);
	}
	_renderSelf(ctx, ct, m, scale) {}
	_renderChildren(ctx, m, ct, base) {}

	_renderDebug(ctx, m, base) {
		ctx.save();
		ctx.setTransform(base.a, base.b, base.c, base.d, base.tx, base.ty);
		ctx.lineWidth = 1;
		ctx.shadowColor = 'rgba(0,0,0,0)';
		if (this._show_bounding_box) {
			const b = new Bounds();
			b.addRect(this._getLocalBounds(), m);
			if (!b.empty) { ctx.strokeStyle = 'rgb(255,0,0)'; ctx.strokeRect(b.minX + 0.5, b.minY + 0.5, b.maxX - b.minX, b.maxY - b.minY); }
		}
		if (this._show_origin) {
			ctx.strokeStyle = 'rgb(0,0,0)';
			ctx.beginPath();
			ctx.moveTo(m.tx - 3, m.ty); ctx.lineTo(m.tx + 3, m.ty);
			ctx.moveTo(m.tx, m.ty - 3); ctx.lineTo(m.tx, m.ty + 3);
			ctx.stroke();
		}
		ctx.restore();
	}

	/** Adds the filled area of this object (and children) to a clip path in stage space. */
	_addClip(path, m) {}

	toString() { return '[object ' + this.constructor.name + ']'; }
}

function clipTo(ctx, maskObj, base) {
	const path = new Path2D();
	maskObj._addClip(path, maskObj._getConcatenatedMatrix());
	ctx.setTransform(base.a, base.b, base.c, base.d, base.tx, base.ty);
	ctx.clip(path, 'nonzero');
}

/** Named children are reachable as properties of their parent, like Flash timelines. */
function exposeChildName(parent, child) {
	const n = child._name;
	if (!n || /^instance\d+$/.test(n)) return;
	const existing = parent[n];
	if (existing === undefined || existing instanceof DisplayObject) {
		if (!(n in DisplayObjectContainer.prototype) && !(n in Object.getPrototypeOf(parent))) parent[n] = child;
	}
}

class InteractiveObject extends DisplayObject {
	constructor() {
		super();
		this.mouseEnabled = true;
		this.doubleClickEnabled = false;
		this.tabEnabled = false;
		this.tabIndex = -1;
		this.focusRect = null;
		this.contextMenu = null;
	}
}

class DisplayObjectContainer extends InteractiveObject {
	constructor() {
		super();
		this._children = [];
		this.mouseChildren = true;
		this.tabChildren = true;
	}

	get numChildren() { return this._children.length; }

	addChild(child) { return this.addChildAt(child, this._children.length); }

	addChildAt(child, index) {
		if (!(child instanceof DisplayObject)) throw new ArgumentError('child must be a DisplayObject');
		if (child === this) throw new ArgumentError('An object cannot be added as a child of itself');
		for (let p = this; p; p = p._parent) if (p === child) throw new ArgumentError('An object cannot be added as a child of one of its descendants');
		if (index < 0 || index > this._children.length) throw new RangeError_('The supplied index is out of bounds');
		if (child._parent) {
			if (child._parent === this) {
				const cur = this._children.indexOf(child);
				this._children.splice(cur, 1);
				if (index > this._children.length) index = this._children.length;
				this._children.splice(index, 0, child);
				return child;
			}
			child._parent.removeChild(child);
		}
		this._children.splice(index, 0, child);
		child._parent = this;
		exposeChildName(this, child);
		child.dispatchEvent(new FEvent(FEvent.ADDED, true));
		if (this._stage) setStageRecursive(child, this._stage);
		return child;
	}

	removeChild(child) {
		const i = this._children.indexOf(child);
		if (i < 0) throw new ArgumentError('The supplied DisplayObject must be a child of the caller');
		return this.removeChildAt(i);
	}

	removeChildAt(index) {
		const child = this._children[index];
		if (!child) throw new RangeError_('The supplied index is out of bounds');
		child.dispatchEvent(new FEvent(FEvent.REMOVED, true));
		if (child._stage) setStageRecursive(child, null);
		const i = this._children.indexOf(child);
		if (i >= 0) this._children.splice(i, 1);
		if (this[child._name] === child) delete this[child._name];
		child._parent = null;
		return child;
	}

	removeChildren(begin = 0, end = 0x7fffffff) {
		end = Math.min(end, this._children.length - 1);
		for (let i = end; i >= begin; --i) this.removeChildAt(i);
	}

	getChildAt(index) { return this._children[index] || null; }
	getChildByName(name) { for (const c of this._children) if (c._name === name) return c; return null; }
	getChildIndex(child) {
		const i = this._children.indexOf(child);
		if (i < 0) throw new ArgumentError('The supplied DisplayObject must be a child of the caller');
		return i;
	}
	setChildIndex(child, index) {
		const i = this.getChildIndex(child);
		this._children.splice(i, 1);
		this._children.splice(clamp(index, 0, this._children.length), 0, child);
	}
	swapChildren(a, b) { this.swapChildrenAt(this.getChildIndex(a), this.getChildIndex(b)); }
	swapChildrenAt(i, j) { const t = this._children[i]; this._children[i] = this._children[j]; this._children[j] = t; }
	contains(child) { for (let o = child; o; o = o._parent) if (o === this) return true; return false; }
	getObjectsUnderPoint(point) {
		const out = [];
		const walk = (o) => {
			if (!o._visible) return;
			if (!(o instanceof DisplayObjectContainer) && o._hitTestGlobal(point.x, point.y)) out.push(o);
			if (o._children) for (const c of o._children) walk(c);
		};
		walk(this);
		return out;
	}

	_getLocalBounds() {
		const b = this._getOwnBounds();
		for (const c of this._children) {
			if (!c._visible && !(c instanceof Stage)) continue;
			b.addRect(c._getLocalBounds(), c._getMatrix());
		}
		return b;
	}
	_getOwnBounds() { return new Bounds(); }

	_renderChildren(ctx, m, ct, base) {
		const kids = this._children;
		let clipStack = null;
		for (let i = 0; i < kids.length; ++i) {
			const c = kids[i];
			// SWF timeline masks: a child with clipDepth masks the children up to that depth
			while (clipStack && clipStack.length && (c._depth === undefined || c._depth > clipStack[clipStack.length - 1])) {
				ctx.restore(); clipStack.pop();
			}
			if (c._clipDepth) {
				if (!c._visible) continue;
				(clipStack || (clipStack = [])).push(c._clipDepth);
				ctx.save();
				const path = new Path2D();
				c._addClip(path, c._getMatrix().clone().concat(m));
				ctx.setTransform(base.a, base.b, base.c, base.d, base.tx, base.ty);
				ctx.clip(path, 'nonzero');
				continue;
			}
			c._render(ctx, m, ct, base);
		}
		if (clipStack) while (clipStack.length) { ctx.restore(); clipStack.pop(); }
	}

	_addClip(path, m) {
		this._addOwnClip(path, m);
		for (const c of this._children) if (c._visible && !c._clipDepth) c._addClip(path, c._getMatrix().clone().concat(m));
	}
	_addOwnClip(path, m) {}

	_hitTestLocal(x, y) {
		if (this._hitOwn(x, y)) return true;
		for (let i = this._children.length - 1; i >= 0; --i) {
			const c = this._children[i];
			if (!c._visible || c._clipDepth) continue;
			const p = c._getMatrix().clone().invert().transformPoint(new Point(x, y));
			if (c._hitTestLocal(p.x, p.y)) return true;
		}
		return false;
	}
	_hitOwn(x, y) { return false; }
}

function setStageRecursive(obj, stageObj) {
	const was = obj._stage;
	if (stageObj) {
		obj._stage = stageObj;
		if (!was) obj.dispatchEvent(new FEvent(FEvent.ADDED_TO_STAGE));
	} else if (was) {
		obj.dispatchEvent(new FEvent(FEvent.REMOVED_FROM_STAGE));
		if (was._focus === obj) was._focus = null;
	}
	if (obj._children) for (const c of obj._children.slice()) setStageRecursive(c, stageObj);
	if (!stageObj) obj._stage = null;
}

class Shape extends DisplayObject {
	constructor() {
		super();
		this._graphics = new Graphics(this);
	}
	get graphics() { return this._graphics; }
	_getLocalBounds() { const b = new Bounds(); b.addRect(this._graphics._getBounds()); return b; }
	_renderSelf(ctx, ct, m, scale) { this._graphics._render(ctx, m, ct, scale); }
	_hitTestLocal(x, y) { return this._graphics._hitTest(x, y); }
	_addClip(path, m) { this._graphics._addClip(path, m); }
}

class Sprite extends DisplayObjectContainer {
	constructor() {
		super();
		this._graphics = new Graphics(this);
		this.buttonMode = false;
		this.useHandCursor = true;
		this.hitArea = null;
		this._drag = null;
	}
	get graphics() { return this._graphics; }
	_getOwnBounds() { const b = new Bounds(); b.addRect(this._graphics._getBounds()); return b; }
	_renderSelf(ctx, ct, m, scale) { if (!this._graphics.isEmpty) this._graphics._render(ctx, m, ct, scale); }
	_hitOwn(x, y) { return this._graphics._hitTest(x, y); }
	_addOwnClip(path, m) { this._graphics._addClip(path, m); }

	startDrag(lockCenter = false, bounds = null) {
		const s = this._stage || globalStage;
		if (!this._parent) return;
		const pm = this._parent.globalToLocal(new Point(s._mouseX, s._mouseY));
		this._drag = { dx: lockCenter ? 0 : this._x - pm.x, dy: lockCenter ? 0 : this._y - pm.y, bounds };
		s._dragTarget = this;
	}
	stopDrag() {
		const s = this._stage || globalStage;
		this._drag = null;
		if (s._dragTarget === this) s._dragTarget = null;
	}
	_updateDrag(s) {
		if (!this._drag || !this._parent) return;
		const pm = this._parent.globalToLocal(new Point(s._mouseX, s._mouseY));
		let x = pm.x + this._drag.dx, y = pm.y + this._drag.dy;
		const b = this._drag.bounds;
		if (b) { x = clamp(x, b.x, b.x + b.width); y = clamp(y, b.y, b.y + b.height); }
		this.x = x; this.y = y;
	}
}

/* --- MovieClip with a frame timeline --- */

let actionQueue = [];
const afterAdvanceHooks = new Set(); // run once timelines have moved to their next frame, before frame scripts
let drainingActions = false;
let inFrameTick = false;

function drainActions() {
	if (drainingActions) return;
	drainingActions = true;
	try {
		for (let guard = 0; actionQueue.length && guard < 10000; ++guard) {
			const job = actionQueue.shift();
			try { job(); } catch (e) { console.error(e); }
		}
	} finally {
		drainingActions = false;
	}
}

class FrameLabel {
	constructor(name, frame) { this.name = name; this.frame = frame; }
}

class MovieClip extends Sprite {
	/**
	 * @param timeline optional {frames:[{ops, actions, label}], resolve(id) => DisplayObject}
	 *   as produced by the SWF converter. Without one this is a single-frame clip.
	 */
	constructor(timeline) {
		super();
		this._timeline = timeline || null;
		this._totalFrames = timeline ? Math.max(1, timeline.frames.length) : 1;
		this._currentFrame = 0;
		this._playing = true;
		this._frameScripts = {};
		this._state = new Map();      // depth -> placement record
		this._instances = new Map();  // depth -> DisplayObject
		this._labels = [];
		if (timeline) {
			timeline.frames.forEach((f, i) => { if (f.label) this._labels.push(new FrameLabel(f.label, i + 1)); });
		}
		this.enabled = true;
		this.trackAsMenu = false;
		this._gotoFrame(1, true);
	}

	get currentFrame() { return Math.max(1, this._currentFrame); }
	get totalFrames() { return this._totalFrames; }
	get framesLoaded() { return this._totalFrames; }
	get isPlaying() { return this._playing; }
	get currentLabels() { return this._labels.slice(); }
	get currentLabel() {
		let l = null;
		for (const f of this._labels) if (f.frame <= this._currentFrame) l = f.name;
		return l;
	}
	get currentFrameLabel() {
		for (const f of this._labels) if (f.frame === this._currentFrame) return f.name;
		return null;
	}

	play() { this._playing = true; }
	stop() { this._playing = false; }
	nextFrame() { this._playing = false; if (this._currentFrame < this._totalFrames) this._goto(this._currentFrame + 1); }
	prevFrame() { this._playing = false; if (this._currentFrame > 1) this._goto(this._currentFrame - 1); }
	gotoAndPlay(frame, scene) { this._playing = true; this._goto(this._resolveFrame(frame)); }
	gotoAndStop(frame, scene) { this._playing = false; this._goto(this._resolveFrame(frame)); }

	/** AS3 addFrameScript(frameIndex0, fn, frameIndex0, fn, ...) */
	addFrameScript() {
		for (let i = 0; i + 1 < arguments.length; i += 2) this._frameScripts[arguments[i] + 1] = arguments[i + 1];
	}

	_resolveFrame(frame) {
		if (typeof frame === 'string' && isNaN(frame)) {
			for (const f of this._labels) if (f.name === frame) return f.frame;
			throw new ArgumentError('Frame label ' + frame + ' not found');
		}
		return clamp(Math.floor(+frame), 1, this._totalFrames);
	}

	_goto(frame) {
		if (frame === this._currentFrame) return;
		this._gotoFrame(frame, false);
		if (!inFrameTick) drainActions();
	}

	/** Called once per frame by the stage. */
	_advance() {
		if (!this._playing || this._totalFrames <= 1) return;
		const next = this._currentFrame >= this._totalFrames ? 1 : this._currentFrame + 1;
		this._gotoFrame(next, false);
	}

	_gotoFrame(frame, initial) {
		const tl = this._timeline;
		const fr = tl && tl.frames[frame - 1];
		const self = this;
		// queue this clip's frame script before placing children, so a parent's script runs before theirs
		if (fr && fr.actions && fr.actions.length && tl.runActions) actionQueue.push(() => { if (self._currentFrame === frame || !self._stage) tl.runActions(self, fr.actions); });
		if (tl) {
			if (frame < this._currentFrame || initial) {
				// Rebuild placement state from frame 1, then keep instances that are unchanged.
				const state = new Map();
				for (let f = 1; f <= frame; ++f) applyOps(state, tl.frames[f - 1], f);
				this._state = state;
				this._syncAll();
			} else {
				const dirty = new Set();
				for (let f = this._currentFrame + 1; f <= frame; ++f) applyOps(this._state, tl.frames[f - 1], f, dirty);
				this._sync(dirty);
			}
		}
		this._currentFrame = frame;
		if (fr && fr.sounds && fr.sounds.length && tl.playSounds) tl.playSounds(this, fr.sounds);
		if (this._frameScripts[frame]) actionQueue.push(() => self._frameScripts[frame].call(self));
	}

	_syncAll() {
		const all = new Set([...this._state.keys(), ...this._instances.keys()]);
		this._sync(all, true);
	}

	_sync(depths, full) {
		for (const depth of depths) {
			const rec = this._state.get(depth);
			let inst = this._instances.get(depth);
			if (inst && (!rec || inst._charId !== rec.id || inst._placeFrame !== rec.placeFrame)) {
				if (this._timeline.onRemove) this._timeline.onRemove(this, inst);
				if (inst._parent === this) this.removeChild(inst);
				this._instances.delete(depth);
				inst = null;
			}
			if (!rec) continue;
			if (!inst) {
				inst = this._timeline.resolve(rec.id);
				if (!inst) continue;
				inst._charId = rec.id;
				inst._placeFrame = rec.placeFrame;
				inst._depth = depth;
				this._instances.set(depth, inst);
				this._applyRecord(inst, rec);
				this._insertAtDepth(inst, depth);
				if (this._timeline.onPlace) this._timeline.onPlace(this, inst, rec);
			} else if (full || rec.dirty) {
				this._applyRecord(inst, rec);
			}
			rec.dirty = false;
		}
	}

	_applyRecord(inst, rec) {
		if (rec.matrix) inst._setMatrix(rec.matrix);
		if (rec.cxform) inst._colorTransform = rec.cxform.clone();
		if (rec.ratio !== undefined && 'ratio' in inst) inst.ratio = rec.ratio;
		if (rec.name !== undefined && rec.name !== inst._name) inst.name = rec.name;
		inst._clipDepth = rec.clipDepth || 0;
		if (rec.filters) inst.filters = rec.filters;
		if (rec.blend) inst.blendMode = rec.blend;
		if (rec.visible !== undefined) inst.visible = rec.visible;
	}

	_insertAtDepth(inst, depth) {
		inst._depth = depth;
		let index = this._children.length;
		for (let i = 0; i < this._children.length; ++i) {
			const d = this._children[i]._depth;
			if (d === undefined || d > depth) { index = i; break; }
		}
		this.addChildAt(inst, index);
	}
}

/** Applies one frame's placement ops to a depth -> record map. */
function applyOps(state, frame, frameNo, dirty) {
	if (!frame || !frame.ops) return;
	for (const op of frame.ops) {
		if (op.op === 'remove') { state.delete(op.depth); if (dirty) dirty.add(op.depth); continue; }
		let rec = state.get(op.depth);
		if (!op.move || !rec) {
			if (op.id === undefined || op.id === null) continue;
			rec = { id: op.id, placeFrame: frameNo };
			state.set(op.depth, rec);
		} else {
			rec = Object.assign({}, rec);
			state.set(op.depth, rec);
			if (op.id !== undefined && op.id !== null && op.id !== rec.id) { rec.id = op.id; rec.placeFrame = frameNo; }
		}
		if (op.matrix) rec.matrix = op.matrix;
		if (op.cxform) rec.cxform = op.cxform;
		if (op.ratio !== undefined) rec.ratio = op.ratio;
		if (op.name !== undefined) rec.name = op.name;
		if (op.clipDepth !== undefined) rec.clipDepth = op.clipDepth;
		if (op.filters) rec.filters = op.filters;
		if (op.blend) rec.blend = op.blend;
		if (op.visible !== undefined) rec.visible = op.visible;
		if (op.clipActions) rec.clipActions = op.clipActions;
		rec.dirty = true;
		if (dirty) dirty.add(op.depth);
	}
}

/* --- buttons --- */

class SimpleButton extends InteractiveObject {
	constructor(upState = null, overState = null, downState = null, hitTestState = null) {
		super();
		this.upState = upState; this.overState = overState; this.downState = downState; this.hitTestState = hitTestState;
		this.enabled = true;
		this.useHandCursor = true;
		this.trackAsMenu = false;
		this._state = 'up';
		this.addEventListener(FMouseEvent.ROLL_OVER, () => { this._state = this._pressed ? 'down' : 'over'; });
		this.addEventListener(FMouseEvent.ROLL_OUT, () => { this._state = 'up'; });
		this.addEventListener(FMouseEvent.MOUSE_DOWN, () => { this._pressed = true; this._state = 'down'; });
		this.addEventListener(FMouseEvent.MOUSE_UP, () => { this._pressed = false; this._state = 'over'; });
	}
	get buttonMode() { return true; }
	_current() { return this._state === 'down' ? (this.downState || this.upState) : this._state === 'over' ? (this.overState || this.upState) : this.upState; }
	_getLocalBounds() {
		const b = new Bounds();
		const s = this._current();
		if (s) b.addRect(s._getLocalBounds(), s._getMatrix());
		return b;
	}
	_renderChildren(ctx, m, ct, base) {
		const s = this._current();
		if (s) {
			s._stage = this._stage;
			s._parent = this;
			s._render(ctx, m, ct, base);
		}
	}
	_hitTestLocal(x, y) {
		const s = this.hitTestState || this.upState;
		if (!s) return false;
		const p = s._getMatrix().clone().invert().transformPoint(new Point(x, y));
		return s._hitTestLocal(p.x, p.y);
	}
	_addClip(path, m) { const s = this._current(); if (s) s._addClip(path, s._getMatrix().clone().concat(m)); }
}

/* --- bitmaps --- */

class BitmapData {
	constructor(width, height, transparent = true, fillColor = 0xffffffff) {
		if (width instanceof HTMLCanvasElement) { this._canvas = width; }
		else {
			this._canvas = createCanvas(width, height);
			if (fillColor !== undefined && fillColor !== null) {
				const a = transparent ? ((fillColor >>> 24) & 255) / 255 : 1;
				if (a > 0) {
					const ctx = this._canvas.getContext('2d');
					ctx.fillStyle = cssColor((fillColor >> 16) & 255, (fillColor >> 8) & 255, fillColor & 255, a);
					ctx.fillRect(0, 0, width, height);
				}
			}
		}
		this.transparent = transparent;
	}
	static fromImage(img) {
		const bd = new BitmapData(img.naturalWidth || img.width, img.naturalHeight || img.height, true, 0);
		bd._ctx.drawImage(img, 0, 0);
		return bd;
	}
	get _ctx() { return this._canvas.getContext('2d', { willReadFrequently: true }); }
	get canvas() { return this._canvas; }
	get width() { return this._canvas.width; }
	get height() { return this._canvas.height; }
	get rect() { return new Rectangle(0, 0, this.width, this.height); }
	getPixel32(x, y) {
		const d = this._ctx.getImageData(x, y, 1, 1).data;
		return ((d[3] << 24) | (d[0] << 16) | (d[1] << 8) | d[2]) >>> 0;
	}
	getPixel(x, y) { return this.getPixel32(x, y) & 0xffffff; }
	setPixel32(x, y, c) {
		const ctx = this._ctx, img = ctx.createImageData(1, 1);
		img.data[0] = (c >> 16) & 255; img.data[1] = (c >> 8) & 255; img.data[2] = c & 255; img.data[3] = (c >>> 24) & 255;
		ctx.putImageData(img, x, y);
	}
	setPixel(x, y, c) { this.setPixel32(x, y, (0xff000000 | c) >>> 0); }
	fillRect(rect, color) {
		const ctx = this._ctx;
		ctx.clearRect(rect.x, rect.y, rect.width, rect.height);
		ctx.fillStyle = cssColor((color >> 16) & 255, (color >> 8) & 255, color & 255, this.transparent ? ((color >>> 24) & 255) / 255 : 1);
		ctx.fillRect(rect.x, rect.y, rect.width, rect.height);
	}
	copyPixels(source, sourceRect, destPoint) {
		const src = bitmapSourceOf(source);
		const ctx = this._ctx;
		ctx.clearRect(destPoint.x, destPoint.y, sourceRect.width, sourceRect.height);
		ctx.drawImage(src, sourceRect.x, sourceRect.y, sourceRect.width, sourceRect.height, destPoint.x, destPoint.y, sourceRect.width, sourceRect.height);
	}
	/** Draws a DisplayObject, BitmapData, canvas or image into this bitmap. */
	draw(source, matrix = null, colorTransform = null) {
		const ctx = this._ctx;
		ctx.save();
		if (source instanceof DisplayObject) {
			const base = new Matrix();
			const m = matrix ? matrix.clone() : new Matrix();
			const ct = colorTransform || new ColorTransform();
			// render the object as if it had an identity transform
			const saved = source._matrix.clone(), dirty = source._matrixDirty;
			source._matrix.identity(); source._matrixDirty = false;
			try { source._render(ctx, m, ct, base); } finally { source._matrix.copyFrom(saved); source._matrixDirty = dirty; }
		} else {
			if (matrix) ctx.setTransform(matrix.a, matrix.b, matrix.c, matrix.d, matrix.tx, matrix.ty);
			ctx.drawImage(bitmapSourceOf(source), 0, 0);
		}
		ctx.restore();
	}
	clone() { const b = new BitmapData(this.width, this.height, this.transparent, 0); b._ctx.drawImage(this._canvas, 0, 0); return b; }
	dispose() { this._canvas.width = this._canvas.height = 0; }
}

class Bitmap extends DisplayObject {
	constructor(bitmapData = null, pixelSnapping = 'auto', smoothing = false) {
		super();
		this.bitmapData = bitmapData;
		this.pixelSnapping = pixelSnapping;
		this.smoothing = smoothing;
	}
	get _source() { return bitmapSourceOf(this.bitmapData); }
	_getLocalBounds() {
		const b = new Bounds();
		const s = this._source;
		if (s) { b.add(0, 0); b.add(s.naturalWidth || s.width, s.naturalHeight || s.height); }
		return b;
	}
	_renderSelf(ctx, ct, m, scale) {
		const s = this._source;
		if (!s || !s.width) return;
		ctx.imageSmoothingEnabled = !!this.smoothing || scale !== 1;
		if (ct.tintsColor) {
			ctx.drawImage(tintedSource(s, ct), 0, 0);
		} else {
			ctx.globalAlpha = clamp(ct.alphaMultiplier + ct.alphaOffset / 255, 0, 1);
			ctx.drawImage(s, 0, 0);
			ctx.globalAlpha = 1;
		}
	}
	_hitTestLocal(x, y) { return this._getLocalBounds().toRectangle().contains(x, y); }
	_addClip(path, m) {
		const b = this._getLocalBounds();
		if (b.empty) return;
		const r = new Path2D();
		r.rect(b.minX, b.minY, b.maxX - b.minX, b.maxY - b.minY);
		path.addPath(r, m.toDOMMatrix());
	}
}

/** Applies a full color transform to an image through an offscreen canvas. */
function tintedSource(src, ct) {
	const w = src.naturalWidth || src.width, h = src.naturalHeight || src.height;
	const c = createCanvas(w, h);
	const ctx = c.getContext('2d', { willReadFrequently: true });
	ctx.drawImage(src, 0, 0);
	let img;
	try { img = ctx.getImageData(0, 0, w, h); } catch (e) { return src; } // cross-origin images can't be tinted
	const d = img.data;
	for (let i = 0; i < d.length; i += 4) {
		d[i] = d[i] * ct.redMultiplier + ct.redOffset;
		d[i + 1] = d[i + 1] * ct.greenMultiplier + ct.greenOffset;
		d[i + 2] = d[i + 2] * ct.blueMultiplier + ct.blueOffset;
		d[i + 3] = d[i + 3] * ct.alphaMultiplier + ct.alphaOffset;
	}
	ctx.putImageData(img, 0, 0);
	return c;
}

/* --- text --- */

const TextFieldAutoSize = { NONE: 'none', LEFT: 'left', CENTER: 'center', RIGHT: 'right', START: 'left', END: 'right' };
const TextFieldType = { DYNAMIC: 'dynamic', INPUT: 'input' };
const TextFormatAlign = { LEFT: 'left', CENTER: 'center', RIGHT: 'right', JUSTIFY: 'justify', START: 'left', END: 'right' };

class TextFormat {
	constructor(font = null, size = null, color = null, bold = null, italic = null, underline = null, url = null, target = null,
		align = null, leftMargin = null, rightMargin = null, indent = null, leading = null) {
		Object.assign(this, { font, size, color, bold, italic, underline, url, target, align, leftMargin, rightMargin, indent, leading });
		this.letterSpacing = null;
	}
}

const GUTTER = 2;
const FONT_ALIASES = { _sans: 'Arial, Helvetica, sans-serif', _serif: '"Times New Roman", Times, serif', _typewriter: '"Courier New", Courier, monospace' };

class TextField extends InteractiveObject {
	constructor() {
		super();
		this._text = '';
		this._format = new TextFormat('Arial', 12, 0x000000, false, false, false, null, null, 'left', 0, 0, 0, 0);
		this._autoSize = 'none';
		this._width = 100; this._height = 100;
		this.border = false; this.borderColor = 0x000000;
		this.background = false; this.backgroundColor = 0xffffff;
		this._wordWrap = false;
		this.multiline = false;
		this._type = 'dynamic';
		this.selectable = true;
		this.displayAsPassword = false;
		this.maxChars = 0;
		this.embedFonts = false;
		this.antiAliasType = 'normal';
		this._caretIndex = 0;
		this._selBegin = 0; this._selEnd = 0;
		this._layout = null;
		this._cursorOn = false;
		this.addEventListener(FFocusEvent.FOCUS_IN, () => {
			if (this._type === 'input') { this._caretIndex = this._text.length; this._startCaret(); }
		});
		this.addEventListener(FFocusEvent.FOCUS_OUT, () => this._stopCaret());
		this.addEventListener(FMouseEvent.MOUSE_DOWN, (e) => {
			if (this._type === 'input') this._caretIndex = this._indexAt(this.mouseX, this.mouseY);
		});
	}

	get text() { return this._text; }
	set text(v) {
		this._text = String(v === undefined || v === null ? '' : v).replace(/\r\n?/g, '\n');
		this._caretIndex = Math.min(this._caretIndex, this._text.length);
		this._relayout();
	}
	get htmlText() { return this._text; }
	set htmlText(v) {
		const s = String(v).replace(/<br\s*\/?>/gi, '\n').replace(/<\/p>/gi, '\n').replace(/<[^>]+>/g, '')
			.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');
		this.text = s.replace(/\n$/, '');
	}
	get length() { return this._text.length; }
	appendText(s) { this.text = this._text + s; }
	replaceText(begin, end, s) { this.text = this._text.slice(0, begin) + s + this._text.slice(end); }
	replaceSelectedText(s) { this.replaceText(this._selBegin, this._selEnd, s); }
	setSelection(begin, end) { this._selBegin = begin; this._selEnd = end; this._caretIndex = end; }
	get caretIndex() { return this._caretIndex; }
	get selectionBeginIndex() { return this._selBegin; }
	get selectionEndIndex() { return this._selEnd; }

	get defaultTextFormat() { return Object.assign(new TextFormat(), this._format); }
	set defaultTextFormat(f) { this._mergeFormat(f); }
	setTextFormat(f) { this._mergeFormat(f); }
	getTextFormat() { return this.defaultTextFormat; }
	_mergeFormat(f) {
		for (const k in f) if (f[k] !== null && f[k] !== undefined) this._format[k] = f[k];
		this._relayout();
	}

	get textColor() { return this._format.color; }
	set textColor(v) { const c = parseColor(v); this._format.color = (c.r << 16) | (c.g << 8) | c.b; }
	/** legacy: size in px as a number or '12px' */
	get size() { return this._format.size + 'px'; }
	set size(v) { this._format.size = parseFloat(v) || 12; this._relayout(); }
	get font() { return this._format.font; }
	set font(v) { this._format.font = v; this._relayout(); }
	get autoSize() { return this._autoSize; }
	set autoSize(v) { this._autoSize = v || 'none'; this._relayout(); }
	get wordWrap() { return this._wordWrap; }
	set wordWrap(v) { this._wordWrap = !!v; this._relayout(); }
	get type() { return this._type; }
	set type(v) { this._type = v === 'input' ? 'input' : 'dynamic'; }
	get width() { this._ensureLayout(); return this._width * Math.abs(this._scaleX); }
	set width(v) { this._width = Math.max(0, +v); this._relayout(); }
	get height() { this._ensureLayout(); return this._height * Math.abs(this._scaleY); }
	set height(v) { this._height = Math.max(0, +v); this._relayout(); }
	get textWidth() { this._ensureLayout(); return this._layout.textWidth; }
	get textHeight() { this._ensureLayout(); return this._layout.textHeight; }
	get numLines() { this._ensureLayout(); return this._layout.lines.length; }
	getLineText(i) { this._ensureLayout(); return this._layout.lines[i] ? this._layout.lines[i].text : ''; }
	/** legacy padding object */
	get padding() { return { top: GUTTER, right: GUTTER, bottom: GUTTER, left: GUTTER }; }

	_cssFont() {
		const f = this._format;
		const fam = FONT_ALIASES[f.font] || ('"' + f.font + '", ' + (/serif/i.test(f.font) && !/sans/i.test(f.font) ? 'serif' : 'sans-serif'));
		return (f.italic ? 'italic ' : '') + (f.bold ? 'bold ' : '') + f.size + 'px ' + fam;
	}
	_lineHeight() { return this._format.size * 1.15 + (+this._format.leading || 0); }

	_relayout() { this._layout = null; }
	_ensureLayout() {
		if (this._layout) return;
		const ctx = scratchContext();
		ctx.font = this._cssFont();
		const shown = this.displayAsPassword ? this._text.replace(/[^\n]/g, '*') : this._text;
		const f = this._format;
		const avail = this._width - GUTTER * 2 - (f.leftMargin || 0) - (f.rightMargin || 0);
		const lines = [];
		const paragraphs = (this.multiline || this._wordWrap || this._type === 'dynamic') ? shown.split('\n') : [shown.replace(/\n/g, ' ')];
		let index = 0;
		for (const para of paragraphs) {
			if (this._wordWrap && avail > 0) {
				const words = para.split(/(\s+)/);
				let cur = '', start = index;
				for (const w of words) {
					const test = cur + w;
					if (cur && ctx.measureText(test).width > avail && /\S/.test(w)) {
						lines.push({ text: cur.replace(/\s+$/, ''), start });
						start += cur.length; cur = w.replace(/^\s+/, '');
						start += w.length - cur.length;
					} else cur = test;
				}
				lines.push({ text: cur, start });
			} else {
				lines.push({ text: para, start: index });
			}
			index += para.length + 1;
		}
		let tw = 0;
		for (const l of lines) { l.width = ctx.measureText(l.text).width; tw = Math.max(tw, l.width); }
		const lh = this._lineHeight();
		const th = lines.length * lh;
		this._layout = { lines, textWidth: tw, textHeight: th, lineHeight: lh };
		if (this._autoSize !== 'none') {
			const oldW = this._width;
			if (!this._wordWrap) {
				this._width = tw + GUTTER * 2 + (f.leftMargin || 0) + (f.rightMargin || 0);
				const dw = this._width - oldW;
				if (this._autoSize === 'right') this._x -= dw;
				else if (this._autoSize === 'center') this._x -= dw / 2;
				if (dw) this._matrixDirty = true;
			}
			this._height = th + GUTTER * 2;
		}
	}

	_getLocalBounds() {
		this._ensureLayout();
		const b = new Bounds();
		b.add(0, 0); b.add(this._width, this._height);
		return b;
	}

	_renderSelf(ctx, ct, m, scale) {
		this._ensureLayout();
		const w = this._width, h = this._height, L = this._layout, f = this._format;
		if (this.background) {
			const c = parseColor(this.backgroundColor);
			ctx.fillStyle = ct.css(c.r, c.g, c.b, c.a);
			ctx.fillRect(0, 0, w, h);
		}
		ctx.save();
		ctx.beginPath(); ctx.rect(0, 0, w, h); ctx.clip();
		ctx.font = this._cssFont();
		ctx.textBaseline = 'top';
		ctx.textAlign = 'left';
		const c = parseColor(f.color);
		ctx.fillStyle = ct.css(c.r, c.g, c.b, c.a);
		const inner = w - GUTTER * 2 - (f.leftMargin || 0) - (f.rightMargin || 0);
		L.lines.forEach((line, i) => {
			let x = GUTTER + (f.leftMargin || 0);
			if (f.align === 'center') x += (inner - line.width) / 2;
			else if (f.align === 'right') x += inner - line.width;
			const y = GUTTER + i * L.lineHeight + (L.lineHeight - f.size * 1.15) / 2;
			line.x = x; line.y = y;
			ctx.fillText(line.text, x, y);
			if (f.underline) ctx.fillRect(x, y + f.size, line.width, Math.max(1, f.size / 14));
		});
		if (this._cursorOn && this._stage && this._stage._focus === this) {
			const pos = this._caretPos(ctx);
			ctx.fillRect(pos.x, pos.y, 1 / scale, f.size * 1.15);
		}
		ctx.restore();
		if (this.border) {
			const bc = parseColor(this.borderColor);
			ctx.strokeStyle = ct.css(bc.r, bc.g, bc.b, bc.a);
			ctx.lineWidth = 1 / scale;
			ctx.strokeRect(0.5 / scale, 0.5 / scale, w - 1 / scale, h - 1 / scale);
		}
	}

	_caretPos(ctx) {
		const L = this._layout;
		let li = 0;
		for (let i = 0; i < L.lines.length; ++i) if (L.lines[i].start <= this._caretIndex) li = i;
		const line = L.lines[li] || { text: '', start: 0, x: GUTTER, y: GUTTER };
		const before = line.text.slice(0, this._caretIndex - line.start);
		return { x: (line.x === undefined ? GUTTER : line.x) + ctx.measureText(before).width, y: line.y === undefined ? GUTTER : line.y };
	}

	_indexAt(x, y) {
		this._ensureLayout();
		const L = this._layout, ctx = scratchContext();
		ctx.font = this._cssFont();
		const li = clamp(Math.floor((y - GUTTER) / L.lineHeight), 0, L.lines.length - 1);
		const line = L.lines[li];
		if (!line) return 0;
		let best = 0, bestD = Infinity;
		for (let i = 0; i <= line.text.length; ++i) {
			const d = Math.abs((line.x || GUTTER) + ctx.measureText(line.text.slice(0, i)).width - x);
			if (d < bestD) { bestD = d; best = i; }
		}
		return line.start + best;
	}

	_hitTestLocal(x, y) { this._ensureLayout(); return x >= 0 && y >= 0 && x <= this._width && y <= this._height; }
	_addClip(path, m) {
		this._ensureLayout();
		const r = new Path2D(); r.rect(0, 0, this._width, this._height);
		path.addPath(r, m.toDOMMatrix());
	}

	_startCaret() {
		this._stopCaret();
		this._cursorOn = true;
		this._caretTimer = setInterval(() => { this._cursorOn = !this._cursorOn; }, 500);
	}
	_stopCaret() { clearInterval(this._caretTimer); this._cursorOn = false; }

	/** Handles a DOM keydown for input fields. Returns true when the key was used. */
	_handleKey(e) {
		if (this._type !== 'input') return false;
		const t = this._text, i = this._caretIndex;
		const insert = (s) => {
			if (this.maxChars && t.length + s.length > this.maxChars) s = s.slice(0, Math.max(0, this.maxChars - t.length));
			this._text = t.slice(0, i) + s + t.slice(i);
			this._caretIndex = i + s.length;
			this._relayout();
			this.dispatchEvent(new FEvent(FEvent.CHANGE, true));
		};
		this._cursorOn = true;
		switch (e.key) {
			case 'Backspace':
				if (i > 0) { this._text = t.slice(0, i - 1) + t.slice(i); this._caretIndex = i - 1; this._relayout(); this.dispatchEvent(new FEvent(FEvent.CHANGE, true)); }
				return true;
			case 'Delete':
				if (i < t.length) { this._text = t.slice(0, i) + t.slice(i + 1); this._relayout(); this.dispatchEvent(new FEvent(FEvent.CHANGE, true)); }
				return true;
			case 'ArrowLeft': this._caretIndex = Math.max(0, i - 1); return true;
			case 'ArrowRight': this._caretIndex = Math.min(t.length, i + 1); return true;
			case 'Home': this._caretIndex = 0; return true;
			case 'End': this._caretIndex = t.length; return true;
			case 'Enter': if (this.multiline) insert('\n'); return true;
		}
		if (e.key && e.key.length === 1 && !e.ctrlKey && !e.metaKey) { insert(e.key); return true; }
		return false;
	}
}

/* ------------------------------------------------------------------ */
/* stage and frame loop                                                */
/* ------------------------------------------------------------------ */

class Stage extends DisplayObjectContainer {
	constructor() {
		super();
		this._canvas = null;
		this._ctx = null;
		this._stage = this;
		this._frameRate = 24;
		this._mouseX = 0; this._mouseY = 0;
		this._mouseInside = false;
		this._focus = null;
		this._overChain = [];
		this._downTarget = null;
		this._lastClick = { t: 0, target: null };
		this._dragTarget = null;
		this._running = false;
		this._lastTick = 0;
		this._dpr = 1;
		this._width = 550; this._height = 400;
		this.color = null;           // background color, null = transparent
		this.scaleMode = 'noScale';
		this.align = '';
		this.quality = 'high';
		this.drawStageObjects = false; // legacy debug flag, no longer used
		this._listenersAttached = null;
	}

	get canvas() { return this._canvas; }
	set canvas(el) {
		if (this._canvas === el) return;
		this._detach();
		this._canvas = el || null;
		if (!el) return;
		this._ctx = el.getContext('2d');
		this._width = +el.getAttribute('width') || el.width || 550;
		this._height = +el.getAttribute('height') || el.height || 400;
		this._applySize();
		this._attach();
		this._start();
		this.dispatchEvent(new FEvent(Stage.CANVAS_SET));
	}
	get ctx() { return this._ctx; }
	get stageWidth() { return this._width; }
	set stageWidth(v) { this._width = +v; this._applySize(); }
	get stageHeight() { return this._height; }
	set stageHeight(v) { this._height = +v; this._applySize(); }
	get frameRate() { return this._frameRate; }
	set frameRate(v) { this._frameRate = clamp(+v || 24, 0.01, 1000); }
	get fps() { return this._frameRate; }
	set fps(v) { this.frameRate = v; }
	get mouseX() { return this._mouseX; }
	get mouseY() { return this._mouseY; }
	get focus() { return this._focus; }
	set focus(obj) {
		if (obj === this._focus) return;
		const old = this._focus;
		this._focus = obj || null;
		if (old) old.dispatchEvent(new FFocusEvent(FFocusEvent.FOCUS_OUT, true, false, obj));
		if (obj) obj.dispatchEvent(new FFocusEvent(FFocusEvent.FOCUS_IN, true, false, old));
	}

	// The stage itself can't be transformed.
	_getMatrix() { return this._matrix.identity(); }

	/**
	 * Shows the stage at another size on the page (CSS pixels), drawn sharply at that size
	 * (stage coordinates don't change). setDisplaySize() with no arguments goes back to 1:1.
	 */
	setDisplaySize(width, height) {
		this._display = width && height ? { w: +width, h: +height } : null;
		if (this._canvas) {
			this._canvas.style.width = (this._display ? this._display.w : this._width) + 'px';
			this._canvas.style.height = (this._display ? this._display.h : this._height) + 'px';
		}
		this._applySize();
	}

	_applySize() {
		const el = this._canvas;
		if (!el) return;
		const dpr = (typeof window !== 'undefined' && window.devicePixelRatio) || 1;
		const d = this._display;
		this._dpr = dpr * (d ? Math.min(d.w / this._width, d.h / this._height) : 1);
		if (!el.style.width) el.style.width = this._width + 'px';
		if (!el.style.height) el.style.height = this._height + 'px';
		el.width = Math.round(this._width * this._dpr);
		el.height = Math.round(this._height * this._dpr);
		this.dispatchEvent(new FEvent(FEvent.RESIZE));
	}

	invalidate() {}
	clear() {
		const ctx = this._ctx;
		if (!ctx) return;
		ctx.setTransform(1, 0, 0, 1, 0, 0);
		ctx.globalAlpha = 1;
		ctx.globalCompositeOperation = 'source-over';
		ctx.clearRect(0, 0, this._canvas.width, this._canvas.height);
		if (this.color !== null && this.color !== undefined) {
			ctx.fillStyle = rgba(this.color);
			ctx.fillRect(0, 0, this._canvas.width, this._canvas.height);
		}
	}

	/** Renders the display list now. */
	render() {
		if (!this._ctx) return;
		this.clear();
		const ctx = this._ctx;
		const base = new Matrix(this._dpr, 0, 0, this._dpr, 0, 0);
		ctx.save();
		try {
			this._renderChildren(ctx, new Matrix(), IDENTITY_CT, base);
		} finally {
			ctx.restore();
		}
	}

	_start() {
		if (this._running || typeof requestAnimationFrame === 'undefined') return;
		this._running = true;
		this._lastTick = performance.now();
		const loop = (now) => {
			if (!this._canvas) { this._running = false; return; }
			const interval = 1000 / this._frameRate;
			const elapsed = now - this._lastTick;
			if (elapsed >= interval - 1) {
				this._lastTick = elapsed > interval * 4 ? now : this._lastTick + interval;
				this._tick();
			}
			requestAnimationFrame(loop);
		};
		requestAnimationFrame(loop);
	}

	/** Runs one frame: ENTER_FRAME, timelines, frame scripts, render. */
	_tick() {
		inFrameTick = true;
		try {
			for (const o of Array.from(enterFrameRegistry)) {
				try { o.dispatchEvent(new FEvent(FEvent.ENTER_FRAME)); } catch (e) { console.error(e); }
			}
			const clips = [];
			const collect = (o) => {
				if (o instanceof MovieClip) clips.push(o);
				if (o._children) for (const c of o._children) collect(c);
			};
			collect(this);
			for (const c of clips) if (c._stage) c._advance();
			for (const fn of Array.from(afterAdvanceHooks)) { try { fn(); } catch (e) { console.error(e); } }
		} finally {
			inFrameTick = false;
		}
		drainActions();
		if (this._dragTarget) this._dragTarget._updateDrag(this);
		if (this._mouseInside) this._updateOver(null);
		this.render();
	}

	/* --- input --- */

	_toStage(e) {
		const r = this._canvas.getBoundingClientRect();
		return { x: (e.clientX - r.left) * (this._width / (r.width || 1)), y: (e.clientY - r.top) * (this._height / (r.height || 1)) };
	}

	_attach() {
		const el = this._canvas;
		if (!el.hasAttribute('tabindex')) el.setAttribute('tabindex', '0');
		el.style.outline = el.style.outline || 'none';
		el.style.touchAction = el.style.touchAction || 'none';
		const on = (target, type, fn, opts) => { target.addEventListener(type, fn, opts); this._listenersAttached.push([target, type, fn, opts]); };
		this._listenersAttached = [];
		const mouseFlags = (e) => ({ ctrlKey: e.ctrlKey, altKey: e.altKey, shiftKey: e.shiftKey, buttonDown: e.buttons > 0 });

		on(el, 'pointermove', (e) => {
			const p = this._toStage(e);
			this._mouseX = p.x; this._mouseY = p.y; this._mouseInside = true;
			if (this._dragTarget) this._dragTarget._updateDrag(this);
			const t = this._updateOver(e);
			this._mouseEvent(t, FMouseEvent.MOUSE_MOVE, e, mouseFlags(e));
		});
		on(el, 'pointerdown', (e) => {
			const p = this._toStage(e);
			this._mouseX = p.x; this._mouseY = p.y; this._mouseInside = true;
			try { el.setPointerCapture(e.pointerId); } catch (err) {}
			const t = this._updateOver(e);
			this.focus = t === this ? null : t;
			if (e.button === 2) { this._mouseEvent(t, FMouseEvent.RIGHT_MOUSE_DOWN, e, mouseFlags(e)); return; }
			if (e.button === 1) { this._mouseEvent(t, FMouseEvent.MIDDLE_MOUSE_DOWN, e, mouseFlags(e)); return; }
			this._downTarget = t;
			this._mouseEvent(t, FMouseEvent.MOUSE_DOWN, e, mouseFlags(e));
		});
		on(el, 'pointerup', (e) => {
			const p = this._toStage(e);
			this._mouseX = p.x; this._mouseY = p.y;
			const t = this._pick();
			if (e.button === 2) { this._mouseEvent(t, FMouseEvent.RIGHT_MOUSE_UP, e, mouseFlags(e)); this._mouseEvent(t, FMouseEvent.RIGHT_CLICK, e, mouseFlags(e)); return; }
			if (e.button === 1) { this._mouseEvent(t, FMouseEvent.MIDDLE_MOUSE_UP, e, mouseFlags(e)); this._mouseEvent(t, FMouseEvent.MIDDLE_CLICK, e, mouseFlags(e)); return; }
			this._mouseEvent(t, FMouseEvent.MOUSE_UP, e, mouseFlags(e));
			const down = this._downTarget;
			this._downTarget = null;
			if (down && down !== t) this._mouseEvent(down, FMouseEvent.RELEASE_OUTSIDE, e, mouseFlags(e));
			if (down === t) {
				this._mouseEvent(t, FMouseEvent.CLICK, e, mouseFlags(e));
				const now = getTimer();
				if (t.doubleClickEnabled && this._lastClick.target === t && now - this._lastClick.t < 400) {
					this._mouseEvent(t, FMouseEvent.DOUBLE_CLICK, e, mouseFlags(e));
					this._lastClick = { t: 0, target: null };
				} else this._lastClick = { t: now, target: t };
			}
		});
		on(el, 'pointerleave', (e) => {
			this._mouseInside = false;
			this._setOverChain([], null);
			el.style.cursor = '';
		});
		on(el, 'wheel', (e) => {
			const t = this._pick();
			if (t.willTrigger(FMouseEvent.MOUSE_WHEEL)) e.preventDefault();
			this._mouseEvent(t, FMouseEvent.MOUSE_WHEEL, e, Object.assign(mouseFlags(e), { delta: -Math.sign(e.deltaY) * 3 }));
		}, { passive: false });
		on(el, 'contextmenu', (e) => {
			const t = this._pick();
			if (t.willTrigger(FMouseEvent.RIGHT_CLICK) || t.willTrigger(FMouseEvent.RIGHT_MOUSE_DOWN) || t.willTrigger(FMouseEvent.RIGHT_MOUSE_UP)) e.preventDefault();
		});
		const keyActive = () => document.activeElement === el || document.activeElement === document.body || !document.activeElement;
		const keyEvent = (type, e) => {
			const ke = new FKeyboardEvent(type, true, false, e.key && e.key.length === 1 ? e.key.charCodeAt(0) : 0, e.keyCode, e.location,
				e.ctrlKey, e.altKey, e.shiftKey, e.ctrlKey, e.metaKey);
			ke.key = e.key;
			(this._focus && this._focus._stage ? this._focus : this).dispatchEvent(ke);
		};
		on(window, 'keydown', (e) => {
			if (!keyActive()) return;
			keyEvent(FKeyboardEvent.KEY_DOWN, e);
			if (this._focus instanceof TextField && this._focus._handleKey(e)) e.preventDefault();
		});
		on(window, 'keyup', (e) => { if (keyActive()) keyEvent(FKeyboardEvent.KEY_UP, e); });
		on(window, 'paste', (e) => {
			if (this._focus instanceof TextField && this._focus._type === 'input' && keyActive()) {
				const s = (e.clipboardData || window.clipboardData).getData('text');
				const tf = this._focus;
				tf.replaceText(tf._caretIndex, tf._caretIndex, s);
				tf._caretIndex += s.length;
				e.preventDefault();
			}
		});
	}

	_detach() {
		if (this._listenersAttached) for (const [t, type, fn, opts] of this._listenersAttached) t.removeEventListener(type, fn, opts);
		this._listenersAttached = null;
	}

	_mouseEvent(target, type, domEvent, flags) {
		const local = target === this ? new Point(this._mouseX, this._mouseY) : target.globalToLocal(new Point(this._mouseX, this._mouseY));
		const ev = new FMouseEvent(type, type !== FMouseEvent.ROLL_OVER && type !== FMouseEvent.ROLL_OUT, false, local.x, local.y, null,
			flags.ctrlKey, flags.altKey, flags.shiftKey, flags.buttonDown, flags.delta || 0);
		ev.stageX = this._mouseX; ev.stageY = this._mouseY;
		if (domEvent) ev.commandKey = !!domEvent.metaKey;
		target.dispatchEvent(ev);
	}

	/** Finds the InteractiveObject under the mouse (the stage when nothing is hit). */
	_pick() {
		const r = pickTarget(this, this._mouseX, this._mouseY, new Matrix());
		return r && r !== true ? r : this;
	}

	_updateOver(domEvent) {
		const t = this._pick();
		const chain = [];
		for (let o = t; o; o = o._parent) chain.push(o);
		this._setOverChain(chain, t);
		let cursor = '';
		for (const o of chain) {
			if ((o.buttonMode && o.useHandCursor) || (o instanceof SimpleButton && o.useHandCursor)) { cursor = 'pointer'; break; }
			if (o instanceof TextField && o._type === 'input') { cursor = 'text'; break; }
		}
		if (this._canvas) this._canvas.style.cursor = cursor;
		return t;
	}

	_setOverChain(chain, target) {
		const old = this._overChain;
		const oldTarget = old[0] || null;
		if (oldTarget === (chain[0] || null)) { this._overChain = chain; return; }
		const flags = { ctrlKey: false, altKey: false, shiftKey: false, buttonDown: !!this._downTarget };
		if (oldTarget && oldTarget._stage) this._mouseEvent(oldTarget, FMouseEvent.MOUSE_OUT, null, flags);
		for (const o of old) if (chain.indexOf(o) < 0 && o._stage) this._mouseEvent(o, FMouseEvent.ROLL_OUT, null, flags);
		for (let i = chain.length - 1; i >= 0; --i) if (old.indexOf(chain[i]) < 0) this._mouseEvent(chain[i], FMouseEvent.ROLL_OVER, null, flags);
		if (chain[0]) this._mouseEvent(chain[0], FMouseEvent.MOUSE_OVER, null, flags);
		this._overChain = chain;
	}
}
Stage.CANVAS_SET = 'canvasSet';

/**
 * Returns the InteractiveObject hit at stage point (x, y), `true` when only a
 * non-interactive object was hit, or null.
 */
function pickTarget(obj, x, y, pm) {
	if (!obj._visible || obj._maskOwner || obj._clipDepth) return null;
	const m = obj === obj._stage ? pm : obj._getMatrix().clone().concat(pm);
	if (obj._mask && !obj._mask._hitTestGlobal(x, y)) return null;
	if (obj.scrollRect) {
		const p = m.clone().invert().transformPoint(new Point(x, y));
		const r = obj.scrollRect;
		if (p.x < 0 || p.y < 0 || p.x > r.width || p.y > r.height) return null;
		m.copyFrom(new Matrix(1, 0, 0, 1, -r.x, -r.y).concat(m));
	}
	if (obj instanceof DisplayObjectContainer) {
		const kids = obj._children;
		let masks = null;
		for (let i = kids.length - 1; i >= 0; --i) {
			const c = kids[i];
			// respect timeline masks for hit testing
			let maskedOut = false;
			for (let j = i - 1; j >= 0; --j) {
				const mk = kids[j];
				if (mk._clipDepth && c._depth !== undefined && mk._depth < c._depth && c._depth <= mk._clipDepth) {
					const mm = mk._getMatrix().clone().concat(m).invert().transformPoint(new Point(x, y));
					if (!mk._hitTestLocal(mm.x, mm.y)) maskedOut = true;
					break;
				}
			}
			if (maskedOut) continue;
			const r = pickTarget(c, x, y, m);
			if (r === null) continue;
			if (r === true || !obj.mouseChildren) return obj.mouseEnabled && !(obj instanceof Stage) ? obj : true;
			return r;
		}
		const local = m.clone().invert().transformPoint(new Point(x, y));
		if (obj.hitArea ? obj.hitArea._hitTestGlobal(x, y) : obj._hitOwn(local.x, local.y)) return obj.mouseEnabled && !(obj instanceof Stage) ? obj : true;
		return null;
	}
	const local = m.clone().invert().transformPoint(new Point(x, y));
	if (!obj._hitTestLocal(local.x, local.y)) return null;
	if (obj instanceof InteractiveObject) return obj.mouseEnabled ? obj : true;
	return true;
}

/* ------------------------------------------------------------------ */
/* loading                                                             */
/* ------------------------------------------------------------------ */

class URLRequest {
	constructor(url = null) { this.url = url; this.method = 'GET'; this.data = null; this.contentType = null; this.requestHeaders = []; }
}

const URLLoaderDataFormat = { BINARY: 'binary', TEXT: 'text', VARIABLES: 'variables' };

class URLVariables {
	constructor(source) { if (source) this.decode(source); }
	decode(s) { for (const [k, v] of new URLSearchParams(s)) this[k] = v; }
	toString() { const p = new URLSearchParams(); for (const k of Object.keys(this)) p.append(k, this[k]); return p.toString(); }
}

function requestUrl(request) {
	if (typeof request === 'string') return request;
	if (!request || !request.url) throw new ArgumentError('A URLRequest with a url is required');
	return request.url;
}

class URLLoader extends EventDispatcher {
	constructor(request) {
		super();
		this.data = undefined;
		this.dataFormat = URLLoaderDataFormat.TEXT;
		this.bytesLoaded = 0; this.bytesTotal = 0;
		if (request) this.load(request);
	}
	load(request) {
		const url = requestUrl(request);
		const init = { method: request.method || 'GET' };
		if (request.data && init.method !== 'GET') init.body = String(request.data);
		fetch(url, init).then(res => {
			if (!res.ok) throw new Error(res.status + ' ' + res.statusText);
			return this.dataFormat === 'binary' ? res.arrayBuffer() : res.text();
		}).then(data => {
			if (this.dataFormat === 'variables') data = new URLVariables(data);
			this.data = data;
			this.bytesLoaded = this.bytesTotal = data.byteLength || data.length || 0;
			this.dispatchEvent(new FEvent(FEvent.COMPLETE));
		}).catch(err => {
			this.dispatchEvent(new IOErrorEvent(IOErrorEvent.IO_ERROR, false, false, String(err.message || err)));
		});
	}
	close() {}
}

class LoaderInfo extends EventDispatcher {
	constructor(loader) {
		super();
		this.loader = loader;
		this.content = null;
		this.contentType = null;
		this.url = null;
		this.loaderURL = typeof location !== 'undefined' ? location.href : null;
		this.width = 0; this.height = 0;
		this.frameRate = 0;
		this.bytesLoaded = 0; this.bytesTotal = 0;
		this.swfVersion = 0;
	}
}

class Loader extends DisplayObjectContainer {
	constructor() {
		super();
		this.contentLoaderInfo = new LoaderInfo(this);
		this._content = null;
	}
	get content() { return this._content; }

	load(request) {
		const url = requestUrl(request);
		const info = this.contentLoaderInfo;
		info.url = url;
		const ext = (url.split(/[?#]/)[0].match(/\.([a-z0-9]+)$/i) || [])[1];
		const kind = (ext || '').toLowerCase();
		if (kind === 'swf') {
			fetch(url).then(r => { if (!r.ok) throw new Error(r.status + ' ' + r.statusText); return r.arrayBuffer(); })
				.then(buf => this.loadBytes(buf))
				.catch(err => this._fail(err));
			return;
		}
		const img = new Image();
		if (!/^(data|blob):/.test(url) && typeof location !== 'undefined') {
			try { if (new URL(url, location.href).origin !== location.origin) img.crossOrigin = 'anonymous'; } catch (e) {}
		}
		img.onload = () => {
			info.contentType = kind === 'svg' ? 'image/svg+xml' : 'image/' + (kind === 'jpg' ? 'jpeg' : kind || 'png');
			// SVG images are drawn straight from the <img> so they stay sharp when scaled.
			const bmp = new Bitmap(kind === 'svg' ? img : BitmapData.fromImage(img), 'auto', true);
			this._complete(bmp, img.naturalWidth || img.width, img.naturalHeight || img.height);
		};
		img.onerror = () => {
			if (img.crossOrigin) { // retry without CORS; the image will just not be readable by getPixel
				img.crossOrigin = null; img.src = url + ''; img.onerror = () => this._fail(new Error('Could not load ' + url));
				return;
			}
			this._fail(new Error('Could not load ' + url));
		};
		img.src = url;
	}

	/** Loads a SWF (ArrayBuffer/Uint8Array). Requires src/swf/parser.js and src/swf/player.js. */
	loadBytes(bytes) {
		const swf = global.flanvas && global.flanvas.swf;
		if (!swf) { this._fail(new Error('Loading SWF content needs src/swf/parser.js and src/swf/player.js')); return; }
		swf.fromBytes(bytes).then(movie => {
			const info = this.contentLoaderInfo;
			info.contentType = 'application/x-shockwave-flash';
			info.frameRate = movie.frameRate;
			info.swfVersion = movie.swfVersion;
			info.movie = movie;
			this._complete(movie.createRoot(), movie.width, movie.height);
		}).catch(err => this._fail(err));
	}

	_complete(content, w, h) {
		const info = this.contentLoaderInfo;
		if (this._content) this.removeChild(this._content);
		this._content = content;
		info.content = content;
		info.width = w; info.height = h;
		this.addChild(content);
		info.dispatchEvent(new FEvent(FEvent.INIT));
		info.dispatchEvent(new FEvent(FEvent.COMPLETE));
	}
	_fail(err) {
		console.error(err);
		this.contentLoaderInfo.dispatchEvent(new IOErrorEvent(IOErrorEvent.IO_ERROR, false, false, String(err && err.message || err)));
	}
	unload() { if (this._content) { this.removeChild(this._content); this._content = null; this.contentLoaderInfo.content = null; } }
	close() {}
}

/* ------------------------------------------------------------------ */
/* sound, timers, misc                                                 */
/* ------------------------------------------------------------------ */

class SoundTransform { constructor(volume = 1, panning = 0) { this.volume = volume; this.pan = panning; } }

class SoundChannel extends EventDispatcher {
	constructor(audio) {
		super();
		this._audio = audio;
		audio.addEventListener('ended', () => this.dispatchEvent(new FEvent(FEvent.SOUND_COMPLETE || 'soundComplete')));
	}
	get position() { return this._audio.currentTime * 1000; }
	get soundTransform() { return new SoundTransform(this._audio.volume); }
	set soundTransform(t) { this._audio.volume = clamp(t.volume, 0, 1); }
	stop() { this._audio.pause(); }
}

class Sound extends EventDispatcher {
	constructor(stream) { super(); this._url = null; if (stream) this.load(stream); }
	load(stream) { this._url = typeof stream === 'string' ? stream : requestUrl(stream); }
	get length() { return 0; }
	play(startTime = 0, loops = 0, sndTransform = null) {
		const a = new Audio(this._url);
		a.currentTime = startTime / 1000;
		if (loops > 0) { let n = loops; a.addEventListener('ended', () => { if (n-- > 0) { a.currentTime = 0; a.play(); } }); }
		if (sndTransform) a.volume = clamp(sndTransform.volume, 0, 1);
		a.play().catch(() => {});
		return new SoundChannel(a);
	}
}

class Timer extends EventDispatcher {
	constructor(delay, repeatCount = 0) {
		super();
		this.delay = +delay; this.repeatCount = repeatCount; this.currentCount = 0; this._id = null;
	}
	get running() { return this._id !== null; }
	start() {
		if (this._id !== null) return;
		this._id = setInterval(() => {
			this.currentCount++;
			this.dispatchEvent(new TimerEvent(TimerEvent.TIMER));
			if (this.repeatCount && this.currentCount >= this.repeatCount) {
				this.stop();
				this.dispatchEvent(new TimerEvent(TimerEvent.TIMER_COMPLETE));
			}
		}, Math.max(1, this.delay));
	}
	stop() { if (this._id !== null) { clearInterval(this._id); this._id = null; } }
	reset() { this.stop(); this.currentCount = 0; }
}

function navigateToURL(request, windowName = null) {
	const url = requestUrl(request);
	if (!/^(https?:|mailto:|\/|\.|#)/i.test(url) && /^[a-z][a-z0-9+.-]*:/i.test(url)) throw new ArgumentError('Refusing to open ' + url);
	window.open(url, windowName || '_blank');
}

const Keyboard = {
	A: 65, B: 66, C: 67, D: 68, E: 69, F: 70, G: 71, H: 72, I: 73, J: 74, K: 75, L: 76, M: 77, N: 78, O: 79, P: 80,
	Q: 81, R: 82, S: 83, T: 84, U: 85, V: 86, W: 87, X: 88, Y: 89, Z: 90,
	ALTERNATE: 18, BACKQUOTE: 192, BACKSLASH: 220, BACKSPACE: 8, CAPS_LOCK: 20, CAPSLOCK: 20, COMMA: 188, COMMAND: 15,
	CONTROL: 17, DELETE: 46, DOWN: 40, END: 35, ENTER: 13, EQUAL: 187, ESCAPE: 27,
	F1: 112, F2: 113, F3: 114, F4: 115, F5: 116, F6: 117, F7: 118, F8: 119, F9: 120, F10: 121, F11: 122, F12: 123,
	F13: 124, F14: 125, F15: 126, HOME: 36, INSERT: 45, LEFT: 37, LEFTBRACKET: 219, MINUS: 189,
	NUMBER_0: 48, NUMBER_1: 49, NUMBER_2: 50, NUMBER_3: 51, NUMBER_4: 52, NUMBER_5: 53, NUMBER_6: 54, NUMBER_7: 55,
	NUMBER_8: 56, NUMBER_9: 57, NUMPAD: 21, NUMPAD_0: 96, NUMPAD_1: 97, NUMPAD_2: 98, NUMPAD_3: 99, NUMPAD_4: 100,
	NUMPAD_5: 101, NUMPAD_6: 102, NUMPAD_7: 103, NUMPAD_8: 104, NUMPAD_9: 105, NUMPAD_ADD: 107, NUMPAD_DECIMAL: 110,
	NUMPAD_DIVIDE: 111, NUMPAD_ENTER: 108, NUMPAD_MULTIPLY: 106, NUMPAD_SUBTRACT: 109, PAGE_DOWN: 34, PAGE_UP: 33,
	PERIOD: 190, QUOTE: 222, RIGHT: 39, RIGHTBRACKET: 221, SEMICOLON: 186, SHIFT: 16, SLASH: 191, SPACE: 32, TAB: 9, UP: 38
};

const Capabilities = {
	get os() { return typeof navigator !== 'undefined' ? navigator.platform || navigator.userAgent : 'unknown'; },
	get screenResolutionX() { return typeof screen !== 'undefined' ? screen.width : 0; },
	get screenResolutionY() { return typeof screen !== 'undefined' ? screen.height : 0; },
	version: 'FLANVAS ' + VERSION,
	playerType: 'Flanvas'
};

/** A small list wrapper kept from the original API (used by the charting library). */
class ArrayCollection {
	constructor(source = []) { this.source = source; }
	get length() { return this.source.length; }
	get list() { return this.source; }
	addItem(item) { this.source.push(item); }
	addItemAt(item, index) { this.source.splice(index, 0, item); }
	getItemAt(index) { return this.source[index]; }
	getItemIndex(item) { return this.source.indexOf(item); }
	setItemAt(item, index) { this.source[index] = item; }
	removeItemAt(index) { return this.source.splice(index, 1)[0]; }
	removeAll() { this.source.length = 0; }
	contains(item) { return this.source.indexOf(item) >= 0; }
	toArray() { return this.source.slice(); }
	[Symbol.iterator]() { return this.source[Symbol.iterator](); }
}

/** Kept for code written against the original Flanvas: _f.stage, _f.traceDiv, _f.VERSION. */
class MainTimeline extends EventDispatcher {
	constructor() {
		super();
		MainTimeline.instance = this;
		this.traceDiv = undefined;
		this.traceDraw = false;
		this.VERSION = VERSION;
		this._stage = null;
		this._ids = 0;
	}
	get stage() { return this._stage; }
	genId() { return 'instance' + (++this._ids); }
}

/* ------------------------------------------------------------------ */
/* exports                                                             */
/* ------------------------------------------------------------------ */

const globalStage = new Stage();
const _f = new MainTimeline();
_f._stage = globalStage;

const Utils = {
	getTimer, rgba, parseColor,
	virtualContext(ctx = true) { const c = document.createElement('canvas'); return ctx ? c.getContext('2d') : c; },
	strToXml(str) { return new DOMParser().parseFromString(str, 'text/xml'); },
	xmlToStr(xml) { return new XMLSerializer().serializeToString(xml); }
};

const api = {
	VERSION,
	// geometry
	Point, Rectangle, Matrix, ColorTransform, Transform,
	// events
	Event: FEvent, MouseEvent: FMouseEvent, KeyboardEvent: FKeyboardEvent, FocusEvent: FFocusEvent,
	IOErrorEvent, ProgressEvent, TimerEvent, EventDispatcher,
	// display
	DisplayObject, InteractiveObject, DisplayObjectContainer, Shape, Sprite, MovieClip, FrameLabel, SimpleButton,
	Stage, Bitmap, BitmapData, Graphics, Loader, LoaderInfo,
	CapStyle, JointStyle, LineCap, LineJoin, LineScaleMode, GradientType, SpreadMethod, InterpolationMethod,
	GraphicsPathCommand, BlendMode,
	// filters
	BitmapFilter, DropShadowFilter, GlowFilter, BlurFilter, ColorMatrixFilter,
	// text
	TextField, TextFormat, TextFieldAutoSize, TextFieldType, TextFormatAlign,
	// net / media / utils
	URLRequest, URLLoader, URLLoaderDataFormat, URLVariables, navigateToURL, Sound, SoundChannel, SoundTransform,
	Timer, Keyboard, Capabilities, ArrayCollection, ArgumentError, Utils, getTimer, trace,
	stage: globalStage, _f,
	// internals used by the SWF player
	_internal: { solidStyle, gradientStyle, GraphicsItem, Bounds, cssColor, parseColor, drainActions, queueAction: (fn) => { actionQueue.push(fn); }, afterAdvanceHooks, IDENTITY_CT }
};

// AS3-style package namespace from the original library
const com = global.com || {};
com.flanvas = Object.assign(com.flanvas || {}, {
	core: { FlanvasSprite: Sprite, UIComponent: Sprite },
	display: { DisplayObject, InteractiveObject, DisplayObjectContainer, Shape, Sprite, MovieClip, SimpleButton, Stage, Bitmap, BitmapData, Graphics, Loader, LoaderInfo, CapStyle, JointStyle, GradientType, SpreadMethod, BlendMode },
	events: { Event: FEvent, MouseEvent: FMouseEvent, KeyboardEvent: FKeyboardEvent, FocusEvent: FFocusEvent, IOErrorEvent, ProgressEvent, TimerEvent, EventDispatcher },
	filters: { BitmapFilter, DropShadowFilter, GlowFilter, BlurFilter },
	geom: { Point, Rectangle, Matrix, ColorTransform, Transform },
	managers: {},
	media: { Sound, SoundChannel, SoundTransform },
	net: { URLRequest, URLLoader, URLLoaderDataFormat, URLVariables, navigateToURL },
	system: { Capabilities },
	text: { TextField, TextFormat, TextFieldAutoSize, TextFieldType, TextFormatAlign },
	ui: { Keyboard },
	utils: { Timer, getTimer }
});

global.com = com;
global.flanvas = Object.assign(global.flanvas || {}, api);

// Bare globals, as the original library exposed them. The DOM's Event,
// MouseEvent, KeyboardEvent and FocusEvent are not replaced: the AS3 constants
// are added to them instead, so `Event.ENTER_FRAME` works and
// `dispatchEvent(new Event('x'))` is converted automatically.
const globals = {
	Point, Rectangle, Matrix, ColorTransform, Transform, EventDispatcher, IOErrorEvent, ProgressEvent, TimerEvent,
	DisplayObject, InteractiveObject, DisplayObjectContainer, Shape, Sprite, MovieClip, SimpleButton, Stage, Bitmap,
	BitmapData, Graphics, Loader, LoaderInfo, CapStyle, JointStyle, LineCap, LineJoin, LineScaleMode, GradientType,
	SpreadMethod, InterpolationMethod, BlendMode, DropShadowFilter, GlowFilter, BlurFilter, ColorMatrixFilter, TextField, TextFormat,
	TextFieldAutoSize, TextFieldType, TextFormatAlign, URLRequest, URLLoader, URLLoaderDataFormat, URLVariables,
	navigateToURL, Sound, SoundChannel, Timer, Keyboard, ArrayCollection, ArgumentError, Utils, getTimer, trace,
	stage: globalStage, _f
};
for (const k in globals) global[k] = globals[k];
const nativeEvents = [[global.Event, FEvent], [global.MouseEvent, FMouseEvent], [global.KeyboardEvent, FKeyboardEvent], [global.FocusEvent, FFocusEvent]];
for (const [nat, ours] of nativeEvents) {
	if (!nat) continue;
	for (const k of Object.keys(ours)) if (/^[A-Z_]+$/.test(k) && !(k in nat)) { try { nat[k] = ours[k]; } catch (e) {} }
}

})(typeof window !== 'undefined' ? window : globalThis);
