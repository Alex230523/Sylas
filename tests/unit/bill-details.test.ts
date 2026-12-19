import { describe, expect, it } from "vitest";
import { communicationDigits, findAmountDue, findIban, findStructuredCommunication } from "@/domains/mail/bill-details";

describe("ce qu'une facture reçue par mail dit d'elle-même (plan unique 21)", () => {
  it("garde une communication structurée seulement si sa clé est juste", () => {
    expect(findStructuredCommunication("Communication : +++123/4567/89002+++ merci")).toBe("+++123/4567/89002+++");
    // Écrite avec des étoiles et des espaces, elle reste la même.
    expect(findStructuredCommunication("*** 090 / 0000 / 00151 ***")).toBe("+++090/0000/00151+++");
    // Reste nul : la clé vaut 97.
    expect(findStructuredCommunication("+++000/0000/00097+++")).toBe("+++000/0000/00097+++");
    expect(findStructuredCommunication("+++123/4567/89003+++")).toBeNull();
    expect(findStructuredCommunication("Référence 123/4567/89002")).toBeNull();
    expect(findStructuredCommunication(null)).toBeNull();
    // Une première fausse, une seconde juste : la juste.
    expect(findStructuredCommunication("+++123/4567/89003+++ ou +++456/0012/34553+++")).toBe("+++456/0012/34553+++");
    expect(communicationDigits("+++123/4567/89002+++")).toBe("123456789002");
  });

  it("garde un IBAN seulement si sa clé est juste, écrit par groupes de quatre", () => {
    expect(findIban("À verser sur BE68 5390 0754 7034 avant le 31.")).toBe("BE68 5390 0754 7034");
    expect(findIban("IBAN: BE68539007547034")).toBe("BE68 5390 0754 7034");
    expect(findIban("IBAN: BE68 5390 0754 7035")).toBeNull();
    expect(findIban("FR14 2004 1010 0505 0001 3M02 606")).toBe("FR14 2004 1010 0505 0001 3M02 606");
    expect(findIban("Numéro client BE12")).toBeNull();
  });

  it("lit le montant à payer quand il est seul, et rien dans le doute", () => {
    expect(findAmountDue("Montant à payer : 45,00 €")).toBe(4500);
    expect(findAmountDue("Total à payer: € 1.234,56")).toBe(123456);
    expect(findAmountDue("Amount due 89.90 EUR")).toBe(8990);
    expect(findAmountDue("Montant : 1 200 €")).toBe(120000);
    // « à payer » l'emporte sur les totaux.
    expect(findAmountDue("Total HTVA 100,00 €\nTotal TVAC 121,00 €\nNet à payer 121,00 €")).toBe(12100);
    // Deux totaux différents, rien « à payer » : ambigu.
    expect(findAmountDue("Total HTVA 100,00 €\nTotal TVAC 121,00 €")).toBeNull();
    // Un nombre sans devise n'est pas un montant.
    expect(findAmountDue("Montant de la commande n° 4512")).toBeNull();
    expect(findAmountDue("Votre facture est disponible.")).toBeNull();
  });
});
