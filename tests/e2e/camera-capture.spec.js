import { expect, test } from "@playwright/test";
import { installSyntheticCamera } from "./support/browser-fixtures.js";

async function readCapturedPalette(page) {
  return page.evaluate(async () => {
    const database = await new Promise((resolve, reject) => {
      const request = indexedDB.open("PaletcamDB");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });

    try {
      const transaction = database.transaction(["palettes", "paletteAssets"], "readonly");
      const palette = await new Promise((resolve, reject) => {
        const request = transaction.objectStore("palettes").getAll();
        request.onsuccess = () => resolve(request.result.at(-1) ?? null);
        request.onerror = () => reject(request.error);
      });

      if (!palette) return null;

      const asset = await new Promise((resolve, reject) => {
        const request = transaction.objectStore("paletteAssets").get(palette.id);
        request.onsuccess = () => resolve(request.result ?? null);
        request.onerror = () => reject(request.error);
      });

      return {
        captureAspectRatio: palette.captureAspectRatio,
        colorCount: palette.colors?.length ?? 0,
        hasPhotoAsset: palette.hasPhotoAsset,
        id: palette.id,
        photoSize: asset?.photoBlob?.size ?? 0,
        photoType: asset?.photoBlob?.type ?? "",
      };
    } finally {
      database.close();
    }
  });
}

test.beforeEach(async ({ page }) => {
  await installSyntheticCamera(page);
});

/**
 * On iOS the focus of a fresh page restarts the camera once, 900 ms later
 * (camera-resume-policy.js), and taps go nowhere meanwhile. Let it pass.
 */
async function openCamera(page, testInfo) {
  await page.goto("/");
  if (testInfo.project.name === "mobile-webkit") {
    await page.waitForTimeout(1500);
  }
}

test("Pins toggles the locks on a steady feed and a stripe toggles only its own lock", async ({
  page,
}, testInfo) => {
  await openCamera(page, testInfo);
  const hints = page.locator(".palette-lock-hint");
  const pins = page.locator("#pinsKey");
  const tray = page.locator(".btn-config");
  await expect(hints).toHaveCount(4);
  await tray.click();
  await pins.click();
  await expect(pins).toHaveAttribute("aria-pressed", "false");
  await expect(hints).toHaveCount(0);
  await pins.click();
  await expect(hints).toHaveCount(4);
  await tray.click();

  const stripe = hints.nth(1);
  const palette = page.locator("#canvas-palette");
  const width = await palette.evaluate((canvas) => canvas.clientWidth);
  const tapStripe = () => palette.click({ position: { x: (width * 3) / 8, y: 30 } });
  await tapStripe();
  await expect(stripe).toHaveClass(/is-locked/);
  await expect(page.locator(".palette-lock-hint.is-locked")).toHaveCount(1);
  await tapStripe();
  await expect(stripe).not.toHaveClass(/is-locked/);
});

test("a tap on the frame grabs the color under it, a tap on its marker lets it go", async ({
  page,
}, testInfo) => {
  await openCamera(page, testInfo);
  const hints = page.locator(".palette-lock-hint");
  const locked = page.locator(".palette-lock-hint.is-locked");
  await expect(hints).toHaveCount(4);

  // The feed is five vertical bands, the palette holds four colors.
  const frame = await page.locator(".camera-meter-layer").boundingBox();
  const tapAt = (x, y) => page.mouse.click(frame.x + frame.width * x, frame.y + frame.height * y);
  const grabbed = locked.locator(".palette-lock-hint-number");
  const blue = /^rgb\((68|69|70), 12[234], 15[678]\)$/;

  await tapAt(0.5, 0.2);
  await expect(locked).toHaveCount(1);
  await expect(grabbed).toHaveCSS("background-color", blue);
  await expect(page.locator(".grabbed-chip")).toHaveCount(0);

  // It holds while the extraction goes on.
  await page.waitForTimeout(1500);
  await expect(locked).toHaveCount(1);
  await expect(grabbed).toHaveCSS("background-color", blue);

  // The same color elsewhere is not pinned twice, its marker moves there.
  await tapAt(0.5, 0.7);
  await page.waitForTimeout(300);
  await expect(locked).toHaveCount(1);

  await tapAt(0.5, 0.7);
  await expect(locked).toHaveCount(0);

  // With every stripe pinned, one more tap changes nothing.
  for (const [index, x] of [0.1, 0.3, 0.7, 0.9].entries()) {
    await tapAt(x, 0.2);
    await expect(locked).toHaveCount(index + 1);
  }
  await tapAt(0.5, 0.6);
  await expect(locked).toHaveCount(4);
});

