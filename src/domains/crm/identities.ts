import { ensureOrganization } from "./organizations";
import { lockLivePerson } from "./live-person";
import { PLATFORM_INFO, isForeignProfile } from "./profiles";
import { z } from "zod";
import type { Actor } from "../../lib/audit/audit";
import { listContexts } from "../../lib/contexts/contexts";
import { isProjectContext } from "../../lib/contexts/projects";
import { foreignKeyConstraint, withTransaction, type Queryable } from "../../lib/db";
import { AppError } from "../../lib/errors";
import { emitEvent } from "../../lib/events/events";
import { normalizeEmail, normalizePhone } from "./dedupe";
import { ORGANIZATION_PROJECT_RELATIONS, PLATFORMS, type IdentityPlatform } from "./catalog";

export { ORGANIZATION_PROJECT_RELATIONS, PLATFORMS, type IdentityPlatform };

/**
 * Identités et liens du carnet (Communication V7, étape 02 : C1, C7, C10, M8).
 *
 * - Le rôle d'une personne POUR ALEX, projet par projet (`crm_person_roles`) : la même personne peut être
 *   joueuse pour un projet et amie hors projet. Le projet vient des casquettes-projets existantes,
 *   jamais d'une catégorie personnelle.
 * - Les liens ENTRE personnes (`crm_links`), orientés et datés : « Camille est la mère de Lou » est un
 *   seul enregistrement (from = Camille, type = parent, to = Lou), lu « enfant » depuis la fiche de Camille.
 *   Une suggestion attend la validation d'Alex. Les anciens liens non orientés sont lus tels quels.
 * - Les identités sur les plateformes et la résolution d'un correspondant : jamais par le nom seul.
 * - Les affiliations datées, et les organisations reliées à un projet (les seules « suivies »).
 *
 * Rien de cela n'entre dans la vCard : aucune écriture vers iCloud.
 */

export const SOURCES = ["manual", "icloud", "mail", "message", "calendar", "import", "suggestion"] as const;
export type Source = (typeof SOURCES)[number];
export type Validation = "validated" | "suggested" | "rejected";
const isoDate = z.iso.date();
const period = { startedOn: isoDate.nullish(), endedOn: isoDate.nullish() };

function checkPeriod(startedOn?: string | null, endedOn?: string | null) {
  if (startedOn && endedOn && endedOn < startedOn) throw new AppError("INVALID_INPUT", "La fin précède le début.");
}

async function changed(db: Queryable, actor: Actor, entity: IdentityEntity, action: "created" | "updated" | "removed") {
  await emitEvent(db, { type: "crm.identity_changed", actor, payload: { entity, action } });
}
export type IdentityEntity =
  "relation_type" | "mention" | "role" | "link" | "identity" | "affiliation" | "organization_project" | "organization_link";

// ── Catalogue des types de relation ──────────────────────────────────────────────────────────

export const RELATION_FAMILIES = [
  "famille",
  "personnelle",
  "professionnelle",
  "commerciale",
  "associative",
  "sportive",
  "academique",
  "reseau",
  "administrative",
] as const;
export type RelationFamily = (typeof RELATION_FAMILIES)[number];
export type RelationType = {
  id: string;
  family: RelationFamily;
  label: string;
  reverseId: string | null;
  symmetric: boolean;
  builtin: boolean;
  archived: boolean;
};

export async function listRelationTypes(db: Queryable, options: { includeArchived?: boolean } = {}): Promise<RelationType[]> {
  const rows = await db.query<{
    id: string;
    family: RelationFamily;
    label: string;
    reverse_id: string | null;
    symmetric: boolean;
    builtin: boolean;
    archived: boolean;
  }>(
    `SELECT id, family, label, reverse_id, is_symmetric AS symmetric, builtin, archived_at IS NOT NULL AS archived FROM crm_relation_types
      WHERE $1 OR archived_at IS NULL ORDER BY position, lower(label)`,
    [options.includeArchived ?? false],
  );
  return rows.rows.map((r) => ({
    id: r.id,
    family: r.family,
    label: r.label,
    reverseId: r.reverse_id,
    symmetric: r.symmetric,
    builtin: r.builtin,
    archived: r.archived,
  }));
}

function slug(label: string): string {
  return (
    label
      .normalize("NFD")
      .replace(/\p{M}/gu, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 40) || "type"
  );
}

export const relationTypeInput = z.strictObject({
  family: z.enum(RELATION_FAMILIES),
  label: z.string().trim().min(1).max(60),
  /** Type orienté : comment on lit le lien de l'autre côté (« Parrain » ↔ « Filleul »). */
  reverseLabel: z.string().trim().min(1).max(60).optional(),
});

/** Un type personnalisé ; un libellé déjà pris dans la même famille est refusé (aucun doublon). */
export async function createRelationType(db: Queryable, input: z.input<typeof relationTypeInput>, actor: Actor) {
  const data = relationTypeInput.parse(input);
  return withTransaction(db, async (client) => {
    const id = async (label: string) => {
      const base = `perso-${slug(label)}`;
      const taken = await client.query<{ id: string }>("SELECT id FROM crm_relation_types WHERE id LIKE $1 || '%'", [base]);
      return taken.rows.some((r) => r.id === base) ? `${base}-${taken.rows.length + 1}` : base;
    };
    const exists = await client.query(
      "SELECT 1 FROM crm_relation_types WHERE family = $1 AND lower(label) = lower($2) AND archived_at IS NULL",
      [data.family, data.label],
    );
    if (exists.rowCount) throw new AppError("CONFLICT", "Ce type existe déjà dans cette famille.");
    const first = await id(data.label);
    if (!data.reverseLabel) {
      await client.query("INSERT INTO crm_relation_types (id, family, label, is_symmetric, position) VALUES ($1, $2, $3, true, 1000)", [
        first,
        data.family,
        data.label,
      ]);
    } else {
      const second = await id(data.reverseLabel === data.label ? `${data.reverseLabel}-inverse` : data.reverseLabel);
      // Les deux sens se désignent l'un l'autre : la contrainte est différée jusqu'à la fin de la transaction.
      await client.query(
        `INSERT INTO crm_relation_types (id, family, label, reverse_id, is_symmetric, position) VALUES ($1, $2, $3, $4, false, 1000), ($4, $2, $5, $1, false, 1001)`,
        [first, data.family, data.label, second, data.reverseLabel],
      );
    }
    await changed(client, actor, "relation_type", "created");
    return { id: first };
  });
}

