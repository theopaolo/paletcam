import { ACCUMULATOR_MAX_SIZE, isWithinColorDeadband } from "../color-smoothing.js";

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

/**
 * @returns {FrozenPinStore} see the factory body for the method contracts;
 *   every release-style method returns `Array<{ slot: number, entry: {
 *   color: object, position: { x: number, y: number } | null } }>` so the
 *   caller can animate what actually let go.
 */
export function createFrozenPinStore() {
  const pins = new Map();
  const presenceBreaches = new Map();

  function freeze(slot, color, position) {
    pins.set(slot, {
      color: { ...color },
      position: position ? { ...position } : null,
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
   * @param {Array<{ slot: number, presence: number }>} presenceEntries
   * @param {RgbColor[]} rawColors Fresh extraction, before smoothing or pin overlays.
   */
  function processPresence(presenceEntries, rawColors = []) {
    if (!Array.isArray(presenceEntries) || presenceEntries.length === 0) {
      return [];
    }

    const released = [];
    for (const { slot, presence } of presenceEntries) {
      const pin = pins.get(slot);
      if (!pin) {
        presenceBreaches.delete(slot);
        continue;
      }

      const state = presenceBreaches.get(slot) ?? {
        maxPresence: 0,
        breachCount: 0,
        confirmed: false,
      };
      state.maxPresence = Math.max(state.maxPresence, presence);

      const releaseThreshold = Math.min(
        PRESENCE_MAX_THRESHOLD,
        Math.max(PRESENCE_MIN_THRESHOLD, state.maxPresence * PRESENCE_BASELINE_RATIO),
      );

      // The pixel match is a fixed RGB radius; the quantizer can still hold a
      // color the radius misses.
      // Check all raw slots because the smoother reorders them before display.
      if (
        presence >= releaseThreshold ||
        rawColors.some((color) => isWithinColorDeadband(pin.color, color))
      ) {
        state.confirmed = true;
        state.breachCount = 0;
      } else {
        // A stripe tapped mid-blend can lag the camera by one smoothing window.
        // Once seen, a real disappearance still takes only two misses.
        const limit = state.confirmed ? PRESENCE_BREACH_LIMIT : ACCUMULATOR_MAX_SIZE;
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

  function reset() {
    pins.clear();
    presenceBreaches.clear();
  }

  return {
    freeze,
    release,
    releaseAll,
    processPresence,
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
