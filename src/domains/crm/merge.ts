import { SINGLE_FIELDS } from "./person-fields";
import { z } from "zod";
import { audit, type Actor } from "../../lib/audit/audit";
import { withTransaction, type PoolClient, type Queryable } from "../../lib/db";
import { AppError } from "../../lib/errors";
import { emitEvent } from "../../lib/events/events";
import { localDate, addDays } from "../../lib/time";
import {
  CHOICE_FIELDS,
  TEXT_FIELDS,
  duplicatePairs,
  mergeFields,
  sameFields,
  type DuplicatePair,
  type MergeableFields,
  type MergeChoices,
} from "./dedupe";
import { getPerson, queueChange, setPersonEmails, updatePerson, type Person } from "./people";
import type { LabeledValue, PostalAddress } from "./vcard";

/**
 * Plan unique 35 : doublons et fusion avec accord.
 *
 * - Rien n'est fusionné ni supprimé sans qu'Alex le demande ; supprimer AUSSI la fiche en double dans
 *   iCloud est un second accord, à part (par défaut, elle reste chez iCloud et SYLAS l'écarte).
 * - Toute la partie locale d'une fusion tient en une transaction : une interruption ne laisse jamais
 *   une fusion à moitié faite. Ce qui part vers iCloud passe par la boîte d'envoi (essais, conflits
 *   d'ETag : la version d'iCloud gagne et Alex est prévenu).
 * - Les liens, échanges, relations, prêts, financements et messages de la fiche fusionnée passent sur la
 *   fiche gardée ; sa vCard, ses notes et ses liens d'origine restent dans sa ligne archivée et dans
 *   l'instantané de la fusion : une fusion s'annule.
 */

type Meta = { ipAddress?: string | null; userAgent?: string | null };

// ── Doublons à examiner ────────────────────────────────────────────────────

export type DuplicateCandidate = DuplicatePair & { people: [Person, Person] };

/** Les paires encore à examiner (sans celles qu'Alex a ignorées ou reportées). */
/** Les paires encore à examiner, sans ouvrir les fiches (la file « À compléter » les reprend telles quelles). */
export async function duplicatePairsToReview(db: Queryable, today: string): Promise<DuplicatePair[]> {
  const rows = await db.query<{
    item_id: string;
    title: string;
    given_name: string | null;
    family_name: string | null;
    organization: string | null;
    emails: LabeledValue[];
    phones: LabeledValue[];
    birthday_month: number | null;
    birthday_day: number | null;
    birth_year: number | null;
  }>(
    `SELECT p.item_id, i.title, p.given_name, p.family_name, p.organization, p.emails, p.phones, p.birthday_month, p.birthday_day, p.birth_year
       FROM crm_people p JOIN items i ON i.id = p.item_id
      WHERE i.archived_at IS NULL AND p.merged_into IS NULL AND p.sync_state <> 'pending_delete'`,
  );
  const decided = await db.query<{ person_a: string; person_b: string }>(
    `SELECT person_a, person_b FROM crm_duplicate_decisions WHERE decision = 'ignored' OR until > $1::date`,
    [today],
  );
  const skip = new Set(decided.rows.map((d) => `${d.person_a}|${d.person_b}`));
  return duplicatePairs(
    rows.rows.map((r) => ({
      id: r.item_id,
      displayName: r.title,
      givenName: r.given_name,
      familyName: r.family_name,
      organization: r.organization,
      emails: r.emails,
      phones: r.phones,
      birthday: r.birthday_month && r.birthday_day ? { month: r.birthday_month, day: r.birthday_day, year: r.birth_year } : null,
    })),
  ).filter((p) => !skip.has(`${p.a}|${p.b}`));
}

export async function countDuplicateCandidates(db: Queryable, today = localDate()): Promise<number> {
  return (await duplicatePairsToReview(db, today)).length;
}

export async function listDuplicateCandidates(db: Queryable, today = localDate(), limit = 100): Promise<DuplicateCandidate[]> {
  const out: DuplicateCandidate[] = [];
  for (const pair of (await duplicatePairsToReview(db, today)).slice(0, limit)) {
    const [a, b] = await Promise.all([getPerson(db, pair.a), getPerson(db, pair.b)]);
    if (a && b) out.push({ ...pair, people: [a, b] });
  }
  return out;
}

/** La paire telle qu'elle apparaît dans la liste (ses indices), même si elle a été ignorée ou reportée. */
export async function duplicatePair(db: Queryable, a: string, b: string): Promise<DuplicatePair | null> {
  const [x, y] = await Promise.all([getPerson(db, a), getPerson(db, b)]);
  if (!x || !y || x.id === y.id) return null;
  const pairs = duplicatePairs(
    [x, y].map((p) => ({
      id: p.id,
      displayName: p.displayName,
      givenName: p.givenName,
      familyName: p.familyName,
      organization: p.organization,
      emails: p.emails,
      phones: p.phones,
      birthday: p.birthday,
    })),
  );
  const [first, second] = a < b ? [a, b] : [b, a];
  return pairs[0] ?? { a: first, b: second, hints: [], strength: "check" };
}

export const duplicateDecisionSchema = z.strictObject({
  a: z.uuid(),
  b: z.uuid(),
  decision: z.enum(["ignored", "postponed", "reset"]),
});

