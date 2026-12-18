<script>
    import wordmark from "$svg/wordmark_script_stacked_plain.svg";
    import { getContext, tick, onMount } from "svelte";
    import { fly } from "svelte/transition";
    import { prefersReducedMotion } from "svelte/motion";
    const copy = getContext("copy");
    import { isAudioMuted, audioUnlocked, colors, setAudioPlaying } from "$runes/misc.svelte.js";
    import { playClip, unlockAudio } from "$utils/clipPlayer.js";
    import VolumeOff from "$svg/icons/volume-off.svg";
    import Volume2 from "$svg/icons/volume-2.svg";
    import tilt from "$actions/tilt.js";

    const seamlessColors = [...colors, colors[0]];
    const animatedGradient = $derived(`linear-gradient(45deg, ${seamlessColors.join(", ")})`);

    let animationStartTime = $state(0);

    onMount(() => {
        animationStartTime = Date.now();

        copy.timelineInstructions.forEach((step) => {
            if (step.img) {
                const img = new Image();
                img.src = `assets/imgs/intro/${step.img}.jpg`;
                if (img.decode) {
                    img.decode().catch(() => {});
                }
            }
        });
    });

    const animationDelay = $derived.by(() => {
        if (!animationStartTime) return '0s';
        const elapsed = (Date.now() - animationStartTime) % 8000;
        return `-${elapsed}ms`;
    });

    $effect(() => {
        const isLocked = !audioUnlocked.value;
        
        document.body.style.overflow = isLocked ? "hidden" : "";
        document.documentElement.style.overflow = isLocked ? "hidden" : "";

        return () => {
            document.body.style.overflow = "";
            document.documentElement.style.overflow = "";
        };
    });

    // Reduce motion: jump instead of smooth scrolling
    const scrollBehavior = () => (prefersReducedMotion.current ? "instant" : "smooth");

    function selectAudioOption(withAudio) {
        // 1. MUST BE SYNCHRONOUS: Unlock audio policy immediately in user click stack
        if (withAudio) {
            const silent = new Audio();
            silent.play().catch(() => {});
            unlockAudio(); // starts the Web Audio context the clip fades run through
        }

        isAudioMuted.value = !withAudio;
        audioUnlocked.value = true;

        // 2. MUST BE SYNCHRONOUS: Clear scroll lock inline so browser allows window.scrollTo
        document.body.style.overflow = "";
        document.documentElement.style.overflow = "";

        // 3. Defer scroll to next frame to allow DOM reflow
        requestAnimationFrame(() => {
            // Find the 2nd Scrolly target div (Step 1) or fallback to calculated offset
            const allScrollySteps = document.querySelectorAll(".html-overlay [style*='position: absolute']");
            const step1Target = allScrollySteps[1];

            if (step1Target) {
                const targetY = step1Target.getBoundingClientRect().top + window.scrollY;
                window.scrollTo({ top: targetY, behavior: scrollBehavior() });
            } else {
                window.scrollTo({ top: window.innerHeight * 1.5, behavior: scrollBehavior() });
            }
        });
    }

    let { index = -1 } = $props();

    $effect(() => {
        const isAudioActive = audioUnlocked.value && !isAudioMuted.value;
        const isWithinRange = index >= 1 && index <= 6;
        const currentClip = copy.timelineInstructions[index]?.clip;

        if (isAudioActive && isWithinRange && currentClip) {
            // Fades in, fades out at its end, and fades out when the step changes
            const clip = playClip(`assets/audio/clips/${currentClip}.mp3`);
            const onPlaying = () => setAudioPlaying("intro", true);
            const onStopped = () => setAudioPlaying("intro", false);
            clip.audio.addEventListener("playing", onPlaying);
            clip.audio.addEventListener("pause", onStopped);
            clip.audio.addEventListener("ended", onStopped);
            clip.started.catch((err) => {
                if (err.name !== "AbortError") console.warn("Audio playback error:", err);
            });
            return () => {
                clip.audio.removeEventListener("playing", onPlaying);
                setAudioPlaying("intro", false);
                clip.stop();
            };
        }
    });

    // Steps are fixed and centered, so with large text or a zoomed-in browser a
    // step can be taller than the screen, and its top and bottom (including the
    // Begin buttons) would be out of reach. Then it gets .too-tall: capped to the
    // screen and scrollable. Steps that fit keep overflow visible so the image
    // tilt shadow isn't clipped.
    function fitToScreen(el) {
        const MARGIN = 16;
        const check = () => {
            el.classList.toggle("too-tall", el.scrollHeight > window.innerHeight - MARGIN);
        };
        const ro = new ResizeObserver(check);
        for (const child of el.children) ro.observe(child);
        check();
        addEventListener("resize", check);
        el.addEventListener("load", check, true); // images arriving
        return {
            destroy() {
                ro.disconnect();
                removeEventListener("resize", check);
                el.removeEventListener("load", check, true);
            }
        };
    }
