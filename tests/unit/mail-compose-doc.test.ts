import { describe, expect, it } from "vitest";
import {
  buttonColors,
  checkDoc,
  checkHref,
  composeDocSchema,
  contrastRatio,
  docFromText,
  isPrivateHref,
  readableText,
  renderHtml,
  renderText,
  type ButtonBlock,
  type ComposeDoc,
} from "@/domains/mail/compose-doc";
import { buildReplyMime } from "@/domains/mail/mime";

/** Le document de rédaction et le bouton cliquable (Communication V7, M11 / 11.1) : règles pures, sans base. */
const button = (patch: Partial<ButtonBlock> = {}): ButtonBlock => ({
  id: "b-1",
  type: "button",
  label: "Confirmer ma présence",
  href: "https://forms.example.test/inscription?evt=1#ici",
  fill: "solid",
  bg: "#1d4ed8",
  fg: "#ffffff",
  align: "left",
  size: "normal",
  width: "auto",
  ...patch,
});
const doc = (...blocks: ComposeDoc["blocks"]): ComposeDoc => ({ v: 2, blocks });

describe("destination d'un bouton", () => {
  it("n'accepte qu'une adresse HTTPS absolue, gardée telle quelle", () => {
    expect(checkHref("https://forms.example.test/a?b=1&c=2#d")).toEqual({ ok: true, domain: "forms.example.test" });
    for (const bad of [
      "",
      "   ",
      "/relative",
      "forms.example.test/x",
      "http://forms.example.test",
      "javascript:alert(1)",
      "data:text/html,x",
      "https://intranet",
      "https://a b.example.test",
      "https://u:p@example.test",
    ])
      expect(checkHref(bad).ok).toBe(false);
  });

  it("signale un lien interne que des destinataires externes ne pourront pas ouvrir", () => {
    expect(isPrivateHref("https://sylas.tail1234.ts.net/x")).toBe(true);
    expect(isPrivateHref("https://192.168.1.10/x")).toBe(true);
    expect(isPrivateHref("https://nas.local/x")).toBe(true);
    expect(isPrivateHref("https://forms.example.test/x")).toBe(false);
  });
});

describe("couleurs", () => {
  it("calcule le contraste, propose une variante lisible et lit un contour sur fond blanc", () => {
    expect(contrastRatio("#ffffff", "#000000")).toBeCloseTo(21, 0);
    expect(readableText("#ffeb3b")).toBe("#111111");
    expect(readableText("#1d4ed8")).toBe("#ffffff");
    expect(buttonColors(button({ fill: "outline" }))).toEqual({ text: "#1d4ed8", background: "#ffffff" });
    expect(checkDoc(doc(button({ bg: "#ffeb3b", fg: "#ffffff" }))).map((i) => i.level)).toEqual(["warning"]);
  });
});

describe("rendus de la même révision", () => {
  it("texte : « Libellé — adresse », jamais une adresse inventée ; aucun balisage", () => {
    const d = doc({ id: "p-1", type: "paragraph", runs: [{ text: "Bonjour,\nà samedi." }] }, button({ label: "Confirmer\nma présence" }));
    expect(renderText(d)).toBe("Bonjour,\nà samedi.\n\nConfirmer ma présence — https://forms.example.test/inscription?evt=1#ici");
  });

  it("HTML : un vrai lien échappé, lisible sans styles, sans contrôle d'édition ni identifiant de bloc", () => {
    const html = renderHtml(
      doc(
        { id: "p-1", type: "paragraph", runs: [{ text: "<b>pas du HTML</b> & co" }] },
        button({ href: 'https://x.example.test/?a=1&b="2"', align: "center", width: "full" }),
      ),
    );
    expect(html).toContain("&lt;b&gt;pas du HTML&lt;/b&gt; &amp; co");
    expect(html).toContain('<a href="https://x.example.test/?a=1&amp;b=&quot;2&quot;"');
    expect(html).toContain("display:block");
    expect(html).toContain("text-align:center");
    expect(html).not.toMatch(/b-1|p-1|data-|<script|<form/);
    // Sans aucun style, il reste un lien qui porte son libellé.
    expect(html.replace(/ style="[^"]*"/g, "")).toContain(
      '<a href="https://x.example.test/?a=1&amp;b=&quot;2&quot;">Confirmer ma présence</a>',
    );
  });

  it("un document de la version 1 (07A) se lit sans perte en version 2", () => {
    const v1 = {
      v: 1,
      blocks: [
        { id: "p-1", type: "paragraph", text: "Bonjour,\nà samedi." },
        { ...button(), id: "b-1" },
      ],
    };
    const read = composeDocSchema.parse(v1);
    expect(read.v).toBe(2);
    expect(read.blocks[0]).toEqual({ id: "p-1", type: "paragraph", runs: [{ text: "Bonjour,\nà samedi." }] });
    expect(renderText(read)).toBe("Bonjour,\nà samedi.\n\nConfirmer ma présence — https://forms.example.test/inscription?evt=1#ici");
  });

  it("un brouillon texte d'avant devient un document sans perte", () => {
    let n = 0;
    const d = docFromText("Un.\nDeux.\n\nTrois.", () => `p-${++n}`);
    expect(composeDocSchema.parse(d)).toEqual(d);
    expect(renderText(d)).toBe("Un.\nDeux.\n\nTrois.");
  });

  it("un document mal formé (bloc inconnu, couleur invalide) est refusé", () => {
    expect(composeDocSchema.safeParse({ v: 1, blocks: [{ id: "x-1", type: "script", text: "x" }] }).success).toBe(false);
    expect(
      composeDocSchema.safeParse({ v: 2, blocks: [{ id: "x-1", type: "paragraph", runs: [{ text: "x", onclick: "y" }] }] }).success,
    ).toBe(false);
    expect(composeDocSchema.safeParse(doc(button({ bg: "red" }))).success).toBe(false);
  });
});

describe("message MIME", () => {
  it("texte seul sans HTML ; multipart/alternative (texte puis HTML) avec", () => {
    const base = {
      from: { name: null, address: "alex@example.test" },
      to: [{ name: null, address: "b@example.test" }],
      cc: [],
      subject: "Invitation",
      inReplyTo: null,
      references: null,
      messageId: "<x.sylas@example.test>",
      date: new Date("2026-12-22T10:00:00Z"),
      body: "Bonjour",
    };
    expect(buildReplyMime(base)).toMatch(/^Content-Type: text\/plain; charset=UTF-8$/m);
    const raw = buildReplyMime({ ...base, html: "<p>Bonjour</p>" }, "frontiere");
    expect(raw).toMatch(/^Content-Type: multipart\/alternative; boundary="frontiere"$/m);
    expect(raw.indexOf("text/plain")).toBeLessThan(raw.indexOf("text/html"));
    expect(raw.trimEnd().endsWith("--frontiere--")).toBe(true);
  });
});
