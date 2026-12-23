import { z } from "zod";
import { withTransaction, type PoolClient, type Queryable } from "../../lib/db";
import { AppError } from "../../lib/errors";
import type { Actor } from "../../lib/audit/audit";
import { decryptField, sha256, type Keyring } from "../../lib/crypto/field-encryption";
import { emitEvent } from "../../lib/events/events";
import { linkItems } from "../../lib/items/links";
import { isModuleEnabled } from "../../lib/modules/settings";
import { isLocalDate, localDate } from "../../lib/time";
import { createFunding } from "../business/business";
import { appointmentDraft } from "../calendar/appointment-draft";
import { listCalendars } from "../calendar/calendars";
import { createLocalEvent } from "../calendar/events";
import { splitName } from "../crm/completion";
import { resolveCorrespondent } from "../crm/identities";
import { createPerson } from "../crm/people";
import { CATEGORY_IDS, isImportableAttachment } from "../documents/format";
import { importsForMail, requestMailImport } from "../documents/imports";
import { expensesNear } from "../finances/match";
import { bookingReadFor, fileBooking } from "../halloffame/bookings";
import { TICKET_CATEGORIES } from "../halloffame/format";
import { createTicket } from "../halloffame/tickets";
import { findAmountDue } from "../mail/bill-details";
import { stripQuotedReply } from "../mail/html";
import { getMailDetail } from "../mail/inbox";
import { mailTaskTitle, taskFromMail } from "../mail/mail-tasks";
import { createNote } from "../notes/notes";
import { textToDoc } from "../notes/doc";
import { createProject } from "../tasks/projects";
import { createTask } from "../tasks/tasks";
import {
  TRANSFORM_KINDS,
  TRANSFORM_LABELS,
  TRANSFORM_MODULE,
  type TransformDraft,
  type TransformKind,
  type TransformLink,
  type TransformOption,
  type TransformProposal,
  type TransformSource,
} from "./kinds";

/**
 * « Transformer en… » (Communication V7, étape 10B, 12.2) : créer, dans son module, un élément depuis un mail ou un
 * message. Chaque destination passe par la fonction de création de son module ; ici, on prépare, on relie et on
 * évite les doublons. Aucune IA ne lit la source, et rien n'est créé avant la confirmation d'Alex.
 */

// ── La source ───────────────────────────────────────────────────────────

type Source = {
  ref: TransformSource;
  threadId: string | null;
  title: string;
  text: string;
  at: Date;
  contextId: string | null;
  privateMode: boolean;
  personId: string | null;
  from: { name: string | null; address: string | null };
  mail: Awaited<ReturnType<typeof getMailDetail>>;
};

async function loadSource(db: Queryable, keys: Keyring, ref: TransformSource): Promise<Source> {
  if (!z.uuid().safeParse(ref.id).success) throw new AppError("NOT_FOUND");
  if (ref.type === "mail") {
    const mail = await getMailDetail(db, ref.id);
    if (!mail) throw new AppError("NOT_FOUND", "Ce mail n'existe plus.");
    return {
      ref,
      threadId: null,
      title: mailTaskTitle({ summary: mail.summary, subject: mail.subject }),
      text: stripQuotedReply(mail.bodyText ?? "")
        .trim()
        .slice(0, 5000),
      at: mail.receivedAt,
      contextId: mail.contextId,
      privateMode: false,
      personId: null,
      from: { name: mail.from?.name ?? null, address: mail.from?.address ?? null },
      mail,
    };
  }
  // Un fil exclu n'est lu nulle part ; un fil privé se transforme, mais ses mots ne sont jamais recopiés d'office.
  const row = (
    await db.query<{
      content_encrypted: string;
      sent_at: Date;
      thread_id: string;
      context_id: string | null;
      person_id: string | null;
      private_mode: boolean;
      platform: string;
    }>(
      `SELECT e.content_encrypted, e.sent_at, e.thread_id, t.context_id, t.person_id, t.private_mode, a.platform
         FROM message_entries e JOIN message_threads t ON t.id = e.thread_id AND t.excluded_at IS NULL
         JOIN message_accounts a ON a.id = t.account_id
        WHERE e.id = $1 AND e.deleted_at IS NULL`,
      [ref.id],
    )
  ).rows[0];
  if (!row) throw new AppError("NOT_FOUND", "Ce message n'existe plus.");
  const content = JSON.parse(decryptField(keys, row.content_encrypted, `message_entries/${ref.id}`)) as {
    author: string | null;
    text: string;
  };
  const text = row.private_mode ? "" : content.text.trim().slice(0, 5000);
  return {
    ref,
    threadId: row.thread_id,
    title: text.split("\n")[0]!.slice(0, 120) || `Message ${row.platform}`,
    text,
    at: row.sent_at,
    contextId: row.context_id,
    privateMode: row.private_mode,
    personId: row.person_id,
    from: { name: content.author, address: null },
    mail: null,
  };
}

