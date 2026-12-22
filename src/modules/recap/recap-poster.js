import { getAppSettings } from "../../app-settings.js";
import { getIntlLocale } from "../../i18n.js";
import { pickDayColors } from "../collection/calendar.js";
import { getPaletteDayKey } from "../collection/grouping.js";
import {
  getPaletteGalleryPreviewAsset,
  getPaletteViewerPreviewAsset,
  renderHighQualityPalettePolaroidBlob,
} from "../collection/palette-preview-assets.js";
import {
  getPolaroidPhotoCrop,
  hasPaletteMasterPhoto,
} from "../collection/palette-polaroid-renderer.js";
import { orderPalettesBySpectrum } from "../collection/spectrum.js";
import { toRgbCss } from "../color-format.js";
import { loadImageElementAsset } from "../image-element-loader.js";

/** 4:5, an 8 x 10 inch print at 270 dpi and the tallest post most feeds show whole. */
const WIDTH = 2160;
const HEIGHT = 2700;
const MARGIN = 128;
const STRIP = { top: 316, height: 72 };
const WALL = { top: 412, height: 2070 };
const WALL_WIDTH = WIDTH - MARGIN * 2;
const FOOT_BASELINE = 2592;
/** Width over height a tile aims for: a photo a little wide, its palette under it. */
const TILE_RATIO = 0.89;
/** Share of a tile its palette takes. */
const PALETTE_SHARE = 0.28;
const FAVORITE_WEIGHT = 1.7;
/** Above this a photo is a speck and a phone spends too long loading them. */
const MAX_TILES = 240;
/* Widths of the stored pictures, see palette-preview-persistence.js. */
const GALLERY_PREVIEW_WIDTH = 480;
const VIEWER_PREVIEW_WIDTH = 1080;
/* Mirrors of --color-polaroid-shell-light and --color-surface-ink. */
const PAPER = "#fff";
const INK = "#111";
const EMPTY_DAY = "rgb(0 0 0 / 7%)";

/**
 * Lays catches in full rows, whatever their number: no hole, no short last row.
 * @param {number[]} weights How wide each tile is next to its neighbours.
 * @param {number} width
 * @param {number} height
 * @returns {{x: number, y: number, width: number, height: number}[]} in the order
 *   of the weights. Every other row runs right to left, so neighbours in the
 *   list stay neighbours on the wall.
 */
export function layoutWall(weights, width, height) {
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  const wantedRows = Math.max(
    1,
    Math.round(height / Math.sqrt((width * height) / (TILE_RATIO * total))),
  );
  /** @type {number[][]} */
  const rows = Array.from({ length: wantedRows }, () => []);
  let laid = 0;
  weights.forEach((weight, index) => {
    rows[Math.min(wantedRows - 1, Math.floor(((laid + weight / 2) / total) * wantedRows))].push(
      index,
    );
    laid += weight;
  });

  const filled = rows.filter((row) => row.length > 0);
  const rowHeight = height / filled.length;
  /** @type {{x: number, y: number, width: number, height: number}[]} */
  const tiles = [];
  filled.forEach((row, rowIndex) => {
    const rowWeight = row.reduce((sum, index) => sum + weights[index], 0);
    let x = 0;
    for (const index of rowIndex % 2 === 0 ? row : [...row].reverse()) {
      const tileWidth = (weights[index] / rowWeight) * width;
      tiles[index] = { x, y: rowIndex * rowHeight, width: tileWidth, height: rowHeight };
      x += tileWidth;
    }
  });
  return tiles;
}

/** Fills whole pixels, so neighbours share an edge without a seam. */
function fillBox(context, color, x, y, width, height) {
  const left = Math.round(x);
  const top = Math.round(y);
  context.fillStyle = color;
  context.fillRect(left, top, Math.round(x + width) - left, Math.round(y + height) - top);
}

/**
 * The photo of a catch, cut out of its stored polaroid.
 * @param {CanvasRenderingContext2D} context @param {Palette} palette
 */
