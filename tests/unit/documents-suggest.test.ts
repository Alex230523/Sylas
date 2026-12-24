import { describe, expect, it } from "vitest";
import { isEmptySuggestion, suggestFromFileName } from "../../src/domains/documents/suggest";

const today = "2026-12-24";

describe("proposition au dépôt d'un document, d'après le nom du fichier", () => {
  it("propose la catégorie, le titre et la date", () => {
    expect(suggestFromFileName("Facture_location_salle_2026-12-03.pdf", today)).toEqual({
      category: "facture",
      title: "Facture location salle",
      documentDate: "2026-12-03",
      expiresOn: null,
      expiryNote: null,
    });
    expect(suggestFromFileName("contrat-mutuelle.PDF", today)).toMatchObject({
      category: "contrat",
      title: "Contrat mutuelle",
      documentDate: null,
    });
    expect(suggestFromFileName("Passeport Démo.jpg", today).category).toBe("identite");
    expect(suggestFromFileName("ordonnance kiné.pdf", today).category).toBe("sante");
    expect(suggestFromFileName("Attestation d'assurance.pdf", today).category).toBe("administratif");
  });

  it("lit les dates écrites de plusieurs façons, et refuse celles qui n'existent pas", () => {
    expect(suggestFromFileName("facture 20261203.pdf", today).documentDate).toBe("2026-12-03");
    expect(suggestFromFileName("facture 03-12-2026.pdf", today).documentDate).toBe("2026-12-03");
    expect(suggestFromFileName("facture 03.12.26.pdf", today).documentDate).toBe("2026-12-03");
    expect(suggestFromFileName("facture 2026-13-45.pdf", today).documentDate).toBeNull();
    // Une date à venir n'est pas la date du document.
    expect(suggestFromFileName("contrat 2027-06-01.pdf", today).documentDate).toBeNull();
  });

  it("une garantie datée reçoit une échéance à deux ans, avec sa raison", () => {
    const s = suggestFromFileName("Garantie perceuse 2026-01-12.pdf", today);
    expect(s).toMatchObject({ category: "garantie", documentDate: "2026-01-12", expiresOn: "2028-01-12" });
    expect(s.expiryNote).toContain("à vérifier");
    expect(suggestFromFileName("Garantie perceuse.pdf", today).expiresOn).toBeNull();
    // « Facture de garantie » : le mot le plus long l'emporte.
    expect(suggestFromFileName("facture garantie lave-linge.pdf", today).category).toBe("garantie");
    expect(suggestFromFileName("certificat médical.pdf", today).category).toBe("sante");
  });

  it("ne propose rien pour un nom d'appareil photo ou de scanner", () => {
    const s = suggestFromFileName("IMG_4521.HEIC", today);
    expect(s).toEqual({ category: null, title: null, documentDate: null, expiresOn: null, expiryNote: null });
    expect(isEmptySuggestion(s)).toBe(true);
    expect(suggestFromFileName("Scan 0003.pdf", today).title).toBeNull();
    expect(isEmptySuggestion(suggestFromFileName("facture.pdf", today))).toBe(false);
  });
});
