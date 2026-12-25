import { describe, expect, it } from "vitest";
import { buildExport, csvCell, redact, type ExportData, type ExportPlace } from "@/domains/travel/export";

/** Exports ouverts de l'atlas : purs, sur des lieux fictifs. */
const place = (id: string, name: string, extra: Partial<ExportPlace> = {}): ExportPlace => ({
  id,
  name,
  kind: "city",
  city: name,
  region: null,
  countryCode: "TN",
  latitude: 36.80649,
  longitude: 10.18153,
  status: "visited",
  firstVisitedOn: "2025-09-15",
  lastVisitedOn: "2025-09-18",
  source: "pin_traveler",
  alias: null,
  description: null,
  distanceFromHomeM: 1_600_000,
  ...extra,
});
const DATA: ExportData = {
  places: [
    place("a", "Tunisville", { description: '=HYPERLINK("http://example.test")', alias: "La blanche" }),
    place("b", "Sud & <Oasis>", { latitude: 33.9, longitude: 8.1, status: "confirmed", firstVisitedOn: null, lastVisitedOn: null }),
    place("c", "À voir", { status: "wishlist", firstVisitedOn: null, lastVisitedOn: null }),
    place("d", "Sans position", { latitude: null, longitude: null, status: "to_confirm", firstVisitedOn: null, lastVisitedOn: null }),
  ],
  trips: [
    {
      id: "t1",
      title: "Cap au sud",
      destination: "Tunisie",
      startsOn: "2025-09-15",
      endsOn: "2025-09-26",
      stops: [
        { placeId: "a", name: "Tunisville", arriveOn: "2025-09-15", leaveOn: "2025-09-18", notes: "+32 470 00 00 00 à rappeler" },
        { placeId: "b", name: "Sud & <Oasis>", arriveOn: "2025-09-18", leaveOn: "2025-09-26", notes: null },
      ],
    },
    { id: "t2", title: "Une idée", destination: null, startsOn: null, endsOn: null, stops: [] },
  ],
};
const TODAY = "2026-12-24";

describe("export des voyages", () => {
  it("neutralise ce qu'un tableur lirait comme une formule", () => {
    expect(csvCell("=1+1")).toBe("'=1+1");
    expect(csvCell("+32 470")).toBe("'+32 470");
    expect(csvCell("-5")).toBe("'-5");
    expect(csvCell("@cmd")).toBe("'@cmd");
    expect(csvCell(-5.5)).toBe("-5.5");
    expect(csvCell('dit "oui", puis non')).toBe('"dit ""oui"", puis non"');
    expect(csvCell(null)).toBe("");
  });

  it("favori, note et détail d'un souhait : dans l'export complet, jamais dans la version à partager", () => {
    const data: ExportData = {
      places: [
        place("a", "Tunisville", { favorite: true, rating: 4 }),
        place("c", "À voir", {
          status: "wishlist",
          firstVisitedOn: null,
          lastVisitedOn: null,
          wish: { priority: 1, season: "summer", year: 2027, days: 8, budgetCents: 120_050, savedCents: 30_000 },
        }),
        place("b", "Sans avis", {}),
      ],
      trips: [],
    };
    const lines = buildExport(data, "csv", { today: TODAY }).body.split("\r\n");
    expect(lines[0]).toContain(
      "Favori,Note (sur 5),Souhait : priorité,Souhait : quand,Souhait : jours,Souhait : budget (€),Souhait : mis de côté (€)",
    );
    expect(lines[1]).toMatch(/,oui,4,,,,,$/);
    expect(lines[2]).toMatch(/,,,Haute,Été 2027,8,1200\.5,300$/);
    expect(lines[3]).toMatch(/,,,,,,,$/);
    const json = JSON.parse(buildExport(data, "json", { today: TODAY }).body);
    expect(json.places[0]).toMatchObject({ favorite: true, rating: 4 });
    expect(json.places[1].wish).toMatchObject({ priority: 1, budgetCents: 120_050 });

    const shared = buildExport(data, "csv", { today: TODAY, shared: true }).body;
    expect(shared).not.toMatch(/Favori|Note \(sur 5\)|Souhait/);
    const sharedJson = buildExport(data, "json", { today: TODAY, shared: true }).body;
    expect(sharedJson).not.toMatch(/favorite|rating|wish|budgetCents/);
    expect(redact(data).places.every((p) => p.favorite === undefined && p.rating === undefined && p.wish === undefined)).toBe(true);
  });

  it("écrit les lieux et les voyages en CSV, avec BOM, sans formule active", () => {
    const places = buildExport(DATA, "csv", { today: TODAY });
    expect(places.fileName).toBe("sylas-voyages-2026-12-24-lieux.csv");
    expect(places.body.startsWith("\uFEFFNom,Sorte,Ville")).toBe(true);
    expect(places.body).toContain('"\'=HYPERLINK(""http://example.test"")"');
    expect(places.body.trimEnd().split("\r\n")).toHaveLength(5);
    const trips = buildExport(DATA, "csv-voyages", { today: TODAY });
    expect(trips.body).toContain("Cap au sud,2025-09-15,2025-09-26,1,Tunisville,2025-09-15,2025-09-18,'+32 470 00 00 00 à rappeler");
    expect(trips.body).toContain("Une idée,,,,,,,");
  });

  it("donne un GeoJSON et un KML valides, où une liaison entre étapes est dite estimée", () => {
    const geo = JSON.parse(buildExport(DATA, "geojson", { today: TODAY }).body) as {
      type: string;
      features: { geometry: { type: string; coordinates: unknown }; properties: Record<string, unknown> }[];
    };
    expect(geo.type).toBe("FeatureCollection");
    expect(geo.features.filter((f) => f.geometry.type === "Point")).toHaveLength(3);
    const line = geo.features.find((f) => f.geometry.type === "LineString")!;
    expect(line.properties).toMatchObject({ name: "Cap au sud", estimated: true });
    expect(line.geometry.coordinates).toEqual([
      [10.18153, 36.80649],
      [8.1, 33.9],
    ]);
    const kml = buildExport(DATA, "kml", { today: TODAY }).body;
    expect(kml).toContain("<name>Sud &amp; &lt;Oasis&gt;</name>");
    expect(kml).toContain("Liaison estimée entre étapes");
    expect(kml.match(/<Placemark>/g)).toHaveLength(4);
    const json = JSON.parse(buildExport(DATA, "json", { today: TODAY }).body) as { version: number; redacted: boolean; places: unknown[] };
    expect(json).toMatchObject({ version: 1, redacted: false });
    expect(json.places).toHaveLength(4);
  });

  it("expurge : lieux visités seulement, positions arrondies, ni note, ni alias, ni distance au domicile", () => {
    const shared = redact(DATA);
    expect(shared.places.map((p) => p.id)).toEqual(["a", "b"]);
    expect(shared.places[0]).toMatchObject({ latitude: 36.81, longitude: 10.18, alias: null, description: null, distanceFromHomeM: null });
    expect(shared.trips.map((t) => t.id)).toEqual(["t1"]);
    expect(shared.trips[0]!.stops.every((stop) => stop.notes === null)).toBe(true);
    const file = buildExport(DATA, "csv", { today: TODAY, shared: true });
    expect(file.fileName).toBe("sylas-voyages-2026-12-24-partage-lieux.csv");
    expect(file.body).not.toMatch(/HYPERLINK|La blanche|1600000|Distance au domicile|À voir/);
    expect(JSON.stringify(buildExport(DATA, "json", { today: TODAY, shared: true }))).not.toMatch(/470|36\.80649/);
  });
});
