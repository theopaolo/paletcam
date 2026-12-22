import { getIntlLocale, t } from "../../i18n.js";
import { isPaletteFavorite } from "../collection/collection-filter.js";
import {
  downloadBlob,
  getPaletteViewerPreviewAsset,
  shareImageBlob,
} from "../collection/palette-preview-assets.js";
import { createPrintDressing, fitPrintDressing } from "../collection/print-dressing.js";
import { toRgbCss } from "../color-format.js";
import { oklchToRgb, rgbToOklch } from "../color-space-oklch.js";
import { reportAppError } from "../error-reporting.js";
import { loadImageElementAsset } from "../image-element-loader.js";
import { isIOSDevice } from "../platform.js";
import { detentFeedback } from "../ui-feedback.js";
import {
  formBloom,
  formHalo,
  formHeap,
  formLetters,
  formLoner,
  formMonths,
  formPoster,
  formRibbon,
  formStream,
  getBrightChips,
  getStream,
  sampleLetters,
} from "./recap-formations.js";
import { planPoster, renderRecapPoster } from "./recap-poster.js";
import { COLOR_FAMILY_DISTANCE, getSheetDye } from "./recap-stats.js";

/** @typedef {import("./recap-formations.js").Chip} Chip */
/** @typedef {import("./recap-formations.js").Stage} Stage */
/** @typedef {import("./recap-stage.js").Act} Act */
/** @typedef {NonNullable<ReturnType<typeof import("./recap-stats.js").buildYearRecap>>} YearRecap */

/**
 * One moment of the story: its words, and what the chips do behind them.
 * @typedef {object} RecapScene
 * @property {HTMLElement} element
 * @property {HTMLElement} art The room the words leave, which the act fills.
 * @property {string} ink
 * @property {(chips: Chip[], stage: Stage) => Act} direct
 * @property {number} textAt When the words come in, in ms after the move begins.
 * @property {(whenCalm: () => Promise<any>) => void} [prepare] Called once, a few scenes ahead.
 *   Printing a photo costs several frames: it waits for `whenCalm` before each one.
 * @property {() => void} [onEnter]
 * @property {(isRunning: boolean) => void} [onRun] The story runs or waits. Never called under reduced motion.
 * @property {(x: number, y: number) => boolean} [isPlayground] Where a tap plays with the chips rather than turn the page.
 * @property {() => void} [dispose]
 */

const FAN_SIZE = 5;

/** @param {string} tag @param {string} [className] @param {string} [text] */
function create(tag, className = "", text = "") {
  const element = document.createElement(tag);
  element.className = className;
  element.textContent = text;
  return element;
}

const isStill = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** @param {number} count @param {string} key */
const plural = (key, count) =>
  t(`${key}.${count === 1 ? "one" : "other"}`, { count: count.toLocaleString(getIntlLocale()) });

/** @param {Date} date @param {Intl.DateTimeFormatOptions} options */
const formatDate = (date, options) =>
  new Intl.DateTimeFormat(getIntlLocale(), options).format(date);

const capitalize = (text) => text.charAt(0).toUpperCase() + text.slice(1);

/** A sheet dyed in the plain color. @param {RgbColor} color */
function dyeFull(color) {
  const { sheet, ink, onInk } = getSheetDye(color);
  return { sheet: toRgbCss(sheet), ink: toRgbCss(ink), onInk: toRgbCss(onInk) };
}

/** A light sheet of the same hue, where every other color shows. @param {RgbColor} color */
function dyePale(color) {
  const { c, h } = rgbToOklch(color.r, color.g, color.b);
  const tone = (l, chroma) => {
    const [r, g, b] = oklchToRgb(l, Math.min(c, chroma), h);
    return toRgbCss({ r, g, b });
  };
  return { sheet: tone(0.92, 0.055), ink: tone(0.24, 0.07), onInk: tone(0.97, 0.02) };
}

