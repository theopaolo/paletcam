/**
 * Shared low-level color math for the extraction and scoring pipeline.
 *
 * Pure functions with no imports, so any color module can depend on this
 * without risking a circular import.
 */

/**
 * sRGB 0-255 channel -> linear-light 0-1.
 * @param {number} channel  0-255
 * @returns {number} 0-1
 */
export function srgbToLinear(channel) {
  const value = channel / 255;
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

/**
 * RGB (0-255) -> HSL with h in [0, 360), s and l in [0, 1].
 * @param {number} r  0-255
 * @param {number} g  0-255
 * @param {number} b  0-255
 * @returns {{ h: number, s: number, l: number }}
 */
export function rgbToHsl(r, g, b) {
  const rNorm = r / 255;
  const gNorm = g / 255;
  const bNorm = b / 255;
  const max = Math.max(rNorm, gNorm, bNorm);
  const min = Math.min(rNorm, gNorm, bNorm);
  const l = (max + min) / 2;
  let h = 0;
  let s = 0;

  if (min !== max) {
    const delta = max - min;
    s = delta / (1 - Math.abs(2 * l - 1));

    if (max === rNorm) h = ((gNorm - bNorm) / delta) % 6;
    else if (max === gNorm) h = (bNorm - rNorm) / delta + 2;
    else h = (rNorm - gNorm) / delta + 4;

    h *= 60;
    if (h < 0) h += 360;
  }

  return { h, s, l };
}

/**
 * Squared Euclidean distance between two { r, g, b } colors.
 * @param {{ r: number, g: number, b: number }} first
 * @param {{ r: number, g: number, b: number }} second
 * @returns {number}
 */
export function rgbDistanceSquared(first, second) {
  const deltaR = first.r - second.r;
  const deltaG = first.g - second.g;
  const deltaB = first.b - second.b;

  return deltaR * deltaR + deltaG * deltaG + deltaB * deltaB;
}

/**
 * Euclidean distance between two { r, g, b } colors.
 * @param {{ r: number, g: number, b: number }} first
 * @param {{ r: number, g: number, b: number }} second
 * @returns {number}
 */
export function rgbDistance(first, second) {
  return Math.sqrt(rgbDistanceSquared(first, second));
}

/**
 * Nearest candidate to a color by RGB distance.
 * @param {{ r: number, g: number, b: number }} color
 * @param {Array<{ r: number, g: number, b: number }>} candidates
 * @returns {{ color: object, index: number, distanceSquared: number } | null}
 *   null when candidates is empty
 */
export function findNearestColor(color, candidates) {
  if (!Array.isArray(candidates) || candidates.length === 0) {
    return null;
  }

  let bestIndex = 0;
  let bestDistanceSquared = rgbDistanceSquared(color, candidates[0]);
  for (let i = 1; i < candidates.length; i += 1) {
    const distanceSquared = rgbDistanceSquared(color, candidates[i]);
    if (distanceSquared < bestDistanceSquared) {
      bestDistanceSquared = distanceSquared;
      bestIndex = i;
    }
  }

  return { color: candidates[bestIndex], index: bestIndex, distanceSquared: bestDistanceSquared };
}

/** Past this RGB distance a pixel is another color, however far it is. */
const OTHER_COLOR_DISTANCE = 48;

/**
 * The pixel of a small patch with the most others close to it. Unlike an
 * average it is a color really in the frame. Distances are capped, or a patch
 * across an edge would give the blurred pixels between its two sides, which
 * are the closest to everything, instead of the larger side.
 * @param {Uint8ClampedArray} pixels RGBA pixels of the patch
 * @returns {{ r: number, g: number, b: number } | null} null for an empty patch
 */
export function pickTypicalColor(pixels) {
  // ponytail: every pixel against every other, fine for the 81 of a tap patch.
  let best = null;
  let bestTotal = Number.POSITIVE_INFINITY;
  for (let i = 0; i + 3 < pixels.length; i += 4) {
    const color = { r: pixels[i], g: pixels[i + 1], b: pixels[i + 2] };
    let total = 0;
    for (let j = 0; j + 3 < pixels.length; j += 4) {
      total += Math.min(
        OTHER_COLOR_DISTANCE,
        Math.hypot(color.r - pixels[j], color.g - pixels[j + 1], color.b - pixels[j + 2]),
      );
    }
    if (total < bestTotal) {
      bestTotal = total;
      best = color;
    }
  }
  return best;
}

/**
 * Black or white ink for a label sitting on a swatch of the given color
 * (BT.709 luma on gamma-encoded channels; shared by the origin badges and
 * the swatch lock hints so their numbering reads identically).
 * @param {{ r: number, g: number, b: number }} color
 * @returns {"#000" | "#fff"}
 */
export function getContrastInkColor(color) {
  const luma = 0.2126 * color.r + 0.7152 * color.g + 0.0722 * color.b;
  return luma > 150 ? "#000" : "#fff";
}
