import { gzipSync } from "node:zlib";
import { trekTraining } from "@/domains/sport/next-trek";
import { isPackLine, TREK_PACK_TEMPLATE } from "@/domains/travel/format";
import { describe, expect, it } from "vitest";
import { parseHealthExport } from "@/domains/sport/health-export";
import { parseActivitiesCsv, parseCsv, parseStravaDate } from "@/domains/sport/strava-archive";
import {
  fromStoredTrack,
  haversine,
  parseFit,
  parseGpx,
  parseTcx,
  parseTrackFile,
  simplifyTrack,
  toStoredTrack,
  trackStats,
  type TrackPoint,
} from "@/domains/sport/tracks";
import {
  averageDayKm,
  defaultTrekTitle,
  hikeTitle,
  nextLinkable,
  nightsBetween,
  highest,
  trekTotals,
  trekYears,
  type TrekEntry,
} from "@/domains/sport/treks";

/** Section Trek : lecture des traces et de l'archive Strava, calculs. Coordonnées et noms fictifs. */

const GPX = `<?xml version="1.0" encoding="UTF-8"?>
<gpx creator="StravaGPX" version="1.1" xmlns="http://www.topografix.com/GPX/1/1">
 <trk><name>Boucle fictive</name><trkseg>
  <trkpt lat="50.2500000" lon="5.5000000"><ele>300.0</ele><time>2024-05-04T08:00:00Z</time></trkpt>
  <trkpt lat="50.2510000" lon="5.5010000"><ele>305.0</ele><time>2024-05-04T08:01:00Z</time></trkpt>
  <trkpt lat='50.2520000' lon='5.5020000'><ele>320.0</ele><time>2024-05-04T08:02:00Z</time></trkpt>
  <trkpt lat="0" lon="0"><ele>1</ele></trkpt>
 </trkseg></trk>
</gpx>`;

describe("traces GPX, TCX et FIT", () => {
  it("lit un GPX (guillemets simples ou doubles) et écarte le point 0,0", () => {
    const points = parseGpx(GPX);
    expect(points).toHaveLength(3);
    expect(points[0]).toMatchObject({ lat: 50.25, lon: 5.5, ele: 300 });
    expect(points[2]!.time?.toISOString()).toBe("2024-05-04T08:02:00.000Z");
  });

  it("lit un TCX", () => {
    const tcx = `<TrainingCenterDatabase><Activities><Activity><Lap><Track>
      <Trackpoint><Time>2024-05-04T08:00:00Z</Time><Position><LatitudeDegrees>50.1</LatitudeDegrees><LongitudeDegrees>5.2</LongitudeDegrees></Position><AltitudeMeters>410</AltitudeMeters></Trackpoint>
      <Trackpoint><Time>2024-05-04T08:00:05Z</Time></Trackpoint>
      <Trackpoint><Time>2024-05-04T08:01:00Z</Time><Position><LatitudeDegrees>50.101</LatitudeDegrees><LongitudeDegrees>5.201</LongitudeDegrees></Position></Trackpoint>
    </Track></Lap></Activity></Activities></TrainingCenterDatabase>`;
    expect(parseTcx(tcx)).toEqual([
      { lat: 50.1, lon: 5.2, ele: 410, time: new Date("2024-05-04T08:00:00Z") },
      { lat: 50.101, lon: 5.201, ele: null, time: new Date("2024-05-04T08:01:00Z") },
    ]);
  });

  it("lit les messages « record » d'un FIT, en-têtes compressés compris", () => {
    const fit = buildFit([
      { lat: 50.25, lon: 5.5, alt: 300, t: 1_000_000_000 },
      { lat: 50.26, lon: 5.51, alt: 310, t: 1_000_000_010 },
    ]);
    const points = parseFit(fit);
    expect(points).toHaveLength(3);
    expect(points[0]!.lat).toBeCloseTo(50.25, 5);
    expect(points[0]!.lon).toBeCloseTo(5.5, 5);
    expect(points[0]!.ele).toBeCloseTo(300, 0);
    // 31 décembre 1989 + 1e9 s.
    expect(points[0]!.time?.toISOString()).toBe(new Date(Date.UTC(1989, 11, 31) + 1e9 * 1000).toISOString());
    // Le troisième point a un en-tête compressé : 5 secondes après le précédent.
    expect(points[2]!.time!.getTime() - points[1]!.time!.getTime()).toBe(5000);
    expect(parseFit(new Uint8Array([1, 2, 3]))).toEqual([]);
  });

  it("choisit le lecteur d'après le nom, et décompresse .gz", () => {
    const gz = new Uint8Array(gzipSync(Buffer.from(GPX)));
    expect(parseTrackFile("activities/123.gpx.gz", gz)).toHaveLength(3);
    expect(parseTrackFile("activities/123.json", new Uint8Array())).toEqual([]);
  });
});

