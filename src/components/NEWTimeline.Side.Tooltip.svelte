<script>
    import { addedEvents, userId, famous, isTouch } from "$runes/misc.svelte.js";
    import * as db from "$utils/database.js";
    import { fade } from "svelte/transition";
    import { onDestroy, untrack } from "svelte";
    import { MOVE_MS } from "$utils/tween.svelte.js";

    let {
        circle,
        sideData,
        fill,
        isCenter,
        isPick = false,
        uniqueId,
        hoveredId,
        hoveredEventName,
        onhover,
        onleave,
        dy = 0, // vertical nudge from the parent's collision-avoidance pass
        below = false, // center tooltips only: sit under the dot instead of over it
        dotCx = undefined, // the dot's x, when the tooltip isn't placed at it (collapsed split events)
        maxWidth = null, // px cap for side tooltips so long text wraps instead of running off screen
        onmeasure,
        onfocuschange // (focused: boolean) when keyboard focus enters/leaves the tooltip
    } = $props();

    // Tooltips don't travel with their dot: when the dot starts moving the
    // tooltip hides at once, jumps to its new spot, and fades back in once
    // the dot's move (MOVE_MS, shared with paths/circles) is over.
    const watchedCx = $derived(dotCx ?? circle.cx);
    let settled = $state(true);
    let lastCx = untrack(() => watchedCx); // no hiding on first render
    let settleTimer = null;
    $effect(() => {
        const x = watchedCx;
        if (x === lastCx) return;
        lastCx = x;
        settled = false;
        clearTimeout(settleTimer);
        settleTimer = setTimeout(() => (settled = true), MOVE_MS);
    });

    // offsetHeight ignores the hover scale transform, so this stays stable
    let contentHeight = $state(0);
    let contentWidth = $state(0);
    $effect(() => {
        if (contentHeight) onmeasure?.(contentHeight, contentWidth);
    });

    let isAdded = $derived(
        $addedEvents.includes(String(circle.event ?? "").trim())
    );

    // --- HOVER INTENT LOGIC ---
    let hoverTimeout = null;

    // Touch screens get no tooltip hover: a tap would otherwise fire an
    // emulated mouseenter and leave the tooltip stuck enlarged
    function handleMouseEnter() {
        if (isTouch.current) return;
        clearTimeout(hoverTimeout);
        // Wait 120ms to confirm hover is intentional (not just scrolling past)
        hoverTimeout = setTimeout(() => {
            onhover?.();
        }, 120);
    }

    function handleMouseLeave() {
        if (isTouch.current) return;
        clearTimeout(hoverTimeout);
        onleave?.();
    }

    onDestroy(() => {
        clearTimeout(hoverTimeout);
        clearTimeout(settleTimer);
    });
    // ---------------------------

    function handleClick(e) {
        e.stopPropagation();
        const eventKey = String(circle.event ?? "").trim();
        if (!eventKey) return;
        if ($addedEvents.includes(eventKey)) {
            $addedEvents = $addedEvents.filter((ev) => ev !== eventKey);
        } else {
            $addedEvents = [...$addedEvents, eventKey];
        }
        db.insert({ user_id: $userId, events: $addedEvents, famous: $famous });
    }
</script>

<div
    out:fade={{ duration: 250 }}
    class="html-tooltip"
    class:side-jan={sideData.side === "jan"}
    class:side-ashlee={sideData.side === "ashleé"}
    class:is-center={isCenter}
    class:is-below={isCenter && below}
    class:is-hovered={hoveredId === uniqueId}
    class:is-dimmed={hoveredId !== null && hoveredEventName !== circle.event}
    class:is-moving={!settled}
    class:is-active-hover={hoveredEventName === circle.event}
    class:is-added={isAdded}
    onfocusin={() => onfocuschange?.(true)}
    onfocusout={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) onfocuschange?.(false);
    }}
    style="left: {circle.cx}px; top: {circle.cy + dy}px;{maxWidth != null ? ` max-width: ${maxWidth}px;` : ''}"
