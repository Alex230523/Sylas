import { randomUUID } from "node:crypto";
import { decryptField, encryptField, type Keyring } from "../../lib/crypto/field-encryption";
import type { Queryable } from "../../lib/db";

/**
 * Historique du conseiller sport (31/12/2026) : ce que le conseiller a dit — une règle de SYLAS ou un texte de
 * l'IA — et ce qu'Alex en a fait. Un conseil ne s'écrit qu'une fois (`dedupeKey`) : c'est aussi ce qui empêche
 * une proposition refusée de revenir. Le texte nomme des séances et parle de la forme : il est chiffré.
 */
export const ADVICE_SOURCES = ["rule", "ai"] as const;
export const ADVICE_SCOPES = ["week", "gym", "run"] as const;
export const ADVICE_KINDS = ["text", "add", "move", "cancel", "load"] as const;
export const ADVICE_DECISIONS = ["read", "accepted", "refused"] as const;
export type AdviceSource = (typeof ADVICE_SOURCES)[number];
export type AdviceScope = (typeof ADVICE_SCOPES)[number];
export type AdviceKind = (typeof ADVICE_KINDS)[number];
export type AdviceDecision = (typeof ADVICE_DECISIONS)[number];

export const ADVICE_SCOPE_LABELS: Record<AdviceScope, string> = { week: "Semaine", gym: "Salle", run: "Course" };
export const ADVICE_SOURCE_LABELS: Record<AdviceSource, string> = { rule: "Règle", ai: "IA" };
export const ADVICE_KIND_LABELS: Record<AdviceKind, string> = {
  text: "Avis",
  add: "Ajouter",
  move: "Déplacer",
  cancel: "Annuler",
  load: "Charge",
};
export const ADVICE_DECISION_LABELS: Record<AdviceDecision, string> = { read: "Lu", accepted: "Accepté", refused: "Refusé" };

export type AdviceBody = { title: string; why: string };
export type AdviceRecord = {
  source: AdviceSource;
  scope: AdviceScope;
  kind: AdviceKind;
  dedupeKey: string;
  body: AdviceBody;
  decision?: AdviceDecision;
};
export type LoggedAdvice = Omit<AdviceRecord, "decision"> & {
  id: string;
  createdAt: Date;
  decision: AdviceDecision;
  decidedAt: Date | null;
};

const context = (id: string) => `sport:conseil-historique:${id}`;
const clip = (text: string, max: number) => text.trim().slice(0, max);

/**
 * Note un conseil. Déjà noté (même clé) : seule la décision change, et seulement vers « accepté » ou « refusé »
 * — un conseil décidé ne redevient pas « lu ». Rend vrai si la ligne a été créée ou sa décision changée.
 */
export async function recordAdvice(db: Queryable, keyring: Keyring, record: AdviceRecord, now = new Date()): Promise<boolean> {
  const id = randomUUID();
  const decision = record.decision ?? "read";
  const body: AdviceBody = { title: clip(record.body.title, 300), why: clip(record.body.why, 600) };
  const result = await db.query(
    `INSERT INTO sport_advice_log (id, created_at, source, scope, kind, dedupe_key, body_enc, decision, decided_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
     ON CONFLICT (dedupe_key) DO UPDATE SET decision = EXCLUDED.decision, decided_at = EXCLUDED.decided_at
       WHERE EXCLUDED.decision <> 'read' AND sport_advice_log.decision = 'read'`,
    [
      id,
      now,
      record.source,
      record.scope,
      record.kind,
      record.dedupeKey.slice(0, 200),
      encryptField(keyring, JSON.stringify(body), context(id)),
      decision,
      decision === "read" ? null : now,
    ],
  );
  return (result.rowCount ?? 0) > 0;
}

/** Les clés déjà décidées parmi celles-ci : une proposition acceptée ou refusée ne se montre plus. */
export async function decidedKeys(db: Queryable, keys: readonly string[]): Promise<Set<string>> {
  if (keys.length === 0) return new Set();
  const rows = await db.query<{ dedupe_key: string }>(
    `SELECT dedupe_key FROM sport_advice_log WHERE dedupe_key = ANY($1) AND decision <> 'read'`,
    [keys],
  );
  return new Set(rows.rows.map((r) => r.dedupe_key));
}

export const ADVICE_LOG_PAGE = 100;

/** L'historique, du plus récent au plus ancien. Une ligne illisible (clé changée) est sautée, pas fatale. */
export async function listAdviceLog(
  db: Queryable,
  keyring: Keyring,
  filter: { scope?: AdviceScope | null; limit?: number } = {},
): Promise<LoggedAdvice[]> {
  const rows = await db.query<{
    id: string;
    created_at: Date;
    source: AdviceSource;
    scope: AdviceScope;
    kind: AdviceKind;
    dedupe_key: string;
    body_enc: string;
    decision: AdviceDecision;
    decided_at: Date | null;
  }>(
    `SELECT id, created_at, source, scope, kind, dedupe_key, body_enc, decision, decided_at
       FROM sport_advice_log WHERE ($1::text IS NULL OR scope = $1) ORDER BY created_at DESC, id LIMIT $2`,
    [filter.scope ?? null, Math.min(filter.limit ?? ADVICE_LOG_PAGE, 500)],
  );
  return rows.rows.flatMap((r) => {
    try {
      const body = JSON.parse(decryptField(keyring, r.body_enc, context(r.id))) as AdviceBody;
      return [
        {
          id: r.id,
          createdAt: r.created_at,
          source: r.source,
          scope: r.scope,
          kind: r.kind,
          dedupeKey: r.dedupe_key,
          body,
          decision: r.decision,
          decidedAt: r.decided_at,
        },
      ];
    } catch {
      return [];
    }
  });
}

/** Efface un conseil de l'historique, ou tout l'historique. Rend le nombre de lignes effacées. */
export async function forgetAdvice(db: Queryable, id: string | "all"): Promise<number> {
  const result =
    id === "all" ? await db.query(`DELETE FROM sport_advice_log`) : await db.query(`DELETE FROM sport_advice_log WHERE id = $1`, [id]);
  return result.rowCount ?? 0;
}