describe("chiffres d'une trace", () => {
  it("mesure la distance et le dénivelé positif, sans compter le bruit de l'altimètre", () => {
    const stats = trackStats(parseGpx(GPX))!;
    expect(stats.distanceM).toBeGreaterThan(250);
    expect(stats.distanceM).toBeLessThan(290);
    // 300 → 305 (+5) → 320 (+15) : 20 m.
    expect(stats.elevationGainM).toBe(20);
    const noisy: TrackPoint[] = [100, 101, 100, 102, 100, 101].map((ele, i) => ({ lat: 50 + i * 1e-4, lon: 5, ele, time: null }));
    expect(trackStats(noisy)!.elevationGainM).toBe(0);
    expect(trackStats([])).toBeNull();
  });

  it("allège une ligne droite à ses deux bouts, et respecte le plafond de points", () => {
    const line: TrackPoint[] = Array.from({ length: 500 }, (_, i) => ({ lat: 50 + i * 1e-5, lon: 5, ele: null, time: null }));
    expect(simplifyTrack(line, 5)).toHaveLength(2);
    const zigzag: TrackPoint[] = Array.from({ length: 3000 }, (_, i) => ({
      lat: 50 + i * 1e-4,
      lon: 5 + (i % 2) * 1e-3,
      ele: null,
      time: null,
    }));
    expect(simplifyTrack(zigzag, 1, 500).length).toBeLessThanOrEqual(500);
  });

  it("garde la forme stockée à 1 m près, sans l'heure", () => {
    const stored = toStoredTrack(parseGpx(GPX));
    expect(stored[0]).toEqual([5.5, 50.25, 300]);
    expect(fromStoredTrack(stored)[0]).toEqual({ lon: 5.5, lat: 50.25, ele: 300, time: null });
    expect(haversine({ lat: 50, lon: 5 }, { lat: 51, lon: 5 })).toBeGreaterThan(111_000);
  });
});

describe("archive Strava", () => {
  it("lit un CSV avec guillemets et retours à la ligne", () => {
    expect(parseCsv('a,b\n"x, y","sur\ndeux lignes"\n"guillemet "" ici",2\n')).toEqual([
      ["a", "b"],
      ["x, y", "sur\ndeux lignes"],
      ['guillemet " ici', "2"],
    ]);
  });

  it("lit les dates anglaises et françaises de Strava, en UTC", () => {
    expect(parseStravaDate("Jan 5, 2023, 9:12:45 AM")?.toISOString()).toBe("2023-01-05T09:12:45.000Z");
    expect(parseStravaDate("Jul 14, 2024, 12:05:00 PM")?.toISOString()).toBe("2024-07-14T12:05:00.000Z");
    expect(parseStravaDate("Jul 14, 2024, 12:05:00 AM")?.toISOString()).toBe("2024-07-14T00:05:00.000Z");
    expect(parseStravaDate("5 janv. 2023, 09:12:45")?.toISOString()).toBe("2023-01-05T09:12:45.000Z");
    expect(parseStravaDate("2023-01-05 09:12:45")?.toISOString()).toBe("2023-01-05T09:12:45.000Z");
    expect(parseStravaDate("pas une date")).toBeNull();
  });

  it("garde les randonnées, avec la seconde colonne « Distance » en mètres", () => {
    const csv = [
      "Activity ID,Activity Date,Activity Name,Activity Type,Activity Description,Elapsed Time,Distance,Filename,Elapsed Time,Moving Time,Distance,Elevation Gain,Calories,Weather Temperature",
      '111,"May 4, 2024, 8:00:00 AM",Crêtes fictives,Hike,,25200,"18.20",activities/111.gpx,25200,21000,18234.5,812,1450,14.6',
      '222,"May 5, 2024, 7:30:00 AM",Course du matin,Run,,1800,5.00,activities/222.fit.gz,1800,1800,5000,40,350,',
      '333,"May 6, 2024, 9:00:00 AM",Sans trace,Hike,,3600,4.1,../../etc/passwd,3600,,4100,,,',
      "abc,pas une date,,,,,,,,,,,,",
    ].join("\n");
    const { activities, skipped, ignored } = parseActivitiesCsv(csv);
    expect({ skipped, ignored }).toEqual({ skipped: 1, ignored: 1 });
    expect(activities).toHaveLength(2);
    expect(activities[0]).toMatchObject({
      stravaId: "111",
      name: "Crêtes fictives",
      sport: "hiking",
      distanceM: 18235,
      elapsedSeconds: 25200,
      movingSeconds: 21000,
      elevationGainM: 812,
      calories: 1450,
      temperatureC: 14.6,
      filename: "activities/111.gpx",
    });
    // Un nom de fichier qui sortirait de l'archive est ignoré.
    expect(activities[1]!.filename).toBeNull();
    expect(parseActivitiesCsv(csv, { sports: ["running"] }).activities.map((a) => a.stravaId)).toEqual(["222"]);
  });

  it("refuse un fichier qui n'est pas activities.csv", () => {
    expect(() => parseActivitiesCsv("Nom,Prénom\nA,B")).toThrow(/Activity ID/);
  });
});

