import { describe, expect, it } from "vitest";
import { isSupportedVersion, toPhotoAsset } from "@/connectors/immich/api";
import { COUNTRY_CODES, countriesByName, countryCodeFromName, countryName, isCountryCode } from "@/domains/travel/countries";
import { checklistDueOn, countdown, formatDateRange, nightsBetween, tripStatus } from "@/domains/travel/format";
import { boundsOf, haversineKm, photoCities } from "@/domains/travel/geo";
import { mapFilePath, MAX_RANGE_BYTES, parseRange } from "@/domains/travel/map-files";
import { edgePhotoCounts, MAX_TRIP_PHOTOS, pickCover, selectTripAssets, tripPhotoWindow, type PhotoAsset } from "@/domains/travel/photos";

/** Voyages (lot 6) : pays, dates, géographie, photos et fichiers de la carte. Fonctions pures. */
const asset = (n: number, day: string, extra: Partial<PhotoAsset> = {}): PhotoAsset => ({
  id: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
  takenAt: new Date(`${day}T10:${String(n % 60).padStart(2, "0")}:00Z`),
  localDay: day,
  latitude: null,
  longitude: null,
  city: null,
  region: null,
  country: null,
  video: false,
  favorite: false,
  ...extra,
});

describe("pays", () => {
  it("connaît les 249 codes officiels et le Kosovo, nommés en français", () => {
    expect(COUNTRY_CODES).toHaveLength(250);
    expect(new Set(COUNTRY_CODES).size).toBe(250);
    expect(isCountryCode("BE")).toBe(true);
    expect(isCountryCode("be")).toBe(false);
    expect(countryName("JP")).toBe("Japon");
    expect(countryName("BE")).toBe("Belgique");
    expect(countryName(null)).toBe("Pays inconnu");
    expect(countriesByName()[0]!.name.localeCompare(countriesByName()[1]!.name, "fr")).toBeLessThan(0);
  });

  it("retrouve le code depuis un nom anglais (Immich), français ou une forme officielle", () => {
    expect(countryCodeFromName("Japan")).toBe("JP");
    expect(countryCodeFromName("Japon")).toBe("JP");
    expect(countryCodeFromName("jp")).toBe("JP");
    expect(countryCodeFromName("United States of America")).toBe("US");
    expect(countryCodeFromName("Côte d’Ivoire")).toBe("CI");
    expect(countryCodeFromName("Czech Republic")).toBe("CZ");
    expect(countryCodeFromName("Belgique")).toBe("BE");
    expect(countryCodeFromName("België")).toBe("BE");
    expect(countryCodeFromName("Atlantis")).toBeNull();
    expect(countryCodeFromName("")).toBeNull();
  });
});

describe("dates d'un voyage", () => {
  it("calcule l'état depuis les dates", () => {
    const trip = { startsOn: "2026-12-10", endsOn: "2026-12-14" };
    expect(tripStatus({ startsOn: null, endsOn: null }, "2026-12-03")).toBe("idea");
    expect(tripStatus(trip, "2026-12-03")).toBe("upcoming");
    expect(tripStatus(trip, "2026-12-10")).toBe("ongoing");
    expect(tripStatus(trip, "2026-12-14")).toBe("ongoing");
    expect(tripStatus(trip, "2026-12-15")).toBe("past");
  });

  it("écrit les dates en français et compte les nuits", () => {
    expect(formatDateRange("2026-12-03", "2026-12-09")).toBe("du 3 au 9 décembre 2026");
    expect(formatDateRange("2026-11-28", "2026-12-02")).toBe("du 28 novembre au 2 décembre 2026");
    expect(formatDateRange("2026-12-28", "2027-01-03")).toBe("du 28 décembre 2026 au 3 janvier 2027");
    expect(formatDateRange("2026-12-03", "2026-12-03")).toBe("le 3 décembre 2026");
    expect(nightsBetween("2026-12-03", "2026-12-09")).toBe(6);
    expect(countdown("2026-12-03", "2026-12-03")).toBe("aujourd'hui");
    expect(countdown("2026-12-03", "2026-12-04")).toBe("demain");
    expect(countdown("2026-12-03", "2026-12-27")).toBe("dans 24 jours");
  });

  it("place les tâches de la checklist avant le départ, jamais dans le passé", () => {
    expect(checklistDueOn("2026-12-31", 14, "2026-12-03")).toBe("2026-12-17");
    expect(checklistDueOn("2026-12-10", 30, "2026-12-03")).toBe("2026-12-03");
  });
});

