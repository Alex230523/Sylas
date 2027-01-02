import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import type pg from "pg";

/**
 * Migrations SQL (db/migrations/), appliquées dans l'ordre de leur nom. Règles (db/README.md) :
 *
 * - une migration appliquée ne se modifie JAMAIS, ni son nom : sa somme SHA-256 est
 *   enregistrée sous son nom et le migrateur refuse de continuer si le fichier a changé ;
 *   on corrige en ajoutant une nouvelle migration ;
 * - toutes les migrations en attente passent dans UNE transaction : soit tout
 *   s'applique, soit rien (base jamais à moitié migrée) ;
 * - un verrou consultatif empêche deux migrateurs simultanés (web + worker
 *   qui démarrent en même temps sur le NAS).
 *
 * Deux formes de nom (intégration du 19/12/2026, docs/decisions/0054) :
 * - `NNNN_sujet.sql`, les numéros historiques (0001 à 0066), qui ne s'allongent plus ;
 * - `AAAAMMJJHHMM_sujet.sql`, l'heure UTC de création (`npm run db:new`) : deux agents qui
 *   créent une migration en même temps sur deux branches ne prennent pas le même nom.
 * Les numéros historiques passent avant les horodatés ; à l'intérieur de chaque forme,
 * l'ordre est celui du nom.
 */
export const MIGRATION_FILE_NAME = /^(\d{4}|\d{12})_[a-z0-9_]+\.sql$/;
const FILE_NAME = MIGRATION_FILE_NAME;
const LOCK_KEY = 5_141_700_042; // arbitraire, propre à SYLAS

/**
 * La seule exception au numéro unique. Ces trois migrations du module Messages ont été écrites
 * sur le Mac d'Alex en même temps que 0059_remarques_ecartees, 0060_vo2_max et
 * 0061_chevauchements_acceptes sur GitHub, et appliquées en production le 18/12/2026 sous ces
 * noms. Le nom est l'identité d'une migration dans `schema_migrations` : les garder évite de
 * réécrire l'historique de la production, et une ancienne image ne rejouera jamais leur SQL.
 * Elles ne dépendent d'aucune des migrations qui partagent leur numéro, ni l'inverse (vérifié :
 * tables et contraintes distinctes), donc l'ordre entre elles est indifférent.
 */
export const SHARED_LEGACY_NUMBERS: ReadonlySet<string> = new Set([
  "0059_liens_messages.sql",
  "0060_messages_partages.sql",
  "0061_passerelle_messages.sql",
]);

/**
 * Deux migrations créées à la même minute sur deux branches, fusionnées le 25/12/2026 à quelques secondes d'écart (#231,
 * #232) : la CI de l'une n'a pas pu voir l'autre. Publiées, elles gardent leur nom. Elles ne touchent aucune table commune
 * (contacts d'un côté, `health_metrics` de l'autre) : leur ordre, celui du nom, est sans effet. Seule cette paire exacte
 * est admise ; un troisième fichier de la même minute reste refusé.
 */
export const SAME_MINUTE_PAIR: readonly [string, string] = [
  "202612250949_contacts_operations_proches.sql",
  "202612250949_sante_frequence_cardiaque.sql",
];

/**
 * La même chose s'est reproduite le 02/01/2027 (#414 et #416) : deux branches ont créé leur migration à 00 h 48 UTC,
 * chacune est passée en CI sans voir l'autre, et les deux ont été fusionnées — `main` ne migrait plus. Publiées, elles
 * gardent leur nom (la CI refuse qu'une migration de `main` soit renommée). Elles ne touchent rien de commun : une
 * ligne de `crm_relation_types` d'un côté, les tables `route_*` de l'autre. Leur ordre, celui du nom, est sans effet.
 * Comme pour la paire du 25/12, seule cette paire exacte est admise.
 */
export const SAME_MINUTE_PAIRS: readonly (readonly [string, string])[] = [
  SAME_MINUTE_PAIR,
  ["202701020048_contacts_lien_sans_precision.sql", "202701020048_itineraires_google.sql"],
];

export type MigrationFile = { name: string; checksum: string; sql: string };
export type MigrationState = { name: string; state: "applied" | "pending" | "modified" | "unknown" };