export const archiveRelationTypeInput = z.strictObject({
  id: z.string().min(1).max(60),
  replaceWith: z.string().min(1).max(60).optional(),
});

/**
 * Retirer un type personnalisé. S'il sert encore, Alex choisit d'abord le type qui le remplace : aucun
 * contact ni lien n'est supprimé. Les types de départ ne se retirent pas.
 */
export async function archiveRelationType(db: Queryable, input: z.input<typeof archiveRelationTypeInput>, actor: Actor) {
  const data = archiveRelationTypeInput.parse(input);
  return withTransaction(db, async (client) => {
    const type = (
      await client.query<{ builtin: boolean; reverse_id: string | null }>(
        "SELECT builtin, reverse_id FROM crm_relation_types WHERE id = $1 AND archived_at IS NULL FOR UPDATE",
        [data.id],
      )
    ).rows[0];
    if (!type) throw new AppError("NOT_FOUND", "Type introuvable.");
    if (type.builtin) throw new AppError("CONFLICT", "Les types de départ ne se retirent pas.");
    const ids = [data.id, ...(type.reverse_id ? [type.reverse_id] : [])];
    const used = (
      await client.query<{ n: number }>(
        `SELECT (SELECT count(*) FROM crm_person_roles WHERE type_id = ANY($1)) + (SELECT count(*) FROM crm_links WHERE type_id = ANY($1)) AS n`,
        [ids],
      )
    ).rows[0]!.n;
    if (Number(used) > 0) {
      if (!data.replaceWith) throw new AppError("CONFLICT", `Ce type sert encore ${used} fois : choisis celui qui le remplace.`);
      const target = (
        await client.query<{ symmetric: boolean }>(
          "SELECT is_symmetric AS symmetric FROM crm_relation_types WHERE id = $1 AND archived_at IS NULL",
          [data.replaceWith],
        )
      ).rows[0];
      if (!target || ids.includes(data.replaceWith)) throw new AppError("INVALID_INPUT", "Choisis un autre type, encore actif.");
      await client.query("UPDATE crm_person_roles SET type_id = $2 WHERE type_id = ANY($1)", [ids, data.replaceWith]);
      await client.query("UPDATE crm_links SET type_id = $2 WHERE type_id = ANY($1)", [ids, data.replaceWith]);
    }
    await client.query("UPDATE crm_relation_types SET archived_at = now() WHERE id = ANY($1)", [ids]);
    await changed(client, actor, "relation_type", "removed");
    return { archived: true, reassigned: Number(used) };
  });
}

// ── Rôles d'une personne pour Alex, par projet ──────────────────────────────────────────────

export const personRoleInput = z.strictObject({
  personId: z.uuid(),
  typeId: z.string().min(1).max(60),
  /** Projet concerné ; absent pour une relation personnelle. */
  contextId: z
    .string()
    .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/)
    .nullish(),
  ...period,
  source: z.enum(SOURCES).default("manual"),
  validation: z.enum(["validated", "suggested"]).default("validated"),
});

async function assertProject(db: Queryable, contextId: string) {
  const context = (await listContexts(db)).find((c) => c.id === contextId && !c.archived_at);
  if (!context) throw new AppError("INVALID_INPUT", "Ce projet n'existe pas ou est archivé.");
  // Couple, Famille, Amis, Foyer, Vacances, Perso… : des catégories, jamais un projet (plan unique 01).
  if (!isProjectContext(context)) throw new AppError("INVALID_INPUT", "Cette casquette est une catégorie personnelle, pas un projet.");
}

async function assertActiveType(db: Queryable, typeId: string) {
  const found = await db.query("SELECT 1 FROM crm_relation_types WHERE id = $1 AND archived_at IS NULL", [typeId]);
  if (!found.rowCount) throw new AppError("INVALID_INPUT", "Type de relation inconnu ou retiré.");
}

export async function addPersonRole(db: Queryable, input: z.input<typeof personRoleInput>, actor: Actor) {
  const data = personRoleInput.parse(input);
  checkPeriod(data.startedOn, data.endedOn);
  return withTransaction(db, async (client) => {
    await assertActiveType(client, data.typeId);
    if (data.contextId) await assertProject(client, data.contextId);
    const row = await client.query<{ id: string }>(
      `INSERT INTO crm_person_roles (person_item_id, type_id, context_id, started_on, ended_on, source, validation)
       VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT DO NOTHING RETURNING id`,
      [data.personId, data.typeId, data.contextId ?? null, data.startedOn ?? null, data.endedOn ?? null, data.source, data.validation],
    );
    if (!row.rows[0]) throw new AppError("CONFLICT", "Ce rôle existe déjà pour ce projet.");
    await changed(client, actor, "role", "created");
    return { id: row.rows[0].id };
  });
}

export type PersonRole = {
  id: string;
  typeId: string;
  label: string;
  family: RelationFamily;
  contextId: string | null;
  startedOn: string | null;
  endedOn: string | null;
  source: Source;
  validation: Validation;
};