/** Ignorer une paire (jamais reproposée), la reporter de 30 jours, ou revenir sur ce choix. */
export async function decideDuplicate(db: Queryable, input: z.input<typeof duplicateDecisionSchema>, actor: Actor, today = localDate()) {
  const d = duplicateDecisionSchema.parse(input);
  if (d.a === d.b) throw new AppError("INVALID_INPUT", "une fiche n'est pas son propre doublon");
  const [a, b] = d.a < d.b ? [d.a, d.b] : [d.b, d.a];
  await withTransaction(db, async (client) => {
    const known = await client.query(`SELECT 1 FROM crm_people WHERE item_id = ANY($1::uuid[])`, [[a, b]]);
    if (known.rowCount !== 2) throw new AppError("NOT_FOUND", "personne introuvable");
    if (d.decision === "reset") await client.query(`DELETE FROM crm_duplicate_decisions WHERE person_a = $1 AND person_b = $2`, [a, b]);
    else
      await client.query(
        `INSERT INTO crm_duplicate_decisions (person_a, person_b, decision, until) VALUES ($1, $2, $3, $4)
         ON CONFLICT (person_a, person_b) DO UPDATE SET decision = EXCLUDED.decision, until = EXCLUDED.until, decided_at = now()`,
        [a, b, d.decision, d.decision === "postponed" ? addDays(today, 30) : null],
      );
    await emitEvent(client, { type: "crm.duplicate_decided", actor, payload: { decision: d.decision } });
  });
}

// ── Fusion ─────────────────────────────────────────────────────────────────

const sideSchema = z.enum(["keep", "drop"]);
export const mergeInputSchema = z.strictObject({
  keepId: z.uuid(),
  dropId: z.uuid(),
  choices: z
    .strictObject({
      ...Object.fromEntries(CHOICE_FIELDS.map((f) => [f, sideSchema.optional()])),
      ...Object.fromEntries(TEXT_FIELDS.map((f) => [f, z.enum(["keep", "drop", "both"]).optional()])),
    })
    .default({}),
  /** « Écrire autre chose » : la valeur tapée par Alex l'emporte sur les deux fiches. */
  custom: z
    .strictObject({
      givenName: z.string().trim().min(1).max(200).optional(),
      familyName: z.string().trim().min(1).max(200).optional(),
      organization: z.string().trim().min(1).max(200).optional(),
      jobTitle: z.string().trim().min(1).max(200).optional(),
    })
    .default({}),
  /** Second accord : supprimer aussi la fiche en double dans iCloud. */
  deleteRemote: z.boolean().default(false),
});

type Row = {
  item_id: string;
  title: string;
  context_id: string | null;
  given_name: string | null;
  family_name: string | null;
  organization: string | null;
  job_title: string | null;
  emails: LabeledValue[];
  phones: LabeledValue[];
  /** Absent des états d'avant enregistrés avant le 2 janvier 2027. */
  addresses?: PostalAddress[];
  birthday_month: number | null;
  birthday_day: number | null;
  birth_year: number | null;
  notes: string | null;
  tags: string[];
  important: boolean;
  keep_in_touch_days: number | null;
  gift_ideas: string | null;
  custom_fields: { label: string; value: string }[];
  linkedin_url: string | null;
  sync_state: string;
  merged_into: string | null;
  archived: boolean;
  address_book_id: string | null;
  href: string | null;
  uid: string | null;
  etag: string | null;
  vcard: string | null;
  connector_id: string | null;
  remote_url: string | null;
  book_usable: boolean | null;
};

async function lockRow(client: PoolClient, id: string): Promise<Row> {
  const row = (
    await client.query<Row>(
      `SELECT p.item_id, i.title, i.context_id, p.given_name, p.family_name, p.organization, p.job_title, p.emails, p.phones,
              p.addresses, p.birthday_month, p.birthday_day, p.birth_year, p.notes, p.tags, p.important, p.keep_in_touch_days, p.gift_ideas,
              p.custom_fields, p.linkedin_url, p.sync_state, p.merged_into, i.archived_at IS NOT NULL AS archived,
              p.address_book_id, p.href, p.uid, p.etag, p.vcard, ab.connector_id, ab.remote_url,
              (ab.writable AND ab.sync_enabled AND ab.removed_at IS NULL) AS book_usable
         FROM crm_people p JOIN items i ON i.id = p.item_id
         LEFT JOIN crm_address_books ab ON ab.id = p.address_book_id
        WHERE p.item_id = $1 FOR UPDATE OF p`,
      [id],
    )
  ).rows[0];
  if (!row) throw new AppError("NOT_FOUND", "personne introuvable");
  return row;
}

const fieldsOf = (r: Row): MergeableFields => ({
  givenName: r.given_name,
  familyName: r.family_name,
  organization: r.organization,
  jobTitle: r.job_title,
  emails: r.emails,
  phones: r.phones,
  addresses: r.addresses,
  birthday: r.birthday_month && r.birthday_day ? { month: r.birthday_month, day: r.birthday_day, year: r.birth_year } : null,
  notes: r.notes,
  tags: r.tags,
  important: r.important,
  keepInTouchDays: r.keep_in_touch_days,
  giftIdeas: r.gift_ideas,
  customFields: r.custom_fields,
  linkedinUrl: r.linkedin_url,
  contextId: r.context_id,
});

