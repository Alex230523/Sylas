import { describe, expect, it } from "vitest";
import { applyAll, applySuggestion, ignoreKey, localSuggestions } from "@/domains/writing/checks";
import { wordDiff } from "@/domains/writing/diff";
import { detectLanguage, resolveLanguage } from "@/domains/writing/language";
import { address, plainProposal, protectedChanges, protectedSpans, sensitiveReason } from "@/domains/writing/protect";
import { plainText, rewriteRange, type Run } from "@/domains/mail/compose-doc";

const TODAY = "2026-12-22";
const rules = (text: string, lang: "fr" | "en" | "nl" = "fr") => localSuggestions(text, lang, TODAY).map((s) => s.rule);

describe("langue d'une rédaction", () => {
  it("français, anglais, néerlandais ; rien de net : null, puis le français par défaut", () => {
    expect(detectLanguage("Bonjour, merci pour ton message et à bientôt")).toBe("fr");
    expect(detectLanguage("Thanks for your message, I will be there")).toBe("en");
    expect(detectLanguage("Bedankt voor je bericht, ik ben er ook bij")).toBe("nl");
    expect(detectLanguage("OK")).toBeNull();
    expect(resolveLanguage("OK", null)).toBe("fr");
    expect(resolveLanguage("Thanks for your message", "nl")).toBe("nl");
  });
});

describe("corrections locales", () => {
  it("espaces, ponctuation, mot répété, faute de frappe, deux-points français", () => {
    const text = "Bonjour  Camille ,merci pour pour l'acceuil:à samedi";
    const list = localSuggestions(text, "fr", TODAY);
    expect(list.map((s) => s.rule)).toEqual(["double-space", "space-before", "space-after", "repeated-word", "typo", "fr-colon"]);
    expect(list.every((s) => s.objective)).toBe(true);
    expect(applyAll(text, list)).toBe("Bonjour Camille, merci pour l'accueil\u00a0: à samedi");
  });

  it("ne touche ni lien, ni adresse, ni nombre, ni code", () => {
    const text = "Voir https://example.test/a,b ou alex@example.test ,  le 14:30 , code AB12CD34 teh";
    const list = localSuggestions(text, "en", TODAY);
    for (const s of list) for (const p of protectedSpans(text)) expect(s.start >= p.end || s.end <= p.start).toBe(true);
    expect(list.map((s) => s.rule)).toContain("typo");
    expect(protectedSpans(text).length).toBeGreaterThanOrEqual(4);
  });

  it("style, clarté et facultatif : jamais dans « Tout corriger », sans remplacement quand seul Alex peut trancher", () => {
    const long = `${"mot ".repeat(36).trim()}.`;
    expect(rules(long)).toContain("long-sentence");
    const repeated = localSuggestions("Le tournoi commence samedi. Le tournoi finit dimanche.", "fr", TODAY).find(
      (s) => s.rule === "repetition",
    )!;
    expect(repeated).toMatchObject({ category: "style", replacement: null, objective: false });
    expect(localSuggestions("Au jour d'aujourd'hui, c'est fait.", "fr", TODAY)[0]).toMatchObject({
      rule: "wordy",
      replacement: "Aujourd'hui",
      objective: false,
    });
    const day = localSuggestions("Rendez-vous lundi 23 décembre.", "fr", TODAY).find((s) => s.rule === "weekday")!;
    expect(day).toMatchObject({ category: "clarity", replacement: null });
    expect(day.reason).toContain("mercredi");
  });

  it("majuscule après un point, sauf après une abréviation ; « nous nous » n'est pas une faute", () => {
    expect(rules("C'est fait. merci.")).toContain("capital");
    expect(rules("Des livres, des jeux, etc. et le reste.")).not.toContain("capital");
    expect(rules("Nous nous verrons demain.")).not.toContain("repeated-word");
  });

  it("une suggestion périmée ne s'applique pas ; une suggestion ignorée garde son repère malgré un décalage", () => {
    const text = "Merci pour pour tout";
    const s = localSuggestions(text, "fr", TODAY)[0]!;
    expect(applySuggestion("Autre texte", s)).toBe("Autre texte");
    const shifted = `Oui. ${text}`;
    const again = localSuggestions(shifted, "fr", TODAY).find((x) => x.rule === s.rule)!;
    expect(ignoreKey(shifted, again)).toBe(ignoreKey(text, s));
  });
});

