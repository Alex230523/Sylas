import { describe, expect, it } from "vitest";
import { AMBIENT_CLASSES, bucketOf, isAmbientClass, numericState } from "@/domains/home/sensor-history";
import { keepEntity, SENSOR_CLASSES } from "@/domains/home/format";

/** Historique des capteurs d'ambiance (ADR 0059) : ce qui se relève et ce qui ne se relève jamais. */
describe("historique des capteurs de la maison", () => {
  it("ne lit qu'un nombre : un capteur indisponible ne donne ni zéro ni texte", () => {
    expect(numericState("21.4")).toBe(21.4);
    expect(numericState("-3")).toBe(-3);
    expect(numericState(" 612 ")).toBe(612);
    for (const state of ["unavailable", "unknown", "", "on", "21,4", "NaN", "Infinity", "1e12", "12abc"])
      expect(numericState(state)).toBeNull();
  });

  it("range un relevé dans sa tranche de 5 minutes", () => {
    expect(bucketOf(new Date("2026-12-03T07:13:45Z")).toISOString()).toBe("2026-12-03T07:10:00.000Z");
    expect(bucketOf(new Date("2026-12-03T07:15:00Z")).toISOString()).toBe("2026-12-03T07:15:00.000Z");
  });

  it("ne suit que l'ambiance d'une pièce : jamais une présence, une position, une image ou une ouverture", () => {
    for (const cls of ["motion", "occupancy", "door", "window", "battery", "power", "energy", undefined])
      expect(isAmbientClass(cls)).toBe(false);
    for (const cls of ["temperature", "humidity", "carbon_dioxide", "pm25", "pm10"]) expect(isAmbientClass(cls)).toBe(true);
    // Toute classe suivie est aussi gardée dans la copie de la maison, sinon elle ne pourrait pas être choisie.
    for (const cls of Object.keys(AMBIENT_CLASSES)) expect(SENSOR_CLASSES as readonly string[]).toContain(cls);
    expect(keepEntity({ entity_id: "person.alex", state: "home" })).toBe(false);
    expect(keepEntity({ entity_id: "camera.salon", state: "idle" })).toBe(false);
    expect(keepEntity({ entity_id: "device_tracker.telephone", state: "home" })).toBe(false);
  });
});
