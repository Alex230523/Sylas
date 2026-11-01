import { describe, expect, it } from "vitest";
import { addDays, daysBetween, isLocalDate, localDate, startOfWeek, weekdayOf, zonedTimeToInstant } from "@/lib/time";
import { parseQuickAdd } from "@/domains/tasks/quick-add";
import { describeRecurrence, formatRecurrence, parseRecurrence } from "@/domains/tasks/recurrence-rules";
import { nextDueDate, nextOccurrence, occurrenceOnOrAfter } from "@/domains/tasks/recurrence";
import { timeFactor, urgencyLevel, urgencyScore } from "@/domains/tasks/urgency";
import { templateMatches } from "@/domains/tasks/template-match";

/**
 * Module Tâches, partie pure : heures de Bruxelles, saisie rapide française,
 * répétitions, urgence, choix des modèles de préparation.
 */
describe("heures de Bruxelles", () => {
  it("convertit une heure murale en instant, été comme hiver", () => {
    expect(zonedTimeToInstant("2026-07-01", "14:30").toISOString()).toBe("2026-07-01T12:30:00.000Z");
    expect(zonedTimeToInstant("2026-12-01", "14:30").toISOString()).toBe("2026-12-01T13:30:00.000Z");
  });

  it("gère les changements d'heure (heure inexistante décalée, heure double prise en hiver)", () => {
    // 29 mars 2026 : 02:00 → 03:00. 02:30 n'existe pas.
    expect(zonedTimeToInstant("2026-03-29", "02:30").toISOString()).toBe("2026-03-29T01:30:00.000Z");
    // 25 octobre 2026 : 03:00 → 02:00. 02:30 existe deux fois.
    expect(zonedTimeToInstant("2026-10-25", "02:30").toISOString()).toBe("2026-10-25T01:30:00.000Z");
    expect(zonedTimeToInstant("2026-10-25", "12:00").toISOString()).toBe("2026-10-25T11:00:00.000Z");
  });

  it("calcule dates locales, semaines et écarts", () => {
    expect(localDate(new Date("2026-10-31T23:30:00Z"))).toBe("2026-11-01");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(daysBetween("2026-11-01", "2026-11-15")).toBe(14);
    expect(weekdayOf("2026-11-02")).toBe(0);
    expect(startOfWeek("2026-11-08")).toBe("2026-11-02");
    expect(isLocalDate("2026-02-30")).toBe(false);
    expect(isLocalDate("2028-02-29")).toBe(true);
  });
});

describe("saisie rapide", () => {
  const today = "2026-11-01"; // un dimanche
  const contexts = [
    { id: "pret", label: "Prêt" },
    { id: "powerchair-manager", label: "Powerchair Manager" },
    { id: "tigerstorm", label: "Tigerstorm" },
  ];
  const categories = [{ id: "appels", label: "Appels" }];
  const parse = (text: string) => parseQuickAdd(text, { today, contexts, categories });

  it("reconnaît date, heure, contexte, catégorie, importance et durée", () => {
    const r = parse("Appeler le comptable demain 14h #pret @appels !haute ~30min");
    expect(r).toMatchObject({
      title: "Appeler le comptable",
      dueOn: "2026-11-02",
      dueTime: "14:00",
      contextId: "pret",
      categoryId: "appels",
      importance: 3,
      estimateMinutes: 30,
    });
    expect(r.recognized.length).toBe(6);
  });

  it("comprend les jours de la semaine, les dates et les mois en toutes lettres", () => {
    expect(parse("Réunion lundi à 9h30")).toMatchObject({ title: "Réunion", dueOn: "2026-11-02", dueTime: "09:30" });
    expect(parse("Payer l'assurance le 15/11")).toMatchObject({ title: "Payer l'assurance", dueOn: "2026-11-15" });
    expect(parse("Acheter des cônes pour le 3 décembre 2027 !!")).toMatchObject({
      title: "Acheter des cônes",
      dueOn: "2027-12-03",
      importance: 3,
    });
    expect(parse("Renouveler le passeport 10/01")).toMatchObject({ dueOn: "2027-01-10" });
    expect(parse("Rapport dans 3 jours").dueOn).toBe("2026-11-04");
    expect(parse("Dentiste ce soir")).toMatchObject({ title: "Dentiste", dueOn: today, dueTime: "19:00" });
    expect(parse("Comptes fin du mois #powerchairmanager")).toMatchObject({ dueOn: "2026-11-30", contextId: "powerchair-manager" });
  });

  it("comprend les répétitions", () => {
    expect(parse("Sortir les poubelles tous les mardis")).toMatchObject({
      title: "Sortir les poubelles",
      recurrence: "FREQ=WEEKLY;BYDAY=TU",
      dueOn: "2026-11-03",
    });
    expect(parse("Point d'équipe toutes les 2 semaines").recurrence).toBe("FREQ=WEEKLY;INTERVAL=2");
    expect(parse("Relevé des compteurs chaque mois").recurrence).toBe("FREQ=MONTHLY");
  });

  it("ne transforme pas en date ce qui n'en est pas une, et garde les étiquettes inconnues", () => {
    expect(parse("Mettre à jour v1.2 et payer 12.50 euros")).toMatchObject({
      title: "Mettre à jour v1.2 et payer 12.50 euros",
      recognized: [],
    });
    expect(parse("Idée #inconnu @quoi").title).toBe("Idée #inconnu @quoi");
    expect(parse("dans les 24h").dueTime).toBeUndefined();
  });
});

