import type { Pool, PoolClient } from "./index";

/**
 * Une lecture faite pour un proche (lot 16, ADR 0046) : dans une transaction
 * en lecture seule, sous le rôle `sylas_member` (migration 0041), avec le
 * proche posé pour les règles de Row-Level Security. La base ne lui rend
 * alors que les colonnes accordées et les lignes que ses espaces ouvrent —
 * une seconde barrière, sous celle du code.
 *
 * La connexion n'est jamais rendue au pool dans un état douteux : en cas
 * d'erreur, elle est détruite plutôt que réutilisée.
 */
export async function withMemberScope<T>(pool: Pool, userId: string, read: (db: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  let broken = false;
  try {
    await client.query("BEGIN READ ONLY");
    await client.query("SET LOCAL ROLE sylas_member");
    await client.query("SELECT set_config('sylas.member_id', $1, true)", [userId]);
    const result = await read(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    broken = true;
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release(broken);
  }
}