describe("Apple Santé : route et température d'une randonnée", () => {
  it("garde la route d'une séance de plein air, pas celle d'une séance en intérieur", () => {
    const route = [
      { latitude: 50.25, longitude: 5.5, altitude: 300, timestamp: "2024-05-04 08:00:00 +0200" },
      { latitude: 50.251, longitude: 5.501, altitude: 302, timestamp: "2024-05-04 08:01:00 +0200" },
      { latitude: "x", longitude: 5 },
    ];
    const parsed = parseHealthExport({
      data: {
        workouts: [
          {
            id: "w1",
            name: "Hiking",
            start: "2024-05-04 08:00:00 +0200",
            end: "2024-05-04 12:00:00 +0200",
            temperature: { qty: 59, units: "degF" },
            route,
          },
          { id: "w2", name: "Indoor Walk", start: "2024-05-05 08:00:00 +0200", isIndoor: true, route },
        ],
      },
    });
    expect(parsed.workouts[0]!.route).toHaveLength(2);
    expect(parsed.workouts[0]!.temperatureC).toBe(15);
    expect(parsed.workouts[1]!.route).toBeNull();
  });
});

describe("treks", () => {
  const entry = (id: string, firstDay: string, lastDay: string, extra: Partial<TrekEntry> = {}): TrekEntry => ({
    id,
    multiDay: firstDay !== lastDay,
    title: id,
    notes: null,
    firstDay,
    lastDay,
    days: [],
    nights: nightsBetween([firstDay, lastDay]),
    companions: [],
    distanceM: 10_000,
    elevationGainM: 500,
    kcal: 800,
    durationSeconds: 3600,
    maxEleM: null,
    ...extra,
  });

  it("compte les nuits entre le premier et le dernier jour, jours de repos compris", () => {
    expect(nightsBetween(["2024-05-04"])).toBe(0);
    expect(nightsBetween(["2024-05-04", "2024-05-05", "2024-05-06"])).toBe(2);
    expect(nightsBetween(["2024-05-06", "2024-05-04"])).toBe(2);
  });

  it("nomme un trek par ses dates, et une randonnée par son nom s'il n'est pas générique", () => {
    expect(defaultTrekTitle(new Date("2024-05-03T08:00:00Z"), new Date("2024-05-05T08:00:00Z"))).toBe("Trek du 3 au 5 mai 2024");
    expect(defaultTrekTitle(new Date("2024-04-30T08:00:00Z"), new Date("2024-05-02T08:00:00Z"))).toBe("Trek du 30 avril au 2 mai 2024");
    expect(defaultTrekTitle(new Date("2024-12-30T08:00:00Z"), new Date("2025-01-02T08:00:00Z"))).toBe(
      "Trek du 30 décembre 2024 au 2 janvier 2025",
    );
    expect(hikeTitle("Hiking")).toBe("Randonnée");
    expect(hikeTitle("Crêtes fictives")).toBe("Crêtes fictives");
  });

  it("additionne les totaux", () => {
    const totals = trekTotals([entry("a", "2024-05-04", "2024-05-06"), entry("b", "2024-06-01", "2024-06-01")]);
    expect(totals).toEqual({ treks: 2, days: 0, nights: 2, distanceM: 20_000, elevationGainM: 1000, kcal: 1600, maxEleM: null });
  });

  it("garde le point le plus haut, sans compter les treks dont la trace n'a pas d'altitude", () => {
    expect(highest([null, 812, null, 1362, 40])).toBe(1362);
    expect(highest([null, null])).toBeNull();
    expect(highest([-12, null])).toBe(-12);
    const totals = trekTotals([
      entry("a", "2024-05-04", "2024-05-06", { maxEleM: 1362 }),
      entry("b", "2024-06-01", "2024-06-01"),
      entry("c", "2024-07-01", "2024-07-01", { maxEleM: 640 }),
    ]);
    expect(totals.maxEleM).toBe(1362);
  });

  it("propose de relier une randonnée à la suivante si elle commence au plus deux jours après", () => {
    const next = nextLinkable([
      entry("a", "2024-05-04", "2024-05-04"),
      entry("b", "2024-05-06", "2024-05-06"),
      entry("c", "2024-05-10", "2024-05-10"),
    ]);
    expect(next.get("a")?.id).toBe("b");
    expect(next.has("b")).toBe(false);
  });
});

