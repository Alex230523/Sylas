import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { runAction } from "@/actions/run";
import { decryptField, generateKey, parseKeyring } from "@/lib/crypto/field-encryption";
import { listAudit } from "@/lib/audit/audit";
import { listEvents } from "@/lib/events/events";
import { listLinks } from "@/lib/items/links";
import { createLogger } from "@/lib/logger";
import { listNotifications } from "@/lib/notifications/notifications";
import { setApiKey } from "@/ai/settings";
import { pendingPurpose, saveOAuthApp } from "@/connectors/oauth";
import { finishMailConnection, startMailConnection } from "@/connectors/mail-accounts";
import { gmailConnector } from "@/connectors/gmail";
import { outlookConnector } from "@/connectors/outlook";
import { runConnectorPush, runConnectorSync } from "@/connectors/runner";
import { getConnector, secretsContext } from "@/connectors/store";
import { correctedMailsForEval, correctTriage, requeueTriage, triagePending } from "@/domains/mail/triage";
import { getMailDetail, listMails } from "@/domains/mail/inbox";
import { proposeReply, queueReply } from "@/domains/mail/drafts";
import { queueArchive } from "@/domains/mail/outbox";
import { decodeEncodedWords } from "@/domains/mail/addresses";
import { listOpenParcels, sendReturnReminders } from "@/domains/mail/parcels";
import { getDocument, readVaultFile } from "@/domains/documents/documents";
import { listImports, requestMailImport } from "@/domains/documents/imports";
import { processAutomationEvents } from "@/automations/engine";
import { syncBuiltinRules } from "@/automations/store";
import { createTestDatabase, type TestDatabase } from "../support/database";
import { FakeAnthropic, reply } from "../support/fake-anthropic";
import { FakeMailProviders } from "../support/fake-mail";

/**
 * Module Mails (ADR 0018) contre de faux fournisseurs (Google OAuth, Gmail,
 * Microsoft Graph) et une fausse API Claude : branchement OAuth, import par
 * tranches, changements, jetons, tri (règles et IA), colis, demandes,
 * brouillons et envoi sans doublon, Outlook.
 */
let db: TestDatabase;
let fake: FakeMailProviders;
let ai: FakeAnthropic;
const keyring = parseKeyring(`test:${generateKey()}`);
const logger = createLogger("error", {}, () => {});
const redirectUri = "https://sylas.example.test/api/mail/oauth/retour";
let gmailId = "";
let outlookId = "";

const gmailDef = () =>
  gmailConnector({ apiBaseUrl: fake.gmailBase, endpoints: fake.endpoints("google"), messagesPerRun: 3, sleep: async () => {} });
const outlookDef = () =>
  outlookConnector({ apiBaseUrl: fake.graphBase, endpoints: fake.endpoints("microsoft"), messagesPerRun: 3, sleep: async () => {} });
const aiDeps = () => ({ keyring, env: { SYLAS_ANTHROPIC_BASE_URL: ai.url } });

async function sync(id: string, definition = gmailDef()) {
  return runConnectorSync(db.pool, keyring, (await getConnector(db.pool, id))!, definition, logger, "manual");
}
async function push(id: string, definition = gmailDef()) {
  return runConnectorPush(db.pool, keyring, (await getConnector(db.pool, id))!, definition, logger);
}
async function connect(provider: "google" | "microsoft", label: string, contextId: string | null) {
  const { authorizeUrl } = await startMailConnection(db.pool, keyring, { provider, label, contextId }, redirectUri, {
    endpoints: fake.endpoints(provider),
  });
  const { code, state } = fake.approve(authorizeUrl, provider);
  return finishMailConnection(
    db.pool,
    keyring,
    { state, code, error: null },
    {
      redirectUri,
      actor: "owner",
      deps: { endpoints: fake.endpoints(provider), gmailBaseUrl: fake.gmailBase, graphBaseUrl: fake.graphBase },
    },
  );
}
async function mailByProviderId(providerId: string) {
  return (
    await db.pool.query<{ item_id: string; folder: string; removed_remotely_at: Date | null }>(
      `SELECT item_id, folder, removed_remotely_at FROM mail_messages WHERE provider_id = $1`,
      [providerId],
    )
  ).rows[0];
}

beforeAll(async () => {
  db = await createTestDatabase("mail");
  fake = await new FakeMailProviders().start();
  ai = await new FakeAnthropic().start();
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
});

afterAll(async () => {
  await ai?.stop();
  await fake?.stop();
  await db?.drop();
});

beforeEach(() => {
  ai.queue.length = 0;
  ai.requests.length = 0;
});

