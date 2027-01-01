import { describe, expect, it } from "vitest";
import { parseEntry, plainMessageText } from "@/domains/messages/plain-text";

/** Un message arrivé avec des `<br>` (LinkedIn, texte collé depuis un mail) se lit avec de vrais retours à la ligne. */
describe("plainMessageText", () => {
  it("remplace les <br> par des retours à la ligne", () => {
    expect(plainMessageText("Bonjour Camille,<br><br>J’espère que tu vas bien !<br>À bientôt")).toBe(
      "Bonjour Camille,\n\nJ’espère que tu vas bien !\nÀ bientôt",
    );
    expect(plainMessageText("Un<br/>deux<BR />trois")).toBe("Un\ndeux\ntrois");
  });

  it("déplie les paragraphes et décode les entités d'un texte en HTML", () => {
    expect(plainMessageText("<p>Tom &amp; L&eacute;a</p><p>R&nbsp;: oui &lt;3</p>")).toBe("Tom & L&eacute;a\n\nR : oui <3");
    expect(plainMessageText('<div class="x">Un</div><div>Deux</div>')).toBe("Un\n\nDeux");
  });

  it("rend son adresse à un lien écrit en HTML (reel Instagram partagé)", () => {
    const long = "https://www.instagram.example/reel/Abc-123/?id=4052815486948480573_70613894684&amp;is_sponsored=false";
    expect(
      plainMessageText(`<a href="${long}" rel="noopener noreferrer" target="_blank">https://www.instagram.example/reel/Abc-123/</a>`),
    ).toBe("https://www.instagram.example/reel/Abc-123/?id=4052815486948480573_70613894684&is_sponsored=false");
    expect(plainMessageText('Regarde <a href="https://exemple.example/page">cette page</a> !')).toBe(
      "Regarde cette page (https://exemple.example/page) !",
    );
    // Un lien qui n'est pas en http(s) reste écrit tel quel : on ne rend cliquable que ce qui est sûr.
    expect(plainMessageText('<a href="javascript:alert(1)">x</a>')).toBe('<a href="javascript:alert(1)">x</a>');
  });

  it("ne garde jamais plus d'une ligne vide de suite, ni d'espace en fin de ligne", () => {
    expect(plainMessageText("Un <br><br><br><br>Deux")).toBe("Un\n\nDeux");
  });

  it("laisse intact un texte sans marque de mise en page", () => {
    for (const text of [
      "Salut, ça va ?",
      "R&amp;D tapé à la main",
      "if (a < b && b > c) return;",
      "Mets une balise <strong> ici",
      "  espaces gardés  ",
    ]) {
      expect(plainMessageText(text)).toBe(text);
    }
  });

  it("donne le même résultat appliqué deux fois", () => {
    const once = plainMessageText("A<br><br>B &amp; C");
    expect(plainMessageText(once)).toBe(once);
  });
});

describe("le libellé d'un lien", () => {
  it("ne laisse aucun chevron : des balises imbriquées ne reforment pas une balise", () => {
    const text = plainMessageText('<a href="https://example.test/a"><scr<b>ipt>Voir</scr</b>ipt></a><br>fin');
    expect(text).toBe("scriptVoir/script (https://example.test/a)\nfin");
    expect(text).not.toMatch(/[<>]/);
  });
});

describe("parseEntry", () => {
  it("nettoie le texte et garde le reste du contenu", () => {
    expect(parseEntry(JSON.stringify({ author: "Camille", text: "Un<br>Deux", media: [] }))).toEqual({
      author: "Camille",
      text: "Un\nDeux",
      media: [],
    });
  });
  it("rend tel quel un contenu sans texte", () => {
    expect(parseEntry(JSON.stringify({ media: [{ type: "image" }] }))).toEqual({ media: [{ type: "image" }] });
  });
});