const isICloud = (r: Row) => r.sync_state !== "local" && r.connector_id !== null && r.href !== null;

/** Ce que la fusion déplace, table par table (pour l'annuler). */
type Moved = {
  interactions: string[];
  relationships: { id: string; column: "person_item_id" | "other_item_id" }[];
  links: string[];
  loans: string[];
  funding: string[];
  slack: string[];
  shared: string[];
  /** Conversations durables (V7) ; absent des fusions enregistrées avant elles. */
  threads?: string[];
  /** Communication V7 : colonnes « table.colonne » déplacées vers la fiche gardée ; absent des fusions d'avant. */
  extra?: Record<string, string[]>;
  /** La fiche gardée telle que la fusion l'a laissée : l'annulation vérifie qu'Alex n'y a rien changé depuis. */
  after?: MergeableFields;
};

/**
 * Les références à une personne qui suivent une fusion. Toute nouvelle colonne qui désigne une personne
 * s'ajoute ici : `tests/integration/contacts-merge.integration.ts` le vérifie dans le schéma.
 */
/**
 * Communication V7 : ce qui suit la fiche gardée. `guard` écarte une ligne que la fiche gardée a déjà
 * (même identité, même rôle en cours, même occurrence) : elle reste à la fiche fusionnée, comme les liens.
 */
function extraMoves(): Record<string, { table: string; column: string; guard: string; key?: string }> {
  return {
    // Biens immobiliers (ADR 0068, 0070) : le locataire ou le bailleur d'un bail et l'artisan d'un problème suivent
    // la fiche gardée. `key` : la table des problèmes n'a pas de colonne `id`, sa clé est l'élément.
    "property_leases.counterpart_item_id": { table: "property_leases", column: "counterpart_item_id", guard: "true" },
    "property_issues.contact_item_id": { table: "property_issues", column: "contact_item_id", guard: "true", key: "item_id" },
    "crm_person_roles.person_item_id": {
      table: "crm_person_roles",
      column: "person_item_id",
      guard: `NOT EXISTS (SELECT 1 FROM crm_person_roles x WHERE x.person_item_id = $1 AND x.type_id = t.type_id
                AND coalesce(x.context_id, '') = coalesce(t.context_id, '') AND x.ended_on IS NULL AND t.ended_on IS NULL)`,
    },
    "crm_links.from_person_id": { table: "crm_links", column: "from_person_id", guard: "t.to_person_id IS DISTINCT FROM $1" },
    "crm_links.to_person_id": { table: "crm_links", column: "to_person_id", guard: "t.from_person_id IS DISTINCT FROM $1" },
    // Communication V7, étape 14B : une photo suit si la fiche gardée n'en a pas de la même provenance.
    "crm_person_photos.person_item_id": {
      table: "crm_person_photos",
      column: "person_item_id",
      guard: "NOT EXISTS (SELECT 1 FROM crm_person_photos x WHERE x.person_item_id = $1 AND x.source = t.source)",
    },
    "crm_mentions.person_item_id": { table: "crm_mentions", column: "person_item_id", guard: "true" },
    "crm_identities.person_item_id": {
      table: "crm_identities",
      column: "person_item_id",
      guard:
        "NOT EXISTS (SELECT 1 FROM crm_identities x WHERE x.person_item_id = $1 AND x.platform = t.platform AND lower(x.value) = lower(t.value))",
    },
    "crm_affiliations.person_item_id": {
      table: "crm_affiliations",
      column: "person_item_id",
      guard: `t.status = 'past' OR NOT EXISTS (SELECT 1 FROM crm_affiliations x WHERE x.person_item_id = $1
                AND x.organization_item_id = t.organization_item_id AND x.status <> 'past')`,
    },
    // Communication V7, étape 09D : les compétences suivent la fiche gardée (une fois par terme).
    "crm_skills.person_item_id": {
      table: "crm_skills",
      column: "person_item_id",
      guard: "NOT EXISTS (SELECT 1 FROM crm_skills x WHERE x.person_item_id = $1 AND lower(btrim(x.label)) = lower(btrim(t.label)))",
    },
    // Communication V7, étape 14A : les détails suivent la fiche gardée, sauf une valeur déjà là ou un champ unique déjà
    // rempli (elle reste sur la fiche fusionnée) ; les notes privées et les comptes, chiffrés, suivent tous.
    "crm_person_facts.person_item_id": {
      table: "crm_person_facts",
      column: "person_item_id",
      guard: `NOT EXISTS (SELECT 1 FROM crm_person_facts x WHERE x.person_item_id = $1 AND x.field = t.field
                AND (lower(btrim(x.value)) = lower(btrim(t.value)) OR x.field IN (${SINGLE_FIELDS.map((f) => `'${f}'`).join(", ")})))`,
    },
    // Communication V7, étape 14C : un proche noté ailleurs mène à la fiche gardée ; une opération écartée le reste.
    "crm_person_facts.linked_person_id": { table: "crm_person_facts", column: "linked_person_id", guard: "t.person_item_id <> $1" },
    "crm_person_transaction_refusals.person_item_id": {
      table: "crm_person_transaction_refusals",
      column: "person_item_id",
      guard: `NOT EXISTS (SELECT 1 FROM crm_person_transaction_refusals x WHERE x.person_item_id = $1 AND x.transaction_item_id = t.transaction_item_id)`,
    },
    "crm_person_secrets.person_item_id": { table: "crm_person_secrets", column: "person_item_id", guard: "true" },
    // Communication V7, étape 10C : les cadeaux suivent la fiche gardée, avec leurs contributions et leur dépense.
    "crm_gifts.person_id": { table: "crm_gifts", column: "person_id", guard: "true" },
    // Communication V7, étape 12C : une promesse reste due à la même personne.
    "commitments.person_id": { table: "commitments", column: "person_id", guard: "true" },
    // Communication V7, étape 09E : la règle d'alerte suit, sauf si la fiche gardée a déjà la sienne.
    "message_alert_rules.person_id": {
      table: "message_alert_rules",
      column: "person_id",
      guard: "NOT EXISTS (SELECT 1 FROM message_alert_rules x WHERE x.person_id = $1)",
    },
    "crm_organization_projects.contact_person_id": { table: "crm_organization_projects", column: "contact_person_id", guard: "true" },
    // Communication V7, étape 04 : la fiche gardée rejoint les listes de la fiche fondue (une fois par liste).
    "crm_list_members.person_id": {
      table: "crm_list_members",
      column: "person_id",
      guard: "NOT EXISTS (SELECT 1 FROM crm_list_members x WHERE x.person_id = $1 AND x.list_id = t.list_id)",
    },
    // Communication V7, étape 06B : la fiche gardée rejoint les rencontres de la fiche fondue (une fois chacune).
    "crm_encounter_people.person_id": {
      table: "crm_encounter_people",
      column: "person_id",
      guard: "NOT EXISTS (SELECT 1 FROM crm_encounter_people x WHERE x.person_id = $1 AND x.encounter_id = t.encounter_id)",
    },
    // Atlas : un accompagnant de voyage suit la fiche gardée, sans doubler une présence déjà notée.
    "trip_companions.person_id": {
      table: "trip_companions",
      column: "person_id",
      guard: `NOT EXISTS (SELECT 1 FROM trip_companions x WHERE x.person_id = $1
                AND x.trip_id = t.trip_id AND x.stop_id IS NOT DISTINCT FROM t.stop_id)`,
    },
    // Atlas : un compagnon de souhait suit la fiche gardée, une fois par souhait.
    "travel_wish_companions.person_id": {
      table: "travel_wish_companions",
      column: "person_id",
      guard: "NOT EXISTS (SELECT 1 FROM travel_wish_companions x WHERE x.person_id = $1 AND x.place_id = t.place_id)",
    },
    "calendar_participants.person_item_id": {
      table: "calendar_participants",
      column: "person_item_id",
      guard: `NOT EXISTS (SELECT 1 FROM calendar_participants x WHERE x.person_item_id = $1
                AND x.event_item_id = t.event_item_id AND x.occurrence_start = t.occurrence_start)`,
    },
  };
}

