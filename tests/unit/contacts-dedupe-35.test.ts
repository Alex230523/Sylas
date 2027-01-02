import { describe, expect, it } from "vitest";
import {
  conflictingFields,
  duplicatePairs,
  mergeFields,
  nameSimilarity,
  normalizeEmail,
  normalizePhone,
  sameFields,
  type DedupePerson,
  type MergeableFields,
} from "@/domains/crm/dedupe";

/** Plan unique 35 : doublons de contacts et fusion — règles pures. Données FICTIVES. */

describe("normalisation", () => {
  it("adresses : casse, « +étiquette », points de Gmail", () => {
    expect(normalizeEmail(" Lea.Exemple+club@GMAIL.com ")).toBe("leaexemple@gmail.com");
    expect(normalizeEmail("lea.exemple@googlemail.com")).toBe("leaexemple@gmail.com");
    expect(normalizeEmail("lea.exemple+x@example.test")).toBe("lea.exemple@example.test");
    expect(normalizeEmail("pas-une-adresse")).toBeNull();
  });
  it("téléphones au format international, pays par défaut la Belgique", () => {
    for (const raw of ["0470 12 34 56", "+32 470 12 34 56", "0032 470/12.34.56", "+32 (0)470 123456", "470123456"])
      expect(normalizePhone(raw)).toBe("+32470123456");
    expect(normalizePhone("+33 6 12 34 56 78")).toBe("+33612345678");
    expect(normalizePhone("06 12 34 56 78", "33")).toBe("+33612345678");
    expect(normalizePhone("112")).toBeNull();
  });
  it("noms proches, dans n'importe quel ordre, sans accents", () => {
    expect(nameSimilarity("Léa Exemple", "Exemple, Lea")).toBe(1);
    expect(nameSimilarity("Jean Dupont", "Jean Dupond")).toBeGreaterThanOrEqual(0.85);
    expect(nameSimilarity("Tom Voisin", "Ana Voisin")).toBeLessThan(0.85);
  });
});

const person = (id: string, displayName: string, over: Partial<DedupePerson> = {}): DedupePerson => ({
  id,
  displayName,
  givenName: null,
  familyName: null,
  organization: null,
  emails: [],
  phones: [],
  birthday: null,
  ...over,
});

describe("paires à examiner", () => {
  it("même adresse normalisée : forte ; noms proches seuls : à vérifier", () => {
    const pairs = duplicatePairs([
      person("1", "Léa Exemple", { emails: [{ label: null, value: "Lea.Exemple@gmail.com" }] }),
      person("2", "L. Exemple", { emails: [{ label: null, value: "leaexemple+x@gmail.com" }] }),
      person("3", "Jean Dupont"),
      person("4", "Jean Dupond"),
    ]);
    expect(pairs.find((p) => p.a === "1" && p.b === "2")).toMatchObject({
      strength: "strong",
      hints: [{ kind: "email", value: "leaexemple@gmail.com" }],
    });
    expect(pairs.find((p) => p.a === "3" && p.b === "4")).toMatchObject({ strength: "check" });
  });
  it("deux personnes partageant un numéro : un indice « numéro partagé », jamais une paire forte", () => {
    const pairs = duplicatePairs([
      person("a", "Tom Voisin", { phones: [{ label: "domicile", value: "02 555 99 88" }] }),
      person("b", "Ana Voisin", { phones: [{ label: null, value: "+32 2 555 99 88" }] }),
    ]);
    expect(pairs).toEqual([{ a: "a", b: "b", hints: [{ kind: "shared_phone", value: "+3225559988" }], strength: "check" }]);
  });
  it("même numéro et nom proche : forte ; un anniversaire différent la ramène à vérifier", () => {
    const base = { phones: [{ label: null, value: "0470 12 34 56" }] };
    expect(duplicatePairs([person("a", "Jean Dupont", base), person("b", "Jean Dupond", base)])[0]!.strength).toBe("strong");
    const pairs = duplicatePairs([
      person("a", "Jean Dupont", { ...base, birthday: { month: 1, day: 2, year: null } }),
      person("b", "Jean Dupond", { ...base, birthday: { month: 3, day: 4, year: null } }),
    ]);
    expect(pairs[0]).toMatchObject({ strength: "check", hints: expect.arrayContaining([{ kind: "birthday_differs" }]) });
  });
  it("rien en commun : aucune paire", () => {
    expect(duplicatePairs([person("a", "Alice Martin"), person("b", "Bruno Leroy")])).toEqual([]);
  });
});