/** Mirrors --color-surface-ink and --color-text-primary: the canvas takes no variable. */
const DARK = { sheet: "#111", ink: "#f0f0f0", onInk: "#111" };

/**
 * @param {string} name
 * @param {{ sheet: string, ink: string, onInk: string }} dye
 * @param {{ eyebrow?: string, title?: string, line?: string }} [heading]
 */
function createScene(name, dye, { eyebrow = "", title = "", line = "" } = {}) {
  const element = create("section", `recap-scene recap-scene--${name}`);
  element.style.setProperty("--ink", dye.ink);
  element.style.setProperty("--on-ink", dye.onInk);
  const heading = create("header", "recap-heading");
  const add = (tag, className, text) => {
    // Each line rises from behind its own edge.
    const row = create(tag, className);
    const inner = create("span", "", text);
    row.append(inner);
    heading.append(row);
    return inner;
  };
  const eyebrowText = eyebrow ? add("p", "recap-eyebrow", eyebrow) : null;
  const titleText = title ? add("h2", "recap-title", title) : null;
  const lineText = line ? add("p", "recap-line", line) : null;
  const art = create("div", "recap-art");
  element.append(heading, art);
  return { element, heading, art, eyebrowText, titleText, lineText, ink: dye.ink };
}

/**
 * Sets the figure of a line on drums, like the frame counter of a camera. Each
 * digit has its own slot, as wide as the digit it stops on, so the words around
 * it stay put while the drums turn.
 * @param {HTMLElement | null} line @param {number} total
 */
function setOnDrums(line, total) {
  const text = line?.textContent ?? "";
  const figure = total.toLocaleString(getIntlLocale());
  const at = text.indexOf(figure);
  if (!line || at < 0) {
    return;
  }
  let rank = 0;
  const slots = [...figure].map((character) => {
    if (!/\d/.test(character)) {
      return character;
    }
    // The further right, the further it turns.
    const stop = Number(character) + (rank > 0 ? 10 : 0);
    const slot = create("span", "recap-digit", character);
    const drum = create(
      "i",
      "",
      Array.from({ length: stop + 1 }, (_, digit) => digit % 10).join("\n"),
    );
    drum.style.setProperty("--stop", String(stop));
    drum.style.setProperty("--rank", String(rank));
    slot.append(drum);
    rank += 1;
    return slot;
  });
  line.parentElement?.setAttribute("aria-label", text);
  // A line of its own for the figure, or a busy year would break in the middle of it.
  const row = create("span", "recap-figure");
  row.append(...slots);
  const words = `${text.slice(0, at)}${text.slice(at + figure.length)}`.trim();
  line.replaceChildren(row, create("span", "recap-unit", words));
}

/** A catch as a print. @param {Palette | CommunityFeedItem} entry */
function createPrint(entry) {
  const print = create("span", "recap-print");
  const image = document.createElement("img");
  image.alt = "";
  print.append(image);
  const isRemote = "polaroidUrl" in entry;
  if (!isRemote) {
    print.classList.toggle("is-favorite", isPaletteFavorite(entry));
    print.append(createPrintDressing(entry.note));
  }
  const load = async () => {
    try {
      await loadImageElementAsset(
        image,
        isRemote ? { url: entry.polaroidUrl } : await getPaletteViewerPreviewAsset(entry),
      );
      fitPrintDressing(print, image);
    } catch {
      // A print that cannot load leaves the pile rather than lie there blank.
      print.remove();
    }
  };
  return { print, load };
}

/**
 * Prints the pictures one at a time between the moves.
 * @param {{ load: () => Promise<void> }[]} prints @param {() => Promise<any>} whenCalm
 */
async function loadPrints(prints, whenCalm) {
  for (const { load } of prints) {
    await whenCalm();
    await load();
  }
}

// ── the story, in order ──