export async function listPersonRoles(db: Queryable, personId: string): Promise<PersonRole[]> {
  const rows = await db.query<{
    id: string;
    type_id: string;
    label: string;
    family: RelationFamily;
    context_id: string | null;
    started_on: string | null;
    ended_on: string | null;
    source: Source;
    validation: Validation;
  }>(
    `SELECT r.id, r.type_id, t.label, t.family, r.context_id, r.started_on::text, r.ended_on::text, r.source, r.validation
       FROM crm_person_roles r JOIN crm_relation_types t ON t.id = r.type_id
      WHERE r.person_item_id = $1 AND r.validation <> 'rejected'
      ORDER BY r.ended_on IS NOT NULL, r.context_id NULLS LAST, t.position`,
    [personId],
  );
  return rows.rows.map((r) => ({
    id: r.id,
    typeId: r.type_id,
    label: r.label,
    family: r.family,
    contextId: r.context_id,
    startedOn: r.started_on,
    endedOn: r.ended_on,
    source: r.source,
    validation: r.validation,
  }));
}

export const endInput = z.strictObject({ id: z.uuid(), endedOn: isoDate });

/** Un rôle terminé reste dans l'historique : on ne supprime pas une ancienne relation professionnelle. */
export async function endPersonRole(db: Queryable, input: z.input<typeof endInput>, actor: Actor) {
  const data = endInput.parse(input);
  return withTransaction(db, async (client) => {
    const row = await client.query(
      "UPDATE crm_person_roles SET ended_on = $2 WHERE id = $1 AND ended_on IS NULL AND (started_on IS NULL OR started_on <= $2) RETURNING id",
      [data.id, data.endedOn],
    );
    if (!row.rowCount) throw new AppError("CONFLICT", "Rôle introuvable, déjà terminé, ou fin avant son début.");
    await changed(client, actor, "role", "updated");
    return { ended: true };
  });
}

// ── Mentions ─────────────────────────────────────────────────────────────────────────────────

export const mentionInput = z.strictObject({ label: z.string().trim().min(1).max(120), note: z.string().trim().max(1000).nullish() });

export async function createMention(db: Queryable, input: z.input<typeof mentionInput>, actor: Actor) {
  const data = mentionInput.parse(input);
  return withTransaction(db, async (client) => {
    const row = await client.query<{ id: string }>("INSERT INTO crm_mentions (label, note) VALUES ($1, $2) RETURNING id", [
      data.label,
      data.note ?? null,
    ]);
    await changed(client, actor, "mention", "created");
    return { id: row.rows[0]!.id };
  });
}

export const attachMentionInput = z.strictObject({ mentionId: z.uuid(), personId: z.uuid() });

/**
 * Rattacher une mention à une fiche, après validation d'Alex : ses liens et ses présences passent à la
 * personne, sans en perdre aucun. Deux mentions de même prénom ne sont jamais fusionnées d'elles-mêmes.
 */
export async function attachMention(db: Queryable, input: z.input<typeof attachMentionInput>, actor: Actor) {
  const data = attachMentionInput.parse(input);
  return withTransaction(db, async (client) => {
    const mention = await client.query(
      "UPDATE crm_mentions SET person_item_id = $2 WHERE id = $1 AND person_item_id IS NULL RETURNING id",
      [data.mentionId, data.personId],
    );
    if (!mention.rowCount) throw new AppError("CONFLICT", "Mention introuvable ou déjà rattachée.");
    const from = await client.query(
      `UPDATE crm_links SET from_person_id = $2, from_mention_id = NULL WHERE from_mention_id = $1 AND to_person_id IS DISTINCT FROM $2 RETURNING id`,
      [data.mentionId, data.personId],
    );
    const to = await client.query(
      `UPDATE crm_links SET to_person_id = $2, to_mention_id = NULL WHERE to_mention_id = $1 AND from_person_id IS DISTINCT FROM $2 RETURNING id`,
      [data.mentionId, data.personId],
    );
    // Un lien de la mention vers cette même personne n'a plus de sens une fois rattachée.
    await client.query("DELETE FROM crm_links WHERE from_mention_id = $1 OR to_mention_id = $1", [data.mentionId]);
    await client.query(
      `UPDATE calendar_participants c SET person_item_id = $2, mention_id = NULL WHERE c.mention_id = $1
         AND NOT EXISTS (SELECT 1 FROM calendar_participants x WHERE x.event_item_id = c.event_item_id
                          AND x.occurrence_start = c.occurrence_start AND x.person_item_id = $2)`,
      [data.mentionId, data.personId],
    );
    // Rattacher réunit deux branches : si la personne devenait son propre ancêtre, rien n'est rattaché.
    await assertNotOwnAncestor(client, data.personId);
    await changed(client, actor, "mention", "updated");
    return { links: (from.rowCount ?? 0) + (to.rowCount ?? 0) };
  });
}

// ── Liens orientés ──────────────────────────────────────────────────────────────────────────

const endpoint = z.union([z.strictObject({ personId: z.uuid() }), z.strictObject({ mentionId: z.uuid() })]);
export const linkInput = z.strictObject({
  from: endpoint,
  to: endpoint,
  /** Ce que `from` est pour `to` : « parent » = from est le parent de to. */
  typeId: z.string().min(1).max(60),
  contextId: z
    .string()
    .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/)
    .nullish(),
  ...period,
  note: z.string().trim().max(500).nullish(),
  source: z.enum(SOURCES).default("manual"),
  validation: z.enum(["validated", "suggested"]).default("validated"),
});

const ANCESTRY: Record<string, "up" | "down"> = { parent: "down", "grand-parent": "down", enfant: "up", "petit-enfant": "up" };

/** Les filiations validées, dans un seul sens (aîné → cadet), fiches et mentions confondues. */
const ANCESTRY_EDGES = `SELECT CASE WHEN type_id IN ('parent', 'grand-parent') THEN coalesce(from_person_id, from_mention_id) ELSE coalesce(to_person_id, to_mention_id) END AS elder,
              CASE WHEN type_id IN ('parent', 'grand-parent') THEN coalesce(to_person_id, to_mention_id) ELSE coalesce(from_person_id, from_mention_id) END AS younger
         FROM crm_links WHERE validation = 'validated' AND type_id IN ('parent', 'grand-parent', 'enfant', 'petit-enfant')`;

