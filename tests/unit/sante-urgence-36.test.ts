import { describe, expect, it } from "vitest";
import { EMERGENCY_RELATIONS, phoneNotice, resolvePhone, samePhone, suggestFromFreeText, telHref } from "@/domains/health/emergency-format";

/** Plan unique 36 : contacts d'urgence (fonctions pures). Données fictives. */
const phones = [
  { label: "mobile", value: "0470 12 34 56" },
  { label: "fixe", value: "+32 2 555 77 66" },
];

describe("plan unique 36 : numéro à appeler", () => {
  it("deux écritures du même numéro sont le même numéro", () => {
    expect(samePhone("0470 12 34 56", "+32 470 123 456")).toBe(true);
    expect(samePhone("0032 (0)470 12 34 56", "0470123456")).toBe(true);
    expect(samePhone("0470 12 34 56", "0470 12 34 57")).toBe(false);
    expect(samePhone("abc", "abc")).toBe(false);
  });

  it("le numéro choisi, s'il est toujours sur la fiche, même écrit autrement", () => {
    expect(resolvePhone("+32 2 555 77 66", phones)).toEqual({ phone: "+32 2 555 77 66", label: "fixe", source: "chosen" });
    expect(resolvePhone("02 555 77 66", phones)).toEqual({ phone: "+32 2 555 77 66", label: "fixe", source: "chosen" });
  });

  it("sans choix, le premier de la fiche", () => {
    expect(resolvePhone(null, phones)).toEqual({ phone: "0470 12 34 56", label: "mobile", source: "first" });
  });

  it("un numéro choisi qui a quitté la fiche : le premier de la fiche, signalé", () => {
    const r = resolvePhone("0499 00 00 00", phones);
    expect(r).toEqual({ phone: "0470 12 34 56", label: "mobile", source: "replaced" });
    expect(phoneNotice(r.source, "0499 00 00 00")).toMatch(/Le numéro choisi \(0499 00 00 00\) n'est plus sur sa fiche/);
  });

  it("une fiche sans numéro : le numéro gardé au choix, sinon aucun", () => {
    expect(resolvePhone("0470 12 34 56", [])).toEqual({ phone: "0470 12 34 56", label: null, source: "saved" });
    expect(resolvePhone(null, [], "0470 12 34 56")).toEqual({ phone: "0470 12 34 56", label: null, source: "saved" });
    const none = resolvePhone(null, [{ label: null, value: "  " }]);
    expect(none).toEqual({ phone: null, label: null, source: "none" });
    expect(phoneNotice("none", null)).toMatch(/Aucun numéro/);
    expect(phoneNotice("chosen", null)).toBeNull();
    expect(phoneNotice("first", null)).toBeNull();
  });

  it("un lien tel: compose tel quel sur l'iPhone", () => {
    expect(telHref("0470 12 34 56")).toBe("tel:+32470123456");
    expect(telHref("+33 (0)1 23 45 67 89")).toBe("tel:+33123456789");
    expect(telHref("112")).toBe("tel:112");
  });

  it("les liens familiaux sont en français, tous facultatifs", () => {
    expect(EMERGENCY_RELATIONS.partner).toBe("partenaire");
    expect(Object.keys(EMERGENCY_RELATIONS)).toContain("other");
  });
});

describe("plan unique 36 : propositions tirées du texte libre", () => {
  const people = [
    { id: "a", name: "Marie Exemple", phones: [{ label: null, value: "0470 12 34 56" }] },
    { id: "b", name: "Jean Fictif", phones: [] },
    { id: "c", name: "Zoé Essai", phones: [{ label: null, value: "+32 2 555 77 66" }] },
    { id: "d", name: "Marie", phones: [] },
  ];

  it("un numéro du texte qui est sur une fiche, puis un prénom et un nom présents tous deux", () => {
    const text = "Maman : +32 470 12 34 56\nJean fictif (frère), 0478 00 00 00";
    expect(suggestFromFreeText(text, people, new Set())).toEqual([
      { personId: "a", name: "Marie Exemple", phone: "0470 12 34 56", reason: "phone" },
      { personId: "b", name: "Jean Fictif", phone: null, reason: "name" },
    ]);
  });

  it("un prénom seul ne suffit pas ; une fiche déjà reliée n'est pas reproposée ; un texte vide ne propose rien", () => {
    expect(suggestFromFreeText("Marie, la voisine", people, new Set())).toEqual([]);
    expect(suggestFromFreeText("02 555 77 66", people, new Set(["c"]))).toEqual([]);
    expect(suggestFromFreeText("zoe essai", people, new Set())).toEqual([
      { personId: "c", name: "Zoé Essai", phone: "+32 2 555 77 66", reason: "name" },
    ]);
    expect(suggestFromFreeText(null, people, new Set())).toEqual([]);
    expect(suggestFromFreeText("   ", people, new Set())).toEqual([]);
  });
});
