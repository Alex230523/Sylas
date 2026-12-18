import { describe, expect, it } from "vitest";
import { appointmentDraft } from "@/domains/calendar/appointment-draft";

/** Plan unique 09 : un rendez-vous tapé dans la capture, avec ce qui reste à confirmer. */
const options = {
  today: "2026-12-18",
  contexts: [
    { id: "perso", label: "Perso" },
    { id: "tigerstorm", label: "Tigerstorm" },
  ],
};

describe("appointmentDraft", () => {
  it("comprend jour, heure, durée et casquette, sans doute", () => {
    expect(appointmentDraft("Dentiste jeudi 14h30 ~45min #perso", options)).toEqual({
      title: "Dentiste",
      date: "2026-12-24",
      time: "14:30",
      durationMinutes: 45,
      contextId: "perso",
      doubts: [],
    });
  });

  it("propose une heure par défaut d'une heure de durée, et dit ce qui manque", () => {
    const draft = appointmentDraft("Réunion du club", options);
    expect(draft).toMatchObject({ title: "Réunion du club", date: "2026-12-18", time: null, durationMinutes: 60, contextId: null });
    expect(draft.doubts).toEqual(["Jour non précisé : aujourd'hui, à confirmer.", "Heure à préciser (ou journée entière)."]);
  });

  it("signale un rendez-vous ambigu : jour vague, date en chiffres, jour passé", () => {
    expect(appointmentDraft("Kiné la semaine prochaine 17h", options).doubts).toEqual([
      "Jour vague : lundi 21 décembre proposé, à confirmer.",
    ]);
    expect(appointmentDraft("Kiné 3/4 à 17h", options).doubts).toEqual(["« 3/4 » lu comme le samedi 3 avril."]);
    // 25/12 ne peut être lu que d'une façon : aucun doute.
    expect(appointmentDraft("Repas 25/12 12h", options).doubts).toEqual([]);
    expect(appointmentDraft("Rappel 10/12/2026 9h", options).doubts).toEqual([
      "« 10/12/2026 » lu comme le jeudi 10 décembre.",
      "Ce jour est déjà passé.",
    ]);
  });

  it("garde un #mot inconnu dans le titre et le dit", () => {
    const draft = appointmentDraft("appeler le garage demain 9 h #auto", options);
    expect(draft).toMatchObject({ title: "appeler le garage #auto", date: "2026-12-19", time: "09:00", contextId: null });
    expect(draft.doubts).toEqual(["« #auto » n'est pas une casquette : il reste dans le titre."]);
  });
});
