import { describe, expect, it } from "vitest";
import { meetingIn } from "@/domains/engagements/meeting-detect";

// Un lundi : « mercredi » tombe le 23.
const AT = new Date("2026-12-21T09:00:00Z");

describe("rendez-vous lu dans une phrase", () => {
  it("un jour et une heure donnent une proposition, avec un titre sans la date", () => {
    expect(meetingIn("Dîner d'anniversaire mercredi à 19h", AT)).toEqual({
      date: "2026-12-23",
      time: "19:00",
      title: "Dîner d'anniversaire",
    });
    expect(meetingIn("Ok, on se voit demain 18h30 au club", AT)).toEqual({ date: "2026-12-22", time: "18:30", title: "Au club" });
  });

  it("sans heure, sans jour précis ou dans le passé : rien", () => {
    expect(meetingIn("On mange ensemble mercredi ?", AT)).toBeNull();
    expect(meetingIn("On s'appelle à 19h", AT)).toBeNull();
    expect(meetingIn("Dîner la semaine prochaine à 19h", AT)).toBeNull();
  });

  it("un changement ou une annulation n'est pas un nouveau rendez-vous", () => {
    expect(meetingIn("Finalement la réunion de mercredi est déplacée à 20h", AT)).toBeNull();
    expect(meetingIn("Le dîner de mercredi 19h est annulé", AT)).toBeNull();
  });

  it("une phrase qui ne dit que le moment n'invente pas de titre", () => {
    expect(meetingIn("Demain à 14h ?", AT)?.title).toBe("");
  });
});
