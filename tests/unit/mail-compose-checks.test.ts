import { describe, expect, it } from "vitest";
import { amountsOf, sendChecks, weekdayMismatches, type SendCheckInput } from "@/domains/mail/compose-checks";
import { chooseAccount } from "@/domains/mail/account-choice";
import { replyRecipients } from "@/domains/mail/compositions";
import { sendFormatOf, textOnlyLosses } from "@/domains/mail/send-format";
import { forwardQuote, forwardSubject } from "@/domains/mail/mime";
import type { ComposeDoc } from "@/domains/mail/compose-doc";

/** Contrôles avant envoi, compte proposé, réponse à tous, transfert, voie texte seul (Communication V7, 07B). */
const base: SendCheckInput = {
  text: "",
  kind: "new",
  to: [{ name: "Marie Dupont", address: "marie@example.test" }],
  cc: [],
  bcc: [],
  originalText: null,
  attachments: 0,
  originalAttachments: 0,
  today: "2026-12-22",
  connectorId: "gmail-a",
  contextId: null,
  projectUsage: [],
  accountLabels: { "gmail-a": "Gmail perso", "outlook-b": "Outlook club" },
};
const codes = (patch: Partial<SendCheckInput>) => sendChecks({ ...base, ...patch }).map((c) => c.code);

describe("contrôles avant envoi", () => {
  it("rien à dire sur un mail ordinaire", () => {
    expect(codes({ text: "Bonjour Marie,\n\nÀ samedi au club.\n\nAlex" })).toEqual([]);
  });

  it("pièce jointe promise et absente ; pièces d'un mail transféré non reprises", () => {
    expect(codes({ text: "Voici la feuille ci-jointe." })).toEqual(["attachment_promised"]);
    expect(codes({ text: "Je vous envoie le PV en pièce jointe." })).toEqual(["attachment_promised"]);
    expect(codes({ text: "Voir PJ" })).toEqual(["attachment_promised"]);
    expect(codes({ text: "Voici la feuille ci-jointe.", attachments: 1 })).toEqual([]);
    expect(sendChecks({ ...base, kind: "forward", originalAttachments: 2 })[0]!.message).toBe(
      "2 pièces jointes du mail transféré ont été retirées : elles ne partiront pas.",
    );
  });

  it("compte inhabituel pour le projet, seulement s'il n'y a jamais servi", () => {
    const usage = [{ connectorId: "outlook-b", count: 12 }];
    expect(sendChecks({ ...base, contextId: "tigerstorm", projectUsage: usage })[0]!.message).toContain("« Outlook club » (12 mails)");
    expect(codes({ contextId: "tigerstorm", projectUsage: [...usage, { connectorId: "gmail-a", count: 1 }] })).toEqual([]);
    expect(codes({ contextId: "tigerstorm", projectUsage: [{ connectorId: "outlook-b", count: 2 }] })).toEqual([]);
  });

  it("politesse : « Monsieur » avec tutoiement ou bises, mélange tu / vous pour une personne", () => {
    expect(codes({ text: "Bonjour Monsieur,\nTu peux m'envoyer le contrat ?" })).toEqual(["politeness"]);
    expect(codes({ text: "Bonjour Madame,\nMerci.\nBises" })).toEqual(["politeness"]);
    expect(codes({ text: "Salut Marie,\nTu viens ? Votre place est réservée." })).toEqual(["politeness"]);
    // À plusieurs, « vous » est un pluriel normal.
    expect(codes({ text: "Salut Marie,\nTu viens ? Je vous attends tous.", cc: [{ name: null, address: "b@example.test" }] })).toEqual([]);
  });

  it("prénom qui ne correspond pas au destinataire", () => {
    expect(sendChecks({ ...base, text: "Bonjour Sophie,\n\nMerci." })[0]!.message).toBe(
      "Tu salues « Sophie », mais le destinataire s'appelle Marie Dupont.",
    );
    expect(codes({ text: "Bonjour marie,\n" })).toEqual([]);
    expect(codes({ text: "Bonjour à tous,\n" })).toEqual([]);
    expect(codes({ text: "Bonjour Sophie,", to: [{ name: null, address: "x@example.test" }] })).toEqual([]);
  });

  it("jour et date incompatibles, l'année venant de la date du jour", () => {
    expect(weekdayMismatches("Rendez-vous lundi 23 décembre à 10 h", "2026-12-22")).toEqual([
      { written: "lundi 23 décembre", actual: "mercredi", date: "23 décembre 2026" },
    ]);
    expect(weekdayMismatches("mercredi 23 décembre", "2026-12-22")).toEqual([]);
    // Sans année, janvier qui suit désigne l'année prochaine : le 4 janvier 2027 est un lundi.
    expect(weekdayMismatches("lundi 4 janvier", "2026-12-22")).toEqual([]);
    expect(weekdayMismatches("samedi 2/01/2027", "2026-12-22")).toEqual([]);
    expect(weekdayMismatches("vendredi 2/01", "2026-12-22")[0]!.actual).toBe("samedi");
    expect(codes({ text: "On se voit vendredi 24 décembre ?" })).toEqual(["weekday"]);
  });

  it("montant absent du mail d'origine (réponse, transfert)", () => {
    expect(amountsOf("Total 1 250,50 € ; acompte €100 et 12.50 EUR")).toEqual([125050, 10000, 1250]);
    const reply = { kind: "reply" as const, originalText: "La facture s'élève à 125,50 €." };
    expect(sendChecks({ ...base, ...reply, text: "Je paie les 120 € demain." })[0]!.message).toBe(
      "Le montant 120 € n'apparaît pas dans le mail d'origine (125,50 €).",
    );
    expect(codes({ ...reply, text: "Je paie les 125,50 € demain." })).toEqual([]);
    expect(codes({ text: "Je paie 120 €." })).toEqual([]);
  });

  it("réponse à beaucoup de monde ; contenu privé nommé sans être recopié", () => {
    const many = Array.from({ length: 6 }, (_, i) => ({ name: null, address: `p${i}@example.test` }));
    expect(codes({ kind: "reply", to: many.slice(0, 1), cc: many.slice(1) })).toEqual(["wide_reply"]);
    const checks = sendChecks({ ...base, text: "Mon IBAN : BE68 5390 0754 7034. Mot de passe : soleil" });
    expect(checks.map((c) => c.code)).toEqual(["private"]);
    expect(checks[0]!.message).toContain("un numéro de compte (IBAN), un mot de passe ou un code secret");
    expect(checks[0]!.message).not.toContain("BE68");
    expect(checks[0]!.message).not.toContain("soleil");
  });
});