// ── Ce qui a déjà été fait ──────────────────────────────────────────────

type StoredRow = {
  kind: TransformKind;
  target_item_id: string | null;
  title: string | null;
  name: string | null;
  context_id: string | null;
};

async function existingLinks(db: Queryable, source: Source): Promise<TransformLink[]> {
  const rows = (
    await db.query<StoredRow>(
      `SELECT x.kind, x.target_item_id, i.title, f.name, f.context_id
         FROM transformations x
         LEFT JOIN items i ON i.id = x.target_item_id
         LEFT JOIN project_funding f ON f.id = x.funding_id
        WHERE ${source.ref.type === "mail" ? "x.mail_item_id" : "x.entry_id"} = $1
          AND ((i.id IS NOT NULL AND i.archived_at IS NULL) OR (f.id IS NOT NULL AND f.archived_at IS NULL))
        ORDER BY x.created_at DESC`,
      [source.ref.id],
    )
  ).rows;
  const links: TransformLink[] = rows.map((r) => ({
    kind: r.kind,
    label: r.title ?? r.name ?? TRANSFORM_LABELS[r.kind],
    href: r.target_item_id ? `/elements/${r.target_item_id}` : `/projets/${r.context_id}`,
  }));
  const add = (link: TransformLink) => {
    if (!links.some((l) => l.kind === link.kind && l.href === link.href)) links.push(link);
  };
  if (source.mail) {
    // Ce que les règles et les anciens boutons ont déjà créé depuis ce mail compte aussi.
    const task = await taskFromMail(db, source.ref.id);
    if (task) add({ kind: "task", label: task.title, href: `/elements/${task.id}` });
    const booking = await bookingReadFor(db, source.ref.id);
    if (booking?.ticketId) add({ kind: "booking", label: "Réservation déjà rangée", href: `/elements/${booking.ticketId}` });
    else if (booking?.status === "proposed")
      add({ kind: "booking", label: "Proposition de réservation à valider", href: "/assistant#propositions" });
  }
  const person = await knownPerson(db, source);
  if (person) add({ kind: "contact", label: person.label, href: `/contacts/${person.id}` });
  return links;
}

async function knownPerson(db: Queryable, source: Source): Promise<{ id: string; label: string } | null> {
  const found = source.personId
    ? source.personId
    : source.from.address
      ? await resolveCorrespondent(db, { email: source.from.address }).then((r) => (r.status === "found" ? r.personId : null))
      : null;
  if (!found) return null;
  const row = (await db.query<{ title: string }>("SELECT title FROM items WHERE id = $1 AND archived_at IS NULL", [found])).rows[0];
  return row ? { id: found, label: row.title } : null;
}

// ── Préparer ────────────────────────────────────────────────────────────

