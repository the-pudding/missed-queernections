<script>
	// ------------------- IMPORTS -------------------
	import { getContext } from "svelte";
	import { fade } from "svelte/transition";
	import keyData from "$data/categories.csv";
	import * as d3 from "d3";
	import { instructionStep, colors } from "$runes/misc.svelte.js";
	import VolumeOff from "$svg/icons/volume-off.svg";
    import Volume2 from "$svg/icons/volume-2.svg";
    import { isAudioMuted, audioUnlocked, activeCategory, isTouch, audioPlaying } from "$runes/misc.svelte.js";
    import { unlockAudio } from "$utils/clipPlayer.js";

	const copy = getContext("copy");

	// ------------------- PROPS -------------------
	let {
		yScale,
		instructionsVisible,
		timelineSectionElement,
		index = -1,
		// The step whose instruction text is on screen (-1 once it has hidden)
		instructionsIndex = -1,
		onYearSelect,
		currentYear = null,
		activeBlowoutId,
		blowoutData,
		// Steps 1–7: scroll progress through each, 0..1 (see NEWTimeline)
		introProgress = []
	} = $props();

	// The intro progress bars take the key's spot; the key only shows from step 8
	const showIntroProgress = $derived(index >= 1 && index <= 7 && activeBlowoutId === null);
	const showKey = $derived(index >= 8 && activeBlowoutId === null);
	const KEY_FADE_MS = 400;
	const introStep = $derived(
		introProgress.findLastIndex((p) => p > 0) + 1 || 1
	);

	const eventObject = $derived(
        copy?.expandedEvents?.find(item => item?.event === blowoutData?.event)
    );

	const hideAudioToggle = $derived(
        activeBlowoutId !== null && eventObject?.perspective !== "both"
    );
	// ------------------- VARIABLES -------------------
	let userHoveredIndex = $state(null);
	let animatedVisibleIndex = $state(null);

	// Keep each key description on screen. It's centered under its dot, so the
	// outer dots' descriptions would run past the edge on narrow or zoomed-in
	// screens (and widen the page, even while hidden). --shift slides the box
	// back in; the reveal circle shifts the other way so it still grows from the dot.
	function fitDescs(keyEl) {
		const EDGE = 8;
		let raf = 0;
		const fit = () => {
			cancelAnimationFrame(raf);
			raf = requestAnimationFrame(() => {
				const vw = document.documentElement.clientWidth;
				for (const desc of keyEl.querySelectorAll(".desc")) {
					const dot = desc.previousElementSibling.getBoundingClientRect();
					const w = desc.offsetWidth;
					const left = dot.left + dot.width / 2 - w / 2;
					const fitted = Math.min(Math.max(left, EDGE), vw - EDGE - w);
					desc.style.setProperty("--shift", `${Math.round(fitted - left)}px`);
				}
			});
		};
		fit();
		// The key also moves when the nav row around it animates (Jump to sliding in)
		const nav = keyEl.closest(".timeline-nav");
		addEventListener("resize", fit);
		nav?.addEventListener("transitionend", fit);
		keyEl.addEventListener("pointerenter", fit, true);
		keyEl.addEventListener("focusin", fit);
		return {
			destroy() {
				cancelAnimationFrame(raf);
				removeEventListener("resize", fit);
				nav?.removeEventListener("transitionend", fit);
				keyEl.removeEventListener("pointerenter", fit, true);
				keyEl.removeEventListener("focusin", fit);
			}
		};
	}

	const [domainStart, domainEnd] = yScale.domain();
	const yearOptions = d3.timeYear
		.range(domainStart, d3.timeYear.offset(domainEnd, 1))
		.map((d) => d.getFullYear().toString())
		.filter((y) => +y >= 1987 && +y <= 2026);

	const minYear = yearOptions[0];
	const maxYear = yearOptions[yearOptions.length - 1];

	let year = $state(yearOptions[0] ?? "1989");

	// ------------------- HELPERS -------------------
	let isAutoScrolling = false;
	let scrollStopTimer = null;

	function yearChange() {
		isAutoScrolling = true;
		onYearSelect?.(year);

		const onScroll = () => {
			clearTimeout(scrollStopTimer);
			scrollStopTimer = setTimeout(() => {
				isAutoScrolling = false;
				window.removeEventListener("scroll", onScroll);
			}, 150);
		};

		window.addEventListener("scroll", onScroll, { passive: true });

		// Fallback in case scroll never fires (e.g. already at target)
		setTimeout(() => {
			isAutoScrolling = false;
			window.removeEventListener("scroll", onScroll);
		}, 2000);
	}

	// Clicking a key dot filters the timeline to that category; clicking it again clears
	function toggleCategory(categoryShort) {
		activeCategory.value = activeCategory.value === categoryShort ? null : categoryShort;
	}

	// Touch screens: tapping a key dot only shows its description (like hover
	// on desktop); it never filters. Tap again or anywhere else to hide it.
	function handleDotClick(i, categoryShort) {
		if (isTouch.current) {
			userHoveredIndex = userHoveredIndex === i ? null : i;
		} else {
			toggleCategory(categoryShort);
		}
	}

	$effect(() => {
		if (!isTouch.current || userHoveredIndex === null) return;
		const close = (e) => {
			if (!e.target.closest?.("#key .dot")) userHoveredIndex = null;
		};
		window.addEventListener("pointerdown", close);
		return () => window.removeEventListener("pointerdown", close);
	});

	function toggleMute() {
        // Turning sound on is a tap/click, so it can start the Web Audio
        // context the clip fades need (e.g. after starting muted)
        if (isAudioMuted.value) unlockAudio();
        isAudioMuted.value = !isAudioMuted.value;
    }

	$effect(() => {
		if (currentYear && !isAutoScrolling) {
			// Clamp so padding years (e.g. 2027) don't leave the select blank
			if (+currentYear > +maxYear) year = maxYear;
			else if (+currentYear < +minYear) year = minYear;
			else year = currentYear;
		}
	});
