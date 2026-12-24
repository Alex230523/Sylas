import { describe, expect, it } from "vitest";
import { isObservationKind } from "@/domains/health/catalog";
import { COMPAT_CHECKED_ON, DEVICE_COMPAT } from "@/domains/health/device-compat";
import { DEVICE_CATEGORIES } from "@/domains/health/device-format";
import { isLocalDate } from "@/lib/time";

/** Fiches de compatibilité (lot B) : chaque affirmation a sa source, sa date, et rien n'est dit « testé ». */
describe("fiches de compatibilité des appareils", () => {
  it("chaque fiche a une date de relevé, des sources en https et des sortes du catalogue", () => {
    expect(isLocalDate(COMPAT_CHECKED_ON)).toBe(true);
    expect(new Set(DEVICE_COMPAT.map((c) => c.id)).size).toBe(DEVICE_COMPAT.length);
    for (const c of DEVICE_COMPAT) {
      expect(c.checkedOn).toBe(COMPAT_CHECKED_ON);
      expect(c.category in DEVICE_CATEGORIES).toBe(true);
      expect(c.sources.length).toBeGreaterThan(0);
      for (const s of c.sources) expect(s.url.startsWith("https://")).toBe(true);
      for (const k of c.viaAppleHealth.kinds) expect(isObservationKind(k)).toBe(true);
      expect(c.staysInApp.length).toBeGreaterThan(10);
      expect(c.recurringCost.length).toBeGreaterThan(10);
    }
  });

  it("ne liste aucune mesure quand rien n'a pu être vérifié, et ne prétend jamais à un essai", () => {
    for (const c of DEVICE_COMPAT) {
      if (c.viaAppleHealth.evidence === "unverified") expect(c.viaAppleHealth.kinds).toEqual([]);
      const text = JSON.stringify(c).toLowerCase();
      for (const word of ["testé avec sylas", "précision dexa", "99 %"]) expect(text).not.toContain(word);
    }
  });
});
