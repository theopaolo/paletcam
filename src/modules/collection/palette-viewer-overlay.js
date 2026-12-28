import { getIntlLocale, subscribeLocaleChange, t } from "../../i18n.js";
import { reportAppError } from "../error-reporting.js";
import { loadImageElementAsset } from "../image-element-loader.js";
import {
  closeSharedPanel,
  openSharedPanel,
  subscribeSharedPanelClosed,
  subscribeSharedPanelClosing,
} from "../panels/panel-manager.js";
import { isPaletteFavorite } from "./collection-filter.js";
import { FAVORITE_ICON_MARKUP } from "./favorite-icon.js";
import { openNoteEditor } from "./note-editor.js";
import { getPalettePreviewDebugInfo } from "./palette-preview-assets.js";
import { createPrintDressing, fitPrintDressing, setPrintNote } from "./print-dressing.js";
import {
  canFlyPrints,
  createLoosePrint,
  findPrintSpot,
  fitPrint,
  pressSlip,
  vacate,
} from "./print-flight.js";
import { bindPrintHold } from "./print-hold.js";
import { runSessionBoundAction } from "./session-bound-action.js";

const VIEWER_WINDOW_RADIUS = 2;
/** How long a print waits in the air for the viewer's own picture to load. */
const ARRIVAL_LOAD_TIMEOUT_MS = 2000;

const viewerTrack = document.getElementById("catchDetailsTrack");
const shareButton = /** @type {HTMLButtonElement | null} */ (
  document.getElementById("catchDetailsShareButton")
);
const exportButton = /** @type {HTMLButtonElement | null} */ (
  document.getElementById("catchDetailsExportButton")
);
const publishButton = /** @type {HTMLButtonElement | null} */ (
  document.getElementById("catchDetailsPublishButton")
);
const cameraButton = /** @type {HTMLButtonElement | null} */ (
  document.getElementById("catchDetailsCameraButton")
);
const deleteButton = /** @type {HTMLButtonElement | null} */ (
  document.getElementById("catchDetailsDeleteButton")
);
const favoriteButton = /** @type {HTMLButtonElement | null} */ (
  document.getElementById("catchDetailsFavoriteButton")
);
const flipButton = /** @type {HTMLButtonElement | null} */ (
  document.getElementById("catchDetailsFlipButton")
);
const metaContainer = document.getElementById("catchDetailsMeta");
const metaDate = document.getElementById("catchDetailsMetaDate");
const metaPosition = document.getElementById("catchDetailsMetaPosition");

let activeSession;
let hasBoundViewerPanelEvents = false;
let isBusy = false;
let pendingAdjacentPreloadId = 0;
let pendingTrackAlignmentRaf = 0;
let pendingTrackScrollRaf = 0;
let pendingAdjacentPreloadCancel = () => {};
let pendingReturnFocusRaf = 0;
let viewerEventAbortController = null;
let unsubscribeLocaleChange = () => {};
let unsubscribeViewerPanelClosing = () => {};
let unsubscribeViewerPanelClosed = () => {};
let isViewerDestroyed = false;
let versoToolsPromise = null;
/** Ends the arrival in progress, if any. */
let finishArrival = () => {};
let isLeavingForCamera = false;
/** @type {ReturnType<typeof bindPrintHold> | null} */
let printHold = null;

function loadVersoTools() {
  if (!versoToolsPromise) {
    versoToolsPromise = Promise.all([import("../color-name-api.js"), import("./palette-verso.js")])
      .then(([colorNames, paletteVerso]) => ({
        getColorNames: colorNames.getColorNames,
        createPaletteVersoElement: paletteVerso.createPaletteVersoElement,
        createVersoNote: paletteVerso.createVersoNote,
      }))
      .catch((error) => {
        versoToolsPromise = null;
        throw error;
      });
  }
  return versoToolsPromise;
}

function getPublishButtonCopy() {
  return {
    publish: {
      label: t("viewer.action.publishAria"),
      iconName: "publish",
      visibleLabel: t("viewer.action.publishLabel"),
    },
    unpublish: {
      label: t("viewer.action.unpublishAria"),
      iconName: "unpublish",
      visibleLabel: t("viewer.action.unpublishLabel"),
    },
    pending: {
      label: t("viewer.action.unpublishAria"),
      iconName: "unpublish",
      visibleLabel: t("publication.status.pending"),
    },
    rejected: {
      label: t("viewer.action.rejectedAria"),
      iconName: "unpublish",
      visibleLabel: t("viewer.action.rejectedLabel"),
    },
  };
}

