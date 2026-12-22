import { toRgbCss } from "../color-format.js";
import { rgbToOklab, rgbToOklch } from "../color-space-oklch.js";
import { getWarmth } from "./recap-stats.js";

/**
 * The actors of a recap: one paper chip per color caught. The same chips stand
 * in every scene, a formation only says where. Everything here is plain
 * geometry, recap-stage.js moves the chips from one formation to the next.
 *
 * @typedef {object} Chip
 * @property {RgbColor} color
 * @property {string} css
 * @property {string} back The other side of the paper, seen while it turns.
 * @property {Palette} palette
 * @property {number} month
 * @property {number} when 0 to 1 through its year.
 * @property {number} hue 0 to 1 around the wheel. Greys come first, darkest
 *   first: they are painted under the others and stand at the foot of a pile.
 * @property {boolean} isVivid A color, and one that shows on a dark sheet.
 * @property {number} seed 0 to 1, its own for good.
 *
 * @typedef {{ x: number, y: number, w: number, h: number, r: number, o: number }} Pose
 *   Center, size, rotation in radians, opacity. A chip with no width is away.
 *
 * @typedef {{ x: number, y: number, w: number, h: number }} Box
 * @typedef {{ width: number, height: number, art: Box }} Stage `art` is what the words leave free.
 *
 * @typedef {object} Formation
 * @property {(index: number, time: number) => Pose} pose `time` in seconds since the scene began.
 * @property {(index: number) => number} [order] 0 to 1, who leaves first.
 * @property {number} [stagger] Share of the move spent letting chips go one after the other.
 * @property {number} [duration] In ms.
 * @property {"arc" | "drop" | "gather"} [path]
 * @property {{ x: number, y: number }} [center] Where "gather" pulls the chips together first.
 * @property {number} [turns] Half turns of the paper on the way.
 */

/** More chips than this are too small to see, and phones have to draw them all. */
const MAX_CHIPS = 480;
const TAU = Math.PI * 2;
/** Successive petals of a sunflower. */
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));
const AWAY = Object.freeze({ x: 0, y: 0, w: 0, h: 0, r: 0, o: 1 });

/** @param {RgbColor} color */
function getHueRank({ r, g, b }) {
  const { l, c, h } = rgbToOklch(r, g, b);
  return c < 0.05 ? l * 0.12 : 0.12 + (((h + 10) % 360) / 360) * 0.88;
}

/** Months count alike, so a date falls where its month is drawn. @param {Date} date */
function getYearShare(date) {
  const days = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
  return (date.getMonth() + (date.getDate() - 0.5) / days) / 12;
}

/**
 * The chips of some catches in hue order. A large collection sends an even
 * share of its colors, `keep` always comes along.
 * @param {Palette[]} palettes
 * @param {RgbColor[]} [keep]
 * @returns {Chip[]}
 */
export function createChips(palettes, keep = []) {
  const chips = palettes.flatMap((palette) => {
    const date = new Date(palette.timestamp);
    return palette.colors.map((color) => {
      const { l, c } = rgbToOklch(color.r, color.g, color.b);
      const dim = (value) => Math.round(value * 0.72);
      return {
        color,
        css: toRgbCss(color),
        back: toRgbCss({ r: dim(color.r), g: dim(color.g), b: dim(color.b) }),
        palette,
        month: date.getMonth(),
        when: getYearShare(date),
        hue: getHueRank(color),
        isVivid: l > 0.42 && c > 0.05,
        seed: Math.random(),
      };
    });
  });
  chips.sort((one, other) => one.hue - other.hue);
  const step = chips.length / MAX_CHIPS;
  if (step <= 1) {
    return chips;
  }
  const kept = new Set(keep);
  return chips.filter(
    (chip, index) =>
      Math.floor(index / step) !== Math.floor((index - 1) / step) || kept.has(chip.color),
  );
}

/** A formation from poses that do not move. @param {Pose[]} poses @param {Partial<Formation>} options */
const still = (poses, options) => ({ pose: (index) => poses[index], ...options });

