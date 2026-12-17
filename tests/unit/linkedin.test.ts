import { describe, expect, it } from "vitest";
import { linkedinReportText } from "@/components/crm/linkedin";
import { linkedinUrlSchema, nameKey, normalizeLinkedinUrl, parseLinkedinConnections } from "@/domains/crm/linkedin";

describe("LinkedIn (lot 20)", () => {
  it("ne garde qu'une adresse de profil, propre", () => {
    expect(normalizeLinkedinUrl("linkedin.com/in/lea-temoin/?trk=abc")).toBe("https://www.linkedin.com/in/lea-temoin");
    expect(normalizeLinkedinUrl("https://be.linkedin.com/in/max-essai-12345/")).toBe("https://www.linkedin.com/in/max-essai-12345");
    expect(normalizeLinkedinUrl("https://www.linkedin.com/company/exemple")).toBeNull();
    expect(normalizeLinkedinUrl("https://linkedin.example.test/in/x")).toBeNull();
    expect(linkedinUrlSchema.parse("")).toBeNull();
    expect(linkedinUrlSchema.safeParse("https://exemple.test").success).toBe(false);
  });

  it("lit l'export « Connections » après ses notes, et rien d'autre que nom, lien et adresse", () => {
    const csv = [
      "Notes:",
      '"When exporting your connection data, you may notice that some of the email addresses are missing."',
      "",
      "First Name,Last Name,URL,Email Address,Company,Position,Connected On",
      "Léa,Témoin,https://www.linkedin.com/in/lea-temoin,,Club Exemple,Coach,01 Jan 2024",
      "Max,Essai,https://www.linkedin.com/in/max-essai,max@example.test,Exemple SA,Dev,02 Feb 2024",
      "Sans,Lien,,,,,",
    ].join("\n");
    expect(parseLinkedinConnections(csv)).toEqual([
      { name: "lea temoin", url: "https://www.linkedin.com/in/lea-temoin", email: null },
      { name: "max essai", url: "https://www.linkedin.com/in/max-essai", email: "max@example.test" },
    ]);
    expect(() => parseLinkedinConnections("a,b\n1,2")).toThrow(/Connections/);
    expect(nameKey("Jean-Éric", "D'Exemple")).toBe("jean eric d exemple");
  });

  it("résume l'import en une phrase", () => {
    expect(linkedinReportText({ connections: 5, linked: 2, alreadyLinked: 1, notInContacts: 1, ambiguous: 1 })).toBe(
      "2 contacts reliés à leur profil, 1 déjà relié, 1 relation hors de tes contacts (ignorée), 1 nom porté par plusieurs contacts : à relier à la main.",
    );
  });
});
