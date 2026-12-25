import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { isCountryCode } from "@/domains/travel/countries";
import { buildExport, type ExportData, type ExportPlace } from "@/domains/travel/export";
import { DEFAULT_MAP_COLORS, MAP_COLOR_TOKENS, MAP_COLORS } from "@/domains/travel/map-palette";
import { frameBox, MAP_COLOR_HEX, mapSvg, type SvgPlace } from "@/domains/travel/map-svg";
import WORLD from "@/domains/travel/world-110m.json";

/** La carte en image : pure, sur des lieux fictifs. Les contours des pays sont ceux du dépôt. */
const place = (
  id: string,
  name: string,
  countryCode: string,
  latitude: number,
  longitude: number,
  extra: Partial<ExportPlace> = {},
): ExportPlace => ({
  id,
  name,
  kind: "city",
  city: name,
  region: null,
  countryCode,
  latitude,
  longitude,
  status: "visited",
  firstVisitedOn: "2025-09-15",
  lastVisitedOn: "2025-09-18",
  source: "pin_traveler",
  alias: null,
  description: null,
  distanceFromHomeM: null,
  ...extra,
});
const undated = { firstVisitedOn: null, lastVisitedOn: null };
const DATA: ExportData = {
  places: [
    place("a", "Port Fictif", "TR", 38.41234, 27.13456),
    place("b", "Cap <Inventé> & Fils", "TR", 36.9, 30.7, { firstVisitedOn: "2025-09-18", lastVisitedOn: "2025-09-26" }),
    place("c", "Valdor", "BE", 50.1, 4.3, { status: "confirmed", ...undated }),
    place("d", "Mont Songe", "JP", 35.6, 139.7, { status: "wishlist", ...undated }),
    place("e", "Lac Fable", "PT", 38.7, -9.1, { firstVisitedOn: "2024-03-02", lastVisitedOn: "2024-03-02" }),
    place("f", "Sans position", "IT", 0, 0, { latitude: null, longitude: null, status: "to_confirm", ...undated }),
  ],
  trips: [
    {
      id: "t1",
      title: "Grand tour secret",
      destination: null,
      startsOn: "2025-09-15",
      endsOn: "2025-09-26",
      stops: [
        { placeId: "a", name: "Port Fictif", arriveOn: null, leaveOn: null, notes: "note privée" },
        { placeId: "b", name: "Cap", arriveOn: null, leaveOn: null, notes: null },
      ],
    },
    { id: "t2", title: "Plus tard", destination: null, startsOn: "2027-05-01", endsOn: "2027-05-05", stops: [] },
  ],
};
const TODAY = "2026-12-25";
const svg = (image = {}, shared = false) => buildExport(DATA, "svg", { today: TODAY, shared, image });
const count = (text: string, needle: string) => text.split(needle).length - 1;

describe("contours des pays", () => {
  const outlines = WORLD as Record<string, string>;

  it("un tracé par pays, sous un code connu, trié", () => {
    const codes = Object.keys(outlines);
    expect(codes.length).toBe(175);
    expect(codes.filter((c) => !isCountryCode(c))).toEqual([]);
    expect(codes).toEqual([...codes].sort());
    for (const code of ["FR", "BE", "MA", "TR", "US", "RU", "JP", "XK"]) expect(outlines[code], code).toMatch(/^M-?\d/);
  });

  it("aucun tracé ne traverse la carte d'un bord à l'autre, et tout reste dans le globe", () => {
    for (const [code, d] of Object.entries(outlines)) {
      for (const sub of d.split("M").filter(Boolean)) {
        const points = sub
          .replace(/Z$/, "")
          .split("L")
          .map((p) => p.split(",").map(Number) as [number, number]);
        for (const [x, y] of points) expect(Math.abs(x) <= 180 && Math.abs(y) <= 90, `${code} ${x},${y}`).toBe(true);
        // Fermeture comprise (du dernier point au premier). Seule exception : le bord de la carte au pôle, par où se
        // ferme un contour qui en fait le tour (l'Antarctique).
        points.forEach(([x, y], i) => {
          const [nx, ny] = points[(i + 1) % points.length]!;
          if (Math.abs(y) === 90 && Math.abs(ny) === 90) return;
          expect(Math.abs(x - nx), code).toBeLessThanOrEqual(180);
        });
      }
    }
  });
});