/** The chips that show on a dark sheet, all of them when none does. @param {Chip[]} chips @returns {number[]} */
export function getBrightChips(chips) {
  const vivid = chips.flatMap((chip, index) => (chip.isVivid ? [index] : []));
  return vivid.length > 0 ? vivid : chips.map((_, index) => index);
}

/**
 * Chips as the pixels of some lettering.
 * @param {Chip[]} chips
 * @param {{ x: number, y: number }[]} cells Centers of the lit pixels.
 * @param {number} size
 * @returns {{ formation: Formation, extras: { css: string, getPose: (time: number) => Pose }[] }}
 *   `extras` are the pixels a small year has no chip for. Without them the figures have holes.
 */
export function formLetters(chips, cells, size) {
  const width = Math.max(1, ...cells.map(({ x }) => x));
  // Colors run across the word and lean, like light over it.
  const sorted = [...cells].sort((a, b) => a.x + a.y * 0.35 - (b.x + b.y * 0.35));
  const actors = getBrightChips(chips);
  /** @type {Map<number, { x: number, y: number }[]>} */
  const places = new Map(actors.map((index) => [index, []]));
  sorted.forEach((cell, rank) => {
    places.get(actors[Math.floor((rank / sorted.length) * actors.length)])?.push(cell);
  });
  const face = size * 0.9;
  const getPose = (cell, time) => {
    // Every few seconds a wave of light turns the chips over, once.
    const wave = (time * 0.42 - 0.6) % 1.6;
    const near = Math.abs(wave - (cell.x / width) * 0.8 - (cell.y / width) * 0.15);
    const fold = near < 0.09 ? 0.5 - 0.5 * Math.cos((near / 0.09) * Math.PI) : 1;
    return { x: cell.x, y: cell.y, w: face * Math.max(0.08, fold), h: face, r: 0, o: 1 };
  };
  const extras = actors.flatMap((index) =>
    (places.get(index) ?? []).slice(1).map((cell) => ({
      css: chips[index].css,
      getPose: (time) => getPose(cell, time),
    })),
  );
  /** @type {Formation} */
  const formation = {
    duration: 1000,
    stagger: 0.5,
    turns: 2,
    order: (index) => (places.get(index)?.[0]?.x ?? 0) / width,
    pose(index, time) {
      const cell = places.get(index)?.[0];
      if (!cell) {
        return { ...AWAY, ...sorted[index % sorted.length], w: 0, h: 0 };
      }
      return getPose(cell, time);
    },
  };
  return { formation, extras };
}

/** The pixels of some lines of text, as large as the chips at hand allow. */
export function sampleLetters(lines, box, count) {
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(box.w);
  canvas.height = Math.ceil(box.h);
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) {
    return { cells: [], size: 0 };
  }
  const probe = 100;
  context.font = `600 ${probe}px SNPro, sans-serif`;
  const widest = Math.max(...lines.map((line) => context.measureText(line).width));
  // Figures fill about 0.72 of their font size, lines sit close.
  const scale = Math.min(box.w / widest, box.h / (probe * (0.72 + (lines.length - 1) * 0.84)));
  const fontSize = probe * scale;
  context.font = `600 ${fontSize}px SNPro, sans-serif`;
  const top = (box.h - fontSize * (0.72 + (lines.length - 1) * 0.84)) / 2;
  lines.forEach((line, row) => {
    context.fillText(line, 0, top + fontSize * (0.72 + row * 0.84));
  });
  const { data, width, height } = context.getImageData(0, 0, canvas.width, canvas.height);
  /** How much of a pixel the figure covers. Its center alone would leave stray ones on the curves. */
  const getCover = (x, y, size) => {
    let sum = 0;
    for (let row = 0; row < 4; row += 1) {
      for (let column = 0; column < 4; column += 1) {
        const left = Math.floor(x + ((column + 0.5) / 4 - 0.5) * size);
        const top = Math.floor(y + ((row + 0.5) / 4 - 0.5) * size);
        sum += left < width && top < height ? data[(top * width + left) * 4 + 3] : 0;
      }
    }
    return sum / 16 / 255;
  };
  const collect = (size) => {
    const cells = [];
    for (let y = size / 2; y < height; y += size) {
      for (let x = size / 2; x < width; x += size) {
        if (getCover(x, y, size) > 0.5) {
          cells.push({ x: box.x + x, y: box.y + y });
        }
      }
    }
    return cells;
  };
  let size = 6;
  let cells = collect(size);
  // Coarser than 18 px the figures stop reading.
  while (cells.length > count && size < 18) {
    size += 0.5;
    cells = collect(size);
  }
  return { cells, size };
}