/**
 * Une filiation impossible (être son propre ancêtre) est refusée, sans rien inventer à la place. Les mentions
 * comptent comme les fiches : un proche sans coordonnées fait partie de l'arbre.
 */
async function assertNoAncestryLoop(db: Queryable, typeId: string, from: string, to: string) {
  const direction = ANCESTRY[typeId];
  if (!direction) return;
  const [elder, younger] = direction === "down" ? [from, to] : [to, from];
  const loop = await db.query(
    `WITH RECURSIVE edges AS (${ANCESTRY_EDGES}),
     up(id) AS (SELECT $1::uuid UNION SELECT e.elder FROM edges e JOIN up ON e.younger = up.id)
     SELECT 1 FROM up WHERE id = $2::uuid`,
    [elder, younger],
  );
  if (loop.rowCount) throw new AppError("CONFLICT", "Cette filiation formerait une boucle avec des liens déjà validés.");
}

async function assertNotOwnAncestor(db: Queryable, id: string) {
  const loop = await db.query(
    `WITH RECURSIVE edges AS (${ANCESTRY_EDGES}),
     up(id) AS (SELECT elder FROM edges WHERE younger = $1::uuid UNION SELECT e.elder FROM edges e JOIN up ON e.younger = up.id)
     SELECT 1 FROM up WHERE id = $1::uuid`,
    [id],
  );
  if (loop.rowCount)
    throw new AppError("CONFLICT", "Ce rattachement formerait une boucle de filiation : vérifie qu'il s'agit de la même personne.");
}

export async function addLink(db: Queryable, input: z.input<typeof linkInput>, actor: Actor) {
  const data = linkInput.parse(input);
  checkPeriod(data.startedOn, data.endedOn);
  const fromPerson = "personId" in data.from ? data.from.personId : null;
  const toPerson = "personId" in data.to ? data.to.personId : null;
  const fromMention = "mentionId" in data.from ? data.from.mentionId : null;
  const toMention = "mentionId" in data.to ? data.to.mentionId : null;
  if ((fromPerson && fromPerson === toPerson) || (fromMention && fromMention === toMention))
    throw new AppError("INVALID_INPUT", "Un lien relie deux personnes différentes.");
  return withTransaction(db, async (client) => {
    await assertActiveType(client, data.typeId);
    if (data.contextId) await assertProject(client, data.contextId);
    await assertNoAncestryLoop(client, data.typeId, (fromPerson ?? fromMention)!, (toPerson ?? toMention)!);
    const row = await client.query<{ id: string }>(
      `INSERT INTO crm_links (from_person_id, from_mention_id, to_person_id, to_mention_id, type_id, context_id, started_on, ended_on, note, source, validation)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING id`,
      [
        fromPerson,
        fromMention,
        toPerson,
        toMention,
        data.typeId,
        data.contextId ?? null,
        data.startedOn ?? null,
        data.endedOn ?? null,
        data.note ?? null,
        data.source,
        data.validation,
      ],
    );
    await changed(client, actor, "link", "created");
    return { id: row.rows[0]!.id };
  });
}

export const decideLinkInput = z.strictObject({ id: z.uuid(), decision: z.enum(["validated", "rejected"]) });

/** Valider ou écarter une suggestion de lien. Une suggestion écartée ne revient pas (elle reste, rejetée). */
export async function decideLink(db: Queryable, input: z.input<typeof decideLinkInput>, actor: Actor) {
  const data = decideLinkInput.parse(input);
  return withTransaction(db, async (client) => {
    if (data.decision === "validated") {
      const link = (
        await client.query<{ type_id: string; a: string; b: string }>(
          `SELECT type_id, coalesce(from_person_id, from_mention_id) AS a, coalesce(to_person_id, to_mention_id) AS b FROM crm_links WHERE id = $1`,
          [data.id],
        )
      ).rows[0];
      if (link) await assertNoAncestryLoop(client, link.type_id, link.a, link.b);
    }
    const row = await client.query("UPDATE crm_links SET validation = $2 WHERE id = $1 AND validation = 'suggested' RETURNING id", [
      data.id,
      data.decision,
    ]);
    if (!row.rowCount) throw new AppError("CONFLICT", "Suggestion introuvable ou déjà traitée.");
    await changed(client, actor, "link", "updated");
    return { decided: true };
  });
}

/** Terminer un lien : il reste dans l'historique, avec sa date de fin. */
export async function endLink(db: Queryable, input: z.input<typeof endInput>, actor: Actor) {
  const data = endInput.parse(input);
  return withTransaction(db, async (client) => {
    const row = await client.query(
      `UPDATE crm_links SET ended_on = $2 WHERE id = $1 AND ended_on IS NULL AND (started_on IS NULL OR started_on <= $2::date) RETURNING id`,
      [data.id, data.endedOn],
    );
    if (!row.rowCount) throw new AppError("CONFLICT", "Lien introuvable, déjà terminé, ou commencé après cette date.");
    await changed(client, actor, "link", "updated");
    return { ended: true };
  });
}

export const declareRelationInput = z.strictObject({
  /** La fiche ou la mention d'où Alex déclare le lien. */
  of: endpoint,
  /** Une fiche, une mention déjà connue, ou un libellé : la mention est alors créée, hors du carnet iCloud. */
  other: z.union([endpoint, z.strictObject({ label: z.string().trim().min(1).max(120) })]),
  /** Ce que l'autre est pour elle (« parent » : l'autre est son parent). */
  typeId: z.string().min(1).max(60),
  contextId: linkInput.shape.contextId,
  ...period,
});

/** Déclarer un lien depuis une fiche, dans le sens où Alex le lit : « [autre] est [type] de [cette personne] ». */
export async function declareRelation(db: Queryable, input: z.input<typeof declareRelationInput>, actor: Actor) {
  const { of, other, ...rest } = declareRelationInput.parse(input);
  return withTransaction(db, async (client) => {
    const from = "label" in other ? { mentionId: (await createMention(client, { label: other.label }, actor)).id } : other;
    return addLink(client, { from, to: of, ...rest }, actor);
  });
}

