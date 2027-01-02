import { z } from "zod";
import type { Actor } from "../../lib/audit/audit";
import { withTransaction, type Queryable } from "../../lib/db";
import { AppError } from "../../lib/errors";
import { emitEvent } from "../../lib/events/events";
import { declareRelation } from "./identities";
import { lockLivePerson } from "./live-person";
import { PERSON_FIELD_IDS, fieldInfo, timeIn, type PersonFact, type PersonField } from "./person-fields";

/** Champs complémentaires d'une fiche (V7, étape 14A) : écrits par Alex seulement, propres à SYLAS. */

const MAX_FACTS = 200;

export async function listFacts(db: Queryable, personId: string): Promise<PersonFact[]> {
  const rows = await db.query<{
    id: string;
    field: PersonField;
    value: string;
    detail: string | null;
    is_primary: boolean;
    updated_at: Date;
    linked_id: string | null;
    linked_name: string | null;
  }>(
    // Une fiche liée archivée, fusionnée ou devenue celle-ci n'est plus un lien : le nom noté reste.
    `SELECT f.id, f.field, f.value, f.detail, f.is_primary, f.updated_at, i.id AS linked_id, i.title AS linked_name
       FROM crm_person_facts f LEFT JOIN items i ON i.id = f.linked_person_id AND i.archived_at IS NULL AND i.id <> f.person_item_id
      WHERE f.person_item_id = $1
      ORDER BY array_position($2::text[], f.field), f.is_primary DESC, f.created_at, f.id`,
    [personId, PERSON_FIELD_IDS],
  );
  return rows.rows
    .filter((r) => PERSON_FIELD_IDS.includes(r.field))
    .map((r) => ({
      id: r.id,
      field: r.field,
      value: r.value,
      detail: r.detail,
      isPrimary: r.is_primary,
      updatedAt: r.updated_at,
      linked: r.linked_id ? { id: r.linked_id, name: r.linked_name! } : null,
    }));
}

export const factInput = z
  .strictObject({
    personId: z.uuid(),
    /** Absent : nouvelle valeur ; présent : correction de celle-ci. */
    id: z.uuid().nullish(),
    field: z.enum(PERSON_FIELD_IDS),
    value: z.string().trim().min(1).max(500),
    detail: z
      .string()
      .trim()
      .max(200)
      .nullish()
      .transform((v) => v || null),
    isPrimary: z.boolean().default(false),
    /** La fiche de ce proche, pour les champs qui désignent quelqu'un. */
    linkedPersonId: z.uuid().nullish(),
    /** Déclarer aussi le lien correspondant (partenaire, enfant) : le même que dans « Relations », jamais un second. */
    declareRelation: z.boolean().default(false),
  })
  .superRefine((data, ctx) => {
    const { input } = fieldInfo(data.field);
    if (input === "date" && !z.iso.date().safeParse(data.value).success)
      ctx.addIssue({ code: "custom", path: ["value"], message: "Choisis une date." });
    if (input === "timezone" && !timeIn(data.value))
      ctx.addIssue({ code: "custom", path: ["value"], message: "Fuseau inconnu : écris par exemple Europe/Brussels." });
  });