/** @param {YearRecap} recap @returns {RecapScene} */
function createCoverScene(recap) {
  const year = String(recap.year);
  const scene = createScene("cover", DARK, { title: t("recap.year.title") });
  return {
    ...scene,
    textAt: 340,
    direct(chips, stage) {
      const { cells, size } = sampleLetters(
        [year.slice(0, 2), year.slice(2)],
        stage.art,
        getBrightChips(chips).length,
      );
      const { formation, extras } = formLetters(chips, cells, size);
      return {
        formation,
        sheet: DARK.sheet,
        // They come in as the last chips land.
        drawUnder(context, shown, time) {
          context.globalAlpha = Math.max(0, shown * 2 - 1);
          for (const { css, getPose } of extras) {
            const { x, y, w, h } = getPose(time);
            context.fillStyle = css;
            context.fillRect(x - w / 2, y - h / 2, w, h);
          }
        },
      };
    },
  };
}

/** @param {YearRecap} recap @returns {RecapScene} */
function createHeapScene(recap) {
  const dye = dyePale(recap.sheetColors.at(-1) ?? recap.main.color);
  const { length } = recap.palettes;
  const scene = createScene("heap", dye, {
    title: plural("recap.catches", length),
    line: plural("recap.colors", recap.colorCount),
  });
  setOnDrums(scene.titleText, length);
  setOnDrums(scene.lineText, recap.colorCount);
  /** @type {Stage | null} */
  let room = null;
  return {
    ...scene,
    textAt: 240,
    direct(chips, stage) {
      room = stage;
      return { formation: formHeap(chips, stage), sheet: dye.sheet, isResting: () => true };
    },
    isPlayground: (_, y) => Boolean(room && y > room.height * 0.58),
  };
}

/** @param {YearRecap} recap @returns {RecapScene} */
function createMonthsScene(recap) {
  const dye = dyePale(recap.sheetColors[1] ?? recap.main.color);
  const top = recap.topMonth.month;
  const scene = createScene("months", dye, {
    eyebrow: t("recap.months.eyebrow"),
    title: capitalize(formatDate(new Date(recap.year, top, 1), { month: "long" })),
    line: plural("recap.month.top", recap.topMonth.palettes.length),
  });
  /** Eased towards 1 for the busiest month, 0 for the others. */
  const weights = new Float32Array(12).fill(0);
  // Nothing to tap here: twelve targets across the sheet got in the way of turning the page.
  scene.art.append(
    ...recap.months.map(({ month }) => {
      const initial = create(
        "span",
        "recap-month",
        formatDate(new Date(recap.year, month, 1), { month: "narrow" }),
      );
      initial.classList.toggle("is-top", month === top);
      initial.setAttribute("aria-hidden", "true");
      return initial;
    }),
  );

  return {
    ...scene,
    textAt: 260,
    direct(chips, stage) {
      weights.fill(1);
      // The initials stand under the columns.
      const art = { ...stage.art, h: stage.art.h - 32 };
      let eased = 0;
      let isBuilt = false;
      return {
        sheet: dye.sheet,
        isResting: () => isBuilt,
        formation: formMonths(chips, { ...stage, art }, { getWeight: (month) => weights[month] }),
        drawUnder(_, shown, time) {
          // All alike while they are being built, then one steps forward.
          const share = 1 - Math.exp(-Math.min(0.05, Math.max(0, time - eased)) * 14);
          eased = time;
          for (let month = 0; month < 12; month += 1) {
            const goal = shown < 0.86 || month === top ? 1 : 0;
            weights[month] += (goal - weights[month]) * share;
          }
          isBuilt = shown >= 1 && weights.every((weight, at) => at === top || weight < 0.005);
        },
      };
    },
  };
}

/** Warmth around which a year is neither warm nor cool. */
const TEMPERATE = 0.01;

