import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { migrate, migrationStatus, readMigrationFiles, TRACKED_EXTENSIONS, updateExtensions } from "@/lib/db/migrations";
import { createScratchDatabase, MIGRATIONS_DIR, type ScratchDatabase } from "../support/database";

/** Migrateur : idempotent, refuse une migration modifiée, base en UTF-8 (db/README.md). */
let scratch: ScratchDatabase;
let client: pg.Client;

beforeAll(async () => {
  scratch = await createScratchDatabase("migrations");
  client = new pg.Client({ connectionString: scratch.url });
  await client.connect();
});
afterAll(async () => {
  await client?.end();
  await scratch?.drop();
});

describe("migrations", () => {
  it("sont toutes appliquées et marquent le socle", async () => {
    const files = await readMigrationFiles(MIGRATIONS_DIR);
    const states = await migrationStatus(client, MIGRATIONS_DIR);
    expect(states).toEqual(files.map((f) => ({ name: f.name, state: "applied" })));
    const marker = await client.query(`SELECT value FROM platform_metadata WHERE key = 'foundation'`);
    expect(marker.rows[0]).toEqual({ value: "lot-00" });
  });

  it("mettent les extensions à la version fournie par le serveur, puis ne refont rien", async () => {
    await updateExtensions(client);
    const stale = await client.query(
      `SELECT e.extname FROM pg_extension e JOIN pg_available_extensions a ON a.name = e.extname
        WHERE e.extname = ANY($1::text[]) AND e.extversion IS DISTINCT FROM a.default_version`,
      [[...TRACKED_EXTENSIONS]],
    );
    expect(stale.rows).toEqual([]);
    expect(await updateExtensions(client)).toEqual([]);
  });

  it("ne réappliquent rien la deuxième fois", async () => {
    expect(await migrate(client, MIGRATIONS_DIR)).toEqual([]);
  });

  it("refusent une migration modifiée après application", async () => {
    await client.query(`UPDATE schema_migrations SET checksum = 'modifiee' WHERE name = '0001_foundation.sql'`);
    try {
      await expect(migrate(client, MIGRATIONS_DIR)).rejects.toThrow(/Migration modifiée après application : 0001_foundation.sql/);
      expect((await migrationStatus(client, MIGRATIONS_DIR))[0]).toEqual({ name: "0001_foundation.sql", state: "modified" });
    } finally {
      const [file] = await readMigrationFiles(MIGRATIONS_DIR);
      await client.query(`UPDATE schema_migrations SET checksum = $1 WHERE name = '0001_foundation.sql'`, [file!.checksum]);
    }
  });

  it("signalent une migration inconnue du dépôt", async () => {
    await client.query(`INSERT INTO schema_migrations (name, checksum) VALUES ('9999_futur.sql', 'x')`);
    try {
      expect((await migrationStatus(client, MIGRATIONS_DIR)).at(-1)).toEqual({ name: "9999_futur.sql", state: "unknown" });
    } finally {
      await client.query(`DELETE FROM schema_migrations WHERE name = '9999_futur.sql'`);
    }
  });

  it("travaillent en UTF-8 avec la recherche française sans accents", async () => {
    const result = await client.query<{ encoding: string; plain: string; words: string; plural: boolean; typed: boolean }>(
      `SELECT pg_encoding_to_char(encoding) AS encoding,
              f_unaccent('Réunion à Liège') AS plain,
              to_tsvector('sylas_fr', 'Les réunions de l''été')::text AS words,
              to_tsvector('sylas_fr', 'Réunion budget') @@ websearch_to_tsquery('sylas_fr', 'réunions') AS plural,
              to_tsvector('sylas_fr', 'Préparées à l''avance') @@ websearch_to_tsquery('sylas_fr', 'preparees') AS typed
         FROM pg_database WHERE datname = current_database()`,
    );
    // Les accents disparaissent, le pluriel est ramené à sa racine, « de » est un mot vide.
    expect(result.rows[0]).toEqual({
      encoding: "UTF8",
      plain: "Reunion a Liege",
      words: "'ete':5 'le':1 'reunion':2",
      plural: true,
      typed: true,
    });
  });
});
