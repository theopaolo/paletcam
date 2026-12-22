import { getIntlLocale, t } from "../../i18n.js";
import { isPaletteFavorite } from "../collection/collection-filter.js";
import { getNotePaper } from "../collection/note-paper.js";
import {
  downloadBlob,
  getPaletteViewerPreviewAsset,
  shareImageBlob,
} from "../collection/palette-preview-assets.js";
import { hasPaletteMasterPhoto } from "../collection/palette-polaroid-renderer.js";
import { createPrintDressing, fitPrintDressing } from "../collection/print-dressing.js";
import { orderPalettesBySpectrum } from "../collection/spectrum.js";
import { toRgbCss } from "../color-format.js";
import { reportAppError } from "../error-reporting.js";
import { loadImageElementAsset } from "../image-element-loader.js";
import { isIOSDevice } from "../platform.js";
import { detentFeedback } from "../ui-feedback.js";
import { renderRecapPoster } from "./recap-poster.js";
import { getSheetDye } from "./recap-stats.js";

/** @typedef {import("./recap-deck.js").RecapSheet} RecapSheet */
/** @typedef {NonNullable<ReturnType<typeof import("./recap-stats.js").buildYearRecap>>} YearRecap */

const FAN_SIZE = 6;
const HEAP_SIZE = 90;

/** @param {string} tag @param {string} [className] @param {string} [text] */
function create(tag, className = "", text = "") {
  const element = document.createElement(tag);
  element.className = className;
  element.textContent = text;
  return element;
}

const between = (low, high) => low + Math.random() * (high - low);

/** @param {number} count @param {string} key */
const plural = (key, count) =>
  t(`${key}.${count === 1 ? "one" : "other"}`, { count: count.toLocaleString(getIntlLocale()) });

/** Equal bands of color as gradient stops. @param {RgbColor[]} colors */
function toStops(colors) {
  return colors
    .map(
      (color, index) =>
        `${toRgbCss(color)} ${(index / colors.length) * 100}% ${((index + 1) / colors.length) * 100}%`,
    )
    .join(", ");
}

/** The key colors of some catches around the hue wheel, thinned to `limit`. */
function getSpectrum(palettes, limit) {
  const colors = orderPalettesBySpectrum(palettes).map(({ color }) => color);
  const step = Math.max(1, colors.length / limit);
  return Array.from(
    { length: Math.min(limit, colors.length) },
    (_, index) => colors[Math.floor(index * step)],
  );
}

/**
 * @param {string} name
 * @param {{ sheet: string, ink: string, onInk: string }} dye
 * @param {{ eyebrow?: string, title?: string, line?: string }} [heading]
 */
function createSheet(name, dye, { eyebrow = "", title = "", line = "" } = {}) {
  const element = create("section", `recap-sheet recap-sheet--${name}`);
  element.style.setProperty("--sheet", dye.sheet);
  element.style.setProperty("--ink", dye.ink);
  element.style.setProperty("--on-ink", dye.onInk);
  const heading = create("header", "recap-heading");
  const titleElement = create("h2", "recap-title", title);
  const lineElement = create("p", "recap-line", line);
  if (eyebrow) {
    heading.append(create("p", "recap-eyebrow", eyebrow));
  }
  heading.append(titleElement, lineElement);
  const art = create("div", "recap-art");
  element.append(heading, art);
  return { element, heading, art, titleElement, lineElement };
}

/** A sheet dyed in the plain color. @param {RgbColor} color */
function dyeFull(color) {
  const { sheet, ink, onInk } = getSheetDye(color);
  return { sheet: toRgbCss(sheet), ink: toRgbCss(ink), onInk: toRgbCss(onInk) };
}

/** A pale sheet, where every other color shows. @param {RgbColor} color */
function dyePale(color) {
  const { paper, ink } = getNotePaper(/** @type {any} */ ({ colors: [color] }));
  return { sheet: paper, ink, onInk: paper };
}

const DARK = {
  sheet: "var(--color-surface-ink)",
  ink: "var(--color-text-primary)",
  onInk: "var(--color-surface-ink)",
};

/**
 * A catch as a print. Its picture loads when the deck gets close.
 * @param {Palette | CommunityFeedItem} entry
 */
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

