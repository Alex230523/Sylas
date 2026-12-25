import { z } from "zod";
import { MAP_STATUSES } from "./map-filter";
import type { MapPinStatus } from "./map";

/**
 * Palette des couleurs de la carte des Voyages (atlas, lot 11) : une couleur
 * par statut de lieu, choisie par Alex dans une palette fermée. Pur : ce
 * fichier est aussi lu par le navigateur (le formulaire) ; la lecture et
 * l'écriture en base sont dans `map-colors.ts`.
 *
 * Pourquoi une palette et pas un code libre : chaque nom renvoie à un jeton
 * du design system, qui a sa valeur en thème clair et en thème sombre, et
 * dont le contraste sur le fond est vérifié par un test. La couleur n'est
 * jamais le seul signe d'un statut (forme du repère, libellé, légende) ; deux
 * statuts ne peuvent pourtant pas partager une couleur, parce que sur la
 * carte groupée deux ronds pleins de même couleur ne se distingueraient plus.
 */
export const MAP_COLORS = ["bleu", "azur", "violet", "gris", "vert", "ambre", "rose", "rouge"] as const;
export type MapColor = (typeof MAP_COLORS)[number];

/** Le jeton CSS de chaque couleur (`src/app/globals.css`). */
export const MAP_COLOR_TOKENS: Record<MapColor, string> = {
  bleu: "--accent",
  azur: "--orb-mid",
  violet: "--violet-ink",
  gris: "--muted",
  vert: "--success",
  ambre: "--warn",
  rose: "--pink-ink",
  rouge: "--danger",
};
export const MAP_COLOR_LABELS: Record<MapColor, string> = {
  bleu: "Bleu",
  azur: "Azur",
  violet: "Violet",
  gris: "Gris",
  vert: "Vert",
  ambre: "Ambre",
  rose: "Rose",
  rouge: "Rouge",
};

export type MapColors = Record<MapPinStatus, MapColor>;
export const DEFAULT_MAP_COLORS: MapColors = {
  visited: "bleu",
  confirmed: "azur",
  planned: "violet",
  to_confirm: "gris",
  wishlist: "ambre",
};

const color = z.enum(MAP_COLORS);
export const mapColorsInput = z.strictObject({
  colors: z.strictObject({ visited: color, confirmed: color, planned: color, to_confirm: color, wishlist: color }).optional(),
  /** Revenir aux couleurs d'origine. */
  reset: z.boolean().optional(),
});

/** Ce que la base garde est relu avec prudence : une valeur inconnue retombe sur la couleur d'origine. */
export function readMapColors(stored: unknown): MapColors {
  const out = { ...DEFAULT_MAP_COLORS };
  if (stored && typeof stored === "object") {
    for (const status of MAP_STATUSES) {
      const parsed = color.safeParse((stored as Record<string, unknown>)[status]);
      if (parsed.success) out[status] = parsed.data;
    }
  }
  return out;
}

export const isDefaultMapColors = (colors: MapColors) => MAP_STATUSES.every((s) => colors[s] === DEFAULT_MAP_COLORS[s]);

/** Les propriétés CSS que la page pose sur la carte et ses listes : `--atlas-visited: var(--accent)`… */
export function mapColorStyle(colors: MapColors): Record<string, string> {
  return Object.fromEntries(MAP_STATUSES.map((s) => [`--atlas-${s.replace("_", "-")}`, `var(${MAP_COLOR_TOKENS[colors[s]]})`]));
}