export const MERGED_REFERENCES = [
  "crm_interactions.person_item_id",
  "crm_relationships.person_item_id",
  "crm_relationships.other_item_id",
  "item_links.from_item_id",
  "item_links.to_item_id",
  "loans.person_item_id",
  "project_funding.contact_item_id",
  "slack_waiting.person_id",
  "shared_messages.person_id",
  "message_threads.person_id",
  ...Object.keys(extraMoves()),
] as const;
/** Références qui restent à la fiche fusionnée, exprès : elle-même, son index, son historique, ses envois. */
export const KEPT_ON_MERGED = [
  "crm_people.item_id",
  "crm_people.merged_into",
  "crm_emails.person_item_id",
  "crm_contact_outbox.person_item_id",
  "crm_duplicate_decisions.person_a",
  "crm_duplicate_decisions.person_b",
  "crm_merges.kept_item_id",
  "crm_merges.merged_item_id",
  // V7 08B : réponses de la file et compléments décrivent la fiche telle qu'elle était ; une fusion annulée les retrouve.
  "crm_queue_decisions.person_id",
  "crm_field_changes.person_id",
  // V7 09B : la couronne et le groupe principal choisis pour la fiche fusionnée restent avec elle ; une fusion annulée les retrouve.
  "crm_network_people.person_id",
  // V7 10C : le rythme passe par la fiche (le plus court des deux) ; report et motif restent à la fiche fusionnée.
  "crm_person_reminders.person_id",
  // Santé : une fiche suivie par le dossier Santé ne se fusionne pas dans une autre (refusé plus haut).
  "health_practitioners.person_item_id",
  "health_appointments.practitioner_item_id",
] as const;

