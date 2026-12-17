import { z } from "zod";

/**
 * Client HTTP minimal de l'API Messages d'Anthropic (ADR 0017).
 *
 * Pas de SDK : un seul point d'entrée (POST /v1/messages), validé par Zod,
 * suffit à SYLAS ; un faux serveur local le remplace dans les tests
 * (tests/support/fake-anthropic.ts). Ce fichier ne connaît ni la base, ni le
 * budget, ni l'audit : c'est le rôle de gateway.ts.
 *
 * Nouveaux essais automatiques (au plus 3 tentatives) sur les erreurs passagères :
 * 429 avec en-tête retry-after, 500, 504, 529 (surcharge) et coupures réseau.
 * Un 429 SANS retry-after signale un plafond de dépense atteint chez Anthropic :
 * inutile d'insister.
 */
export const ANTHROPIC_VERSION = "2023-06-01";

export type TextBlock = { type: "text"; text: string; cache_control?: { type: "ephemeral" } };
export type ToolUseBlock = { type: "tool_use"; id: string; name: string; input: Record<string, unknown> };
export type ToolResultBlock = { type: "tool_result"; tool_use_id: string; content: string; is_error?: boolean };
/** Blocs de réflexion : à renvoyer tels quels à l'API dans la suite d'une conversation. */
export type OpaqueBlock = { type: string; [key: string]: unknown };
export type ContentBlock = TextBlock | ToolUseBlock | ToolResultBlock | OpaqueBlock;

export type ApiMessage = { role: "user" | "assistant"; content: string | ContentBlock[] };

export type ToolDefinition = {
  name: string;
  description: string;
  input_schema: Record<string, unknown>;
  strict?: boolean;
};

export type MessagesRequest = {
  model: string;
  max_tokens: number;
  system?: string | TextBlock[];
  messages: ApiMessage[];
  tools?: ToolDefinition[];
  thinking?: { type: "disabled" | "between_tools" | "adaptive" };
  output_config?: {
    effort?: "low" | "medium" | "high";
    format?: { type: "json_schema"; schema: Record<string, unknown> };
  };
};

const blockSchema = z.looseObject({ type: z.string() });

export const messagesResponseSchema = z.object({
  id: z.string(),
  model: z.string(),
  content: z.array(blockSchema),
  stop_reason: z.string().nullable(),
  usage: z.object({
    input_tokens: z.number().int().nonnegative(),
    output_tokens: z.number().int().nonnegative(),
    cache_creation_input_tokens: z.number().int().nonnegative().nullish(),
    cache_read_input_tokens: z.number().int().nonnegative().nullish(),
  }),
});

export type MessagesResponse = Omit<z.infer<typeof messagesResponseSchema>, "content"> & {
  content: ContentBlock[];
  requestId: string | null;
};

/**
 * Erreur d'un fournisseur d'IA (API ou réseau), quel qu'il soit (lot 18). Le
 * message ne contient jamais le contenu échangé.
 */
export class ProviderApiError extends Error {
  constructor(
    message: string,
    readonly status: number | null,
    readonly errorType: string | null,
    readonly requestId: string | null,
  ) {
    super(message);
    this.name = "ProviderApiError";
  }
}

/** Erreur renvoyée par l'API Claude (ou le réseau). */
export class ClaudeApiError extends ProviderApiError {
  constructor(message: string, status: number | null, errorType: string | null, requestId: string | null) {
    super(message, status, errorType, requestId);
    this.name = "ClaudeApiError";
  }
}

/**
 * L'interface d'un fournisseur (lot 18, ADR 0048) : une requête au format de
 * la passerelle — celui de l'API Messages de Claude, le premier adaptateur —
 * et une réponse au même format. Un autre fournisseur traduit dans les deux
 * sens (`ollama.ts`).
 */
export type ProviderClient = {
  messages(request: MessagesRequest, signal?: AbortSignal): Promise<MessagesResponse>;
};
export type ClaudeClient = ProviderClient;

