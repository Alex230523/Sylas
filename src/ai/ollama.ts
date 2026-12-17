import { z } from "zod";
import {
  ProviderApiError,
  type ApiMessage,
  type ContentBlock,
  type MessagesRequest,
  type MessagesResponse,
  type ProviderClient,
  type TextBlock,
  type ToolResultBlock,
  type ToolUseBlock,
} from "./claude";

/**
 * Adaptateur Ollama (lot 18, ADR 0048) : un modèle local, sur le Mac ou le
 * NAS, pour les données qu'Alex ne veut pas envoyer ailleurs. Ollama ne
 * facture rien et ne garde rien.
 *
 * Traduit la requête de la passerelle (format de l'API Messages de Claude)
 * vers `POST /api/chat` d'Ollama, et la réponse dans l'autre sens : texte,
 * appels d'outils et leurs résultats, sortie JSON selon un schéma, jetons.
 * La réflexion propre à Claude (blocs `thinking`) ne se transmet pas.
 */

type OllamaMessage =
  | { role: "system" | "user"; content: string }
  | { role: "assistant"; content: string; tool_calls?: { function: { name: string; arguments: Record<string, unknown> } }[] }
  | { role: "tool"; content: string; tool_name?: string };

export type OllamaChatRequest = {
  model: string;
  messages: OllamaMessage[];
  stream: false;
  tools?: { type: "function"; function: { name: string; description: string; parameters: Record<string, unknown> } }[];
  format?: Record<string, unknown>;
  options: { num_predict: number };
};

const responseSchema = z.object({
  model: z.string(),
  message: z.object({
    content: z.string().default(""),
    tool_calls: z
      .array(z.object({ function: z.object({ name: z.string(), arguments: z.record(z.string(), z.unknown()).default({}) }) }))
      .nullish(),
  }),
  done_reason: z.string().nullish(),
  prompt_eval_count: z.number().int().nonnegative().nullish(),
  eval_count: z.number().int().nonnegative().nullish(),
});

const textOf = (blocks: ContentBlock[]) =>
  blocks
    .filter((b): b is TextBlock => b.type === "text" && typeof (b as TextBlock).text === "string")
    .map((b) => b.text)
    .join("\n");

/** Requête de la passerelle → requête d'Ollama (pur). */
export function toOllamaRequest(request: MessagesRequest): OllamaChatRequest {
  const messages: OllamaMessage[] = [];
  const system = typeof request.system === "string" ? request.system : textOf(request.system ?? []);
  if (system) messages.push({ role: "system", content: system });
  // Ollama nomme l'outil d'un résultat ; Claude le désigne par l'identifiant de l'appel.
  const toolNames = new Map<string, string>();
  for (const message of request.messages as ApiMessage[]) {
    if (typeof message.content === "string") {
      messages.push({ role: message.role, content: message.content });
      continue;
    }
    if (message.role === "assistant") {
      const calls = message.content.filter((b): b is ToolUseBlock => b.type === "tool_use");
      for (const call of calls) toolNames.set(call.id, call.name);
      messages.push({
        role: "assistant",
        content: textOf(message.content),
        ...(calls.length ? { tool_calls: calls.map((c) => ({ function: { name: c.name, arguments: c.input } })) } : {}),
      });
      continue;
    }
    for (const block of message.content.filter((b): b is ToolResultBlock => b.type === "tool_result")) {
      messages.push({ role: "tool", content: String(block.content), tool_name: toolNames.get(block.tool_use_id) });
    }
    const text = textOf(message.content);
    if (text) messages.push({ role: "user", content: text });
  }
  const jsonSchema = request.output_config?.format?.schema;
  return {
    model: request.model,
    messages,
    stream: false,
    ...(request.tools?.length
      ? {
          tools: request.tools.map((t) => ({
            type: "function" as const,
            function: { name: t.name, description: t.description, parameters: t.input_schema },
          })),
        }
      : {}),
    ...(jsonSchema ? { format: jsonSchema } : {}),
    options: { num_predict: request.max_tokens },
  };
}

/** Réponse d'Ollama → réponse au format de la passerelle (pur). */
export function fromOllamaResponse(raw: unknown, callId: string): MessagesResponse {
  const parsed = responseSchema.safeParse(raw);
  if (!parsed.success) throw new ProviderApiError("réponse d'Ollama illisible", null, null, null);
  const { message } = parsed.data;
  const calls = message.tool_calls ?? [];
  const content: ContentBlock[] = [
    ...(message.content.trim() ? [{ type: "text", text: message.content } as TextBlock] : []),
    ...calls.map((c, i): ToolUseBlock => ({ type: "tool_use", id: `${callId}_${i}`, name: c.function.name, input: c.function.arguments })),
  ];
  return {
    id: callId,
    model: parsed.data.model,
    content,
    stop_reason: calls.length ? "tool_use" : parsed.data.done_reason === "length" ? "max_tokens" : "end_turn",
    usage: { input_tokens: parsed.data.prompt_eval_count ?? 0, output_tokens: parsed.data.eval_count ?? 0 },
    requestId: null,
  };
}

export type OllamaClientOptions = { baseUrl: string; fetch?: typeof fetch; timeoutMs?: number };

/** Un modèle local est plus lent qu'une API : cinq minutes par appel au plus. */
export function createOllamaClient(options: OllamaClientOptions): ProviderClient {
  const doFetch = options.fetch ?? fetch;
  const timeoutMs = options.timeoutMs ?? 300_000;
  let calls = 0;
  return {
    async messages(request, signal) {
      const attemptSignal = signal ? AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]) : AbortSignal.timeout(timeoutMs);
      let response: Response;
      try {
        response = await doFetch(`${options.baseUrl.replace(/\/+$/, "")}/api/chat`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(toOllamaRequest(request)),
          signal: attemptSignal,
        });
      } catch {
        if (signal?.aborted) throw signal.reason;
        throw new ProviderApiError("Ollama injoignable (allumé ? adresse dans Réglages › IA)", null, null, null);
      }
      if (!response.ok) {
        const status = response.status;
        throw new ProviderApiError(
          status === 404 ? `modèle « ${request.model} » absent d'Ollama (ollama pull)` : `Ollama a refusé la requête (HTTP ${status})`,
          status,
          null,
          null,
        );
      }
      return fromOllamaResponse(await response.json().catch(() => null), `ollama_${Date.now().toString(36)}_${++calls}`);
    },
  };
}

/** Les modèles installés sur un serveur Ollama (`GET /api/tags`), pour les choisir dans Réglages › IA. */
export async function listOllamaModels(baseUrl: string, doFetch: typeof fetch = fetch, timeoutMs = 5000): Promise<string[]> {
  let response: Response;
  try {
    response = await doFetch(`${baseUrl.replace(/\/+$/, "")}/api/tags`, { signal: AbortSignal.timeout(timeoutMs) });
  } catch {
    throw new ProviderApiError("Ollama injoignable à cette adresse", null, null, null);
  }
  if (!response.ok) throw new ProviderApiError(`Ollama a répondu HTTP ${response.status}`, response.status, null, null);
  const parsed = z.object({ models: z.array(z.object({ name: z.string() })) }).safeParse(await response.json().catch(() => null));
  if (!parsed.success) throw new ProviderApiError("réponse d'Ollama illisible", null, null, null);
  return parsed.data.models.map((m) => m.name).sort();
}
