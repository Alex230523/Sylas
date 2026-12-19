import { readdir } from "node:fs/promises";
import type { Queryable } from "../db";
import { compareMigrationNames, MIGRATION_FILE_NAME } from "../db/migrations";
import { listModules } from "../modules/settings";

/**
 * Quelle version de SYLAS tourne vraiment (plan unique, étape 05).
 *
 * Après une mise à jour, trois choses peuvent rester en arrière sans le dire :
 * l'image web, le worker (une autre image, un autre conteneur) et la base
 * (migrations). Ce module relève leur état à partir des SEULES métadonnées :
 * numéros de version, noms de migrations, interrupteurs des modules, et la
 * présence ou l'absence de budgets — jamais un montant, un titre ni une ligne.
 * Il ne modifie rien.
 */

/** Première migration que l'étape 05 doit voir appliquée (casquettes et habitudes). */
export const WATCHED_FROM = "0049";

/** Noms des migrations connues de ce code (sans lire leur contenu). `null` si le dossier n'est pas embarqué. */
export async function listMigrationNames(directory: string): Promise<string[] | null> {
  try {
    // Les noms horodatés (ADR 0054) comptent aussi, dans l'ordre d'application du migrateur.
    return (await readdir(directory)).filter((n) => MIGRATION_FILE_NAME.test(n)).sort(compareMigrationNames);
  } catch {
    return null;
  }
}

export type WorkerVersion = { version: string | null; startedAt: Date; beatAt: Date };

export type DeploymentState = {
  /** Version de l'image web (SYLAS_VERSION à la construction), `null` hors Docker. */
  web: string | null;
  /** Workers qui ont battu récemment, du plus récent au plus ancien. */
  workers: WorkerVersion[];
  /** Migrations connues du code servi, `null` si inconnues. */
  expectedMigrations: string[] | null;
  appliedMigrations: string[];
  modules: { enabled: number; available: number; disabled: string[] };
  /** Présence de budgets (finances), jamais leur contenu. */
  budgets: { categories: boolean; months: boolean };
};

/** Lit l'état de la base sans rien écrire. `maxSilenceSeconds` écarte les workers arrêtés. */
export async function readDeploymentState(
  db: Queryable,
  options: { web: string | null; expectedMigrations: string[] | null; maxSilenceSeconds: number; now?: Date },
): Promise<DeploymentState> {
  const now = options.now ?? new Date();
  const since = new Date(now.getTime() - options.maxSilenceSeconds * 1000);
  const [workers, applied, modules, budgets] = await Promise.all([
    db.query<{ version: string | null; started_at: Date; beat_at: Date }>(
      `SELECT version, started_at, beat_at FROM worker_heartbeats WHERE beat_at >= $1 ORDER BY beat_at DESC`,
      [since],
    ),
    // to_regclass : une base qui n'a jamais été migrée n'a pas la table, ce n'est pas une erreur ici.
    db.query<{ names: string[] | null }>(
      `SELECT CASE WHEN to_regclass('schema_migrations') IS NULL THEN NULL
              ELSE (SELECT array_agg(name ORDER BY name) FROM schema_migrations) END AS names`,
    ),
    listModules(db),
    db.query<{ categories: boolean; months: boolean }>(
      `SELECT EXISTS (SELECT 1 FROM finance_budgets) AS categories, EXISTS (SELECT 1 FROM finance_budget_months) AS months`,
    ),
  ]);
  const available = modules.filter((m) => m.status !== "à venir");
  return {
    web: options.web,
    workers: workers.rows.map((r) => ({ version: r.version, startedAt: r.started_at, beatAt: r.beat_at })),
    expectedMigrations: options.expectedMigrations,
    appliedMigrations: [...(applied.rows[0]?.names ?? [])].sort(compareMigrationNames),
    modules: {
      enabled: available.filter((m) => m.enabled).length,
      available: available.length,
      disabled: available.filter((m) => !m.enabled).map((m) => m.id),
    },
    budgets: budgets.rows[0] ?? { categories: false, months: false },
  };
}

