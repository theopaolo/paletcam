import { expect, test } from "bun:test";

import { getSelectorLabOverrides, setSelectorLab } from "./selector-lab.js";

test("default picks send no override, other picks send selector params", () => {
  expect(getSelectorLabOverrides()).toEqual({});

  setSelectorLab({ black: "70", darks: "all", pins: "radius" });
  expect(getSelectorLabOverrides()).toEqual({
    darkMassFloor: 0.7,
    darkGuardScope: "all",
    pinBlock: "radius",
  });

  setSelectorLab({ black: "nonsense", darks: "neutral", pins: "hue" });
  expect(getSelectorLabOverrides()).toEqual({});
});