export async function removeLink(db: Queryable, id: string, actor: Actor) {
  return withTransaction(db, async (client) => {
    const row = await client.query("DELETE FROM crm_links WHERE id = $1 RETURNING id", [id]);
    if (!row.rowCount) throw new AppError("NOT_FOUND", "Lien introuvable.");
    await changed(client, actor, "link", "removed");
    return { removed: true };
  });
}

export type PersonLink = {
  id: string;
  /** « legacy » : lien d'avant, non orienté, lu tel quel. */
  origin: "link" | "legacy";
  other: { kind: "person" | "mention"; id: string; label: string };
  /** Ce que l'autre est pour cette personne (« Parent », « Enfant », « Ami »). */
  role: string;
  typeId: string | null;
  contextId: string | null;
  startedOn: string | null;
  endedOn: string | null;
  source: Source | "legacy";
  validation: Validation;
};

const LEGACY_LABELS: Record<string, string> = {
  famille: "Famille",
  partenaire: "Partenaire",
  ami: "Ami",
  collegue: "Collègue",
  client: "Client",
  autre: "Autre",
};

/**
 * Les liens d'une personne, vus depuis sa fiche : chaque lien orienté lu dans le bon sens (le type
 * décrit `from` pour `to`), plus les anciens liens non orientés. Les suggestions sont à part
 * (`suggestions: true`) ; les liens écartés n'apparaissent jamais.
 */
export async function listPersonLinks(db: Queryable, personId: string, options: { suggestions?: boolean } = {}): Promise<PersonLink[]> {
  const rows = await db.query<{
    id: string;
    viewer_is_from: boolean;
    other_person: string | null;
    other_mention: string | null;
    other_label: string;
    type_id: string;
    label: string;
    reverse_label: string | null;
    context_id: string | null;
    started_on: string | null;
    ended_on: string | null;
    source: Source;
    validation: Validation;
  }>(
    `SELECT l.id, l.from_person_id = $1 AS viewer_is_from,
            CASE WHEN l.from_person_id = $1 THEN l.to_person_id ELSE l.from_person_id END AS other_person,
            CASE WHEN l.from_person_id = $1 THEN l.to_mention_id ELSE l.from_mention_id END AS other_mention,
            coalesce(pi.title, m.label) AS other_label,
            l.type_id, t.label, r.label AS reverse_label, l.context_id, l.started_on::text, l.ended_on::text, l.source, l.validation
       FROM crm_links l
       JOIN crm_relation_types t ON t.id = l.type_id
       LEFT JOIN crm_relation_types r ON r.id = t.reverse_id
       LEFT JOIN items pi ON pi.id = CASE WHEN l.from_person_id = $1 THEN l.to_person_id ELSE l.from_person_id END
       LEFT JOIN crm_mentions m ON m.id = CASE WHEN l.from_person_id = $1 THEN l.to_mention_id ELSE l.from_mention_id END
      WHERE (l.from_person_id = $1 OR l.to_person_id = $1)
        AND l.validation = CASE WHEN $2 THEN 'suggested' ELSE 'validated' END
      ORDER BY l.ended_on IS NOT NULL, t.position, l.created_at`,
    [personId, options.suggestions ?? false],
  );
  const links: PersonLink[] = rows.rows.map((r) => ({
    id: r.id,
    origin: "link",
    other: { kind: r.other_person ? "person" : "mention", id: (r.other_person ?? r.other_mention)!, label: r.other_label },
    // Vu de `from`, l'autre est `to` : son rôle est le type inverse (Camille voit Lou comme « Enfant »).
    role: r.viewer_is_from ? (r.reverse_label ?? r.label) : r.label,
    typeId: r.type_id,
    contextId: r.context_id,
    startedOn: r.started_on,
    endedOn: r.ended_on,
    source: r.source,
    validation: r.validation,
  }));
  if (options.suggestions) return links;
  const legacy = await db.query<{ id: string; other: string; title: string; kind: string; label: string | null }>(
    `SELECT r.id, CASE WHEN r.person_item_id = $1 THEN r.other_item_id ELSE r.person_item_id END AS other, i.title, r.kind, r.label
       FROM crm_relationships r JOIN items i ON i.id = CASE WHEN r.person_item_id = $1 THEN r.other_item_id ELSE r.person_item_id END
      WHERE r.person_item_id = $1 OR r.other_item_id = $1 ORDER BY r.created_at`,
    [personId],
  );
  for (const r of legacy.rows)
    links.push({
      id: r.id,
      origin: "legacy",
      other: { kind: "person", id: r.other, label: r.title },
      role: r.label ?? LEGACY_LABELS[r.kind] ?? r.kind,
      typeId: null,
      contextId: null,
      startedOn: null,
      endedOn: null,
      source: "legacy",
      validation: "validated",
    });
  return links;
}

// ── Identités sur les plateformes, résolution d'un correspondant ────────────────────────────

export const identityInput = z.strictObject({
  personId: z.uuid(),
  platform: z.enum(PLATFORMS),
  value: z.string().trim().min(1).max(500),
  label: z.string().trim().max(60).nullish(),
  isPrimary: z.boolean().default(false),
  source: z.enum(SOURCES).default("manual"),
  validation: z.enum(["validated", "suggested"]).default("validated"),
});