async function drawPhoto(context, palette, x, y, width, height) {
  const image = new Image();
  // The picture this tile needs, before it is cut to the tile's proportions.
  const needed = Math.max(width, height * (4 / 3));
  /** @type {{ blob?: Blob | null }} */
  let asset;
  if (needed <= GALLERY_PREVIEW_WIDTH * 1.2) {
    asset = await getPaletteGalleryPreviewAsset(palette);
  } else if (needed <= VIEWER_PREVIEW_WIDTH * 1.2) {
    asset = await getPaletteViewerPreviewAsset(palette);
  } else {
    asset = { blob: await renderHighQualityPalettePolaroidBlob(palette) };
  }
  await loadImageElementAsset(image, asset);

  const { scale, top } = getPolaroidPhotoCrop(image.naturalWidth, image.naturalHeight);
  const photoHeight = image.naturalHeight / scale;
  const frame = photoHeight * top;
  const photoWidth = image.naturalWidth - frame * 2;
  const cut = Math.min(photoWidth / width, photoHeight / height);
  const left = Math.round(x);
  const upper = Math.round(y);
  context.drawImage(
    image,
    frame + (photoWidth - width * cut) / 2,
    frame + (photoHeight - height * cut) / 2,
    width * cut,
    height * cut,
    left,
    upper,
    Math.round(x + width) - left,
    Math.round(y + height) - upper,
  );
}

/**
 * @typedef {object} PosterTile One catch on the poster, in poster pixels.
 * @property {Palette} palette
 * @property {RgbColor[]} colors In the order of the stripes.
 * @property {{ x: number, y: number, w: number, h: number }} box
 * @property {number} photo Height of the photo at the top of the box, 0 without one.
 */

/** @param {CanvasRenderingContext2D} context @param {PosterTile} tile */
async function drawTile(context, { palette, colors, box, photo }) {
  const stripe = box.w / colors.length;
  // Under the photo too: a picture that fails to load leaves its colors.
  colors.forEach((color, index) => {
    fillBox(context, toRgbCss(color), box.x + index * stripe, box.y, stripe, box.h);
  });
  if (photo > 0) {
    await drawPhoto(context, palette, box.x, box.y, box.w, photo).catch(() => {});
  }
}

/** Keeps favourites and an even share of the others along the hue wheel. */
function thinOut(entries) {
  if (entries.length <= MAX_TILES) {
    return entries;
  }
  const step = entries.length / MAX_TILES;
  return Array.from({ length: MAX_TILES }, (_, index) => {
    const slice = entries.slice(Math.floor(index * step), Math.floor((index + 1) * step));
    return slice.find(({ palette }) => palette.favoritedAt) ?? slice[0];
  });
}

/** One tick per day, in the colors caught that day. @param {Date[]} days */
function drawDays(context, days, palettes) {
  /** @type {Map<string, Palette[]>} */
  const byDay = new Map();
  for (const palette of palettes) {
    const key = getPaletteDayKey(palette);
    byDay.set(key, [...(byDay.get(key) ?? []), palette]);
  }
  const slot = WALL_WIDTH / days.length;
  const gap = Math.min(8, slot * 0.25);
  days.forEach((day, index) => {
    const x = MARGIN + index * slot + (index / (days.length - 1)) * gap;
    const caught = byDay.get(getPaletteDayKey(/** @type {any} */ ({ timestamp: day })));
    if (!caught) {
      fillBox(context, EMPTY_DAY, x, STRIP.top, slot - gap, STRIP.height);
      return;
    }
    const colors = pickDayColors(caught);
    colors.forEach((color, row) => {
      const height = STRIP.height / colors.length;
      fillBox(context, toRgbCss(color), x, STRIP.top + row * height, slot - gap, height);
    });
  });
}

function getDays(year, month) {
  const isYear = month === null;
  const start = new Date(year, month ?? 0, 1);
  const end = isYear ? new Date(year + 1, 0, 1) : new Date(year, month + 1, 1);
  const days = [];
  for (const day = start; day < end; day.setDate(day.getDate() + 1)) {
    days.push(new Date(day));
  }
  return days;
}

