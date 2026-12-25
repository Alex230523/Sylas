import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { contrastRatio } from "@/domains/mail/compose-doc";
import {
  DEFAULT_MAP_COLORS,
  isDefaultMapColors,
  MAP_COLOR_LABELS,
  MAP_COLOR_TOKENS,
  MAP_COLORS,
  mapColorsInput,
  mapColorStyle,
  readMapColors,
} from "@/domains/travel/map-palette";

/** Couleurs de la carte : la palette, ce qui est relu de la base, et le contraste de chaque couleur dans les deux thèmes. */
const css = readFileSync(path.join(process.cwd(), "src/app/globals.css"), "utf8");
/** Un jeton en thème clair (sa première définition, `:root`) et en thème sombre (la suivante). */
function tones(token: string): { light: string; dark: string } {
  const found = [...css.matchAll(new RegExp(`^\\s*${token}:\\s*(#[0-9a-fA-F]{6});`, "gm"))].map((m) => m[1]!);
  if (found.length < 2) throw new Error(`${token} : une valeur claire et une valeur sombre attendues`);
  return { light: found[0]!, dark: found[1]! };
}

describe("palette de la carte", () => {
  it("chaque couleur a son jeton et son libellé, tous différents", () => {
    expect(new Set(Object.values(MAP_COLOR_TOKENS)).size).toBe(MAP_COLORS.length);
    expect(Object.keys(MAP_COLOR_LABELS)).toEqual([...MAP_COLORS]);
  });

  it("chaque couleur se détache du fond de la page et du fond des panneaux, en clair comme en sombre (3:1 au moins)", () => {
    const backgrounds = { bg: tones("--bg"), panel: tones("--panel") };
    expect(backgrounds.bg.light).not.toBe(backgrounds.bg.dark);
    for (const color of MAP_COLORS) {
      const tone = tones(MAP_COLOR_TOKENS[color]);
      for (const theme of ["light", "dark"] as const) {
        for (const [name, background] of Object.entries(backgrounds)) {
          expect(contrastRatio(tone[theme], background[theme]), `${color} sur ${name}, thème ${theme}`).toBeGreaterThanOrEqual(3);
        }
      }
    }
  });

  it("les couleurs d'origine sont toutes différentes", () => {
    expect(new Set(Object.values(DEFAULT_MAP_COLORS)).size).toBe(5);
    expect(isDefaultMapColors(DEFAULT_MAP_COLORS)).toBe(true);
    expect(isDefaultMapColors({ ...DEFAULT_MAP_COLORS, visited: "vert" })).toBe(false);
  });
});

describe("couleurs relues et posées", () => {
  it("une valeur inconnue ou absente retombe sur la couleur d'origine", () => {
    expect(readMapColors(undefined)).toEqual(DEFAULT_MAP_COLORS);
    expect(readMapColors("texte")).toEqual(DEFAULT_MAP_COLORS);
    expect(readMapColors({ visited: "vert", wishlist: "#ff0000", autre: "bleu" })).toEqual({ ...DEFAULT_MAP_COLORS, visited: "vert" });
  });

  it("le style posé sur la page ne contient que des jetons, jamais un code de couleur", () => {
    const style = mapColorStyle({ ...DEFAULT_MAP_COLORS, to_confirm: "rose" });
    expect(style).toEqual({
      "--atlas-visited": "var(--accent)",
      "--atlas-confirmed": "var(--orb-mid)",
      "--atlas-planned": "var(--violet-ink)",
      "--atlas-to-confirm": "var(--pink-ink)",
      "--atlas-wishlist": "var(--warn)",
    });
  });

  it("le formulaire refuse un statut manquant, une couleur hors palette, un champ en trop", () => {
    expect(mapColorsInput.safeParse({ colors: DEFAULT_MAP_COLORS }).success).toBe(true);
    expect(mapColorsInput.safeParse({ reset: true }).success).toBe(true);
    expect(mapColorsInput.safeParse({ colors: { ...DEFAULT_MAP_COLORS, visited: "#123456" } }).success).toBe(false);
    expect(mapColorsInput.safeParse({ colors: { visited: "bleu" } }).success).toBe(false);
    expect(mapColorsInput.safeParse({ colors: { ...DEFAULT_MAP_COLORS, residence: "vert" } }).success).toBe(false);
  });
});