export async function addIdentity(db: Queryable, input: z.input<typeof identityInput>, actor: Actor) {
  const data = identityInput.parse(input);
  return withTransaction(db, async (client) => {
    if (data.isPrimary)
      await client.query("UPDATE crm_identities SET is_primary = false WHERE person_item_id = $1 AND platform = $2", [
        data.personId,
        data.platform,
      ]);
    if (data.validation === "validated" && isForeignProfile(data.platform, data.value))
      throw new AppError("INVALID_INPUT", `Cette adresse n'est pas un profil ${PLATFORM_INFO[data.platform].label}.`);
    const row = await client.query<{ id: string }>(
      `INSERT INTO crm_identities (person_item_id, platform, value, label, is_primary, source, validation)
       VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT DO NOTHING RETURNING id`,
      [data.personId, data.platform, data.value, data.label ?? null, data.isPrimary, data.source, data.validation],
    );
    if (!row.rows[0]) throw new AppError("CONFLICT", "Cette identité est déjà sur la fiche.");
    await changed(client, actor, "identity", "created");
    return { id: row.rows[0].id };
  });
}

export async function removeIdentity(db: Queryable, id: string, actor: Actor) {
  return withTransaction(db, async (client) => {
    const row = await client.query("DELETE FROM crm_identities WHERE id = $1 RETURNING id", [id]);
    if (!row.rowCount) throw new AppError("NOT_FOUND", "Identité introuvable.");
    await changed(client, actor, "identity", "removed");
    return { removed: true };
  });
}

export type Identity = { id: string; platform: IdentityPlatform; value: string; label: string | null; isPrimary: boolean; source: Source };

export async function listIdentities(db: Queryable, personId: string): Promise<Identity[]> {
  const rows = await db.query<{
    id: string;
    platform: IdentityPlatform;
    value: string;
    label: string | null;
    is_primary: boolean;
    source: Source;
  }>(
    `SELECT id, platform, value, label, is_primary, source FROM crm_identities
      WHERE person_item_id = $1 AND validation = 'validated' ORDER BY platform, is_primary DESC, created_at`,
    [personId],
  );
  return rows.rows.map((r) => ({
    id: r.id,
    platform: r.platform,
    value: r.value,
    label: r.label,
    isPrimary: r.is_primary,
    source: r.source,
  }));
}

export const resolveInput = z.strictObject({
  email: z.string().max(320).optional(),
  phone: z.string().max(60).optional(),
  platform: z.enum(PLATFORMS).optional(),
  value: z.string().max(500).optional(),
});

export type Resolution =
  | { status: "found"; personId: string; via: "email" | "phone" | "identity" }
  | { status: "ambiguous"; candidates: { personId: string; label: string; via: "email" | "phone" | "identity" }[] }
  | { status: "none" };

/**
 * Qui est ce correspondant ? Adresse exacte connue, puis numéro normalisé, puis identité de plateforme.
 * Un nom seul ne suffit JAMAIS (deux homonymes restent deux personnes) ; plusieurs candidats : Alex choisit.
 */
export async function resolveCorrespondent(db: Queryable, input: z.input<typeof resolveInput>): Promise<Resolution> {
  const data = resolveInput.parse(input);
  const label = async (ids: string[]) =>
    new Map(
      (await db.query<{ id: string; title: string }>("SELECT id, title FROM items WHERE id = ANY($1)", [ids])).rows.map((r) => [
        r.id,
        r.title,
      ]),
    );
  const decide = async (ids: string[], via: "email" | "phone" | "identity"): Promise<Resolution | null> => {
    const unique = [...new Set(ids)];
    if (unique.length === 1) return { status: "found", personId: unique[0]!, via };
    if (unique.length > 1) {
      const names = await label(unique);
      return { status: "ambiguous", candidates: unique.map((personId) => ({ personId, label: names.get(personId) ?? "", via })) };
    }
    return null;
  };
  const live = `JOIN crm_people p ON p.item_id = x.person_item_id AND p.merged_into IS NULL JOIN items i ON i.id = p.item_id AND i.archived_at IS NULL`;
  const email = data.email ? normalizeEmail(data.email) : null;
  if (email) {
    const rows = await db.query<{ person_item_id: string }>(`SELECT x.person_item_id FROM crm_emails x ${live} WHERE x.email = lower($1)`, [
      data.email!.trim(),
    ]);
    const found = await decide(
      rows.rows.map((r) => r.person_item_id),
      "email",
    );
    if (found) return found;
  }
  const phone = data.phone ? normalizePhone(data.phone) : null;
  if (phone) {
    const people = await db.query<{ item_id: string; phones: { value: string }[] }>(
      `SELECT p.item_id, p.phones FROM crm_people p JOIN items i ON i.id = p.item_id AND i.archived_at IS NULL
        WHERE p.merged_into IS NULL AND jsonb_array_length(p.phones) > 0`,
    );
    const found = await decide(
      people.rows.filter((p) => p.phones.some((ph) => normalizePhone(ph.value) === phone)).map((p) => p.item_id),
      "phone",
    );
    if (found) return found;
  }
  if (data.platform && data.value?.trim()) {
    const rows = await db.query<{ person_item_id: string }>(
      `SELECT x.person_item_id FROM crm_identities x ${live} WHERE x.platform = $1 AND lower(x.value) = lower($2) AND x.validation = 'validated'`,
      [data.platform, data.value.trim()],
    );
    const found = await decide(
      rows.rows.map((r) => r.person_item_id),
      "identity",
    );
    if (found) return found;
  }
  return { status: "none" };
}

// ── Affiliations et organisations suivies ───────────────────────────────────────────────────

export const affiliationInput = z.strictObject({
  personId: z.uuid(),
  organizationId: z.uuid(),
  role: z.string().trim().max(120).nullish(),
  team: z.string().trim().max(120).nullish(),
  ...period,
  status: z.enum(["current", "past", "unconfirmed"]).default("current"),
  source: z.enum(SOURCES).default("manual"),
});

