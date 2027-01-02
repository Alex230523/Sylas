import { z } from "zod";
import { AppError } from "../../lib/errors";
import { foreignKeyConstraint, withTransaction, type PoolClient, type Queryable } from "../../lib/db";
import type { Actor } from "../../lib/audit/audit";
import { emitEvent } from "../../lib/events/events";
import { createItem, updateItem } from "../../lib/items/items";
import { linkItems, unlinkItems } from "../../lib/items/links";
import { matchName } from "./format";
import { ORGANIZATION_KINDS, ORGANIZATION_PROFILE_KEYS, type OrganizationKind, type OrganizationProfile } from "./catalog";

/**
 * Organisations du CRM (élément organization).
 *
 * Une organisation naît de deux façons : Alex la crée, ou une fiche de
 * contact porte un nom d'organisation encore inconnu. Le lien « Membre de »
 * d'une personne suit TOUJOURS le champ « organisation » de sa fiche : il est
 * recalculé à chaque changement (iPhone ou SYLAS), c'est la fiche qui fait foi.
 * Le nom d'une organisation vient donc des fiches : il ne se renomme pas dans
 * SYLAS (sinon les fiches et l'organisation se contrediraient).
 */
export type Organization = {
  id: string;
  name: string;
  notes: string | null;
  website: string | null;
  emailDomain: string | null;
  contextId: string | null;
  contextLabel: string | null;
  contextColor: string | null;
  memberCount: number;
  /** Type choisi par Alex : il décide des champs proposés sur la page. */
  kind: OrganizationKind | null;
  /** Champs du profil, tous types confondus : changer de type n'en efface aucun. */
  profile: OrganizationProfile;
};

type OrganizationRecord = {
  item_id: string;
  title: string;
  summary: string | null;
  website: string | null;
  email_domain: string | null;
  context_id: string | null;
  context_label: string | null;
  context_color: string | null;
  member_count: number;
  kind: OrganizationKind | null;
  profile: OrganizationProfile;
};

const SELECT_ORGANIZATION = `
  SELECT o.item_id, i.title, i.summary, o.website, o.email_domain, o.kind, o.profile, i.context_id, ctx.label AS context_label, ctx.color AS context_color,
         (SELECT count(*) FROM item_links l JOIN items p ON p.id = l.from_item_id
           WHERE l.to_item_id = o.item_id AND l.relation = 'member_of' AND p.archived_at IS NULL)::int AS member_count
    FROM crm_organizations o
    JOIN items i ON i.id = o.item_id
    LEFT JOIN contexts ctx ON ctx.id = i.context_id`;

function toOrganization(r: OrganizationRecord): Organization {
  return {
    id: r.item_id,
    name: r.title,
    notes: r.summary,
    website: r.website,
    emailDomain: r.email_domain,
    contextId: r.context_id,
    contextLabel: r.context_label,
    contextColor: r.context_color,
    memberCount: r.member_count,
    kind: r.kind,
    profile: r.profile,
  };
}

export async function listOrganizations(db: Queryable): Promise<Organization[]> {
  const rows = await db.query<OrganizationRecord>(`${SELECT_ORGANIZATION} WHERE i.archived_at IS NULL ORDER BY o.match_name`);
  return rows.rows.map(toOrganization);
}

export async function getOrganization(db: Queryable, id: string): Promise<Organization | undefined> {
  if (!z.uuid().safeParse(id).success) return undefined;
  const row = (await db.query<OrganizationRecord>(`${SELECT_ORGANIZATION} WHERE o.item_id = $1 AND i.archived_at IS NULL`, [id])).rows[0];
  return row ? toOrganization(row) : undefined;
}

const contextIdSchema = z
  .string()
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/)
  .nullish();
const domainSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/, "domaine attendu, ex. tigerstorm.be")
  .nullish();

export const organizationInputSchema = z.object({
  name: z.string().trim().min(1).max(200),
  notes: z.string().trim().max(5000).nullish(),
  website: z
    .url({ protocol: /^https?$/ })
    .max(500)
    .nullish(),
  emailDomain: domainSchema,
  contextId: contextIdSchema,
  kind: z.enum(ORGANIZATION_KINDS).nullish(),
  /** Seuls les champs envoyés changent ; `null` ou un texte vide efface le champ. */
  profile: z
    .partialRecord(
      z.enum(ORGANIZATION_PROFILE_KEYS),
      z
        .string()
        .trim()
        .max(300)
        .nullable()
        .transform((v) => v || null),
    )
    .optional(),
});

/** Écrit le type et fusionne les champs du profil ; rien n'est touché si ni l'un ni l'autre n'est envoyé. */
async function writeProfile(
  client: PoolClient,
  id: string,
  data: { kind?: OrganizationKind | null; profile?: Partial<Record<string, string | null>> },
  actor: Actor,
): Promise<void> {
  const fields: string[] = [];
  if (data.kind !== undefined) {
    await client.query(`UPDATE crm_organizations SET kind = $2 WHERE item_id = $1`, [id, data.kind ?? null]);
    fields.push("kind");
  }
  if (data.profile && Object.keys(data.profile).length) {
    await client.query(`UPDATE crm_organizations SET profile = jsonb_strip_nulls(profile || $2::jsonb) WHERE item_id = $1`, [
      id,
      JSON.stringify(data.profile),
    ]);
    fields.push("profile");
  }
  if (fields.length) await emitEvent(client, { type: "item.updated", actor, itemId: id, payload: { fields } });
}

