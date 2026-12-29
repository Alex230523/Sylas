import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * Garde-fou du style Givre (ADR 0057) : la feuille de style ne doit plus dériver. Chaque plafond est le nombre
 * mesuré le jour où le style a été posé ; il ne peut que baisser. Une règle nouvelle prend un jeton
 * (`--fs-*`, `--radius-*`, une couleur de `:root`) : si ce test échoue, c'est qu'une valeur écrite en dur a
 * été ajoutée. Quand un lot en retire, baisser le plafond dans la même pull request.
 */
/** Mesurés le 23 décembre 2026, à la pose du socle (lot 1). */
const HEX_MAX = 68;
const FONT_SIZES_MAX = 24;
const RADII_MAX = 12;

const css = readFileSync(new URL("../../src/app/globals.css", import.meta.url), "utf8");
/** La feuille sans les blocs de jetons (`:root { … }`, clair et sombre) ni les commentaires. */
const rules = css.replace(/\/\*[\s\S]*?\*\//g, "").replace(/:root(\[[^\]]*\])*\s*\{[^}]*\}/g, "");

function distinct(pattern: RegExp): string[] {
  return [...new Set([...rules.matchAll(pattern)].map((m) => m[1]!.toLowerCase()))].sort();
}

describe("jetons de design", () => {
  it("n'ajoute pas de couleur écrite en dur dans une règle", () => {
    const colors = [...rules.matchAll(/#[0-9a-f]{3,8}\b/gi)].length;
    expect(colors).toBeLessThanOrEqual(HEX_MAX);
  });
  it("n'ajoute pas de taille de texte hors de l'échelle", () => {
    expect(distinct(/font-size:\s*([\d.]+px)/g).length).toBeLessThanOrEqual(FONT_SIZES_MAX);
  });
  it("n'ajoute pas de rayon d'arrondi nouveau", () => {
    expect(distinct(/border-radius:\s*([\d.]+px)\s*;/g).length).toBeLessThanOrEqual(RADII_MAX);
  });
  it("définit les jetons du style Givre en clair comme en sombre", () => {
    for (const token of ["--card-base", "--card-edge", "--card-shadow", "--tile", "--pill", "--rail", "--rail-ink", "--accent-solid"]) {
      // Une fois en clair, puis dans les deux blocs sombres (choix « Sombre », et « Système » sur un appareil sombre).
      expect(css.split(`${token}:`).length - 1, token).toBeGreaterThanOrEqual(3);
    }
  });
});

describe("menus déroulants", () => {
  // Un <select> habillé en `.input` garde la flèche et la hauteur natives de Safari : plus petit que le champ
  // d'à côté (formulaire « Saisir une mesure », 29/12/2026). `.select` le dessine à la hauteur des champs.
  it("tout <select> porte la classe `select`", async () => {
    const { readdirSync, readFileSync, statSync } = await import("node:fs");
    const { join } = await import("node:path");
    const walk = (dir: string, out: string[] = []): string[] => {
      for (const name of readdirSync(dir)) {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) walk(path, out);
        else if (name.endsWith(".tsx")) out.push(path);
      }
      return out;
    };
    const found: string[] = [];
    for (const path of walk("src")) {
      const source = readFileSync(path, "utf8");
      for (const m of source.matchAll(/<select\b[^>]*?>/gs)) {
        if (!/className=(?:"[^"]*\bselect\b[^"]*"|\{[^}]*\bselect\b[^}]*\})/.test(m[0])) {
          found.push(`${path}:${source.slice(0, m.index).split("\n").length}`);
        }
      }
    }
    expect(found).toEqual([]);
  });
});
