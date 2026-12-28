import { drawFrameToCanvas } from "../camera-ui.js";
import { findNearestColor, getContrastInkColor } from "../color-math.js";
import { relativeLuminance } from "../color-space-oklch.js";
import { createOklabColorSmoother } from "../color-smoothing.js";
import {
  extractPaletteColors,
  getDominantColor,
  renderPaletteBars,
} from "../palette-extraction.js";
import {
  computeColorPresence,
  createSwatchOriginTracker,
  drawOriginMarkers,
  hitTestOriginMarkers,
} from "../palette-origins.js";
import { boundaryFeedback } from "../ui-feedback.js";
import { createFrozenPinStore } from "./frozen-pins.js";
import { getCenteredAspectCropRect, getTargetFrameHeight } from "./geometry.js";
import { playGrabbedColor, shakeLocks } from "./grabbed-color.js";
import { createLivePreviewExtractionPipeline } from "./live-preview-extraction-pipeline.js";
import { createLivePreviewFrameAcquisition } from "./live-preview-frame-acquisition.js";
import { createLivePreviewOriginMarkerModel } from "./live-preview-origin-marker-model.js";
import {
  createLivePreviewTiming,
  EXTRACTION_MIN_INTERVAL_MS,
  scaleEasingFactor,
} from "./live-preview-timing.js";

const PREVIEW_SMOOTHING_FACTOR = 0.16;
/** RGB distance under which two colors look the same (about 0.02 ΔEOK). */
const SAME_COLOR_DISTANCE = 12;
/** Single color samples the crosshair this often: enough to follow the aim. */
const CENTER_SAMPLE_INTERVAL_MS = 100;
// Extraction cadence is time-based so cost stays constant across 60/120Hz
// displays; the palette is intentionally slower than the camera preview.
const HAPTIC_FREEZE_MS = 15;
const HAPTIC_UNFREEZE_MS = 8;
const HAPTIC_SCENE_RELEASE_PATTERN = [40, 60, 40];

function triggerHaptic(pattern) {
  try {
    navigator.vibrate?.(pattern);
  } catch {
    // Haptics are best-effort; iOS Safari has no vibration API.
  }
}