/**
 * The same poses pressed into a box on the screen, to begin from what was tapped.
 * @param {Formation} formation @param {Box} art The room the formation fills. @param {Box} box
 * @returns {Formation}
 */
export function pressInto({ pose }, art, box) {
  const across = box.w / art.w;
  const down = box.h / art.h;
  return {
    pose(index) {
      const { x, y, w, h, r } = pose(index, 0);
      return {
        x: box.x + (x - art.x) * across,
        y: box.y + (y - art.y) * down,
        w: w * across,
        h: h * down,
        r,
        o: 1,
      };
    },
  };
}

/** A heap: each chip lies on those already there. @param {Chip[]} chips @param {Stage} stage @returns {Formation} */
export function formHeap(chips, { width, height, art }) {
  const size = Math.min(46, Math.max(17, Math.sqrt((width * art.h * 0.62) / chips.length)));
  const slot = 6;
  const ground = new Float32Array(Math.ceil(width / slot) + 2);
  const poses = [];
  // Mixed, with the dark ones mostly underneath.
  const turnOf = ({ seed, isVivid }) => seed + (isVivid ? 0.45 : 0);
  const shuffled = chips
    .map((_, index) => index)
    .sort((a, b) => turnOf(chips[a]) - turnOf(chips[b]));
  const ranks = new Float32Array(chips.length);
  shuffled.forEach((index, rank) => {
    const { seed } = chips[index];
    const throwX = (Math.random() + Math.random() + Math.random()) / 3;
    const x = Math.min(width, Math.max(0, width * (0.5 + (throwX - 0.5) * 1.4)));
    const from = Math.max(0, Math.floor((x - size * 0.4) / slot));
    const to = Math.min(ground.length - 1, Math.ceil((x + size * 0.4) / slot));
    let level = 0;
    for (let at = from; at <= to; at += 1) {
      level += ground[at] / (to - from + 1);
    }
    for (let at = from; at <= to; at += 1) {
      ground[at] = level + size * 0.3;
    }
    poses[index] = {
      x,
      y: height - level - size * 0.35,
      w: size,
      h: size * 1.15,
      r: (seed * 7919 - Math.floor(seed * 7919) - 0.5) * 2.2,
      o: 1,
    };
    ranks[index] = rank / chips.length;
  });
  // On a short screen the heap packs down rather than climb into the words.
  const peak = height - Math.min(...poses.map(({ y }) => y)) + size * 0.7;
  const packed = Math.min(1, (height - art.y) / peak);
  for (const pose of poses) {
    pose.y = height - (height - pose.y) * packed;
  }
  return still(poses, {
    duration: 1150,
    stagger: 0.45,
    path: "drop",
    turns: 2,
    order: (index) => ranks[index],
  });
}

/**
 * Twelve columns of bricks, one brick per color, hues in order from the ground up.
 * @param {Chip[]} chips @param {Stage} stage
 * @param {{ getWeight: (month: number) => number }} focus 1 for the month spoken of, less for the others.
 * @returns {Formation}
 */
