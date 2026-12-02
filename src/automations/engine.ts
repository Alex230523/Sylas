import { AppError } from "../lib/errors";
import { withTransaction, type Pool, type PoolClient } from "../lib/db";
import { audit, type Actor } from "../lib/audit/audit";
import { drainEvents, type ConsumedEvent } from "../lib/events/consume";
import { emitEvent } from "../lib/events/events";
import { linkItems } from "../lib/items/links";
import { isModuleEnabled } from "../lib/modules/settings";
import { notify } from "../lib/notifications/notifications";
import { addDays, localDate } from "../lib/time";
import { AiUnavailableError } from "../ai/gateway";
import { createTask } from "../domains/tasks/tasks";
import { BUILTIN_HANDLERS, type AutomationDeps, type EventRunContext, type RuleOutcome, type RunContext } from "./builtin";
import { describeRule, renderTitle, ruleMatches, type RuleDefinition } from "./rules";
import { nextRun } from "./schedule";
import { getRule, listRules, syncBuiltinRules, type AutomationRule } from "./store";

/**
 * Moteur du centre d'automatisations (ADR 0020).
 *
 * 1. Événements : le moteur est un consommateur du journal (« automations »,
 *    lecture sans trou, au moins une fois). Pour chaque événement, chaque
 *    règle allumée concernée s'exécute dans un point de sauvegarde : une règle
 *    en échec n'annule ni les autres ni la lecture du journal. Une règle ne
 *    s'applique qu'UNE fois à un événement (index unique du journal
 *    d'exécution) : un événement relu après une panne ne double rien.
 * 2. Horaires : chaque minute, le worker lance les règles programmées dont
 *    l'heure est venue (heure de Bruxelles), ou demandées par « Lancer
 *    maintenant », HORS transaction (elles appellent Claude).
 * 3. « Tester » : un essai à blanc. Pour une règle qui réagit aux événements,
 *    elle est rejouée sur le dernier événement qui la concerne, dans une
 *    transaction TOUJOURS annulée à la fin : rien ne peut être écrit.
 *
 * Une règle dont un module requis est coupé ne tourne pas.
 */
export const AUTOMATIONS_CONSUMER = "automations";
const RUN_TIMEOUT_MS = 5 * 60_000;

export type EngineDeps = AutomationDeps & { now?: () => Date };

type ActiveRule = { rule: AutomationRule; actor: `automation:${string}` };

async function modulesOn(pool: Pool, modules: string[], cache: Map<string, boolean>): Promise<boolean> {
  for (const id of modules) {
    if (!cache.has(id)) cache.set(id, await isModuleEnabled(pool, id));
    if (!cache.get(id)) return false;
  }
  return true;
}

/** Règles allumées dont les modules sont actifs. */
async function activeRules(pool: Pool): Promise<ActiveRule[]> {
  const cache = new Map<string, boolean>();
  const result: ActiveRule[] = [];
  for (const rule of await listRules(pool)) {
    if (!rule.enabled) continue;
    if (rule.builtin && !(rule.catalog && (await modulesOn(pool, rule.catalog.modules, cache)))) continue;
    if (!rule.builtin && !rule.definition) continue;
    result.push({ rule, actor: `automation:${rule.id}` });
  }
  return result;
}

function clip(text: string | null | undefined, max: number): string | null {
  return text ? text.replace(/\s+/g, " ").trim().slice(0, max) : null;
}

/** Facteurs d'une règle d'Alex : contexte et titre de l'élément concerné. */
async function itemFacts(client: PoolClient, itemId: string | null): Promise<{ contextId: string | null; title: string | null }> {
  if (!itemId) return { contextId: null, title: null };
  const row = (
    await client.query<{ context_id: string | null; title: string }>(`SELECT context_id, title FROM items WHERE id = $1`, [itemId])
  ).rows[0];
  return { contextId: row?.context_id ?? null, title: row?.title ?? null };
}

