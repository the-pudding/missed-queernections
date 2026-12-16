<script>
    // ─── IMPORTS ──────────────────────────────────────────────────────────────
    import { base } from "$app/paths";
    import * as d3 from "d3";
    import combinedData from "$data/combined.csv";
    import copy from "$data/copy.json";
    import {
        activeCategory,
        themes,
        colors,
        activeSection,
        instructionsVisible,
        isAudioMuted,
        audioUnlocked
    } from "$runes/misc.svelte.js";
    import Path from "$components/NEWTimeline.Side.Path.svelte";
    import Circle from "$components/NEWTimeline.Side.Circle.svelte";
    import Tooltip from "$components/NEWTimeline.Side.Tooltip.svelte";
    import Blowout from "$components/NEWTimeline.Side.Blowout.svelte";
    import YourEvents from "$components/YourEvents.svelte";
    import inView from "$actions/inView.js";
    import Nav from "$components/NEWTimeline.Nav.svelte";
    import Instructions from "$components/NEWTimeline.Instructions.svelte";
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
                if (found) return { cx: found.cx, cy: found.cy, activationKey: found.activationKey };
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

        const rect = svgEl.getBoundingClientRect();
        return {
            x: `${rect.left + cx}px`,
            y: `${rect.top + cy}px`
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

    function scrollToYear(yearStr) {
        const yearDate = new Date(parseInt(yearStr), 0, 1);
        const yPixel = yScale(yearDate);
        if (yPixel > maxScroll) maxScroll = yPixel;
        const targetScrollY = Math.max(0, yPixel - windowHeight / 2);
        window.scrollTo({ top: targetScrollY, behavior: "smooth" });
    }

    function closeBlowout() {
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

    // The key only shows from step 7 on; scrolling back above it clears the filter
    $effect(() => {
        if (currentInstructionIndex < 7 && activeCategory.value !== null) {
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
    let activeAudio = null;
    let activeFadeOuts = [];
    const currentlyActiveAudioKeys = new Set();

    function playWithCrossfade(src, circleId, fadeDuration = 350) {
        const clamp = (val) => Math.max(0, Math.min(1, val));

        if (activeAudio) {
            const oldAudio = activeAudio;
            activeFadeOuts.push(oldAudio);
            const startVol = clamp(oldAudio.volume);
            const startTime = performance.now();

            function fadeOut(now) {
                const elapsed = now - startTime;
                const progress = elapsed / fadeDuration;
                oldAudio.volume = clamp(startVol * (1 - progress));

                if (progress < 1) {
                    requestAnimationFrame(fadeOut);
                } else {
                    oldAudio.pause();
                    oldAudio.currentTime = 0;
                    activeFadeOuts = activeFadeOuts.filter((a) => a !== oldAudio);
                }
            }
            requestAnimationFrame(fadeOut);
        }

        const newAudio = new Audio(src);
        newAudio.volume = 0;
        activeAudio = newAudio;

        newAudio.addEventListener("ended", () => {
            if (currentPlayingAudioCircleId === circleId) {
                currentPlayingAudioCircleId = null;
            }
        });

        newAudio
            .play()
            .then(() => {
                const startTime = performance.now();
                function fadeIn(now) {
                    const elapsed = now - startTime;
                    const progress = elapsed / fadeDuration;
                    newAudio.volume = clamp(progress);

                    if (progress < 1 && activeAudio === newAudio) {
                        requestAnimationFrame(fadeIn);
                    }
                }
                requestAnimationFrame(fadeIn);
            })
            .catch((err) => {
                console.warn("Audio playback blocked or failed:", err);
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

    // ─── AUDIO PLAYBACK TRIGGER EFFECT ─────────────────────────────────────────
    $effect(() => {
        // If blowout overlay is active, audio is muted, or audio isn't unlocked -> pause & cancel
        if (activeBlowoutId !== null || isAudioMuted.value || !audioUnlocked.value) {
            if (activeAudio) {
                activeAudio.pause();
                activeAudio.currentTime = 0;
                activeAudio = null;
            }
            currentPlayingAudioCircleId = null;
            return;
        }

        for (const match of audioMatches) {
            const isActive = activeSegmentKeys.has(match.segmentKey);
            const wasActive = currentlyActiveAudioKeys.has(match.segmentKey);
            const filteredOut = isAudioFilteredOut(match);

            // Turning a filter on stops a clip that's now filtered out
            if (filteredOut && currentPlayingAudioCircleId === match.circleId) {
                if (activeAudio) {
                    activeAudio.pause();
                    activeAudio.currentTime = 0;
                    activeAudio = null;
                }
                currentPlayingAudioCircleId = null;
            }

            if (isActive && !wasActive) {
                // Still marked active when filtered out, so clearing the
                // filter later doesn't suddenly play a clip scrolled past
                currentlyActiveAudioKeys.add(match.segmentKey);
                if (filteredOut) continue;
                currentPlayingAudioCircleId = match.circleId;

                const audioPath = `${base}/assets/audio/clips/${match.audio}.mp3`;
                playWithCrossfade(audioPath, match.circleId);
            } else if (!isActive && wasActive) {
                currentlyActiveAudioKeys.delete(match.segmentKey);
                if (currentPlayingAudioCircleId === match.circleId) {
                    currentPlayingAudioCircleId = null;
                }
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
                for (const point of theme.pathPoints) {
                    const key = point.segmentKey ?? point.triggerY;
                    if (key != null) keys.add(key);
                }
            }
        }
        return keys;
    })();

    let activeSegmentKeys = $state(new Set());

    $effect(() => {
        const midpointThreshold = timelineScroll + windowHeight * 0.5;

        let changed = false;
        const next = new Set(activeSegmentKeys);

        for (const key of allActivationKeys) {
            if (!next.has(key) && key <= midpointThreshold) {
                next.add(key);
                changed = true;
            } else if (next.has(key) && key > midpointThreshold) {
                next.delete(key);
                changed = true;
            }
        }

        if (changed) activeSegmentKeys = next;
    });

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

    const scrollyIndex = $derived.by(() => {
        const viewTop = timelineScroll - figurePageTop;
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

    // ─── DERIVED RENDER DATA ──────────────────────────────────────────────────
    const renderedData = $derived.by(() => {
        const active = activeSegmentKeys;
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

                    function getX(d) {
                        const activationY = d.segmentKey ?? d.triggerY;
                        const p = active.has(activationY) ? d.combinedPull : 0;
                        return laneX + (centerX - laneX) * p;
                    }

                    const pathD = d3
                        .line()
                        .x((d) => getX(d))
                        .y((d) => yScale(d.parsedDate))
                        .curve(d3.curveLinear)(theme.pathPoints);

                    const circles = theme.circlePoints.map((day) => ({
                        cx: getX(day),
                        cy: yScale(day.parsedDate),
                        event: day.event,
                        date: day.date,
                        eventSecondary: day.eventSecondary,
                        segmentKey: day.segmentKey,
                        activationKey: day.segmentKey ?? day.triggerY,
                        isPick: day.isPick,
                        pickLetter: day.pickLetter,
                        isCenterMatch: day.isCenterMatch
                    }));

                    // Straight continuation from the path's last point down through the Outro
                    const last = theme.pathPoints[theme.pathPoints.length - 1];
                    const extensionD = last
                        ? `M${getX(last)},${yScale(last.parsedDate)}V${totalHeight}`
                        : null;

                    return { ...theme, themeColor, pathD, extensionD, circles };
                })
            };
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

    function estimateTooltipHeight(circle) {
        // padding + border + one ~18px line each for date, event, secondary
        return 20 + 18 * (circle.eventSecondary ? 3 : 2);
    }

    // Center tooltips must never cover a dot. Going top to bottom, each one sits
    // directly above its own dot if that spot is free; otherwise directly
    // below it (pushed down only as far as the tooltip/dot above requires).
    // "Free" means clear of every tooltip and dot already placed above it.
    function layoutCenterTooltips(items, offsets) {
        const OFF = CENTER_TOOLTIP_OFFSET;
        items.sort((a, b) => a.cy - b.cy);

        let floor = -Infinity; // lowest occupied y so far (tooltip or dot)
        for (const it of items) {
            const aboveTop = it.cy - OFF - it.h;
            if (aboveTop >= floor + TOOLTIP_GAP) {
                offsets[it.id] = { dy: 0, below: false };
                floor = it.cy + CENTER_DOT_RADIUS;
            } else {
                const top = Math.max(it.cy + OFF, floor + TOOLTIP_GAP);
                offsets[it.id] = { dy: top - (it.cy + OFF), below: true };
                floor = top + it.h;
            }
        }
    }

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
                    const isCenter = Math.abs(circle.cx - svgWidth / 2) < 1;
                    const h = tooltipHeights[id] ?? estimateTooltipHeight(circle);
                    if (isCenter) {
                        if (!seenCenter.has(id)) {
                            seenCenter.add(id);
                            centerItems.push({ id, h, cy: circle.cy });
                        }
                        continue;
                    }
                    // Side tooltips are vertically centered on their dot
                    const key = sideData.side;
                    if (!groups.has(key)) groups.set(key, []);
                    groups.get(key).push({ id, h, target: circle.cy });
                }
            }
        }

        const offsets = {};
        layoutCenterTooltips(centerItems, offsets);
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
                    offsets[it.id] = { dy: y + it.h / 2 - it.target, below: false };
                    y += it.h + TOOLTIP_GAP;
                }
            }
        }
        return offsets;
    });
</script>

<svelte:window bind:scrollY bind:innerHeight={windowHeight} />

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
    <div class="sticky-header">
        <Nav
            {yScale}
            {instructionsVisible}
            {timelineSectionElement}
            index={currentInstructionIndex}
            {instructionsIndex}
            onYearSelect={scrollToYear}
            {currentYear}
            {activeBlowoutId}
            {blowoutData}
        />
    </div>
    <figure style="height: {totalHeight}px;" bind:clientWidth={svgWidth} bind:this={figureEl}>
        <!-- HTML tooltip layer: sits above SVG -->
        <div class="html-overlay" style="height: {svgHeight}px;">
            <div class="curtain-container">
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
            {#each renderedData as sideData}
                {#each sideData.themesData as theme}
                    {#each theme.circles as circle (circle.event + circle.cy)}
                        {@const uniqueId = circle.event + circle.cy}
                        {@const isCenter = Math.abs(circle.cx - svgWidth / 2) < 1}
                        {#if !isFilteredOut(theme.themeName) && (circle.cy <= timelineScroll + windowHeight * 0.7 || hoveredEventName === circle.event)}
                            <Tooltip
                                {circle}
                                {sideData}
                                fill={theme.themeColor}
                                {isCenter}
                                {uniqueId}
                                dy={tooltipOffsets[uniqueId]?.dy ?? 0}
                                below={tooltipOffsets[uniqueId]?.below ?? false}
                                onmeasure={(h) => {
                                    if (tooltipHeights[uniqueId] !== h) tooltipHeights[uniqueId] = h;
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
                            />
                        {/if}
                    {/each}
                {/each}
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
                <g class="year-axis">
                    {#each yearTicks as year}
                        {@const y = yScale(year)}
                        {#if year.getFullYear() >= 1987 && year.getFullYear() <= 2026}
                            <text x={svgWidth / 2} y={y + 100}>{year.getFullYear()}</text>
                        {/if}
                    {/each}
                </g>

                {#each renderedData as sideData}
                    <g class="side-{sideData.side}" class:dimmed={(sideData.side === "ashleé" && currentInstructionIndex == 4) || (sideData.side === "jan" && currentInstructionIndex == 3)}>
                        <!-- Paths rendered first (behind circles) -->
                        {#each sideData.themesData as theme, themeIndex (theme.themeName)}
                            {#if themeIndex !== -1}
                                <g class="paths-{sideData.side}-{theme.themeName}">
                                    <Path
                                        d={theme.pathD}
                                        stroke={theme.themeColor}
                                        {pathStrokeWidth}
                                        isDimmed={isThemeDimmed(theme.themeName)}
                                    />
                                    {#if theme.extensionD && outroHeight > 0}
                                        <Path
                                            d={theme.extensionD}
                                            stroke="url(#outro-fade-{themeIndex})"
                                            {pathStrokeWidth}
                                            isDimmed={isThemeDimmed(theme.themeName)}
                                        />
                                    {/if}
                                </g>
                            {/if}
                        {/each}

                        <!-- Circles rendered on top -->
                        {#each sideData.themesData as theme, themeIndex (theme.themeName)}
                            {#if themeIndex !== -1}
                                <g class="circles-{sideData.side}-{theme.themeName}">
                                    {#each theme.circles as circle}
                                        <Circle
                                            {circle}
                                            fill={theme.themeColor}
                                            centerX={svgWidth / 2}
                                            {hoveredEventName}
                                            isDimmed={isThemeDimmed(theme.themeName)}
                                            isFilteredOut={isFilteredOut(theme.themeName)}
                                            isPick={circle.isPick}
                                            pickLetter={circle.pickLetter}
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
                                    {/each}
                                </g>
                            {/if}
                        {/each}
                    </g>
                {/each}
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

    svg {
        display: block;
        overflow: visible;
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
        height: 100vh;
        pointer-events: none;
        z-index: 5;
        overflow: hidden;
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
            font-size: 80px;
        }   
    }
</style>