export function createLivePreviewController({
  cameraFeed,
  frameCanvas,
  paletteCanvas,
  paletteLockOverlay = null,
  analysisCanvas = document.createElement("canvas"),
  analysisContext = analysisCanvas.getContext("2d", { willReadFrequently: true }) ??
    analysisCanvas.getContext("2d"),
  captureContainer,
  capturePaletteStage,
  originsOverlayCanvas = null,
  paletteCaptureStage,
  cameraController,
  paletteExtractionWorker,
  performanceHud,
  ralPreview,
  visualEffects,
  getCurrentCaptureMode,
  getIsCaptureSavePending = () => false,
  getOriginBadgesEnabled = () => true,
  getMedianCutExtractionSettings,
  getHybridSettings,
  getShouldMirrorUserFacingCamera,
  getSwatchCount,
  shouldUseCanvasPreview,
  onPaletteChange = null,
  frameAcquisition: injectedFrameAcquisition = null,
  getDevicePixelRatio = () => window.devicePixelRatio || 1,
  timingOptions = {},
}) {
  const frameAcquisition =
    injectedFrameAcquisition ??
    createLivePreviewFrameAcquisition({
      cameraFeed,
      frameCanvas,
      paletteCanvas,
      analysisCanvas,
      analysisContext,
      originsOverlayCanvas,
      drawFrame: drawFrameToCanvas,
      getCropRect: getCenteredAspectCropRect,
      getFrameHeight: getTargetFrameHeight,
      getDevicePixelRatio,
    });
  const frameContext = frameAcquisition.getFrameContext();
  const paletteContext = frameAcquisition.getPaletteContext();
  const originsOverlayContext = frameAcquisition.getOriginsOverlayContext();
  const activeAnalysisContext = frameAcquisition.getAnalysisContext();
  const colorSmoother = createOklabColorSmoother();
  const timing = createLivePreviewTiming({ ...timingOptions, onFrame: refresh });
  const extractionPipeline = createLivePreviewExtractionPipeline({
    worker: paletteExtractionWorker,
    extractPalette: extractPaletteColors,
    originTracker: createSwatchOriginTracker(),
    computePresence: computeColorPresence,
  });
  const originMarkerModel = createLivePreviewOriginMarkerModel({
    findNearestColor,
    hitTestMarkers: hitTestOriginMarkers,
    now: () => timing.now(),
    random: Math.random,
  });

  let isStreaming = false;
  const frozenPins = createFrozenPinStore();
  let lastVisiblePaletteColors = [];
  let lastPaintedColors = null;
  let paintedPaletteWidth = 0;
  let paintedPaletteHeight = 0;
  let cachedCameraTrackSettings = null;
  let isFrameGrabPending = false;
  let frameGrabGeneration = 0;
  let isCenterSamplePending = false;
  let lastCenterSampleAt = Number.NEGATIVE_INFINITY;

  function getPaletteViewportSize() {
    const currentCaptureMode = getCurrentCaptureMode();
    const paletteViewport =
      currentCaptureMode === "ral" || paletteCaptureStage?.hidden
        ? captureContainer
        : (capturePaletteStage ?? captureContainer);

    return {
      width: paletteViewport?.clientWidth ?? 0,
      height: paletteViewport?.clientHeight ?? 0,
    };
  }

  function updateCachedDimensions() {
    const { width: nextPaletteWidth, height: nextPaletteHeight } = getPaletteViewportSize();
    return frameAcquisition.resize({
      viewportWidth: nextPaletteWidth,
      viewportHeight: nextPaletteHeight,
    });
  }

  function getCameraFrameSourceRect() {
    return frameAcquisition.getCameraFrameSourceRect();
  }

  function cancelRefresh() {
    timing.cancel();
  }

  function scheduleRefresh() {
    timing.schedule(isStreaming);
  }

  // With no colors yet the loop asks for an extraction on every frame. Once a
  // frame is on its way to the worker, the normal cadence applies: grabbing a
  // bitmap per frame only to replace the queued one is wasted work.
  let isAwaitingFirstWorkerResult = false;
  // NaN until the first smoothed frame: the easing then uses its tuned factor.
  let lastSmoothedFrameAt = Number.NaN;

  // What the overlay currently shows. The badges ease toward their target and
  // never quite land, so an unchanged signature skips the clear-and-redraw
  // that would otherwise run every frame on a still scene.
  let drawnMarkerSignature = "";

  /** Positions round to half a CSS pixel: below that a redraw shows nothing new. */
  function getMarkerSignature(markers, frameWidth, frameHeight) {
    let signature = `${frameWidth}x${frameHeight}`;
    for (const marker of markers) {
      const { color } = marker;
      signature += `|${Math.round(marker.x * frameWidth * 2)},${Math.round(marker.y * frameHeight * 2)},${Math.round(color.r)},${Math.round(color.g)},${Math.round(color.b)},${marker.label},${marker.frozen ? 1 : 0},${marker.scale ?? 1},${marker.alpha ?? 1},${marker.rotation ?? 0}`;
    }
    return signature;
  }

  function clearOriginMarkers() {
    originMarkerModel.reset();
    drawnMarkerSignature = "";
    if (originsOverlayContext && originsOverlayCanvas) {
      const { frameHeight, frameWidth } = frameAcquisition.getDimensions();
      originsOverlayContext.clearRect(0, 0, frameWidth || 0, frameHeight || 0);
    }
  }

  // Presentation side of a pin release (the state side lives in the store):
  // spawn the falling badge, let the live badge pop back in fresh, and
  // repaint so unfrozen slots pick the live colors back up.
  function handleReleasedPins(released, { animate = false } = {}) {
    if (released.length === 0) {
      return;
    }

    originMarkerModel.handleReleased(released, { animate });

    lastPaintedColors = null;
    syncSwatchLockHints(lastVisiblePaletteColors);
  }

  // The palette can stay inside the smoothing deadband indefinitely. Update
  // the locks on the setting change even when no swatch needs repainting.
  function syncPinsSetting() {
    if (!getOriginBadgesEnabled()) {
      clearOriginMarkers();
      frozenPins.reset();
      lastPaintedColors = null;
    }
    syncSwatchLockHints(lastVisiblePaletteColors);
  }

  function processFrozenPresence(presenceEntries) {
    const released = frozenPins.processPresence(presenceEntries);
    handleReleasedPins(released, { animate: true });
    if (released.length > 0) {
      triggerHaptic(HAPTIC_SCENE_RELEASE_PATTERN);
    }
  }

  function applyExtractionResult({ frozenPresence }) {
    processFrozenPresence(frozenPresence);
  }

  function canToggleFreeze() {
    const { frameHeight, frameWidth } = frameAcquisition.getDimensions();
    return (
      getOriginBadgesEnabled() &&
      getCurrentCaptureMode() !== "ral" &&
      frameWidth > 0 &&
      frameHeight > 0
    );
  }

  // Padlock hint at the top center of each swatch bar: closed when the slot
  // is frozen, open otherwise, so users discover that swatches are tappable.
  function createSwatchLockHint() {
    const hint = document.createElement("div");
    hint.className = "palette-lock-hint";
    const number = document.createElement("span");
    number.className = "palette-lock-hint-number";
    const icon = document.createElement("img");
    icon.alt = "";
    hint.append(number, icon);
    return hint;
  }

  function syncSwatchLockHints(colors) {
    if (!paletteLockOverlay) {
      return;
    }

    if (!canToggleFreeze() || colors.length === 0) {
      paletteLockOverlay.replaceChildren();
      return;
    }

    while (paletteLockOverlay.children.length < colors.length) {
      paletteLockOverlay.appendChild(createSwatchLockHint());
    }
    while (paletteLockOverlay.children.length > colors.length) {
      paletteLockOverlay.lastElementChild.remove();
    }

    colors.forEach((color, slot) => {
      const hint = paletteLockOverlay.children[slot];
      const icon = hint.querySelector("img");
      const isLocked = frozenPins.has(slot);
      const iconSrc = isLocked ? "/icons/lock-close.svg" : "/icons/lock-open.svg";

      // Same numbering and disc style as the origin badges on the live
      // frame (colored disc, dark ring, luma-picked ink), so the
      // swatch-to-badge mapping is readable at a glance.
      const number = hint.querySelector(".palette-lock-hint-number");
      const label = String(slot + 1);
      if (number.textContent !== label) {
        number.textContent = label;
      }
      number.style.backgroundColor = `rgb(${color.r} ${color.g} ${color.b})`;
      number.style.color = getContrastInkColor(color);

      if (icon.getAttribute("src") !== iconSrc) {
        icon.setAttribute("src", iconSrc);
      }
      hint.classList.toggle("is-locked", isLocked);
      hint.classList.toggle("is-light-ink", relativeLuminance(color.r, color.g, color.b) <= 0.179);
    });
  }

  function toggleSlotFreeze(slot) {
    if (frozenPins.has(slot)) {
      handleReleasedPins(frozenPins.release(slot));
      triggerHaptic(HAPTIC_UNFREEZE_MS);
      return true;
    }

    const displayColor = lastVisiblePaletteColors[slot];
    if (!displayColor) {
      return false;
    }

    // Swatch-initiated freezes can land on a slot whose badge is currently
    // hidden (no matching pixels); the color still pins, badge-less.
    frozenPins.freeze(slot, displayColor, originMarkerModel.getPosition(slot));
    lastPaintedColors = null;
    syncSwatchLockHints(lastVisiblePaletteColors);
    triggerHaptic(HAPTIC_FREEZE_MS);
    return true;
  }

  /**
   * A tap on the preview while the pins are on. On the badge of a pin it lets
   * the pin go. Anywhere else it pins the color under the finger, in the
   * unpinned stripe closest to it so the palette moves as little as possible.
   * A color that is already pinned keeps its stripe, its badge moves there.
   * @param {{ x: number, y: number }} point 0-1 across the preview
   */
  async function grabColorAt(point) {
    if (!canToggleFreeze() || lastVisiblePaletteColors.length === 0) {
      return;
    }

    const { frameHeight, frameWidth } = frameAcquisition.getDimensions();
    const tappedSlot = originMarkerModel.hitTestAt({
      normalizedX: point.x,
      normalizedY: point.y,
      frameWidth,
      frameHeight,
    });
    if (frozenPins.has(tappedSlot)) {
      toggleSlotFreeze(tappedSlot);
      return;
    }

    if (frozenPins.size() >= lastVisiblePaletteColors.length) {
      shakeLocks(paletteLockOverlay);
      boundaryFeedback();
      return;
    }

    const generation = frameGrabGeneration;
    const color = await frameAcquisition.readColorAt({
      ...point,
      facingMode: cameraController.getFacingMode(),
      shouldMirrorUserFacing: getShouldMirrorUserFacingCamera(),
    });
    // The camera, the pins or the palette may have changed while the frame was read.
    if (!color || generation !== frameGrabGeneration || !isStreaming || !canToggleFreeze()) {
      return;
    }

    const pins = frozenPins.getEntries();
    const nearestPin = findNearestColor(
      color,
      pins.map((pin) => pin.color),
    );
    if (nearestPin && nearestPin.distanceSquared <= SAME_COLOR_DISTANCE ** 2) {
      const pin = pins[nearestPin.index];
      frozenPins.freeze(pin.slot, pin.color, point, { grabbed: true });
      originMarkerModel.pop(pin.slot);
      triggerHaptic(HAPTIC_FREEZE_MS);
      return;
    }

    const freeStripes = lastVisiblePaletteColors
      .map((stripe, slot) => ({ ...stripe, slot }))
      .filter(({ slot }) => !frozenPins.has(slot));
    const replaced = findNearestColor(color, freeStripes)?.color;
    if (!replaced) {
      return;
    }

    const { slot } = replaced;
    frozenPins.freeze(slot, color, point, { grabbed: true });
    colorSmoother.place(slot, color);
    originMarkerModel.pop(slot);
    lastVisiblePaletteColors[slot] = { ...color };
    lastPaintedColors = null;
    syncSwatchLockHints(lastVisiblePaletteColors);
    playGrabbedColor({
      frame: originsOverlayCanvas,
      hint: paletteLockOverlay?.children[slot],
      point,
      color,
      replaced,
    });
    triggerHaptic(HAPTIC_FREEZE_MS);
  }

  function togglePaletteSwatchFreezeAt(normalizedX) {
    if (!canToggleFreeze() || lastVisiblePaletteColors.length === 0) {
      return false;
    }

    const swatchCount = lastVisiblePaletteColors.length;
    const slot = Math.min(swatchCount - 1, Math.max(0, Math.floor(normalizedX * swatchCount)));
    return toggleSlotFreeze(slot);
  }

  function updateOriginMarkers(displayColors) {
    const { frameHeight, frameWidth } = frameAcquisition.getDimensions();
    if (!originsOverlayContext || frameWidth <= 0 || frameHeight <= 0) {
      return;
    }

    if (!getOriginBadgesEnabled()) {
      return;
    }

    const { colors: extractedColors, origins: extractedOrigins } = extractionPipeline.getSnapshot();
    const markers = originMarkerModel.build({
      displayColors,
      rawColors: extractedColors ?? [],
      origins: extractedOrigins,
      frozenBySlot: displayColors.map((_, slot) => frozenPins.get(slot)),
      frameWidth,
      frameHeight,
    });
    const signature = getMarkerSignature(markers, frameWidth, frameHeight);
    if (signature === drawnMarkerSignature) {
      return;
    }
    drawnMarkerSignature = signature;
    drawOriginMarkers(originsOverlayContext, markers, frameWidth, frameHeight);
  }

  /** Forgets everything read from the camera, but not what the user pinned. */
  function clearFrameState() {
    lastSmoothedFrameAt = Number.NaN;
    frameGrabGeneration += 1;
    isAwaitingFirstWorkerResult = false;
    extractionPipeline.reset();
    clearOriginMarkers();
    lastVisiblePaletteColors = [];
    lastPaintedColors = null;
    paintedPaletteWidth = 0;
    paintedPaletteHeight = 0;
    cachedCameraTrackSettings = null;
    timing.resetCadence();
    lastCenterSampleAt = Number.NEGATIVE_INFINITY;
    ralPreview.clear();
    ralPreview.reset();
  }

  function reset() {
    clearFrameState();
    frozenPins.reset();
    colorSmoother.reset();
    paletteLockOverlay?.replaceChildren();
  }

  /**
   * The camera stops but is expected back: iOS restarts it on every focus, an
   * app switch or an open gallery pauses it. Pins survive that, and the
   * smoother keeps the slots: extractions list the pins last, and matching
   * against the previous palette is what puts each one back in its stripe.
   */
  function suspend() {
    if (frozenPins.size() === 0) {
      reset();
      return;
    }
    clearFrameState();
    colorSmoother.resetKeepingSlots();
    frozenPins.holdThroughRestart();
  }

  // Smoothed display colors lose the quantizer's `population`; recover each
  // color's density from its nearest raw extracted color so saved palettes
  // keep the data behind the verso's density stripes.
  function findNearestExtractedPopulation(color) {
    const nearest = findNearestColor(color, extractionPipeline.getSnapshot().colors ?? []);
    return Number.isFinite(nearest?.color?.population) ? nearest.color.population : 0;
  }

  function getCapturePaletteColors() {
    if (lastVisiblePaletteColors.length === getSwatchCount()) {
      return lastVisiblePaletteColors.map((color) => ({
        ...color,
        population: findNearestExtractedPopulation(color),
      }));
    }

    return [];
  }

  // Where the worker can read camera frames itself, the live loop only hands it
  // a scaled bitmap and never blocks on a GPU readback. iOS keeps its canvas
  // preview path, and a failed worker falls back to reading pixels here.
  function canReadFramesOffThread() {
    return (
      !shouldUseCanvasPreview &&
      paletteExtractionWorker?.isEnabled?.() === true &&
      typeof createImageBitmap === "function" &&
      typeof OffscreenCanvas === "function" &&
      typeof frameAcquisition.grabAnalysisFrame === "function"
    );
  }

  function requestOffThreadExtraction(frameStartTime) {
    if (isFrameGrabPending) {
      return;
    }
    isFrameGrabPending = true;
    isAwaitingFirstWorkerResult = true;
    timing.markExtracted(frameStartTime);
    const generation = frameGrabGeneration;
    frameAcquisition
      .grabAnalysisFrame({
        facingMode: cameraController.getFacingMode(),
        shouldMirrorUserFacing: getShouldMirrorUserFacingCamera(),
      })
      .then((frame) => {
        if (!frame) {
          return;
        }
        let delegated = false;
        try {
          // A reset (camera switch, stop) while the frame was being taken makes it stale.
          const extraction =
            generation === frameGrabGeneration && isStreaming
              ? extractionPipeline.request({
                  bitmap: frame.bitmap,
                  mirror: frame.mirror,
                  width: frame.width,
                  height: frame.height,
                  swatchCount: getSwatchCount(),
                  medianCutSettings: getMedianCutExtractionSettings(),
                  hybridSettings: getHybridSettings(),
                  frozenEntries: frozenPins.getEntries(),
                })
              : null;
          delegated = extraction?.delegated === true;
        } finally {
          if (!delegated) {
            frame.bitmap.close();
          }
        }
      })
      // A failed grab is retried at the next cadence tick.
      .catch(() => {})
      .finally(() => {
        isFrameGrabPending = false;
      });
  }

  function drawCurrentFrameToAnalysisCanvas() {
    return frameAcquisition.drawCurrentFrameToAnalysisCanvas({
      facingMode: cameraController.getFacingMode(),
      shouldMirrorUserFacing: getShouldMirrorUserFacingCamera(),
    });
  }

  function copyVisibleFrameToAnalysisCanvas() {
    return frameAcquisition.copyVisibleFrameToAnalysisCanvas();
  }

  function requestCenterSample(frameStartTime) {
    if (isCenterSamplePending || frameStartTime - lastCenterSampleAt < CENTER_SAMPLE_INTERVAL_MS) {
      return;
    }
    isCenterSamplePending = true;
    lastCenterSampleAt = frameStartTime;
    const generation = frameGrabGeneration;
    frameAcquisition
      .readCenterColor()
      .then((color) => {
        if (color && generation === frameGrabGeneration && isStreaming) {
          ralPreview.update(color);
        }
      })
      // A failed read is retried at the next sample interval.
      .catch(() => {})
      .finally(() => {
        isCenterSamplePending = false;
      });
  }

  function getCameraTrackSettings(now = timing.now()) {
    if (!timing.shouldRefreshCameraSettings(now, Boolean(cachedCameraTrackSettings))) {
      return cachedCameraTrackSettings;
    }

    const stream = cameraFeed?.srcObject;
    cachedCameraTrackSettings =
      stream instanceof MediaStream ? (stream.getVideoTracks()[0]?.getSettings?.() ?? null) : null;
    timing.markCameraSettingsRefreshed(now);
    return cachedCameraTrackSettings;
  }

  function recordStoppedFrame() {
    performanceHud.recordFrame({
      captureMode: getCurrentCaptureMode(),
      streaming: false,
    });
  }

  function refresh(rafTimestamp = 0) {
    if (
      !isStreaming ||
      !activeAnalysisContext ||
      (shouldUseCanvasPreview && !frameContext) ||
      !paletteContext
    ) {
      return;
    }

    const { analysisHeight, analysisWidth, frameHeight, frameWidth, paletteHeight, paletteWidth } =
      frameAcquisition.getDimensions();
    if (
      paletteWidth <= 0 ||
      paletteHeight <= 0 ||
      frameWidth <= 0 ||
      frameHeight <= 0 ||
      analysisWidth <= 0 ||
      analysisHeight <= 0 ||
      cameraFeed.videoWidth <= 0 ||
      cameraFeed.videoHeight <= 0
    ) {
      scheduleRefresh();
      return;
    }
    const frameStartTime = timing.now();
    let analysisDurationMs = extractionPipeline.takeLatestWorkerDurationMs();
    const currentCaptureMode = getCurrentCaptureMode();

    if (shouldUseCanvasPreview) {
      frameAcquisition.drawPreview({
        facingMode: cameraController.getFacingMode(),
        shouldMirrorUserFacing: getShouldMirrorUserFacingCamera(),
      });
    }

    if (getIsCaptureSavePending()) {
      visualEffects.setCaptureGlowActive(false);
      // Force a repaint + glow refresh on the next palette frame.
      lastPaintedColors = null;
    } else if (currentCaptureMode === "ral") {
      // Single color: the swatch follows the crosshair, see requestCenterSample.
      if (originMarkerModel.hasActivity()) {
        clearOriginMarkers();
      }
      requestCenterSample(frameStartTime);
    } else {
      const shouldExtract = timing.shouldExtract(
        frameStartTime,
        Boolean(extractionPipeline.getSnapshot().colors) || isAwaitingFirstWorkerResult,
      );
      if (shouldExtract && canReadFramesOffThread()) {
        requestOffThreadExtraction(frameStartTime);
      } else if (shouldExtract) {
        const analysisStartTime = timing.now();
        const analysisFrameReady = shouldUseCanvasPreview
          ? copyVisibleFrameToAnalysisCanvas()
          : drawCurrentFrameToAnalysisCanvas();

        if (analysisFrameReady) {
          timing.markExtracted(frameStartTime);
          const frameImageData = frameAcquisition.readAnalysisPixels();
          if (!frameImageData) {
            scheduleRefresh();
            return;
          }
          const extraction = extractionPipeline.request({
            imageData: frameImageData,
            width: analysisWidth,
            height: analysisHeight,
            swatchCount: getSwatchCount(),
            medianCutSettings: getMedianCutExtractionSettings(),
            hybridSettings: getHybridSettings(),
            frozenEntries: frozenPins.getEntries(),
          });

          if (!extraction.delegated) {
            applyExtractionResult(extraction.result);
            analysisDurationMs = timing.now() - analysisStartTime;
          }
        }
      }

      const extractedColors = extractionPipeline.getSnapshot().colors;
      if (!extractedColors || extractedColors.length === 0) {
        scheduleRefresh();
        return;
      }

      const smoothedColors = colorSmoother.smooth(
        extractedColors,
        scaleEasingFactor(PREVIEW_SMOOTHING_FACTOR, frameStartTime - lastSmoothedFrameAt),
      );
      lastSmoothedFrameAt = frameStartTime;
      const displayColors = frozenPins.applyToColors(smoothedColors);

      updateOriginMarkers(displayColors);

      // The smoother returns the same color objects while the palette is
      // stable (deadband), so identical refs mean nothing on screen changes.
      const paletteUnchanged =
        lastPaintedColors !== null &&
        paintedPaletteWidth === paletteCanvas.width &&
        paintedPaletteHeight === paletteCanvas.height &&
        lastPaintedColors.length === displayColors.length &&
        displayColors.every((color, index) => color === lastPaintedColors[index]);

      if (!paletteUnchanged) {
        lastVisiblePaletteColors = displayColors.map((color) => ({ ...color }));
        const dominantColor = getDominantColor(displayColors);

        renderPaletteBars(paletteContext, displayColors, paletteCanvas.width, paletteCanvas.height);
        onPaletteChange?.(displayColors);
        syncSwatchLockHints(displayColors);
        lastPaintedColors = displayColors;
        paintedPaletteWidth = paletteCanvas.width;
        paintedPaletteHeight = paletteCanvas.height;

        if (dominantColor) {
          visualEffects.setCaptureButtonGlowColor(dominantColor);
          visualEffects.setCaptureGlowActive(true);
        } else {
          visualEffects.setCaptureGlowActive(false);
        }
      }
    }

    const cameraTrackSettings = getCameraTrackSettings(frameStartTime);
    performanceHud.recordFrame({
      analysisDurationMs,
      analysisHeight:
        currentCaptureMode === "ral" && shouldUseCanvasPreview ? frameHeight : analysisHeight,
      analysisWidth:
        currentCaptureMode === "ral" && shouldUseCanvasPreview ? frameWidth : analysisWidth,
      cameraFps: Number(cameraTrackSettings?.frameRate) || null,
      captureMode: currentCaptureMode,
      extractionIntervalMs: currentCaptureMode === "ral" ? null : EXTRACTION_MIN_INTERVAL_MS,
      rafTimestamp,
      refreshDurationMs: timing.now() - frameStartTime,
      sourceHeight: cameraFeed.videoHeight,
      sourceWidth: cameraFeed.videoWidth,
      streaming: isStreaming,
    });
    scheduleRefresh();
  }

  return {
    cancelRefresh,
    copyVisibleFrameToAnalysisCanvas,
    drawCurrentFrameToAnalysisCanvas,
    getCameraFrameSourceRect,
    getCapturePaletteColors,
    getFrameContext: () => frameContext,
    getFrameHeight: () => frameAcquisition.getDimensions().frameHeight,
    getFrameWidth: () => frameAcquisition.getDimensions().frameWidth,
    getIsStreaming: () => isStreaming,
    handleWorkerResult(result) {
      applyExtractionResult(extractionPipeline.acceptWorkerResult(result));
    },
    recordStoppedFrame,
    reset,
    scheduleRefresh,
    setStreaming(nextIsStreaming) {
      isStreaming = Boolean(nextIsStreaming);
    },
    suspend,
    syncPinsSetting,
    canGrabColor: canToggleFreeze,
    grabColorAt,
    togglePaletteSwatchFreezeAt,
    updateCachedDimensions,
  };
}
