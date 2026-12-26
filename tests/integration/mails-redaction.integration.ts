import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runAction } from "@/actions/run";
import { generateKey, parseKeyring } from "@/lib/crypto/field-encryption";
import { listAudit } from "@/lib/audit/audit";
import { createLogger } from "@/lib/logger";
import { saveOAuthApp } from "@/connectors/oauth";
import { finishMailConnection, startMailConnection } from "@/connectors/mail-accounts";
import { gmailConnector } from "@/connectors/gmail";
import { outlookConnector } from "@/connectors/outlook";
import { runConnectorPush } from "@/connectors/runner";
import { getConnector } from "@/connectors/store";
import { getComposition, saveComposition, sendComposition, startComposition } from "@/domains/mail/compositions";
import { suggestAccount } from "@/domains/mail/account-choice";
import { addDraftAttachment, removeDraftAttachment } from "@/domains/mail/draft-attachments";
import { purgeLogos, readLogo } from "@/domains/mail/logos";
import { saveSignature, suggestSignature } from "@/domains/mail/signatures";
import { getVersion, listVersions, restoreVersion } from "@/domains/mail/draft-versions";
import { saveDraft } from "@/domains/mail/drafts";
import { applyRemoteMessage } from "@/domains/mail/mailbox";
import type { NormalizedMessage } from "@/domains/mail/message";
import { withTransaction } from "@/lib/db";
import { listEvents } from "@/lib/events/events";
import type { ComposeDoc } from "@/domains/mail/compose-doc";
import { createTestDatabase, type TestDatabase } from "../support/database";
import { FakeMailProviders } from "../support/fake-mail";

/**
 * Rédaction d'un nouveau mail et bouton cliquable (Communication V7, étape 07A, M11 / 11.1), contre de faux Gmail et
 * Microsoft Graph : brouillon repris à l'identique, révision dépassée refusée, destinations vérifiées à l'envoi,
 * rendus HTML et texte de la même révision sur les deux connecteurs, un seul envoi même après un double clic ou une
 * réponse perdue, rien dans l'audit que des nombres.
 */
let db: TestDatabase;
let fake: FakeMailProviders;
const keyring = parseKeyring(`test:${generateKey()}`);
const logger = createLogger("error", {}, () => {});
const redirectUri = "https://sylas.example.test/api/mail/oauth/retour";
let gmailId = "";
let outlookId = "";
const agent = { kind: "agent", agentId: "assistant" } as const;

const gmailDef = () =>
  gmailConnector({ apiBaseUrl: fake.gmailBase, endpoints: fake.endpoints("google"), messagesPerRun: 3, sleep: async () => {} });
const outlookDef = () =>
  outlookConnector({ apiBaseUrl: fake.graphBase, endpoints: fake.endpoints("microsoft"), messagesPerRun: 3, sleep: async () => {} });
async function push(id: string, definition: ReturnType<typeof gmailDef> | ReturnType<typeof outlookDef>) {
  return runConnectorPush(db.pool, keyring, (await getConnector(db.pool, id))!, definition, logger);
}
async function connect(provider: "google" | "microsoft", label: string) {
  const { authorizeUrl } = await startMailConnection(db.pool, keyring, { provider, label, contextId: null }, redirectUri, {
    endpoints: fake.endpoints(provider),
  });
  const { code, state } = fake.approve(authorizeUrl, provider);
  return (
    await finishMailConnection(
      db.pool,
      keyring,
      { state, code, error: null },
      {
        redirectUri,
        actor: "owner",
        deps: { endpoints: fake.endpoints(provider), gmailBaseUrl: fake.gmailBase, graphBaseUrl: fake.graphBase },
      },
    )
  ).connectorId;
}

const HREF = "https://forms.example.test/inscription?evt=42&lang=fr#confirmer";
const invitation = (href = HREF): ComposeDoc => ({
  v: 2,
  blocks: [
    { id: "p-1", type: "paragraph", runs: [{ text: "Bonjour à toutes et à tous,\nVoici l'invitation au tournoi fictif." }] },
    {
      id: "b-1",
      type: "button",
      label: "Confirmer ma présence",
      href,
      fill: "solid",
      bg: "#1d4ed8",
      fg: "#ffffff",
      align: "center",
      size: "normal",
      width: "auto",
    },
    { id: "p-2", type: "paragraph", runs: [{ text: "Alex" }] },
  ],
});
/** Les parties d'un message multipart/alternative, décodées. */
function parts(raw: string): { text: string; html: string } {
  const boundary = /boundary="([^"]+)"/.exec(raw)![1]!;
  const sections = raw.split(`--${boundary}`).slice(1, -1);
  const decode = (s: string) => Buffer.from(s.split("\r\n\r\n")[1]!.replace(/\r\n/g, ""), "base64").toString("utf8");
  return {
    text: decode(sections.find((s) => s.includes("text/plain"))!),
    html: decode(sections.find((s) => s.includes("text/html"))!),
  };
}

beforeAll(async () => {
  db = await createTestDatabase("mails_redaction");
  fake = await new FakeMailProviders().start();
  await saveOAuthApp(
    db.pool,
    keyring,
    { provider: "google", clientId: fake.clients.google.id, clientSecret: fake.clients.google.secret },
    "owner",
  );
  await saveOAuthApp(
    db.pool,
    keyring,
    {
      provider: "microsoft",
      clientId: fake.clients.microsoft.id,
      clientSecret: fake.clients.microsoft.secret,
      secretExpiresOn: "2028-10-01",
    },
    "owner",
  );
  gmailId = await connect("google", "Gmail fictif");
  outlookId = await connect("microsoft", "Outlook fictif");
});
afterAll(async () => {
  await fake?.stop();
  await db?.drop();
});

