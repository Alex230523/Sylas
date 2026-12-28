import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * Index et clé primaire ajoutés après l'audit du 27/12/2026 (migration 202612271828) : chacun sert une requête
 * ou une suppression précise. On vérifie qu'ils existent et que PostgreSQL peut s'en servir pour ces requêtes-là.
 */
let db: TestDatabase;
const ID = "11111111-1111-4111-8111-111111111111";

beforeAll(async () => {
  db = await createTestDatabase("audit_index");
});
afterAll(async () => {
  await db?.drop();
});

/** Le plan d'une requête quand le parcours complet de la table est découragé : dit si un index convient. */
async function plan(sql: string): Promise<string> {
  const client = await db.pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL enable_seqscan = off");
    const rows = (await client.query<{ "QUERY PLAN": string }>(`EXPLAIN ${sql}`)).rows;
    return rows.map((r) => r["QUERY PLAN"]).join("\n");
  } finally {
    await client.query("ROLLBACK");
    client.release();
  }
}

describe("index de l'audit du 27/12/2026", () => {
  it.each([
    // Purge d'une conversation : les quatre tables qui visent message_entries.
    ["commitments_proof_entry", `SELECT 1 FROM commitments WHERE proof_entry_id = '${ID}'`],
    ["message_drafts_reply_to", `SELECT 1 FROM message_drafts WHERE reply_to_entry = '${ID}'`],
    ["message_sends_entry", `SELECT 1 FROM message_sends WHERE entry_id = '${ID}'`],
    ["mail_followup_decisions_entry", `SELECT 1 FROM mail_followup_decisions WHERE entry_id = '${ID}'`],
    // Requêtes du code : conversations d'une personne, d'un projet ; relations d'une fiche ; mention rattachée.
    ["message_threads_person", `SELECT id FROM message_threads t WHERE t.person_id = '${ID}' AND t.excluded_at IS NULL`],
    ["message_threads_context", `SELECT id FROM message_threads t WHERE t.context_id = 'perso'`],
    ["crm_relationships_person", `SELECT id FROM crm_relationships WHERE person_item_id = '${ID}' OR other_item_id = '${ID}'`],
    ["crm_links_from_mention", `SELECT id FROM crm_links WHERE from_mention_id = '${ID}'`],
    ["crm_links_to_mention", `SELECT id FROM crm_links WHERE to_mention_id = '${ID}'`],
    ["calendar_participants_by_mention", `SELECT id FROM calendar_participants c WHERE c.mention_id = '${ID}'`],
  ])("%s existe et sert sa requête", async (index, sql) => {
    const found = await db.pool.query(`SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND indexname = $1`, [index]);
    expect(found.rowCount).toBe(1);
    expect(await plan(sql)).toContain(index);
  });

  it("toutes les tables ont une clé primaire", async () => {
    const without = await db.pool.query<{ tablename: string }>(
      `SELECT t.tablename FROM pg_tables t
        WHERE t.schemaname = 'public'
          AND NOT EXISTS (SELECT 1 FROM pg_constraint c WHERE c.conrelid = format('%I.%I', t.schemaname, t.tablename)::regclass AND c.contype = 'p')
        ORDER BY 1`,
    );
    expect(without.rows.map((r) => r.tablename)).toEqual([]);
  });

  it("commitment_sources donne un identifiant à chaque source sans que le code le fournisse", async () => {
    const column = await db.pool.query<{ column_default: string | null; is_nullable: string }>(
      `SELECT column_default, is_nullable FROM information_schema.columns WHERE table_name = 'commitment_sources' AND column_name = 'id'`,
    );
    expect(column.rows[0]).toEqual({ column_default: "gen_random_uuid()", is_nullable: "NO" });
  });
});