/** Action d'une règle d'Alex : seulement des actions sûres, dans SYLAS. */
async function runCustomRule(ctx: EventRunContext, definition: RuleDefinition): Promise<RuleOutcome | null> {
  const facts = await itemFacts(ctx.client, ctx.event.itemId);
  if (!ruleMatches(definition, { type: ctx.event.type, payload: ctx.event.payload, contextId: facts.contextId })) return null;
  const action = definition.action;
  const linked = ctx.event.itemId ? [ctx.event.itemId] : [];
  if (action.type === "notify") {
    if (ctx.dryRun) return { summary: "enverrait une notification", itemIds: linked, details: [action.title] };
    await notify(ctx.client, {
      level: "info",
      title: action.title,
      body: facts.title ? facts.title.slice(0, 300) : null,
      href: ctx.event.itemId ? `/elements/${ctx.event.itemId}` : null,
      itemId: ctx.event.itemId,
      source: ctx.actor,
      dedupeKey: `${ctx.actor}-${ctx.event.id}`,
      push: action.push,
    });
    return { summary: "notification envoyée", itemIds: linked };
  }
  const title = renderTitle(action.title, facts.title);
  const dueOn = action.dueInDays === null ? null : addDays(ctx.today, action.dueInDays);
  if (ctx.dryRun) return { summary: "créerait 1 tâche", itemIds: linked, details: [`« ${title} »${dueOn ? ` pour le ${dueOn}` : ""}`] };
  const task = await createTask(
    ctx.client,
    { title, dueOn, importance: action.importance, contextId: action.contextId ?? facts.contextId, status: "todo" },
    ctx.actor,
  );
  if (ctx.event.itemId)
    await linkItems(ctx.client, { fromItemId: task.id, toItemId: ctx.event.itemId, relation: "created_from" }, ctx.actor);
  return { summary: "1 tâche créée", itemIds: [task.id, ...linked] };
}

async function evaluate(ctx: EventRunContext, active: ActiveRule): Promise<RuleOutcome | null> {
  if (!active.rule.builtin) return runCustomRule(ctx, active.rule.definition!);
  const catalog = active.rule.catalog!;
  if (!catalog.events?.includes(ctx.event.type as never)) return null;
  const handler = BUILTIN_HANDLERS[active.rule.id];
  return handler?.onEvent ? handler.onEvent(ctx) : null;
}

async function recordRun(
  client: PoolClient | Pool,
  input: {
    ruleId: string;
    status: "ok" | "error" | "skipped";
    trigger: "event" | "schedule" | "manual" | "test";
    dryRun: boolean;
    eventId?: string | null;
    startedAt: Date;
    summary?: string | null;
    error?: string | null;
    itemIds?: string[];
  },
): Promise<boolean> {
  const inserted = await client.query(
    `INSERT INTO automation_runs (rule_id, started_at, finished_at, status, dry_run, trigger, event_id, summary, error, item_ids)
     VALUES ($1, $2, clock_timestamp(), $3, $4, $5, $6, $7, $8, $9::uuid[])
     ON CONFLICT (rule_id, event_id) WHERE event_id IS NOT NULL AND NOT dry_run DO NOTHING`,
    [
      input.ruleId,
      input.startedAt,
      input.status,
      input.dryRun,
      input.trigger,
      input.eventId ?? null,
      clip(input.summary, 500),
      clip(input.error, 300),
      [...new Set(input.itemIds ?? [])],
    ],
  );
  if (!inserted.rowCount) return false;
  if (!input.dryRun) {
    await client.query(`UPDATE automation_rules SET last_run_at = $2, last_status = $3 WHERE id = $1`, [
      input.ruleId,
      input.startedAt,
      input.status,
    ]);
  }
  return true;
}

/** Une règle d'Alex ou de SYLAS a échoué : Alex le sait (une fois par jour et par règle). */
async function reportFailure(db: PoolClient | Pool, ruleId: string, name: string, actor: Actor, today: string): Promise<void> {
  await emitEvent(db, { type: "automation.rule_failed", actor, payload: { ruleId } });
  await notify(db, {
    level: "warning",
    title: `Automatisation en échec : ${name}`,
    body: "Le journal de la règle dit ce qui s'est passé. Les autres règles continuent.",
    href: `/automatisations#${ruleId}`,
    source: actor,
    dedupeKey: `automation-echec-${ruleId}-${today}`,
  });
}

