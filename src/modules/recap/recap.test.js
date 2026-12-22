import { describe, expect, test } from "bun:test";

import { layoutWall } from "./recap-poster.js";
import {
  buildYearRecap,
  findFavoriteCatcher,
  getRecapToAnnounce,
  getSheetDye,
} from "./recap-stats.js";

const RED = { r: 220, g: 30, b: 30 };
const BLUE = { r: 30, g: 60, b: 220 };
const INK = { r: 12, g: 12, b: 12 };
let nextId = 1;
/** @param {number} month @param {any[]} colors */
const catchOn = (month, colors, extra = {}) =>
  /** @type {any} */ ({
    id: nextId++,
    timestamp: new Date(2026, month - 1, 10, 17, 5).toISOString(),
    colors,
    ...extra,
  });

describe("layoutWall", () => {
  test.each([1, 2, 3, 7, 16, 31, 240])("%i catches cover the whole wall", (count) => {
    const weights = Array.from({ length: count }, (_, index) => (index % 5 === 3 ? 1.7 : 1));
    const tiles = layoutWall(weights, 1904, 2070);
    expect(tiles.filter(Boolean)).toHaveLength(count);
    const area = tiles.reduce((sum, tile) => sum + tile.width * tile.height, 0);
    expect(area).toBeCloseTo(1904 * 2070, 0);
    for (const tile of tiles) {
      expect(tile.x + tile.width).toBeLessThanOrEqual(1904.01);
      expect(tile.y + tile.height).toBeLessThanOrEqual(2070.01);
    }
  });
});

describe("buildYearRecap", () => {
  const palettes = [
    catchOn(3, [INK, RED]),
    catchOn(8, [INK, { ...RED, g: 34 }]),
    catchOn(8, [INK, { ...RED, b: 36 }], { favoritedAt: "2026-08-11" }),
    catchOn(8, [INK, RED]),
    catchOn(9, [INK, BLUE]),
  ];

  test("finds the color of the year, never the grey every photo has", () => {
    const recap = buildYearRecap(palettes, 2026);
    expect(recap?.main.color.r).toBe(220);
    expect(recap?.main.palettes).toHaveLength(4);
    expect(recap?.rarest?.color).toEqual(BLUE);
    expect(recap?.topMonth.month).toBe(7);
    expect(recap?.topHour.hour).toBe(17);
    expect(recap?.favorites).toHaveLength(1);
    expect(recap?.colorCount).toBe(10);
  });

  test("stays quiet about a year with little in it, and survives one all in grey", () => {
    expect(buildYearRecap(palettes, 2025)).toBeNull();
    const grey = Array.from({ length: 5 }, () => catchOn(1, [INK]));
    expect(buildYearRecap(grey, 2026)?.main.color).toEqual(INK);
  });
});

test("the favourite catcher is the most collected one of that year, not oneself", () => {
  const item = (userName, caughtAt = "2026-05-02T10:00:00Z") =>
    /** @type {any} */ ({ userName, caughtAt });
  const collected = [
    item("me"),
    item("me"),
    item("me"),
    item("nuage"),
    item("nuage"),
    item("ambre"),
    ...Array.from({ length: 5 }, () => item("ambre", "2024-05-02T10:00:00Z")),
  ];
  expect(findFavoriteCatcher(collected, 2026, "me")).toMatchObject({ name: "nuage" });
  expect(findFavoriteCatcher([], 2026)).toBeNull();
});

test("a recap is announced once: the ended month, or the year in December", () => {
  const year = [1, 2, 11, 11, 11].map((month) => catchOn(month, [RED]));
  expect(getRecapToAnnounce(year, "", new Date(2026, 11, 2))).toBe("2026");
  expect(getRecapToAnnounce(year, "2026", new Date(2026, 11, 9))).toBe("");
  const november = year.slice(2);
  expect(getRecapToAnnounce(november, "", new Date(2026, 11, 2))).toBe("2026-11");
  expect(getRecapToAnnounce(november, "2026-11", new Date(2026, 11, 2))).toBe("");
  expect(getRecapToAnnounce(november, "", new Date(2027, 0, 2))).toBe("");
});

test("a sheet's ink reads on it, light or dark", () => {
  expect(getSheetDye({ r: 250, g: 220, b: 60 }).ink.r).toBeLessThan(80);
  expect(getSheetDye({ r: 30, g: 30, b: 120 }).ink.r).toBeGreaterThan(200);
});
