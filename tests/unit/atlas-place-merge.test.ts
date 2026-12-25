import { describe, expect, it } from "vitest";
import { mergeCandidates } from "@/domains/travel/place-merge";

/** Fusion de deux fiches, lot 15 : qui est proposé comme doublon possible. Pur, lieux fictifs. */
const place = { id: "a", name: "Port-Azur", countryCode: "BE" };

describe("fiches en double : propositions", () => {
  it("au même endroit, puis tout près (2 km au plus), puis du même nom dans le même pays", () => {
    const list = mergeCandidates(
      place,
      [{ id: "b", name: "Port Azur (bis)" }],
      [
        { id: "c", name: "Quai Fictif", km: 1.4 },
        { id: "d", name: "Bourg Fictif", km: 12 },
      ],
      [
        { id: "a", name: "Port-Azur", countryCode: "BE" },
        { id: "e", name: "port azur", countryCode: "BE" },
        { id: "f", name: "Port-Azur", countryCode: "FR" },
        { id: "g", name: "PORT-AZUR", countryCode: null },
      ],
    );
    expect(list).toEqual([
      { id: "b", name: "Port Azur (bis)", reason: "same_spot", km: 0 },
      { id: "c", name: "Quai Fictif", reason: "near", km: 1.4 },
      { id: "e", name: "port azur", reason: "same_name", km: null },
      { id: "g", name: "PORT-AZUR", reason: "same_name", km: null },
    ]);
  });

  it("une fiche n'est proposée qu'une fois, sous sa raison la plus forte, et jamais elle-même", () => {
    const list = mergeCandidates(
      place,
      [{ id: "b", name: "Port-Azur" }],
      [{ id: "b", name: "Port-Azur", km: 0.1 }],
      [
        { id: "a", name: "Port-Azur", countryCode: "BE" },
        { id: "b", name: "Port-Azur", countryCode: "BE" },
      ],
    );
    expect(list).toEqual([{ id: "b", name: "Port-Azur", reason: "same_spot", km: 0 }]);
  });

  it("rien à proposer : liste vide", () => {
    expect(
      mergeCandidates(place, [], [{ id: "d", name: "Bourg Fictif", km: 12 }], [{ id: "h", name: "Autre", countryCode: "BE" }]),
    ).toEqual([]);
  });
});
