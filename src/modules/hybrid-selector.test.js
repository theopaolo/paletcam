import { describe, expect, test } from "bun:test";

import { rgbDistance } from "./color-math.js";
import { selectPaletteHybrid } from "./hybrid-selector.js";

const WIDTH = 64;
const HEIGHT = 64;

const RED = { r: 200, g: 40, b: 40 };
const BLUE = { r: 40, g: 80, b: 200 };
const YELLOW = { r: 230, g: 200, b: 40 };
const GREEN = { r: 40, g: 170, b: 80 };
const GRAY = { r: 128, g: 128, b: 128 };
const BLACK = { r: 0, g: 0, b: 0 };
const WHITE = { r: 255, g: 255, b: 255 };

/** Frame split into vertical bands, one per color, equal widths. */
function createBandedFrame(colors) {
  const data = new Uint8ClampedArray(WIDTH * HEIGHT * 4);
  const bandWidth = WIDTH / colors.length;

  for (let y = 0; y < HEIGHT; y += 1) {
    for (let x = 0; x < WIDTH; x += 1) {
      const color = colors[Math.min(colors.length - 1, Math.floor(x / bandWidth))];
      const offset = (y * WIDTH + x) * 4;
      data[offset] = color.r;
      data[offset + 1] = color.g;
      data[offset + 2] = color.b;
      data[offset + 3] = 255;
    }
  }

  return data;
}

// The quantizer works in 5-bit-per-channel space and picks are tone-blended,
// so extracted colors approximate the sources rather than matching exactly.
const EXTRACTION_TOLERANCE = 30;

function expectPaletteCovers(colors, sources) {
  for (const source of sources) {
    const nearest = Math.min(...colors.map((color) => rgbDistance(color, source)));
    expect(nearest).toBeLessThan(EXTRACTION_TOLERANCE);
  }
}