describe("géographie et photos", () => {
  it("mesure une distance et encadre des points", () => {
    expect(Math.round(haversineKm({ latitude: 50.8503, longitude: 4.3517 }, { latitude: 48.8566, longitude: 2.3522 }))).toBe(264);
    expect(boundsOf([])).toBeNull();
    expect(
      boundsOf([
        { latitude: 10, longitude: 20 },
        { latitude: -5, longitude: 40 },
      ]),
    ).toEqual([20, -5, 40, 10]);
  });

  it("regroupe les photos par ville, au centre de leurs photos, en gardant leurs jours", () => {
    const cities = photoCities([
      asset(1, "2026-05-02", { latitude: 41.1, longitude: -8.6, city: "Porto", region: "Porto", country: "Portugal" }),
      asset(2, "2026-05-01", { latitude: 41.2, longitude: -8.8, city: "Porto", region: "Porto", country: "Portugal" }),
      asset(3, "2026-05-03", { latitude: 38.7, longitude: -9.1, city: "Lisbon", region: "Lisbon", country: "Portugal" }),
      asset(4, "2026-05-03", { city: "Sans GPS", country: "Portugal" }),
      asset(5, "2026-05-03", { latitude: 38.7, longitude: -9.1 }),
    ]);
    expect(cities).toEqual([
      expect.objectContaining({
        key: "PT|Porto|Porto",
        city: "Porto",
        countryCode: "PT",
        latitude: 41.15,
        longitude: -8.7,
        firstDay: "2026-05-01",
        lastDay: "2026-05-02",
        photos: 2,
      }),
      expect.objectContaining({ key: "PT|Lisbon|Lisbon", countryCode: "PT", firstDay: "2026-05-03", photos: 1 }),
    ]);
  });

  it("cherche dans Immich sur une fenêtre large, puis garde les jours locaux du voyage", () => {
    // Un jour de plus de chaque côté : les photos au bord des dates se comptent.
    const window = tripPhotoWindow("2026-05-01", "2026-05-04");
    expect(window.from.toISOString()).toBe("2026-04-29T10:00:00.000Z");
    expect(window.to.toISOString()).toBe("2026-05-06T12:00:00.000Z");
    const kept = selectTripAssets(
      [asset(2, "2026-05-02"), asset(1, "2026-05-01"), asset(1, "2026-05-01"), asset(9, "2026-05-05")],
      "2026-05-01",
      "2026-05-04",
    );
    expect(kept.map((a) => a.localDay)).toEqual(["2026-05-01", "2026-05-02"]);
  });

  it("compte les photos de la veille et du lendemain prises dans une ville du voyage, pas les autres", () => {
    const porto = { city: "Porto", country: "Portugal" };
    const kept = [asset(1, "2026-05-01", porto), asset(2, "2026-05-04", { city: "Braga", country: "Portugal" })];
    const all = [
      ...kept,
      asset(3, "2026-04-30", porto), // veille, à Porto : compte
      asset(3, "2026-04-30", porto), // la même photo deux fois : une seule
      asset(4, "2026-04-30", { city: "Bruxelles", country: "Belgique" }), // veille, à la maison : ne compte pas
      asset(5, "2026-04-30"), // sans ville : ne compte pas
      asset(6, "2026-05-05", { city: " braga ", country: "PORTUGAL" }), // lendemain, à Braga (casse et espaces ignorés)
      asset(7, "2026-05-05", { city: "Porto", country: "Brésil" }), // même nom, autre pays : ne compte pas
      asset(8, "2026-05-06", porto), // deux jours après : hors du bord
    ];
    expect(edgePhotoCounts(all, kept, "2026-05-01", "2026-05-04")).toEqual({ before: 1, after: 1 });
    expect(edgePhotoCounts(all, [], "2026-05-01", "2026-05-04")).toEqual({ before: 0, after: 0 });
  });

  it("garde les favorites quand un voyage a trop de photos", () => {
    const many = Array.from({ length: MAX_TRIP_PHOTOS + 2 }, (_, i) => asset(i + 1, "2026-05-02"));
    many[many.length - 1]!.favorite = true;
    const kept = selectTripAssets(many, "2026-05-01", "2026-05-04");
    expect(kept).toHaveLength(MAX_TRIP_PHOTOS);
    expect(kept.some((a) => a.favorite)).toBe(true);
  });

  it("choisit la couverture : une favorite, une photo géolocalisée, jamais une vidéo s'il y a une photo", () => {
    expect(pickCover([])).toBeNull();
    expect(pickCover([asset(1, "2026-05-01", { video: true, favorite: true }), asset(2, "2026-05-01")])).toBe(asset(2, "x").id);
    expect(pickCover([asset(1, "2026-05-01"), asset(2, "2026-05-01", { latitude: 1, longitude: 1 })])).toBe(asset(2, "x").id);
    expect(pickCover([asset(1, "2026-05-01"), asset(3, "2026-05-01", { favorite: true })])).toBe(asset(3, "x").id);
  });
});

