import { describe, expect, it } from "vitest";
import {
  conflictSuggestion,
  describeCountdown,
  directionsUrl,
  findConflicts,
  momentGreeting,
  momentOf,
  nextUp,
  projectBubbles,
  weekOverview,
  sportSeries,
  yearAgo,
  type WeekEvent,
} from "@/lib/today";

const ev = (id: string, start: string, end: string, extra: Partial<WeekEvent> = {}): WeekEvent => ({
  id,
  title: id,
  start: new Date(start),
  end: new Date(end),
  allDay: false,
  contextId: null,
  contextColor: null,
  ...extra,
});

describe("moment de la journée", () => {
  it("se lit à l'heure de Bruxelles", () => {
    // 10 h 30 UTC en hiver = 11 h 30 à Bruxelles : encore le matin.
    expect(momentOf(new Date("2026-12-16T10:30:00Z"))).toBe("matin");
    expect(momentOf(new Date("2026-12-16T11:00:00Z"))).toBe("journee");
    expect(momentOf(new Date("2026-12-16T17:00:00Z"))).toBe("soir");
  });
});

describe("prochaine chose", () => {
  const items = [
    { id: "a", title: "Réunion", start: "2026-12-16T09:00:00Z", end: "2026-12-16T10:00:00Z", kind: "event" as const, href: "/a" },
    { id: "b", title: "Appel", start: "2026-12-16T13:00:00Z", end: "2026-12-16T13:30:00Z", kind: "task" as const, href: "/b" },
  ];

  it("préfère ce qui est en cours", () => {
    expect(nextUp(items, new Date("2026-12-16T09:30:00Z"))).toMatchObject({ item: { id: "a" }, ongoing: true });
  });

  it("sinon la suivante, et rien quand la journée est finie", () => {
    expect(nextUp(items, new Date("2026-12-16T11:00:00Z"))).toMatchObject({ item: { id: "b" }, ongoing: false });
    expect(nextUp(items, new Date("2026-12-16T20:00:00Z"))).toBeNull();
  });

  it("compte à rebours en minutes puis en heures", () => {
    const now = new Date("2026-12-16T09:00:00Z");
    expect(describeCountdown(new Date("2026-12-16T09:25:00Z"), now, false)).toBe("dans 25 min");
    expect(describeCountdown(new Date("2026-12-16T11:10:00Z"), now, false)).toBe("dans 2 h 10");
    expect(describeCountdown(new Date("2026-12-16T11:00:00Z"), now, false)).toBe("dans 2 h");
    expect(describeCountdown(new Date("2026-12-16T09:40:00Z"), now, true)).toBe("encore 40 min");
    expect(describeCountdown(now, now, false)).toBe("maintenant");
  });
});

describe("semaine", () => {
  it("repère les rendez-vous qui se chevauchent, pas ceux qui se suivent ni les annulés", () => {
    const pairs = findConflicts([
      ev("A", "2026-12-16T09:00:00Z", "2026-12-16T10:00:00Z"),
      ev("B", "2026-12-16T09:30:00Z", "2026-12-16T11:00:00Z"),
      ev("C", "2026-12-16T11:00:00Z", "2026-12-16T12:00:00Z"),
      ev("D", "2026-12-16T11:15:00Z", "2026-12-16T11:45:00Z", { cancelled: true }),
    ]);
    expect(pairs.map(([a, b]) => `${a.id}-${b.id}`)).toEqual(["A-B"]);
  });

  it("range rendez-vous et échéances par jour, et signale une journée chargée", () => {
    const week = weekOverview(
      "2026-12-14",
      [
        ev("Long", "2026-12-15T08:00:00Z", "2026-12-15T15:00:00Z"),
        ev("Congé", "2026-12-17T00:00:00Z", "2026-12-19T00:00:00Z", { allDay: true }),
      ],
      [{ id: "t", title: "Rendre le dossier", dueOn: "2026-12-18", contextId: null, contextColor: null }],
    );
    expect(week).toHaveLength(7);
    expect(week[1]).toMatchObject({ day: "2026-12-15", busyMinutes: 420, loaded: true });
    expect(week[3]!.events.map((e) => e.id)).toEqual(["Congé"]);
    expect(week[4]!.events.map((e) => e.id)).toEqual(["Congé"]);
    expect(week[4]!.deadlines.map((d) => d.title)).toEqual(["Rendre le dossier"]);
    expect(week[0]!.loaded).toBe(false);
  });
});

describe("bulles des projets", () => {
  const now = new Date("2026-12-16T09:00:00Z");
  const tasks = [
    { contextId: "club", status: "todo", dueOn: "2026-12-15", plannedOn: null },
    { contextId: "club", status: "in_progress", dueOn: null, plannedOn: "2026-12-16" },
    { contextId: "club", status: "todo", dueOn: "2026-12-30", plannedOn: null },
    { contextId: "club", status: "done", dueOn: "2026-12-10", plannedOn: null },
    { contextId: "club", status: "waiting", dueOn: "2026-12-10", plannedOn: null },
    { contextId: "autre", status: "todo", dueOn: "2026-12-16", plannedOn: null },
  ];
  const events = [
    { contextId: "club", start: new Date("2026-12-18T18:00:00Z") },
    { contextId: "club", start: new Date("2026-12-15T18:00:00Z") },
    { contextId: "club", start: new Date("2026-12-22T18:00:00Z") },
    { contextId: "club", start: new Date("2026-12-19T18:00:00Z"), cancelled: true },
  ];

  it("rouge pour aujourd'hui et le retard, jaune pour le reste, bleu pour la semaine à venir", () => {
    expect(projectBubbles("club", tasks, events, "2026-12-16", now, "2026-12-20")).toEqual({ red: 2, yellow: 1, blue: 1, ok: false });
  });

  it("vert quand rien n'attend", () => {
    expect(projectBubbles("vide", tasks, events, "2026-12-16", now, "2026-12-20")).toEqual({ red: 0, yellow: 0, blue: 0, ok: true });
  });
});

