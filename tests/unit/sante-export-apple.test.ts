import { describe, expect, it } from "vitest";
import {
  AppleExportReader,
  familyCounts,
  metricBatches,
  parseAppleRoute,
  workoutName,
  workoutPayload,
  type AppleExportSummary,
} from "@/domains/health/apple-export";
import { parseHealthExport } from "@/domains/sport/health-export";

/**
 * Export complet de l'app Santé d'Apple : lecture par morceaux, totaux par jour sans double compte, séances,
 * tracés, et passage par le lecteur de Health Auto Export. Tout est fictif.
 */
const record = (type: string, attrs: string) => ` <Record type="HKQuantityTypeIdentifier${type}" ${attrs}/>\n`;
const XML = [
  `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE HealthData [\n<!ELEMENT HealthData (ExportDate,Me,(Record|Workout)*)>\n]>\n`,
  `<HealthData locale="fr_BE">\n <ExportDate value="2026-12-30 17:44:01 +0100"/>\n <Me HKCharacteristicTypeIdentifierBloodType="HKBloodTypeNotSet"/>\n`,
  // Deux sources le même jour : le téléphone (1 200 pas) et une montre fictive (900) ; jamais 2 100.
  record(
    "StepCount",
    `sourceName="Téléphone fictif" unit="count" startDate="2026-12-01 08:00:00 +0100" endDate="2026-12-01 08:10:00 +0100" value="700"`,
  ),
  record(
    "StepCount",
    `sourceName="Téléphone fictif" unit="count" startDate="2026-12-01 18:00:00 +0100" endDate="2026-12-01 18:10:00 +0100" value="500"`,
  ),
  record(
    "StepCount",
    `sourceName="Montre fictive" unit="count" startDate="2026-12-01 08:00:00 +0100" endDate="2026-12-01 08:10:00 +0100" value="900"`,
  ),
  record(
    "StepCount",
    `sourceName="Téléphone fictif" unit="count" startDate="2026-12-02 23:59:00 +0100" endDate="2026-12-03 00:05:00 +0100" value="40"`,
  ),
  record(
    "ActiveEnergyBurned",
    `sourceName="Abs &amp; Core" unit="kJ" startDate="2026-12-01 09:00:00 +0100" endDate="2026-12-01 09:30:00 +0100" value="418.4"`,
  ),
  record(
    "BodyMass",
    `sourceName="Balance fictive" unit="kg" startDate="2026-12-01 07:10:00 +0100" endDate="2026-12-01 07:10:00 +0100" value="72.4"`,
  ),
  record(
    "BodyFatPercentage",
    `sourceName="Balance fictive" unit="%" startDate="2026-12-01 07:10:00 +0100" endDate="2026-12-01 07:10:00 +0100" value="0.184"`,
  ),
  record("Height", `sourceName="Santé" unit="ft" startDate="2026-11-01 10:00:00 +0100" endDate="2026-11-01 10:00:00 +0100" value="5.9"`),
  record(
    "BloodPressureSystolic",
    `sourceName="Tensiomètre fictif" unit="mmHg" startDate="2026-12-01 07:20:00 +0100" endDate="2026-12-01 07:20:00 +0100" value="124"`,
  ),
  record(
    "BloodPressureDiastolic",
    `sourceName="Tensiomètre fictif" unit="mmHg" startDate="2026-12-01 07:20:00 +0100" endDate="2026-12-01 07:20:00 +0100" value="79"`,
  ),
  record(
    "BloodPressureSystolic",
    `sourceName="Tensiomètre fictif" unit="mmHg" startDate="2026-12-02 07:20:00 +0100" endDate="2026-12-02 07:20:00 +0100" value="130"`,
  ),
  record(
    "RestingHeartRate",
    `sourceName="Montre fictive" unit="count/min" startDate="2026-12-01 00:00:00 +0100" endDate="2026-12-01 23:59:00 +0100" value="52"`,
  ),
  record(
    "HeartRate",
    `sourceName="Montre fictive" unit="count/min" startDate="2026-12-01 09:00:00 +0100" endDate="2026-12-01 09:00:00 +0100" value="60"`,
  ),
  record(
    "HeartRate",
    `sourceName="Montre fictive" unit="count/min" startDate="2026-12-01 09:05:00 +0100" endDate="2026-12-01 09:05:00 +0100" value="140"`,
  ),
  record(
    "WalkingSpeed",
    `sourceName="Téléphone fictif" unit="km/hr" startDate="2026-12-01 08:00:00 +0100" endDate="2026-12-01 08:10:00 +0100" value="4.5"`,
  ),
  ` <Record type="HKCategoryTypeIdentifierSleepAnalysis" sourceName="Montre fictive" startDate="2026-12-01 23:10:00 +0100" endDate="2026-12-02 06:40:00 +0100" value="HKCategoryValueSleepAnalysisAsleepCore">\n  <MetadataEntry key="HKTimeZone" value="Europe/Brussels"/>\n </Record>\n`,
  ` <Workout workoutActivityType="HKWorkoutActivityTypeRunning" duration="45.5" durationUnit="min" sourceName="Course > fictive" startDate="2026-12-01 17:30:00 +0100" endDate="2026-12-01 18:15:30 +0100">\n`,
  `  <MetadataEntry key="HKIndoorWorkout" value="0"/>\n  <MetadataEntry key="HKElevationAscended" value="8500 cm"/>\n  <MetadataEntry key="HKWeatherTemperature" value="50 degF"/>\n`,
  `  <WorkoutEvent type="HKWorkoutEventTypePause" date="2026-12-01 17:40:00 +0100"/>\n`,
  `  <WorkoutStatistics type="HKQuantityTypeIdentifierActiveEnergyBurned" startDate="2026-12-01 17:30:00 +0100" endDate="2026-12-01 18:15:30 +0100" sum="512" unit="kcal"/>\n`,
  `  <WorkoutStatistics type="HKQuantityTypeIdentifierDistanceWalkingRunning" startDate="2026-12-01 17:30:00 +0100" endDate="2026-12-01 18:15:30 +0100" sum="8.24" unit="km"/>\n`,
  `  <WorkoutStatistics type="HKQuantityTypeIdentifierHeartRate" average="151" minimum="98" maximum="176" unit="count/min"/>\n`,
  `  <WorkoutRoute sourceName="Course fictive">\n   <FileReference path="/workout-routes/route_2026-12-01_5.30pm.gpx"/>\n  </WorkoutRoute>\n </Workout>\n`,
  ` <Workout workoutActivityType="HKWorkoutActivityTypeFunctionalStrengthTraining" duration="30" durationUnit="min" totalEnergyBurned="200" totalEnergyBurnedUnit="kcal" sourceName="Abs" startDate="2026-12-02 07:00:00 +0100" endDate="2026-12-02 07:30:00 +0100"/>\n`,
  `</HealthData>\n`,
].join("");