/** @param {(Palette | CommunityFeedItem)[]} entries @param {HTMLElement} host */
function layPrints(entries, host) {
  const prints = entries.map(createPrint);
  prints.forEach(({ print }, index) => {
    print.style.setProperty("--i", String(index));
    print.style.setProperty("--lean", `${between(-7, 7).toFixed(1)}deg`);
    print.style.setProperty("--slip", between(-1, 1).toFixed(2));
  });
  host.append(...prints.map(({ print }) => print));
  return () => {
    for (const { load } of prints) {
      void load();
    }
  };
}

/** Favourites first, then one catch per stretch of the hue wheel. */
function pickPrints(palettes, count) {
  const shown = palettes.filter(hasPaletteMasterPhoto);
  const favorites = shown.filter(isPaletteFavorite);
  const others = orderPalettesBySpectrum(
    shown.filter((palette) => !isPaletteFavorite(palette)),
  ).map(({ palette }) => palette);
  const step = Math.max(1, others.length / count);
  const spread = Array.from({ length: count }, (_, index) => others[Math.floor(index * step)]);
  return [...favorites, ...new Set(spread)].filter(Boolean).slice(0, count);
}

/** @param {Date} date @param {Intl.DateTimeFormatOptions} options */
const formatDate = (date, options) =>
  new Intl.DateTimeFormat(getIntlLocale(), options).format(date);

const capitalize = (text) => text.charAt(0).toUpperCase() + text.slice(1);

// ── the sheets, in order ──

/** The year in figures cut out of its own colors, prints landing under it. */
function createCoverSheet(recap) {
  const { element, titleElement, lineElement, art } = createSheet("cover", DARK, {
    line: t("recap.year.title"),
  });
  titleElement.setAttribute("aria-label", String(recap.year));
  titleElement.style.setProperty("--stops", toStops(getSpectrum(recap.palettes, 32)));
  titleElement.append(
    ...[...String(recap.year)].map((figure, index) => {
      const span = create("span", "", figure);
      span.style.setProperty("--i", String(index));
      return span;
    }),
  );
  lineElement.classList.add("recap-cover-line");
  return { element, prepare: layPrints(pickPrints(recap.palettes, 5).reverse(), art) };
}

/** Every color of the year as a paper chip, in a heap that jumps under a finger. */
function createNumbersSheet(recap) {
  const { element, titleElement, lineElement, art } = createSheet(
    "numbers",
    dyePale(recap.sheetColors.at(-1)),
  );
  const count = (host, total, label) => {
    const number = create("span", "recap-count");
    number.style.setProperty("--total", String(total));
    host.setAttribute("aria-label", label);
    // The figure rolls in CSS, the words around it come from the translation.
    const [before, after] = label.split(total.toLocaleString(getIntlLocale()));
    host.replaceChildren(before ?? "", number, after ?? "");
  };
  count(titleElement, recap.palettes.length, plural("recap.catches", recap.palettes.length));
  count(lineElement, recap.colorCount, plural("recap.colors", recap.colorCount));

  const heap = create("button", "recap-heap");
  heap.setAttribute("aria-label", t("recap.heap"));
  const colors = recap.palettes.flatMap((palette) => palette.colors);
  const step = Math.max(1, colors.length / HEAP_SIZE);
  const chips = Array.from({ length: Math.min(HEAP_SIZE, colors.length) }, (_, index) => {
    const chip = create("i");
    // Two throws added up: more chips in the middle, like a real heap.
    const x = (Math.random() + Math.random()) / 2;
    const slope = 1 - Math.abs(x - 0.5) * 2;
    chip.style.cssText = `
      --color: ${toRgbCss(colors[Math.floor(index * step)])};
      --x: ${(x * 100).toFixed(1)}%;
      --y: ${(Math.random() * slope * 62).toFixed(1)}%;
      --turn: ${between(-80, 80).toFixed(0)}deg;
      --spin: ${between(180, 720).toFixed(0)}deg;
      --sway: ${between(-40, 40).toFixed(0)}px;
      --wait: ${between(0, 0.9).toFixed(2)}s;
      --time: ${between(0.9, 1.4).toFixed(2)}s`;
    return chip;
  });
  heap.append(...chips);
  heap.addEventListener("click", (event) => {
    detentFeedback("look");
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      return;
    }
    for (const chip of chips) {
      const box = chip.getBoundingClientRect();
      const dx = box.x + box.width / 2 - event.clientX;
      const dy = box.y + box.height / 2 - event.clientY;
      // The closer to the finger, the higher and the further out.
      const push = Math.max(0.12, 1 - Math.hypot(dx, dy) / 260);
      const height = push * between(140, 420);
      const side = Math.sign(dx || 1) * push * between(10, 70);
      const duration = 420 + Math.sqrt(height) * 38;
      const spin = `${between(-1, 1) * 540 * push}deg`;
      chip.animate(
        [
          { translate: "0 0", easing: "cubic-bezier(0.2, 0.7, 0.4, 1)" },
          { translate: `${side / 2}px ${-height}px`, easing: "cubic-bezier(0.6, 0, 0.8, 0.3)" },
          { translate: `${side}px 0`, offset: 0.92, easing: "ease-out" },
          { translate: "0 0" },
        ],
        { duration },
      );
      chip.animate(
        [
          { transform: "none" },
          { transform: `rotate(${spin})`, offset: 0.92 },
          { transform: "none" },
        ],
        {
          duration,
          easing: "ease-out",
        },
      );
    }
  });
  art.append(heap);
  return { element };
}