/**
 * Lit les nouveaux événements du journal et applique les règles. Retourne le
 * nombre d'événements lus. Les règles programmées « réveillées » par un
 * événement sont seulement marquées (run_requested_at) : runDueAutomations
 * les fera tourner hors transaction.
 */
export async function processAutomationEvents(pool: Pool, deps: EngineDeps): Promise<number> {
  const rules = await activeRules(pool);
  if (!rules.length) return drainEvents(pool, AUTOMATIONS_CONSUMER, async () => {});
  return drainEvents(pool, AUTOMATIONS_CONSUMER, async (event, client) => {
    // Les règles ne réagissent pas à leurs propres traces (pas de boucle).
    if (event.type.startsWith("automation.")) return;
    const now = deps.now?.() ?? new Date();
    const today = localDate(now);
    for (const active of rules) {
      if (active.rule.builtin) {
        const handler = BUILTIN_HANDLERS[active.rule.id];
        if (handler?.wakeOn?.(event)) {
          await client.query(`UPDATE automation_rules SET run_requested_at = coalesce(run_requested_at, now()) WHERE id = $1 AND enabled`, [
            active.rule.id,
          ]);
          continue;
        }
      }
      // Une règle d'Alex ignore les événements qu'elle a elle-même provoqués.
      if (event.actor === active.actor) continue;
      await applyOnEvent(client, pool, deps, active, event, now, today);
    }
  });
}

async function applyOnEvent(
  client: PoolClient,
  pool: Pool,
  deps: EngineDeps,
  active: ActiveRule,
  event: ConsumedEvent,
  now: Date,
  today: string,
): Promise<void> {
  const ctx: EventRunContext = { pool, deps, actor: active.actor, now, today, dryRun: false, client, event };
  await client.query("SAVEPOINT automation_rule");
  try {
    const outcome = await evaluate(ctx, active);
    if (!outcome) {
      await client.query("ROLLBACK TO SAVEPOINT automation_rule");
      return;
    }
    const recorded = await recordRun(client, {
      ruleId: active.rule.id,
      status: outcome.status ?? "ok",
      trigger: "event",
      dryRun: false,
      eventId: event.id,
      startedAt: now,
      summary: outcome.summary,
      itemIds: outcome.itemIds,
    });
    // Déjà appliquée à cet événement (relecture après une panne) : rien de ce passage n'est gardé.
    await client.query(recorded ? "RELEASE SAVEPOINT automation_rule" : "ROLLBACK TO SAVEPOINT automation_rule");
  } catch (error) {
    await client.query("ROLLBACK TO SAVEPOINT automation_rule");
    const message = error instanceof Error ? error.message : String(error);
    deps.logger?.warn("automatisation en échec sur un événement", { rule: active.rule.id, event: event.id, error: message });
    const recorded = await recordRun(client, {
      ruleId: active.rule.id,
      status: "error",
      trigger: "event",
      dryRun: false,
      eventId: event.id,
      startedAt: now,
      error: message,
    });
    if (recorded) await reportFailure(client, active.rule.id, active.rule.name, active.actor, today);
  }
}

/**
 * Fait tourner les règles programmées dont l'heure est venue, ou demandées
 * (« Lancer maintenant », réveil par un événement). Retourne le nombre de
 * passages. Une règle est « réservée » avant de tourner (prochaine heure
 * calculée tout de suite) : deux workers ne la lancent jamais ensemble.
 */
