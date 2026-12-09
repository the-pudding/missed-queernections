/**
 * Lifts an element off the page and tilts it toward the mouse, tracked
 * across the whole viewport. Pairs with the global styles in styles/tilt.css.
 *
 * example:
 * <div class="img-wrapper" use:tilt>
 * <div class="img-wrapper" use:tilt={{ maxTilt: 4, enabled: isOpen }}>
 *
 * optional params
 *   maxTilt  – degrees of rotation at the viewport edges (default 2)
 *   enabled  – when false, the element settles flat and ignores the mouse (default true)
 *
 * Sets on the node: class "tilt", class "is-lifted" while tracking, and the CSS vars
 * --tilt-x, --tilt-y, --shadow-x, --shadow-y, --glare-x, --glare-y.
 * Touch/pen input is ignored; the element only moves for a mouse.
 */

export default function tilt(node, params = {}) {
	let { maxTilt = 2, enabled = true } = params;
	let frame = null;
	let last = null;

	node.classList.add("tilt");

	function apply(px, py, lifted) {
		const x = (0.5 - py) * 2 * maxTilt;
		const y = (px - 0.5) * 2 * maxTilt;
		node.style.setProperty("--tilt-x", `${x}deg`);
		node.style.setProperty("--tilt-y", `${y}deg`);
		node.style.setProperty("--shadow-x", `${-y * 2}px`);
		node.style.setProperty("--shadow-y", `${x * 2 + 24}px`);
		node.style.setProperty("--glare-x", `${px * 100}%`);
		node.style.setProperty("--glare-y", `${py * 100}%`);
		node.classList.toggle("is-lifted", lifted);
	}

	function reset() {
		if (frame) cancelAnimationFrame(frame);
		frame = null;
		last = null;
		apply(0.5, 0.5, false);
	}

	function handleMove(e) {
		if (!enabled || e.pointerType !== "mouse") return;
		last = {
			px: Math.min(1, Math.max(0, e.clientX / window.innerWidth)),
			py: Math.min(1, Math.max(0, e.clientY / window.innerHeight))
		};
		// At most one style write per frame
		if (!frame) {
			frame = requestAnimationFrame(() => {
				frame = null;
				if (last && enabled) apply(last.px, last.py, true);
			});
		}
	}

	// mouseout with no relatedTarget = the mouse left the browser window
	function handleOut(e) {
		if (!e.relatedTarget) reset();
	}

	window.addEventListener("pointermove", handleMove, { passive: true });
	window.addEventListener("mouseout", handleOut);
	reset();

	return {
		update(newParams = {}) {
			({ maxTilt = 2, enabled = true } = newParams);
			if (!enabled) reset();
		},
		destroy() {
			window.removeEventListener("pointermove", handleMove);
			window.removeEventListener("mouseout", handleOut);
			if (frame) cancelAnimationFrame(frame);
			node.classList.remove("tilt", "is-lifted");
		}
	};
}
