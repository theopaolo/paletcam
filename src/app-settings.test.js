import { afterEach, describe, expect, test } from "bun:test";

const SETTINGS_STORAGE_KEY = "paletcam:settings:v1";
const GLOBAL_SETTINGS_STORE_KEY = "__paletcamAppSettingsStore__";

function createLocalStorageMock(initialValue = null) {
  const store = new Map();

  if (initialValue !== null) {
    store.set(SETTINGS_STORAGE_KEY, JSON.stringify(initialValue));
  }

  return {
    getItem(key) {
      return store.has(key) ? store.get(key) : null;
    },
    setItem(key, value) {
      store.set(key, String(value));
    },
    removeItem(key) {
      store.delete(key);
    },
    dump(key) {
      return store.has(key) ? store.get(key) : null;
    },
  };
}

async function loadAppSettingsModule(initialSettings = null) {
  const localStorageMock = createLocalStorageMock(initialSettings);
  globalThis.localStorage = localStorageMock;
  delete globalThis[GLOBAL_SETTINGS_STORE_KEY];

  const moduleUrl = new URL("./app-settings.js", import.meta.url);
  const module = await import(moduleUrl.href);
  module.resetAppSettingsForTests();
  return { module, localStorageMock };
}

afterEach(() => {
  delete globalThis.localStorage;
  delete globalThis[GLOBAL_SETTINGS_STORE_KEY];
});

// collectionViewMode carries the representative coverage for the generic store
// machinery (valid load round-trip, change notifications, reset patch). Other
// fields below only assert their own distinct validation rules.
describe("app-settings store", () => {
  test("loads a persisted setting", async () => {
    const { module } = await loadAppSettingsModule({
      collectionViewMode: "swatch",
    });

    expect(module.getAppSettings().collectionViewMode).toBe("swatch");
  });

  test("drops the retired captureMode setting", async () => {
    const { module } = await loadAppSettingsModule({
      captureMode: "ral",
    });

    expect(module.getAppSettings()).not.toHaveProperty("captureMode");
  });

  test("notifies listeners when a setting changes", async () => {
    const { module } = await loadAppSettingsModule();
    const updates = [];
    module.subscribeAppSettings((settings) => updates.push(settings));

    module.updateAppSettings({ collectionViewMode: "swatch" });

    expect(updates).toHaveLength(1);
    expect(updates[0].collectionViewMode).toBe("swatch");
  });

  test("does not notify when a setting is unchanged", async () => {
    const { module } = await loadAppSettingsModule();
    const updates = [];
    module.subscribeAppSettings((settings) => updates.push(settings));

    module.updateAppSettings({ collectionViewMode: "grid" });

    expect(updates).toHaveLength(0);
  });

  test("default reset patch restores the defaults", async () => {
    const { module } = await loadAppSettingsModule();

    module.updateAppSettings({ collectionViewMode: "swatch" });
    module.updateAppSettings(module.getDefaultAppSettingsResetPatch());

    expect(module.getAppSettings().collectionViewMode).toBe("grid");
  });
});

describe("app-settings collectionViewMode", () => {
  test("normalizes invalid or retired collectionViewMode to grid", async () => {
    const { module } = await loadAppSettingsModule({
      collectionViewMode: "list",
      collectionColumns: { grid: 9, swatch: 5 },
    });

    expect(module.getAppSettings().collectionViewMode).toBe("grid");
    module.updateAppSettings({ collectionViewMode: "rings" });
    expect(module.getAppSettings().collectionViewMode).toBe("grid");
    expect(module.getAppSettings().collectionColumns).toEqual({
      grid: 2,
      bands: 1,
      calendar: 1,
      swatch: 5,
      spectrum: 4,
      rings: 4,
    });
  });

  test("zooms one view without resetting the others", async () => {
    const { module } = await loadAppSettingsModule({ collectionColumns: { swatch: 5 } });

    module.updateAppSettings({ collectionColumns: { grid: 3 } });

    expect(module.getAppSettings().collectionColumns.grid).toBe(3);
    expect(module.getAppSettings().collectionColumns.swatch).toBe(5);
  });

  test("the community gallery starts on the largest cards and zooms on its own", async () => {
    const { module } = await loadAppSettingsModule({ collectionColumns: { grid: 3 } });

    expect(module.getAppSettings().communityColumns).toEqual({
      grid: 1,
      bands: 1,
      calendar: 1,
      swatch: 3,
      spectrum: 3,
      rings: 3,
    });

    module.updateAppSettings({ communityColumns: { grid: 2 } });

    expect(module.getAppSettings().communityColumns.grid).toBe(2);
    expect(module.getAppSettings().collectionColumns.grid).toBe(3);

    module.updateAppSettings({ collectionColumns: { grid: 4 } });

    expect(module.getAppSettings().communityColumns.grid).toBe(2);
  });

  // Representative persist-to-localStorage assertion for the whole settings store.
  test("persists updates and notifies listeners", async () => {
    const { module, localStorageMock } = await loadAppSettingsModule();
    const updates = [];
    module.subscribeAppSettings((settings) => updates.push(settings));

    module.updateAppSettings({ collectionViewMode: "spectrum" });

    expect(module.getAppSettings().collectionViewMode).toBe("spectrum");
    expect(updates).toHaveLength(1);
    expect(updates[0].collectionViewMode).toBe("spectrum");
    expect(JSON.parse(localStorageMock.dump(SETTINGS_STORAGE_KEY)).collectionViewMode).toBe(
      "spectrum",
    );
  });
});