export async function runDueAutomations(pool: Pool, deps: EngineDeps): Promise<number> {
  const now = deps.now?.() ?? new Date();
  const cache = new Map<string, boolean>();
  let runs = 0;
  for (const rule of await listRules(pool)) {
    if (!rule.builtin || !rule.enabled) continue;
    const handler = BUILTIN_HANDLERS[rule.id];
    const schedule = rule.schedule;
    if (!handler?.onSchedule) continue;
    const due = rule.runRequestedAt !== null || (schedule !== null && rule.nextRunAt !== null && rule.nextRunAt <= now);
    if (!due) continue;
    const claimed = await pool.query(
      `UPDATE automation_rules SET run_requested_at = NULL, next_run_at = $2
        WHERE id = $1 AND enabled AND (run_requested_at IS NOT NULL OR next_run_at <= $3)`,
      [rule.id, schedule ? nextRun(schedule, now) : null, now],
    );
    if (!claimed.rowCount) continue;
    const trigger = rule.runRequestedAt ? "manual" : "schedule";
    if (!(rule.catalog && (await modulesOn(pool, rule.catalog.modules, cache)))) {
      if (trigger === "manual") {
        await recordRun(pool, {
          ruleId: rule.id,
          status: "skipped",
          trigger,
          dryRun: false,
          startedAt: now,
          summary: "un module requis est coupé",
        });
      }
      continue;
    }
    await runScheduled(pool, deps, rule, trigger, now);
    runs++;
  }
  return runs;
}

async function runScheduled(pool: Pool, deps: EngineDeps, rule: AutomationRule, trigger: "schedule" | "manual", now: Date): Promise<void> {
  const actor: `automation:${string}` = `automation:${rule.id}`;
  const today = localDate(now);
  const ctx: RunContext = { pool, deps, actor, now, today, dryRun: false, signal: AbortSignal.timeout(RUN_TIMEOUT_MS) };
  try {
    const outcome = await BUILTIN_HANDLERS[rule.id]!.onSchedule!(ctx);
    await recordRun(pool, {
      ruleId: rule.id,
      status: outcome.status ?? "ok",
      trigger,
      dryRun: false,
      startedAt: now,
      summary: outcome.summary,
      itemIds: outcome.itemIds,
    });
  } catch (error) {
    if (error instanceof AiUnavailableError) {
      // Pas de clé ou plafond atteint : ce n'est pas une panne de la règle (Réglages › IA le dit déjà).
      await recordRun(pool, {
        ruleId: rule.id,
        status: "skipped",
        trigger,
        dryRun: false,
        startedAt: now,
        summary: `IA indisponible : ${error.message}`,
      });
      return;
    }
    const message = error instanceof Error ? error.message : String(error);
    deps.logger?.warn("automatisation programmée en échec", { rule: rule.id, error: message });
    await recordRun(pool, { ruleId: rule.id, status: "error", trigger, dryRun: false, startedAt: now, error: message });
    await reportFailure(pool, rule.id, rule.name, actor, today);
  }
}

export type TestResult = { status: "ok" | "skipped" | "error"; summary: string; details: string[]; eventId: string | null };

/** Dernier événement du journal qui concerne la règle (parmi les 500 derniers de ses types). */
async function lastRelevantEvent(
  pool: Pool,
  deps: EngineDeps,
  active: ActiveRule,
  now: Date,
): Promise<{ event: ConsumedEvent; outcome: RuleOutcome } | null> {
  const types = active.rule.builtin ? (active.rule.catalog?.events ?? []) : [active.rule.definition!.trigger.event];
  if (!types.length) return null;
  const rows = (
    await pool.query<{
      id: string;
      tx_id: string;
      type: string;
      actor: string;
      item_id: string | null;
      occurred_at: Date;
      payload: Record<string, unknown>;
    }>(
      `SELECT id::text, tx_id::text, type, actor, item_id, occurred_at, payload FROM events
        WHERE type = ANY($1::text[]) ORDER BY events.id DESC LIMIT 500`,
      [types],
    )
  ).rows;
  for (const row of rows) {
    const event: ConsumedEvent = {
      id: row.id,
      txId: row.tx_id,
      type: row.type,
      actor: row.actor,
      itemId: row.item_id,
      occurredAt: row.occurred_at,
      payload: row.payload,
    };
    const outcome = await withRollback(pool, (client) =>
      evaluate({ pool, deps, actor: active.actor, now, today: localDate(now), dryRun: true, client, event }, active),
    );
    if (outcome) return { event, outcome };
  }
  return null;
}

