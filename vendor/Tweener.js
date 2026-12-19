/**
 * Tweener for Flanvas.
 *
 * A compact rewrite of the caurina Tweener API (Zeh Fernando, Nate Chatellier,
 * Arthur Debert; MIT license) with the Robert Penner easing equations.
 *
 *   Tweener.addTween(box, {x: 200, alpha: 0.5, time: 2, delay: 0.5,
 *                          transition: 'easeOutBounce', onComplete: fn});
 *
 * Supported parameters: time, delay, transition (name or function(t, b, c, d)),
 * useFrames, onStart, onUpdate, onComplete (+ ...Params, ...Scope), rounded.
 * Also: removeTweens, removeAllTweens, pauseTweens, resumeTweens,
 * pauseAllTweens, resumeAllTweens, isTweening, getTweens, getTweenCount,
 * addCaller, registerTransition, setTimeScale.
 */
(function (global) {
'use strict';

const PI = Math.PI;

function bounceOut(t, b, c, d) {
	if ((t /= d) < (1 / 2.75)) return c * (7.5625 * t * t) + b;
	if (t < (2 / 2.75)) return c * (7.5625 * (t -= (1.5 / 2.75)) * t + .75) + b;
	if (t < (2.5 / 2.75)) return c * (7.5625 * (t -= (2.25 / 2.75)) * t + .9375) + b;
	return c * (7.5625 * (t -= (2.625 / 2.75)) * t + .984375) + b;
}
function elasticIn(t, b, c, d, p) {
	if (t === 0) return b; if ((t /= d) === 1) return b + c;
	const per = (p && p.period) || d * .3; let a = p && p.amplitude, s;
	if (!a || a < Math.abs(c)) { a = c; s = per / 4; } else s = per / (2 * PI) * Math.asin(c / a);
	return -(a * Math.pow(2, 10 * (t -= 1)) * Math.sin((t * d - s) * (2 * PI) / per)) + b;
}
function elasticOut(t, b, c, d, p) {
	if (t === 0) return b; if ((t /= d) === 1) return b + c;
	const per = (p && p.period) || d * .3; let a = p && p.amplitude, s;
	if (!a || a < Math.abs(c)) { a = c; s = per / 4; } else s = per / (2 * PI) * Math.asin(c / a);
	return a * Math.pow(2, -10 * t) * Math.sin((t * d - s) * (2 * PI) / per) + c + b;
}
function inOut(fin, fout) {
	return (t, b, c, d, p) => t < d / 2 ? fin(t * 2, b, c / 2, d, p) : fout(t * 2 - d, b + c / 2, c / 2, d, p);
}
function outIn(fin, fout) {
	return (t, b, c, d, p) => t < d / 2 ? fout(t * 2, b, c / 2, d, p) : fin(t * 2 - d, b + c / 2, c / 2, d, p);
}
const pow = (n) => ({
	in: (t, b, c, d) => c * Math.pow(t / d, n) + b,
	out: (t, b, c, d) => c * (1 - Math.pow(1 - t / d, n)) + b
});
const quad = pow(2), cubic = pow(3), quart = pow(4), quint = pow(5);
const sine = {
	in: (t, b, c, d) => -c * Math.cos(t / d * (PI / 2)) + c + b,
	out: (t, b, c, d) => c * Math.sin(t / d * (PI / 2)) + b
};
const expo = {
	in: (t, b, c, d) => t === 0 ? b : c * Math.pow(2, 10 * (t / d - 1)) + b - c * 0.001,
	out: (t, b, c, d) => t === d ? b + c : c * 1.001 * (-Math.pow(2, -10 * t / d) + 1) + b
};
const circ = {
	in: (t, b, c, d) => -c * (Math.sqrt(1 - (t /= d) * t) - 1) + b,
	out: (t, b, c, d) => c * Math.sqrt(1 - (t = t / d - 1) * t) + b
};
const back = {
	in: (t, b, c, d, p) => { const s = (p && p.overshoot) || 1.70158; return c * (t /= d) * t * ((s + 1) * t - s) + b; },
	out: (t, b, c, d, p) => { const s = (p && p.overshoot) || 1.70158; return c * ((t = t / d - 1) * t * ((s + 1) * t + s) + 1) + b; }
};
const bounce = { in: (t, b, c, d) => c - bounceOut(d - t, 0, c, d) + b, out: bounceOut };
const elastic = { in: elasticIn, out: elasticOut };

const transitions = { linear: (t, b, c, d) => c * t / d + b };
for (const [name, e] of Object.entries({ quad, cubic, quart, quint, sine, expo, circ, back, bounce, elastic })) {
	transitions['easein' + name] = e.in;
	transitions['easeout' + name] = e.out;
	transitions['easeinout' + name] = inOut(e.in, e.out);
	transitions['easeoutin' + name] = outIn(e.in, e.out);
}
transitions.easenone = transitions.linear;

const RESERVED = new Set(['time', 'delay', 'useFrames', 'skipUpdates', 'transition', 'transitionParams', 'onStart', 'onUpdate',
	'onComplete', 'onOverwrite', 'onError', 'rounded', 'onStartParams', 'onUpdateParams', 'onCompleteParams', 'onOverwriteParams',
	'onStartScope', 'onUpdateScope', 'onCompleteScope', 'onOverwriteScope', 'onErrorScope', 'quickAdd', 'count', 'onCaller', 'onCallerParams', 'onCallerScope']);

let tweens = [];
let timeScale = 1;
let running = false;
let frameCount = 0;
let lastNow = 0;
let clock = 0; // seconds, scaled by timeScale

function now() { return (typeof performance !== 'undefined' ? performance.now() : Date.now()) / 1000; }

function ensureRunning() {
	if (running) return;
	running = true;
	lastNow = now();
	const raf = global.requestAnimationFrame || ((fn) => setTimeout(() => fn(), 16));
	const step = () => {
		const n = now();
		clock += (n - lastNow) * timeScale;
		lastNow = n;
		frameCount++;
		update();
		if (tweens.length) raf(step); else running = false;
	};
	raf(step);
}

function call(fn, scope, params, fallback) {
	if (typeof fn !== 'function') return;
	try { fn.apply(scope || fallback, params || []); } catch (e) { console.error(e); }
}

function update() {
	const list = tweens.slice();
	for (const tw of list) {
		if (tw.paused || tw.removed) continue;
		const t = tw.useFrames ? frameCount : clock;
		if (t < tw.start) continue;
		if (!tw.started) {
			tw.started = true;
			for (const p of tw.props) if (p.from === undefined) p.from = +tw.target[p.name] || 0;
			call(tw.onStart, tw.onStartScope, tw.onStartParams, tw.target);
		}
		const elapsed = t - tw.start;
		const done = elapsed >= tw.duration;
		for (const p of tw.props) {
			let v = done || tw.duration <= 0 ? p.to : tw.transition(elapsed, p.from, p.to - p.from, tw.duration, tw.transitionParams);
			if (tw.rounded) v = Math.round(v);
			tw.target[p.name] = v;
		}
		call(tw.onUpdate, tw.onUpdateScope, tw.onUpdateParams, tw.target);
		if (tw.caller) {
			while (tw.calls < tw.count && elapsed >= tw.duration * (tw.calls / Math.max(1, tw.count - 1))) {
				tw.calls++;
				call(tw.onCaller, tw.onCallerScope, tw.onCallerParams, tw.target);
			}
		}
		if (done) {
			tw.removed = true;
			tweens = tweens.filter(x => x !== tw);
			call(tw.onComplete, tw.onCompleteScope, tw.onCompleteParams, tw.target);
		}
	}
}

function resolveTransition(tr) {
	if (typeof tr === 'function') return tr;
	const f = transitions[String(tr || 'easeOutExpo').toLowerCase()];
	if (!f) { console.warn('Tweener: unknown transition ' + tr + ', using linear'); return transitions.linear; }
	return f;
}

function targetsOf(scopes) { return Array.isArray(scopes) ? scopes : [scopes]; }

const Tweener = {
	addTween(scopes, params) {
		if (!scopes) return false;
		params = params || {};
		for (const target of targetsOf(scopes)) {
			const props = [];
			for (const k in params) if (!RESERVED.has(k)) props.push({ name: k, to: +params[k], from: undefined });
			// a new tween overwrites the same properties on the same target
			for (const tw of tweens) {
				if (tw.target !== target) continue;
				const before = tw.props.length;
				tw.props = tw.props.filter(p => !props.some(q => q.name === p.name));
				if (tw.props.length !== before) call(tw.onOverwrite, tw.onOverwriteScope, tw.onOverwriteParams, target);
			}
			tweens = tweens.filter(tw => tw.props.length || tw.caller);
			this._add(target, params, props, false);
		}
		ensureRunning();
		return true;
	},
	addCaller(scopes, params) {
		for (const target of targetsOf(scopes)) this._add(target, params, [], true);
		ensureRunning();
		return true;
	},
	_add(target, params, props, caller) {
		const useFrames = !!params.useFrames;
		const base = useFrames ? frameCount : clock;
		tweens.push({
			target, props, caller, useFrames,
			start: base + (+params.delay || 0),
			duration: +params.time || 0,
			transition: resolveTransition(params.transition),
			transitionParams: params.transitionParams,
			rounded: !!params.rounded,
			onStart: params.onStart, onStartParams: params.onStartParams, onStartScope: params.onStartScope,
			onUpdate: params.onUpdate, onUpdateParams: params.onUpdateParams, onUpdateScope: params.onUpdateScope,
			onComplete: params.onComplete, onCompleteParams: params.onCompleteParams, onCompleteScope: params.onCompleteScope,
			onOverwrite: params.onOverwrite, onOverwriteParams: params.onOverwriteParams, onOverwriteScope: params.onOverwriteScope,
			onCaller: params.onCaller, onCallerParams: params.onCallerParams, onCallerScope: params.onCallerScope,
			count: params.count || 1, calls: 0,
			paused: false, started: false, removed: false
		});
	},
	removeTweens(target, ...names) {
		let removed = false;
		for (const tw of tweens) {
			if (tw.target !== target) continue;
			if (names.length) tw.props = tw.props.filter(p => names.indexOf(p.name) < 0);
			else tw.props = [];
			removed = true;
		}
		tweens = tweens.filter(tw => tw.props.length || (tw.caller && names.length));
		return removed;
	},
	removeAllTweens() { const had = tweens.length > 0; tweens = []; return had; },
	pauseTweens(target) { let n = false; for (const tw of tweens) if (tw.target === target) { tw.paused = true; tw.pausedAt = tw.useFrames ? frameCount : clock; n = true; } return n; },
	resumeTweens(target) {
		let n = false;
		for (const tw of tweens) if (tw.target === target && tw.paused) { tw.start += (tw.useFrames ? frameCount : clock) - tw.pausedAt; tw.paused = false; n = true; }
		return n;
	},
	pauseAllTweens() { for (const tw of tweens) if (!tw.paused) { tw.paused = true; tw.pausedAt = tw.useFrames ? frameCount : clock; } return tweens.length > 0; },
	resumeAllTweens() { for (const tw of tweens) if (tw.paused) { tw.start += (tw.useFrames ? frameCount : clock) - tw.pausedAt; tw.paused = false; } return tweens.length > 0; },
	isTweening(target) { return tweens.some(tw => tw.target === target); },
	getTweens(target) { const out = []; for (const tw of tweens) if (tw.target === target) for (const p of tw.props) out.push(p.name); return out; },
	getTweenCount(target) { return this.getTweens(target).length; },
	registerTransition(name, fn) { transitions[String(name).toLowerCase()] = fn; },
	setTimeScale(s) { timeScale = +s; },
	/** Advances all tweens by `seconds` (for tests and manual stepping). */
	step(seconds) { clock += seconds * timeScale; frameCount++; update(); },
	transitions
};

global.Tweener = Tweener;
if (typeof module === 'object' && module.exports) module.exports = Tweener;
})(typeof window !== 'undefined' ? window : globalThis);
