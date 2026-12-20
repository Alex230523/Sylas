import { describe, expect, it } from "vitest";
import {
  countToCheck,
  coverageState,
  effectiveItems,
  emptyFields,
  extractCoverage,
  frenchDates,
  keepChecked,
  looksIllegible,
  sameContract,
} from "@/domains/documents/coverage-extract";
import { pdfPages } from "@/domains/documents/pdf-text";
import { FICTIVE_AMENDMENT, FICTIVE_CONTRACT, scannedPdf, textPdf } from "../support/fictive-pdf";

/** Plan unique 37 : lecture locale d'un contrat de couverture. Documents fictifs. */
const read = async (pages: string[][]) => extractCoverage((await pdfPages(new Uint8Array(textPdf(pages)))).texts);

describe("plan unique 37 : dates et lisibilité", () => {
  it("lit les dates écrites en chiffres ou en toutes lettres, refuse les dates impossibles", () => {
    expect(frenchDates("Du 01/01/2027 au 31.12.2027")).toEqual(["2027-01-01", "2027-12-31"]);
    expect(frenchDates("en vigueur le 1er janvier 2027, jusqu'au 30 juin 2028")).toEqual(["2027-01-01", "2028-06-30"]);
    expect(frenchDates("31/02/2027 ou 12/13/2027")).toEqual([]);
  });

  it("un texte fait surtout de signes, ou avec un caractère de remplacement, est illisible", () => {
    expect(looksIllegible("Ambulance : 250 € par transport")).toBe(false);
    expect(looksIllegible("#@%& ¤¤ ~~ ^^ ||")).toBe(true);
    expect(looksIllegible("Plafond \uFFFD\uFFFD €")).toBe(true);
  });
});

describe("plan unique 37 : contrat fictif (PDF à texte)", () => {
  it("chaque valeur proposée renvoie à sa page et à sa ligne", async () => {
    const r = await read(FICTIVE_CONTRACT);
    expect(r).toMatchObject({ kind: "contract", pages: 3, illegiblePages: [], unreadable: false });
    expect(r.fields.insurer).toMatchObject({
      value: "Mutualité Exemple",
      status: "proposed",
      citations: [{ page: 1, excerpt: "Organisme : Mutualité Exemple" }],
    });
    expect(r.fields.contractNumber.value).toBe("HX-2027-0042");
    expect(r.fields.periodStart).toMatchObject({ value: "2027-01-01", citations: [{ page: 1, excerpt: "Date d'effet : 01/01/2027" }] });
    expect(r.fields.periodEnd.value).toBe("2027-12-31");
    expect(r.fields.guarantees.items.map((i) => [i.citation?.page, i.text])).toEqual([
      [2, "Hospitalisation en chambre commune : 100 % des frais, plafond 2 500 € par an"],
      [2, "Frais pré- et post-hospitaliers : 80 %, 30 jours avant et 90 jours après"],
      [2, "Ambulance : 250 € par transport"],
    ]);
    expect(r.fields.exclusions.items.map((i) => i.text)).toEqual([
      "Chirurgie esthétique sans indication médicale",
      "Séjours en maison de repos",
    ]);
    expect(r.fields.proofs.items.map((i) => i.text)).toEqual(["Facture originale de l'hôpital", "Attestation de soins"]);
    expect(r.fields.procedure).toMatchObject({ status: "proposed", citations: [{ page: 3 }] });
    expect(r.fields.deadlines.items.map((i) => i.text)).toEqual([
      "Déclarer l'hospitalisation dans les 30 jours",
      "Stage d'attente de 6 mois pour les maladies préexistantes",
    ]);
    expect(countToCheck(r.fields)).toBe(0);
  });

  it("absent ou contradictoire : « à vérifier », sans valeur devinée", async () => {
    const r = await read([
      ["Organisme : Mutualité Exemple", "Date d'effet : 01/01/2027"],
      ["Organisme : Assurance Fictive SA", "Date d'effet : 1er janvier 2027", "Échéance : à définir"],
    ]);
    expect(r.fields.insurer).toMatchObject({ value: null, status: "to_check", reason: "contradictory" });
    expect(r.fields.insurer.candidates.map((c) => [c.value, c.citation.page])).toEqual([
      ["Mutualité Exemple", 1],
      ["Assurance Fictive SA", 2],
    ]);
    // La même date écrite deux fois autrement n'est pas une contradiction.
    expect(r.fields.periodStart).toMatchObject({ value: "2027-01-01", status: "proposed" });
    expect(r.fields.periodStart.citations).toHaveLength(2);
    // Un libellé de fin sans date lisible : illisible, et surtout pas une échéance supposée.
    expect(r.fields.periodEnd).toMatchObject({ value: null, status: "to_check", reason: "illegible" });
    expect(r.fields.guarantees).toMatchObject({ items: [], status: "to_check", reason: "absent" });
    expect(r.fields.contractNumber.reason).toBe("absent");
  });

  it("un délai écrit hors de la section Délais est relevé aussi", async () => {
    const r = await read([["Organisme : Mutualité Exemple", "Procédure", "Envoyer le formulaire au plus tard 60 jours après la sortie."]]);
    expect(r.fields.deadlines.items.map((i) => [i.citation?.page, i.text])).toEqual([
      [1, "Envoyer le formulaire au plus tard 60 jours après la sortie."],
    ]);
  });
});

