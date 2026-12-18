<script>
    import { base } from "$app/paths";
    import { getContext, untrack, tick } from "svelte";
    import { prefersReducedMotion } from "svelte/motion";
	import { addedEvents, userId, longThemes, isAudioMuted, colors, famous, isTouch, setAudioPlaying } from "$runes/misc.svelte.js";
    import * as db from "$utils/database.js";
    import tilt from "$actions/tilt.js";
    import { ExternalLink } from "@lucide/svelte";

    const copy = getContext("copy");

    let {
        allPickEvents,
        activeBlowoutId,
        blowoutData,
        blowoutColor,
        originX = "50%",
        originY = "50%",
        onClose,
        onPrev,
        onNext,
        onNavigateTo,
        canGoPrev,
        canGoNext,
        currentIndex
    } = $props();

    const eventObject = $derived(
        copy.expandedEvents.find(item => item?.event === blowoutData?.event)
    );
	const seamlessColors = [...colors, colors[0]];
    const animatedGradient = $derived(`linear-gradient(45deg, ${seamlessColors.join(", ")})`);
    const bgImageUrl = $derived(
        eventObject?.img 
            ? `url('${base}/assets/imgs/blowouts/${eventObject.img}')` 
            : 'none'
    );
    const videoUrl = $derived(
        eventObject?.img
            ? `${base}/assets/video/${eventObject.video}`
            : null
    );
    const blowoutTheme = $derived(
        longThemes.find(item => item.theme === eventObject?.theme)
    );
    let wrapperEl = $state(null);

    // ─── DIALOG BEHAVIOR ───────────────────────────────────────────────────
    // On open: focus moves to the close button. While open: Tab cycles
    // through the blowout plus the nav's Sound button (it plays and pauses
    // the conversation, so it has to stay reachable; NEWTimeline makes the
    // rest of the page inert), and Escape closes. On close: focus returns
    // to the dot (or text-version button) of the event being shown, which
    // may differ from the one that opened it after using the mini-timeline.
    let overlayEl = $state(null);
    let closeBtnEl = $state(null);
    const isOpen = $derived(activeBlowoutId !== null);
    let wasOpen = false;
    let openerEl = null;
    let shownEvent = null;
    let announcement = $state("");

    $effect(() => {
        const open = isOpen;
        const eventName = blowoutData?.event ?? null;
        untrack(() => {
            if (open && !wasOpen) {
                openerEl = document.activeElement;
                announcement = "";
                tick().then(() => closeBtnEl?.focus({ preventScroll: true }));
            } else if (open && eventName && shownEvent && eventName !== shownEvent) {
                // Moved to another event: the dialog's title changes, but
                // screen readers don't re-read it, so announce it
                announcement = `Now showing ${eventName}`;
            } else if (!open && wasOpen) {
                restoreFocus(shownEvent);
            }
            if (open && eventName) shownEvent = eventName;
            wasOpen = open;
        });
    });

    function restoreFocus(eventName) {
        const label = `Open more about ${eventName}`;
        const textVersion = openerEl?.closest?.("[data-text-version]");
        const candidates = textVersion
            ? textVersion.querySelectorAll("button")
            : document.querySelectorAll("#visual-timeline g.circle-container[role='button']");
        const target =
            [...candidates].find(
                (el) => (el.getAttribute("aria-label") ?? el.textContent.trim()) === label
            ) ?? openerEl;
        // The page already scrolled to the shown event; don't let focus scroll it
        target?.focus?.({ preventScroll: true });
        openerEl = null;
    }

    function focusablesInDialog() {
        if (!overlayEl) return [];
        const items = [
            ...overlayEl.querySelectorAll(
                "a[href], button:not([disabled]), [tabindex]:not([tabindex='-1'])"
            )
        ].filter((el) => el.tabIndex >= 0 && el.getClientRects().length > 0);
        const sound = document.querySelector(".timeline-nav .btn-wrapper:not(.nav-hidden) .btn-toggle");
        if (sound) items.push(sound);
        return items;
    }

    // The mini-timeline is one Tab stop (the current event's dot); arrow
    // keys move between dots and Enter/Space opens one, instead of 60+ Tabs
    function handleMiniDotKeydown(e, i) {
        const keys = { ArrowUp: i - 1, ArrowLeft: i - 1, ArrowDown: i + 1, ArrowRight: i + 1, Home: 0, End: allPickEvents.length - 1 };
        if (!(e.key in keys)) return;
        e.preventDefault();
        const dots = e.currentTarget.parentElement.querySelectorAll(".mini-dot");
        const next = dots[Math.max(0, Math.min(dots.length - 1, keys[e.key]))];
        if (!next) return;
        e.currentTarget.tabIndex = -1;
        next.tabIndex = 0;
        next.focus({ preventScroll: true });
    }

    function handleKeydown(e) {
        if (!isOpen) return;
        if (e.key === "Escape") {
            e.preventDefault();
            onClose?.();
            return;
        }
        if (e.key !== "Tab") return;
        const items = focusablesInDialog();
        if (!items.length) return;
        const i = items.indexOf(document.activeElement);
        const next = e.shiftKey
            ? items[i <= 0 ? items.length - 1 : i - 1]
            : items[i === -1 || i === items.length - 1 ? 0 : i + 1];
        e.preventDefault();
        next.focus({ preventScroll: true });
    }
    let currentTime = $state(0);
    let timestamps = $state([]);
    let audioElement = $state(null);
    let isPaused = $state(true);
    // Drives the nav sound button's "playing" animation
    $effect(() => {
        setAudioPlaying("blowout", activeBlowoutId !== null && !isPaused);
        return () => setAudioPlaying("blowout", false);
    });
    const isAdded = $derived(
        blowoutData
            ? $addedEvents.includes(String(blowoutData.event ?? "").trim())
            : false
    );

    function parseTime(timeStr) {
        if (!timeStr) return 0;
        const cleanStr = timeStr.replace(/\r/g, "").trim();
        const parts = cleanStr.split(":");
        
        if (parts.length === 2) {
            const minutes = parseFloat(parts[0]) || 0;
            const seconds = parseFloat(parts[1]) || 0;
            return minutes * 60 + seconds;
        }
        if (parts.length === 3) {
            const hours = parseFloat(parts[0]) || 0;
            const minutes = parseFloat(parts[1]) || 0;
            const seconds = parseFloat(parts[2]) || 0;
            return hours * 3600 + minutes * 60 + seconds;
        }
        return parseFloat(cleanStr) || 0;
    }

    // Strip inline transcript markers like "[00:01:00]" from the words
    const stripTimestamps = (str = "") =>
        str.replace(/\[\d{1,2}:\d{2}(?::\d{2})?(?:\.\d+)?\]\s*/g, "").trim();

    // Dialogue paragraphs: each graf has `time` (start) and optional `speaker`.
    // A graf runs until the next graf's start; the last one runs to the end.
    // Speaker carries over from the previous graf if omitted.
    const dialogue = $derived.by(() => {
        if (eventObject?.perspective !== "both" || !Array.isArray(eventObject.text)) return [];
        let lastSpeaker = null;
        const grafs = eventObject.text.map((graf) => {
            const speaker = graf.speaker?.trim() || null;
            const showSpeaker = !!speaker && speaker.toLowerCase() !== lastSpeaker?.toLowerCase();
            if (speaker) lastSpeaker = speaker;
            return {
                speaker: lastSpeaker,
                showSpeaker,
                words: stripTimestamps(graf.words),
                start: parseTime(graf.time)
            };
        });
        return grafs.map((g, i) => ({
            ...g,
            end: i < grafs.length - 1 ? grafs[i + 1].start : Infinity
        }));
    });

    $effect(() => {
        timestamps = dialogue.map(({ start, end }) => ({ start, end }));
    });

    // The global Sound toggle drives the dialogue: on = play, off = pause.
    // Pausing (not muting) keeps the position so turning sound back on resumes,
    // but switching to a different blowout always starts from the beginning.
    let lastBlowoutKey = null;

    $effect(() => {
        const shouldPlay =
            activeBlowoutId !== null &&
            eventObject?.perspective === "both" &&
            !isAudioMuted.value;
        const el = audioElement;
        const blowoutKey = `${activeBlowoutId}|${eventObject?.audio}`; // re-run when the blowout changes
        if (!el) return;

        untrack(() => {
            if (blowoutKey !== lastBlowoutKey) {
                lastBlowoutKey = blowoutKey;
                el.currentTime = 0;
            }
            if (shouldPlay) {
                el.play().catch((err) => console.warn("Autoplay blocked:", err));
            } else {
                el.pause();
            }
        });
    });

    // Click a paragraph to jump the audio there (only while it's playing)
    const canSeek = $derived(!isPaused && !isAudioMuted.value);

    function seekToGraf(i) {
        if (!canSeek || !audioElement || !dialogue[i]) return;
        audioElement.currentTime = dialogue[i].start;
    }

    const activeGrafIndex = $derived.by(() => {
        if (!timestamps.length || isAudioMuted.value) return -1;
        // The active graf is the last one that has started. Unlike matching a
        // start/end window, this never falls into a gap (duplicate or
        // out-of-order timestamps), so the highlight can't blink off and on.
        let index = -1;
        for (let i = 0; i < timestamps.length; i++) {
            if (timestamps[i].start <= currentTime) index = i;
        }
        return index;
    });

    // Auto-scroll the active paragraph into view while the audio plays
    let captionsEl = $state(null);

    $effect(() => {
        const index = activeGrafIndex;
        if (index < 0 || !captionsEl) return;

        untrack(() => {
            if (isPaused) return;
            const grafEl = captionsEl.children[index];
            if (!grafEl) return;

            // Scroll whichever container actually scrolls: the captions div
            // if it has its own overflow, otherwise the content wrapper
            const container =
                captionsEl.scrollHeight > captionsEl.clientHeight ? captionsEl : wrapperEl;
            if (!container) return;

            const containerRect = container.getBoundingClientRect();
            const grafRect = grafEl.getBoundingClientRect();
            const offset =
                grafRect.top - containerRect.top - container.clientHeight / 2 + grafRect.height / 2;

            container.scrollBy({
                top: offset,
                behavior: prefersReducedMotion.current ? "instant" : "smooth"
            });
        });
    });

    function handleAddClick() {
        if (!blowoutData) return;
        const eventKey = String(blowoutData.event ?? "").trim();
        if (!eventKey) return;
        if ($addedEvents.includes(eventKey)) {
            $addedEvents = $addedEvents.filter((ev) => ev !== eventKey);
        } else {
            $addedEvents = [...$addedEvents, eventKey];
        }
        db.insert({ user_id: $userId, events: $addedEvents, famous: $famous });
    }

    let miniPicksHeight = $state(0);

    // Calculate label visibility anchored at currentIndex
    const visibleLabelIndexes = $derived.by(() => {
        if (!allPickEvents.length || !miniPicksHeight) return new Set();

        const minCy = allPickEvents[0].cy;
        const maxCy = allPickEvents[allPickEvents.length - 1].cy;
        const cyRange = maxCy - minCy || 1;
        const MIN_GAP_PX = 18; // Minimum vertical pixels required between labels

        // Calculate vertical pixel position for every item
        const positions = allPickEvents.map((pick) => {
            const pct = (pick.cy - minCy) / cyRange;
            return pct * miniPicksHeight;
        });

        const visible = new Set();
        const validCurrentIndex =
            currentIndex >= 0 && currentIndex < allPickEvents.length
                ? currentIndex
                : 0;

        // 1. Active label is always visible
        visible.add(validCurrentIndex);

        // 2. Scan upwards from current index
        let lastKeptUpPos = positions[validCurrentIndex];
        for (let i = validCurrentIndex - 1; i >= 0; i--) {
            if (lastKeptUpPos - positions[i] >= MIN_GAP_PX) {
                visible.add(i);
                lastKeptUpPos = positions[i];
            }
        }

        // 3. Scan downwards from current index
        let lastKeptDownPos = positions[validCurrentIndex];
        for (let i = validCurrentIndex + 1; i < allPickEvents.length; i++) {
            if (positions[i] - lastKeptDownPos >= MIN_GAP_PX) {
                visible.add(i);
                lastKeptDownPos = positions[i];
            }
        }

        return visible;
    });

    $effect(() => {
        currentIndex;
        if (wrapperEl) wrapperEl.scrollTop = 0;
    });
