import { describe, expect, it } from "vitest";
import { distinctSport, sportSummary } from "@/domains/travel/sport-totals";
import { sportTotals, tripSources, type TripSourceFacts, type TripWorkout } from "@/domains/travel/trip-sources";

/** Sources d'un voyage et sport pendant le voyage, lot 16. Pur, données fictives. */
const workout = (id: string, day: string, extra: Partial<TripWorkout> = {}): TripWorkout => ({
  id,
  day,
  sport: "running",
  title: "Sortie fictive",
  durationSeconds: null,
  distanceM: null,
  elevationGainM: null,
  indoor: null,
  hasTrack: false,
  ...extra,
});
const facts = (extra: Partial<TripSourceFacts> = {}): TripSourceFacts => ({
  imported: false,
  immich: { connected: true, enabled: true },
  photos: 0,
  modules: { finances: true, sport: true, crm: true, hallOfFame: true, mails: true },
  tickets: 0,
  mailTickets: 0,
  linkedExpenses: 0,
  suggestedExpenses: 0,
  workouts: 0,
  companions: 0,
  ...extra,
});
const state = (list: ReturnType<typeof tripSources>, id: string) => list.find((s) => s.id === id)!;

describe("sport pendant le voyage : totaux", () => {
  it("additionne ce qui est connu et compte les jours distincts", () => {
    expect(
      sportTotals([
        workout("a", "2025-09-15", { durationSeconds: 3600, distanceM: 10_000, elevationGainM: 120, indoor: false }),
        workout("b", "2025-09-15", { durationSeconds: 1800, indoor: true }),
        workout("c", "2025-09-17", { distanceM: 5_500, hasTrack: true }),
      ]),
    ).toEqual({ count: 3, days: 2, durationSeconds: 5400, distanceM: 15_500, elevationGainM: 120, outdoor: 2 });
  });

  it("aucune séance : des zéros", () => {
    expect(sportTotals([])).toEqual({ count: 0, days: 0, durationSeconds: 0, distanceM: 0, elevationGainM: 0, outdoor: 0 });
  });
});

describe("sport de plusieurs voyages", () => {
  const part = (id: string, day: string, extra: Partial<{ durationSeconds: number; distanceM: number; elevationGainM: number }> = {}) => ({
    id,
    day,
    durationSeconds: null,
    distanceM: null,
    elevationGainM: null,
    ...extra,
  });

  it("une séance faite pendant deux voyages qui se chevauchent ne compte qu'une fois", () => {
    expect(
      distinctSport([
        [part("a", "2025-09-15", { durationSeconds: 3600, distanceM: 10_000 }), part("b", "2025-09-16", { distanceM: 2_000 })],
        [part("b", "2025-09-16", { distanceM: 2_000 }), part("c", "2025-09-16", { elevationGainM: 80 })],
      ]),
    ).toEqual({ count: 3, days: 2, durationSeconds: 3600, distanceM: 12_000, elevationGainM: 80 });
    expect(distinctSport([])).toEqual({ count: 0, days: 0, durationSeconds: 0, distanceM: 0, elevationGainM: 0 });
  });

  it("le résumé n'écrit que les grandeurs connues", () => {
    const plain = (text: string) => text.replace(/\s/g, " ");
    expect(plain(sportSummary({ count: 1, days: 1, durationSeconds: 0, distanceM: 0, elevationGainM: 0 }))).toBe("1 séance sur 1 jour");
    expect(plain(sportSummary({ count: 3, days: 2, durationSeconds: 9000, distanceM: 12_400, elevationGainM: 350 }))).toBe(
      "3 séances sur 2 jours · 2 h 30 · 12,4 km · 350 m de dénivelé",
    );
  });
});

describe("sources d'un voyage", () => {
  it("toujours les sept sources, dans le même ordre", () => {
    expect(tripSources(facts()).map((s) => s.id)).toEqual(["pin_traveler", "immich", "tickets", "finances", "sport", "contacts", "mail"]);
  });

  it("tout branché, rien pour ce voyage : disponibles, aucune « utilisée »", () => {
    const list = tripSources(facts());
    expect(list.map((s) => s.state)).toEqual(["ready", "ready", "ready", "ready", "ready", "ready", "ready"]);
  });

  it("ce qui a servi est dit, avec les nombres et leur accord", () => {
    const list = tripSources(
      facts({
        imported: true,
        photos: 12,
        tickets: 2,
        mailTickets: 1,
        linkedExpenses: 1,
        suggestedExpenses: 3,
        workouts: 4,
        companions: 1,
      }),
    );
    expect(list.every((s) => s.state === "used")).toBe(true);
    expect(state(list, "immich").detail).toContain("12 photos rattachées");
    expect(state(list, "tickets").detail).toContain("2 billets rangés");
    expect(state(list, "finances").detail).toContain("1 dépense reliée par toi, 3 à relier ?");
    expect(state(list, "sport").detail).toContain("4 séances");
    expect(state(list, "contacts").detail).toContain("1 accompagnant noté");
    expect(state(list, "mail").detail).toContain("1 billet venu d'un mail");
    // Une source qui a servi n'a rien à régler.
    expect(list.filter((s) => s.href).map((s) => s.id)).toEqual([]);
  });

  it("Immich pas branché ou suspendu : dit lequel, avec le lien vers son réglage", () => {
    expect(state(tripSources(facts({ immich: { connected: false, enabled: false }, photos: 5 })), "immich")).toMatchObject({
      state: "missing",
      href: "/reglages/photos",
    });
    expect(state(tripSources(facts({ immich: { connected: true, enabled: false } })), "immich")).toMatchObject({
      state: "off",
      href: "/reglages/photos",
    });
  });

  it("un module éteint est dit éteint, même s'il reste des données", () => {
    const list = tripSources(
      facts({
        modules: { finances: false, sport: false, crm: false, hallOfFame: false, mails: true },
        tickets: 3,
        linkedExpenses: 2,
        workouts: null,
        companions: 2,
      }),
    );
    for (const id of ["tickets", "finances", "sport", "contacts", "mail"])
      expect(state(list, id)).toMatchObject({ state: "off", href: "/reglages/modules" });
    expect(state(list, "sport").detail).toContain("aucune séance n'est lue");
  });

  it("des dépenses à relier sans aucune reliée : la source reste « disponible » et le dit", () => {
    expect(state(tripSources(facts({ suggestedExpenses: 2 })), "finances")).toMatchObject({
      state: "ready",
      detail: "Aucune dépense reliée ; 2 dépenses faites pendant le voyage, à relier ?",
    });
  });

  it("avant le départ, le sport n'a rien à rapprocher", () => {
    expect(state(tripSources(facts({ workouts: null })), "sport")).toMatchObject({
      state: "ready",
      detail: "Rien à rapprocher avant le départ.",
    });
  });
});
