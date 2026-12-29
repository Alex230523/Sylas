/**
 * « Ma carte » : les couleurs que la carte calcule elle-même. Une bulle pleine porte ses initiales ; leur encre se choisit
 * d'après le fond, pour rester lisible sur les huit teintes des groupes comme sur celles du dernier échange.
 */
export const CONTACT_SHADES = [
  { key: "recent", label: "Moins d'un mois", color: "#008a17", test: (days: number | null) => days !== null && days <= 30 },
  { key: "tiede", label: "Un à six mois", color: "#f47230", test: (days: number | null) => days !== null && days <= 182 },
  { key: "ancien", label: "Plus de six mois", color: "#5b6472", test: (days: number | null) => days !== null },
  // Aucun échange CONNU : un canal non relevé ne veut pas dire aucun contact.
  { key: "aucun", label: "Aucun échange connu", color: "#c4c8cf", test: () => true },
] as const;

export const contactShade = (days: number | null | undefined) => CONTACT_SHADES.find((s) => s.test(days ?? null))!;

const channel = (v: number) => {
  const c = v / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};
/** Luminance relative (WCAG) d'une couleur « #rrggbb ». */
export function luminance(hex: string): number {
  const n = parseInt(hex.slice(1), 16);
  return 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
}
// Noir pur : avec lui, une des deux encres atteint toujours 4,5 : 1, quel que soit le fond.
const DARK = "#000000";
const LIGHT = "#ffffff";
const ratio = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
/** L'encre la plus lisible sur ce fond : blanche ou noire. Une couleur qui n'est pas en « #rrggbb » : encre sombre. */
export function inkOn(background: string): string {
  if (!/^#[0-9a-f]{6}$/i.test(background)) return DARK;
  const l = luminance(background);
  return ratio(l, luminance(LIGHT)) >= ratio(l, luminance(DARK)) ? LIGHT : DARK;
}

/** « il y a 3 jours », « aujourd'hui », « aucun échange connu ». */
export const contactAgo = (days: number | null | undefined) =>
  days === null || days === undefined
    ? "aucun échange connu"
    : days <= 0
      ? "aujourd'hui"
      : days === 1
        ? "hier"
        : days < 60
          ? `il y a ${days} jours`
          : days < 730
            ? `il y a ${Math.round(days / 30.4)} mois`
            : `il y a ${Math.floor(days / 365)} ans`;
