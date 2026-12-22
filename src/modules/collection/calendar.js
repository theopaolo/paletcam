import { getIntlLocale, getLocale, t } from "../../i18n.js";
import { toRgbCss } from "../color-format.js";
import { relativeLuminance } from "../color-space-oklch.js";
import { groupPalettesByDay } from "./grouping.js";
import { isPaletteFavorite } from "./collection-filter.js";
import { createPhotoCutout } from "./palette-card.js";
import { createSameColorMatcher, getPaletteKeyColor, orderPalettesBySpectrum } from "./spectrum.js";

/** More stripes than this and a day reads as noise at the calendar's cell size. */
const MAX_DAY_COLORS = 6;

/** Sheets behind a day's print. A day with more catches than that looks full anyway. */
const MAX_DAY_SHEETS = 3;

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

/** Gradient stops only: the zoom decides in CSS which way the stripes run. */
function toStripeStops(colors) {
  const stops = colors.map(
    (color, index) =>
      `${toRgbCss(color)} ${(index / colors.length) * 100}% ${((index + 1) / colors.length) * 100}%`,
  );
  return stops.join(", ");
}

/** The catch on top of a day's pile: its favourite, else its latest. @param {Palette[]} palettes */
export function getDayCover(palettes) {
  return palettes.find(isPaletteFavorite) ?? palettes[0];
}

/** @param {Date} date */
function createDayNumber(date) {
  const number = document.createElement("span");
  number.className = "calendar-day-number";
  number.textContent = String(date.getDate());
  return number;
}

/**
 * A day as a small pile of prints: a polaroid of the catch that speaks for it,
 * the date in its border, and a sheet of color behind it for each other catch.
 */
function createDayCell(dayGroup, date, { onOpenDay, scrollRoot }) {
  const cover = getDayCover(dayGroup.palettes);
  const cell = document.createElement("button");
  cell.type = "button";
  cell.className = "calendar-day";
  cell.dataset.day = dayGroup.key;
  cell.setAttribute(
    "aria-label",
    `${new Intl.DateTimeFormat(getIntlLocale(), { dateStyle: "long" }).format(date)} · ${dayGroup.paletteCount}`,
  );
  // Laid by hand, but the same way every time the calendar opens.
  cell.style.setProperty("--lean", `${((date.getDate() * 37) % 5) - 2}deg`);

  const sheets = dayGroup.palettes
    .filter((palette) => palette !== cover)
    .slice(0, MAX_DAY_SHEETS)
    .map((palette) => {
      const sheet = document.createElement("span");
      sheet.className = "calendar-sheet";
      sheet.style.backgroundColor = toRgbCss(getPaletteKeyColor(palette).color);
      return sheet;
    });

  const print = document.createElement("span");
  print.className = "calendar-print";
  print.classList.toggle("is-favorite", isPaletteFavorite(cover));
  const photo = createPhotoCutout({
    card: cell,
    trigger: cell,
    palette: cover,
    scrollRoot,
    onOpenViewer: () => onOpenDay(dayGroup.key, cell),
  });
  const stripes = document.createElement("span");
  stripes.className = "calendar-day-colors";
  stripes.style.setProperty("--print-stops", toStripeStops(cover.colors));
  stripes.style.setProperty("--day-stops", toStripeStops(pickDayColors(dayGroup.palettes)));
  print.append(photo, stripes, createDayNumber(date));

  cell.append(...sheets, print);
  return cell;
}

/**
 * The way into the year in color, above its latest month: the year in figures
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

/**
 * One month of the calendar: a pile of prints per day. From two months per row
 * only the colors caught that day are left. Days without a catch keep their place and stay empty.
 * @param {DayGroup} monthGroup
 * @param {{
 *   onOpenDay: (dayKey: string, cell: HTMLElement) => void,
 *   onOpenRecap: (period: string, origin: HTMLElement) => void,
 *   scrollRoot: Element | null,
 * }} options
 */
export function createCalendarMonth(monthGroup, options) {
  const [year, month] = monthGroup.key.split("-").map(Number);
  const firstWeekday = getLocale() === "en" ? 0 : 1;
  const leadingDays = (new Date(year, month - 1, 1).getDay() - firstWeekday + 7) % 7;
  const daysInMonth = new Date(year, month, 0).getDate();
  const dayGroups = new Map(
    groupPalettesByDay(monthGroup.palettes).map((dayGroup) => [
      Number(dayGroup.key.slice(8)),
      dayGroup,
    ]),
  );

  const section = document.createElement("section");
  section.className = "calendar-month";

  const header = document.createElement("h3");
  header.className = "calendar-month-header";
  const open = document.createElement("button");
  open.type = "button";
  open.className = "calendar-month-open";
  open.setAttribute("aria-label", t("recap.month.openAria", { month: monthGroup.title }));
  const title = document.createElement("span");
  title.textContent = monthGroup.title;
  const count = document.createElement("span");
  count.className = "calendar-month-count";
  count.textContent = String(monthGroup.paletteCount);
  const poster = document.createElement("span");
  poster.className = "calendar-month-poster";
  poster.style.setProperty(
    "--stops",
    toStripeStops(orderPalettesBySpectrum(monthGroup.palettes).map(({ color }) => color)),
  );
  open.append(title, count, poster);
  open.addEventListener("click", () => options.onOpenRecap(monthGroup.key, poster));
  header.append(open);

  const weekdayFormat = new Intl.DateTimeFormat(getIntlLocale(), { weekday: "narrow" });
  const days = document.createElement("div");
  days.className = "calendar-days";
  for (let offset = 0; offset < 7; offset += 1) {
    const weekday = document.createElement("span");
    weekday.className = "calendar-weekday";
    // 1 January 2023 was a Sunday.
    weekday.textContent = weekdayFormat.format(new Date(2023, 0, 1 + firstWeekday + offset));
    days.appendChild(weekday);
  }

  const today = new Date().toDateString();
  for (let day = 1; day <= daysInMonth; day += 1) {
    const date = new Date(year, month - 1, day);
    const dayGroup = dayGroups.get(day);
    let cell;
    if (dayGroup) {
      cell = createDayCell(dayGroup, date, options);
    } else {
      cell = document.createElement("span");
      cell.className = "calendar-day";
      cell.appendChild(createDayNumber(date));
    }
    if (date.toDateString() === today) {
      cell.setAttribute("aria-current", "date");
    }
    if (day === 1) {
      cell.style.gridColumnStart = String(leadingDays + 1);
    }
    days.appendChild(cell);
  }

  section.append(header, days);
  return section;
}
