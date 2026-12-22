import { t } from "../../i18n.js";
import { toRgbCss } from "../color-format.js";
import { relativeLuminance } from "../color-space-oklch.js";
import { createSameColorMatcher, getPaletteKeyColor, orderPalettesBySpectrum } from "./spectrum.js";

/** More stripes than this and a day reads as noise at the calendar's cell size. */
const MAX_DAY_COLORS = 6;

/** Thinner stripes than this blur in the figures of a year. */
const MAX_YEAR_COLORS = 32;

/**
 * The colors a day is painted with, light to dark. Every catch gives its
 * strongest color before any gives a second one, so a busy day still shows
 * each of its catches, and colors that read as the same are kept once.
 * @param {Palette[]} palettes
 * @returns {RgbColor[]}
 */
export function pickDayColors(palettes) {
  const byCatch = palettes.map((palette) => {
    const { index } = getPaletteKeyColor(palette);
    return [palette.colors[index], ...palette.colors.filter((_, other) => other !== index)];
  });
  const rounds = Math.max(0, ...byCatch.map((colors) => colors.length));

  /** @type {RgbColor[]} */
  const picked = [];
  for (let round = 0; round < rounds; round += 1) {
    for (const colors of byCatch) {
      const color = colors[round];
      if (color && !createSameColorMatcher(color)(/** @type {Palette} */ ({ colors: picked }))) {
        picked.push(color);
        if (picked.length === MAX_DAY_COLORS) {
          return sortLightToDark(picked);
        }
      }
    }
  }
  return sortLightToDark(picked);
}

/** @param {RgbColor[]} colors */
function sortLightToDark(colors) {
  return colors.sort(
    (left, right) =>
      relativeLuminance(right.r, right.g, right.b) - relativeLuminance(left.r, left.g, left.b),
  );
}

/** Gradient stops only: the stylesheet decides which way the stripes run. */
function toStripeStops(colors) {
  const stops = colors.map(
    (color, index) =>
      `${toRgbCss(color)} ${(index / colors.length) * 100}% ${((index + 1) / colors.length) * 100}%`,
  );
  return stops.join(", ");
}

/**
 * The way into the year in color, above the collection: the year in figures
 * cut out of its colors.
 * @param {string} year
 * @param {Palette[]} palettes The catches of that year.
 * @param {(period: string, origin: HTMLElement) => void} onOpenRecap
 */
export function createCalendarYear(year, palettes, onOpenRecap) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "calendar-year";
  const figures = document.createElement("strong");
  figures.textContent = year;
  const colors = orderPalettesBySpectrum(palettes).map(({ color }) => color);
  const step = Math.max(1, colors.length / MAX_YEAR_COLORS);
  figures.style.setProperty(
    "--stops",
    toStripeStops(colors.filter((_, index) => Math.floor(index % step) === 0)),
  );
  const label = document.createElement("span");
  label.textContent = t("recap.year.title");
  button.append(figures, label);
  button.addEventListener("click", () => onOpenRecap(year, figures));
  return button;
}
