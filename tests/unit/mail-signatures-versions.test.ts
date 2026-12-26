import { describe, expect, it } from "vitest";
import { chooseSignature, type Signature } from "@/domains/mail/signatures";
import { compareVersions, summarizeDiff, type VersionContent } from "@/domains/mail/compose-diff";
import { renderHtml, renderText, type ComposeDoc } from "@/domains/mail/compose-doc";

/** Signatures selon le destinataire et le fil, comparaison de versions (Communication V7, 07C) : règles pures. */
const sig = (id: string, kind: "full" | "short", contextId: string | null = null): Signature => ({
  id,
  connectorId: "gmail-a",
  contextId,
  kind,
  runs: null,
  logo: null,
  body: `${kind === "full" ? "Alex Exemple\nPrésident — Club fictif" : "Alex"}${contextId ? ` (${contextId})` : ""}`,
});
const all = [sig("c-full", "full"), sig("c-short", "short"), sig("t-full", "full", "tigerstorm"), sig("t-short", "short", "tigerstorm")];
const choose = (patch: Partial<Parameters<typeof chooseSignature>[0]>) =>
  chooseSignature({
    signatures: all,
    contextId: "tigerstorm",
    compositionKind: "new",
    alreadyRepliedInThread: false,
    recipients: [],
    ...patch,
  });

describe("choix de la signature", () => {
  it("premier contact sur le projet : la complète du projet ; échanges en cours : la courte", () => {
    expect(choose({ recipients: [{ address: "a@example.test", known: false }] })).toMatchObject({
      signatureId: "t-full",
      ambiguous: false,
    });
    expect(choose({ recipients: [{ address: "a@example.test", known: true }] })).toMatchObject({ signatureId: "t-short", kind: "short" });
    expect(choose({ contextId: null, recipients: [{ address: "a@example.test", known: false }] }).signatureId).toBe("c-full");
  });

  it("suite d'un fil où Alex a déjà répondu : la courte, quels que soient les destinataires", () => {
    const c = choose({ compositionKind: "reply", alreadyRepliedInThread: true, recipients: [{ address: "a@example.test", known: false }] });
    expect(c).toMatchObject({ signatureId: "t-short", reason: "Suite d'un fil où tu as déjà répondu : signature courte." });
  });

  it("destinataires mêlés : la complète commune au compte, à vérifier", () => {
    const c = choose({
      recipients: [
        { address: "a@example.test", known: true },
        { address: "b@example.test", known: false },
      ],
    });
    expect(c).toMatchObject({ signatureId: "c-full", ambiguous: true });
  });

  it("rien d'enregistré : aucune signature, et SYLAS n'en invente pas ; une courte absente : la complète", () => {
    expect(
      chooseSignature({ signatures: [], contextId: null, compositionKind: "new", alreadyRepliedInThread: false, recipients: [] }),
    ).toMatchObject({
      kind: "none",
      body: null,
    });
    expect(
      chooseSignature({
        signatures: [sig("c-full", "full")],
        contextId: null,
        compositionKind: "reply",
        alreadyRepliedInThread: true,
        recipients: [],
      }).signatureId,
    ).toBe("c-full");
  });

  it("une seule signature, après le texte et avant la citation", () => {
    const doc: ComposeDoc = { v: 2, blocks: [{ id: "p", type: "paragraph", runs: [{ text: "Merci." }] }] };
    expect(renderText(doc, { signature: "Alex", quote: "Le … a écrit :\n> Bonjour" })).toBe(
      "Merci.\n\n-- \nAlex\n\nLe … a écrit :\n> Bonjour",
    );
    const html = renderHtml(doc, { signature: "Alex <club>", quote: "x" });
    expect(html.indexOf("-- <br>Alex &lt;club&gt;")).toBeLessThan(html.indexOf("<blockquote"));
    expect(renderText(doc, { signature: "  " })).toBe("Merci.");
  });
});

describe("comparer deux versions", () => {
  const p = (id: string, text: string, extra: object = {}) => ({ id, type: "paragraph" as const, runs: [{ text, ...extra }] });
  const button = (href: string) => ({
    id: "btn",
    type: "button" as const,
    label: "Confirmer",
    href,
    fill: "solid" as const,
    bg: "#1d4ed8",
    fg: "#ffffff",
    align: "left" as const,
    size: "normal" as const,
    width: "auto" as const,
  });
  const v = (blocks: ComposeDoc["blocks"], subject = "Invitation", signatureBody: string | null = null): VersionContent => ({
    subject,
    document: { v: 2, blocks },
    signatureBody,
    signatureRuns: null,
  });

  it("ajouts, suppressions, déplacements, texte, mise en forme, destinations, objet et signature", () => {
    const before = v([p("a", "Bonjour"), p("b", "Rendez-vous samedi"), button("https://forms.example.test/1"), p("c", "Alex")]);
    const after = v(
      [p("b", "Rendez-vous samedi", { b: true }), p("a", "Bonjour à tous"), button("https://forms.example.test/2"), p("d", "PS : parking")],
      "Invitation (corrigée)",
      "Alex",
    );
    const items = compareVersions(before, after);
    expect(items.map((i) => i.kind).sort()).toEqual(["added", "destination", "format", "moved", "removed", "signature", "subject", "text"]);
    expect(items.find((i) => i.kind === "destination")!.label).toBe(
      "Destination du bouton « Confirmer » : https://forms.example.test/1 → https://forms.example.test/2",
    );
    expect(items.find((i) => i.kind === "removed")!.label).toBe("Supprimé : paragraphe « Alex »");
    expect(summarizeDiff(items)).toBe(
      "Texte modifié, 1 ajout, 1 suppression, 1 déplacement, mise en forme, destinations, objet, signature",
    );
    expect(compareVersions(before, before).map((i) => i.label)).toEqual([]);
    expect(summarizeDiff([])).toBe("Aucun changement de texte");
  });
});