function getActionIconMarkup(iconName) {
  if (iconName === "favorite") {
    return FAVORITE_ICON_MARKUP;
  }

  if (iconName === "export") {
    return `
      <svg viewBox="0 0 256 256" aria-hidden="true">
        <path d="M240,136v64a16,16,0,0,1-16,16H32a16,16,0,0,1-16-16V136a16,16,0,0,1,16-16H72a8,8,0,0,1,0,16H32v64H224V136H184a8,8,0,0,1,0-16h40A16,16,0,0,1,240,136Zm-117.66-2.34a8,8,0,0,0,11.32,0l48-48a8,8,0,0,0-11.32-11.32L136,108.69V24a8,8,0,0,0-16,0v84.69L85.66,74.34A8,8,0,0,0,74.34,85.66ZM200,168a12,12,0,1,0-12,12A12,12,0,0,0,200,168Z"></path>
      </svg>
    `;
  }

  if (iconName === "share") {
    return `
      <svg viewBox="0 0 256 256" aria-hidden="true">
        <path d="M212,200a36,36,0,1,1-69.85-12.25l-53-34.05a36,36,0,1,1,0-51.4l53-34a36.09,36.09,0,1,1,8.67,13.45l-53,34.05a36,36,0,0,1,0,24.5l53,34.05A36,36,0,0,1,212,200Z"></path>
      </svg>
    `;
  }

  if (iconName === "publish") {
    return `
      <svg viewBox="0 0 256 256" aria-hidden="true">
        <path d="M224,144v64a8,8,0,0,1-8,8H40a8,8,0,0,1-8-8V144a8,8,0,0,1,16,0v56H208V144a8,8,0,0,1,16,0ZM93.66,77.66,120,51.31V144a8,8,0,0,0,16,0V51.31l26.34,26.35a8,8,0,0,0,11.32-11.32l-40-40a8,8,0,0,0-11.32,0l-40,40A8,8,0,0,0,93.66,77.66Z"></path>
      </svg>
    `;
  }

  if (iconName === "unpublish") {
    return `
      <svg viewBox="0 0 256 256" aria-hidden="true">
        <path d="M216,40H40A16,16,0,0,0,24,56V208a8,8,0,0,0,11.58,7.15L64,200.94l28.42,14.21a8,8,0,0,0,7.16,0L128,200.94l28.42,14.21a8,8,0,0,0,7.16,0L192,200.94l28.42,14.21A8,8,0,0,0,232,208V56A16,16,0,0,0,216,40Zm-58.34,98.34a8,8,0,0,1-11.32,11.32L128,131.31l-18.34,18.35a8,8,0,0,1-11.32-11.32L116.69,120,98.34,101.66a8,8,0,0,1,11.32-11.32L128,108.69l18.34-18.35a8,8,0,0,1,11.32,11.32L139.31,120Z"></path>
      </svg>
    `;
  }

  return `
    <svg viewBox="0 0 256 256" aria-hidden="true">
      <path d="M216,48H176V40a24,24,0,0,0-24-24H104A24,24,0,0,0,80,40v8H40a8,8,0,0,0,0,16h8V208a16,16,0,0,0,16,16H192a16,16,0,0,0,16-16V64h8a8,8,0,0,0,0-16ZM112,168a8,8,0,0,1-16,0V104a8,8,0,0,1,16,0Zm48,0a8,8,0,0,1-16,0V104a8,8,0,0,1,16,0Zm0-120H96V40a8,8,0,0,1,8-8h48a8,8,0,0,1,8,8Z"></path>
    </svg>
  `;
}

function hydrateViewerActionButton(button, { label, iconName, visibleLabel = "" }) {
  if (!button) {
    return;
  }

  button.setAttribute("aria-label", label);
  const labelMarkup = visibleLabel
    ? `<span class="palette-action-label">${visibleLabel}</span>`
    : "";
  button.innerHTML = `${getActionIconMarkup(iconName)}${labelMarkup}`;
}

function clampIndex(index, length) {
  if (!Number.isFinite(index) || length <= 0) {
    return 0;
  }

  return Math.max(0, Math.min(Math.round(index), length - 1));
}

function getActivePalette() {
  if (!activeSession || activeSession.palettes.length === 0) {
    return null;
  }

  return activeSession.palettes[activeSession.activeIndex] ?? null;
}

function getActiveSlideState() {
  if (!activeSession) {
    return null;
  }

  return activeSession.slideStates.get(activeSession.activeIndex) ?? null;
}

function getPublishAction(palette = getActivePalette()) {
  if (!palette) {
    return "publish";
  }

  return activeSession?.getPublishAction?.(palette) === "unpublish" ? "unpublish" : "publish";
}

/* What the pill shows: publish / unpublish, or a moderation state. Under
   review it still taps to withdraw; rejected is final, so canPublish turns
   the pill off. */
function getPublishPillState(palette = getActivePalette()) {
  const action = getPublishAction(palette);
  const tone = palette ? activeSession?.getPublicationMeta?.(palette)?.tone : null;
  if (tone === "rejected") {
    return "rejected";
  }

  return action === "unpublish" && tone === "pending" ? "pending" : action;
}

// Previews only need a palette and a session that can supply the asset; the
// per-slide load state tracks whether fetching it actually succeeds.
function canLoadPreview(palette) {
  return Boolean(palette) && typeof activeSession?.getPreviewAsset === "function";
}

function isRalCapture(palette = getActivePalette()) {
  return palette?.captureMode === "ral";
}

function getCapability(capabilityName, palette = getActivePalette()) {
  if (!palette) {
    return false;
  }

  const capability = activeSession?.[capabilityName];
  return typeof capability === "function" ? Boolean(capability(palette)) : true;
}

function clearPendingTrackAlignment() {
  if (!pendingTrackAlignmentRaf) {
    return;
  }

  window.cancelAnimationFrame(pendingTrackAlignmentRaf);
  pendingTrackAlignmentRaf = 0;
}

function clearPendingTrackScroll() {
  if (!pendingTrackScrollRaf) {
    return;
  }

  window.cancelAnimationFrame(pendingTrackScrollRaf);
  pendingTrackScrollRaf = 0;
}

function clearPendingAdjacentPreload() {
  pendingAdjacentPreloadId += 1;
  pendingAdjacentPreloadCancel();
  pendingAdjacentPreloadCancel = () => {};
}

function clearPendingReturnFocus() {
  if (!pendingReturnFocusRaf) {
    return;
  }

  window.cancelAnimationFrame(pendingReturnFocusRaf);
  pendingReturnFocusRaf = 0;
}

function syncPublishButtonGlow() {
  if (!publishButton) {
    return;
  }

  const colors = getActivePalette()?.colors;
  if (!Array.isArray(colors) || colors.length === 0) {
    publishButton.style.removeProperty("--publish-glow-gradient");
    return;
  }

  const stops = colors.map((color) => `rgb(${color.r} ${color.g} ${color.b})`);
  stops.push(stops[0]);
  publishButton.style.setProperty(
    "--publish-glow-gradient",
    `linear-gradient(90deg, ${stops.join(", ")})`,
  );
}

function syncPublishButtonCopy() {
  const pillState = getPublishPillState();
  hydrateViewerActionButton(publishButton, getPublishButtonCopy()[pillState]);
  // pending keeps the quiet "unpublish" look; only "publish" glows.
  publishButton?.setAttribute(
    "data-publish-state",
    pillState === "pending" ? "unpublish" : pillState,
  );
  syncPublishButtonGlow();
}

