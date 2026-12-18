import { describe, expect, it } from "vitest";
import { ageLabel, ageTone, followUpText, loanReminderText } from "@/lib/today-panels";

/** Plan unique 11 : âges des attentes et relances préparées (jamais envoyées). */
describe("today-panels", () => {
  it("écrit l'âge court et le colore aux seuils", () => {
    expect(ageLabel(0)).toBe("auj.");
    expect(ageLabel(-1)).toBe("auj.");
    expect(ageLabel(12)).toBe("12 j");
    expect(ageTone(1, 7, 14)).toBeUndefined();
    expect(ageTone(7, 7, 14)).toBe("warning");
    expect(ageTone(14, 7, 14)).toBe("critical");
  });

  it("prépare une relance polie qui reprend l'objet et le délai", () => {
    const text = followUpText({ what: "Devis du menuisier", days: 9 });
    expect(text).toContain("« Devis du menuisier »");
    expect(text).toContain("depuis 9 jours");
    expect(followUpText({ what: "Accord", days: 1 })).toContain("depuis un jour");
    expect(followUpText({ what: "Accord", days: 0 })).not.toContain("depuis");
  });

  it("prépare le rappel d'un prêt avec le prénom seul", () => {
    const text = loanReminderText({ item: "Tente fictive", person: "Léa Exemple", daysLate: 2 });
    expect(text.startsWith("Salut Léa,")).toBe(true);
    expect(text).toContain("« Tente fictive »");
    expect(text).toContain("il y a 2 jours");
    expect(loanReminderText({ item: "Livre", person: " ", daysLate: 0 }).startsWith("Salut,")).toBe(true);
  });
});