/** Fabrique un petit fichier FIT : une définition « record » et trois points (le dernier en en-tête compressé). */
function buildFit(points: { lat: number; lon: number; alt: number; t: number }[]): Uint8Array {
  const body: number[] = [];
  const u16 = (v: number) => [v & 0xff, (v >> 8) & 0xff];
  const u32 = (v: number) => [v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff];
  const semi = (deg: number) => u32(Math.round((deg * 2 ** 31) / 180) >>> 0);
  // Définition : local 0, petit-boutiste, global 20 (record), 4 champs.
  body.push(0x40, 0, 0, ...u16(20), 4, 253, 4, 0x86, 0, 4, 0x85, 1, 4, 0x85, 2, 2, 0x84);
  for (const p of points) body.push(0x00, ...u32(p.t), ...semi(p.lat), ...semi(p.lon), ...u16((p.alt + 500) * 5));
  // Définition sans horodatage (local 1) pour l'en-tête compressé.
  body.push(0x41, 0, 0, ...u16(20), 3, 0, 4, 0x85, 1, 4, 0x85, 2, 2, 0x84);
  const last = points.at(-1)!;
  const offset = ((last.t & 0x1f) + 5) & 0x1f;
  body.push(0x80 | (1 << 5) | offset, ...semi(last.lat + 0.001), ...semi(last.lon), ...u16((last.alt + 500) * 5));
  const header = [14, 0x10, ...u16(2100), ...u32(body.length), 0x2e, 0x46, 0x49, 0x54, 0, 0];
  return new Uint8Array([...header, ...body, 0, 0]);
}

describe("page Treks : années et moyenne par jour", () => {
  it("liste les années où il y a eu un trek, la plus récente d'abord", () => {
    expect(trekYears([{ firstDay: "2024-05-04" }, { firstDay: "2026-08-01" }, { firstDay: "2024-09-10" }])).toEqual(["2026", "2024"]);
    expect(trekYears([])).toEqual([]);
  });

  it("donne les kilomètres par jour de marche, et rien sans jour", () => {
    expect(averageDayKm({ days: 6, distanceM: 116_000 })).toBe(19.3);
    expect(averageDayKm({ days: 0, distanceM: 0 })).toBeNull();
  });
});

describe("prochain trek : entraînement et liste de sac", () => {
  const fact = (day: string, sport: "hiking" | "running" | "cycling", km: number) => ({
    itemId: `${day}-${sport}`,
    day,
    sport,
    durationSeconds: 3600,
    distanceM: km * 1000,
    elevationGainM: null,
    gym: false,
  });

  it("compte les sorties longues des huit dernières semaines : randonnée d'au moins 10 km, course d'au moins 12 km", () => {
    const training = trekTraining(
      [
        fact("2026-12-20", "hiking", 14),
        fact("2026-12-10", "hiking", 9.9),
        fact("2026-12-05", "running", 12),
        fact("2026-12-01", "running", 11),
        fact("2026-12-02", "cycling", 60),
        fact("2026-10-01", "hiking", 25),
      ],
      "2026-12-31",
    );
    expect(training).toEqual({ longOutings: 2, longestHikeKm: 14, hikes: 2 });
    expect(trekTraining([], "2026-12-31")).toEqual({ longOutings: 0, longestHikeKm: null, hikes: 0 });
  });

  it("reconnaît une ligne de sac à son préfixe", () => {
    expect(TREK_PACK_TEMPLATE.every((line) => isPackLine(line.title))).toBe(true);
    expect(isPackLine("Faire le sac — GR fictif")).toBe(false);
  });
});