async function moveReferences(client: PoolClient, keep: string, drop: string): Promise<Moved> {
  const ids = async (sql: string, params: unknown[]) => (await client.query<{ id: string }>(sql, params)).rows.map((r) => r.id);
  const interactions = await ids(
    `UPDATE crm_interactions c SET person_item_id = $1
      WHERE c.person_item_id = $2
        AND (c.source_item_id IS NULL OR NOT EXISTS (
          SELECT 1 FROM crm_interactions x WHERE x.person_item_id = $1 AND x.source_item_id = c.source_item_id))
      RETURNING c.id::text`,
    [keep, drop],
  );
  const relationships: Moved["relationships"] = [];
  const rels = await client.query<{ id: string; person_item_id: string; other_item_id: string }>(
    `SELECT id::text, person_item_id, other_item_id FROM crm_relationships WHERE person_item_id = $1 OR other_item_id = $1`,
    [drop],
  );
  for (const r of rels.rows) {
    const column = r.person_item_id === drop ? "person_item_id" : "other_item_id";
    const other = column === "person_item_id" ? r.other_item_id : r.person_item_id;
    // Une relation entre les deux fiches n'a plus de sens ; une relation que la fiche gardée a déjà reste en place.
    if (other === keep) continue;
    const exists = await client.query(
      `SELECT 1 FROM crm_relationships WHERE least(person_item_id, other_item_id) = least($1::uuid, $2::uuid)
          AND greatest(person_item_id, other_item_id) = greatest($1::uuid, $2::uuid)`,
      [keep, other],
    );
    if (exists.rowCount) continue;
    await client.query(`UPDATE crm_relationships SET ${column} = $2 WHERE id::text = $1`, [r.id, keep]);
    relationships.push({ id: r.id, column });
  }
  // Les liens sont COPIÉS : ceux d'origine restent à la fiche fusionnée (annuler = retirer les copies).
  const links: string[] = [];
  const existing = await client.query<{
    from_item_id: string;
    to_item_id: string;
    relation: string;
    note: string | null;
    created_by: string;
  }>(
    `SELECT from_item_id, to_item_id, relation, note, created_by FROM item_links
      WHERE (from_item_id = $1 OR to_item_id = $1) AND relation <> 'member_of'`,
    [drop],
  );
  for (const l of existing.rows) {
    let from = l.from_item_id === drop ? keep : l.from_item_id;
    let to = l.to_item_id === drop ? keep : l.to_item_id;
    if (from === to) continue;
    if (l.relation === "related" && from > to) [from, to] = [to, from];
    const inserted = await client.query<{ id: string }>(
      `INSERT INTO item_links (from_item_id, to_item_id, relation, note, created_by) VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT DO NOTHING RETURNING id::text`,
      [from, to, l.relation, l.note, l.created_by],
    );
    if (inserted.rows[0]) links.push(inserted.rows[0].id);
  }
  return {
    interactions,
    relationships,
    links,
    loans: await ids(`UPDATE loans SET person_item_id = $1 WHERE person_item_id = $2 RETURNING id::text`, [keep, drop]),
    funding: await ids(`UPDATE project_funding SET contact_item_id = $1 WHERE contact_item_id = $2 RETURNING id::text`, [keep, drop]),
    slack: await ids(`UPDATE slack_waiting SET person_id = $1 WHERE person_id = $2 RETURNING id::text`, [keep, drop]),
    shared: await ids(`UPDATE shared_messages SET person_id = $1 WHERE person_id = $2 RETURNING id::text`, [keep, drop]),
    threads: await ids(`UPDATE message_threads SET person_id = $1 WHERE person_id = $2 RETURNING id::text`, [keep, drop]),
    extra: await moveExtra(),
  };
  async function moveExtra() {
    const moved: Record<string, string[]> = {};
    for (const [key, m] of Object.entries(extraMoves()))
      moved[key] = await ids(
        `UPDATE ${m.table} t SET ${m.column} = $1 WHERE t.${m.column} = $2 AND (${m.guard}) RETURNING t.${m.key ?? "id"}::text AS id`,
        [keep, drop],
      );
    return moved;
  }
}

const snapshotOf = (r: Row) => {
  const { book_usable: _usable, connector_id: _connector, remote_url: _url, ...rest } = r;
  return rest;
};

export type MergeResult = { mergeId: string; already: boolean };

