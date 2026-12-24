import { describe, expect, it } from "vitest";
import { agendaHref, agendaRange, parseAgendaView, parseHiddenCalendars, toggleHidden } from "../../src/lib/agenda-view";

describe("vues de l'agenda", () => {
  const today = "2026-12-24"; // un jeudi

  it("retombe sur 7 jours quand la vue demandée n'existe pas", () => {
    expect(parseAgendaView(undefined)).toBe("semaine");
    expect(parseAgendaView("annee")).toBe("semaine");
    expect(parseAgendaView("mois")).toBe("mois");
  });

  it("7 jours : du lundi au dimanche, une semaine avant et après", () => {
    const range = agendaRange("semaine", "2026-12-30", today);
    expect(range.days).toHaveLength(7);
    expect(range.days[0]).toBe("2026-12-28");
    expect(range.days[6]).toBe("2027-01-03");
    expect(range.previous).toBe("2026-12-21");
    expect(range.next).toBe("2027-01-04");
    expect(range.isCurrent).toBe(false);
    expect(agendaRange("semaine", undefined, today).isCurrent).toBe(true);
  });

  it("jour : un seul jour, la veille et le lendemain", () => {
    const range = agendaRange("jour", "2026-12-31", today);
    expect(range.days).toEqual(["2026-12-31"]);
    expect(range.previous).toBe("2026-12-30");
    expect(range.next).toBe("2027-01-01");
    expect(range.current).toBe(today);
  });

  it("mois : des semaines entières, et le passage d'une année à l'autre", () => {
    const december = agendaRange("mois", "2026-12-24", today);
    expect(december.anchor).toBe("2026-12-01");
    // Décembre 2026 commence un mardi et finit un jeudi : cinq semaines, du 30 novembre au 3 janvier.
    expect(december.days[0]).toBe("2026-11-30");
    expect(december.days.at(-1)).toBe("2027-01-03");
    expect(december.days).toHaveLength(35);
    expect(december.previous).toBe("2026-11-01");
    expect(december.next).toBe("2027-01-01");
    expect(december.isCurrent).toBe(true);
    // Février 2027 commence un lundi et dure 28 jours : quatre semaines pile.
    expect(agendaRange("mois", "2027-02-10", today).days).toHaveLength(28);
    // Mai 2027 commence un samedi : six semaines.
    expect(agendaRange("mois", "2027-05-01", today).days).toHaveLength(42);
    expect(agendaRange("mois", "2027-01-15", today).previous).toBe("2026-12-01");
  });

  it("une date invalide retombe sur aujourd'hui", () => {
    expect(agendaRange("jour", "pas-une-date", today).days).toEqual([today]);
    expect(agendaRange("mois", "2026-13-45", today).anchor).toBe("2026-12-01");
  });

  it("le filtre ne garde que les calendriers connus, et se bascule", () => {
    expect(parseHiddenCalendars("b,zz,a", ["a", "b", "c"])).toEqual(["a", "b"]);
    expect(parseHiddenCalendars(undefined, ["a"])).toEqual([]);
    expect(toggleHidden(["a"], "b")).toEqual(["a", "b"]);
    expect(toggleHidden(["a", "b"], "a")).toEqual(["b"]);
  });

  it("les adresses : la semaine en cours reste /agenda, le filtre suit partout", () => {
    expect(agendaHref("semaine", null)).toBe("/agenda");
    expect(agendaHref("semaine", "2026-12-28")).toBe("/agenda?semaine=2026-12-28");
    expect(agendaHref("jour", "2026-12-24")).toBe("/agenda?vue=jour&jour=2026-12-24");
    expect(agendaHref("mois", null, ["a", "b"])).toBe("/agenda?vue=mois&sans=a,b");
  });
});
