import { describe, expect, it } from "vitest";
import {
  formatDistance,
  formatDuration,
  formatPace,
  isGymSport,
  normalizeSport,
  weekdaysLabel,
  workoutTitle,
} from "@/domains/sport/format";
import { canonicalMetricName, parseHealthDate, parseHealthExport } from "@/domains/sport/health-export";
import { nextRoutine, nextTrainingDay, todayPlan } from "@/domains/sport/rotation";
import { computeReadiness, describeReadiness, readinessSuggestsLight } from "@/domains/sport/readiness";
import {
  activeWeekStreak,
  computeRecords,
  earnedMedals,
  medalLabel,
  nextMedals,
  raceResult,
  recordsBeaten,
  sportTotals,
  volumeProgress,
  weeklyVolume,
  type WorkoutFact,
} from "@/domains/sport/progress";

/** Fonctions pures du sport (lot 5) : sports, Health Auto Export, rotation, forme du jour, progrès. Données fictives. */
describe("sports et formats", () => {
  it("reconnaît les noms d'Apple Santé, en anglais comme en français", () => {
    expect(normalizeSport("Outdoor Run")).toBe("running");
    expect(normalizeSport("Course à pied en extérieur")).toBe("running");
    expect(normalizeSport("Indoor Cycle")).toBe("cycling");
    expect(normalizeSport("Vélo en intérieur")).toBe("cycling");
    expect(normalizeSport("Hiking")).toBe("hiking");
    expect(normalizeSport("Outdoor Walk")).toBe("walking");
    expect(normalizeSport("Traditional Strength Training")).toBe("strength");
    expect(normalizeSport("Renforcement musculaire traditionnel")).toBe("strength");
    expect(normalizeSport("Functional Strength Training")).toBe("strength");
    expect(normalizeSport("High Intensity Interval Training")).toBe("hiit");
    expect(normalizeSport("Stair Climbing")).toBe("cardio");
    expect(normalizeSport("Climbing")).toBe("climbing");
    expect(normalizeSport("Pool Swim")).toBe("swimming");
    expect(normalizeSport("Padel")).toBe("racket");
    expect(normalizeSport("Calisthenics")).toBe("calisthenics");
    expect(normalizeSport("Dance")).toBe("other");
  });

  it("écrit durées, distances et allures à la belge", () => {
    expect(formatDuration(2700)).toBe("45 min");
    expect(formatDuration(3900)).toBe("1 h 05");
    expect(formatDuration(null)).toBe("—");
    expect(formatDistance(850)).toBe("850 m");
    expect(formatDistance(8240)).toBe("8,2 km");
    expect(formatDistance(123_400)).toBe("123 km");
    expect(formatPace("running", 2600, 10_000)).toBe("4:20 /km");
    expect(formatPace("cycling", 3600, 28_400)).toBe("28,4 km/h");
    expect(formatPace("swimming", 1200, 1000)).toBe("2:00 /100 m");
    expect(formatPace("strength", 3600, 1000)).toBeNull();
    expect(weekdaysLabel([4, 1, 2])).toBe("lun, mar, jeu");
  });

  it("titre une séance sans rien d'intime", () => {
    expect(workoutTitle({ sport: "running", activityName: "Outdoor Run", distanceM: 8240 })).toBe("Course à pied · 8,2 km");
    expect(workoutTitle({ sport: "strength", activityName: "Basic-Fit", routineName: "B — Dos et biceps" })).toBe(
      "Séance B — Dos et biceps",
    );
    expect(workoutTitle({ sport: "strength", activityName: "Basic-Fit", status: "pending" })).toBe("Musculation (à confirmer)");
    expect(workoutTitle({ sport: "other", activityName: "Dance" })).toBe("Dance");
    expect(isGymSport("strength", null)).toBe(true);
    expect(isGymSport("running", true)).toBe(true);
    expect(isGymSport("running", false)).toBe(false);
  });
});

