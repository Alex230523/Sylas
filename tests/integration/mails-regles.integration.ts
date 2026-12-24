import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runAction } from "@/actions/run";
import { saveConnector } from "@/connectors/store";
import { generateKey, parseKeyring } from "@/lib/crypto/field-encryption";
import { listAudit } from "@/lib/audit/audit";
import { withTransaction } from "@/lib/db";
import { isBlockedSender, listBlockedSenders } from "@/domains/mail/blocked";
import { effectiveCategories, listConversations } from "@/domains/mail/conversations";
import { applyRemoteMessage, updateRemoteFlags } from "@/domains/mail/mailbox";
import { undoGroup, UNDO_SECONDS } from "@/domains/mail/manage";
import type { NormalizedMessage } from "@/domains/mail/message";
import { pushMailOutbox, type MailRemote } from "@/domains/mail/outbox";
import { listRules, previewRule } from "@/domains/mail/rules";
import { senderPanel } from "@/domains/mail/sender-panel";
import { correctTriage } from "@/domains/mail/triage";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * Communication V7, étape 11A (M5, M6) contre une vraie base : spam, blocage, désabonnement, règles de classement à
 * trois portées, gestes sur tous les résultats. Un faux fournisseur, des mails fictifs.
 */
let db: TestDatabase;
const owner = { kind: "owner" } as const;
const agent = { kind: "agent", agentId: "assistant" } as const;
const ctx = {
  connectorId: "gmail-r",
  contextId: "perso",
  actor: "connector:gmail-r" as const,
  triageEnabled: true,
  triageFrom: new Date(0),
};
const later = () => new Date(Date.now() + (UNDO_SECONDS + 1) * 1000);

async function receive(id: string, address: string, options: Partial<NormalizedMessage> = {}) {
  const at = options.receivedAt ?? new Date();
  await withTransaction(db.pool, (client) =>
    applyRemoteMessage(client, ctx, {
      providerId: id,
      threadId: id,
      messageIdHeader: `<${id}@example.test>`,
      inReplyTo: null,
      references: null,
      folder: "inbox",
      labels: ["INBOX"],
      from: { name: null, address },
      to: [{ name: "Alex", address: "alex@moi.example.test" }],
      cc: [],
      replyTo: [],
      subject: `Message ${id}`,
      snippet: "",
      bodyText: null,
      bodyHtml: null,
      sentAt: at,
      isRead: false,
      isStarred: false,
      attachments: [],
      listUnsubscribe: null,
      listId: null,
      isBulk: false,
      sizeBytes: 10,
      ...options,
      receivedAt: at,
    }),
  );
  return idOf(id);
}
const one = async <T extends object>(sql: string, params: unknown[]) => (await db.pool.query<T>(sql, params)).rows[0]!;
const idOf = async (p: string) => (await one<{ id: string }>(`SELECT item_id AS id FROM mail_messages WHERE provider_id = $1`, [p])).id;
const folder = async (p: string) => (await one<{ f: string }>(`SELECT folder AS f FROM mail_messages WHERE provider_id = $1`, [p])).f;
const project = async (p: string) =>
  (
    await one<{ c: string | null }>(
      `SELECT i.context_id AS c FROM items i JOIN mail_messages m ON m.item_id = i.id WHERE m.provider_id = $1`,
      [p],
    )
  ).c;
const push = async () => {
  const calls: string[] = [];
  const remote = {
    setSpam: async (p: string, on: boolean) => void calls.push(`${on ? "spam" : "pas spam"} ${p}`),
  } as unknown as MailRemote;
  await pushMailOutbox(db.pool, "gmail-r", async () => remote, { actor: "owner", now: later() });
  return calls;
};

beforeAll(async () => {
  db = await createTestDatabase("mails_regles");
  await withTransaction(db.pool, (client) =>
    saveConnector(client, parseKeyring(`k1:${generateKey()}`), {
      id: "gmail-r",
      kind: "gmail",
      label: "Gmail fictif",
      contextId: "perso",
      config: { provider: "google", address: "alex@moi.example.test" },
    }),
  );
});
afterAll(async () => {
  await db?.drop();
});

