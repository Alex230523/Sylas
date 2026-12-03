import { ImmichAuthError, type PhotoAsset, type PhotoRemote } from "../../domains/travel/photos";

/**
 * Client de l'API d'Immich (version 3.2 ou plus récente), sur le réseau
 * Docker du NAS (http://immich-server:2283). Lecture seule.
 *
 * Règles, comme pour les autres connecteurs :
 * - la clé d'API (« x-api-key ») ne part QU'à l'adresse configurée ;
 * - permissions demandées à la clé : `asset.read` (recherche) et
 *   `asset.view` (vignettes) ; rien d'autre ;
 * - lectures rejouées après une coupure ou une erreur 5xx/429 ;
 * - 401/403 : clé refusée ou permission manquante → connecteur « à réautoriser » ;
 * - aucun message d'erreur ne contient la clé, un nom de fichier ni un lieu.
 *
 * La recherche utilise le filtre de la version 3.2 (`filter.takenAt`) et
 * son curseur (`nextCursor`) : les anciens paramètres (`takenAfter`, `page`)
 * sont dépréciés depuis cette version.
 */
export const IMMICH_MIN_VERSION = { major: 3, minor: 2 } as const;
const PAGE_SIZE = 1000;
/** Au plus 20 pages par voyage (20 000 photos et vidéos) : un voyage n'en a jamais autant. */
const MAX_PAGES = 20;
const THUMBNAIL_MAX_BYTES = 5 * 1024 * 1024;
const IMAGE_TYPES = new Set(["image/jpeg", "image/webp", "image/avif", "image/png"]);

export type ImmichApiOptions = {
  baseUrl: string;
  apiKey: string;
  fetch?: typeof fetch;
  signal?: AbortSignal;
  sleep?: (ms: number) => Promise<void>;
  maxAttempts?: number;
};

export type ImmichApi = PhotoRemote & {
  /** Version du serveur (route publique). */
  serverVersion(): Promise<{ major: number; minor: number; patch: number }>;
  /** Vérifie que la clé peut chercher des photos (une recherche d'un seul élément). */
  checkAccess(): Promise<void>;
};

type RawAsset = {
  id: string;
  type?: string;
  fileCreatedAt?: string;
  localDateTime?: string;
  isFavorite?: boolean;
  isTrashed?: boolean;
  exifInfo?: {
    latitude?: number | null;
    longitude?: number | null;
    city?: string | null;
    state?: string | null;
    country?: string | null;
  } | null;
};
type SearchResponse = { assets?: { items?: RawAsset[]; nextCursor?: string | null } };

export class ImmichHttpError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "ImmichHttpError";
  }
}

const finite = (v: number | null | undefined, limit: number) =>
  typeof v === "number" && Number.isFinite(v) && Math.abs(v) <= limit ? v : null;
const text = (v: string | null | undefined) => (typeof v === "string" && v.trim() ? v.trim().slice(0, 160) : null);

export function toPhotoAsset(raw: RawAsset): PhotoAsset | null {
  if (raw.isTrashed || !raw.fileCreatedAt || !raw.localDateTime) return null;
  const takenAt = new Date(raw.fileCreatedAt);
  const localDay = raw.localDateTime.slice(0, 10);
  if (Number.isNaN(takenAt.getTime()) || !/^\d{4}-\d{2}-\d{2}$/.test(localDay)) return null;
  const latitude = finite(raw.exifInfo?.latitude, 90);
  const longitude = finite(raw.exifInfo?.longitude, 180);
  // Immich met parfois 0,0 quand il n'y a pas de GPS : ce n'est pas un lieu.
  const hasGps = latitude !== null && longitude !== null && !(latitude === 0 && longitude === 0);
  return {
    id: raw.id,
    takenAt,
    localDay,
    latitude: hasGps ? latitude : null,
    longitude: hasGps ? longitude : null,
    city: text(raw.exifInfo?.city),
    region: text(raw.exifInfo?.state),
    country: text(raw.exifInfo?.country),
    video: raw.type === "VIDEO",
    favorite: raw.isFavorite === true,
  };
}