describe("Health Auto Export", () => {
  it("lit les dates « yyyy-MM-dd HH:mm:ss Z » et ISO", () => {
    expect(parseHealthDate("2026-12-03 07:12:45 +0100")?.toISOString()).toBe("2026-12-03T06:12:45.000Z");
    expect(parseHealthDate("2026-12-03T07:12:45Z")?.toISOString()).toBe("2026-12-03T07:12:45.000Z");
    expect(parseHealthDate("hier")).toBeNull();
    expect(canonicalMetricName("weight_&_body_mass")).toBe("weight_body_mass");
    expect(canonicalMetricName("Heart Rate Variability (SDNN)")).toBe("heart_rate_variability_sdnn");
  });

  it("transforme les séances (version 2 et version 1) et convertit les unités", () => {
    const parsed = parseHealthExport({
      data: {
        workouts: [
          {
            id: "W-RUN-1",
            name: "Outdoor Run",
            start: "2026-12-02 18:00:00 +0100",
            end: "2026-12-02 18:45:00 +0100",
            duration: 2700,
            distance: { qty: 5.1, units: "mi" },
            activeEnergyBurned: { qty: 2000, units: "kJ" },
            heartRate: {
              min: { qty: 100, units: "count/min" },
              avg: { qty: 152.4, units: "count/min" },
              max: { qty: 178, units: "count/min" },
            },
            elevationUp: { qty: 120, units: "ft" },
            location: "Outdoor",
          },
          {
            name: "Traditional Strength Training",
            start: "2026-12-01 19:00:00 +0100",
            end: "2026-12-01 20:05:00 +0100",
            activeEnergy: { qty: 310, units: "kcal" },
            heartRateData: [
              { qty: 120, units: "bpm" },
              { qty: 160, units: "bpm" },
            ],
          },
          { name: "Sans début" },
          "pas une séance",
        ],
      },
    });
    expect(parsed.ignored).toBe(2);
    expect(parsed.workouts).toHaveLength(2);
    const [run, gym] = parsed.workouts;
    expect(run).toMatchObject({
      healthId: "W-RUN-1",
      sport: "running",
      durationSeconds: 2700,
      distanceM: 8208,
      activeKcal: 478,
      avgHr: 152,
      maxHr: 178,
      elevationGainM: 37,
      indoor: false,
    });
    expect(run!.startedAt.toISOString()).toBe("2026-12-02T17:00:00.000Z");
    expect(gym!.healthId).toMatch(/^hae:[0-9a-f]{40}$/);
    expect(gym).toMatchObject({ sport: "strength", durationSeconds: 3900, activeKcal: 310, avgHr: 140, maxHr: 160, indoor: null });
    // Même séance renvoyée : même empreinte, donc pas de doublon.
    const again = parseHealthExport({
      data: { workouts: [{ name: "Traditional Strength Training", start: "2026-12-01 19:00:00 +0100", end: "2026-12-01 20:05:00 +0100" }] },
    });
    expect(again.workouts[0]!.healthId).toBe(gym!.healthId);
  });

  it("regroupe les mesures par jour et ignore ce qu'il ne connaît pas", () => {
    const parsed = parseHealthExport({
      data: {
        metrics: [
          {
            name: "step_count",
            units: "count",
            data: [
              { date: "2026-12-02 09:00:00 +0100", qty: 4000 },
              { date: "2026-12-02 15:00:00 +0100", qty: 3500 },
            ],
          },
          {
            name: "heart_rate_variability",
            units: "ms",
            data: [
              { date: "2026-12-03 06:00:00 +0100", qty: 40 },
              { date: "2026-12-03 07:00:00 +0100", qty: 50 },
            ],
          },
          { name: "resting_heart_rate", units: "count/min", data: [{ date: "2026-12-03 00:00:00 +0100", qty: 54 }] },
          {
            name: "weight_&_body_mass",
            units: "lb",
            data: [
              { date: "2026-12-03 07:00:00 +0100", qty: 160 },
              { date: "2026-12-03 08:00:00 +0100", qty: 161 },
            ],
          },
          { name: "mindful_minutes", units: "min", data: [{ date: "2026-12-03 07:30:00 +0100", qty: 10 }] },
          // Plan unique 12 : la VO2 max, la dernière du jour.
          {
            name: "vo2_max",
            units: "ml/(kg·min)",
            data: [
              { date: "2026-12-03 07:00:00 +0100", qty: 45.94 },
              { date: "2026-12-03 18:00:00 +0100", qty: 46.82 },
            ],
          },
          { name: "active_energy", units: "kJ", data: [{ date: "2026-12-02 12:00:00 +0100", qty: 4184 }] },
          {
            name: "sleep_analysis",
            units: "hr",
            data: [
              {
                date: "2026-12-03 00:00:00 +0100",
                totalSleep: 6.5,
                core: 3.5,
                deep: 1,
                rem: 2,
                awake: 0.3,
                inBed: 7,
                sleepStart: "2026-12-02 23:40:00 +0100",
                sleepEnd: "2026-12-03 06:40:00 +0100",
              },
            ],
          },
          { name: "blood_glucose", units: "mg/dL", data: [{ date: "2026-12-03 07:00:00 +0100", qty: 90 }] },
          { name: "resting_heart_rate", units: "count/min", data: [{ date: "2026-12-03 00:00:00 +0100", qty: 900 }] },
        ],
      },
    });
    const byKey = Object.fromEntries(parsed.metrics.map((m) => [`${m.kind}:${m.day}`, m.value]));
    expect(byKey["steps:2026-12-02"]).toBe(7500);
    expect(byKey["hrv:2026-12-03"]).toBe(45);
    expect(byKey["resting_hr:2026-12-03"]).toBe(54);
    expect(byKey["weight:2026-12-03"]).toBe(73.03);
    expect(byKey["mindful:2026-12-03"]).toBe(10);
    expect(byKey["vo2max:2026-12-03"]).toBe(46.8);
    expect(byKey["active_energy:2026-12-02"]).toBe(1000);
    expect(byKey["sleep:2026-12-03"]).toMatchObject({ asleepHours: 6.5, inBedHours: 7, deepHours: 1, remHours: 2, coreHours: 3.5 });
    // Glycémie inconnue de SYLAS (1) et pouls absurde (1) : ignorés.
    expect(parsed.ignored).toBe(2);
  });

  it("additionne les phases de sommeil non agrégées sur la nuit du réveil", () => {
    const phase = (value: string, start: string, end: string) => ({ value, startDate: start, endDate: end });
    const parsed = parseHealthExport({
      data: {
        metrics: [
          {
            name: "sleep_analysis",
            units: "hr",
            data: [
              phase("In Bed", "2026-12-02 23:00:00 +0100", "2026-12-03 07:00:00 +0100"),
              phase("Core", "2026-12-02 23:15:00 +0100", "2026-12-03 02:15:00 +0100"),
              phase("Deep", "2026-12-03 02:15:00 +0100", "2026-12-03 03:15:00 +0100"),
              phase("REM", "2026-12-03 03:15:00 +0100", "2026-12-03 05:15:00 +0100"),
              phase("Awake", "2026-12-03 05:15:00 +0100", "2026-12-03 05:30:00 +0100"),
              // Une phase finie avant minuit mais après 18 h compte pour la nuit qui suit.
              phase("Core", "2026-12-02 22:30:00 +0100", "2026-12-02 23:15:00 +0100"),
            ],
          },
        ],
      },
    });
    expect(parsed.metrics).toHaveLength(1);
    expect(parsed.metrics[0]).toMatchObject({ kind: "sleep", day: "2026-12-03" });
    expect(parsed.metrics[0]!.value).toMatchObject({ asleepHours: 6.75, inBedHours: 8, deepHours: 1, remHours: 2, awakeHours: 0.25 });
  });
});