describe("branchement d'une boîte Gmail (OAuth)", () => {
  it("prépare l'autorisation avec PKCE et un état à usage unique, puis crée le connecteur", async () => {
    const { authorizeUrl } = await startMailConnection(
      db.pool,
      keyring,
      { provider: "google", label: "Gmail Tigerstorm", contextId: "tigerstorm" },
      redirectUri,
      { endpoints: fake.endpoints("google") },
    );
    const url = new URL(authorizeUrl);
    expect(url.searchParams.get("client_id")).toBe(fake.clients.google.id);
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(url.searchParams.get("access_type")).toBe("offline");
    expect(url.searchParams.get("scope")).toBe(
      "https://www.googleapis.com/auth/gmail.modify https://www.googleapis.com/auth/gmail.settings.basic",
    );
    expect(url.searchParams.get("redirect_uri")).toBe(redirectUri);

    const { code, state } = fake.approve(authorizeUrl, "google");
    const deps = { endpoints: fake.endpoints("google"), gmailBaseUrl: fake.gmailBase };
    const result = await finishMailConnection(db.pool, keyring, { state, code, error: null }, { redirectUri, actor: "owner", deps });
    gmailId = result.connectorId;
    expect(result).toEqual({ connectorId: "mail-club-example-test", created: true });

    // Le même état ne sert qu'une fois (rejeu d'une adresse de retour).
    await expect(
      finishMailConnection(db.pool, keyring, { state, code, error: null }, { redirectUri, actor: "owner", deps }),
    ).rejects.toThrow(/inconnue ou expirée/);

    const connector = (await getConnector(db.pool, gmailId))!;
    expect(connector).toMatchObject({ kind: "gmail", label: "Gmail Tigerstorm", context_id: "tigerstorm", enabled: true });
    expect(connector.config).toMatchObject({ provider: "google", address: "club@example.test", triage: true });
    expect(connector.sync_requested_at).not.toBeNull();
    const stored = (await db.pool.query(`SELECT secrets_encrypted FROM connectors WHERE id = $1`, [gmailId])).rows[0]
      .secrets_encrypted as string;
    expect(stored).not.toContain("refresh-");
    const audit = (await listAudit(db.pool, { limit: 3 })).find((a) => a.action === "mail.account_connected")!;
    expect(audit.details).toEqual({ provider: "google", reconnected: false });
    expect(JSON.stringify(audit)).not.toContain("club@example.test");
  });

  it("lit le but d'une demande sans la consommer, puis la refuse passé 10 minutes (plan unique 06)", async () => {
    const { authorizeUrl } = await startMailConnection(db.pool, keyring, { provider: "google", label: "X", contextId: null }, redirectUri, {
      endpoints: fake.endpoints("google"),
    });
    const { code, state } = fake.approve(authorizeUrl, "google");
    expect(await pendingPurpose(db.pool, state)).toBe("mail");
    expect(await pendingPurpose(db.pool, state)).toBe("mail");
    expect(await pendingPurpose(db.pool, "trop-court")).toBeNull();
    expect(await pendingPurpose(db.pool, null)).toBeNull();
    const later = new Date(Date.now() + 11 * 60_000);
    await expect(
      finishMailConnection(
        db.pool,
        keyring,
        { state, code, error: null },
        { redirectUri, actor: "owner", deps: { endpoints: fake.endpoints("google"), gmailBaseUrl: fake.gmailBase, now: later } },
      ),
    ).rejects.toThrow(/inconnue ou expirée : recommence/);
    // Consommée même expirée : un second essai ne la retrouve plus.
    expect(await pendingPurpose(db.pool, state)).toBeNull();
  });

  it("refuse un retour sans code (accès refusé chez Google)", async () => {
    const { authorizeUrl } = await startMailConnection(db.pool, keyring, { provider: "google", label: "X", contextId: null }, redirectUri, {
      endpoints: fake.endpoints("google"),
    });
    const state = new URL(authorizeUrl).searchParams.get("state")!;
    await expect(
      finishMailConnection(db.pool, keyring, { state, code: null, error: "access_denied" }, { redirectUri, actor: "owner" }),
    ).rejects.toThrow(/accès refusé/);
  });
});

describe("application OAuth enregistrée", () => {
  it("garde le secret quand on réenregistre sans le ressaisir, et refuse un nouvel identifiant sans son secret", async () => {
    const before = await db.pool.query<{ client_secret_encrypted: string }>(
      `SELECT client_secret_encrypted FROM oauth_apps WHERE provider = 'microsoft'`,
    );
    await saveOAuthApp(db.pool, keyring, { provider: "microsoft", clientId: fake.clients.microsoft.id, secretExpiresOn: null }, "owner");
    const after = await db.pool.query<{ client_secret_encrypted: string; secret_expires_on: string | null }>(
      `SELECT client_secret_encrypted, secret_expires_on::text FROM oauth_apps WHERE provider = 'microsoft'`,
    );
    expect(after.rows[0]!.client_secret_encrypted).toBe(before.rows[0]!.client_secret_encrypted);
    expect(after.rows[0]!.secret_expires_on).toBeNull();
    await expect(
      saveOAuthApp(db.pool, keyring, { provider: "microsoft", clientId: "00000000-0000-4000-8000-0000000000ff" }, "owner"),
    ).rejects.toThrow(/saisis le secret client/);
    await expect(
      saveOAuthApp(
        db.pool,
        keyring,
        { provider: "microsoft", clientId: fake.clients.microsoft.id, secretExpiresOn: "0008-10-01" },
        "owner",
      ),
    ).rejects.toMatchObject({ name: "ZodError" });
  });
});

