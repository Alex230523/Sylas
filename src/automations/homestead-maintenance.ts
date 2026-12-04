import type { Pool } from "../lib/db";
import type { Actor } from "../lib/audit/audit";
import type { Keyring } from "../lib/crypto/field-encryption";
import { emitEvent } from "../lib/events/events";
import { notify } from "../lib/notifications/notifications";
import { createTask } from "../domains/tasks/tasks";
import { homeContextId } from "../domains/homestead/spaces";
import { dueCalendarRules, recordAlarm, recordTask, sensorChecks, syncClosedTasks, type DueRule } from "../domains/homestead/maintenance";
import { rangeLabel } from "../domains/homestead/plan-calc";
import { homeAssistantReady, runHomeService } from "../connectors/home-accounts";
import type { HomeAssistantFactory } from "../connectors/home-assistant";

/**
 * « Entretien du Homestead » (lot 10, ADR 0037). Chaque matin, les règles au
 * calendrier dues deviennent une tâche ; à chaque relecture de Home Assistant,
 * une règle sur capteur qui PASSE hors de ses limites agit une fois (tâche,
 * notification ou geste), puis attend que la valeur revienne dans les limites.
 * Rien ne part chez Claude ; une notification ne dit jamais la mesure.
 */
export type MaintenanceRun = { tasks: string[]; notified: number; services: number; failures: string[]; planned: string[] };

async function act(
  pool: Pool,
  keyring: Keyring,
  actor: Actor,
  rule: DueRule,
  reason: string,
  today: string,
  create?: HomeAssistantFactory,
): Promise<"task" | "notify" | "service"> {
  if (rule.action === "service") {
    const [, service] = rule.service!.split(".") as [string, string];
    await runHomeService(pool, keyring, { entityId: rule.targetEntity!, service }, actor, "automation", create);
  } else if (rule.action === "notify") {
    await notify(pool, {
      level: "warning",
      title: `Entretien : ${rule.title}`,
      body: `${rule.partName} — ${reason}`,
      href: "/homestead/plan",
      source: "automation:entretien-homestead",
      dedupeKey: `entretien:${rule.id}:${today}`,
      push: true,
    });
  } else {
    const task = await createTask(
      pool,
      { title: `${rule.title} — ${rule.partName}`.slice(0, 500), contextId: await homeContextId(pool), dueOn: today, importance: 2 },
      actor,
    );
    await recordTask(pool, rule.id, task.id);
  }
  await emitEvent(pool, {
    type: "homestead.maintenance_due",
    actor,
    payload: { trigger: rule.trigger, action: rule.action },
  });
  return rule.action;
}

export async function homesteadMaintenance(
  pool: Pool,
  keyring: Keyring,
  actor: Actor,
  today: string,
  dryRun: boolean,
  create?: HomeAssistantFactory,
): Promise<MaintenanceRun> {
  const run: MaintenanceRun = { tasks: [], notified: 0, services: 0, failures: [], planned: [] };
  if (!dryRun) await syncClosedTasks(pool);
  for (const rule of await dueCalendarRules(pool, today)) {
    if (dryRun) {
      run.planned.push(`${rule.title} — ${rule.partName}`);
      continue;
    }
    try {
      const done = await act(pool, keyring, actor, rule, "c'est le moment", today, create);
      if (done === "task") run.tasks.push(rule.title);
      else if (done === "notify") run.notified++;
      else run.services++;
    } catch {
      run.failures.push(rule.title);
    }
  }
  const checks = await sensorChecks(pool);
  const haReady = checks.length ? await homeAssistantReady(pool) : false;
  for (const { rule, out } of checks) {
    // Valeur illisible : on ne conclut rien, ni alerte ni retour à la normale.
    if (out === null) continue;
    if (!out) {
      if (rule.inAlarm && !dryRun) await recordAlarm(pool, rule.id, false);
      continue;
    }
    if (rule.inAlarm) continue;
    if (rule.action === "task" && rule.taskId) continue;
    if (dryRun) {
      run.planned.push(`${rule.title} — ${rule.partName}`);
      continue;
    }
    if (rule.action === "service" && !haReady) {
      run.failures.push(rule.title);
      continue;
    }
    try {
      const done = await act(
        pool,
        keyring,
        actor,
        rule,
        `mesure hors limites (attendu ${rangeLabel(rule.minValue, rule.maxValue)})`,
        today,
        create,
      );
      await recordAlarm(pool, rule.id, true);
      if (done === "task") run.tasks.push(rule.title);
      else if (done === "notify") run.notified++;
      else run.services++;
    } catch {
      run.failures.push(rule.title);
    }
  }
  return run;
}