describe("rotation des séances", () => {
  const routines = [
    { id: "c", name: "C — Jambes", position: 3 },
    { id: "a", name: "A — Poussée", position: 1 },
    { id: "b", name: "B — Tirage", position: 2 },
  ];

  it("passe à la séance qui suit la dernière faite, et reboucle", () => {
    expect(nextRoutine(routines, null)?.id).toBe("a");
    expect(nextRoutine(routines, "a")?.id).toBe("b");
    expect(nextRoutine(routines, "c")?.id).toBe("a");
    expect(nextRoutine(routines, "retirée")?.id).toBe("a");
    expect(nextRoutine([], "a")).toBeNull();
  });

  it("annonce la séance du jour selon les jours d'entraînement", () => {
    // 2026-12-03 est un jeudi.
    expect(nextTrainingDay("2026-12-03", [1, 4])).toBe("2026-12-03");
    expect(nextTrainingDay("2026-12-04", [1, 4])).toBe("2026-12-07");
    const base = { today: "2026-12-03", routines, lastDoneRoutineId: "a", doneTodayRoutineId: undefined };
    expect(todayPlan({ ...base, trainingWeekdays: [4] })).toMatchObject({ kind: "planned", routine: { id: "b" } });
    expect(todayPlan({ ...base, trainingWeekdays: [1] })).toMatchObject({ kind: "rest", routine: { id: "b" }, nextDay: "2026-12-07" });
    expect(todayPlan({ ...base, trainingWeekdays: [] })).toMatchObject({ kind: "next", routine: { id: "b" } });
    expect(todayPlan({ ...base, trainingWeekdays: [4], doneTodayRoutineId: "b" })).toMatchObject({ kind: "done", routine: { id: "b" } });
    expect(todayPlan({ ...base, routines: [], trainingWeekdays: [4] })).toEqual({ kind: "none" });
  });
});

