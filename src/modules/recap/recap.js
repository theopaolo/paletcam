import { t } from "../../i18n.js";
import { getColorNames } from "../color-name-api.js";
import { openRecapDeck } from "./recap-deck.js";
import { createCatcherSheet, createPosterSheet, createYearSheets } from "./recap-sheets.js";
import { buildYearRecap, findFavoriteCatcher, getPalettesOf } from "./recap-stats.js";

/**
 * Opens the poster of a month, or the whole story of a year.
 * @param {object} options
 * @param {string} options.period "2026-09" or "2026"
 * @param {Palette[]} options.palettes The whole collection.
 * @param {Element | null} [options.origin] What the deck grows out of.
 * @param {() => Promise<{ items: CommunityFeedItem[], ownName: string }>} options.loadCollected
 */
export async function openRecap({ period, palettes, origin = null, loadCollected }) {
  if (period.includes("-")) {
    const caught = getPalettesOf(palettes, period).filter(({ colors }) => colors?.length > 0);
    if (caught.length > 0) {
      openRecapDeck({
        label: t("recap.month.title"),
        sheets: [createPosterSheet({ period, palettes: caught })],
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
  const [main, rarest = ""] = await getColorNames(
    [recap.main.color, recap.rarest?.color].filter(Boolean),
  );
  const sheets = createYearSheets(recap, { main, rarest });
  const deck = openRecapDeck({ label: t("recap.year.title"), sheets, origin });

  // The rest of the year is on the phone. Offline or signed out, this sheet
  // stays out of the deck.
  try {
    const { items, ownName } = await loadCollected();
    const catcher = findFavoriteCatcher(items, year, ownName);
    if (catcher) {
      deck.insert(
        createCatcherSheet(catcher, recap.sheetColors[3] ?? recap.main.color),
        sheets.length - 1,
      );
    }
  } catch {
    // Same as signed out.
  }
}