export type Verdict = "ok" | "ecart" | "inconnu";
export type ComparisonRow = { id: string; label: string; expected: string; observed: string; verdict: Verdict };

const last = (names: string[]) => names.at(-1)?.replace(/\.sql$/, "") ?? "aucune";
const shortList = (names: string[]) =>
  names.length <= 3 ? names.map((n) => n.replace(/\.sql$/, "")).join(", ") : `${names.length} migrations`;

/**
 * Le tableau attendu / observé / verdict. Pur : il ne fait que comparer.
 * « inconnu » quand une moitié manque (pas de version hors Docker, dossier
 * des migrations absent) : on ne conclut jamais d'un silence.
 */
export function compareDeployment(state: DeploymentState): ComparisonRow[] {
  const rows: ComparisonRow[] = [];
  const web = state.web && state.web !== "dev" ? state.web : null;

  rows.push({
    id: "web",
    label: "Image web servie",
    expected: "une version construite (mettre-a-jour.sh)",
    observed: state.web ?? "non renseignée",
    verdict: web ? "ok" : "inconnu",
  });

  const workerVersions = [...new Set(state.workers.map((w) => w.version ?? "non renseignée"))];
  rows.push({
    id: "worker",
    label: "Worker actif",
    expected: web ?? "la même version que le web",
    observed: workerVersions.length ? workerVersions.join(", ") : "aucun worker actif",
    verdict: !state.workers.length
      ? "ecart"
      : !web || workerVersions.includes("non renseignée")
        ? "inconnu"
        : workerVersions.length === 1 && workerVersions[0] === web
          ? "ok"
          : "ecart",
  });

  const applied = new Set(state.appliedMigrations);
  if (state.expectedMigrations) {
    const expected = state.expectedMigrations;
    const pending = expected.filter((n) => !applied.has(n));
    const unknown = state.appliedMigrations.filter((n) => !expected.includes(n));
    rows.push({
      id: "migrations",
      label: "Migrations de la base",
      expected: `${expected.length}, jusqu'à ${last(expected)}`,
      observed:
        `${state.appliedMigrations.length}, jusqu'à ${last(state.appliedMigrations)}` +
        (pending.length ? ` · en attente : ${shortList(pending)}` : "") +
        // Une migration inconnue du code : la base vient d'une version plus récente (retour arrière du code).
        (unknown.length ? ` · inconnues du code : ${shortList(unknown)}` : ""),
      verdict: pending.length || unknown.length ? "ecart" : "ok",
    });
    const watched = expected.filter((n) => n >= WATCHED_FROM);
    const missing = watched.filter((n) => !applied.has(n));
    rows.push({
      id: "migrations-recentes",
      label: `Migrations ${WATCHED_FROM} et suivantes`,
      expected: watched.length ? `${watched.length} appliquées` : "aucune dans ce code",
      observed: missing.length ? `manquantes : ${shortList(missing)}` : `${watched.length} appliquées`,
      verdict: missing.length ? "ecart" : "ok",
    });
  } else {
    rows.push({
      id: "migrations",
      label: "Migrations de la base",
      expected: "liste du code servi (introuvable)",
      observed: `${state.appliedMigrations.length}, jusqu'à ${last(state.appliedMigrations)}`,
      verdict: "inconnu",
    });
  }

  rows.push({
    id: "modules",
    label: "Modules",
    expected: `${state.modules.available} disponibles`,
    observed: `${state.modules.enabled} actifs` + (state.modules.disabled.length ? ` · coupés : ${state.modules.disabled.join(", ")}` : ""),
    // Un module coupé est un choix d'Alex, pas un écart : seulement signalé.
    verdict: "ok",
  });

  rows.push({
    id: "budgets",
    label: "Budgets (finances)",
    expected: "présents si déjà saisis",
    observed: state.budgets.categories ? `présents${state.budgets.months ? ", avec des mois" : ", sans mois"}` : "aucun budget en base",
    // La base seule ne sait pas s'il devrait y en avoir : c'est à Alex de trancher.
    verdict: state.budgets.categories ? "ok" : "inconnu",
  });

  return rows;
}