describe("compte proposé", () => {
  const enabled = ["gmail-a", "outlook-b"];
  it("le compte du projet, sinon l'habituel du projet, sinon celui des destinataires", () => {
    expect(chooseAccount({ enabled, projectAccount: "outlook-b", projectUsage: [], recipientUsage: [] }).suggested).toBe("outlook-b");
    expect(
      chooseAccount({ enabled, projectAccount: null, projectUsage: [{ connectorId: "gmail-a", count: 4 }], recipientUsage: [] }).reason,
    ).toBe("Compte habituel de ce projet (4 mails)");
    expect(
      chooseAccount({ enabled, projectAccount: null, projectUsage: [], recipientUsage: [{ connectorId: "outlook-b", count: 3 }] })
        .suggested,
    ).toBe("outlook-b");
    // Un seul mail ne fait pas une habitude.
    expect(
      chooseAccount({ enabled, projectAccount: null, projectUsage: [], recipientUsage: [{ connectorId: "outlook-b", count: 1 }] })
        .suggested,
    ).toBeNull();
  });

  it("projet et destinataires en désaccord : pas de choix silencieux", () => {
    const choice = chooseAccount({
      enabled,
      projectAccount: "outlook-b",
      projectUsage: [],
      recipientUsage: [{ connectorId: "gmail-a", count: 5 }],
    });
    expect(choice.suggested).toBeNull();
    expect(choice.conflict.map((c) => c.connectorId)).toEqual(["outlook-b", "gmail-a"]);
  });
});

describe("réponse à tous, transfert, texte seul", () => {
  it("répondre à tous : « Répondre à » ou l'expéditeur, les autres en copie, sans soi ni doublon", () => {
    const original = {
      from: { name: "Camille", address: "camille@example.test" },
      replyTo: [],
      to: [
        { name: "Alex", address: "Alex@Example.test" },
        { name: "Bo", address: "bo@example.test" },
      ],
      cc: [
        { name: null, address: "CAMILLE@example.test" },
        { name: null, address: "bo@example.test" },
        { name: null, address: "lea@example.test" },
      ],
    };
    expect(replyRecipients(original, "alex@example.test", false)).toEqual({ to: [original.from], cc: [] });
    expect(replyRecipients(original, "alex@example.test", true).cc.map((a) => a.address)).toEqual(["bo@example.test", "lea@example.test"]);
  });

  it("transfert : objet et en-tête du message transféré", () => {
    expect(forwardSubject("Réunion")).toBe("Fwd: Réunion");
    expect(forwardSubject("TR : Réunion")).toBe("TR : Réunion");
    const quote = forwardQuote({
      from: { name: "Camille", address: "camille@example.test" },
      to: [{ name: null, address: "alex@example.test" }],
      cc: [],
      sentAt: new Date("2026-12-21T09:00:00Z"),
      subject: "Réunion",
      bodyText: "Ligne 1\nLigne 2",
    });
    expect(quote.split("\n").slice(0, 3)).toEqual([
      "---------- Message transféré ----------",
      "De : Camille <camille@example.test>",
      expect.stringMatching(/^Date : /),
    ]);
    expect(quote).toContain("Objet : Réunion\nÀ : alex@example.test\n\nLigne 1\nLigne 2");
  });

  it("voie d'envoi : HTML chez Gmail et Outlook, texte seul sur réglage ; ce qui serait perdu est dit", () => {
    expect(sendFormatOf("gmail", {})).toBe("html");
    expect(sendFormatOf("outlook-graph", null)).toBe("html");
    expect(sendFormatOf("gmail", { sendFormat: "text" })).toBe("text");
    const plain: ComposeDoc = { v: 2, blocks: [{ id: "p", type: "paragraph", runs: [{ text: "Bonjour" }] }] };
    expect(textOnlyLosses(plain)).toEqual([]);
    const rich: ComposeDoc = {
      v: 2,
      blocks: [
        {
          id: "p",
          type: "paragraph",
          runs: [
            { text: "Bonjour", b: true },
            { text: "lien", href: "https://example.test" },
          ],
        },
        {
          id: "b",
          type: "button",
          label: "OK",
          href: "https://example.test",
          fill: "solid",
          bg: "#1d4ed8",
          fg: "#ffffff",
          align: "left",
          size: "normal",
          width: "auto",
        },
      ],
    };
    expect(textOnlyLosses(rich)).toEqual([
      "Le bouton devient « Libellé — adresse ».",
      "Les liens deviennent « texte (adresse) ».",
      "Gras, italique, souligné, barré, tailles et couleurs disparaissent.",
    ]);
  });
});
