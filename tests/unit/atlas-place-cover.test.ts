import { describe, expect, it } from "vitest";
import { pickPlaceCover, rankPlacePhotos, type PlacePhoto } from "@/domains/travel/place-photos";

/** Le classement des photos d'un lieu et le choix de sa couverture. Photos fictives. */
const photo = (n: number, day: string, extra: Partial<PlacePhoto> = {}): PlacePhoto => ({
  assetId: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
  tripId: "trip",
  day,
  favorite: false,
  km: 1,
  ...extra,
});

describe("couverture d'un lieu", () => {
  const old = photo(1, "2020-01-01", { favorite: true });
  const recent = photo(2, "2024-06-01");
  const near = photo(3, "2024-06-01", { km: 0.2 });

  it("classement : favorite d'abord, puis la plus récente, puis la plus proche, puis l'identifiant", () => {
    expect(rankPlacePhotos([recent, near, old]).map((p) => p.assetId)).toEqual([old.assetId, near.assetId, recent.assetId]);
    const twin = photo(4, "2024-06-01", { km: 0.2 });
    expect(rankPlacePhotos([twin, near]).map((p) => p.assetId)).toEqual([near.assetId, twin.assetId]);
  });

  it("sans choix : la première du classement ; aucune photo : rien", () => {
    expect(pickPlaceCover([recent, old])).toBe(old);
    expect(pickPlaceCover([])).toBeNull();
    expect(pickPlaceCover([], recent.assetId)).toBeNull();
  });

  it("le choix d'Alex l'emporte s'il désigne une photo prise ici, sinon il est ignoré", () => {
    expect(pickPlaceCover([recent, old], recent.assetId)).toBe(recent);
    expect(pickPlaceCover([recent, old], near.assetId)).toBe(old);
  });

  it("ne change pas la liste reçue", () => {
    const list = [recent, old];
    rankPlacePhotos(list);
    expect(list).toEqual([recent, old]);
  });
});
