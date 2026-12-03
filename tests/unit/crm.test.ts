import { describe, expect, it } from "vitest";
import { buildVCard, contactFingerprint, parseBirthday, parseVCard, patchVCard } from "@/domains/crm/vcard";
import { contactDueOn, formatBirthday, matchName, nextBirthday, personDisplayName, personSummary } from "@/domains/crm/format";

/**
 * CRM, partie pure : lecture et réécriture des vCards d'iCloud (ADR 0023),
 * anniversaires, rythmes de relance, noms d'organisation.
 */
const ICLOUD_CARD = [
  "BEGIN:VCARD",
  "VERSION:3.0",
  "PRODID:-//Apple Inc.//iPhone OS 26.1//EN",
  "N:Dupont;Marie;;;",
  "FN:Marie Dupont",
  "ORG:Club Exemple;Comité",
  "TITLE:Trésorière",
  "item1.EMAIL;type=INTERNET;type=pref:marie@example.test",
  "item1.X-ABLabel:Club",
  "EMAIL;type=INTERNET;type=HOME:marie.perso@example.test",
  "TEL;type=CELL;type=VOICE;type=pref:+32 470 12 34 56",
  "TEL;type=WORK;type=VOICE:02 123 45 67",
  "item2.ADR;type=HOME;type=pref:;;Rue Exemple 1;Bruxelles;;1000;Belgique",
  "item2.X-ABADR:be",
  "BDAY;X-APPLE-OMIT-YEAR=1604:1604-05-17",
  "NOTE:Rencontrée au tournoi\\, à Namur",
  "PHOTO;ENCODING=b;TYPE=JPEG:/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIx",
  " wcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/",
  "UID:7F2A1C3E-0000-4000-8000-000000000001",
  "REV:2026-11-30T10:00:00Z",
  "END:VCARD",
  "",
].join("\r\n");

