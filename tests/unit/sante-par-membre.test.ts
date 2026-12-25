import { describe, expect, it } from "vitest";
import { isLimbKind, isValidValue, limbTable, SEGMENT_LABELS, toCanonical } from "@/domains/health/catalog";
import { importMappingSchema, parseCsv, planImport } from "@/domains/health/file-import-format";

/** Mesures par membre (bras, jambes, tronc), telles qu'une balance à électrodes les exporte. Valeurs fictives. */
describe("mesures par membre", () => {
  const at = (day: string, hour = "07:00") => new Date(`${day}T${hour}:00Z`);
  const obs = (
    kind: "lean_mass" | "body_fat_pct" | "weight",
    segment: "" | "left_arm" | "right_arm" | "trunk",
    day: string,
    value: number,
  ) => ({
    kind,
    segment,
    measuredAt: at(day),
    day,
    value,
  });

  it("donne la dernière valeur de chaque mesure pour chaque membre, sans rien déduire", () => {
    const table = limbTable([
      obs("lean_mass", "left_arm", "2026-12-01", 3.3),
      obs("lean_mass", "left_arm", "2026-12-08", 3.4),
      obs("lean_mass", "trunk", "2026-12-08", 27.1),
      obs("body_fat_pct", "left_arm", "2026-12-01", 14.2),
      // Le corps entier ne remplit aucune case.
      obs("lean_mass", "", "2026-12-08", 59.1),
      obs("weight", "", "2026-12-08", 74),
    ])!;
    expect(table.kinds).toEqual(["body_fat_pct", "lean_mass"]);
    expect(table.rows.map((r) => r.segment)).toEqual(["left_arm", "right_arm", "left_leg", "right_leg", "trunk"]);
    expect(table.rows[0]!.cells).toEqual([
      { value: 14.2, day: "2026-12-01" },
      { value: 3.4, day: "2026-12-08" },
    ]);
    // Bras droit : rien reçu, rien inventé d'après le bras gauche.
    expect(table.rows[1]!.cells).toEqual([null, null]);
    expect(table.rows[4]!.cells).toEqual([null, { value: 27.1, day: "2026-12-08" }]);
  });

  it("ne dit rien sans aucune mesure par membre", () => {
    expect(limbTable([obs("lean_mass", "", "2026-12-08", 59.1)])).toBeNull();
    expect(limbTable([])).toBeNull();
    expect(SEGMENT_LABELS.left_leg).toBe("Jambe gauche");
  });

  it("import : une colonne par membre pour la même mesure ; le poids ou l'IMC par membre sont refusés", () => {
    const base = { dateColumn: 0, dateFormat: "iso" as const };
    const mapping = importMappingSchema.parse({
      ...base,
      columns: [
        { index: 1, kind: "lean_mass", unit: "kg" },
        { index: 2, kind: "lean_mass", unit: "kg", segment: "left_arm" },
        { index: 3, kind: "lean_mass", unit: "kg", segment: "right_arm" },
      ],
    });
    expect(mapping.columns.map((c) => c.segment)).toEqual(["", "left_arm", "right_arm"]);
    const plan = planImport(parseCsv("date,maigre,bras g,bras d\n2026-12-08 07:00,59.1,3.4,\n"), mapping, new Date("2026-12-24T12:00:00Z"));
    expect(plan.observations.map((o) => [o.kind, o.segment, o.value])).toEqual([
      ["lean_mass", "", 59.1],
      ["lean_mass", "left_arm", 3.4],
    ]);
    expect(plan.empty).toBe(1);
    const refused = (columns: unknown[]) => importMappingSchema.safeParse({ ...base, columns }).success;
    // Deux colonnes pour le même membre, un poids « du bras », un membre inconnu.
    expect(
      refused([
        { index: 1, kind: "lean_mass", unit: "kg", segment: "left_arm" },
        { index: 2, kind: "lean_mass", unit: "kg", segment: "left_arm" },
      ]),
    ).toBe(false);
    expect(refused([{ index: 1, kind: "weight", unit: "kg", segment: "left_arm" }])).toBe(false);
    expect(refused([{ index: 1, kind: "lean_mass", unit: "kg", segment: "tete" }])).toBe(false);
    expect(isLimbKind("bmi")).toBe(false);
  });

  it("borne une masse par membre comme un membre, pas comme un corps", () => {
    // 3,4 kg de masse maigre : absurde pour un corps, normal pour un bras.
    expect(isValidValue("lean_mass", 3.4)).toBe(false);
    expect(isValidValue("lean_mass", 3.4, "left_arm")).toBe(true);
    expect(isValidValue("lean_mass", 0.05, "left_arm")).toBe(false);
    expect(isValidValue("lean_mass", 900, "trunk")).toBe(false);
    expect(toCanonical("lean_mass", 7.5, "lb", "left_arm")).toBe(3.4);
    // Un pourcentage garde les mêmes bornes, membre ou non.
    expect(isValidValue("body_fat_pct", 0.5, "left_arm")).toBe(false);
  });
});
