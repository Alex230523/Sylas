import { describe, expect, it } from "vitest";
import {
  exchangeSummary,
  isAutomaticAddress,
  looksLikePhone,
  looseNameKey,
  parseProposalKey,
  proposalKey,
  splitDisplayName,
} from "@/domains/crm/proposals-format";

/** Fiches proposées (29/12/2026) : ce qui se décide sans base. Noms et adresses fictifs. */
describe("fiches proposées : noms et clés", () => {
  it("sépare prénom et nom, dans les deux ordres", () => {
    expect(splitDisplayName("Camille Fictive")).toEqual({ givenName: "Camille", familyName: "Fictive" });
    expect(splitDisplayName("Fictive, Camille")).toEqual({ givenName: "Camille", familyName: "Fictive" });
    expect(splitDisplayName('"Lou de la Fiction" <lou@example.test>')).toEqual({ givenName: "Lou", familyName: "de la Fiction" });
    expect(splitDisplayName("Sam")).toEqual({ givenName: "Sam", familyName: "" });
  });

  it("n'invente pas un nom à partir d'une adresse, d'un numéro ou de rien", () => {
    expect(splitDisplayName("camille@example.test")).toEqual({ givenName: "", familyName: "" });
    expect(splitDisplayName("+32 470 00 00 00")).toEqual({ givenName: "", familyName: "" });
    expect(splitDisplayName(null)).toEqual({ givenName: "", familyName: "" });
    expect(splitDisplayName("   ")).toEqual({ givenName: "", familyName: "" });
  });

  it("reconnaît un numéro donné pour nom", () => {
    expect(looksLikePhone("+32 470 00 00 00")).toBe(true);
    expect(looksLikePhone("0470/00.00.00")).toBe(true);
    expect(looksLikePhone("Camille 2")).toBe(false);
    expect(looksLikePhone("12")).toBe(false);
  });

  it("écarte les adresses automatiques, garde les personnes", () => {
    for (const address of ["no-reply@example.test", "noreply@example.test", "ne-pas-repondre@example.test", "notifications@example.test"])
      expect(isAutomaticAddress(address)).toBe(true);
    for (const address of ["info@example.test", "support+123@example.test", "newsletter@example.test"])
      expect(isAutomaticAddress(address)).toBe(true);
    for (const address of ["camille@example.test", "informatique@example.test", "contactez.lou@example.test"])
      expect(isAutomaticAddress(address)).toBe(false);
  });

  it("rapproche deux noms sans accents, casse ni ordre", () => {
    expect(looseNameKey("Léa Témoin")).toBe(looseNameKey("TEMOIN lea"));
    expect(looseNameKey("Léa Témoin")).not.toBe(looseNameKey("Léa Témoine"));
  });

  it("fabrique et relit une clé ; refuse le reste", () => {
    expect(proposalKey("mail", "Camille@Example.test")).toBe("mail:camille@example.test");
    expect(parseProposalKey("mail:camille@example.test")).toEqual({ kind: "mail", ref: "camille@example.test" });
    expect(parseProposalKey("thread:11111111-1111-4111-8111-111111111111")?.kind).toBe("thread");
    expect(parseProposalKey("personne:1234")).toBeNull();
    expect(parseProposalKey("mail:")).toBeNull();
    expect(parseProposalKey("rien")).toBeNull();
  });

  it("accorde le résumé des échanges", () => {
    expect(exchangeSummary("mail", 1, 1)).toBe("1 mail reçu, 1 mail envoyé");
    expect(exchangeSummary("mail", 12, 5)).toBe("12 mails reçus, 5 mails envoyés");
    expect(exchangeSummary("thread", 3, 1)).toBe("3 messages reçus, 1 message envoyé");
  });
});