export async function addAffiliation(db: Queryable, input: z.input<typeof affiliationInput>, actor: Actor) {
  const data = affiliationInput.parse(input);
  checkPeriod(data.startedOn, data.endedOn);
  return withTransaction(db, async (client) => {
    const row = await client.query<{ id: string }>(
      `INSERT INTO crm_affiliations (person_item_id, organization_item_id, role, team, started_on, ended_on, status, source)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) ON CONFLICT DO NOTHING RETURNING id`,
      [
        data.personId,
        data.organizationId,
        data.role ?? null,
        data.team ?? null,
        data.startedOn ?? null,
        data.endedOn ?? null,
        data.endedOn ? "past" : data.status,
        data.source,
      ],
    );
    if (!row.rows[0]) throw new AppError("CONFLICT", "Cette personne a déjà une affiliation en cours à cette organisation.");
    await changed(client, actor, "affiliation", "created");
    return { id: row.rows[0].id };
  });
}

/** Une affiliation terminée est gardée (ancien employeur) : on ne la supprime pas. */
export async function endAffiliation(db: Queryable, input: z.input<typeof endInput>, actor: Actor) {
  const data = endInput.parse(input);
  return withTransaction(db, async (client) => {
    const row = await client.query(
      `UPDATE crm_affiliations SET ended_on = $2, status = 'past' WHERE id = $1 AND status <> 'past'
         AND (started_on IS NULL OR started_on <= $2) RETURNING id`,
      [data.id, data.endedOn],
    );
    if (!row.rowCount) throw new AppError("CONFLICT", "Affiliation introuvable, déjà terminée, ou fin avant son début.");
    await changed(client, actor, "affiliation", "updated");
    return { ended: true };
  });
}

export const affiliationRoleInput = z.strictObject({
  personId: z.uuid(),
  organizationId: z.uuid(),
  role: z.string().trim().min(1).max(120),
});

/**
 * Donner un rôle à une personne dans une organisation (coach d'un club, personne de contact d'un sponsor).
 * Une personne déjà rattachée garde son affiliation : seul son rôle change. Sinon l'affiliation est créée.
 */
export async function setAffiliationRole(db: Queryable, input: z.input<typeof affiliationRoleInput>, actor: Actor) {
  const data = affiliationRoleInput.parse(input);
  return withTransaction(db, async (client) => {
    await lockLivePerson(client, data.personId);
    const open = await client.query<{ id: string }>(
      `UPDATE crm_affiliations SET role = $3, validation = 'validated'
        WHERE person_item_id = $1 AND organization_item_id = $2 AND status <> 'past' RETURNING id`,
      [data.personId, data.organizationId, data.role],
    );
    if (open.rows[0]) {
      await changed(client, actor, "affiliation", "updated");
      return { id: open.rows[0].id };
    }
    try {
      return await addAffiliation(client, { ...data, status: "current" }, actor);
    } catch (error) {
      if (foreignKeyConstraint(error)) throw new AppError("NOT_FOUND", "Organisation introuvable.");
      throw error;
    }
  });
}

export const clearAffiliationRoleInput = z.strictObject({ id: z.uuid(), organizationId: z.uuid() });

/**
 * Retirer le rôle d'une personne dans une organisation. Une affiliation ajoutée à la main aujourd'hui, pour
 * quelqu'un dont la fiche ne nomme pas l'organisation, est une erreur de saisie : elle est effacée. Sinon le
 * lien reste dans le parcours de la personne, sans rôle.
 */
export async function clearAffiliationRole(db: Queryable, input: z.input<typeof clearAffiliationRoleInput>, today: string, actor: Actor) {
  const data = clearAffiliationRoleInput.parse(input);
  return withTransaction(db, async (client) => {
    const removed = await client.query(
      `DELETE FROM crm_affiliations a
        WHERE a.id = $1 AND a.organization_item_id = $2 AND a.source = 'manual' AND a.started_on IS NULL
          AND (a.created_at AT TIME ZONE 'Europe/Brussels')::date = $3::date
          AND NOT EXISTS (SELECT 1 FROM item_links l WHERE l.from_item_id = a.person_item_id AND l.to_item_id = a.organization_item_id
                           AND l.relation = 'member_of')`,
      [data.id, data.organizationId, today],
    );
    if (removed.rowCount) {
      await changed(client, actor, "affiliation", "removed");
      return { removed: true };
    }
    const cleared = await client.query(`UPDATE crm_affiliations SET role = NULL WHERE id = $1 AND organization_item_id = $2`, [
      data.id,
      data.organizationId,
    ]);
    if (!cleared.rowCount) throw new AppError("NOT_FOUND");
    await changed(client, actor, "affiliation", "updated");
    return { removed: false };
  });
}

export type Affiliation = {
  id: string;
  personId: string;
  /** Nom de la personne, pour une liste lue depuis l'organisation. */
  person: string;
  organizationId: string;
  organization: string;
  role: string | null;
  team: string | null;
  startedOn: string | null;
  endedOn: string | null;
  status: "current" | "past" | "unconfirmed";
  source: Source;
};

export async function listAffiliations(db: Queryable, filter: { personId?: string; organizationId?: string }): Promise<Affiliation[]> {
  const rows = await db.query<{
    id: string;
    person_item_id: string;
    person: string;
    organization_item_id: string;
    organization: string;
    role: string | null;
    team: string | null;
    started_on: string | null;
    ended_on: string | null;
    status: Affiliation["status"];
    source: Source;
  }>(
    `SELECT a.id, a.person_item_id, pi.title AS person, a.organization_item_id, i.title AS organization, a.role, a.team,
            a.started_on::text, a.ended_on::text, a.status, a.source
       FROM crm_affiliations a JOIN items i ON i.id = a.organization_item_id JOIN items pi ON pi.id = a.person_item_id
      WHERE ($1::uuid IS NULL OR a.person_item_id = $1) AND ($2::uuid IS NULL OR a.organization_item_id = $2) AND a.validation <> 'rejected'
      ORDER BY a.status = 'past', a.ended_on DESC NULLS FIRST, a.started_on DESC NULLS LAST`,
    [filter.personId ?? null, filter.organizationId ?? null],
  );
  return rows.rows.map((r) => ({
    id: r.id,
    personId: r.person_item_id,
    person: r.person,
    organizationId: r.organization_item_id,
    organization: r.organization,
    role: r.role,
    team: r.team,
    startedOn: r.started_on,
    endedOn: r.ended_on,
    status: r.status,
    source: r.source,
  }));
}

