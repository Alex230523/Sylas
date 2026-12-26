import { describe, expect, it } from "vitest";
import { compareWithCalendar, wishCalendarLabel, wishWindow } from "@/domains/travel/wish-calendar";

/** Un souhait comparé à l'agenda : la période visée, les jours pris, la plus longue suite libre. Dates fictives. */
const none = { trips: [], events: [] };

describe("période visée par un souhait", () => {
  it("la saison de l'année dite, ou l'année entière ; rien sans année", () => {
    expect(wishWindow({ season: "summer", year: 2027 })).toEqual({ from: "2027-06-01", to: "2027-08-31" });
    expect(wishWindow({ season: "spring", year: 2027 })).toEqual({ from: "2027-03-01", to: "2027-05-31" });
    expect(wishWindow({ season: "autumn", year: 2027 })).toEqual({ from: "2027-09-01", to: "2027-11-30" });
    expect(wishWindow({ season: null, year: 2027 })).toEqual({ from: "2027-01-01", to: "2027-12-31" });
    expect(wishWindow({ season: "summer", year: null })).toBeNull();
    expect(wishWindow({ season: null, year: null })).toBeNull();
  });

  it("l'hiver d'une année commence en décembre de la précédente, et connaît le 29 février", () => {
    expect(wishWindow({ season: "winter", year: 2027 })).toEqual({ from: "2026-12-01", to: "2027-02-28" });
    expect(wishWindow({ season: "winter", year: 2028 })).toEqual({ from: "2027-12-01", to: "2028-02-29" });
  });
});

describe("comparaison avec l'agenda", () => {
  const summer = { season: "summer" as const, year: 2027, days: 10 };

  it("sans année : rien à comparer, un tiret", () => {
    const result = compareWithCalendar({ season: "summer", year: null, days: 10 }, "2026-12-26", none);
    expect(result).toEqual({ state: "none" });
    expect(wishCalendarLabel(result)).toBeNull();
  });

  it("période entièrement passée", () => {
    const result = compareWithCalendar({ season: "summer", year: 2026, days: 10 }, "2026-12-26", none);
    expect(result.state).toBe("past");
    expect(wishCalendarLabel(result)).toBe("période passée");
  });

  it("rien de pris : toute la période est libre", () => {
    const result = compareWithCalendar(summer, "2026-12-26", none);
    expect(result).toMatchObject({
      state: "open",
      days: 92,
      takenDays: 0,
      tripDays: 0,
      eventDays: 0,
      free: { from: "2027-06-01", to: "2027-08-31", days: 92 },
      fits: true,
    });
    expect(wishCalendarLabel(result)).toBe("tient · 92 j libres d'affilée");
  });

  it("jours pris comptés une fois, coupés aux bords de la période ; la plus longue suite libre, la première à égalité", () => {
    const result = compareWithCalendar(summer, "2026-12-26", {
      // Un voyage qui déborde avant juin, un autre en août.
      trips: [
        { from: "2027-05-20", to: "2027-06-10" },
        { from: "2027-08-01", to: "2027-08-31" },
      ],
      // Un événement qui recouvre en partie le premier voyage, un autre en juillet.
      events: [
        { from: "2027-06-08", to: "2027-06-12" },
        { from: "2027-07-07", to: "2027-07-08" },
      ],
    });
    expect(result).toMatchObject({
      takenDays: 12 + 2 + 31,
      tripDays: 10 + 31,
      eventDays: 5 + 2,
      // Du 13 juin au 6 juillet : 24 jours ; du 9 au 31 juillet : 23.
      free: { from: "2027-06-13", to: "2027-07-06", days: 24 },
      fits: true,
    });
  });

  it("ne tient pas quand la plus longue suite est trop courte ; aucun jour libre quand tout est pris", () => {
    const tight = compareWithCalendar({ season: "summer", year: 2027, days: 30 }, "2026-12-26", {
      trips: [{ from: "2027-06-20", to: "2027-08-15" }],
      events: [],
    });
    expect(tight).toMatchObject({ free: { from: "2027-06-01", to: "2027-06-19", days: 19 }, fits: false });
    expect(wishCalendarLabel(tight)).toBe("ne tient pas · 19 j libres d'affilée");
    const full = compareWithCalendar(summer, "2026-12-26", { trips: [{ from: "2027-01-01", to: "2027-12-31" }], events: [] });
    expect(full).toMatchObject({ takenDays: 92, free: null, fits: false });
    expect(wishCalendarLabel(full)).toBe("ne tient pas · aucun jour libre");
  });

  it("une période commencée ne compte qu'à partir d'aujourd'hui", () => {
    const result = compareWithCalendar(summer, "2027-08-22", none);
    expect(result).toMatchObject({ window: { from: "2027-08-22", to: "2027-08-31" }, days: 10, fits: true });
    expect(compareWithCalendar(summer, "2027-08-23", none)).toMatchObject({ days: 9, fits: false });
  });

  it("sans durée voulue : la suite libre, sans verdict ; agenda non lu : dit comme tel", () => {
    const result = compareWithCalendar({ season: null, year: 2027, days: null }, "2026-12-26", {
      trips: [{ from: "2027-07-01", to: "2027-07-01" }],
      events: null,
    });
    expect(result).toMatchObject({ fits: null, eventDays: null, tripDays: 1, free: { from: "2027-07-02", to: "2027-12-31", days: 183 } });
    expect(wishCalendarLabel(result)).toBe("183 j libres d'affilée");
    expect(wishCalendarLabel(compareWithCalendar({ season: null, year: 2027, days: null }, "2027-12-31", none))).toBe(
      "1 j libre d'affilée",
    );
  });

  it("une plage à l'envers est ignorée", () => {
    expect(compareWithCalendar(summer, "2026-12-26", { trips: [{ from: "2027-07-10", to: "2027-07-01" }], events: [] })).toMatchObject({
      takenDays: 0,
    });
  });
});
