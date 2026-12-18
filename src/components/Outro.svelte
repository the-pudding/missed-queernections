<script>
    import copy from "$data/copy.json";
    import UserNetwork from "$components/UserNetwork.svelte";
    import { addedEvents, queernections } from "$runes/misc.svelte.js";
</script>

<section class="outro" aria-labelledby="outro-heading">
    <!-- Screen readers: closes the timeline's year headings, so the closing
         text and Notes aren't read as part of the last year -->
    <h2 class="sr-only" id="outro-heading">Conclusion</h2>
    <div class="content">
        {#each copy.closing as graf}
            <p>{@html graf.value}</p>
        {/each}

        <p class="connection-count">
            {#if $addedEvents.length === 0}
                Add events to see your “queernections” with the last 99 people to visit this site.
            {:else}
                You've added {$addedEvents.length} events and made "queernections" with 
                {$queernections}
                {$queernections === 1 ? `other person` : `other people`}
                that visited this site.
            {/if}
        </p>
    </div>
    <div class="network-wrapper">
        <UserNetwork />
    </div>

    <div class="notes">
        <h3 class="events-label" aria-level="2">Notes</h3>
        {#each copy.notes as graf}
            <p>{@html graf.value}</p>
        {/each}
    </div>
</section>

<style>
    .outro {
        width: 100%;
        display: flex;
        flex-direction: column;
        align-items: center;
    }

    .content {
        max-width: 700px;
        /* Long words like QUEERNECTIONS wrap at large text sizes instead of
           widening the page. "anywhere" (not break-word) so the centered
           flex column doesn't size itself to the longest word */
        overflow-wrap: anywhere;
        padding: 5rem 1rem 2rem 1rem;
        color: var(--white);
        font-size: var(--20px);
        font-family: var(--sans);
        line-height: 1.5;
    }

    .network-wrapper {
        width: 100%;
        max-width: 600px;
        aspect-ratio: 1/1;
        margin: 0 0 3rem 0;
    }

    .connection-count {
        font-size: var(--24px);
        line-height: 1.2;
        font-weight: 700;
        font-family: var(--marsha);
        text-transform: uppercase;
        margin-top: 6rem;
        text-align: left;
        color: var(--color-fg);
    }

    h3 {
        font-family: var(--marsha);
        text-transform: uppercase;
        font-size: var(--18px);
        margin-bottom: 1rem;
    }

    .notes {
        color: var(--color-fg);
        max-width: 700px;
        margin-top: 4rem;
        font-family: var(--sans);
    }

    .notes p {
        padding: 0.5rem 0;
    }

    :global(.notes p a) {
        color: var(--color-fg);
        text-decoration: underline;
    }
</style>