function syncFavoriteButton() {
  if (!favoriteButton) {
    return;
  }

  const isFavorite = isPaletteFavorite(getActivePalette());
  getActiveSlideState()?.flip.classList.toggle("is-favorite", isFavorite);
  // A session can name the star for what it does there: "collect" in the community.
  const labels = activeSession?.getFavoriteLabels?.() ?? {
    favorite: t("viewer.action.favoriteAria"),
    unfavorite: t("viewer.action.unfavoriteAria"),
  };
  favoriteButton.setAttribute("aria-pressed", String(isFavorite));
  hydrateViewerActionButton(favoriteButton, {
    label: isFavorite ? labels.unfavorite : labels.favorite,
    iconName: "favorite",
  });
}

function syncActionButtons() {
  // Someone else's catch: it can be looked at and turned over, nothing more.
  const isReadOnly = Boolean(activeSession?.readOnly);
  if (shareButton) {
    shareButton.hidden = isReadOnly;
    shareButton.disabled = isReadOnly || isBusy || !getCapability("canShare");
  }

  if (exportButton) {
    const hideExportButton = isReadOnly || !getCapability("canExport");
    exportButton.hidden = hideExportButton;
    exportButton.disabled = hideExportButton || isBusy;
  }

  if (publishButton) {
    const hidePublishButton = isReadOnly || isRalCapture();
    publishButton.hidden = hidePublishButton;
    publishButton.disabled = hidePublishButton || isBusy || !getCapability("canPublish");
  }

  if (deleteButton) {
    deleteButton.hidden = isReadOnly;
    deleteButton.disabled = isReadOnly || isBusy || !getCapability("canDelete");
  }

  if (favoriteButton) {
    // Read-only keeps the star when the session gives it a job (collecting).
    const hideFavoriteButton = typeof activeSession?.onToggleFavorite !== "function";
    favoriteButton.hidden = hideFavoriteButton;
    favoriteButton.disabled = hideFavoriteButton || isBusy;
  }
}