describe("Signaler comme spam", () => {
  it("part après le délai, s'annule avant, et revient avec « Ce n'est pas du spam »", async () => {
    const id = await receive("pub", "pub@bruit.example.test");
    const { group } = await runAction(db.pool, owner, "mail.manage", { mailIds: [id], action: "spam" });
    expect(await folder("pub")).toBe("spam");
    // La relève voit encore le mail en boîte de réception : le geste en attente tient.
    await updateRemoteFlags(db.pool, "gmail-r", "pub", { folder: "inbox", labels: ["INBOX"], isRead: false, isStarred: false });
    expect(await folder("pub")).toBe("spam");
    await undoGroup(db.pool, group, "owner");
    expect(await folder("pub")).toBe("inbox");
    expect(await push()).toEqual([]);

    await runAction(db.pool, owner, "mail.manage", { mailIds: [id], action: "spam" });
    expect(await push()).toEqual(["spam pub"]);
    await runAction(db.pool, owner, "mail.manage", { mailIds: [id], action: "unspam" });
    expect(await folder("pub")).toBe("inbox");
    expect(await push()).toEqual(["pas spam pub"]);
    expect((await listAudit(db.pool, { limit: 20 })).some((e) => e.action === "mail.spam_requested")).toBe(true);
  });

  it("ne range jamais un mail envoyé dans les Indésirables, et reste interdit à une IA", async () => {
    const id = await receive("envoye", "alex@moi.example.test", { folder: "sent" });
    expect(await runAction(db.pool, owner, "mail.manage", { mailIds: [id], action: "spam" })).toMatchObject({ changed: 0 });
    await expect(runAction(db.pool, agent, "mail.manage", { mailIds: [id], action: "spam" })).rejects.toThrow();
  });
});

describe("Bloquer un expéditeur", () => {
  it("range les prochains mails dès l'arrivée, sans tri ni avertissement, puis débloque", async () => {
    const id = await receive("b1", "vente@bruit.example.test");
    await receive("b2", "vente@bruit.example.test");
    expect((await senderPanel(db.pool, id))!.inbox.address).toBe(2);
    expect(await runAction(db.pool, owner, "mail.sender.block", { mailId: id, scope: "address", moveExisting: true })).toEqual({
      sender: "vente@bruit.example.test",
      moved: 2,
    });
    await receive("b3", "Vente@Bruit.example.test");
    expect(await folder("b3")).toBe("spam");
    expect(
      await one(`SELECT t.status, t.skip_reason FROM mail_triage t JOIN mail_messages m USING (item_id) WHERE m.provider_id = 'b3'`, []),
    ).toEqual({ status: "skipped", skip_reason: "expéditeur bloqué" });
    expect((await push()).sort()).toEqual(["spam b1", "spam b2", "spam b3"]);
    // Un mail ancien, vu à une première synchronisation, garde sa place.
    await receive("b-vieux", "vente@bruit.example.test", { receivedAt: new Date(Date.now() - 30 * 86_400_000) });
    expect(await folder("b-vieux")).toBe("inbox");

    expect((await listBlockedSenders(db.pool)).map((b) => [b.sender, b.mails])).toEqual([["vente@bruit.example.test", 1]]);
    await runAction(db.pool, owner, "mail.sender.unblock", { sender: "vente@bruit.example.test" });
    await receive("b4", "vente@bruit.example.test");
    expect(await folder("b4")).toBe("inbox");
  });

  it("refuse mes adresses, mon domaine et un domaine partagé", async () => {
    const mine = await receive("moi", "alex@moi.example.test");
    const colleague = await receive("collegue", "autre@moi.example.test");
    const shared = await receive("partage", "inconnu@gmail.com");
    await expect(runAction(db.pool, owner, "mail.sender.block", { mailId: mine, scope: "address" })).rejects.toThrow(/tes adresses/);
    await expect(runAction(db.pool, owner, "mail.sender.block", { mailId: colleague, scope: "domain" })).rejects.toThrow(/tes adresses/);
    await expect(runAction(db.pool, owner, "mail.sender.block", { mailId: shared, scope: "domain" })).rejects.toThrow(/partagé/);
    await runAction(db.pool, owner, "mail.sender.block", { mailId: shared, scope: "address" });
    expect(await isBlockedSender(db.pool, "inconnu@gmail.com", new Date())).toBe(true);
    expect(await isBlockedSender(db.pool, "voisine@gmail.com", new Date())).toBe(false);
  });
});

