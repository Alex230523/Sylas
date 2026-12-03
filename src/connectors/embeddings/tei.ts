import type { Embedder } from "../../domains/notes/semantic";

/**
 * Client de Text Embeddings Inference (Hugging Face), le service local
 * d'empreintes du NAS (lot 7, ADR 0032). Une seule route : POST /embed.
 *
 * Le modèle multilingual-e5 attend un préfixe : « passage: » pour un texte
 * rangé, « query: » pour une question. Les vecteurs sont demandés normalisés ;
 * les textes trop longs sont tronqués par le service (512 jetons).
 *
 * Le service tourne sur le réseau Docker du NAS : rien ne sort. Pas de
 * redirection suivie, réponse bornée, délai court (un NAS occupé ne bloque pas
 * la recherche plus de quelques secondes).
 */
export const TEI_BATCH = 16;
const MAX_RESPONSE_BYTES = 8 * 1024 * 1024;

export class EmbeddingsUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "EmbeddingsUnavailableError";
  }
}

export function createTeiEmbedder(options: { url: string; model: string; fetch?: typeof fetch; timeoutMs?: number }): Embedder {
  const doFetch = options.fetch ?? fetch;
  const prefix = /e5/i.test(options.model);
  async function batch(inputs: string[]): Promise<number[][]> {
    let response: Response;
    try {
      response = await doFetch(`${options.url}/embed`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ inputs, normalize: true, truncate: true }),
        redirect: "error",
        signal: AbortSignal.timeout(options.timeoutMs ?? 30_000),
      });
    } catch {
      throw new EmbeddingsUnavailableError("service d'empreintes injoignable (profil « notes » démarré ?)");
    }
    if (!response.ok) throw new EmbeddingsUnavailableError(`service d'empreintes : HTTP ${response.status}`);
    const raw = await response.text();
    if (raw.length > MAX_RESPONSE_BYTES) throw new EmbeddingsUnavailableError("réponse du service d'empreintes trop grande");
    const value: unknown = JSON.parse(raw);
    if (
      !Array.isArray(value) ||
      value.length !== inputs.length ||
      !value.every(
        (v) => Array.isArray(v) && v.length >= 8 && v.length <= 4096 && v.every((x) => typeof x === "number" && Number.isFinite(x)),
      )
    ) {
      throw new EmbeddingsUnavailableError("réponse du service d'empreintes mal formée");
    }
    return value as number[][];
  }
  return {
    model: options.model,
    async embed(texts, kind) {
      const inputs = texts.map((t) => (prefix ? `${kind}: ${t}` : t));
      const out: number[][] = [];
      for (let i = 0; i < inputs.length; i += TEI_BATCH) out.push(...(await batch(inputs.slice(i, i + TEI_BATCH))));
      return out;
    },
  };
}