/** A drop of the color of the year falls and floods the sheet. */
function createMainSheet(recap, name) {
  const { color, palettes } = recap.main;
  const { element, art } = createSheet("main", dyeFull(color), {
    eyebrow: t("recap.main.eyebrow"),
    title: name,
    line: plural("recap.main.line", palettes.length),
  });
  const flood = create("div", "recap-flood");
  flood.append(
    ...Array.from({ length: 10 }, (_, index) => {
      const splash = create("i");
      splash.style.setProperty("--angle", `${index * 36 + between(-14, 14)}deg`);
      splash.style.setProperty("--distance", `${between(70, 190).toFixed(0)}px`);
      splash.style.setProperty("--size", `${between(8, 26).toFixed(0)}px`);
      return splash;
    }),
  );
  element.prepend(flood);
  return { element, prepare: layPrints(pickPrints(palettes, 3), art) };
}

/** Twelve columns as tall as the month was busy, in the colors caught then. */
function createMonthsSheet(recap) {
  const { element, titleElement, lineElement, art } = createSheet(
    "months",
    dyePale(recap.sheetColors[1] ?? recap.main.color),
  );
  const most = recap.topMonth.palettes.length;
  const columns = recap.months.map(({ month, palettes }) => {
    const date = new Date(recap.year, month, 1);
    const column = create("button", "recap-month");
    column.setAttribute("aria-label", formatDate(date, { month: "long" }));
    const bar = create("i");
    bar.style.setProperty("--share", String(palettes.length / most));
    bar.style.setProperty("--i", String(month));
    if (palettes.length > 0) {
      bar.style.setProperty("--stops", toStops(getSpectrum(palettes, 14)));
    }
    column.append(bar, create("span", "", formatDate(date, { month: "narrow" })));
    column.addEventListener("click", () => {
      detentFeedback("count");
      select(month);
    });
    return column;
  });
  function select(month) {
    const count = recap.months[month].palettes.length;
    titleElement.textContent = capitalize(
      formatDate(new Date(recap.year, month, 1), { month: "long" }),
    );
    lineElement.textContent =
      month === recap.topMonth.month
        ? plural("recap.month.top", count)
        : plural("recap.catches", count);
    columns.forEach((column, index) => {
      column.setAttribute("aria-pressed", String(index === month));
    });
  }
  select(recap.topMonth.month);
  art.append(...columns);
  return { element };
}

/** A camera dial of the 24 hours that turns to the busiest one. */
function createHourSheet(recap) {
  const { hour: top, palettes } = recap.topHour;
  const formatHour = (hour) => formatDate(new Date(recap.year, 0, 1, hour), { hour: "numeric" });
  const { element, art } = createSheet("hour", DARK, {
    title: formatHour(top),
    line: plural("recap.hour.line", palettes.length),
  });
  const dial = create("div", "recap-dial");
  dial.style.setProperty("--top", String(top));
  dial.append(
    ...recap.hours.map((entry) => {
      const mark = create("span", "recap-dial-hour");
      mark.style.setProperty("--hour", String(entry.hour));
      const bar = create("i");
      bar.style.setProperty("--share", String(entry.palettes.length / palettes.length));
      if (entry.palettes.length > 0) {
        bar.style.setProperty("--stops", toStops(getSpectrum(entry.palettes, 8)));
      }
      mark.append(bar);
      if (entry.hour % 3 === 0 || entry.hour === top) {
        mark.append(create("b", "", String(entry.hour)));
      }
      return mark;
    }),
  );
  art.append(create("i", "recap-dial-notch"), dial);
  return { element };
}