export function formMonths(chips, { art }, { getWeight }) {
  const slot = art.w / 12;
  const counts = new Array(12).fill(0);
  const levels = chips.map(({ month }) => counts[month]++);
  const brick = Math.min(26, art.h / Math.max(...counts, 1));
  const gap = brick > 7 ? 1 : 0;
  return {
    duration: 1000,
    stagger: 0.55,
    turns: 1,
    order: (index) =>
      (chips[index].month + levels[index] / (counts[chips[index].month] || 1)) / 12.01,
    pose(index) {
      const { month } = chips[index];
      const weight = getWeight(month);
      return {
        x: art.x + slot * (month + 0.5),
        y: art.y + art.h - brick * (levels[index] + 0.5),
        w: slot * (0.72 + 0.16 * weight),
        h: brick - gap + (gap ? 0 : 0.5),
        r: 0,
        o: 0.5 + 0.5 * weight,
      };
    },
  };
}

/** A year whose months differ less than this in warmth is drawn as calm as it was. */
const CALM_RANGE = 0.05;

/**
 * The course of a stream that rises with warm colors and sinks with cool ones.
 * @param {Stage} stage @param {number[]} curve Warmth per month.
 */
export function getStream({ width, art }, curve) {
  const thick = art.h * 0.34;
  // Room for a name over the crest and one under the trough.
  const margin = 28 + thick / 2;
  const high = Math.max(...curve);
  const low = Math.min(...curve);
  const middle = (high + low) / 2;
  const reach = art.h / 2 - margin;
  const range = Math.max(high - low, CALM_RANGE);
  return {
    width,
    thick,
    /** The middle of the stream. @param {number} when 0 to 1 through the year. */
    getY(when) {
      const at = Math.min(11, Math.max(0, when * 12 - 0.5));
      const month = Math.floor(at);
      const share = 0.5 - 0.5 * Math.cos((at - month) * Math.PI);
      const from = curve[month];
      const warmth = from + ((curve[month + 1] ?? from) - from) * share;
      return art.y + art.h / 2 - ((warmth - middle) / range) * 2 * reach;
    },
  };
}

/**
 * The colors of the year in the order they were caught, from one edge of the
 * sheet to the other, the warm ones floating on the cool ones.
 * @param {Chip[]} chips @param {ReturnType<typeof getStream>} stream
 * @returns {Formation}
 */
export function formStream(chips, { width, thick, getY }) {
  const slots = Math.min(36, Math.max(6, Math.round(chips.length / 5)));
  const warmths = chips.map(({ color }) => getWarmth(color));
  /** @type {number[][]} */
  const caught = Array.from({ length: slots }, () => []);
  chips.forEach(({ when }, index) => {
    caught[Math.min(slots - 1, Math.floor(when * slots))].push(index);
  });
  const columns = caught.flatMap((members, slot) =>
    members.length > 0 ? [{ members, slot }] : [],
  );
  /** @type {Pose[]} */
  const poses = [];
  columns.forEach(({ members, slot }, position) => {
    // Days without a catch are covered by those around them: the stream has no hole.
    const before = columns[position - 1];
    const after = columns[position + 1];
    const left = before ? (before.slot + slot + 1) / 2 / slots : 0;
    const right = after ? (after.slot + slot + 1) / 2 / slots : 1;
    const when = (left + right) / 2;
    const h = thick / members.length;
    const top = getY(when) - thick / 2;
    members
      .sort((one, other) => warmths[other] - warmths[one])
      .forEach((index, level) => {
        poses[index] = {
          x: when * width,
          y: top + h * (level + 0.5),
          w: (right - left) * width - 1,
          h: h > 5 ? h - 1 : h + 0.5,
          r: 0,
          o: 1,
        };
      });
  });
  return still(poses, {
    duration: 1050,
    stagger: 0.45,
    turns: 1,
    order: (index) => poses[index].x / width,
  });
}

/**
 * Every chip falls into one point, and only the shades of one color come out
 * of it, as the seeds of a sunflower, closest shade first.
 * @param {Chip[]} chips @param {Stage} stage @param {RgbColor} color @param {number} distance In OKLab.
 * @returns {Formation}
 */