describe("Rédaction d'un nouveau mail et bouton cliquable (07A)", () => {
  let id = "";

  it("le brouillon se reprend à l'identique ; une révision dépassée est refusée au lieu d'écraser", async () => {
    const saved = await saveComposition(
      db.pool,
      {
        connectorId: gmailId,
        to: [{ name: "Équipe", address: "equipe@example.test" }],
        subject: "Invitation au tournoi",
        document: invitation(),
      },
      "owner",
    );
    id = saved.id;
    expect(saved.revision).toBe(1);
    const reopened = (await getComposition(db.pool, id))!;
    expect(reopened.document).toEqual(invitation());
    expect(reopened.subject).toBe("Invitation au tournoi");
    const second = await saveComposition(
      db.pool,
      {
        id,
        revision: 1,
        connectorId: gmailId,
        to: reopened.to,
        bcc: [{ name: null, address: "archives@example.test" }],
        subject: reopened.subject,
        document: invitation(),
      },
      "owner",
    );
    expect(second.revision).toBe(2);
    // Une révision dépassée n'écrase rien (07C : la variante est gardée dans les versions, pour comparer).
    const stale = await saveComposition(db.pool, { id, revision: 1, connectorId: gmailId, document: invitation() }, "owner");
    expect(stale).toMatchObject({ conflict: true, revision: 2 });
  });

  it("une destination invalide s'enregistre mais ne part pas ; elle est revérifiée à l'envoi", async () => {
    for (const bad of ["javascript:alert(1)", "http://forms.example.test/x", "/inscription", "https://", " "]) {
      const draft = await saveComposition(
        db.pool,
        { connectorId: gmailId, to: [{ name: null, address: "a@example.test" }], document: invitation(bad) },
        "owner",
      );
      await expect(sendComposition(db.pool, { id: draft.id, revision: draft.revision }, "owner")).rejects.toMatchObject({
        code: "INVALID_INPUT",
      });
    }
    expect((await db.pool.query(`SELECT count(*)::int AS n FROM mail_outbox WHERE operation = 'send'`)).rows[0].n).toBe(0);
  });

  it("Gmail : multipart texte + HTML de la même révision, vrai lien sans réécriture, une seule fois", async () => {
    await expect(runAction(db.pool, agent, "mail.compose.send", { id, revision: 2 })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(sendComposition(db.pool, { id, revision: 1 }, "owner")).rejects.toMatchObject({ code: "CONFLICT" });
    expect(await sendComposition(db.pool, { id, revision: 2 }, "owner")).toEqual({ status: "queued", alreadyQueued: false });
    // Double clic : rien de plus.
    expect(await sendComposition(db.pool, { id, revision: 2 }, "owner")).toEqual({ status: "queued", alreadyQueued: true });
    expect(await push(gmailId, gmailDef())).toMatchObject({ status: "ok", pushed: 1 });
    expect(fake.gmailSent).toHaveLength(1);
    const { raw, threadId } = fake.gmailSent[0]!;
    expect(threadId).toBeNull();
    expect(raw).toMatch(/^Content-Type: multipart\/alternative; boundary=/m);
    expect(raw).toMatch(/^Bcc: archives@example\.test$/m);
    expect(raw).not.toMatch(/^In-Reply-To:/m);
    const { text, html } = parts(raw);
    expect(text).toContain(`Confirmer ma présence — ${HREF}`);
    expect(text).not.toContain("<");
    expect(html).toContain(`<a href="https://forms.example.test/inscription?evt=42&amp;lang=fr#confirmer"`);
    expect(html).toContain(">Confirmer ma présence</a>");
    expect(html).toContain("text-align:center");
    // Ni contrôle d'édition, ni identifiant de bloc, ni script, ni formulaire dans le corps envoyé.
    expect(html).not.toMatch(/b-1|p-1|data-|<script|<form|<input|onclick/i);
    expect((await getComposition(db.pool, id))!.status).toBe("sent");
    const entry = (await listAudit(db.pool, { limit: 20 })).find((a) => a.action === "mail.composition_queued")!;
    expect(entry.details).toEqual({ connectorId: gmailId, kind: "new", recipients: 2, buttons: 1, attachments: 0, images: 0 });
    expect(JSON.stringify(entry)).not.toContain("example.test/inscription");
  });

  it("Outlook : corps HTML chez Microsoft, brouillon neuf (sans fil), pas de doublon après une réponse perdue", async () => {
    const draft = await saveComposition(
      db.pool,
      {
        connectorId: outlookId,
        to: [{ name: null, address: "club@example.test" }],
        cc: [{ name: null, address: "staff@example.test" }],
        subject: "Invitation",
        document: invitation(),
      },
      "owner",
    );
    await sendComposition(db.pool, { id: draft.id, revision: draft.revision }, "owner");
    fake.loseNextSendResponse = true;
    await push(outlookId, outlookDef());
    await db.pool.query(`UPDATE mail_outbox SET next_attempt_at = now() WHERE draft_id = $1`, [draft.id]);
    await push(outlookId, outlookDef());
    expect(fake.graphSent).toHaveLength(1);
    const sent = fake.graphSent[0] as {
      replyTo?: string;
      body: { contentType: string; content: string };
      toRecipients: unknown[];
      ccRecipients: unknown[];
    };
    expect(sent.replyTo).toBeUndefined();
    expect(sent.body.contentType).toBe("HTML");
    expect(sent.body.content).toContain(`href="https://forms.example.test/inscription?evt=42&amp;lang=fr#confirmer"`);
    expect(sent.toRecipients).toEqual([{ emailAddress: { address: "club@example.test" } }]);
    expect(sent.ccRecipients).toEqual([{ emailAddress: { address: "staff@example.test" } }]);
    expect((await getComposition(db.pool, draft.id))!.status).toBe("sent");
  });

  it("07B : un document enrichi part en HTML et en texte de la même révision ; un brouillon 07A se relit en version 2", async () => {
    const rich: ComposeDoc = {
      v: 2,
      blocks: [
        { id: "h-1", type: "heading", level: 1, runs: [{ text: "Programme" }] },
        {
          id: "p-1",
          type: "paragraph",
          runs: [
            { text: "Rendez-vous " },
            { text: "samedi", b: true },
            { text: " : " },
            { text: "le plan", href: "https://club.example.test/plan" },
          ],
        },
        { id: "l-1", type: "list-item", ordered: true, indent: 0, runs: [{ text: "Arriver" }] },
        { id: "l-2", type: "list-item", ordered: true, indent: 0, runs: [{ text: "Jouer" }] },
        { id: "d-1", type: "divider" },
        {
          id: "t-1",
          type: "table",
          header: true,
          rows: [
            ["Heure", "Lieu"],
            ["10 h", "Salle fictive"],
          ],
        },
      ],
    };
    const draft = await saveComposition(
      db.pool,
      { connectorId: gmailId, to: [{ name: null, address: "equipe@example.test" }], subject: "Programme", document: rich },
      "owner",
    );
    expect((await getComposition(db.pool, draft.id))!.document).toEqual(rich);
    await sendComposition(db.pool, { id: draft.id, revision: draft.revision }, "owner");
    const before = fake.gmailSent.length;
    await push(gmailId, gmailDef());
    const { text, html } = parts(fake.gmailSent[before]!.raw);
    expect(html).toContain("<strong>samedi</strong>");
    expect(html).toContain('<a href="https://club.example.test/plan"');
    expect(html).toMatch(/<ol[^>]*><li[^>]*>Arriver<\/li><li[^>]*>Jouer<\/li><\/ol>/);
    expect(html).toContain("<hr");
    expect(html).toContain("<th");
    expect(html).not.toMatch(/h-1|p-1|data-|<script|onclick/i);
    expect(text).toContain("Rendez-vous samedi : le plan (https://club.example.test/plan)");
    expect(text).toMatch(/1\. Arriver\r?\n2\. Jouer/);
    expect(text).toContain("Heure | Lieu");

    // Un brouillon écrit par 07A (version 1) est relu sans perte.
    const old = await saveComposition(db.pool, { connectorId: gmailId, document: invitation() }, "owner");
    await db.pool.query(
      `UPDATE mail_drafts SET document = '{"v":1,"blocks":[{"id":"p-1","type":"paragraph","text":"Ancien texte"}]}'::jsonb WHERE id = $1`,
      [old.id],
    );
    expect((await getComposition(db.pool, old.id))!.document).toEqual({
      v: 2,
      blocks: [{ id: "p-1", type: "paragraph", runs: [{ text: "Ancien texte" }] }],
    });
  });

  it("un projet est un projet existant : une catégorie (Famille) est refusée", async () => {
    await expect(
      saveComposition(db.pool, { connectorId: gmailId, document: invitation(), contextId: "famille" }, "owner"),
    ).rejects.toMatchObject({ code: "INVALID_INPUT" });
  });
});

/** Un mail reçu sur un compte (relève simulée), rangé ou non dans un projet. */
async function receive(connectorId: string, providerId: string, patch: Partial<NormalizedMessage> = {}, contextId: string | null = null) {
  const at = new Date("2026-12-20T09:00:00Z");
  const message: NormalizedMessage = {
    providerId,
    threadId: `t-${providerId}`,
    messageIdHeader: `<${providerId}@mail.example.test>`,
    inReplyTo: null,
    references: null,
    folder: "inbox",
    labels: ["INBOX"],
    from: { name: "Camille Exemple", address: "camille@example.test" },
    to: [{ name: "Alex", address: "alex.gmail@example.test" }],
    cc: [],
    replyTo: [],
    subject: "Tournoi du samedi",
    snippet: "",
    bodyText: "Bonjour Alex,\nLa location coûte 125,50 €.\nCamille",
    bodyHtml: null,
    receivedAt: at,
    sentAt: at,
    isRead: true,
    isStarred: false,
    attachments: [],
    listUnsubscribe: null,
    listId: null,
    isBulk: false,
    sizeBytes: 1024,
    ...patch,
  };
  await withTransaction(db.pool, (client) =>
    applyRemoteMessage(client, { connectorId, contextId, actor: "owner", triageEnabled: false, triageFrom: at }, message),
  );
  return (await db.pool.query<{ item_id: string }>(`SELECT item_id FROM mail_messages WHERE provider_id = $1`, [providerId])).rows[0]!
    .item_id;
}

const text = (t: string, extra: Partial<{ b: true }> = {}): ComposeDoc => ({
  v: 2,
  blocks: [{ id: "p-1", type: "paragraph", runs: [{ text: t, ...extra }] }],
});

describe("Réponses et transferts dans la fenêtre de rédaction (07B, seconde partie)", () => {
  it("répondre à tous : bon compte, destinataires sans soi ; dans le fil chez Gmail, citation protégée, suivi", async () => {
    const own = (await getComposition(
      db.pool,
      (await saveComposition(db.pool, { connectorId: gmailId, document: text("x") }, "owner")).id,
    ))!.accountAddress;
    const mail = await receive(gmailId, "g-r1", {
      to: [
        { name: "Alex", address: own.toUpperCase() },
        { name: "Bo", address: "bo@example.test" },
      ],
      cc: [{ name: null, address: "lea@example.test" }],
    });
    const reply = await startComposition(db.pool, { mailItemId: mail, mode: "reply_all" }, "owner");
    expect(reply).toMatchObject({ kind: "reply", replyAll: true, connectorId: gmailId, subject: "Re: Tournoi du samedi" });
    expect(reply.to.map((a) => a.address)).toEqual(["camille@example.test"]);
    expect(reply.cc.map((a) => a.address)).toEqual(["bo@example.test", "lea@example.test"]);
    expect(reply.original!.quote).toMatch(/Camille Exemple <camille@example\.test> a écrit :\n> Bonjour Alex,/);
    // Le brouillon ouvert du mail est repris, pas doublé.
    expect((await startComposition(db.pool, { mailItemId: mail, mode: "reply" }, "owner")).id).toBe(reply.id);
    await expect(
      saveComposition(db.pool, { id: reply.id, revision: reply.revision, connectorId: outlookId, document: text("x") }, "owner"),
    ).rejects.toMatchObject({ code: "INVALID_INPUT" });
    const saved = await saveComposition(
      db.pool,
      {
        id: reply.id,
        revision: reply.revision,
        connectorId: gmailId,
        to: reply.to,
        cc: reply.cc,
        subject: reply.subject,
        document: text("D'accord pour samedi.", { b: true }),
        followUp: true,
      },
      "owner",
    );
    expect(saved.followUp).toBe(true);
    await sendComposition(db.pool, { id: saved.id, revision: saved.revision }, "owner");
    const before = fake.gmailSent.length;
    await push(gmailId, gmailDef());
    const sent = fake.gmailSent[before]!;
    expect(sent.threadId).toBe("t-g-r1");
    expect(sent.raw).toMatch(/^In-Reply-To: <g-r1@mail\.example\.test>$/m);
    const { text: plain, html } = parts(sent.raw);
    expect(plain).toMatch(/D'accord pour samedi\.\r?\n\r?\nLe .* Camille Exemple <camille@example\.test> a écrit :/);
    expect(html).toContain("<strong>D'accord pour samedi.</strong>");
    expect(html).toContain("<blockquote");
    const events = await listEvents(db.pool, { type: "mail.sent", itemId: mail });
    expect(events[0]!.payload).toMatchObject({ followUp: true });
    expect((await db.pool.query(`SELECT handled_at FROM mail_messages WHERE item_id = $1`, [mail])).rows[0].handled_at).not.toBeNull();
  });

  it("transférer : nouveau mail hors du fil, objet « Fwd: », en-tête du message transféré, pièce reprise puis retirée", async () => {
    const mail = await receive(gmailId, "g-f1", {
      attachments: [{ id: "a1", filename: "plan.pdf", mimeType: "application/pdf", size: 1200, inline: false }],
    });
    const forward = await startComposition(db.pool, { mailItemId: mail, mode: "forward" }, "owner");
    expect(forward).toMatchObject({ kind: "forward", subject: "Fwd: Tournoi du samedi", to: [], connectorId: gmailId });
    expect(forward.original!.attachments).toBe(1);
    expect(forward.attachments).toEqual([expect.objectContaining({ filename: "plan.pdf", fromOriginal: true })]);
    expect(forward.original!.quote.split("\n")[0]).toBe("---------- Message transféré ----------");
    // Alex la retire : elle ne part pas (le contrôle avant envoi le rappelle à l'écran).
    await removeDraftAttachment(db.pool, { draftId: forward.id, attachmentId: forward.attachments[0]!.id }, "owner");
    await expect(sendComposition(db.pool, { id: forward.id, revision: forward.revision }, "owner")).rejects.toMatchObject({
      code: "INVALID_INPUT",
    });
    const saved = await saveComposition(
      db.pool,
      {
        id: forward.id,
        revision: forward.revision,
        connectorId: gmailId,
        to: [{ name: null, address: "staff@example.test" }],
        subject: forward.subject,
        document: text("Pour info."),
      },
      "owner",
    );
    await sendComposition(db.pool, { id: saved.id, revision: saved.revision }, "owner");
    const before = fake.gmailSent.length;
    await push(gmailId, gmailDef());
    const sent = fake.gmailSent[before]!;
    expect(sent.threadId).toBeNull();
    expect(sent.raw).not.toMatch(/^In-Reply-To:/m);
    const { text: plain, html } = parts(sent.raw);
    expect(plain).toContain("Pour info.");
    expect(plain).toContain("---------- Message transféré ----------\r\nDe : Camille Exemple <camille@example.test>");
    expect(html).toContain("Message transféré");
  });

  it("une réponse écrite par l'ancienne zone de texte (ou l'IA) remplace le document : la fenêtre ouverte le voit", async () => {
    const mail = await receive(gmailId, "g-t1");
    const reply = await startComposition(db.pool, { mailItemId: mail, mode: "reply" }, "owner");
    const saved = await saveComposition(
      db.pool,
      {
        id: reply.id,
        revision: reply.revision,
        connectorId: gmailId,
        to: reply.to,
        subject: reply.subject,
        document: text("Mis en forme", { b: true }),
      },
      "owner",
    );
    await saveDraft(db.pool, mail, { to: reply.to, subject: reply.subject, body: "Écrit en texte.\n\nAlex" }, "owner");
    const now = (await getComposition(db.pool, reply.id))!;
    expect(now.revision).toBe(saved.revision + 1);
    expect(now.document.blocks.map((b) => (b.type === "paragraph" ? b.runs[0]?.text : b.type))).toEqual(["Écrit en texte.", "Alex"]);
    const stale = await saveComposition(
      db.pool,
      { id: reply.id, revision: saved.revision, connectorId: gmailId, document: text("vieux") },
      "owner",
    );
    expect(stale.conflict).toBe(true);
    expect((await getComposition(db.pool, reply.id))!.document.blocks).toHaveLength(2);
  });

  it("compte texte seul : refus sans accord, puis seule la version texte part (bouton « Libellé — adresse »)", async () => {
    await db.pool.query(`UPDATE connectors SET config = config || '{"sendFormat":"text"}' WHERE id = $1`, [gmailId]);
    try {
      const draft = await saveComposition(
        db.pool,
        { connectorId: gmailId, to: [{ name: null, address: "a@example.test" }], subject: "Texte seul", document: invitation() },
        "owner",
      );
      expect(draft.sendFormat).toBe("text");
      await expect(sendComposition(db.pool, { id: draft.id, revision: draft.revision }, "owner")).rejects.toMatchObject({
        code: "CONFLICT",
      });
      await sendComposition(db.pool, { id: draft.id, revision: draft.revision, acceptTextOnly: true }, "owner");
      const before = fake.gmailSent.length;
      await push(gmailId, gmailDef());
      const raw = fake.gmailSent[before]!.raw;
      expect(raw).toMatch(/^Content-Type: text\/plain; charset=UTF-8$/m);
      expect(raw).not.toContain("text/html");
      const entry = (await listAudit(db.pool, { limit: 50 })).find((a) => a.action === "mail.composition_queued" && a.target === draft.id)!;
      expect(entry.details).toMatchObject({ kind: "new", textOnly: true });
    } finally {
      await db.pool.query(`UPDATE connectors SET config = config - 'sendFormat' WHERE id = $1`, [gmailId]);
    }
  });

  it("compte proposé : selon le projet et les destinataires, conflit quand ils divergent", async () => {
    await receive(outlookId, "o-p1", { from: { name: null, address: "club@example.test" } }, "tigerstorm");
    await receive(outlookId, "o-p2", { from: { name: null, address: "club@example.test" } }, "tigerstorm");
    const byProject = await suggestAccount(db.pool, { contextId: "tigerstorm" });
    expect(byProject).toMatchObject({ suggested: outlookId, conflict: [] });
    expect(byProject.projectUsage).toEqual([{ connectorId: outlookId, count: 2 }]);
    // Camille écrit au compte Gmail (mails reçus plus haut) : projet et destinataires divergent.
    const both = await suggestAccount(db.pool, { contextId: "tigerstorm", addresses: ["Camille@example.test"] });
    expect(both.suggested).toBeNull();
    expect(both.conflict.map((c) => c.connectorId)).toEqual([outlookId, gmailId]);
    expect((await suggestAccount(db.pool, { addresses: ["camille@example.test"] })).suggested).toBe(gmailId);
  });
});

/** La partie HTML d'un message, où qu'elle soit dans l'arbre MIME. */
function htmlPart(raw: string): string {
  const head = "Content-Type: text/html; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n";
  const start = raw.indexOf(head) + head.length;
  return Buffer.from(raw.slice(start, raw.indexOf("\r\n--", start)).replace(/\r\n/g, ""), "base64").toString("utf8");
}

/** Le contenu d'une partie MIME désignée par son nom de fichier, décodé. */
function partContent(raw: string, filename: string): Buffer {
  const at = raw.indexOf(`filename="${filename}"`);
  const start = raw.indexOf("\r\n\r\n", at) + 4;
  const end = raw.indexOf("\r\n--", start);
  return Buffer.from(raw.slice(start, end).replace(/\r\n/g, ""), "base64");
}

const PNG = Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), Buffer.from("image fictive")]);

