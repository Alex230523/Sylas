import { randomBytes } from "node:crypto";
import { z } from "zod";
import { AppError } from "../../lib/errors";
import { withTransaction, type Queryable } from "../../lib/db";
import { audit, type Actor } from "../../lib/audit/audit";
import { sha256 } from "../../lib/crypto/field-encryption";
import { emitEvent } from "../../lib/events/events";
import { listContexts } from "../../lib/contexts/contexts";
import { localDate } from "../../lib/time";
import { listCategories } from "./categories";
import { parseQuickAdd } from "./quick-add";
import { createTask, type Task } from "./tasks";

/**
 * Capture rapide : une phrase devient une tâche « à trier ».
 *
 * Deux entrées :
 * - la saisie rapide de SYLAS (cockpit, page Tâches), avec la session d'Alex ;
 * - les Raccourcis iOS (« Dis Siri, note dans SYLAS… », partage), qui
 *   s'authentifient par un JETON DE CAPTURE (ADR 0015) : il ne permet QUE
 *   d'ajouter une tâche à trier, rien lire ni rien modifier d'autre.
 *
 * Un jeton n'est montré qu'une fois ; la base n'en garde que l'empreinte
 * SHA-256 (32 octets aléatoires : une empreinte simple suffit, rien à deviner).
 */
export const TOKEN_PREFIX = "sylas_cap_";

/**
 * Portée d'un jeton (lot 2) : « capture » n'ajoute qu'une tâche à trier ;
 * « assistant » pose une question à SYLAS (« Dis Siri, SYLAS ») et ne peut
 * créer que des PROPOSITIONS, validées ensuite par Alex dans SYLAS ;
 * « documents » (lot 3) ne fait que déposer un document. Lot 5 : « sante »
 * ne fait que recevoir les envois de Health Auto Export (séances et
 * mesures), « sport » ne fait que noter une arrivée à la salle (ADR 0028).
 * Lot 7 : « notes » ne fait que déposer un mémo. Lot 9 : « streameo » ne fait
 * que recevoir les événements de lecture de Streameo (ADR 0035). Atlas : « voyages » ne fait que déposer les exports
 * Pin Traveler du dossier surveillé du Mac ; un dépôt n'écrit aucun lieu, il attend Alex. 30/12/2026 :
 * « consommables » ne fait que retirer 1 à un consommable (bouton physique, étiquette NFC).
 */
export const TOKEN_SCOPES = [
  "capture",
  "assistant",
  "documents",
  "sante",
  "sport",
  "notes",
  "streameo",
  "homestead",
  "messages",
  "voyages",
  "consommables",
  "trajets",
] as const;
export type TokenScope = (typeof TOKEN_SCOPES)[number];

export type CaptureToken = {
  id: string;
  label: string;
  scope: TokenScope;
  hint: string;
  createdAt: Date;
  lastUsedAt: Date | null;
  revokedAt: Date | null;
};

export const captureTokenInputSchema = z.object({
  label: z.string().trim().min(1).max(60),
  scope: z.enum(TOKEN_SCOPES).default("capture"),
});

export async function listCaptureTokens(db: Queryable): Promise<CaptureToken[]> {
  const rows = await db.query<{
    id: string;
    label: string;
    scope: TokenScope;
    token_hint: string;
    created_at: Date;
    last_used_at: Date | null;
    revoked_at: Date | null;
  }>(
    `SELECT id, label, scope, token_hint, created_at, last_used_at, revoked_at FROM capture_tokens ORDER BY revoked_at NULLS FIRST, created_at DESC`,
  );
  return rows.rows.map((r) => ({
    id: r.id,
    label: r.label,
    scope: r.scope,
    hint: r.token_hint,
    createdAt: r.created_at,
    lastUsedAt: r.last_used_at,
    revokedAt: r.revoked_at,
  }));
}

