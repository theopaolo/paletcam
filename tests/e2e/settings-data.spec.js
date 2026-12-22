import { expect, test } from "@playwright/test";
import { installDeniedCamera } from "./support/browser-fixtures.js";

test("keeps the recovery code available when a new backup needs a retry", async ({ page }) => {
  await installDeniedCamera(page);
  const accountId = "a".repeat(16);
  const secret = "b".repeat(48);
  await page.route("**/v1/pair", (route) => route.fulfill({ json: { accountId, secret } }));
  await page.route("**/v1/manifest", (route) =>
    route.fulfill({
      json: { manifest: { palettes: {}, assets: [], tombstones: {}, usageBytes: 0 } },
    }),
  );
  await page.route("**/v1/manifest", (route) => route.abort(), { times: 1 });

  await page.goto("/");
  await page.locator(".btn-open-settings").click();
  await page.locator("#settingsTabData").click();
  const code = page.getByRole("textbox", { name: /code de récupération|recovery code/i });
  await expect(page.locator("#settingsBackupCodeInput")).toBeHidden();
  await page.locator("#settingsBackupCreateButton").click();
  await expect(code).toBeVisible();
  await expect(code).toHaveAccessibleDescription(/sync/i);
  await expect(code).toHaveValue(`cc-${accountId}-${secret}`);
  await code.press("Enter");
  await expect(page.locator("#settingsBackupCopyCodeButton")).toBeVisible();
  await expect(page.locator("#settingsBackupConnectField")).toBeHidden();
  await expect(page.locator("#settingsBackupDeleteAccountButton")).toBeHidden();
  await page.locator("#settingsBackupActions summary").click();
  await expect(page.locator("#settingsBackupDeleteAccountButton")).toBeVisible();
});