describe("Immich", () => {
  it("lit un asset de l'API : jour local, GPS, vidéo, corbeille", () => {
    const raw = {
      id: "00000000-0000-4000-8000-000000000001",
      type: "VIDEO",
      fileCreatedAt: "2026-05-01T22:30:00.000Z",
      localDateTime: "2026-05-01T23:30:00.000Z",
      isFavorite: true,
      exifInfo: { latitude: 41.1, longitude: -8.6, city: " Porto ", state: "Porto", country: "Portugal" },
    };
    expect(toPhotoAsset(raw)).toMatchObject({ localDay: "2026-05-01", latitude: 41.1, city: "Porto", video: true, favorite: true });
    expect(toPhotoAsset({ ...raw, isTrashed: true })).toBeNull();
    expect(toPhotoAsset({ ...raw, exifInfo: { latitude: 0, longitude: 0 } })).toMatchObject({ latitude: null, longitude: null });
    expect(toPhotoAsset({ ...raw, exifInfo: { latitude: 200, longitude: 10 } })).toMatchObject({ latitude: null });
    expect(toPhotoAsset({ id: raw.id })).toBeNull();
  });

  it("demande Immich 3.2 ou plus récent (filtre de recherche et curseur)", () => {
    expect(isSupportedVersion({ major: 3, minor: 2 })).toBe(true);
    expect(isSupportedVersion({ major: 4, minor: 0 })).toBe(true);
    expect(isSupportedVersion({ major: 3, minor: 1 })).toBe(false);
    expect(isSupportedVersion({ major: 2, minor: 9 })).toBe(false);
  });
});

describe("fichiers de la carte", () => {
  it("n'accepte que les chemins attendus", () => {
    expect(mapFilePath(["monde.pmtiles"])).toEqual({ relative: "monde.pmtiles", contentType: "application/vnd.pmtiles" });
    expect(mapFilePath(["fonts", "Noto Sans Regular", "0-255.pbf"])?.contentType).toBe("application/x-protobuf");
    expect(mapFilePath(["sprites", "v4", "dark@2x.png"])?.contentType).toBe("image/png");
    expect(mapFilePath(["sprites", "v4", "dark.json"])?.contentType).toBe("application/json");
    for (const bad of [
      [],
      ["..", "monde.pmtiles"],
      ["monde.pmtiles", ""],
      ["fonts", "a/b", "0-255.pbf"],
      ["secret.txt"],
      ["fonts", "Noto", "0-255.pbf.exe"],
    ]) {
      expect(mapFilePath(bad), bad.join("/")).toBeNull();
    }
  });

  it("lit l'en-tête Range comme PMTiles l'envoie", () => {
    expect(parseRange(null, 100)).toBeNull();
    expect(parseRange("bytes=0-16383", 100_000)).toEqual({ start: 0, end: 16_383 });
    expect(parseRange("bytes=90-", 100)).toEqual({ start: 90, end: 99 });
    expect(parseRange("bytes=-10", 100)).toEqual({ start: 90, end: 99 });
    expect(parseRange("bytes=50-200", 100)).toEqual({ start: 50, end: 99 });
    expect(parseRange("bytes=0-", 64 * 1024 * 1024)).toEqual({ start: 0, end: MAX_RANGE_BYTES - 1 });
    for (const bad of ["bytes=200-300", "bytes=5-1", "bytes=-0", "bytes=-", "bytes=0-1,5-6", "items=0-1"])
      expect(parseRange(bad, 100), bad).toBe("invalid");
  });
});
