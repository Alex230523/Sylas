import type { Pool } from "../lib/db";
import type { Actor } from "../lib/audit/audit";
import { AiCallError, AiUnavailableError, callClaudeJson, type AiDeps } from "../ai/gateway";
import { findJsonSchema, findResultParser, findSystemPrompt, findUserContent } from "../ai/prompts/homestead-find";
import {
  pendingPreviews,
  pendingProposals,
  rangingContext,
  recordPreview,
  recordProposal,
  skipPendingPreviews,
} from "../domains/homestead/finds";
import { linkPreviewFromEnv, type LinkPreviewer } from "../connectors/link-preview";

/**
 * « Trouvailles du Homestead » (lot 11, ADR 0038). Pour chaque trouvaille
 * arrivée « à trier » (champ unique, partage ou dictée de l'iPhone) :
 * 1. le NAS lit l'aperçu de son lien (titre, description, image) ;
 * 2. Claude Haiku, sans outil, propose sa sorte, son thème, son titre, son
 *    espace et son besoin. Alex valide dans Homestead › Trouvailles.
 * Les liens des fiches importées de Notion reçoivent aussi leur aperçu
 * (jamais de proposition : elles sont déjà rangées).
 */
export type FindsRun = { previews: number; previewFailures: number; proposals: string[]; failed: number; waiting: number; planned: number };

export async function processFinds(
  pool: Pool,
  ai: AiDeps,
  actor: Actor,
  dryRun: boolean,
  previewer: LinkPreviewer | null | undefined = undefined,
): Promise<FindsRun> {
  const run: FindsRun = { previews: 0, previewFailures: 0, proposals: [], failed: 0, waiting: 0, planned: 0 };
  // 25 liens par passage (toutes les 10 minutes) : un catalogue importé de 150 liens a ses images en une heure.
  const links = await pendingPreviews(pool, 25);
  if (dryRun) {
    run.planned = links.length + (await pendingProposals(pool, 10)).length;
    return run;
  }
  const reader = previewer === undefined ? linkPreviewFromEnv() : previewer;
  if (!reader) await skipPendingPreviews(pool);
  else {
    for (const link of links) {
      try {
        const preview = await reader.preview(link.url);
        await recordPreview(pool, link.id, { status: "done", ...preview });
        run.previews++;
      } catch {
        // Le site ne répond pas, refuse les robots ou n'est pas public : retenté, puis la trouvaille reste sans aperçu.
        await recordPreview(pool, link.id, { status: "failed" });
        run.previewFailures++;
      }
    }
  }

  const jobs = await pendingProposals(pool, 10);
  if (!jobs.length) return run;
  const context = await rangingContext(pool);
  const parse = findResultParser(context);
  for (const job of jobs) {
    try {
      const { value } = await callClaudeJson(
        pool,
        ai,
        {
          purpose: "trouvailles",
          system: findSystemPrompt(context),
          messages: [{ role: "user", content: findUserContent(job) }],
          jsonSchema: findJsonSchema(),
          maxTokens: 600,
          actor,
          itemId: job.id,
        },
        parse,
      );
      await recordProposal(pool, job.id, { proposal: value });
      run.proposals.push(job.id);
    } catch (error) {
      if (error instanceof AiUnavailableError) {
        // Pas de clé ou plafond atteint : la trouvaille attend, Alex peut la ranger lui-même.
        run.waiting = jobs.length - run.proposals.length - run.failed;
        break;
      }
      if (!(error instanceof AiCallError)) throw error;
      await recordProposal(pool, job.id, { failed: true });
      run.failed++;
    }
  }
  return run;
}