/** Exécute `work` dans une transaction qui est TOUJOURS annulée (essais à blanc). */
async function withRollback<T>(pool: Pool, work: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    return await work(client);
  } finally {
    await client.query("ROLLBACK").catch(() => {});
    client.release();
  }
}

/** « Tester » : essai à blanc, gardé au journal de la règle (dry_run). */
export async function testAutomation(
  pool: Pool,
  deps: EngineDeps,
  ruleId: string,
  actor: Actor,
  meta: { ipAddress?: string | null; userAgent?: string | null } = {},
): Promise<TestResult> {
  const rule = await getRule(pool, ruleId);
  if (!rule) throw new AppError("NOT_FOUND");
  const now = deps.now?.() ?? new Date();
  const active: ActiveRule = { rule, actor: `automation:${rule.id}` };
  let result: TestResult;
  try {
    const handler = rule.builtin ? BUILTIN_HANDLERS[rule.id] : undefined;
    const parts: TestResult[] = [];
    if (handler?.onSchedule) {
      const outcome = await handler.onSchedule({ pool, deps, actor: active.actor, now, today: localDate(now), dryRun: true });
      parts.push({ status: outcome.status ?? "ok", summary: outcome.summary, details: outcome.details ?? [], eventId: null });
    }
    if (!rule.builtin || handler?.onEvent) {
      const found = await lastRelevantEvent(pool, deps, active, now);
      parts.push(
        found
          ? {
              status: found.outcome.status ?? "ok",
              summary: `dernier événement concerné : ${found.outcome.summary}`,
              details: found.outcome.details ?? [],
              eventId: found.event.id,
            }
          : { status: "skipped", summary: "aucun événement récent ne concerne cette règle", details: [], eventId: null },
      );
    }
    result = {
      status: parts.some((p) => p.status === "ok") ? "ok" : "skipped",
      summary: parts.map((p) => p.summary).join(" ; ") || "rien à essayer",
      details: parts.flatMap((p) => p.details),
      eventId: parts.find((p) => p.eventId)?.eventId ?? null,
    };
  } catch (error) {
    result = {
      status: "error",
      summary: "l'essai a échoué",
      details: [error instanceof Error ? error.message : String(error)],
      eventId: null,
    };
  }
  await withTransaction(pool, async (client) => {
    await recordRun(client, {
      ruleId,
      status: result.status,
      trigger: "test",
      dryRun: true,
      eventId: result.eventId,
      startedAt: now,
      summary: result.summary,
      error: result.status === "error" ? result.details[0] : null,
    });
    await audit(client, {
      actor,
      action: "automations.rule_tested",
      target: ruleId,
      details: { mode: "test", status: result.status },
      ...meta,
    });
  });
  return result;
}

/** Phrase d'une règle (écran, journal) : catalogue pour celles de SYLAS, description générée pour celles d'Alex. */
export function ruleSentence(rule: AutomationRule, contextLabel?: (id: string) => string): string {
  if (rule.builtin) return rule.catalog?.description ?? rule.description;
  return rule.definition ? describeRule(rule.definition, contextLabel) : "règle illisible : à corriger";
}

/** Au démarrage du worker : catalogue inscrit, journal pris là où il est (pas de rattrapage de l'historique). */
export async function startAutomations(pool: Pool, now = new Date()): Promise<void> {
  await syncBuiltinRules(pool, now);
  await pool.query(
    `INSERT INTO event_cursors (consumer, last_tx_id, last_event_id)
     SELECT $1, coalesce(last.tx_id, '0'::xid8), coalesce(last.id, 0)
       FROM (SELECT NULL) AS nothing
       LEFT JOIN LATERAL (SELECT tx_id, id FROM events ORDER BY tx_id DESC, id DESC LIMIT 1) AS last ON true
     ON CONFLICT (consumer) DO NOTHING`,
    [AUTOMATIONS_CONSUMER],
  );
}