describe("forme du jour", () => {
  const days = (from: number, values: number[]) =>
    values.map((value, i) => ({ day: `2026-11-${String(from + i).padStart(2, "0")}`, value }));
  const hrv = [...days(20, [60, 62, 58, 61, 59, 60]), { day: "2026-12-03", value: 44 }];
  const rhr = [...days(20, [52, 51, 53, 52, 52, 52]), { day: "2026-12-03", value: 52 }];

  it("dit « bonne » quand tout va, « inconnue » sans mesure", () => {
    expect(computeReadiness({ today: "2026-12-03", sleep: [{ day: "2026-12-03", value: 7.5 }], hrv: [], restingHr: [] })).toEqual({
      level: "good",
      reasons: [],
    });
    expect(computeReadiness({ today: "2026-12-03", sleep: [], hrv: [], restingHr: [] }).level).toBe("unknown");
  });

  it("compte une nuit courte, une VFC basse, un pouls haut", () => {
    const fair = computeReadiness({ today: "2026-12-03", sleep: [{ day: "2026-12-03", value: 5.5 }], hrv: [], restingHr: rhr });
    expect(fair).toEqual({ level: "fair", reasons: ["short_night"] });
    const low = computeReadiness({ today: "2026-12-03", sleep: [{ day: "2026-12-03", value: 5.5 }], hrv, restingHr: rhr });
    expect(low).toEqual({ level: "low", reasons: ["short_night", "low_hrv"] });
    expect(computeReadiness({ today: "2026-12-03", sleep: [{ day: "2026-12-03", value: 4.5 }], hrv: [], restingHr: [] }).level).toBe("low");
    const pulse = computeReadiness({
      today: "2026-12-03",
      sleep: [],
      hrv: [],
      restingHr: [...rhr.slice(0, -1), { day: "2026-12-03", value: 58 }],
    });
    expect(pulse).toEqual({ level: "fair", reasons: ["high_resting_hr"] });
    expect(readinessSuggestsLight("fair")).toBe(true);
    expect(readinessSuggestsLight("good")).toBe(false);
    expect(describeReadiness(low)).toBe("Forme basse : nuit courte, récupération en baisse");
  });

  it("ne compare pas sans assez de valeurs passées", () => {
    const few = [
      { day: "2026-12-01", value: 60 },
      { day: "2026-12-03", value: 30 },
    ];
    expect(computeReadiness({ today: "2026-12-03", sleep: [], hrv: few, restingHr: [] })).toEqual({ level: "good", reasons: [] });
  });
});

