import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { generateKey, parseKeyring } from "@/lib/crypto/field-encryption";
import { withTransaction } from "@/lib/db";
import { createItem } from "@/lib/items/items";
import { addDays, localDate } from "@/lib/time";
import { createPerson } from "@/domains/crm/people";
import { DOC_VERSION } from "@/domains/mail/compose-doc";
import { getComposition, saveComposition, startComposition } from "@/domains/mail/compositions";
import {
  closeFollowup,
  countFollowups,
  followSentCopy,
  followSentReply,
  followupOfMail,
  getFollowup,
  listFollowups,
  prepareNudge,
  recordIncoming,
  reopenFollowup,
  setFollowupDelay,
  startFollowup,
  updateFollowup,
} from "@/domains/mail/followups";
import { decidePossibleReply, possibleReplies } from "@/domains/mail/followup-elsewhere";
import { receiveThreads } from "@/domains/messages/bridge";
import { listThreads, relayBatchInput, setThreadExcluded, setThreadPrivate } from "@/domains/messages/threads";
import { saveLinks } from "@/domains/messages/links";
import { getTask, setTaskStatus } from "@/domains/tasks/tasks";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * Communication V7, étape 10A (12.1) : suivis « en attente de réponse », vraie base et données fictives. Aucun envoi :
 * les mails « partis » sont écrits comme le ferait la relève, la boîte d'envoi reste vide.
 */
let db: TestDatabase;
const keyring = parseKeyring(`test:${generateKey()}`);
const owner = "owner" as const;
const today = localDate();
const ME = "alex@example.test";
let counter = 0;

type MailInput = {
  subject: string;
  from?: string;
  to?: { name: string | null; address: string }[];
  thread?: string;
  folder?: "inbox" | "sent";
  body?: string;
  bulk?: boolean;
  minutesAgo?: number;
  contextId?: string;
  header?: string;
};
async function mail(input: MailInput): Promise<string> {
  const n = ++counter;
  const item = await createItem(
    db.pool,
    { kind: "mail", title: input.subject, source: "mail-suivi", externalId: `s-${n}`, contextId: input.contextId ?? null },
    "connector:mail-suivi",
  );
  await db.pool.query(
    `INSERT INTO mail_messages (item_id, connector_id, provider_id, thread_id, folder, from_address, to_addresses, subject, snippet, body_text,
                                is_bulk, message_id_header, sent_at, received_at)
     VALUES ($1, 'mail-suivi', $2, $3, $4, $5, $6, $7, '', $8, $9, $10, now() - make_interval(mins => $11), now() - make_interval(mins => $11))`,
    [
      item.id,
      `s-${n}`,
      input.thread ?? `fil-${n}`,
      input.folder ?? "inbox",
      input.from ?? (input.folder === "sent" ? ME : "camille@example.test"),
      JSON.stringify(input.to ?? [{ name: "Alex", address: ME }]),
      input.subject,
      input.body ?? "",
      input.bulk ?? false,
      input.header ?? null,
      input.minutesAgo ?? 0,
    ],
  );
  return item.id;
}
const arrive = (id: string) => withTransaction(db.pool, (c) => recordIncoming(c, id, owner, today));
const camille = { name: "Camille Exemple", address: "camille@example.test" };
const bo = { name: "Bo Essai", address: "bo@example.test" };
const outbox = async () => (await db.pool.query<{ n: number }>("SELECT count(*)::int AS n FROM mail_outbox")).rows[0]!.n;

beforeAll(async () => {
  db = await createTestDatabase();
  await db.pool.query(
    `INSERT INTO connectors (id, kind, label, enabled, config)
     VALUES ('mail-suivi', 'gmail', 'Suivi', true, '{"address":"${ME}","provider":"google"}')`,
  );
});
afterAll(() => db.drop());

