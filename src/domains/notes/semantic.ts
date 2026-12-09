import { createHash } from "node:crypto";
import { withTransaction, type Queryable } from "../../lib/db";
import { chunkText } from "./format";

/**
 * Recherche « par le sens » (lot 7, ADR 0032).
 *
 * Le texte de chaque note est coupé en morceaux ; un service LOCAL
 * d'empreintes (Text Embeddings Inference sur le NAS, modèle
 * multilingual-e5-small) en tire un vecteur normalisé par morceau. Une
 * question reçoit aussi son vecteur, et les morceaux les plus proches
 * (produit scalaire = cosinus) donnent les notes. Rien ne sort du NAS.
 *
 * Le service est derrière un port (`Embedder`) : un faux en tests, le vrai
 * dans src/connectors/embeddings.
 */
export type Embedder = {
  /** Nom du modèle, gardé avec chaque vecteur : changer de modèle recalcule tout. */
  model: string;
  /** Un vecteur normalisé par texte, dans l'ordre. `kind` : texte rangé ou question posée. */
  embed(texts: string[], kind: "passage" | "query"): Promise<number[][]>;
};

/** Sous ce score, un morceau n'est pas montré (bruit). */
export const MIN_SIMILARITY = 0.3;

/** Taille des vecteurs couverts par l'index pgvector (multilingual-e5-small, migration 0030). */
export const INDEXED_DIMENSIONS = 384;

/** Morceaux candidats lus dans l'index avant de les regrouper par note : assez pour remplir dix notes. */
export const INDEX_CANDIDATES = 200;

/**
 * L'index HNSW existe-t-il ? Seulement là où pgvector est installé (production,
 * CI) ; ailleurs, la recherche compare tous les morceaux, avec le même résultat.
 */
export async function noteVectorIndex(db: Queryable): Promise<boolean> {
  return (await db.query(`SELECT 1 FROM pg_indexes WHERE indexname = 'note_chunks_embedding_384'`)).rowCount === 1;
}

/**
 * Les morceaux les plus proches par l'index : la requête porte sur la seule
 * table des morceaux, avec exactement l'expression et le filtre de l'index
 * (sinon PostgreSQL ne s'en sert pas). Le score est rendu positif comme
 * `sylas_dot` (`<#>` donne le produit scalaire négatif).
 */
export const INDEXED_CANDIDATES_SQL = `
  SELECT item_id, text, -(embedding::vector(384) <#> $1::real[]::vector(384)) AS score
    FROM note_chunks
   WHERE cardinality(embedding) = 384 AND model = $2
   ORDER BY embedding::vector(384) <#> $1::real[]::vector(384)
   LIMIT $3`;