/** @param {YearRecap} recap @returns {RecapScene} */
function createTemperatureScene(recap) {
  const { mean, curve, warmest, coolest } = /** @type {NonNullable<YearRecap["temperature"]>} */ (
    recap.temperature
  );
  const dye = dyePale(recap.sheetColors[4] ?? recap.sheetColors[2] ?? recap.main.color);
  const nameOf = (month) => formatDate(new Date(recap.year, month, 1), { month: "long" });
  const mood = mean > TEMPERATE ? "warm" : mean < -TEMPERATE ? "cool" : "temperate";
  const scene = createScene("temperature", dye, {
    eyebrow: t("recap.temperature.eyebrow"),
    title: t(`recap.temperature.${mood}`),
    line: t("recap.temperature.line", { warmest: nameOf(warmest), coolest: nameOf(coolest) }),
  });
  const marks = [
    { month: warmest, side: -1 },
    { month: coolest, side: 1 },
  ].map(({ month, side }) => {
    const mark = create("span", "recap-mark", nameOf(month));
    // The line above says it already.
    mark.setAttribute("aria-hidden", "true");
    scene.art.append(mark);
    return { mark, month, side };
  });
  return {
    ...scene,
    textAt: 260,
    direct(chips, stage) {
      const { art } = stage;
      const stream = getStream(stage, curve);
      for (const { mark, month, side } of marks) {
        const when = (month + 0.5) / 12;
        const half = mark.offsetWidth / 2;
        const x = Math.min(art.w - half, Math.max(half, when * stage.width - art.x));
        mark.style.left = `${x}px`;
        mark.style.top = `${stream.getY(when) - art.y + side * (stream.thick / 2 + 18)}px`;
      }
      return { formation: formStream(chips, stream), sheet: dye.sheet, isResting: () => true };
    },
  };
}

/** @param {YearRecap} recap @param {string} name @returns {RecapScene} */
function createMainScene(recap, name) {
  const { color, palettes } = recap.main;
  const dye = dyeFull(color);
  const scene = createScene("main", dye, {
    eyebrow: t("recap.main.eyebrow"),
    title: name,
    line: plural("recap.main.line", palettes.length),
  });
  return {
    ...scene,
    textAt: 720,
    direct(chips, stage) {
      const formation = formBloom(chips, stage, color, COLOR_FAMILY_DISTANCE);
      const { x, y } = /** @type {{ x: number, y: number }} */ (formation.center);
      return { formation, sheet: dye.sheet, flood: { x, y, charge: 0.2, from: 0.42, to: 0.72 } };
    },
  };
}

/** @param {YearRecap} recap @param {string} name @returns {RecapScene} */
function createRarestScene(recap, name) {
  const { color, palette } = /** @type {NonNullable<YearRecap["rarest"]>} */ (recap.rarest);
  const dye = dyeFull(color);
  const scene = createScene("rarest", dye, {
    eyebrow: t("recap.rarest.eyebrow"),
    title: name,
    line: t("recap.rarest.line", {
      date: formatDate(new Date(palette.timestamp), { day: "numeric", month: "long" }),
    }),
  });
  const print = createPrint(palette);
  scene.art.append(print.print);
  return {
    ...scene,
    textAt: 620,
    prepare: (whenCalm) => void loadPrints([print], whenCalm),
    direct(chips, stage) {
      const { art, width } = stage;
      return {
        formation: formLoner(chips, stage, color),
        sheet: dye.sheet,
        isResting: () => true,
        flood: { x: width / 2, y: art.y + art.h / 2, from: 0.42, to: 0.86, isSquare: true },
      };
    },
  };
}

/** How long a print stays in front of the hand: all of them have been there when the page turns. */
const FRONT_MS = 1300;

/**
 * Prints held like a hand of cards. While the story runs, the front one goes to
 * the back by itself. A tap is left to the deck, to turn the page.
 * @param {(Palette | CommunityFeedItem)[]} entries
 */
