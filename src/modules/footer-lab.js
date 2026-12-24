/**
 * The footer accepted after the preprod tests: flat iris, the count as a
 * sideways drum in the tray, the drums panel, the prism look. The switches
 * that picked between variants are gone.
 *
 * ponytail: the variants not picked here still ship (count-controls-ui.js,
 * tune-panels.js, iris-shutter.js, footer-controls.css). Delete them, then
 * inline these four values, when nobody wants to compare them again.
 */
const FOOTER = Object.freeze({
  shutter: "flat",
  count: "tray",
  panel: "drums",
  look: "prism",
});

/** @typedef {{ shutter: string, count: string, panel: string, look: string }} FooterLab */

/** @returns {FooterLab} */
export function getFooterLab() {
  return FOOTER;
}
