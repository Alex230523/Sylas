import { withTransaction, type Pool } from "../../lib/db";
import { audit, type Actor } from "../../lib/audit/audit";
import { emitEvent } from "../../lib/events/events";
import { isLocalDate, localDate } from "../../lib/time";
import { importHabitChecks, upsertImportedHabit } from "../../domains/journal/habits";
import { plainText, type NotionClient, type NotionPage } from "./client";

/**
 * Import du Habits Tracker de Notion (lot 5, choix d'Alex : les habitudes
 * seulement, le journal repart de zéro). Même méthode que le lot 1
 * (ADR 0016) : LECTURE de Notion, plan, puis écriture en une transaction.
 *
 * Structure attendue : une base avec une page par jour (propriété date, ou
 * un titre qui est une date) et une case à cocher par habitude. Chaque case
 * devient une habitude (repérée par la source de données et l'identifiant de
 * la propriété : rejouable) ; chaque case cochée, une coche de ce jour-là.
 * Les cases vides ne disent rien (oubli ou pas fait) : rien n'est importé.
 */
export type PlannedHabit = { externalId: string; name: string; days: string[] };

export type HabitImportPlan = {
  habits: PlannedHabit[];
  /** Pages lues, et pages sans date (ignorées). */
  pages: number;
  undated: number;
};

const ISO_DAY = /\b(\d{4}-\d{2}-\d{2})\b/;

/** Jour d'une page : première propriété date, sinon une date AAAA-MM-JJ dans le titre, sinon le jour de création. */
export function dayOfPage(page: NotionPage, timeZone?: string): string | null {
  for (const property of Object.values(page.properties)) {
    if (property.type !== "date") continue;
    const start = (property.date as { start?: string } | null | undefined)?.start;
    if (!start) continue;
    if (/^\d{4}-\d{2}-\d{2}$/.test(start)) return start;
    const date = new Date(start);
    if (!Number.isNaN(date.getTime())) return localDate(date, timeZone);
  }
  for (const property of Object.values(page.properties)) {
    if (property.type !== "title") continue;
    const match = ISO_DAY.exec(plainText(property.title));
    if (match && isLocalDate(match[1]!)) return match[1]!;
  }
  if (page.created_time) {
    const date = new Date(page.created_time);
    if (!Number.isNaN(date.getTime())) return localDate(date, timeZone);
  }
  return null;
}

/** Lit Notion (lecture seule) et prépare le plan d'import. */
export async function buildHabitsPlan(client: NotionClient, databaseId: string): Promise<HabitImportPlan> {
  const sources = await client.dataSources(databaseId);
  const plan: HabitImportPlan = { habits: [], pages: 0, undated: 0 };
  for (const source of sources) {
    const schema = await client.dataSource(source.id);
    const boxes = Object.entries(schema.properties)
      .filter(([, p]) => p.type === "checkbox")
      .map(([name, p]) => ({ name: name.trim(), propertyId: p.id }))
      .filter((b) => b.name);
    const byProperty = new Map<string, PlannedHabit>(
      boxes.map((b) => [b.name, { externalId: `${source.id}:${b.propertyId}`, name: b.name, days: [] }]),
    );
    for (const page of await client.queryDataSource(source.id)) {
      if (page.in_trash) continue;
      plan.pages++;
      const day = dayOfPage(page);
      if (!day) {
        plan.undated++;
        continue;
      }
      for (const [name, property] of Object.entries(page.properties)) {
        if (property.type !== "checkbox" || property.checkbox !== true) continue;
        byProperty.get(name.trim())?.days.push(day);
      }
    }
    plan.habits.push(...byProperty.values());
  }
  for (const habit of plan.habits) habit.days = [...new Set(habit.days)].sort();
  return plan;
}

export type HabitImportCounts = { habitsCreated: number; habitsExisting: number; checks: number };

/** Écrit le plan dans SYLAS, tout ou rien ; ne modifie jamais une habitude ni une coche déjà là. */
export async function applyHabitsPlan(pool: Pool, plan: HabitImportPlan, actor: Actor): Promise<HabitImportCounts> {
  return withTransaction(pool, async (client) => {
    const counts: HabitImportCounts = { habitsCreated: 0, habitsExisting: 0, checks: 0 };
    for (const habit of plan.habits) {
      const { id, created } = await upsertImportedHabit(client, { externalId: habit.externalId, name: habit.name });
      if (created) counts.habitsCreated++;
      else counts.habitsExisting++;
      counts.checks += await importHabitChecks(client, id, habit.days);
    }
    await emitEvent(client, {
      type: "import.notion_habits_completed",
      actor,
      payload: { habits: counts.habitsCreated, checks: counts.checks, existing: counts.habitsExisting },
    });
    await audit(client, { actor, action: "imports.notion_applied", details: { kind: "habits", ...counts, undated: plan.undated } });
    return counts;
  });
}
