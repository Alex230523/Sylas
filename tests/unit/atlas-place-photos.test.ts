import { describe, expect, it } from "vitest";
import { pickPlaceCover, type PlacePhoto } from "@/domains/travel/place-photos";

/** Couverture d'un lieu : le choix parmi les photos prises sur place. Pur. */
const photo = (assetId: string, extra: Partial<PlacePhoto> = {}): PlacePhoto => ({
  assetId,
  tripId: "t1",
  day: "2024-06-01",
  favorite: false,
  km: 1,
  ...extra,
});

describe("couverture d'un lieu", () => {
  it("une favorite l'emporte sur une photo plus récente", () => {
    expect(pickPlaceCover([photo("a", { day: "2025-01-01" }), photo("b", { favorite: true, day: "2020-01-01" })])!.assetId).toBe("b");
  });

  it("entre favorites (ou sans aucune), la plus récente, puis la plus proche", () => {
    expect(
      pickPlaceCover([photo("a", { favorite: true, day: "2021-01-01" }), photo("b", { favorite: true, day: "2023-01-01" })])!.assetId,
    ).toBe("b");
    expect(pickPlaceCover([photo("a", { km: 4 }), photo("b", { km: 0.2 })])!.assetId).toBe("b");
  });

  it("à égalité complète, le choix est stable ; sans photo, rien", () => {
    const pair = [photo("b"), photo("a")];
    expect(pickPlaceCover(pair)!.assetId).toBe("a");
    expect(pickPlaceCover([...pair].reverse())!.assetId).toBe("a");
    expect(pickPlaceCover([])).toBeNull();
  });
});
