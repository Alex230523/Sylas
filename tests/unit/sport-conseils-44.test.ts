import { describe, expect, it } from "vitest";
import { zonedTimeToInstant } from "@/lib/time";
import { findSlot, proposeWeek, usualTime, type CoachInput } from "@/domains/sport/coach";
import type { WorkoutFact } from "@/domains/sport/progress";

/** Plan unique 44 : semaine proposée par des règles locales. Données fictives ; le 1er mars 2027 est un lundi. */

const weekStart = "2027-03-01";
const run = (day: string, km: number): WorkoutFact => ({
  itemId: `r-${day}`,
  day,
  sport: "running",
  durationSeconds: km * 330,
  distanceM: km * 1000,
  elevationGainM: null,
  gym: false,
});
const lift = (day: string): WorkoutFact => ({
  itemId: `s-${day}`,
  day,
  sport: "strength",
  durationSeconds: 3600,
  distanceM: null,
  elevationGainM: null,
  gym: true,
});
// Quatre semaines de février : deux courses et une salle par semaine.
const february = [1, 8, 15, 22].flatMap((d) => {
  const day = (n: number) => `2027-02-${String(n).padStart(2, "0")}`;
  return [run(day(d + 1), 8), lift(day(d + 2)), run(day(d + 5), d === 22 ? 14 : 12)];
});

const base = (over: Partial<CoachInput> = {}): CoachInput => ({
  weekStart,
  today: weekStart,
  now: zonedTimeToInstant(weekStart, "06:00"),
  trainingWeekdays: [1, 2, 4, 6],
  routines: [
    { id: "rb", name: "B — Tirage" },
    { id: "ra", name: "A — Poussée" },
  ],
  runTemplates: [
    { id: "te", name: "Footing 40 min", kind: "easy", minutes: 45 },
    { id: "ti", name: "Fractionné 6 × 800", kind: "intervals", minutes: 60 },
    { id: "tl", name: "Sortie longue 1 h 30", kind: "long", minutes: 90 },
  ],
  goals: [],
  history: february,
  startTimes: [
    { section: "course", time: "07:10" },
    { section: "course", time: "07:00" },
    { section: "course", time: "07:20" },
    { section: "salle", time: "18:30" },
  ],
  planned: [],
  busy: [],
  allowed: { salle: true, course: true },
  ...over,
});

describe("heures", () => {
  it("prend l'heure habituelle au quart d'heure", () => {
    expect(usualTime(["07:10", "07:00", "07:20"])).toBe("07:15");
    expect(usualTime([])).toBeNull();
  });

  it("évite un rendez-vous avec 15 minutes de marge, puis cherche plus tard, puis plus tôt", () => {
    const busy = [{ start: zonedTimeToInstant("2027-03-02", "17:45"), end: zonedTimeToInstant("2027-03-02", "19:00") }];
    const now = zonedTimeToInstant(weekStart, "06:00");
    expect(findSlot("2027-03-02", "18:00", 60, busy, now)).toBe("19:30");
    const full = [{ start: zonedTimeToInstant("2027-03-02", "16:00"), end: zonedTimeToInstant("2027-03-02", "23:00") }];
    expect(findSlot("2027-03-02", "18:00", 60, full, now)).toBe("07:00");
    // Une heure habituelle plus matinale reste possible, jamais dans le passé.
    expect(findSlot(weekStart, "05:00", 60, [], now)).toBe("06:30");
  });
});

