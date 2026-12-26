import { z } from "zod";
import { TranslatorError, type Translator } from "../../domains/messages/translations";

/**
 * Client du traducteur local (V7 MSG9, étape 17D, ADR 0067) : `deploy/traduction`, le moteur de Firefox sur un réseau Docker
 * sans accès à Internet. Une seule route : POST /traduire. Pas de redirection suivie, réponse bornée.
 */
const MAX_RESPONSE_BYTES = 2 * 1024 * 1024;
const TIMEOUT_MS = 130_000;
const reply = z.object({ textes: z.array(z.string()) });

export function createBergamotTranslator(options: { url: string; fetch?: typeof fetch; timeoutMs?: number }): Translator {
  const doFetch = options.fetch ?? fetch;
  return {
    async translate({ from, to, texts }) {
      let response: Response;
      let raw: string;
      try {
        response = await doFetch(`${options.url}/traduire`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ de: from, vers: to, textes: texts }),
          redirect: "error",
          signal: AbortSignal.timeout(options.timeoutMs ?? TIMEOUT_MS),
        });
        raw = await response.text();
      } catch (error) {
        throw new TranslatorError(error instanceof Error && error.name === "TimeoutError" ? "delai" : "injoignable");
      }
      if (response.status === 503) throw new TranslatorError("occupe");
      if (!response.ok || raw.length > MAX_RESPONSE_BYTES) throw new TranslatorError("reponse");
      let value: unknown;
      try {
        value = JSON.parse(raw);
      } catch {
        throw new TranslatorError("reponse");
      }
      const parsed = reply.safeParse(value);
      // Une traduction vide pour une phrase qui ne l'est pas n'en est pas une.
      if (!parsed.success || parsed.data.textes.length !== texts.length || parsed.data.textes.some((t) => !t.trim()))
        throw new TranslatorError("reponse");
      return parsed.data.textes;
    },
  };
}
