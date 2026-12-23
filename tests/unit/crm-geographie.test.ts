import { describe, expect, it } from "vitest";
import { addressCountry, addressKind, addressRows, formatAddress, mapsUrl } from "@/domains/crm/geography";
import { buildVCard, contactFingerprint, parseVCard, patchVCard, type PostalAddress } from "@/domains/crm/vcard";

/** Communication V7, étape 09A (C9) : les adresses des vCards et les règles de géographie, sans base. */
const CARD = [
  "BEGIN:VCARD",
  "VERSION:3.0",
  "N:Exemple;Jeanne;;;",
  "FN:Jeanne Exemple",
  "item1.ADR;type=HOME;type=pref:;;Rue Fictive 1;Bruxelles;;1000;Belgique",
  "item1.X-ABADR:be",
  "ADR;TYPE=WORK:;Bâtiment B;Avenue Exemple 10\\nÉtage 3;Namur;Wallonie;5000;",
  "item2.ADR:;;Chemin du Club 5;Liège;;4000;Belgique",
  "item2.X-ABLabel:Club",
  "UID:FICTIF-1",
  "REV:2026-11-30T10:00:00Z",
  "END:VCARD",
  "",
].join("\r\n");

const home: PostalAddress = {
  label: "perso",
  street: "Rue Fictive 1",
  postalCode: "1000",
  city: "Bruxelles",
  region: null,
  country: "Belgique",
  countryCode: "BE",
};

describe("adresses d'une vCard", () => {
  it("lit domicile, travail et libellé libre, avec le code pays d'Apple", () => {
    expect(parseVCard(CARD).addresses).toEqual([
      home,
      {
        label: "travail",
        street: "Bâtiment B, Avenue Exemple 10, Étage 3",
        postalCode: "5000",
        city: "Namur",
        region: "Wallonie",
        country: null,
        countryCode: null,
      },
      {
        label: "Club",
        street: "Chemin du Club 5",
        postalCode: "4000",
        city: "Liège",
        region: null,
        country: "Belgique",
        countryCode: null,
      },
    ]);
  });

  it("modifier une adresse ne réécrit que la sienne ; retirer une adresse retire son libellé et son code pays", () => {
    const [first, second, third] = parseVCard(CARD).addresses;
    const moved = patchVCard(CARD, { addresses: [first!, { ...second!, city: "Charleroi", postalCode: "6000" }, third!] });
    expect(moved).toContain("item1.ADR;type=HOME;type=pref:;;Rue Fictive 1;Bruxelles;;1000;Belgique");
    expect(moved).toContain("item2.X-ABLabel:Club");
    expect(parseVCard(moved).addresses[2]).toMatchObject({ label: "travail", city: "Charleroi" });
    const without = patchVCard(CARD, { addresses: [second!, third!] });
    expect(without).not.toContain("Rue Fictive 1");
    expect(without).not.toContain("X-ABADR");
    expect(parseVCard(without).addresses).toHaveLength(2);
    // Une fiche sans changement d'adresse garde ses lignes à l'identique.
    expect(patchVCard(CARD, { jobTitle: "Coach" })).toContain("ADR;TYPE=WORK:;Bâtiment B;Avenue Exemple 10\\nÉtage 3;Namur;Wallonie;5000;");
  });

  it("une nouvelle fiche porte ses adresses ; l'empreinte change avec elles", () => {
    const card = buildVCard("FICTIF-2", { givenName: "Lou", addresses: [home, { ...home, label: "Club", countryCode: null }] });
    expect(parseVCard(card).addresses).toEqual([home, { ...home, label: "Club", countryCode: null }]);
    expect(card).toContain("X-ABADR:be");
    expect(contactFingerprint(patchVCard(CARD, { addresses: [home] }))).not.toBe(contactFingerprint(CARD));
  });
});

describe("géographie du carnet", () => {
  it("type d'adresse, texte, pays et lien Google Maps (le texte de l'adresse seulement)", () => {
    expect(["perso", "Domicile", "HOME", "travail", "Bureau", "Club", null].map(addressKind)).toEqual([
      "perso",
      "perso",
      "perso",
      "travail",
      "travail",
      "autre",
      "autre",
    ]);
    expect(formatAddress(home)).toBe("Rue Fictive 1, 1000 Bruxelles, Belgique");
    expect(addressCountry({ ...home, countryCode: null })).toBe("BE");
    expect(addressCountry({ ...home, countryCode: null, country: "Atlantide" })).toBeNull();
    const url = mapsUrl(home);
    expect(url).toBe("https://www.google.com/maps/search/?api=1&query=Rue%20Fictive%201%2C%201000%20Bruxelles%2C%20Belgique");
    expect(url).not.toMatch(/Jeanne|Exemple/);
  });

  it("une position seulement pour une ville déjà connue, du même pays", () => {
    const cities = new Map([
      ["bruxelles|BE", { name: "Bruxelles", latitude: 50.85, longitude: 4.35 }],
      ["bruxelles|", { name: "Bruxelles", latitude: 50.85, longitude: 4.35 }],
      ["paris|FR", { name: "Paris", latitude: 48.86, longitude: 2.35 }],
    ]);
    const rows = addressRows([home, { ...home, label: "travail", city: "Paris", country: "Belgique", countryCode: "BE" }], cities);
    expect(rows.map((r) => [r.kind, r.position])).toEqual([
      ["perso", { latitude: 50.85, longitude: 4.35 }],
      // Paris en Belgique n'est pas le Paris connu : pas de point inventé.
      ["travail", null],
    ]);
  });
});
