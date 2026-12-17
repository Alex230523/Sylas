import { z } from "zod";
import { withTransaction, type Queryable } from "../../lib/db";
import type { Actor } from "../../lib/audit/audit";
import { AppError } from "../../lib/errors";
import { emitEvent } from "../../lib/events/events";
import { listOccurrences } from "../calendar/events";
import { appendBlocks, nodes, textToDoc, type DocNode, type NoteDoc } from "./doc";
import { createNote, updateNote } from "./notes";

/**
 * Mémo vocal (lot 7, ADR 0032) : Alex dicte après une réunion ; l'iPhone
 * transcrit (Raccourci « Mémo pour SYLAS », dictée d'Apple sur l'appareil) et
 * poste le TEXTE avec un jeton de portée « notes ». L'audio ne quitte jamais
 * l'iPhone.
 *
 * Le mémo devient une note, rattachée à la réunion qui vient d'avoir lieu
 * (en cours, ou finie depuis moins de deux heures). La règle « Compte rendu
 * de réunion » le fait ensuite résumer par Claude : compte rendu, décisions,
 * tâches PROPOSÉES (Alex les valide dans l'Assistant).
 */
export const memoInputSchema = z.object({
  texte: z.string().trim().min(1, "mémo vide").max(50_000),
  titre: z.string().trim().min(1).max(200).optional(),
  /**
   * Lot 20 : « note » pour une note partagée depuis Notes d'Apple (Raccourci
   * « Partager vers SYLAS ») — rangée telle quelle, sans réunion ni compte
   * rendu de Claude. Par défaut, un mémo dicté (ADR 0032).
   */
  nature: z.enum(["memo", "note"]).default("memo"),
});

/** Titre d'une note partagée sans titre : sa première ligne, raccourcie. */
export function noteTitleFrom(text: string): string {
  const first =
    text
      .split(/\r?\n/)
      .find((l) => l.trim())
      ?.trim() ?? "Note";
  return first.length > 120 ? `${first.slice(0, 119)}…` : first;
}

/** Une réunion « vient d'avoir lieu » si elle est en cours ou finie depuis moins de ce délai. */
export const MEMO_EVENT_WINDOW_MS = 2 * 3_600_000;
export const MAX_MEMO_ATTEMPTS = 5;

/** La réunion à laquelle rattacher un mémo dicté maintenant (la plus récente, jamais une journée entière). */
export async function memoEvent(db: Queryable, now: Date): Promise<{ id: string; title: string } | null> {
  const occurrences = await listOccurrences(db, new Date(now.getTime() - MEMO_EVENT_WINDOW_MS), new Date(now.getTime() + 60_000));
  const candidates = occurrences
    .filter((o) => !o.allDay && o.start.getTime() <= now.getTime() && o.end.getTime() >= now.getTime() - MEMO_EVENT_WINDOW_MS)
    .sort((a, b) => b.start.getTime() - a.start.getTime());
  const event = candidates[0];
  return event ? { id: event.eventId, title: event.title } : null;
}

function frenchTime(now: Date): string {
  return new Intl.DateTimeFormat("fr-BE", { dateStyle: "long", timeStyle: "short", timeZone: "Europe/Brussels" }).format(now);
}

export async function receiveMemo(
  db: Queryable,
  input: z.input<typeof memoInputSchema>,
  actor: Actor,
  now = new Date(),
): Promise<{ id: string; eventTitle: string | null; nature: "memo" | "note" }> {
  const data = memoInputSchema.parse(input);
  return withTransaction(db, async (client) => {
    if (data.nature === "note") {
      // Une note d'Apple n'est pas une réunion : ni rattachement, ni compte rendu, ni IA.
      const id = await createNote(
        client,
        { title: (data.titre ?? noteTitleFrom(data.texte)).slice(0, 300), body: textToDoc(data.texte), category: null },
        actor,
      );
      return { id, eventTitle: null, nature: "note" as const };
    }
    const event = await memoEvent(client, now);
    const title = (data.titre ?? (event ? `Mémo — ${event.title}` : `Mémo vocal du ${frenchTime(now)}`)).slice(0, 300);
    const body: NoteDoc = { type: "doc", content: [nodes.heading(2, "Mémo dicté"), ...(textToDoc(data.texte).content ?? [])] };
    const id = await createNote(client, { title, body, category: event ? "Réunion" : null }, actor, {
      source: "memo",
      eventId: event?.id ?? null,
      memoText: data.texte,
    });
    await emitEvent(client, { type: "note.memo_received", actor, itemId: id, payload: {} });
    return { id, eventTitle: event?.title ?? null, nature: "memo" as const };
  });
}

