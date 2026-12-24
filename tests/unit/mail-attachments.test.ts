import { describe, expect, it } from "vitest";
import { checkDoc, composeDocSchema, inlineCid, renderHtml, renderText, type ComposeDoc } from "@/domains/mail/compose-doc";
import { attachmentLimits, checkLimits, cleanFilename, detectType } from "@/domains/mail/draft-attachments";
import { buildReplyMime } from "@/domains/mail/mime";
import { textOnlyLosses } from "@/domains/mail/send-format";
import { createGraphApi } from "@/connectors/microsoft/graph-api";
import { outlookRemote } from "@/connectors/outlook";
import type { GraphApi } from "@/connectors/microsoft/graph-api";
import type { ReplyToSend } from "@/domains/mail/outbox";

/** Pièces jointes et images du texte (Communication V7, 07B) : règles pures, sans base. */
const PNG = Buffer.from("89504e470d0a1a0a0000000d49484452", "hex");
const ID = "0b9c1f6e-7a52-4d39-9b77-3f3f1d8c2a10";
const doc: ComposeDoc = {
  v: 2,
  blocks: [
    { id: "p", type: "paragraph", runs: [{ text: "Le plan :" }] },
    { id: "i", type: "image", attachmentId: ID, alt: "Plan d'accès", width: 320, align: "center" },
  ],
};

describe("bloc image", () => {
  it("cite la pièce inline par cid:, s'adapte au téléphone, garde son texte alternatif", () => {
    const html = renderHtml(doc);
    expect(html).toContain(`<img src="cid:${inlineCid(ID)}" alt="Plan d&#39;accès"`.replace("&#39;", "'"));
    expect(html).toContain('width="320" style="max-width:100%;height:auto;border:0"');
    expect(html).toContain("text-align:center");
    expect(renderText(doc)).toBe("Le plan :\n\n[Image : Plan d'accès]");
    // L'aperçu lui donne une adresse data: ; aucune adresse extérieure n'est possible dans le document.
    expect(renderHtml(doc, { images: { [ID]: "data:image/png;base64,AAAA" } })).toContain('src="data:image/png;base64,AAAA"');
    expect(composeDocSchema.safeParse({ v: 2, blocks: [{ ...doc.blocks[1], src: "https://x.example.test/a.png" }] }).success).toBe(false);
    expect(composeDocSchema.safeParse({ v: 2, blocks: [{ ...doc.blocks[1], width: 2000 }] }).success).toBe(false);
  });

  it("une image sans texte alternatif est signalée ; en texte seul, les images partent en pièces jointes", () => {
    const noAlt: ComposeDoc = { v: 2, blocks: [{ ...doc.blocks[1]!, alt: " " } as ComposeDoc["blocks"][number]] };
    expect(checkDoc(noAlt).map((i) => i.level)).toEqual(["warning"]);
    expect(textOnlyLosses(doc)).toEqual(["Les images partent en pièces jointes, signalées dans le texte."]);
  });
});

describe("fichiers joints", () => {
  it("le type vient des octets pour les images et le PDF, sinon de l'extension ; une fausse image n'en est pas une", () => {
    expect(detectType("photo.jpg", PNG)).toBe("image/png");
    expect(detectType("devis.pdf", Buffer.from("%PDF-1.7"))).toBe("application/pdf");
    expect(detectType("notes.docx", Buffer.from("PK\u0003\u0004"))).toBe(
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    );
    expect(detectType("piege.png", Buffer.from("<svg onload=alert(1)>"))).toBe("application/octet-stream");
    expect(detectType("logo.svg", Buffer.from("<svg/>"))).toBe("application/octet-stream");
    expect(cleanFilename('C:\\Users\\x\\Reçu "mai".pdf')).toBe("Reçu mai.pdf");
    expect(cleanFilename("../../")).toBe("piece-jointe");
  });

  it("limites du compte : 18 Mo chez Gmail et chez Outlook, 20 pièces au plus", () => {
    const mb = 1024 * 1024;
    expect(checkLimits("gmail", [{ filename: "a.pdf", size: 10 * mb }])).toBeNull();
    expect(
      checkLimits("gmail", [
        { filename: "a.pdf", size: 10 * mb },
        { filename: "b.pdf", size: 9 * mb },
      ]),
    ).toBe("Les pièces jointes font 19 Mo : ce compte accepte 18 Mo en tout (Gmail).");
    expect(checkLimits("outlook-graph", [{ filename: "scan.pdf", size: 4 * mb }])).toBeNull();
    expect(checkLimits("outlook-graph", [{ filename: "scan.pdf", size: 19 * mb }])).toBe(
      "« scan.pdf » (19 Mo) dépasse la limite de ce compte : 18 Mo en tout (Outlook).",
    );
    expect(
      checkLimits(
        "gmail",
        Array.from({ length: 21 }, (_, i) => ({ filename: `${i}.txt`, size: 10 })),
      ),
    ).toBe("20 pièces jointes au plus.");
    expect(attachmentLimits("gmail").total).toBe(18 * mb);
  });
});