export type ClaudeClientOptions = {
  apiKey: string;
  baseUrl: string;
  fetch?: typeof fetch;
  /** Délai maximal d'une tentative (90 s par défaut : les briefings sont courts). */
  timeoutMs?: number;
  /** Attente entre deux tentatives (remplaçable dans les tests). */
  sleep?: (ms: number) => Promise<void>;
  maxAttempts?: number;
};

const RETRYABLE = new Set([500, 504, 529]);

export function createClaudeClient(options: ClaudeClientOptions): ClaudeClient {
  const doFetch = options.fetch ?? fetch;
  const sleep = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  const maxAttempts = options.maxAttempts ?? 3;
  const timeoutMs = options.timeoutMs ?? 90_000;

  return {
    async messages(request, signal) {
      let lastError: ClaudeApiError | null = null;
      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        signal?.throwIfAborted();
        let response: Response;
        try {
          const attemptSignal = signal ? AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]) : AbortSignal.timeout(timeoutMs);
          response = await doFetch(`${options.baseUrl}/v1/messages`, {
            method: "POST",
            headers: {
              "content-type": "application/json",
              "x-api-key": options.apiKey,
              "anthropic-version": ANTHROPIC_VERSION,
            },
            body: JSON.stringify(request),
            signal: attemptSignal,
          });
        } catch (error) {
          if (signal?.aborted) throw error;
          // Le message d'erreur réseau peut contenir l'adresse : on garde une phrase générique.
          lastError = new ClaudeApiError("API Claude injoignable (erreur réseau ou délai dépassé)", null, null, null);
          if (attempt < maxAttempts) await sleep(backoffMs(attempt));
          continue;
        }
        const requestId = response.headers.get("request-id");
        if (response.ok) {
          const parsed = messagesResponseSchema.safeParse(await response.json().catch(() => null));
          if (!parsed.success) throw new ClaudeApiError("réponse de l'API Claude illisible", response.status, null, requestId);
          return { ...parsed.data, content: parsed.data.content as ContentBlock[], requestId };
        }
        const body = (await response.json().catch(() => null)) as { error?: { type?: unknown } } | null;
        const errorType = typeof body?.error?.type === "string" ? body.error.type : null;
        lastError = new ClaudeApiError(describeStatus(response.status, errorType), response.status, errorType, requestId);
        const retryAfter = Number(response.headers.get("retry-after"));
        const retryable = RETRYABLE.has(response.status) || (response.status === 429 && Number.isFinite(retryAfter) && retryAfter > 0);
        if (!retryable || attempt === maxAttempts) throw lastError;
        await sleep(response.status === 429 ? Math.min(retryAfter, 30) * 1000 : backoffMs(attempt));
      }
      throw lastError ?? new ClaudeApiError("API Claude indisponible", null, null, null);
    },
  };
}

function backoffMs(attempt: number): number {
  return 1000 * 3 ** (attempt - 1);
}

/** Message court en français, sans détail technique sensible. */
function describeStatus(status: number, type: string | null): string {
  const reason: Record<number, string> = {
    400: "requête refusée par l'API Claude (ou plafond de dépense atteint chez Anthropic)",
    401: "clé API Claude refusée : vérifie-la dans Réglages › IA",
    402: "facturation Anthropic à régulariser (console Claude)",
    403: "clé API Claude sans droit sur ce modèle",
    413: "contenu trop long pour l'API Claude",
    429: "limite de l'API Claude atteinte",
    529: "API Claude surchargée",
  };
  return `${reason[status] ?? "API Claude indisponible"} (HTTP ${status}${type ? `, ${type}` : ""})`;
}

/** Texte de la réponse (blocs « text » mis bout à bout). */
export function responseText(response: { content: ContentBlock[] }): string {
  return response.content
    .filter((b): b is TextBlock => b.type === "text" && typeof (b as TextBlock).text === "string")
    .map((b) => b.text)
    .join("")
    .trim();
}

/** Appels d'outils demandés par le modèle dans cette réponse. */
export function toolUses(response: { content: ContentBlock[] }): ToolUseBlock[] {
  return response.content.filter(
    (b): b is ToolUseBlock =>
      b.type === "tool_use" && typeof (b as ToolUseBlock).id === "string" && typeof (b as ToolUseBlock).name === "string",
  );
}