describe("carte en image", () => {
  it("les couleurs du fichier sont celles des jetons du thème clair", () => {
    const css = readFileSync(path.join(process.cwd(), "src/app/globals.css"), "utf8");
    for (const color of MAP_COLORS) {
      const light = new RegExp(`^\\s*${MAP_COLOR_TOKENS[color]}:\\s*(#[0-9a-fA-F]{6});`, "m").exec(css)![1]!;
      expect(MAP_COLOR_HEX[color], color).toBe(light.toLowerCase());
    }
  });

  it("un fichier autonome : ni script, ni adresse extérieure, ni nom de lieu ou de voyage", () => {
    const file = svg();
    expect(file).toMatchObject({
      fileName: "sylas-voyages-2026-12-25-carte.svg",
      contentType: "image/svg+xml; charset=utf-8",
      places: 6,
      trips: 1,
    });
    const body = file.body;
    expect(body.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg"')).toBe(true);
    expect(body).not.toMatch(/<script|<image|<foreignObject|<use|href=|@import|url\((?!#cadre\))/i);
    expect(count(body, "http")).toBe(1);
    for (const secret of ["Port Fictif", "Inventé", "Valdor", "Mont Songe", "Grand tour secret", "note privée", "Plus tard"])
      expect(body).not.toContain(secret);
    expect(body).toContain("<title>Mes voyages</title>");
    expect(body).toContain("3 pays visités");
    expect(body).toContain("visites datées de 2024 à 2025 · 6 lieux");
  });

  it("pays visités colorés (datés ou confirmés sans date), points pleins ou creux selon le statut", () => {
    const body = svg().body;
    const fill = (code: string) => new RegExp(`fill="(#[0-9a-f]{6})"[^>]*><title>${code}</title>`).exec(body)?.[1];
    expect(fill("Turquie")).toBe(MAP_COLOR_HEX.bleu);
    expect(fill("Belgique")).toBe(MAP_COLOR_HEX.azur);
    // Un souhait ou un lieu à confirmer ne colore pas le pays.
    expect(fill("Japon")).toBe(fill("Italie"));
    expect(fill("Japon")).not.toBe(MAP_COLOR_HEX.ambre);
    // Cinq lieux situés : cinq points ; le sixième n'a pas de position.
    expect(count(body, "<circle cx=") - count(body, 'cy="812"')).toBe(5);
    expect(body).toContain(`fill="#ffffff" stroke="${MAP_COLOR_HEX.ambre}"`);
    // La liaison du voyage passé est dessinée ; le voyage à venir, non.
    expect(count(body, "<polyline")).toBe(1);
    expect(body).toContain("3 visité");
    expect(body).toContain("1 souhait");
  });

  it("les couleurs réglées par Alex sont reprises", () => {
    const body = svg({ colors: { ...DEFAULT_MAP_COLORS, visited: "vert" } }).body;
    expect(body).toContain(`fill="${MAP_COLOR_HEX.vert}" fill-opacity="0.45"><title>Turquie</title>`);
    expect(body).not.toContain(`stroke="${MAP_COLOR_HEX.bleu}"`);
  });

  it("une année : ses lieux datés et ses voyages seulement", () => {
    const file = svg({ year: 2025 });
    expect(file).toMatchObject({ fileName: "sylas-voyages-2026-12-25-2025-carte.svg", places: 2, trips: 1 });
    expect(file.body).toContain("<title>Mes voyages en 2025</title>");
    expect(file.body).toContain("1 pays visité<");
    expect(svg({ year: 2024 })).toMatchObject({ places: 1, trips: 0 });
    expect(svg({ year: 2019 }).body).toContain("0 pays visité<");
  });

  it("version à partager : lieux visités seulement, positions arrondies au centième", () => {
    const file = svg({}, true);
    expect(file).toMatchObject({ fileName: "sylas-voyages-2026-12-25-partage-carte.svg", places: 4 });
    expect(file.body).toContain("Version à partager");
    expect(file.body).not.toContain("souhait");
    // 38,41234° N et 27,13456° E arrondis à 38,41 et 27,13 : mêmes pixels que la position arrondie, pas que l'exacte.
    const rounded = buildExport({ ...DATA, places: [{ ...DATA.places[0]!, latitude: 38.41, longitude: 27.13 }] }, "svg", {
      today: TODAY,
    }).body;
    const point = /<circle cx="([\d.]+)" cy="([\d.]+)" r="5"/.exec(rounded)!;
    expect(file.body).toContain(`<circle cx="${point[1]}" cy="${point[2]}" r="5"`);
  });

  it("un titre ou un pied avec des signes spéciaux ne casse pas le fichier", () => {
    const body = mapSvg({
      title: 'A & B <"C">',
      subtitle: "",
      places: [],
      routes: [],
      colors: DEFAULT_MAP_COLORS,
      frame: "world",
      footer: "x < y",
    });
    expect(body).toContain("<title>A &amp; B &lt;&quot;C&quot;&gt;</title>");
    expect(body).toContain("x &lt; y");
    expect(body).toContain("0 pays visité<");
  });
});

describe("cadrage", () => {
  const at = (latitude: number, longitude: number): SvgPlace => ({ latitude, longitude, countryCode: null, status: "visited" });

  it("le monde par défaut, ou sans lieu situé", () => {
    expect(frameBox([at(40, 10)], "world")).toEqual({ west: -180, east: 180, south: -58, north: 84 });
    expect(frameBox([], "places")).toEqual(frameBox([], "world"));
  });

  it("resserré sur les lieux : aux proportions de la carte, jamais moins de 40° de large, sans sortir du globe", () => {
    const box = frameBox([at(38.4, 27.1), at(36.9, 30.7)], "places");
    expect(box.east - box.west).toBeCloseTo(40);
    expect((box.east - box.west) / (box.north - box.south)).toBeCloseTo(1520 / 640);
    expect(box.west).toBeLessThan(27.1);
    expect(box.north).toBeGreaterThan(38.4);
    const north = frameBox([at(80, 20), at(78, 25)], "places");
    expect(north.north).toBeLessThanOrEqual(90);
    const edge = frameBox([at(-17, 178), at(-18, 179)], "places");
    expect(edge.east).toBeLessThanOrEqual(180);
  });

  it("des lieux aux quatre coins : le monde entier", () => {
    expect(frameBox([at(60, -150), at(-40, 170)], "places")).toEqual(frameBox([], "world"));
  });
});