/** The one color no other catch comes near: its print turns over in a burst of sparkles. */
function createRarestSheet(recap, name) {
  const { color, palette } = recap.rarest;
  const { element, art } = createSheet("rarest", dyeFull(color), {
    eyebrow: t("recap.rarest.eyebrow"),
    title: name,
    line: t("recap.rarest.line", {
      date: formatDate(new Date(palette.timestamp), { day: "numeric", month: "long" }),
    }),
  });
  const card = create("div", "recap-turn");
  // The back goes first: an engine that flattens the turn paints the last one on top.
  if (hasPaletteMasterPhoto(palette)) {
    card.append(create("span", "recap-turn-back"));
  }
  const prepare = layPrints([palette], card);
  const sparkles = Array.from({ length: 8 }, (_, index) => {
    const sparkle = create("i", "recap-sparkle");
    sparkle.style.setProperty("--angle", `${(index * 45 + between(-15, 15)).toFixed(0)}deg`);
    sparkle.style.setProperty("--distance", `${between(46, 64).toFixed(0)}vw`);
    sparkle.style.setProperty("--size", `${between(16, 34).toFixed(0)}px`);
    sparkle.style.setProperty("--wait", `${between(0.55, 0.8).toFixed(2)}s`);
    return sparkle;
  });
  art.append(card, ...sparkles);
  return { element, prepare };
}

/**
 * Prints held like a hand of cards. A tap sends the front one to the back.
 * @param {string} name @param {RgbColor} color
 * @param {{ eyebrow?: string, title: string, line: string }} heading
 * @param {(Palette | CommunityFeedItem)[]} entries
 */
function createFanSheet(name, color, heading, entries) {
  const { element, art } = createSheet(name, dyeFull(color), heading);
  const fan = create("button", "recap-fan");
  fan.setAttribute("aria-label", t("recap.fan"));
  const prepare = layPrints(entries.slice(0, FAN_SIZE).reverse(), fan);
  const deal = () => {
    const prints = /** @type {HTMLElement[]} */ ([...fan.children]);
    prints.forEach((print, index) => {
      print.style.setProperty("--i", String(index));
      print.style.setProperty("--spread", String(index - (prints.length - 1) / 2));
    });
  };
  // Prints that failed to load have left the fan.
  new MutationObserver(deal).observe(fan, { childList: true });
  deal();
  let isDealing = false;
  fan.addEventListener("click", async () => {
    const front = fan.lastElementChild;
    if (isDealing || !front || fan.childElementCount < 2) {
      return;
    }
    isDealing = true;
    detentFeedback("density");
    const isStill = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const slide = { transform: "translate(105%, -12%) rotate(14deg)" };
    if (!isStill) {
      await front.animate([{ transform: "none" }, slide], { duration: 220, easing: "ease-out" })
        .finished;
    }
    fan.prepend(front);
    if (!isStill) {
      await front.animate([slide, { transform: "none" }], { duration: 280, easing: "ease-in-out" })
        .finished;
    }
    isDealing = false;
  });
  art.append(fan);
  return { element, prepare };
}

/** @param {{ name: string, items: CommunityFeedItem[] }} catcher @param {RgbColor} color */
export function createCatcherSheet({ name, items }, color) {
  return createFanSheet(
    "catcher",
    color,
    {
      eyebrow: t("recap.catcher.eyebrow"),
      title: name,
      line: plural("recap.catcher.line", items.length),
    },
    items,
  );
}

const SHARE_ICON =
  '<svg viewBox="0 0 256 256" aria-hidden="true"><path d="M212,200a36,36,0,1,1-69.85-12.25l-53-34.05a36,36,0,1,1,0-51.4l53-34a36.09,36.09,0,1,1,8.67,13.45l-53,34.05a36,36,0,0,1,0,24.5l53,34.05A36,36,0,0,1,212,200Z"></path></svg>';
