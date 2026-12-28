import { beforeEach, describe, expect, test } from "bun:test";

import { createFrozenPinStore } from "./frozen-pins.js";

const RED = { r: 220, g: 30, b: 30 };
const BLUE = { r: 30, g: 40, b: 200 };
const SCENE = [RED, BLUE, { r: 180, g: 180, b: 175 }];
let store;

beforeEach(() => {
  store = createFrozenPinStore();
});

describe("freeze / release", () => {
  test("pins a copy of the color and position, releasable by slot", () => {
    const position = { x: 0.4, y: 0.6 };
    store.freeze(1, RED, position);

    expect(store.has(1)).toBe(true);
    expect(store.size()).toBe(1);
    expect(store.get(1).color).toEqual(RED);
    expect(store.get(1).color).not.toBe(RED);
    expect(store.get(1).position).toEqual(position);

    const released = store.release(1);
    expect(released).toEqual([{ slot: 1, entry: { color: RED, position } }]);
    expect(store.size()).toBe(0);
    expect(store.release(1)).toEqual([]);
  });

  test("supports badge-less pins (null position)", () => {
    store.freeze(0, RED, null);
    expect(store.get(0).position).toBeNull();
  });

  test("applyToColors overlays pinned colors onto the live palette by slot", () => {
    const live = [
      { r: 1, g: 1, b: 1 },
      { r: 2, g: 2, b: 2 },
      { r: 3, g: 3, b: 3 },
    ];
    expect(store.applyToColors(live)).toBe(live);

    store.freeze(1, RED, null);
    const applied = store.applyToColors(live);
    expect(applied[0]).toEqual(live[0]);
    expect(applied[1]).toEqual(RED);
    expect(applied[2]).toEqual(live[2]);
  });

  test("getEntries lists pinned slots with color copies", () => {
    store.freeze(0, RED, null);
    store.freeze(2, BLUE, null);
    expect(store.getEntries()).toEqual([
      { slot: 0, color: RED },
      { slot: 2, color: BLUE },
    ]);
  });
});

