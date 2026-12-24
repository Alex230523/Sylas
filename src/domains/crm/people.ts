import { randomUUID } from "node:crypto";
import { z } from "zod";
import { AppError } from "../../lib/errors";
import { foreignKeyConstraint, withTransaction, type PoolClient, type Queryable } from "../../lib/db";
import { audit, type Actor } from "../../lib/audit/audit";
import { emitEvent } from "../../lib/events/events";
import { archiveExternalItem, archiveItem, createItem, updateItem, upsertExternalItem } from "../../lib/items/items";
import { localDate } from "../../lib/time";
import { writableAddressBookFor } from "./address-books";
import { matchName, nextBirthday, personDisplayName, personSummary } from "./format";
import { recordFieldHistory } from "./field-history";
import { syncMembership } from "./organizations";
import { syncCardPhoto } from "./photos";
import type { RemoteCard } from "./remote";
import { touchDueDates } from "./touch";
import {
  buildVCard,
  parseVCard,
  patchVCard,
  vcardFileName,
  type Birthday,
  type ContactPatch,
  type LabeledValue,
  type PostalAddress,
} from "./vcard";

/**
 * Personnes du CRM : copie locale des contacts iCloud et personnes propres à
 * SYLAS, changements faits dans SYLAS mis en boîte d'envoi (ADR 0023).
 *
 * Règles, les mêmes que pour l'agenda :
 * - un changement local est visible TOUT DE SUITE (état `pending_*`) ; le
 *   worker l'envoie ensuite à iCloud ;
 * - tant qu'un changement attend son envoi, la synchronisation ne remplace
 *   pas la fiche par la version du serveur (le conflit est réglé à l'envoi) ;
 * - ce qui est propre au CRM (étiquettes, importance, idées cadeaux, champs
 *   libres) ne touche jamais la vCard.
 */
export type SyncState = "local" | "synced" | "pending_create" | "pending_update" | "pending_delete";

export type CustomField = { label: string; value: string };

export type Person = {
  id: string;
  displayName: string;
  givenName: string | null;
  familyName: string | null;
  organization: string | null;
  organizationId: string | null;
  jobTitle: string | null;
  emails: LabeledValue[];
  phones: LabeledValue[];
  /** V7 C9 : adresses postales actuelles (ADR de la vCard), jamais d'historique ni de coordonnées. */
  addresses: PostalAddress[];
  birthday: Birthday | null;
  notes: string | null;
  tags: string[];
  important: boolean;
  keepInTouchDays: number | null;
  giftIdeas: string | null;
  customFields: CustomField[];
  /** Lot 20 : lien du profil LinkedIn (propre au CRM). */
  linkedinUrl: string | null;
  /** V7 08B : langues parlées, propres à SYLAS (jamais dans la vCard). */
  languages: string[];
  lastInteractionAt: Date | null;
  contextId: string | null;
  contextLabel: string | null;
  contextColor: string | null;
  /** « icloud » : fiche des contacts iCloud ; « local » : n'existe que dans SYLAS. */
  source: "icloud" | "local";
  syncState: SyncState;
  addressBookName: string | null;
  /** Les champs de la fiche (nom, adresses…) se modifient dans SYLAS. */
  editable: boolean;
  createdAt: Date;
};

type PersonRecord = {
  item_id: string;
  title: string;
  given_name: string | null;
  family_name: string | null;
  organization: string | null;
  organization_id: string | null;
  job_title: string | null;
  emails: LabeledValue[];
  phones: LabeledValue[];
  addresses: PostalAddress[];
  birthday_month: number | null;
  birthday_day: number | null;
  birth_year: number | null;
  notes: string | null;
  tags: string[];
  important: boolean;
  keep_in_touch_days: number | null;
  gift_ideas: string | null;
  custom_fields: CustomField[];
  linkedin_url: string | null;
  languages: string[];
  last_interaction_at: Date | null;
  context_id: string | null;
  context_label: string | null;
  context_color: string | null;
  address_book_id: string | null;
  sync_state: SyncState;
  address_book_name: string | null;
  book_usable: boolean | null;
  created_at: Date;
};

// La vCard (souvent 100 Ko avec la photo) n'est jamais lue par une liste.
const SELECT_PERSON = `
  SELECT p.item_id, i.title, p.given_name, p.family_name, p.organization, org.to_item_id AS organization_id, p.job_title,
         p.emails, p.phones, p.addresses, p.birthday_month, p.birthday_day, p.birth_year, p.notes, p.tags, p.important,
         p.keep_in_touch_days, p.gift_ideas, p.custom_fields, p.linkedin_url, p.languages, p.last_interaction_at,
         i.context_id, ctx.label AS context_label, ctx.color AS context_color,
         p.address_book_id, p.sync_state, ab.display_name AS address_book_name,
         (ab.writable AND ab.sync_enabled AND ab.removed_at IS NULL) AS book_usable, i.created_at
    FROM crm_people p
    JOIN items i ON i.id = p.item_id
    LEFT JOIN contexts ctx ON ctx.id = i.context_id
    LEFT JOIN crm_address_books ab ON ab.id = p.address_book_id
    LEFT JOIN LATERAL (
      SELECT l.to_item_id FROM item_links l WHERE l.from_item_id = p.item_id AND l.relation = 'member_of' ORDER BY l.created_at LIMIT 1
    ) org ON true`;

