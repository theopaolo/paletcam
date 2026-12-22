import { describe, expect, test } from "bun:test";

import {
  createChips,
  formBloom,
  formHeap,
  formLetters,
  formMonths,
  formPoster,
  formStream,
  getBrightChips,
  getStream,
} from "./recap-formations.js";
import { layoutWall } from "./recap-poster.js";
import {
  buildYearRecap,
  findFavoriteCatcher,
  getRecapToAnnounce,
  getSheetDye,
  getWrapYear,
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

describe("formations", () => {
  const stage = { width: 393, height: 852, art: { x: 24, y: 240, w: 345, h: 580 } };
  const palettes = Array.from({ length: 60 }, (_, index) =>
    catchOn(1 + (index % 12), [RED, BLUE, INK, { r: (index * 37) % 256, g: 120, b: 90 }]),
  );
  const chips = createChips(palettes);
  const isInside = ({ x, y }) => x >= 0 && x <= stage.width && y >= 0 && y <= stage.height;

  test("every color is a chip, and a large year sends an even share with the ones asked for", () => {
    expect(chips).toHaveLength(240);
    const rare = { r: 158, g: 205, b: 12 };
    const crowd = Array.from({ length: 900 }, () => catchOn(4, [RED, BLUE]));
    const sent = createChips([...crowd, catchOn(5, [rare])], [rare]);
    expect(sent.length).toBeLessThanOrEqual(482);
    expect(sent.some(({ color }) => color === rare)).toBe(true);
  });

  test("piles, columns and streams stay on the screen", () => {
    const stream = getStream(stage, [-0.1, 0, 0, 0, 0, 0, 0.1, 0, 0, 0, 0, 0]);
    for (const formation of [
      formHeap(chips, stage),
      formMonths(chips, stage, { getWeight: () => 1 }),
      formStream(chips, stream),
    ]) {
      chips.forEach((_, index) => {
        expect(isInside(formation.pose(index, 0))).toBe(true);
      });
    }
  });

  test("the heap stays under the words on a short screen", () => {
    const short = { width: 320, height: 568, art: { x: 24, y: 300, w: 272, h: 244 } };
    const { pose } = formHeap(chips, short);
    chips.forEach((_, index) => {
      expect(pose(index, 0).y).toBeGreaterThan(short.art.y);
    });
  });

  test.each([80, 400])("figures of %i pixels have no hole, greys or not", (count) => {
    const cells = Array.from({ length: count }, (_, at) => ({
      x: (at % 20) * 10,
      y: Math.floor(at / 20) * 10,
    }));
    const { formation, extras } = formLetters(chips, cells, 10);
    const poses = [
      ...getBrightChips(chips).map((index) => formation.pose(index, 0)),
      ...extras.map(({ getPose }) => getPose(0)),
    ];
    const lit = new Set(poses.filter(({ w }) => w > 0).map(({ x, y }) => `${x} ${y}`));
    expect(lit.size).toBe(count);
  });

  test("the bloom keeps the shades of one color and puts the others away", () => {
    const { pose } = formBloom(chips, stage, RED, 0.09);
    chips.forEach(({ color }, index) => {
      if (color === RED) {
        expect(pose(index, 0).w).toBeGreaterThan(0);
      } else if (color === BLUE || color === INK) {
        expect(pose(index, 0).w).toBe(0);
      }
    });
  });

  test("on the poster a palette beats until its photo is printed", () => {
    const palette = palettes[0];
    const stripes = palette.colors.map((_, index) => ({ x: index * 10, y: 100, w: 10, h: 20 }));
    const mine = chips.filter((chip) => chip.palette === palette);
    let isPrinted = false;
    const { pose } = formPoster(
      mine,
      [{ palette, colors: palette.colors, stripes, photo: 50 }],
      () => isPrinted,
    );
    const heights = Array.from({ length: 40 }, (_, step) => pose(0, step / 20).h);
    expect(Math.max(...heights)).toBeGreaterThan(40);
    isPrinted = true;
    expect(pose(0, 0.3).h).toBe(20);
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
    expect(recap?.favorites).toHaveLength(1);
    expect(recap?.colorCount).toBe(10);
  });

  test("stays quiet about a year with little in it, and survives one all in grey", () => {
    expect(buildYearRecap(palettes, 2025)).toBeNull();
    const grey = Array.from({ length: 5 }, () => catchOn(1, [INK]));
    expect(buildYearRecap(grey, 2026)?.main.color).toEqual(INK);
  });
});

describe("the temperature of a year", () => {
  test("rises with red, sinks with blue, and an empty month lies in between", () => {
    const palettes = [2, 2, 2, 6, 6, 6].map((month) => catchOn(month, [month === 2 ? BLUE : RED]));
    const { temperature } = /** @type {any} */ (buildYearRecap(palettes, 2026));
    expect(temperature).toMatchObject({ warmest: 5, coolest: 1 });
    const [january, february, , april, , june] = temperature.curve;
    expect(january).toBe(february);
    expect(april).toBeCloseTo((february + june) / 2);
    const stage = { width: 393, height: 852, art: { x: 24, y: 240, w: 345, h: 580 } };
    const { getY } = getStream(stage, temperature.curve);
    expect(getY(5.5 / 12)).toBeLessThan(getY(1.5 / 12));
  });

  test("one odd catch does not make the peak, and a single month has no story", () => {
    const orange = { r: 240, g: 110, b: 20 };
    const steady = Array.from({ length: 12 }, () => catchOn(7, [{ r: 225, g: 105, b: 30 }]));
    const cool = Array.from({ length: 12 }, () => catchOn(1, [BLUE]));
    const recap = buildYearRecap([...steady, ...cool, catchOn(3, [orange])], 2026);
    expect(recap?.temperature?.warmest).toBe(6);
    expect(buildYearRecap(steady, 2026)?.temperature).toBeNull();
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

test("the collection looks back on a year from its December to the next November", () => {
  expect(getWrapYear(new Date(2026, 10, 30))).toBe(2025);
  expect(getWrapYear(new Date(2026, 11, 1))).toBe(2026);
  expect(getWrapYear(new Date(2027, 0, 1))).toBe(2026);
});

test("a sheet's ink reads on it, light or dark", () => {
  expect(getSheetDye({ r: 250, g: 220, b: 60 }).ink.r).toBeLessThan(80);
  expect(getSheetDye({ r: 30, g: 30, b: 120 }).ink.r).toBeGreaterThan(200);
});
