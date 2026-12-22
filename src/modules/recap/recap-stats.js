import {
  contrastRatio,
  oklchToRgb,
  relativeLuminance,
  rgbToOklab,
  rgbToOklch,
} from "../color-space-oklch.js";
import { getPaletteDayKey } from "../collection/grouping.js";
import { getPaletteKeyColor } from "../collection/spectrum.js";

/** OKLab distance under which two colors count as one when looking for the color of a year. */
export const COLOR_FAMILY_DISTANCE = 0.09;
/** A color closer than this to one of another catch was not caught only once. */
const SAME_COLOR_DISTANCE = 0.05;
/** A year needs this many catches before it has something to tell. */
export const MIN_YEAR_CATCHES = 5;
/** Fewer catches than this in a month are not worth a message, the poster still works. */
const MIN_ANNOUNCED_MONTH_CATCHES = 3;

/**
 * The year the collection looks back on: this one from the 1st of December,
 * the finished one until then.
 * @param {Date} [now]
 */
export function getWrapYear(now = new Date()) {
  return now.getMonth() === 11 ? now.getFullYear() : now.getFullYear() - 1;
}

/** @param {Palette[]} palettes @param {string} prefix "2026" or "2026-09" */
export function getPalettesOf(palettes, prefix) {
  return palettes.filter((palette) => getPaletteDayKey(palette).startsWith(`${prefix}-`));
}

/** @param {RgbColor} color */
function toLab({ r, g, b }) {
  return rgbToOklab(r, g, b);
}

const labDistance = (one, other) => Math.hypot(one.L - other.L, one.a - other.a, one.b - other.b);

/**
 * The key colors of a set of catches, the one found in the most catches first.
 * Greys stay out while there is any color: nearly every photo has a dark grey,
 * and it would win every year.
 * @param {Palette[]} palettes
 * @returns {{ color: RgbColor, lab: {L: number, a: number, b: number}, palette: Palette, holders: Palette[], gap: number }[]}
 *   `gap` is the distance to the closest color of any other catch
 */
function rankKeyColors(palettes) {
  const caught = palettes.map((palette) => ({ palette, labs: palette.colors.map(toLab) }));
  const keyed = palettes.map((palette) => ({ palette, key: getPaletteKeyColor(palette) }));
  const chromatic = keyed.filter(({ key }) => !key.isNeutral);
  return (chromatic.length > 0 ? chromatic : keyed)
    .map(({ palette, key }) => {
      const lab = toLab(key.color);
      // One plain pass: a year can hold a thousand catches, each against all the others.
      /** @type {Palette[]} */
      const holders = [];
      let gap = Number.POSITIVE_INFINITY;
      for (const other of caught) {
        let closest = Number.POSITIVE_INFINITY;
        for (const { L, a, b } of other.labs) {
          const square = (lab.L - L) ** 2 + (lab.a - a) ** 2 + (lab.b - b) ** 2;
          if (square < closest) {
            closest = square;
          }
        }
        const distance = Math.sqrt(closest);
        if (distance < COLOR_FAMILY_DISTANCE) {
          holders.push(other.palette);
        }
        if (other.palette !== palette && distance < gap) {
          gap = distance;
        }
      }
      return { color: key.color, lab, palette, holders, gap };
    })
    .sort((one, other) => other.holders.length - one.holders.length);
}

/** The entry with the highest score, the first one on a tie. */
function pickTop(entries, getScore) {
  return entries.reduce((best, entry) => (getScore(entry) > getScore(best) ? entry : best));
}

/** The direction from blue to orange in OKLab, where painters part cool from warm. */
const WARM_ANGLE = (55 * Math.PI) / 180;
/** Catches a month needs before its own colors outweigh the mean of the year. */
const STEADY_CATCHES = 3;

/** Above 0 warm, below 0 cool. Greys sit around 0. @param {RgbColor} color */
export function getWarmth(color) {
  const { a, b } = toLab(color);
  return a * Math.cos(WARM_ANGLE) + b * Math.sin(WARM_ANGLE);
}

/**
 * How warm the colors were from month to month. A month with one or two catches
 * leans towards the mean of the year, or a single sunset would make the peak.
 * @param {{ month: number, palettes: Palette[] }[]} months
 * @returns {{ mean: number, curve: number[], warmest: number, coolest: number } | null}
 *   `curve` holds a value per month. Null when all of it happened in one month.
 */
