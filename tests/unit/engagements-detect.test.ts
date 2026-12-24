import { describe, expect, it } from "vitest";
import {
  changeIn,
  decisionsOf,
  doneIn,
  promisesIn,
  samePromise,
  topicWords,
  whenOf,
  type DecisionState,
} from "@/domains/engagements/detect";

/** Communication V7, étape 12C : promesses, changements et décisions repérés par des règles. Phrases fictives. */
// Un mercredi.
const at = new Date("2026-03-04T10:00:00Z");
const kinds = (text: string) => promisesIn(text, at).map((p) => p.kind);

describe("Promesses", () => {
  it("reconnaît un engagement à la première personne", () => {
    for (const text of [
      "Je t'envoie le budget vendredi.",
      "J'enverrai la convention demain",
      "Je m'en occupe !",
      "Je vais réserver la salle.",
      "Tu l'auras lundi.",
      "Je vous tiens au courant.",
      "I'll send the slides tomorrow",
    ])
      expect(kinds(text), text).toEqual(["engagement"]);
  });

  it("distingue une simple suggestion, et ignore le reste", () => {
    for (const text of [
      "Je pourrais t'envoyer le budget, je te confirme si possible.",
      "Je t'envoie le budget ?",
      "Si tu veux, je ferai le tour.",
    ])
      expect(kinds(text), text).toEqual(["suggestion"]);
    for (const text of [
      "Je vais bien, merci.",
      "Je serai là samedi.",
      "Je ne t'enverrai rien.",
      "Tu m'envoies le budget ?",
      "J'ai envoyé le budget.",
      "Je n'enverrai pas la note.",
      "On verra ça demain.",
    ])
      expect(kinds(text), text).toEqual([]);
  });

  it("lit l'échéance depuis le jour du message, sans deviner un jour ambigu", () => {
    expect(whenOf("Je t'envoie ça vendredi", at)).toEqual({ date: "2026-03-06", vague: null });
    expect(whenOf("Je t'envoie ça mercredi", at)).toEqual({ date: null, vague: "mercredi" });
    expect(whenOf("Je t'envoie ça la semaine prochaine", at)).toEqual({ date: null, vague: "semaine prochaine" });
    expect(whenOf("Je t'envoie ça à 14h", at)).toEqual({ date: null, vague: null });
  });

  it("rapproche deux façons de dire la même promesse, et pas deux sujets", () => {
    const w = topicWords;
    expect(samePromise(w("Je t'envoie le budget du tournoi vendredi"), w("J'enverrai le budget tournoi demain"))).toBe(true);
    expect(samePromise(w("Je t'envoie le budget"), w("Le budget, je vous l'envoie demain"))).toBe(true);
    expect(samePromise(w("Je t'envoie le budget du tournoi"), w("Je t'envoie la liste des joueurs"))).toBe(false);
    expect(samePromise(w("Je m'en occupe"), w("Je m'en occupe"))).toBe(false);
  });

  it("repère « c'est fait », sans prendre une question pour une preuve", () => {
    expect(doneIn("Voilà le budget du tournoi")?.words).toEqual(["budget", "tournoi"]);
    expect(doneIn("C'est fait")?.words).toEqual([]);
    expect(doneIn("C'est fait ?")).toBeNull();
    expect(doneIn("Je m'en occupe")).toBeNull();
  });
});

describe("Changements de programme", () => {
  it("lit l'heure, l'ancienne heure, le lieu, le jour et l'annulation", () => {
    expect(changeIn("La réunion est déplacée à 11h au lieu de 10h.", at)).toMatchObject({
      time: "11:00",
      oldTime: "10:00",
      stage: "rectification",
    });
    expect(changeIn("L'entraînement passe de 10h à 11h30", at)).toMatchObject({ time: "11:30", oldTime: "10:00" });
    expect(changeIn("Changement : ce sera dans la salle Marcel Fictif samedi", at)).toMatchObject({
      place: "Salle Marcel Fictif",
      date: "2026-03-07",
    });
    expect(changeIn("L'entraînement de samedi est annulé.", at)).toMatchObject({ cancelled: true, date: "2026-03-07" });
  });

  it("distingue proposition, décision et retour en arrière", () => {
    expect(changeIn("On pourrait décaler à 15h ?", at)?.stage).toBe("proposition");
    expect(changeIn("C'est confirmé, la réunion est décalée à 15h", at)?.stage).toBe("decision");
    expect(changeIn("Finalement on garde la salle Alpha", at)).toMatchObject({ withdrawn: true, place: null });
    expect(changeIn("Non, le match n'est pas annulé.", at)).toMatchObject({ withdrawn: true, cancelled: false });
  });

  it("ne voit rien sans valeur ni mot de changement", () => {
    for (const text of ["On se voit à 10h", "La salle a changé", "J'ai changé d'avis", "Merci pour hier !"])
      expect(changeIn(text, at), text).toBeNull();
  });
});

describe("Décisions du groupe", () => {
  const run = (texts: string[], marks?: Map<string, DecisionState | null>) =>
    decisionsOf(
      texts.map((text, i) => ({ id: String(i), author: "Noa", at, text })),
      marks,
    );
  const states = (texts: string[], marks?: Map<string, DecisionState | null>) => run(texts, marks).map((d) => d.state);

  it("une question, un sondage, un « ok » ou un emoji ne confirment rien", () => {
    expect(states(["On prend le minibus ?", "Sondage : minibus ou train", "ok", "👍", "Moi je préfère le train"])).toEqual([
      "proposition",
      "proposition",
    ]);
  });

  it("garde la trace : proposée, confirmée, remplacée, annulée", () => {
    expect(
      states([
        "Je propose le minibus pour le tournoi",
        "C'est décidé, on prend le minibus",
        "Finalement on part sur le train plutôt que le minibus",
      ]),
    ).toEqual(["remplacee", "remplacee", "confirmee"]);
    const dropped = run(["C'est décidé : maillots bleus", "On annule les maillots bleus"]);
    expect(dropped).toMatchObject([{ state: "annulee", endedBy: "1" }]);
  });

  it("signale deux décisions qui se contredisent, et respecte la correction d'Alex", () => {
    const texts = ["C'est décidé, le repas est au club", "On a décidé que le repas serait au restaurant"];
    expect(run(texts).map((d) => d.conflict)).toEqual([true, true]);
    expect(run(texts, new Map([["0", null]])).map((d) => [d.entryId, d.conflict])).toEqual([["1", false]]);
    expect(run(texts, new Map([["0", "annulee"]]))[0]).toMatchObject({ state: "annulee", corrected: true });
  });
});
