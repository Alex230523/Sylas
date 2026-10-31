import { statfs as nodeStatfs } from "node:fs/promises";
import { withTransaction, type Queryable } from "../db";
import type { HealthThresholds } from "../env";
import { emitEvent } from "../events/events";
import { notify } from "../notifications/notifications";

/**
 * Santé du système (automatisation « Santé du système », lot 0, urgence 5) :
 * connecteur en panne, sauvegarde ratée, disque presque plein → alerte
 * immédiate sur le téléphone.
 *
 * Le worker lance les sondes toutes les 5 minutes et `recordChecks` enregistre
 * le résultat. On n'alerte qu'aux CHANGEMENTS d'état (ok → critique, puis
 * critique → ok « rétabli ») : pas de rafale de notifications identiques.
 */
export type CheckStatus = "ok" | "warning" | "critical" | "unknown";
export type CheckName = "database" | "disk" | "backup" | "restore_test" | "connectors" | "worker";

export type CheckResult = {
  name: CheckName;
  status: CheckStatus;
  message: string;
  details?: Record<string, unknown>;
};

export const CHECK_LABELS: Record<CheckName, string> = {
  database: "Base de données",
  disk: "Espace disque",
  backup: "Sauvegarde",
  restore_test: "Test de restauration",
  connectors: "Connecteurs",
  worker: "Worker",
};

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

export async function checkDatabase(db: Queryable): Promise<CheckResult> {
  const started = Date.now();
  try {
    const size = await db.query<{ bytes: string }>(`SELECT pg_database_size(current_database())::text AS bytes`);
    const latencyMs = Date.now() - started;
    return {
      name: "database",
      status: latencyMs > 2_000 ? "warning" : "ok",
      message: latencyMs > 2_000 ? `Réponse lente (${latencyMs} ms)` : "Joignable",
      details: { latencyMs, sizeBytes: Number(size.rows[0]?.bytes ?? 0) },
    };
  } catch (error) {
    return { name: "database", status: "critical", message: "Base injoignable", details: { error: (error as Error).message } };
  }
}

type StatFs = (path: string) => Promise<{ bavail: number | bigint; blocks: number | bigint; bsize: number | bigint }>;

export async function checkDisk(
  path: string,
  thresholds: Pick<HealthThresholds, "diskWarningPercent" | "diskCriticalPercent">,
  statfs: StatFs = nodeStatfs,
): Promise<CheckResult> {
  try {
    const stats = await statfs(path);
    const total = Number(stats.blocks) * Number(stats.bsize);
    const free = Number(stats.bavail) * Number(stats.bsize);
    const freePercent = total > 0 ? Math.round((free / total) * 1000) / 10 : 0;
    const status: CheckStatus =
      freePercent <= thresholds.diskCriticalPercent ? "critical" : freePercent <= thresholds.diskWarningPercent ? "warning" : "ok";
    return {
      name: "disk",
      status,
      message: `${freePercent} % libre (${formatBytes(free)} sur ${formatBytes(total)})`,
      details: { path, freeBytes: free, totalBytes: total, freePercent },
    };
  } catch (error) {
    return { name: "disk", status: "unknown", message: `Dossier illisible : ${path}`, details: { error: (error as Error).message } };
  }
}

export async function checkBackup(db: Queryable, maxAgeHours: number, now = new Date()): Promise<CheckResult> {
  const rows = (
    await db.query<{ status: string; finished_at: Date | null; started_at: Date; message: string | null }>(
      `SELECT status, finished_at, started_at, message FROM backup_runs
        WHERE kind IN ('nightly', 'manual') AND status <> 'running'
        ORDER BY started_at DESC LIMIT 1`,
    )
  ).rows;
  const last = rows[0];
  const lastOk = (
    await db.query<{ finished_at: Date }>(
      `SELECT finished_at FROM backup_runs WHERE kind IN ('nightly', 'manual') AND status = 'ok' ORDER BY finished_at DESC LIMIT 1`,
    )
  ).rows[0];
  if (!last) return { name: "backup", status: "warning", message: "Aucune sauvegarde enregistrée pour l'instant" };
  if (last.status === "error") {
    return { name: "backup", status: "critical", message: `Dernière sauvegarde en échec${last.message ? ` : ${last.message}` : ""}` };
  }
  const ageHours = lastOk ? (now.getTime() - lastOk.finished_at.getTime()) / HOUR : Infinity;
  if (ageHours > maxAgeHours) {
    return {
      name: "backup",
      status: "critical",
      message: `Dernière sauvegarde réussie il y a ${Math.floor(ageHours)} h`,
      details: { ageHours },
    };
  }
  return { name: "backup", status: "ok", message: `Réussie il y a ${Math.max(0, Math.round(ageHours))} h`, details: { ageHours } };
}

export async function checkRestoreTest(db: Queryable, maxAgeDays: number, now = new Date()): Promise<CheckResult> {
  const last = (
    await db.query<{ finished_at: Date }>(
      `SELECT finished_at FROM backup_runs WHERE kind = 'restore_test' AND status = 'ok' ORDER BY finished_at DESC LIMIT 1`,
    )
  ).rows[0];
  if (!last) return { name: "restore_test", status: "warning", message: "Restauration jamais testée (à faire chaque trimestre)" };
  const ageDays = Math.floor((now.getTime() - last.finished_at.getTime()) / DAY);
  if (ageDays > maxAgeDays) {
    return { name: "restore_test", status: "warning", message: `Dernier test réussi il y a ${ageDays} jours`, details: { ageDays } };
  }
  return { name: "restore_test", status: "ok", message: `Testée il y a ${ageDays} jour${ageDays > 1 ? "s" : ""}`, details: { ageDays } };
}