export const organizationPatchSchema = organizationInputSchema
  .omit({ name: true })
  .partial()
  .refine((v) => Object.keys(v).length > 0, "rien à modifier");

/** Organisation de ce nom (réduit), créée si elle n'existe pas encore. */
export async function ensureOrganization(client: PoolClient, name: string, actor: Actor): Promise<string> {
  const key = matchName(name);
  const existing = (
    await client.query<{ item_id: string; archived: boolean }>(
      `SELECT o.item_id, i.archived_at IS NOT NULL AS archived FROM crm_organizations o JOIN items i ON i.id = o.item_id WHERE o.match_name = $1`,
      [key],
    )
  ).rows[0];
  if (existing) {
    // Une organisation archivée revient dès qu'une fiche la nomme à nouveau.
    if (existing.archived) {
      await client.query(`UPDATE items SET archived_at = NULL WHERE id = $1`, [existing.item_id]);
      await emitEvent(client, { type: "item.updated", actor, itemId: existing.item_id, payload: { fields: ["archived"] } });
    }
    return existing.item_id;
  }
  const item = await createItem(client, { kind: "organization", title: name.trim().slice(0, 200) }, actor);
  await client.query(`INSERT INTO crm_organizations (item_id, match_name) VALUES ($1, $2)`, [item.id, key]);
  return item.id;
}

export async function createOrganization(
  db: Queryable,
  input: z.input<typeof organizationInputSchema>,
  actor: Actor,
): Promise<Organization> {
  const data = organizationInputSchema.parse(input);
  try {
    return await withTransaction(db, async (client) => {
      const id = await ensureOrganization(client, data.name, actor);
      await client.query(`UPDATE crm_organizations SET website = $2, email_domain = $3 WHERE item_id = $1`, [
        id,
        data.website ?? null,
        data.emailDomain ?? null,
      ]);
      await updateItem(client, id, { summary: data.notes ?? null, contextId: data.contextId ?? null }, actor);
      // Retrouver une organisation par son nom ne doit pas lui retirer son type : il ne s'écrit que s'il est donné.
      await writeProfile(client, id, { kind: data.kind ?? undefined, profile: data.profile }, actor);
      return (await getOrganization(client, id))!;
    });
  } catch (error) {
    if (foreignKeyConstraint(error)) throw new AppError("INVALID_INPUT", "contexte introuvable");
    throw error;
  }
}

export async function updateOrganization(
  db: Queryable,
  id: string,
  patch: z.input<typeof organizationPatchSchema>,
  actor: Actor,
): Promise<Organization> {
  const data = organizationPatchSchema.parse(patch);
  try {
    return await withTransaction(db, async (client) => {
      const current = await getOrganization(client, id);
      if (!current) throw new AppError("NOT_FOUND");
      if (data.website !== undefined || data.emailDomain !== undefined) {
        await client.query(`UPDATE crm_organizations SET website = $2, email_domain = $3 WHERE item_id = $1`, [
          id,
          data.website === undefined ? current.website : (data.website ?? null),
          data.emailDomain === undefined ? current.emailDomain : (data.emailDomain ?? null),
        ]);
      }
      const itemPatch: { summary?: string | null; contextId?: string | null } = {};
      if (data.notes !== undefined) itemPatch.summary = data.notes ?? null;
      if (data.contextId !== undefined) itemPatch.contextId = data.contextId ?? null;
      if (Object.keys(itemPatch).length) await updateItem(client, id, itemPatch, actor);
      await writeProfile(client, id, { kind: data.kind, profile: data.profile }, actor);
      return (await getOrganization(client, id))!;
    });
  } catch (error) {
    if (foreignKeyConstraint(error)) throw new AppError("INVALID_INPUT", "contexte introuvable");
    throw error;
  }
}

/**
 * Aligne le lien « Membre de » d'une personne sur l'organisation de sa fiche :
 * lien vers la bonne organisation (créée au besoin), anciens liens retirés.
 */
export async function syncMembership(client: PoolClient, personId: string, organization: string | null, actor: Actor): Promise<void> {
  const target = organization?.trim() ? await ensureOrganization(client, organization, actor) : null;
  const current = await client.query<{ id: string; to_item_id: string }>(
    `SELECT id, to_item_id FROM item_links WHERE from_item_id = $1 AND relation = 'member_of'`,
    [personId],
  );
  for (const link of current.rows) {
    if (link.to_item_id !== target) await unlinkItems(client, link.id, actor);
  }
  if (target && !current.rows.some((l) => l.to_item_id === target)) {
    await linkItems(client, { fromItemId: personId, toItemId: target, relation: "member_of" }, actor);
  }
}
