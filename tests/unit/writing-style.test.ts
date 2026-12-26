import { describe, expect, it } from "vitest";
import { rewriteInstruction } from "@/ai/prompts/writing";
import { describeStyle, readStyle, styleTraitsSchema } from "@/domains/writing/style-traits";
import { ownText } from "@/domains/writing/style";
import { renderHtml, renderText, signatureRuns, styledRuns } from "@/domains/mail/compose-doc";

/** Étape 13A : « Mon style personnel » et signatures mises en forme, règles pures. Textes fictifs. */
const casual = [
  "Salut Noa,\nTu peux m'envoyer la liste ? Du coup je réserve ce soir !\nÀ bientôt",
  "Salut Lou,\nMerci pour tes photos ! Du coup on se voit samedi ?\nÀ bientôt",
  "Salut Sam !\nTon idée est super. Je te rappelle demain.\nÀ bientôt",
  "Salut Noa,\nSuper, merci à toi ! N'hésite pas si tu as une question.\nÀ bientôt",
  "Bonjour Max,\nTu as reçu ma note ? Dis-moi !",
];

describe("Style personnel", () => {
  it("relève salutation, formule, registre, longueur et tournures", () => {
    const style = readStyle(casual)!;
    expect(style).toMatchObject({
      greeting: "salut",
      greetingName: "oui",
      closing: "a-bientot",
      register: "tu",
      length: "court",
      sentences: "courtes",
      exclamations: "souvent",
      emoji: "non",
    });
    expect(style.phrases).toContain("du-coup");
    expect(describeStyle(style)).toBe("« Salut + prénom » · « À bientôt » · tutoiement · mails courts · phrases courtes");
  });

  it("reste neutre avec trop peu de mails ; sans habitude nette, ne devine pas", () => {
    expect(readStyle(casual.slice(0, 4))).toBeNull();
    const mixed = readStyle([
      "Le plan est prêt.",
      "Vous pouvez signer votre contrat.",
      "Tu viens avec ton vélo ?",
      "Voir la note.",
      "Reçu, parfait.",
    ])!;
    expect(mixed).toMatchObject({ greeting: "aucune", closing: "aucune", register: "selon" });
  });

  it("ne garde ni nom, ni phrase, et la consigne n'en contient pas", () => {
    const style = readStyle(casual)!;
    const instruction = rewriteInstruction("style", { language: "fr", style });
    for (const secret of ["Noa", "Lou", "photos", "samedi", "réserve"]) expect(JSON.stringify(style) + instruction).not.toContain(secret);
    expect(instruction).toContain("Salut");
    expect(() => styleTraitsSchema.parse({ ...style, greeting: "Salut Noa" })).toThrow();
  });

  it("n'utilise que ce qu'Alex a écrit : citation, signature, transfert et passage sensible écartés", () => {
    const signed = "Bonjour Noa, voici la liste demandée.\n\nAlex Exemple\nClub fictif";
    expect(ownText(signed, ["Alex Exemple\nClub fictif"])).toBe("Bonjour Noa, voici la liste demandée.");
    expect(ownText("Bonjour, c'est bien noté pour lundi.\n-- \nAlex", [])).toBe("Bonjour, c'est bien noté pour lundi.");
    expect(ownText("Bonjour, je réponds plus bas.\n\nLe 3 mars 2026, Noa a écrit :\n> Secret de Noa", [])).toBe(
      "Bonjour, je réponds plus bas.",
    );
    expect(ownText("Voir ci-dessous.\n---------- Message transféré ---------\nDe : Noa", [])).toBeNull();
    expect(ownText("Bonjour, mon ordonnance est chez le médecin.", [])).toBeNull();
  });
});

describe("Signature mise en forme", () => {
  const doc = { v: 2 as const, blocks: [] };
  const runs = [{ text: "Alex", b: true as const }, { text: "\n" }, { text: "Site", href: "https://club.example.test" }];
  it("HTML avec styles, texte avec l'adresse du lien", () => {
    const signature = { body: "Alex\nSite", runs };
    expect(renderHtml(doc, { signature })).toContain("-- <br><strong>Alex</strong><br>");
    expect(renderText(doc, { signature })).toBe("-- \nAlex\nSite (https://club.example.test)");
  });
  it("un texte qui ne correspond plus aux styles l'emporte ; un simple texte n'en garde pas ; rien n'est interprété", () => {
    expect(signatureRuns({ body: "Autre", runs })).toEqual([{ text: "Autre" }]);
    expect(styledRuns([{ text: "Alex" }])).toBeNull();
    expect(renderHtml(doc, { signature: "<b>x</b>" })).toContain("&lt;b&gt;x&lt;/b&gt;");
    expect(renderHtml(doc, { signature: "   " })).not.toContain("--");
  });
  it("le logo suit le texte, avant la citation ; sa description est échappée ; la version texte s'en passe", () => {
    const id = "00000000-0000-4000-8000-000000000001";
    const signature = {
      body: "Alex",
      runs: null,
      logo: { id, alt: 'Club "fictif"', width: 120, href: "https://club.example.test/?a=1&b=2" },
    };
    const html = renderHtml(doc, { signature, quote: "Citation" });
    expect(html).toContain(`<a href="https://club.example.test/?a=1&amp;b=2"`);
    expect(html).toContain(`<img src="cid:logo-${id}@sylas" alt="Club &quot;fictif&quot;" width="120"`);
    expect(html.indexOf("Alex")).toBeLessThan(html.indexOf("<img"));
    expect(html.indexOf("<img")).toBeLessThan(html.indexOf("Citation"));
    expect(renderHtml(doc, { signature, images: { [id]: "data:image/png;base64,AA" } })).toContain('src="data:image/png;base64,AA"');
    expect(renderText(doc, { signature })).toBe("-- \nAlex");
  });
});
