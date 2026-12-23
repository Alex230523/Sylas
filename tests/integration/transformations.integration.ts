import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { generateKey, parseKeyring } from "@/lib/crypto/field-encryption";
import { createItem } from "@/lib/items/items";
import { setModuleEnabled } from "@/lib/modules/settings";
import { createPerson } from "@/domains/crm/people";
import { importsForMail } from "@/domains/documents/imports";
import { getTicket } from "@/domains/halloffame/tickets";
import { createTaskFromMail } from "@/domains/mail/mail-tasks";
import { receiveThreads } from "@/domains/messages/bridge";
import { listThreads, relayBatchInput, setThreadExcluded, setThreadPrivate, threadEntries } from "@/domains/messages/threads";
import { getProject } from "@/domains/tasks/projects";
import { getTask } from "@/domains/tasks/tasks";
import { TRANSFORM_KINDS } from "@/domains/transform/kinds";
import { applyTransform, prepareTransform, sourcesOf } from "@/domains/transform/transform";
import { createTestDatabase, type TestDatabase } from "../support/database";

/** Communication V7, étape 10B (12.2) : les neuf destinations de « Transformer en… », vraie base, données fictives. */
let db: TestDatabase;
const keys = parseKeyring(`test:${generateKey()}`);
const owner = "owner" as const;
let n = 0;

