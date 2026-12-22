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
import { getComposition, saveComposition, sendComposition } from "@/domains/mail/compositions";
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
    await expect(
      saveComposition(db.pool, { id, revision: 1, connectorId: gmailId, document: invitation() }, "owner"),
    ).rejects.toMatchObject({ code: "CONFLICT" });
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
    expect(entry.details).toEqual({ connectorId: gmailId, recipients: 2, buttons: 1 });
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
