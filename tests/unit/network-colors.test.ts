import { describe, expect, it } from "vitest";
import { CONTACT_SHADES, contactAgo, contactShade, inkOn, luminance } from "@/domains/crm/network-colors";

const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
};

describe("Ma carte : couleurs des bulles", () => {
  it("range un dernier échange dans sa tranche ; aucun échange connu a la sienne", () => {
    expect([0, 30, 31, 182, 183, 900, null, undefined].map((d) => contactShade(d).key)).toEqual([
      "recent",
      "recent",
      "tiede",
      "tiede",
      "ancien",
      "ancien",
      "aucun",
      "aucun",
    ]);
  });

  it("choisit pour les initiales l'encre la plus lisible, sur chaque teinte de la carte", () => {
    const groups = ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17", "#6a4ce2", "#ec4647", "#9c9c9c"];
    for (const color of [...groups, ...CONTACT_SHADES.map((s) => s.color)])
      expect(contrast(color, inkOn(color))).toBeGreaterThanOrEqual(4.5);
    expect(inkOn("#0f172a")).toBe("#ffffff");
    expect(inkOn("#ffffff")).toBe("#000000");
    // Une couleur de projet venue d'ailleurs, écrite autrement : jamais d'erreur.
    expect(inkOn("var(--accent)")).toBe("#000000");
  });

  it("dit le dernier contact en mots simples", () => {
    expect([null, 0, 1, 12, 100, 800].map(contactAgo)).toEqual([
      "aucun échange connu",
      "aujourd'hui",
      "hier",
      "il y a 12 jours",
      "il y a 3 mois",
      "il y a 2 ans",
    ]);
  });
});
