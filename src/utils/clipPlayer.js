// Plays short audio clips with fade in, fade out near the end, and fade out
// on stop, so clips never start or cut off abruptly.
//
// Fades run through a Web Audio GainNode when an AudioContext is running.
// iOS Safari ignores HTMLMediaElement.volume, so element volume fades do
// nothing there; a GainNode works everywhere, and its ramps are scheduled on
// the audio thread, so they stay smooth while the page is busy scrolling.
// Without a running context it falls back to volume fades (fine on desktop).

let ctx = null;

// Call from a click/tap handler (a user gesture) before clips should play:
// browsers only let an AudioContext start from one.
export function unlockAudio() {
    try {
        // iOS 16.4+: play through the ringer/silent switch, like plain <audio>
        // does; Web Audio would otherwise be silenced by it
        if (navigator.audioSession) navigator.audioSession.type = "playback";
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        ctx ??= new AC();
        if (ctx.state !== "running") ctx.resume().catch(() => {});
    } catch {
        // No Web Audio: clips fall back to volume fades
    }
}

/**
 * @param {string} src
 * @param {{ fadeIn?: number, fadeOut?: number, onEnded?: () => void }} [opts] ms
 */
export function playClip(src, { fadeIn = 200, fadeOut = 200, onEnded } = {}) {
    const audio = new Audio(src);
    let stopped = false;
    let endFadeStarted = false;
    let rafId = null;

    // Only route through Web Audio if the context is running: once connected,
    // the element plays only through it, so a suspended context means silence
    let gain = null;
    if (ctx && ctx.state === "running") {
        try {
            const source = ctx.createMediaElementSource(audio);
            gain = ctx.createGain();
            gain.gain.value = 0;
            source.connect(gain).connect(ctx.destination);
        } catch {
            gain = null;
        }
    }
    if (!gain) audio.volume = 0;

    // Ramp from wherever the level is now to `to` over `ms`
    function rampTo(to, ms) {
        if (gain) {
            const p = gain.gain;
            const now = ctx.currentTime;
            if (p.cancelAndHoldAtTime) p.cancelAndHoldAtTime(now);
            else {
                const v = p.value;
                p.cancelScheduledValues(now);
                p.setValueAtTime(v, now);
            }
            p.linearRampToValueAtTime(to, now + Math.max(ms, 1) / 1000);
            return;
        }
        if (rafId !== null) cancelAnimationFrame(rafId);
        const from = audio.volume;
        const start = performance.now();
        const step = (t) => {
            const k = Math.min(1, Math.max(0, (t - start) / Math.max(ms, 1)));
            audio.volume = Math.min(1, Math.max(0, from + (to - from) * k));
            rafId = k < 1 ? requestAnimationFrame(step) : null;
        };
        rafId = requestAnimationFrame(step);
    }

    // Fade out over the clip's last `fadeOut` ms instead of stopping dead
    audio.addEventListener("timeupdate", () => {
        if (endFadeStarted || stopped || !isFinite(audio.duration)) return;
        const left = (audio.duration - audio.currentTime) * 1000;
        if (left <= fadeOut) {
            endFadeStarted = true;
            rampTo(0, left);
        }
    });
    audio.addEventListener("ended", () => onEnded?.());

    const started = audio.play().then(() => {
        if (!stopped) rampTo(1, fadeIn);
    });

    return {
        audio,
        started,
        // Fade out, then pause and rewind
        stop(ms = 500) {
            if (stopped) return;
            stopped = true;
            rampTo(0, ms);
            setTimeout(() => {
                audio.pause();
                audio.currentTime = 0;
                if (rafId !== null) cancelAnimationFrame(rafId);
            }, ms + 50);
        }
    };
}