describe("message MIME avec pièces", () => {
  const base = {
    from: { name: null, address: "alex@example.test" },
    to: [{ name: null, address: "b@example.test" }],
    cc: [],
    subject: "Plan",
    inReplyTo: null,
    references: null,
    messageId: "<x.sylas@example.test>",
    date: new Date("2026-12-22T10:00:00Z"),
    body: "Le plan :",
    html: "<p>Le plan :</p>",
  };

  it("multipart/mixed autour de multipart/related (image du texte) autour de multipart/alternative", () => {
    const raw = buildReplyMime(
      {
        ...base,
        attachments: [
          { filename: "plan.png", mimeType: "image/png", content: PNG, contentId: inlineCid(ID) },
          { filename: "Réservation été.pdf", mimeType: "application/pdf", content: Buffer.from("%PDF-1.7") },
        ],
      },
      "f",
    );
    expect(raw).toMatch(/^Content-Type: multipart\/mixed; boundary="f-mix"$/m);
    expect(raw).toMatch(/^Content-Type: multipart\/related; type="multipart\/alternative"; boundary="f-rel"$/m);
    expect(raw).toMatch(/^Content-Type: multipart\/alternative; boundary="f"$/m);
    expect(raw).toContain(`Content-ID: <${inlineCid(ID)}>`);
    expect(raw).toContain('Content-Disposition: inline; filename="plan.png"');
    expect(raw).toContain(
      `Content-Disposition: attachment; filename="Reservation ete.pdf"; filename*=UTF-8''R%C3%A9servation%20%C3%A9t%C3%A9.pdf`,
    );
    expect(raw.indexOf("--f-mix")).toBeLessThan(raw.indexOf("--f-rel"));
    expect(raw.trimEnd().endsWith("--f-mix--")).toBe(true);
  });

  it("sans HTML (compte texte seul), une image du texte devient une pièce jointe ordinaire", () => {
    const raw = buildReplyMime(
      { ...base, html: null, attachments: [{ filename: "plan.png", mimeType: "image/png", content: PNG, contentId: inlineCid(ID) }] },
      "f",
    );
    expect(raw).toMatch(/^Content-Type: multipart\/mixed; boundary="f-mix"$/m);
    expect(raw).not.toContain("multipart/related");
    expect(raw).not.toContain("Content-ID");
    expect(raw).toContain('Content-Disposition: attachment; filename="plan.png"');
  });
});

describe("Outlook : une grosse pièce part par morceaux", () => {
  const open = (uploadUrl: string, answers: number[]) => {
    const calls: { url: string; range: string | null; auth: string | null; size: number }[] = [];
    const fetcher = (async (input: URL, init: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/createUploadSession")) return Response.json({ uploadUrl }, { status: 201 });
      const headers = new Headers(init.headers);
      calls.push({ url, range: headers.get("content-range"), auth: headers.get("authorization"), size: (init.body as Uint8Array).length });
      return new Response(null, { status: answers.shift() ?? 500 });
    }) as unknown as typeof fetch;
    const graph = createGraphApi({ fetch: fetcher, getToken: async () => "jeton-fictif", sleep: async () => {} });
    const send = () =>
      graph.uploadDraftAttachment("d", { name: "a.pdf", contentType: "application/pdf", content: Buffer.alloc(5_000_000) });
    return { calls, send };
  };

  it("morceaux de moins de 4 Mo, sans le jeton du compte ; un refus passager se retente", async () => {
    const { calls, send } = open("https://outlook.office.com/api/session-fictive", [200, 503, 201]);
    await send();
    expect(calls.map((c) => c.range)).toEqual([
      "bytes 0-3276799/5000000",
      "bytes 3276800-4999999/5000000",
      "bytes 3276800-4999999/5000000",
    ]);
    expect(calls.every((c) => c.auth === null && c.size < 4_000_000)).toBe(true);
  });

  it("une adresse hors de Microsoft est refusée sans rien envoyer ; un refus net s'arrête sans montrer l'adresse", async () => {
    for (const url of ["https://outlook.office.com.pirate.example.test/x", "http://outlook.office.com/x"]) {
      const { calls, send } = open(url, [201]);
      await expect(send()).rejects.toThrow("adresse d'envoi inattendue refusée");
      expect(calls).toEqual([]);
    }
    const { send } = open("https://outlook.office.com/api/session-fictive", [403]);
    const error = await send().catch((e: Error) => e.message);
    expect(error).toBe("Outlook : la pièce jointe n'est pas passée (HTTP 403)");
  });
});

describe("Outlook : un envoi repris ne pose pas deux fois la même pièce", () => {
  it("les pièces déjà sur le brouillon sont sautées, les autres posées avec leur Content-ID", async () => {
    const added: { name: string; contentId?: string | null }[] = [];
    const graph = {
      updateDraft: async () => {},
      sendDraft: async () => {},
      draftAttachmentNames: async () => ["deja.pdf"],
      addDraftAttachment: async (_id: string, a: { name: string; contentId?: string | null }) => void added.push(a),
    } as unknown as GraphApi;
    const reply: ReplyToSend = {
      draftId: "d",
      from: { name: null, address: "alex@example.test" },
      to: [{ name: null, address: "b@example.test" }],
      cc: [],
      bcc: [],
      subject: "x",
      body: "x",
      html: "<p>x</p>",
      messageIdHeader: "<x@example.test>",
      original: null,
      providerDraftId: "draft-1",
      attachments: [
        { filename: "deja.pdf", mimeType: "application/pdf", content: Buffer.from("a") },
        { filename: "plan.png", mimeType: "image/png", content: PNG, contentId: inlineCid(ID) },
      ],
    };
    await outlookRemote(graph).send(reply, async () => {});
    expect(added).toEqual([expect.objectContaining({ name: "plan.png", contentId: inlineCid(ID) })]);
  });
});