function toPerson(r: PersonRecord): Person {
  const icloud = r.address_book_id !== null && r.sync_state !== "local";
  return {
    id: r.item_id,
    displayName: r.title,
    givenName: r.given_name,
    familyName: r.family_name,
    organization: r.organization,
    organizationId: r.organization_id,
    jobTitle: r.job_title,
    emails: r.emails,
    phones: r.phones,
    addresses: r.addresses ?? [],
    birthday: r.birthday_month && r.birthday_day ? { month: r.birthday_month, day: r.birthday_day, year: r.birth_year } : null,
    notes: r.notes,
    tags: r.tags,
    important: r.important,
    keepInTouchDays: r.keep_in_touch_days,
    giftIdeas: r.gift_ideas,
    customFields: r.custom_fields,
    linkedinUrl: r.linkedin_url,
    languages: r.languages ?? [],
    lastInteractionAt: r.last_interaction_at,
    contextId: r.context_id,
    contextLabel: r.context_label,
    contextColor: r.context_color,
    source: icloud ? "icloud" : "local",
    syncState: r.sync_state,
    addressBookName: icloud ? r.address_book_name : null,
    editable: (!icloud || r.book_usable === true) && r.sync_state !== "pending_delete",
    createdAt: r.created_at,
  };
}

export async function getPerson(db: Queryable, id: string): Promise<Person | undefined> {
  if (!z.uuid().safeParse(id).success) return undefined;
  const row = (await db.query<PersonRecord>(`${SELECT_PERSON} WHERE p.item_id = $1 AND i.archived_at IS NULL`, [id])).rows[0];
  return row ? toPerson(row) : undefined;
}

// ── Index des adresses mail ───────────────────────────────────────────────

/** Remplace les adresses connues d'une personne (rattachement des mails et des invités). */
export async function setPersonEmails(client: PoolClient, personId: string, emails: LabeledValue[]): Promise<void> {
  const unique = [...new Set(emails.map((e) => e.value.trim().toLowerCase()).filter((e) => e.includes("@") && e.length <= 320))];
  await client.query(`DELETE FROM crm_emails WHERE person_item_id = $1`, [personId]);
  if (unique.length) {
    await client.query(`INSERT INTO crm_emails (email, person_item_id) SELECT unnest($2::text[]), $1 ON CONFLICT DO NOTHING`, [
      personId,
      unique,
    ]);
  }
}

const sameEmails = (a: LabeledValue[], b: LabeledValue[]) =>
  JSON.stringify([...new Set(a.map((e) => e.value.toLowerCase()))].sort()) ===
  JSON.stringify([...new Set(b.map((e) => e.value.toLowerCase()))].sort());

// ── Copie locale des fiches iCloud ────────────────────────────────────────

export type ApplyOutcome = "created" | "updated" | "unchanged" | "skipped";

/**
 * Range une fiche reçue d'iCloud (synchronisation) : élément + personne +
 * adresses + organisation. Idempotent. Les groupes d'iCloud sont ignorés.
 * Le contexte et tout ce qui est propre au CRM restent ceux de SYLAS.
 */
