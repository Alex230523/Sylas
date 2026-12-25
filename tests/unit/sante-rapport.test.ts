import { describe, expect, it } from "vitest";
import type { Observation } from "@/domains/health/observations";
import { buildReport, reportChecks, reportLine, reportToCsv } from "@/domains/health/report";

/** Rapport de suivi (ADR 0061) : fonctions pures, données fictives. */
const bounds = { previousFrom: "2026-12-10", from: "2026-12-17", to: "2026-12-23", periodDays: 7 };
const obs = (over: Partial<Observation>): Observation => ({
  id: crypto.randomUUID(),
  kind: "body_fat_pct",
  measuredAt: new Date(`${over.day ?? "2026-12-20"}T06:00:00Z`),
  day: "2026-12-20",
  source: "apple_health",
  segment: "",
  sessionId: null,
  value: 18,
  unit: "%",
  nature: "estimated",
  origin: "Balance Exemple",
  ...over,
});

describe("rapport de suivi", () => {
  it("moyenne des jours mesurés, sans compter les jours vides, et écart seulement avec assez de jours", () => {
    const line = reportLine(
      { key: "hrv", label: "VFC", unit: "ms", mode: "mean" },
      [
        { day: "2026-12-10", value: 40 },
        { day: "2026-12-12", value: 44 },
        { day: "2026-12-15", value: 42 },
        { day: "2026-12-17", value: 50 },
        { day: "2026-12-20", value: 52 },
        { day: "2026-12-23", value: 54 },
        // Hors des deux périodes : ignoré.
        { day: "2026-12-01", value: 5 },
      ],
      bounds,
    );
    expect(line).toMatchObject({
      measuredDays: 3,
      periodDays: 7,
      value: 52,
      min: 50,
      max: 54,
      firstDay: "2026-12-17",
      lastDay: "2026-12-23",
    });
    expect(line.previous).toEqual({ value: 42, measuredDays: 3 });
    expect(line.delta).toBe(10);

    const thin = reportLine(
      { key: "hrv", label: "VFC", unit: "ms", mode: "mean" },
      [
        { day: "2026-12-11", value: 40 },
        { day: "2026-12-20", value: 52 },
      ],
      bounds,
    );
    // Un jour de chaque côté : les valeurs sont données, pas l'écart.
    expect(thin.value).toBe(52);
    expect(thin.previous).toEqual({ value: 40, measuredDays: 1 });
    expect(thin.delta).toBeNull();

    const empty = reportLine({ key: "hrv", label: "VFC", unit: "ms", mode: "mean" }, [], bounds);
    expect(empty).toMatchObject({ measuredDays: 0, value: null, min: null, max: null, previous: null, delta: null });
  });

  it("dernière valeur pour le poids : une valeur de chaque côté suffit", () => {
    const line = reportLine(
      { key: "weight", label: "Poids", unit: "kg", mode: "last" },
      [
        { day: "2026-12-12", value: 73 },
        { day: "2026-12-18", value: 72.6 },
        { day: "2026-12-22", value: 72.2 },
      ],
      bounds,
    );
    expect(line).toMatchObject({ value: 72.2, measuredDays: 2, delta: -0.8 });
  });

  it("signale deux provenances et une masse maigre impossible, sans rien corriger", () => {
    const session = crypto.randomUUID();
    const checks = reportChecks(
      [
        obs({ day: "2026-12-18", origin: "Balance Exemple" }),
        obs({ day: "2026-12-21", origin: "Autre Balance" }),
        obs({ kind: "weight", value: 70, unit: "kg", nature: "measured", sessionId: session }),
        obs({ kind: "lean_mass", value: 71, unit: "kg", sessionId: session }),
        // Hors période : n'entre pas dans les constats.
        obs({ day: "2026-11-01", origin: "Vieille Balance" }),
      ],
      "2026-12-17",
      "2026-12-23",
    );
    expect(checks).toHaveLength(2);
    expect(checks[0]).toContain("2 provenances");
    expect(checks[0]).not.toContain("Vieille Balance");
    expect(checks[1]).toContain("masse maigre égale ou dépasse le poids");
    expect(reportChecks([obs({})], "2026-12-17", "2026-12-23")).toEqual([]);
  });

  it("assemble les mesures du jour, les observations et les tensions, puis sort un CSV sûr", () => {
    const report = buildReport("semaine", "2026-12-23", new Map([["sleep", [{ day: "2026-12-20", value: 7.25 }]]]), [
      obs({ day: "2026-12-20", value: 18.4 }),
      obs({ day: "2026-12-12", value: 19 }),
      obs({
        kind: "blood_pressure",
        day: "2026-12-21",
        value: { systolic: 124, diastolic: 79 },
        unit: "mmHg",
        nature: "measured",
        source: "manual",
        origin: null,
      }),
      // Une provenance qui ressemble à une formule de tableur.
      obs({ kind: "spo2", day: "2026-12-22", value: 97, nature: "measured", origin: '=HYPERLINK("http://example.test")' }),
    ]);
    expect(report).toMatchObject({ from: "2026-12-17", to: "2026-12-23", previousFrom: "2026-12-10" });
    expect(report.lines.map((l) => l.key)).toEqual(["sleep", "body_fat_pct", "spo2"]);
    const fat = report.lines.find((l) => l.key === "body_fat_pct")!;
    expect(fat).toMatchObject({ value: 18.4, delta: -0.6, nature: "estimation", origins: ["Apple Santé · Balance Exemple"] });
    expect(report.pressures).toEqual([{ at: new Date("2026-12-21T06:00:00Z"), systolic: 124, diastolic: 79, origin: "Saisie" }]);

    const csv = reportToCsv(report);
    expect(csv.startsWith("\uFEFFMesure;Unité;")).toBe(true);
    expect(csv).toContain("Graisse corporelle;%;estimation;18,4;dernière;1;7");
    expect(csv).toContain("Tension;mmHg;mesure;124/79;prise");
    // La provenance commence par « Apple Santé » : jamais une cellule qui s'exécute.
    for (const row of csv.split("\r\n")) for (const c of row.split(";")) expect(/^[=+@]/.test(c.replace(/^"/, ""))).toBe(false);
  });

  it("neutralise une cellule qui commencerait par un signe de formule", () => {
    const report = buildReport("semaine", "2026-12-23", new Map(), [obs({ day: "2026-12-20", value: 18 })]);
    report.lines[0]!.label = "=1+1";
    expect(reportToCsv(report)).toContain("\r\n'=1+1;");
  });

  it("reprend la fréquence cardiaque comme une moyenne du jour (ADR 0062)", () => {
    const days = ["2026-12-19", "2026-12-20", "2026-12-21"].map((day, i) => ({ day, value: 64 + i }));
    const report = buildReport("semaine", "2026-12-23", new Map([["heart_rate", days]]), []);
    expect(report.lines).toHaveLength(1);
    expect(report.lines[0]).toMatchObject({
      key: "heart_rate",
      label: "Fréquence cardiaque (moyenne du jour)",
      unit: "bpm",
      mode: "mean",
      value: 65,
      min: 64,
      max: 66,
      measuredDays: 3,
    });
  });
});