/** Crée un jeton et le retourne EN CLAIR, une seule fois. */
export async function createCaptureToken(
  db: Queryable,
  input: z.input<typeof captureTokenInputSchema>,
  actor: Actor,
  meta: { ipAddress?: string | null; userAgent?: string | null } = {},
): Promise<{ token: string; record: CaptureToken }> {
  const { label, scope } = captureTokenInputSchema.parse(input);
  const token = `${TOKEN_PREFIX}${randomBytes(32).toString("base64url")}`;
  return withTransaction(db, async (client) => {
    const row = (
      await client.query<{ id: string; created_at: Date }>(
        `INSERT INTO capture_tokens (label, scope, token_hash, token_hint) VALUES ($1, $2, $3, $4) RETURNING id, created_at`,
        [label, scope, sha256(token), token.slice(-4)],
      )
    ).rows[0]!;
    await audit(client, { actor, action: "tasks.capture_token_created", target: row.id, details: { label, scope }, ...meta });
    return {
      token,
      record: { id: row.id, label, scope, hint: token.slice(-4), createdAt: row.created_at, lastUsedAt: null, revokedAt: null },
    };
  });
}

export async function revokeCaptureToken(
  db: Queryable,
  id: string,
  actor: Actor,
  meta: { ipAddress?: string | null; userAgent?: string | null } = {},
): Promise<void> {
  if (!z.uuid().safeParse(id).success) throw new AppError("NOT_FOUND");
  await withTransaction(db, async (client) => {
    const result = await client.query(`UPDATE capture_tokens SET revoked_at = now() WHERE id = $1 AND revoked_at IS NULL`, [id]);
    if (!result.rowCount) throw new AppError("NOT_FOUND");
    await audit(client, { actor, action: "tasks.capture_token_revoked", target: id, ...meta });
  });
}

/**
 * Retrouve un jeton valide (non révoqué) DE CETTE PORTÉE ; `null` sinon. Note
 * la date d'utilisation. Un jeton « capture » n'ouvre jamais l'assistant, et
 * inversement.
 */
export async function authenticateCaptureToken(
  db: Queryable,
  token: string,
  scope: TokenScope = "capture",
): Promise<{ id: string; label: string } | null> {
  if (!token.startsWith(TOKEN_PREFIX) || token.length > 200) return null;
  const row = (
    await db.query<{ id: string; label: string }>(
      `UPDATE capture_tokens SET last_used_at = now() WHERE token_hash = $1 AND revoked_at IS NULL AND scope = $2 RETURNING id, label`,
      [sha256(token), scope],
    )
  ).rows[0];
  return row ?? null;
}

export const captureInputSchema = z.object({
  text: z.string().trim().min(1).max(1000),
  // Lien partagé depuis Safari ou une autre app : gardé dans les notes de la tâche.
  url: z.url().max(2000).nullish(),
});

/**
 * Transforme une phrase en tâche « à trier » (saisie rapide française,
 * quick-add.ts). La tâche reste à trier même si la phrase donne une date : Alex
 * garde la main sur ce qui entre dans « Aujourd'hui ».
 */
export async function captureTask(
  db: Queryable,
  input: z.input<typeof captureInputSchema>,
  options: { via: "shortcut" | "quick-add"; actor: Actor; today?: string; status?: "inbox" | "todo" },
): Promise<Task> {
  const data = captureInputSchema.parse(input);
  const [contexts, categories] = await Promise.all([listContexts(db), listCategories(db)]);
  const parsed = parseQuickAdd(data.text, { today: options.today ?? localDate(), contexts, categories });
  return withTransaction(db, async (client) => {
    const task = await createTask(
      client,
      {
        title: parsed.title,
        notes: data.url ?? null,
        contextId: parsed.contextId ?? null,
        categoryId: parsed.categoryId ?? null,
        importance: parsed.importance ?? 2,
        dueOn: parsed.dueOn ?? null,
        dueTime: parsed.dueTime ?? null,
        estimateMinutes: parsed.estimateMinutes ?? null,
        recurrence: parsed.recurrence ?? null,
        status: options.status ?? "inbox",
      },
      options.actor,
    );
    await emitEvent(client, { type: "task.captured", actor: options.actor, itemId: task.id, payload: { via: options.via } });
    return task;
  });
}