describe("progrès : objectifs, records, médailles", () => {
  let n = 0;
  const fact = (
    day: string,
    sport: WorkoutFact["sport"],
    km: number | null,
    minutes: number,
    extra: Partial<WorkoutFact> = {},
  ): WorkoutFact => ({
    itemId: `w${++n}`,
    day,
    sport,
    distanceM: km === null ? null : km * 1000,
    durationSeconds: minutes * 60,
    elevationGainM: null,
    gym: false,
    ...extra,
  });
  const facts = [
    fact("2026-11-02", "running", 5, 30),
    fact("2026-11-09", "running", 10, 52),
    fact("2026-11-16", "cycling", 60, 130, { elevationGainM: 800 }),
    fact("2026-11-30", "strength", null, 65, { gym: true }),
    fact("2026-12-01", "running", 21.1, 115),
  ];

  it("mesure un objectif de volume et dit s'il est en avance", () => {
    const goal = { sport: "running" as const, metric: "distance" as const, target: 100, startsOn: "2026-11-01", endsOn: "2026-12-31" };
    const p = volumeProgress(goal, facts, "2026-12-01");
    expect(p.value).toBe(36.1);
    expect(p.state).toBe("behind");
    expect(p.expected).toBeCloseTo(50.8, 1);
    expect(volumeProgress({ ...goal, target: 30 }, facts, "2026-12-01").state).toBe("achieved");
    // Au 20 novembre : 3 séances faites, 2 attendues pour finir 6 à temps.
    expect(volumeProgress({ ...goal, metric: "sessions", target: 6, sport: null }, facts, "2026-11-20")).toMatchObject({
      value: 3,
      state: "ahead",
    });
    expect(volumeProgress({ ...goal, endsOn: "2026-11-30" }, facts, "2026-12-03").state).toBe("ended");
  });

  it("retrouve le résultat d'une course", () => {
    const race = { sport: "running" as const, raceOn: "2026-12-01", distanceM: 21_097, targetSeconds: 7200 };
    expect(raceResult(race, facts)?.distanceM).toBe(21_100);
    expect(raceResult({ ...race, raceOn: "2026-12-02" }, facts)).toBeNull();
  });

  it("calcule les records et ceux qu'une nouvelle séance bat", () => {
    const records = computeRecords(facts);
    expect(records.find((r) => r.kind === "distance" && r.sport === "running")?.value).toBe("21,1 km");
    expect(records.find((r) => r.kind === "pace")?.value).toBe("5:12 /km");
    expect(records.find((r) => r.kind === "elevation")?.value).toBe("800 m");
    expect(records.find((r) => r.kind === "duration")?.value).toBe("2 h 10");
    const newRun = fact("2026-12-03", "running", 22, 110);
    expect(recordsBeaten(newRun, facts)).toEqual(["distance", "pace"]);
    expect(recordsBeaten(fact("2026-12-03", "swimming", 2, 50), facts)).toEqual([]);
  });

  it("attribue les médailles par palier et dit la suivante", () => {
    const totals = sportTotals(facts);
    expect(totals).toMatchObject({ seances: 5, salle: 1, course: 36.1, velo: 60 });
    expect(earnedMedals({ ...totals, seances: 12 }).map((m) => m.code)).toEqual(["seances-10"]);
    expect(earnedMedals({ ...totals, velo: 1200 }).map((m) => m.code)).toEqual(["velo-500", "velo-1000"]);
    expect(medalLabel("course-1000").replace(/\s/g, " ")).toBe("1 000 km de course");
    expect(nextMedals(totals).find((m) => m.family === "seances")).toMatchObject({ label: "10 séances", remaining: 5 });
  });

  it("compte le volume par semaine et la série de semaines actives", () => {
    const weeks = weeklyVolume(facts, "2026-12-03", 3);
    expect(weeks.map((w) => w.weekStart)).toEqual(["2026-11-16", "2026-11-23", "2026-11-30"]);
    expect(weeks[2]).toMatchObject({ sessions: 2, minutes: 180, distanceKm: 21.1 });
    expect(activeWeekStreak(facts, "2026-12-03")).toBe(1);
    // Une marche le 24 novembre comble le trou : cinq semaines d'affilée.
    expect(activeWeekStreak([...facts, fact("2026-11-24", "walking", 3, 40)], "2026-12-03")).toBe(5);
  });
});
