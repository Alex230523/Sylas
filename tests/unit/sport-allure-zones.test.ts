import { describe, expect, it } from "vitest";
import { buildDetail, splitExtremes, zoneTimes } from "@/domains/sport/splits";
import { parseGpx, parseTcx, type TrackPoint } from "@/domains/sport/tracks";

const start = Date.parse("2026-12-01T07:00:00Z");
/** Une ligne droite vers le nord : `stepM` mètres toutes les `stepS` secondes. */
function line(count: number, stepM: number, stepS: number, more: (i: number) => Partial<TrackPoint> = () => ({})): TrackPoint[] {
  return Array.from({ length: count }, (_, i) => ({
    lat: 50.5 + (i * stepM) / 111_195,
    lon: 4.5,
    ele: null,
    time: new Date(start + i * stepS * 1000),
    ...more(i),
  }));
}

describe("allure au kilomètre", () => {
  it("coupe la sortie en kilomètres, le dernier incomplet", () => {
    // 100 m toutes les 30 s : 5:00 au kilomètre ; 26 points = 2,5 km.
    const detail = buildDetail(line(26, 100, 30))!;
    expect(detail.splits.map((s) => [s.km, s.meters])).toEqual([
      [1, 1000],
      [2, 1000],
      [3, 500],
    ]);
    expect(detail.splits[0]!.seconds).toBeGreaterThanOrEqual(299);
    expect(detail.splits[0]!.seconds).toBeLessThanOrEqual(301);
    expect(detail.splits[2]!.seconds).toBeGreaterThanOrEqual(149);
    expect(detail.hr).toBeNull();
  });

  it("partage le temps d'un long segment qui franchit un kilomètre", () => {
    // Un point tous les 400 m et 20 s : le kilomètre tombe au milieu d'un segment.
    const detail = buildDetail(line(6, 400, 20))!;
    expect(detail.splits[0]).toMatchObject({ km: 1, meters: 1000, seconds: 50 });
    expect(detail.splits[1]).toMatchObject({ km: 2, meters: 1000, seconds: 50 });
  });

  it("ne compte pas une pause dans l'allure", () => {
    const points = line(11, 100, 30);
    // Dix minutes d'arrêt après le cinquième point.
    const paused = points.map((p, i) => (i >= 5 ? { ...p, time: new Date(p.time!.getTime() + 600_000) } : p));
    expect(buildDetail(paused)!.splits[0]!.seconds).toBeLessThanOrEqual(271);
  });

  it("une montre qui n'enregistre qu'un point par minute n'est pas en pause : le temps compte", () => {
    // 200 m toutes les 60 s : 5:00 au kilomètre.
    const detail = buildDetail(line(11, 200, 60))!;
    expect(detail.splits.map((s) => s.seconds)).toEqual([300, 300]);
  });

  it("donne le cardio et le dénivelé de chaque kilomètre quand ils sont connus", () => {
    const detail = buildDetail(line(21, 100, 30, (i) => ({ hr: i < 10 ? 140 : 160, ele: 50 + i * 2 })))!;
    expect(detail.splits.map((s) => s.hr)).toEqual([142, 160]);
    expect(detail.splits[0]!.gain).toBeGreaterThanOrEqual(16);
    // 10 points à 140 (300 s) puis 11 à 160.
    expect(detail.hr![(140 - 30) / 5]).toBe(300);
    expect(detail.hr![(160 - 30) / 5]).toBeGreaterThanOrEqual(300);
  });

  it("prend le cardio de la montre quand il vient à part (Apple Santé), une mesure par minute", () => {
    const samples = Array.from({ length: 10 }, (_, i) => ({ time: new Date(start + i * 60_000), bpm: 150 }));
    const detail = buildDetail(line(21, 100, 30), samples)!;
    expect(detail.splits[0]!.hr).toBe(150);
    expect(detail.hr![(150 - 30) / 5]).toBeGreaterThanOrEqual(540);
  });

  it("rien sans heures ni cardio ; le cardio seul suffit pour les zones", () => {
    expect(buildDetail(line(10, 100, 30).map((p) => ({ ...p, time: null })))).toBeNull();
    const only = buildDetail(
      [],
      [
        { time: new Date(start), bpm: 120 },
        { time: new Date(start + 60_000), bpm: 500 },
        { time: new Date(start + 120_000), bpm: 122 },
      ],
    )!;
    expect(only.splits).toEqual([]);
    expect(only.hr![(120 - 30) / 5]).toBeGreaterThan(0);
  });

  it("marque le kilomètre le plus rapide et le plus lent, parmi les kilomètres entiers", () => {
    const splits = [300, 280, 320, 100].map((seconds, i) => ({ km: i + 1, meters: i === 3 ? 300 : 1000, seconds, hr: null, gain: null }));
    expect(splitExtremes(splits)).toEqual({ fastest: 2, slowest: 3 });
    expect(splitExtremes(splits.slice(0, 1))).toEqual({ fastest: null, slowest: null });
    expect(splitExtremes(splits.map((s) => ({ ...s, seconds: 300 })))).toEqual({ fastest: null, slowest: null });
  });
});

describe("zones cardiaques", () => {
  it("range le temps dans cinq zones d'après la fréquence maximale", () => {
    const hr = new Array<number>(40).fill(0);
    hr[(100 - 30) / 5] = 600; // 100 à 104 : sous 60 % de 190
    hr[(150 - 30) / 5] = 1200; // 150 à 154 : entre 70 % (133) et 80 % (152)… le milieu, 152,5, est en zone 4
    hr[(180 - 30) / 5] = 300; // au-dessus de 90 % (171)
    const zones = zoneTimes(hr, 190);
    expect(zones.map((z) => z.seconds)).toEqual([600, 0, 0, 1200, 300]);
    expect(zones[3]).toMatchObject({ fromBpm: 152, toBpm: 170 });
    expect(zones[4]).toMatchObject({ fromBpm: 171, toBpm: null });
    expect(Math.round(zones[3]!.share * 100)).toBe(57);
  });
});

describe("lecture du cardio dans les fichiers", () => {
  it("GPX : l'extension de fréquence cardiaque de chaque point", () => {
    const xml = `<gpx><trk><trkseg>
      <trkpt lat="50.5" lon="4.5"><ele>50</ele><time>2026-12-01T07:00:00Z</time><extensions><gpxtpx:TrackPointExtension><gpxtpx:hr>142</gpxtpx:hr></gpxtpx:TrackPointExtension></extensions></trkpt>
      <trkpt lat="50.501" lon="4.5"><time>2026-12-01T07:00:30Z</time><extensions><gpxtpx:TrackPointExtension><gpxtpx:hr>999</gpxtpx:hr></gpxtpx:TrackPointExtension></extensions></trkpt>
    </trkseg></trk></gpx>`;
    const points = parseGpx(xml);
    expect(points[0]!.hr).toBe(142);
    expect(points[1]!.hr).toBeUndefined();
  });

  it("TCX : HeartRateBpm", () => {
    const xml = `<Trackpoint><Time>2026-12-01T07:00:00Z</Time><Position><LatitudeDegrees>50.5</LatitudeDegrees><LongitudeDegrees>4.5</LongitudeDegrees></Position><HeartRateBpm><Value>151</Value></HeartRateBpm></Trackpoint>`;
    expect(parseTcx(xml)[0]!.hr).toBe(151);
  });
});
