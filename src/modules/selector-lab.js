/**
 * Selector rules under test on preprod: how much of the frame a black needs
 * to take a stripe, whether that rule also covers dark tinted colors, and how
 * a pinned color keeps live stripes away. The choice is stored per device.
 * The switches render only in debug builds (see config-panel.js) and the
 * overrides apply only there, so production always runs the selector's own
 * defaults.
 */

const STORAGE_KEY = "paletcam:selector-lab:v1";

export const SELECTOR_LAB_OPTIONS = Object.freeze({
  /* Share of the frame, in percent, the dark band must hold. */
  black: Object.freeze(["5", "20", "35", "50", "70", "100"]),
  /* "neutral": only near-blacks count. "all": dark tinted colors too. */
  darks: Object.freeze(["neutral", "all"]),
  /* "off": pins are laid over the palette. "radius": no live pick close to a
     pin. "hue": that, and no live pick in the pin's hue family. */
  pins: Object.freeze(["off", "radius", "hue"]),
});

/* What hybrid-selector.js does with no override. */
const DEFAULT_SELECTOR_LAB = Object.freeze({ black: "35", darks: "neutral", pins: "hue" });

/** @typedef {{ black: string, darks: string, pins: string }} SelectorLab */

/** @param {Partial<SelectorLab> | null | undefined} candidate @returns {SelectorLab} */
function normalize(candidate) {
  const pick = (key) =>
    SELECTOR_LAB_OPTIONS[key].includes(candidate?.[key] ?? "")
      ? /** @type {string} */ (candidate?.[key])
      : DEFAULT_SELECTOR_LAB[key];
  return { black: pick("black"), darks: pick("darks"), pins: pick("pins") };
}

function load() {
  try {
    return normalize(JSON.parse(globalThis.localStorage?.getItem(STORAGE_KEY) ?? "null"));
  } catch {
    return { ...DEFAULT_SELECTOR_LAB };
  }
}

// Unit tests load this module without the build's defines.
const isDebugBuild = typeof __PALETCAM_DEBUG_TOOLS__ !== "undefined" && __PALETCAM_DEBUG_TOOLS__;

let current = isDebugBuild ? load() : { ...DEFAULT_SELECTOR_LAB };
/** @type {Set<(lab: SelectorLab) => void>} */
const listeners = new Set();

/** @returns {SelectorLab} */
export function getSelectorLab() {
  return current;
}

/** @param {Partial<SelectorLab>} patch */
export function setSelectorLab(patch) {
  current = normalize({ ...current, ...patch });
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify(current));
  } catch {
    /* private mode or full storage: the choice lasts for this session only */
  }
  for (const listener of listeners) {
    listener(current);
  }
}

/** @param {(lab: SelectorLab) => void} listener @returns {() => void} */
export function subscribeSelectorLab(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * The lab's picks as selector params. A pick equal to the default sends
 * nothing, so the selector keeps its per-policy values (the Neutrals look has
 * its own low black floor).
 * @returns {{ darkMassFloor?: number, darkGuardScope?: string, pinBlock?: string }}
 */
export function getSelectorLabOverrides() {
  return {
    ...(current.black === DEFAULT_SELECTOR_LAB.black
      ? {}
      : { darkMassFloor: Number(current.black) / 100 }),
    ...(current.darks === DEFAULT_SELECTOR_LAB.darks ? {} : { darkGuardScope: current.darks }),
    ...(current.pins === DEFAULT_SELECTOR_LAB.pins ? {} : { pinBlock: current.pins }),
  };
}