function createFan(entries) {
  const fan = create("div", "recap-fan");
  const prints = entries.slice(0, FAN_SIZE).reverse().map(createPrint);
  fan.append(...prints.map(({ print }) => print));
  /** From the back to the front. Their order in the page never changes: moved, they would play their entrance again. */
  let hand = prints.map(({ print }) => print);
  const deal = () => {
    hand.forEach((card, index) => {
      card.style.setProperty("--i", String(index));
      card.style.setProperty("--spread", String(index - (hand.length - 1) / 2));
    });
  };
  // Prints that failed to load have left the fan.
  new MutationObserver(() => {
    hand = hand.filter((card) => card.isConnected || !fan.isConnected);
    deal();
  }).observe(fan, { childList: true });
  deal();

  const showNext = async () => {
    const front = hand.at(-1);
    const next = hand.at(-2);
    // Never a blank print in front.
    if (!front || !next?.querySelector("img")?.naturalWidth) {
      return;
    }
    const aside = { transform: "translate(92%, -8%) rotate(12deg)" };
    await front.animate([{ transform: "none" }, aside], {
      duration: 170,
      easing: "cubic-bezier(0.3, 0, 0.6, 1)",
    }).finished;
    hand = [front, ...hand.filter((card) => card !== front)];
    deal();
    front.animate([aside, { transform: "none" }], {
      duration: 260,
      easing: "cubic-bezier(0.2, 0.8, 0.2, 1)",
    });
  };

  /** An animation of nothing, for a clock that can be paused. */
  const clock = new Animation(new KeyframeEffect(fan, [], { duration: FRONT_MS }));
  clock.onfinish = () => {
    clock.play();
    void showNext().catch(() => {});
  };
  return {
    fan,
    // The one in front first.
    prepare: (whenCalm) => void loadPrints([...prints].reverse(), whenCalm),
    onEnter: () => clock.cancel(),
    onRun: (isRunning) => (isRunning ? clock.play() : clock.pause()),
    dispose: () => clock.cancel(),
  };
}

/** @param {YearRecap} recap @returns {RecapScene} */
function createFavoritesScene(recap) {
  const scene = createScene("favorites", DARK, {
    eyebrow: t("recap.favorites.eyebrow"),
    title: t("recap.favorites.title"),
    line: plural("recap.favorites.line", recap.favorites.length),
  });
  const { fan, ...hand } = createFan(recap.favorites);
  scene.art.append(fan);
  return {
    ...scene,
    ...hand,
    textAt: 240,
    direct: (chips, stage) => ({ formation: formHalo(chips, stage), sheet: DARK.sheet }),
  };
}

/**
 * @param {{ name: string, items: CommunityFeedItem[] }} catcher
 * @param {RgbColor} color
 * @returns {RecapScene}
 */
export function createCatcherScene({ name, items }, color) {
  const dye = dyePale(color);
  const scene = createScene("catcher", dye, {
    eyebrow: t("recap.catcher.eyebrow"),
    title: name,
    line: plural("recap.catcher.line", items.length),
  });
  const { fan, ...hand } = createFan(items);
  scene.art.append(fan);
  return {
    ...scene,
    ...hand,
    textAt: 240,
    direct: (chips, stage) => ({ formation: formRibbon(chips, stage), sheet: dye.sheet }),
  };
}

const SHARE_ICON =
  '<svg viewBox="0 0 256 256" aria-hidden="true"><path d="M212,200a36,36,0,1,1-69.85-12.25l-53-34.05a36,36,0,1,1,0-51.4l53-34a36.09,36.09,0,1,1,8.67,13.45l-53,34.05a36,36,0,0,1,0,24.5l53,34.05A36,36,0,0,1,212,200Z"></path></svg>';
