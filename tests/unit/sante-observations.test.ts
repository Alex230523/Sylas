import { describe, expect, it } from "vitest";
import {
  compareFullDays,
  comparePeriods,
  dailyValues,
  formatDelta,
  formatObservation,
  isValidValue,
  MEASURES,
  OBSERVATION_KINDS,
  toBloodPressure,
  toCanonical,
} from "@/domains/health/catalog";
import { describeIgnored, parseHealthExport, parseHealthOffset } from "@/domains/sport/health-export";

/** Socle des mesures (ADR 0058) : catalogue et lecture des observations de Health Auto Export. Données fictives. */
const at = (iso: string) => new Date(iso);

describe("catalogue des mesures", () => {
  it("définit chaque sorte une fois, avec une unité et des bornes cohérentes", () => {
    for (const kind of OBSERVATION_KINDS) {
      expect(MEASURES[kind].kind).toBe(kind);
      expect(MEASURES[kind].unit).not.toBe("");
      expect(MEASURES[kind].min).toBeLessThan(MEASURES[kind].max);
    }
    // Trois sortes distinctes : elles ne sont jamais confondues.
    expect(new Set([MEASURES.lean_mass.label, MEASURES.muscle_mass.label, MEASURES.skeletal_muscle_mass.label]).size).toBe(3);
    expect(MEASURES.visceral_fat_index.nature).toBe("proprietary");
    expect(MEASURES.visceral_fat_index.hiddenByDefault).toBe(true);
  });

  it("convertit les unités connues et refuse les autres", () => {
    expect(toCanonical("lean_mass", 130, "lb")).toBe(58.97);
    expect(toCanonical("lean_mass", 58_000, "g")).toBe(58);
    expect(toCanonical("height", 1.8, "m")).toBe(180);
    expect(toCanonical("waist", 32, "in")).toBe(81.28);
    expect(toCanonical("body_fat_pct", 18.4, "%")).toBe(18.4);
    // Unité inconnue : jamais prise pour des kilos ou des pour cent.
    expect(toCanonical("lean_mass", 58, "st")).toBeNull();
    expect(toCanonical("body_fat_pct", 18.4, "kg")).toBeNull();
    expect(toCanonical("body_fat_pct", 18.4, "")).toBeNull();
    // Une fraction n'est pas devinée.
    expect(toCanonical("body_fat_pct", 0.184, "%")).toBeNull();
    expect(toCanonical("spo2", 0.97, "%")).toBeNull();
    expect(toCanonical("bmi", Number.NaN, "count")).toBeNull();
    expect(toCanonical("bmi", Number.POSITIVE_INFINITY, "count")).toBeNull();
  });

  it("garde les deux chiffres d'une tension ensemble", () => {
    expect(toBloodPressure(124, 79, "mmHg")).toEqual({ systolic: 124, diastolic: 79 });
    expect(toBloodPressure(16.5, 10.5, "kPa")).toEqual({ systolic: 124, diastolic: 79 });
    expect(toBloodPressure(124, 79, "psi")).toBeNull();
    // Chiffres inversés : prise incohérente.
    expect(toBloodPressure(79, 124, "mmHg")).toBeNull();
    expect(isValidValue("blood_pressure", 120)).toBe(false);
    expect(formatObservation("blood_pressure", { systolic: 124, diastolic: 79 })).toBe("124/79 mmHg");
  });

  it("dit un écart de pourcentage en points", () => {
    expect(formatDelta("body_fat_pct", 18.4, 19)).toBe("+0,6 pt");
    expect(formatDelta("lean_mass", 59, 58.5)).toBe("−0,5 kg");
  });

  it("valeur du jour : dernière pesée, moyenne d'une saturation, jamais de somme ni de zéro", () => {
    const fat = [
      { measuredAt: at("2026-12-03T19:00:00Z"), day: "2026-12-03", value: 19.1 },
      { measuredAt: at("2026-12-03T06:00:00Z"), day: "2026-12-03", value: 18.4 },
      { measuredAt: at("2026-12-05T06:00:00Z"), day: "2026-12-05", value: 18.2 },
    ];
    expect(dailyValues("body_fat_pct", fat)).toEqual([
      { day: "2026-12-03", value: 19.1, count: 2 },
      { day: "2026-12-05", value: 18.2, count: 1 },
    ]);
    const spo2 = [
      { measuredAt: at("2026-12-03T01:00:00Z"), day: "2026-12-03", value: 96 },
      { measuredAt: at("2026-12-03T02:00:00Z"), day: "2026-12-03", value: 98 },
    ];
    expect(dailyValues("spo2", spo2)).toEqual([{ day: "2026-12-03", value: 97, count: 2 }]);
    const pressure = [
      { measuredAt: at("2026-12-03T07:00:00Z"), day: "2026-12-03", value: { systolic: 130, diastolic: 85 } },
      { measuredAt: at("2026-12-03T20:00:00Z"), day: "2026-12-03", value: { systolic: 122, diastolic: 78 } },
    ];
    // Pas de moyenne de tensions : la dernière prise, entière.
    expect(dailyValues("blood_pressure", pressure)).toEqual([{ day: "2026-12-03", value: { systolic: 122, diastolic: 78 }, count: 2 }]);
  });
});

