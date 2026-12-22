import { getIntlLocale, getLocale } from "../../i18n.js";
import { toRgbCss } from "../color-format.js";
import { relativeLuminance } from "../color-space-oklch.js";
import { groupPalettesByDay } from "./grouping.js";
import { isPaletteFavorite } from "./collection-filter.js";
import { createPhotoCutout } from "./palette-card.js";
import { createSameColorMatcher, getPaletteKeyColor } from "./spectrum.js";

/** More stripes than this and a day reads as noise at the calendar's cell size. */
const MAX_DAY_COLORS = 6;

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

function createDayCell(dayGroup, date, { onOpenDay, scrollRoot }) {
  const colors = pickDayColors(dayGroup.palettes);
  const cell = document.createElement("button");
  cell.type = "button";
  cell.className = "calendar-day";
  const number = document.createElement("span");
  number.className = "calendar-day-number";
  number.textContent = String(date.getDate());
  const stripes = document.createElement("span");
  stripes.className = "calendar-day-colors";
  stripes.style.setProperty("--day-stops", toStripeStops(colors));
  const photo = createPhotoCutout({
    card: cell,
    trigger: cell,
    // The day's favourite speaks for it, else its latest catch.
    palette: dayGroup.palettes.find(isPaletteFavorite) ?? dayGroup.palettes[0],
    scrollRoot,
    onOpenViewer: () => onOpenDay(dayGroup.key, cell),
  });
  if (dayGroup.paletteCount > 1) {
    const badge = document.createElement("span");
    badge.className = "calendar-day-badge";
    badge.textContent = String(dayGroup.paletteCount);
    photo.appendChild(badge);
  }
  cell.append(photo, stripes, number);
  cell.setAttribute(
    "aria-label",
    `${new Intl.DateTimeFormat(getIntlLocale(), { dateStyle: "long" }).format(date)} · ${dayGroup.paletteCount}`,
  );
  return cell;
}

/**
 * One month of the calendar: a small print per day, a photo over the colors
 * caught that day. From two months per row only the colors are left. Days without a catch keep their place and stay empty.
 * @param {DayGroup} monthGroup
 * @param {{onOpenDay: (dayKey: string, cell: HTMLElement) => void, scrollRoot: Element | null}} options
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
  const title = document.createElement("span");
  title.textContent = monthGroup.title;
  const count = document.createElement("span");
  count.className = "calendar-month-count";
  count.textContent = String(monthGroup.paletteCount);
  header.append(title, count);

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

  for (let day = 1; day <= daysInMonth; day += 1) {
    const dayGroup = dayGroups.get(day);
    let cell;
    if (dayGroup) {
      cell = createDayCell(dayGroup, new Date(year, month - 1, day), options);
    } else {
      cell = document.createElement("span");
      cell.className = "calendar-day";
      cell.textContent = String(day);
    }
    if (day === 1) {
      cell.style.gridColumnStart = String(leadingDays + 1);
    }
    days.appendChild(cell);
  }

  section.append(header, days);
  return section;
}
