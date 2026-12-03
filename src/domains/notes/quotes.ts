import { createHash } from "node:crypto";
import { z } from "zod";
import { withTransaction, type Queryable } from "../../lib/db";
import { audit, type Actor } from "../../lib/audit/audit";
import { AppError } from "../../lib/errors";
import { archiveItem, createItem } from "../../lib/items/items";

/**
 * Citations (lot 7) : la base « Citations » de Notion, et la citation du jour
 * du cockpit. Le choix du jour est calculé (pas de tâche planifiée, pas de
 * Make.com) : le même jour donne la même citation, sur tous les appareils.
 */
export type Quote = { id: string; text: string; author: string | null; theme: string | null; language: string | null };

export const quoteInputSchema = z.object({
  text: z.string().trim().min(1).max(2000),
  author: z
    .string()
    .trim()
    .max(200)
    .nullish()
    .transform((v) => v || null),
  theme: z
    .string()
    .trim()
    .max(60)
    .nullish()
    .transform((v) => v || null),
  language: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z]{2}$/)
    .nullish()
    .transform((v) => v || null),
});

const SELECT = `SELECT q.item_id AS id, q.text, q.author, q.theme, q.language FROM quotes q JOIN items i ON i.id = q.item_id WHERE i.archived_at IS NULL`;

function quoteTitle(text: string, author: string | null): string {
  const short = text.length > 140 ? `${text.slice(0, 137)}…` : text;
  return `« ${short} »${author ? ` — ${author}` : ""}`;
}

export async function createQuote(
  db: Queryable,
  input: z.input<typeof quoteInputSchema>,
  actor: Actor,
  externalId?: string,
): Promise<string> {
  const data = quoteInputSchema.parse(input);
  return withTransaction(db, async (client) => {
    const item = await createItem(
      client,
      {
        kind: "quote",
        title: quoteTitle(data.text, data.author),
        summary: data.theme,
        source: externalId ? "notion" : "sylas",
        externalId: externalId ?? null,
      },
      actor,
    );
    await client.query(`INSERT INTO quotes (item_id, text, author, theme, language) VALUES ($1, $2, $3, $4, $5)`, [
      item.id,
      data.text,
      data.author,
      data.theme,
      data.language,
    ]);
    return item.id;
  });
}

export async function listQuotes(db: Queryable): Promise<Quote[]> {
  return (await db.query<Quote>(`${SELECT} ORDER BY q.theme NULLS LAST, q.author NULLS LAST, q.text`)).rows;
}

export async function removeQuote(db: Queryable, id: string, actor: Actor): Promise<void> {
  await withTransaction(db, async (client) => {
    const found = await client.query(`${SELECT} AND q.item_id = $1`, [id]);
    if (!found.rowCount) throw new AppError("NOT_FOUND", "citation introuvable");
    await archiveItem(client, id, actor);
    await audit(client, { actor, action: "notes.quote_removed", target: id });
  });
}

/** Rang de la citation d'un jour parmi `count` : stable dans la journée, mélangé d'un jour à l'autre. */
export function quoteIndexForDay(day: string, count: number): number {
  if (count <= 0) return -1;
  const digest = createHash("sha256").update(`citation:${day}`).digest();
  return digest.readUInt32BE(0) % count;
}

export async function quoteOfDay(db: Queryable, day: string): Promise<Quote | null> {
  const quotes = (await db.query<Quote>(`${SELECT} ORDER BY q.item_id`)).rows;
  const index = quoteIndexForDay(day, quotes.length);
  return index >= 0 ? quotes[index]! : null;
}