describe("Règles de classement (M5)", () => {
  it("projet : fil, puis adresse, puis domaine ; le choix à la main n'est jamais touché ; tout s'annule", async () => {
    const a = await receive("p-a", "camille@club.example.test");
    const b = await receive("p-b", "sam@club.example.test");
    const c = await receive("p-c", "noa@club.example.test");
    await correctTriage(db.pool, c, { contextId: "famille" }, "owner");

    await runAction(db.pool, owner, "mail.rule.apply", { mailId: a, scope: "thread", kind: "project", targetId: "pret" });
    expect(await previewRule(db.pool, { mailId: a, scope: "domain", kind: "project", targetId: "tigerstorm" })).toEqual({
      changes: 1,
      kept: 2,
      shared: false,
      replaces: null,
    });
    const domain = { mailId: b, scope: "domain", kind: "project", targetId: "tigerstorm" } as const;
    const applied = await runAction(db.pool, owner, "mail.rule.apply", { ...domain, retroactive: true });
    expect(applied.mails).toBe(1);
    expect([await project("p-a"), await project("p-b"), await project("p-c")]).toEqual(["pret", "tigerstorm", "famille"]);
    expect((await senderPanel(db.pool, a))!.project!.why).toBe("règle de ce fil");
    expect((await senderPanel(db.pool, b))!.project!.why).toBe("règle du domaine club.example.test");
    expect((await senderPanel(db.pool, c))!.project!.why).toBe("corrigé à la main");

    // Les prochains : la réponse dans le fil suit le fil, un inconnu du domaine suit le domaine.
    await receive("p-a2", "sam@club.example.test", { threadId: "p-a" });
    await receive("p-d", "nouveau@club.example.test");
    expect([await project("p-a2"), await project("p-d")]).toEqual(["pret", "tigerstorm"]);

    expect(await runAction(db.pool, owner, "mail.rule.undo", applied.undo!)).toEqual({ mails: 1 });
    expect(await project("p-b")).toBe("perso");
    await expect(runAction(db.pool, owner, "mail.rule.undo", applied.undo!)).rejects.toMatchObject({ code: "CONFLICT" });
    await receive("p-e", "encore@club.example.test");
    expect(await project("p-e")).toBe("perso");
  });

  it("sans « déjà là », une règle ne change que les prochains ; seuls de vrais projets sont acceptés", async () => {
    const id = await receive("q-a", "info@asso.example.test");
    await runAction(db.pool, owner, "mail.rule.apply", { mailId: id, scope: "address", kind: "project", targetId: "tigerstorm" });
    expect(await project("q-a")).toBe("perso");
    await receive("q-b", "info@asso.example.test");
    expect(await project("q-b")).toBe("tigerstorm");
    await expect(
      runAction(db.pool, owner, "mail.rule.apply", { mailId: id, scope: "address", kind: "project", targetId: "famille" }),
    ).rejects.toThrow(/projet/);
  });

  it("catégorie : posée, écartée à la main sans revenir, retirée avec la règle", async () => {
    const x = await receive("c-x", "ventes@magasin.example.test");
    const y = await receive("c-y", "ventes@magasin.example.test");
    const rule = { mailId: x, scope: "address", kind: "category", targetId: "commandes-colis" } as const;
    expect(await previewRule(db.pool, rule)).toMatchObject({ changes: 2, kept: 0 });
    const applied = await runAction(db.pool, owner, "mail.rule.apply", { ...rule, retroactive: true });
    expect(applied.mails).toBe(2);
    await runAction(db.pool, owner, "mail.categories.set", { mailId: y, categoryIds: [] });
    await receive("c-z", "ventes@magasin.example.test");
    expect(await effectiveCategories(db.pool, await idOf("c-z"))).toEqual(["commandes-colis"]);
    // Appliquer une deuxième fois ne force pas le mail écarté, et ne propose pas une annulation trop large.
    expect(await previewRule(db.pool, rule)).toMatchObject({ changes: 0, kept: 1 });
    expect(await runAction(db.pool, owner, "mail.rule.apply", { ...rule, retroactive: true })).toEqual({ mails: 0, undo: null });
    expect(await effectiveCategories(db.pool, y)).toEqual([]);

    // Le domaine range pareil : retirer la règle d'adresse lui laisse les mails.
    await runAction(db.pool, owner, "mail.rule.apply", { ...rule, scope: "domain", retroactive: true });
    const rules = await listRules(db.pool);
    const byAddress = rules.find((r) => r.scope === "address" && r.kind === "category")!;
    expect(byAddress.mails).toBe(2);
    await runAction(db.pool, owner, "mail.rule.remove", { id: byAddress.id });
    expect(await effectiveCategories(db.pool, x)).toEqual(["commandes-colis"]);
    const byDomain = (await listRules(db.pool)).find((r) => r.scope === "domain" && r.kind === "category")!;
    await runAction(db.pool, owner, "mail.rule.remove", { id: byDomain.id });
    expect(await effectiveCategories(db.pool, x)).toEqual([]);
    expect(await effectiveCategories(db.pool, y)).toEqual([]);
  });

  it("un domaine partagé demande une confirmation explicite", async () => {
    const id = await receive("g-a", "quelquun@gmail.com");
    const rule = { mailId: id, scope: "domain", kind: "category", targetId: "newsletters" } as const;
    await expect(runAction(db.pool, owner, "mail.rule.apply", rule)).rejects.toThrow(/partagé/);
    expect(await runAction(db.pool, owner, "mail.rule.apply", { ...rule, acceptShared: true })).toMatchObject({ mails: 0 });
  });
});