describe("comparaison de périodes", () => {
  const points = [
    { day: "2026-11-05", value: 20 },
    { day: "2026-11-12", value: 19.6 },
    { day: "2026-11-19", value: 19.4 },
    { day: "2026-12-04", value: 19 },
    { day: "2026-12-11", value: 18.8 },
    { day: "2026-12-18", value: 18.6 },
  ];

  it("compare les moyennes des jours mesurés, sans compter les jours vides", () => {
    const compared = comparePeriods(points, "2026-10-25", "2026-11-24", "2026-12-23")!;
    expect(compared.current.days).toBe(3);
    expect(compared.previous.days).toBe(3);
    expect(compared.current.mean).toBeCloseTo(18.8, 5);
    expect(compared.previous.mean).toBeCloseTo(19.67, 2);
  });

  it("ne compare pas quand une période a trop peu de jours mesurés", () => {
    expect(comparePeriods(points, "2026-11-24", "2026-12-09", "2026-12-23")).toBeNull();
    expect(comparePeriods([], "2026-10-25", "2026-11-24", "2026-12-23")).toBeNull();
  });
});

describe("observations de Health Auto Export", () => {
  const metric = (name: string, units: string, data: unknown[]) => ({ name, units, data });
  const parse = (...metrics: unknown[]) => parseHealthExport({ data: { metrics } });

  it("lit le décalage horaire écrit, sans l'inventer", () => {
    expect(parseHealthOffset("2026-12-03 07:12:45 +0100")).toBe(60);
    expect(parseHealthOffset("2026-07-03 07:12:45 +0200")).toBe(120);
    expect(parseHealthOffset("2026-12-03 07:12:45 -0500")).toBe(-300);
    expect(parseHealthOffset("2026-12-03T07:12:45Z")).toBe(0);
    expect(parseHealthOffset("2026-12-03 07:12:45")).toBeNull();
  });

  it("garde deux pesées du même jour comme deux observations, et une seule valeur du jour", () => {
    const parsed = parse(
      metric("weight_&_body_mass", "kg", [
        { date: "2026-12-03 07:10:00 +0100", qty: 72.4, source: "Balance Exemple" },
        { date: "2026-12-03 21:30:00 +0100", qty: 73.1, source: "Balance Exemple" },
      ]),
    );
    expect(parsed.observations.map((o) => [o.kind, o.value, o.utcOffsetMinutes, o.origin])).toEqual([
      ["weight", 72.4, 60, "Balance Exemple"],
      ["weight", 73.1, 60, "Balance Exemple"],
    ]);
    expect(parsed.metrics).toEqual([{ kind: "weight", day: "2026-12-03", value: 73.1 }]);
    expect(parsed.ignored).toBe(0);
  });

  it("lit la composition corporelle, la tension appariée, la saturation et la respiration", () => {
    const parsed = parse(
      metric("body_fat_percentage", "%", [{ date: "2026-12-03 07:10:00 +0100", qty: 18.4 }]),
      metric("lean_body_mass", "lb", [{ date: "2026-12-03 07:10:00 +0100", qty: 130 }]),
      metric("body_mass_index", "count", [{ date: "2026-12-03 07:10:00 +0100", qty: 22.3 }]),
      metric("blood_pressure", "mmHg", [
        { date: "2026-12-03 08:00:00 +0100", systolic: 124, diastolic: 79, source: "Tensiomètre Exemple" },
      ]),
      metric("blood_oxygen_saturation", "%", [{ date: "2026-12-03 03:00:00 +0100", qty: 97 }]),
      metric("respiratory_rate", "count/min", [{ date: "2026-12-03 03:00:00 +0100", qty: 14.5 }]),
    );
    expect(Object.fromEntries(parsed.observations.map((o) => [o.kind, o.value]))).toEqual({
      body_fat_pct: 18.4,
      lean_mass: 58.97,
      bmi: 22.3,
      blood_pressure: { systolic: 124, diastolic: 79 },
      spo2: 97,
      respiratory_rate: 14.5,
    });
    // Provenance inconnue : elle le reste.
    expect(parsed.observations.find((o) => o.kind === "bmi")!.origin).toBeNull();
    expect(parsed.metrics).toEqual([]);
    expect(parsed.ignored).toBe(0);
  });

  it("écarte et compte ce qui n'est pas sûr, sans rien deviner", () => {
    const parsed = parse(
      // Unité inconnue.
      metric("lean_body_mass", "st", [{ date: "2026-12-03 07:10:00 +0100", qty: 9 }]),
      // Fraction, valeur non finie, date illisible, jour sans heure.
      metric("body_fat_percentage", "%", [
        { date: "2026-12-03 07:10:00 +0100", qty: 0.184 },
        { date: "2026-12-03 07:11:00 +0100", qty: "abc" },
        { date: "hier", qty: 18 },
        { date: "2026-12-03", qty: 18 },
      ]),
      // Tension sans son second chiffre : pas gardée à moitié.
      metric("blood_pressure", "mmHg", [{ date: "2026-12-03 08:00:00 +0100", systolic: 124 }]),
      // Mesure que SYLAS ne connaît pas.
      metric("blood_glucose", "mg/dL", [{ date: "2026-12-03 08:00:00 +0100", qty: 95 }]),
    );
    expect(parsed.observations).toEqual([]);
    expect(parsed.ignored).toBe(7);
  });

  it("ne double pas un échantillon répété dans le même envoi", () => {
    const point = { date: "2026-12-03 07:10:00 +0100", qty: 18.4 };
    const parsed = parse(metric("body_fat_percentage", "%", [point, { ...point, qty: 18.6 }]));
    expect(parsed.observations).toHaveLength(1);
    expect(parsed.observations[0]!.value).toBe(18.6);
  });

  it("range une mesure juste après minuit à Bruxelles au bon jour, été comme hiver", () => {
    const parsed = parse(
      metric("weight", "kg", [
        { date: "2026-03-29 03:30:00 +0200", qty: 72 },
        { date: "2026-10-25 02:30:00 +0100", qty: 72.5 },
        { date: "2026-12-03 23:30:00 +0000", qty: 73 },
      ]),
    );
    expect(parsed.metrics.map((m) => m.day)).toEqual(["2026-03-29", "2026-10-25", "2026-12-04"]);
    expect(parsed.observations.map((o) => o.utcOffsetMinutes)).toEqual([120, 60, 0]);
  });

  it("dit pourquoi un point n'est pas gardé, par mesure, sans aucune valeur", () => {
    const parsed = parse(
      metric("lean_body_mass", "st", [{ date: "2026-12-03 07:10:00 +0100", qty: 9.123 }]),
      metric("body_fat_percentage", "%", [
        { date: "2026-12-03 07:10:00 +0100", qty: 0.184 },
        { date: "hier", qty: 18 },
      ]),
      metric("Blood Glucose", "mg/dL", [
        { date: "2026-12-03 08:00:00 +0100", qty: 95.5 },
        { date: "2026-12-03 12:00:00 +0100", qty: 101.5 },
      ]),
      metric("step_count", "count", [{ date: "illisible", qty: 12 }]),
    );
    expect(parsed.ignoredDetails).toEqual([
      { name: "lean_body_mass", reason: "unknown_unit", unit: "st", count: 1 },
      { name: "body_fat_percentage", reason: "unreadable", unit: "%", count: 2 },
      { name: "blood_glucose", reason: "unknown_metric", unit: "mg/dL", count: 2 },
      { name: "step_count", reason: "unreadable", unit: "count", count: 1 },
    ]);
    expect(parsed.ignored).toBe(6);
    const text = parsed.ignoredDetails.map(describeIgnored).join(" | ");
    expect(text).toContain("« lean body mass » : unité « st » inconnue pour cette mesure (1)");
    expect(text).toContain("« blood glucose » : mesure que SYLAS ne suit pas (2)");
    for (const value of ["9.123", "0.184", "95.5", "101.5"]) expect(JSON.stringify(parsed.ignoredDetails)).not.toContain(value);
  });

  it("borne le détail d'un envoi rempli de mesures inconnues", () => {
    const many = Array.from({ length: 80 }, (_, i) => metric(`inconnue_${i}`, "count", [{ date: "2026-12-03 08:00:00 +0100", qty: 1 }]));
    const parsed = parse(...many);
    expect(parsed.ignored).toBe(80);
    expect(parsed.ignoredDetails).toHaveLength(30);
  });

  it("compare les pas sans le total d'aujourd'hui, encore partiel", () => {
    const day = (d: number) => `2026-12-${String(d).padStart(2, "0")}`;
    // Du 10 au 16 : 8 000 pas par jour ; du 17 au 22 : 10 000 ; aujourd'hui (le 23), 500 pas à 8 h du matin.
    const points = [
      ...[10, 11, 12, 13, 14, 15, 16].map((d) => ({ day: day(d), value: 8000 })),
      ...[17, 18, 19, 20, 21, 22].map((d) => ({ day: day(d), value: 10000 })),
      { day: day(23), value: 500 },
    ];
    const compared = compareFullDays(points, day(10), day(17), day(23), day(23))!;
    expect(compared.current).toEqual({ mean: 10000, days: 6 });
    expect(compared.previous).toEqual({ mean: 8000, days: 7 });
    // Avec la journée en cours, la moyenne serait tirée vers le bas à tort.
    expect(comparePeriods(points, day(10), day(17), day(23))!.current.mean).toBeLessThan(9000);
    // Deux jours complets seulement : pas de comparaison.
    expect(compareFullDays(points, day(14), day(21), day(23), day(23))).toBeNull();
  });
});