export function textHash(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

/** Vecteur ramené à une longueur de 1 (le produit scalaire devient le cosinus). */
export function normalize(vector: number[]): number[] {
  const norm = Math.sqrt(vector.reduce((s, x) => s + x * x, 0));
  if (!Number.isFinite(norm) || norm === 0) throw new Error("vecteur nul ou invalide");
  return vector.map((x) => x / norm);
}

/**
 * Notes dont le texte a changé (ou jamais calculées, ou calculées par un autre
 * modèle). L'empreinte du texte se calcule dans PostgreSQL : on ne relit pas
 * toutes les notes à chaque passage.
 */
export async function notesToEmbed(db: Queryable, model: string, limit = 20): Promise<{ id: string; text: string; hash: string }[]> {
  return (
    await db.query<{ item_id: string; text: string; hash: string }>(
      `SELECT item_id, text, hash FROM (
         SELECT n.item_id, btrim(i.title || E'\n\n' || n.body_text) AS text, n.embedded_hash, n.embedded_model, i.updated_at,
                encode(sha256(convert_to(btrim(i.title || E'\n\n' || n.body_text), 'UTF8')), 'hex') AS hash
           FROM notes n JOIN items i ON i.id = n.item_id
          WHERE i.archived_at IS NULL AND NOT n.is_template) t
        WHERE embedded_hash IS DISTINCT FROM hash OR embedded_model IS DISTINCT FROM $1
        ORDER BY updated_at DESC LIMIT $2`,
      [model, limit],
    )
  ).rows.map((r) => ({ id: r.item_id, text: r.text, hash: r.hash }));
}

/** Remplace les morceaux d'une note par leurs nouveaux vecteurs (si son texte n'a pas encore changé entre-temps). */
export async function storeNoteEmbeddings(
  db: Queryable,
  note: { id: string; hash: string },
  model: string,
  chunks: { text: string; embedding: number[] }[],
): Promise<void> {
  await withTransaction(db, async (client) => {
    await client.query(`DELETE FROM note_chunks WHERE item_id = $1`, [note.id]);
    for (const [index, chunk] of chunks.entries()) {
      await client.query(`INSERT INTO note_chunks (item_id, chunk, text, embedding, model) VALUES ($1, $2, $3, $4::real[], $5)`, [
        note.id,
        index,
        chunk.text.slice(0, 4000),
        normalize(chunk.embedding),
        model,
      ]);
    }
    await client.query(`UPDATE notes SET embedded_hash = $2, embedded_model = $3 WHERE item_id = $1`, [note.id, note.hash, model]);
  });
}

/** Calcule les empreintes des notes qui en ont besoin ; rend le nombre de notes traitées. */
export async function embedPendingNotes(db: Queryable, embedder: Embedder, limit = 20): Promise<number> {
  const pending = await notesToEmbed(db, embedder.model, limit);
  for (const note of pending) {
    const pieces = chunkText(note.text);
    const vectors = pieces.length ? await embedder.embed(pieces, "passage") : [];
    if (vectors.length !== pieces.length) throw new Error("le service d'empreintes n'a pas rendu un vecteur par morceau");
    await storeNoteEmbeddings(
      db,
      note,
      embedder.model,
      pieces.map((text, i) => ({ text, embedding: vectors[i]! })),
    );
  }
  return pending.length;
}

export type SemanticHit = { id: string; title: string; snippet: string; score: number; category: string | null };

type ScoredChunk = { item_id: string; title: string; text: string; score: number; category: string | null };

/**
 * Les notes dont un morceau est le plus proche de la question, avec ce morceau
 * comme extrait. Par l'index pgvector quand il existe et que les vecteurs ont
 * sa taille ; sinon en comparant tous les morceaux. `useIndex: false` force la
 * comparaison complète (les tests vérifient que les deux chemins s'accordent).
 */
export async function semanticSearch(
  db: Queryable,
  embedder: Embedder,
  question: string,
  limit = 10,
  options: { useIndex?: boolean } = {},
): Promise<SemanticHit[]> {
  const q = question.trim().slice(0, 500);
  if (!q) return [];
  const [raw] = await embedder.embed([q], "query");
  if (!raw) return [];
  const vector = normalize(raw);
  const indexed = options.useIndex !== false && vector.length === INDEXED_DIMENSIONS && (await noteVectorIndex(db));
  const rows = indexed ? await indexedChunks(db, vector, embedder.model) : await scannedChunks(db, vector, embedder.model);
  return rows
    .filter((r) => r.score >= MIN_SIMILARITY)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((r) => ({
      id: r.item_id,
      title: r.title,
      snippet: r.text.length > 240 ? `${r.text.slice(0, 237)}…` : r.text,
      score: r.score,
      category: r.category,
    }));
}

/** Comparaison complète : le meilleur morceau de chaque note. */
async function scannedChunks(db: Queryable, vector: number[], model: string): Promise<ScoredChunk[]> {
  return (
    await db.query<ScoredChunk>(
      `SELECT DISTINCT ON (c.item_id) c.item_id, i.title, c.text, sylas_dot(c.embedding, $1::real[]) AS score, n.category
         FROM note_chunks c JOIN notes n ON n.item_id = c.item_id JOIN items i ON i.id = c.item_id
        WHERE i.archived_at IS NULL AND c.model = $2
        ORDER BY c.item_id, score DESC`,
      [vector, model],
    )
  ).rows;
}

/**
 * Par l'index : les morceaux candidats, puis le meilleur de chaque note encore
 * en place. Le parcours itératif de pgvector 0.8 continue tant que le filtre
 * du modèle écarte des morceaux ; l'ordre « relâché » est retrié ici.
 */
async function indexedChunks(db: Queryable, vector: number[], model: string): Promise<ScoredChunk[]> {
  return withTransaction(db, async (client) => {
    await client.query(`SET LOCAL hnsw.ef_search = ${INDEX_CANDIDATES}`);
    await client.query(`SET LOCAL hnsw.iterative_scan = relaxed_order`);
    return (
      await client.query<ScoredChunk>(
        `SELECT DISTINCT ON (c.item_id) c.item_id, i.title, c.text, c.score, n.category
           FROM (${INDEXED_CANDIDATES_SQL}) c JOIN notes n ON n.item_id = c.item_id JOIN items i ON i.id = c.item_id
          WHERE i.archived_at IS NULL
          ORDER BY c.item_id, c.score DESC`,
        [vector, model, INDEX_CANDIDATES],
      )
    ).rows;
  });
}

/** Où en est la recherche par le sens (Réglages › Notes). */
export async function embeddingStatus(db: Queryable, model: string): Promise<{ notes: number; embedded: number; chunks: number }> {
  const row = (
    await db.query<{ notes: string; embedded: string; chunks: string }>(
      `SELECT count(*) FILTER (WHERE NOT n.is_template)::text AS notes,
              count(*) FILTER (WHERE NOT n.is_template AND n.embedded_model = $1)::text AS embedded,
              (SELECT count(*) FROM note_chunks WHERE model = $1)::text AS chunks
         FROM notes n JOIN items i ON i.id = n.item_id WHERE i.archived_at IS NULL`,
      [model],
    )
  ).rows[0]!;
  return { notes: Number(row.notes), embedded: Number(row.embedded), chunks: Number(row.chunks) };
}