function formatPaletteTimestamp(timestamp) {
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) {
    return "";
  }

  return new Intl.DateTimeFormat(getIntlLocale(), {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

function syncViewerMeta() {
  if (!metaContainer) {
    return;
  }

  const palette = getActivePalette();
  if (!activeSession || !palette) {
    metaContainer.hidden = true;
    return;
  }

  metaContainer.hidden = false;

  if (metaDate) {
    const dateLabel = formatPaletteTimestamp(palette.timestamp);
    const publicationLabel = activeSession.readOnly
      ? ""
      : {
          pending: t("publication.status.pending"),
          rejected: t("viewer.action.rejectedLabel"),
          unpublish: t("viewer.meta.published"),
        }[getPublishPillState(palette)];
    const text = [dateLabel, publicationLabel].filter(Boolean).join(" · ");
    const attribution = activeSession.getAttribution?.(palette) ?? null;
    if (attribution?.label) {
      // The author is a link to their page; rebuilt per catch, so no stale href lingers.
      const author = document.createElement("a");
      author.className = "palette-viewer-meta-author";
      author.textContent = attribution.label;
      if (attribution.href) {
        author.href = attribution.href;
        author.target = "_blank";
        author.rel = "noopener noreferrer";
      }
      metaDate.replaceChildren(author, ...(text ? [` · ${text}`] : []));
    } else {
      metaDate.textContent = text;
    }
  }

  if (metaPosition) {
    const total = activeSession.palettes.length;
    const current = activeSession.activeIndex + 1;
    const showPosition = total > 1 && activeSession.showPosition !== false;
    metaPosition.hidden = !showPosition;
    metaPosition.textContent = showPosition ? `${current} / ${total}` : "";
    metaPosition.setAttribute("aria-label", t("viewer.meta.positionAria", { current, total }));
  }
}

/* One flip control drives whichever slide is on screen; it mirrors that
   slide's state, and hides for captures that have no verso (RAL, mono). */
function syncFlipButton() {
  if (!flipButton) {
    return;
  }

  const slideState = getActiveSlideState();
  const canFlip = typeof slideState?.toggleFlip === "function";
  flipButton.hidden = !canFlip;
  flipButton.disabled = !canFlip;
  flipButton.setAttribute("aria-pressed", String(Boolean(slideState?.isFlipped)));
}

function syncViewerChrome() {
  syncPublishButtonCopy();
  syncFavoriteButton();
  syncActionButtons();
  syncFlipButton();
  syncViewerMeta();
}

function setBusy(nextBusy) {
  isBusy = nextBusy;
  syncActionButtons();
}

function canPaletteFlip(palette) {
  return !isRalCapture(palette) && Array.isArray(palette?.colors) && palette.colors.length >= 2;
}

async function buildSlideVerso(slideState) {
  const palette = activeSession?.palettes[slideState.index];
  if (!palette || slideState.versoBuildState !== "idle") {
    return;
  }

  slideState.versoBuildState = "building";
  slideState.versoNote = palette.note;
  let names = [];
  let createPaletteVersoElement;
  try {
    const versoTools = await loadVersoTools();
    createPaletteVersoElement = versoTools.createPaletteVersoElement;
    names = await versoTools.getColorNames(palette.colors);
  } catch (_error) {
    names = [];
  }

  if (
    slideState.versoBuildState !== "building" ||
    activeSession?.slideStates?.get(slideState.index) !== slideState
  ) {
    return;
  }

  const verso = createPaletteVersoElement?.(palette, names, {
    notePrompt: canWriteNote() ? t("viewer.note.placeholder") : "",
  });
  if (verso) {
    slideState.versoFace.replaceChildren(verso);
  }
  slideState.versoBuildState = "built";
}

function canWriteNote() {
  return typeof activeSession?.onSaveNote === "function";
}

/* The slip leaves the card while it is written on: hidden in place, so the
   sheet reads as that same slip lifted closer. */
function editSlideNote(slideState) {
  const session = activeSession;
  const { versoFace } = slideState;
  const palette = session.palettes[slideState.index];
  const getSlip = () => versoFace.querySelector(".palette-verso-note");
  const didOpen = openNoteEditor({
    palette,
    photoSource: slideState.loadState === "loaded" ? slideState.image.src : "",
    getSlip,
    onSave: async (text) => {
      const isSaved = await session.onSaveNote(palette, text);
      if (isSaved) {
        const { createVersoNote } = await loadVersoTools();
        slideState.versoNote = palette.note;
        setPrintNote(slideState.dressing, palette.note);
        getSlip()?.replaceWith(createVersoNote(palette, t("viewer.note.placeholder")));
      }
      return isSaved;
    },
    onClosed: () => versoFace.classList.remove("is-lifted"),
  });
  versoFace.classList.toggle("is-lifted", didOpen);
}

/* Restart the dip that pulls the card back while it turns; dropping the class
   and reading a layout box in between makes back-to-back taps replay it. */
function playFlipDip(flip) {
  flip.classList.remove("is-turning");
  void flip.offsetWidth;
  flip.classList.add("is-turning");
}

function setSlideFlipped(slideState, isFlipped) {
  slideState.isFlipped = isFlipped;
  slideState.flip.classList.toggle("is-flipped", isFlipped);
  slideState.flip.setAttribute("aria-pressed", String(isFlipped));
  if (slideState === getActiveSlideState()) {
    syncFlipButton();
  }
}

function createSlideState(palette, index) {
  const slide = document.createElement("article");
  slide.className = "palette-viewer-slide";
  slide.dataset.index = String(index);

  const image = document.createElement("img");
  image.className = "palette-viewer-image";
  image.alt = t("viewer.previewAlt");
  image.decoding = "async";
  image.hidden = true;

  const status = document.createElement("p");
  status.className = "palette-viewer-status";
  status.textContent = canLoadPreview(palette) ? "" : t("viewer.previewUnavailable");

  const flip = document.createElement("button");
  flip.type = "button";
  flip.className = "palette-viewer-flip";
  flip.setAttribute("aria-pressed", "false");
  flip.setAttribute("aria-label", t("viewer.flipAria"));

  const rectoFace = document.createElement("div");
  rectoFace.className = "palette-viewer-face palette-viewer-face--recto";
  const dressing = createPrintDressing(palette.note);
  image.addEventListener("load", () => fitPrintDressing(flip, image));
  rectoFace.append(image, dressing, status);
  flip.classList.toggle("is-favorite", isPaletteFavorite(palette));

  const versoFace = document.createElement("div");
  versoFace.className = "palette-viewer-face palette-viewer-face--verso";

  flip.append(rectoFace, versoFace);
  // Moved by the fingers (print-hold.js), so the turn stays the flip's own.
  const holder = document.createElement("div");
  holder.className = "palette-viewer-holder";
  holder.appendChild(flip);
  slide.appendChild(holder);

  const slideState = {
    index,
    paletteId: palette.id,
    slide,
    holder,
    flip,
    versoFace,
    image,
    dressing,
    status,
    isFlipped: false,
    versoBuildState: canPaletteFlip(palette) ? "idle" : "unavailable",
    /** @type {string | null | undefined} the note on the built verso */
    versoNote: undefined,
    loadState: canLoadPreview(palette) ? "idle" : "unavailable",
    requestId: 0,
    /** @type {(() => void) | null} set only when the palette has a verso */
    toggleFlip: null,
  };

  if (canPaletteFlip(palette)) {
    slideState.toggleFlip = () => {
      flip.classList.remove("is-peeking");
      playFlipDip(flip);
      void buildSlideVerso(slideState);
      setSlideFlipped(slideState, !slideState.isFlipped);
    };
    flip.addEventListener("click", (event) => {
      const target = /** @type {Element} */ (event.target);
      if (canWriteNote() && target.closest?.(".palette-verso-note")) {
        editSlideNote(slideState);
        return;
      }
      slideState.toggleFlip?.();
    });
    if (activeSession?.startOnVerso) {
      void buildSlideVerso(slideState);
      setSlideFlipped(slideState, true);
    }
  } else {
    flip.disabled = true;
  }

  return slideState;
}

function disposeSlideState(slideState) {
  slideState.requestId += 1;
  slideState.versoBuildState = "disposed";
  slideState.image.removeAttribute("src");
}

function createViewerSpacer(slideCount) {
  const spacer = document.createElement("div");
  spacer.className = "palette-viewer-spacer";
  spacer.setAttribute("aria-hidden", "true");
  spacer.style.setProperty("--viewer-spacer-width", `${Math.max(0, slideCount) * 100}%`);
  return spacer;
}

function renderViewerWindow({ reset = false } = {}) {
  if (!viewerTrack || !activeSession) {
    return;
  }

  const session = activeSession;
  const firstIndex = Math.max(0, session.activeIndex - VIEWER_WINDOW_RADIUS);
  const lastIndex = Math.min(
    session.palettes.length - 1,
    session.activeIndex + VIEWER_WINDOW_RADIUS,
  );
  const previousStates = reset ? new Map() : session.slideStates;
  if (reset) {
    session.slideStates.forEach(disposeSlideState);
  }
  const nextStates = new Map();
  const children = [createViewerSpacer(firstIndex)];

  for (let index = firstIndex; index <= lastIndex; index += 1) {
    const palette = session.palettes[index];
    const previous = previousStates.get(index);
    const slideState =
      previous?.paletteId === palette?.id ? previous : createSlideState(palette, index);
    if (previous && previous !== slideState) {
      disposeSlideState(previous);
    }
    nextStates.set(index, slideState);
    children.push(slideState.slide);
  }

  previousStates.forEach((slideState, index) => {
    if (!nextStates.has(index)) {
      disposeSlideState(slideState);
    }
  });

  children.push(createViewerSpacer(session.palettes.length - lastIndex - 1));
  session.slideStates = nextStates;
  viewerTrack.replaceChildren(...children);
  if (printHold?.getHeld() !== getActiveSlideState()) {
    printHold?.release();
  }
}

async function loadSlideAsset(index) {
  if (!activeSession) {
    return;
  }

  const palette = activeSession.palettes[index];
  const slideState = activeSession.slideStates.get(index);
  if (
    !palette ||
    !slideState ||
    slideState.loadState === "loading" ||
    slideState.loadState === "loaded" ||
    slideState.loadState === "unavailable"
  ) {
    return;
  }

  const session = activeSession;
  slideState.loadState = "loading";
  slideState.requestId += 1;
  const requestId = slideState.requestId;
  slideState.status.textContent = t("viewer.loading");
  let previewAsset = null;

  try {
    const asset = await session.getPreviewAsset(palette);
    previewAsset = asset;
    if (
      activeSession !== session ||
      session.slideStates.get(index) !== slideState ||
      slideState.requestId !== requestId
    ) {
      return;
    }

    await loadImageElementAsset(slideState.image, asset);
    if (
      activeSession !== session ||
      session.slideStates.get(index) !== slideState ||
      slideState.requestId !== requestId
    ) {
      return;
    }

    slideState.image.hidden = false;
    slideState.status.textContent = "";
    slideState.loadState = "loaded";
  } catch (error) {
    if (
      activeSession !== session ||
      session.slideStates.get(index) !== slideState ||
      slideState.requestId !== requestId
    ) {
      return;
    }

    slideState.image.hidden = true;
    slideState.image.removeAttribute("src");
    slideState.status.textContent = t("viewer.previewUnavailable");
    slideState.loadState = "error";
    reportAppError(error, {
      logMessage: "Failed to load palette viewer preview.",
      consoleMessage: `Failed to load palette viewer preview for palette ${palette.id}:`,
      clientLogKey: "preview-viewer-failure",
      clientLogThrottleMs: 15000,
      context: getPalettePreviewDebugInfo(palette, previewAsset, "viewer"),
    });
  }
}

function syncSlideCopy() {
  activeSession?.slideStates?.forEach((slideState) => {
    slideState.image.alt = t("viewer.previewAlt");
    slideState.flip.setAttribute("aria-label", t("viewer.flipAria"));

    if (slideState.loadState === "loading") {
      slideState.status.textContent = t("viewer.loading");
      return;
    }

    if (slideState.loadState === "unavailable" || slideState.loadState === "error") {
      slideState.status.textContent = t("viewer.previewUnavailable");
    }
  });
}

/* Build the back face while the slide sits idle. Left to the first tap, the
   verso module import and the color-name lookup would land in the middle of
   the turn and cost it frames. */
function warmActiveVerso() {
  const session = activeSession;
  const slideState = getActiveSlideState();
  if (slideState?.versoBuildState !== "idle") {
    return;
  }

  const runWarmup = () => {
    if (activeSession !== session || getActiveSlideState() !== slideState) {
      return;
    }

    void buildSlideVerso(slideState);
  };

  if (typeof window.requestIdleCallback === "function") {
    window.requestIdleCallback(runWarmup, { timeout: 500 });
    return;
  }

  window.setTimeout(runWarmup, 0);
}

function preloadNearbySlides() {
  if (!activeSession) {
    return;
  }

  const session = activeSession;
  const activeIndex = session.activeIndex;
  const activeLoad = loadSlideAsset(activeIndex);
  const nextIndex = activeIndex + 1;
  const previousIndex = activeIndex - 1;
  clearPendingAdjacentPreload();
  const preloadId = pendingAdjacentPreloadId;

  void activeLoad.finally(() => {
    if (activeSession !== session || pendingAdjacentPreloadId !== preloadId) {
      return;
    }

    warmActiveVerso();
    if (nextIndex < session.palettes.length) {
      void loadSlideAsset(nextIndex);
    }
  });

  if (previousIndex < 0) {
    return;
  }

  const runPreviousPreload = () => {
    pendingAdjacentPreloadCancel = () => {};
    if (activeSession !== session || pendingAdjacentPreloadId !== preloadId) {
      return;
    }

    void loadSlideAsset(previousIndex);
  };

  if (typeof window.requestIdleCallback === "function") {
    const idleId = window.requestIdleCallback(runPreviousPreload, { timeout: 200 });
    pendingAdjacentPreloadCancel = () => window.cancelIdleCallback?.(idleId);
    return;
  }

  const timeoutId = window.setTimeout(runPreviousPreload, 0);
  pendingAdjacentPreloadCancel = () => window.clearTimeout(timeoutId);
}

function playFlipPeekHint() {
  const slideState = getActiveSlideState();
  if (!slideState || slideState.flip.disabled || slideState.isFlipped) {
    return;
  }

  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    return;
  }

  slideState.flip.classList.add("is-peeking");
  slideState.flip.addEventListener(
    "animationend",
    () => slideState.flip.classList.remove("is-peeking"),
    { once: true },
  );
}

/** @param {ScrollBehavior} [behavior] */
function scrollToActiveSlide(behavior = "auto") {
  if (!viewerTrack || !activeSession) {
    return;
  }

  const left = viewerTrack.clientWidth * activeSession.activeIndex;
  if (typeof viewerTrack.scrollTo === "function") {
    viewerTrack.scrollTo({ left, behavior });
    return;
  }

  viewerTrack.scrollLeft = left;
}

function scheduleTrackAlignment() {
  clearPendingTrackAlignment();
  pendingTrackAlignmentRaf = window.requestAnimationFrame(() => {
    pendingTrackAlignmentRaf = 0;
    scrollToActiveSlide();
    preloadNearbySlides();
  });
}

function updateActiveIndex(nextIndex) {
  if (!activeSession) {
    return;
  }

  const clampedIndex = clampIndex(nextIndex, activeSession.palettes.length);
  if (clampedIndex === activeSession.activeIndex) {
    return;
  }

  activeSession.activeIndex = clampedIndex;
  renderViewerWindow();
  syncViewerChrome();
  preloadNearbySlides();
  activeSession.onActiveIndexChange?.(clampedIndex, activeSession.palettes.length);
}

function getTrackActiveIndex() {
  if (!viewerTrack || !activeSession || viewerTrack.clientWidth <= 0) {
    return activeSession?.activeIndex ?? 0;
  }

  return clampIndex(
    viewerTrack.scrollLeft / viewerTrack.clientWidth,
    activeSession.palettes.length,
  );
}

function syncSessionPalettes({
  preferredPaletteId = null,
  fallbackIndex = activeSession?.activeIndex ?? 0,
} = {}) {
  if (!activeSession) {
    return false;
  }

  const nextPalettes =
    typeof activeSession.getPalettes === "function"
      ? activeSession.getPalettes()
      : activeSession.palettes;

  if (!Array.isArray(nextPalettes) || nextPalettes.length === 0) {
    closePaletteViewerOverlay();
    return false;
  }

  let nextIndex = clampIndex(fallbackIndex, nextPalettes.length);
  if (preferredPaletteId !== null && preferredPaletteId !== undefined) {
    const preferredIndex = nextPalettes.findIndex((palette) => palette.id === preferredPaletteId);
    if (preferredIndex >= 0) {
      nextIndex = preferredIndex;
    }
  }

  // A background refresh (next feed page, sync, moderation poll) must not
  // rebuild the slide under the finger: slides whose palette is still in the
  // session keep their image and their flipped side, at their new index.
  const previousStatesByPaletteId = new Map();
  activeSession.slideStates.forEach((slideState) => {
    previousStatesByPaletteId.set(slideState.paletteId, slideState);
  });
  const keptStates = new Map();
  nextPalettes.forEach((palette, index) => {
    const slideState = previousStatesByPaletteId.get(palette?.id);
    // A load in flight answers to the index it started at, so a moved slide
    // that is still loading starts over.
    if (slideState && (slideState.index === index || slideState.loadState !== "loading")) {
      slideState.index = index;
      slideState.slide.dataset.index = String(index);
      // Another device may have rewritten the note on a verso already built.
      if (slideState.versoBuildState === "built" && slideState.versoNote !== palette.note) {
        slideState.versoBuildState = "idle";
      }
      setPrintNote(slideState.dressing, palette.note);
      slideState.flip.classList.toggle("is-favorite", isPaletteFavorite(palette));
      keptStates.set(index, slideState);
      previousStatesByPaletteId.delete(palette.id);
    }
  });
  previousStatesByPaletteId.forEach(disposeSlideState);

  activeSession.palettes = [...nextPalettes];
  activeSession.activeIndex = nextIndex;
  activeSession.slideStates = keptStates;
  renderViewerWindow();
  syncViewerChrome();
  scheduleTrackAlignment();
  return true;
}

function getSlidePrintBox(slideState, image) {
  return fitPrint(
    slideState.flip.getBoundingClientRect(),
    image.naturalHeight / image.naturalWidth,
  );
}

/** Resolves once the slide shows its picture, or when waiting longer is pointless. */
function waitForSlideImage(slideState) {
  return new Promise((resolve) => {
    const startedAt = performance.now();
    const check = () => {
      if (
        ["loaded", "error", "unavailable"].includes(slideState.loadState) ||
        slideState.versoBuildState === "disposed" ||
        performance.now() - startedAt > ARRIVAL_LOAD_TIMEOUT_MS
      ) {
        resolve(slideState.loadState === "loaded");
        return;
      }
      window.requestAnimationFrame(check);
    };
    check();
  });
}

/**
 * Brings the active print in from where it lies. It flies as the picture that
 * was tapped and lands on the slide, which takes over once its own is loaded.
 * @param {HTMLElement | null | undefined} origin
 */
async function playArrival(origin) {
  finishArrival();
  const session = activeSession;
  const slideState = getActiveSlideState();
  const spot = canFlyPrints() && !slideState?.isFlipped ? findPrintSpot(origin) : null;
  if (!session || !slideState || !spot) {
    return;
  }

  let isOver = false;
  let print = null;
  const putBack = vacate(spot);
  slideState.slide.classList.add("is-arriving");
  const finish = () => {
    if (isOver) {
      return;
    }
    isOver = true;
    window.removeEventListener("pointerdown", finish, { capture: true });
    slideState.slide.classList.remove("is-arriving");
    print?.remove();
    putBack();
  };
  finishArrival = finish;
  // A swipe or a tap on a control does not wait for the landing.
  window.addEventListener("pointerdown", finish, { capture: true });

  const isLoaded = waitForSlideImage(slideState);
  if (!spot.image && !(await isLoaded)) {
    finish();
    return;
  }
  const picture = spot.image ?? slideState.image;
  if (isOver || activeSession !== session) {
    finish();
    return;
  }

  const copy = /** @type {HTMLImageElement} */ (picture.cloneNode());
  copy.className = "palette-card-image";
  copy.hidden = false;
  copy.removeAttribute("id");
  copy.removeAttribute("style");
  print = createLoosePrint(
    [copy, slideState.dressing.cloneNode(true)],
    getSlidePrintBox(slideState, picture),
  );
  fitPrintDressing(print.element, picture);
  print.element.classList.toggle("is-favorite", slideState.flip.classList.contains("is-favorite"));
  await print.liftFrom(spot);
  await isLoaded;
  finish();
}

/** A loose copy of the active print, on whichever side it shows, in its place. */
function copyActivePrint() {
  const slideState = getActiveSlideState();
  if (!slideState || slideState.loadState !== "loaded" || !canFlyPrints()) {
    return null;
  }
  const pose = printHold?.release();
  const frame = slideState.flip.getBoundingClientRect();
  if (!frame.width) {
    return null;
  }
  const box = getSlidePrintBox(slideState, slideState.image);
  const copy = /** @type {HTMLElement} */ (slideState.flip.cloneNode(true));
  copy.classList.remove("is-peeking", "is-turning");
  Object.assign(copy.style, {
    position: "absolute",
    left: `${frame.left - box.left}px`,
    top: `${frame.top - box.top}px`,
    width: `${frame.width}px`,
    height: `${frame.height}px`,
  });
  const print = createLoosePrint([copy], box, pose);
  return {
    ...print,
    /** A print seen from the back turns over on its way. */
    faceUp() {
      void copy.offsetWidth;
      copy.classList.remove("is-flipped");
    },
  };
}

/** Sends the active print back to its place while the viewer fades out. */
async function playReturn() {
  const palette = getActivePalette();
  const origin = palette ? activeSession?.getOrigin?.(palette) : null;
  // On the way to the camera its gallery closes too: there is no place to land.
  if (!origin || (isLeavingForCamera && origin.closest("shared-panel"))) {
    return;
  }
  const spot = findPrintSpot(origin);
  const print = spot && copyActivePrint();
  if (!spot || !print) {
    return;
  }
  const putBack = vacate(spot);
  print.faceUp();
  await print.returnTo(spot);
  putBack();
  print.remove();
}

/**
 * Throws the active print onto the undo slip once the deletion is staged, and
 * lets the next one step in.
 * @param {(palette: Palette, photoSource: string) => Promise<HTMLElement | null>} onDelete
 * @param {Palette} palette
 */
async function throwAway(onDelete, palette) {
  finishArrival();
  const slideState = getActiveSlideState();
  const print = copyActivePrint();
  let thumbnail = null;
  if (print) {
    print.faceUp();
    print.pickUp();
    // Deleting redraws the gallery behind the viewer, long enough to be felt.
    // One painted frame first, and the print is already moving meanwhile.
    await new Promise((resolve) => {
      window.requestAnimationFrame(() => window.setTimeout(resolve));
    });
  }
  try {
    thumbnail = await onDelete(
      palette,
      slideState?.loadState === "loaded" ? slideState.image.src : "",
    );
  } catch (error) {
    print?.remove();
    throw error;
  }
  if (!print) {
    return;
  }
  const spot = findPrintSpot(thumbnail);
  const putBack = vacate(spot);
  void print.toss(spot).then(() => {
    putBack();
    pressSlip(spot);
    void print.melt();
  });
}

function playStepIn() {
  if (canFlyPrints()) {
    getActiveSlideState()?.flip.animate?.(
      [
        { opacity: 0, scale: 0.94 },
        { opacity: 1, scale: 1 },
      ],
      {
        duration: 280,
        easing: "ease-out",
      },
    );
  }
}

function resetViewerFrame() {
  clearPendingTrackAlignment();
  clearPendingTrackScroll();
  printHold?.release();
  if (viewerTrack) {
    viewerTrack.innerHTML = "";
    viewerTrack.scrollLeft = 0;
  }

  syncFlipButton();
  syncViewerMeta();
}

async function runAction(actionName) {
  if (isBusy || !activeSession) {
    return;
  }

  const palette = getActivePalette();
  const session = activeSession;
  const action = session[actionName];
  const fallbackIndex = session.activeIndex;
  const paletteId = palette?.id ?? null;
  if (!palette || typeof action !== "function") {
    return;
  }

  setBusy(true);
  await runSessionBoundAction({
    isCurrent: () => activeSession === session,
    run: () => (actionName === "onDelete" ? throwAway(session.onDelete, palette) : action(palette)),
    onCurrentSuccess: () => {
      if (actionName === "onPublish") {
        syncSessionPalettes({
          preferredPaletteId: paletteId,
          fallbackIndex,
        });
        return;
      }

      if (actionName === "onDelete") {
        syncSessionPalettes({ fallbackIndex });
        playStepIn();
        return;
      }

      syncViewerChrome();
    },
    onCurrentFinally: () => setBusy(false),
  });
}

function handleTrackScroll() {
  if (pendingTrackScrollRaf) {
    return;
  }

  pendingTrackScrollRaf = window.requestAnimationFrame(() => {
    pendingTrackScrollRaf = 0;
    updateActiveIndex(getTrackActiveIndex());
  });
}

function handleWindowResize() {
  if (!activeSession) {
    return;
  }

  printHold?.release();
  scheduleTrackAlignment();
}

function handleViewerPanelClosing() {
  clearPendingAdjacentPreload();
  clearPendingReturnFocus();
  finishArrival();
  void playReturn();
  const returnFocusTarget = activeSession?.returnFocusTarget;
  const connectedReturnFocusTarget = returnFocusTarget?.isConnected
    ? returnFocusTarget
    : returnFocusTarget?.id
      ? document.getElementById(returnFocusTarget.id)
      : null;
  activeSession = undefined;
  setBusy(false);
  if (connectedReturnFocusTarget) {
    pendingReturnFocusRaf = window.requestAnimationFrame(() => {
      pendingReturnFocusRaf = 0;
      connectedReturnFocusTarget.focus({ preventScroll: true });
    });
  }
}

function handleViewerPanelClosed() {
  resetViewerFrame();
}

function handleLocaleChange() {
  hydrateViewerActionButton(shareButton, {
    label: t("viewer.action.shareAria"),
    iconName: "share",
  });
  hydrateViewerActionButton(exportButton, {
    label: t("viewer.action.exportAria"),
    iconName: "export",
  });
  hydrateViewerActionButton(deleteButton, {
    label: t("viewer.action.deleteAria"),
    iconName: "delete",
  });
  flipButton?.setAttribute("aria-label", t("viewer.flipAria"));
  syncPublishButtonCopy();
  syncFavoriteButton();
  syncSlideCopy();
  syncViewerMeta();
}

function bindViewerPanelEvents() {
  if (hasBoundViewerPanelEvents || isViewerDestroyed) {
    return;
  }

  hasBoundViewerPanelEvents = true;
  viewerEventAbortController = new AbortController();
  const { signal } = viewerEventAbortController;
  handleLocaleChange();

  shareButton?.addEventListener(
    "click",
    () => {
      void runAction("onShare");
    },
    { signal },
  );
  exportButton?.addEventListener(
    "click",
    () => {
      const slideState = getActiveSlideState();
      if (slideState?.isFlipped && typeof activeSession?.onExportVerso === "function") {
        void runAction("onExportVerso");
        return;
      }

      void runAction("onExport");
    },
    { signal },
  );
  publishButton?.addEventListener(
    "click",
    () => {
      void runAction("onPublish");
    },
    { signal },
  );
  deleteButton?.addEventListener(
    "click",
    () => {
      void runAction("onDelete");
    },
    { signal },
  );
  favoriteButton?.addEventListener(
    "click",
    () => {
      void runAction("onToggleFavorite");
    },
    { signal },
  );
  flipButton?.addEventListener(
    "click",
    () => {
      getActiveSlideState()?.toggleFlip?.();
    },
    { signal },
  );
  cameraButton?.addEventListener(
    "click",
    () => {
      isLeavingForCamera = true;
      closePaletteViewerOverlay();
      isLeavingForCamera = false;
      closeSharedPanel("collection");
      closeSharedPanel("community");
    },
    { signal },
  );
  viewerTrack?.addEventListener("scroll", handleTrackScroll, { passive: true, signal });
  if (viewerTrack) {
    printHold = bindPrintHold({
      track: viewerTrack,
      getActiveSlide: getActiveSlideState,
      alignTrack: scrollToActiveSlide,
      signal,
    });
  }
  window.addEventListener("resize", handleWindowResize, { signal });
  unsubscribeLocaleChange = subscribeLocaleChange(handleLocaleChange);
  unsubscribeViewerPanelClosing = subscribeSharedPanelClosing(
    "catch-details",
    handleViewerPanelClosing,
  );
  unsubscribeViewerPanelClosed = subscribeSharedPanelClosed(
    "catch-details",
    handleViewerPanelClosed,
  );
}

/** @param {PaletteViewerOpenOptions} options */
export function openPaletteViewerOverlay({
  palettes = [],
  initialIndex = 0,
  startOnVerso = false,
  getPalettes,
  getPreviewAsset,
  onShare,
  onExport,
  onExportVerso,
  onPublish,
  onDelete,
  onToggleFavorite,
  onSaveNote,
  getPublishAction,
  getPublicationMeta,
  canShare,
  canExport,
  canPublish,
  canDelete,
  readOnly = false,
  showPosition = true,
  getAttribution,
  getFavoriteLabels,
  onActiveIndexChange,
  origin,
  getOrigin,
  returnFocusTarget: requestedReturnFocusTarget,
}) {
  if (isViewerDestroyed) {
    return false;
  }

  const returnFocusTarget =
    requestedReturnFocusTarget instanceof HTMLElement
      ? requestedReturnFocusTarget
      : document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
  bindViewerPanelEvents();

  if (!Array.isArray(palettes) || palettes.length === 0 || typeof getPreviewAsset !== "function") {
    return;
  }

  activeSession = {
    palettes: [...palettes],
    activeIndex: clampIndex(initialIndex, palettes.length),
    startOnVerso,
    slideStates: new Map(),
    getPalettes,
    getPreviewAsset,
    onShare,
    onExport,
    onExportVerso,
    onPublish,
    onDelete,
    onToggleFavorite,
    onSaveNote,
    getPublishAction,
    getPublicationMeta,
    canShare,
    canExport,
    canPublish,
    canDelete,
    readOnly,
    showPosition,
    getAttribution,
    getFavoriteLabels,
    onActiveIndexChange,
    getOrigin,
    returnFocusTarget,
  };

  resetViewerFrame();
  renderViewerWindow();
  syncViewerChrome();
  setBusy(false);
  openSharedPanel("catch-details", { closeOtherPanels: false, returnFocusTarget });
  scheduleTrackAlignment();
  // The print lands on its slide, which has to be the one on screen by then.
  scrollToActiveSlide();
  const openedSession = activeSession;
  void playArrival(origin).then(() => {
    if (activeSession === openedSession) {
      playFlipPeekHint();
    }
  });
  onActiveIndexChange?.(activeSession.activeIndex, activeSession.palettes.length);
  return true;
}

export function refreshPaletteViewerOverlay(options = {}) {
  if (!activeSession) {
    return false;
  }

  const currentPalette = getActivePalette();
  const didSync = syncSessionPalettes({
    preferredPaletteId: options.preferredPaletteId ?? currentPalette?.id ?? null,
    fallbackIndex: options.fallbackIndex ?? activeSession.activeIndex,
  });
  if (didSync && options.arriveFrom) {
    scrollToActiveSlide();
    void playArrival(options.arriveFrom);
  }
  return didSync;
}

export function closePaletteViewerOverlay() {
  closeSharedPanel("catch-details");
}

export function destroyPaletteViewerOverlay() {
  if (isViewerDestroyed) {
    return false;
  }

  isViewerDestroyed = true;
  clearPendingAdjacentPreload();
  clearPendingTrackAlignment();
  clearPendingTrackScroll();
  clearPendingReturnFocus();
  activeSession?.slideStates?.forEach((slideState) => {
    slideState.requestId += 1;
    slideState.versoBuildState = "disposed";
  });
  activeSession = undefined;
  isBusy = false;
  viewerEventAbortController?.abort();
  viewerEventAbortController = null;
  unsubscribeLocaleChange();
  unsubscribeViewerPanelClosing();
  unsubscribeViewerPanelClosed();
  unsubscribeLocaleChange = () => {};
  unsubscribeViewerPanelClosing = () => {};
  unsubscribeViewerPanelClosed = () => {};
  hasBoundViewerPanelEvents = false;
  closeSharedPanel("catch-details");
  resetViewerFrame();
  return true;
}

export function subscribePaletteViewerOverlayClose(listener) {
  return subscribeSharedPanelClosing("catch-details", listener);
}
