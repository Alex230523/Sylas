import { describe, expect, it } from "vitest";
import type { StravaActivity } from "@/domains/sport/strava";
import { isStravaRun, leavingSoon, unkeptActivities } from "@/domains/sport/strava-kept";

/** « Vue chez Strava, pas encore gardée » : une comparaison à l'affichage, rien n'est copié. Données fictives. */
const now = new Date("2026-12-29T12:00:00Z");
const activity = (id: string, startedAt: string): StravaActivity => ({
  id,
  name: `Sortie ${id}`,
  sportType: "Run",
  startedAt: new Date(startedAt),
  distanceM: 8200,
  movingSeconds: 2700,
  elevationGainM: null,
  kudos: null,
  achievements: null,
  gearId: null,
});

describe("courses vues chez Strava", () => {
  it("gardée si une séance commence à 15 minutes près, sinon à garder", () => {
    const list = [activity("a", "2026-12-27T08:00:00Z"), activity("b", "2026-12-28T08:00:00Z")];
    const kept = [new Date("2026-12-27T08:10:00Z"), new Date("2026-12-28T08:20:00Z")];
    expect(unkeptActivities(list, kept, now).map((a) => a.id)).toEqual(["b"]);
  });

  it("dit combien de jours il reste avant la limite des 7 jours", () => {
    const left = (startedAt: string) => unkeptActivities([activity("a", startedAt)], [], now)[0]!.daysLeft;
    expect(left("2026-12-28T08:00:00Z")).toBe(5);
    expect(left("2026-12-23T08:00:00Z")).toBe(0);
    expect(left("2026-12-20T08:00:00Z")).toBe(0);
  });

  it("reconnaît les courses, pas le vélo", () => {
    expect(["Run", "TrailRun", "VirtualRun"].every(isStravaRun)).toBe(true);
    expect(isStravaRun("Ride")).toBe(false);
  });

  it("rappel de la veille : seulement les courses qui ne seront plus visibles dans les 30 heures", () => {
    // À midi le 29 : une course du 23 à 8 h part le 30 à 8 h (20 h restantes), une du 24 à 8 h le 31 (44 h).
    const list = [activity("part", "2026-12-23T08:00:00Z"), activity("reste", "2026-12-24T08:00:00Z")];
    expect(leavingSoon(list, now).map((a) => a.id)).toEqual(["part"]);
    // Juste à la limite : 30 heures restantes, elle est rappelée ; une minute de plus, pas encore.
    expect(leavingSoon([activity("limite", "2026-12-23T18:00:00Z")], now)).toHaveLength(1);
    expect(leavingSoon([activity("apres", "2026-12-23T18:01:00Z")], now)).toHaveLength(0);
  });
});