async function mail(subject: string, body: string, attachments: unknown[] = []): Promise<string> {
  const key = `t-${++n}`;
  const item = await createItem(db.pool, { kind: "mail", title: subject, source: "mail-t", externalId: key }, "connector:mail-t");
  await db.pool.query(
    `INSERT INTO mail_messages (item_id, connector_id, provider_id, thread_id, folder, from_address, from_name, subject, body_text, attachments, received_at)
     VALUES ($1, 'mail-t', $2, $2, 'inbox', 'camille@example.test', 'Camille Exemple', $3, $4, $5, '2026-12-21T09:00:00Z')`,
    [item.id, key, subject, body, JSON.stringify(attachments)],
  );
  await db.pool.query(`INSERT INTO mail_triage (item_id, status, skip_reason) VALUES ($1, 'skipped', 'essai')`, [item.id]);
  return item.id;
}
async function message(text: string): Promise<{ entryId: string; threadId: string }> {
  n += 1;
  await receiveThreads(
    db.pool,
    keys,
    relayBatchInput.parse({
      version: 2,
      platform: "WhatsApp",
      account: "compte-t",
      backfill: false,
      chats: [{ id: `chat-${n}`, type: "single", title: `Chat ${n}` }],
      items: [
        { chat: `chat-${n}`, id: `m-${n}`, outgoing: false, sender: "Noa Fictif", timestamp: new Date().toISOString(), sortKey: "1", text },
      ],
    }),
    owner,
  );
  const thread = (await listThreads(db.pool, keys)).threads.find((t) => t.title === `Chat ${n}`)!;
  return { threadId: thread.id, entryId: (await threadEntries(db.pool, keys, thread.id)).entries[0]!.id };
}
const count = async (sql: string) => (await db.pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${sql}`)).rows[0]!.n;

beforeAll(async () => {
  db = await createTestDatabase();
  await db.pool.query(
    `INSERT INTO connectors (id, kind, label, enabled, config) VALUES
       ('mail-t', 'gmail', 'T', true, '{"address":"alex@example.test","provider":"google"}'),
       ('agenda-t', 'caldav', 'Agenda', true, '{}'), ('actual-t', 'actual', 'Actual', true, '{}')`,
  );
  await db.pool.query(
    `INSERT INTO calendars (connector_id, remote_url, display_name, writable, sync_enabled, is_default, shared_with_members, position) VALUES
       ('agenda-t', 'https://cal.example.test/commun/', 'Commun', true, true, true, true, 0),
       ('agenda-t', 'https://cal.example.test/perso/', 'Perso', true, true, false, false, 1)`,
  );
});
afterAll(() => db.drop());

describe("préparer", () => {
  it("préremplit depuis le mail, nomme ce qui manque, et n'écrit rien", async () => {
    const id = await mail("Re: Réunion sponsors", "Bonjour,\nOn se voit mardi à 14h30 ?\nMontant total : 320,00 €\nCamille");
    const before = await count("items");
    const { draft, options } = await prepareTransform(db.pool, keys, { type: "mail", id });
    expect(draft).toMatchObject({ title: "Réunion sponsors", date: "2026-12-22", time: "14:30", amountEur: 320, privateMode: false });
    expect(draft.person).toMatchObject({ givenName: "Camille", familyName: "Exemple", email: "camille@example.test" });
    expect(options.map((o) => o.kind)).toEqual([...TRANSFORM_KINDS]);
    expect(options.find((o) => o.kind === "event")).toMatchObject({ unavailable: null, missing: [] });
    expect(options.find((o) => o.kind === "document")!.unavailable).toMatch(/pas de PDF/);
    expect(options.find((o) => o.kind === "expense")!.unavailable).toMatch(/se relie, elle ne se crée pas/);
    expect(await count("items")).toBe(before);
  });

  it("propose par défaut un calendrier que les proches ne voient pas", async () => {
    const id = await mail("Agenda", "Demain à 10h");
    const { draft } = await prepareTransform(db.pool, keys, { type: "mail", id });
    expect(draft.calendars).toEqual([
      expect.objectContaining({ label: "Commun", shared: true, preferred: false }),
      expect.objectContaining({ label: "Perso", shared: false, preferred: true }),
    ]);
  });

  it("dit qu'un module est coupé, et refuse de l'écrire", async () => {
    const id = await mail("Note", "Idée");
    await setModuleEnabled(db.pool, "notes", false, owner);
    expect((await prepareTransform(db.pool, keys, { type: "mail", id })).options.find((o) => o.kind === "note")!.unavailable).toMatch(
      /coupé/,
    );
    await expect(
      applyTransform(db.pool, keys, { source: { type: "mail", id }, values: { kind: "note", title: "X", text: "" } }, owner),
    ).rejects.toThrow(/coupé/);
    await setModuleEnabled(db.pool, "notes", true, owner);
  });
});

describe("créer", () => {
  it("deux confirmations identiques en même temps ne créent qu'une tâche ; « un autre » en crée une seconde", async () => {
    const id = await mail("Commander les ballons", "Merci");
    const input = { source: { type: "mail" as const, id }, values: { kind: "task" as const, title: "Commander les ballons" } };
    const [a, b] = await Promise.all([applyTransform(db.pool, keys, input, owner), applyTransform(db.pool, keys, input, owner)]);
    expect(a.href).toBe(b.href);
    expect([a.created, b.created].sort()).toEqual([false, true]);
    expect(await applyTransform(db.pool, keys, { ...input, values: { kind: "task", title: "Autre titre" } }, owner)).toMatchObject({
      created: false,
      href: a.href,
    });
    const other = await applyTransform(db.pool, keys, { ...input, values: { kind: "task", title: "Autre titre" }, another: true }, owner);
    expect(other).toMatchObject({ created: true });
    // La même demande « un autre », renvoyée : toujours un seul élément.
    expect(
      await applyTransform(db.pool, keys, { ...input, values: { kind: "task", title: "Autre titre" }, another: true }, owner),
    ).toMatchObject({ created: false, href: other.href });
    const taskId = a.href.split("/").pop()!;
    expect((await getTask(db.pool, taskId))!.title).toBe("Commander les ballons");
    expect(await sourcesOf(db.pool, taskId)).toMatchObject([{ mail: true, href: `/mails/${id}` }]);
  });

  it("reconnaît la tâche déjà créée par l'ancien bouton", async () => {
    const id = await mail("Déjà faite", "Merci");
    const task = await createTaskFromMail(db.pool, id, owner);
    expect(
      await applyTransform(db.pool, keys, { source: { type: "mail", id }, values: { kind: "task", title: "Déjà faite" } }, owner),
    ).toMatchObject({ created: false, href: `/elements/${task.id}` });
  });

  it("événement, note, candidature, contact, réservation et opportunité : chacun dans son module", async () => {
    const id = await mail("Festival", "Bonjour", [
      { id: "a1", filename: "billet.pdf", mimeType: "application/pdf", size: 2048, inline: false },
    ]);
    const source = { type: "mail" as const, id };
    const perso = (await db.pool.query<{ id: string }>(`SELECT id FROM calendars WHERE display_name = 'Perso'`)).rows[0]!.id;
    const make = (values: Parameters<typeof applyTransform>[2]["values"]) => applyTransform(db.pool, keys, { source, values }, owner);
    const idOf = (r: { href: string }) => r.href.split("/").pop()!;

    const event = await make({ kind: "event", title: "Réunion", calendarId: perso, date: "2027-01-05", time: "18:00" });
    expect(await count(`calendar_events WHERE item_id = '${idOf(event)}' AND calendar_id = '${perso}'`)).toBe(1);
    const note = await make({ kind: "note", title: "À retenir", text: "Une ligne\nUne autre" });
    expect(await count(`notes WHERE item_id = '${idOf(note)}' AND body_text LIKE '%Une autre%'`)).toBe(1);
    const dossier = await make({ kind: "application", title: "Candidature : Festival", filingOn: "2027-02-01", requestedEur: 1500 });
    expect(await getProject(db.pool, idOf(dossier))).toMatchObject({ filingOn: "2027-02-01", requestedEur: 1500 });
    const contact = await make({
      kind: "contact",
      givenName: "Camille",
      familyName: "Exemple",
      email: "camille@example.test",
      organization: "",
    });
    expect(contact.created).toBe(true);
    expect(await count("crm_contact_outbox")).toBe(0); // rien vers iCloud sans la case
    const booking = await make({ kind: "booking", title: "Festival fictif", category: "festival", date: "2027-06-01", price: 45 });
    expect(await getTicket(db.pool, idOf(booking))).toMatchObject({ title: "Festival fictif", category: "festival" });
    const sponsor = await make({ kind: "sponsor", name: "Boulangerie fictive", contextId: "tigerstorm", amountEur: 500 });
    expect(sponsor.href).toBe("/projets/tigerstorm");
    const [line] = (await db.pool.query(`SELECT stage, kind FROM project_funding WHERE name = 'Boulangerie fictive'`)).rows;
    expect(line).toEqual({ stage: "opportunity", kind: "sponsor" });

    await make({ kind: "document", attachmentId: "a1", title: "Billet", category: "administratif" });
    expect((await importsForMail(db.pool, id)).get("a1")?.status).toBe("pending");
    await expect(make({ kind: "document", attachmentId: "a1", title: "Billet", category: "facture" })).rejects.toThrow(/déjà rangée/);
    const again = await prepareTransform(db.pool, keys, source);
    expect(again.options.filter((o) => o.existing.length).map((o) => o.kind)).toEqual([
      "event",
      "note",
      "application",
      "contact",
      "booking",
      "sponsor",
    ]);
    expect(again.options.find((o) => o.kind === "document")!.unavailable).toMatch(/déjà rangées/);
  });

  it("une dépense se relie : le montant exact d'abord, et aucune seconde dépense", async () => {
    const tx = async (label: string, cents: number, day: string) => {
      const item = await createItem(db.pool, { kind: "transaction", title: label, source: "actual-t", externalId: label }, owner);
      await db.pool.query(
        `INSERT INTO finance_transactions (item_id, connector_id, remote_id, account_remote_id, booked_on, amount_cents, fingerprint)
         VALUES ($1, 'actual-t', $2, 'compte', $3, $4, 'x')`,
        [item.id, label, day, cents],
      );
      return item.id;
    };
    await tx("Épicerie", -1200, "2026-12-21");
    const exact = await tx("Centre sportif", -32000, "2027-01-04");
    await tx("Remboursement", 32000, "2026-12-22");
    const id = await mail("Facture de la salle", "Montant à payer : 320,00 €");
    const { draft } = await prepareTransform(db.pool, keys, { type: "mail", id });
    expect(draft.expenses.map((e) => [e.title, e.exact])).toEqual([
      ["Centre sportif", true],
      ["Épicerie", false],
    ]);
    const before = await count("finance_transactions");
    const input = { source: { type: "mail" as const, id }, values: { kind: "expense" as const, transactionId: exact } };
    expect(await applyTransform(db.pool, keys, input, owner)).toMatchObject({ created: true, href: `/elements/${exact}` });
    expect(await applyTransform(db.pool, keys, input, owner)).toMatchObject({ created: false });
    expect(await count("finance_transactions")).toBe(before);
    expect(await count(`item_links WHERE to_item_id = '${exact}' AND relation = 'paid_by'`)).toBe(1);
  });

  it("une erreur au milieu ne laisse rien derrière elle", async () => {
    const id = await mail("Échec", "Bonjour");
    const before = await count("items");
    await expect(
      applyTransform(
        db.pool,
        keys,
        { source: { type: "mail", id }, values: { kind: "expense", transactionId: "00000000-0000-4000-8000-000000000000" } },
        owner,
      ),
    ).rejects.toThrow(/n'existe plus/);
    expect(await count("items")).toBe(before);
    expect(await count(`transformations WHERE mail_item_id = '${id}'`)).toBe(0);
  });
});

describe("depuis un message", () => {
  it("garde le lien exact, même quand la copie du message est effacée", async () => {
    const { entryId, threadId } = await message("Peux-tu réserver la salle vendredi à 19h ?");
    const { draft, options } = await prepareTransform(db.pool, keys, { type: "message", id: entryId });
    expect(draft).toMatchObject({ title: "Peux-tu réserver la salle vendredi à 19h ?", time: "19:00" });
    expect(options.find((o) => o.kind === "document")!.unavailable).toMatch(/messageries/);
    const made = await applyTransform(
      db.pool,
      keys,
      { source: { type: "message", id: entryId }, values: { kind: "task", title: "Réserver la salle" } },
      owner,
    );
    const taskId = made.href.split("/").pop()!;
    expect(await sourcesOf(db.pool, taskId)).toMatchObject([
      { label: "un message WhatsApp", href: `/messages?fil=${threadId}#bulle-${entryId}` },
    ]);
    await db.pool.query("DELETE FROM message_entries WHERE id = $1", [entryId]);
    expect(await sourcesOf(db.pool, taskId)).toMatchObject([{ href: `/messages?fil=${threadId}`, at: null }]);
  });

  it("conversation privée : aucun mot recopié ; conversation exclue : introuvable", async () => {
    const { entryId, threadId } = await message("Secret fictif à ne pas recopier");
    await setThreadPrivate(db.pool, { id: threadId, value: true }, owner);
    const proposal = await prepareTransform(db.pool, keys, { type: "message", id: entryId });
    expect(proposal.draft).toMatchObject({ privateMode: true, title: "Message WhatsApp", text: "" });
    expect(JSON.stringify(proposal)).not.toContain("Secret");
    await setThreadExcluded(db.pool, { id: threadId, value: true }, owner);
    await expect(prepareTransform(db.pool, keys, { type: "message", id: entryId })).rejects.toThrow(/n'existe plus/);
  });

  it("montre la fiche déjà connue de l'expéditeur au lieu d'en créer une autre", async () => {
    const known = await createPerson(
      db.pool,
      { givenName: "Robin", emails: [{ label: "autre", value: "robin@example.test" }], inICloud: false },
      owner,
    );
    const id = await mail("Salut", "Coucou");
    await db.pool.query(`UPDATE mail_messages SET from_address = 'robin@example.test' WHERE item_id = $1`, [id]);
    expect((await prepareTransform(db.pool, keys, { type: "mail", id })).options.find((o) => o.kind === "contact")!.existing).toEqual([
      { kind: "contact", label: "Robin", href: `/contacts/${known.id}` },
    ]);
  });
});

it("le journal dit d'où et vers quoi, jamais le contenu", async () => {
  const rows = (await db.pool.query<{ payload: object }>("SELECT payload FROM events WHERE type = 'communication.transformed'")).rows;
  expect(rows.length).toBeGreaterThan(8);
  for (const r of rows) expect(Object.keys(r.payload).sort()).toEqual(["from", "to"]);
});
