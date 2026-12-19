import { describe, expect, it } from "vitest";
import { CATEGORY_COLORS, categoryColors } from "@/components/today/finances";
import { nextRenewal } from "@/domains/finances/today";
import type { LinkedAccount } from "@/domains/finances/consents";
import { forecastCards, project } from "@/domains/finances/projection";
import { perimeterFor } from "@/lib/today";

/** Plan unique 27 : le bloc Finances d'Aujourd'hui (M1). Données fictives. */

const account = (over: Partial<LinkedAccount>): LinkedAccount => ({
  connectorId: "actual-perso",
  remoteId: "courant",
  name: "Courant Exemple",
  budgetName: "Perso",
  expiresOn: null,
  consentDays: 180,
  remindedFor: null,
  bankSyncStatus: "ok",
  ...over,
});

describe("cartes M1", () => {
  it("parlent du mois sans le nommer, et d'aujourd'hui seulement si la synchro est du jour", () => {
    const p = project({ today: "2026-12-19", asOf: "2026-12-19", balanceCents: 100_000, past: [], planned: [] });
    expect(forecastCards(p, "aujourdhui", "Perso", "2026-12-19").map((c) => c.label)).toEqual([
      "Solde aujourd'hui",
      "Entrées du mois",
      "Sorties du mois",
      "Prévu au 31 décembre",
    ]);
    const stale = project({ today: "2026-12-19", asOf: "2026-12-16", balanceCents: 100_000, past: [], planned: [] });
    expect(forecastCards(stale, "aujourdhui", "Perso", "2026-12-19")[0]!.label).toBe("Solde au 16 décembre");
    // La page Finances garde ses libellés (étape 26).
    expect(forecastCards(p, "finances", "Perso").map((c) => c.label)).toContain("Entrées de décembre");
  });
});

describe("périmètre selon la casquette", () => {
  const ids = ["perso", "tigerstorm"];
  it("sans filtre le premier, sinon celui de la casquette ou de sa mère, sinon rien", () => {
    expect(perimeterFor("", ids)).toBe("perso");
    expect(perimeterFor("tigerstorm", ids)).toBe("tigerstorm");
    expect(perimeterFor("couple", ids, { couple: "perso" })).toBe("perso");
    expect(perimeterFor("pret", ids)).toBeNull();
    expect(perimeterFor("", [])).toBeNull();
  });
});

describe("couleurs des catégories", () => {
  it("suivent le nom, jamais deux fois la même, gris pour Autres et À classer", () => {
    const a = categoryColors(["Logement", "Courses", "Transport", "Sport", "Loisirs", "Autres"]);
    const b = categoryColors(["Courses", "Logement"]);
    const colored = ["Logement", "Courses", "Transport", "Sport", "Loisirs"].map((n) => a.get(n));
    expect(new Set(colored).size).toBe(5);
    for (const c of colored) expect(CATEGORY_COLORS).toContain(c);
    expect(a.get("Autres")).toBe("#6B7280");
    expect(categoryColors(["À classer"]).get("À classer")).toBe("#6B7280");
    // La couleur vient du nom : seule, une catégorie a toujours la même ; seule une collision la déplace.
    expect(categoryColors(["Logement"]).get("Logement")).toBe(categoryColors(["Logement"]).get("Logement"));
    expect(b.get("Courses")).toBe(categoryColors(["Courses"]).get("Courses"));
  });
});

describe("accès bancaire à renouveler", () => {
  const today = "2026-12-19";
  it("le plus proche dans les 30 jours, du bon périmètre ; la banque qui refuse d'abord", () => {
    const list = [
      account({ name: "Loin", expiresOn: "2027-03-01" }),
      account({ name: "Proche", expiresOn: "2027-01-11" }),
      account({ name: "Club", connectorId: "actual-club", expiresOn: "2026-12-20" }),
    ];
    expect(nextRenewal(list, ["actual-perso"], today)).toEqual({
      account: "Proche",
      expiresOn: "2027-01-11",
      inDays: 23,
      everyDays: 180,
      reauth: false,
    });
    expect(nextRenewal([...list, account({ name: "Refus", bankSyncStatus: "reauth-required" })], ["actual-perso"], today)).toMatchObject({
      account: "Refus",
      reauth: true,
    });
    expect(nextRenewal([account({ name: "Expiré", expiresOn: "2026-12-10" })], ["actual-perso"], today)).toMatchObject({ inDays: -9 });
    expect(nextRenewal([account({ expiresOn: "2027-03-01" })], ["actual-perso"], today)).toBeNull();
  });
});
