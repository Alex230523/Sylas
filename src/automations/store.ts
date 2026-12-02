import { z } from "zod";
import { AppError } from "../lib/errors";
import { withTransaction, type Queryable } from "../lib/db";
import { audit, type Actor } from "../lib/audit/audit";
import { BUILTIN_RULES, findBuiltinRule, type BuiltinRule } from "./catalog";
import { ruleDefinitionSchema, type RuleDefinition } from "./rules";
import { nextRun, scheduleSchema, type Schedule } from "./schedule";

/**
 * Règles du centre d'automatisations en base (table automation_rules) et
 * leur journal d'exécution (automation_runs), ADR 0020.
 *
 * Les règles FOURNIES (catalog.ts) ont une ligne pour leur interrupteur,
 * leur horaire et leur dernier passage ; leur code est dans builtin.ts. Les
 * règles d'Alex sont entièrement décrites par `definition` (rules.ts).
 */
export type AutomationRule = {
  id: string;
  builtin: boolean;
  name: string;
  description: string;
  definition: RuleDefinition | null;
  /** Horaire en vigueur (celui d'Alex, sinon celui du catalogue). */
  schedule: Schedule | null;
  /** Horaire choisi par Alex (null = horaire du catalogue). */
  customSchedule: Schedule | null;
  enabled: boolean;
  nextRunAt: Date | null;
  runRequestedAt: Date | null;
  lastRunAt: Date | null;
  lastStatus: "ok" | "error" | "skipped" | null;
  catalog: BuiltinRule | null;
};

type Row = {
  id: string;
  builtin: boolean;
  name: string;
  description: string;
  definition: Record<string, unknown>;
  schedule: Schedule | null;
  enabled: boolean;
  next_run_at: Date | null;
  run_requested_at: Date | null;
  last_run_at: Date | null;
  last_status: AutomationRule["lastStatus"];
};

const COLUMNS = `id, builtin, name, description, definition, schedule, enabled, next_run_at, run_requested_at, last_run_at, last_status`;

function toRule(row: Row): AutomationRule {
  const catalog = row.builtin ? (findBuiltinRule(row.id) ?? null) : null;
  const parsed = row.builtin ? null : ruleDefinitionSchema.safeParse(row.definition);
  const custom = row.schedule ? scheduleSchema.safeParse(row.schedule) : null;
  const customSchedule = custom?.success ? custom.data : null;
  return {
    id: row.id,
    builtin: row.builtin,
    name: catalog?.name ?? row.name,
    description: catalog?.description ?? row.description,
    definition: parsed?.success ? parsed.data : null,
    schedule: customSchedule ?? catalog?.schedule ?? null,
    customSchedule,
    enabled: row.enabled,
    nextRunAt: row.next_run_at,
    runRequestedAt: row.run_requested_at,
    lastRunAt: row.last_run_at,
    lastStatus: row.last_status,
    catalog,
  };
}

/**
 * Inscrit en base les règles du catalogue (au démarrage du worker et des
 * tests) : une nouvelle règle arrive avec son interrupteur par défaut ; une
 * règle existante garde l'interrupteur et l'horaire choisis par Alex.
 */
export async function syncBuiltinRules(db: Queryable, now = new Date()): Promise<void> {
  await withTransaction(db, async (client) => {
    for (const rule of BUILTIN_RULES) {
      await client.query(
        `INSERT INTO automation_rules (id, builtin, name, description, enabled, next_run_at)
         VALUES ($1, true, $2, $3, $4, $5)
         ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, description = EXCLUDED.description,
           next_run_at = coalesce(automation_rules.next_run_at, EXCLUDED.next_run_at)
         WHERE automation_rules.builtin`,
        [rule.id, rule.name, rule.description, rule.defaultEnabled, rule.schedule ? nextRun(rule.schedule, now) : null],
      );
    }
    // Une règle retirée du catalogue disparaît avec son journal.
    await client.query(`DELETE FROM automation_rules WHERE builtin AND NOT (id = ANY($1::text[]))`, [BUILTIN_RULES.map((r) => r.id)]);
  });
}