export async function mergePeople(
  db: Queryable,
  input: z.input<typeof mergeInputSchema>,
  actor: Actor,
  meta: Meta = {},
): Promise<MergeResult> {
  const d = mergeInputSchema.parse(input);
  if (d.keepId === d.dropId) throw new AppError("INVALID_INPUT", "une fiche ne se fusionne pas avec elle-même");
  return withTransaction(db, async (client) => {
    // Toujours le même ordre de verrous : deux fusions croisées ne s'attendent pas l'une l'autre.
    const [first, second] = [d.keepId, d.dropId].sort();
    const locked = new Map([
      [first!, await lockRow(client, first!)],
      [second!, await lockRow(client, second!)],
    ]);
    const keep = locked.get(d.keepId)!;
    const drop = locked.get(d.dropId)!;
    // Reprise : la même fusion demandée deux fois (réseau coupé, double clic) rend la première.
    if (drop.merged_into === keep.item_id) {
      const done = (
        await client.query<{ id: string }>(`SELECT id::text FROM crm_merges WHERE merged_item_id = $1 AND undone_at IS NULL`, [
          drop.item_id,
        ])
      ).rows[0];
      if (done) return { mergeId: done.id, already: true };
    }
    if (drop.merged_into || keep.merged_into || drop.archived || keep.archived)
      throw new AppError("CONFLICT", "L'une des deux fiches a déjà été fusionnée ou retirée : recharge la page.");
    if (keep.sync_state === "pending_delete" || drop.sync_state === "pending_delete")
      throw new AppError("CONFLICT", "la suppression de l'une des deux fiches est en cours d'envoi");
    // Une fiche suivie par un module protégé garde son identité : elle peut absorber l'autre, pas l'inverse.
    const protectedRef = await client.query(
      `SELECT 1 FROM health_practitioners WHERE person_item_id = $1 UNION ALL SELECT 1 FROM health_appointments WHERE practitioner_item_id = $1`,
      [drop.item_id],
    );
    if (protectedRef.rowCount)
      throw new AppError("CONFLICT", "Cette fiche est utilisée par un module protégé : garde-la, et fusionne l'autre dedans.");
    const remoteDelete = d.deleteRemote && isICloud(drop) && drop.sync_state !== "pending_create";
    if (remoteDelete && !drop.book_usable)
      throw new AppError("FORBIDDEN", "le carnet de la fiche en double est en lecture seule : elle ne peut pas être supprimée d'iCloud");

    const moved = await moveReferences(client, keep.item_id, drop.item_id);

    const merged = mergeFields(fieldsOf(keep), fieldsOf(drop), { ...d.choices, custom: d.custom } as MergeChoices);
    // La fiche gardée prend les champs fusionnés : une fiche d'iCloud part vers iCloud par la boîte d'envoi.
    await updatePerson(
      client,
      keep.item_id,
      {
        givenName: merged.givenName,
        familyName: merged.familyName,
        organization: merged.organization,
        jobTitle: merged.jobTitle,
        emails: merged.emails,
        phones: merged.phones,
        addresses: merged.addresses,
        birthday: merged.birthday,
        notes: merged.notes,
        tags: merged.tags,
        important: merged.important,
        keepInTouchDays: merged.keepInTouchDays,
        giftIdeas: merged.giftIdeas,
        customFields: merged.customFields,
        contextId: merged.contextId,
      },
      actor,
      new Date(),
      // Une fusion n'est pas un changement d'emploi ni de numéro : elle a son propre historique.
      { history: false },
    );
    if (merged.linkedinUrl !== keep.linkedin_url)
      await client.query(`UPDATE crm_people SET linkedin_url = $2 WHERE item_id = $1`, [keep.item_id, merged.linkedinUrl]);

    // La fiche fusionnée est archivée et marquée : la synchronisation ne la fait pas revenir.
    await client.query(`UPDATE crm_people SET merged_into = $2 WHERE item_id = $1`, [drop.item_id, keep.item_id]);
    await client.query(`UPDATE items SET archived_at = now() WHERE id = $1`, [drop.item_id]);
    await emitEvent(client, { type: "item.archived", actor, itemId: drop.item_id, payload: {} });
    if (drop.sync_state === "pending_create") {
      // Jamais arrivée chez iCloud : rien à y supprimer, son envoi est simplement abandonné.
      await client.query(`DELETE FROM crm_contact_outbox WHERE person_item_id = $1 AND status = 'pending'`, [drop.item_id]);
      await client.query(`UPDATE crm_people SET sync_state = 'local' WHERE item_id = $1`, [drop.item_id]);
    } else if (remoteDelete) {
      await client.query(`UPDATE crm_people SET sync_state = 'pending_delete' WHERE item_id = $1`, [drop.item_id]);
      await queueChange(
        client,
        { item_id: drop.item_id, connector_id: drop.connector_id!, remote_url: drop.remote_url!, href: drop.href!, etag: drop.etag },
        "delete",
        null,
        actor,
      );
    }
    const [a, b] = [keep.item_id, drop.item_id].sort();
    await client.query(`DELETE FROM crm_duplicate_decisions WHERE person_a = $1 AND person_b = $2`, [a, b]);
    const mergeId = (
      await client.query<{ id: string }>(
        `INSERT INTO crm_merges (kept_item_id, merged_item_id, kept_before, merged_snapshot, moved, remote_delete)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING id::text`,
        [
          keep.item_id,
          drop.item_id,
          JSON.stringify(snapshotOf(keep)),
          JSON.stringify(snapshotOf(drop)),
          JSON.stringify({ ...moved, after: merged }),
          remoteDelete,
        ],
      )
    ).rows[0]!.id;
    const counts = { interactions: moved.interactions.length, relationships: moved.relationships.length, links: moved.links.length };
    await emitEvent(client, { type: "crm.person_merged", actor, itemId: keep.item_id, payload: { remoteDelete, ...counts } });
    await audit(client, {
      actor,
      action: "crm.person_merged",
      target: keep.item_id,
      details: { merged: drop.item_id, remoteDelete, ...counts },
      ...meta,
    });
    return { mergeId, already: false };
  });
}

// ── Annulation ─────────────────────────────────────────────────────────────

/**
 * Défait une fusion : la fiche fusionnée revient avec ses liens et ses échanges, la fiche gardée retrouve
 * ses champs d'avant. Refusé si la fiche gardée a été modifiée depuis (on n'écrase pas un changement
 * d'Alex). Si la fiche en double a déjà été supprimée d'iCloud, elle y est recréée depuis sa vCard.
 */
