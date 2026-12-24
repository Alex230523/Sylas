import { z } from "zod";
import type { Actor } from "../../lib/audit/audit";
import { withTransaction, type PoolClient, type Queryable } from "../../lib/db";
import { AppError } from "../../lib/errors";
import { emitEvent } from "../../lib/events/events";
import { PERSON_FIELD_IDS, fieldInfo, timeIn, type PersonFact, type PersonField } from "./person-fields";

/** Champs complémentaires d'une fiche (V7, étape 14A) : écrits par Alex seulement, propres à SYLAS. */

const MAX_FACTS = 200;

/** La fiche existe et n'est ni fusionnée ni archivée ; verrouillée le temps de l'écriture. */
export async function lockLivePerson(client: PoolClient, personId: string) {
  const person = await client.query(
    `SELECT 1 FROM crm_people p JOIN items i ON i.id = p.item_id
      WHERE p.item_id = $1 AND p.merged_into IS NULL AND i.archived_at IS NULL FOR UPDATE OF p`,
    [personId],
  );
  if (!person.rowCount) throw new AppError("NOT_FOUND", "Fiche introuvable.");
}

export async function listFacts(db: Queryable, personId: string): Promise<PersonFact[]> {
  const rows = await db.query<{
    id: string;
    field: PersonField;
    value: string;
    detail: string | null;
    is_primary: boolean;
    updated_at: Date;
  }>(
    `SELECT id, field, value, detail, is_primary, updated_at FROM crm_person_facts WHERE person_item_id = $1
      ORDER BY array_position($2::text[], field), is_primary DESC, created_at, id`,
    [personId, PERSON_FIELD_IDS],
  );
  return rows.rows
    .filter((r) => PERSON_FIELD_IDS.includes(r.field))
    .map((r) => ({ id: r.id, field: r.field, value: r.value, detail: r.detail, isPrimary: r.is_primary, updatedAt: r.updated_at }));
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
    const primary = info.many && data.isPrimary;
    if (primary)
      await client.query("UPDATE crm_person_facts SET is_primary = false WHERE person_item_id = $1 AND field = $2 AND is_primary", [
        data.personId,
        data.field,
      ]);
    const detail = info.detail ? data.detail : null;
    const row = data.id
      ? await client.query<{ id: string }>(
          `UPDATE crm_person_facts SET value = $4, detail = $5, is_primary = $6
            WHERE id = $1 AND person_item_id = $2 AND field = $3 RETURNING id`,
          [data.id, data.personId, data.field, data.value, detail, primary],
        )
      : await client.query<{ id: string }>(
          `INSERT INTO crm_person_facts (person_item_id, field, value, detail, is_primary) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
          [data.personId, data.field, data.value, detail, primary],
        );
    if (!row.rows[0]) throw new AppError("NOT_FOUND", "Ce détail n'existe plus.");
    await emitEvent(client, { type: "crm.identity_changed", actor, payload: { entity: "fact", action: data.id ? "updated" : "created" } });
    return { id: row.rows[0].id };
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