/** Toutes les règles : celles de SYLAS dans l'ordre du catalogue, puis celles d'Alex par nom. */
export async function listRules(db: Queryable): Promise<AutomationRule[]> {
  const rows = (await db.query<Row>(`SELECT ${COLUMNS} FROM automation_rules`)).rows.map(toRule);
  const order = new Map(BUILTIN_RULES.map((r, i) => [r.id, i]));
  return rows.sort((a, b) =>
    a.builtin !== b.builtin ? (a.builtin ? -1 : 1) : a.builtin ? order.get(a.id)! - order.get(b.id)! : a.name.localeCompare(b.name, "fr"),
  );
}

export async function getRule(db: Queryable, id: string): Promise<AutomationRule | null> {
  const row = (await db.query<Row>(`SELECT ${COLUMNS} FROM automation_rules WHERE id = $1`, [id])).rows[0];
  return row ? toRule(row) : null;
}

type Meta = { ipAddress?: string | null; userAgent?: string | null };

export async function setRuleEnabled(
  db: Queryable,
  id: string,
  enabled: boolean,
  actor: Actor,
  meta: Meta = {},
  now = new Date(),
): Promise<void> {
  await withTransaction(db, async (client) => {
    const rule = await getRule(client, id);
    if (!rule) throw new AppError("NOT_FOUND");
    // Rallumée : le prochain passage repart de maintenant (pas de rattrapage des passages manqués).
    await client.query(`UPDATE automation_rules SET enabled = $2, next_run_at = $3 WHERE id = $1`, [
      id,
      enabled,
      enabled && rule.schedule ? nextRun(rule.schedule, now) : rule.nextRunAt,
    ]);
    await audit(client, { actor, action: "automations.rule_toggled", target: id, details: { enabled }, ...meta });
  });
}

/** Nouvel horaire d'une règle programmée de SYLAS (null : revenir à l'horaire du catalogue). */
export async function setRuleSchedule(
  db: Queryable,
  id: string,
  schedule: Schedule | null,
  actor: Actor,
  meta: Meta = {},
  now = new Date(),
) {
  const parsed = schedule === null ? null : scheduleSchema.parse(schedule);
  await withTransaction(db, async (client) => {
    const rule = await getRule(client, id);
    if (!rule) throw new AppError("NOT_FOUND");
    if (!rule.catalog?.schedule) throw new AppError("CONFLICT", "cette règle ne tourne pas à heure fixe");
    const effective = parsed ?? rule.catalog.schedule;
    await client.query(`UPDATE automation_rules SET schedule = $2, next_run_at = $3 WHERE id = $1`, [
      id,
      parsed ? JSON.stringify(parsed) : null,
      nextRun(effective, now),
    ]);
    await audit(client, { actor, action: "automations.rule_saved", target: id, details: { schedule: parsed ?? "catalogue" }, ...meta });
  });
}

export const customRuleInputSchema = z.object({
  name: z.string().trim().min(1, "donne un nom à la règle").max(120),
  description: z.string().trim().max(1000).default(""),
  definition: ruleDefinitionSchema,
});

function slugify(name: string): string {
  const base = name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 50)
    .replace(/-+$/g, "");
  return `regle-${base || "sans-nom"}`;
}

/** Crée (sans `id`) ou modifie une règle d'Alex. */
export async function saveCustomRule(
  db: Queryable,
  input: z.input<typeof customRuleInputSchema>,
  actor: Actor,
  options: { id?: string; meta?: Meta } = {},
): Promise<AutomationRule> {
  const data = customRuleInputSchema.parse(input);
  return withTransaction(db, async (client) => {
    let id = options.id;
    if (id) {
      const existing = await getRule(client, id);
      if (!existing) throw new AppError("NOT_FOUND");
      if (existing.builtin) throw new AppError("FORBIDDEN", "une règle de SYLAS ne se modifie pas (crée une règle à toi)");
      await client.query(`UPDATE automation_rules SET name = $2, description = $3, definition = $4 WHERE id = $1`, [
        id,
        data.name,
        data.description,
        JSON.stringify(data.definition),
      ]);
    } else {
      const base = slugify(data.name);
      id = base;
      for (let n = 2; (await client.query(`SELECT 1 FROM automation_rules WHERE id = $1`, [id])).rowCount; n++) id = `${base}-${n}`;
      await client.query(
        `INSERT INTO automation_rules (id, builtin, name, description, definition, enabled) VALUES ($1, false, $2, $3, $4, true)`,
        [id, data.name, data.description, JSON.stringify(data.definition)],
      );
    }
    await audit(client, {
      actor,
      action: "automations.rule_saved",
      target: id,
      details: { trigger: data.definition.trigger.event, action: data.definition.action.type },
      ...options.meta,
    });
    return (await getRule(client, id))!;
  });
}