describe("synchronisation Gmail", () => {
  it("importe l'archive par tranches, la plus récente d'abord, puis s'arrête de relancer", async () => {
    for (let i = 1; i <= 4; i++)
      fake.gmailReceive({ from: `Membre ${i} <membre${i}@example.test>`, subject: `Entraînement ${i}`, text: `Message ${i}` });
    fake.gmailReceive({ from: "Ancien <ancien@example.test>", subject: "Classé", text: "x", labels: [] });

    const first = await sync(gmailId);
    // Premier passage : repère d'historique, puis une première tranche (3 mails ici, 150 en vrai).
    expect(first).toMatchObject({ status: "ok", created: 3 });
    let count = (await db.pool.query(`SELECT count(*)::int AS n FROM mail_messages`)).rows[0].n;
    expect(count).toBe(3);
    expect((await getConnector(db.pool, gmailId))!.sync_requested_at).not.toBeNull();

    await sync(gmailId);
    count = (await db.pool.query(`SELECT count(*)::int AS n FROM mail_messages`)).rows[0].n;
    expect(count).toBe(5);
    expect((await getConnector(db.pool, gmailId))!.sync_requested_at).toBeNull();

    const archived = await mailByProviderId("g0005");
    expect(archived?.folder).toBe("archive");
    const triage = (
      await db.pool.query(`SELECT status, skip_reason FROM mail_triage t JOIN mail_messages m USING (item_id) WHERE provider_id = 'g0005'`)
    ).rows[0];
    expect(triage).toEqual({ status: "skipped", skip_reason: "hors de la boîte de réception" });
    const inbox = await listMails(db.pool, { view: "boite" });
    expect(inbox.map((m) => m.subject)).toEqual(["Entraînement 4", "Entraînement 3", "Entraînement 2", "Entraînement 1"]);
    expect(inbox[0]).toMatchObject({ accountLabel: "Gmail Tigerstorm", contextId: "tigerstorm", triage: { status: "pending" } });
  });

  it("suit les changements faits dans Gmail : nouveau mail, archivage, suppression", async () => {
    const id = fake.gmailReceive({ from: "Coach <coach@example.test>", subject: "Nouveau", text: "Salut" });
    fake.gmailRelabel("g0001", ["UNREAD"]);
    fake.gmailDelete("g0002");
    const outcome = await sync(gmailId);
    expect(outcome).toMatchObject({ status: "ok", created: 1 });
    expect(await mailByProviderId(id)).toMatchObject({ folder: "inbox" });
    expect(await mailByProviderId("g0001")).toMatchObject({ folder: "archive" });
    expect((await mailByProviderId("g0002"))?.removed_remotely_at).not.toBeNull();
    // Rien de neuf : aucun changement.
    expect(await sync(gmailId)).toMatchObject({ status: "ok", created: 0, updated: 0 });
    const received = await listEvents(db.pool, { type: "mail.received", limit: 20 });
    expect(received.length).toBe(6);
    expect(JSON.stringify(received.map((e) => e.payload))).not.toContain("Coach");
  });

  it("renouvelle un jeton d'accès refusé et garde le nouveau, chiffré", async () => {
    fake.validAccessTokens.clear();
    fake.gmailReceive({ from: "Coach <coach@example.test>", subject: "Après panne", text: "x" });
    expect(await sync(gmailId)).toMatchObject({ status: "ok", created: 1 });
    const encrypted = (await db.pool.query(`SELECT secrets_encrypted FROM connectors WHERE id = $1`, [gmailId])).rows[0].secrets_encrypted;
    const secrets = JSON.parse(decryptField(keyring, encrypted, secretsContext(gmailId))) as { accessToken: string };
    expect(fake.validAccessTokens.has(secrets.accessToken)).toBe(true);
  });

  it("rattrape sans erreur un historique devenu trop ancien", async () => {
    fake.gmailHistoryFloor = Number.MAX_SAFE_INTEGER;
    expect(await sync(gmailId)).toMatchObject({ status: "ok" });
    const cursor = JSON.parse((await getConnector(db.pool, gmailId))!.cursor!) as { backfill: { query: string; done: boolean } };
    expect(cursor.backfill).toMatchObject({ query: "newer_than:7d -in:chats", done: true });
    fake.gmailHistoryFloor = 0;
  });
});