test("a grabbed color keeps its stripe while the app goes away and the camera restarts", async ({
  page,
}, testInfo) => {
  await openCamera(page, testInfo);
  const hints = page.locator(".palette-lock-hint");
  await expect(hints).toHaveCount(4);
  const frame = await page.locator(".camera-meter-layer").boundingBox();
  await page.mouse.click(frame.x + frame.width / 2, frame.y + frame.height * 0.2);
  // Blue is the middle band. Reading a canvas back can be off by a unit.
  const readStripes = () =>
    page.evaluate(() => {
      const canvas = document.querySelector("#canvas-palette");
      const context = canvas.getContext("2d");
      return [...document.querySelectorAll(".palette-lock-hint")].map((hint, slot) => {
        const x = (canvas.width * (slot + 0.5)) / 4;
        const [r, g, b] = context.getImageData(x, canvas.height / 2, 1, 1).data;
        return {
          isLocked: hint.classList.contains("is-locked"),
          isBlue: Math.hypot(r - 69, g - 123, b - 157) < 6,
        };
      });
    });
  const pinnedBlue = { isLocked: true, isBlue: true };
  const other = { isLocked: false, isBlue: false };
  await expect
    .poll(async () => (await readStripes()).filter((stripe) => stripe.isLocked))
    .toEqual([pinnedBlue]);
  const slot = (await readStripes()).findIndex((stripe) => stripe.isLocked);

  const setVisibility = (state) =>
    page.evaluate((value) => {
      Object.defineProperty(document, "visibilityState", { configurable: true, value });
      document.dispatchEvent(new Event("visibilitychange"));
    }, state);
  const countRequests = () =>
    page.evaluate(() => window.__syntheticCameraTestState.requests.length);
  const requestsBefore = await countRequests();
  await setVisibility("hidden");
  await setVisibility("visible");
  if (testInfo.project.name === "mobile-webkit") {
    await expect.poll(countRequests).toBeGreaterThan(requestsBefore);
  }
  // Past the grace after a restart, so a pin about to let go would be gone.
  await page.waitForTimeout(3000);

  // Same stripe, and the pinned color is not listed a second time.
  expect(await readStripes()).toEqual(
    [0, 1, 2, 3].map((index) => (index === slot ? pinnedBlue : other)),
  );
});

test("captures a synthetic camera frame and persists its palette with photo", async ({
  page,
}, testInfo) => {
  test.skip(
    testInfo.project.name === "mobile-webkit",
    "Playwright WebKit aborts Blob-backed IndexedDB writes; physical iOS remains a release check.",
  );
  await page.goto("/");

  await expect
    .poll(() =>
      page.evaluate(() =>
        window.__syntheticCameraTestState.requests.some(
          (request) => request.facingMode === "environment",
        ),
      ),
    )
    .toBe(true);
  await expect(page.locator(".btn-capture")).toBeEnabled();
  await page.locator(".btn-capture").click();

  await expect
    .poll(() => readCapturedPalette(page))
    .toMatchObject({
      captureAspectRatio: "4:3",
      colorCount: 4,
      hasPhotoAsset: true,
    });

  const captured = await readCapturedPalette(page);
  expect(captured.photoSize).toBeGreaterThan(0);
  expect(["image/jpeg", "image/webp"]).toContain(captured.photoType);
  await expect(page.locator("#photo")).toHaveAttribute("data-palette-id", String(captured.id));
  await expect(page.locator("#photo")).toBeVisible();
});

test("switches a live synthetic stream from rear to front camera", async ({ page }) => {
  await page.goto("/offline.html");

  const result = await page.evaluate(async () => {
    const { createCameraController } = await import("/modules/camera-controller.js");
    const video = document.createElement("video");
    const controller = createCameraController({ cameraFeed: video });

    const rearStarted = await controller.startStream();
    const rearTrack = video.srcObject.getVideoTracks()[0];
    const frontStarted = await controller.toggleFacingMode();
    const frontTrack = video.srcObject.getVideoTracks()[0];
    const state = window.__syntheticCameraTestState;
    const snapshot = {
      facingMode: controller.getFacingMode(),
      frontStarted,
      frontTrackState: frontTrack.readyState,
      rearStarted,
      rearTrackState: rearTrack.readyState,
      requests: state.requests.map((request) => request.facingMode),
      stopsBeforeDestroy: state.stopCount,
    };

    controller.destroy();
    return { ...snapshot, stopsAfterDestroy: state.stopCount };
  });

  expect(result).toEqual({
    facingMode: "user",
    frontStarted: true,
    frontTrackState: "live",
    rearStarted: true,
    rearTrackState: "ended",
    requests: ["environment", "user"],
    stopsAfterDestroy: 2,
    stopsBeforeDestroy: 1,
  });
});