>
    <div
        class="tooltip-content"
        bind:offsetHeight={contentHeight}
        bind:offsetWidth={contentWidth}
        role="tooltip"
        onmouseenter={handleMouseEnter}
        onmouseleave={handleMouseLeave}
    >
        <button
            class="add-btn"
            onclick={handleClick}
            aria-label={`Add ${circle.event} to your events`}
            aria-pressed={isAdded}
        >
            <svg
                width="8"
                height="8"
                viewBox="-5 -5 10 10"
                class="icon"
                class:rotated={isAdded}
            >
                <line
                    x1="0"
                    y1="-3.75"
                    x2="0"
                    y2="3.75"
                    stroke="white"
                    stroke-width="2"
                    stroke-linecap="butt"
                />
                <line
                    x1="-3.75"
                    y1="0"
                    x2="3.75"
                    y2="0"
                    stroke="white"
                    stroke-width="2"
                    stroke-linecap="butt"
                />
            </svg>
        </button>
        <p class="date">{circle.date}</p>
        <p class="event">{circle.event}</p>
        {#if circle.eventSecondary}
            <p class="event-secondary">{circle.eventSecondary}</p>
        {/if}
    </div>
</div>

<style>
    .html-tooltip {
        position: absolute;
        width: max-content;
        max-width: 300px;
        pointer-events: none;
        z-index: 1;
        /* `left` jumps while hidden (see is-moving); top/transform ease here */
        transition:
            top 300ms cubic-bezier(0.25, 0.46, 0.45, 0.94),
            transform 300ms cubic-bezier(0.25, 0.46, 0.45, 0.94),
            opacity 300ms cubic-bezier(0.25, 0.46, 0.45, 0.94);
    }

    /* Center tooltips take precedence over side ones */
    .html-tooltip.is-center {
        z-index: 2;
    }

    .html-tooltip.is-hovered,
    .html-tooltip.is-active-hover {
        z-index: 101; /* Pop to the very top */
        opacity: 1 !important;
    }

    /* Hidden instantly while the dot moves; the base opacity transition
       fades it back in once settled */
    .html-tooltip.is-moving {
        opacity: 0 !important;
        transition:
            top 300ms cubic-bezier(0.25, 0.46, 0.45, 0.94),
            transform 300ms cubic-bezier(0.25, 0.46, 0.45, 0.94),
            opacity 0s;
    }

    .html-tooltip.is-moving .tooltip-content {
        pointer-events: none;
    }

    /* 0.5 keeps dimmed tooltips readable: white on gray-900 at 0.5 is
       4.9:1 (WCAG AA needs 4.5:1); 0.2 was 1.8:1 */
    .html-tooltip.is-dimmed {
        opacity: 0.5;
        transition: opacity 300ms ease;
    }

    .html-tooltip.is-active-hover .tooltip-content {
        transform: scale(1.125);
        z-index: 100; /* Ensure the scaled tooltip is on top of neighbors */
    }

    .html-tooltip.side-jan {
        transform: translate(calc(-100% - 14px), -50%);
    }

    /* ASHLEÉ'S SIDE: Stick to the left of the dot */
    .html-tooltip.side-ashlee {
        transform: translate(14px, -50%);
    }

    /* CENTER MATCH: Move above the dot so it doesn't overlap either side */
    .html-tooltip.is-center {
        transform: translate(-50%, calc(-100% - 18px)) !important;
    }

    /* CENTER, FLIPPED: under the dot when a neighbor already took the spot above */
    .html-tooltip.is-center.is-below {
        transform: translate(-50%, 18px) !important;
    }

    /* Fade in after the dot's move (MOVE_MS = 300ms). A CSS animation, not a
       delayed Svelte in:fade: Svelte holds the delay with one animation and
       starts the fade from that one's finish callback. Mobile Safari, busy
       while scrolling, can paint a frame between the two at full opacity,
       which shows as a flash. `backwards` holds opacity 0 through the delay. */
    @keyframes tooltip-fade-in {
        from { opacity: 0; }
        to { opacity: 1; }
    }

    .tooltip-content {
        animation: tooltip-fade-in 250ms linear 300ms backwards;
        position: relative;
        background: var(--color-gray-900);
        padding: 0.5rem;
        border: 2px solid var(--color-gray-800);
        border-radius: 0.25rem;
        box-shadow: 0 2px 8px rgba(0, 0, 0, 0.05);
        transition:
            transform 300ms cubic-bezier(0.25, 0.46, 0.45, 0.94),
            box-shadow 300ms ease,
            opacity 300ms ease;
        -webkit-font-smoothing: antialiased;
        transform-origin: center center;
        font-size: var(--12px);
        font-family: var(--sans);
        pointer-events: auto;
    }

    .add-btn {
        position: absolute;
        top: -7px;
        width: 14px;
        height: 14px;
        border-radius: 50%;
        border: none;
        cursor: pointer;
        pointer-events: auto;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 0;
        background-color: var(--color-fg);
        transition: transform 300ms cubic-bezier(0.25, 0.46, 0.45, 0.94);
    }

    /* Invisible, larger click target around the small 14px button:
       34px with a mouse (above the 24px WCAG minimum), 44px on touch */
    .add-btn::before {
        content: "";
        position: absolute;
        inset: -10px;
        border-radius: 50%;
    }

    @media (pointer: coarse) {
        .add-btn::before {
            inset: -15px;
        }
    }

    .is-added .add-btn {
        background-color: var(--color-fg);
    }

    @media (hover: hover) {
        .add-btn:hover {
            transform: scale(1.15);
        }
    }

    .add-btn svg line {
        stroke: var(--color-bg);
    }

    .side-jan .add-btn {
        right: -7px;
    }

    .side-ashlee .add-btn {
        left: -7px;
    }

    /* center overrides whichever side it belongs to */
    .is-center .add-btn {
        left: unset;
        right: -7px;
    }

    .is-added .tooltip-content {
        outline: 2px solid var(--color-fg);
    }

    .icon {
        transition: transform 300ms cubic-bezier(0.25, 0.46, 0.45, 0.94);
        display: block;
    }

    .icon.rotated {
        transform: rotate(45deg);
    }

    .tooltip-content p {
        margin: 0;
    }

    p.date {
        font-family: var(--marsha);
        text-transform: uppercase;
        font-weight: 700;
    }

    p.event-secondary {
        font-style: italic;
    }
</style>