const SAVE_ICON =
  '<svg viewBox="0 0 256 256" aria-hidden="true"><path d="M240,136v64a16,16,0,0,1-16,16H32a16,16,0,0,1-16-16V136a16,16,0,0,1,16-16H72a8,8,0,0,1,0,16H32v64H224V136H184a8,8,0,0,1,0-16h40A16,16,0,0,1,240,136Zm-117.66-2.34a8,8,0,0,0,11.32,0l48-48a8,8,0,0,0-11.32-11.32L136,108.69V24a8,8,0,0,0-16,0v84.69L85.66,74.34A8,8,0,0,0,74.34,85.66ZM200,168a12,12,0,1,0-12,12A12,12,0,0,0,200,168Z"></path></svg>';

/**
 * The poster, fed out of a slot once it is drawn, and the ways to keep it. It
 * is drawn before anyone asks: phones only open their share sheet right after
 * a tap.
 * @param {{ period: string, palettes: Palette[] }} options
 * @returns {RecapSheet}
 */
export function createPosterSheet({ period, palettes }) {
  const [{ color }] = orderPalettesBySpectrum(palettes);
  const { element, heading, art } = createSheet("poster", dyePale(color));
  heading.remove();
  const colorCount = palettes.reduce((total, palette) => total + palette.colors.length, 0);
  const tally = `${plural("recap.catches", palettes.length)}, ${plural("recap.colors", colorCount)}`;

  const slot = create("div", "recap-slot");
  const image = document.createElement("img");
  image.alt = t("recap.poster.alt", { tally });
  slot.append(image);
  const status = create("p", "recap-status", t("recap.poster.printing"));
  const actions = create("div", "recap-actions");
  art.append(slot, status, actions);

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
  const filename = `colorcatchers-${period}.jpg`;
  const say = (text) => {
    status.textContent = text;
  };

  const share = createAction("is-main", SHARE_ICON, t("recap.poster.share"), async () => {
    const result = blob ? await shareImageBlob(blob, filename, period) : { status: "error" };
    if (result.status === "unsupported" && blob) {
      await downloadBlob(blob, filename);
    } else if (result.status === "error") {
      say(t("collection.shareFailed"));
    }
  });
  const save = createAction("", SAVE_ICON, t("recap.poster.save"), async () => {
    if (await downloadBlob(blob, filename)) {
      detentFeedback("density", true);
      say(t("recap.poster.saved"));
    }
  });
  const canShare = typeof navigator.share === "function";
  // On iOS saving goes through the same share sheet, one button is enough.
  actions.append(...(canShare ? [share] : []), ...(canShare && isIOSDevice() ? [] : [save]));

  async function draw() {
    element.dataset.state = "drawing";
    say(t("recap.poster.printing"));
    try {
      blob = await renderRecapPoster({ period, palettes, tally });
      source = URL.createObjectURL(blob);
      image.src = source;
      await image.decode();
      say("");
      element.dataset.state = "ready";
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
      retry.addEventListener("click", () => void draw());
      status.replaceChildren(t("recap.poster.failed"), retry);
    }
  }
  let isDisposed = false;

  return {
    element,
    prepare: () => void draw(),
    dispose: () => {
      isDisposed = true;
      URL.revokeObjectURL(source);
    },
  };
}

/**
 * @param {YearRecap} recap
 * @param {{ main: string, rarest: string }} names Of the two colors the deck calls by name.
 * @returns {RecapSheet[]} the poster last
 */
export function createYearSheets(recap, names) {
  return [
    createCoverSheet(recap),
    createNumbersSheet(recap),
    createMainSheet(recap, names.main),
    createMonthsSheet(recap),
    createHourSheet(recap),
    ...(recap.rarest ? [createRarestSheet(recap, names.rarest)] : []),
    ...(recap.favorites.length > 1
      ? [
          createFanSheet(
            "favorites",
            recap.sheetColors[2] ?? recap.main.color,
            {
              title: t("recap.favorites.title"),
              line: plural("recap.favorites.line", recap.favorites.length),
            },
            recap.favorites,
          ),
        ]
      : []),
    createPosterSheet({ period: String(recap.year), palettes: recap.palettes }),
  ];
}
