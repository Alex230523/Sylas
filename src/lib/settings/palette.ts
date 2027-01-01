import { foldSearch, searchSettings, SETTING_PAGES, type SettingPage } from "./registry";

/**
 * Les réglages dans la palette ⌘K (01/01/2027, règle 9 des Réglages) : ils viennent du registre, plus d'une liste
 * tenue à la main dans la palette — une page de réglage ajoutée au registre s'y trouve aussitôt.
 */
export type SettingCommand = { id: string; label: string; hint: "Réglages"; href: string };

/** Les deux vues des journaux ont déjà leur commande (« Journal d'événements », « Journal d'audit »). */
const OWN_COMMANDS = new Set(["/reglages/journaux"]);

const toCommand = (page: SettingPage): SettingCommand => ({
  id: `reglage:${page.href}`,
  label: `Réglages › ${page.title}`,
  hint: "Réglages",
  href: page.href,
});

const pages = SETTING_PAGES.filter((page) => page.href.startsWith("/reglages/") && !OWN_COMMANDS.has(page.href));

export const SETTING_COMMANDS: readonly SettingCommand[] = pages.map(toCommand);

/**
 * Les réglages trouvés par leur phrase ou un mot-clé (« strava », « passkey ») sans que leur nom contienne la saisie.
 * La palette les montre après les éléments trouvés : taper un mot courant puis Entrée ouvre encore d'abord ce qu'on
 * cherchait, pas une page de réglage qui le cite.
 */
export function settingsByKeyword(query: string): SettingCommand[] {
  const folded = foldSearch(query);
  if (folded.length < 2) return [];
  return searchSettings(query, pages)
    .map(toCommand)
    .filter((command) => !foldSearch(command.label).includes(folded));
}
