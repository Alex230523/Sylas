import { describe, expect, it } from "vitest";
import { contextForCalendarName } from "@/domains/calendar/calendars";
import { circleSuggestions, contextFromPeople, type CirclePerson } from "@/domains/calendar/circles";
import { habitInputSchema } from "@/domains/journal/habits";
import { withoutDuplicateDays } from "@/lib/special-days";

/** Plan unique, étape 03 : relier les cinq catégories à leurs modules, sans base. */
const LUCIE: CirclePerson = { circle: "famille", names: ["Lucie Exemple", "Lucie"], emails: ["lucie@example.test"] };
const TOM: CirclePerson = { circle: "ami", names: ["Tom Exemple", "Tom"], emails: ["tom@example.test"] };
// Une même personne dans deux cercles (cousine et amie) : deux entrées, une par cercle.
const ZOE_FAMILLE: CirclePerson = { circle: "famille", names: ["Zoé Exemple", "Zoé"], emails: ["zoe@example.test"] };
const ZOE_AMIE: CirclePerson = { circle: "ami", names: ["Zoé Exemple", "Zoé"], emails: ["zoe@example.test"] };

describe("catégories et calendriers", () => {
  it("un calendrier au nom évident a sa casquette, quel que soit l'écriture", () => {
    expect(contextForCalendarName("Teuf")).toBe("amis");
    expect(contextForCalendarName(" Ménage ")).toBe("foyer");
    expect(contextForCalendarName("MENAGE")).toBe("foyer");
    expect(contextForCalendarName("Vacances")).toBe("vacances");
    expect(contextForCalendarName("Calendrier")).toBeNull();
    expect(contextForCalendarName("Tigerstorm")).toBeNull();
  });

  it("suggère chaque cercle possible avec son motif, sans jamais en choisir un seul quand ils sont plusieurs", () => {
    expect(circleSuggestions("Dîner", ["lucie@example.test"], [LUCIE, TOM])).toEqual([
      { contextId: "famille", reason: "Lucie Exemple (famille) est invité·e" },
    ]);
    expect(circleSuggestions("Dîner", ["LUCIE@example.test", "tom@example.test"], [LUCIE, TOM])).toEqual([
      { contextId: "famille", reason: "Lucie Exemple (famille) est invité·e" },
      { contextId: "amis", reason: "Tom Exemple (ami) est invité·e" },
    ]);
    expect(circleSuggestions("Brunch avec Zoé", [], [ZOE_FAMILLE, ZOE_AMIE]).map((s) => s.contextId)).toEqual(["famille", "amis"]);
    expect(circleSuggestions("Brunch avec Zoé", [], [ZOE_FAMILLE, ZOE_AMIE])[0]!.reason).toContain("nommé·e dans le titre");
    expect(circleSuggestions("Réunion", ["inconnu@example.test"], [LUCIE, TOM])).toEqual([]);
    // Le rangement automatique, lui, s'abstient dès que deux cercles conviennent.
    expect(contextFromPeople("Dîner", ["lucie@example.test", "tom@example.test"], [LUCIE, TOM])).toBeNull();
    expect(contextFromPeople("Dîner", ["lucie@example.test"], [LUCIE, TOM])).toEqual({ contextId: "famille", via: "invite" });
  });

  it("une fête calculée s'efface devant l'événement « journée entière » d'Apple qui la porte, et n'apparaît jamais deux fois", () => {
    const specials = [
      { date: "2026-12-25", label: "Noël", kind: "ferie" as const },
      { date: "2026-12-25", label: "Noël", kind: "ferie" as const },
      { date: "2026-12-06", label: "Saint-Nicolas", kind: "courante" as const },
      { date: "2026-12-20", label: "Lucie Exemple (30 ans)", kind: "anniversaire" as const },
    ];
    expect(withoutDuplicateDays(specials, [])).toHaveLength(3);
    expect(
      withoutDuplicateDays(specials, [
        { date: "2026-12-25", title: "Jour de Noël" },
        { date: "2026-12-20", title: "Anniversaire de Lucie Exemple" },
        { date: "2026-12-07", title: "Saint-Nicolas" },
      ]).map((d) => d.label),
    ).toEqual(["Saint-Nicolas"]);
  });

  it("les jours prévus d'une habitude ne changent pas sa fréquence, et restent tels quels si on ne les envoie pas", () => {
    const salle = habitInputSchema.parse({ name: "Salle 1 h", frequency: "daily", plannedWeekdays: [5, 1, 3, 3] });
    expect(salle).toMatchObject({ frequency: "daily", weekdays: [], plannedWeekdays: [1, 3, 5] });
    expect(habitInputSchema.parse({ name: "Course 20 min" }).plannedWeekdays).toBeUndefined();
    expect(() => habitInputSchema.parse({ name: "Course", plannedWeekdays: [8] })).toThrow();
  });
});