describe("Pièces jointes et images du texte (07B, dernière partie)", () => {
  it("Gmail : fichier chiffré en base, image citée par cid:, tout part une fois puis s'efface de SYLAS", async () => {
    const draft = await saveComposition(
      db.pool,
      {
        connectorId: gmailId,
        to: [{ name: null, address: "equipe@example.test" }],
        subject: "Plan et devis",
        document: text("Voir ci-joint."),
      },
      "owner",
    );
    const pdf = await addDraftAttachment(
      db.pool,
      keyring,
      { draftId: draft.id, file: { name: "Devis été.pdf", bytes: Buffer.from("%PDF-1.7 devis fictif") } },
      "owner",
    );
    const image = await addDraftAttachment(
      db.pool,
      keyring,
      { draftId: draft.id, inline: true, file: { name: "plan.png", bytes: PNG } },
      "owner",
    );
    expect(pdf).toMatchObject({ filename: "Devis été.pdf", mimeType: "application/pdf", inline: false });
    // Le contenu est chiffré dans la base.
    const stored = (await db.pool.query<{ content: Buffer }>(`SELECT content FROM mail_draft_attachments WHERE id = $1`, [pdf.id]))
      .rows[0]!;
    expect(stored.content.includes(Buffer.from("devis fictif"))).toBe(false);
    await expect(
      addDraftAttachment(
        db.pool,
        keyring,
        { draftId: draft.id, inline: true, file: { name: "x.png", bytes: Buffer.from("<svg/>") } },
        "owner",
      ),
    ).rejects.toMatchObject({ code: "INVALID_INPUT" });

    const withImage: ComposeDoc = {
      v: 2,
      blocks: [
        { id: "p-1", type: "paragraph", runs: [{ text: "Voir ci-joint." }] },
        { id: "i-1", type: "image", attachmentId: image.id, alt: "Plan d'accès", width: 300, align: "left" },
      ],
    };
    const saved = await saveComposition(
      db.pool,
      { id: draft.id, revision: draft.revision, connectorId: gmailId, to: draft.to, subject: draft.subject, document: withImage },
      "owner",
    );
    expect(saved.attachments.map((a) => a.filename)).toEqual(["Devis été.pdf", "plan.png"]);
    await sendComposition(db.pool, { id: saved.id, revision: saved.revision }, "owner");
    const before = fake.gmailSent.length;
    await push(gmailId, gmailDef());
    const raw = fake.gmailSent[before]!.raw;
    expect(raw).toMatch(/^Content-Type: multipart\/mixed; boundary=/m);
    expect(raw).toContain(`Content-ID: <${image.id}@sylas>`);
    expect(htmlPart(raw)).toContain(`src="cid:${image.id}@sylas"`);
    expect(partContent(raw, "Devis ete.pdf").toString()).toBe("%PDF-1.7 devis fictif");
    expect(partContent(raw, "plan.png").equals(PNG)).toBe(true);
    expect((await db.pool.query(`SELECT count(*)::int AS n FROM mail_draft_attachments WHERE draft_id = $1`, [draft.id])).rows[0].n).toBe(
      0,
    );
    const entry = (await listAudit(db.pool, { limit: 50 })).find((a) => a.action === "mail.composition_queued" && a.target === draft.id)!;
    expect(entry.details).toMatchObject({ attachments: 1, images: 1 });
    expect(JSON.stringify(entry)).not.toContain("Devis");
  });

  it("une image citée mais retirée bloque l'envoi ; Outlook refuse un fichier de plus de 18 Mo", async () => {
    const draft = await saveComposition(
      db.pool,
      { connectorId: gmailId, to: [{ name: null, address: "a@example.test" }], document: text("x") },
      "owner",
    );
    const image = await addDraftAttachment(
      db.pool,
      keyring,
      { draftId: draft.id, inline: true, file: { name: "plan.png", bytes: PNG } },
      "owner",
    );
    const saved = await saveComposition(
      db.pool,
      {
        id: draft.id,
        revision: draft.revision,
        connectorId: gmailId,
        to: draft.to,
        document: { v: 2, blocks: [{ id: "i-1", type: "image", attachmentId: image.id, alt: "Plan", width: 300, align: "left" }] },
      },
      "owner",
    );
    await removeDraftAttachment(db.pool, { draftId: draft.id, attachmentId: image.id }, "owner");
    await expect(sendComposition(db.pool, { id: saved.id, revision: saved.revision }, "owner")).rejects.toMatchObject({
      code: "INVALID_INPUT",
    });

    const outlook = await saveComposition(db.pool, { connectorId: outlookId, document: text("x") }, "owner");
    await expect(
      addDraftAttachment(
        db.pool,
        keyring,
        { draftId: outlook.id, file: { name: "scan.pdf", bytes: Buffer.alloc(19 * 1024 * 1024, 1) } },
        "owner",
      ),
    ).rejects.toMatchObject({ code: "INVALID_INPUT", message: expect.stringContaining("18 Mo en tout (Outlook)") });
  });

  it("Outlook : les pièces sont posées sur le brouillon (image avec son Content-ID), une seule fois", async () => {
    const draft = await saveComposition(
      db.pool,
      {
        connectorId: outlookId,
        to: [{ name: null, address: "club@example.test" }],
        subject: "Avec pièce",
        document: text("Voir ci-joint."),
      },
      "owner",
    );
    await addDraftAttachment(
      db.pool,
      keyring,
      { draftId: draft.id, file: { name: "liste.csv", bytes: Buffer.from("nom;role\nA;B") } },
      "owner",
    );
    await sendComposition(db.pool, { id: draft.id, revision: draft.revision }, "owner");
    const before = fake.graphSent.length;
    await push(outlookId, outlookDef());
    const sent = fake.graphSent[before] as { attachments: { name: string; contentType: string; contentBytes: string }[] };
    expect(sent.attachments).toHaveLength(1);
    expect(sent.attachments[0]).toMatchObject({ name: "liste.csv", contentType: "text/csv" });
    expect(Buffer.from(sent.attachments[0]!.contentBytes, "base64").toString()).toBe("nom;role\nA;B");
  });

  it("Outlook : une pièce de 7 Mo part par morceaux, entière et une fois, même après une panne ; le jeton n'y va pas", async () => {
    const draft = await saveComposition(
      db.pool,
      {
        connectorId: outlookId,
        to: [{ name: null, address: "club@example.test" }],
        subject: "Grosse pièce",
        document: text("Voir ci-joint."),
      },
      "owner",
    );
    const bytes = Buffer.alloc(7 * 1024 * 1024, "grosse pièce fictive ");
    await addDraftAttachment(db.pool, keyring, { draftId: draft.id, file: { name: "plan.zip", bytes } }, "owner");
    await sendComposition(db.pool, { id: draft.id, revision: draft.revision }, "owner");
    const before = fake.graphSent.length;
    // Trois refus de suite : l'envoi s'arrête sans rien poser ni envoyer, puis reprend tout seul au passage suivant.
    fake.failChunks = 3;
    await push(outlookId, outlookDef());
    expect(fake.graphSent).toHaveLength(before);
    await db.pool.query("UPDATE mail_outbox SET next_attempt_at = now() WHERE status = 'pending'");
    await push(outlookId, outlookDef());
    expect(fake.graphSent).toHaveLength(before + 1);
    const sent = fake.graphSent[before] as { attachments: { name: string; contentBytes: string }[] };
    expect(sent.attachments.map((a) => a.name)).toEqual(["plan.zip"]);
    expect(Buffer.from(sent.attachments[0]!.contentBytes, "base64").equals(bytes)).toBe(true);
    expect(fake.uploadAuthorizations).toBe(0);
  });

  it("transfert : la pièce du mail d'origine part, relue chez le fournisseur ; introuvable, l'envoi s'arrête en le disant", async () => {
    const providerId = fake.gmailReceive({
      from: "Camille <camille@example.test>",
      subject: "Plan du site",
      text: "Voici le plan.",
      attachment: { filename: "plan.pdf", mimeType: "application/pdf", size: 20, content: Buffer.from("%PDF-1.7 plan fictif") },
    });
    const mail = await receive(gmailId, providerId, {
      attachments: [{ id: `att-${providerId}`, filename: "plan.pdf", mimeType: "application/pdf", size: 20, inline: false }],
    });
    const forward = await startComposition(db.pool, { mailItemId: mail, mode: "forward" }, "owner");
    expect(forward.attachments).toEqual([expect.objectContaining({ filename: "plan.pdf", fromOriginal: true })]);
    const saved = await saveComposition(
      db.pool,
      {
        id: forward.id,
        revision: forward.revision,
        connectorId: gmailId,
        to: [{ name: null, address: "staff@example.test" }],
        subject: forward.subject,
        document: text("Pour info."),
      },
      "owner",
    );
    await sendComposition(db.pool, { id: saved.id, revision: saved.revision }, "owner");
    const before = fake.gmailSent.length;
    await push(gmailId, gmailDef());
    expect(partContent(fake.gmailSent[before]!.raw, "plan.pdf").toString()).toBe("%PDF-1.7 plan fictif");
    // Aucune copie du fichier d'origine dans SYLAS, ni avant ni après.
    expect((await db.pool.query(`SELECT count(*)::int AS n FROM mail_draft_attachments WHERE draft_id = $1`, [forward.id])).rows[0].n).toBe(
      0,
    );

    const ghost = await receive(gmailId, "g-ghost", {
      attachments: [{ id: "att-disparue", filename: "disparue.pdf", mimeType: "application/pdf", size: 10, inline: false }],
    });
    const lost = await startComposition(db.pool, { mailItemId: ghost, mode: "forward" }, "owner");
    const lostSaved = await saveComposition(
      db.pool,
      {
        id: lost.id,
        revision: lost.revision,
        connectorId: gmailId,
        to: [{ name: null, address: "staff@example.test" }],
        subject: lost.subject,
        document: text("Pour info."),
      },
      "owner",
    );
    await sendComposition(db.pool, { id: lostSaved.id, revision: lostSaved.revision }, "owner");
    const count = fake.gmailSent.length;
    await push(gmailId, gmailDef());
    expect(fake.gmailSent.length).toBe(count);
    const outbox = await db.pool.query<{ last_error: string }>(`SELECT last_error FROM mail_outbox WHERE draft_id = $1`, [lost.id]);
    expect(outbox.rows[0]!.last_error).toContain("« disparue.pdf » du mail transféré n'est plus disponible");
  });
});

