import { ConnectorAuthError } from "./types";

/**
 * Appels JSON authentifiés (jeton OAuth « Bearer ») vers les API des
 * fournisseurs de mail, avec les règles communes :
 *
 * - le jeton n'est envoyé QU'À l'adresse de base prévue (un lien « page
 *   suivante » qui pointerait ailleurs est refusé) ;
 * - 401 : jeton périmé → un seul renouvellement forcé, puis nouvel essai ;
 * - 403 : permission refusée → connecteur « à réautoriser » (sauf limite de débit) ;
 * - 429 : nouvel essai espacé (Retry-After respecté, 30 s au plus) : la requête
 *   n'a pas été traitée ;
 * - 5xx et coupure réseau : nouvel essai SEULEMENT pour une requête sans effet
 *   double (lecture, modification à l'identique). Un envoi de mail (POST) n'est
 *   jamais renvoyé ici : la boîte d'envoi vérifie d'abord qu'il n'est pas parti ;
 * - les messages d'erreur ne contiennent ni jeton ni adresse.
 */
export type BearerFetchOptions = {
  baseUrl: string;
  fetch?: typeof fetch;
  /** Jeton d'accès ; `force` = le précédent a été refusé (401). */
  getToken: (force: boolean) => Promise<string>;
  signal?: AbortSignal;
  sleep?: (ms: number) => Promise<void>;
  maxAttempts?: number;
  /** Nom du service dans les messages d'erreur (« Gmail », « Outlook »). */
  service: string;
  /** Que faire quand l'accès est refusé (401, 403) : le message est montré à Alex. */
  authHint?: string;
};

export type JsonRequest = {
  method?: string;
  body?: unknown;
  headers?: Record<string, string>;
  /** Rejouable sans effet double ? Par défaut : oui sauf POST. */
  idempotent?: boolean;
};

export type JsonResponse<T> = { status: number; data: T | null; headers: Headers };

export class ApiStatusError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "ApiStatusError";
  }
}

export function createBearerFetch(options: BearerFetchOptions) {
  const doFetch = options.fetch ?? fetch;
  const sleep = options.sleep ?? ((ms: number) => new Promise((resolve) => setTimeout(resolve, ms)));
  const maxAttempts = options.maxAttempts ?? 4;
  const authHint = options.authHint ?? "reconnecte le compte dans Réglages › Mails";
  const base = new URL(options.baseUrl);

  /** `pathOrUrl` : chemin relatif à la base, ou adresse complète renvoyée par l'API (pagination). */
  return async function request<T>(pathOrUrl: string, init: JsonRequest = {}): Promise<JsonResponse<T>> {
    const url = pathOrUrl.startsWith("http") ? new URL(pathOrUrl) : new URL(`${base.pathname.replace(/\/$/, "")}${pathOrUrl}`, base);
    if (url.origin !== base.origin || !url.pathname.startsWith(base.pathname.replace(/\/$/, ""))) {
      throw new Error(`${options.service} : adresse inattendue refusée (jeton protégé)`);
    }
    let forced = false;
    const method = init.method ?? (init.body === undefined ? "GET" : "POST");
    const idempotent = init.idempotent ?? method !== "POST";
    for (let attempt = 1; ; attempt++) {
      options.signal?.throwIfAborted();
      const token = await options.getToken(forced);
      let response: Response;
      try {
        response = await doFetch(url, {
          method,
          headers: {
            authorization: `Bearer ${token}`,
            accept: "application/json",
            ...(init.body === undefined ? {} : { "content-type": "application/json" }),
            ...init.headers,
          },
          body: init.body === undefined ? undefined : JSON.stringify(init.body),
          signal: options.signal,
        });
      } catch (error) {
        if (options.signal?.aborted) throw error;
        if (!idempotent || attempt >= maxAttempts) throw new Error(`${options.service} injoignable (erreur réseau)`);
        await sleep(1000 * 2 ** (attempt - 1));
        continue;
      }
      if (response.status === 401 && !forced) {
        forced = true;
        continue;
      }
      if (response.status === 401) throw new ConnectorAuthError(`${options.service} refuse l'accès : ${authHint}`);
      const text = await response.text();
      const data = text ? (safeJson(text) as T | null) : null;
      if (response.status === 403) {
        const reason = JSON.stringify(data ?? "").toLowerCase();
        if (!reason.includes("ratelimit") && !reason.includes("rate limit")) {
          throw new ConnectorAuthError(`${options.service} : permission refusée (autorisation incomplète) : ${authHint}`);
        }
      }
      if (response.status === 429 || response.status === 403 || response.status >= 500) {
        const retryable = response.status === 429 || response.status === 403 || idempotent;
        if (!retryable || attempt >= maxAttempts) {
          throw new ApiStatusError(`${options.service} indisponible (HTTP ${response.status})`, response.status);
        }
        const retryAfter = Number(response.headers.get("retry-after"));
        await sleep(Number.isFinite(retryAfter) && retryAfter > 0 ? Math.min(retryAfter, 30) * 1000 : 1000 * 2 ** (attempt - 1));
        continue;
      }
      if (response.status === 404 || response.ok) return { status: response.status, data, headers: response.headers };
      throw new ApiStatusError(`${options.service} a refusé la requête (HTTP ${response.status})`, response.status);
    }
  };
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/** Exécute `work` sur chaque élément, `limit` à la fois, en gardant l'ordre des résultats. */
export async function mapLimit<T, R>(items: readonly T[], limit: number, work: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await work(items[index]!);
    }
  });
  await Promise.all(workers);
  return results;
}