</script>

<svelte:window onkeydown={handleKeydown} />

<div
    bind:this={overlayEl}
    class="blowout-overlay"
    class:is-expanded={activeBlowoutId !== null}
    role={isOpen ? "dialog" : undefined}
    aria-labelledby={isOpen && eventObject ? "blowout-title" : undefined}
    style="--theme-color: {blowoutData?.color ||
        blowoutColor}; --origin-x: {originX}; --origin-y: {originY}; --bg-image: {bgImageUrl}"
>
    <p class="sr-only" aria-live="polite">{announcement}</p>
    {#if blowoutData && eventObject}
        <div class="button-group">
            <button onclick={onClose} class="close-button" bind:this={closeBtnEl}>
            <svg
                width="20"
                height="20"
                viewBox="-5 -5 10 10"
                class="icon rotated"
            >
                <line
                    x1="0"
                    y1="-3.75"
                    x2="0"
                    y2="3.75"
                    stroke="#191919"
                    stroke-width="1.5"
                    stroke-linecap="butt"
                />
                <line
                    x1="-3.75"
                    y1="0"
                    x2="3.75"
                    y2="0"
                    stroke="#191919"
                    stroke-width="1.5"
                    stroke-linecap="butt"
                />
            </svg>
                <p>Close</p>
            </button>
        </div>

        <div class="blowout-content-wrapper" bind:this={wrapperEl}>
            <div class="blowout-content">
				<figure class="img-wrapper">
                    <div
                        class="media-box"
                        style:--animated-gradient={animatedGradient}
                        use:tilt={{ enabled: activeBlowoutId !== null }}
                    >
                        {#if videoUrl}
                            <video 
                                class="blowout-image" 
                                src={videoUrl} 
                                autoplay={!prefersReducedMotion.current}
                                preload="metadata"
                                muted 
                                loop 
                                playsinline
                                aria-hidden="true"
                            ></video>
                        {/if}
                    </div>
                    {#if eventObject?.credit}
                        <figcaption>
                            {@html eventObject.credit}
                            <ExternalLink size={12} strokeWidth={2} aria-hidden="true" />
                        </figcaption>
                    {/if}
				</figure>
                <div class="text-wrapper">
                    <!-- Styled as an h3; announced as level 2 (the dialog's top heading) -->
                    <h3 aria-level="2" aria-labelledby="blowout-title">
                        <button
                            class="add-btn"
                            onclick={handleAddClick}
                            aria-label={`Add ${eventObject.event} to your events`}
                            aria-pressed={isAdded}
                        >
                            <svg
                                width="12"
                                height="12"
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
                        <span id="blowout-title">{eventObject.event}</span>
                    </h3>
                    {#if eventObject.eventSecondary}
                        <p class="secondary">{eventObject.eventSecondary}</p>
                    {/if}
                    <div class="date-theme-wrapper">
                        {#if eventObject.perspective == "both"}
                            <!-- Played/paused by the global Sound toggle in NEWTimeline.Nav.svelte -->
                            <audio
                                bind:this={audioElement}
                                bind:currentTime={currentTime}
                                bind:paused={isPaused}
                                src={`${base}/assets/audio/convos/${eventObject.audio}`}
                                preload="auto"
                            ></audio>
                        {/if}
                        <p>{blowoutTheme.longTheme}</p>
                        <p class="date">{eventObject.date}</p>
                    </div>
                    {#if eventObject.perspective == "both"}
                        <div class="audio-captions" bind:this={captionsEl}>
                            {#each dialogue as graf, i}
                                <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
                                <p
                                    class="graf"
                                    class:highlighted={i === activeGrafIndex}
                                    class:seekable={canSeek}
                                    role={canSeek ? "button" : undefined}
                                    tabindex={canSeek ? 0 : undefined}
                                    onclick={() => seekToGraf(i)}
                                    onkeydown={(e) => {
                                        if (e.key === "Enter" || e.key === " ") {
                                            e.preventDefault();
                                            seekToGraf(i);
                                        }
                                    }}
                                >
                                    {#if graf.showSpeaker}
                                        <span class="speaker">{graf.speaker}<span class="sr-only">:</span></span>
                                    {/if}
                                    <span class="words">{@html graf.words}</span>
                                </p>
                            {/each}
                        </div>
                    {:else}
                        <div class="essay-text">
                            {#each eventObject.text as graf, i}
                                <p class="graf">
                                    {#if i === 0}
                                        <span class="speaker">{eventObject.perspective}<span class="sr-only">:</span></span>
                                    {/if}
                                    <span class="words">{@html graf.value}</span>
                                </p>
                            {/each}
                        </div>
                    {/if}
                    <div class="spacer"></div>
                </div>
            </div>
        </div>

        <nav class="mini-timeline" aria-label="Other events to explore">
            <div class="mini-line"></div>
            <div class="dir-wrapper prev-wrapper" class:disabled={!canGoPrev}>
                <button onclick={onPrev} class="mini-arrow" aria-label="Previous event" disabled={!canGoPrev}>
                    <svg width="20" height="20" viewBox="0 0 20 20" fill="none">
                        <polyline
                            points="4,14 10,6 16,14"
                            stroke={"#191919"}
                            stroke-width="2.5"
                            stroke-linecap="round"
                            stroke-linejoin="round"
                        />
                    </svg>
                </button>
            </div>

            <div class="mini-picks" bind:clientHeight={miniPicksHeight}>
                {#if allPickEvents.length > 0}
                    {@const minCy = allPickEvents[0].cy}
                    {@const maxCy = allPickEvents[allPickEvents.length - 1].cy}
                    {@const cyRange = maxCy - minCy || 1}
                    {@const currentPct =
                        ((allPickEvents[currentIndex].cy - minCy) / cyRange) * 100}
                    <div class="tracker-dot" style="top: {currentPct}%"></div>
                    {#each allPickEvents as pick, i}
                        {@const pct = ((pick.cy - minCy) / cyRange) * 100}
                        <span
                            class="dot-label"
                            class:is-current={i === currentIndex}
                            class:is-hidden={!visibleLabelIndexes.has(i)}
                            style="top: {pct}%"
                        >
                            {pick.date?.slice(-4)}
                        </span>
                        <button
                            class="mini-dot"
                            class:is-current={i === currentIndex}
                            class:no-nav={isTouch.current}
                            onclick={isTouch.current ? undefined : () => onNavigateTo(i)}
                            tabindex={isTouch.current || i !== currentIndex ? -1 : 0}
                            onkeydown={(e) => handleMiniDotKeydown(e, i)}
                            aria-label={pick.event}
                            aria-current={i === currentIndex ? "true" : undefined}
                            style="background: {pick.color}; top: {pct}%"
                        ></button>
                    {/each}
                {/if}
            </div>

            <div class="dir-wrapper next-wrapper" class:disabled={!canGoNext}>
                <button onclick={onNext} class="mini-arrow" aria-label="Next event" disabled={!canGoNext}>
                    <svg width="20" height="20" viewBox="0 0 20 20" fill="none">
                        <polyline
                            points="4,6 10,14 16,6"
                            stroke={"#191919"}
                            stroke-width="2.5"
                            stroke-linecap="round"
                            stroke-linejoin="round"
                        />
                    </svg>
                </button>
            </div>
        </nav>
    {/if}
</div>

<style>
    .blowout-overlay {
        position: fixed;
        inset: 0;
        z-index: 999;
        background: var(--theme-color);
        overflow: hidden;

        clip-path: circle(0% at var(--origin-x, 50%) var(--origin-y, 50%));
        transition: clip-path 0.75s cubic-bezier(0.16, 1, 0.3, 1);

        display: flex;
        align-items: center;
        justify-content: center;
        pointer-events: none;
    }

    .blowout-overlay::before {
        content: "";
        position: absolute;
        inset: -20px;
        background: var(--bg-image) center / cover no-repeat;
        filter: grayscale(1) blur(0px);
        mix-blend-mode: multiply;
        opacity: 0.05;
        pointer-events: none;
        transition: background-image 0.3s ease;
    }

    .blowout-overlay.is-expanded {
        clip-path: circle(150% at var(--origin-x, 50%) var(--origin-y, 50%));
        pointer-events: all;
        transition: clip-path 1.5s cubic-bezier(0.16, 1, 0.3, 1);
    }

    /* Reduce motion: a short fade in and out instead of the expanding
       circle (opts back in past the site-wide reduce-motion rule in app.css).
       After the rules above, so it overrides their clip-path. */
    @media (prefers-reduced-motion: reduce) {
        .blowout-overlay,
        .blowout-overlay.is-expanded {
            clip-path: none;
            transition: opacity 200ms ease !important;
        }

        .blowout-overlay {
            opacity: 0;
        }

        .blowout-overlay.is-expanded {
            opacity: 1;
        }
    }

    /* ── Main content ────────────────────────────────────────────────────── */
    .blowout-content-wrapper {
        width: 100%;
        height: 100svh;
        overflow-y: auto;
        display: flex;
        justify-content: center;
        padding-bottom: 10rem;
    }

    .blowout-content {
        width: calc(100% - 10rem);
        /* Grow with content instead of stretching to the wrapper's 100svh,
           so sticky children stay stuck for the full scroll */
        align-self: flex-start;
        display: flex;
        flex-direction: column;
        justify-content: center;
        align-items: center;
        color: var(--color-bg);
        font-family: var(--sans);
        isolation: isolate;
        padding: 6rem 2rem 2rem 2rem;
    }

	.date-theme-wrapper {
		display: flex;
		flex-direction: row;
		align-items: center;
		gap: 0.25rem;
	}

	.date-theme-wrapper p {
		font-family: var(--marsha);
        font-weight: 700;
        line-height: 1;
        text-transform: uppercase;
        border: 2px solid var(--color-bg);
        padding: 0.8rem 1.2rem 0.8rem 1rem;
        display: flex;
        align-items: center;
        justify-content: center;
        border-radius: 1.5rem;
        font-size: var(--14px);
        margin: 0;
	}

    .text-wrapper {
        width: 100%;
        max-width: 800px;
    }

    h3 {
        font-family: var(--marsha);
        font-weight: 700;
        line-height: 1;
        text-transform: uppercase;
        font-size: var(--64px);
        position: relative;
    }

	.secondary {
		font-family: var(--marsha);
        text-transform: uppercase;
        font-weight: 700;
        line-height: 1;
		font-size: var(--36px);
	}

    .add-btn {
        background: var(--color-bg);
        border-radius: 50%;
        padding: 0;
        margin: 0;
        height: 30px;
        width: 30px;
        display: flex;
        align-items: center;
        justify-content: center;
        position: absolute;
        top: 28px;
        left: -3rem;
        transform: translateY(-50%);
        transition: transform 300ms cubic-bezier(0.25, 0.46, 0.45, 0.94);
    }

    .add-btn:hover {
        transform: scale(1.1) translateY(-50%);
    }

    /* Touch: a 44px tap target centered on the button (30px, or smaller on
       narrow screens), without changing its look */
    @media (pointer: coarse) {
        .add-btn::before {
            content: "";
            position: absolute;
            top: 50%;
            left: 50%;
            width: 44px;
            height: 44px;
            transform: translate(-50%, -50%);
            border-radius: 50%;
        }
    }

    .add-btn svg line {
        fill: var(--color-fg);
    }

	@keyframes flow {
        0% {
            background-position: 0% 50%;
        }
        50% {
            background-position: 100% 50%;
        }
        100% {
            background-position: 0% 50%;
        }
    }

	.img-wrapper {
        position: relative;
        width: 100%;
        max-width: 1000px;
        aspect-ratio: 2 / 1;
        margin-bottom: 5rem;
        /* transform, shadow and glare come from use:tilt (styles/tilt.css) */
    }

    .media-box {
        position: relative;
        width: 100%;
        aspect-ratio: 2 / 1;
        overflow: hidden;
        isolation: isolate;
        /* transform, shadow and glare come from use:tilt (styles/tilt.css) */
    }

	.media-box::after {
        content: "";
        position: absolute;
        inset: 0;
        background-image: var(--animated-gradient);
        background-size: 300% 300%;
        animation: flow 8s ease infinite;
        mix-blend-mode: multiply;
        opacity: 0.6;
        pointer-events: none;
    }

    .img-wrapper figcaption {
        margin-top: 0.75rem;
        display: flex;
        justify-content: flex-end;
        align-items: center;
        gap: 0.25rem;
        color: var(--color-bg);
        opacity: 0.8;
    }

    :global(.img-wrapper figcaption a) {
        font-size: var(--12px);
        color: var(--color-bg);
        text-decoration: underline;
        text-decoration-color: var(--color-bg);
    }

    .blowout-image {
        position: absolute;
        inset: 0;
        width: 100%;
        height: 100%;
        display: block;
        object-fit: cover;
        object-position: center;
		filter: grayscale(1);
    }

    /* ── Audio & Paragraph Highlighting ──────────────────────────────────── */
    .graf {
        font-size: var(--18px);
        line-height: 1.65;
        margin: 1.5rem 0;
        border-radius: 6px;
        transition: background-color 0.25s ease, transform 0.25s ease;
    }

    .graf.highlighted {
        background-color: rgba(255, 255, 255, 0.25);
    }

    .graf.seekable {
        cursor: pointer;
    }

    .graf.seekable:not(.highlighted):hover {
        background-color: rgba(255, 255, 255, 0.12);
    }

    /* Speaker (dialogue) or author (essay) sits in a left gutter beside the text.
       The container defines the columns; each paragraph is a subgrid row, so
       the gutter is the same width for every paragraph. */
    .audio-captions,
    .essay-text {
        display: grid;
        grid-template-columns: 6rem 1fr;
        column-gap: 1rem;
        row-gap: 1.5rem;
        margin: 1.5rem 0;
    }

    .audio-captions .graf,
    .essay-text .graf {
        display: grid;
        grid-template-columns: subgrid;
        grid-column: 1 / -1;
        align-items: start;
        margin: 0;
        padding: 0.5rem 0 0 0;
    }

    /* Trim the space above the first line down to the cap height, so the name
       and the text line up visually even though the fonts differ */
    .graf .speaker,
    .graf .words {
        text-box-trim: trim-start;
        text-box-edge: cap alphabetic;
    }

    .graf .speaker {
        grid-column: 1;
        font-family: var(--marsha);
        font-weight: 700;
        text-transform: uppercase;
    }

    .graf .words {
        grid-column: 2;
    }

    .spacer {
        width: 100%;
        height: 8rem;
    }

    .button-group {
        position: absolute;
        top: 1rem;
        left: 1rem;
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 0.5rem;
    }

    /* Touch: the arrows (the only way to move between events on a phone)
       and Close get 44px tap targets; the visible size stays the same */
    @media (pointer: coarse) {
        .mini-arrow::before,
        .close-button::before {
            content: "";
            position: absolute;
            inset: -2px;
            border-radius: inherit;
        }
    }

    .close-button {
        position: relative;
        background: var(--color-fg);
        border: none;
        padding: 0.8rem 1.2rem 0.8rem 1rem;
        border-radius: 50px;
        cursor: pointer;
        font-weight: bold;
        color: var(--color-bg);
        font-family: var(--marsha);
        text-transform: uppercase;
        line-height: 1;
        height: 2.5rem;
        display: flex;
        align-items: center;
        gap: 0.125rem;
        z-index: 1001;
        transition: transform 300ms cubic-bezier(0.25, 0.46, 0.45, 0.94);
    }

    .close-button:hover {
        transform: translateY(-4px);
    }

    .close-button p {
        padding: 0;
        padding-top: 2px;
        margin: 0;
		pointer-events: none;
    }

    .icon {
        display: block;
        transition: transform 300ms cubic-bezier(0.25, 0.46, 0.45, 0.94);
    }

    .icon.rotated {
        transform: rotate(45deg);
    }

    /* ── Mini timeline ───────────────────────────────────────────────────── */
    .mini-timeline {
        position: absolute;
        right: 1rem;
        top: 1rem;
        bottom: 1rem;
        display: flex;
        flex-direction: column;
        align-items: center;
        padding: 4rem 0;
        gap: 0.5rem;
        color: var(--color-bg);
    }

    .mini-line {
        position: absolute;
        top: 0;
        bottom: 0;
        left: 50%;
        width: 1.5px;
        background: var(--color-bg);
        transform: translateX(-50%);
        pointer-events: none;
        z-index: 1;
    }

    .dir-wrapper {
        display: flex;
        flex-direction: column;
        align-items: center;
        position: absolute;
        z-index: 999;
    }

    .dir-wrapper.prev-wrapper {
        top: 0;
        left: 50%;
        transform: translate(-50%, 0);
    }

    .dir-wrapper.next-wrapper {
        bottom: 0;
        left: 50%;
        transform: translate(-50%, 0);
    }

    .dir-wrapper.prev-wrapper.disabled,
    .dir-wrapper.next-wrapper.disabled {
        opacity: 0;
        pointer-events: none;
    }

    .mini-arrow {
        position: relative;
        background: white;
        border: none;
        border-radius: 50%;
        width: 2.5rem;
        height: 2.5rem;
        display: flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        color: var(--color-fg);
        flex-shrink: 0;
        transition: all 300ms ease;
        z-index: 100;
    }

    .mini-arrow:hover:not(:disabled) {
        transform: scale(1.1);
    }

    .mini-arrow:disabled {
        opacity: 0.25;
        cursor: default;
    }

    .mini-picks {
        flex: 1;
        position: relative;
        width: 2rem;
    }

    .dot-label {
        position: absolute;
        right: calc(100%);
        top: 0;
        transform: translateY(-50%);
        font-family: var(--marsha);
        font-size: 0.6rem;
        font-weight: bold;
        text-transform: uppercase;
        color: var(--color-bg);
        white-space: nowrap;
        pointer-events: none;
    }

    .dot-label.is-hidden {
        opacity: 0;
        visibility: hidden;
    }

    .dot-label.is-current {
        font-size: 0.8rem;
        opacity: 1;
        visibility: visible;
    }

    .tracker-dot {
        position: absolute;
        left: 50%;
        transform: translate(-50%, -50%);
        width: 12px;
        height: 12px;
        border-radius: 50%;
        background: var(--color-bg);
        z-index: 1;
        pointer-events: none;
        transition: top 0.5s cubic-bezier(0.16, 1, 0.3, 1);
    }

    /* Mouse users can still click the 12px dots: an invisible 24px target
       (the WCAG minimum) around each one */
    .mini-dot::before {
        content: "";
        position: absolute;
        inset: -8px;
        border-radius: 50%;
    }

    .mini-dot {
        position: absolute;
        left: 50%;
        transform: translate(-50%, -50%);
        width: 12px;
        height: 12px;
        border-radius: 50%;
        border: 2px solid var(--color-bg);
        cursor: pointer;
        padding: 0;
        transition:
            background 200ms ease,
            transform 200ms ease,
            width 200ms ease,
            height 200ms ease;
        z-index: 999;
    }

    @media (hover: hover) {
        .mini-dot:hover {
            transform: translate(-50%, -50%) scale(1.4);
        }
    }

    /* Touch screens: the dots only show where you are; the arrows navigate */
    .mini-dot.no-nav {
        pointer-events: none;
        cursor: default;
    }

    .mini-dot.is-current {
        width: 20px;
        height: 20px;
        box-shadow: 0 0 0 5px rgba(255, 255, 255, 0.4);
        pointer-events: none;
        transform: translate(-50%, -50%);
    }

    @media(max-width: 800px) {
        .date-theme-wrapper {
            flex-direction: column;
            align-items: flex-start;
        }    }

    @media(max-width: 760px) {
        /* Collapse the speaker gutter: name stacks above the paragraph */
        .audio-captions,
        .essay-text {
            grid-template-columns: 1fr;
        }

        .audio-captions .graf,
        .essay-text .graf {
            row-gap: 0.5rem;
        }

        .graf .speaker,
        .graf .words {
            grid-column: 1;
        }

        .blowout-content-wrapper {
            justify-content: flex-start;
        }

        .blowout-content {
            width: calc(100% - 4rem);
            padding: 5rem 2rem 3rem 2.5rem;
            margin: 0;
        }

        .img-wrapper {
            margin-bottom: 2rem;
        }

        .img-wrapper figcaption {
            margin-top: 0.5rem;
        }

        .button-group {
            top: 0.5rem;
            left: 0.25rem;
        }

        .theme-group {
            top: 0.5rem;
            left: 0.5rem;
        }

        .mini-timeline {
            top: 0.5rem;
            bottom: 0.5rem;
            right: 0.5rem;
        }

        h3 {
            font-size: var(--36px);
        }

        .secondary {
            font-size: var(--24px);
        }

        .date-theme-wrapper p {
            font-size: var(--12px);
            padding: 0.5rem 0.5rem 0.35rem 0.5rem;
        }

        .add-btn {
            top: 16px;
            left: -2rem;
            width: 24px;
            height: 24px;
        }

        .graf {
            font-size: var(--14px);
        }

        .close-button {
            font-size: var(--14px);
        }
    }
</style>