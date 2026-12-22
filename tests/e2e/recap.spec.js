import { expect, test } from "@playwright/test";
import { installDeniedCamera, seedPalette } from "./support/browser-fixtures.js";

/** The poster is drawn and printed for real, which takes a while without a GPU. */
const PRINT_TIMEOUT_MS = 20_000;
const ONE_PIXEL_PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";

test.beforeEach(async ({ browserName, page }) => {
  // Playwright's WebKit cannot store blobs in IndexedDB. The recap draws a
  // catch without a photo as plain colors.
  const hasPhotoAsset = browserName !== "webkit";
  await installDeniedCamera(page);
  await page.goto("/");
  for (let index = 0; index < 5; index += 1) {
    await seedPalette(
      page,
      {
        id: 9500 + index,
        timestamp: `2025-0${index < 3 ? 6 : 7}-1${index}T12:00:00.000Z`,
        colors: [
          { r: 210, g: 40 + index, b: 50 },
          { r: 40, g: 60 + index * 30, b: 180 },
        ],
        captureAspectRatio: "4:3",
        captureCropRect: null,
        polaroidRenderSettings: { footerLabel: "Color Catchers" },
        remoteCatchId: null,
        moderationStatus: null,
        postedAt: null,
        moderationUpdatedAt: null,
        lastModerationCheckAt: null,
        hasPhotoAsset,
        favoritedAt: index === 0 ? "2025-08-01T12:00:00.000Z" : null,
      },
      { photoBase64: hasPhotoAsset ? ONE_PIXEL_PNG_BASE64 : null },
    );
  }
  await page.reload();
  await page.locator(".btn-view-collection").click();
  await page.locator("#collectionViewCalendarButton").click();
});

test("a month of the calendar opens its poster and closes back on the calendar", async ({
  page,
}) => {
  await page.locator(".calendar-month-open").first().click();
  await expect(page.locator(".recap-scene")).toHaveCount(1);
  await expect(page.locator('.recap-scene--poster[data-state="ready"]')).toBeVisible({
    timeout: PRINT_TIMEOUT_MS,
  });
  const size = await page
    .locator(".recap-paper img")
    .evaluate((/** @type {HTMLImageElement} */ image) => [image.naturalWidth, image.naturalHeight]);
  expect(size).toEqual([2160, 2700]);

  await page.locator(".recap-close").click();
  await expect(page.locator(".recap")).toHaveCount(0);
  await expect(page.locator(".collection-calendar")).toBeVisible();
});

test("the year in color tells its figures and ends on its poster", async ({ page }) => {
  await page.locator(".calendar-year").click();
  await expect(page.locator(".recap-scene--cover[data-playing]")).toBeVisible();

  await page.keyboard.press("ArrowRight");
  await expect(page.locator(".recap-scene--heap[data-playing] .recap-title")).toHaveAttribute(
    "aria-label",
    /^5 /,
  );
  const count = await page.locator(".recap-scene").count();
  for (let step = 2; step < count; step += 1) {
    await page.keyboard.press("ArrowRight");
  }
  await expect(page.locator('.recap-scene--poster[data-playing][data-state="ready"]')).toBeVisible({
    timeout: PRINT_TIMEOUT_MS,
  });

  await page.keyboard.press("Escape");
  await expect(page.locator(".recap")).toHaveCount(0);
  await expect(page.locator(".collection-panel.visible")).toBeVisible();
});

test("the year in color goes on by itself, waits for a held finger and shows a single favourite", async ({
  page,
}) => {
  await page.locator(".calendar-year").click();
  await expect(page.locator(".recap-scene--favorites .recap-print")).toHaveCount(1);
  /** The bar of the current scene is its clock: ending it ends the wait. */
  const getClock = () =>
    page.evaluate(() => {
      const clock = document
        .getAnimations()
        .find(({ effect }) =>
          /** @type {KeyframeEffect} */ (effect).target?.closest(".recap-progress"),
        );
      return clock?.playState ?? "none";
    });
  await expect.poll(getClock).toBe("running");
  await page.mouse.move(200, 300);
  await page.mouse.down();
  await expect.poll(getClock).toBe("paused");
  // Longer than a tap: letting go must not turn the page.
  await page.waitForTimeout(500);
  await page.mouse.up();
  await expect.poll(getClock).toBe("running");
  await expect(page.locator(".recap-scene--cover[data-playing]")).toBeVisible();

  await page.evaluate(() => {
    for (const animation of document.getAnimations()) {
      const { target } = /** @type {KeyframeEffect} */ (animation.effect);
      if (target?.closest(".recap-progress")) {
        animation.finish();
      }
    }
  });
  await expect(page.locator(".recap-scene--heap[data-playing]")).toBeVisible();
});

test("the year in color pauses with its button, and a tap on the favourites turns the page", async ({
  page,
}) => {
  await page.locator(".calendar-year").click();
  const pause = page.locator(".recap-pause");
  const getClock = () =>
    page.evaluate(() => {
      const clock = document
        .getAnimations()
        .find(({ effect }) =>
          /** @type {KeyframeEffect} */ (effect).target?.closest(".recap-progress"),
        );
      return clock?.playState ?? "none";
    });
  await expect.poll(getClock).toBe("running");
  await pause.click();
  await expect(pause).toHaveClass(/is-paused/);
  await expect.poll(getClock).toBe("paused");

  // It stays paused from one scene to the next.
  for (let step = 0; step < 10; step += 1) {
    if (await page.locator(".recap-scene--favorites:not([inert])").count()) {
      break;
    }
    await page.keyboard.press("ArrowRight");
  }
  await expect(page.locator(".recap-scene--favorites[data-playing]")).toBeVisible();
  await expect.poll(getClock).toBe("paused");
  await page.locator(".recap-scene--favorites .recap-print").click();
  await expect(page.locator(".recap-scene--poster[data-playing]")).toBeVisible();
  // Nothing turns by itself on the last scene.
  await expect(pause).toBeHidden();
});