export function createImmichApi(options: ImmichApiOptions): ImmichApi {
  const doFetch = options.fetch ?? fetch;
  const sleep = options.sleep ?? ((ms: number) => new Promise((resolve) => setTimeout(resolve, ms)));
  const maxAttempts = options.maxAttempts ?? 3;
  const base = new URL(options.baseUrl);

  async function call(path: string, init: { method?: string; body?: unknown; accept?: string } = {}): Promise<Response> {
    const url = new URL(`${base.pathname.replace(/\/$/, "")}${path}`, base);
    for (let attempt = 1; ; attempt++) {
      options.signal?.throwIfAborted();
      let response: Response;
      try {
        response = await doFetch(url, {
          method: init.method ?? "GET",
          headers: {
            "x-api-key": options.apiKey,
            accept: init.accept ?? "application/json",
            ...(init.body === undefined ? {} : { "content-type": "application/json" }),
          },
          body: init.body === undefined ? undefined : JSON.stringify(init.body),
          signal: options.signal,
          redirect: "error",
        });
      } catch (error) {
        if (options.signal?.aborted) throw error;
        if (attempt >= maxAttempts) throw new Error("Immich injoignable (erreur réseau)");
        await sleep(1000 * 2 ** (attempt - 1));
        continue;
      }
      if (response.status === 401)
        throw new ImmichAuthError("Immich refuse la clé d'API : recrée-la dans Immich (Paramètres du compte › Clés d'API)");
      if (response.status === 403) throw new ImmichAuthError("la clé d'Immich n'a pas les permissions asset.read et asset.view");
      if (response.status === 429 || response.status >= 500) {
        if (attempt >= maxAttempts) throw new ImmichHttpError(`Immich indisponible (HTTP ${response.status})`, response.status);
        await response.body?.cancel();
        await sleep(1000 * 2 ** (attempt - 1));
        continue;
      }
      return response;
    }
  }

  async function search(body: Record<string, unknown>): Promise<SearchResponse> {
    const response = await call("/api/search/metadata", { method: "POST", body });
    if (!response.ok) throw new ImmichHttpError(`Immich a refusé la recherche (HTTP ${response.status})`, response.status);
    return (await response.json()) as SearchResponse;
  }

  return {
    async serverVersion() {
      const response = await call("/api/server/version");
      if (!response.ok) throw new ImmichHttpError(`Immich ne donne pas sa version (HTTP ${response.status})`, response.status);
      const raw = (await response.json()) as { major?: number; minor?: number; patch?: number };
      if (typeof raw.major !== "number" || typeof raw.minor !== "number") throw new Error("réponse inattendue : est-ce bien Immich ?");
      return { major: raw.major, minor: raw.minor, patch: raw.patch ?? 0 };
    },

    async checkAccess() {
      await search({ size: 1 });
    },

    async assetsTakenBetween(from, to) {
      const assets: PhotoAsset[] = [];
      let cursor: string | null = null;
      for (let page = 0; page < MAX_PAGES; page++) {
        const result: SearchResponse = await search({
          filter: {
            takenAt: { gte: from.toISOString(), lt: to.toISOString() },
            type: { in: ["IMAGE", "VIDEO"] },
            // « hidden » : la vidéo d'une Live Photo ; « locked » : le dossier verrouillé d'Alex. Jamais lus.
            visibility: { in: ["timeline", "archive"] },
          },
          orderBy: { field: "fileCreatedAt", direction: "asc" },
          withExif: true,
          size: PAGE_SIZE,
          ...(cursor ? { cursor } : {}),
        });
        for (const raw of result.assets?.items ?? []) {
          const asset = toPhotoAsset(raw);
          if (asset) assets.push(asset);
        }
        cursor = result.assets?.nextCursor ?? null;
        if (!cursor) break;
      }
      return assets;
    },

    async thumbnail(assetId, size) {
      const response = await call(`/api/assets/${encodeURIComponent(assetId)}/thumbnail?size=${size}`, { accept: "image/*" });
      if (response.status === 404 || response.status === 400) return null;
      if (!response.ok) throw new ImmichHttpError(`Immich ne donne pas la vignette (HTTP ${response.status})`, response.status);
      const contentType = (response.headers.get("content-type") ?? "").split(";")[0]!.trim().toLowerCase();
      // Seule une image connue est renvoyée au navigateur : jamais du HTML ou un SVG servi depuis l'adresse de SYLAS.
      if (!IMAGE_TYPES.has(contentType)) {
        await response.body?.cancel();
        return null;
      }
      const body = await response.arrayBuffer();
      if (body.byteLength > THUMBNAIL_MAX_BYTES) return null;
      return { contentType, body };
    },
  };
}

/** La version du serveur est-elle assez récente pour le filtre de recherche ? */
export function isSupportedVersion(version: { major: number; minor: number }): boolean {
  return (
    version.major > IMMICH_MIN_VERSION.major || (version.major === IMMICH_MIN_VERSION.major && version.minor >= IMMICH_MIN_VERSION.minor)
  );
}
