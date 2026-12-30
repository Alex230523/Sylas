import { describe, expect, it } from "vitest";
import {
  AISLES,
  alreadyInGarden,
  ENTRY_MAX,
  aisleOrder,
  groupByAisle,
  guessAisle,
  parseShoppingEntry,
  shoppingKey,
  shoppingText,
} from "../../src/domains/health/shopping-aisles";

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

describe("champ unique de la liste de courses", () => {
  it("une virgule sépare ; un nombre en tête devient la quantité, avec son unité", () => {
    expect(parseShoppingEntry("lait, 2 œufs, 1 kg de farine")).toEqual([
      { label: "Lait", quantity: null },
      { label: "Œufs", quantity: "2" },
      { label: "Farine", quantity: "1 kg" },
    ]);
    expect(parseShoppingEntry("3 boîtes de thon; 1,5 l d'eau\n500g riz")).toEqual([
      { label: "Thon", quantity: "3 boîtes" },
      { label: "Eau", quantity: "1,5 l" },
      { label: "Riz", quantity: "500 g" },
    ]);
  });

  it("un seul article, des espaces, des virgules en trop", () => {
    expect(parseShoppingEntry("  pain   complet ")).toEqual([{ label: "Pain complet", quantity: null }]);
    expect(parseShoppingEntry(" , ,pain,, ")).toEqual([{ label: "Pain", quantity: null }]);
    expect(parseShoppingEntry("   ")).toEqual([]);
  });

  it("un nombre collé au nom, ou seul, reste un nom", () => {
    expect(parseShoppingEntry("7up")).toEqual([{ label: "7up", quantity: null }]);
    expect(parseShoppingEntry("42")).toEqual([{ label: "42", quantity: null }]);
    expect(parseShoppingEntry("vis de 40")).toEqual([{ label: "Vis de 40", quantity: null }]);
  });

  it("au plus trente articles d'un coup, des noms de 200 caractères au plus", () => {
    expect(parseShoppingEntry(Array.from({ length: 50 }, (_, i) => `article ${i}`).join(","))).toHaveLength(ENTRY_MAX);
    expect(parseShoppingEntry("a".repeat(300))[0]!.label).toHaveLength(200);
  });
});

describe("ordre des rayons d'un magasin", () => {
  it("met les rayons choisis d'abord, ignore les inconnus et les doublons, garde tous les rayons", () => {
    const order = aisleOrder(["boulangerie", "inconnu", "boulangerie", "frais"]);
    expect(order.slice(0, 2)).toEqual(["boulangerie", "frais"]);
    expect(order).toHaveLength(aisleOrder().length);
    expect(new Set(order).size).toBe(order.length);
  });

  it("range les articles dans cet ordre", () => {
    const items = [
      { label: "Pommes", aisle: "fruits-legumes" as const },
      { label: "Pain", aisle: "boulangerie" as const },
    ];
    expect(groupByAisle(items).map((g) => g.id)).toEqual(["fruits-legumes", "boulangerie"]);
    expect(groupByAisle(items, ["boulangerie"]).map((g) => g.id)).toEqual(["boulangerie", "fruits-legumes"]);
  });
});