function read(chunk: number): AppleExportSummary {
  const reader = new AppleExportReader();
  for (let at = 0; at < XML.length; at += chunk) reader.push(XML.slice(at, at + chunk));
  return reader.finish();
}

describe("export complet de l'app Santé : lecture", () => {
  it("rend le même résultat quel que soit le découpage du fichier, même au milieu d'une balise", () => {
    const whole = read(XML.length);
    for (const chunk of [1, 7, 64, 333]) expect(read(chunk)).toEqual(whole);
  });

  it("garde, par jour, la source la plus complète : jamais la somme de deux sources qui se recouvrent", () => {
    const s = read(97);
    expect(s.steps.get("2026-12-01")).toBe(1200);
    // Le jour se lit dans la date écrite : 23 h 59 le 2 reste le 2.
    expect(s.steps.get("2026-12-02")).toBe(40);
    // 418,4 kJ = 100 kcal.
    expect(s.activeEnergyKcal.get("2026-12-01")).toBeCloseTo(100, 5);
    expect([s.firstDay, s.lastDay, s.exportDate]).toEqual(["2026-11-01", "2026-12-02", "2026-12-30 17:44:01 +0100"]);
  });

  it("lit les mesures à leur heure, une fraction en pour cent, une tension seulement avec ses deux chiffres", () => {
    const s = read(97);
    expect(s.observations.map((o) => [o.metric, o.units, o.qty, o.source])).toEqual([
      ["weight_body_mass", "kg", 72.4, "Balance fictive"],
      ["body_fat_percentage", "%", 18.4, "Balance fictive"],
      ["height", "ft", 5.9, "Santé"],
    ]);
    expect(s.pressures).toEqual([{ date: "2026-12-01 07:20:00 +0100", systolic: 124, diastolic: 79, source: "Tensiomètre fictif" }]);
    expect(s.heartRate.get("2026-12-01")).toEqual({ min: 60, max: 140, sum: 200, samples: 2 });
    expect(s.scalars.map((o) => [o.metric, o.qty])).toEqual([["resting_heart_rate", 52]]);
  });

  it("compte ce qu'il ne garde pas, sous son nom et sans valeur ; le sommeil est compté à part", () => {
    const s = read(97);
    expect(Object.fromEntries(s.ignored)).toEqual({ WalkingSpeed: 1, BloodPressureSystolic: 1 });
    expect(s.sleepDays).toBe(1);
    expect(s.records).toBe(16);
    expect(familyCounts(s)).toEqual({ steps: 2, energy: 1, body: 4, heart: 2, mindful: 0, workouts: 2 });
  });

  it("lit une séance : statistiques, métadonnées avec unité, tracé, nom de source avec « > » et « & »", () => {
    const [run, gym] = read(97).workouts;
    expect(run).toMatchObject({
      id: "apple-export:Running:2026-12-01 17:30:00 +0100",
      name: "Running",
      source: "Course > fictive",
      durationSeconds: 2730,
      distance: { qty: 8.24, units: "km" },
      energy: { qty: 512, units: "kcal" },
      avgHeartRate: 151,
      maxHeartRate: 176,
      elevationUp: { qty: 85, units: "m" },
      temperature: { qty: 50, units: "degF" },
      indoor: false,
      routePath: "/workout-routes/route_2026-12-01_5.30pm.gpx",
    });
    // Ancien format : l'énergie est sur la séance, et la séance n'a pas d'enfant.
    expect(gym).toMatchObject({ name: "Functional Strength Training", energy: { qty: 200, units: "kcal" }, routePath: null, indoor: null });
    expect(workoutName("HKWorkoutActivityTypeMixedMetabolicCardioTraining")).toBe("Mixed Metabolic Cardio Training");
  });
});