describe("tri des mails", () => {
  beforeAll(async () => {
    await setApiKey(db.pool, keyring, ai.apiKey, "owner");
    fake.gmailReceive({
      from: "Fournisseur <factures@example.test>",
      subject: "Facture 2026-114",
      text: "Montant 240 € à payer avant le 20/11 sur BE68 5390 0754 7034.",
    });
    fake.gmailReceive({
      from: "Boutique <commande@example.test>",
      subject: "Votre commande 4471 est expédiée",
      text: "Suivi : https://suivi.example.test/4471",
    });
    fake.gmailReceive({
      from: "Utilisatrice <ines@example.test>",
      subject: "Accès bloqué à Prêt",
      text: "Je n'arrive plus à me connecter.",
    });
    fake.gmailReceive({ from: "Ligue <ligue@example.test>", subject: "URGENT : feuille de match", text: "À renvoyer aujourd'hui." });
    fake.gmailReceive({
      from: "Journal <news@example.test>",
      subject: "Les nouvelles de la semaine",
      text: "Bonne lecture",
      headers: { "List-Id": "<news.example.test>", "List-Unsubscribe": "<https://news.example.test/stop>" },
    });
    await sync(gmailId);
  });

  it("trie par l'IA (Haiku, sans outil, JSON validé) et par règles, en masquant l'IBAN", async () => {
    ai.fallback = (body) => {
      const text = JSON.stringify(body.messages);
      if (text.includes("Facture 2026-114")) {
        return reply.json({
          type: "facture",
          urgency: 3,
          context: "perso",
          summary: "Facture de 240 € à payer avant le 20 novembre",
          dueOn: "2026-11-20",
          dueReason: "payer la facture",
          needsReply: false,
          parcel: null,
          appRequest: null,
        });
      }
      if (text.includes("commande 4471")) {
        return reply.json({
          type: "commande",
          urgency: 1,
          context: "",
          summary: "Commande 4471 expédiée",
          dueOn: "",
          dueReason: "",
          needsReply: false,
          parcel: {
            merchant: "Boutique",
            orderNumber: "4471",
            carrier: "bpost",
            trackingNumber: "",
            trackingUrl: "https://suivi.example.test/4471",
            status: "shipped",
            orderedOn: "2026-11-08",
            expectedOn: "2026-11-12",
            deliveredOn: "",
          },
          appRequest: null,
        });
      }
      if (text.includes("Accès bloqué")) {
        return reply.json({
          type: "action",
          urgency: 3,
          context: "pret",
          summary: "Une utilisatrice de Prêt ne peut plus se connecter",
          dueOn: "",
          dueReason: "",
          needsReply: true,
          parcel: null,
          appRequest: { app: "pret", priority: "high", requesterName: "Inès", requesterEmail: "ines@example.test" },
        });
      }
      if (text.includes("feuille de match")) {
        return reply.json({
          type: "action",
          urgency: 4,
          context: "tigerstorm",
          summary: "Renvoyer la feuille de match aujourd'hui",
          dueOn: "2026-11-10",
          dueReason: "feuille de match",
          needsReply: true,
          parcel: null,
          appRequest: null,
        });
      }
      return reply.json({
        type: "info",
        urgency: 2,
        context: "",
        summary: "Message",
        dueOn: "",
        dueReason: "",
        needsReply: false,
        parcel: null,
        appRequest: null,
      });
    };
    const result = await triagePending(db.pool, aiDeps());
    expect(result.rules).toBe(1);
    expect(result.failed).toBe(0);
    expect(result.triaged).toBeGreaterThanOrEqual(4);

    const sent = ai.requests.map((r) => r.body);
    expect(sent.every((b) => b.model === "claude-haiku-5-5" && !b.tools && b.output_config?.format?.type === "json_schema")).toBe(true);
    const all = JSON.stringify(sent);
    expect(all).not.toContain("5390 0754");
    expect(all).not.toContain("Les nouvelles de la semaine");
    expect(all).toContain("<mail>");

    const invoice = (await listMails(db.pool, { view: "factures" }))[0]!;
    expect(invoice).toMatchObject({ summary: "Facture de 240 € à payer avant le 20 novembre", contextId: "perso" });
    expect(invoice.triage).toMatchObject({ type: "facture", urgency: 3, dueOn: "2026-11-20", method: "ai" });

    const news = (await listMails(db.pool, { view: "newsletters" }))[0]!;
    expect(news.triage).toMatchObject({ type: "newsletter", urgency: 1, method: "rules" });
    expect((await listMails(db.pool, { view: "a-traiter" })).map((m) => m.subject)).toContain("URGENT : feuille de match");
  });

  it("laisse les règles du centre d'automatisations ranger le colis, ouvrir le ticket et créer les tâches", async () => {
    // Le tri ne fait que classer : ce qui en découle passe par les règles (journal d'événements).
    await syncBuiltinRules(db.pool);
    await processAutomationEvents(db.pool, { ai: aiDeps() });
    const parcels = await listOpenParcels(db.pool, "2026-11-10");
    expect(parcels).toEqual([
      expect.objectContaining({
        merchant: "Boutique",
        orderNumber: "4471",
        status: "shipped",
        expectedOn: "2026-11-12",
        returnUntil: "2026-11-26",
      }),
    ]);
    const request = (
      await db.pool.query(
        `SELECT r.app, r.priority, r.origin, r.requester_email, i.title, i.context_id FROM hub_requests r JOIN items i ON i.id = r.item_id`,
      )
    ).rows[0];
    expect(request).toEqual({
      app: "pret",
      priority: "high",
      origin: "mail",
      requester_email: "ines@example.test",
      title: "Prêt : Accès bloqué à Prêt",
      context_id: "pret",
    });
    const mailItem = (await db.pool.query(`SELECT item_id FROM mail_messages WHERE subject = 'Accès bloqué à Prêt'`)).rows[0]
      .item_id as string;
    expect((await listLinks(db.pool, mailItem)).map((l) => l.relation)).toContain("created_from");
    const titles = (await listNotifications(db.pool)).map((n) => n.title);
    expect(titles).toContain("Un mail critique attend");
    expect(titles).toContain("Nouvelle demande d'un utilisateur de Prêt");

    // « Mail → tâche » : les deux mails « action » deviennent des tâches, avec leur échéance et leur contexte.
    const tasks = (
      await db.pool.query<{ title: string; due_on: string | null; context_id: string | null; importance: number }>(
        `SELECT i.title, t.due_on, i.context_id, t.importance FROM tasks t JOIN items i ON i.id = t.item_id ORDER BY i.title`,
      )
    ).rows;
    expect(tasks).toEqual([
      { title: "Renvoyer la feuille de match aujourd'hui", due_on: "2026-11-10", context_id: "tigerstorm", importance: 4 },
      { title: "Une utilisatrice de Prêt ne peut plus se connecter", due_on: null, context_id: "pret", importance: 3 },
    ]);
    // « Ranger les newsletters » est coupée par défaut : rien ne part chez Gmail.
    expect((await db.pool.query(`SELECT count(*)::int AS n FROM mail_outbox WHERE operation = 'archive'`)).rows[0]).toEqual({ n: 0 });
    // Relire le journal ne double rien.
    await db.pool.query(`UPDATE event_cursors SET last_tx_id = '0', last_event_id = 0 WHERE consumer = 'automations'`);
    await processAutomationEvents(db.pool, { ai: aiDeps() });
    expect((await db.pool.query(`SELECT count(*)::int AS n FROM tasks`)).rows[0]).toEqual({ n: 2 });
    expect((await db.pool.query(`SELECT count(*)::int AS n FROM parcels`)).rows[0]).toEqual({ n: 1 });
  });

  it("garde un mail en attente si l'IA répond hors format, et s'arrête proprement sans clé", async () => {
    fake.gmailReceive({ from: "Ami <ami@example.test>", subject: "Pique-nique", text: "Dimanche ?" });
    await sync(gmailId);
    ai.queue.push(reply.json({ type: "inconnu" }));
    const run = await triagePending(db.pool, aiDeps());
    expect(run.failed).toBe(1);
    const row = (
      await db.pool.query(
        `SELECT status, attempts, last_error FROM mail_triage t JOIN mail_messages m USING (item_id) WHERE m.subject = 'Pique-nique'`,
      )
    ).rows[0];
    expect(row).toMatchObject({ status: "pending", attempts: 1 });
    expect(row.last_error).toMatch(/format/);

    await setApiKey(db.pool, keyring, null, "owner");
    const later = new Date(Date.now() + 24 * 3600_000);
    const stopped = await triagePending(db.pool, aiDeps(), { now: later });
    expect(stopped.stoppedBecause).toMatch(/clé API/);
    await setApiKey(db.pool, keyring, ai.apiKey, "owner");
  });

  it("accepte la correction d'Alex, définitive", async () => {
    const mail = (await listMails(db.pool, { view: "factures" }))[0]!;
    await correctTriage(db.pool, mail.itemId, { type: "action", urgency: 4, contextId: "tigerstorm" }, "owner");
    const detail = (await getMailDetail(db.pool, mail.itemId))!;
    expect(detail.triage).toMatchObject({ type: "action", urgency: 4, method: "owner" });
    expect(detail.contextId).toBe("tigerstorm");
    await expect(requeueTriage(db.pool, mail.itemId, "owner")).rejects.toThrow();
    // La correction devient un cas du jeu de test (npm run ai:eval -- --avec-corrections).
    const cases = await correctedMailsForEval(db.pool);
    expect(cases.find((c) => c.itemId === mail.itemId)).toMatchObject({
      expected: { type: "action", urgency: 4, context: "tigerstorm" },
      input: { subject: detail.subject, accountLabel: expect.any(String) },
    });
  });
});