export function formBloom(chips, { art, width, height }, color, distance) {
  const goal = rgbToOklab(color.r, color.g, color.b);
  const near = chips
    .map(({ color: { r, g, b } }, index) => {
      const lab = rgbToOklab(r, g, b);
      return { index, gap: Math.hypot(lab.L - goal.L, lab.a - goal.a, lab.b - goal.b) };
    })
    .filter(({ gap }) => gap < distance)
    .sort((one, other) => one.gap - other.gap);
  const ranks = new Map(near.map(({ index }, rank) => [index, rank]));
  const center = { x: width / 2, y: Math.min(art.y + art.h / 2, height * 0.62) };
  // The outer petals reach past their own center.
  const radius = Math.min(width * 0.47, (center.y - art.y) * 0.9);
  const step = radius / Math.sqrt(near.length + 0.5);
  return {
    duration: 1350,
    stagger: 0.1,
    path: "gather",
    center,
    turns: 0,
    order: (index) => (ranks.get(index) ?? 0) / Math.max(1, near.length),
    pose(index, time) {
      const rank = ranks.get(index);
      if (rank === undefined) {
        return { ...AWAY, ...center };
      }
      const angle = rank * GOLDEN_ANGLE + time * 0.09;
      const reach = step * Math.sqrt(rank + 0.35);
      // It breathes from the heart outward.
      const breath = 1 + 0.05 * Math.sin(time * 1.6 - reach * 0.03);
      const size = Math.min(54, step * 1.28) * breath;
      return {
        x: center.x + Math.cos(angle) * reach * breath,
        y: center.y + Math.sin(angle) * reach * breath,
        w: size,
        h: size,
        r: angle,
        o: 1,
      };
    },
  };
}

/**
 * All blown off the sheet but one, which grows in the middle.
 * @param {Chip[]} chips @param {Stage} stage @param {RgbColor} color
 * @returns {Formation}
 */
export function formLoner(chips, { width, height, art }, color) {
  const loner = chips.findIndex((chip) => chip.color === color);
  const center = { x: width / 2, y: art.y + art.h / 2 };
  const far = Math.hypot(width, height) * 0.75;
  const poses = chips.map(({ seed }, index) => {
    if (index === loner) {
      return { ...center, w: 46, h: 46, r: Math.PI, o: 1 };
    }
    const angle = index * GOLDEN_ANGLE;
    return {
      x: center.x + Math.cos(angle) * far,
      y: center.y + Math.sin(angle) * far,
      w: 14,
      h: 14,
      r: seed * 9,
      o: 1,
    };
  });
  return still(poses, {
    duration: 1000,
    stagger: 0.12,
    turns: 0,
    order: (index) => (index === loner ? 0 : chips[index].seed),
  });
}

/**
 * Rings of color turning against each other behind a hand of prints.
 * @param {Chip[]} chips @param {Stage} stage
 * @returns {Formation}
 */
export function formHalo(chips, { width, art }) {
  const center = { x: width / 2, y: art.y + art.h * 0.53 };
  const actors = chips.flatMap((chip, index) => (chip.isVivid ? [index] : []));
  const rings = Math.min(5, Math.max(1, Math.round(actors.length / 60)));
  // It may run off the sides, not into the words above.
  const outer = Math.min(width * 0.74, art.h * 0.53 - 14);
  const inner = outer * 0.5;
  const spread = (outer - inner) / Math.max(1, rings - 1);
  // A ring alone goes around the prints, not behind them.
  const sizeOf = (ring) => (rings === 1 ? outer : inner + ring * spread);
  const total = Array.from({ length: rings }, (_, ring) => sizeOf(ring)).reduce((a, b) => a + b, 0);
  /** @type {Map<number, { radius: number, angle: number, way: number, w: number }>} */
  const seats = new Map();
  let taken = 0;
  for (let ring = 0; ring < rings; ring += 1) {
    const radius = sizeOf(ring);
    const count =
      ring === rings - 1 ? actors.length - taken : Math.round((radius / total) * actors.length);
    // Every ring holds the whole wheel: it takes one chip out of `rings`.
    for (let seat = 0; seat < count; seat += 1) {
      const index = actors[taken + seat];
      seats.set(index, {
        radius,
        angle: (seat / count) * TAU + ring,
        way: ring % 2 === 0 ? 1 : -1,
        w: Math.min(26, ((TAU * radius) / count) * 0.86),
      });
    }
    taken += count;
  }
  return {
    duration: 950,
    stagger: 0.3,
    turns: 2,
    order: (index) => chips[index].hue,
    pose(index, time) {
      const seat = seats.get(index);
      if (!seat) {
        return { ...AWAY, ...center };
      }
      const angle = seat.angle + seat.way * time * 0.12;
      return {
        x: center.x + Math.cos(angle) * seat.radius,
        y: center.y + Math.sin(angle) * seat.radius,
        w: seat.w,
        h: Math.min(26, spread * 0.62),
        r: angle + Math.PI / 2,
        o: 1,
      };
    },
  };
}

