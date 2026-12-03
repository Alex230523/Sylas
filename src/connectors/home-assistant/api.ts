import type { RawState } from "../../domains/home/format";

/**
 * Client de l'API REST de Home Assistant (lot 9, ADR 0035), sur le réseau
 * Docker du NAS (http://homeassistant:8123, profil « maison »).
 * https://developers.home-assistant.io/docs/api/rest/
 *
 * Règles, comme pour les autres connecteurs :
 * - le jeton (« Bearer », jeton d'accès longue durée créé dans le profil
 *   Home Assistant) ne part QU'à l'adresse configurée : aucune redirection
 *   n'est suivie ;
 * - lectures rejouées une fois après une coupure ou une erreur 5xx ; une
 *   action (service) n'est JAMAIS rejouée : allumer deux fois n'est pas grave,
 *   mais un script lancé deux fois peut l'être ;
 * - 401/403 : jeton refusé → `HomeAssistantAuthError` (« à réautoriser ») ;
 * - réponses bornées (10 Mo pour la liste des états) ; messages d'erreur sans
 *   jeton ni nom d'appareil.
 */
export class HomeAssistantAuthError extends Error {
  constructor(message = "Home Assistant refuse le jeton : crée-en un nouveau dans ton profil Home Assistant et rebranche-le") {
    super(message);
    this.name = "HomeAssistantAuthError";
  }
}

export class HomeAssistantError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = "HomeAssistantError";
  }
}

export type HomeAssistantApiOptions = {
  baseUrl: string;
  token: string;
  fetch?: typeof fetch;
  signal?: AbortSignal;
  /** Délai d'un appel (10 s par défaut). */
  timeoutMs?: number;
};

const MAX_STATES_BYTES = 10 * 1024 * 1024;
const MAX_SMALL_BYTES = 1024 * 1024;

/**
 * Le nom de la pièce de chaque appareil, en une seule requête (`area_name`
 * n'existe que dans les modèles de Home Assistant, pas dans `/api/states`).
 */
export const AREAS_TEMPLATE =
  "{% set ns = namespace(out={}) %}{% for s in states %}{% set a = area_name(s.entity_id) %}" +
  "{% if a %}{% set ns.out = dict(ns.out, **{s.entity_id: a}) %}{% endif %}{% endfor %}{{ ns.out | tojson }}";

export type HomeAssistantApi = ReturnType<typeof createHomeAssistantApi>;

export function createHomeAssistantApi(options: HomeAssistantApiOptions) {
  const doFetch = options.fetch ?? fetch;
  const base = options.baseUrl.replace(/\/+$/, "");

  async function call(path: string, init: { method?: "GET" | "POST"; body?: unknown; retry: boolean; maxBytes: number; text?: boolean }) {
    for (let attempt = 1; ; attempt++) {
      let response: Response;
      try {
        const timeout = AbortSignal.timeout(options.timeoutMs ?? 10_000);
        response = await doFetch(`${base}${path}`, {
          method: init.method ?? "GET",
          headers: {
            authorization: `Bearer ${options.token}`,
            accept: "application/json",
            ...(init.body !== undefined ? { "content-type": "application/json" } : {}),
          },
          body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
          redirect: "manual",
          signal: options.signal ? AbortSignal.any([options.signal, timeout]) : timeout,
        });
      } catch {
        if (init.retry && attempt < 2) continue;
        throw new HomeAssistantError("Home Assistant ne répond pas à cette adresse");
      }
      if (response.status === 401 || response.status === 403) throw new HomeAssistantAuthError();
      if (response.status >= 500 && init.retry && attempt < 2) continue;
      if (response.status >= 300 && response.status < 400)
        throw new HomeAssistantError("Home Assistant redirige ailleurs : vérifie l'adresse");
      if (!response.ok) throw new HomeAssistantError(`Home Assistant : HTTP ${response.status}`, response.status);
      const length = Number(response.headers.get("content-length") ?? 0);
      if (length > init.maxBytes) throw new HomeAssistantError("réponse de Home Assistant trop grande");
      const text = await response.text();
      if (text.length > init.maxBytes) throw new HomeAssistantError("réponse de Home Assistant trop grande");
      if (init.text) return text;
      try {
        return JSON.parse(text) as unknown;
      } catch {
        throw new HomeAssistantError("réponse de Home Assistant illisible");
      }
    }
  }

  return {
    /** `GET /api/` : l'API répond et le jeton est accepté. */
    async ping(): Promise<void> {
      const data = (await call("/api/", { retry: true, maxBytes: MAX_SMALL_BYTES })) as { message?: unknown } | null;
      if (!data || typeof data.message !== "string") throw new HomeAssistantError("ce n'est pas l'API de Home Assistant");
    },

    /** Version et nom de la maison (`GET /api/config`). */
    async config(): Promise<{ version: string; locationName: string | null }> {
      const data = (await call("/api/config", { retry: true, maxBytes: MAX_SMALL_BYTES })) as Record<string, unknown> | null;
      const version = typeof data?.version === "string" ? data.version : null;
      if (!version) throw new HomeAssistantError("ce n'est pas l'API de Home Assistant");
      return { version, locationName: typeof data?.location_name === "string" ? data.location_name.slice(0, 100) : null };
    },

    /** Tous les états (`GET /api/states`), sans les entrées mal formées. */
    async states(): Promise<RawState[]> {
      const data = await call("/api/states", { retry: true, maxBytes: MAX_STATES_BYTES });
      if (!Array.isArray(data)) throw new HomeAssistantError("liste des appareils illisible");
      return data.filter(
        (s): s is RawState => Boolean(s) && typeof (s as RawState).entity_id === "string" && typeof (s as RawState).state === "string",
      );
    },

    /** Pièce de chaque appareil ; une carte vide si le modèle échoue (vieille version, pièces non définies). */
    async areas(): Promise<Map<string, string>> {
      try {
        const text = (await call("/api/template", {
          method: "POST",
          body: { template: AREAS_TEMPLATE },
          retry: true,
          maxBytes: MAX_STATES_BYTES,
          text: true,
        })) as string;
        const parsed = JSON.parse(text) as unknown;
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return new Map();
        return new Map(
          Object.entries(parsed as Record<string, unknown>)
            .filter((e): e is [string, string] => typeof e[1] === "string" && e[1].trim().length > 0)
            .map(([id, area]) => [id, area.trim().slice(0, 100)]),
        );
      } catch (error) {
        if (error instanceof HomeAssistantAuthError) throw error;
        return new Map();
      }
    },

    /** Lance un service sur un appareil ; rend les états qui ont changé. Jamais rejoué. */
    async callService(domain: string, service: string, entityId: string, data: Record<string, unknown> = {}): Promise<RawState[]> {
      const result = await call(`/api/services/${encodeURIComponent(domain)}/${encodeURIComponent(service)}`, {
        method: "POST",
        body: { ...data, entity_id: entityId },
        retry: false,
        maxBytes: MAX_STATES_BYTES,
      });
      return Array.isArray(result) ? result.filter((s): s is RawState => Boolean(s) && typeof (s as RawState).entity_id === "string") : [];
    },
  };
}
