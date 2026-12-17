import { z } from "zod";
import { lockedVersion } from "../domains/offline/snapshot";
import { textToDoc } from "../domains/notes/doc";
import { withTransaction, type Pool, type PoolClient } from "../lib/db";
import { AppError } from "../lib/errors";
import { isLocalDate } from "../lib/time";
import type { ActionContext, ActionServices } from "./action";
import { resultId } from "./gateway";
import { runAction } from "./run";

/**
 * Le retour du réseau (lot 19, ADR 0049) : les opérations faites hors ligne,
 * dans l'ordre où Alex les a faites, appliquées par la couche d'actions avec
 * ses droits (il est connecté). Chacune :
 * - porte un identifiant choisi par le navigateur : rejouée, elle rend le
 *   même résultat sans rien refaire ;
 * - pour une modification, porte la version de l'élément au moment où Alex
 *   l'a vu : si l'élément a changé depuis, rien n'est écrit, et le conflit
 *   revient au navigateur, qui le montre (jamais d'écrasement silencieux) ;
 * - s'applique dans sa propre transaction, avec son inscription au journal
 *   des opérations : tout ou rien.
 * Version 1 : créer, cocher ou modifier une tâche ; créer un événement ; créer
 * une note. Pas de suppression hors ligne.
 */
const localDay = z.string().refine(isLocalDate, "date attendue au format AAAA-MM-JJ");
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const slug = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/);
const base = { id: z.uuid(), createdAt: z.iso.datetime() };

export const offlineOperationSchema = z.discriminatedUnion("action", [
  z.object({
    ...base,
    action: z.literal("tasks.create"),
    input: z.object({ title: z.string().trim().min(1).max(500), dueOn: localDay.nullish(), contextId: slug.nullish() }),
  }),
  z.object({
    ...base,
    action: z.literal("tasks.update"),
    itemId: z.uuid(),
    baseVersion: z.string().regex(/^\d{1,20}$/),
    input: z
      .object({
        title: z.string().trim().min(1).max(500).optional(),
        dueOn: localDay.nullable().optional(),
        status: z.enum(["todo", "done"]).optional(),
      })
      .refine((p) => Object.keys(p).length > 0, "rien à modifier"),
  }),
  z.object({
    ...base,
    action: z.literal("calendar.event.create"),
    input: z.object({
      title: z.string().trim().min(1).max(500),
      startDate: localDay,
      startTime: time.nullish(),
      durationMinutes: z.number().int().min(5).max(1440).nullish(),
      location: z.string().trim().max(500).nullish(),
    }),
  }),
  z.object({
    ...base,
    action: z.literal("notes.note.create"),
    input: z.object({ title: z.string().trim().min(1).max(300), text: z.string().max(50_000).default("") }),
  }),
]);
export type OfflineOperation = z.infer<typeof offlineOperationSchema>;
export const offlineBatchSchema = z.object({ operations: z.array(offlineOperationSchema).max(200) });

export type OfflineOutcome = {
  id: string;
  outcome: "applied" | "conflict" | "rejected";
  itemId: string | null;
  /** Conflit : la version du serveur, à reprendre si Alex décide de réappliquer sa modification. */
  serverVersion: string | null;
  message: string | null;
};

type Meta = ActionContext["meta"];

export async function applyOfflineOperations(
  pool: Pool,
  operations: readonly OfflineOperation[],
  meta: Meta = {},
  services: ActionServices = {},
): Promise<OfflineOutcome[]> {
  await pool.query(`DELETE FROM offline_operations WHERE received_at < now() - interval '90 days'`);
  const outcomes: OfflineOutcome[] = [];
  for (const operation of operations) outcomes.push(await applyOne(pool, operation, meta, services));
  return outcomes;
}

async function applyOne(pool: Pool, operation: OfflineOperation, meta: Meta, services: ActionServices): Promise<OfflineOutcome> {
  try {
    return await withTransaction(pool, async (client) => {
      // Déjà reçue : le même résultat, sans rien refaire. Le verrou sérialise deux envois simultanés.
      await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [operation.id]);
      const seen = (
        await client.query<{
          outcome: OfflineOutcome["outcome"];
          item_id: string | null;
          server_version: string | null;
          message: string | null;
        }>(`SELECT outcome, item_id, server_version, message FROM offline_operations WHERE id = $1`, [operation.id])
      ).rows[0];
      if (seen)
        return { id: operation.id, outcome: seen.outcome, itemId: seen.item_id, serverVersion: seen.server_version, message: seen.message };
      const outcome = await execute(client, operation, meta, services);
      await client.query(
        `INSERT INTO offline_operations (id, action, outcome, item_id, server_version, message) VALUES ($1, $2, $3, $4, $5, $6)`,
        [operation.id, operation.action, outcome.outcome, outcome.itemId, outcome.serverVersion ?? null, outcome.message ?? null],
      );
      return outcome;
    });
  } catch (error) {
    // Une panne (base injoignable…) n'est pas un refus : l'envoi échoue, et le navigateur garde l'opération pour plus tard.
    if (!(error instanceof AppError) && !(error instanceof z.ZodError)) throw error;
    // Refusée (entrée invalide, élément disparu…) : notée à part, pour que la renvoyer donne la même réponse.
    const message = error instanceof AppError ? error.message : "données invalides";
    await pool.query(
      `INSERT INTO offline_operations (id, action, outcome, message) VALUES ($1, $2, 'rejected', $3) ON CONFLICT (id) DO NOTHING`,
      [operation.id, operation.action, message.slice(0, 300)],
    );
    return { id: operation.id, outcome: "rejected", itemId: null, serverVersion: null, message };
  }
}

async function execute(client: PoolClient, operation: OfflineOperation, meta: Meta, services: ActionServices): Promise<OfflineOutcome> {
  const owner = { kind: "owner" } as const;
  const applied = (result: unknown): OfflineOutcome => ({
    id: operation.id,
    outcome: "applied",
    itemId: resultId(result),
    serverVersion: null,
    message: null,
  });
  switch (operation.action) {
    case "tasks.create":
      return applied(await runAction(client, owner, "tasks.create", operation.input, meta, services));
    case "tasks.update": {
      const current = await lockedVersion(client, operation.itemId);
      if (current === null) throw new AppError("NOT_FOUND", "cette tâche n'existe plus");
      if (current !== operation.baseVersion) {
        return {
          id: operation.id,
          outcome: "conflict",
          itemId: operation.itemId,
          serverVersion: current,
          message: "la tâche a changé ailleurs depuis ta modification",
        };
      }
      await runAction(client, owner, "tasks.update", { id: operation.itemId, patch: operation.input }, meta, services);
      return { id: operation.id, outcome: "applied", itemId: operation.itemId, serverVersion: null, message: null };
    }
    case "calendar.event.create":
      return applied(
        await runAction(
          client,
          owner,
          "calendar.event.create",
          {
            ...operation.input,
            durationMinutes: operation.input.startTime ? (operation.input.durationMinutes ?? 60) : null,
            allDay: !operation.input.startTime,
          },
          meta,
          services,
        ),
      );
    case "notes.note.create":
      return applied(
        await runAction(
          client,
          owner,
          "notes.note.create",
          { title: operation.input.title, body: operation.input.text ? textToDoc(operation.input.text) : undefined },
          meta,
          services,
        ),
      );
  }
}