describe("plan unique 37 : scan, avenant, doublon", () => {
  it("un scan sans texte : rien n'est proposé, tout est à vérifier (illisible)", async () => {
    const r = extractCoverage((await pdfPages(new Uint8Array(scannedPdf()))).texts);
    expect(r).toMatchObject({ unreadable: true, illegiblePages: [1] });
    expect(countToCheck(r.fields)).toBe(9);
    expect(r.fields.insurer.reason).toBe("illegible");
  });

  it("une page scannée au milieu d'un contrat lisible est signalée", () => {
    const r = extractCoverage(["Organisme : Mutualité Exemple\nDate d'effet : 01/01/2027", "", "Exclusions\n- Séjours en maison de repos"]);
    expect(r.illegiblePages).toEqual([2]);
    expect(r.unreadable).toBe(false);
  });

  it("un avenant se reconnaît, et ses garanties remplacent celles du contrat qui portent le même nom", async () => {
    const base = await read(FICTIVE_CONTRACT);
    const amendment = await read(FICTIVE_AMENDMENT);
    expect(amendment.kind).toBe("amendment");
    expect(amendment.fields.contractNumber.value).toBe("HX-2027-0042");
    const effective = effectiveItems(base.fields.guarantees.items, [
      { documentId: "avenant", effectiveOn: amendment.fields.periodStart.value, items: amendment.fields.guarantees.items },
    ]);
    expect(effective.map((i) => [i.text.slice(0, 40), i.fromAmendment])).toEqual([
      ["Hospitalisation en chambre commune : 100", "avenant"],
      ["Frais pré- et post-hospitaliers : 80 %, ", null],
      ["Ambulance : 250 € par transport", null],
    ]);
    expect(effective[0]!.text).toContain("4 000 €");
    expect(sameContract(base.fields, base.kind, amendment.fields, amendment.kind)).toBe(false);
  });

  it("doublon : même numéro, même nature et même date d'effet", async () => {
    const a = await read(FICTIVE_CONTRACT);
    const b = await read(FICTIVE_CONTRACT);
    expect(sameContract(a.fields, "contract", b.fields, "contract")).toBe(true);
    expect(sameContract(a.fields, "contract", emptyFields(), "contract")).toBe(false);
  });

  it("une nouvelle lecture garde ce qu'Alex a vérifié ou saisi", async () => {
    const first = await read(FICTIVE_CONTRACT);
    first.fields.insurer = { ...first.fields.insurer, status: "confirmed" };
    first.fields.periodEnd = { value: "2028-12-31", status: "manual", reason: null, citations: [], candidates: [] };
    const again = keepChecked(first.fields, emptyFields());
    expect(again.insurer).toMatchObject({ value: "Mutualité Exemple", status: "confirmed" });
    expect(again.periodEnd).toMatchObject({ value: "2028-12-31", status: "manual" });
    expect(again.guarantees.status).toBe("to_check");
  });
});

describe("plan unique 37 : état d'une fiche", () => {
  it("une valeur lue n'est jamais présentée comme vérifiée", () => {
    expect(coverageState(0, 9)).toBe("9 proposées, à relire");
    expect(coverageState(2, 1)).toBe("2 à vérifier · 1 proposée, à relire");
    expect(coverageState(0, 0)).toBe("Tout est vérifié ou saisi");
  });
});
