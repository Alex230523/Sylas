import { z } from "zod";
import type { Queryable } from "../db";

/**
 * Recherche globale (palette ⌘K), sur tous les éléments de SYLAS.
 *
 * Deux moteurs combinés, tous deux dans PostgreSQL :
 * 1. plein texte en français sans accents (configuration sylas_fr) :
 *    « réunions » trouve « Réunion budget », les mots vides sont ignorés ;
 * 2. trigrammes sur le titre : tolère les fautes de frappe et les débuts de
 *    mot (« tigerst » trouve « Tigerstorm »).
 * Les correspondances plein texte passent devant, puis la proximité du titre.
 * Au lot 7, la recherche « par le sens » (pgvector) viendra s'ajouter ici.
 */
export const searchQuerySchema = z.object({
  q: z.string().trim().min(1).max(200),
  limit: z.coerce.number().int().min(1).max(50).default(12),
  kind: z
    .string()
    .regex(/^[a-z_]+$/)
    .optional(),
  contextId: z
    .string()
    .regex(/^[a-z0-9-]+$/)
    .optional(),
});

export type SearchQuery = z.input<typeof searchQuerySchema>;

export type SearchResult = {
  id: string;
  kind: string;
  title: string;
  summary: string | null;
  context_id: string | null;
  context_label: string | null;
  context_color: string | null;
  updated_at: Date;
  score: number;
};

export async function searchItems(db: Queryable, query: SearchQuery): Promise<SearchResult[]> {
  const { q, limit, kind, contextId } = searchQuerySchema.parse(query);
  const result = await db.query<SearchResult>(
    `WITH query AS (SELECT websearch_to_tsquery('sylas_fr', $1) AS ts, f_unaccent(lower($1)) AS plain)
     SELECT i.id, i.kind, i.title, i.summary, i.context_id, c.label AS context_label, c.color AS context_color,
            i.updated_at,
            (CASE WHEN i.search_vector @@ query.ts THEN 1 ELSE 0 END
              + ts_rank(i.search_vector, query.ts)
              + word_similarity(query.plain, f_unaccent(lower(i.title))))::float AS score
       FROM items i
       CROSS JOIN query
       LEFT JOIN contexts c ON c.id = i.context_id
      WHERE i.archived_at IS NULL
        AND (i.search_vector @@ query.ts OR query.plain <% f_unaccent(lower(i.title)))
        AND ($2::text IS NULL OR i.kind = $2)
        AND ($3::text IS NULL OR i.context_id = $3)
      ORDER BY score DESC, i.updated_at DESC
      LIMIT $4`,
    [q, kind ?? null, contextId ?? null, limit],
  );
  return result.rows;
}