describe("presence watchdog", () => {
  test("a tap mid-transition keeps the displayed blend through one smoothing window", () => {
    const blend = { r: 120, g: 35, b: 115 };
    store.freeze(0, blend, null);
    const missed = [{ slot: 0, presence: 0 }];
    for (let i = 0; i < 4; i += 1) {
      expect(store.processPresence(missed)).toEqual([]);
      expect(store.applyToColors(SCENE)[0]).toEqual(blend);
    }
    expect(store.processPresence(missed).map((pin) => pin.slot)).toEqual([0]);
  });

  test("a color the selector still holds survives a missed pixel scan", () => {
    store.freeze(0, RED, null);
    const missed = [{ slot: 0, presence: 0 }];
    const held = [{ slot: 0, presence: 0, seen: true }];
    expect(store.processPresence(missed)).toEqual([]);
    for (let i = 0; i < 6; i += 1) {
      expect(store.processPresence(held)).toEqual([]);
    }
    expect(store.has(0)).toBe(true);

    // A real disappearance still releases after two consecutive misses.
    expect(store.processPresence(missed)).toEqual([]);
    expect(store.processPresence(missed).map((pin) => pin.slot)).toEqual([0]);
  });

  test("releases a pin only after consecutive below-threshold extractions", () => {
    store.freeze(0, RED, null);

    // Healthy presence establishes the pin's personal baseline (0.02 → an
    // adaptive threshold capped at 0.004).
    expect(store.processPresence([{ slot: 0, presence: 0.02 }])).toEqual([]);
    // One vanished extraction is not enough…
    expect(store.processPresence([{ slot: 0, presence: 0 }])).toEqual([]);
    expect(store.has(0)).toBe(true);
    // …two consecutive ones release the pin.
    const released = store.processPresence([{ slot: 0, presence: 0 }]);
    expect(released.map((r) => r.slot)).toEqual([0]);
    expect(store.size()).toBe(0);
  });

  test("a color grabbed by hand holds as a speck, then goes once it is really gone", () => {
    const speck = [{ slot: 0, presence: 0.0001 }];
    store.freeze(0, RED, null);
    for (let i = 0; i < 5; i += 1) store.processPresence(speck);
    expect(store.has(0)).toBe(false);

    store.freeze(0, RED, null, { grabbed: true });
    for (let i = 0; i < 20; i += 1) store.processPresence(speck);
    expect(store.has(0)).toBe(true);

    const missed = [{ slot: 0, presence: 0 }];
    for (let i = 0; i < 4; i += 1) expect(store.processPresence(missed)).toEqual([]);
    expect(store.processPresence(missed).map((pin) => pin.slot)).toEqual([0]);
  });

  test("pins ride out a camera restart, then let go if their color is not back", () => {
    const missed = [{ slot: 0, presence: 0 }];
    const present = [{ slot: 0, presence: 0.02 }];
    store.freeze(0, RED, null);
    store.processPresence(present);

    store.holdThroughRestart();
    for (let i = 0; i < 9; i += 1) expect(store.processPresence(missed)).toEqual([]);
    store.processPresence(present);
    // Seen again: a real disappearance takes two misses, as before the restart.
    expect(store.processPresence(missed)).toEqual([]);
    expect(store.processPresence(missed)).toHaveLength(1);

    store.freeze(0, RED, null);
    store.holdThroughRestart();
    for (let i = 0; i < 9; i += 1) expect(store.processPresence(missed)).toEqual([]);
    expect(store.processPresence(missed)).toHaveLength(1);
  });

  test("the black first frames of a restart do not raise the bar of a dark pin", () => {
    store.freeze(0, { r: 12, g: 10, b: 14 }, null);
    store.holdThroughRestart();
    for (let i = 0; i < 3; i += 1) store.processPresence([{ slot: 0, presence: 1 }]);
    for (let i = 0; i < 20; i += 1) store.processPresence([{ slot: 0, presence: 0.002 }]);
    expect(store.has(0)).toBe(true);
  });

  test("a grabbed color holds when the user steps back from it", () => {
    store.freeze(0, RED, null, { grabbed: true });
    store.processPresence([{ slot: 0, presence: 0.01 }]);
    for (let i = 0; i < 20; i += 1) store.processPresence([{ slot: 0, presence: 0.0004 }]);
    expect(store.has(0)).toBe(true);
  });

  test("a presence recovery resets the breach counter", () => {
    store.freeze(0, RED, null);
    store.processPresence([{ slot: 0, presence: 0.02 }]);
    store.processPresence([{ slot: 0, presence: 0 }]);
    // Color reappears: counter resets, the next single dropout doesn't release.
    store.processPresence([{ slot: 0, presence: 0.02 }]);
    expect(store.processPresence([{ slot: 0, presence: 0 }])).toEqual([]);
    expect(store.has(0)).toBe(true);
  });

  test("a faint pin is judged against its own baseline, floored at the minimum", () => {
    store.freeze(0, RED, null);
    // Best presence ever is tiny (0.001 → threshold floors at 0.0005), so a
    // steady faint presence above the floor never breaches.
    expect(store.processPresence([{ slot: 0, presence: 0.001 }])).toEqual([]);
    expect(store.processPresence([{ slot: 0, presence: 0.0008 }])).toEqual([]);
    expect(store.processPresence([{ slot: 0, presence: 0.0008 }])).toEqual([]);
    expect(store.has(0)).toBe(true);
  });

  test("only the vanished pin releases; others keep their state", () => {
    store.freeze(0, RED, null);
    store.freeze(1, BLUE, null);
    const healthy = { slot: 1, presence: 0.05 };

    store.processPresence([{ slot: 0, presence: 0.05 }, healthy]);
    store.processPresence([{ slot: 0, presence: 0 }, healthy]);
    const released = store.processPresence([{ slot: 0, presence: 0 }, healthy]);

    expect(released.map((r) => r.slot)).toEqual([0]);
    expect(store.has(1)).toBe(true);
  });
});

describe("reset", () => {
  test("clears pins and watchdog state", () => {
    store.freeze(0, RED, null);
    store.processPresence([{ slot: 0, presence: 0.02 }]);
    store.reset();

    expect(store.size()).toBe(0);
    expect(store.getEntries()).toEqual([]);
  });
});