describe("suivre une réponse", () => {
  it("un seul suivi et une seule tâche, même en deux clics en même temps", async () => {
    const sent = await mail({ subject: "Devis terrain", folder: "sent", to: [camille], thread: "devis", minutesAgo: 60 });
    const [a, b] = await Promise.all([
      startFollowup(db.pool, { mailItemId: sent }, owner),
      startFollowup(db.pool, { mailItemId: sent }, owner),
    ]);
    expect(a.id).toBe(b.id);
    expect([a.created, b.created].sort()).toEqual([false, true]);
    const f = (await getFollowup(db.pool, a.id))!;
    expect(f).toMatchObject({ state: "waiting", delayDays: 5, customDelay: false, dueOn: addDays(today, 5) });
    expect(f.recipients).toEqual([{ ...camille, state: "waiting", at: null }]);
    expect(await getTask(db.pool, f.taskId)).toMatchObject({ status: "waiting", waitingFor: "Camille Exemple" });
  });

  it("refuse un fil dont le dernier message n'est pas d'Alex", async () => {
    const received = await mail({ subject: "Question", thread: "question" });
    await expect(startFollowup(db.pool, { mailItemId: received }, owner)).rejects.toThrow(/n'est pas de toi/);
  });

  it("prend le délai du projet, puis celui du fil", async () => {
    await setFollowupDelay(db.pool, { contextId: "tigerstorm", days: 9 }, owner);
    // Un délai changé à la main compte depuis le jour d'envoi : juste après minuit, ce mail date de la veille.
    const sentOn = localDate(new Date(Date.now() - 5 * 60_000));
    const sent = await mail({ subject: "Sponsor", folder: "sent", to: [bo], contextId: "tigerstorm", minutesAgo: 5 });
    const { id } = await startFollowup(db.pool, { mailItemId: sent }, owner);
    expect(await getFollowup(db.pool, id)).toMatchObject({ delayDays: 9, dueOn: addDays(today, 9) });
    expect(await updateFollowup(db.pool, { id, days: 3, remaining: "le logo" }, owner)).toMatchObject({
      delayDays: 3,
      customDelay: true,
      dueOn: addDays(sentOn, 3),
      remaining: "le logo",
    });
    await setFollowupDelay(db.pool, { contextId: "tigerstorm", days: null }, owner);
    expect((await getFollowup(db.pool, id))!.delayDays).toBe(3);
    await closeFollowup(db.pool, { id }, owner);
  });

  it("suit un nouveau mail quand sa copie envoyée revient, une seule fois", async () => {
    const composition = await saveComposition(
      db.pool,
      {
        revision: 0,
        connectorId: "mail-suivi",
        to: [bo],
        cc: [],
        bcc: [],
        subject: "Nouveau partenariat",
        document: { v: DOC_VERSION, blocks: [{ id: "p-1", type: "paragraph", runs: [{ text: "Es-tu partant ?" }] }] },
        followUp: true,
      },
      owner,
    );
    expect((await getComposition(db.pool, composition.id))!.followUp).toBe(true);
    const header = (
      await db.pool.query<{ message_id_header: string }>(
        `UPDATE mail_drafts SET status = 'sent', sent_at = now() WHERE id = $1 RETURNING message_id_header`,
        [composition.id],
      )
    ).rows[0]!.message_id_header;
    const copy = await mail({ subject: "Nouveau partenariat", folder: "sent", to: [bo], header });
    const opened = await withTransaction(db.pool, (c) => followSentCopy(c, copy, owner, today));
    expect(opened?.created).toBe(true);
    expect(await withTransaction(db.pool, (c) => followSentCopy(c, copy, owner, today))).toBeNull();
    expect((await followupOfMail(db.pool, copy))!.recipients[0]).toMatchObject({ address: bo.address, state: "waiting" });
  });
});

describe("ce qui arrive dans le fil", () => {
  it("ni une absence ni un échec de livraison ne closent ; la vraie réponse, oui", async () => {
    const sent = await mail({ subject: "Licences 2027", folder: "sent", to: [camille], thread: "licences", minutesAgo: 90 });
    const { id, taskId } = await startFollowup(db.pool, { mailItemId: sent }, owner);
    expect(await arrive(await mail({ subject: "Réponse automatique : Licences 2027", thread: "licences", minutesAgo: 80 }))).toMatchObject({
      kind: "auto",
      closed: false,
    });
    expect((await getFollowup(db.pool, id))!.recipients[0]!.state).toBe("auto");
    expect((await getTask(db.pool, taskId))!.status).toBe("waiting");
    // L'avis d'échec arrive hors du fil : il nomme l'adresse.
    const bounce = await mail({
      subject: "Undeliverable: Licences 2027",
      from: "mailer-daemon@example.test",
      body: "Le message pour Camille@example.test n'a pas été remis.",
      minutesAgo: 70,
    });
    expect(await arrive(bounce)).toMatchObject({ kind: "failed", followupId: id });
    expect(await getFollowup(db.pool, id)).toMatchObject({ state: "failed" });
    expect(await arrive(await mail({ subject: "Re: Licences 2027", thread: "licences" }))).toMatchObject({ kind: "reply", closed: true });
    expect(await getFollowup(db.pool, id)).toMatchObject({ state: "closed", outcome: "reply" });
    expect((await getTask(db.pool, taskId))!.status).toBe("done");
  });

  it("à deux destinataires, la première réponse laisse le suivi ouvert pour l'autre", async () => {
    const sent = await mail({ subject: "Horaire", folder: "sent", to: [camille, bo], thread: "horaire", minutesAgo: 30 });
    const { id, taskId } = await startFollowup(db.pool, { mailItemId: sent }, owner);
    expect(await arrive(await mail({ subject: "Re: Horaire", thread: "horaire", minutesAgo: 20 }))).toMatchObject({
      closed: false,
      remaining: 1,
    });
    expect(await getFollowup(db.pool, id)).toMatchObject({ state: "partial" });
    expect((await getTask(db.pool, taskId))!.waitingFor).toBe("Bo Essai");
    // Une troisième personne du fil ne répond pas à la place de Bo.
    expect(await arrive(await mail({ subject: "Re: Horaire", from: "lea@example.test", thread: "horaire", minutesAgo: 10 }))).toMatchObject(
      {
        closed: false,
        remaining: 1,
      },
    );
    expect(await arrive(await mail({ subject: "Re: Horaire", from: "Bo@Example.test", thread: "horaire" }))).toMatchObject({
      closed: true,
    });
  });

  it("une réponse d'un autre fil, ou antérieure à l'envoi, ne change rien", async () => {
    const sent = await mail({ subject: "Bus", folder: "sent", to: [camille], thread: "bus", minutesAgo: 30 });
    const { id } = await startFollowup(db.pool, { mailItemId: sent }, owner);
    expect(await arrive(await mail({ subject: "Bus", thread: "autre-bus" }))).toBeNull();
    expect(await arrive(await mail({ subject: "Bus", thread: "bus", minutesAgo: 60 }))).toBeNull();
    expect((await getFollowup(db.pool, id))!.state).toBe("waiting");
    await closeFollowup(db.pool, { id }, owner);
  });
});

describe("clore, rouvrir, relancer", () => {
  it("terminer la tâche clôt le suivi, qui se rouvre avec elle", async () => {
    const sent = await mail({ subject: "Salle", folder: "sent", to: [bo], thread: "salle", minutesAgo: 30 });
    const { id, taskId } = await startFollowup(db.pool, { mailItemId: sent }, owner);
    const before = await countFollowups(db.pool);
    await setTaskStatus(db.pool, taskId, "done", owner);
    expect(await countFollowups(db.pool)).toBe(before - 1);
    expect((await listFollowups(db.pool, { closedWithinDays: 30 })).map((f) => f.id)).toContain(id);
    await expect(closeFollowup(db.pool, { id }, owner)).rejects.toThrow(/déjà clos/);
    expect((await reopenFollowup(db.pool, { id }, owner)).state).toBe("waiting");
    expect((await getTask(db.pool, taskId))!.status).toBe("waiting");
    await closeFollowup(db.pool, { id }, owner);
    expect((await getTask(db.pool, taskId))!.status).toBe("done");
  });

  it("prépare un brouillon pour ceux qui manquent, sans l'envoyer ni le refaire ; l'envoi fait repartir le délai", async () => {
    const sent = await mail({ subject: "Assurance", folder: "sent", to: [camille, bo], thread: "assurance", minutesAgo: 60 * 24 * 6 });
    const { id, taskId } = await startFollowup(db.pool, { mailItemId: sent }, owner);
    await arrive(await mail({ subject: "Re: Assurance", thread: "assurance", minutesAgo: 60 }));
    await updateFollowup(db.pool, { id, remaining: "l'attestation" }, owner);
    const count = await outbox();
    const { draftId } = await prepareNudge(db.pool, { id }, owner);
    const draft = (await getComposition(db.pool, draftId))!;
    expect(draft.to).toEqual([bo]);
    expect(draft.followUp).toBe(true);
    expect(JSON.stringify(draft.document)).toContain("Il me manque encore : l'attestation");
    expect(await prepareNudge(db.pool, { id }, owner)).toEqual({ draftId });
    expect((await getFollowup(db.pool, id))!.state).toBe("ready");
    expect(await outbox()).toBe(count);
    await db.pool.query(`UPDATE mail_drafts SET status = 'sent', sent_at = now() WHERE id = $1`, [draftId]);
    expect(await withTransaction(db.pool, (c) => followSentReply(c, sent, true, owner, today))).toMatchObject({ id, created: false });
    expect(await getFollowup(db.pool, id)).toMatchObject({ nudges: 1, dueOn: addDays(today, 5) });
    expect((await getTask(db.pool, taskId))!.waitingFor).toBe("Bo Essai");
    await closeFollowup(db.pool, { id }, owner);
  });

  it("répondre à son propre envoi écrit à ses destinataires, pas à soi", async () => {
    const sent = await mail({ subject: "Rappel", folder: "sent", to: [bo] });
    expect((await startComposition(db.pool, { mailItemId: sent, mode: "reply" }, owner)).to).toEqual([bo]);
  });
});

describe("réponse possible sur une messagerie", () => {
  const say = (chat: string, text: string, minutesAgo = 0) => {
    counter += 1;
    return receiveThreads(
      db.pool,
      keyring,
      relayBatchInput.parse({
        version: 2,
        platform: "WhatsApp",
        account: "compte-suivi",
        backfill: false,
        chats: [{ id: chat, type: "single", title: `${chat} Fictif` }],
        items: [
          {
            chat,
            id: `w${counter}`,
            outgoing: false,
            sender: `${chat} Fictif`,
            timestamp: new Date(Date.now() - minutesAgo * 60_000).toISOString(),
            sortKey: String(1000 + counter),
            text,
          },
        ],
      }),
      owner,
    );
  };
  let person: string;
  let threadId: string;
  let followupId: string;
  const mine = async () =>
    (await possibleReplies(db.pool, keyring, new Date(Date.now() + 1000))).filter((p) => p.followupId === followupId);

  it("exige la même fiche, un message postérieur et le même sujet ; ne propose qu'une fois", async () => {
    person = (
      await createPerson(
        db.pool,
        { givenName: "Noa", familyName: "Fictif", emails: [{ label: "travail", value: "noa@example.test" }], inICloud: false },
        owner,
      )
    ).id;
    const sent = await mail({
      subject: "Commande des maillots",
      folder: "sent",
      to: [{ name: "Noa", address: "noa@example.test" }, bo],
      thread: "maillots",
      body: "Peux-tu confirmer les tailles ?",
      minutesAgo: 60,
    });
    followupId = (await startFollowup(db.pool, { mailItemId: sent }, owner)).id;
    await say("noa", "Les maillots sont commandés", 90);
    await say("noa", "On se voit à midi ?", 30);
    await say("noa", "Pour les maillots : c'est validé", 20);
    expect(await mine()).toEqual([]); // fil non relié à la fiche : un même prénom ne prouve rien
    const thread = (await listThreads(db.pool, keyring)).threads.find((t) => t.title === "noa Fictif")!;
    threadId = thread.id;
    await saveLinks(
      db.pool,
      { id: `thread:${thread.id}`, personId: person, contextId: null, due: null, showIdentity: false, revision: thread.revision },
      owner,
    );
    const [p, ...rest] = await mine();
    expect(rest).toEqual([]);
    expect(p).toMatchObject({ platform: "WhatsApp", excerpt: "Pour les maillots : c'est validé", words: ["maillots"], personId: person });
    // Proposer n'écrit rien : le suivi et son échéance n'ont pas bougé.
    expect(await getFollowup(db.pool, followupId)).toMatchObject({ state: "waiting", dueOn: addDays(today, 5) });
  });

  it("un fil privé ou exclu n'est jamais lu", async () => {
    await setThreadPrivate(db.pool, { id: threadId, value: true }, owner);
    expect(await mine()).toEqual([]);
    await setThreadPrivate(db.pool, { id: threadId, value: false }, owner);
    await setThreadExcluded(db.pool, { id: threadId, value: true }, owner);
    expect(await mine()).toEqual([]);
    await setThreadExcluded(db.pool, { id: threadId, value: false }, owner);
    expect(await mine()).toHaveLength(1);
  });

  it("« Plus tard » revient demain, « Sans rapport » jamais, « Réponse partielle » garde le reste", async () => {
    const now = new Date(Date.now() + 1000);
    const [p] = await mine();
    await decidePossibleReply(db.pool, { id: followupId, entryId: p!.entryId, decision: "later" }, owner, now);
    expect(await mine()).toEqual([]);
    expect((await possibleReplies(db.pool, keyring, new Date(now.getTime() + 2 * 86_400_000))).some((x) => x.entryId === p!.entryId)).toBe(
      true,
    );
    await say("noa", "Tailles des maillots : il me manque le 12");
    const [second] = await mine();
    expect(second!.entryId).not.toBe(p!.entryId);
    await decidePossibleReply(
      db.pool,
      { id: followupId, entryId: second!.entryId, decision: "partial", remaining: "la taille du 12" },
      owner,
      now,
    );
    expect(await getFollowup(db.pool, followupId)).toMatchObject({
      state: "partial",
      remaining: "la taille du 12",
      dueOn: addDays(today, 5),
    });
    await say("noa", "J'adore ces maillots de foot à la télé");
    const [third] = await mine();
    await decidePossibleReply(db.pool, { id: followupId, entryId: third!.entryId, decision: "unrelated" }, owner, now);
    expect(await mine()).toEqual([]);
    await expect(decidePossibleReply(db.pool, { id: followupId, entryId: third!.entryId, decision: "closed" }, owner, now)).rejects.toThrow(
      /plus d'actualité/,
    );
  });

  it("« Clôturer » ne vaut que pour cette personne ; une réponse arrivée entre-temps gagne", async () => {
    const now = new Date(Date.now() + 1000);
    await say("noa", "Maillots : tout est bon");
    const [p] = await mine();
    const result = await decidePossibleReply(db.pool, { id: followupId, entryId: p!.entryId, decision: "closed" }, owner, now);
    expect(result.remaining).toBe(1);
    expect(result.followup.recipients.map((r) => [r.address, r.state])).toEqual([
      ["bo@example.test", "waiting"],
      ["noa@example.test", "replied"],
    ]);
    await arrive(await mail({ subject: "Re: Commande des maillots", from: bo.address, thread: "maillots" }));
    expect((await getFollowup(db.pool, followupId))!.state).toBe("closed");
    await expect(decidePossibleReply(db.pool, { id: followupId, entryId: p!.entryId, decision: "partial" }, owner, now)).rejects.toThrow(
      /déjà clos/,
    );
  });

  it("deux fiches pour la même adresse : aucune proposition", async () => {
    await reopenFollowup(db.pool, { id: followupId }, owner);
    await say("noa", "Et les maillots enfants ?");
    expect(await mine()).toHaveLength(1);
    await createPerson(
      db.pool,
      { givenName: "Noé", familyName: "Homonyme", emails: [{ label: "travail", value: "noa@example.test" }], inICloud: false },
      owner,
    );
    expect(await mine()).toEqual([]);
  });
});

it("le journal ne contient ni nom, ni adresse, ni sujet", async () => {
  const rows = await db.pool.query<{ payload: unknown }>("SELECT payload FROM events WHERE type = 'mail.followup_changed'");
  expect(rows.rows.length).toBeGreaterThan(10);
  for (const r of rows.rows) expect(Object.keys(r.payload as object)).toEqual(["change"]);
});
