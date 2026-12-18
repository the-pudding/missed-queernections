<script>
    // ─── IMPORTS ──────────────────────────────────────────────────────────────
    import { base } from "$app/paths";
    import * as d3 from "d3";
    import { untrack } from "svelte";
    import { SvelteMap } from "svelte/reactivity";
    import { MOVE_MS } from "$utils/tween.svelte.js";
    import { prefersReducedMotion } from "svelte/motion";
    import { playClip } from "$utils/clipPlayer.js";
    import combinedData from "$data/combined.csv";
    import copy from "$data/copy.json";
    import {
        activeCategory,
        themes,
        colors,
        activeSection,
        instructionsVisible,
        isAudioMuted,
        audioUnlocked,
        isTouch,
        setAudioPlaying
    } from "$runes/misc.svelte.js";
    import Path from "$components/NEWTimeline.Side.Path.svelte";
    import Circle from "$components/NEWTimeline.Side.Circle.svelte";
    import Tooltip from "$components/NEWTimeline.Side.Tooltip.svelte";
    import Blowout from "$components/NEWTimeline.Side.Blowout.svelte";
    import YourEvents from "$components/YourEvents.svelte";
    import inView from "$actions/inView.js";
    import Nav from "$components/NEWTimeline.Nav.svelte";
    import Instructions from "$components/NEWTimeline.Instructions.svelte";
    import TextVersion from "$components/NEWTimeline.TextVersion.svelte";
    import Outro from "$components/Outro.svelte";

    // ─── SECTION STATE ───────────────────────────────────────────────────────


    // ─── SVG + SCROLL STATE ───────────────────────────────────────────────────
    let svgHeight = $state(60000); // Tall canvas
    // Outro sits below the last date; paths extend (and fade) through it
    let outroHeight = $state(0);
    const totalHeight = $derived(svgHeight + outroHeight);
    let svgWidth = $state(0);
    let scrollY = $state(0);
    let windowHeight = $state(0);
    // Viewport height that ignores mobile Safari's toolbar collapsing and
    // expanding (documentElement.clientHeight stays at the small viewport;
    // innerHeight jumps ~80px as you scroll). Used for the tooltip window, so
    // tooltips at its edge don't hide and re-show when the toolbar moves.
    let stableHeight = $state(0);
    const measureStableHeight = () =>
        (stableHeight = document.documentElement.clientHeight || window.innerHeight);
    $effect(() => {
        measureStableHeight();
    });
    let maxScroll = $state(0);
    let pathStrokeWidth = $derived(svgWidth < 460 ? 4 : 6);

    const timelineScroll = $derived(scrollY);

    // ─── DATE SCALE ───────────────────────────────────────────────────────────
    const allDates = combinedData
        .map((d) => new Date(d.longDate || d.date))
        .filter(Boolean);
    const [minDate, maxDate] = d3.extent(allDates);

    const yScale = d3
        .scaleTime()
        .domain([minDate, maxDate])
        .range([-100, svgHeight]);

    const yearTicks = d3.timeYear.range(minDate, d3.timeYear.offset(maxDate, 1));

    const isAtEnd = $derived(
        windowHeight > 0 && timelineScroll + windowHeight >= svgHeight - 1000
    );

    // ─── BLOWOUT STATE ────────────────────────────────────────────────────────
    let activeBlowoutId = $state(null);
    let blowoutData = $state(null);
    let blowoutColor = $state(null);
    let blowoutOriginX = $state("50%");
    let blowoutOriginY = $state("50%");
    // Index of the open blowout within pickEvents (the filter-aware pick list)
    const currentPickIndex = $derived(
        blowoutData ? pickEvents.findIndex((p) => p.event === blowoutData.event) : -1
    );

    let svgEl = $state(null);
    let timelineSectionElement = $state(null);

    // Look up live rendered coordinates for any event name
    function getCircleCoords(eventKey) {
        if (!renderedData) return null;
        for (const side of renderedData) {
            for (const theme of side.themesData) {
                const found = theme.circles.find((c) => c.event === eventKey);
                if (!found) continue;
                // Use where the dot is headed, not where it is drawn now: the
                // segment flag (segmentOn) only flips in an effect after
                // activeSegmentKeys changes, so found.cx can still be the lane x
                const pulled = found.pullKey != null && activeSegmentKeys.has(found.pullKey);
                return {
                    cx: found.laneX + (pulled ? found.pullDx : 0),
                    cy: found.cy,
                    activationKey: found.activationKey
                };
            }
        }
        return null;
    }

    // Calculates pixel-exact viewport screen coordinates for any circle or pick event
    function getCircleOrigin(circleOrPick) {
        if (!svgEl) return { x: "50%", y: "50%" };

        let cx = circleOrPick.cx;
        let cy = circleOrPick.cy;

        if (cx === undefined || cy === undefined) {
            const coords = getCircleCoords(circleOrPick.event);
            if (coords) {
                cx = coords.cx;
                cy = coords.cy;
            } else {
                cx = svgWidth / 2;
                cy = circleOrPick.cy;
            }
        }

        // Clamped to the screen: the circle opens to 150% around this point,
        // and from a point far off screen it would never cover the viewport
        // (the blowout stayed invisible, with clicks falling through)
        const rect = svgEl.getBoundingClientRect();
        const clamp = (v, max) => Math.min(Math.max(v, 0), max);
        return {
            x: `${clamp(rect.left + cx, window.innerWidth)}px`,
            y: `${clamp(rect.top + cy, window.innerHeight)}px`
        };
    }

    function handlePickClick(circle, themeColor) {
        activeBlowoutId = circle.event + circle.cy;
        blowoutData = { ...circle, color: themeColor };
        blowoutColor = themeColor;

        if (circle.activationKey != null && !activeSegmentKeys.has(circle.activationKey)) {
            const next = new Set(activeSegmentKeys);
            next.add(circle.activationKey);
            activeSegmentKeys = next;
        }

        document.body.style.overflow = "hidden";

        const origin = getCircleOrigin(circle);
        blowoutOriginX = origin.x;
        blowoutOriginY = origin.y;
    }

    // Safari (desktop or iOS), not Chrome/Edge/Firefox, which also say "Safari" in their UA
    const isSafari =
        typeof navigator !== "undefined" &&
        /^((?!chrome|chromium|crios|fxios|edg|android).)*safari/i.test(navigator.userAgent);

    // Fade the chart out, jump while it's hidden (so the jump's unpainted
    // frame never shows), wait two frames for the new spot to paint, then
    // fade back in. `whileFadingIn` runs as the fade-in starts.
    function fadeJump(jumpY, whileFadingIn) {
        const fadeOut = figureEl.animate([{ opacity: 1 }, { opacity: 0 }], {
            duration: 150,
            easing: "ease-in",
            fill: "forwards"
        });
        fadeOut.onfinish = () => {
            window.scrollTo({ top: jumpY, behavior: "instant" });
            requestAnimationFrame(() =>
                requestAnimationFrame(() => {
                    whileFadingIn?.();
                    figureEl
                        .animate([{ opacity: 0 }, { opacity: 1 }], { duration: 300, easing: "ease-out" })
                        .onfinish = () => fadeOut.cancel(); // its fill held opacity 0 until now
                })
            );
        };
    }

    // "Open more about…" in the text version: open the event's blowout as if
    // its dot had been clicked
    // Opening from the text version can happen with the event's dot far off
    // screen, so go through navigateToIndex, which scrolls to it first (as
    // the mini-timeline does). Falls back to a plain open if the pick isn't
    // in the (category-filtered) pick list.
    function openPickByName(eventName) {
        const i = pickEvents.findIndex((p) => p.event === eventName);
        if (i >= 0) return navigateToIndex(i);
        for (const sideData of renderedData) {
            for (const theme of sideData.themesData) {
                const circle = theme.circles.find((c) => c.event === eventName && c.isPick);
                if (circle) return handlePickClick(circle, theme.themeColor);
            }
        }
    }

    function scrollToYear(yearStr) {
        const yearDate = new Date(parseInt(yearStr), 0, 1);
        const yPixel = yScale(yearDate);
        if (yPixel > maxScroll) maxScroll = yPixel;
        const targetScrollY = Math.max(0, yPixel - windowHeight / 2);
        const distance = targetScrollY - window.scrollY;
        // Reduce motion: just jump, no scrolling or fading
        if (prefersReducedMotion.current) {
            window.scrollTo({ top: targetScrollY, behavior: "instant" });
            return;
        }
        if (!figureEl || Math.abs(distance) < 1) {
            window.scrollTo({ top: targetScrollY, behavior: "smooth" });
            return;
        }
        // Touch screens: a smooth scroll across years of timeline makes every
        // dot, line and tooltip on the way animate, which is janky on phones.
        // Fade, jump straight there, fade back in.
        if (isTouch.current) {
            fadeJump(targetScrollY);
            return;
        }
        // Desktop Safari can't keep up with that smooth scroll either: fade,
        // jump to one screen short of the target, then fade back in while
        // smooth scrolling the last screen. Other desktop browsers handle the
        // full smooth scroll fine, and short jumps always just scroll.
        const lead = windowHeight;
        if (!isSafari || Math.abs(distance) <= lead * 2) {
            window.scrollTo({ top: targetScrollY, behavior: "smooth" });
            return;
        }
        fadeJump(targetScrollY - Math.sign(distance) * lead, () =>
            window.scrollTo({ top: targetScrollY, behavior: "smooth" })
        );
    }

    function closeBlowout() {
        // Re-aim the closing circle at the open event's dot as it sits now.
        // The origin was measured when the blowout opened or navigated, before
        // the page finished scrolling (Safari) or the dot moved to center.
        if (blowoutData) {
            const origin = getCircleOrigin({ event: blowoutData.event, cy: blowoutData.cy });
            blowoutOriginX = origin.x;
            blowoutOriginY = origin.y;
        }
        activeBlowoutId = null;
        blowoutData = null;
        document.body.style.overflow = "auto";
    }

    function navigateToIndex(index) {
        if (
            index < 0 ||
            index >= pickEvents.length ||
            index === currentPickIndex
        )
            return;

        const pick = pickEvents[index];
        blowoutData = { ...pick };
        blowoutColor = pick.color;
        activeBlowoutId = pick.event + pick.cy;

        if (pick.activationKey != null) {
            const next = new Set(activeSegmentKeys);
            next.add(pick.activationKey);
            activeSegmentKeys = next;
        }

        if (pick.cy > maxScroll) maxScroll = pick.cy;

        const svgRect = svgEl?.getBoundingClientRect();
        const svgPageTop = (svgRect?.top || 0) + window.scrollY;
        const circlePageY = svgPageTop + pick.cy;
        const targetScrollY = Math.max(0, circlePageY - windowHeight / 2);

        document.body.style.overflow = "auto";
        window.scrollTo({ top: targetScrollY });
        document.body.style.overflow = "hidden";

        const origin = getCircleOrigin(pick);
        blowoutOriginX = origin.x;
        blowoutOriginY = origin.y;
    }

    function navigateBlowout(direction) {
        navigateToIndex(currentPickIndex + direction);
    }

    // ─── HOVER STATE ──────────────────────────────────────────────────────────
    let hoveredId = $state(null);
    let hoveredEventName = $state(null);

    let activeHoverThemes = $derived.by(() => {
        if (!hoveredEventName) return [];
        const associatedThemes = new Set();
        renderedData.forEach((side) => {
            side.themesData.forEach((theme) => {
                if (theme.circles.some((c) => c.event === hoveredEventName)) {
                    associatedThemes.add(theme.themeName);
                }
            });
        });
        return Array.from(associatedThemes);
    });

    // ─── CATEGORY FILTER (nav key) ────────────────────────────────────────────
    function isFilteredOut(themeName) {
        return activeCategory.value !== null && themeName !== activeCategory.value;
    }

    // The key only shows from step 8 on; scrolling back above it clears the filter
    $effect(() => {
        if (currentInstructionIndex < 8 && activeCategory.value !== null) {
            activeCategory.value = null;
        }
    });

    function isThemeDimmed(themeName) {
        if (isFilteredOut(themeName)) return true;
        return hoveredEventName !== null && !activeHoverThemes.includes(themeName);
    }

    // ─── DATA PROCESSING ──────────────────────────────────────────────────────
    const processData = (rawData) => {
        const formattedData = rawData
            .map((d) => ({ ...d, parsedDate: new Date(d.longDate || d.date) }))
            .filter((d) => !isNaN(d.parsedDate));

        const dateRange = d3.timeDay.range(minDate, d3.timeDay.offset(maxDate, 1));

        const sides = [
            { key: "ashleé", themeCol: "ashleéTheme" },
            { key: "jan", themeCol: "janTheme" }
        ];

        const sidesData = sides.map((side) => {
            const groupedByTheme = d3.group(formattedData, (d) => {
                const val = d[side.themeCol];
                return val && val.trim() !== "" ? val.trim() : "none";
            });

            return {
                side: side.key,
                themesData: themes.map((themeName) => {
                    const realEvents = groupedByTheme.get(themeName) || [];
                    const eventMap = d3.group(realEvents, (d) =>
                        d3.timeFormat("%B %-d, %Y")(d.parsedDate)
                    );

                    const realEventIndices = [];
                    const dailyEvents = dateRange.map((date, i) => {
                        const dateString = d3.timeFormat("%B %-d, %Y")(date);
                        const existing = eventMap.get(dateString);
                        const isCenterMatch =
                            existing &&
                            existing[0].janTheme === existing[0].ashleéTheme &&
                            String(existing[0].match) === "1";
                        
                        const rawPick = existing ? String(existing[0].pick ?? "").trim() : "";
                        const isPick = ["Y", "J", "A"].includes(rawPick);
                        const pickLetter = isPick ? rawPick : null;

                        if (isCenterMatch)
                            realEventIndices.push({
                                index: i,
                                type: "center",
                                parsedDate: date
                            });
                        else if (existing)
                            realEventIndices.push({
                                index: i,
                                type: "lane",
                                parsedDate: date
                            });

                        return existing
                            ? {
                                    ...existing[0],
                                    isPlaceholder: false,
                                    parsedDate: date,
                                    isCenterMatch,
                                    isPick,
                                    pickLetter,
                                    audio: existing[0].audio
                                }
                            : { parsedDate: date, isPlaceholder: true };
                    });

                    const WINDOW = 45;
                    const BRIDGE = 100;

                    dailyEvents.forEach((day, i) => {
                        let finalPull = 0;
                        let triggerDate = day.parsedDate;

                        const prevEvent = [...realEventIndices]
                            .reverse()
                            .find((e) => e.index <= i);
                        const nextEvent = realEventIndices.find((e) => e.index > i);
                        const prevDepth = prevEvent
                            ? prevEvent.type === "center"
                                ? 1.0
                                : 0.5
                            : 0;
                        const nextDepth = nextEvent
                            ? nextEvent.type === "center"
                                ? 1.0
                                : 0.5
                            : 0;

                        if (prevEvent?.index === i) {
                            finalPull = prevDepth;
                            triggerDate = prevEvent.parsedDate;
                        } else if (
                            prevEvent &&
                            nextEvent &&
                            nextEvent.index - prevEvent.index < BRIDGE
                        ) {
                            const t =
                                (i - prevEvent.index) / (nextEvent.index - prevEvent.index);
                            finalPull =
                                prevDepth +
                                (nextDepth - prevDepth) * ((1 - Math.cos(t * Math.PI)) / 2);
                            triggerDate = prevEvent.parsedDate;
                        } else {
                            let rampPull = 0;
                            if (prevEvent && i - prevEvent.index <= WINDOW) {
                                const t = (i - prevEvent.index) / (WINDOW + 1);
                                rampPull = prevDepth * ((1 + Math.cos(Math.PI * t)) / 2);
                                triggerDate = prevEvent.parsedDate;
                            }
                            if (nextEvent && nextEvent.index - i <= WINDOW) {
                                const t = (nextEvent.index - i) / (WINDOW + 1);
                                const incomingPull =
                                    nextDepth * ((1 + Math.cos(Math.PI * t)) / 2);
                                if (incomingPull > rampPull) {
                                    rampPull = incomingPull;
                                    triggerDate = nextEvent.parsedDate;
                                }
                            }
                            finalPull = rampPull;
                        }

                        day.combinedPull = finalPull;
                        day.triggerY = yScale(triggerDate);
                    });

                    let runStartKey = null;
                    for (const day of dailyEvents) {
                        if (day.combinedPull > 0) {
                            if (runStartKey === null) runStartKey = yScale(day.parsedDate);
                            day.segmentKey = runStartKey;
                        } else {
                            runStartKey = null;
                            day.segmentKey = null;
                        }
                    }

                    const pathPoints = dailyEvents.filter((d, i, arr) => {
                        if (i === 0 || i === arr.length - 1) return true;
                        if (!d.isPlaceholder) return true;
                        return (
                            d.combinedPull !== arr[i - 1].combinedPull ||
                            d.triggerY !== arr[i - 1].triggerY ||
                            i % 10 === 0
                        );
                    });

                    const circlePoints = dailyEvents.filter((d) => !d.isPlaceholder);

                    return { themeName, pathPoints, circlePoints };
                })
            };
        });

        // ─── SYNCHRONIZE SEGMENT KEYS FOR CENTER MATCHES ───────────────────
        themes.forEach((_, themeIdx) => {
            const janTheme = sidesData[0].themesData[themeIdx];
            const ashleeTheme = sidesData[1].themesData[themeIdx];

            janTheme.circlePoints.forEach((janCircle) => {
                if (janCircle.isCenterMatch && janCircle.segmentKey != null) {
                    const janKey = janCircle.segmentKey;
                    const ashleeCircle = ashleeTheme.circlePoints.find(
                        (c) => c.parsedDate.getTime() === janCircle.parsedDate.getTime()
                    );
                    if (ashleeCircle && ashleeCircle.segmentKey != null) {
                        const ashleeKey = ashleeCircle.segmentKey;
                        const unifiedKey = Math.min(janKey, ashleeKey);

                        [janTheme, ashleeTheme].forEach((sideTheme) => {
                            sideTheme.pathPoints.forEach((p) => {
                                if (p.segmentKey === janKey || p.segmentKey === ashleeKey) {
                                    p.segmentKey = unifiedKey;
                                }
                            });
                            sideTheme.circlePoints.forEach((c) => {
                                if (c.segmentKey === janKey || c.segmentKey === ashleeKey) {
                                    c.segmentKey = unifiedKey;
                                }
                            });
                        });
                    }
                }
            });
        });

        return sidesData;
    };

    const baseData = processData(combinedData);

    // ─── AUDIO ENGINE & CROSSFADER ────────────────────────────────────────────
    // Clips fade in, fade out over their last moments, and fade out when
    // stopped or replaced (see utils/clipPlayer.js), so nothing cuts abruptly
    let activeClip = null;
    const currentlyActiveAudioKeys = new Set();

    function stopActiveClip(fadeMs) {
        activeClip?.stop(fadeMs);
        activeClip = null;
    }

    function playWithCrossfade(src, circleId) {
        // The old clip fades out while the new one fades in
        stopActiveClip(400);
        const clip = playClip(src, {
            onEnded: () => {
                if (currentPlayingAudioCircleId === circleId) currentPlayingAudioCircleId = null;
            }
        });
        activeClip = clip;
        clip.started.catch((err) => {
            if (currentPlayingAudioCircleId === circleId) currentPlayingAudioCircleId = null;
            if (err?.name !== "AbortError") console.warn("Audio playback blocked or failed:", err);
        });
    }

    const audioMatches = (() => {
        const list = [];
        const byKey = new Map();
        for (const sideData of baseData) {
            for (const theme of sideData.themesData) {
                for (const d of theme.circlePoints) {
                    if (!d.isCenterMatch || !d.audio) continue;
                    const key = d.audio + d.parsedDate.getTime();
                    // Same clip appears once per side; remember every theme it sits in
                    if (byKey.has(key)) {
                        byKey.get(key).themes.add(theme.themeName);
                        continue;
                    }
                    const match = {
                        audio: d.audio,
                        segmentKey: d.segmentKey ?? yScale(d.parsedDate),
                        circleId: d.event + yScale(d.parsedDate),
                        themes: new Set([theme.themeName])
                    };
                    byKey.set(key, match);
                    list.push(match);
                }
            }
        }
        return list;
    })();

    // Muted by the nav key filter: none of the clip's themes is the active category
    function isAudioFilteredOut(match) {
        return [...match.themes].every((t) => isFilteredOut(t));
    }

    const allPickEvents = (() => {
        const byEvent = new Map();
        const picks = [];
        for (const sideData of baseData) {
            for (const [themeIndex, theme] of sideData.themesData.entries()) {
                for (const d of theme.circlePoints) {
                    if (!d.isPick) continue;
                    // A pick can sit in a different theme on each side; keep all of them
                    if (byEvent.has(d.event)) {
                        byEvent.get(d.event).themes.add(theme.themeName);
                        continue;
                    }
                    const pick = {
                        themes: new Set([theme.themeName]),
                        event: d.event,
                        date: d.date,
                        eventSecondary: d.eventSecondary,
                        color: colors[themeIndex],
                        cy: yScale(d.parsedDate),
                        activationKey: d.segmentKey ?? yScale(d.parsedDate),
                        pickLetter: d.pickLetter
                    };
                    byEvent.set(d.event, pick);
                    picks.push(pick);
                }
            }
        }
        return picks.sort((a, b) => a.cy - b.cy);
    })();

    // Picks shown in the blowout's mini-timeline and prev/next: only the
    // filtered category's picks while a key filter is on, in that category's color
    const pickEvents = $derived.by(() => {
        const cat = activeCategory.value;
        if (cat === null) return allPickEvents;
        const color = colors[themes.indexOf(cat)];
        return allPickEvents
            .filter((p) => p.themes.has(cat))
            .map((p) => ({ ...p, color }));
    });

    let currentPlayingAudioCircleId = $state(null);
    // Drives the nav sound button's "playing" animation
    $effect(() => {
        setAudioPlaying("timeline", currentPlayingAudioCircleId !== null);
        return () => setAudioPlaying("timeline", false);
    });

    // ─── AUDIO PLAYBACK TRIGGER EFFECT ─────────────────────────────────────────
    $effect(() => {
        // If blowout overlay is active, audio is muted, or audio isn't unlocked -> pause & cancel
        if (activeBlowoutId !== null || isAudioMuted.value || !audioUnlocked.value) {
            stopActiveClip();
            currentPlayingAudioCircleId = null;
            return;
        }

        // Several segments can switch on in one go: coming out of a blowout
        // after jumping around its mini-timeline (segments switch on while
        // audio is paused there), a year-dropdown jump, or a very fast scroll.
        // Only one clip should play then: the one nearest where the reader
        // has landed, i.e. the newly reached clip furthest down the page,
        // and only if it's within a screen above the middle of the screen.
        let toPlay = null;
        for (const match of audioMatches) {
            const isActive = activeSegmentKeys.has(match.segmentKey);
            const wasActive = currentlyActiveAudioKeys.has(match.segmentKey);
            const filteredOut = isAudioFilteredOut(match);

            // Turning a filter on stops a clip that's now filtered out
            if (filteredOut && currentPlayingAudioCircleId === match.circleId) {
                stopActiveClip();
                currentPlayingAudioCircleId = null;
            }

            if (isActive && !wasActive) {
                // Still marked active when filtered out, so clearing the
                // filter later doesn't suddenly play a clip scrolled past
                currentlyActiveAudioKeys.add(match.segmentKey);
                if (filteredOut) continue;
                if (!toPlay || match.segmentKey > toPlay.segmentKey) toPlay = match;
            } else if (!isActive && wasActive) {
                currentlyActiveAudioKeys.delete(match.segmentKey);
                if (currentPlayingAudioCircleId === match.circleId) {
                    currentPlayingAudioCircleId = null;
                }
            }
        }

        if (toPlay) {
            // untrack: reading scroll here mustn't re-run this effect on scroll
            const tooFarAbove = untrack(
                () => toPlay.segmentKey < timelineScroll + windowHeight * 0.5 - windowHeight
            );
            if (!tooFarAbove) {
                currentPlayingAudioCircleId = toPlay.circleId;
                playWithCrossfade(`${base}/assets/audio/clips/${toPlay.audio}.mp3`, toPlay.circleId);
            }
        }
    });

    // ─── SCROLL HIGH-WATER MARK ───────────────────────────────────────────────
    $effect(() => {
        const threshold = timelineScroll + windowHeight * 0.7;
        if (threshold > maxScroll) maxScroll = threshold;
    });

    // ─── SEGMENT ACTIVATION ──────────────────────────────────────────────────
    const allActivationKeys = (() => {
        const keys = new Set();
        for (const sideData of baseData) {
            for (const theme of sideData.themesData) {
                // Only pulled points ever move, and they always have a
                // segmentKey; triggerY keys of in-lane points changed nothing
                for (const point of theme.pathPoints) {
                    if (point.combinedPull > 0 && point.segmentKey != null)
                        keys.add(point.segmentKey);
                }
            }
        }
        return [...keys];
    })();

    let activeSegmentKeys = $state(new Set());

    $effect(() => {
        const midpointThreshold = timelineScroll + windowHeight * 0.5;

        const current = activeSegmentKeys;

        // Keys above (at or before) the threshold should be active, the rest not.
        // Only build a new Set (and re-render) when something flips.
        let next = null;
        for (const key of allActivationKeys) {
            const shouldBeActive = key <= midpointThreshold;
            if (shouldBeActive !== current.has(key)) {
                next ??= new Set(current);
                if (shouldBeActive) next.add(key);
                else next.delete(key);
            }
        }

        if (next) activeSegmentKeys = next;
    });

    // ─── SEGMENT PROGRESS (shared animation) ─────────────────────────────────
    // One 0→1 tween per segment key, driven by a single rAF loop. A segment's
    // line pieces and its dots all read their position from this same value,
    // so they can't drift apart (separate per-element tweens could start a
    // frame or two apart and the dots visibly trailed their line).
    // Same timing as before: MOVE_MS, ease-out-quad.
    const segmentProgress = new SvelteMap(); // key -> on-screen progress 0..1
    // key -> whether the segment is pulled in (its target). Per-key reactive,
    // so a dot's target x only re-evaluates when its own segment flips, not
    // whenever any segment does (see renderedData's cx getter)
    const segmentOn = new SvelteMap();
    const segmentTweens = new Map(); // key -> { from, to, start }
    let progressRaf = null;
    let progressReady = false;

    function stepProgress(now) {
        for (const [key, tw] of segmentTweens) {
            const t = Math.max(0, Math.min(1, (now - tw.start) / MOVE_MS));
            segmentProgress.set(
                key,
                t < 1 ? tw.from + (tw.to - tw.from) * d3.easeQuadOut(t) : tw.to
            );
            if (t >= 1) segmentTweens.delete(key);
        }
        progressRaf = segmentTweens.size ? requestAnimationFrame(stepProgress) : null;
    }

    $effect(() => {
        const active = activeSegmentKeys;
        untrack(() => {
            // First run (page load, possibly mid-story): jump, don't animate.
            // Every key gets an entry so reads are per key from the start.
            if (!progressReady) {
                for (const key of allActivationKeys) {
                    segmentProgress.set(key, active.has(key) ? 1 : 0);
                    segmentOn.set(key, active.has(key));
                }
                progressReady = true;
                return;
            }
            const start = performance.now();
            // Segments flipped well above the screen (e.g. after jumping ahead
            // with the year dropdown) snap instead of tweening unseen; with
            // reduce motion on, every segment snaps
            const snapAbove = prefersReducedMotion.current ? Infinity : timelineScroll - windowHeight;
            for (const key of allActivationKeys) {
                const target = active.has(key) ? 1 : 0;
                if (segmentOn.get(key) !== (target === 1)) segmentOn.set(key, target === 1);
                if (key < snapAbove) {
                    segmentTweens.delete(key);
                    if (segmentProgress.get(key) !== target) segmentProgress.set(key, target);
                    continue;
                }
                const running = segmentTweens.get(key);
                const current = segmentProgress.get(key) ?? 0;
                if ((running ? running.to : current) === target) continue;
                // Start from what's on screen, so interrupted moves stay smooth
                segmentTweens.set(key, { from: current, to: target, start });
            }
            if (segmentTweens.size && progressRaf === null)
                progressRaf = requestAnimationFrame(stepProgress);
        });
    });

    $effect(() => () => {
        if (progressRaf !== null) cancelAnimationFrame(progressRaf);
    });

    function progressOf(key) {
        return key == null ? 0 : (segmentProgress.get(key) ?? 0);
    }

    // A segment piece's `d` at progress a: x = lane + pull offset * a
    function pieceD(seg, a) {
        let d = "";
        for (let i = 0; i < seg.dx.length; i++) {
            const x = Math.round((seg.laneX + seg.dx[i] * a) * 100) / 100;
            d += (i ? "L" : "M") + x + "," + seg.ys[i];
        }
        return d;
    }

    // ─── INSTRUCTIONS STATE ───────────────────────────────────────────────────
    // The active step is worked out from the scroll position on every scroll,
    // with the same rule Scrolly used (the step showing the most pixels in the
    // viewport wins; none in view → undefined). Scrolly read this from
    // IntersectionObserver callbacks, which can arrive late or be skipped on
    // fast scrolls (worst scrolling up), leaving the instructions on a stale step.
    let figureEl = $state(null);
    let figurePageTop = $state(0);

    function measureFigureTop() {
        if (!figureEl) return;
        figurePageTop = figureEl.getBoundingClientRect().top + window.scrollY;
    }

    $effect(() => {
        // Re-measure whenever layout may have shifted
        windowHeight;
        svgWidth;
        svgHeight;
        measureFigureTop();
        window.addEventListener("load", measureFigureTop, { once: true });
        return () => window.removeEventListener("load", measureFigureTop);
    });

    const stepBounds = $derived(
        copy.timelineInstructions.map((step, i) => {
            const next = copy.timelineInstructions[i + 1];
            const start = yScale(new Date(step.date));
            const end = next ? yScale(new Date(next.date)) : svgHeight;
            return [start, end];
        })
    );

    // The step showing the most pixels with the view's top at viewTop
    function stepIndexAt(viewTop) {
        const viewBottom = viewTop + windowHeight;
        let maxPixels = 0;
        let maxIndex;
        stepBounds.forEach(([start, end], i) => {
            const pixels = Math.min(end, viewBottom) - Math.max(start, viewTop);
            if (pixels > maxPixels) {
                maxPixels = pixels;
                maxIndex = i;
            }
        });
        return maxIndex;
    }

    const scrollyIndex = $derived(stepIndexAt(timelineScroll - figurePageTop));

    // Intro progress bars in the nav (steps 1–7), 0..1 each: filled bars are
    // steps passed, the partly filled one is where you are. A step's bar
    // fills over the scroll range where that step's text is the one shown
    // (its "reign" under the most-pixels rule above), so the bars and the
    // text always agree on which step you're on.
    const INTRO_FIRST_STEP = 1;
    const INTRO_LAST_STEP = 7;
    // viewTop where each step takes over: [i] = first viewTop showing step >= i.
    // The index only grows as you scroll down, so binary search each one.
    const stepReignStarts = $derived.by(() => {
        if (!windowHeight) return [];
        let lo0 = stepBounds[0][0] - windowHeight;
        const hi0 = stepBounds[stepBounds.length - 1][1];
        const starts = [];
        for (let i = 0; i <= INTRO_LAST_STEP + 1; i++) {
            let lo = lo0;
            let hi = hi0;
            while (hi - lo > 1) {
                const m = (lo + hi) / 2;
                if ((stepIndexAt(m) ?? -1) >= i) hi = m;
                else lo = m;
            }
            starts.push(hi);
            lo0 = lo;
        }
        return starts;
    });
    const introProgress = $derived.by(() => {
        const viewTop = timelineScroll - figurePageTop;
        const out = [];
        for (let i = INTRO_FIRST_STEP; i <= INTRO_LAST_STEP; i++) {
            const start = stepReignStarts[i];
            const end = stepReignStarts[i + 1];
            if (start === undefined || end === undefined || end <= start) {
                out.push(0);
                continue;
            }
            out.push(Math.min(1, Math.max(0, (viewTop - start) / (end - start))));
        }
        return out;
    });

    // At the very top of the page the reader is always on the title step,
    // however the scrolly measures it: the intro steps are short (half a year
    // each), so on tall screens step 1 can show more pixels than step 0 at
    // scroll 0, which would skip the title and auto-mute via skipAudioChoice.
    const currentInstructionIndex = $derived(
        timelineScroll < 10 ? 0 : scrollyIndex
    );

    // Curtain only closes again when the reader is back on the first step;
    // leaving the scrolly (undefined index, e.g. into the Outro) keeps it open
    let curtainRevealed = $state(false);
    $effect(() => {
        if (currentInstructionIndex >= 1) curtainRevealed = true;
        else if (currentInstructionIndex === 0) curtainRevealed = false;
    });

    // Once the strips have dropped (1.5s + 6 × 200ms stagger), hide the
    // curtain outright. Otherwise the dropped strips are only clipped by the
    // container, and Safari can briefly paint them during fast scrolls.
    const CURTAIN_DROP_MS = 1500 + (themes.length - 1) * 200;
    let curtainGone = $state(false);
    $effect(() => {
        if (!curtainRevealed) {
            curtainGone = false;
            return;
        }
        const timer = setTimeout(() => (curtainGone = true), CURTAIN_DROP_MS + 100);
        return () => clearTimeout(timer);
    });

    const instructionsCutoff = new Date("1992-06-01");
    const instructionsPastCutoff = $derived.by(() => {
        const midpointY = timelineScroll + windowHeight / 2;
        const date = yScale.invert(midpointY);
        return !!date && date >= instructionsCutoff;
    });

    // Each step hides once the timeline passes its end date: an explicit
    // `endDate` in copy, else the cutoff for the intro steps, else one year
    // after the step's own date (for later steps like the 2002 one).
    // If the next step is more than bigGapScreens away, a step hides after
    // maxStepScreens of scrolling (both in screen heights)
    const bigGapScreens = 1.5;
    const maxStepScreens = 0.8;
    const instructionsIndex = $derived.by(() => {
        const step = copy.timelineInstructions[currentInstructionIndex];
        if (!step) return currentInstructionIndex;
        const start = new Date(step.date);
        const end = step.endDate
            ? new Date(step.endDate)
            : start < instructionsCutoff
              ? instructionsCutoff
              : d3.timeYear.offset(start, 1);
        const midpointY = timelineScroll + windowHeight / 2;
        // An explicit endDate always wins. Otherwise, when the next step is far
        // away (a big gap), hide this one after maxStepScreens of scrolling
        // instead of letting it linger; closely spaced steps hand off as before.
        const startY = yScale(start);
        const next = copy.timelineInstructions[currentInstructionIndex + 1];
        const gapY = next ? yScale(new Date(next.date)) - startY : Infinity;
        const isBigGap = gapY > windowHeight * bigGapScreens;
        const endY =
            step.endDate || !isBigGap
                ? yScale(end)
                : Math.min(yScale(end), startY + windowHeight * maxStepScreens);
        return midpointY >= endY ? -1 : currentInstructionIndex;
    });

    // If the page loads already past the sound on/off step (e.g. a refresh
    // mid-story restores the scroll position), skip the choice: default to
    // muted and unlock so the scroll lock is removed.
    function skipAudioChoice() {
        if (audioUnlocked.value) return;
        isAudioMuted.value = true;
        audioUnlocked.value = true;
    }

    $effect(() => {
        if (audioUnlocked.value) return;
        if (currentInstructionIndex >= 1 || instructionsPastCutoff) skipAudioChoice();
    });

    // Covers loads further down the page (e.g. the Outro), where the
    // instruction index is undefined.
    $effect(() => {
        const check = () => {
            if (window.scrollY > window.innerHeight) skipAudioChoice();
        };
        check();
        window.addEventListener("load", check, { once: true });
        return () => window.removeEventListener("load", check);
    });

    // ─── CURRENT YEAR ─────────────────────────────────────────────────────────
    const [domainStart, domainEnd] = yScale.domain();
    const currentYear = $derived.by(() => {
        const midpointY = timelineScroll + windowHeight / 2;
        const date = yScale.invert(midpointY);
        if (!date) return null;
        const year = date.getFullYear();
        const clamped = Math.min(
            Math.max(year, domainStart.getFullYear()),
            domainEnd.getFullYear()
        );
        return clamped.toString();
    });

    // ─── NEAR-VIEWPORT CHECK ──────────────────────────────────────────────────
    // For things that should only animate near the screen (pick rings).
    // A centered pick has a dot on each side, drawn on top of each other;
    // only Ashleé's animates its rings, so they aren't painted twice.
    // Scroll is rounded to 100px steps so this doesn't re-run every scroll event.
    const NEAR_VIEW_SCREENS = 1; // margin above and below the viewport, in screens
    const viewStep = $derived(Math.round(timelineScroll / 100) * 100);
    function isNearView(cy) {
        const margin = windowHeight * NEAR_VIEW_SCREENS;
        return cy >= viewStep - margin && cy <= viewStep + windowHeight + margin;
    }

    // ─── DERIVED RENDER DATA ──────────────────────────────────────────────────
    // Rebuilt only when the width changes. A dot's target x (cx) is a getter
    // that reads its own segment's on/off state, so when a segment flips only
    // the dots and tooltips on that segment update, instead of rebuilding all
    // ~370 dots and re-rendering every dot and tooltip.
    const renderedData = $derived.by(() => {
        const sw = svgWidth;

        const laneSpacing = pathStrokeWidth * 1.67;
        const edgeOffset = pathStrokeWidth / 2;

        return baseData.map((sideData, sideIndex) => {
            const direction = sideIndex === 0 ? 1 : -1;
            const centerX = sw / 2;

            return {
                ...sideData,
                themesData: sideData.themesData.map((theme, themeIndex) => {
                    const themeColor = colors[themeIndex];
                    const laneX =
                        (sideIndex === 0 ? edgeOffset : sw - edgeOffset) +
                        themeIndex * laneSpacing * direction;

                    // Only pulled points ever leave the lane; their key is segmentKey
                    function getX(d) {
                        const on = d.combinedPull > 0 && segmentOn.get(d.segmentKey);
                        return laneX + (centerX - laneX) * (on ? d.combinedPull : 0);
                    }

                    const circles = theme.circlePoints.map((day) => ({
                        get cx() {
                            return getX(day);
                        },
                        cy: yScale(day.parsedDate),
                        event: day.event,
                        date: day.date,
                        eventSecondary: day.eventSecondary,
                        segmentKey: day.segmentKey,
                        activationKey: day.segmentKey ?? day.triggerY,
                        isPick: day.isPick,
                        pickLetter: day.pickLetter,
                        isCenterMatch: day.isCenterMatch,
                        // For the on-screen position: lane + pullDx * progress(pullKey)
                        laneX,
                        pullDx: (centerX - laneX) * (day.combinedPull ?? 0),
                        pullKey: day.combinedPull > 0 ? day.segmentKey : null
                    }));

                    // Straight continuation from the path's last point down through the Outro
                    const last = theme.pathPoints[theme.pathPoints.length - 1];

                    return {
                        ...theme,
                        themeColor,
                        circles,
                        // Getter: depends on the last point's segment and the
                        // Outro height without rebuilding everything
                        get extensionD() {
                            return last
                                ? `M${getX(last)},${yScale(last.parsedDate)}V${totalHeight}`
                                : null;
                        }
                    };
                })
            };
        });
    });

    // ─── PATH PIECES ──────────────────────────────────────────────────────────
    // Each theme's line is split into pieces so only what moves gets animated:
    // one static path for every stretch that stays in its lane, plus one small
    // path per pull segment with its shape precomputed in both states (in its
    // lane / pulled in). Activating a segment just swaps that piece's `d`,
    // instead of rebuilding and tweening a 40-year path every frame.
    // Depends on width only, not on scroll/activation.
    const pathPieces = $derived.by(() => {
        const sw = svgWidth;
        const centerX = sw / 2;
        const laneSpacing = pathStrokeWidth * 1.67;
        const edgeOffset = pathStrokeWidth / 2;

        return baseData.map((sideData, sideIndex) => {
            const direction = sideIndex === 0 ? 1 : -1;
            return sideData.themesData.map((theme, themeIndex) => {
                const laneX =
                    (sideIndex === 0 ? edgeOffset : sw - edgeOffset) +
                    themeIndex * laneSpacing * direction;
                // Only points with a pull ever leave the lane
                const keyOf = (p) => (p.combinedPull > 0 ? p.segmentKey : null);

                // Split the polyline's edges into runs; an edge belongs to the
                // segment of whichever end is pulled, so pieces share endpoints
                const pieces = [];
                const pts = theme.pathPoints;
                for (let i = 1; i < pts.length; i++) {
                    const k = keyOf(pts[i]) ?? keyOf(pts[i - 1]);
                    const cur = pieces[pieces.length - 1];
                    if (cur && cur.key === k) cur.points.push(pts[i]);
                    else pieces.push({ key: k, points: [pts[i - 1], pts[i]] });
                }

                const line = (on) =>
                    d3
                        .line()
                        .x((d) => laneX + (centerX - laneX) * (on ? d.combinedPull : 0))
                        .y((d) => yScale(d.parsedDate));

                const staticD = pieces
                    .filter((p) => p.key == null)
                    .map((p) => line(false)(p.points))
                    .join("");
                // Moving pieces: the shape at any progress is drawn by pieceD()
                const segments = pieces
                    .filter((p) => p.key != null)
                    .map((p, i) => ({
                        id: `${p.key}-${i}`,
                        key: p.key,
                        laneX,
                        dx: p.points.map((d) => (centerX - laneX) * d.combinedPull),
                        ys: p.points.map((d) => Math.round(yScale(d.parsedDate) * 100) / 100)
                    }));
                return { staticD, segments };
            });
        });
    });

    // ─── TOOLTIP COLLISION AVOIDANCE ──────────────────────────────────────────
    // Tooltips sit beside their dot, so events a few days apart pile on top of
    // each other. Per side, stack overlapping tooltips vertically and center
    // each stack on its dots, so every tooltip stays as close to its dot as it can.
    const TOOLTIP_GAP = -4;
    const CENTER_DOT_RADIUS = 14; // center/pick dot radius in Side.Circle
    const CENTER_TOOLTIP_OFFSET = 18; // dot radius + 4px; matches .is-center translates in Tooltip
    let tooltipHeights = $state({}); // uniqueId -> measured height (px)
    let tooltipWidths = $state({}); // uniqueId -> measured width (px)
    // Tooltips more than this many screens above the viewport are unmounted,
    // so the page doesn't keep hundreds of them alive; they remount (and
    // re-fade in) off screen as you scroll back up. Layout still uses their
    // remembered heights, so nothing shifts.
    const TOOLTIP_KEEP_SCREENS = 1.5;
    // The tooltip show/hide window, in 16px steps: every tooltip's visibility
    // check re-runs only when a bound moves a step, not on every scroll event.
    // Tooltips reveal once their dot is 70% of the way down the screen.
    const TOOLTIP_SCROLL_STEP = 16;
    const tooltipRevealY = $derived(
        // floor, so the reveal line never passes the activation line
        // (scroll + innerHeight * 0.7, and stableHeight <= innerHeight): a dot
        // is pulled in before its tooltip shows, never after
        Math.floor((timelineScroll + stableHeight * 0.7) / TOOLTIP_SCROLL_STEP) * TOOLTIP_SCROLL_STEP
    );
    const tooltipKeepY = $derived(
        Math.round((timelineScroll - stableHeight * TOOLTIP_KEEP_SCREENS) / TOOLTIP_SCROLL_STEP) *
            TOOLTIP_SCROLL_STEP
    );

    // Side tooltips extend from their dot toward the far edge (Jan's to the
    // left, Ashleé's to the right). Cap their width at the room left before the
    // timeline's edge so long text wraps instead of running off a narrow screen.
    const TOOLTIP_MAX_WIDTH = 300; // matches .html-tooltip max-width
    const SIDE_TOOLTIP_OFFSET = 14; // dot to tooltip; matches .side-* translates in Tooltip
    const SIDE_TOOLTIP_MIN_WIDTH = 120; // never squeeze narrower than this
    function sideTooltipMaxWidth(side, cx) {
        const room =
            side === "jan" ? cx - SIDE_TOOLTIP_OFFSET : svgWidth - cx - SIDE_TOOLTIP_OFFSET;
        if (room >= TOOLTIP_MAX_WIDTH) return null; // fits already: no cap
        return Math.max(SIDE_TOOLTIP_MIN_WIDTH, Math.floor(room));
    }

    function estimateTooltipWidth(circle, maxWidth) {
        // ~6.5px per character at 12px, plus padding + border; the date is
        // bold uppercase, so wider per character
        const chars = Math.max(
            String(circle.date ?? "").length * 1.3,
            String(circle.event ?? "").length,
            String(circle.eventSecondary ?? "").length
        );
        return Math.min(maxWidth, chars * 6.5 + 20);
    }

    function estimateTooltipHeight(circle) {
        // padding + border + one ~18px line each for date, event, secondary
        return 20 + 18 * (circle.eventSecondary ? 3 : 2);
    }

    // Center tooltips must never cover a dot. Going top to bottom, each one sits
    // directly above its own dot if that spot is free; otherwise directly
    // below it (pushed down only as far as the tooltip/dot above requires).
    // "Free" means clear of every tooltip and dot already placed above it, and
    // of the core of every queernection dot anywhere (collapsed split events
    // have no dot of their own at the center, so they could otherwise land
    // on a later queernection's dot). A tooltip may cover a dot's edge only.
    const CENTER_DOT_MAX_COVER = 8; // px of a center dot's 28px a tooltip may cover
    function layoutCenterTooltips(items, offsets) {
        const OFF = CENTER_TOOLTIP_OFFSET;
        const R = CENTER_DOT_RADIUS;
        const M = CENTER_DOT_MAX_COVER;
        items.sort((a, b) => a.cy - b.cy);
        // Forbidden vertical bands: each center dot minus the coverable edge
        const dotBands = items
            .filter((it) => it.hasDot)
            .map((it) => [it.cy - R + M, it.cy + R - M]);
        const hitBand = (top, h) =>
            dotBands.find(([b0, b1]) => top < b1 && top + h > b0);

        let floor = -Infinity; // lowest occupied y so far (tooltip or dot)
        for (const it of items) {
            const aboveTop = it.cy - OFF - it.h;
            if (aboveTop >= floor + TOOLTIP_GAP && !hitBand(aboveTop, it.h)) {
                offsets[it.id] = { dy: 0, below: false };
                floor = it.hasDot ? it.cy + R : it.cy - OFF;
            } else {
                let top = Math.max(it.cy + OFF, floor + TOOLTIP_GAP);
                // Slide down past any dot it would cover
                let band;
                while ((band = hitBand(top, it.h))) top = band[1];
                offsets[it.id] = { dy: top - (it.cy + OFF), below: true };
                floor = top + it.h;
            }
        }
    }

    // Center tooltips (and center dots) take precedence: a side tooltip that would overlap one
    // moves just above or just below it, whichever is nearer its dot. Later
    // tooltips on that side only shift if that move now collides with them,
    // so the drift stays local. `items` are one side's, with `top` already set.
    const CENTER_CLEARANCE = 4; // px between a side tooltip and a center one
    function avoidCenterTooltips(items, boxes) {
        const C = CENTER_CLEARANCE;
        const hit = (it, top) =>
            boxes.find(
                (b) =>
                    it.x0 < b.x1 &&
                    b.x0 < it.x1 &&
                    top < b.bottom + (b.clear ?? C) &&
                    b.top - (b.clear ?? C) < top + it.h
            );
        items.sort((a, b) => a.top - b.top);
        let floor = -Infinity; // bottom of the previous tooltip on this side
        for (const it of items) {
            let top = Math.max(it.top, floor + TOOLTIP_GAP);
            const ideal = it.target - it.h / 2; // centered on its dot
            let b = hit(it, top);
            if (b) {
                // Above the center tooltip, if that's nearer its dot and free
                const above = b.top - (b.clear ?? C) - it.h;
                const below = b.bottom + (b.clear ?? C);
                const aboveOk =
                    above >= floor + TOOLTIP_GAP && !hit(it, above);
                top =
                    aboveOk && Math.abs(above - ideal) <= Math.abs(below - ideal)
                        ? above
                        : below;
                // Going down: keep clearing any center tooltips in the way
                while ((b = hit(it, top))) top = b.bottom + (b.clear ?? C);
            }
            it.top = top;
            floor = top + it.h;
        }
    }

    // ─── SPLIT EVENTS ON SMALL SCREENS ───────────────────────────────────────
    // An event tagged with a different theme for Jan and Ashleé has a dot on
    // each side, with the same tooltip twice. On narrow screens those two
    // tooltips reach past the middle into each other, so they collapse into a
    // single tooltip centered between the dots, laid out like a queernection's.
    const SPLIT_COLLAPSE_MAX_WIDTH = 600; // svg width (px) at or below which to collapse
    const collapseSplitTooltips = $derived(svgWidth > 0 && svgWidth <= SPLIT_COLLAPSE_MAX_WIDTH);

    // uniqueIds of events with a visible, non-center dot on both sides
    const splitEventIds = $derived.by(() => {
        const ids = new Set();
        if (!collapseSplitTooltips) return ids;
        const sidesById = new Map();
        for (const sideData of renderedData) {
            for (const theme of sideData.themesData) {
                if (isFilteredOut(theme.themeName)) continue;
                for (const circle of theme.circles) {
                    if (circle.isCenterMatch) continue;
                    const id = circle.event + circle.cy;
                    if (!sidesById.has(id)) sidesById.set(id, new Set());
                    sidesById.get(id).add(sideData.side);
                }
            }
        }
        for (const [id, sides] of sidesById) if (sides.size > 1) ids.add(id);
        return ids;
    });

    // Every tooltip candidate in one list, top to bottom (Ashleé's first on
    // the same date), for the tooltip layer's DOM order = keyboard Tab order
    const tooltipItems = $derived(
        renderedData
            .flatMap((sideData) =>
                sideData.themesData.flatMap((theme) =>
                    theme.circles.map((circle) => ({
                        key: `${sideData.side}-${circle.event}${circle.cy}`,
                        sideData,
                        theme,
                        circle
                    }))
                )
            )
            .sort((a, b) => a.circle.cy - b.circle.cy || (a.sideData.side === "jan" ? 1 : -1))
    );
    // Pick dots in the same top-to-bottom order; the second dot of a pick
    // that appears on both sides isn't a Tab stop (same event twice)
    const pickItems = $derived.by(() => {
        const seen = new Set();
        return tooltipItems
            .filter((it) => it.circle.isPick)
            .map((it) => {
                const focusable = !seen.has(it.circle.event);
                seen.add(it.circle.event);
                return { ...it, focusable };
            });
    });
    // The tooltip holding keyboard focus (key from tooltipItems), kept mounted
    let focusedTooltipKey = $state(null);

    const tooltipOffsets = $derived.by(() => {
        const groups = new Map();
        const centerItems = [];
        // A center match exists on both sides with the same id; lay it out once
        const seenCenter = new Set();
        for (const sideData of renderedData) {
            for (const theme of sideData.themesData) {
                // Filtered-out tooltips are hidden, so they shouldn't push others around
                if (isFilteredOut(theme.themeName)) continue;
                for (const circle of theme.circles) {
                    const id = circle.event + circle.cy;
                    // Collapsed split events are laid out as center tooltips
                    const isCenter =
                        Math.abs(circle.cx - svgWidth / 2) < 1 || splitEventIds.has(id);
                    const h = tooltipHeights[id] ?? estimateTooltipHeight(circle);
                    if (isCenter) {
                        if (!seenCenter.has(id)) {
                            seenCenter.add(id);
                            // Collapsed split events have no dot at the center
                            const w = tooltipWidths[id] ?? estimateTooltipWidth(circle, TOOLTIP_MAX_WIDTH);
                            centerItems.push({ id, h, w, cy: circle.cy, hasDot: !splitEventIds.has(id) });
                        }
                        continue;
                    }
                    // Side tooltips are vertically centered on their dot
                    const key = sideData.side;
                    const maxW = sideTooltipMaxWidth(key, circle.cx) ?? TOOLTIP_MAX_WIDTH;
                    const w = Math.min(maxW, tooltipWidths[id] ?? estimateTooltipWidth(circle, maxW));
                    // Horizontal extent: Jan's sit left of the dot, Ashleé's right
                    const x0 =
                        key === "jan"
                            ? circle.cx - SIDE_TOOLTIP_OFFSET - w
                            : circle.cx + SIDE_TOOLTIP_OFFSET;
                    if (!groups.has(key)) groups.set(key, []);
                    groups.get(key).push({ id, h, target: circle.cy, x0, x1: x0 + w });
                }
            }
        }

        const offsets = {};
        layoutCenterTooltips(centerItems, offsets);

        // Placed center tooltips, as boxes the side tooltips must stay clear of
        const mid = svgWidth / 2;
        const centerBoxes = centerItems.map((it) => {
            const o = offsets[it.id];
            const top = o.below
                ? it.cy + CENTER_TOOLTIP_OFFSET + o.dy
                : it.cy - CENTER_TOOLTIP_OFFSET - it.h;
            return { top, bottom: top + it.h, x0: mid - it.w / 2, x1: mid + it.w / 2 };
        });
        // Center dots (queernections, centered picks) are obstacles too: a side
        // tooltip may cover a dot's edge but not its middle. Each box is the
        // dot minus the coverable edge, with no extra clearance.
        const R = CENTER_DOT_RADIUS;
        const M = CENTER_DOT_MAX_COVER;
        for (const it of centerItems) {
            if (!it.hasDot) continue;
            centerBoxes.push({
                top: it.cy - R + M,
                bottom: it.cy + R - M,
                x0: mid - R + M,
                x1: mid + R - M,
                clear: 0
            });
        }
        for (const items of groups.values()) {
            items.sort((a, b) => a.target - b.target);
            const blocks = [];
            for (const item of items) {
                blocks.push({ items: [item], top: item.target - item.h / 2, height: item.h });
                // Merge with the previous block while they collide, re-centering each time
                while (blocks.length > 1) {
                    const b = blocks[blocks.length - 1];
                    const a = blocks[blocks.length - 2];
                    if (a.top + a.height + TOOLTIP_GAP <= b.top) break;
                    blocks.pop();
                    a.items.push(...b.items);
                    let y = 0;
                    let idealTopSum = 0;
                    for (const it of a.items) {
                        idealTopSum += it.target - it.h / 2 - y;
                        y += it.h + TOOLTIP_GAP;
                    }
                    a.height = y - TOOLTIP_GAP;
                    a.top = idealTopSum / a.items.length;
                }
            }
            for (const block of blocks) {
                let y = block.top;
                for (const it of block.items) {
                    it.top = y;
                    y += it.h + TOOLTIP_GAP;
                }
            }
            avoidCenterTooltips(items, centerBoxes);
            for (const it of items) {
                offsets[it.id] = { dy: it.top + it.h / 2 - it.target, below: false };
            }
        }
        return offsets;
    });
