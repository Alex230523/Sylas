import { describe, expect, it } from "vitest";
import {
  canMove,
  CLAIM_STATUSES,
  deadlineFrom,
  employmentInsuranceHint,
  isEmploymentContract,
  needsReminder,
  parseDelay,
  REMINDER_TITLES,
  reminderOn,
} from "@/domains/documents/employment-insurance";
import { pdfPages } from "@/domains/documents/pdf-text";
import { FICTIVE_CONTRACT, FICTIVE_EMPLOYMENT, textPdf } from "../support/fictive-pdf";

/** Plan unique 38 : assurance de l'employeur et remboursements (fonctions pures). Documents fictifs. */
const pages = async (p: string[][]) => (await pdfPages(new Uint8Array(textPdf(p)))).texts;

describe("plan unique 38 : contrat de travail", () => {
  it("relève la mention d'assurance collective et l'annexe citée, avec leurs pages", async () => {
    const hint = employmentInsuranceHint(await pages(FICTIVE_EMPLOYMENT));
    expect(hint).toEqual({
      mentions: [{ page: 2, excerpt: "Le travailleur bénéficie de l'assurance hospitalisation collective de l'employeur," }],
      annexes: [{ label: "annexe 3", citation: { page: 2, excerpt: "selon le règlement repris en annexe 3." } }],
    });
  });

  it("rien pour un contrat de travail sans assurance, ni pour une police qui n'est pas un contrat de travail", async () => {
    expect(employmentInsuranceHint(["Contrat de travail fictif\nEmployeur : Exemple SA\nSalaire : 3 000 €"])).toBeNull();
    const mutuelle = await pages(FICTIVE_CONTRACT);
    expect(isEmploymentContract(mutuelle)).toBe(false);
    expect(employmentInsuranceHint(mutuelle)).toBeNull();
  });

  it("une assurance mentionnée sans annexe donne une mention, sans annexe à demander", () => {
    const hint = employmentInsuranceHint(["Contrat de travail\nL'employé est affilié à l'assurance groupe de la société."]);
    expect(hint?.mentions).toHaveLength(1);
    expect(hint?.annexes).toEqual([]);
  });
});

describe("plan unique 38 : délais et rappels", () => {
  it("lit la durée d'une clause ; une carence ou une clause sans durée n'en donne pas", () => {
    expect(parseDelay("Déclarer le sinistre dans les 30 jours")).toEqual({ days: 30 });
    expect(parseDelay("au plus tard 2 mois après la sortie")).toEqual({ months: 2 });
    expect(parseDelay("endéans les 6 semaines")).toEqual({ days: 42 });
    expect(parseDelay("Stage d'attente de 6 mois")).toBeNull();
    expect(parseDelay("dans un délai raisonnable")).toBeNull();
  });

  it("la limite part du fait déclencheur ; un mois ajouté au 31 tombe en fin de mois suivant", () => {
    expect(deadlineFrom("2027-03-10", { days: 30 })).toBe("2027-04-09");
    expect(deadlineFrom("2027-01-31", { months: 1 })).toBe("2027-02-28");
    expect(deadlineFrom("2027-11-15", { months: 2 })).toBe("2028-01-15");
  });

  it("le rappel tombe une semaine avant, jamais dans le passé ni après la limite", () => {
    expect(reminderOn("2027-04-09", "2027-03-10", "2027-03-11")).toBe("2027-04-02");
    expect(reminderOn("2027-04-09", "2027-03-10", "2027-04-05")).toBe("2027-04-05");
    expect(reminderOn("2027-04-09", "2027-03-10", "2027-04-20")).toBe("2027-04-09");
  });

  it("les passages d'état : on envoie avant d'être remboursé ; seuls préparer et compléter méritent un rappel", () => {
    expect(canMove("to_prepare", "reimbursed")).toBe(false);
    expect(canMove("to_prepare", "sent")).toBe(true);
    expect(canMove("sent", "info_requested")).toBe(true);
    expect(canMove("info_requested", "reimbursed")).toBe(false);
    expect(canMove("refused", "sent")).toBe(true);
    expect(CLAIM_STATUSES.filter(needsReminder)).toEqual(["to_prepare", "info_requested"]);
  });

  it("les titres de rappel ne disent rien de médical", () => {
    for (const title of Object.values(REMINDER_TITLES)) expect(title).not.toMatch(/hospital|soin|maladie|médic|santé/i);
  });
});
