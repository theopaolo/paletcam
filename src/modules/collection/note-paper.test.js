import { expect, test } from "bun:test";

import { contrastRatio, relativeLuminance } from "../color-space-oklch.js";
import { getNotePaper } from "./note-paper.js";

const contrast = (first, second) => {
  const [a, b] = [first, second]
    .map((css) => css.match(/\d+/g).map(Number))
    .map(([r, g, b]) => relativeLuminance(r, g, b));
  return contrastRatio(a, b);
};

test("whatever the catch, the note reads and its button stands out", () => {
  const levels = [0, 51, 102, 153, 204, 255];
  for (const r of levels) {
    for (const g of levels) {
      for (const b of levels) {
        const dye = getNotePaper(/** @type {any} */ ({ colors: [{ r, g, b }] }));
        expect(contrast(dye.ink, dye.paper)).toBeGreaterThan(9);
        expect(contrast(dye.accent, dye.paper)).toBeGreaterThan(1.8);
        expect(contrast(dye.onAccent, dye.accent)).toBeGreaterThan(3);
      }
    }
  }
});
