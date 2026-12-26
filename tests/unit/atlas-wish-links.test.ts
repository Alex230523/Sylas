import { describe, expect, it } from "vitest";
import { wishLinkSchema } from "@/domains/travel/wish-extras";

/** Ce qu'on accepte comme lien d'un souhait : une adresse web à cliquer, rien d'autre. Adresses fictives. */
describe("lien d'un souhait", () => {
  it("garde une adresse http ou https et nettoie le libellé", () => {
    expect(wishLinkSchema.parse({ url: " https://voyage.example.test/a?b=1 ", label: "  Guide " })).toEqual({
      url: "https://voyage.example.test/a?b=1",
      label: "Guide",
    });
    expect(wishLinkSchema.parse({ url: "http://voyage.example.test/", label: "   " }).label).toBeNull();
    expect(wishLinkSchema.parse({ url: "http://voyage.example.test/" }).label).toBeNull();
  });

  it.each([
    "javascript:alert(1)",
    "JAVASCRIPT:alert(1)",
    "data:text/html,x",
    "file:///etc/passwd",
    "ftp://fichiers.example.test/",
    "//voyage.example.test/",
    "voyage.example.test",
    "https://",
    "https://alex:secret@voyage.example.test/",
    "https://alex@voyage.example.test/",
    "",
  ])("refuse %s", (url) => {
    expect(wishLinkSchema.safeParse({ url }).success).toBe(false);
  });

  it("refuse une adresse ou un libellé trop longs", () => {
    expect(wishLinkSchema.safeParse({ url: `https://voyage.example.test/${"a".repeat(2000)}` }).success).toBe(false);
    expect(wishLinkSchema.safeParse({ url: "https://voyage.example.test/", label: "a".repeat(201) }).success).toBe(false);
  });
});
