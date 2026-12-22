import { t } from "../../i18n.js";
import { getPaletteKeyColor } from "../collection/spectrum.js";
import { getColorNames } from "../color-name-api.js";
import { openRecapDeck } from "./recap-deck.js";
import { createChips } from "./recap-formations.js";
import { createCatcherScene, createPosterScene, createYearScenes } from "./recap-scenes.js";
import { buildYearRecap, findFavoriteCatcher, getPalettesOf } from "./recap-stats.js";

/**
 * Opens the poster of a month, or the whole story of a year.
 * @param {object} options
 * @param {string} options.period "2026-09" or "2026"
 * @param {Palette[]} options.palettes The whole collection.
 * @param {Element | null} [options.origin] What the chips come out of.
 * @param {() => Promise<{ items: CommunityFeedItem[], ownName: string }>} options.loadCollected
 */
export async function openRecap({ period, palettes, origin = null, loadCollected }) {
  if (period.includes("-")) {
    const caught = getPalettesOf(palettes, period).filter(({ colors }) => colors?.length > 0);
    if (caught.length > 0) {
      const { color } = getPaletteKeyColor(caught[0]);
      openRecapDeck({
        label: t("recap.month.title"),
        chips: createChips(caught),
        scenes: [createPosterScene({ period, palettes: caught, color })],
        origin,
      });
    }
    return;
  }

  const year = Number(period);
  const recap = buildYearRecap(palettes, year);
  if (!recap) {
    return;
  }
  const named = [recap.main.color, ...(recap.rarest ? [recap.rarest.color] : [])];
  // The figures are cut out of the font, so it has to be there.
  const [[main, rarest = ""]] = await Promise.all([
    getColorNames(named),
    document.fonts.load("600 100px SNPro", String(year)).catch(() => []),
  ]);
  const scenes = createYearScenes(recap, { main, rarest });
  const deck = openRecapDeck({
    label: t("recap.year.title"),
    chips: createChips(recap.palettes, named),
    scenes,
    origin,
  });

  // The rest of the year is on the phone. Offline or signed out, this scene
  // stays out of the story.
  try {
    const { items, ownName } = await loadCollected();
    const catcher = findFavoriteCatcher(items, year, ownName);
    if (catcher) {
      deck.insert(
        createCatcherScene(catcher, recap.sheetColors[3] ?? recap.main.color),
        scenes.length - 1,
      );
    }
  } catch {
    // Same as signed out.
  }
}
