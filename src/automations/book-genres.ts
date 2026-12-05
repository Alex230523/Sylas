import type { Pool } from "../lib/db";
import type { Actor } from "../lib/audit/audit";
import { openLibraryService } from "../lib/env";
import { AiCallError, AiUnavailableError, callClaudeJson, type AiDeps } from "../ai/gateway";
import { genreJsonSchema, genreSystemPrompt, genreUserContent, parseGenreResult } from "../ai/prompts/book-genre";
import { createOpenLibrary } from "../connectors/openlibrary";
import { pendingGenres, recordGenreProposal, recordSubjects } from "../domains/inventory/genres";
import { genreFromSubjects } from "../domains/inventory/library-format";

/**
 * « Genre des livres » (lot 12, ADR 0039). Pour chaque livre sans genre :
 * 1. ses sujets d'Open Library (demandés une fois, par l'ISBN seul) ; s'ils
 *    désignent clairement un genre, c'est la proposition ;
 * 2. sinon, Claude Haiku, sans outil, d'après le titre et les auteurs.
 * Alex valide dans Inventaire › Bibliothèque. Sans Open Library, on passe à
 * Claude ; sans Claude, le livre attend (Alex peut choisir à la main).
 */
export type SubjectSource = { lookup(isbn13: string): Promise<{ subjects?: string[] } | null> };

export type GenresRun = { fromOpenLibrary: number; fromClaude: string[]; failed: number; waiting: number; planned: number };

/** 20 livres par passage (toutes les 15 minutes) : une bibliothèque de 600 livres a ses propositions en huit heures. */
const PER_RUN = 20;

export async function proposeGenres(
  pool: Pool,
  ai: AiDeps,
  actor: Actor,
  dryRun: boolean,
  books: SubjectSource | null | undefined = undefined,
): Promise<GenresRun> {
  const run: GenresRun = { fromOpenLibrary: 0, fromClaude: [], failed: 0, waiting: 0, planned: 0 };
  const jobs = await pendingGenres(pool, PER_RUN);
  if (dryRun) {
    run.planned = jobs.length;
    return run;
  }
  const service = openLibraryService();
  const source = books === undefined ? (service ? createOpenLibrary(service) : null) : books;
  let aiAvailable = true;
  for (const job of jobs) {
    let subjects = job.subjects;
    if (subjects === null && job.isbn13 && source) {
      try {
        subjects = (await source.lookup(job.isbn13))?.subjects ?? [];
        await recordSubjects(pool, job.id, subjects);
      } catch {
        // Open Library en panne : Claude prend le relais, les sujets seront redemandés une autre fois.
        subjects = null;
      }
    }
    const fromSubjects = subjects ? genreFromSubjects(subjects) : null;
    if (fromSubjects) {
      await recordGenreProposal(pool, job.id, { genre: fromSubjects, source: "openlibrary" }, actor);
      run.fromOpenLibrary++;
      continue;
    }
    if (!aiAvailable) {
      run.waiting++;
      continue;
    }
    try {
      const { value } = await callClaudeJson(
        pool,
        ai,
        {
          purpose: "genres",
          system: genreSystemPrompt(),
          messages: [{ role: "user", content: genreUserContent(job) }],
          jsonSchema: genreJsonSchema(),
          maxTokens: 100,
          actor,
          itemId: job.id,
        },
        parseGenreResult,
      );
      await recordGenreProposal(pool, job.id, { genre: value.genre, source: "claude" }, actor);
      run.fromClaude.push(job.id);
    } catch (error) {
      if (error instanceof AiUnavailableError) {
        // Pas de clé ou plafond atteint : les livres attendent, Alex peut choisir lui-même.
        aiAvailable = false;
        run.waiting++;
        continue;
      }
      if (!(error instanceof AiCallError)) throw error;
      await recordGenreProposal(pool, job.id, { failed: true }, actor);
      run.failed++;
    }
  }
  return run;
}
