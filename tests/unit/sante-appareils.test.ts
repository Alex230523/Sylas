import { describe, expect, it } from "vitest";
import { deviceSchema, deviceStatus, summarizeOrigins } from "@/domains/health/devices";
import type { Observation } from "@/domains/health/observations";

/** Centre des appareils (lot B) : fonctions pures, appareils fictifs. */
const obs = (over: Partial<Observation>): Observation => ({
  id: crypto.randomUUID(),
  kind: "body_fat_pct",
  measuredAt: new Date("2026-12-20T06:00:00Z"),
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

describe("appareils de santé", () => {
  const origins = summarizeOrigins([
    obs({ day: "2026-12-18" }),
    obs({ day: "2026-12-20" }),
    obs({ kind: "weight", value: 72, unit: "kg", nature: "measured", day: "2026-12-20" }),
    obs({ kind: "blood_pressure", value: { systolic: 120, diastolic: 80 }, origin: null, day: "2026-12-22" }),
    obs({ kind: "waist", value: 82, source: "manual", origin: null, day: "2026-12-10" }),
  ]);

  it("résume ce qui est reçu par provenance, la plus récente d'abord, sans aucune valeur", () => {
    expect(origins.map((o) => [o.source, o.origin, o.count, o.lastDay])).toEqual([
      ["apple_health", null, 1, "2026-12-22"],
      ["apple_health", "Balance Exemple", 3, "2026-12-20"],
      ["manual", null, 1, "2026-12-10"],
    ]);
    expect(origins[1]!.kinds).toEqual([
      { kind: "body_fat_pct", label: "Graisse corporelle", count: 2, lastDay: "2026-12-20" },
      { kind: "weight", label: "Poids", count: 1, lastDay: "2026-12-20" },
    ]);
    for (const value of ["18", "72", "120", "82"]) expect(JSON.stringify(origins)).not.toContain(`":${value}`);
  });

  it("ne dit « des mesures reçues » que si des observations portent la provenance de la fiche", () => {
    expect(deviceStatus({ path: "apple_health", origin: "Balance Exemple" }, origins).status).toBe("receiving");
    // Notée « par Apple Santé », mais rien n'est arrivé sous ce nom : pas « branchée ».
    expect(deviceStatus({ path: "apple_health", origin: "Autre Balance" }, origins)).toEqual({ status: "no_data", received: null });
    expect(deviceStatus({ path: "apple_health", origin: null }, origins).status).toBe("no_data");
    expect(deviceStatus({ path: "manual", origin: null }, origins).status).toBe("manual_only");
    expect(deviceStatus({ path: "unverified", origin: null }, origins).status).toBe("unverified");
  });

  it("valide une fiche : nom obligatoire, champs vides rendus nuls, date réelle", () => {
    const parsed = deviceSchema.parse({ alias: " Balance ", category: "scale", path: "unverified", brand: "", renewsOn: "" });
    expect(parsed).toMatchObject({ alias: "Balance", brand: null, model: null, origin: null, renewsOn: null, notes: null });
    expect(deviceSchema.safeParse({ alias: "", category: "scale", path: "manual" }).success).toBe(false);
    expect(deviceSchema.safeParse({ alias: "B", category: "drone", path: "manual" }).success).toBe(false);
    expect(deviceSchema.safeParse({ alias: "B", category: "scale", path: "manual", renewsOn: "2026-02-31" }).success).toBe(false);
  });
});
