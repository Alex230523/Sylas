import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { createPool, type Pool } from "../../src/lib/db";
import { migrate } from "../../src/lib/db/migrations";

/**
 * Bases de données jetables pour les tests d'intégration et de bout en bout.
 *
 * Chaque fichier de test crée SA base (nom aléatoire `sylas_<préfixe>_…`),
 * y applique toutes les migrations du dépôt, puis la supprime. Les données de
 * développement (base `sylas`) ne sont jamais touchées, et un test ne voit
 * jamais les données d'un autre.
 *
 * DATABASE_URL doit désigner un PostgreSQL 18 où l'utilisateur peut créer des
 * bases (`npm run db:local` en local, service PostgreSQL de la CI).
 */
export const MIGRATIONS_DIR = fileURLToPath(new URL("../../db/migrations/", import.meta.url));

export type ScratchDatabase = {
  name: string;
  url: string;
  drop(): Promise<void>;
};

function adminUrl(): string {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error("DATABASE_URL est requis pour les tests avec base (voir tests/README.md : npm run db:local).");
  }
  return url;
}

/**
 * Crée une base vide en UTF-8 avec la locale « builtin » (comme le NAS) et la migre. `directory` :
 * un autre dossier de migrations (une installation plus ancienne), ou `null` pour la laisser vide.
 */
export async function createScratchDatabase(prefix: string, directory: string | null = MIGRATIONS_DIR): Promise<ScratchDatabase> {
  const name = `sylas_${prefix}_${randomUUID().replaceAll("-", "").slice(0, 12)}`;
  const admin = new pg.Client({ connectionString: adminUrl(), application_name: "sylas-tests-admin" });
  await admin.connect();
  try {
    // Le nom est généré ci-dessus (lettres, chiffres, _) : pas d'injection possible.
    await admin.query(`CREATE DATABASE ${name} TEMPLATE template0 ENCODING 'UTF8' LOCALE_PROVIDER builtin BUILTIN_LOCALE 'C.UTF-8'`);
  } finally {
    await admin.end();
  }
  const url = new URL(adminUrl());
  url.pathname = `/${name}`;
  if (directory) {
    const client = new pg.Client({ connectionString: url.toString(), application_name: "sylas-tests-migrate" });
    await client.connect();
    try {
      await migrate(client, directory);
    } finally {
      await client.end();
    }
  }
  return {
    name,
    url: url.toString(),
    async drop() {
      const cleaner = new pg.Client({ connectionString: adminUrl(), application_name: "sylas-tests-admin" });
      await cleaner.connect();
      try {
        await cleaner.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
      } finally {
        await cleaner.end();
      }
    },
  };
}

export type TestDatabase = ScratchDatabase & { pool: Pool };

/** Base jetable + pool de connexions, pour un fichier de tests d'intégration. */
export async function createTestDatabase(prefix = "it"): Promise<TestDatabase> {
  const scratch = await createScratchDatabase(prefix);
  const pool = createPool({ connectionString: scratch.url, applicationName: "sylas-tests", max: 6 });
  return {
    ...scratch,
    pool,
    async drop() {
      await pool.end();
      await scratch.drop();
    },
  };
}