describe("il y a un an", () => {
  it("garde ce qui tombe à trois jours près de la même date l'an dernier", () => {
    const entries = [{ on: "2025-12-14" }, { on: "2025-12-20" }, { on: "2024-12-16" }, { on: "2026-12-16" }];
    expect(yearAgo(entries, "2026-12-16")).toEqual([{ on: "2025-12-14" }]);
  });

  it("ramène le 29 février au 28", () => {
    expect(yearAgo([{ on: "2027-02-28" }], "2028-02-29", 0)).toEqual([{ on: "2027-02-28" }]);
  });
});

describe("finitions du cockpit (maquette du 15 décembre)", () => {
  it("le bloc du matin dit bonjour, celui du soir bonsoir, quelle que soit l'heure", () => {
    expect(momentGreeting("matin")).toBe("Bonjour");
    expect(momentGreeting("journee")).toBe("Bonjour");
    expect(momentGreeting("soir")).toBe("Bonsoir");
  });

  it("l'itinéraire ouvre Plans avec le lieu encodé", () => {
    expect(directionsUrl(" Rue de l'Exemple 12, Bruxelles ")).toBe(
      "https://maps.apple.com/?daddr=Rue%20de%20l'Exemple%2012%2C%20Bruxelles",
    );
  });

  it("propose le jour le plus libre pour un conflit à venir, jamais un jour passé ou chargé", () => {
    const week = weekOverview(
      "2026-12-14",
      [
        ev("Démo Prêt", "2026-12-17T14:00:00Z", "2026-12-17T15:00:00Z"),
        ev("Appel comptable", "2026-12-17T14:30:00Z", "2026-12-17T15:00:00Z"),
        ev("Conflit passé A", "2026-12-14T09:00:00Z", "2026-12-14T10:00:00Z"),
        ev("Conflit passé B", "2026-12-14T09:30:00Z", "2026-12-14T10:00:00Z"),
        ev("Atelier", "2026-12-18T09:00:00Z", "2026-12-18T11:00:00Z"),
        ev("Réunion samedi", "2026-12-19T09:00:00Z", "2026-12-19T09:30:00Z"),
        ev("Long dimanche", "2026-12-20T08:00:00Z", "2026-12-20T15:00:00Z"),
      ],
      [],
    );
    expect(conflictSuggestion(week, "2026-12-16", new Date("2026-12-16T10:00:00Z"))).toEqual({
      day: "2026-12-17",
      first: "Démo Prêt",
      second: "Appel comptable",
      // Mercredi est aujourd'hui, vendredi a 2 h, samedi 30 min, dimanche est chargé.
      freeDay: "2026-12-19",
    });
    expect(conflictSuggestion(week, "2026-12-18", new Date("2026-12-18T10:00:00Z"))).toBeNull();
    // Jeudi, une fois l'appel commencé, il n'y a plus rien à déplacer.
    expect(conflictSuggestion(week, "2026-12-17", new Date("2026-12-17T14:40:00Z"))).toBeNull();
  });

  it("compte séances et kilomètres par semaine, mois et année, la période en cours en dernier", () => {
    const w = (day: string, sport = "strength", distanceM: number | null = null) => ({ day, sport, distanceM });
    const workouts = [
      w("2026-12-16", "running", 5200),
      w("2026-12-14"),
      w("2026-12-08", "running", 10000),
      w("2026-10-26"),
      w("2026-10-25"),
      w("2026-01-03", "running", 21100),
      w("2025-12-31"),
      w("2022-06-01"),
      w("2021-12-31"),
    ];
    const weeks = sportSeries(workouts, "2026-12-16", "semaine");
    expect(weeks.sessions).toHaveLength(8);
    expect(weeks.sessions[0]).toEqual({ key: "2026-10-26", label: "26 oct.", value: 1 });
    expect(weeks.sessions.at(-1)).toEqual({ key: "2026-12-14", label: "14 déc.", value: 2 });
    expect(weeks.runKm.at(-1)!.value).toBe(5.2);
    expect(weeks.runKm.at(-2)!.value).toBe(10);

    const months = sportSeries(workouts, "2026-12-16", "mois");
    expect(months.sessions).toHaveLength(12);
    expect(months.sessions[0]).toMatchObject({ key: "2026-01-01", label: "janv. 26", value: 1 });
    expect(months.sessions.at(-1)).toMatchObject({ key: "2026-12-01", label: "déc.", value: 3 });
    expect(months.sessions.find((b) => b.key === "2026-10-01")!.value).toBe(2);
    expect(months.runKm.at(-1)!.value).toBe(15.2);

    const years = sportSeries(workouts, "2026-12-16", "annee");
    expect(years.sessions.map((b) => b.label)).toEqual(["2022", "2023", "2024", "2025", "2026"]);
    expect(years.sessions.map((b) => b.value)).toEqual([1, 0, 0, 1, 6]);
    expect(years.runKm.at(-1)!.value).toBe(36.3);
  });
});
