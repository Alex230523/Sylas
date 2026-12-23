import { describe, expect, it } from "vitest";
import { asksForReply, classifyIncoming, excerptAround, matchReason, nudgeParagraphs } from "@/domains/mail/followup-rules";

const incoming = (subject: string, from = "camille@example.test", isBulk = false) => classifyIncoming({ from, subject, isBulk });

describe("ce qui est une réponse", () => {
  it("distingue réponse, réponse automatique et échec de livraison", () => {
    expect(incoming("Re: Licences 2027")).toBe("reply");
    expect(incoming("Réponse automatique : Licences 2027")).toBe("auto");
    expect(incoming("Automatic reply: Licences 2027")).toBe("auto");
    expect(incoming("Absence du 23 au 28 décembre")).toBe("auto");
    expect(incoming("Re: Licences 2027", "helpdesk@example.test", true)).toBe("auto");
    expect(incoming("Undeliverable: Licences 2027")).toBe("failed");
    expect(incoming("Votre message", "MAILER-DAEMON@mail.example.test")).toBe("failed");
  });
  it("ne prend pas un sujet qui parle d'absence pour une réponse automatique", () => {
    expect(incoming("Absences des joueurs samedi")).toBe("reply");
    expect(incoming("Absence de preuve de paiement")).toBe("reply");
    expect(incoming("Re: Certificat d'absence")).toBe("reply");
  });
});

describe("ce qui demande une réponse", () => {
  it("reconnaît une question ou une demande, en trois langues", () => {
    expect(asksForReply("Bonjour,\nPeux-tu me confirmer l'heure ?")).toBe(true);
    expect(asksForReply("Merci de me transmettre le devis.")).toBe(true);
    expect(asksForReply("Could you send the invoice")).toBe(true);
    expect(asksForReply("Kunt u dit bevestigen")).toBe(true);
  });
  it("ignore un simple envoi, la citation et le « ? » d'une adresse", () => {
    expect(asksForReply("Voici la feuille de match. Bonne journée.")).toBe(false);
    expect(asksForReply("Bien reçu.\n> Peux-tu confirmer ?")).toBe(false);
    expect(asksForReply("Le lien : https://example.test/page?id=4")).toBe(false);
  });
});

describe("réponse possible ailleurs", () => {
  const mail = { subject: "Re: Licences 2027", body: "Bonjour Camille, peux-tu valider les certificats médicaux des joueurs ?" };
  it("exige un mot du sujet, ou deux de la demande", () => {
    expect(matchReason(mail, "Pour la licence c'est ok !")).toEqual({ subject: ["licences"], body: [] });
    expect(matchReason(mail, "Les certificats des joueurs sont bons")?.body).toHaveLength(2);
    expect(matchReason(mail, "J'ai vu les joueurs hier")).toBeNull();
  });
  it("ne se contente ni d'un prénom, ni d'une formule, ni d'une année", () => {
    expect(matchReason(mail, "Bonjour, on se voit demain ? Camille", ["Camille Exemple"])).toBeNull();
    expect(matchReason({ subject: "Camille", body: "" }, "Camille arrive", ["Camille Exemple"])).toBeNull();
    expect(matchReason(mail, "Bonne année 2027 !")).toBeNull();
  });
  it("coupe un extrait court autour du mot commun", () => {
    const long = `${"Bla ".repeat(80)}la licence est validée ${"fin ".repeat(80)}`;
    const cut = excerptAround(long, ["licences"]);
    expect(cut).toContain("la licence est validée");
    expect(cut.length).toBeLessThan(180);
  });
});

it("prépare une relance avec ce qui manque encore", () => {
  expect(nudgeParagraphs({ subject: "Re: Licences", days: 6, remaining: "les deux certificats" })).toEqual([
    "Bonjour,",
    "Je reviens vers vous au sujet de « Licences », envoyé il y a 6 jours.",
    "Il me manque encore : les deux certificats",
    "Merci d'avance et bonne journée.",
  ]);
});
