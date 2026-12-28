import { pickTypicalColor } from "../color-math.js";

// The quantizer samples at most ~40k pixels, so anything above ~320px wide is
// pure getImageData readback cost with no extraction-quality gain.
const DEFAULT_ANALYSIS_MAX_WIDTH = 320;
/* Single color reads a square this share of the visible frame wide under the
   crosshair (the old RAL ring's 9 px of a 320 px frame), averaged from
   PATCH_PX² samples. */
const CENTER_PATCH_SHARE = 0.03;
/* A tap reads a tighter square, so a small accent can fill it. */
const TAP_PATCH_SHARE = 0.02;
const PATCH_PX = 9;

/**
 * Browser adapter for the live preview's canvas surfaces and camera-frame
 * acquisition. Layout and capture-mode policy stay with the caller; this
 * boundary owns only dimensions, drawing, and pixel readback.
 *
 * @param {object} options
 * @param {HTMLVideoElement | null} options.cameraFeed
 * @param {HTMLCanvasElement | null} options.frameCanvas
 * @param {HTMLCanvasElement | null} options.paletteCanvas
 * @param {HTMLCanvasElement} options.analysisCanvas
 * @param {CanvasRenderingContext2D | null} [options.analysisContext]
 * @param {HTMLCanvasElement | null} [options.originsOverlayCanvas]
 * @param {(options: {
 *   context: CanvasRenderingContext2D,
 *   cameraFeed: HTMLVideoElement | null,
 *   width: number,
 *   height: number,
 *   facingMode: string,
 *   shouldMirrorUserFacing: boolean,
 *   sourceRect: CropRect | null,
 * }) => void} options.drawFrame
 * @param {(sourceWidth: number, sourceHeight: number) => CropRect | null} options.getCropRect
 * @param {(width: number) => number} options.getFrameHeight
 * @param {() => number} [options.getDevicePixelRatio]
 * @param {number} [options.analysisMaxWidth]
 */