export async function undoMerge(db: Queryable, mergeId: string, actor: Actor, meta: Meta = {}): Promise<void> {
  if (!z.uuid().safeParse(mergeId).success) throw new AppError("NOT_FOUND");
  await withTransaction(db, async (client) => {
    const merge = (
      await client.query<{
        kept_item_id: string;
        merged_item_id: string;
        kept_before: Row;
        merged_snapshot: Row;
        moved: Moved;
        remote_delete: boolean;
        created_at: Date;
        undone_at: Date | null;
      }>(`SELECT * FROM crm_merges WHERE id = $1 FOR UPDATE`, [mergeId])
    ).rows[0];
    if (!merge) throw new AppError("NOT_FOUND", "fusion introuvable");
    if (merge.undone_at) throw new AppError("CONFLICT", "cette fusion est déjà annulée");
    const keep = await lockRow(client, merge.kept_item_id);
    if (merge.moved.after && !sameFields(fieldsOf(keep), merge.moved.after))
      throw new AppError("CONFLICT", "La fiche gardée a changé depuis la fusion : annuler écraserait ce changement. Corrige-la à la main.");
    const drop = await lockRow(client, merge.merged_item_id);
    const before = merge.kept_before;
    const m = merge.moved;

    // 1. Ce qui avait été déplacé revient à la fiche fusionnée.
    if (m.interactions.length)
      await client.query(`UPDATE crm_interactions SET person_item_id = $1 WHERE id::text = ANY($2::text[])`, [
        drop.item_id,
        m.interactions,
      ]);
    for (const r of m.relationships)
      await client.query(
        `UPDATE crm_relationships SET ${r.column === "person_item_id" ? "person_item_id" : "other_item_id"} = $2 WHERE id::text = $1`,
        [r.id, drop.item_id],
      );
    if (m.links.length) await client.query(`DELETE FROM item_links WHERE id::text = ANY($1::text[])`, [m.links]);
    if (m.loans.length)
      await client.query(`UPDATE loans SET person_item_id = $1 WHERE id::text = ANY($2::text[])`, [drop.item_id, m.loans]);
    if (m.funding.length)
      await client.query(`UPDATE project_funding SET contact_item_id = $1 WHERE id::text = ANY($2::text[])`, [drop.item_id, m.funding]);
    if (m.slack.length)
      await client.query(`UPDATE slack_waiting SET person_id = $1 WHERE id::text = ANY($2::text[])`, [drop.item_id, m.slack]);
    if (m.shared.length)
      await client.query(`UPDATE shared_messages SET person_id = $1 WHERE id::text = ANY($2::text[])`, [drop.item_id, m.shared]);
    if (m.threads?.length)
      await client.query(`UPDATE message_threads SET person_id = $1 WHERE id::text = ANY($2::text[])`, [drop.item_id, m.threads]);
    for (const [key, moved] of Object.entries(m.extra ?? {})) {
      const target = extraMoves()[key];
      if (target && moved.length)
        await client.query(`UPDATE ${target.table} SET ${target.column} = $1 WHERE ${target.key ?? "id"}::text = ANY($2::text[])`, [
          drop.item_id,
          moved,
        ]);
    }

    // 2. La fiche gardée retrouve ses champs d'avant (repart vers iCloud si c'en est une).
    await updatePerson(
      client,
      keep.item_id,
      {
        givenName: before.given_name,
        familyName: before.family_name,
        organization: before.organization,
        jobTitle: before.job_title,
        emails: before.emails,
        phones: before.phones,
        // Une fusion d'avant le 2 janvier 2027 n'a pas touché aux adresses : rien à remettre.
        ...(before.addresses ? { addresses: before.addresses } : {}),
        birthday:
          before.birthday_month && before.birthday_day
            ? { month: before.birthday_month, day: before.birthday_day, year: before.birth_year }
            : null,
        notes: before.notes,
        tags: before.tags,
        important: before.important,
        keepInTouchDays: before.keep_in_touch_days,
        giftIdeas: before.gift_ideas,
        customFields: before.custom_fields,
        contextId: before.context_id,
      },
      actor,
      new Date(),
      { history: false },
    );
    await client.query(`UPDATE crm_people SET linkedin_url = $2 WHERE item_id = $1`, [keep.item_id, before.linkedin_url]);

    // 3. La fiche fusionnée revient.
    const snap = merge.merged_snapshot;
    await client.query(`UPDATE crm_people SET merged_into = NULL WHERE item_id = $1`, [drop.item_id]);
    await client.query(`UPDATE items SET archived_at = NULL, updated_at = now() WHERE id = $1`, [drop.item_id]);
    await emitEvent(client, { type: "item.updated", actor, itemId: drop.item_id, payload: { fields: ["merge_undone"] } });
    await setPersonEmails(client, drop.item_id, snap.emails);
    const pendingDelete = await client.query(
      `DELETE FROM crm_contact_outbox WHERE person_item_id = $1 AND status = 'pending' AND operation = 'delete' RETURNING id`,
      [drop.item_id],
    );
    if (pendingDelete.rowCount) {
      // La suppression n'était pas encore partie : la carte d'iCloud n'a pas bougé.
      await client.query(`UPDATE crm_people SET sync_state = 'synced' WHERE item_id = $1`, [drop.item_id]);
    } else if (merge.remote_delete && drop.href === null && snap.href && snap.vcard && snap.address_book_id) {
      // Déjà supprimée d'iCloud : on l'y recrée depuis sa vCard, à la même adresse (If-None-Match).
      const book = (
        await client.query<{ connector_id: string; remote_url: string; usable: boolean }>(
          `SELECT connector_id, remote_url, (writable AND sync_enabled AND removed_at IS NULL) AS usable FROM crm_address_books WHERE id = $1`,
          [snap.address_book_id],
        )
      ).rows[0];
      if (book?.usable) {
        await client.query(
          `UPDATE crm_people SET address_book_id = $2, href = $3, uid = $4, vcard = $5, etag = NULL, sync_state = 'pending_create' WHERE item_id = $1`,
          [drop.item_id, snap.address_book_id, snap.href, snap.uid, snap.vcard],
        );
        await client.query(`UPDATE items SET external_id = $2 WHERE id = $1`, [drop.item_id, snap.href]);
        await queueChange(
          client,
          { item_id: drop.item_id, connector_id: book.connector_id, remote_url: book.remote_url, href: snap.href, etag: null },
          "create",
          snap.vcard,
          actor,
        );
      }
    }
    await client.query(`UPDATE crm_merges SET undone_at = now() WHERE id = $1`, [mergeId]);
    await emitEvent(client, { type: "crm.merge_undone", actor, itemId: keep.item_id, payload: {} });
    await audit(client, { actor, action: "crm.merge_undone", target: keep.item_id, details: { merged: drop.item_id }, ...meta });
  });
}

