import { expect, test } from "@playwright/test";
import { installDeniedCamera, seedPalette } from "./support/browser-fixtures.js";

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
  await expect(page.locator(".recap-sheet")).toHaveCount(1);
  await expect(page.locator('.recap-sheet--poster[data-state="ready"]')).toBeVisible();
  const size = await page
    .locator(".recap-slot img")
    .evaluate((/** @type {HTMLImageElement} */ image) => [image.naturalWidth, image.naturalHeight]);
  expect(size).toEqual([2160, 2700]);

  await page.locator(".recap-close").click();
  await expect(page.locator(".recap")).toHaveCount(0);
  await expect(page.locator(".collection-calendar")).toBeVisible();
});

test("the year in color tells its figures and ends on its poster", async ({ page }) => {
  await page.locator(".calendar-year").click();
  await expect(page.locator(".recap-sheet--cover[data-playing]")).toBeVisible();

  await page.keyboard.press("ArrowRight");
  await expect(page.locator(".recap-sheet--numbers[data-playing] .recap-title")).toHaveAttribute(
    "aria-label",
    /^5 /,
  );
  const count = await page.locator(".recap-sheet").count();
  for (let step = 2; step < count; step += 1) {
    await page.keyboard.press("ArrowRight");
  }
  await expect(
    page.locator('.recap-sheet--poster[data-playing][data-state="ready"]'),
  ).toBeVisible();

  await page.keyboard.press("Escape");
  await expect(page.locator(".recap")).toHaveCount(0);
  await expect(page.locator(".collection-panel.visible")).toBeVisible();
});