/**
 * A ribbon of color flowing across the sheet.
 * @param {Chip[]} chips @param {Stage} stage
 * @returns {Formation}
 */
export function formRibbon(chips, { width, art }) {
  const rows = Math.min(7, Math.max(2, Math.round(chips.length / 70)));
  const perRow = Math.ceil(chips.length / rows);
  const span = width * 1.24;
  const thick = Math.min(30, (art.h * 0.4) / rows);
  const middle = art.y + art.h * 0.5;
  return {
    duration: 950,
    stagger: 0.35,
    turns: 2,
    order: (index) => Math.floor(index / rows) / perRow,
    pose(index, time) {
      const along = Math.floor(index / rows) / perRow;
      const row = (index % rows) - (rows - 1) / 2;
      const phase = along * TAU * 1.15 - time * 0.7;
      const slope = Math.cos(phase) * ((art.h * 0.36 * TAU * 1.15) / span);
      return {
        x: along * span - width * 0.12,
        // It narrows where it turns, like a strip of paper seen edge on.
        y:
          middle +
          Math.sin(phase) * art.h * 0.17 +
          row * thick * (0.72 + 0.28 * Math.cos(phase * 0.5)),
        w: span / perRow + 1,
        h: thick * 0.94,
        r: Math.atan(slope),
        o: 1,
      };
    },
  };
}

/**
 * The palettes of a poster. Until its photo is printed, a palette beats like
 * the bars of an equalizer in the space left for it.
 * @param {Chip[]} chips
 * @param {{ palette: Palette, colors: RgbColor[], stripes: Box[], photo: number }[]} tiles In stage pixels, `photo` its height.
 * @param {(tile: number) => boolean} isPrinted
 * @returns {Formation}
 */
export function formPoster(chips, tiles, isPrinted) {
  const byPalette = new Map(tiles.map((tile, index) => [tile.palette, { tile, index }]));
  const seats = chips.map(({ palette, color }) => {
    const found = byPalette.get(palette);
    const stripe = found?.tile.stripes[found.tile.colors.indexOf(color)];
    return found && stripe ? { ...found, stripe } : null;
  });
  return {
    duration: 1050,
    stagger: 0.55,
    turns: 2,
    order: (index) => (seats[index]?.index ?? 0) / Math.max(1, tiles.length),
    pose(index, time) {
      const seat = seats[index];
      if (!seat) {
        return { ...AWAY, x: tiles[0]?.stripes[0].x ?? 0, y: tiles[0]?.stripes[0].y ?? 0 };
      }
      const { stripe, tile } = seat;
      const beat = isPrinted(seat.index)
        ? 0
        : Math.max(0, Math.sin(time * 5.2 - stripe.x * 0.045 - stripe.y * 0.02)) ** 2 * 0.62;
      const rise = tile.photo * beat;
      return {
        x: stripe.x + stripe.w / 2,
        y: stripe.y + (stripe.h - rise) / 2,
        w: stripe.w + 0.4,
        h: stripe.h + rise,
        r: 0,
        o: 1,
      };
    },
  };
}