/** Ce que l'écran montre avant toute écriture : valeurs trouvées, ce qui manque, ce qui existe déjà. Lecture seule. */
export async function prepareTransform(db: Queryable, keys: Keyring, ref: TransformSource): Promise<TransformProposal> {
  const source = await loadSource(db, keys, ref);
  const enabled = new Map(
    await Promise.all([...new Set(Object.values(TRANSFORM_MODULE))].map(async (m) => [m, await isModuleEnabled(db, m)] as const)),
  );
  // Seule la première phrase datée compte : une signature ou un pied de page ne fait pas un rendez-vous.
  const dated = source.text
    .split(/\n|(?<=[.!?])\s+/)
    .map((line) => line.trim())
    .filter((line) => line.length > 3 && line.length < 300)
    .slice(0, 40)
    .map((line) => appointmentDraft(line, { today: localDate(source.at) }))
    .find((d) => !d.doubts.some((x) => x.startsWith("Jour non précisé")));
  const amountCents = findAmountDue(source.text);
  const words = source.title
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length >= 5)
    .slice(0, 5);
  const [existing, imports, expenses, calendars] = await Promise.all([
    existingLinks(db, source),
    source.mail && enabled.get("documents") ? importsForMail(db, ref.id) : Promise.resolve(new Map<string, { status: string }>()),
    enabled.get("finances") ? expensesNear(db, { around: source.at, amountCents, words }) : Promise.resolve([]),
    enabled.get("agenda") ? listCalendars(db) : Promise.resolve([]),
  ]);
  const name = splitName(source.from.name ?? source.from.address?.split("@")[0]?.replace(/[._-]+/g, " ") ?? "");
  const attachments = (source.mail?.attachments ?? [])
    .filter((a) => isImportableAttachment(a))
    .map((a) => ({ id: a.id, name: a.filename, status: imports.get(a.id)?.status ?? null }));
  const writable = calendars.filter((c) => c.writable && c.syncEnabled);
  // Par défaut, un calendrier que les proches ne voient pas : un message privé ne se partage pas sans le vouloir.
  const own = writable.filter((c) => !c.sharedWithMembers);
  const preferred = own.find((c) => source.contextId && c.contextId === source.contextId) ?? own.find((c) => c.isDefault) ?? own[0];
  const draft: TransformDraft = {
    title: source.title,
    project: source.contextId,
    privateMode: source.privateMode,
    dueOn: source.mail?.triage.dueOn ?? dated?.date ?? null,
    date: dated?.date ?? null,
    time: dated?.time ?? null,
    doubts: dated?.doubts ?? [],
    amountEur: amountCents === null ? null : amountCents / 100,
    text: source.text,
    person: { givenName: name.givenName ?? "", familyName: name.familyName ?? "", email: source.from.address ?? "", organization: "" },
    attachments,
    expenses,
    calendars: writable.map((c) => ({
      id: c.id,
      label: c.displayName,
      shared: c.sharedWithMembers,
      preferred: c.id === preferred?.id,
    })),
  };
  const options = TRANSFORM_KINDS.map((kind): TransformOption => {
    const missing: string[] = [];
    let unavailable: string | null = enabled.get(TRANSFORM_MODULE[kind]) ? null : "Module coupé dans les Réglages.";
    if (kind === "event") {
      if (!writable.length) unavailable ??= "Aucun calendrier modifiable : connecte-le dans Réglages › Agenda.";
      if (!draft.date) missing.push("le jour");
      if (!draft.time) missing.push("l'heure");
    }
    if (kind === "expense" && !expenses.length)
      unavailable ??=
        "Aucune dépense relevée autour de cette date. Finances lit tes comptes : une dépense se relie, elle ne se crée pas ici.";
    if (kind === "document") {
      if (ref.type === "message") unavailable ??= "SYLAS ne relève pas les fichiers des messageries : dépose-le dans Documents.";
      else if (!attachments.length) unavailable ??= "Ce mail n'a pas de PDF ni d'image à ranger.";
      else if (attachments.every((a) => a.status !== null)) unavailable ??= "Toutes les pièces jointes sont déjà rangées ou en cours.";
    }
    if (kind === "booking") {
      if (!draft.date) missing.push("le jour");
      missing.push("la sorte de réservation");
    }
    if (kind === "application" && !draft.dueOn) missing.push("la date de dépôt");
    if (kind === "sponsor" && draft.amountEur === null) missing.push("le montant espéré");
    if (kind === "contact" && !draft.person.email) missing.push("une adresse ou un numéro");
    return { kind, label: TRANSFORM_LABELS[kind], unavailable, existing: existing.filter((l) => l.kind === kind), missing };
  });
  return { source: ref, draft, options };
}

// ── Créer ───────────────────────────────────────────────────────────────

const isoDate = z.string().refine(isLocalDate, "date attendue au format AAAA-MM-JJ");
const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "heure attendue au format HH:MM");
const slug = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/);
const title = z.string().trim().min(1, "Donne un titre.").max(200);
const contextId = slug.nullable().default(null);
const euros = z.number().min(0).max(10_000_000).multipleOf(0.01).nullable().default(null);