/** Ordre d'application : numéros historiques (4 chiffres), puis horodatés (12 chiffres), chacun par nom. */
export function compareMigrationNames(a: string, b: string): number {
  const width = (name: string) => name.indexOf("_");
  return width(a) - width(b) || (a < b ? -1 : a > b ? 1 : 0);
}

/** Vérifie les noms d'une liste de migrations (forme, doublons) et la rend dans l'ordre d'application. */
export function checkMigrationNames(names: readonly string[]): string[] {
  const sorted = [...names].sort(compareMigrationNames);
  const owners = new Map<string, string>();
  for (const name of sorted) {
    const match = FILE_NAME.exec(name);
    if (!match) {
      throw new Error(`Nom de migration invalide : ${name} (attendu AAAAMMJJHHMM_sujet.sql en minuscules, créé par npm run db:new)`);
    }
    const prefix = match[1] as string;
    const owner = owners.get(prefix);
    // La liste est triée : le premier de la paire est toujours lu avant le second.
    const pair = SAME_MINUTE_PAIRS.some(([first, second]) => owner === first && name === second);
    if (owner && !pair && !(SHARED_LEGACY_NUMBERS.has(name) || SHARED_LEGACY_NUMBERS.has(owner))) {
      throw new Error(`Numéro de migration en double : ${prefix} (${owner} et ${name}). Recréer la plus récente avec npm run db:new.`);
    }
    owners.set(prefix, name);
  }
  return sorted;
}

/** Le dernier numéro historique : au-delà, une nouvelle migration porte l'heure de sa création. */
export const LAST_LEGACY_NUMBER = 66;

/**
 * Ce qu'une branche fait aux migrations de sa base (main), pour la CI et avant toute fusion
 * (`npm run db:check`, scripts/check-migrations.ts). Renvoie les problèmes, vide si tout va bien :
 * - une migration de la base modifiée, renommée ou supprimée (elle a pu être appliquée) ;
 * - une nouvelle migration au mauvais format, ou plus ancienne que la plus récente de la base :
 *   l'ordre d'une installation neuve doit rester celui des fusions ;
 * - un nom en double (deux agents, deux branches).
 */
export function compareWithBase(base: ReadonlyMap<string, string>, head: ReadonlyMap<string, string>, now: Date = new Date()): string[] {
  const problems: string[] = [];
  try {
    checkMigrationNames([...head.keys()]);
  } catch (error) {
    problems.push((error as Error).message);
  }
  for (const [name, sql] of base) {
    const mine = head.get(name);
    if (mine === undefined)
      problems.push(`Migration de main supprimée ou renommée : ${name}. Une migration publiée ne change jamais de nom.`);
    else if (mine !== sql) problems.push(`Migration de main modifiée : ${name}. Corriger avec une nouvelle migration (npm run db:new).`);
  }
  const stamp = (name: string) => name.slice(0, name.indexOf("_"));
  const latest =
    [...base.keys()]
      .map(stamp)
      .filter((p) => p.length === 12)
      .sort()
      .at(-1) ?? "";
  const ceiling = utcStamp(new Date(now.getTime() + 24 * 3600_000));
  for (const name of head.keys()) {
    if (base.has(name)) continue;
    const prefix = stamp(name);
    if (prefix.length === 4) {
      if (Number(prefix) > LAST_LEGACY_NUMBER) {
        problems.push(
          `Nouvelle migration numérotée : ${name}. Les numéros s'arrêtent à ${LAST_LEGACY_NUMBER} ; utiliser npm run db:new (heure UTC).`,
        );
      }
      continue;
    }
    if (prefix <= latest) {
      problems.push(
        `Migration plus ancienne que la dernière de main (${latest}) : ${name}. Recréer avec npm run db:new après avoir rattrapé main.`,
      );
    }
    if (prefix > ceiling) problems.push(`Migration datée dans le futur : ${name}.`);
  }
  return problems;
}

/** 2026-12-19T16:30Z → « 202612191630 » : le préfixe d'une nouvelle migration. */
export function utcStamp(date: Date): string {
  return date.toISOString().slice(0, 16).replace(/[-T:]/g, "");
}

export async function readMigrationFiles(directory: string): Promise<MigrationFile[]> {
  const names = checkMigrationNames((await readdir(directory)).filter((n) => n.endsWith(".sql")));
  const files: MigrationFile[] = [];
  for (const name of names) {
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