describe("selectPaletteHybrid", () => {
  test("returns the requested number of colors, each carrying a population", () => {
    const frame = createBandedFrame([RED, BLUE, YELLOW, GRAY]);
    const result = selectPaletteHybrid(frame, WIDTH, HEIGHT, 4);

    expect(result.colors).toHaveLength(4);
    expectPaletteCovers(result.colors, [RED, BLUE, YELLOW, GRAY]);

    for (const color of result.colors) {
      expect(Number.isFinite(color.population)).toBe(true);
      expect(color.population).toBeGreaterThanOrEqual(0);
    }
    const totalPopulation = result.colors.reduce((sum, color) => sum + color.population, 0);
    expect(totalPopulation).toBeGreaterThan(0);
  });

  test("rerunning with its own output as previousColors is stable", () => {
    const frame = createBandedFrame([RED, BLUE, YELLOW, GRAY]);
    const first = selectPaletteHybrid(frame, WIDTH, HEIGHT, 4);
    const second = selectPaletteHybrid(frame, WIDTH, HEIGHT, 4, {
      previousColors: first.colors,
    });

    expect(second.colors).toEqual(first.colors);
  });

  test("loyalty steers a near-equal pick toward the previous palette", () => {
    // Two vivid hues with equal mass compete for a single slot.
    const frame = createBandedFrame([RED, BLUE]);

    const baseline = selectPaletteHybrid(frame, WIDTH, HEIGHT, 1, {
      loyaltyStrength: 0,
    });
    expect(baseline.colors).toHaveLength(1);

    // Feed the loser of the baseline pick back as the previous palette: with
    // loyalty in play, the palette must stay with it instead of flipping.
    const winnerWasRed =
      rgbDistance(baseline.colors[0], RED) < rgbDistance(baseline.colors[0], BLUE);
    const previousColor = winnerWasRed ? BLUE : RED;
    const loyal = selectPaletteHybrid(frame, WIDTH, HEIGHT, 1, {
      previousColors: [previousColor],
      loyaltyStrength: 2,
    });

    expect(rgbDistance(loyal.colors[0], previousColor)).toBeLessThan(EXTRACTION_TOLERANCE);
  });

  test("neutral balance can reserve small dark and light anchors", () => {
    const frame = createBandedFrame([
      ...Array(3).fill(BLACK),
      ...Array(3).fill(WHITE),
      ...Array(58).fill(RED),
    ]);

    const balanced = selectPaletteHybrid(frame, WIDTH, HEIGHT, 4, {
      neutralBalance: "balanced",
    });
    const neutralForward = selectPaletteHybrid(frame, WIDTH, HEIGHT, 4, {
      neutralBalance: "neutrals",
    });

    expect(balanced.neutralCount).toBe(0);
    expect(neutralForward.neutralCount).toBe(2);
    expectPaletteCovers(neutralForward.colors, [BLACK, WHITE]);
  });

  test("black takes a stripe only when it covers a large share of the frame", () => {
    const quarterBlack = createBandedFrame([
      ...Array(16).fill(BLACK),
      ...Array(16).fill(RED),
      ...Array(16).fill(BLUE),
      ...Array(16).fill(YELLOW),
    ]);
    const halfBlack = createBandedFrame([
      ...Array(32).fill(BLACK),
      ...Array(16).fill(RED),
      ...Array(16).fill(BLUE),
    ]);

    const withoutBlack = selectPaletteHybrid(quarterBlack, WIDTH, HEIGHT, 3);
    const withBlack = selectPaletteHybrid(halfBlack, WIDTH, HEIGHT, 3);

    expect(withoutBlack.neutralCount).toBe(0);
    expectPaletteCovers(withoutBlack.colors, [RED, BLUE, YELLOW]);
    expect(withBlack.neutralCount).toBe(1);
    expectPaletteCovers(withBlack.colors, [BLACK, RED, BLUE]);
  });

  test("a pinned color keeps live stripes away and comes back after them", () => {
    const frame = createBandedFrame([
      ...Array(16).fill(RED),
      ...Array(16).fill(BLUE),
      ...Array(16).fill(YELLOW),
      ...Array(16).fill(GREEN),
    ]);
    // Close to the frame's red, as a pin taken a moment earlier would be.
    const pinnedRed = { r: 210, g: 50, b: 45 };

    const { colors, pinnedSeen } = selectPaletteHybrid(frame, WIDTH, HEIGHT, 3, {
      pinnedColors: [pinnedRed],
    });

    expect(colors).toHaveLength(3);
    expect(colors[2]).toMatchObject(pinnedRed);
    expect(colors[2].population).toBeGreaterThan(0);
    expect(pinnedSeen).toEqual([true]);
    for (const live of colors.slice(0, 2)) {
      expect(rgbDistance(live, RED)).toBeGreaterThan(EXTRACTION_TOLERANCE);
    }
  });

  test("a pinned color missing from the frame is reported unseen", () => {
    const frame = createBandedFrame([...Array(32).fill(BLUE), ...Array(32).fill(YELLOW)]);

    const { colors, pinnedSeen } = selectPaletteHybrid(frame, WIDTH, HEIGHT, 3, {
      pinnedColors: [RED],
    });

    expect(pinnedSeen).toEqual([false]);
    expect(colors[2]).toMatchObject({ ...RED, population: 0 });
    expectPaletteCovers(colors.slice(0, 2), [BLUE, YELLOW]);
  });

  test("a pinned white stands for the light band", () => {
    const frame = createBandedFrame([
      ...Array(24).fill(WHITE),
      ...Array(20).fill(RED),
      ...Array(20).fill(BLUE),
    ]);
    const pinnedWhite = { r: 250, g: 250, b: 250 };

    const { colors, neutralCount } = selectPaletteHybrid(frame, WIDTH, HEIGHT, 3, {
      pinnedColors: [pinnedWhite],
    });

    expect(neutralCount).toBe(0);
    expectPaletteCovers(colors.slice(0, 2), [RED, BLUE]);
    expect(colors[2]).toMatchObject(pinnedWhite);
  });

  describe("selector lab overrides", () => {
    test("the black floor moves with darkMassFloor", () => {
      const halfBlack = createBandedFrame([
        ...Array(32).fill(BLACK),
        ...Array(16).fill(RED),
        ...Array(16).fill(BLUE),
      ]);

      const strict = selectPaletteHybrid(halfBlack, WIDTH, HEIGHT, 2, { darkMassFloor: 0.7 });
      const loose = selectPaletteHybrid(halfBlack, WIDTH, HEIGHT, 3, { darkMassFloor: 0.05 });

      expect(strict.neutralCount).toBe(0);
      expectPaletteCovers(strict.colors, [RED, BLUE]);
      expectPaletteCovers(loose.colors, [BLACK]);
    });

    test("the dark scope decides whether a dark tint gets through", () => {
      const NAVY = { r: 12, g: 18, b: 70 };
      const frame = createBandedFrame([
        ...Array(12).fill(NAVY),
        ...Array(18).fill(RED),
        ...Array(17).fill(YELLOW),
        ...Array(17).fill(GREEN),
      ]);

      const blackOnly = selectPaletteHybrid(frame, WIDTH, HEIGHT, 4);
      const allDarks = selectPaletteHybrid(frame, WIDTH, HEIGHT, 3, { darkGuardScope: "all" });

      expectPaletteCovers(blackOnly.colors, [NAVY]);
      expectPaletteCovers(allDarks.colors, [RED, YELLOW, GREEN]);
    });

    test("pinBlock off selects as if nothing were pinned", () => {
      const frame = createBandedFrame([
        ...Array(22).fill(RED),
        ...Array(21).fill(BLUE),
        ...Array(21).fill(YELLOW),
      ]);

      const { colors, pinnedSeen } = selectPaletteHybrid(frame, WIDTH, HEIGHT, 3, {
        pinnedColors: [RED],
        pinBlock: "off",
      });

      expectPaletteCovers(colors, [RED, BLUE, YELLOW]);
      expect(pinnedSeen).toEqual([true]);
    });

    test("pinBlock radius lets a second shade of the pinned hue through", () => {
      const DARK_RED = { r: 110, g: 14, b: 22 };
      const frame = createBandedFrame([
        ...Array(13).fill(RED),
        ...Array(13).fill(DARK_RED),
        ...Array(13).fill(BLUE),
        ...Array(13).fill(YELLOW),
        ...Array(12).fill(GREEN),
      ]);
      const hasDarkRed = (pinBlock, swatchCount) =>
        selectPaletteHybrid(frame, WIDTH, HEIGHT, swatchCount, { pinnedColors: [RED], pinBlock })
          .colors.slice(0, -1)
          .some((color) => rgbDistance(color, DARK_RED) < EXTRACTION_TOLERANCE);

      // Four live stripes for four other colors: the dark red is one of them.
      expect(hasDarkRed("radius", 5)).toBe(true);
      // Three live stripes: the hue wedge leaves blue, yellow and green.
      expect(hasDarkRed("hue", 4)).toBe(false);
    });
  });

  test("returns an empty palette for degenerate input", () => {
    expect(selectPaletteHybrid(null, WIDTH, HEIGHT, 4).colors).toEqual([]);
    expect(selectPaletteHybrid(new Uint8ClampedArray(0), 0, 0, 4).colors).toEqual([]);
  });
});