export const transformValues = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("task"), title, dueOn: isoDate.nullable().default(null), contextId }),
  z.strictObject({
    kind: z.literal("event"),
    title,
    calendarId: z.uuid(),
    date: isoDate,
    time: clock.nullable().default(null),
    durationMinutes: z.number().int().min(5).max(1440).default(60),
    location: z.string().trim().max(500).nullable().default(null),
  }),
  z.strictObject({ kind: z.literal("note"), title, text: z.string().trim().max(5000), contextId }),
  z.strictObject({ kind: z.literal("expense"), transactionId: z.uuid() }),
  z.strictObject({ kind: z.literal("application"), title, contextId, filingOn: isoDate.nullable().default(null), requestedEur: euros }),
  z.strictObject({
    kind: z.literal("contact"),
    givenName: z.string().trim().max(100),
    familyName: z.string().trim().max(100),
    email: z.union([z.literal(""), z.email().max(320)]),
    organization: z.string().trim().max(200),
    /** Rien ne part vers iCloud sans cette case. */
    inICloud: z.boolean().default(false),
  }),
  z.strictObject({ kind: z.literal("document"), attachmentId: z.string().min(1).max(2000), title, category: z.enum(CATEGORY_IDS) }),
  z.strictObject({
    kind: z.literal("booking"),
    title,
    category: z.enum(TICKET_CATEGORIES),
    date: isoDate,
    time: clock.nullable().default(null),
    endsOn: isoDate.nullable().default(null),
    city: z.string().trim().max(160).nullable().default(null),
    price: euros,
    calendar: z.boolean().default(false),
  }),
  z.strictObject({
    kind: z.literal("sponsor"),
    name: z.string().trim().min(1, "Donne un nom.").max(120),
    contextId: slug,
    amountEur: euros,
    nextStep: z.string().trim().max(200).nullable().default(null),
    nextOn: isoDate.nullable().default(null),
  }),
]);
export const transformInput = z.strictObject({
  source: z.strictObject({ type: z.enum(["mail", "message"]), id: z.uuid() }),
  values: transformValues,
  /** « En créer un autre » : sinon, ce qui existe déjà est rendu tel quel. */
  another: z.boolean().default(false),
});
export type TransformResult = TransformLink & { created: boolean };

type Values = z.output<typeof transformValues>;
type Target = { itemId: string | null; fundingId?: string };

async function create(client: PoolClient, keys: Keyring, source: Source, v: Values, actor: Actor): Promise<Target> {
  switch (v.kind) {
    case "task":
      return { itemId: (await createTask(client, { title: v.title, dueOn: v.dueOn, contextId: v.contextId }, actor)).id };
    case "event":
      return {
        itemId: (
          await createLocalEvent(
            client,
            {
              calendarId: v.calendarId,
              title: v.title,
              location: v.location || null,
              allDay: !v.time,
              startDate: v.date,
              startTime: v.time,
              durationMinutes: v.time ? v.durationMinutes : null,
            },
            actor,
          )
        ).id,
      };
    case "note":
      return { itemId: await createNote(client, { title: v.title, body: textToDoc(v.text), contextId: v.contextId }, actor) };
    case "expense": {
      const expense = await client.query(
        `SELECT 1 FROM finance_transactions t JOIN items i ON i.id = t.item_id AND i.archived_at IS NULL WHERE t.item_id = $1 AND t.amount_cents < 0`,
        [v.transactionId],
      );
      if (!expense.rowCount) throw new AppError("NOT_FOUND", "Cette dépense n'existe plus.");
      return { itemId: v.transactionId };
    }
    case "application":
      return {
        itemId: (
          await createProject(client, { title: v.title, contextId: v.contextId, filingOn: v.filingOn, requestedEur: v.requestedEur }, actor)
        ).id,
      };
    case "contact":
      return {
        itemId: (
          await createPerson(
            client,
            {
              givenName: v.givenName || null,
              familyName: v.familyName || null,
              organization: v.organization || null,
              emails: v.email ? [{ label: "autre", value: v.email }] : [],
              inICloud: v.inICloud,
            },
            actor,
          )
        ).id,
      };
    case "document":
      if (!source.mail) throw new AppError("INVALID_INPUT", "Seule une pièce jointe d'un mail se range dans Documents.");
      await requestMailImport(
        client,
        keys,
        { mailItemId: source.ref.id, attachmentId: v.attachmentId, category: v.category, title: v.title },
        actor,
      );
      // Le document n'existe qu'une fois le fichier téléchargé ; son lien avec le mail est posé par Documents.
      return { itemId: null };
    case "booking": {
      if (source.mail)
        return {
          itemId: await fileBooking(
            client,
            keys,
            {
              mailItemId: source.ref.id,
              ticket: {
                title: v.title,
                category: v.category,
                city: v.city || null,
                startsOn: v.date,
                startsTime: v.time,
                endsOn: v.endsOn,
                price: v.price,
                currency: v.price === null ? null : "EUR",
              },
              calendar: v.calendar,
            },
            actor,
          ),
        };
      return {
        itemId: await createTicket(
          client,
          {
            title: v.title,
            category: v.category,
            city: v.city || null,
            startsOn: v.date,
            startsTime: v.time,
            endsOn: v.endsOn,
            price: v.price,
            currency: "EUR",
          },
          actor,
        ),
      };
    }
    case "sponsor":
      return {
        itemId: null,
        fundingId: await createFunding(
          client,
          {
            contextId: v.contextId,
            kind: "sponsor",
            name: v.name,
            amountEur: v.amountEur,
            stage: "opportunity",
            nextStep: v.nextStep || null,
            nextOn: v.nextOn,
          },
          actor,
        ),
      };
  }
}

