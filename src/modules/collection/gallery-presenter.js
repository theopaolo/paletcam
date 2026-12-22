import {
  COLLECTION_COLUMN_RANGES,
  getAppSettings,
  subscribeAppSettings,
  updateAppSettings,
} from "../../app-settings.js";
import { t } from "../../i18n.js";
import { toRgbCss } from "../color-format.js";
import { boundaryFeedback, detentFeedback, unlockUiFeedback } from "../ui-feedback.js";
import { createCalendarMonth, createCalendarYear } from "./calendar.js";
import { createCollectionRail } from "./collection-rail.js";
import { createDayContentVirtualizer } from "./day-virtualizer.js";
import { getPaletteDayKey, groupPalettesByDay, groupPalettesByMonth } from "./grouping.js";
import {
  createBandCard,
  createChipCard,
  createPaletteCard,
  createRingCard,
  createSwatchCard,
  disposePaletteCard,
} from "./palette-card.js";
import { createDayGroup as renderDayGroup } from "./render-groups.js";
import { getPalettesOf, MIN_YEAR_CATCHES } from "../recap/recap-stats.js";
import { getPaletteKeyColor, orderPalettesBySpectrum } from "./spectrum.js";

/** Palette-first views group by month: a day with one catch is not worth a header there. */
const MONTH_GROUPED_VIEW_MODES = new Set(["bands", "rings"]);
const CARD_CREATORS = {
  grid: createPaletteCard,
  bands: createBandCard,
  swatch: createSwatchCard,
  rings: createRingCard,
};
/** Pinch spread ratio that steps a view one zoom level. */
const PINCH_STEP_RATIO = 1.3;

/**
 * One zoom dot per step under a view's icon, the current step lit, like the
 * zoom marks on a camera. Only the active view shows them.
 * @param {CollectionViewMode} mode
 */
function createZoomDots(mode) {
  const { min, max } = COLLECTION_COLUMN_RANGES[mode];
  const dots = document.createElement("span");
  dots.className = "collection-view-zoom";
  dots.setAttribute("aria-hidden", "true");
  for (let step = min; step <= max; step += 1) {
    dots.appendChild(document.createElement("i"));
  }
  return dots;
}

/**
 * @typedef {object} GalleryPresenterOptions
 * @property {(HTMLElement & { panelTitle: string }) | null} panel The shared panel the gallery sits in.
 * @property {HTMLElement} grid Where the groups of cards are drawn.
 * @property {{ mode: CollectionViewMode, button: HTMLElement | null }[]} viewOptions
 * @property {ReturnType<typeof import("./collection-lifecycle.js").createCollectionLifecycle>} lifecycle
 * @property {() => Palette[]} getDisplayPalettes What the grid shows right now, filters applied.
 * @property {() => string} getEmptyMessage
 * @property {() => object} getCardOptions Per-gallery card options: the viewer opener, the picture source.
 * @property {(dayKey: string, cell: HTMLElement) => void} [onOpenDay] A tap on a day of the calendar view.
 * @property {(period: string, origin: HTMLElement) => void} [onOpenRecap] A tap on a month's poster or on a year.
 * @property {(card: HTMLElement) => void} [onCardMount]
 * @property {() => void} [syncChrome] Redraws the title, tally and chips around the grid.
 * @property {(state: { isEmpty: boolean }) => void} [afterRender]
 * @property {() => void} [refreshViewer]
 * @property {() => void} [onPinchStart]
 * @property {"collectionColumns" | "communityColumns"} [columnsKey] Which setting holds this gallery's zoom.
 */

/**
 * The part of a gallery panel that does not care whose catches it shows: the
 * views, their zoom (button and pinch), the day or month groups, the
 * virtualizer and the scrub rail. The personal collection and the community
 * feed both draw through it, so a change to one view lands in both.
 * @param {GalleryPresenterOptions} options
 */
