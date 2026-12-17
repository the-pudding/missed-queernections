<script>
    import { interpolateString } from "d3";
    import { follow } from "$utils/tween.svelte.js";

    let { d, stroke, pathStrokeWidth } = $props();

    // Path shape is tweened in JS (shared with circles and tooltips) instead of
    // a CSS `d` transition: older Safari can't animate `d`, newer Safari
    // animates it out of step with the circles
    const shownD = follow(() => d, interpolateString);
</script>

<path
    d={shownD.current}
    stroke={stroke}
    stroke-width={pathStrokeWidth}
    fill="none"
    stroke-linecap="round"
    stroke-linejoin="round"
/>

<style>
    path {
        shape-rendering: geometricPrecision;
        pointer-events: none;
    }
</style>