export async function applyRemoteCard(
  client: PoolClient,
  book: { id: string; connectorId: string },
  card: RemoteCard,
  actor: Actor,
): Promise<ApplyOutcome> {
  const fields = parseVCard(card.vcard);
  if (fields.isGroup) return "skipped";
  const existing = (
    await client.query<{
      item_id: string;
      vcard: string | null;
      etag: string | null;
      emails: LabeledValue[];
      phones: LabeledValue[];
      addresses: PostalAddress[];
      addresses_read: boolean;
      organization: string | null;
      job_title: string | null;
      archived: boolean;
      context_id: string | null;
      merged_into: string | null;
    }>(
      `SELECT p.item_id, p.vcard, p.etag, p.emails, p.phones, p.addresses, p.addresses_read, p.organization, p.job_title,
              i.archived_at IS NOT NULL AS archived, i.context_id, p.merged_into
         FROM crm_people p JOIN items i ON i.id = p.item_id
        WHERE p.address_book_id = $1 AND p.href = $2 FOR UPDATE OF p`,
      [book.id, card.href],
    )
  ).rows[0];
  if (existing?.merged_into) {
    // Plan unique 35 : fiche fusionnée dans une autre, dont Alex a gardé la carte dans iCloud. On note sa
    // dernière version (pour une annulation) sans la faire revenir dans les contacts.
    await client.query(`UPDATE crm_people SET vcard = $2, etag = $3, sync_state = 'synced' WHERE item_id = $1`, [
      existing.item_id,
      card.vcard,
      card.etag,
    ]);
    return "skipped";
  }
  if (existing && existing.vcard === card.vcard && existing.etag === card.etag) {
    // Rien de nouveau ; un changement local annulé par un conflit revient à « synchronisé ».
    await client.query(`UPDATE crm_people SET sync_state = 'synced' WHERE item_id = $1 AND sync_state <> 'synced'`, [existing.item_id]);
    return "unchanged";
  }
  const { item, outcome } = await upsertExternalItem(
    client,
    {
      kind: "person",
      title: fields.displayName.slice(0, 500),
      summary: personSummary(fields.jobTitle, fields.organization),
      contextId: existing?.context_id ?? null,
      source: book.connectorId,
      externalId: card.href,
    },
    actor,
  );
  const values = [
    item.id,
    fields.givenName?.slice(0, 200) ?? null,
    fields.familyName?.slice(0, 200) ?? null,
    fields.organization?.slice(0, 200) ?? null,
    fields.jobTitle?.slice(0, 200) ?? null,
    JSON.stringify(fields.emails.slice(0, 50)),
    JSON.stringify(fields.phones.slice(0, 50)),
    fields.birthday?.month ?? null,
    fields.birthday?.day ?? null,
    fields.birthday?.year ?? null,
    fields.notes?.slice(0, 5000) ?? null,
    book.id,
    card.href,
    fields.uid,
    card.etag,
    card.vcard,
  ];
  const row = (await client.query<{ item_id: string }>(`SELECT item_id FROM crm_people WHERE item_id = $1`, [item.id])).rows[0];
  if (!row) {
    await client.query(
      `INSERT INTO crm_people (item_id, given_name, family_name, organization, job_title, emails, phones, birthday_month, birthday_day,
                               birth_year, notes, address_book_id, href, uid, etag, vcard, sync_state)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, 'synced')`,
      values,
    );
  } else {
    await client.query(
      `UPDATE crm_people SET given_name = $2, family_name = $3, organization = $4, job_title = $5, emails = $6, phones = $7,
              birthday_month = $8, birthday_day = $9, birth_year = $10, notes = $11, address_book_id = $12, href = $13, uid = $14,
              etag = $15, vcard = $16, sync_state = 'synced',
              interactions_indexed_at = CASE WHEN emails = $6::jsonb THEN interactions_indexed_at ELSE NULL END
        WHERE item_id = $1`,
      values,
    );
  }
  await client.query(`UPDATE crm_people SET addresses = $2, addresses_read = true WHERE item_id = $1`, [
    item.id,
    JSON.stringify(fields.addresses.slice(0, 20)),
  ]);
  await syncCardPhoto(client, item.id, card.vcard, existing?.vcard ?? null);
  if (existing && !existing.archived)
    await recordFieldHistory(
      client,
      item.id,
      { ...existing, jobTitle: existing.job_title, addresses: existing.addresses_read ? existing.addresses : [] },
      {
        organization: fields.organization?.slice(0, 200) ?? null,
        jobTitle: fields.jobTitle?.slice(0, 200) ?? null,
        emails: fields.emails.slice(0, 50),
        phones: fields.phones.slice(0, 50),
        addresses: fields.addresses.slice(0, 20),
      },
      "icloud",
    );
  if (!existing || !sameEmails(existing.emails, fields.emails)) await setPersonEmails(client, item.id, fields.emails);
  if (!existing || (existing.organization ?? null) !== (fields.organization ?? null)) {
    await syncMembership(client, item.id, fields.organization, actor);
  }
  return outcome === "unchanged" ? "updated" : outcome;
}

/**
 * V7 C9 : les fiches relevées avant l'arrivée des adresses gardent leur vCard ; on y relit les adresses une fois,
 * sans rien envoyer à iCloud. Une fiche où Alex a déjà saisi des adresses n'est pas touchée.
 */
export async function readStoredAddresses(client: Queryable, limit = 500): Promise<number> {
  const rows = await client.query<{ item_id: string; vcard: string }>(
    `SELECT item_id, vcard FROM crm_people WHERE NOT addresses_read AND vcard IS NOT NULL LIMIT $1`,
    [limit],
  );
  let read = 0;
  for (const row of rows.rows) {
    let addresses: PostalAddress[] = [];
    try {
      addresses = parseVCard(row.vcard).addresses.slice(0, 20);
    } catch {
      addresses = [];
    }
    const done = await client.query(
      `UPDATE crm_people SET addresses = CASE WHEN addresses = '[]'::jsonb THEN $2::jsonb ELSE addresses END, addresses_read = true
        WHERE item_id = $1`,
      [row.item_id, JSON.stringify(addresses)],
    );
    if (addresses.length && done.rowCount) read += 1;
  }
  return read;
}