function getTemperature(months) {
  const lived = months.filter(({ palettes }) => palettes.length > 0);
  if (lived.length < 2) {
    return null;
  }
  const average = (values) => values.reduce((sum, value) => sum + value, 0) / values.length;
  const read = ({ month, palettes }) => ({
    month,
    warmths: palettes.map(({ colors }) => average(colors.map(getWarmth))),
  });
  const readings = lived.map(read);
  const mean = average(readings.flatMap(({ warmths }) => warmths));
  const points = readings.map(({ month, warmths }) => ({
    month,
    warmth:
      (average(warmths) * warmths.length + mean * STEADY_CATCHES) /
      (warmths.length + STEADY_CATCHES),
  }));
  // An empty month lies on the way between its neighbours.
  const curve = months.map(({ month }) => {
    const before = points.filter((point) => point.month <= month).at(-1);
    const after = points.find((point) => point.month >= month);
    if (!before || !after || before === after) {
      return /** @type {{ warmth: number }} */ (before ?? after).warmth;
    }
    const share = (month - before.month) / (after.month - before.month);
    return before.warmth + (after.warmth - before.warmth) * share;
  });
  return {
    mean,
    curve,
    warmest: pickTop(points, ({ warmth }) => warmth).month,
    coolest: pickTop(points, ({ warmth }) => -warmth).month,
  };
}

/**
 * What a year of catches says about whoever made them.
 * @param {Palette[]} palettes The whole collection.
 * @param {number} year
 */
export function buildYearRecap(palettes, year) {
  const caught = getPalettesOf(palettes, String(year)).filter(({ colors }) => colors?.length > 0);
  if (caught.length < MIN_YEAR_CATCHES) {
    return null;
  }

  const ranked = rankKeyColors(caught);
  const [main] = ranked;
  const loner = pickTop(ranked, ({ gap }) => gap);
  const rarest = loner.gap > SAME_COLOR_DISTANCE ? loner : null;

  const months = Array.from({ length: 12 }, (_, month) => ({
    month,
    palettes: caught.filter(({ timestamp }) => new Date(timestamp).getMonth() === month),
  }));
  return {
    year,
    palettes: caught,
    colorCount: caught.reduce((total, { colors }) => total + colors.length, 0),
    main: { color: main.color, palettes: main.holders },
    rarest: rarest ? { color: rarest.color, palette: rarest.palette } : null,
    months,
    topMonth: pickTop(months, (entry) => entry.palettes.length),
    temperature: getTemperature(months),
    favorites: caught.filter(({ favoritedAt }) => Boolean(favoritedAt)),
    sheetColors: pickSheetColors(ranked, main),
  };
}

/** Key colors for the sheets of the deck: frequent, and far from those already picked. */
function pickSheetColors(ranked, main, count = 6) {
  const picked = [main];
  while (picked.length < Math.min(count, ranked.length)) {
    picked.push(
      pickTop(ranked, (entry) => {
        const gap = Math.min(...picked.map((other) => labDistance(entry.lab, other.lab)));
        return gap * Math.sqrt(entry.holders.length);
      }),
    );
  }
  return picked.map(({ color }) => color);
}

/**
 * The catcher whose catches of that year were collected the most.
 * @param {CommunityFeedItem[]} collected
 * @param {number} year
 * @param {string} [ownName] Collecting oneself does not count.
 */
export function findFavoriteCatcher(collected, year, ownName = "") {
  /** @type {Map<string, CommunityFeedItem[]>} */
  const byCatcher = new Map();
  for (const item of collected) {
    const { userName, caughtAt } = item;
    if (userName && userName !== ownName && new Date(caughtAt).getFullYear() === year) {
      byCatcher.set(userName, [...(byCatcher.get(userName) ?? []), item]);
    }
  }
  if (byCatcher.size === 0) {
    return null;
  }
  const [name, items] = pickTop([...byCatcher], ([, entries]) => entries.length);
  return { name, items };
}

/**
 * A color as a full sheet of paper, with an ink of the same hue that reads on it.
 * @param {RgbColor} color
 */
export function getSheetDye(color) {
  const { c, h } = rgbToOklch(color.r, color.g, color.b);
  const background = relativeLuminance(color.r, color.g, color.b);
  const [ink, other] = [
    oklchToRgb(0.97, Math.min(c, 0.03), h),
    oklchToRgb(0.2, Math.min(c, 0.06), h),
  ]
    .map(([r, g, b]) => ({ r, g, b }))
    .sort((one, two) => {
      const contrast = ({ r, g, b }) => contrastRatio(relativeLuminance(r, g, b), background);
      return contrast(two) - contrast(one);
    });
  return { sheet: color, ink, onInk: other };
}

const toMonthKey = (date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;

/**
 * The recap worth a message now: the year from the 1st of December, else the
 * month that just ended. "" when there is none or it was announced already.
 * @param {Palette[]} palettes
 * @param {string} lastAnnounced
 * @param {Date} [now]
 */
export function getRecapToAnnounce(palettes, lastAnnounced, now = new Date()) {
  const year = String(now.getFullYear());
  if (
    now.getMonth() === 11 &&
    lastAnnounced !== year &&
    getPalettesOf(palettes, year).length >= MIN_YEAR_CATCHES
  ) {
    return year;
  }
  const lastMonth = toMonthKey(new Date(now.getFullYear(), now.getMonth() - 1, 1));
  // In December the year took the turn of November.
  const isDone = lastAnnounced === lastMonth || (now.getMonth() === 11 && lastAnnounced === year);
  return !isDone && getPalettesOf(palettes, lastMonth).length >= MIN_ANNOUNCED_MONTH_CATCHES
    ? lastMonth
    : "";
}
