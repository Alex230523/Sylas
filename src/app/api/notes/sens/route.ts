import { z } from "zod";
import { AppError } from "@/lib/errors";
import { embeddingsService } from "@/lib/env";
import { createTeiEmbedder, EmbeddingsUnavailableError } from "@/connectors/embeddings/tei";
import { semanticSearch } from "@/domains/notes/semantic";
import { failure, json } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * GET /api/notes/sens?q=… — recherche « par le sens » dans les notes (ADR 0032) :
 * la question passe par le service local d'empreintes du NAS, rien ne sort.
 */
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    await requireOwnerApi(request);
    const q = z
      .string()
      .trim()
      .min(1)
      .max(500)
      .parse(new URL(request.url).searchParams.get("q") ?? "");
    const service = embeddingsService();
    if (!service) throw new AppError("UNAVAILABLE", "recherche par le sens pas installée (runbook « Recherche par le sens »)");
    try {
      const hits = await semanticSearch(getPool(), createTeiEmbedder({ ...service, timeoutMs: 10_000 }), q, 10);
      return json({ hits });
    } catch (error) {
      if (error instanceof EmbeddingsUnavailableError)
        throw new AppError("UNAVAILABLE", "le service d'empreintes ne répond pas pour le moment");
      throw error;
    }
  } catch (error) {
    return failure(error);
  }
}