export const organizationProjectInput = z.strictObject({
  organizationId: z.uuid(),
  contextId: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/),
  relation: z.enum(ORGANIZATION_PROJECT_RELATIONS),
  label: z.string().trim().max(60).nullish(),
  contactPersonId: z.uuid().nullish(),
  ...period,
  source: z.enum(SOURCES).default("manual"),
});

/** Relier une organisation à un projet existant, explicitement : c'est ce qui en fait une organisation suivie. */
export async function linkOrganizationToProject(db: Queryable, input: z.input<typeof organizationProjectInput>, actor: Actor) {
  const data = organizationProjectInput.parse(input);
  checkPeriod(data.startedOn, data.endedOn);
  return withTransaction(db, async (client) => {
    await assertProject(client, data.contextId);
    const row = await client.query<{ id: string }>(
      `INSERT INTO crm_organization_projects (organization_item_id, context_id, relation, label, contact_person_id, started_on, ended_on, source)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) ON CONFLICT DO NOTHING RETURNING id`,
      [
        data.organizationId,
        data.contextId,
        data.relation,
        data.label ?? null,
        data.contactPersonId ?? null,
        data.startedOn ?? null,
        data.endedOn ?? null,
        data.source,
      ],
    );
    if (!row.rows[0]) throw new AppError("CONFLICT", "Ce lien existe déjà pour ce projet.");
    await changed(client, actor, "organization_project", "created");
    return { id: row.rows[0].id };
  });
}

export async function endOrganizationProject(db: Queryable, input: z.input<typeof endInput>, actor: Actor) {
  const data = endInput.parse(input);
  return withTransaction(db, async (client) => {
    const row = await client.query(
      `UPDATE crm_organization_projects SET ended_on = $2 WHERE id = $1 AND ended_on IS NULL AND (started_on IS NULL OR started_on <= $2) RETURNING id`,
      [data.id, data.endedOn],
    );
    if (!row.rowCount) throw new AppError("CONFLICT", "Lien introuvable, déjà terminé, ou fin avant son début.");
    await changed(client, actor, "organization_project", "updated");
    return { ended: true };
  });
}

export type FollowedOrganization = { id: string; name: string; projects: { contextId: string; relation: string }[] };

/**
 * Les organisations suivies (C7) : reliées explicitement à au moins un projet existant, non archivé.
 * Un employeur seul, un nom lu dans une signature ou une organisation sans lien en cours n'en font pas partie.
 */
export async function followedOrganizations(db: Queryable): Promise<FollowedOrganization[]> {
  const contexts = new Map((await listContexts(db)).map((c) => [c.id, c]));
  const rows = await db.query<{ id: string; name: string; context_id: string; relation: string }>(
    `SELECT o.item_id AS id, i.title AS name, op.context_id, op.relation
       FROM crm_organization_projects op
       JOIN crm_organizations o ON o.item_id = op.organization_item_id
       JOIN items i ON i.id = o.item_id AND i.archived_at IS NULL
      WHERE op.ended_on IS NULL AND op.validation = 'validated'
      ORDER BY lower(i.title), op.context_id`,
  );
  const byId = new Map<string, FollowedOrganization>();
  for (const r of rows.rows) {
    const context = contexts.get(r.context_id);
    if (!context || context.archived_at || !isProjectContext(context)) continue;
    const org = byId.get(r.id) ?? { id: r.id, name: r.name, projects: [] };
    org.projects.push({ contextId: r.context_id, relation: r.relation });
    byId.set(r.id, org);
  }
  return [...byId.values()];
}

export const organizationLinkInput = z.strictObject({
  fromOrganizationId: z.uuid(),
  toOrganizationId: z.uuid(),
  kind: z.enum(["maison-mere", "partenariat", "membre", "autre"]),
  ...period,
  evidence: z.string().trim().max(500).nullish(),
  source: z.enum(SOURCES).default("manual"),
});

/** Lien entre organisations, avec justificatif : un collaborateur commun n'en établit jamais un. */
export async function linkOrganizations(db: Queryable, input: z.input<typeof organizationLinkInput>, actor: Actor) {
  const data = organizationLinkInput.parse(input);
  checkPeriod(data.startedOn, data.endedOn);
  if (data.fromOrganizationId === data.toOrganizationId) throw new AppError("INVALID_INPUT", "Choisis deux organisations différentes.");
  return withTransaction(db, async (client) => {
    const row = await client.query<{ id: string }>(
      `INSERT INTO crm_organization_links (from_organization_id, to_organization_id, kind, started_on, ended_on, evidence, source)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
      [
        data.fromOrganizationId,
        data.toOrganizationId,
        data.kind,
        data.startedOn ?? null,
        data.endedOn ?? null,
        data.evidence ?? null,
        data.source,
      ],
    );
    await changed(client, actor, "organization_link", "created");
    return { id: row.rows[0]!.id };
  });
}

/** Un poste ou une fonction, avec le nom de l'organisation tel qu'Alex l'écrit (V7, étape 14A). */
export const declareAffiliationInput = z.strictObject({
  personId: z.uuid(),
  organization: z.string().trim().min(1).max(200),
  role: z
    .string()
    .trim()
    .max(120)
    .nullish()
    .transform((v) => v || null),
  ...period,
  /** Terminée, même sans date connue. */
  past: z.boolean().default(false),
});

export async function declareAffiliation(db: Queryable, input: z.input<typeof declareAffiliationInput>, actor: Actor) {
  const { organization, past, ...data } = declareAffiliationInput.parse(input);
  return withTransaction(db, async (client) => {
    await lockLivePerson(client, data.personId);
    const organizationId = await ensureOrganization(client, organization, actor);
    return addAffiliation(client, { ...data, organizationId, status: past ? "past" : "current" }, actor);
  });
}