describe("Signature mise en forme (13A)", () => {
  it("styles gardés du réglage à l'envoi ; un lien dangereux ou un texte différent est refusé", async () => {
    const runs = [{ text: "Alex Exemple", b: true as const }, { text: "\n" }, { text: "Le club", href: "https://club.example.test" }];
    const body = "Alex Exemple\nLe club";
    const save = (extra: object) => saveSignature(db.pool, { connectorId: outlookId, kind: "full", body, ...extra }, "owner");
    await expect(save({ runs: [{ text: body, href: "javascript:alert(1)" }] })).rejects.toThrow();
    await expect(save({ runs: [{ text: "Autre", b: true }] })).rejects.toMatchObject({ code: "INVALID_INPUT" });
    expect((await save({ runs: [{ text: body }] })).runs).toBeNull();
    const signature = await save({ runs });
    const { choice } = await suggestSignature(db.pool, { connectorId: outlookId, addresses: ["neuf@example.test"] });
    expect(choice).toMatchObject({ body, runs, signatureId: signature.id });
    const draft = await saveComposition(
      db.pool,
      {
        connectorId: outlookId,
        to: [{ name: null, address: "neuf@example.test" }],
        subject: "Signé",
        document: text("Bonjour"),
        signature: { choice: "auto", signatureId: signature.id, body, runs, edited: false, reason: null },
      },
      "owner",
    );
    expect((await listVersions(db.pool, draft.id)).length).toBe(1);
    await sendComposition(db.pool, { id: draft.id, revision: draft.revision }, "owner");
    await push(outlookId, outlookDef());
    const html = (fake.graphSent.at(-1) as { body: { content: string } }).body.content;
    expect(html).toContain("<strong>Alex Exemple</strong><br>");
    expect(html).toMatch(/<a href="https:\/\/club\.example\.test"[^>]*>Le club<\/a>/);
    await db.pool.query("DELETE FROM mail_signatures WHERE connector_id = $1", [outlookId]);
  });
});

