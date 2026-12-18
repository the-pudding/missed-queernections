import { untrack } from "svelte";
import { prefersReducedMotion } from "svelte/motion";
import { interpolateNumber, easeQuadOut } from "d3";

// Shared timing for everything that moves when a timeline segment activates
// (paths, circles, tooltips), so they all move in lockstep. Matches the old
// CSS timing: 300ms cubic-bezier(0.25, 0.46, 0.45, 0.94) = ease-out-quad.
export const MOVE_MS = 300;

// One start time for every tween kicked off by the same update. Effects in a
// single flush run one after another, and the dots' new positions only come
// after the whole timeline (circles, tooltip layout) is recomputed, so on a
// phone they'd start tens of ms after their path and trail it the whole way.
let batchStart = null;
function sharedStart() {
	if (batchStart === null) {
		batchStart = performance.now();
		// Cleared once this synchronous flush is done
		queueMicrotask(() => (batchStart = null));
	}
	return batchStart;
}

/**
 * Follow a reactive value with a JS tween. Call during component init.
 * Returns { current }: the on-screen value.
 *
 * Done in JS rather than CSS transitions because Safari can't transition the
 * SVG `d` property and its CSS timing drifts from a JS tween.
 */
export function follow(getTarget, interpolate = interpolateNumber) {
	let shown = $state(untrack(getTarget));

	$effect(() => {
		const target = getTarget();
		// Start from whatever is on screen, so interrupted moves stay smooth
		const from = untrack(() => shown);
		if (from === target || from == null || prefersReducedMotion.current) {
			shown = target;
			return;
		}
		const interp = interpolate(from, target);
		// Timed from when the target changed (not the first frame), so moves
		// keep their own start times: Safari delays rAF while scrolling, and
		// timing from the first frame bunched staggered moves together.
		// t is clamped to 0–1 because Safari's rAF timestamps can be earlier
		// than performance.now(), which gave a negative t and an overshoot.
		const start = sharedStart();
		let raf = requestAnimationFrame(function step(now) {
			const t = Math.max(0, Math.min(1, (now - start) / MOVE_MS));
			shown = t < 1 ? interp(easeQuadOut(t)) : target;
			if (t < 1) raf = requestAnimationFrame(step);
		});
		return () => cancelAnimationFrame(raf);
	});

	return {
		get current() {
			return shown;
		}
	};
}
