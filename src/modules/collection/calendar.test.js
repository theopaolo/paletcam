import { describe, expect, test } from "bun:test";

import { pickDayColors } from "./calendar.js";

const gray = (value) => ({ r: value, g: value, b: value });
const catchOf = (...colors) => /** @type {any} */ ({ colors });
const RED = { r: 220, g: 30, b: 30 };
const BLUE = { r: 30, g: 60, b: 220 };

describe("pickDayColors", () => {
  test("paints a quiet day with all its colors, light to dark", () => {
    expect(pickDayColors([catchOf(gray(20), RED, gray(240))])).toEqual([gray(240), RED, gray(20)]);
  });

  test("keeps colors that read as the same once", () => {
    expect(pickDayColors([catchOf(RED), catchOf({ r: 222, g: 32, b: 31 }, BLUE)])).toEqual(
      [RED, BLUE].sort((a, b) => b.r - a.r),
    );
  });

  test("gives every catch its strongest color before any second one", () => {
    const grays = Array.from({ length: 12 }, (_, index) => gray(index * 22));
    const colors = pickDayColors([catchOf(...grays), catchOf(...grays, RED), catchOf(BLUE)]);
    expect(colors).toHaveLength(6);
    expect(colors).toContainEqual(RED);
    expect(colors).toContainEqual(BLUE);
  });
});
