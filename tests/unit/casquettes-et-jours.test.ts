import { describe, expect, it } from "vitest";
import { contextFromPeople, type CirclePerson } from "@/automations/event-contexts";
import { contextFamily, topContext } from "@/lib/contexts/contexts";
import { easterSunday, specialDaysBetween, specialDaysOfYear } from "@/lib/special-days";
import { habitForEvent } from "@/lib/today";

/** Demandes d'Alex du 17/12 : sous-casquettes, jours spéciaux, habitudes reliées à l'agenda. */
describe("jours spéciaux", () => {
  it("calcule Pâques et les fêtes qui en dépendent", () => {
    expect(easterSunday(2026)).toBe("2026-04-05");
    expect(easterSunday(2027)).toBe("2027-03-28");
    const days = specialDaysOfYear(2027);
    const on = (label: string) => days.find((d) => d.label === label)?.date;
    expect(on("Lundi de Pâques")).toBe("2027-03-29");
    expect(on("Ascension")).toBe("2027-05-06");
    expect(on("Lundi de Pentecôte")).toBe("2027-05-17");
    expect(on("Fête des mères")).toBe("2027-05-09");
    expect(on("Fête des pères")).toBe("2027-06-13");
    expect(days.filter((d) => d.kind === "ferie")).toHaveLength(10);
  });

  it("couvre un intervalle à cheval sur deux années", () => {
    expect(specialDaysBetween("2026-12-28", "2027-01-03").map((d) => d.label)).toEqual(["Réveillon du Nouvel An", "Nouvel An"]);
  });
});

describe("casquettes et sous-casquettes", () => {
  const contexts = [
    { id: "perso", parent_id: null },
    { id: "couple", parent_id: "perso" },
    { id: "amis", parent_id: "perso" },
    { id: "sport", parent_id: null },
  ];
  it("rattache une sous-casquette à sa mère", () => {
    expect(contextFamily(contexts, "perso")).toEqual(["perso", "couple", "amis"]);
    expect(topContext(contexts, "amis")).toBe("perso");
    expect(topContext(contexts, "sport")).toBe("sport");
    expect(topContext(contexts, null)).toBeNull();
  });
});

describe("rendez-vous rangés par cercle", () => {
  const people: CirclePerson[] = [
    { circle: "partenaire", names: ["Laura Exemple", "Laura"], emails: ["laura@example.test"] },
    { circle: "famille", names: ["Paul Exemple", "Paul"], emails: ["paul@example.test"] },
    { circle: "ami", names: ["Sam Démo", "Sam"], emails: ["sam@example.test"] },
  ];
  it("suit d'abord les invités, puis un prénom dans le titre", () => {
    expect(contextFromPeople("Dîner", ["Paul@example.test"], people)).toEqual({ contextId: "famille", via: "invite" });
    expect(contextFromPeople("Ciné avec Laura", [], people)).toEqual({ contextId: "couple", via: "name" });
    expect(contextFromPeople("Teuf chez Sam !", [], people)).toEqual({ contextId: "amis", via: "name" });
  });
  it("ne tranche pas quand deux cercles conviennent ou quand rien ne correspond", () => {
    expect(contextFromPeople("Laura et Paul", [], people)).toBeNull();
    expect(contextFromPeople("Samedi au marché", [], people)).toBeNull();
    expect(contextFromPeople("Dentiste", [], people)).toBeNull();
  });
});

describe("habitude reliée à un rendez-vous", () => {
  const habits = [{ name: "Méditation 15 min" }, { name: "Course 20 min" }, { name: "Salle" }, { name: "Lecture 10 pages" }];
  it("reconnaît le premier mot de l'habitude et ses synonymes", () => {
    expect(habitForEvent("Méditation", habits)?.name).toBe("Méditation 15 min");
    expect(habitForEvent("Running au parc", habits)?.name).toBe("Course 20 min");
    expect(habitForEvent("Basic-Fit", habits)?.name).toBe("Salle");
    expect(habitForEvent("Lire avant de dormir", habits)?.name).toBe("Lecture 10 pages");
  });
  it("ne relie rien d'approchant", () => {
    expect(habitForEvent("Course de vélo des enfants", [{ name: "Courses du samedi" }])).toBeNull();
    expect(habitForEvent("Réunion club", habits)).toBeNull();
  });
});