describe("Se désabonner", () => {
  const header = "<https://pages.example.test/stop>, <mailto:stop@liste.example.test?subject=Stop>";
  it("prépare un mail qu'Alex envoie lui-même, ou note l'ouverture du lien ; rien ne part seul", async () => {
    const id = await receive("n-1", "lettre@liste.example.test", { listUnsubscribe: header });
    const { compositionId } = await runAction(db.pool, owner, "mail.unsubscribe.start", { mailId: id, method: "mail" });
    expect(await one(`SELECT status, subject, to_addresses AS "to" FROM mail_drafts WHERE id = $1`, [compositionId])).toMatchObject({
      status: "draft",
      subject: "Stop",
      to: [{ address: "stop@liste.example.test" }],
    });
    expect(await one(`SELECT count(*)::int AS n FROM mail_outbox WHERE operation = 'send'`, [])).toEqual({ n: 0 });
    expect(await runAction(db.pool, owner, "mail.unsubscribe.start", { mailId: id, method: "link" })).toEqual({ compositionId: null });
    await db.pool.query(`UPDATE mail_unsubscribes SET requested_at = now() - interval '5 days'`);
    expect((await senderPanel(db.pool, id))!.unsubscribed!.since).toBe(1);
  });

  it("refuse dans les Indésirables et sans en-tête", async () => {
    const spam = await receive("n-2", "lettre@liste.example.test", { listUnsubscribe: header, folder: "spam" });
    const plain = await receive("n-3", "ami@liste.example.test");
    expect((await senderPanel(db.pool, spam))!.unsubscribe).toEqual({ link: null, mail: null });
    await expect(runAction(db.pool, owner, "mail.unsubscribe.start", { mailId: spam, method: "link" })).rejects.toThrow(/indésirable/);
    await expect(runAction(db.pool, owner, "mail.unsubscribe.start", { mailId: plain, method: "link" })).rejects.toThrow(/ne propose pas/);
  });
});

describe("Tous les résultats", () => {
  it("vise toute la recherche, et refuse si le nombre a changé", async () => {
    for (let i = 0; i < 4; i++) await receive(`t-${i}`, "serie@tous.example.test");
    const query = { view: "tout", q: "serie@tous.example.test" } as const;
    expect((await listConversations(db.pool, { ...query, limit: 2 })).total).toBe(4);
    await expect(runAction(db.pool, owner, "mail.manage_results", { query, action: "archive", expected: 3 })).rejects.toMatchObject({
      code: "CONFLICT",
    });
    expect(await runAction(db.pool, owner, "mail.manage_results", { query, action: "archive", expected: 4 })).toMatchObject({
      changed: 4,
      conversations: 4,
    });
    expect(await folder("t-3")).toBe("archive");
  });
});

it("les événements et l'audit ne citent ni adresse ni projet", async () => {
  const events = await db.pool.query<{ p: string }>(
    `SELECT payload::text AS p FROM events WHERE type IN ('mail.rule_changed', 'mail.sender_block_changed', 'mail.unsubscribe_started')`,
  );
  const entries = (await listAudit(db.pool, { limit: 200 })).filter((e) => /mail\.(rule|sender_(un)?blocked|unsubscribe)/.test(e.action));
  expect(events.rows.length).toBeGreaterThan(5);
  expect(entries.length).toBeGreaterThan(5);
  expect(JSON.stringify([events.rows, entries])).not.toMatch(/@|example|gmail\.com|tigerstorm/);
});