const fields = (over: Partial<MergeableFields> = {}): MergeableFields => ({
  givenName: null,
  familyName: null,
  organization: null,
  jobTitle: null,
  emails: [],
  phones: [],
  birthday: null,
  notes: null,
  tags: [],
  important: false,
  keepInTouchDays: null,
  giftIdeas: null,
  customFields: [],
  linkedinUrl: null,
  contextId: null,
  ...over,
});

describe("fusion des champs", () => {
  const keep = fields({
    givenName: "Léa",
    familyName: "Exemple",
    emails: [{ label: "perso", value: "Lea.Exemple@gmail.com" }],
    phones: [{ label: "mobile", value: "0470 12 34 56" }],
    notes: "Rencontrée au club",
    tags: ["ami"],
    keepInTouchDays: 90,
  });
  const drop = fields({
    givenName: "Lea",
    familyName: "Exemple",
    organization: "Club Exemple",
    emails: [
      { label: null, value: "leaexemple@gmail.com" },
      { label: null, value: "lea@example.test" },
    ],
    phones: [{ label: null, value: "+32 470 12 34 56" }],
    birthday: { month: 4, day: 2, year: 1991 },
    notes: "Préfère les messages",
    tags: ["club"],
    important: true,
    keepInTouchDays: 30,
    customFields: [{ label: "Taille", value: "M" }],
  });
  it("un champ vide prend l'autre ; les listes s'additionnent sans doublon ; rien n'est perdu", () => {
    const m = mergeFields(keep, drop);
    expect(m.givenName).toBe("Léa");
    expect(m.organization).toBe("Club Exemple");
    expect(m.birthday).toEqual({ month: 4, day: 2, year: 1991 });
    expect(m.emails.map((e) => e.value)).toEqual(["Lea.Exemple@gmail.com", "lea@example.test"]);
    expect(m.phones).toHaveLength(1);
    expect(m.notes).toBe("Rencontrée au club\n\nPréfère les messages");
    expect(m.tags).toEqual(["ami", "club"]);
    expect(m).toMatchObject({ important: true, keepInTouchDays: 30, customFields: [{ label: "Taille", value: "M" }] });
  });
  it("un désaccord suit le choix d'Alex", () => {
    expect(conflictingFields(keep, drop)).toEqual(["givenName", "notes"]);
    const m = mergeFields(keep, drop, { givenName: "drop", notes: "keep" });
    expect(m.givenName).toBe("Lea");
    expect(m.notes).toBe("Rencontrée au club");
  });
  it("un aller-retour par iCloud (libellés, ordre, format du numéro) n'est pas un changement", () => {
    const m = mergeFields(keep, drop);
    const roundTrip = {
      ...m,
      emails: [...m.emails].reverse().map((e) => ({ ...e, label: "travail" })),
      phones: [{ label: "mobile", value: "+32470123456" }],
    };
    expect(sameFields(m, roundTrip)).toBe(true);
    expect(sameFields(m, { ...m, jobTitle: "Trésorière" })).toBe(false);
  });

  it("reprend l'adresse postale de la fiche écartée, sans doubler celle que les deux ont", () => {
    const home = {
      label: "home",
      street: "Rue Exemple 12",
      postalCode: "1000",
      city: "Bruxelles",
      region: null,
      country: "Belgique",
      countryCode: "BE",
    };
    const same = { ...home, label: "work", street: "rue exemple 12", city: "BRUXELLES" };
    const other = { ...home, street: "Avenue Fictive 3", city: "Namur", postalCode: "5000" };
    expect(mergeFields({ ...keep, addresses: [] }, { ...drop, addresses: [home] }).addresses).toEqual([home]);
    expect(mergeFields({ ...keep, addresses: [home] }, { ...drop, addresses: [same, other] }).addresses).toEqual([home, other]);
    // Une fusion enregistrée avant ce champ n'en parle pas : rien n'est inventé.
    expect(mergeFields(keep, drop).addresses).toEqual([]);
  });

  it("la valeur écrite par Alex l'emporte sur les deux fiches", () => {
    const m = mergeFields(keep, drop, { givenName: "drop", custom: { givenName: "Léa-Marie", organization: "  " } });
    expect(m.givenName).toBe("Léa-Marie");
    // Une valeur vide ne compte pas : le champ suit la règle habituelle.
    expect(m.organization).toBe("Club Exemple");
  });
});
