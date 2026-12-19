import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import type pg from "pg";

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

// Les trois scripts Messages ont circulé localement avant la fusion.
// Les noms officiels de main restent inchangés. Aucun SQL métier ne doit être rejoué.
const MESSAGE_NAMES = [
  ["0059_liens_messages.sql", "0061_liens_messages.sql"],
  ["0060_messages_partages.sql", "0062_messages_partages.sql"],
  ["0061_passerelle_messages.sql", "0063_passerelle_messages.sql"],
] as const;

function resolveMessageNames(recorded: Map<string, string>, files: MigrationFile[]) {
  const changes: { previous: string; current: string; checksum: string }[] = [];
  for (const [previous, current] of MESSAGE_NAMES) {
    const checksum = recorded.get(previous);
    if (checksum === undefined) continue;
    const target = files.find((file) => file.name === current);
    if (!target || target.checksum !== checksum || recorded.has(current)) {
      throw new Error(`Historique Messages ambigu ou empreinte différente : ${previous}. Migration interrompue.`);
    }
    recorded.delete(previous);
    recorded.set(current, checksum);
    changes.push({ previous, current, checksum });
  }
  return changes;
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
  await ensureMemberRole(client, log);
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
    for (const { previous, current, checksum } of resolveMessageNames(existing, files)) {
      const updated = await client.query("UPDATE schema_migrations SET name = $1 WHERE name = $2 AND checksum = $3", [
        current,
        previous,
        checksum,
      ]);
      if (updated.rowCount !== 1) throw new Error(`Historique modifié pendant la migration : ${previous}`);
      log(`Nom de migration harmonisé : ${previous} → ${current}`);
    }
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
  resolveMessageNames(recorded, files);
  const states: MigrationState[] = files.map((file) => {
    const checksum = recorded.get(file.name);
    if (checksum === undefined) return { name: file.name, state: "pending" };
    return { name: file.name, state: checksum === file.checksum ? "applied" : "modified" };
  });
  for (const name of recorded.keys()) {
    if (!files.some((f) => f.name === name)) states.push({ name, state: "unknown" });
  }
  return states;
}

/** Extensions dont la base suit la version installée avec PostgreSQL. */
export const TRACKED_EXTENSIONS = ["vector", "pg_trgm", "unaccent"] as const;

/**
 * Met chaque extension installée à la version que fournit le serveur
 * (`ALTER EXTENSION … UPDATE`). Une nouvelle image (pgvector 1.0, puis
 * PostgreSQL 19) apporte la bibliothèque, pas le schéma de l'extension dans
 * la base : sans ce pas, la base resterait sur l'ancienne version.
 *
 * Ce n'est pas une migration exprès : une migration ne s'applique qu'une
 * fois, même si elle passe avant la nouvelle image (elle ne ferait rien et
 * ne serait jamais rejouée). Ce pas-ci tourne à chaque déploiement et ne
 * fait rien quand tout est à jour.
 */
export async function updateExtensions(client: pg.ClientBase, log: (message: string) => void = () => {}): Promise<string[]> {
  const rows = (
    await client.query<{ name: string; installed: string; available: string }>(
      `SELECT e.extname AS name, e.extversion AS installed, a.default_version AS available
         FROM pg_extension e JOIN pg_available_extensions a ON a.name = e.extname
        WHERE e.extname = ANY($1::text[]) AND e.extversion IS DISTINCT FROM a.default_version
        ORDER BY e.extname`,
      [[...TRACKED_EXTENSIONS]],
    )
  ).rows;
  const updated: string[] = [];
  for (const row of rows) {
    // Le nom vient de la liste ci-dessus, jamais d'une saisie : il peut entrer dans la requête.
    const name = TRACKED_EXTENSIONS.find((e) => e === row.name)!;
    try {
      await client.query(`ALTER EXTENSION ${name} UPDATE`);
      log(`Extension ${name} : ${row.installed} → ${row.available}`);
      updated.push(name);
    } catch (error) {
      // Un rôle sans droit sur l'extension (poste de dev) : la base garde l'ancienne version, SYLAS fonctionne.
      if ((error as { code?: string }).code !== "42501") throw error;
      log(`Extension ${name} restée en ${row.installed} : droits insuffisants pour la mettre en ${row.available}`);
    }
  }
  return updated;
}

/**
 * Le rôle sous lequel lisent les pages des proches (lot 16, ADR 0046,
 * migration 0041). Un rôle vaut pour tout le serveur PostgreSQL : il ne vit
 * pas dans une base, ni donc dans une sauvegarde. Le migrateur le crée s'il
 * manque (nouveau serveur, restauration) et l'accorde au rôle de SYLAS, qui
 * peut ainsi « devenir » ce rôle le temps d'une lecture (SET ROLE), sans en
 * hériter les droits.
 *
 * Sans droit de créer un rôle (poste de dev restreint), rien n'est cassé
 * pour Alex : les pages des proches refusent alors de s'ouvrir.
 */
export const MEMBER_ROLE = "sylas_member";

export async function ensureMemberRole(client: pg.ClientBase, log: (message: string) => void = () => {}): Promise<void> {
  const tolerated = new Set(["42710", "23505", "42501", "0LP01"]);
  try {
    const exists = await client.query(`SELECT 1 FROM pg_roles WHERE rolname = $1`, [MEMBER_ROLE]);
    if (!exists.rowCount) {
      await client.query(`CREATE ROLE ${MEMBER_ROLE} NOLOGIN NOINHERIT`);
      log(`Rôle ${MEMBER_ROLE} créé (lectures des proches).`);
    }
  } catch (error) {
    // 42710 / 23505 : une autre base du même serveur vient de le créer (tests en parallèle).
    if (!tolerated.has((error as { code?: string }).code ?? "")) throw error;
  }
  try {
    const member = await client.query(
      `SELECT 1 FROM pg_auth_members m JOIN pg_roles r ON r.oid = m.roleid
      WHERE r.rolname = $1 AND m.member = (SELECT oid FROM pg_roles WHERE rolname = current_user)`,
      [MEMBER_ROLE],
    );
    if (!member.rowCount) await client.query(`GRANT ${MEMBER_ROLE} TO CURRENT_USER WITH INHERIT FALSE, SET TRUE`);
  } catch (error) {
    const code = (error as { code?: string }).code ?? "";
    if (!tolerated.has(code)) throw error;
    if (code === "42501")
      log(`Rôle ${MEMBER_ROLE} : droits insuffisants pour l'accorder à SYLAS, les pages des proches resteront fermées.`);
  }
}
