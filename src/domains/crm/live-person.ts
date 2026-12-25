import type { PoolClient } from "../../lib/db";
import { AppError } from "../../lib/errors";

/** La fiche existe et n'est ni fusionnée ni archivée ; verrouillée le temps de l'écriture. */
export async function lockLivePerson(client: PoolClient, personId: string) {
  const person = await client.query(
    `SELECT 1 FROM crm_people p JOIN items i ON i.id = p.item_id
      WHERE p.item_id = $1 AND p.merged_into IS NULL AND i.archived_at IS NULL FOR UPDATE OF p`,
    [personId],
  );
  if (!person.rowCount) throw new AppError("NOT_FOUND", "Fiche introuvable.");
}