describe("Logo d'une signature (17C)", () => {
  const LOGO = Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), Buffer.from("logo fictif")]);
  const add = async (bytes: Buffer) =>
    (await runAction(db.pool, { kind: "owner" }, "mail.logo.add", { bytes }, {}, { keyring: () => keyring })).id;
  const write = async (connectorId: string, logo: { id: string; alt: string; width: number; href?: string } | null) => {
    const draft = await saveComposition(
      db.pool,
      {
        connectorId,
        to: [{ name: null, address: "logo@example.test" }],
        subject: "Avec logo",
        document: text("Bonjour"),
        signature: { choice: "auto", signatureId: null, body: "Alex Exemple", runs: null, logo, edited: false, reason: null },
      },
      "owner",
    );
    expect((await getComposition(db.pool, draft.id))!.signature.logo).toEqual(logo);
    await sendComposition(db.pool, { id: draft.id, revision: draft.revision }, "owner");
    return draft.id;
  };

  it("PNG ou JPEG seulement, gardé une fois, chiffré ; une IA n'en ajoute pas", async () => {
    const id = await add(LOGO);
    expect(await add(LOGO)).toBe(id);
    const raw = (await db.pool.query<{ content: Buffer }>("SELECT content FROM mail_logos WHERE id = $1", [id])).rows[0]!.content;
    expect(raw.includes(Buffer.from("logo fictif"))).toBe(false);
    expect(await readLogo(db.pool, keyring, id)).toEqual({ mimeType: "image/png", bytes: LOGO });
    await expect(add(Buffer.from("<svg onload='alert(1)'/>"))).rejects.toMatchObject({ code: "INVALID_INPUT" });
    await expect(add(Buffer.concat([LOGO, Buffer.alloc(300 * 1024)]))).rejects.toMatchObject({ code: "TOO_LARGE" });
    await expect(runAction(db.pool, agent, "mail.logo.add", { bytes: LOGO }, {}, { keyring: () => keyring })).rejects.toThrow();
  });

  it("enregistré avec la signature et proposé ; lien dangereux, logo inconnu ou sans description refusés", async () => {
    const id = await add(LOGO);
    const logo = { id, alt: "Logo du club fictif", width: 140, href: "https://club.example.test" };
    const save = (extra: object | null) =>
      saveSignature(db.pool, { connectorId: gmailId, kind: "full", body: "Alex Exemple", logo: extra && { ...logo, ...extra } }, "owner");
    await expect(save({ href: "javascript:alert(1)" })).rejects.toThrow();
    await expect(save({ alt: " " })).rejects.toThrow();
    await expect(save({ id: "00000000-0000-4000-8000-000000000009" })).rejects.toMatchObject({ code: "INVALID_INPUT" });
    expect((await save({})).logo).toEqual(logo);
    const { choice } = await suggestSignature(db.pool, { connectorId: gmailId, addresses: ["neuf@example.test"] });
    expect(choice.logo).toEqual(logo);
    expect((await save(null)).logo).toBeNull();
    await db.pool.query("DELETE FROM mail_signatures WHERE connector_id = $1", [gmailId]);
  });

  it("part à l'intérieur du mail chez Gmail et Outlook, jamais par une adresse, et pas avec un compte texte seul", async () => {
    const id = await add(LOGO);
    const logo = { id, alt: "Logo", width: 140 };
    await write(gmailId, logo);
    let before = fake.gmailSent.length;
    await push(gmailId, gmailDef());
    const raw = fake.gmailSent[before]!.raw;
    expect(raw).toContain(`Content-ID: <logo-${id}@sylas>`);
    expect(htmlPart(raw)).toContain(`src="cid:logo-${id}@sylas" alt="Logo" width="140"`);
    expect(htmlPart(raw)).not.toMatch(/src="(https?:|\/)/);
    expect(partContent(raw, "logo.png").equals(LOGO)).toBe(true);

    await write(outlookId, logo);
    await push(outlookId, outlookDef());
    const sent = fake.graphSent.at(-1) as {
      body: { content: string };
      attachments?: { name: string; contentId?: string; isInline?: boolean }[];
    };
    expect(sent.body.content).toContain(`cid:logo-${id}@sylas`);
    expect(JSON.stringify(sent)).toContain(`logo-${id}@sylas`);

    await db.pool.query(`UPDATE connectors SET config = config || '{"sendFormat":"text"}' WHERE id = $1`, [gmailId]);
    try {
      await write(gmailId, logo);
      before = fake.gmailSent.length;
      await push(gmailId, gmailDef());
      expect(fake.gmailSent[before]!.raw).not.toMatch(/logo-|logo\.png|multipart/);
    } finally {
      await db.pool.query(`UPDATE connectors SET config = config - 'sendFormat' WHERE id = $1`, [gmailId]);
    }
  });

  it("un logo inutilisé s'efface trente jours après ; cité par un mail non envoyé, il reste", async () => {
    const [used, unused] = [await add(LOGO), await add(Buffer.concat([LOGO, Buffer.from("2")]))];
    const draft = await saveComposition(
      db.pool,
      {
        connectorId: gmailId,
        document: text("x"),
        signature: {
          choice: "full",
          signatureId: null,
          body: "Alex",
          runs: null,
          logo: { id: used, alt: "Logo", width: 100 },
          edited: true,
          reason: null,
        },
      },
      "owner",
    );
    expect(await purgeLogos(db.pool)).toBe(0);
    await db.pool.query("UPDATE mail_logos SET used_at = now() - interval '31 days'");
    expect(await purgeLogos(db.pool)).toBe(1);
    expect(await readLogo(db.pool, keyring, unused)).toBeNull();
    expect(await readLogo(db.pool, keyring, used)).not.toBeNull();
    await db.pool.query("DELETE FROM mail_drafts WHERE id = $1", [draft.id]);
  });
});