const SAVE_ICON =
  '<svg viewBox="0 0 256 256" aria-hidden="true"><path d="M240,136v64a16,16,0,0,1-16,16H32a16,16,0,0,1-16-16V136a16,16,0,0,1,16-16H72a8,8,0,0,1,0,16H32v64H224V136H184a8,8,0,0,1,0-16h40A16,16,0,0,1,240,136Zm-117.66-2.34a8,8,0,0,0,11.32,0l48-48a8,8,0,0,0-11.32-11.32L136,108.69V24a8,8,0,0,0-16,0v84.69L85.66,74.34A8,8,0,0,0,74.34,85.66ZM200,168a12,12,0,1,0-12,12A12,12,0,0,0,200,168Z"></path></svg>';

/** Even when every photo is ready, they are printed over this many seconds. */
const PRINT_SECONDS = 1.1;
/** A photo rising out of its palette, in seconds. */
const RISE_SECONDS = 0.34;

/** Space around the paper for its shadow. */
const PAPER_ROOM = 60;

/** A blank sheet and its shadow, drawn once: a blur is slow to redo at every frame. */
function drawPaper(width, height) {
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(width) + PAPER_ROOM * 2;
  canvas.height = Math.ceil(height) + PAPER_ROOM * 2;
  const context = canvas.getContext("2d");
  if (context) {
    context.shadowColor = "rgb(0 0 0 / 26%)";
    context.shadowBlur = 40;
    context.shadowOffsetY = 14;
    context.fillStyle = "#fff";
    context.fillRect(PAPER_ROOM, PAPER_ROOM, Math.ceil(width), Math.ceil(height));
  }
  return canvas;
}

/**
 * The poster prints itself: the chips land as its palettes and beat like an
 * equalizer, and each photo rises out of its own once it is really drawn. No
 * loading message, the paper filling up is the progress. It is drawn ahead of
 * time: phones only open their share sheet right after a tap.
 * @param {{ period: string, palettes: Palette[], color: RgbColor }} options
 * @returns {RecapScene}
 */
