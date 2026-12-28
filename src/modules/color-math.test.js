import { describe, expect, test } from "bun:test";

import { findNearestColor, getContrastInkColor, pickTypicalColor } from "./color-math.js";

describe("findNearestColor", () => {
  test("returns the nearest candidate with its index and squared distance", () => {
    const candidates = [
      { r: 0, g: 0, b: 0 },
      { r: 200, g: 10, b: 10 },
      { r: 255, g: 255, b: 255 },
    ];

    const nearest = findNearestColor({ r: 210, g: 0, b: 0 }, candidates);
    expect(nearest.index).toBe(1);
    expect(nearest.color).toBe(candidates[1]);
    expect(nearest.distanceSquared).toBe(10 * 10 + 10 * 10 + 10 * 10);
  });

  test("returns null for empty or missing candidates", () => {
    expect(findNearestColor({ r: 0, g: 0, b: 0 }, [])).toBeNull();
    expect(findNearestColor({ r: 0, g: 0, b: 0 }, null)).toBeNull();
  });
});

describe("getContrastInkColor", () => {
  test("uses dark ink on light swatches and light ink on dark ones", () => {
    expect(getContrastInkColor({ r: 255, g: 255, b: 255 })).toBe("#000");
    expect(getContrastInkColor({ r: 250, g: 220, b: 40 })).toBe("#000");
    expect(getContrastInkColor({ r: 0, g: 0, b: 0 })).toBe("#fff");
    expect(getContrastInkColor({ r: 30, g: 30, b: 160 })).toBe("#fff");
  });
});

describe("pickTypicalColor", () => {
  test("gives a pixel of the larger side of an edge, not a blend or the noise", () => {
    const red = [200, 30, 30, 255];
    const blue = [30, 30, 200, 255];
    const blur = [115, 30, 115, 255];
    const hot = [255, 255, 255, 255];
    const patch = new Uint8ClampedArray(
      [blue, red, hot, red, blur, blue, red, blue, blur, red].flat(),
    );
    expect(pickTypicalColor(patch)).toEqual({ r: 200, g: 30, b: 30 });
    expect(pickTypicalColor(new Uint8ClampedArray())).toBeNull();
  });
});
