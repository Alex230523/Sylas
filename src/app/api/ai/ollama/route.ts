import { listOllamaModels } from "@/ai/ollama";
import { loadProviders } from "@/ai/routing";
import { AppError } from "@/lib/errors";
import { failure, json } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * GET /api/ai/ollama — les modèles installés sur l'Ollama enregistré (lot 18).
 * Seulement l'adresse des réglages : jamais une adresse venue de la demande.
 */
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    await requireOwnerApi(request);
    const url = (await loadProviders(getPool())).find((p) => p.id === "ollama")?.baseUrl;
    if (!url) throw new AppError("INVALID_INPUT", "adresse d'Ollama absente");
    try {
      return json({ models: await listOllamaModels(url) });
    } catch (error) {
      throw new AppError("UNAVAILABLE", error instanceof Error ? error.message : "Ollama injoignable");
    }
  } catch (error) {
    return failure(error);
  }
}
