import { describe, expect, it } from "vitest";
import { bucketStatusFromNotion, bucketTags, optionsFromNotion } from "@/domains/halloffame/bucket-format";

describe("détails de la bucket list repris de Notion", () => {
  it("traduit statut et options, et signale une valeur inconnue sans l'inventer", () => {
    expect(["Want to go", "In Planning", "Visited", "Autre"].map(bucketStatusFromNotion)).toEqual(["want", "planning", "done", null]);
    const unknown: string[] = [];
    expect(optionsFromNotion("continents", ["Asia", "Australia", "Asia", "Lune"], unknown)).toEqual(["asia", "oceania"]);
    expect(optionsFromNotion("tripTypes", ["Rural & Slow Travel", "Beach Holiday"], unknown)).toEqual(["rural", "beach"]);
    expect(optionsFromNotion("seasons", ["All Year", "Fall"], unknown)).toEqual(["all-year", "fall"]);
    expect(optionsFromNotion("durations", ["Long weekend"], unknown)).toEqual(["long-weekend"]);
    expect(unknown).toEqual(["Continent : Lune"]);
  });

  it("dit les étiquettes en français, dans l'ordre de l'écran", () => {
    expect(
      bucketTags({ continents: ["south-america"], tripTypes: ["nature"], budget: "€€€", seasons: ["winter"], durations: ["three-weeks"] }),
    ).toEqual(["Amérique du Sud", "Nature et plein air", "€€€", "Hiver", "Trois semaines"]);
  });
});