describe("semaine proposée", () => {
  it("part de l'historique : une séance de plus que d'habitude, la rotation, la sortie longue en dernier", () => {
    const p = proposeWeek(
      base({
        goals: [
          {
            id: "g",
            title: "Semi fictif",
            kind: "race",
            sport: "running",
            raceOn: "2027-04-25",
            raceDistanceM: 21_100,
            eventName: "Semi de Fictiville",
            behind: false,
          },
        ],
      }),
    );
    expect(p.baseline).toBe(3);
    expect(p.target).toBe(4);
    expect(p.missing).toEqual([]);
    expect(p.suggestions.map((s) => [s.date, s.title])).toEqual([
      ["2027-03-01", "Fractionné 6 × 800"],
      ["2027-03-02", "B — Tirage"],
      ["2027-03-04", "A — Poussée"],
      ["2027-03-06", "Sortie longue 1 h 30"],
    ]);
    const long = p.suggestions.at(-1)!;
    expect(long.reasons.join(" ")).toContain("prépare « Semi de Fictiville » (21,1 km) ; plus longue sortie récente : 14,0 km");
    expect(long.time).toBe("07:15");
    expect(p.suggestions[1]!.reasons).toContain("« B — Tirage » : la suivante de la rotation.");
    expect(p.suggestions[1]!.time).toBe("18:30");
  });

  it("historique vide : deux séances courtes, et le manque est dit", () => {
    const p = proposeWeek(base({ history: [], startTimes: [] }));
    expect(p.baseline).toBeNull();
    expect(p.suggestions).toHaveLength(2);
    expect(p.suggestions.every((s) => s.minutes <= 45)).toBe(true);
    expect(p.missing).toEqual(
      expect.arrayContaining([
        "Aucune séance ces quatre dernières semaines : reprise prudente, deux séances courtes.",
        "Pas d'heure habituelle pour la salle : 18:00 par défaut.",
      ]),
    );
    expect(p.suggestions[0]!.reasons).toContain("À 18:00, par défaut.");
  });

  it("objectif proche : semaine de course allégée, footings seulement, repos la veille et récupération après", () => {
    const p = proposeWeek(
      base({
        goals: [
          {
            id: "g",
            title: "10 km fictifs",
            kind: "race",
            sport: "running",
            raceOn: "2027-03-06",
            raceDistanceM: 10_000,
            eventName: null,
            behind: false,
          },
        ],
      }),
    );
    expect(p.race).toMatchObject({ on: "2027-03-06", phase: "race-week", daysAway: 5 });
    expect(p.suggestions.map((s) => [s.date, s.runKind])).toEqual([
      ["2027-03-01", "easy"],
      ["2027-03-04", "easy"],
    ]);
    expect(p.suggestions.some((s) => s.date >= "2027-03-05")).toBe(false);
    expect(p.notes.join(" ")).toContain("semaine allégée");
    expect(p.suggestions[0]!.reasons).toContain("Footing court : « 10 km fictifs » est dans 5 jours.");
  });

  it("course dans dix jours : ni sortie longue ni fractionné, une séance d'allure", () => {
    const p = proposeWeek(
      base({
        goals: [
          {
            id: "g",
            title: "10 km fictifs",
            kind: "race",
            sport: "running",
            raceOn: "2027-03-11",
            raceDistanceM: 10_000,
            eventName: null,
            behind: false,
          },
        ],
      }),
    );
    expect(p.race?.phase).toBe("taper");
    const kinds = p.suggestions.flatMap((s) => (s.runKind ? [s.runKind] : []));
    expect(kinds).not.toContain("long");
    expect(kinds).not.toContain("intervals");
  });

  it("chevauchement : l'heure habituelle prise est décalée, un jour plein est déplacé", () => {
    const busy = [
      { start: zonedTimeToInstant("2027-03-02", "18:00"), end: zonedTimeToInstant("2027-03-02", "19:30") },
      { start: zonedTimeToInstant("2027-03-04", "06:00"), end: zonedTimeToInstant("2027-03-04", "23:30") },
    ];
    const p = proposeWeek(base({ busy, trainingWeekdays: [1, 2, 3, 4, 6] }));
    const tuesday = p.suggestions.find((s) => s.date === "2027-03-02")!;
    expect(tuesday.time).toBe("20:00");
    expect(tuesday.reasons).toContain("18:30 est pris dans l'agenda : à 20:00.");
    expect(p.suggestions.some((s) => s.date === "2027-03-04")).toBe(false);
    expect(p.suggestions.flatMap((s) => s.reasons).join(" ")).toContain("est plein dans l'agenda : déplacée au mercredi 3 mars");
    // Deux suggestions ne se chevauchent jamais entre elles.
    const starts = p.suggestions.map((s) => `${s.date} ${s.time}`);
    expect(new Set(starts).size).toBe(starts.length);
  });

  it("déjà prévu ou fait cette semaine : compté, jamais doublé", () => {
    const p = proposeWeek(
      base({
        planned: [{ date: "2027-03-02", section: "salle" }],
        history: [...february, run(weekStart, 6)],
        now: zonedTimeToInstant(weekStart, "20:00"),
      }),
    );
    expect(p.suggestions.map((s) => s.date)).not.toContain("2027-03-02");
    expect(p.suggestions.map((s) => s.date)).not.toContain(weekStart);
    expect(p.suggestions).toHaveLength(p.target - 2);
    expect(p.notes.join(" ")).toContain("Déjà 1 faite et 1 prévue cette semaine");
  });

  it("séances autorisées : sans la salle, seulement des sorties ; sans rien, rien", () => {
    expect(proposeWeek(base({ allowed: { salle: false, course: true } })).suggestions.every((s) => s.section === "course")).toBe(true);
    const none = proposeWeek(base({ allowed: { salle: false, course: false } }));
    expect(none.suggestions).toEqual([]);
    expect(none.notes).toContain("Aucune séance autorisée : rien à proposer.");
  });

  it("jours non réglés et modèles absents : des valeurs par défaut, dites", () => {
    const p = proposeWeek(
      base({
        trainingWeekdays: [],
        runTemplates: [],
        goals: [
          {
            id: "g",
            title: "500 km fictifs",
            kind: "volume",
            sport: "running",
            raceOn: null,
            raceDistanceM: null,
            eventName: null,
            behind: true,
          },
        ],
      }),
    );
    expect(p.missing).toEqual(
      expect.arrayContaining([
        "Jours d'entraînement non réglés (Sport › Plan) : lundi, mercredi et vendredi par défaut.",
        "Aucun modèle de sortie : un objectif de course attend des sorties (Sport › Course, « Modèles de sortie »).",
      ]),
    );
    expect(p.suggestions.map((s) => s.date)).toEqual(["2027-03-01", "2027-03-03", "2027-03-05"]);
    expect(p.suggestions.every((s) => s.section === "salle")).toBe(true);
  });

  it("modèle manquant : les raisons suivent la sortie proposée, jamais une séance dure à la place d'une facile", () => {
    const goals = [
      {
        id: "g",
        title: "Semi fictif",
        kind: "race" as const,
        sport: "running" as const,
        raceOn: "2027-04-25",
        raceDistanceM: 21_100,
        eventName: null,
        behind: false,
      },
    ];
    const noLong = proposeWeek(base({ goals, runTemplates: base().runTemplates.filter((t) => t.kind !== "long") }));
    const last = noLong.suggestions.at(-1)!;
    expect(last.title).toBe("Footing 40 min");
    expect(last.reasons).toContain("Pas de modèle « Sortie longue » : « Footing 40 min » à la place.");
    expect(last.reasons).toContain("Footing facile : du volume sans fatigue.");
    // Seulement du fractionné, en semaine de course : rien plutôt qu'une séance dure.
    const onlyIntervals = proposeWeek(
      base({
        allowed: { salle: false, course: true },
        runTemplates: [{ id: "ti", name: "Fractionné 6 × 800", kind: "intervals", minutes: 60 }],
        goals: [{ ...goals[0]!, raceOn: "2027-03-06" }],
      }),
    );
    expect(onlyIntervals.suggestions).toEqual([]);
    expect(onlyIntervals.notes.join(" ")).toContain("ni d'équivalent facile");
  });
});