describe("export complet de l'app Santé : tracé et envoi", () => {
  const gpx = [
    `<?xml version="1.0"?><gpx><trk><trkseg>`,
    `<trkpt lon="4.3517" lat="50.8466"><ele>57.3</ele><time>2026-12-01T16:30:05Z</time><extensions><speed>2.9</speed></extensions></trkpt>`,
    `<trkpt lon="0" lat="0"><ele>0</ele><time>2026-12-01T16:30:06Z</time></trkpt>`,
    `<trkpt lon="4.3520" lat="50.8470"><ele>58.0</ele><time>2026-12-01T16:30:10Z</time></trkpt>`,
    `</trkseg></trk></gpx>`,
  ].join("\n");

  it("lit un tracé GPX et saute un point sans position", () => {
    expect(parseAppleRoute(gpx)).toEqual([
      { latitude: 50.8466, longitude: 4.3517, altitude: 57.3, timestamp: "2026-12-01T16:30:05Z" },
      { latitude: 50.847, longitude: 4.352, altitude: 58, timestamp: "2026-12-01T16:30:10Z" },
    ]);
  });

  it("écrit des lots que le lecteur de Health Auto Export comprend : mêmes jours, mêmes unités, rien d'écarté", () => {
    const s = read(97);
    const batches = metricBatches(s, ["steps", "energy", "body", "heart", "mindful"]);
    expect(batches).toHaveLength(1);
    const parsed = parseHealthExport(batches[0]);
    expect(parsed.ignored).toBe(0);
    const metric = (kind: string, day: string) => parsed.metrics.find((m) => m.kind === kind && m.day === day)?.value;
    expect(metric("steps", "2026-12-01")).toBe(1200);
    expect(metric("steps", "2026-12-02")).toBe(40);
    expect(metric("active_energy", "2026-12-01")).toBe(100);
    expect(metric("resting_hr", "2026-12-01")).toBe(52);
    expect(metric("heart_rate", "2026-12-01")).toMatchObject({ min: 60, avg: 100, max: 140 });
    expect(metric("weight", "2026-12-01")).toBe(72.4);
    expect(parsed.observations.map((o) => [o.kind, o.value, o.origin])).toEqual(
      expect.arrayContaining([
        ["weight", 72.4, "Balance fictive"],
        ["body_fat_pct", 18.4, "Balance fictive"],
        // 5,9 pieds = 179,83 cm.
        ["height", 179.83, "Santé"],
        ["blood_pressure", { systolic: 124, diastolic: 79 }, "Tensiomètre fictif"],
      ]),
    );
    // Une famille décochée ne part pas.
    expect(metricBatches(s, ["steps"])[0]!.data.metrics.map((m) => m.name)).toEqual(["step_count"]);
    // Découpe : deux points par lot, chaque point entier.
    expect(metricBatches(s, ["steps", "energy"], 2).map((b) => b.data.metrics.reduce((n, m) => n + m.data.length, 0))).toEqual([2, 1]);
  });

  it("écrit une séance avec son tracé, lue comme une course de plein air", () => {
    const run = read(97).workouts[0]!;
    const parsed = parseHealthExport({ data: { workouts: [workoutPayload(run, parseAppleRoute(gpx))] } });
    expect(parsed.ignored).toBe(0);
    expect(parsed.workouts[0]).toMatchObject({
      healthId: "apple-export:Running:2026-12-01 17:30:00 +0100",
      sport: "running",
      durationSeconds: 2730,
      distanceM: 8240,
      activeKcal: 512,
      avgHr: 151,
      maxHr: 176,
      elevationGainM: 85,
      temperatureC: 10,
      indoor: false,
    });
    expect(parsed.workouts[0]!.route).toHaveLength(2);
    expect(parsed.workouts[0]!.route![0]!.time?.toISOString()).toBe("2026-12-01T16:30:05.000Z");
  });
});