describe("app-settings locale", () => {
  test("normalizes invalid locales to fr", async () => {
    const { module } = await loadAppSettingsModule({
      locale: "de",
    });

    expect(module.getAppSettings().locale).toBe("fr");
  });
});

describe("app-settings performanceHudEnabled", () => {
  // Guards falsy (false) boolean persistence, which enum fields above do not cover.
  test("persists updates and resets to false", async () => {
    const { module, localStorageMock } = await loadAppSettingsModule();

    module.updateAppSettings({
      performanceHudEnabled: true,
    });

    expect(module.getAppSettings().performanceHudEnabled).toBe(true);
    expect(JSON.parse(localStorageMock.dump(SETTINGS_STORAGE_KEY)).performanceHudEnabled).toBe(
      true,
    );

    module.updateAppSettings({
      performanceHudEnabled: false,
    });

    expect(module.getAppSettings().performanceHudEnabled).toBe(false);
    expect(JSON.parse(localStorageMock.dump(SETTINGS_STORAGE_KEY)).performanceHudEnabled).toBe(
      false,
    );
  });
});

describe("app-settings polaroidFooterLabel", () => {
  test("normalizes blank values back to the default label", async () => {
    const { module } = await loadAppSettingsModule({
      polaroidFooterLabel: "   ",
    });

    expect(module.getAppSettings().polaroidFooterLabel).toBe("colorcatchers.co");
  });

  test("persists updates and trims whitespace", async () => {
    const { module, localStorageMock } = await loadAppSettingsModule();

    module.updateAppSettings({
      polaroidFooterLabel: "  my label  ",
    });

    expect(module.getAppSettings().polaroidFooterLabel).toBe("my label");
    expect(JSON.parse(localStorageMock.dump(SETTINGS_STORAGE_KEY)).polaroidFooterLabel).toBe(
      "my label",
    );
  });
});

describe("app-settings lastBackupAt", () => {
  test("defaults to null and rejects non-date strings", async () => {
    const { module } = await loadAppSettingsModule({
      lastBackupAt: "not-a-date",
    });

    expect(module.getAppSettings().lastBackupAt).toBeNull();
  });

  test("persists a valid ISO timestamp", async () => {
    const { module, localStorageMock } = await loadAppSettingsModule();

    module.updateAppSettings({ lastBackupAt: "2026-08-15T10:00:00.000Z" });

    expect(module.getAppSettings().lastBackupAt).toBe("2026-08-15T10:00:00.000Z");
    expect(JSON.parse(localStorageMock.dump(SETTINGS_STORAGE_KEY)).lastBackupAt).toBe(
      "2026-08-15T10:00:00.000Z",
    );
  });
});

describe("app-settings hybrid", () => {
  test("persists Tone and neutral balance while resetting retired selector controls", async () => {
    const { module, localStorageMock } = await loadAppSettingsModule();

    module.updateAppSettings({
      hybrid: { neutralBalance: "neutrals", rarityStrength: 0.4, tone: 0.42 },
    });

    expect(module.getAppSettings().hybrid.tone).toBe(0.42);
    expect(module.getAppSettings().hybrid.neutralBalance).toBe("neutrals");
    expect(JSON.parse(localStorageMock.dump(SETTINGS_STORAGE_KEY)).hybrid.tone).toBe(0.42);

    module.resetAppSettingsForTests();

    expect(module.getAppSettings().hybrid.tone).toBe(0.42);
    expect(module.getAppSettings().hybrid.neutralBalance).toBe("neutrals");
    expect(module.getAppSettings().hybrid.rarityStrength).toBe(0.2);
  });

  test("normalizes an invalid neutral balance to balanced", async () => {
    const { module } = await loadAppSettingsModule({
      hybrid: { neutralBalance: "extreme" },
    });

    expect(module.getAppSettings().hybrid.neutralBalance).toBe("balanced");
  });
});

describe("app-settings legacy overrides", () => {
  test("keeps stored analysis tuning while ignoring the removed oneMoreColor override", async () => {
    const { module } = await loadAppSettingsModule({
      oneMoreColor: false,
      medianCut: { quantizedPoolSize: 24, maxQuantizerPixels: 40000 },
    });

    const settings = module.getAppSettings();
    const defaults = module.getDefaultAppSettings();

    expect(settings.oneMoreColor).toBe(defaults.oneMoreColor);
    expect(settings.medianCut).toEqual({ quantizedPoolSize: 24, maxQuantizerPixels: 40000 });
  });

  test("drops removed paletteSelector and paletteScoring fields", async () => {
    const { module } = await loadAppSettingsModule({
      paletteSelector: "current",
      paletteScoring: { rarityWeight: 18 },
    });

    const settings = module.getAppSettings();

    expect(settings.paletteSelector).toBeUndefined();
    expect(settings.paletteScoring).toBeUndefined();
  });
});
