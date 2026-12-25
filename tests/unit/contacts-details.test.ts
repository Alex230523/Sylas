import { describe, expect, it } from "vitest";
import { formatIban, isValidBic, isValidIban, maskIban, qrUnavailable, transferQrText } from "@/domains/crm/bank-format";
import { PLATFORMS } from "@/domains/crm/catalog";
import { factInput } from "@/domains/crm/person-facts";
import { PERSON_FIELD_IDS, SINGLE_FIELDS, timeIn } from "@/domains/crm/person-fields";
import { PLATFORM_INFO, isForeignProfile, profileUrl } from "@/domains/crm/profiles";
import { qrMatrix } from "@/lib/qr";

/** Étape 14A : règles pures des détails, des profils et des comptes. IBAN d'exemple des documentations publiques. */
const IBAN = "BE68539007547034";

describe("IBAN", () => {
  it("vérifie la forme, la longueur du pays et la clé ; masque tout sauf quatre caractères", () => {
    for (const ok of ["BE68 5390 0754 7034", "be68-5390-0754-7034", "FR1420041010050500013M02606", "GB82 WEST 1234 5698 7654 32"])
      expect(isValidIban(ok)).toBe(true);
    for (const ko of ["BE69539007547034", "BE6853900754703", "68539007547034", "", "BE68 5390 0754 7034 0"])
      expect(isValidIban(ko)).toBe(false);
    expect(maskIban(IBAN)).toBe("•••• 7034");
    expect(formatIban(IBAN)).toBe("BE68 5390 0754 7034");
    expect(isValidBic("GEBABEBB")).toBe(true);
    expect(isValidBic("GEBA")).toBe(false);
  });

  it("QR de virement européen : euros et espace SEPA seulement, une ligne par champ", () => {
    const bank = { holder: "Lou\nFictive", bank: null, iban: IBAN, bic: null, currency: "EUR" };
    const text = transferQrText(bank, { cents: 1250, message: "Cadeau commun" });
    expect(text).toBe(`BCD\n002\n1\nSCT\n\nLou Fictive\n${IBAN}\nEUR12.50\n\n\nCadeau commun`);
    expect(transferQrText(bank, { cents: null, message: "" })).toBe(`BCD\n002\n1\nSCT\n\nLou Fictive\n${IBAN}`);
    expect(qrMatrix(text)).not.toBeNull();
    expect(qrUnavailable(bank)).toBeNull();
    expect(qrUnavailable({ ...bank, currency: "CHF" })).toContain("euros");
    expect(qrUnavailable({ ...bank, iban: "TR330006100519786457841326" })).toContain("SEPA");
  });
});

describe("Profils", () => {
  it("treize plateformes ; un pseudonyme mène à la page publique quand elle existe", () => {
    expect(PLATFORMS).toHaveLength(13);
    expect(Object.keys(PLATFORM_INFO).sort()).toEqual([...PLATFORMS].sort());
    expect(profileUrl("instagram", "@lou.fictive")).toBe("https://www.instagram.com/lou.fictive");
    expect(profileUrl("whatsapp", "+32 470 00 00 00")).toBe("https://wa.me/32470000000");
    expect(profileUrl("strava", "strava.com/athletes/12")).toBe("https://strava.com/athletes/12");
    expect(profileUrl("teams", "lou@example.test")).toBeNull();
    expect(profileUrl("slack", "U0FICTIF")).toBeNull();
  });
  it("une adresse étrangère ou piégée n'est jamais un lien", () => {
    for (const bad of [
      "javascript:alert(1)//linkedin.com/",
      "https://linkedin.com.pirate.example.test/in/lou",
      "https://linkedin.com@pirate.example.test/",
      "https://pirate.example.test/linkedin.com",
    ]) {
      expect(profileUrl("linkedin", bad)).toBeNull();
      expect(isForeignProfile("linkedin", bad)).toBe(true);
    }
    expect(isForeignProfile("discord", "lou.fictive")).toBe(false);
  });
});

describe("Détails", () => {
  it("liste fermée ; date et fuseau vérifiés", () => {
    const base = { personId: "11111111-1111-4111-8111-111111111111" };
    expect(PERSON_FIELD_IDS).toHaveLength(23);
    expect(SINGLE_FIELDS).toContain("met_on");
    expect(factInput.safeParse({ ...base, field: "iban", value: "x" }).success).toBe(false);
    expect(factInput.safeParse({ ...base, field: "met_on", value: "hier" }).success).toBe(false);
    expect(factInput.safeParse({ ...base, field: "met_on", value: "2024-05-01" }).success).toBe(true);
    expect(factInput.safeParse({ ...base, field: "timezone", value: "Belgique/Ici" }).success).toBe(false);
    expect(timeIn("Asia/Tokyo", new Date("2026-01-01T00:00:00Z"))).toBe("09:00");
  });
});