describe("Signatures et versions (07C)", () => {
  it("la signature suit le projet, la relation et le fil ; une seule, avant la citation, telle qu'enregistrée", async () => {
    await saveSignature(db.pool, { connectorId: gmailId, kind: "full", body: "Alex Exemple\nClub fictif" }, "owner");
    await saveSignature(db.pool, { connectorId: gmailId, kind: "short", body: "Alex" }, "owner");
    await saveSignature(
      db.pool,
      { connectorId: gmailId, contextId: "tigerstorm", kind: "full", body: "Alex — Tigerstorm (fictif)" },
      "owner",
    );
    await expect(
      saveSignature(db.pool, { connectorId: gmailId, contextId: "famille", kind: "full", body: "x" }, "owner"),
    ).rejects.toMatchObject({
      code: "INVALID_INPUT",
    });
    // Camille est connue de ce compte hors projet : sur Tigerstorm, c'est un premier contact.
    const first = await suggestSignature(db.pool, { connectorId: gmailId, contextId: "tigerstorm", addresses: ["camille@example.test"] });
    expect(first.choice).toMatchObject({ kind: "full", body: "Alex — Tigerstorm (fictif)" });
    const known = await suggestSignature(db.pool, { connectorId: gmailId, addresses: ["camille@example.test"] });
    expect(known.choice).toMatchObject({ kind: "short", body: "Alex" });
    const mixed = await suggestSignature(db.pool, { connectorId: gmailId, addresses: ["camille@example.test", "inconnu@example.test"] });
    expect(mixed.choice).toMatchObject({ kind: "full", body: "Alex Exemple\nClub fictif", ambiguous: true });

    const mail = await receive(gmailId, "g-sig1");
    const reply = await startComposition(db.pool, { mailItemId: mail, mode: "reply" }, "owner");
    expect(reply.signature.choice).toBe("auto");
    const suggestion = await suggestSignature(db.pool, {
      connectorId: gmailId,
      addresses: reply.to.map((a) => a.address),
      draftId: reply.id,
    });
    const saved = await saveComposition(
      db.pool,
      {
        id: reply.id,
        revision: reply.revision,
        connectorId: gmailId,
        to: reply.to,
        subject: reply.subject,
        document: text("Merci, c'est noté."),
        signature: {
          choice: "auto",
          signatureId: suggestion.choice.signatureId,
          body: "Alex (retouchée)",
          edited: true,
          reason: suggestion.choice.reason,
        },
      },
      "owner",
    );
    expect(saved.signature).toMatchObject({ body: "Alex (retouchée)", edited: true });
    await sendComposition(db.pool, { id: saved.id, revision: saved.revision }, "owner");
    const before = fake.gmailSent.length;
    await push(gmailId, gmailDef());
    const { text: plain } = parts(fake.gmailSent[before]!.raw);
    expect(plain).toMatch(/Merci, c'est noté\.\r?\n\r?\n-- \r?\nAlex \(retouchée\)\r?\n\r?\nLe .* a écrit :/);
    expect(plain.match(/^-- $/gm)).toHaveLength(1);
  });

  it("versions : étapes manuelles regroupées, variante d'une autre fenêtre gardée, restauration sans destinataires ni pièces", async () => {
    const draft = await saveComposition(
      db.pool,
      { connectorId: gmailId, to: [{ name: null, address: "a@example.test" }], subject: "Premier jet", document: text("Version une.") },
      "owner",
    );
    const second = await saveComposition(
      db.pool,
      {
        id: draft.id,
        revision: draft.revision,
        connectorId: gmailId,
        to: draft.to,
        subject: "Premier jet",
        document: text("Version deux."),
      },
      "owner",
    );
    // Deux enregistrements rapprochés : une seule version manuelle, à jour.
    let versions = await listVersions(db.pool, draft.id);
    expect(versions.map((v) => v.origin)).toEqual(["manual"]);
    // Vieillir cette version : la suivante en ouvre une nouvelle.
    await db.pool.query(`UPDATE mail_draft_versions SET created_at = now() - interval '10 minutes' WHERE draft_id = $1`, [draft.id]);
    const third = await saveComposition(
      db.pool,
      {
        id: draft.id,
        revision: second.revision,
        connectorId: gmailId,
        to: draft.to,
        subject: "Second jet",
        document: text("Version trois."),
      },
      "owner",
    );
    // Une autre fenêtre restée sur l'ancienne révision : rien n'est écrasé, sa variante est gardée.
    const other = await saveComposition(
      db.pool,
      {
        id: draft.id,
        revision: second.revision,
        connectorId: gmailId,
        to: draft.to,
        subject: "Autre fenêtre",
        document: text("Variante."),
      },
      "owner",
    );
    expect(other.conflict).toBe(true);
    versions = await listVersions(db.pool, draft.id);
    expect(versions.map((v) => v.origin)).toEqual(["conflict", "manual", "manual"]);
    expect(versions[1]!.nature).toBe("Texte modifié, objet");
    expect((await getVersion(db.pool, draft.id, versions[0]!.id))!.subject).toBe("Autre fenêtre");

    // Entre-temps : un autre destinataire et une pièce jointe ; la restauration n'y touche pas.
    const withMore = await saveComposition(
      db.pool,
      {
        id: draft.id,
        revision: third.revision,
        connectorId: gmailId,
        to: [{ name: null, address: "b@example.test" }],
        subject: "Second jet",
        document: text("Version trois."),
      },
      "owner",
    );
    await addDraftAttachment(db.pool, keyring, { draftId: draft.id, file: { name: "a.txt", bytes: Buffer.from("x") } }, "owner");
    await expect(restoreVersion(db.pool, { draftId: draft.id, versionId: versions[2]!.id, revision: 1 }, "owner")).rejects.toMatchObject({
      code: "CONFLICT",
    });
    const restored = await restoreVersion(db.pool, { draftId: draft.id, versionId: versions[2]!.id, revision: withMore.revision }, "owner");
    expect(restored).toMatchObject({ subject: "Premier jet", revision: withMore.revision + 1, warnings: [] });
    const now = (await getComposition(db.pool, draft.id))!;
    expect(now.to.map((a) => a.address)).toEqual(["b@example.test"]);
    expect(now.attachments).toHaveLength(1);
    expect(now.document).toEqual(text("Version deux."));
    const after = await listVersions(db.pool, draft.id);
    expect(after[0]).toMatchObject({ origin: "restore", nature: expect.stringMatching(/^Restauration de la version du /) });
    expect(after.length).toBe(versions.length + 2);

    // Rien n'est envoyé par une restauration ; à l'envoi, l'historique s'efface avec les pièces.
    expect((await db.pool.query(`SELECT count(*)::int AS n FROM mail_outbox WHERE draft_id = $1`, [draft.id])).rows[0].n).toBe(0);
    await sendComposition(db.pool, { id: draft.id, revision: restored.revision }, "owner");
    await push(gmailId, gmailDef());
    expect(await listVersions(db.pool, draft.id)).toEqual([]);
  });
});