export async function pendingMemos(
  db: Queryable,
  limit = 5,
): Promise<{ id: string; title: string; text: string; eventTitle: string | null }[]> {
  return (
    await db.query<{ item_id: string; title: string; memo_text: string; event_title: string | null }>(
      `SELECT n.item_id, i.title, n.memo_text, e.title AS event_title
         FROM notes n JOIN items i ON i.id = n.item_id LEFT JOIN items e ON e.id = n.event_item_id
        WHERE n.memo_status = 'pending' AND i.archived_at IS NULL AND n.memo_text IS NOT NULL
        ORDER BY i.created_at LIMIT $1`,
      [limit],
    )
  ).rows.map((r) => ({ id: r.item_id, title: r.title, text: r.memo_text, eventTitle: r.event_title }));
}

export type MemoSummary = { summary: string; decisions: string[]; tasks: { title: string; dueOn: string | null }[] };

/** Le compte rendu de Claude, ajouté sous le mémo dans la note (le texte dicté reste tel quel). */
export async function saveMemoSummary(db: Queryable, id: string, result: MemoSummary, actor: Actor): Promise<boolean> {
  return withTransaction(db, async (client) => {
    const row = (
      await client.query<{ body: NoteDoc }>(`SELECT body FROM notes WHERE item_id = $1 AND memo_status = 'pending' FOR UPDATE`, [id])
    ).rows[0];
    if (!row) return false;
    const blocks: DocNode[] = [nodes.heading(2, "Compte rendu"), ...(textToDoc(result.summary).content ?? [])];
    if (result.decisions.length) blocks.push(nodes.heading(2, "Décisions"), nodes.bullets(result.decisions));
    if (result.tasks.length) {
      blocks.push(
        nodes.heading(2, "À faire (proposé dans l'Assistant)"),
        nodes.tasks(result.tasks.map((t) => (t.dueOn ? `${t.title} (pour le ${t.dueOn})` : t.title))),
      );
    }
    await updateNote(client, id, { body: appendBlocks(row.body, blocks) }, actor);
    await client.query(`UPDATE notes SET memo_status = 'summarized' WHERE item_id = $1`, [id]);
    await emitEvent(client, { type: "note.memo_summarized", actor, itemId: id, payload: { tasks: result.tasks.length } });
    return true;
  });
}

/** Un essai raté : le mémo reste en file jusqu'à MAX_MEMO_ATTEMPTS, puis passe « échoué » (la note reste). */
export async function memoFailed(db: Queryable, id: string): Promise<"retry" | "failed"> {
  const row = (
    await db.query<{ memo_attempts: number }>(
      `UPDATE notes SET memo_attempts = memo_attempts + 1,
              memo_status = CASE WHEN memo_attempts + 1 >= $2 THEN 'failed' ELSE memo_status END
        WHERE item_id = $1 AND memo_status = 'pending' RETURNING memo_attempts`,
      [id, MAX_MEMO_ATTEMPTS],
    )
  ).rows[0];
  if (!row) throw new AppError("NOT_FOUND", "mémo introuvable");
  return row.memo_attempts >= MAX_MEMO_ATTEMPTS ? "failed" : "retry";
}

/** « Refaire le compte rendu » : un mémo échoué repart en file. */
export async function retryMemo(db: Queryable, id: string, actor: Actor): Promise<void> {
  await withTransaction(db, async (client) => {
    const updated = await client.query(
      `UPDATE notes SET memo_status = 'pending', memo_attempts = 0 WHERE item_id = $1 AND memo_status = 'failed'`,
      [id],
    );
    if (!updated.rowCount) throw new AppError("NOT_FOUND", "aucun compte rendu à refaire pour cette note");
    await emitEvent(client, { type: "item.updated", actor, itemId: id, payload: { fields: ["memo"] } });
  });
}