export function createLivePreviewFrameAcquisition({
  cameraFeed,
  frameCanvas,
  paletteCanvas,
  analysisCanvas,
  analysisContext = analysisCanvas?.getContext("2d", { willReadFrequently: true }) ??
    analysisCanvas?.getContext("2d"),
  originsOverlayCanvas = null,
  drawFrame,
  getCropRect,
  getFrameHeight,
  getDevicePixelRatio = () => 1,
  analysisMaxWidth = DEFAULT_ANALYSIS_MAX_WIDTH,
}) {
  const frameContext =
    frameCanvas?.getContext("2d", { willReadFrequently: true }) ?? frameCanvas?.getContext("2d");
  const paletteContext = paletteCanvas?.getContext("2d");
  const originsOverlayContext = originsOverlayCanvas?.getContext("2d") ?? null;

  let frameWidth = 0;
  let frameHeight = 0;
  let analysisWidth = 0;
  let analysisHeight = 0;
  let paletteWidth = 0;
  let paletteHeight = 0;

  function clearAnalysisDimensions() {
    analysisWidth = 0;
    analysisHeight = 0;
    analysisCanvas.width = 0;
    analysisCanvas.height = 0;
  }

  function updateAnalysisDimensions() {
    if (frameWidth <= 0 || frameHeight <= 0) {
      clearAnalysisDimensions();
      return false;
    }

    const scale = Math.min(1, analysisMaxWidth / frameWidth);
    const nextAnalysisWidth = Math.max(1, Math.round(frameWidth * scale));
    const nextAnalysisHeight = Math.max(1, Math.round(frameHeight * scale));

    analysisWidth = nextAnalysisWidth;
    analysisHeight = nextAnalysisHeight;

    if (
      analysisCanvas.width !== nextAnalysisWidth ||
      analysisCanvas.height !== nextAnalysisHeight
    ) {
      analysisCanvas.width = nextAnalysisWidth;
      analysisCanvas.height = nextAnalysisHeight;
    }

    return true;
  }

  /** @param {{ viewportWidth: number, viewportHeight: number }} dimensions */
  function resize({ viewportWidth, viewportHeight }) {
    if (viewportWidth <= 0 || viewportHeight <= 0) {
      paletteWidth = 0;
      paletteHeight = 0;
      frameWidth = 0;
      frameHeight = 0;
      clearAnalysisDimensions();
      return false;
    }

    paletteWidth = viewportWidth;
    paletteHeight = viewportHeight;
    frameWidth = viewportWidth;
    frameHeight = getFrameHeight(frameWidth);

    if (
      !cameraFeed ||
      !frameCanvas ||
      !paletteCanvas ||
      !analysisContext ||
      frameWidth <= 0 ||
      frameHeight <= 0
    ) {
      return false;
    }

    cameraFeed.setAttribute("width", String(frameWidth));
    cameraFeed.setAttribute("height", String(frameHeight));

    if (frameCanvas.width !== frameWidth || frameCanvas.height !== frameHeight) {
      frameCanvas.width = frameWidth;
      frameCanvas.height = frameHeight;
    }

    if (originsOverlayCanvas) {
      const dpr = getDevicePixelRatio() || 1;
      const overlayWidth = Math.round(frameWidth * dpr);
      const overlayHeight = Math.round(frameHeight * dpr);
      if (
        originsOverlayCanvas.width !== overlayWidth ||
        originsOverlayCanvas.height !== overlayHeight
      ) {
        originsOverlayCanvas.width = overlayWidth;
        originsOverlayCanvas.height = overlayHeight;
      }
      originsOverlayContext?.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    if (paletteCanvas.width !== frameWidth || paletteCanvas.height !== paletteHeight) {
      paletteCanvas.width = frameWidth;
      paletteCanvas.height = paletteHeight;
    }

    updateAnalysisDimensions();
    return true;
  }

  function getCameraFrameSourceRect() {
    return getCropRect(cameraFeed?.videoWidth ?? 0, cameraFeed?.videoHeight ?? 0);
  }

  /** @param {{ facingMode: string, shouldMirrorUserFacing: boolean }} options */
  function drawPreview({ facingMode, shouldMirrorUserFacing }) {
    if (!frameContext || frameWidth <= 0 || frameHeight <= 0) {
      return false;
    }

    drawFrame({
      context: frameContext,
      cameraFeed,
      width: frameWidth,
      height: frameHeight,
      facingMode,
      shouldMirrorUserFacing,
      sourceRect: getCameraFrameSourceRect(),
    });
    return true;
  }

  /** @param {{ facingMode: string, shouldMirrorUserFacing: boolean }} options */
  function drawCurrentFrameToAnalysisCanvas({ facingMode, shouldMirrorUserFacing }) {
    if (!analysisContext || analysisWidth <= 0 || analysisHeight <= 0) {
      return false;
    }

    drawFrame({
      context: analysisContext,
      cameraFeed,
      width: analysisWidth,
      height: analysisHeight,
      facingMode,
      shouldMirrorUserFacing,
      sourceRect: getCameraFrameSourceRect(),
    });
    return true;
  }

  function copyVisibleFrameToAnalysisCanvas() {
    if (
      !analysisContext ||
      !frameCanvas ||
      analysisWidth <= 0 ||
      analysisHeight <= 0 ||
      frameWidth <= 0 ||
      frameHeight <= 0
    ) {
      return false;
    }

    analysisContext.drawImage(
      frameCanvas,
      0,
      0,
      frameWidth,
      frameHeight,
      0,
      0,
      analysisWidth,
      analysisHeight,
    );
    return true;
  }

  /**
   * The current camera frame, cropped and scaled to the analysis size, as an
   * ImageBitmap for the extraction worker to read. Unlike drawImage into the
   * analysis canvas, this does not stall the main thread on a full-frame GPU
   * readback (~27ms per call at 1600×1200 on an M5, every 200ms).
   * Resolves null when no frame can be taken.
   * @param {{ facingMode: string, shouldMirrorUserFacing: boolean }} options
   * @returns {Promise<{ bitmap: ImageBitmap, mirror: boolean, width: number, height: number } | null>}
   */
  async function grabAnalysisFrame({ facingMode, shouldMirrorUserFacing }) {
    if (!cameraFeed || analysisWidth <= 0 || analysisHeight <= 0) {
      return null;
    }

    const width = analysisWidth;
    const height = analysisHeight;
    /** @type {ImageBitmapOptions} */
    const resize = { resizeWidth: width, resizeHeight: height, resizeQuality: "low" };
    const crop = getCameraFrameSourceRect();
    try {
      const bitmap =
        crop && crop.width > 0 && crop.height > 0
          ? await createImageBitmap(cameraFeed, crop.x, crop.y, crop.width, crop.height, resize)
          : await createImageBitmap(cameraFeed, resize);
      return { bitmap, mirror: facingMode === "user" && shouldMirrorUserFacing, width, height };
    } catch {
      // No decodable frame yet (stream starting or switching): skip this one.
      return null;
    }
  }

  /** @type {CanvasRenderingContext2D | null} */
  let patchContext = null;

  /**
   * A small square of the camera frame, read through a cropped ImageBitmap
   * like grabAnalysisFrame, so only PATCH_PX² pixels come back to the main
   * thread. Resolves null when no frame can be taken.
   * @param {number} centerX 0-1 across the unmirrored crop
   * @param {number} centerY 0-1 down the crop
   * @param {number} share width of the square, as a share of the crop
   * @returns {Promise<Uint8ClampedArray | null>}
   */
  async function readPatch(centerX, centerY, share) {
    const videoWidth = cameraFeed?.videoWidth ?? 0;
    const videoHeight = cameraFeed?.videoHeight ?? 0;
    if (!cameraFeed || videoWidth <= 0 || videoHeight <= 0) {
      return null;
    }

    const crop = getCameraFrameSourceRect() ?? {
      x: 0,
      y: 0,
      width: videoWidth,
      height: videoHeight,
    };
    const size = Math.max(1, Math.round(crop.width * share));
    /** @param {number} center @param {number} length */
    const getOffset = (center, length) =>
      Math.min(length - size, Math.max(0, center * length - size / 2));
    let bitmap;
    try {
      bitmap = await createImageBitmap(
        cameraFeed,
        Math.round(crop.x + getOffset(centerX, crop.width)),
        Math.round(crop.y + getOffset(centerY, crop.height)),
        size,
        size,
        { resizeWidth: PATCH_PX, resizeHeight: PATCH_PX, resizeQuality: "medium" },
      );
    } catch {
      return null;
    }

    if (!patchContext) {
      const canvas = document.createElement("canvas");
      canvas.width = PATCH_PX;
      canvas.height = PATCH_PX;
      patchContext = canvas.getContext("2d", { willReadFrequently: true });
    }
    if (!patchContext) {
      bitmap.close();
      return null;
    }
    patchContext.drawImage(bitmap, 0, 0);
    bitmap.close();
    return patchContext.getImageData(0, 0, PATCH_PX, PATCH_PX).data;
  }

  /**
   * The average color under the center crosshair. Mirroring does not matter:
   * the patch is centered.
   * @returns {Promise<{ r: number, g: number, b: number } | null>}
   */
  async function readCenterColor() {
    const pixels = await readPatch(0.5, 0.5, CENTER_PATCH_SHARE);
    if (!pixels) {
      return null;
    }
    let r = 0;
    let g = 0;
    let b = 0;
    for (let index = 0; index < pixels.length; index += 4) {
      r += pixels[index];
      g += pixels[index + 1];
      b += pixels[index + 2];
    }
    const count = pixels.length / 4;
    return { r: Math.round(r / count), g: Math.round(g / count), b: Math.round(b / count) };
  }

  /**
   * The color under a point of the preview as shown, mirrored or not.
   * @param {{ x: number, y: number, facingMode: string, shouldMirrorUserFacing: boolean }} options
   *   x and y are 0-1 across the preview
   * @returns {Promise<{ r: number, g: number, b: number } | null>}
   */
  async function readColorAt({ x, y, facingMode, shouldMirrorUserFacing }) {
    const isMirrored = facingMode === "user" && shouldMirrorUserFacing;
    const pixels = await readPatch(isMirrored ? 1 - x : x, y, TAP_PATCH_SHARE);
    return pixels ? pickTypicalColor(pixels) : null;
  }

  function readAnalysisPixels() {
    if (!analysisContext || analysisWidth <= 0 || analysisHeight <= 0) {
      return null;
    }

    return analysisContext.getImageData(0, 0, analysisWidth, analysisHeight).data;
  }

  function getDimensions() {
    return {
      analysisHeight,
      analysisWidth,
      frameHeight,
      frameWidth,
      paletteHeight,
      paletteWidth,
    };
  }

  return {
    copyVisibleFrameToAnalysisCanvas,
    drawCurrentFrameToAnalysisCanvas,
    drawPreview,
    getAnalysisContext: () => analysisContext,
    getCameraFrameSourceRect,
    getDimensions,
    getFrameContext: () => frameContext,
    getOriginsOverlayContext: () => originsOverlayContext,
    getPaletteContext: () => paletteContext,
    grabAnalysisFrame,
    readAnalysisPixels,
    readCenterColor,
    readColorAt,
    resize,
  };
}