export function createGalleryPresenter({
  panel,
  grid,
  viewOptions,
  lifecycle,
  getDisplayPalettes,
  getEmptyMessage,
  getCardOptions,
  onOpenDay,
  onOpenRecap,
  onCardMount,
  syncChrome,
  afterRender,
  refreshViewer,
  onPinchStart,
  columnsKey = "collectionColumns",
}) {
  const initialSettings = getAppSettings();
  // Both galleries follow one view setting, and the community has no calendar.
  const resolveViewMode = (mode) =>
    viewOptions.some((option) => option.mode === mode) ? mode : "grid";
  let viewMode = resolveViewMode(initialSettings.collectionViewMode);
  let locale = initialSettings.locale;
  let activeDayVirtualizer = null;
  let rail = null;

  const isVisible = () => Boolean(panel?.classList.contains("visible"));
  // The body is the element that scrolls (the panel shell has overflow hidden
  // here). Observers rooted anywhere else get their targets clipped by the
  // body, and their rootMargin, the mount-ahead distance, has no effect.
  const getBodyScrollRoot = () => grid.closest(".collection-panel-body");
  const getColumns = () => getAppSettings()[columnsKey][viewMode];

  function getRail() {
    const host = grid.closest(".collection-panel-content");
    const scrollRoot = getBodyScrollRoot();
    if (!rail && host instanceof HTMLElement && scrollRoot instanceof HTMLElement) {
      rail = createCollectionRail({ host, scrollRoot });
      lifecycle.registerCleanup(() => rail?.destroy());
    }
    return rail;
  }

  function groupForCurrentView(palettes) {
    if (viewMode === "spectrum") {
      return [];
    }
    return MONTH_GROUPED_VIEW_MODES.has(viewMode)
      ? groupPalettesByMonth(palettes)
      : groupPalettesByDay(palettes);
  }

  function getCardCreator() {
    const createCard = CARD_CREATORS[viewMode] ?? createPaletteCard;
    return (palette) =>
      createCard({ palette, scrollRoot: getBodyScrollRoot(), ...getCardOptions() });
  }

  function createDayGroupElement(dayGroup) {
    return renderDayGroup({
      dayGroup,
      createPaletteCard: getCardCreator(),
      onCardMount,
      onCardUnmount: disposePaletteCard,
      viewMode,
    });
  }

  /**
   * The spectrum view: one wall of chips around the hue wheel, a heading per
   * hue family. It needs no virtualizer, chips carry no image.
   * @param {Palette[]} palettes
   * @returns {import("./collection-rail.js").RailEntry[]}
   */
  function renderSpectrumWall(palettes) {
    const wall = document.createElement("div");
    wall.className = "collection-spectrum";
    const ordered = orderPalettesBySpectrum(palettes);
    const familyCounts = new Map();
    ordered.forEach(({ family }) => {
      familyCounts.set(family, (familyCounts.get(family) ?? 0) + 1);
    });

    const railEntries = [];
    let currentFamily = "";
    ordered.forEach((entry) => {
      const familyName = t(`collection.hue.${entry.family}`);
      const familyCount = familyCounts.get(entry.family);
      if (entry.family !== currentFamily) {
        currentFamily = entry.family;
        const heading = document.createElement("p");
        heading.className = "collection-spectrum-heading";
        const name = document.createElement("span");
        name.className = "collection-day-title";
        name.textContent = familyName;
        const count = document.createElement("span");
        count.className = "collection-day-count";
        count.textContent = String(familyCount);
        heading.append(name, count);
        wall.appendChild(heading);
      }

      const card = createChipCard({
        palette: entry.palette,
        colors: entry.colors,
        onOpenViewer: getCardOptions().onOpenViewer,
      });
      onCardMount?.(card);
      wall.appendChild(card);
      railEntries.push({
        color: toRgbCss(entry.color),
        label: `${familyName} · ${familyCount}`,
        target: card,
      });
    });

    grid.appendChild(wall);
    return railEntries;
  }

  /**
   * The calendar view: a month per block, newest first. Its zoom is the number
   * of months per row. From two up a day is too small to hit, so a tap brings
   * the month back to full width, where days open.
   * @param {Palette[]} palettes
   * @returns {import("./collection-rail.js").RailEntry[]}
   */
  function renderCalendar(palettes) {
    const wall = document.createElement("div");
    wall.className = "collection-calendar";
    let currentYear = "";
    const railEntries = groupPalettesByMonth(palettes).flatMap((monthGroup) => {
      const year = monthGroup.key.slice(0, 4);
      if (year !== currentYear) {
        currentYear = year;
        const caught = getPalettesOf(palettes, year);
        if (caught.length >= MIN_YEAR_CATCHES) {
          wall.appendChild(
            createCalendarYear(year, caught, (period, origin) => onOpenRecap?.(period, origin)),
          );
        }
      }
      const month = createCalendarMonth(monthGroup, {
        scrollRoot: getBodyScrollRoot(),
        onOpenDay: (dayKey, cell) => {
          if (getColumns() === COLLECTION_COLUMN_RANGES.calendar.min) {
            onOpenDay?.(dayKey, cell);
          }
        },
        onOpenRecap: (period, origin) => {
          if (getColumns() === COLLECTION_COLUMN_RANGES.calendar.min) {
            onOpenRecap?.(period, origin);
          }
        },
      });
      month.addEventListener("click", () => {
        if (getColumns() > COLLECTION_COLUMN_RANGES.calendar.min) {
          unlockUiFeedback();
          stepZoom(COLLECTION_COLUMN_RANGES.calendar.min, month);
        }
      });
      wall.appendChild(month);
      return monthGroup.palettes.map((palette) => ({
        color: toRgbCss(getPaletteKeyColor(palette).color),
        label: `${monthGroup.title} · ${monthGroup.paletteCount}`,
        target: month,
      }));
    });
    grid.appendChild(wall);
    return railEntries;
  }

  function syncColumns() {
    const columns = String(getColumns());
    grid.style.setProperty("--collection-grid-columns", columns);
    grid.dataset.columns = columns;
  }

  function destroyVirtualizer() {
    activeDayVirtualizer?.destroy();
    activeDayVirtualizer = null;
    renderedDays = [];
    grid.querySelectorAll("button.calendar-day").forEach(disposePaletteCard);
  }

  /**
   * The day groups on screen, in order, so a grown list can keep the ones that
   * did not change. See `renderKeepingScroll`.
   * @type {Array<{signature: string, element: HTMLElement, railEntries: import("./collection-rail.js").RailEntry[], mosaicCellsAfter: number}>}
   */
  let renderedDays = [];
  let renderedViewKey = "";
  const getViewKey = () => `${viewMode}|${getColumns()}`;
  const getDaySignature = (dayGroup) =>
    `${dayGroup.title}|${dayGroup.dateLabel}|${dayGroup.palettes.map((palette) => palette.id).join(",")}`;

  /**
   * Adds one day group at the end of the grid.
   * The mosaic's days are separate grids: each one starts at the column where
   * the previous day stopped and tucks into its last row, so no row has holes.
   * `mosaicCells` is the cell count of the days before this one.
   */
  function appendDay(dayGroup, mosaicCells) {
    const dayRender = createDayGroupElement(dayGroup);
    let mosaicCellsAfter = mosaicCells;
    if (viewMode === "swatch") {
      dayRender.element.style.setProperty("--mosaic-offset", String(mosaicCells));
      mosaicCellsAfter += dayGroup.palettes.reduce(
        (cells, palette) => cells + 1 + (palette.colors?.length ?? 0),
        0,
      );
    }
    grid.appendChild(dayRender.element);
    activeDayVirtualizer.register({
      element: dayRender.element,
      contentContainer: dayRender.contentContainer,
      mountContent: dayRender.mountContent,
      unmountContent: dayRender.unmountContent,
      dayGroup,
      viewMode,
      columns: getColumns(),
    });
    const label = `${dayGroup.dateLabel || dayGroup.title} · ${dayGroup.paletteCount}`;
    renderedDays.push({
      signature: getDaySignature(dayGroup),
      element: dayRender.element,
      railEntries: dayGroup.palettes.map((palette) => ({
        color: toRgbCss(getPaletteKeyColor(palette).color),
        label,
        target: dayRender.element,
      })),
      mosaicCellsAfter,
    });
  }

  function appendDays(dayGroups) {
    for (const dayGroup of dayGroups) {
      appendDay(dayGroup, renderedDays.at(-1)?.mosaicCellsAfter ?? 0);
    }
    getRail()?.setEntries(renderedDays.flatMap((day) => day.railEntries));
  }

  /** Draws the display palettes in the current view. */
  function render() {
    if (lifecycle.isDestroyed()) {
      return false;
    }

    const displayPalettes = getDisplayPalettes();
    destroyVirtualizer();

    grid.innerHTML = "";
    grid.dataset.viewMode = viewMode;
    syncColumns();

    if (displayPalettes.length === 0) {
      getRail()?.setEntries([]);
      grid.innerHTML = `
        <div class="collection-empty">
          <div class="collection-empty-bloom" aria-hidden="true"></div>
          <p class="empty-message">${getEmptyMessage()}</p>
        </div>
      `;
      syncChrome?.();
      afterRender?.({ isEmpty: true });
      return true;
    }

    if (viewMode === "spectrum" || viewMode === "calendar") {
      syncChrome?.();
      const renderWall = viewMode === "spectrum" ? renderSpectrumWall : renderCalendar;
      getRail()?.setEntries(renderWall(displayPalettes));
      afterRender?.({ isEmpty: false });
      return true;
    }

    const dayGroups = groupForCurrentView(displayPalettes);
    syncChrome?.();

    activeDayVirtualizer = createDayContentVirtualizer({
      scrollRoot: getBodyScrollRoot(),
      onCardMount,
    });

    renderedViewKey = getViewKey();
    appendDays(dayGroups);

    afterRender?.({ isEmpty: false });
    return true;
  }

  /**
   * Draws a list that grew at its far end (the feed loading an older page).
   * Day groups that did not change stay in place with their cards and loaded
   * images. Only the changed tail, usually the last day, is rebuilt, and the
   * new days are appended. Anything else falls back to a full draw that
   * restores the scroll position.
   */
  function renderKeepingScroll() {
    if (lifecycle.isDestroyed()) {
      return false;
    }

    const dayGroups = groupForCurrentView(getDisplayPalettes());
    if (
      activeDayVirtualizer &&
      renderedDays.length > 0 &&
      dayGroups.length > 0 &&
      renderedViewKey === getViewKey()
    ) {
      let keptCount = 0;
      while (
        keptCount < renderedDays.length &&
        keptCount < dayGroups.length &&
        renderedDays[keptCount].signature === getDaySignature(dayGroups[keptCount])
      ) {
        keptCount += 1;
      }
      for (const day of renderedDays.splice(keptCount)) {
        activeDayVirtualizer.unregister(day.element);
        day.element.remove();
      }
      syncChrome?.();
      appendDays(dayGroups.slice(keptCount));
      afterRender?.({ isEmpty: false });
      return true;
    }

    const scrollRoot = getBodyScrollRoot();
    const top = scrollRoot?.scrollTop ?? 0;
    const height = grid.offsetHeight;
    grid.style.minHeight = `${height}px`;
    const didRender = render();
    if (scrollRoot) {
      scrollRoot.scrollTop = top;
    }
    grid.style.removeProperty("min-height");
    return didRender;
  }

  /** The palettes the viewer swipes through, in the order the current view shows them. */
  function getViewerPalettes() {
    return viewMode === "spectrum"
      ? orderPalettesBySpectrum(getDisplayPalettes()).map((entry) => entry.palette)
      : getDisplayPalettes();
  }

  function syncHeader() {
    const columnsByMode = getAppSettings()[columnsKey];
    viewOptions.forEach(({ mode, button }) => {
      if (!(button instanceof HTMLButtonElement)) {
        return;
      }

      const isActive = viewMode === mode;
      button.setAttribute("aria-pressed", String(isActive));
      button.classList.toggle("is-active", isActive);
      const level = columnsByMode[mode] - COLLECTION_COLUMN_RANGES[mode].min;
      button.querySelectorAll(".collection-view-zoom i").forEach((dot, index) => {
        dot.classList.toggle("is-lit", index === level);
      });
    });
  }

  /**
   * One zoom step of the current view, keeping the row under the fingers where
   * it was: the first card reaching that line is found before the columns change
   * and scrolled back to the same height after.
   * @param {number} columns
   * @param {number | Element} anchorPoint A line on screen, or the card to keep in place.
   */
  function stepZoom(columns, anchorPoint) {
    const scrollRoot = getBodyScrollRoot();
    const { min, max } = COLLECTION_COLUMN_RANGES[viewMode];
    if (!(scrollRoot instanceof HTMLElement)) {
      return;
    }
    if (columns < min || columns > max) {
      boundaryFeedback();
      return;
    }

    const anchor =
      anchorPoint instanceof Element
        ? anchorPoint
        : [...grid.querySelectorAll(".palette-card, .calendar-month")].find(
            (card) => card.getBoundingClientRect().bottom > anchorPoint,
          );
    const anchorTop = anchor?.getBoundingClientRect().top ?? 0;

    updateAppSettings({ [columnsKey]: { [viewMode]: columns } });
    detentFeedback("density");

    if (anchor) {
      scrollRoot.scrollTop += anchor.getBoundingClientRect().top - anchorTop;
    }
  }

  /**
   * Tapping the view already in use steps its zoom, one more card per row each
   * time, back to the largest cards after the densest step.
   * @param {CollectionViewMode} mode
   */
  function handleViewOptionClick(mode) {
    if (viewMode !== mode) {
      updateAppSettings({ collectionViewMode: mode });
      return;
    }

    const { min, max } = COLLECTION_COLUMN_RANGES[mode];
    const columns = getColumns();
    const scrollRoot = getBodyScrollRoot();
    unlockUiFeedback();
    stepZoom(columns >= max ? min : columns + 1, scrollRoot?.getBoundingClientRect().top ?? 0);
  }

  /**
   * Pinching zooms the current view like a photo library: spread for bigger
   * cards, squeeze for more per row. Touch events, not pointer events, so a
   * two-finger move can be kept from scrolling or zooming the page.
   */
  function bindPinch() {
    const scrollRoot = getBodyScrollRoot();
    if (!scrollRoot) {
      return;
    }
    let startSpread = 0;
    const getSpread = (touches) =>
      Math.hypot(touches[0].clientX - touches[1].clientX, touches[0].clientY - touches[1].clientY);
    const listen = (eventName, listener, options = {}) =>
      scrollRoot.addEventListener(eventName, listener, { ...options, signal: lifecycle.signal });

    listen(
      "touchstart",
      (event) => {
        const touches = /** @type {TouchEvent} */ (event).touches;
        if (touches.length === 2) {
          unlockUiFeedback();
          onPinchStart?.();
          startSpread = getSpread(touches);
        }
      },
      { passive: true },
    );
    listen(
      "touchmove",
      (event) => {
        const touches = /** @type {TouchEvent} */ (event).touches;
        if (touches.length !== 2 || !startSpread) {
          return;
        }
        event.preventDefault();
        const ratio = getSpread(touches) / startSpread;
        if (ratio < PINCH_STEP_RATIO && ratio > 1 / PINCH_STEP_RATIO) {
          return;
        }
        startSpread = getSpread(touches);
        stepZoom(
          getColumns() + (ratio > 1 ? -1 : 1),
          (touches[0].clientY + touches[1].clientY) / 2,
        );
      },
      { passive: false },
    );
    const endPinch = (event) => {
      if (/** @type {TouchEvent} */ (event).touches.length < 2) {
        startSpread = 0;
      }
    };
    listen("touchend", endPinch);
    listen("touchcancel", endPinch);
    // iOS Safari zooms the page on its own gesture events unless they are cancelled.
    listen("gesturestart", (event) => event.preventDefault());
  }

  function handleSettingsChange(settings) {
    const nextViewMode = resolveViewMode(settings.collectionViewMode);
    if (nextViewMode !== viewMode) {
      viewMode = nextViewMode;
      grid.dataset.viewMode = viewMode;
      if (isVisible()) {
        render();
      } else {
        syncChrome?.();
      }
    } else {
      syncHeader();
    }

    const columns = settings[columnsKey][viewMode];
    if (grid.style.getPropertyValue("--collection-grid-columns") !== String(columns)) {
      syncColumns();
      activeDayVirtualizer?.relayout(columns);
    }

    if (settings.locale === locale) {
      return;
    }

    locale = settings.locale;
    if (isVisible()) {
      render();
      return;
    }

    syncChrome?.();
    refreshViewer?.();
  }

  /** Wires the view buttons, the pinch and the settings the views follow. */
  function bind() {
    viewOptions.forEach(({ mode, button }) => {
      button?.appendChild(createZoomDots(mode));
      button?.addEventListener("click", () => handleViewOptionClick(mode), {
        signal: lifecycle.signal,
      });
    });
    bindPinch();
    lifecycle.registerCleanup(subscribeAppSettings(handleSettingsChange));
  }

  const findCard = (paletteId) =>
    /** @type {HTMLElement | null} */ (
      grid.querySelector(`.palette-card[data-palette-id="${CSS.escape(String(paletteId))}"]`)
    );

  /**
   * Where a catch lies in the current view, brought into view if it is mounted:
   * its card, or the pile of its day. The spectrum has no photos to land on.
   * @param {Palette} palette
   */
  function findPrint(palette) {
    if (viewMode === "spectrum") {
      return null;
    }
    const print =
      viewMode === "calendar"
        ? /** @type {HTMLElement | null} */ (
            grid.querySelector(`[data-day="${getPaletteDayKey(palette)}"]`)
          )
        : findCard(palette.id);
    print?.scrollIntoView({ block: "nearest" });
    return print;
  }

  return {
    bind,
    destroyVirtualizer,
    findCard,
    findPrint,
    getColumns,
    getLocale: () => locale,
    getViewMode: () => viewMode,
    getViewerPalettes,
    isSpectrum: () => viewMode === "spectrum",
    render,
    renderKeepingScroll,
    syncHeader,
  };
}
