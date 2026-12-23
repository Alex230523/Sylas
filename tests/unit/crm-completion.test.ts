import { describe, expect, it } from "vitest";
import { displayValue, emailProblem, splitName } from "@/domains/crm/completion";
import { ownText, readSignature, sameValue } from "@/domains/crm/signature";

/** Communication V7, étape 08B : lecture prudente des signatures et contrôles de qualité du carnet (règles pures). */
const jeanne = { givenName: "Jeanne", familyName: "Exemple" };

describe("signature d'un mail", () => {
  it("lit la fonction et l'employeur sous le nom complet", () => {
    const body =
      "Bonjour Alex,\n\nVoici le planning.\n\nBien à vous,\n\nJeanne Exemple\nDirectrice sportive | Club Fictif ASBL\n+32 470 00 00 00";
    expect(readSignature(body, jeanne)).toEqual({ jobTitle: "Directrice sportive", organization: "Club Fictif ASBL" });
  });

  it("fonction et employeur sur deux lignes ; « chez » sépare aussi", () => {
    expect(readSignature("Merci\n\nJeanne Exemple\nResponsable des partenariats\nFondation Fictive\nwww.example.test", jeanne)).toEqual({
      jobTitle: "Responsable des partenariats",
      organization: "Fondation Fictive",
    });
    expect(readSignature("--\nJeanne EXEMPLE\nTrésorière chez Club Fictif", jeanne)).toEqual({
      jobTitle: "Trésorière",
      organization: "Club Fictif",
    });
  });

  it("ne prête jamais à la personne la signature d'un message cité", () => {
    const body =
      "Oui pour jeudi.\n\nLe 3 déc. 2026, Jeanne Exemple <jeanne@example.test> a écrit :\n> Jeanne Exemple\n> Présidente | Autre ASBL";
    expect(readSignature(body, jeanne)).toBeNull();
    expect(ownText("Texte\n-----Original Message-----\nJeanne Exemple\nPrésidente")).toBe("Texte");
  });

  it("sans nom complet, ou avec un numéro à la place d'une fonction : rien", () => {
    expect(readSignature("Merci\nJeanne\nDirectrice | Club Fictif", jeanne)).toBeNull();
    expect(readSignature("Merci\nJeanne Exemple\n0470 12 34 56", jeanne)).toBeNull();
    expect(readSignature("Merci\nJeanne Exemple\nDirectrice", { givenName: "Jeanne", familyName: null })).toBeNull();
    // Une phrase sous le nom n'est pas une fonction.
    expect(readSignature("Jeanne Exemple\nJe reviens vers toi la semaine prochaine pour le reste.", jeanne)).toBeNull();
  });

  it("le nom se lit sans casse ni accents, dans les deux ordres", () => {
    expect(readSignature("Jeanne Exemple\nCoach", { givenName: "Jéanne", familyName: "exemple" })).toMatchObject({ jobTitle: "Coach" });
    expect(readSignature("EXEMPLE Jeanne\nCoach", jeanne)).toMatchObject({ jobTitle: "Coach" });
    expect(sameValue("Club  Fictif", "club fictif")).toBe(true);
  });
});

describe("qualité du carnet", () => {
  it("adresses : forme invalide, faute de frappe dans le domaine, adresse juste", () => {
    expect(emailProblem("jeanne@")).toMatchObject({ proposed: null });
    expect(emailProblem("Jeanne@gmial.com")).toEqual({
      reason: "Le domaine « gmial.com » ressemble à une faute de frappe.",
      proposed: "jeanne@gmail.com",
    });
    expect(emailProblem("jeanne@club.con")?.proposed).toBe("jeanne@club.com");
    expect(emailProblem("jeanne@example.test")).toBeNull();
  });

  it("un nom d'une traite se coupe en prénom et nom ; une liste se lit par ses valeurs", () => {
    expect(splitName("  Jeanne  de Exemple ")).toEqual({ givenName: "Jeanne", familyName: "de Exemple" });
    expect(splitName("Jeanne")).toEqual({ givenName: "Jeanne", familyName: null });
    expect(displayValue('[{"label":"work","value":"a@example.test"},{"label":null,"value":"b@example.test"}]')).toBe(
      "a@example.test, b@example.test",
    );
    expect(displayValue("Directrice")).toBe("Directrice");
  });
});