</script>

{#snippet timelineCircle(sideData, theme, circle, focusable)}
    <Circle
        {circle}
        {focusable}
        fill={theme.themeColor}
        centerX={svgWidth / 2}
        progress={progressOf(circle.pullKey)}
        {hoveredEventName}
        isDimmed={isThemeDimmed(theme.themeName)}
        isFilteredOut={isFilteredOut(theme.themeName)}
        isPick={circle.isPick}
        pickLetter={circle.pickLetter}
        nearView={circle.isPick && isNearView(circle.cy) && !(circle.isCenterMatch && sideData.side === "jan")}
        isPlayingAudio={currentPlayingAudioCircleId === (circle.event + circle.cy)}
        onclick={circle.isPick ? () => handlePickClick(circle, theme.themeColor) : undefined}
        onhover={circle.isPick ? () => {
            hoveredId = circle.event + circle.cy;
            hoveredEventName = circle.event;
        } : undefined}
        onleave={circle.isPick ? () => {
            hoveredId = null;
            hoveredEventName = null;
        } : undefined}
    />
{/snippet}

<svelte:window bind:scrollY bind:innerHeight={windowHeight} onresize={measureStableHeight} />

<!-- Blowout overlay: expands via clip-path from center when a pick event fires -->
<Blowout
    allPickEvents={pickEvents}
    {activeBlowoutId}
    {blowoutData}
    {blowoutColor}
    originX={blowoutOriginX}
    originY={blowoutOriginY}
    onClose={closeBlowout}
    onPrev={() => navigateBlowout(-1)}
    onNext={() => navigateBlowout(1)}
    onNavigateTo={navigateToIndex}
    canGoPrev={currentPickIndex > 0}
    canGoNext={currentPickIndex < pickEvents.length - 1}
    currentIndex={currentPickIndex}
/>

<YourEvents index={currentInstructionIndex} atEnd={isAtEnd} blowoutOpen={activeBlowoutId !== null} />

<section
    id="timeline"
    bind:this={timelineSectionElement}
>
    <!-- The page's h1, always present: the visible title (step 0) is removed
         once you scroll past it, which would leave the outline without a top -->
    <h1 class="sr-only">Missed Queernections</h1>
    <div class="sticky-header">
        <Nav
            {yScale}
            {instructionsVisible}
            {timelineSectionElement}
            index={currentInstructionIndex}
            {instructionsIndex}
            onYearSelect={scrollToYear}
            {currentYear}
            {introProgress}
            {activeBlowoutId}
            {blowoutData}
        />
    </div>
    <!-- While a blowout is open, everything but it and the nav's Sound button is inert -->
    <div inert={activeBlowoutId !== null}>
        <TextVersion onOpen={openPickByName} />
    </div>

    <!-- tabindex -1: target of the text version's skip link -->
    <figure
        id="visual-timeline"
        tabindex="-1"
        inert={activeBlowoutId !== null}
        style="height: {totalHeight}px;"
        bind:clientWidth={svgWidth}
        bind:this={figureEl}
    >
        <!-- HTML tooltip layer: sits above SVG -->
        <div class="html-overlay" style="height: {svgHeight}px;">
            <div class="curtain-container" class:gone={curtainGone}>
                {#each themes as _, i}
                    <div
                        class="curtain-strip"
                        class:reveal={curtainRevealed}
                        style="
                            width: calc(100% - {i * 20}px);
                            transition-delay: {i * 200}ms;
                            z-index: {10 - i};
                        "
                    ></div>
                {/each}
            </div>
            <!-- Step markers: the active step is computed from scroll position
                 (scrollyIndex); these stay as scroll targets for selectAudioOption -->
            {#each copy.timelineInstructions as step, i}
                {@const nextStep = copy.timelineInstructions[i + 1]}
                <div
                    style="position: absolute; top: {yScale(
                        new Date(step.date)
                    )}px; height: {nextStep
                        ? yScale(new Date(nextStep.date)) - yScale(new Date(step.date))
                        : svgHeight - yScale(new Date(step.date))}px; width: 100%;"
                ></div>
            {/each}
            <Instructions
                index={instructionsIndex}
            />
            <!-- One flat list in top-to-bottom order (tooltipItems), so Tab moves
                 down the timeline instead of jumping between sides and themes -->
            {#each tooltipItems as { key, sideData, theme, circle } (key)}
                {@const uniqueId = circle.event + circle.cy}
                {@const isSplit = splitEventIds.has(uniqueId)}
                <!-- Past the reveal line a fully pulled dot is centered (or about
                     to be: its segment flips a tick later). Deciding from the target
                     keeps Jan's copy from mounting for that tick and vanishing again -->
                {@const isCenter =
                    isSplit ||
                    Math.abs(circle.cx - svgWidth / 2) < 1 ||
                    (circle.cy <= tooltipRevealY &&
                        Math.abs(circle.laneX + circle.pullDx - svgWidth / 2) < 1)}
                <!-- A centered tooltip (queernection, centered pick, or collapsed
                     split event) has a dot on both sides; show it once, from Ashleé's.
                     A tooltip with keyboard focus stays, even outside the window. -->
                {#if !(isCenter && sideData.side === "jan") && !isFilteredOut(theme.themeName) && ((circle.cy <= tooltipRevealY && circle.cy >= tooltipKeepY) || hoveredEventName === circle.event || focusedTooltipKey === key)}
                    <Tooltip
                        circle={isSplit ? { ...circle, cx: svgWidth / 2 } : circle}
                        dotCx={circle.cx}
                        maxWidth={isCenter ? null : sideTooltipMaxWidth(sideData.side, circle.cx)}
                        {sideData}
                        fill={theme.themeColor}
                        {isCenter}
                        {uniqueId}
                        dy={tooltipOffsets[uniqueId]?.dy ?? 0}
                        below={tooltipOffsets[uniqueId]?.below ?? false}
                        onmeasure={(h, w) => {
                            if (tooltipHeights[uniqueId] !== h) tooltipHeights[uniqueId] = h;
                            if (w && tooltipWidths[uniqueId] !== w) tooltipWidths[uniqueId] = w;
                        }}
                        {hoveredId}
                        {hoveredEventName}
                        isPick={circle.isPick}
                        onhover={() => {
                            hoveredId = circle.event + circle.cy;
                            hoveredEventName = circle.event;
                        }}
                        onleave={() => {
                            hoveredId = null;
                            hoveredEventName = null;
                        }}
                        onfocuschange={(focused) => {
                            // Keyboard focus counts as hover: highlights the event
                            focusedTooltipKey = focused ? key : null;
                            hoveredId = focused ? uniqueId : null;
                            hoveredEventName = focused ? circle.event : null;
                        }}
                    />
                {/if}
            {/each}
        </div>

        {#if svgWidth > 0}
            <svg width="100%" height={totalHeight} bind:this={svgEl}>
                <defs>
                    <!-- Per-theme stroke gradients that fade the path extensions over the Outro -->
                    {#each colors as color, i}
                        <linearGradient
                            id="outro-fade-{i}"
                            gradientUnits="userSpaceOnUse"
                            x1="0"
                            x2="0"
                            y1={svgHeight}
                            y2={totalHeight}
                        >
                            <stop offset="0%" stop-color={color} stop-opacity="1" />
                            <stop offset="100%" stop-color={color} stop-opacity="0" />
                        </linearGradient>
                    {/each}
                </defs>
                <!-- Decorative for screen readers: the text version has it all -->
                <g class="year-axis" aria-hidden="true">
                    {#each yearTicks as year}
                        {@const y = yScale(year)}
                        {#if year.getFullYear() >= 1987 && year.getFullYear() <= 2026}
                            <text x={svgWidth / 2} y={y + 100}>{year.getFullYear()}</text>
                        {/if}
                    {/each}
                </g>

                {#each renderedData as sideData, sideIndex}
                    <g class="side-{sideData.side}" class:dimmed={(sideData.side === "ashleé" && currentInstructionIndex == 4) || (sideData.side === "jan" && currentInstructionIndex == 3)}>
                        <!-- Paths rendered first (behind circles) -->
                        {#each sideData.themesData as theme, themeIndex (theme.themeName)}
                            {#if themeIndex !== -1}
                                {@const pieces = pathPieces[sideIndex][themeIndex]}
                                <!-- Dimmed on the group, not per piece, so the
                                     pieces' overlapping round caps don't show -->
                                <g
                                    aria-hidden="true"
                                    class="paths-{sideData.side}-{theme.themeName}"
                                    style="opacity: {isThemeDimmed(theme.themeName) ? 0.1 : 1}; transition: opacity 400ms ease;"
                                >
                                    <!-- Stretches that always stay in the lane: never animate -->
                                    <path
                                        class="static-path"
                                        d={pieces.staticD}
                                        stroke={theme.themeColor}
                                        stroke-width={pathStrokeWidth}
                                    />
                                    <!-- Pull segments: only these move when activated -->
                                    {#each pieces.segments as seg (seg.id)}
                                        <path
                                            class="static-path"
                                            d={pieceD(seg, progressOf(seg.key))}
                                            stroke={theme.themeColor}
                                            stroke-width={pathStrokeWidth}
                                        />
                                    {/each}
                                    {#if theme.extensionD && outroHeight > 0}
                                        <Path
                                            d={theme.extensionD}
                                            stroke="url(#outro-fade-{themeIndex})"
                                            {pathStrokeWidth}
                                        />
                                    {/if}
                                </g>
                            {/if}
                        {/each}

                        <!-- Circles rendered on top (picks are drawn separately below) -->
                        {#each sideData.themesData as theme, themeIndex (theme.themeName)}
                            {#if themeIndex !== -1}
                                <g class="circles-{sideData.side}-{theme.themeName}">
                                    {#each theme.circles as circle}
                                        {#if !circle.isPick}
                                            {@render timelineCircle(sideData, theme, circle, true)}
                                        {/if}
                                    {/each}
                                </g>
                            {/if}
                        {/each}
                    </g>
                {/each}

                <!-- Pick dots (the ones that open a blowout) in one group, top to
                     bottom, so keyboard Tab moves down the timeline. A centered pick
                     has a dot on each side; only the first is a Tab stop. -->
                <g class="circles-picks">
                    {#each pickItems as { key, sideData, theme, circle, focusable } (key)}
                        {@render timelineCircle(sideData, theme, circle, focusable)}
                    {/each}
                </g>
            </svg>
        {/if}
        <div class="outro-wrapper" style="top: {svgHeight}px;" bind:clientHeight={outroHeight}>
            <Outro />
        </div>
    </figure>
</section>

<style>
    /* ── Layout ──────────────────────────────────────────────────────────── */
    #timeline {
        width: 100%;
        background: transparent;
    }
    .sticky-header {
        position: sticky;
        top: 0;
        left: 0;
        height: 1.75rem;
        width: 100%;
        display: flex;
        flex-direction: column;
        justify-content: space-between;
        align-items: center;
        z-index: 1000;
        pointer-events: none;
    }
    figure {
        width: calc(100% - 4.25rem);
        margin: 0 auto 0 auto;
        position: relative;
    }

    /* Focused only by the text version's skip link; a 60,000px-tall outline helps no one */
    figure:focus {
        outline: none;
    }

    svg {
        display: block;
        overflow: visible;
    }

    /* Line pieces (static and moving; moving ones are redrawn from segmentProgress) */
    .static-path {
        fill: none;
        shape-rendering: geometricPrecision;
        stroke-linecap: round;
        stroke-linejoin: round;
        pointer-events: none;
    }

    .year-axis line {
        stroke: rgba(0, 0, 0, 0.2);
        stroke-width: 1;
    }

    .year-axis text {
        font-family: var(--marsha);
        text-transform: uppercase;
        font-size: 250px;
        font-weight: bold;
        fill: var(--color-gray-900);
        text-anchor: middle;
        dominant-baseline: middle;
        transform: translateY(10px);
    }

    .side-ashleé, .side-jan {
        transition: opacity 0.4s ease;
    }

    .side-ashleé.dimmed, .side-jan.dimmed {
        opacity: 0.3;
    }

    .outro-wrapper {
        position: absolute;
        left: 0;
        width: 100%;
        z-index: 20;
    }

    /* ── HTML tooltip overlay ────────────────────────────────────────────── */
    .html-overlay {
        position: absolute;
        top: 0;
        left: 0;
        width: 100%;
        pointer-events: none;
        z-index: 10;
    }

    .curtain-container {
        position: fixed;
        top: 0;
        left: 50%;
        transform: translateX(-50%);
        width: calc(100% - 3rem);
        /* Mobile Safari: pinned to the visible viewport's bottom (like the
           Your Events drawer) and overshooting it by 6rem, but never shorter
           than the largest viewport (toolbars hidden). So the strips reach
           the bottom edge whether the toolbar is expanded or collapsed, and
           while it animates between the two; the overshoot sits off screen */
        bottom: -6rem;
        min-height: calc(100vh + 6rem);
        min-height: calc(100lvh + 6rem);
        pointer-events: none;
        z-index: 5;
        overflow: hidden;
    }

    .curtain-container.gone {
        visibility: hidden;
    }

    .curtain-strip {
        position: absolute;
        top: 0;
        left: 50%;
        transform: translate(-50%, 0);
        height: 100%;
        background-color: var(--color-bg);
        /* Smooth cubic-bezier curve for a clean drop */
        transition: transform 1.5s cubic-bezier(0.16, 1, 0.3, 1);
        will-change: transform;
    }

    .curtain-strip.reveal {
        transform: translate(-50%, 100%);
    }

    @media(max-width: 760px) {
        figure {
            width: calc(100% - 3.75rem);
        }

        .curtain-container {
            width: calc(100% - 2rem);
        }

        .year-axis text {
            font-size: 160px;
        }
    }

    @media(max-width: 600px) {
        figure {
            width: calc(100% - 2.5rem);
        }

        .curtain-container {
            width: calc(100% - 2.5rem);
        }

        .year-axis text {
            font-size: 64px;
        }   
    }
</style>