/**
 * Where everything goes on the poster of some catches, known before it is drawn.
 * @param {Palette[]} palettes
 */
export function planPoster(palettes) {
  const entries = thinOut(orderPalettesBySpectrum(palettes));
  const boxes = layoutWall(
    entries.map(({ palette }) => (palette.favoritedAt ? FAVORITE_WEIGHT : 1)),
    WALL_WIDTH,
    WALL.height,
  );
  return {
    width: WIDTH,
    height: HEIGHT,
    /** The name and the days, above the wall. */
    head: { x: 0, y: 0, w: WIDTH, h: WALL.top },
    foot: { x: 0, y: WALL.top + WALL.height, w: WIDTH, h: HEIGHT - WALL.top - WALL.height },
    tiles: entries.map(({ palette, colors }, index) => {
      const { x, y, width, height } = boxes[index];
      /** @type {PosterTile} */
      const tile = {
        palette,
        colors,
        box: { x: MARGIN + x, y: WALL.top + y, w: width, h: height },
        photo: hasPaletteMasterPhoto(palette) ? height * (1 - PALETTE_SHARE) : 0,
      };
      return tile;
    }),
  };
}

/**
 * The poster of a month or a year: its name, a tick per day, and every catch
 * around the hue wheel, photo and palette, favourites wider.
 * @param {object} options
 * @param {string} options.period "2026-09" or "2026"
 * @param {Palette[]} options.palettes The catches of that period.
 * @param {string} options.tally "16 captures, 62 couleurs"
 * @param {ReturnType<typeof planPoster>} options.plan
 * @param {() => Promise<void>} [options.whenCalm] Waited for before each photo, so drawing keeps clear of motion.
 * @param {(canvas: HTMLCanvasElement, tile: number) => void} [options.onDrawn] After the words (-1), then after each tile.
 * @returns {Promise<Blob>}
 */
export async function renderRecapPoster({ period, palettes, tally, plan, whenCalm, onDrawn }) {
  const [year, month] = period.split("-").map(Number);
  await Promise.allSettled(
    ["400", "600"].map((weight) => document.fonts.load(`${weight} 80px SNPro`)),
  );

  await whenCalm?.();

  const canvas = document.createElement("canvas");
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const context = canvas.getContext("2d");
  if (!context) {
    throw new Error("Canvas is unavailable.");
  }
  context.fillStyle = PAPER;
  context.fillRect(0, 0, WIDTH, HEIGHT);
  context.imageSmoothingQuality = "high";

  const write = (text, font, align, baseline) => {
    context.font = `${font} SNPro, sans-serif`;
    context.textAlign = align;
    context.fillStyle = INK;
    context.fillText(text, align === "left" ? MARGIN : WIDTH - MARGIN, baseline);
  };
  if (month) {
    const name = new Intl.DateTimeFormat(getIntlLocale(), { month: "long" }).format(
      new Date(year, month - 1, 1),
    );
    write(name.charAt(0).toUpperCase() + name.slice(1), "600 192px", "left", 256);
    write(String(year), "400 72px", "right", 256);
  } else {
    write(String(year), "600 192px", "left", 256);
  }
  write(tally, "400 44px", "left", FOOT_BASELINE);
  write(getAppSettings().polaroidFooterLabel, "600 44px", "right", FOOT_BASELINE);

  drawDays(context, getDays(year, month ? month - 1 : null), palettes);

  onDrawn?.(canvas, -1);

  // One at a time: a year of decoded photos does not fit in a phone's memory.
  for (const [index, tile] of plan.tiles.entries()) {
    await whenCalm?.();
    await drawTile(context, tile);
    onDrawn?.(canvas, index);
  }

  await whenCalm?.();
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.92));
  // Safari keeps the pixels of a dropped canvas for a while.
  canvas.width = 0;
  if (!(blob instanceof Blob)) {
    throw new Error("Unable to encode the poster.");
  }
  return blob;
}
