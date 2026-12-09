import { describe, expect, it } from "vitest";
import { sameBook, titleKey } from "@/domains/inventory/format";

/** Reconnaître un livre déjà là sans ISBN (import de Notion, saisie à la main). Données fictives. */
describe("même livre ?", () => {
  it("compare les titres sans accents, ponctuation ni article de tête", () => {
    expect(titleKey("Le Petit Prince")).toBe("petit prince");
    expect(titleKey("L'Écume des jours")).toBe("ecume des jours");
    expect(titleKey("  Dune : tome 1  ")).toBe("dune tome 1");
  });

  it("reconnaît le même titre et un nom d'auteur commun, même abrégé", () => {
    expect(sameBook({ title: "La Forêt fictive", authors: ["Camille Exemple"] }, { title: "Forêt fictive", authors: ["C. Exemple"] })).toBe(
      true,
    );
    expect(sameBook({ title: "Dune", authors: [] }, { title: "Dune : tome 1", authors: ["Auteur Fictif"] })).toBe(true);
    // Un titre qui commence l'autre est proposé ; Alex répond « non » si ce n'est pas lui.
    expect(sameBook({ title: "Le Jardin", authors: [] }, { title: "Le Jardin des plantes fictives", authors: [] })).toBe(true);
  });

  it("ne confond pas deux livres différents", () => {
    expect(
      sameBook({ title: "La Forêt fictive", authors: ["Camille Exemple"] }, { title: "La Forêt fictive", authors: ["Autre Auteur"] }),
    ).toBe(false);
    expect(sameBook({ title: "Eau", authors: [] }, { title: "Eau vive", authors: [] })).toBe(false);
    expect(sameBook({ title: "Paris", authors: [] }, { title: "Rome", authors: [] })).toBe(false);
  });
});
