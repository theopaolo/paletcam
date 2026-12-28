import { ACCUMULATOR_MAX_SIZE } from "../color-smoothing.js";

/**
 * State machine for frozen palette pins: which swatch slots are pinned to a
 * color, plus the presence watchdog that decides when a pin lets go on its own.
 *
 * Pure bookkeeping — no DOM, no canvas, no haptics. The live preview
 * controller owns the presentation side (falling-badge animation, lock-hint
 * repaint, vibration) and reacts to the release lists returned here.
 */

// Per-pin presence: a frozen color whose matching pixels vanish from the
// frame (covered, moved away from) releases individually. The release
// threshold adapts per pin — a fraction of the best presence that pin ever
// measured — so a small vivid object (which only ever matches a sliver of
// pixels) is judged against its own normal, clamped to sane bounds.
const PRESENCE_BASELINE_RATIO = 0.25;
const PRESENCE_MAX_THRESHOLD = 0.004;
const PRESENCE_MIN_THRESHOLD = 0.0005;
const PRESENCE_BREACH_LIMIT = 2;
// A color picked by hand can be an accent of a few dozen pixels, or become one
// when the user steps back. It holds down to about 25 pixels of the analysis
// frame, 3 if it was that small when picked, and through a longer gap, since a
// speck drops out of some frames when the hand shakes.
const GRABBED_PRESENCE_MAX_THRESHOLD = 0.0002;
const GRABBED_PRESENCE_MIN_THRESHOLD = 0.00002;
// Extractions ignored after a camera restart (about 1 s). The first frames are
// dark or tinted while the exposure settles: they say nothing about a pin, and
// a black frame would even pass for a great deal of a dark one.
const RESTART_GRACE_EXTRACTIONS = ACCUMULATOR_MAX_SIZE;

/**
 * @returns {FrozenPinStore} see the factory body for the method contracts;
 *   every release-style method returns `Array<{ slot: number, entry: {
 *   color: object, position: { x: number, y: number } | null } }>` so the
 *   caller can animate what actually let go.
 */
export function createFrozenPinStore() {
  const pins = new Map();
  const presenceBreaches = new Map();
  let graceExtractions = 0;

  /** `grabbed`: the user picked the color on the frame instead of a stripe. */
  function freeze(slot, color, position, { grabbed = false } = {}) {
    pins.set(slot, {
      color: { ...color },
      position: position ? { ...position } : null,
      ...(grabbed ? { grabbed } : {}),
    });
  }

  function release(slot) {
    const entry = pins.get(slot);
    if (!entry) {
      return [];
    }

    pins.delete(slot);
    presenceBreaches.delete(slot);
    return [{ slot, entry }];
  }

  function releaseAll() {
    return Array.from(pins.keys()).flatMap((slot) => release(slot));
  }

  /**
   * Per-pin presence watchdog: releases a pin once its matching pixels have
   * been absent from the frame for consecutive extractions.
   * @param {Array<{ slot: number, presence: number, seen?: boolean }>} presenceEntries
   */
  function processPresence(presenceEntries) {
    if (!Array.isArray(presenceEntries) || presenceEntries.length === 0) {
      return [];
    }

    if (graceExtractions > 0) {
      graceExtractions -= 1;
      return [];
    }

    const released = [];
    for (const { slot, presence, seen = false } of presenceEntries) {
      if (!pins.has(slot)) {
        presenceBreaches.delete(slot);
        continue;
      }

      const grabbed = pins.get(slot).grabbed === true;
      const state = presenceBreaches.get(slot) ?? {
        maxPresence: 0,
        breachCount: 0,
        confirmed: false,
      };
      state.maxPresence = Math.max(state.maxPresence, presence);

      const releaseThreshold = Math.min(
        grabbed ? GRABBED_PRESENCE_MAX_THRESHOLD : PRESENCE_MAX_THRESHOLD,
        Math.max(
          grabbed ? GRABBED_PRESENCE_MIN_THRESHOLD : PRESENCE_MIN_THRESHOLD,
          state.maxPresence * PRESENCE_BASELINE_RATIO,
        ),
      );

      // The pixel match is a fixed RGB radius. `seen` is the selector saying
      // it held back candidates for this pin, which covers a pinned color
      // more saturated than its object's pixels.
      if (presence >= releaseThreshold || seen) {
        state.confirmed = true;
        state.breachCount = 0;
      } else {
        // A stripe tapped mid-blend can lag the camera by one smoothing window.
        // Once seen, a real disappearance still takes only two misses.
        const limit = state.confirmed && !grabbed ? PRESENCE_BREACH_LIMIT : ACCUMULATOR_MAX_SIZE;
        state.breachCount += 1;
        if (state.breachCount >= limit) {
          released.push(...release(slot));
          continue;
        }
      }
      presenceBreaches.set(slot, state);
    }

    return released;
  }

  /**
   * The camera stops and may come back on the same scene. After a grace, pins
   * are judged as if just set, and let go as usual if their color is gone.
   */
  function holdThroughRestart() {
    presenceBreaches.clear();
    graceExtractions = RESTART_GRACE_EXTRACTIONS;
  }

  function reset() {
    pins.clear();
    presenceBreaches.clear();
    graceExtractions = 0;
  }

  return {
    freeze,
    release,
    releaseAll,
    processPresence,
    holdThroughRestart,
    reset,
    has: (slot) => pins.has(slot),
    get: (slot) => pins.get(slot) ?? null,
    size: () => pins.size,
    /** Frozen colors with their slots, as sent to the extraction worker. */
    getEntries: () => Array.from(pins, ([slot, entry]) => ({ slot, color: { ...entry.color } })),
    /** Overlays pinned colors onto a live palette, slot by slot. */
    applyToColors: (colors) =>
      pins.size === 0 ? colors : colors.map((color, slot) => pins.get(slot)?.color ?? color),
  };
}
