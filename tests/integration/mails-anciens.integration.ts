import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runAction } from "@/actions/run";
import { mailsNeedingAttention, oldMailsNotShown } from "@/domains/mail/attention";
import { DEFAULT_MAIL_MAX_AGE_DAYS, mailMaxAgeDays, oldMails } from "@/domains/mail/old-mails";
import { triagePending } from "@/domains/mail/triage";
import { createItem } from "@/lib/items/items";
import { addDays, localDate } from "@/lib/time";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * Vieux mails (demande d'Alex du 27/12/2026), contre une vraie base : la limite d'âge dans « À traiter », les
 * échéances trop anciennes, l'ordre, le tri par l'IA, le ménage et son annulation. Mails fictifs (`example.test`).
 */
let db: TestDatabase;
const owner = { kind: "owner" } as const;
const today = localDate();
let n = 0;

async function mail(
  subject: string,
  o: {
    days?: number;
    type?: string;
    reply?: boolean;
    urgency?: number;
    due?: string;
    bulk?: boolean;
    folder?: string;
    triage?: "done" | "pending";
  } = {},
) {
  const key = `a-${++n}`;
  const item = await createItem(
    db.pool,
    { kind: "mail", title: subject, source: "mail-a", externalId: key, contextId: null },
    "connector:mail-a",
  );
  await db.pool.query(
    `INSERT INTO mail_messages (item_id, connector_id, provider_id, thread_id, folder, from_address, subject, is_bulk, attachments, received_at)
     VALUES ($1, 'mail-a', $2, $2, $3, 'expediteur@example.test', $4, $5, '[]', now() - make_interval(days => $6, mins => 5))`,
    [item.id, key, o.folder ?? "inbox", subject, o.bulk ?? false, o.days ?? 0],
  );
  if (o.triage === "pending") await db.pool.query(`INSERT INTO mail_triage (item_id, status) VALUES ($1, 'pending')`, [item.id]);
  else
    await db.pool.query(
      `INSERT INTO mail_triage (item_id, status, type, urgency, method, needs_reply, due_on) VALUES ($1, 'done', $2, $3, 'rules', $4, $5)`,
      [item.id, o.type ?? "info", o.urgency ?? 2, o.reply ?? false, o.due ?? null],
    );
  return item.id;
}
const shown = async () => (await mailsNeedingAttention(db.pool, today)).map((m) => m.title);
const handled = async (id: string) =>
  (await db.pool.query<{ h: boolean }>(`SELECT handled_at IS NOT NULL AS h FROM mail_messages WHERE item_id = $1`, [id])).rows[0]!.h;
const reset = () => db.pool.query(`UPDATE mail_messages SET handled_at = now() WHERE handled_at IS NULL`);

beforeAll(async () => {
  db = await createTestDatabase("mails_anciens");
  await db.pool.query(`INSERT INTO connectors (id, kind, label, enabled, config) VALUES ('mail-a', 'gmail', 'A', false, '{}')`);
});
afterAll(async () => {
  await db?.drop();
});

describe("limite d'âge dans « À traiter »", () => {
  it("250 jours par défaut : un mail plus vieux n'est plus proposé, et son nombre est dit", async () => {
    expect(await mailMaxAgeDays(db.pool)).toBe(DEFAULT_MAIL_MAX_AGE_DAYS);
    await mail("Récent à répondre", { days: 3, reply: true });
    // Deux jours de marge autour de la limite, pas un. La date du mail se calcule dans le fuseau de la
    // session PostgreSQL (UTC sur la CI) : un soir d'hiver entre 23 h 05 et minuit à Bruxelles, « il y a
    // 251 jours » tombe en heure d'été juste après minuit du jour limite, et le mail restait proposé.
    await mail("Limite à répondre", { days: 248, reply: true });
    await mail("Vieux à répondre", { days: 252, reply: true });
    await mail("Très vieux urgent", { days: 650, type: "action", urgency: 3 });
    await mail("Vieux sans motif", { days: 400 });
    expect((await shown()).sort()).toEqual(["Limite à répondre", "Récent à répondre"]);
    // Seuls ceux qui auraient eu un motif comptent : le mail sans motif n'a jamais été proposé.
    expect(await oldMailsNotShown(db.pool, today)).toEqual({ count: 2, capped: false, days: 250 });
  });

  it("la limite se règle : plus courte, elle écarte davantage ; plus longue, elle rend les vieux mails", async () => {
    await runAction(db.pool, owner, "mail.old.limit.set", { days: 100 });
    expect(await shown()).toEqual(["Récent à répondre"]);
    expect((await oldMailsNotShown(db.pool, today)).count).toBe(3);
    await runAction(db.pool, owner, "mail.old.limit.set", { days: 700 });
    expect((await shown()).sort()).toEqual(["Limite à répondre", "Récent à répondre", "Très vieux urgent", "Vieux à répondre"]);
    expect((await oldMailsNotShown(db.pool, today)).count).toBe(0);
    await runAction(db.pool, owner, "mail.old.limit.set", { days: 250 });
  });

  it("refuse une limite hors de 30 à 3 650 jours ou qui n'est pas un nombre entier", async () => {
    for (const days of [29, 0, -5, 3651, 99.5, "250"])
      await expect(runAction(db.pool, owner, "mail.old.limit.set", { days } as never), String(days)).rejects.toThrow();
    expect(await mailMaxAgeDays(db.pool)).toBe(250);
  });

  it("l'événement dit la limite, rien d'un mail", async () => {
    const events = (
      await db.pool.query<{ payload: unknown }>(`SELECT payload FROM events WHERE type = 'mail.old_mails_changed' ORDER BY id`)
    ).rows;
    expect(events.at(-1)!.payload).toEqual({ change: "limit", days: 250, mails: 0 });
  });
});

describe("ce qui ne fait plus remonter un mail", () => {
  it("une échéance dépassée depuis plus de trente jours n'est plus un motif ; depuis peu, elle l'est et passe devant", async () => {
    await reset();
    await mail("Échéance ancienne", { days: 90, due: addDays(today, -60) });
    await mail("Échéance d'hier", { days: 5, due: addDays(today, -1) });
    await mail("À répondre", { days: 1, reply: true, urgency: 3 });
    const list = await mailsNeedingAttention(db.pool, today);
    expect(list.map((m) => m.title)).toEqual(["Échéance d'hier", "À répondre"]);
    expect(list[0]!.reasons).toEqual(["due"]);
  });

  it("une échéance ancienne ne retire pas les autres motifs du mail, mais ne le fait plus passer devant", async () => {
    await reset();
    await mail("Facture à l'échéance ancienne", { days: 80, type: "facture", due: addDays(today, -50) });
    await mail("Facture du jour", { days: 0, type: "facture", due: today });
    const list = await mailsNeedingAttention(db.pool, today);
    expect(list.map((m) => [m.title, m.reasons])).toEqual([
      ["Facture du jour", ["due", "bill"]],
      ["Facture à l'échéance ancienne", ["bill"]],
    ]);
  });

  it("à égalité, le plus récent passe devant", async () => {
    await reset();
    await mail("Il y a 40 jours", { days: 40, reply: true });
    await mail("Il y a 2 jours", { days: 2, reply: true });
    await mail("Il y a 10 jours", { days: 10, reply: true });
    expect(await shown()).toEqual(["Il y a 2 jours", "Il y a 10 jours", "Il y a 40 jours"]);
  });

  it("un envoi automatique n'attend pas de réponse ; sa facture ou son action relevées par le tri restent", async () => {
    await reset();
    await mail("Lettre d'information qui « attend une réponse »", { days: 1, reply: true, bulk: true });
    await mail("Facture automatique", { days: 1, type: "facture", bulk: true });
    await mail("Action automatique", { days: 1, type: "action", bulk: true });
    expect((await shown()).sort()).toEqual(["Action automatique", "Facture automatique"]);
  });
});

describe("motifs devinés sans le tri, et mails qui traînent", () => {
  /** Un mail non lu et jamais trié, comme un vieux mail reçu avant la connexion du compte. */
  async function untriaged(subject: string, days: number, attachments = "[]") {
    const key = `u-${++n}`;
    const item = await createItem(
      db.pool,
      { kind: "mail", title: subject, source: "mail-a", externalId: key, contextId: null },
      "connector:mail-a",
    );
    await db.pool.query(
      `INSERT INTO mail_messages (item_id, connector_id, provider_id, thread_id, folder, from_address, subject, is_read, attachments, received_at)
       VALUES ($1, 'mail-a', $2, $2, 'inbox', 'expediteur@example.test', $3, false, $4::jsonb, now() - make_interval(days => $5, mins => 5))`,
      [item.id, key, subject, attachments, days],
    );
    await db.pool.query(
      `INSERT INTO mail_triage (item_id, status, skip_reason) VALUES ($1, 'skipped', 'reçu avant la connexion du compte')`,
      [item.id],
    );
    return key;
  }
  const PDF = JSON.stringify([{ filename: "piece.pdf", mimeType: "application/pdf", size: 1000 }]);

  it("« rendez-vous » et « document » ne valent que pour un mail de moins de trente jours", async () => {
    await reset();
    await untriaged("Invitation à une réunion récente", 5);
    await untriaged("Invitation à une réunion d'il y a deux mois", 60);
    await untriaged("Pièce récente", 10, PDF);
    await untriaged("Pièce d'il y a trois mois", 90, PDF);
    const list = await mailsNeedingAttention(db.pool, today);
    expect(list.map((m) => [m.title, m.reasons])).toEqual([
      ["Invitation à une réunion récente", ["meeting"]],
      ["Pièce récente", ["document"]],
    ]);
    // Écartés faute de motif, pas par la limite d'âge : ils ne sont pas comptés comme « plus anciens non montrés ».
    expect((await oldMailsNotShown(db.pool, today)).count).toBe(0);
  });

  it("… ou d'une conversation où Alex a déjà écrit", async () => {
    const key = await untriaged("Invitation ancienne, conversation suivie", 70);
    const sent = await createItem(
      db.pool,
      { kind: "mail", title: "Re", source: "mail-a", externalId: `${key}-r`, contextId: null },
      "connector:mail-a",
    );
    await db.pool.query(
      `INSERT INTO mail_messages (item_id, connector_id, provider_id, thread_id, folder, from_address, subject, attachments, received_at)
       VALUES ($1, 'mail-a', $2, $3, 'sent', 'alex@example.test', 'Re', '[]', now() - make_interval(days => 100))`,
      [sent.id, `${key}-r`, key],
    );
    expect(await shown()).toContain("Invitation ancienne, conversation suivie");
  });

  it("un motif relevé par le tri vaut à tout âge sous la limite", async () => {
    await reset();
    await mail("Réponse attendue depuis quatre mois", { days: 120, reply: true });
    expect(await shown()).toEqual(["Réponse attendue depuis quatre mois"]);
  });

  it("un mail qui traîne descend sous un mail récent de même poids, et sous un motif plus léger mais frais", async () => {
    await reset();
    // Action (15) vieille de 200 jours : 15 − 20 ; document (5) d'hier : 5. Le document passe devant.
    await mail("Action d'il y a 200 jours", { days: 200, type: "action" });
    await untriaged("Pièce d'hier", 1, PDF);
    await mail("Action d'hier", { days: 1, type: "action" });
    expect(await shown()).toEqual(["Action d'hier", "Pièce d'hier", "Action d'il y a 200 jours"]);
  });

  it("une échéance du jour garde un vieux mail devant", async () => {
    await reset();
    await mail("Vieux, à payer aujourd'hui", { days: 200, type: "facture", due: today });
    await mail("Récent, à répondre", { days: 1, reply: true, urgency: 3 });
    expect(await shown()).toEqual(["Vieux, à payer aujourd'hui", "Récent, à répondre"]);
  });
});

describe("tri par l'IA", () => {
  it("un mail en attente de tri plus vieux que la limite est écarté sans appel à l'IA, avec la raison", async () => {
    await reset();
    const old = await mail("En attente depuis longtemps", { days: 300, triage: "pending" });
    // Aucun mail récent n'attend : sans mail à trier, l'IA n'est pas appelée du tout (aucun client n'est fourni).
    const result = await triagePending(db.pool, {} as never, { now: new Date() });
    expect(result).toMatchObject({ triaged: 0, failed: 0 });
    expect((await db.pool.query(`SELECT status, skip_reason FROM mail_triage WHERE item_id = $1`, [old])).rows[0]).toEqual({
      status: "skipped",
      skip_reason: "reçu il y a plus de 250 jours",
    });
  });
});

describe("ménage des vieux mails", () => {
  let oldA = "";
  let oldB = "";
  let recent = "";
  let archived = "";

  it("compte ce qu'il viserait : boîte de réception, jamais traités, plus vieux que la limite", async () => {
    await reset();
    oldA = await mail("Vieux A", { days: 300 });
    oldB = await mail("Vieux B, à répondre", { days: 651, reply: true });
    recent = await mail("Récent", { days: 20, reply: true });
    archived = await mail("Vieux, archivé", { days: 500, folder: "archive" });
    const summary = await oldMails(db.pool, today);
    expect(summary).toMatchObject({ days: 250, count: 2, lastCleanup: null });
    expect(summary.oldest!.getTime()).toBeLessThan(Date.now() - 650 * 86_400_000);
  });

  it("marque traités ces mails-là et eux seuls, dans SYLAS seulement", async () => {
    const before = (await db.pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM mail_outbox`)).rows[0]!.n;
    expect(await runAction(db.pool, owner, "mail.old.clean", {})).toEqual({ mails: 2, days: 250 });
    expect([await handled(oldA), await handled(oldB), await handled(recent), await handled(archived)]).toEqual([true, true, false, false]);
    // Rien n'est mis en file pour Gmail ni Outlook, aucun dossier ne change.
    expect((await db.pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM mail_outbox`)).rows[0]!.n).toBe(before);
    expect((await db.pool.query(`SELECT folder FROM mail_messages WHERE item_id = $1`, [oldA])).rows[0]).toEqual({ folder: "inbox" });
    expect(await oldMails(db.pool, today)).toMatchObject({ count: 0, lastCleanup: { mails: 2, days: 250 } });
    await expect(runAction(db.pool, owner, "mail.old.clean", {})).rejects.toThrow(/Aucun mail à traiter n'a plus de 250 jours/);
  });

  it("événement et journal d'audit : des nombres, jamais un objet de mail", async () => {
    const event = (
      await db.pool.query<{ payload: unknown }>(`SELECT payload FROM events WHERE type = 'mail.old_mails_changed' ORDER BY id DESC LIMIT 1`)
    ).rows[0]!;
    expect(event.payload).toEqual({ change: "cleaned", days: 250, mails: 2 });
    const log = (await db.pool.query<{ details: unknown }>(`SELECT details FROM audit_log WHERE action = 'mail.old_mails_cleaned'`)).rows;
    expect(log).toEqual([{ details: { days: 250, mails: 2 } }]);
    expect(JSON.stringify([event, log])).not.toContain("Vieux");
  });

  it("annuler remet à traiter les mails de ce ménage, pas ceux qu'Alex a traités lui-même", async () => {
    await runAction(db.pool, owner, "mail.handled.set", { id: recent, handled: true });
    expect(await runAction(db.pool, owner, "mail.old.restore", {})).toEqual({ mails: 2 });
    expect([await handled(oldA), await handled(oldB), await handled(recent)]).toEqual([false, false, true]);
    expect((await oldMails(db.pool, today)).lastCleanup).toBeNull();
    await expect(runAction(db.pool, owner, "mail.old.restore", {})).rejects.toThrow(/Aucun ménage à annuler/);
  });
});
