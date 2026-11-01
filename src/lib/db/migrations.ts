import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import pg from "pg";

/**
 * Migrations SQL numérotées (db/migrations/NNNN_sujet.sql), appliquées dans
 * l'ordre. Règles (db/README.md) :
 *
 * - une migration appliquée ne se modifie JAMAIS : sa somme SHA-256 est
 *   enregistrée et le migrateur refuse de continuer si le fichier a changé ;
 *   on corrige en ajoutant une nouvelle migration ;
 * - toutes les migrations en attente passent dans UNE transaction : soit tout
 *   s'applique, soit rien (base jamais à moitié migrée) ;
 * - un verrou consultatif empêche deux migrateurs simultanés (web + worker
 *   qui démarrent en même temps sur le NAS).
 */
const FILE_NAME = /^(\d{4})_[a-z0-9_]+\.sql$/;
const LOCK_KEY = 5_141_700_042; // arbitraire, propre à SYLAS

export type MigrationFile = { name: string; checksum: string; sql: string };
export type MigrationState = { name: string; state: "applied" | "pending" | "modified" | "unknown" };

export async function readMigrationFiles(directory: string): Promise<MigrationFile[]> {
  const names = (await readdir(directory)).filter((n) => n.endsWith(".sql")).sort();
  const seen = new Set<string>();
  const files: MigrationFile[] = [];
  for (const name of names) {
    const match = FILE_NAME.exec(name);
    if (!match) throw new Error(`Nom de migration invalide : ${name} (attendu NNNN_sujet.sql en minuscules)`);
    const number = match[1] as string;
    if (seen.has(number)) throw new Error(`Numéro de migration en double : ${number}`);
    seen.add(number);
    const sql = await readFile(path.join(directory, name), "utf8");
    files.push({ name, sql, checksum: createHash("sha256").update(sql).digest("hex") });
  }
  return files;
}

async function ensureTable(client: pg.ClientBase) {
  await client.query(
    `CREATE TABLE IF NOT EXISTS schema_migrations (
       name text PRIMARY KEY,
       checksum text NOT NULL,
       applied_at timestamptz NOT NULL DEFAULT now()
     )`,
  );
}

/** Applique les migrations en attente. Retourne la liste des fichiers appliqués. */
export async function migrate(client: pg.ClientBase, directory: string, log: (message: string) => void = () => {}): Promise<string[]> {
  const files = await readMigrationFiles(directory);
  const applied: string[] = [];
  await client.query("BEGIN");
  try {
    await client.query("SELECT pg_advisory_xact_lock($1)", [LOCK_KEY]);
    await ensureTable(client);
    const existing = new Map(
      (await client.query<{ name: string; checksum: string }>("SELECT name, checksum FROM schema_migrations")).rows.map((r) => [
        r.name,
        r.checksum,
      ]),
    );
    for (const file of files) {
      const checksum = existing.get(file.name);
      if (checksum !== undefined) {
        if (checksum !== file.checksum) {
          throw new Error(
            `Migration modifiée après application : ${file.name}. Ne jamais modifier une migration appliquée : créer une nouvelle migration (npm run db:new).`,
          );
        }
        continue;
      }
      await client.query(file.sql);
      await client.query("INSERT INTO schema_migrations (name, checksum) VALUES ($1, $2)", [file.name, file.checksum]);
      applied.push(file.name);
      log(`Appliquée : ${file.name}`);
    }
    await client.query("COMMIT");
    return applied;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  }
}

/** État de chaque migration (appliquée, en attente, modifiée, inconnue du dépôt). */
export async function migrationStatus(client: pg.ClientBase, directory: string): Promise<MigrationState[]> {
  const files = await readMigrationFiles(directory);
  await ensureTable(client);
  const rows = (await client.query<{ name: string; checksum: string }>("SELECT name, checksum FROM schema_migrations")).rows;
  const recorded = new Map(rows.map((r) => [r.name, r.checksum]));
  const states: MigrationState[] = files.map((file) => {
    const checksum = recorded.get(file.name);
    if (checksum === undefined) return { name: file.name, state: "pending" };
    return { name: file.name, state: checksum === file.checksum ? "applied" : "modified" };
  });
  for (const row of rows) {
    if (!files.some((f) => f.name === row.name)) states.push({ name: row.name, state: "unknown" });
  }
  return states;
}
