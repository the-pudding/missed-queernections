<script>
    // A text version of the story and timeline for screen readers.
    // The visual piece shows one instruction step at a time and puts each
    // event's details in tooltips that come and go with scroll, so a screen
    // reader moving through the page finds almost none of it. This renders
    // every step and every event, in date order, visually hidden (sr-only).
    import copy from "$data/copy.json";
    import combinedData from "$data/combined.csv";
    import keyData from "$data/categories.csv";
    import * as db from "$utils/database.js";
    import { addedEvents, userId, famous } from "$runes/misc.svelte.js";

    let { onOpen } = $props();

    const themeName = Object.fromEntries(keyData.map((c) => [c.categoryShort, c.categoryLong]));

    // Drop the on-screen interaction hints ("Keep scrolling", "Tap or hover
    // the circles", ...): they describe the visual controls, not the story.
    // Spans can nest, so match each interaction span to its own closing tag.
    function stripInteractionHints(html = "") {
        const open = /<span class=["']?interaction-span["']?>/;
        let out = html;
        let m;
        while ((m = out.match(open))) {
            const start = m.index;
            let i = start + m[0].length;
            let depth = 1;
            const tag = /<span\b[^>]*>|<\/span>/g;
            tag.lastIndex = i;
            let t;
            while (depth > 0 && (t = tag.exec(out))) {
                depth += t[0] === "</span>" ? -1 : 1;
                i = tag.lastIndex;
            }
            out = out.slice(0, start) + out.slice(i);
        }
        return out.trim();
    }

    // Steps after the title (the title and sound choice stay on screen)
    const steps = copy.timelineInstructions.slice(1).map((step, i) => ({
        kind: "step",
        index: i + 1,
        date: new Date(step.date),
        html: stripInteractionHints(step.text)
    }));

    // The first and last rows are the START/END markers, not events
    const events = combinedData.slice(1, -1).map((d) => {
        const ashlee = d["ashleéTheme"]?.trim() || null;
        const jan = d.janTheme?.trim() || null;
        const pick = String(d.pick ?? "").trim();
        return {
            kind: "event",
            key: String(d.event ?? "").trim(),
            date: new Date(d.longDate || d.date),
            label: d.date,
            event: d.event,
            secondary: d.eventSecondary,
            ashlee,
            jan,
            queernection: Boolean(ashlee) && ashlee === jan && String(d.match) === "1",
            hasDeepDive: ["Y", "J", "A"].includes(pick)
        };
    });

    // Steps dated before the first event are the introduction; the rest sit
    // among the events by date (a step comes before events on the same date)
    const firstEventDate = Math.min(...events.map((e) => +e.date));
    const intro = steps.filter((s) => +s.date < firstEventDate);
    const byYear = (() => {
        const items = [...steps.filter((s) => +s.date >= firstEventDate), ...events].sort(
            (a, b) => a.date - b.date || (a.kind === "step" ? -1 : 1)
        );
        const groups = [];
        for (const item of items) {
            const year = item.date.getFullYear();
            if (groups.at(-1)?.year !== year) groups.push({ year, items: [] });
            groups.at(-1).items.push(item);
        }
        return groups;
    })();

    // The step that introduces the themes gets the themes and definitions,
    // which on screen only show on the key in the nav
    const themesStepIndex = 8;

    function describeThemes(e) {
        if (e.queernection) return `Queernection: both of us, ${themeName[e.ashlee]}`;
        if (e.ashlee && e.jan && e.ashlee !== e.jan)
            return `Ashleé: ${themeName[e.ashlee]}. Jan: ${themeName[e.jan]}`;
        if (e.ashlee && e.jan) return `Both of us: ${themeName[e.ashlee]}`;
        if (e.ashlee) return `Ashleé: ${themeName[e.ashlee]}`;
        if (e.jan) return `Jan: ${themeName[e.jan]}`;
        return "";
    }

    // SvelteKit handles in-page links itself and only scrolls, so move focus
    // explicitly; otherwise the next Tab lands back in the text version
    function skipToVisual(e) {
        const target = document.getElementById("visual-timeline");
        if (!target) return;
        e.preventDefault();
        target.focus();
    }

    function toggleAdded(key) {
        if (!key) return;
        $addedEvents = $addedEvents.includes(key)
            ? $addedEvents.filter((ev) => ev !== key)
            : [...$addedEvents, key];
        db.insert({ user_id: $userId, events: $addedEvents, famous: $famous });
    }
</script>

{#snippet stepText(step)}
    <p>{@html step.html}</p>
    {#if step.index === themesStepIndex}
        <ul>
            {#each keyData as theme}
                <li><strong>{theme.categoryLong}:</strong> {theme.definition}</li>
            {/each}
        </ul>
    {/if}
{/snippet}

<!-- The text version's buttons are in the tab order (screen reader users
     need them), so sighted keyboard users get a way past them: this link
     shows on focus and jumps to the visual timeline -->
<a class="skip-to-main" href="#visual-timeline" onclick={skipToVisual}>
    Skip the text version of the timeline
</a>

<section class="sr-only" aria-labelledby="text-version-heading" data-text-version>
    <h2 id="text-version-heading">The story and timeline as text</h2>

    <h3>Introduction</h3>
    {#each intro as step}
        {@render stepText(step)}
    {/each}

    {#each byYear as group}
        <h3>{group.year}</h3>
        <ul>
            {#each group.items as item}
                <li>
                    {#if item.kind === "step"}
                        {@render stepText(item)}
                    {:else}
                        <p>
                            {item.label}: {item.event}{#if item.secondary}, {item.secondary}{/if}.
                            {describeThemes(item)}.
                        </p>
                        {#if item.hasDeepDive}
                            <button onclick={() => onOpen?.(item.event)}>
                                Open more about {item.event}
                            </button>
                        {/if}
                        <button
                            aria-pressed={$addedEvents.includes(item.key)}
                            onclick={() => toggleAdded(item.key)}
                        >
                            Add {item.event} to your events
                        </button>
                    {/if}
                </li>
            {/each}
        </ul>
    {/each}
</section>