export async function checkConnectors(db: Queryable, now = new Date()): Promise<CheckResult> {
  const rows = (
    await db.query<{ id: string; label: string; status: string; consecutive_failures: number; consent_expires_at: Date | null }>(
      `SELECT id, label, status, consecutive_failures, consent_expires_at FROM connectors WHERE enabled`,
    )
  ).rows;
  if (!rows.length) return { name: "connectors", status: "ok", message: "Aucun connecteur actif" };
  const failing = rows.filter((r) => r.status === "error" && r.consecutive_failures >= 3);
  const needsAuth = rows.filter((r) => r.status === "needs_auth");
  const expiring = rows.filter((r) => r.consent_expires_at && r.consent_expires_at.getTime() - now.getTime() < 14 * DAY);
  if (failing.length) {
    return {
      name: "connectors",
      status: "critical",
      message: `En panne : ${failing.map((r) => r.label).join(", ")}`,
      details: { failing: failing.map((r) => r.id) },
    };
  }
  if (needsAuth.length || expiring.length) {
    const parts = [
      needsAuth.length ? `à réautoriser : ${needsAuth.map((r) => r.label).join(", ")}` : "",
      expiring.length ? `consentement bientôt expiré : ${expiring.map((r) => r.label).join(", ")}` : "",
    ].filter(Boolean);
    return { name: "connectors", status: "warning", message: capitalize(parts.join(" ; ")) };
  }
  return {
    name: "connectors",
    status: "ok",
    message: `${rows.length} connecteur${rows.length > 1 ? "s" : ""} actif${rows.length > 1 ? "s" : ""}`,
  };
}

/** Évaluée côté web (le worker ne peut pas constater sa propre panne). */
export async function checkWorker(db: Queryable, maxSilenceSeconds: number, now = new Date()): Promise<CheckResult> {
  const beat = (await db.query<{ beat_at: Date }>(`SELECT max(beat_at) AS beat_at FROM worker_heartbeats`)).rows[0]?.beat_at;
  if (!beat) return { name: "worker", status: "critical", message: "Worker jamais démarré" };
  const silence = Math.round((now.getTime() - beat.getTime()) / 1000);
  if (silence > maxSilenceSeconds)
    return { name: "worker", status: "critical", message: `Silencieux depuis ${Math.round(silence / 60)} min`, details: { silence } };
  return { name: "worker", status: "ok", message: "Actif", details: { silence } };
}

export type Transition = { name: CheckName; from: CheckStatus; to: CheckStatus };

/**
 * Enregistre les résultats et alerte aux changements d'état :
 * - vers « warning » ou « critical » : notification du même niveau (poussée sur l'iPhone) ;
 * - de « warning »/« critical » vers « ok » : notification « rétabli ».
 */
export async function recordChecks(db: Queryable, results: CheckResult[]): Promise<Transition[]> {
  return withTransaction(db, async (client) => {
    const transitions: Transition[] = [];
    for (const r of results) {
      const previous =
        (await client.query<{ status: CheckStatus }>(`SELECT status FROM system_checks WHERE name = $1 FOR UPDATE`, [r.name])).rows[0]
          ?.status ?? "unknown";
      await client.query(
        `INSERT INTO system_checks (name, status, message, details, checked_at, changed_at)
         VALUES ($1, $2, $3, $4, now(), now())
         ON CONFLICT (name) DO UPDATE SET
           status = EXCLUDED.status, message = EXCLUDED.message, details = EXCLUDED.details, checked_at = now(),
           changed_at = CASE WHEN system_checks.status = EXCLUDED.status THEN system_checks.changed_at ELSE now() END`,
        [r.name, r.status, r.message, JSON.stringify(r.details ?? {})],
      );
      if (previous === r.status) continue;
      transitions.push({ name: r.name, from: previous, to: r.status });
      await emitEvent(client, {
        type: "system.check_changed",
        actor: "worker",
        payload: { check: r.name, from: previous, to: r.status, message: r.message },
      });
      if (r.status === "warning" || r.status === "critical") {
        await notify(client, {
          level: r.status,
          title: `${CHECK_LABELS[r.name]} : ${lowerFirst(r.message)}`,
          href: "/#systeme",
          source: "system",
          dedupeKey: `system:${r.name}:${r.status}`,
        });
      } else if (r.status === "ok" && (previous === "warning" || previous === "critical")) {
        await notify(client, {
          level: "success",
          title: `${CHECK_LABELS[r.name]} : rétabli`,
          body: r.message,
          href: "/#systeme",
          source: "system",
        });
      }
    }
    return transitions;
  });
}

export type StoredCheck = { name: CheckName; status: CheckStatus; message: string; checked_at: Date; changed_at: Date };

export async function listChecks(db: Queryable): Promise<StoredCheck[]> {
  const result = await db.query<StoredCheck>(`SELECT name, status, message, checked_at, changed_at FROM system_checks ORDER BY name`);
  return result.rows;
}

export function formatBytes(bytes: number): string {
  const units = ["o", "Ko", "Mo", "Go", "To"];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${value >= 10 || unit === 0 ? Math.round(value) : value.toFixed(1).replace(".", ",")} ${units[unit]}`;
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** « Sauvegarde : Aucune… » → « Sauvegarde : aucune… » (typographie française après deux-points). */
function lowerFirst(text: string): string {
  return text.charAt(0).toLowerCase() + text.slice(1);
}
