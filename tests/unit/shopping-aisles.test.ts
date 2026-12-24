import { describe, expect, it } from "vitest";
import { AISLES, alreadyInGarden, groupByAisle, guessAisle, shoppingKey, shoppingText } from "../../src/domains/health/shopping-aisles";

describe("rayons de la liste de courses", () => {
  it("ramène un nom à une clé sans accents ni majuscules", () => {
    expect(shoppingKey("  Œufs  bio ")).toBe("oeufs bio");
    expect(shoppingKey("Pâtes (complètes)")).toBe("pates completes");
    expect(shoppingKey("—")).toBe("");
  });

  it("devine le rayon d'après le nom", () => {
    expect(guessAisle("Bananes")).toBe("fruits-legumes");
    expect(guessAisle("Ail")).toBe("fruits-legumes");
    expect(guessAisle("Pain complet")).toBe("boulangerie");
    expect(guessAisle("Lait demi-écrémé")).toBe("frais");
    expect(guessAisle("Œufs")).toBe("frais");
    expect(guessAisle("Pâtes")).toBe("epicerie");
    expect(guessAisle("Café")).toBe("epicerie");
    expect(guessAisle("Poulet fermier")).toBe("viande-poisson");
    expect(guessAisle("Eau pétillante")).toBe("boissons");
    expect(guessAisle("Dentifrice")).toBe("hygiene");
    expect(guessAisle("Filtre de hotte")).toBe("maison");
    expect(guessAisle("Cadeau pour Sam")).toBe("autres");
  });

  it("le mot le plus long l'emporte, et un mot ne compte qu'en début de mot", () => {
    expect(guessAisle("Vinaigre balsamique")).toBe("epicerie");
    expect(guessAisle("Vin rouge")).toBe("boissons");
    expect(guessAisle("Pâte feuilletée")).toBe("frais");
    expect(guessAisle("Thé glacé")).toBe("boissons");
    expect(guessAisle("Épinards surgelés")).toBe("surgeles");
    expect(guessAisle("Carte pour un copain")).toBe("autres");
  });

  it("range par rayon dans l'ordre du magasin, sans rayon vide", () => {
    const groups = groupByAisle([
      { name: "Café", aisle: "epicerie" as const },
      { name: "Bananes", aisle: "fruits-legumes" as const },
      { name: "Riz", aisle: "epicerie" as const },
    ]);
    expect(groups.map((g) => g.label)).toEqual(["Fruits et légumes", "Épicerie"]);
    expect(groups[1]!.items.map((i) => i.name)).toEqual(["Café", "Riz"]);
    expect(AISLES.at(-1)!.id).toBe("autres");
  });

  it("repère ce que le potager donne déjà et qui est sur la liste", () => {
    expect(alreadyInGarden(["Ail", "Framboises", "Tomate cerise"], ["Ail (2 têtes)", "Tomates", "Pain"])).toEqual(["Ail", "Tomate cerise"]);
    expect(alreadyInGarden(["Ail"], ["Aile de poulet"])).toEqual([]);
    expect(alreadyInGarden([], ["Ail"])).toEqual([]);
  });

  it("écrit la liste en texte, rayon par rayon", () => {
    expect(
      shoppingText([
        { label: "Café", quantity: "500 g", aisle: "epicerie" },
        { label: "Bananes", quantity: null, aisle: "fruits-legumes" },
      ]),
    ).toBe("Fruits et légumes\n- Bananes\n\nÉpicerie\n- Café (500 g)");
    expect(shoppingText([])).toBe("");
  });
});