/**
 * Créer l'élément confirmé par Alex, avec son lien retour, tout ou rien. Deux confirmations identiques, même en même
 * temps, n'en créent qu'un ; un élément du même genre déjà tiré de cette source est rendu, sauf demande explicite.
 */
export async function applyTransform(
  db: Queryable,
  keys: Keyring,
  input: z.input<typeof transformInput>,
  actor: Actor,
): Promise<TransformResult> {
  const { source: ref, values, another } = transformInput.parse(input);
  const fingerprint = sha256(JSON.stringify(values));
  return withTransaction(db, async (client) => {
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [`transform:${ref.type}:${ref.id}`]);
    const source = await loadSource(client, keys, ref);
    if (!(await isModuleEnabled(client, TRANSFORM_MODULE[values.kind])))
      throw new AppError("INVALID_INPUT", "Ce module est coupé dans les Réglages.");
    const before = (await existingLinks(client, source)).filter((l) => l.kind === values.kind);
    if (before.length && values.kind !== "document") {
      const same = (
        await client.query<{ target_item_id: string | null }>(
          `SELECT target_item_id FROM transformations WHERE ${ref.type === "mail" ? "mail_item_id" : "entry_id"} = $1 AND kind = $2 AND fingerprint = $3`,
          [ref.id, values.kind, fingerprint],
        )
      ).rows[0];
      const twin =
        same && (before.find((l) => l.href === `/elements/${same.target_item_id}`) ?? (values.kind === "sponsor" ? before[0] : undefined));
      if (twin) return { ...twin, created: false };
      if (!another) return { ...before[0]!, created: false };
    }
    const target = await create(client, keys, source, values, actor);
    // Une réservation ou un document tirés d'un mail portent déjà leur lien ; une dépense dit « Payé par ».
    if (source.mail && target.itemId && values.kind !== "booking")
      await linkItems(
        client,
        values.kind === "expense"
          ? { fromItemId: ref.id, toItemId: target.itemId, relation: "paid_by" }
          : { fromItemId: target.itemId, toItemId: ref.id, relation: "created_from" },
        actor,
      );
    await client.query(
      `INSERT INTO transformations (mail_item_id, thread_id, entry_id, kind, target_item_id, funding_id, fingerprint)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        ref.type === "mail" ? ref.id : null,
        source.threadId,
        ref.type === "message" ? ref.id : null,
        values.kind,
        target.itemId,
        target.fundingId ?? null,
        fingerprint,
      ],
    );
    await emitEvent(client, {
      type: "communication.transformed",
      actor,
      itemId: target.itemId ?? (ref.type === "mail" ? ref.id : null),
      payload: { from: ref.type, to: values.kind },
    });
    const label =
      values.kind === "contact"
        ? [values.givenName, values.familyName].filter(Boolean).join(" ") || values.organization || values.email
        : values.kind === "sponsor"
          ? values.name
          : values.kind === "expense"
            ? "Dépense reliée"
            : values.title;
    const href = target.itemId ? `/elements/${target.itemId}` : values.kind === "sponsor" ? `/projets/${values.contextId}` : "/documents";
    return { kind: values.kind, label, href, created: true };
  });
}

/** D'où vient un élément (lien retour) : un mail ou une plateforme, et le lien exact ; jamais le contenu. */
export async function sourcesOf(db: Queryable, itemId: string): Promise<{ label: string; at: Date | null; href: string; mail: boolean }[]> {
  const rows = (
    await db.query<{
      platform: string | null;
      mail_item_id: string | null;
      thread_id: string | null;
      entry_id: string | null;
      at: Date | null;
    }>(
      `SELECT a.platform, x.mail_item_id, x.thread_id, x.entry_id, coalesce(e.sent_at, m.received_at) AS at
         FROM transformations x
         LEFT JOIN mail_messages m ON m.item_id = x.mail_item_id
         LEFT JOIN message_threads t ON t.id = x.thread_id LEFT JOIN message_accounts a ON a.id = t.account_id
         LEFT JOIN message_entries e ON e.id = x.entry_id
        WHERE x.target_item_id = $1 ORDER BY x.created_at`,
      [itemId],
    )
  ).rows;
  return rows.map((r) =>
    r.mail_item_id
      ? { label: "un mail", at: r.at, href: `/mails/${r.mail_item_id}`, mail: true }
      : {
          label: `un message ${r.platform}`,
          at: r.at,
          href: `/messages?fil=${r.thread_id}${r.entry_id ? `#bulle-${r.entry_id}` : ""}`,
          mail: false,
        },
  );
}
