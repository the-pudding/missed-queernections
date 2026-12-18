<script>
    import { colors } from "$runes/misc.svelte.js";

    let {
        circle,
        fill,
        centerX,
        progress = 1, // the segment's shared 0..1 animation progress (from NEWTimeline)
        isPick,
        pickLetter,
        isDimmed,
        isFilteredOut = false, // hidden by the nav key filter: no clicks, no animation
        nearView = true, // near the viewport: only then do pick rings animate
        onhover,
        onleave,
        hoveredEventName,
        isPlayingAudio = false,
        onclick = undefined,
        // false: the duplicate dot of a pick shown on both sides. Still
        // clickable, but hidden from screen readers and never focused, not
        // even by a click (a focused aria-hidden element is blocked by browsers)
        focusable = true
    } = $props();

    let isHoveredAcrossTimeline = $derived(hoveredEventName === circle.event);
	const isCenterMatch = $derived(
        Boolean(circle.isCenterMatch) || Math.abs(circle.cx - centerX) < 1
    );
    const r = $derived(isPick || isCenterMatch ? 14 : 7);
    // Filtered-out picks stay drawn (faded) but can't be clicked or hovered
    const isInteractive = $derived(isPick && !isFilteredOut);
    // The rings animate r/stroke-width forever (a repaint every frame), so
    // they only exist while the pick is near the viewport
    const showPickRings = $derived(isPick && pickAtCenter && !isFilteredOut && nearView);
    // Click/tap target radius for picks; bigger than the visible dot
    const hitRadius = 36;

    // On-screen x comes from the segment's shared progress, the same value
    // its line pieces are drawn from, so the dot stays exactly on its line
    const shownCx = $derived(circle.laneX + circle.pullDx * progress);

    // Pick icon/rings show once the dot has actually settled at the center
    const pickAtCenter = $derived(
        Boolean(isPick) && Math.abs(shownCx - circle.cx) < 0.5 && Math.abs(circle.cx - centerX) < 1
    );
</script>

<g
    class="circle-container"
    transform="translate({shownCx}, {circle.cy})"
    class:is-active-hover={isHoveredAcrossTimeline}
    class:is-dimmed={isDimmed}
    class:is-pick={isInteractive}
    class:is-filtered-out={isFilteredOut}
    role={isInteractive && focusable ? "button" : "presentation"}
    aria-label={isInteractive && focusable ? `Open more about ${circle.event}` : undefined}
    tabindex={isInteractive && focusable ? 0 : undefined}
    aria-hidden={isInteractive && !focusable ? "true" : undefined}
    onclick={isInteractive ? onclick : undefined}
    onkeydown={isInteractive ? (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onclick?.(); } } : undefined}
    onmouseenter={isFilteredOut ? undefined : onhover}
    onmouseleave={isFilteredOut ? undefined : onleave}
>
    <!-- Invisible, larger click target for picks (outside pulse-wrapper so it doesn't scale) -->
    {#if isInteractive}
        <circle cx={0} cy={0} r={hitRadius} class="hit-area" />
    {/if}

    <!-- Scalable inner group containing all visuals (dot, shockwave, icons) -->
    <g class="pulse-wrapper" class:audio-pulsing={isPlayingAudio && !isFilteredOut}>
        {#if showPickRings}
            {#each colors as color, i}
                <circle
                    cx={0}
                    cy={0}
                    {r}
                    fill="none"
                    stroke="{color}"
                    stroke-width="1"
                    class="shockwave shockwave-infinite"
                    style="animation-delay: {i * 150}ms;"
                />
            {/each}
        {/if}

        <circle
            cx={0}
            cy={0}
            {r}
            {fill}
            stroke-width="2"
            style="transform: scale({isHoveredAcrossTimeline ? 1.25 : 1})"
        />

        {#if isPick && pickAtCenter}
            {#if pickLetter == "Y"}
                <g transform="scale(0.7) translate(-10, -11)">
                    <path d="M10,0C4.5,0,0,4.5,0,10v7c0,1.7,1.3,3,3,3h1c1.7,0,3-1.3,3-3v-3c0-1.7-1.3-3-3-3h-2v-1C2,5.6,5.6,2,10,2s8,3.6,8,8v1h-2c-1.7,0-3,1.3-3,3v3c0,1.7,1.3,3,3,3h1c1.7,0,3-1.3,3-3v-7C20,4.5,15.5,0,10,0Z"/>
                </g>
            {:else}
                <g transform="scale(0.7) translate(-9, -10)">
                    <path d="M18,2v10c0,3.3-2.7,6-6,6s-1-.4-1-1v-2c0-.6.4-1,1-1,1.1,0,2-.9,2-2v-1c0-.6-.4-1-1-1-1.1,0-2-.9-2-2V2c0-1.1.9-2,2-2h3c1.1,0,2,.9,2,2ZM5,0h-3C.9,0,0,.9,0,2v6c0,1.1.9,2,2,2s1,.4,1,1v1c0,1.1-.9,2-2,2s-1,.4-1,1v2c0,.6.4,1,1,1,3.3,0,6-2.7,6-6V2c0-1.1-.9-2-2-2Z"/>
                </g>
            {/if}
        {/if}
    </g>
</g>

<style>
    .circle-container {
        transition: opacity 400ms ease;
        cursor: default;
        pointer-events: all;
        outline: none;
    }

    .circle-container.is-pick {
        cursor: pointer;
    }

    .hit-area {
        fill: transparent;
        pointer-events: all;
    }

    .circle-container.is-dimmed {
        opacity: 0.1;
    }

    .circle-container.is-filtered-out {
        pointer-events: none;
    }

    /* INNER GROUP TRANSFORM ORIGIN & PULSE */
    .pulse-wrapper {
        transform-origin: 0 0;
        transition: transform 300ms cubic-bezier(0.25, 0.46, 0.45, 0.94);
    }

    @keyframes audio-group-pulse {
        0% {
            transform: scale(1);
        }
        30% {
            transform: scale(1.5); /* Dramatic peak pop */
        }
        100% {
            transform: scale(1);
        }
    }

    .pulse-wrapper.audio-pulsing {
        animation: audio-group-pulse 0.8s cubic-bezier(0.22, 1, 0.36, 1) infinite;
    }

    /* SHOCKWAVE RIPPLES */
    @keyframes shockwave {
        from {
            r: 0;
            opacity: 0.8;
            stroke-width: 3px;
        }
        to {
            r: 100px;
            opacity: 0;
            stroke-width: 0px;
        }
    }

    .shockwave {
        fill: none;
        stroke-width: 4px;
        opacity: 0.8;
        animation: shockwave 1.5s ease-out forwards;
        pointer-events: none;
    }

    .shockwave-infinite {
        animation-iteration-count: infinite;
    }
</style>