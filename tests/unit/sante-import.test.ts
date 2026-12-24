import { describe, expect, it } from "vitest";
import {
  describeColumns,
  importMappingSchema,
  parseCsv,
  parseDateCell,
  parseNumber,
  planImport,
} from "@/domains/health/file-import-format";

/** Import d'un fichier de mesures (lot B) : fonctions pures, fichier fictif. */
const CSV = [
  "Date;Heure;Poids (kg);Graisse;Muscle;SYS;DIA;Remarque",
  '03/12/2026;07:10;"72,4";18,4;55,2;124;79;"après le sport; fatigué"',
  "04/12/2026;;72,1;;55,0;;;",
  "05/12/2026;07:05;abc;0,18;55,1;120;;",
  "pas une date;07:00;72;18;55;120;80;",
  "",
].join("\r\n");
const NOW = new Date("2026-12-24T12:00:00Z");
const mapping = (over: Record<string, unknown> = {}) =>
  importMappingSchema.parse({
    dateColumn: 0,
    dateFormat: "dmy",
    timeColumn: 1,
    columns: [
      { index: 2, kind: "weight", unit: "kg" },
      { index: 3, kind: "body_fat_pct", unit: "%" },
      { index: 4, kind: "muscle_mass", unit: "kg" },
    ],
    pressure: { systolic: 5, diastolic: 6, unit: "mmHg" },
    origin: " Balance Exemple ",
    ...over,
  });

describe("import d'un fichier de mesures", () => {
  it("lit un CSV : séparateur deviné, guillemets, BOM, lignes vides", () => {
    const table = parseCsv(`\uFEFF${CSV}`);
    expect(table.delimiter).toBe(";");
    expect(table.headers).toEqual(["Date", "Heure", "Poids (kg)", "Graisse", "Muscle", "SYS", "DIA", "Remarque"]);
    expect(table.rows).toHaveLength(4);
    expect(table.rows[0]![7]).toBe("après le sport; fatigué");
    expect(parseCsv("a,b\n1,2").delimiter).toBe(",");
    expect(() => parseCsv("Date;Poids")).toThrow(/vide/);
    expect(() => parseCsv(`a\n${"1\n".repeat(20_001)}`)).toThrow(/trop de lignes/);
    expect(() => parseCsv("x".repeat(1_000_001))).toThrow(/trop grand/);
  });

  it("décrit les colonnes sans montrer une seule valeur", () => {
    const columns = describeColumns(parseCsv(CSV));
    expect(columns.map((c) => [c.header, c.shape, c.filled])).toEqual([
      ["Date", "text", 4],
      ["Heure", "text", 3],
      ["Poids (kg)", "text", 4],
      ["Graisse", "number", 3],
      ["Muscle", "number", 4],
      ["SYS", "number", 3],
      ["DIA", "number", 2],
      ["Remarque", "text", 1],
    ]);
    for (const value of ["72,4", "18,4", "124", "fatigué"]) expect(JSON.stringify(columns)).not.toContain(value);
  });

  it("lit nombres et dates sans rien deviner", () => {
    expect(parseNumber("72,4")).toBe(72.4);
    expect(parseNumber("1 234.5")).toBe(1234.5);
    for (const bad of ["72 kg", "", "1,234.5", "abc", "1e3"]) expect(parseNumber(bad)).toBeNull();
    expect(parseDateCell("2026-12-03 07:10:00", "iso")).toEqual({ day: "2026-12-03", time: "07:10" });
    expect(parseDateCell("2026-12-03", "iso")).toEqual({ day: "2026-12-03", time: null });
    expect(parseDateCell("3/12/2026 7:05", "dmy")).toEqual({ day: "2026-12-03", time: "07:05" });
    // La même cellule lue « mois d'abord » donne un autre jour : c'est Alex qui dit le format.
    expect(parseDateCell("03/12/2026", "mdy")).toEqual({ day: "2026-03-12", time: null });
    expect(parseDateCell("31/02/2026", "dmy")).toBeNull();
    expect(parseDateCell("03/12/2026", "iso")).toBeNull();
    expect(parseDateCell("2026-12-03 25:00", "iso")).toBeNull();
  });

  it("prépare l'import : ce qui est lisible, ce qui est vide, ce qui est écarté et pourquoi", () => {
    const plan = planImport(parseCsv(CSV), mapping(), NOW);
    expect(plan.rows).toBe(4);
    // 3 décembre : poids, graisse, muscle, tension. 5 décembre : muscle seulement.
    expect(plan.observations.map((o) => [o.kind, o.measuredAt.toISOString(), o.value])).toEqual([
      ["blood_pressure", "2026-12-03T06:10:00.000Z", { systolic: 124, diastolic: 79 }],
      ["body_fat_pct", "2026-12-03T06:10:00.000Z", 18.4],
      ["muscle_mass", "2026-12-03T06:10:00.000Z", 55.2],
      ["weight", "2026-12-03T06:10:00.000Z", 72.4],
      ["muscle_mass", "2026-12-05T06:05:00.000Z", 55.1],
    ]);
    // 4 décembre sans heure ; « pas une date » ; le 5 : poids « abc », graisse en fraction, tension sans diastolique.
    expect(plan.ignored).toEqual({ date: 1, no_time: 1, future: 0, value: 3 });
    expect(plan.empty).toBe(0);
  });

  it("garde une ligne sans heure seulement si Alex donne l'heure à utiliser", () => {
    const plan = planImport(parseCsv(CSV), mapping({ defaultTime: "08:00" }), NOW);
    expect(plan.ignored.no_time).toBe(0);
    expect(plan.observations.filter((o) => o.measuredAt.toISOString() === "2026-12-04T07:00:00.000Z").map((o) => o.kind)).toEqual([
      "muscle_mass",
      "weight",
    ]);
    // Graisse et tension vides ce jour-là : ni importées, ni une erreur.
    expect(plan.empty).toBe(2);
  });

  it("convertit les livres, écarte une date à venir, garde la dernière de deux lignes identiques", () => {
    const table = parseCsv("date,poids\n2026-12-03 07:00,160\n2026-12-03 07:00,161\n2027-06-01 07:00,160");
    const plan = planImport(
      table,
      importMappingSchema.parse({ dateColumn: 0, dateFormat: "iso", columns: [{ index: 1, kind: "weight", unit: "lb" }] }),
      NOW,
    );
    expect(plan.observations.map((o) => o.value)).toEqual([73.03]);
    expect(plan.ignored.future).toBe(1);
  });

  it("refuse une correspondance incomplète ou incohérente", () => {
    const bad = (over: Record<string, unknown>) =>
      importMappingSchema.safeParse({ dateColumn: 0, dateFormat: "iso", columns: [], ...over }).success;
    expect(bad({})).toBe(false);
    expect(bad({ columns: [{ index: 1, kind: "weight", unit: "stone" }] })).toBe(false);
    expect(bad({ columns: [{ index: 1, kind: "weight", unit: "%" }] })).toBe(false);
    expect(
      bad({
        columns: [
          { index: 1, kind: "weight", unit: "kg" },
          { index: 2, kind: "weight", unit: "kg" },
        ],
      }),
    ).toBe(false);
    expect(bad({ columns: [{ index: 1, kind: "blood_pressure", unit: "mmHg" }] })).toBe(false);
    expect(bad({ columns: [{ index: 1, kind: "weight", unit: "kg" }], defaultTime: "25:00" })).toBe(false);
    expect(bad({ pressure: { systolic: 1, diastolic: 2, unit: "mmHg" } })).toBe(true);
    expect(mapping().origin).toBe("Balance Exemple");
  });
});