/**
 * La fiche n'existe plus chez iCloud (ou sa suppression demandée dans SYLAS
 * est faite) : la personne est archivée. Ce qui est propre au CRM reste dans
 * sa ligne (rien n'est effacé), détachée d'iCloud.
 */
export async function removeLocalCopy(client: PoolClient, itemId: string, actor: Actor): Promise<void> {
  await archiveExternalItem(client, itemId, actor);
  await client.query(
    `UPDATE crm_people SET sync_state = 'local', address_book_id = NULL, href = NULL, uid = NULL, etag = NULL, vcard = NULL
      WHERE item_id = $1`,
    [itemId],
  );
}

// ── Changements faits dans SYLAS ──────────────────────────────────────────

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => v || null);

const labelSchema = z
  .string()
  .trim()
  .max(40)
  .nullish()
  .transform((v) => v || null);

const emailEntrySchema = z.object({ label: labelSchema, value: z.email().max(320) });

/** Une adresse doit dire au moins une ville, un code postal ou une rue : un pays seul ne sert à rien. */
const addressEntrySchema = z
  .object({
    label: labelSchema,
    street: optionalText(300),
    postalCode: optionalText(20),
    city: optionalText(160),
    region: optionalText(160),
    country: optionalText(160),
    countryCode: z
      .string()
      .regex(/^[A-Z]{2}$/)
      .nullish()
      .transform((v) => v ?? null),
  })
  .refine((a) => a.street || a.city || a.postalCode, "une adresse indique au moins une rue, une ville ou un code postal");
const phoneEntrySchema = z.object({
  label: labelSchema,
  value: z
    .string()
    .trim()
    .min(3)
    .max(40)
    .regex(/^[+\d][\d\s().\-/]*$/, "numéro attendu : chiffres, espaces, +, tirets"),
});

export const birthdaySchema = z
  .object({
    month: z.number().int().min(1).max(12),
    day: z.number().int().min(1).max(31),
    year: z.number().int().min(1850).max(2200).nullish(),
  })
  .refine((b) => b.day <= new Date(Date.UTC(b.year ?? 2000, b.month, 0)).getUTCDate(), "cette date n'existe pas")
  .transform((b) => ({ month: b.month, day: b.day, year: b.year ?? null }));

const tagSchema = z
  .string()
  .trim()
  .min(1)
  .max(40)
  .transform((t) => t.toLowerCase());

const customFieldSchema = z.object({ label: z.string().trim().min(1).max(60), value: z.string().trim().min(1).max(500) });

const contextIdSchema = z
  .string()
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/)
  .nullish();

const personFieldsSchema = z.object({
  givenName: optionalText(200),
  familyName: optionalText(200),
  organization: optionalText(200),
  jobTitle: optionalText(200),
  emails: z.array(emailEntrySchema).max(20),
  phones: z.array(phoneEntrySchema).max(20),
  addresses: z.array(addressEntrySchema).max(20),
  birthday: birthdaySchema.nullish(),
  notes: optionalText(5000),
  tags: z.array(tagSchema).max(30),
  important: z.boolean(),
  keepInTouchDays: z.number().int().min(7).max(730).nullish(),
  giftIdeas: optionalText(2000),
  customFields: z.array(customFieldSchema).max(30),
  /** Propres à SYLAS : jamais écrites dans la vCard ni envoyées vers iCloud. */
  languages: z.array(z.string().trim().min(2).max(40)).max(10),
  contextId: contextIdSchema,
});

export const personInputSchema = personFieldsSchema
  .partial()
  .extend({
    /** Créer aussi la fiche dans les contacts iCloud (si un carnet modifiable existe). */
    inICloud: z.boolean().default(true),
    addressBookId: z.uuid().nullish(),
  })
  .refine(
    (p) => p.givenName || p.familyName || p.organization || p.emails?.length,
    "indique au moins un nom, une organisation ou une adresse",
  );

export const personPatchSchema = personFieldsSchema.partial().refine((p) => Object.keys(p).length > 0, "rien à modifier");

type OutboxTarget = { item_id: string; connector_id: string; remote_url: string; href: string; etag: string | null };

