import { describe, expect, test } from "bun:test";
import { followFingers, settlePose } from "./print-hold.js";

const REST = { x: 0, y: 0, scale: 1, angle: 0 };
const PRINT = { width: 360, height: 440 };
const FRAME = { width: 390, height: 600 };

/** The point of the print that shows at `point`, in the print's own coordinates. */
function pointOnPrint({ x, y, scale, angle }, point) {
  const radians = (-angle * Math.PI) / 180;
  const dx = (point.x - x) / scale;
  const dy = (point.y - y) / scale;
  return [
    dx * Math.cos(radians) - dy * Math.sin(radians),
    dx * Math.sin(radians) + dy * Math.cos(radians),
  ];
}

describe("holding a print", () => {
  test("each finger keeps the point of the print it is on", () => {
    const from = [
      { x: -40, y: 10 },
      { x: 60, y: 30 },
    ];
    const to = [
      { x: -90, y: -50 },
      { x: 80, y: 120 },
    ];
    const pose = followFingers({ x: 12, y: -30, scale: 1.4, angle: 20 }, from, to);

    from.forEach((finger, index) => {
      const before = pointOnPrint({ x: 12, y: -30, scale: 1.4, angle: 20 }, finger);
      const after = pointOnPrint(pose, to[index]);
      expect(after[0]).toBeCloseTo(before[0], 6);
      expect(after[1]).toBeCloseTo(before[1], 6);
    });
  });

  test("turns the short way when the fingers pass the half turn", () => {
    const from = [
      { x: 50, y: -1 },
      { x: -50, y: 1 },
    ];
    const to = [
      { x: 50, y: 1 },
      { x: -50, y: -1 },
    ];
    expect(Math.abs(followFingers(REST, from, to).angle)).toBeLessThan(3);
    expect(Math.abs(followFingers(REST, to, from).angle)).toBeLessThan(3);
  });

  test("one finger moves without turning or zooming", () => {
    const pose = { x: 5, y: 5, scale: 2, angle: 30 };
    expect(followFingers(pose, [{ x: 0, y: 0 }], [{ x: 10, y: -20 }])).toEqual({
      x: 15,
      y: -15,
      scale: 2,
      angle: 30,
    });
  });

  test("goes back to its place when let go barely bigger, by the shortest turn", () => {
    expect(settlePose({ x: 80, y: 9, scale: 1.1, angle: 340 }, PRINT, FRAME)).toEqual({
      ...REST,
      angle: 360,
    });
  });

  test("squares up a small tilt, keeps a wanted one", () => {
    expect(settlePose({ ...REST, scale: 2, angle: 96 }, PRINT, FRAME).angle).toBe(90);
    expect(settlePose({ ...REST, scale: 2, angle: -30 }, PRINT, FRAME).angle).toBe(-30);
  });

  test("stops at the edges of the print", () => {
    const pose = settlePose({ x: 900, y: -900, scale: 2, angle: 0 }, PRINT, FRAME);
    expect(pose).toMatchObject({ x: (720 - 390) / 2, y: -(880 - 600) / 2 });
  });
});