describe("réponses et boîte d'envoi (Gmail)", () => {
  let mailId = "";
  beforeAll(async () => {
    mailId = (await db.pool.query(`SELECT item_id FROM mail_messages WHERE subject = 'Accès bloqué à Prêt'`)).rows[0].item_id;
  });

  it("propose un brouillon (Sonnet), l'envoie seulement sur validation, dans le fil", async () => {
    ai.queue.push(reply.text("Bonjour Inès,\n\nJe regarde ton accès et je reviens vers toi.\n\nAlex"));
    const draft = await proposeReply(db.pool, aiDeps(), mailId, { instruction: "rassurer", actor: "owner" });
    expect(draft).toMatchObject({ status: "draft", aiGenerated: true, subject: "Re: Accès bloqué à Prêt" });
    expect(draft.to).toEqual([{ name: "Utilisatrice", address: "ines@example.test" }]);
    expect(ai.requests[0]!.body.model).toBe("claude-sonnet-5-5");
    expect(fake.gmailSent).toHaveLength(0);

    await queueReply(db.pool, mailId, { to: draft.to, cc: [], subject: draft.subject, body: `${draft.body}\nÀ très vite.` }, "owner");
    expect(await push(gmailId)).toMatchObject({ status: "ok", pushed: 1 });
    expect(fake.gmailSent).toHaveLength(1);
    const raw = fake.gmailSent[0]!.raw;
    expect(raw).toMatch(/^In-Reply-To: <g\d{4}@mail\.example\.test>$/m);
    expect(decodeEncodedWords(/^Subject: (.+)$/m.exec(raw)![1]!.trim())).toBe("Re: Accès bloqué à Prêt");
    const body = Buffer.from(raw.split("\r\n\r\n")[1]!.replace(/\r\n/g, ""), "base64").toString("utf8");
    expect(body).toContain("À très vite.");
    expect(body).toContain("a écrit :");
    expect(fake.gmailSent[0]!.threadId).toMatch(/^t-g/);

    const detail = (await getMailDetail(db.pool, mailId))!;
    expect(detail.handled).toBe(true);
    expect((await listEvents(db.pool, { type: "mail.sent", limit: 1 })).length).toBe(1);
    expect((await listAudit(db.pool, { limit: 20 })).find((a) => a.action === "mail.reply_queued")?.details).toMatchObject({
      aiGenerated: true,
    });
  });

  it("n'envoie jamais deux fois après une réponse perdue", async () => {
    const other = (await db.pool.query(`SELECT item_id FROM mail_messages WHERE subject = 'Pique-nique'`)).rows[0].item_id as string;
    await queueReply(
      db.pool,
      other,
      { to: [{ name: null, address: "ami@example.test" }], subject: "Re: Pique-nique", body: "Avec plaisir !" },
      "owner",
    );
    fake.loseNextSendResponse = true;
    const before = fake.gmailSent.length;
    await push(gmailId);
    expect(fake.gmailSent.length).toBe(before + 1);
    const pending = (await db.pool.query(`SELECT status, attempts FROM mail_outbox WHERE mail_item_id = $1`, [other])).rows[0];
    expect(pending).toEqual({ status: "pending", attempts: 1 });

    await db.pool.query(`UPDATE mail_outbox SET next_attempt_at = now() WHERE mail_item_id = $1`, [other]);
    await push(gmailId);
    expect(fake.gmailSent.length).toBe(before + 1);
    const draft = (await db.pool.query(`SELECT status FROM mail_drafts WHERE mail_item_id = $1`, [other])).rows[0];
    expect(draft.status).toBe("sent");
  });

  it("range un mail dans les archives de Gmail à la demande", async () => {
    const id = fake.gmailReceive({ from: "Club <club2@example.test>", subject: "À ranger", text: "x" });
    await sync(gmailId);
    const mail = (await mailByProviderId(id))!;
    expect(await queueArchive(db.pool, mail.item_id, { automatic: false, actor: "owner" })).toBe(true);
    expect(await queueArchive(db.pool, mail.item_id, { automatic: false, actor: "owner" })).toBe(false);
    await push(gmailId);
    expect(fake.gmail.get(id)!.labelIds).not.toContain("INBOX");
    expect((await mailByProviderId(id))!.folder).toBe("archive");
  });

  it("passe par les actions : « traité », brouillon et envoi, chacun avec son événement ; l'envoi par une IA attend Alex", async () => {
    const id = fake.gmailReceive({ from: "Club <club3@example.test>", subject: "Par les actions", text: "x" });
    await sync(gmailId);
    const mail = (await mailByProviderId(id))!;
    const owner = { kind: "owner" } as const;
    const agent = { kind: "agent", agentId: "assistant" } as const;
    await runAction(db.pool, agent, "mail.handled.set", { id: mail.item_id, handled: true });
    const draft = { to: [{ address: "club3@example.test" }], subject: "Re: Par les actions", body: "Merci !" };
    await runAction(db.pool, agent, "mail.draft.save", { id: mail.item_id, ...draft });
    await expect(runAction(db.pool, agent, "mail.reply.send", { id: mail.item_id, reply: draft })).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await expect(runAction(db.pool, agent, "mail.draft.discard", { id: mail.item_id })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await runAction(db.pool, owner, "mail.draft.discard", { id: mail.item_id });
    const events = await db.pool.query<{ actor: string; payload: { fields: string[] } }>(
      `SELECT actor, payload FROM events WHERE item_id = $1 AND type = 'item.updated' ORDER BY id`,
      [mail.item_id],
    );
    expect(events.rows.map((e) => [e.actor, e.payload.fields[0]])).toEqual([
      ["ai", "handled"],
      ["ai", "draft"],
      ["owner", "draft"],
    ]);
    const queued = await db.pool.query(`SELECT 1 FROM mail_outbox WHERE mail_item_id = $1 AND operation = 'send'`, [mail.item_id]);
    expect(queued.rowCount).toBe(0);
  });

  it("télécharge une pièce jointe demandée et la range dans le coffre chiffré (lot 3)", async () => {
    const scan = Buffer.concat([Buffer.from("%PDF-1.7\n"), Buffer.from("carte d'identité scannée")]);
    const id = fake.gmailReceive({
      from: "Commune <etat-civil@example.test>",
      subject: "Votre carte d'identité",
      text: "En pièce jointe.",
      attachment: { filename: "carte-identite.pdf", mimeType: "application/pdf", size: scan.length, content: scan },
    });
    await sync(gmailId);
    const mail = (await mailByProviderId(id))!;
    const detail = (await getMailDetail(db.pool, mail.item_id))!;
    const { destination } = await requestMailImport(
      db.pool,
      keyring,
      { mailItemId: mail.item_id, attachmentId: detail.attachments[0]!.id, category: "identite", title: "Carte d'identité" },
      "owner",
    );
    expect(destination).toBe("vault");
    // Une seconde demande pour la même pièce jointe est refusée.
    await expect(
      requestMailImport(
        db.pool,
        keyring,
        { mailItemId: mail.item_id, attachmentId: detail.attachments[0]!.id, category: "identite" },
        "owner",
      ),
    ).rejects.toThrow(/déjà rangée/);
    await push(gmailId);
    const [entry] = await listImports(db.pool, keyring, { revealSensitive: true });
    expect(entry).toMatchObject({ status: "done", destination: "vault", title: "Carte d'identité" });
    const document = (await getDocument(db.pool, entry!.documentId!, keyring))!;
    expect(document).toMatchObject({ storage: "vault", category: "identite", fileName: "carte-identite.pdf", mimeType: "application/pdf" });
    const file = await readVaultFile(db.pool, keyring, document.id, "owner");
    expect(file.bytes.equals(scan)).toBe(true);
    // Chiffré au repos, et relié au mail d'origine.
    const raw = (await db.pool.query(`SELECT content_enc FROM document_files WHERE document_item_id = $1`, [document.id])).rows[0];
    expect((raw.content_enc as Buffer).includes(Buffer.from("scannée"))).toBe(false);
    expect((await listLinks(db.pool, document.id)).map((l) => [l.relation, l.item.id])).toEqual([["created_from", mail.item_id]]);
    expect((await db.pool.query(`SELECT content_enc FROM document_imports`)).rows[0].content_enc).toBeNull();
  });

  it("refuse une pièce jointe qui n'est ni un PDF ni une image, une fois téléchargée", async () => {
    const id = fake.gmailReceive({
      from: "Inconnu <x@example.test>",
      subject: "Facture",
      text: "x",
      attachment: {
        filename: "facture.pdf",
        mimeType: "application/pdf",
        size: 30,
        content: Buffer.from("<html><script>alert(1)</script>"),
      },
    });
    await sync(gmailId);
    const mail = (await mailByProviderId(id))!;
    const detail = (await getMailDetail(db.pool, mail.item_id))!;
    await requestMailImport(
      db.pool,
      keyring,
      { mailItemId: mail.item_id, attachmentId: detail.attachments[0]!.id, category: "facture" },
      "owner",
    );
    await push(gmailId);
    const failed = (await listImports(db.pool, keyring, { revealSensitive: false })).find((i) => i.mailItemId === mail.item_id)!;
    expect(failed).toMatchObject({ status: "failed", lastError: "format non accepté : PDF, JPEG, PNG, WebP ou HEIC" });
    expect((await listNotifications(db.pool)).some((n) => n.title === "Un document n'a pas pu être rangé")).toBe(true);
  });
});

describe("Outlook.com (Microsoft Graph)", () => {
  it("branche le compte, importe chaque dossier par pages, puis suit les changements", async () => {
    fake.rotateRefreshTokens = true;
    fake.graphReceive("inbox", { subject: "Bonjour", from: "paul@example.test" });
    fake.graphReceive("inbox", { subject: "Newsletter de novembre", from: "news@example.test", hasAttachments: true });
    fake.graphReceive("inbox", { subject: "Dîner", from: "lea@example.test" });
    fake.graphReceive("archive", { subject: "Ancienne facture", from: "facture@example.test" });
    const result = await connect("microsoft", "Outlook perso", "perso");
    outlookId = result.connectorId;
    expect(result.connectorId).toBe("mail-alex-perso-example-test");
    expect((await getConnector(db.pool, outlookId))!.kind).toBe("outlook-graph");

    await sync(outlookId, outlookDef());
    await sync(outlookId, outlookDef());
    await sync(outlookId, outlookDef());
    const count = (await db.pool.query(`SELECT count(*)::int AS n FROM mail_messages WHERE connector_id = $1`, [outlookId])).rows[0].n;
    expect(count).toBe(4);
    expect((await getConnector(db.pool, outlookId))!.sync_requested_at).toBeNull();

    const news = (await db.pool.query(`SELECT list_id, attachments FROM mail_messages WHERE subject = 'Newsletter de novembre'`)).rows[0];
    expect(news.list_id).toBe("<news.example.test>");
    expect(news.attachments).toEqual([{ id: "att-1", filename: "facture.pdf", mimeType: "application/pdf", size: 1234, inline: false }]);

    const dinner = (await db.pool.query(`SELECT provider_id FROM mail_messages WHERE subject = 'Dîner'`)).rows[0].provider_id as string;
    fake.graphMove(dinner, "inbox", "archive");
    const bonjour = (await db.pool.query(`SELECT provider_id FROM mail_messages WHERE subject = 'Bonjour'`)).rows[0].provider_id as string;
    fake.graphDelete(bonjour, "inbox");
    await sync(outlookId, outlookDef());
    expect((await mailByProviderId(dinner))!.folder).toBe("archive");
    expect((await mailByProviderId(bonjour))!.removed_remotely_at).not.toBeNull();
  });

  it("répond par un brouillon Microsoft, puis l'envoie, sans doublon après une réponse perdue", async () => {
    const mail = (await db.pool.query(`SELECT item_id FROM mail_messages WHERE subject = 'Newsletter de novembre'`)).rows[0]
      .item_id as string;
    await queueReply(
      db.pool,
      mail,
      { to: [{ name: null, address: "news@example.test" }], subject: "Re: Newsletter", body: "Merci !" },
      "owner",
    );
    fake.loseNextSendResponse = true;
    await push(outlookId, outlookDef());
    expect(fake.graphSent).toHaveLength(1);
    expect(fake.graphSent[0]).toMatchObject({
      body: { contentType: "Text" },
      toRecipients: [{ emailAddress: { address: "news@example.test" } }],
    });
    await db.pool.query(`UPDATE mail_outbox SET next_attempt_at = now() WHERE mail_item_id = $1`, [mail]);
    await push(outlookId, outlookDef());
    expect(fake.graphSent).toHaveLength(1);
    expect((await db.pool.query(`SELECT status FROM mail_drafts WHERE mail_item_id = $1`, [mail])).rows[0].status).toBe("sent");
  });

  it("télécharge une pièce jointe chez Microsoft pour Documents (lot 3)", async () => {
    const mail = (await db.pool.query(`SELECT item_id FROM mail_messages WHERE subject = 'Newsletter de novembre'`)).rows[0]
      .item_id as string;
    // Sans Paperless branché, une facture va aussi au coffre.
    await requestMailImport(db.pool, keyring, { mailItemId: mail, attachmentId: "att-1", category: "facture" }, "owner");
    await push(outlookId, outlookDef());
    const done = (await listImports(db.pool, keyring, { revealSensitive: false })).find((i) => i.mailItemId === mail)!;
    expect(done).toMatchObject({ status: "done", destination: "vault", title: "facture" });
    const file = await readVaultFile(db.pool, keyring, done.documentId!, "owner");
    expect(file.bytes.equals(fake.graphAttachmentContent)).toBe(true);
  });
});

describe("colis et retours", () => {
  it("rappelle une seule fois la fin du délai de retour", async () => {
    await db.pool.query(`UPDATE parcels SET status = 'delivered', delivered_on = '2026-11-12', return_until = '2026-11-26'`);
    expect(await sendReturnReminders(db.pool, "2026-11-20")).toBe(0);
    expect(await sendReturnReminders(db.pool, "2026-11-24")).toBe(1);
    expect(await sendReturnReminders(db.pool, "2026-11-25")).toBe(0);
    const reminder = (await listNotifications(db.pool)).find((n) => n.title === "Délai de retour bientôt fini")!;
    expect(reminder).toMatchObject({ push: true, level: "info" });
  });
});