// ── Lecture pour la fiche ──────────────────────────────────────────────────

export type MergeEntry = {
  id: string;
  role: "kept" | "merged";
  otherId: string;
  otherName: string;
  keptId: string;
  keptName: string;
  mergedName: string;
  remoteDelete: boolean;
  createdAt: Date;
  undoneAt: Date | null;
};

/** Les fusions qui concernent une fiche : celles où elle a absorbé une autre, et celle où elle a été absorbée. */
export async function listMerges(db: Queryable, personId?: string, limit = 20): Promise<MergeEntry[]> {
  const rows = await db.query<{
    id: string;
    kept_item_id: string;
    merged_item_id: string;
    kept_name: string;
    merged_name: string;
    remote_delete: boolean;
    created_at: Date;
    undone_at: Date | null;
  }>(
    `SELECT m.id::text, m.kept_item_id, m.merged_item_id, k.title AS kept_name, d.title AS merged_name, m.remote_delete, m.created_at, m.undone_at
       FROM crm_merges m JOIN items k ON k.id = m.kept_item_id JOIN items d ON d.id = m.merged_item_id
      WHERE $1::uuid IS NULL OR m.kept_item_id = $1 OR m.merged_item_id = $1
      ORDER BY m.created_at DESC LIMIT $2`,
    [personId ?? null, limit],
  );
  return rows.rows.map((r) => {
    const kept = !personId || r.kept_item_id === personId;
    return {
      id: r.id,
      role: kept ? "kept" : "merged",
      otherId: kept ? r.merged_item_id : r.kept_item_id,
      otherName: kept ? r.merged_name : r.kept_name,
      keptId: r.kept_item_id,
      keptName: r.kept_name,
      mergedName: r.merged_name,
      remoteDelete: r.remote_delete,
      createdAt: r.created_at,
      undoneAt: r.undone_at,
    };
  });
}

export type HistoryEntry = { type: string; at: Date; payload: Record<string, unknown> };

/** L'historique de la fiche, tel que le journal des événements le garde (jamais le contenu). */
export async function personHistory(db: Queryable, personId: string, limit = 30): Promise<HistoryEntry[]> {
  if (!z.uuid().safeParse(personId).success) return [];
  const rows = await db.query<{ type: string; occurred_at: Date; payload: Record<string, unknown> }>(
    `SELECT type, occurred_at, payload FROM events WHERE item_id = $1 ORDER BY occurred_at DESC, id DESC LIMIT $2`,
    [personId, limit],
  );
  return rows.rows.map((r) => ({ type: r.type, at: r.occurred_at, payload: r.payload }));
}

/** Les casquettes des projets auxquels la personne est reliée (liens, financements), sans les cercles. */
export async function personProjectContexts(db: Queryable, personId: string): Promise<string[]> {
  if (!z.uuid().safeParse(personId).success) return [];
  const rows = await db.query<{ context_id: string }>(
    `SELECT DISTINCT i.context_id FROM item_links l
       JOIN items i ON i.id = CASE WHEN l.from_item_id = $1 THEN l.to_item_id ELSE l.from_item_id END
      WHERE (l.from_item_id = $1 OR l.to_item_id = $1) AND i.archived_at IS NULL AND i.context_id IS NOT NULL
     UNION
     SELECT DISTINCT context_id FROM project_funding WHERE contact_item_id = $1 AND archived_at IS NULL`,
    [personId],
  );
  return rows.rows.map((r) => r.context_id);
}