describe("éléments protégés et données sensibles", () => {
  it("signale un lien, un nombre, un nom ou le tutoiement perdus", () => {
    const before = "Salut Camille, tu peux payer 25 € sur https://pay.example.test avant le 3 janvier ?";
    const after = "Bonjour, pourriez-vous payer 30 € avant le 3 janvier ?";
    const changes = protectedChanges(before, after);
    expect(changes).toEqual(
      expect.arrayContaining([
        "lien « https://pay.example.test » changé ou retiré",
        "nombre « 25 » changé ou retiré",
        "nom « Camille » changé ou retiré",
        "le tutoiement est devenu un vouvoiement",
      ]),
    );
    expect(protectedChanges(before, before)).toEqual([]);
    expect(address("Tu viens ? Je t'attends.")).toBe("tu");
  });

  it("un passage avec un IBAN, un mot de passe ou de la santé ne part pas", () => {
    expect(sensitiveReason("Verse sur BE68 5390 0754 7034 merci")).toMatch(/IBAN/);
    expect(sensitiveReason("mot de passe : hunter2")).toMatch(/mot de passe/);
    expect(sensitiveReason("Mon médecin m'a prescrit du repos")).toMatch(/santé/);
    expect(sensitiveReason("Rendez-vous samedi au club")).toBeNull();
  });
});

describe("proposition de l'IA en texte simple", () => {
  it("balises retirées jusqu'à la dernière, gras Markdown retiré, texte ordinaire gardé", () => {
    expect(plainProposal("<p>Merci **beaucoup** !</p>\r\n")).toBe("Merci beaucoup !");
    expect(plainProposal("<scr<b>ipt>alert(1)</scr</b>ipt>")).toBe("alert(1)");
    expect(plainProposal("Prix < 30 € et 3 > 2")).toBe("Prix < 30 € et 3 > 2");
  });
});

describe("avant et après", () => {
  it("différences mot à mot", () => {
    expect(wordDiff("Merci pour ton aide", "Merci beaucoup pour ton aide")).toEqual([
      { kind: "same", text: "Merci " },
      { kind: "added", text: "beaucoup " },
      { kind: "same", text: "pour ton aide" },
    ]);
  });
});

describe("appliquer une correction sans perdre styles ni liens (capacité 17)", () => {
  it("le gras reste gras, le lien reste un lien, le reste du bloc ne bouge pas", () => {
    const runs: Run[] = [
      { text: "Voir l'" },
      { text: "acceuil", b: true },
      { text: " et " },
      { text: "le sitte", href: "https://club.example.test" },
      { text: "." },
    ];
    const fixed = rewriteRange(runs, 7, 14, "accueil");
    expect(fixed).toEqual([
      { text: "Voir l'" },
      { text: "accueil", b: true },
      { text: " et " },
      { text: "le sitte", href: "https://club.example.test" },
      { text: "." },
    ]);
    const link = rewriteRange(fixed, 18, 26, "le site");
    expect(link.find((r) => r.href)).toEqual({ text: "le site", href: "https://club.example.test" });
    expect(plainText(link)).toBe("Voir l'accueil et le site.");
  });

  it("un passage réécrit sur plusieurs styles garde le style de chaque mot conservé", () => {
    const runs: Run[] = [{ text: "Le " }, { text: "tournoi", i: true }, { text: " de samedi" }];
    const out = rewriteRange(runs, 0, plainText(runs).length, "Le grand tournoi de samedi");
    expect(out).toEqual([{ text: "Le grand " }, { text: "tournoi", i: true }, { text: " de samedi" }]);
  });
});