export async function saveFact(db: Queryable, input: z.input<typeof factInput>, actor: Actor): Promise<{ id: string }> {
  const data = factInput.parse(input);
  const info = fieldInfo(data.field);
  return withTransaction(db, async (client) => {
    await lockLivePerson(client, data.personId);
    const others = await client.query<{ field: string; value: string }>(
      "SELECT field, value FROM crm_person_facts WHERE person_item_id = $1 AND ($2::uuid IS NULL OR id <> $2)",
      [data.personId, data.id ?? null],
    );
    if (others.rows.length >= MAX_FACTS) throw new AppError("CONFLICT", "Cette fiche a déjà beaucoup de détails.");
    const same = others.rows.filter((r) => r.field === data.field);
    if (!info.many && same.length) throw new AppError("CONFLICT", `« ${info.label} » est déjà rempli : corrige la valeur existante.`);
    if (same.some((r) => r.value.trim().toLowerCase() === data.value.toLowerCase()))
      throw new AppError("CONFLICT", "Cette valeur est déjà sur la fiche.");
    const linked = info.person ? (data.linkedPersonId ?? null) : null;
    if (linked === data.personId) throw new AppError("INVALID_INPUT", "Une fiche ne se relie pas à elle-même.");
    if (linked) await lockLivePerson(client, linked);
    const primary = info.many && data.isPrimary;
    if (primary)
      await client.query("UPDATE crm_person_facts SET is_primary = false WHERE person_item_id = $1 AND field = $2 AND is_primary", [
        data.personId,
        data.field,
      ]);
    const detail = info.detail ? data.detail : null;
    const row = data.id
      ? await client.query<{ id: string }>(
          `UPDATE crm_person_facts SET value = $4, detail = $5, is_primary = $6, linked_person_id = $7
            WHERE id = $1 AND person_item_id = $2 AND field = $3 RETURNING id`,
          [data.id, data.personId, data.field, data.value, detail, primary, linked],
        )
      : await client.query<{ id: string }>(
          `INSERT INTO crm_person_facts (person_item_id, field, value, detail, is_primary, linked_person_id) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
          [data.personId, data.field, data.value, detail, primary, linked],
        );
    if (!row.rows[0]) throw new AppError("NOT_FOUND", "Ce détail n'existe plus.");
    const typeId = info.person?.typeId;
    if (linked && typeId && data.declareRelation) {
      const known = await client.query(
        `SELECT 1 FROM crm_links WHERE validation = 'validated' AND ended_on IS NULL
            AND (from_person_id, to_person_id) IN (($1, $2), ($2, $1)) AND type_id IN ($3, coalesce((SELECT reverse_id FROM crm_relation_types WHERE id = $3), $3))`,
        [data.personId, linked, typeId],
      );
      if (!known.rowCount) await declareRelation(client, { of: { personId: data.personId }, other: { personId: linked }, typeId }, actor);
    }
    await emitEvent(client, { type: "crm.identity_changed", actor, payload: { entity: "fact", action: data.id ? "updated" : "created" } });
    return { id: row.rows[0].id };
  });
}

export const nicknameInput = z
  .string()
  .trim()
  .max(80)
  .nullish()
  .transform((v) => (v === undefined ? undefined : v || null));

/**
 * Le surnom montré à côté du nom (2 janvier 2027) : le surnom principal de la fiche. Un autre texte le remplace, un
 * surnom déjà noté devient le principal, rien l'efface. Les autres surnoms de « Détails » ne bougent pas.
 */
export async function setNickname(db: Queryable, personId: string, value: string | null, actor: Actor): Promise<void> {
  await withTransaction(db, async (client) => {
    await lockLivePerson(client, personId);
    const rows = (
      await client.query<{ id: string; value: string; is_primary: boolean }>(
        `SELECT id, value, is_primary FROM crm_person_facts WHERE person_item_id = $1 AND field = 'nickname'
          ORDER BY is_primary DESC, created_at, id`,
        [personId],
      )
    ).rows;
    const shown = rows[0];
    if (value === null) {
      if (!shown) return;
      await client.query("DELETE FROM crm_person_facts WHERE id = $1", [shown.id]);
    } else {
      const known = rows.find((r) => r.value.trim().toLowerCase() === value.toLowerCase());
      if (known && known.id === shown?.id && known.value === value) return;
      await client.query("UPDATE crm_person_facts SET is_primary = false WHERE person_item_id = $1 AND field = 'nickname' AND is_primary", [
        personId,
      ]);
      if (known) await client.query("UPDATE crm_person_facts SET value = $2, is_primary = true WHERE id = $1", [known.id, value]);
      else if (shown) await client.query("UPDATE crm_person_facts SET value = $2, is_primary = true WHERE id = $1", [shown.id, value]);
      else
        await client.query("INSERT INTO crm_person_facts (person_item_id, field, value, is_primary) VALUES ($1, 'nickname', $2, true)", [
          personId,
          value,
        ]);
    }
    await emitEvent(client, {
      type: "crm.identity_changed",
      actor,
      payload: { entity: "fact", action: value === null ? "removed" : "updated" },
    });
  });
}

export async function removeFact(db: Queryable, id: string, actor: Actor) {
  return withTransaction(db, async (client) => {
    const row = await client.query("DELETE FROM crm_person_facts WHERE id = $1", [id]);
    if (!row.rowCount) throw new AppError("NOT_FOUND", "Ce détail n'existe plus.");
    await emitEvent(client, { type: "crm.identity_changed", actor, payload: { entity: "fact", action: "removed" } });
    return { removed: true };
  });
}
