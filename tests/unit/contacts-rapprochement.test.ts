import { describe, expect, it } from "vitest";
import { hasIban, hasName, nameWords } from "@/domains/crm/account-match";

/** Étape 14C : reconnaître une personne dans le libellé d'une opération. Libellés fictifs, IBAN d'exemple public. */
const text = (importedPayee: string | null, notes: string | null = null, payee: string | null = null) => ({ payee, importedPayee, notes });
const IBAN = "BE68539007547034";

describe("compte reconnu", () => {
  it("l'IBAN entier, avec ou sans espaces, dans un seul champ", () => {
    expect(hasIban(text("VIREMENT BE68 5390 0754 7034 LOU"), IBAN)).toBe(true);
    expect(hasIban(text(null, "de be68539007547034"), IBAN)).toBe(true);
    expect(hasIban(text("VIREMENT 7034"), IBAN)).toBe(false);
    expect(hasIban(text("BE68 5390", "0754 7034"), IBAN)).toBe(false);
    expect(hasIban(text(null), IBAN)).toBe(false);
  });
});

describe("nom reconnu", () => {
  it("tous les mots, sans accents, dans n'importe quel ordre", () => {
    expect(nameWords("Zoé d'Exemple-Fictif")).toEqual(["ZOE", "EXEMPLE", "FICTIF"]);
    expect(hasName(text("EXEMPLE ZOÉ, REMBOURSEMENT"), "Zoé Exemple")).toBe(true);
    expect(hasName(text("ZOE MARTIN"), "Zoé Exemple")).toBe(false);
  });
  it("jamais un prénom seul, un morceau de mot ou une note écrite à la main", () => {
    expect(hasName(text("ZOE"), "Zoé")).toBe(false);
    expect(hasName(text("BOULANGERIE EXEMPLES ZOE"), "Zoé Exemple")).toBe(false);
    expect(hasName(text("Boutique", "cadeau pour Zoé Exemple"), "Zoé Exemple")).toBe(false);
  });
});