export async function deleteCustomRule(db: Queryable, id: string, actor: Actor, meta: Meta = {}): Promise<void> {
  await withTransaction(db, async (client) => {
    const rule = await getRule(client, id);
    if (!rule) throw new AppError("NOT_FOUND");
    if (rule.builtin) throw new AppError("FORBIDDEN", "une règle de SYLAS ne se supprime pas : coupe-la");
    await client.query(`DELETE FROM automation_rules WHERE id = $1`, [id]);
    await audit(client, { actor, action: "automations.rule_deleted", target: id, ...meta });
  });
}

/** « Lancer maintenant » : le worker la prend dans la minute. */
export async function requestRuleRun(db: Queryable, id: string, actor: Actor, meta: Meta = {}): Promise<void> {
  await withTransaction(db, async (client) => {
    const rule = await getRule(client, id);
    if (!rule) throw new AppError("NOT_FOUND");
    if (!rule.schedule) throw new AppError("CONFLICT", "cette règle réagit à des événements : utilise « Tester »");
    if (!rule.enabled) throw new AppError("CONFLICT", "cette règle est coupée");
    await client.query(`UPDATE automation_rules SET run_requested_at = now() WHERE id = $1`, [id]);
    await audit(client, { actor, action: "automations.rule_tested", target: id, details: { mode: "run" }, ...meta });
  });
}

export type AutomationRun = {
  id: string;
  ruleId: string;
  startedAt: Date;
  finishedAt: Date | null;
  status: "ok" | "error" | "skipped";
  dryRun: boolean;
  trigger: "event" | "schedule" | "manual" | "test";
  eventId: string | null;
  summary: string | null;
  error: string | null;
  itemIds: string[];
};

export async function listRuleRuns(db: Queryable, options: { ruleId?: string; limit?: number } = {}): Promise<AutomationRun[]> {
  const rows = await db.query<{
    id: string;
    rule_id: string;
    started_at: Date;
    finished_at: Date | null;
    status: AutomationRun["status"];
    dry_run: boolean;
    trigger: AutomationRun["trigger"];
    event_id: string | null;
    summary: string | null;
    error: string | null;
    item_ids: string[];
  }>(
    `SELECT id::text, rule_id, started_at, finished_at, status, dry_run, trigger, event_id::text, summary, error, item_ids
       FROM automation_runs WHERE ($1::text IS NULL OR rule_id = $1)
      ORDER BY started_at DESC, automation_runs.id DESC LIMIT $2`,
    [options.ruleId ?? null, Math.min(Math.max(options.limit ?? 20, 1), 200)],
  );
  return rows.rows.map((r) => ({
    id: r.id,
    ruleId: r.rule_id,
    startedAt: r.started_at,
    finishedAt: r.finished_at,
    status: r.status,
    dryRun: r.dry_run,
    trigger: r.trigger,
    eventId: r.event_id,
    summary: r.summary,
    error: r.error,
    itemIds: r.item_ids,
  }));
}

/** Une règle de SYLAS est-elle allumée ? (Absente de la base : son réglage par défaut.) */
export async function isRuleEnabled(db: Queryable, id: string): Promise<boolean> {
  const row = (await db.query<{ enabled: boolean }>(`SELECT enabled FROM automation_rules WHERE id = $1`, [id])).rows[0];
  return row ? row.enabled : (findBuiltinRule(id)?.defaultEnabled ?? false);
}
