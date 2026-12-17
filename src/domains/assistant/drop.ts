import { z } from "zod";
import type { Actor } from "../../lib/audit/audit";
import type { Pool } from "../../lib/db";
import { emitEvent } from "../../lib/events/events";
import { listContexts } from "../../lib/contexts/contexts";
import { localDate } from "../../lib/time";
import { callClaudeJson, type AiDeps } from "../../ai/gateway";
import { dropJsonSchema, dropResultSchema, dropSystemPrompt, dropUserContent, type DropItem } from "../../ai/prompts/drop-sort";
import { createProposal, type Proposal } from "./proposals";

/**
 * Zone « Déposer », côté texte (17 décembre 2026) : Alex colle en vrac une
 * liste (des choses à faire, des pays visités, des idées de voyage…) ;
 * Claude, sans outil, la découpe ; SYLAS fait une proposition par élément,
 * qu'Alex valide dans « À valider ». Le texte lui-même n'est pas gardé.
 */
export const dropInputSchema = z.object({ text: z.string().trim().min(3).max(8000) });

const WEEKDAY = new Intl.DateTimeFormat("fr-BE", { weekday: "long", timeZone: "Europe/Brussels" });

/** Élément trié → proposition (pur) : le type et ses paramètres. */
export function proposalFor(item: DropItem): { kind: string; payload: Record<string, unknown> } {
  switch (item.kind) {
    case "task":
      return {
        kind: "create_task",
        payload: { title: item.title, dueOn: item.date, contextId: item.context, notes: item.text || null },
      };
    case "event":
      return {
        kind: "create_event",
        payload: { title: item.title, date: item.date, time: item.time, contextId: item.context },
      };
    case "note":
      return { kind: "create_note", payload: { title: item.title, text: item.text, contextId: item.context } };
    case "visited":
      return { kind: "add_visited_place", payload: { name: item.title, countryCode: item.countryCode, visitedOn: item.date } };
    case "bucket":
      return { kind: "add_bucket_item", payload: { text: item.title } };
  }
}

export async function sortDrop(
  pool: Pool,
  deps: AiDeps,
  input: z.input<typeof dropInputSchema>,
  actor: Actor,
  today = localDate(),
): Promise<{ proposals: Proposal[]; skipped: number }> {
  const { text } = dropInputSchema.parse(input);
  const contexts = (await listContexts(pool)).map((c) => ({ id: c.id, label: c.label }));
  const ids = contexts.map((c) => c.id);
  const schema = dropResultSchema(ids);
  const { value } = await callClaudeJson(
    pool,
    deps,
    {
      purpose: "depot",
      system: dropSystemPrompt(contexts),
      messages: [{ role: "user", content: dropUserContent({ today, weekday: WEEKDAY.format(new Date(`${today}T12:00:00Z`)), text }) }],
      jsonSchema: dropJsonSchema(ids),
      maxTokens: 3000,
      actor,
    },
    (raw) => schema.parse(raw),
  );
  const proposals: Proposal[] = [];
  let skipped = 0;
  for (const item of value.items) {
    try {
      proposals.push(await createProposal(pool, { ...proposalFor(item), source: "assistant" }, actor));
    } catch {
      // Un élément mal formé (une date passée refusée…) n'empêche pas les autres.
      skipped++;
    }
  }
  await emitEvent(pool, { type: "drop.sorted", actor, payload: { items: proposals.length } });
  return { proposals, skipped };
}
