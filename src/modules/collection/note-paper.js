import { getIntlLocale } from "../../i18n.js";
import { toRgbCss } from "../color-format.js";
import { contrastRatio, oklchToRgb, relativeLuminance, rgbToOklch } from "../color-space-oklch.js";
import { getPaletteKeyColor } from "./spectrum.js";

/** @param {number} l @param {number} c @param {number} h */
function toColor(l, c, h) {
  const [r, g, b] = oklchToRgb(l, c, h);
  return { css: toRgbCss({ r, g, b }), luminance: relativeLuminance(r, g, b) };
}

/**
 * The slip of paper a note is written on, dyed with the strongest color of its
 * catch: one hue at three depths, so every catch gets a clean pastel and an ink
 * that reads on it. Worked out here rather than in CSS because the canvas
 * export paints it too.
 * @param {Palette} palette
 */
export function getNotePaper(palette) {
  const { color } = getPaletteKeyColor(palette);
  const { l, c, h } = rgbToOklch(color.r, color.g, color.b);
  const paper = toColor(0.94, Math.min(c * 0.4, 0.045), h);
  const ink = toColor(0.27, Math.min(c * 0.5, 0.06), h);
  // Kept off the paper's own lightness, or a pale key color hides the caret.
  const accent = toColor(Math.min(Math.max(l, 0.45), 0.7), c, h);
  const contrastOnAccent = (tone) => contrastRatio(tone.luminance, accent.luminance);
  return {
    paper: paper.css,
    ink: ink.css,
    accent: accent.css,
    onAccent: (contrastOnAccent(ink) > contrastOnAccent(paper) ? ink : paper).css,
  };
}

/** @param {HTMLElement} element @param {Palette} palette */
export function applyNotePaper(element, palette) {
  const { paper, ink, accent, onAccent } = getNotePaper(palette);
  element.style.setProperty("--note-paper", paper);
  element.style.setProperty("--note-ink", ink);
  element.style.setProperty("--note-accent", accent);
  element.style.setProperty("--note-on-accent", onAccent);
}

/**
 * @param {string} timestamp
 * @param {Intl.DateTimeFormatOptions} [options] "14 septembre 2026" by default.
 */
export function formatNoteDate(timestamp, options = { dateStyle: "long" }) {
  const date = new Date(timestamp);
  return Number.isNaN(date.getTime())
    ? ""
    : new Intl.DateTimeFormat(getIntlLocale(), options).format(date);
}