export function createPosterScene({ period, palettes, color }) {
  const dye = dyePale(color);
  const scene = createScene("poster", dye);
  const { element, art } = scene;
  scene.heading.remove();
  const colorCount = palettes.reduce((total, palette) => total + palette.colors.length, 0);
  const tally = `${plural("recap.catches", palettes.length)}, ${plural("recap.colors", colorCount)}`;
  const plan = planPoster(palettes);

  const frame = create("div", "recap-paper");
  const image = document.createElement("img");
  image.alt = t("recap.poster.alt", { tally });
  frame.append(image);
  const status = create("p", "recap-status");
  status.setAttribute("role", "status");
  const actions = create("div", "recap-actions");
  art.append(frame, status, actions);
  element.dataset.state = "drawing";

  const createAction = (className, icon, label, run) => {
    const button = create("button", `recap-action ${className}`);
    button.innerHTML = icon;
    button.append(create("span", "", label));
    button.addEventListener("click", run);
    return button;
  };

  /** @type {Blob | null} */
  let blob = null;
  let source = "";
  let isDisposed = false;
  const filename = `colorcatchers-${period}.jpg`;
  const share = createAction("is-main", SHARE_ICON, t("recap.poster.share"), async () => {
    const result = blob ? await shareImageBlob(blob, filename, period) : { status: "error" };
    if (result.status === "unsupported" && blob) {
      await downloadBlob(blob, filename);
    } else if (result.status === "error") {
      status.textContent = t("collection.shareFailed");
    }
  });
  const save = createAction("", SAVE_ICON, t("recap.poster.save"), async () => {
    if (await downloadBlob(blob, filename)) {
      detentFeedback("density", true);
      status.textContent = t("recap.poster.saved");
    }
  });
  const canShare = typeof navigator.share === "function";
  // On iOS saving goes through the same share sheet, one button is enough.
  actions.append(...(canShare ? [share] : []), ...(canShare && isIOSDevice() ? [] : [save]));

  // ── the print run ──

  /** What is drawn of the poster so far, at the size of the screen. */
  const proof = document.createElement("canvas");
  /** The photos that have finished rising. */
  const pressed = document.createElement("canvas");
  proof.width = pressed.width = 900;
  proof.height = pressed.height = Math.round((900 * plan.height) / plan.width);
  const toProof = proof.width / plan.width;
  /** @param {CanvasRenderingContext2D | null} context @param {CanvasImageSource} from @param {number} scale @param {{x: number, y: number, w: number, h: number}} box */
  const copy = (context, from, scale, box) => {
    context?.drawImage(
      from,
      box.x * scale,
      box.y * scale,
      box.w * scale,
      box.h * scale,
      box.x * toProof,
      box.y * toProof,
      box.w * toProof,
      box.h * toProof,
    );
  };
  let drawn = -2;
  /** When each photo began to rise. @type {number[]} */
  const risenAt = [];
  let settled = 0;
  let landedAt = -1;
  let isDone = false;

  function finish() {
    if (isDone || !blob || !image.naturalWidth) {
      return;
    }
    isDone = true;
    element.dataset.state = "ready";
    detentFeedback("look");
  }

  async function draw(whenCalm) {
    element.dataset.state = "drawing";
    status.textContent = "";
    try {
      blob = await renderRecapPoster({
        period,
        palettes,
        tally,
        plan,
        whenCalm,
        onDrawn(canvas, tile) {
          const context = proof.getContext("2d");
          for (const box of tile < 0 ? [plan.head, plan.foot] : [plan.tiles[tile].box]) {
            copy(context, canvas, 1, box);
          }
          drawn = tile;
        },
      });
      source = URL.createObjectURL(blob);
      image.src = source;
      await image.decode();
      if (isDisposed) {
        URL.revokeObjectURL(source);
      }
    } catch (error) {
      if (isDisposed) {
        return;
      }
      reportAppError(error, { logMessage: "Failed to render a recap poster." });
      element.dataset.state = "failed";
      const retry = create("button", "recap-action", t("recap.poster.retry"));
      retry.addEventListener("click", () => void draw(whenCalm));
      status.replaceChildren(t("recap.poster.failed"), retry);
    }
  }

  return {
    ...scene,
    textAt: 0,
    prepare: (whenCalm) => void draw(whenCalm),
    onEnter() {
      // Prints again when it is come back to.
      if (!isDone) {
        risenAt.length = 0;
        settled = 0;
        landedAt = -1;
      }
    },
    direct(chips, stage) {
      const rect = frame.getBoundingClientRect();
      const paper = { x: rect.left, y: rect.top, w: rect.width, h: rect.height };
      const scale = paper.w / plan.width;
      const toStage = ({ x, y, w, h }) => ({
        x: paper.x + x * scale,
        y: paper.y + y * scale,
        w: w * scale,
        h: h * scale,
      });
      const tiles = plan.tiles.map(({ palette, colors, box, photo }) => ({
        palette,
        colors,
        photo: photo * scale,
        stripes: colors.map((_, index) =>
          toStage({
            x: box.x + (index * box.w) / colors.length,
            y: box.y + photo,
            w: box.w / colors.length,
            h: box.h - photo,
          }),
        ),
      }));
      const sheet = drawPaper(paper.w, paper.h);
      const formation = formPoster(chips, tiles, (tile) => risenAt[tile] !== undefined);
      return {
        formation: {
          ...formation,
          // The picture itself takes over once it is there.
          pose: (index, time) => ({ ...formation.pose(index, time), o: isDone ? 0 : 1 }),
        },
        sheet: dye.sheet,
        isResting: () => isDone,
        drawUnder(context, shown) {
          if (isDone && shown >= 1) {
            return;
          }
          const up = 1 - (1 - Math.min(1, Math.max(0, shown * 2.2 - 0.3))) ** 4;
          const y = paper.y + (1 - up) * stage.height * 0.9;
          context.drawImage(
            sheet,
            paper.x - PAPER_ROOM,
            y - PAPER_ROOM,
            paper.w + PAPER_ROOM * 2,
            paper.h + PAPER_ROOM * 2,
          );
          // Its edges, sharp at any resolution.
          context.fillStyle = "#fff";
          context.fillRect(paper.x, y, paper.w, paper.h);
        },
        drawOver(context, shown, time) {
          if (isDone || shown < 1) {
            return;
          }
          if (landedAt < 0) {
            landedAt = time;
          }
          const since = time - landedAt;
          const isQuick = isStill();
          // The name and the days are written across.
          if (drawn >= -1) {
            const width = plan.width * (isQuick ? 1 : 1 - (1 - Math.min(1, since / 0.5)) ** 3);
            for (const box of [plan.head, plan.foot]) {
              const part = { ...box, w: Math.max(1, width) };
              const to = toStage(part);
              context.drawImage(
                proof,
                part.x * toProof,
                part.y * toProof,
                part.w * toProof,
                part.h * toProof,
                to.x,
                to.y,
                to.w,
                to.h,
              );
            }
          }
          const due = isQuick ? plan.tiles.length : (since / PRINT_SECONDS) * plan.tiles.length;
          while (
            risenAt.length < plan.tiles.length &&
            risenAt.length <= drawn &&
            risenAt.length < due
          ) {
            const tile = risenAt.length;
            if (tile === 0 || plan.tiles[tile].box.y !== plan.tiles[tile - 1].box.y) {
              detentFeedback("analyze");
            }
            risenAt.push(time);
          }
          if (settled > 0) {
            context.drawImage(pressed, paper.x, paper.y, paper.w, paper.h);
          }
          for (let tile = settled; tile < risenAt.length; tile += 1) {
            const { box, photo } = plan.tiles[tile];
            const at = isQuick ? 1 : Math.min(1, (time - risenAt[tile]) / RISE_SECONDS);
            if (at >= 1 && tile === settled) {
              copy(pressed.getContext("2d"), proof, toProof, box);
              settled += 1;
            }
            const risen = photo * (1 - (1 - at) ** 3);
            const show = (from, to) => {
              const target = toStage({ ...box, y: to, h: from.h });
              context.drawImage(
                proof,
                box.x * toProof,
                from.y * toProof,
                box.w * toProof,
                from.h * toProof,
                target.x,
                target.y,
                target.w,
                target.h,
              );
            };
            if (risen > 1) {
              // Its top edge leads, like a print pulled out of a sleeve.
              show({ y: box.y, h: risen }, box.y + photo - risen);
            }
            show({ y: box.y + photo, h: box.h - photo }, box.y + photo);
          }
          if (settled === plan.tiles.length) {
            finish();
          }
        },
      };
    },
    dispose() {
      isDisposed = true;
      URL.revokeObjectURL(source);
      // Safari keeps the pixels of a dropped canvas for a while.
      proof.width = 0;
      pressed.width = 0;
    },
  };
}

/**
 * How many, when, how warm, which one, the odd one out, the ones kept, and all of it on
 * a page.
 * @param {YearRecap} recap
 * @param {{ main: string, rarest: string }} names Of the two colors called by name.
 * @returns {RecapScene[]} the poster last
 */
export function createYearScenes(recap, names) {
  return [
    createCoverScene(recap),
    createHeapScene(recap),
    createMonthsScene(recap),
    ...(recap.temperature ? [createTemperatureScene(recap)] : []),
    createMainScene(recap, names.main),
    ...(recap.rarest ? [createRarestScene(recap, names.rarest)] : []),
    ...(recap.favorites.length > 0 ? [createFavoritesScene(recap)] : []),
    createPosterScene({
      period: String(recap.year),
      palettes: recap.palettes,
      color: recap.main.color,
    }),
  ];
}