</script>

<svg style="display:none">
	<defs>
		<filter id="gooey">
			<feGaussianBlur in="SourceGraphic" stdDeviation="8" result="blur" />
			<feColorMatrix
				in="blur"
				mode="matrix"
				values="1 0 0 0 0  
                0 1 0 0 0  
                0 0 1 0 0  
                0 0 0 30 -15"
				result="goo"
			/>
			<feComposite in="SourceGraphic" in2="goo" operator="atop" />
		</filter>
	</defs>
</svg>

<nav class="timeline-nav" aria-label="Timeline controls" class:no-blur={index < 1} class:blowout-open={activeBlowoutId !== null}>
	<p id="Ashleé-target-nameplate" class="name" class:nav-hidden={index < 2 || activeBlowoutId !== null} class:dimmed={index === 4}>Ashleé</p>
	<div class="middle-wrapper" class:nav-hidden={index < 1}>
		<div class="top-row">
			<div
				class="select-wrapper"
				class:nav-hidden={index < 8 || activeBlowoutId !== null}
				inert={index < 8 || activeBlowoutId !== null}
			>
				<label for="year-select">Jump to</label>
				<select
					bind:value={year}
					id="year-select"
					onchange={yearChange}
				>
					{#each yearOptions as option}
						<option value={option}>{option}</option>
					{/each}
				</select>
			</div>
			<div class="btn-wrapper" class:nav-hidden={hideAudioToggle}>
				<label
					for="audio-toggle"
					class:black-lbl={activeBlowoutId}
					style:--lbl-glow={blowoutData?.color}
				>Sound</label>
				<button
					onclick={toggleMute}
					class="btn-toggle"
					class:is-playing={audioPlaying.value && !isAudioMuted.value}
					style:--playing-glow={blowoutData?.color}
					aria-label={audioPlaying.value && !isAudioMuted.value ? "Audio playing. Turn sound off" : "Toggle audio"}
				>
					{#if isAudioMuted.value}
						{@html VolumeOff}
						<span>Off</span>
					{:else}
						{@html Volume2}
						<span>On</span>
					{/if}
				</button>
			</div>
		</div>
		<!-- Bars and key share one spot and crossfade at step 7 → 8 -->
		<div class="key-slot">
			{#if showIntroProgress}
			<div
				transition:fade={{ duration: KEY_FADE_MS }}
				class="intro-progress"
				role="img"
				aria-label="Intro, part {introStep} of {introProgress.length}"
			>
				{#each introProgress as p}
					<div class="intro-bar">
						<div class="intro-bar-fill" style="transform: scaleX({p})"></div>
					</div>
				{/each}
			</div>
		{/if}
			{#if showKey}
			<div id="key" use:fitDescs transition:fade={{ duration: KEY_FADE_MS }}>
			{#each keyData as category, i}
				<div
					class="category category-{category.categoryShort}"
					class:is-muted={activeCategory.value !== null && activeCategory.value !== category.categoryShort}
				>
					<div class="goo-wrapper" style="filter:url(#gooey)">
						<div
							class="dot"
							class:is-active={activeCategory.value === category.categoryShort}
							role="button"
							tabindex="0"
							aria-pressed={isTouch.current ? undefined : activeCategory.value === category.categoryShort}
							aria-expanded={isTouch.current ? userHoveredIndex === i : undefined}
							aria-label={isTouch.current ? category.categoryLong : `Show only ${category.categoryLong}`}
							aria-describedby="key-desc-{category.categoryShort}"
							style="background-color: {colors[i]}"
							onclick={() => handleDotClick(i, category.categoryShort)}
							onkeydown={(e) => {
								if (e.key === "Enter" || e.key === " ") {
									e.preventDefault();
									toggleCategory(category.categoryShort);
								}
							}}
							onmouseenter={() => { if (!isTouch.current) userHoveredIndex = i; }}
							onmouseleave={() => { if (!isTouch.current) userHoveredIndex = null; }}
							onfocus={() => (userHoveredIndex = i)}
							onblur={() => { if (userHoveredIndex === i) userHoveredIndex = null; }}
						></div>
						<!-- Shown on hover and on keyboard focus. Screen readers get it as the
						     dot's description (aria-describedby), so it's hidden from them here
						     to avoid reading it twice -->
						<div
							class="desc"
							id="key-desc-{category.categoryShort}"
							aria-hidden="true"
							style="background-color: {colors[i]}"
							class:visible={userHoveredIndex !== null
								? i === userHoveredIndex
								: i === animatedVisibleIndex || (i === 1 && instructionsIndex === 8)}
						>
							<p><span>{category.categoryLong}</span></p>
							<p>{category.definition}</p>
						</div>
					</div>
				</div>
			{/each}
			</div>
			{/if}
		</div>
	</div>
	<p id="Jan-target-nameplate" class="name" class:nav-hidden={index < 2 || activeBlowoutId !== null} class:dimmed={index === 3}>Jan</p>
</nav>

<style>
	.timeline-nav {
		display: flex;
		flex-direction: row;
		align-items: top;
		justify-content: space-between;
		width: 100%;
		pointer-events: none;
		padding: 0.25rem 0.5rem;
		position: relative;
		isolation: isolate; /* keeps the ::before blur layer behind the nav's content */
		/* Space left unblurred on each side: clears the side paths and the
		   nameplates, and in the blowout the close button (left) and the
		   mini-timeline (right). Same width whether the blowout is open or not. */
		--blur-side-gap: 9rem;
	}

	/* Backdrop band: fixed width (full width minus the side gaps), so it covers
	   the blowout's video and text as well as the nav controls. Two masks
	   intersect: one fades the bottom edge (the band extends past the nav so
	   the falloff is gradual), one softens the left and right edges.
	   Over the scrolling timeline it's a tint, not a blur: a backdrop-filter
	   over moving content is re-blurred every scroll frame, which janks
	   Safari. The blowout doesn't scroll, so it keeps the blur. */
	.timeline-nav::before {
		content: "";
		position: absolute;
		inset: 0 var(--blur-side-gap) -2rem var(--blur-side-gap);
		z-index: -1;
		pointer-events: none;
		background-color: color-mix(in srgb, var(--color-bg) 70%, transparent);
		mask-image:
			linear-gradient(to bottom, black 50%, transparent),
			linear-gradient(to right, transparent, black 2rem, black calc(100% - 2rem), transparent);
		mask-composite: intersect;
		-webkit-mask-image:
			linear-gradient(to bottom, black 50%, transparent),
			linear-gradient(to right, transparent, black 2rem, black calc(100% - 2rem), transparent);
		-webkit-mask-composite: source-in;
		transition: opacity 0.4s ease;
	}

	.timeline-nav.blowout-open::before {
		background-color: transparent;
		backdrop-filter: blur(2px);
		-webkit-backdrop-filter: blur(2px);
	}

	/* Hidden on the title step, along with the middle controls */
	.timeline-nav.no-blur::before {
		opacity: 0;
	}

	.middle-wrapper {
		display: flex;
		max-width: 25rem; /* 400px at default text size */
		flex-direction: column;
		align-items: center;
		gap: 0.5rem;
		padding-top: 1rem;
		pointer-events: auto;
		opacity: 1;
		visibility: visible;
		transition:
			opacity 0.4s ease,
			visibility 0.4s ease;
	}

	.middle-wrapper.nav-hidden {
		opacity: 0;
		visibility: hidden;
		pointer-events: none;
	}

	.top-row {
		display: flex;
		flex-direction: row;
		align-items: center;
		justify-content: center;
		--row-gap: 2rem;
		gap: var(--row-gap);
		width: 100%;
	}

	label {
		font-family: var(--sans);
	}

	label.black-lbl {
		color: var(--color-bg);
		/* Glow in the blowout's color so the label separates from blowout
		   text it overlaps; stacked shadows make a solid halo, not a smudge */
		text-shadow:
			0 0 2px var(--lbl-glow, transparent),
			0 0 4px var(--lbl-glow, transparent),
			0 0 8px var(--lbl-glow, transparent),
			0 0 12px var(--lbl-glow, transparent);
	}

	.btn-wrapper {
		display: flex;
		flex-direction: row;
		align-items: center;
		gap: 0.5rem;
	}

	.btn-wrapper.nav-hidden {
		display: none;
	}

	.btn-toggle {
		background-color: var(--color-gray-900);
		border: 2px solid var(--color-gray-800);
		color: var(--color-fg);
		display: flex;
		flex-direction: row;
		gap: 0.5rem;
	}

	/* Something is playing: the icon's two sound waves fade in and out one
	   after the other, and the button gets a faint glow (the blowout's color
	   in a blowout). The icon comes from {@html}, hence :global. */
	.btn-toggle {
		transition: box-shadow 400ms ease;
	}

	.btn-toggle.is-playing {
		box-shadow: 0 0 6px -2px rgba(255, 255, 255, 0.25);
		box-shadow: 0 0 6px -2px
			color-mix(in srgb, var(--playing-glow, #fff) 50%, transparent);
	}

	.btn-toggle.is-playing :global(svg path:nth-of-type(2)) {
		animation: sound-wave 1.2s ease-in-out infinite;
	}

	.btn-toggle.is-playing :global(svg path:nth-of-type(3)) {
		animation: sound-wave 1.2s ease-in-out 0.3s infinite;
	}

	@keyframes sound-wave {
		0%,
		100% {
			opacity: 1;
		}
		50% {
			opacity: 0.15;
		}
	}

	/* Reduced motion: no animated waves; the glow stays */
	@media (prefers-reduced-motion: reduce) {
		.btn-toggle.is-playing :global(svg path) {
			animation: none;
		}
	}

	.select-wrapper {
		display: flex;
		flex-direction: row;
		align-items: center;
		gap: 0.5rem;
	}

	/* Hidden before step 8 and in blowouts. Collapses (width and the row gap)
	   and fades instead of display: none, so the sound button slides over
	   and "Jump to" fades in, rather than everything jumping at step 8 */
	.select-wrapper {
		max-width: 14rem;
		overflow: hidden;
		white-space: nowrap;
		transition:
			max-width 400ms ease,
			margin-right 400ms ease,
			opacity 400ms ease;
	}

	.select-wrapper.nav-hidden {
		max-width: 0;
		margin-right: calc(-1 * var(--row-gap));
		opacity: 0;
	}

	select {
		background-color: var(--color-gray-900);
		border: 2px solid var(--color-gray-800);
		pointer-events: auto;
		color: var(--color-fg);
		background-image: url(data:image/svg+xml;charset=US-ASCII,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%20256%20448%22%20enable-background%3D%22new%200%200%20256%20448%22%3E%3Cstyle%20type%3D%22text%2Fcss%22%3E.arrow%7Bfill%3A%23FFFFFF%3B%7D%3C%2Fstyle%3E%3Cpath%20class%3D%22arrow%22%20d%3D%22M255.9%20168c0-4.2-1.6-7.9-4.8-11.2-3.2-3.2-6.9-4.8-11.2-4.8H16c-4.2%200-7.9%201.6-11.2%204.8S0%20163.8%200%20168c0%204.4%201.6%208.2%204.8%2011.4l112%20112c3.1%203.1%206.8%204.6%2011.2%204.6%204.4%200%208.2-1.5%2011.4-4.6l112-112c3-3.2%204.5-7%204.5-11.4z%22%2F%3E%3C%2Fsvg%3E%0A);
	}

	.name {
		font-family: var(--marsha);
		text-transform: uppercase;
		font-weight: 700;
		font-size: var(--18px);
		width: 120px;
		/* Never narrower than its text, so it grows with larger text sizes */
		min-width: max-content;
		padding-inline: 0.25rem;
		white-space: nowrap;
		height: 2.5rem;
		display: flex;
		align-items: center;
		justify-content: center;
		background: var(--color-fg);
		border-radius: 1.25rem;
		border: 2px solid var(--color-bg);
		color: var(--color-bg);
		box-shadow: 2px 2px 10px rgba(0, 0, 0, 0.2);
		opacity: 1;
		visibility: visible;
		transition:
			opacity 0.4s ease,
			visibility 0.4s ease,
			filter 0.4s ease;
	}

	.name.nav-hidden {
		opacity: 0;
		visibility: hidden;
		pointer-events: none;
	}

	/* 0.5 keeps the dimmed name readable: 4.9:1 text on plate (0.4 was 3.5:1) */
	.name.dimmed {
		filter: brightness(0.5);
	}

	#key {
		/* .key-slot's width, or the dots' minimum if that's wider; any
		   overflow is split evenly on both sides so the key stays centered
		   and the slot (and everything around it) never resizes */
		width: max(100%, var(--key-min-width));
		margin-inline: min(0px, calc((100% - var(--key-min-width)) / 2));
		display: flex;
		flex-direction: row;
		justify-content: space-between;
	}

	/* The intro bars and the key stack in one grid cell, so during the
	   crossfade they overlap instead of pushing each other down */
	.key-slot {
		/* One fixed width for the bars and the key alike. If either sized
		   itself from the nav's middle column, the column (and with it the
		   nameplates) would resize when the bars leave, and the key would
		   snap inward after fading in. */
		width: min(12rem, 60vw);
		/* The key's dots need this much room (7 dots); see #key below */
		/* Dot size; shrinks below 2rem only if 7 dots wouldn't fit on screen
		   (very large text on a narrow screen) */
		--dot: min(2rem, calc((100vw - 1rem) / 7));
		--key-min-width: calc(var(--dot) * 7);
		display: grid;
		/* Track locked to the slot's width: an auto track would grow to fit
		   the key while it's shown and shrink back when it leaves, snapping
		   the bars narrower on the way from step 8 back to 7 */
		grid-template-columns: minmax(0, 1fr);
		justify-items: center;
	}

	.key-slot > :global(*) {
		grid-area: 1 / 1;
	}

	/* Intro steps 1–7: one bar per step, filling as you scroll through it.
	   In the key's spot, centered on its dots' row, until the key shows at
	   step 8. A fixed width: during the intro the nav's middle column holds
	   only the sound button, so a percentage would make the bars tiny. */
	.intro-progress {
		width: 100%; /* of .key-slot */
		height: 2rem;
		margin: 0 auto;
		display: flex;
		flex-direction: row;
		align-items: center;
		gap: 0.375rem;
		pointer-events: none;
	}

	.intro-bar {
		flex: 1;
		height: 4px;
		border-radius: 2px;
		/* gray-600: the empty bars at 3.4:1 against the page (WCAG asks 3:1
		   for graphics like this); gray-800 was 1.5:1 */
		background-color: var(--color-gray-600);
		overflow: hidden;
	}

	.intro-bar-fill {
		width: 100%;
		height: 100%;
		background-color: var(--color-fg);
		transform-origin: left center;
		transition: transform 100ms linear;
	}

	.category {
		width: 14.28%;
		font-size: var(--14px);
		font-family: var(--sans);
		display: flex;
		flex-direction: column;
		align-items: center;
		position: relative;
	}

	.category span {
		font-family: var(--marsha);
		text-transform: uppercase;
		font-size: var(--16px);
	}

	.dot {
		width: var(--dot, 2rem);
		height: var(--dot, 2rem);
		border-radius: 50%;
		cursor: pointer;
		transform: scale(1);
		transition: all 0.25s linear;
	}

	@media (hover: hover) {
		.dot:hover {
			transform: scale(1.1);
		}
	}

	/* Selected category: bigger dot. (Rings or shadows would get melted by
	   the gooey filter, so scale is the signal.) */
	.dot.is-active {
		transform: scale(1.25);
	}

	/* Other categories while a filter is on. Opacity goes on .category,
	   outside the gooey filter: inside it, low alpha gets thresholded away. */
	.category {
		transition: opacity 0.3s ease;
	}

	.category.is-muted {
		opacity: 0.35;
	}

	.desc {
		position: absolute;
		top: 2rem; /* pushed a little below the dot */
		left: 50%;
		transform: translateX(calc(-50% + var(--shift, 0px)));
		display: flex;
		flex-direction: column;
		border-radius: 1rem;
		padding: 1rem;
		z-index: 1000;
		color: var(--color-bg);
		/* make it wider than the dot */
		width: 260px;
		max-width: calc(100vw - 1rem);

		/* blob reveal, centered on the dot even when --shift moves the box */
		clip-path: circle(0% at calc(50% - var(--shift, 0px)) 0%);
		opacity: 0;
		transition:
			clip-path 0.45s ease,
			opacity 0.25s ease;
	}

	.desc.visible {
		clip-path: circle(150% at calc(50% - var(--shift, 0px)) 0%);
		opacity: 1;
	}

	.desc p {
		padding: 0;
		margin: 0;
	}

	.desc p:first-of-type {
		font-weight: 700;
	}

	@media(max-width: 760px) {
		.timeline-nav {
			align-items: flex-start;
			padding: 0.125rem;
			--blur-side-gap: 7rem;
		}
        .name {
            font-size: var(--16px);
			height: 2.25rem;
			width: 100px;
        }
		.desc p {
			font-size: var(--12px);
		}

		.category span{
			font-size: var(--12px);
		}
    }

	@media(max-width: 600px) {
		.middle-wrapper {
			max-width: 16.25rem; /* 260px at default text size */
			padding-top: 0.5rem;
		}

		.name {
			margin: 0.5rem 0;
		}

		.key-slot {
			--dot: min(1.75rem, calc((100vw - 1rem) / 7));
		}

		
		.desc {
			max-width: min(200px, calc(100vw - 1rem));
		}

		label, .btn-toggle, select {
			font-size: var(--14px);
		}

		.top-row {
			--row-gap: 1rem;
		}

		.select-wrapper, .btn-wrapper {
			gap: 0.25rem;
		}
	}

	@media(max-width: 500px) {
		.top-row {
			justify-content: center;
		}

		/* Hidden visually only: with display: none the year picker would
		   lose its accessible name ("Jump to") for screen readers */
		label {
			position: absolute;
			width: 1px;
			height: 1px;
			overflow: hidden;
			clip-path: inset(50%);
			white-space: nowrap;
		}

		.name {
			/* Grows with larger text, but only until it would crowd the
			   controls between the nameplates off a narrow screen. 4.5vw is
			   above 14px on every phone width, so default sizing is unchanged */
			font-size: min(var(--14px), 4.5vw);
			width: 80px;
			padding-inline: 0.125rem;
		}
	}
</style>
