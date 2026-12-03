import { describe, expect, it } from "vitest";
import { plantPatchSchema } from "@/domains/homestead/plants";
import { spacePatchSchema } from "@/domains/homestead/spaces";
import { isAlertSender } from "@/domains/homestead/land";
import {
  CYCLES,
  MONTHS,
  NOTION_SYNONYMS,
  PRIORITIES,
  SPACE_STATUSES,
  SYSTEMS,
  USES,
  ZONES,
  codeFor,
  gardenWork,
  label,
  listingScore,
  monthNumbers,
  monthsLabel,
  surfaceLabel,
} from "@/domains/homestead/format";

/** Homestead (lot 7, ADR 0033) : fonctions pures. Données fictives. */
const ZONE_LABELS = Object.fromEntries(Object.entries(ZONES).map(([code, z]) => [code, z.label]));

describe("listes et libellés", () => {
  it("retrouve un code depuis le libellé de Notion, accents et casse ignorés", () => {
    expect(codeFor(PRIORITIES, "Extrème", NOTION_SYNONYMS.priority)).toBe("extreme");
    expect(codeFor(SPACE_STATUSES, "Plannification", NOTION_SYNONYMS.status)).toBe("planning");
    expect(codeFor(ZONE_LABELS, "Maison principale", NOTION_SYNONYMS.zones)).toBe("maison");
    expect(codeFor(ZONE_LABELS, "Guest House", NOTION_SYNONYMS.zones)).toBe("guest_house");
    expect(codeFor(ZONE_LABELS, "Déchet", NOTION_SYNONYMS.zones)).toBe("dechets");
    expect(codeFor(USES, "Haie / brise-vent", NOTION_SYNONYMS.uses)).toBe("hedge");
    expect(codeFor(CYCLES, "vivace")).toBe("perennial");
    expect(codeFor(CYCLES, "Inconnu")).toBeNull();
    expect(codeFor(CYCLES, "  ")).toBeNull();
    expect(label(CYCLES, "tree")).toBe("Arbre");
  });

  it("met les quatre systèmes vitaux à part", () => {
    expect(SYSTEMS).toEqual(["eau", "energie", "nourriture", "dechets"]);
  });

  it("lit les mois en français et les écrit lisiblement", () => {
    expect(monthNumbers(["Mars", "août", "Decembre", "Lundi", "mars"])).toEqual([3, 8, 12]);
    expect(MONTHS).toHaveLength(12);
    expect(monthsLabel([])).toBe("—");
    expect(monthsLabel([5, 3, 4])).toBe("de mars à mai");
    expect(monthsLabel([3, 9])).toBe("mars, septembre");
    expect(monthsLabel([13, 0])).toBe("—");
  });
});

describe("calendrier potager", () => {
  const plant = (
    name: string,
    status: "idea" | "to_buy" | "planted" | "established" | "abandoned",
    sow: number[],
    plantM: number[],
    harvest: number[],
  ) => ({
    name,
    status,
    sowMonths: sow,
    plantMonths: plantM,
    harvestMonths: harvest,
  });

  it("dit quoi semer, planter et récolter ce mois-ci, sans les idées ni les abandons", () => {
    const work = gardenWork(
      [
        plant("Tomate", "to_buy", [3], [5], [8]),
        plant("Courge", "planted", [4], [5], [9]),
        plant("Pommier", "established", [], [11], [9]),
        plant("Idée de kiwi", "idea", [3], [5], [9]),
        plant("Abandonnée", "abandoned", [3], [5], [9]),
      ],
      5,
    );
    expect(work.sow.map((p) => p.name)).toEqual([]);
    expect(work.plant.map((p) => p.name)).toEqual(["Tomate", "Courge"]);
    expect(gardenWork([plant("Tomate", "to_buy", [3], [5], [8])], 3).sow.map((p) => p.name)).toEqual(["Tomate"]);
    // On ne récolte que ce qui est en terre.
    const september = gardenWork(
      [plant("Courge", "planted", [], [], [9]), plant("Pommier", "established", [], [], [9]), plant("Achat", "to_buy", [], [], [9])],
      9,
    );
    expect(september.harvest.map((p) => p.name)).toEqual(["Courge", "Pommier"]);
  });
});

describe("terrains", () => {
  const criteria = { maxPriceCents: 10_000_000, minSurfaceM2: 5000 };
  const listing = { priceCents: null, surfaceM2: null, isolation: null, access: null, climate: null };

  it("note une annonce sur 100 d'après les critères, et dit sur combien de critères", () => {
    expect(listingScore(listing, criteria)).toMatchObject({ score: null, known: 0 });
    expect(listingScore({ ...listing, priceCents: 10_000_000 }, criteria)).toMatchObject({ score: 50, known: 1 });
    expect(listingScore({ ...listing, priceCents: 5_000_000 }, criteria).score).toBe(100);
    expect(listingScore({ ...listing, priceCents: 15_000_000 }, criteria).score).toBe(0);
    expect(listingScore({ ...listing, surfaceM2: 10_000 }, criteria).score).toBe(100);
    expect(listingScore({ ...listing, surfaceM2: 2500 }, criteria).score).toBe(25);
    expect(listingScore({ ...listing, isolation: 5, access: 1, climate: 3 }, criteria)).toMatchObject({ score: 50, known: 3 });
    // Sans critère de prix, le prix ne compte pas.
    expect(listingScore({ ...listing, priceCents: 1 }, { maxPriceCents: null, minSurfaceM2: null })).toMatchObject({
      score: null,
      known: 0,
    });
  });

  it("écrit une surface en m² ou en hectares", () => {
    expect(surfaceLabel(null)).toBe("—");
    expect(surfaceLabel(8500).replace(/\s/g, " ")).toBe("8 500 m²");
    expect(surfaceLabel(23_000)).toBe("2,3 ha");
  });

  it("reconnaît un expéditeur d'alertes, sous-domaine compris, et rien d'autre", () => {
    const senders = ["immoweb.be", "zimmo.be"];
    expect(isAlertSender("alertes@immoweb.be", senders)).toBe(true);
    expect(isAlertSender("noreply@mail.zimmo.be", senders)).toBe(true);
    expect(isAlertSender("pirate@immoweb.be.example.test", senders)).toBe(false);
    expect(isAlertSender("pirate@fauximmoweb.be", senders)).toBe(false);
    expect(isAlertSender(undefined, senders)).toBe(false);
  });
});

describe("schémas de modification", () => {
  it("un champ absent reste absent : pas de valeur par défaut dans un PATCH", () => {
    expect(spacePatchSchema.parse({ notes: "Note fictive" })).toEqual({ notes: "Note fictive" });
    expect(plantPatchSchema.parse({ name: "Tomate fictive" })).toEqual({ name: "Tomate fictive" });
    expect(spacePatchSchema.parse({ status: "works" })).toEqual({ status: "works" });
    expect(() => spacePatchSchema.parse({})).toThrow(/rien à modifier/);
    expect(() => spacePatchSchema.parse({ phase: 12 })).toThrow();
  });
});
