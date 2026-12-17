import { writable, derived } from 'svelte/store';
import { MediaQuery, SvelteSet } from 'svelte/reactivity';
import janData from "$data/jan.csv";
import ashleeData from "$data/ashlee.csv";

export const currentStep = $state({ value: 0 });
export const totalSteps = $state({ value: 0 });
export const introComplete = $state({ value: false });

export const pastNetwork = {
    get value() {
        return currentStep.value >= totalSteps.value - 1 || introComplete.value;
    }
};

export const themes = ["representation", "beHer", "genderConstruct", "girlPower", "gaySeeGay", "publicOpinion", "trueSelves"];

export const longThemes = [ {theme: "representation", longTheme: "All representation matters"},
                            {theme: "beHer", longTheme: "Be her or be with her"},
                            {theme: "genderConstruct", longTheme: "Gender is a construct"},
                            {theme: "girlPower", longTheme: "Girl power"},
                            {theme: "gaySeeGay", longTheme: "Gay recognize gay"},
                            {theme: "publicOpinion", longTheme: "Court of public opinion"},
                            {theme: "trueSelves", longTheme: "Trying on our true selves"}
                        ];

export const colors = [
    "#FF94CD", // Light Hot Pink
    "#FF7676", // Soft Coral Red
    "#FFAE58", // Bright Apricot Orange
    "#FFD426", // Sunny Yellow
    "#B18CFF", // Bright Lavender (Fixed from dark purple!)
    "#5CE1E1", // Electric Mint Cyan
    "#7CD67C"  // Fresh Lime Green
];

export function normalizeEventKey(str) {
    return String(str || '')
        .toLowerCase()              // optional: lowercase everything
        .replace(/\s+/g, '')        // remove all whitespace
        .replace(/[^a-z0-9\-]/g, ''); // remove all non-alphanum chars
}

export const addedEvents = writable([]);

export const instructionStep = writable(0);

export const instructionsVisible = writable(false);

export const activeSection = writable("intro");

export const userId = writable("");
export const famous = writable("");

// Array of { user_id, events } — the 99 most recent visitors from the database.
// Populated once by UserNetwork on mount.
export const visitors = writable([]);

// Normalise curly/smart quotes so CSV event names match the database.
const normQuotes = (s) =>
    String(s)
        .replace(/[‘’ʼ]/g, "'")
        .replace(/[“”]/g, '"');

const janEventSet = janData
    .filter((r) => Number(r.total) > 0)
    .map((r) => normQuotes(r.event));
const ashleeEventSet = ashleeData
    .filter((r) => Number(r.total) > 0)
    .map((r) => normQuotes(r.event));

// Number of people (recent visitors, Jan, Ashleé) who share at least one of
// the user's added events, i.e. the number of link lines in the network.
export const queernections = derived([addedEvents, visitors], ([$addedEvents, $visitors]) => {
    const mine = new Set($addedEvents.map(normQuotes));
    const shares = (events) => (events ?? []).some((e) => mine.has(normQuotes(e)));
    return (
        $visitors.filter((v) => shares(v.events)).length +
        (shares(janEventSet) ? 1 : 0) +
        (shares(ashleeEventSet) ? 1 : 0)
    );
});

export const isAudioMuted = $state({ value: false });
export const audioUnlocked = $state({ value: false });
// Category (theme) picked in the nav key; null shows every category
export const activeCategory = $state({ value: null });

// Which audio sources are playing right now ("intro", "timeline", "blowout").
// The nav's sound button animates while any is. Each source sets its own
// entry on start and clears it on end, pause or stop.
const playingSources = new SvelteSet();
export const audioPlaying = {
    get value() {
        return playingSources.size > 0;
    }
};
export function setAudioPlaying(source, on) {
    if (on) playingSources.add(source);
    else playingSources.delete(source);
}

// Touch screens (no real hover). Reactive: read isTouch.current
export const isTouch = new MediaQuery("(hover: none)", false);