describe("vCard d'iCloud", () => {
  it("lit les champs gérés, libellés d'Apple compris", () => {
    const f = parseVCard(ICLOUD_CARD);
    expect(f).toMatchObject({
      uid: "7F2A1C3E-0000-4000-8000-000000000001",
      displayName: "Marie Dupont",
      givenName: "Marie",
      familyName: "Dupont",
      organization: "Club Exemple",
      jobTitle: "Trésorière",
      birthday: { month: 5, day: 17, year: null },
      notes: "Rencontrée au tournoi, à Namur",
      isGroup: false,
    });
    expect(f.emails).toEqual([
      { label: "Club", value: "marie@example.test" },
      { label: "perso", value: "marie.perso@example.test" },
    ]);
    expect(f.phones).toEqual([
      { label: "mobile", value: "+32 470 12 34 56" },
      { label: "travail", value: "02 123 45 67" },
    ]);
  });

  it("reconnaît un groupe d'iCloud et refuse ce qui n'est pas une vCard", () => {
    expect(parseVCard("BEGIN:VCARD\r\nVERSION:3.0\r\nFN:Club\r\nX-ADDRESSBOOKSERVER-KIND:group\r\nEND:VCARD\r\n").isGroup).toBe(true);
    expect(() => parseVCard("BEGIN:VCALENDAR\r\nEND:VCALENDAR")).toThrow();
  });

  it("ne réécrit que ce qui change : photo, adresse postale et libellés intacts", () => {
    const patched = patchVCard(
      ICLOUD_CARD,
      { jobTitle: "Présidente", phones: [{ label: "mobile", value: "+32 470 12 34 56" }] },
      new Date("2026-12-03T08:00:00Z"),
    );
    const f = parseVCard(patched);
    expect(f.jobTitle).toBe("Présidente");
    expect(f.phones).toEqual([{ label: "mobile", value: "+32 470 12 34 56" }]);
    expect(f.emails).toEqual(parseVCard(ICLOUD_CARD).emails);
    expect(patched).toContain("item2.ADR;type=HOME;type=pref:;;Rue Exemple 1;Bruxelles;;1000;Belgique");
    expect(patched).toContain("item1.X-ABLabel:Club");
    expect(patched).toContain("PHOTO;ENCODING=b;TYPE=JPEG:");
    expect(patched).toContain("REV:2026-12-03T08:00:00Z");
    expect(patched).not.toContain("02 123 45 67");
  });

  it("retire le libellé Apple d'une adresse supprimée et écrit un libellé libre à la manière d'Apple", () => {
    const patched = patchVCard(ICLOUD_CARD, {
      emails: [
        { label: "perso", value: "marie.perso@example.test" },
        { label: "Comité", value: "comite@example.test" },
      ],
    });
    expect(patched).not.toContain("item1.X-ABLabel:Club");
    expect(parseVCard(patched).emails).toEqual([
      { label: "perso", value: "marie.perso@example.test" },
      { label: "Comité", value: "comite@example.test" },
    ]);
    expect(patched).toMatch(/item3\.EMAIL;TYPE=INTERNET:comite@example\.test/);
  });

  it("renomme : N et FN suivent, le département de l'organisation reste", () => {
    const patched = patchVCard(ICLOUD_CARD, { givenName: "Marie-Claire", organization: "Autre Club" });
    const f = parseVCard(patched);
    expect(f.displayName).toBe("Marie-Claire Dupont");
    expect(patched).toContain("ORG:Autre Club;Comité");
    expect(patched).toContain("N:Dupont;Marie-Claire;;;");
  });

  it("anniversaire avec ou sans année, au format d'Apple", () => {
    expect(parseVCard(patchVCard(ICLOUD_CARD, { birthday: { month: 2, day: 29, year: 1996 } })).birthday).toEqual({
      month: 2,
      day: 29,
      year: 1996,
    });
    const noYear = patchVCard(ICLOUD_CARD, { birthday: { month: 12, day: 3, year: null } });
    expect(noYear).toContain("BDAY;X-APPLE-OMIT-YEAR=1604:1604-12-03");
    expect(parseVCard(patchVCard(ICLOUD_CARD, { birthday: null })).birthday).toBeNull();
    expect(parseBirthday("--0517")).toEqual({ month: 5, day: 17, year: null });
    expect(parseBirthday("19900517")).toEqual({ month: 5, day: 17, year: 1990 });
    expect(parseBirthday("pas une date")).toBeNull();
  });

  it("construit une fiche que l'on relit à l'identique, pliée à 75 octets", () => {
    const card = buildVCard(
      "UID-1",
      {
        givenName: "Élodie",
        familyName: "Exemple",
        organization: "Tigerstorm ASBL",
        emails: [{ label: "travail", value: "elodie@example.test" }],
        phones: [{ label: "Club", value: "+32 470 00 00 00" }],
        birthday: { month: 1, day: 9, year: null },
        notes:
          "Une note ; avec des caractères spéciaux, et une très longue phrase qui dépasse largement la limite de soixante-quinze octets par ligne.",
      },
      new Date("2026-12-03T08:00:00Z"),
    );
    expect(card.split("\r\n").every((line) => Buffer.byteLength(line, "utf8") <= 75)).toBe(true);
    const f = parseVCard(card);
    expect(f).toMatchObject({
      uid: "UID-1",
      displayName: "Élodie Exemple",
      organization: "Tigerstorm ASBL",
      birthday: { month: 1, day: 9, year: null },
    });
    expect(f.emails).toEqual([{ label: "travail", value: "elodie@example.test" }]);
    expect(f.phones).toEqual([{ label: "Club", value: "+32 470 00 00 00" }]);
    expect(f.notes).toContain("caractères spéciaux, et une très longue phrase");
  });

  it("l'empreinte ignore ce que SYLAS ne gère pas (REV, photo, ordre)", () => {
    const touched = ICLOUD_CARD.replace("REV:2026-11-30T10:00:00Z", "REV:2026-12-01T10:00:00Z").replace(/PHOTO[^\r]*\r\n [^\r]*\r\n/, "");
    expect(contactFingerprint(touched)).toBe(contactFingerprint(ICLOUD_CARD));
    expect(contactFingerprint(patchVCard(ICLOUD_CARD, { jobTitle: "Autre" }))).not.toBe(contactFingerprint(ICLOUD_CARD));
  });
});

describe("règles du CRM", () => {
  it("prochain anniversaire, âge atteint, 29 février", () => {
    expect(nextBirthday({ month: 12, day: 3, year: 1990 }, "2026-12-03")).toEqual({ date: "2026-12-03", inDays: 0, age: 36 });
    expect(nextBirthday({ month: 1, day: 5, year: null }, "2026-12-03")).toEqual({ date: "2027-01-05", inDays: 33, age: null });
    expect(nextBirthday({ month: 2, day: 29, year: 2000 }, "2027-02-01").date).toBe("2027-02-28");
    expect(nextBirthday({ month: 2, day: 29, year: 2000 }, "2028-02-01").date).toBe("2028-02-29");
    expect(formatBirthday({ month: 5, day: 17, year: null })).toBe("17 mai");
  });

  it("relance : à partir du dernier échange, sinon de la création", () => {
    expect(contactDueOn("2026-11-01", 30, "2026-01-01")).toBe("2026-12-01");
    expect(contactDueOn(null, 14, "2026-11-20")).toBe("2026-12-04");
    expect(contactDueOn("2026-11-01", null, "2026-01-01")).toBeNull();
  });

  it("noms, résumés et organisations", () => {
    expect(matchName("  Tigerstórm   ASBL ")).toBe("tigerstorm asbl");
    expect(personDisplayName({ givenName: "Marie", familyName: null })).toBe("Marie");
    expect(personDisplayName({ organization: "Club" })).toBe("Club");
    expect(personDisplayName({ emails: [{ value: "x@example.test" }] })).toBe("x@example.test");
    expect(personSummary("Coach", "Tigerstorm")).toBe("Coach · Tigerstorm");
    expect(personSummary(null, null)).toBeNull();
  });
});