/** Met un changement en boîte d'envoi ; plusieurs modifications avant l'envoi n'en font qu'une. */
export async function queueChange(
  client: PoolClient,
  target: OutboxTarget,
  operation: "create" | "update" | "delete",
  vcard: string | null,
  actor: Actor,
) {
  const pending = (
    await client.query<{ id: string; operation: "create" | "update" | "delete" }>(
      `SELECT id::text, operation FROM crm_contact_outbox WHERE person_item_id = $1 AND status = 'pending' FOR UPDATE`,
      [target.item_id],
    )
  ).rows[0];
  if (!pending) {
    await client.query(
      `INSERT INTO crm_contact_outbox (person_item_id, connector_id, operation, address_book_url, href, vcard, base_etag)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [target.item_id, target.connector_id, operation, target.remote_url, target.href, vcard, target.etag],
    );
  } else if (pending.operation === "delete") {
    throw new AppError("CONFLICT", "la suppression de ce contact est déjà en cours d'envoi");
  } else {
    // create + update = create (nouveau contenu) ; update + update = update ; update + delete = delete.
    const merged = pending.operation === "create" ? "create" : operation;
    await client.query(
      `UPDATE crm_contact_outbox SET operation = $2, vcard = $3, attempts = 0, next_attempt_at = now(), last_error = NULL WHERE id = $1`,
      [pending.id, merged, merged === "delete" ? null : vcard],
    );
  }
  await emitEvent(client, { type: "crm.contact_change_queued", actor, itemId: target.item_id, payload: { operation } });
}

type LockedPerson = {
  item_id: string;
  given_name: string | null;
  family_name: string | null;
  organization: string | null;
  job_title: string | null;
  emails: LabeledValue[];
  phones: LabeledValue[];
  addresses: PostalAddress[];
  birthday_month: number | null;
  birthday_day: number | null;
  birth_year: number | null;
  notes: string | null;
  tags: string[];
  important: boolean;
  keep_in_touch_days: number | null;
  gift_ideas: string | null;
  custom_fields: CustomField[];
  languages: string[];
  context_id: string | null;
  sync_state: SyncState;
  href: string | null;
  etag: string | null;
  vcard: string | null;
  connector_id: string | null;
  remote_url: string | null;
  book_usable: boolean | null;
};

async function lockPerson(client: PoolClient, id: string): Promise<LockedPerson> {
  if (!z.uuid().safeParse(id).success) throw new AppError("NOT_FOUND");
  const row = (
    await client.query<LockedPerson>(
      `SELECT p.item_id, p.given_name, p.family_name, p.organization, p.job_title, p.emails, p.phones, p.addresses, p.birthday_month, p.birthday_day,
              p.birth_year, p.notes, p.tags, p.important, p.keep_in_touch_days, p.gift_ideas, p.custom_fields, p.languages, i.context_id,
              p.sync_state, p.href, p.etag, p.vcard, ab.connector_id, ab.remote_url,
              (ab.writable AND ab.sync_enabled AND ab.removed_at IS NULL) AS book_usable
         FROM crm_people p
         JOIN items i ON i.id = p.item_id
         LEFT JOIN crm_address_books ab ON ab.id = p.address_book_id
        WHERE p.item_id = $1 AND i.archived_at IS NULL
        FOR UPDATE OF p`,
      [id],
    )
  ).rows[0];
  if (!row) throw new AppError("NOT_FOUND");
  if (row.sync_state === "pending_delete") throw new AppError("CONFLICT", "la suppression de ce contact est déjà en cours d'envoi");
  return row;
}

const isICloud = (p: { sync_state: SyncState; connector_id: string | null }) => p.sync_state !== "local" && p.connector_id !== null;

export async function createPerson(
  db: Queryable,
  input: z.input<typeof personInputSchema>,
  actor: Actor,
  now = new Date(),
): Promise<Person> {
  const data = personInputSchema.parse(input);
  const emails = data.emails ?? [];
  const displayName = personDisplayName({ ...data, emails });
  try {
    return await withTransaction(db, async (client) => {
      const book = data.inICloud ? await writableAddressBookFor(client, data.addressBookId) : null;
      const common = {
        kind: "person" as const,
        title: displayName,
        summary: personSummary(data.jobTitle ?? null, data.organization ?? null),
        contextId: data.contextId ?? null,
      };
      let itemId: string;
      const crmValues = [
        data.givenName ?? null,
        data.familyName ?? null,
        data.organization ?? null,
        data.jobTitle ?? null,
        JSON.stringify(emails),
        JSON.stringify(data.phones ?? []),
        data.birthday?.month ?? null,
        data.birthday?.day ?? null,
        data.birthday?.year ?? null,
        data.notes ?? null,
        [...new Set(data.tags ?? [])],
        data.important ?? false,
        data.keepInTouchDays ?? null,
        data.giftIdeas ?? null,
        JSON.stringify(data.customFields ?? []),
      ];
      if (book) {
        const uid = randomUUID().toUpperCase();
        const href = new URL(vcardFileName(uid), book.remoteUrl).href;
        const vcard = buildVCard(uid, { ...data, emails, phones: data.phones ?? [], addresses: data.addresses ?? [] }, now);
        itemId = (await createItem(client, { ...common, source: book.connectorId, externalId: href }, actor)).id;
        await client.query(
          `INSERT INTO crm_people (item_id, given_name, family_name, organization, job_title, emails, phones, birthday_month, birthday_day,
                                   birth_year, notes, tags, important, keep_in_touch_days, gift_ideas, custom_fields,
                                   address_book_id, href, uid, etag, vcard, sync_state)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, NULL, $20, 'pending_create')`,
          [itemId, ...crmValues, book.id, href, uid, vcard],
        );
        await queueChange(
          client,
          { item_id: itemId, connector_id: book.connectorId, remote_url: book.remoteUrl, href, etag: null },
          "create",
          vcard,
          actor,
        );
      } else {
        itemId = (await createItem(client, common, actor)).id;
        await client.query(
          `INSERT INTO crm_people (item_id, given_name, family_name, organization, job_title, emails, phones, birthday_month, birthday_day,
                                   birth_year, notes, tags, important, keep_in_touch_days, gift_ideas, custom_fields, sync_state)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, 'local')`,
          [itemId, ...crmValues],
        );
      }
      await setPersonEmails(client, itemId, emails);
      if (data.addresses?.length)
        await client.query(`UPDATE crm_people SET addresses = $2 WHERE item_id = $1`, [itemId, JSON.stringify(data.addresses)]);
      if (data.organization) await syncMembership(client, itemId, data.organization, actor);
      if (data.languages?.length)
        await client.query(`UPDATE crm_people SET languages = $2 WHERE item_id = $1`, [itemId, [...new Set(data.languages)]]);
      return (await getPerson(client, itemId))!;
    });
  } catch (error) {
    if (foreignKeyConstraint(error)) throw new AppError("INVALID_INPUT", "contexte introuvable");
    throw error;
  }
}

const SYNCED_FIELDS = [
  "givenName",
  "familyName",
  "organization",
  "jobTitle",
  "emails",
  "phones",
  "addresses",
  "birthday",
  "notes",
] as const;

export async function updatePerson(
  db: Queryable,
  id: string,
  patch: z.input<typeof personPatchSchema>,
  actor: Actor,
  now = new Date(),
  /** `history: false` : l'appelant tient lui-même l'historique (file « À compléter », fusion, annulation). */
  options: { history?: boolean } = {},
): Promise<Person> {
  const data = personPatchSchema.parse(patch);
  try {
    return await withTransaction(db, async (client) => {
      const current = await lockPerson(client, id);
      const currentBirthday: Birthday | null =
        current.birthday_month && current.birthday_day
          ? { month: current.birthday_month, day: current.birthday_day, year: current.birth_year }
          : null;
      const before = {
        givenName: current.given_name,
        familyName: current.family_name,
        organization: current.organization,
        jobTitle: current.job_title,
        emails: current.emails,
        phones: current.phones,
        addresses: current.addresses ?? [],
        birthday: currentBirthday,
        notes: current.notes,
      };
      const synced: ContactPatch = {};
      const changed: string[] = [];
      for (const key of SYNCED_FIELDS) {
        const next = data[key];
        if (next === undefined) continue;
        const value = next ?? null;
        if (JSON.stringify(value) !== JSON.stringify(before[key] ?? null)) {
          (synced as Record<string, unknown>)[key] = value;
          changed.push(key);
        }
      }
      const after = { ...before, ...synced } as typeof before;
      if (changed.length && isICloud(current)) {
        if (!current.book_usable) throw new AppError("FORBIDDEN", "ce carnet de contacts est en lecture seule ou n'est plus synchronisé");
        const vcard = patchVCard(current.vcard!, synced, now);
        const nextState = current.sync_state === "pending_create" ? "pending_create" : "pending_update";
        await client.query(`UPDATE crm_people SET vcard = $2, sync_state = $3 WHERE item_id = $1`, [id, vcard, nextState]);
        await queueChange(
          client,
          { item_id: id, connector_id: current.connector_id!, remote_url: current.remote_url!, href: current.href!, etag: current.etag },
          current.sync_state === "pending_create" ? "create" : "update",
          vcard,
          actor,
        );
      }

      const crm = {
        tags: data.tags === undefined ? current.tags : [...new Set(data.tags)],
        important: data.important ?? current.important,
        keepInTouchDays: data.keepInTouchDays === undefined ? current.keep_in_touch_days : (data.keepInTouchDays ?? null),
        giftIdeas: data.giftIdeas === undefined ? current.gift_ideas : data.giftIdeas,
        customFields: data.customFields ?? current.custom_fields,
        languages: data.languages === undefined ? current.languages : [...new Set(data.languages)],
      };
      if (JSON.stringify(crm.tags) !== JSON.stringify(current.tags)) changed.push("tags");
      if (crm.important !== current.important) changed.push("important");
      if (crm.keepInTouchDays !== current.keep_in_touch_days) changed.push("keepInTouchDays");
      if (crm.giftIdeas !== current.gift_ideas) changed.push("giftIdeas");
      if (JSON.stringify(crm.customFields) !== JSON.stringify(current.custom_fields)) changed.push("customFields");
      if (JSON.stringify(crm.languages) !== JSON.stringify(current.languages)) {
        changed.push("languages");
        await client.query(`UPDATE crm_people SET languages = $2 WHERE item_id = $1`, [id, crm.languages]);
      }

      await client.query(
        `UPDATE crm_people SET given_name = $2, family_name = $3, organization = $4, job_title = $5, emails = $6, phones = $7,
                birthday_month = $8, birthday_day = $9, birth_year = $10, notes = $11, tags = $12, important = $13,
                keep_in_touch_days = $14, gift_ideas = $15, custom_fields = $16,
                interactions_indexed_at = CASE WHEN $17 THEN NULL ELSE interactions_indexed_at END
          WHERE item_id = $1`,
        [
          id,
          after.givenName,
          after.familyName,
          after.organization,
          after.jobTitle,
          JSON.stringify(after.emails),
          JSON.stringify(after.phones),
          after.birthday?.month ?? null,
          after.birthday?.day ?? null,
          after.birthday?.year ?? null,
          after.notes,
          crm.tags,
          crm.important,
          crm.keepInTouchDays,
          crm.giftIdeas,
          JSON.stringify(crm.customFields),
          changed.includes("emails"),
        ],
      );
      const itemFields = await updateItem(
        client,
        id,
        {
          title: personDisplayName({ ...after, emails: after.emails }),
          summary: personSummary(after.jobTitle, after.organization),
          contextId: data.contextId === undefined ? undefined : (data.contextId ?? null),
        },
        actor,
        { emit: false },
      );
      if (options.history !== false) await recordFieldHistory(client, id, before, after, "manual");
      if (changed.includes("emails")) await setPersonEmails(client, id, after.emails);
      if (changed.includes("addresses"))
        await client.query(`UPDATE crm_people SET addresses = $2 WHERE item_id = $1`, [id, JSON.stringify(after.addresses)]);
      if (changed.includes("organization")) await syncMembership(client, id, after.organization, actor);
      const fields = [...new Set([...itemFields, ...changed])];
      if (fields.length) {
        await client.query(`UPDATE items SET updated_at = now() WHERE id = $1`, [id]);
        await emitEvent(client, { type: "item.updated", actor, itemId: id, payload: { fields } });
      }
      return (await getPerson(client, id))!;
    });
  } catch (error) {
    if (foreignKeyConstraint(error)) throw new AppError("INVALID_INPUT", "contexte introuvable");
    throw error;
  }
}

/**
 * Supprime une personne : tout de suite dans SYLAS, puis dans les contacts
 * iCloud pour une fiche d'iCloud (choix d'Alex : dans les deux sens).
 * La ligne du CRM reste, archivée (notes et historique ne sont pas effacés).
 */
export async function deletePerson(
  db: Queryable,
  id: string,
  actor: Actor,
  meta: { ipAddress?: string | null; userAgent?: string | null } = {},
): Promise<void> {
  await withTransaction(db, async (client) => {
    const current = await lockPerson(client, id);
    if (!isICloud(current)) {
      await archiveItem(client, id, actor);
    } else if (current.sync_state === "pending_create") {
      // Jamais envoyée : on l'oublie simplement, rien à supprimer chez iCloud.
      await client.query(`DELETE FROM crm_contact_outbox WHERE person_item_id = $1 AND status = 'pending'`, [id]);
      await removeLocalCopy(client, id, actor);
    } else {
      if (!current.book_usable) throw new AppError("FORBIDDEN", "ce carnet de contacts est en lecture seule ou n'est plus synchronisé");
      await client.query(`UPDATE crm_people SET sync_state = 'pending_delete' WHERE item_id = $1`, [id]);
      await queueChange(
        client,
        { item_id: id, connector_id: current.connector_id!, remote_url: current.remote_url!, href: current.href!, etag: current.etag },
        "delete",
        null,
        actor,
      );
    }
    await audit(client, { actor, action: "crm.person_deleted", target: id, details: { icloud: isICloud(current) }, ...meta });
  });
}

// ── Listes et filtres ─────────────────────────────────────────────────────

export const peopleFilterSchema = z.object({
  q: z.string().trim().max(100).optional(),
  tag: z.string().trim().max(40).optional(),
  contextId: z.string().max(60).optional(),
  organizationId: z.uuid().optional(),
  important: z.boolean().optional(),
  source: z.enum(["icloud", "local"]).optional(),
  /** Anniversaire dans les N prochains jours. */
  birthdayWithinDays: z.number().int().min(0).max(366).optional(),
  /** Aucun échange depuis N jours (ou jamais). */
  noNewsSinceDays: z.number().int().min(1).max(3650).optional(),
  /** Personnes « à suivre » dont le délai de relance est dépassé. */
  dueForContact: z.boolean().optional(),
  sort: z.enum(["name", "recent", "birthday"]).default("name"),
  limit: z.number().int().min(1).max(1000).default(300),
});
export type PeopleFilter = z.input<typeof peopleFilterSchema>;

export type PersonListEntry = Person & {
  nextBirthday: { date: string; inDays: number; age: number | null } | null;
  contactDueOn: string | null;
};

function likePattern(q: string): string {
  return `%${matchName(q).replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

export async function listPeople(db: Queryable, filter: PeopleFilter = {}, now = new Date()): Promise<PersonListEntry[]> {
  const f = peopleFilterSchema.parse(filter);
  const today = localDate(now);
  const rows = await db.query<PersonRecord>(
    `${SELECT_PERSON}
      WHERE i.archived_at IS NULL
        AND ($1::text IS NULL OR f_unaccent(lower(i.title)) LIKE $1 OR f_unaccent(lower(coalesce(p.organization, ''))) LIKE $1
             OR EXISTS (SELECT 1 FROM crm_emails e WHERE e.person_item_id = p.item_id AND e.email LIKE $1))
        AND ($2::text IS NULL OR $2 = ANY(p.tags))
        AND ($3::text IS NULL OR i.context_id = $3)
        AND ($4::uuid IS NULL OR EXISTS (SELECT 1 FROM item_links l WHERE l.from_item_id = p.item_id AND l.relation = 'member_of' AND l.to_item_id = $4))
        AND ($5::boolean IS NULL OR p.important = $5)
        AND ($6::text IS NULL OR ($6 = 'local') = (p.address_book_id IS NULL OR p.sync_state = 'local'))
        AND ($7::integer IS NULL OR p.last_interaction_at IS NULL OR p.last_interaction_at < now() - make_interval(days => $7))
      ORDER BY lower(i.title)
      LIMIT 5000`,
    [
      f.q ? likePattern(f.q) : null,
      f.tag?.toLowerCase() ?? null,
      f.contextId ?? null,
      f.organizationId ?? null,
      f.important ?? null,
      f.source ?? null,
      f.noNewsSinceDays ?? null,
    ],
  );
  const due = await touchDueDates(db, now);
  let people: PersonListEntry[] = rows.rows.map((r) => {
    const person = toPerson(r);
    return {
      ...person,
      nextBirthday: person.birthday ? nextBirthday(person.birthday, today) : null,
      contactDueOn: due.get(person.id) ?? null,
    };
  });
  if (f.birthdayWithinDays !== undefined) people = people.filter((p) => p.nextBirthday && p.nextBirthday.inDays <= f.birthdayWithinDays!);
  if (f.dueForContact) people = people.filter((p) => p.contactDueOn !== null && p.contactDueOn <= today);
  if (f.sort === "birthday") people.sort((a, b) => (a.nextBirthday?.inDays ?? 999) - (b.nextBirthday?.inDays ?? 999));
  if (f.sort === "recent") people.sort((a, b) => (b.lastInteractionAt?.getTime() ?? 0) - (a.lastInteractionAt?.getTime() ?? 0));
  return people.slice(0, f.limit);
}

/** Étiquettes utilisées (filtres de la liste), avec leur nombre de personnes. */
export async function listTags(db: Queryable): Promise<{ tag: string; count: number }[]> {
  const rows = await db.query<{ tag: string; count: number }>(
    `SELECT t AS tag, count(*)::int AS count
       FROM crm_people p JOIN items i ON i.id = p.item_id, unnest(p.tags) t
      WHERE i.archived_at IS NULL
      GROUP BY t ORDER BY t`,
  );
  return rows.rows;
}

/** Personnes connues sous ces adresses (mail, invité d'agenda), hors archivées. */
export async function peopleByEmails(db: Queryable, emails: string[]): Promise<Map<string, string[]>> {
  const unique = [...new Set(emails.map((e) => e.trim().toLowerCase()).filter(Boolean))];
  const out = new Map<string, string[]>();
  if (!unique.length) return out;
  const rows = await db.query<{ email: string; person_item_id: string }>(
    `SELECT e.email, e.person_item_id FROM crm_emails e JOIN items i ON i.id = e.person_item_id
      WHERE e.email = ANY($1::text[]) AND i.archived_at IS NULL`,
    [unique],
  );
  for (const r of rows.rows) out.set(r.email, [...(out.get(r.email) ?? []), r.person_item_id]);
  return out;
}

/** Personnes reliées à la main à ces éléments (événement, tâche…), par un lien « Concerne » ou « Lié à ». */
export async function peopleLinkedTo(db: Queryable, itemIds: string[]): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  if (!itemIds.length) return out;
  const rows = await db.query<{ item_id: string; person_id: string }>(
    `SELECT CASE WHEN l.from_item_id = ANY($1::uuid[]) THEN l.from_item_id ELSE l.to_item_id END AS item_id, p.item_id AS person_id
       FROM item_links l
       JOIN crm_people p ON p.item_id = CASE WHEN l.from_item_id = ANY($1::uuid[]) THEN l.to_item_id ELSE l.from_item_id END
       JOIN items i ON i.id = p.item_id AND i.archived_at IS NULL
      WHERE (l.from_item_id = ANY($1::uuid[]) OR l.to_item_id = ANY($1::uuid[])) AND l.relation IN ('involves', 'related')`,
    [itemIds],
  );
  for (const r of rows.rows) out.set(r.item_id, [...(out.get(r.item_id) ?? []), r.person_id]);
  return out;
}