describe("répétitions", () => {
  it("valide un sous-ensemble de RRULE et le décrit en français", () => {
    expect(parseRecurrence("FREQ=WEEKLY;BYDAY=MO,TH")).toEqual({ freq: "WEEKLY", interval: 1, byDay: ["MO", "TH"] });
    expect(parseRecurrence("FREQ=MONTHLY;BYDAY=MO")).toBeNull();
    expect(parseRecurrence("FREQ=HOURLY")).toBeNull();
    expect(formatRecurrence({ freq: "WEEKLY", interval: 2, byDay: ["TH", "MO"] })).toBe("FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,TH");
    expect(describeRecurrence("FREQ=WEEKLY;BYDAY=MO")).toBe("tous les lundis");
    expect(describeRecurrence("FREQ=YEARLY;INTERVAL=10")).toBe("tous les 10 ans");
  });

  it("donne la prochaine date, en gardant la fin de mois", () => {
    expect(nextOccurrence("FREQ=WEEKLY;BYDAY=MO", "2026-11-04", "2026-11-04")).toBe("2026-11-09");
    expect(nextOccurrence("FREQ=MONTHLY", "2026-01-31", "2026-01-31")).toBe("2026-02-28");
    expect(nextOccurrence("FREQ=MONTHLY", "2026-01-31", "2026-02-28")).toBe("2026-03-31");
    expect(nextOccurrence("FREQ=YEARLY", "2024-02-29", "2024-02-29")).toBe("2025-02-28");
    expect(occurrenceOnOrAfter("FREQ=YEARLY", "2025-06-30", "2026-06-30")).toBe("2026-06-30");
    expect(occurrenceOnOrAfter("FREQ=YEARLY", "2025-06-30", "2026-07-01")).toBe("2027-06-30");
  });

  it("saute les dates passées d'une tâche en retard, ou repart du jour où elle est faite", () => {
    expect(nextDueDate("FREQ=DAILY", "due", "2026-10-25", "2026-11-01")).toBe("2026-11-02");
    expect(nextDueDate("FREQ=WEEKLY;BYDAY=MO", "due", "2026-11-02", "2026-11-02")).toBe("2026-11-09");
    expect(nextDueDate("FREQ=WEEKLY;INTERVAL=2", "completion", "2026-10-01", "2026-11-01")).toBe("2026-11-15");
    expect(nextDueDate("FREQ=DAILY", "due", null, "2026-11-01")).toBe("2026-11-02");
  });
});

describe("urgence", () => {
  const today = "2026-11-01";
  it("croît avec l'importance et l'approche de l'échéance", () => {
    expect(timeFactor(null)).toBe(1);
    expect(timeFactor(0)).toBe(4);
    expect(timeFactor(-20)).toBeCloseTo(6.1);
    const normalToday = urgencyScore({ importance: 2, dueOn: today, status: "todo" }, today);
    const normalNextWeek = urgencyScore({ importance: 2, dueOn: "2026-11-06", status: "todo" }, today);
    const criticalLate = urgencyScore({ importance: 4, dueOn: "2026-10-28", status: "todo" }, today);
    expect(normalToday).toBe(8);
    expect(normalNextWeek).toBe(4);
    expect(urgencyLevel(normalToday)).toBe("haute");
    expect(urgencyLevel(criticalLate)).toBe("critique");
    expect(urgencyLevel(urgencyScore({ importance: 2, dueOn: null, status: "todo" }, today))).toBe("basse");
  });

  it("ne presse pas une tâche faite, en attente ou « un jour »", () => {
    expect(urgencyScore({ importance: 4, dueOn: today, status: "done" }, today)).toBe(0);
    expect(urgencyScore({ importance: 2, dueOn: today, status: "waiting" }, today)).toBe(4);
    expect(urgencyScore({ importance: 2, dueOn: today, status: "someday" }, today)).toBe(2);
    expect(urgencyScore({ importance: 2, dueOn: null, plannedOn: today, status: "todo" }, today)).toBe(5);
  });
});

describe("modèles de préparation", () => {
  const match = { keywords: ["match"], contextId: "tigerstorm", enabled: true };
  it("demande un mot-clé entier, le bon contexte, et ignore les événements annulés", () => {
    expect(templateMatches(match, { title: "Match vs Gand", contextId: "tigerstorm" })).toBe(true);
    expect(templateMatches(match, { title: "MATCH à domicile", contextId: "tigerstorm" })).toBe(true);
    expect(templateMatches(match, { title: "Matchmaking", contextId: "tigerstorm" })).toBe(false);
    expect(templateMatches(match, { title: "Match vs Gand", contextId: "perso" })).toBe(false);
    expect(templateMatches(match, { title: "Match vs Gand", contextId: "tigerstorm", cancelled: true })).toBe(false);
    expect(templateMatches({ ...match, enabled: false }, { title: "Match", contextId: "tigerstorm" })).toBe(false);
    expect(templateMatches({ keywords: ["réunion"], contextId: null, enabled: true }, { title: "Reunion du CA", contextId: null })).toBe(
      true,
    );
  });
});