</script>

{#each copy.timelineInstructions as step, i}
    {#if i === index}
        <!-- Steps after the title are read from the text version
             (NEWTimeline.TextVersion), which has every step at once -->
        <div
            id="step-{i}"
            class="step"
            aria-hidden={i > 0 ? "true" : undefined}
            use:fitToScreen
            transition:fly={{ y: prefersReducedMotion.current ? 0 : 50, duration: 500 }}
        >
            {#if index == 0}
                <div class="wordmark">
                    <a href="https://pudding.cool" aria-label="The Pudding" target="_self">
                        {@html wordmark}
                    </a>
                </div>
                <!-- Visual title; screen readers get the permanent sr-only h1 in NEWTimeline -->
                <!-- svelte-ignore a11y_hidden -->
                <h1
                    aria-hidden="true"
                    style="background-image: {animatedGradient}; animation-delay: {animationDelay};"
                >
                    Missed Queer- nections
                </h1>
                <p class="centered">{@html step.text}</p>
                <div class="audio-controls">
                    <div class="btn-group">
                        <button onclick={() => selectAudioOption(true)} class="btn-audio">
                            {@html Volume2} Begin with Audio
                        </button>
                        <button onclick={() => selectAudioOption(false)} class="btn-audio btn-muted">
                            {@html VolumeOff} Begin Muted
                        </button>
                    </div>
                </div>
            {:else}
                {#if step.img}
                    <div 
                        class="img-wrapper" 
                        style="--animated-gradient: {animatedGradient}; --anim-delay: {animationDelay};"
                        use:tilt
                    >
                        <img 
                            src={`assets/imgs/intro/${step.img}.jpg`} 
                            alt={step.text ? step.text.slice(0, 30) : "Intro image"} 
                            loading="eager"
                            decoding="async"
                        />
                    </div>
                {/if}
                <p>{@html step.text}</p>
            {/if}
        </div>
    {/if}
{/each}

<style>
    h1 {
        font-family: var(--marsha);
        font-size: clamp(2rem, 6vw, 20rem);
        text-transform: uppercase;
        line-height: 0.9;
        padding: 1rem 0;
        -webkit-background-clip: text;
        background-clip: text;
        -webkit-text-fill-color: transparent;
        color: transparent;
        display: inline-block;
        background-size: 300% 300%;
        animation: flow 8s ease infinite;
        text-align: center;
    }

    @keyframes flow {
        0% { background-position: 0% 50%; }
        50% { background-position: 100% 50%; }
        100% { background-position: 0% 50%; }
    }

    .wordmark {
        max-width: 12em;
        transform: rotate(-4deg);
        pointer-events: auto;
    }

    .wordmark a {
        border: none;
        display: block;
        color: var(--color-fg);
    }

    .step {
        position: fixed;
        top: 50%;
        left: 50%;
        transform: translate(-50%, -50%);
        padding: 1rem;
        width: 100%;
        max-width: 22.5rem; /* 360px at default text size; grows with larger text */
        z-index: 1000;
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 1rem;
        pointer-events: auto;
        background-color: rgba(38, 38, 38, 0.9);
        -webkit-backdrop-filter: blur(2px);
        backdrop-filter: blur(2px);
        border-radius: 0.25rem;
        border: 2px solid var(--color-gray-800);
        box-shadow: 0 2px 8px rgba(0, 0, 0, 0.05);
    }

    .step:global(.too-tall) {
        max-height: calc(100vh - 1rem);
        max-height: calc(100dvh - 1rem);
        overflow-y: auto;
        justify-content: flex-start;
    }

    .step:global(.too-tall) > :global(*) {
        flex-shrink: 0;
    }

    #step-0 {
        border: 0;
        width: 100%;
        max-width: 37.5rem; /* 600px at default text size */
        box-shadow: none;
        backdrop-filter: none;
        background-color: transparent;
    }

    #step-1, #step-2, #step-3, #step-4, #step-5, #step-6 {
        border: 0;
        box-shadow: none;
        backdrop-filter: none;
        background-color: transparent;
        padding: 0;
    }

    :global(.step .speaker) {
        font-family: var(--marsha);
        font-size: var(--20px);
        font-weight: 700;
        text-transform: uppercase;
    }

    .img-wrapper {
        position: relative;
        width: 100%;
        max-width: 300px;
        height: 100%;
        aspect-ratio: 1;
        overflow: hidden;
        isolation: isolate;
        margin-bottom: 2rem;
        /* transform, shadow and glare come from use:tilt (styles/tilt.css) */
    }

    .img-wrapper img {
        width: 100%;
        max-width: 300px;
        height: 100%;
        object-fit: cover;
        display: block;
    }

    .img-wrapper::after {
        content: "";
        position: absolute;
        inset: 0;
        background-image: var(--animated-gradient);
        background-size: 300% 300%;
        animation: flow 8s ease infinite;
        animation-delay: var(--anim-delay, 0s);
        mix-blend-mode: multiply;
        opacity: 0.6;
        pointer-events: none;
    }

    :global(.interaction-span) {
        color: var(--color-gray-400);
        font-style: italic;
        font-size: var(--16px);
        display: block;
        margin: 1rem 0;
    }

    :global(.instruct-scroll, .instruct-circle, .instruct-plus, .instruct-headphone, .instruct-quote, .instruct-dropdown) {
        font-weight: 700;
    }

    /* Icon badge before each instruction keyword: ::before is a gray circle
       in the text color, ::after is the icon (a mask) in var(--color-bg). */
    :global(.instruct-scroll),
    :global(.instruct-circle),
    :global(.instruct-plus),
    :global(.instruct-headphone),
    :global(.instruct-quote),
    :global(.instruct-dropdown),
    :global(.instruct-warning) {
        position: relative;
        display: inline;
        padding-left: 1.5em;
        margin-left: 0.3em;
    }

    :global(.instruct-scroll::before),
    :global(.instruct-circle::before),
    :global(.instruct-plus::before),
    :global(.instruct-headphone::before),
    :global(.instruct-quote::before),
    :global(.instruct-dropdown::before),
    :global(.instruct-warning::before) {
        content: "";
        position: absolute;
        left: 0;
        top: 0.75em;
        width: 1.25em;
        height: 1.25em;
        border-radius: 999px;
        background-color: var(--color-fg);
        transform: translateY(-50%);
    }

    :global(.instruct-scroll::after),
    :global(.instruct-circle::after),
    :global(.instruct-plus::after),
    :global(.instruct-headphone::after),
    :global(.instruct-quote::after),
    :global(.instruct-dropdown::after),
    :global(.instruct-warning::after) {
        content: "";
        position: absolute;
        left: 0.635em;
        top: 0.75em;
        width: 0.6em;
        height: 0.6em;
        background-color: var(--color-bg);
        transform: translate(-50%, -50%);
        mask-repeat: no-repeat;
        mask-position: center;
        mask-size: contain;
        -webkit-mask-repeat: no-repeat;
        -webkit-mask-position: center;
        -webkit-mask-size: contain;
    }

    /* Circles: no badge, just 7 dots in the nav key colors */
    :global(.instruct-circle) {
        padding-left: 4.05em;
    }

    :global(.instruct-circle::before) {
        display: none;
    }

    :global(.instruct-circle::after) {
        left: 1.95em;
        width: 3.9em;
        height: 0.56em;
        background-color: transparent;
        background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 70 10'%3E%3Ccircle cx='5' cy='5' r='4' fill='%23FF94CD'/%3E%3Ccircle cx='15' cy='5' r='4' fill='%23FF7676'/%3E%3Ccircle cx='25' cy='5' r='4' fill='%23FFAE58'/%3E%3Ccircle cx='35' cy='5' r='4' fill='%23FFD426'/%3E%3Ccircle cx='45' cy='5' r='4' fill='%23B18CFF'/%3E%3Ccircle cx='55' cy='5' r='4' fill='%235CE1E1'/%3E%3Ccircle cx='65' cy='5' r='4' fill='%237CD67C'/%3E%3C/svg%3E");
        background-repeat: no-repeat;
        background-size: contain;
        mask-image: none;
        -webkit-mask-image: none;
    }

    :global(.instruct-scroll::after) {
        mask-image: url("../svg/icons/circle-arrow-down.svg");
        -webkit-mask-image: url("../svg/icons/circle-arrow-down.svg");
    }


    :global(.instruct-plus::after) {
        mask-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='-5 -5 10 10'%3E%3Cpath d='M0-4V4M-4 0H4' stroke='black' stroke-width='2' stroke-linecap='round'/%3E%3C/svg%3E");
        -webkit-mask-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='-5 -5 10 10'%3E%3Cpath d='M0-4V4M-4 0H4' stroke='black' stroke-width='2' stroke-linecap='round'/%3E%3C/svg%3E");
    }

    :global(.instruct-headphone::after) {
        mask-image: url("../svg/icons/headphones.svg");
        -webkit-mask-image: url("../svg/icons/headphones.svg");
    }

    :global(.instruct-quote::after) {
        mask-image: url("../svg/icons/quote.svg");
        -webkit-mask-image: url("../svg/icons/quote.svg");
    }

    :global(.instruct-dropdown::after) {
        mask-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 10 10'%3E%3Cpath d='M1.5 3h7L5 7.5z' fill='black' stroke='black' stroke-width='1' stroke-linejoin='round'/%3E%3C/svg%3E");
        -webkit-mask-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 10 10'%3E%3Cpath d='M1.5 3h7L5 7.5z' fill='black' stroke='black' stroke-width='1' stroke-linejoin='round'/%3E%3C/svg%3E");
    }

    /* Warning: badge with an exclamation mark, text stays regular weight */
    :global(.instruct-warning) {
        font-weight: 400;
    }

    :global(.instruct-warning::after) {
        mask-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 10 10'%3E%3Crect x='4' y='0.5' width='2' height='6' rx='1' fill='black'/%3E%3Ccircle cx='5' cy='8.6' r='1.1' fill='black'/%3E%3C/svg%3E");
        -webkit-mask-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 10 10'%3E%3Crect x='4' y='0.5' width='2' height='6' rx='1' fill='black'/%3E%3Ccircle cx='5' cy='8.6' r='1.1' fill='black'/%3E%3C/svg%3E");
    }

    p {
        font-family: var(--sans);
        font-size: var(--20px);
        margin: 0;
    }

    p.centered {
        text-align: center;
    }

    .audio-controls {
        margin-top: 1rem;
        width: 100%;
        display: flex;
        justify-content: center;
        pointer-events: auto;
    }

    .btn-group {
        display: flex;
        flex-direction: column;
        gap: 0.75rem;
        width: 100%;
        max-width: 320px;
        pointer-events: auto;
    }

    .btn-audio {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 0.5rem;
        padding: 0.85rem 1.25rem;
        font-family: var(--marsha);
        font-size: var(--16px);
        font-weight: 700;
        text-transform: uppercase;
        color: var(--color-bg);
        background: var(--color-fg);
        border: 2px solid var(--color-fg);
        border-radius: 50px;
        cursor: pointer;
        pointer-events: auto;
        transition: transform 0.2s ease, opacity 0.2s ease;
    }

    .btn-audio:hover {
        transform: translateY(-2px);
    }

    .btn-audio.btn-muted {
        background: transparent;
        color: var(--color-fg);
        border: 2px solid color-mix(in srgb, var(--color-fg) 30%, transparent);
    }

    .btn-audio :global(svg) {
        width: 1.25rem;
        height: 1.25rem;
        fill: currentColor;
        pointer-events: none;
    }

    @media(max-width: 760px) {
        p {
            font-size: var(--14px);
        }
        :global(.step .speaker) {
            font-size: var(--14px);
        }
        :global(.interaction-span) {
            font-size: var(--12px);
        }
        .img-wrapper {
            margin-bottom: 1rem;
        }
        .step {
            max-width: 230px;
        }
    }
</style>