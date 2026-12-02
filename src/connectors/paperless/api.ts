import { randomBytes } from "node:crypto";
import {
  PaperlessAuthError,
  type PaperlessDocument,
  type PaperlessDownload,
  type PaperlessLookups,
  type PaperlessRemote,
  type PaperlessTaskState,
} from "../../domains/documents/paperless";

/**
 * Client de l'API REST de Paperless-ngx (version 10 de l'API : Paperless-ngx
 * 3.0 ou plus récent), sur le réseau Docker du NAS.
 *
 * Règles, comme pour les autres connecteurs :
 * - le jeton (« Authorization: Token … ») ne part QU'à l'adresse configurée ;
 * - lectures rejouées après une coupure ou une erreur 5xx/429 ; un envoi de
 *   fichier, jamais (Paperless repère de toute façon un doublon) ;
 * - 401/403 : jeton refusé → connecteur « à réautoriser » ;
 * - 406 : Paperless trop ancien pour la version 10 de l'API ;
 * - aucun message d'erreur ne contient le jeton ni un titre de document.
 */
export const PAPERLESS_API_VERSION = 10;
const PAGE_SIZE = 100;

export type PaperlessApiOptions = {
  baseUrl: string;
  token: string;
  fetch?: typeof fetch;
  signal?: AbortSignal;
  sleep?: (ms: number) => Promise<void>;
  maxAttempts?: number;
};

type Page<T> = { count: number; next: string | null; results: T[] };
type RawDocument = {
  id: number;
  title?: string | null;
  correspondent?: number | null;
  document_type?: number | null;
  tags?: number[] | null;
  created?: string | null;
  modified?: string | null;
  original_file_name?: string | null;
};
type RawTask = {
  task_id: string;
  status: string;
  result_data?: { document_id?: number; duplicate_of?: number; reason?: string; error_message?: string } | null;
};

const DOCUMENT_FIELDS = "id,title,correspondent,document_type,tags,created,modified,original_file_name";

function toDocument(raw: RawDocument): PaperlessDocument {
  return {
    id: raw.id,
    title: (raw.title ?? "").trim(),
    correspondent: raw.correspondent ?? null,
    documentType: raw.document_type ?? null,
    tags: raw.tags ?? [],
    // Version 9+ : « created » est une date ; au cas où, on n'en garde que le jour.
    created: raw.created ? raw.created.slice(0, 10) : null,
    modified: raw.modified ?? new Date(0).toISOString(),
    originalFileName: raw.original_file_name ?? null,
  };
}

export class PaperlessHttpError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "PaperlessHttpError";
  }
}

export function createPaperlessApi(options: PaperlessApiOptions): PaperlessRemote {
  const doFetch = options.fetch ?? fetch;
  const sleep = options.sleep ?? ((ms: number) => new Promise((resolve) => setTimeout(resolve, ms)));
  const maxAttempts = options.maxAttempts ?? 3;
  const base = new URL(options.baseUrl.endsWith("/") ? options.baseUrl : `${options.baseUrl}/`);

  async function call(
    path: string,
    init: { method?: string; body?: Buffer; headers?: Record<string, string>; accept?: string } = {},
  ): Promise<Response> {
    const url = new URL(path.replace(/^\//, ""), base);
    if (url.origin !== base.origin || !url.pathname.startsWith(base.pathname)) throw new Error("Paperless : adresse inattendue refusée");
    const method = init.method ?? "GET";
    const idempotent = method === "GET";
    for (let attempt = 1; ; attempt++) {
      options.signal?.throwIfAborted();
      let response: Response;
      try {
        response = await doFetch(url, {
          method,
          headers: {
            authorization: `Token ${options.token}`,
            accept: init.accept ?? `application/json; version=${PAPERLESS_API_VERSION}`,
            ...init.headers,
          },
          body: init.body ? new Uint8Array(init.body) : undefined,
          signal: options.signal,
        });
      } catch (error) {
        if (options.signal?.aborted) throw error;
        if (!idempotent || attempt >= maxAttempts) throw new Error("Paperless injoignable (erreur réseau)");
        await sleep(1000 * 2 ** (attempt - 1));
        continue;
      }
      if (response.status === 401 || response.status === 403) {
        await response.body?.cancel();
        throw new PaperlessAuthError();
      }
      if (response.status === 406) {
        await response.body?.cancel();
        throw new PaperlessHttpError("Paperless est trop ancien : SYLAS demande Paperless-ngx 3.0 ou plus récent", 406);
      }
      if ((response.status === 429 || response.status >= 500) && idempotent && attempt < maxAttempts) {
        await response.body?.cancel();
        const retryAfter = Number(response.headers.get("retry-after"));
        await sleep(Number.isFinite(retryAfter) && retryAfter > 0 ? Math.min(retryAfter, 30) * 1000 : 1000 * 2 ** (attempt - 1));
        continue;
      }
      return response;
    }
  }

  async function json<T>(path: string): Promise<T | null> {
    const response = await call(path);
    if (response.status === 404) {
      await response.body?.cancel();
      return null;
    }
    if (!response.ok) {
      await response.body?.cancel();
      throw new PaperlessHttpError(`Paperless a refusé la requête (HTTP ${response.status})`, response.status);
    }
    return (await response.json()) as T;
  }

  async function allPages<T>(path: string): Promise<T[]> {
    const results: T[] = [];
    for (let page = 1; page <= 1000; page++) {
      const data = await json<Page<T>>(`${path}${path.includes("?") ? "&" : "?"}page_size=1000&page=${page}`);
      if (!data) break;
      results.push(...data.results);
      if (!data.next) break;
    }
    return results;
  }

  async function names(path: string): Promise<Map<number, string>> {
    return new Map((await allPages<{ id: number; name: string }>(path)).map((o) => [o.id, o.name]));
  }

  return {
    async lookups(): Promise<PaperlessLookups> {
      const [correspondents, documentTypes, tags] = await Promise.all([
        names("api/correspondents/"),
        names("api/document_types/"),
        names("api/tags/"),
      ]);
      return { correspondents, documentTypes, tags };
    },

    async documentsModifiedSince(since, page) {
      const params = new URLSearchParams({
        ordering: "modified,id",
        page_size: String(PAGE_SIZE),
        page: String(page),
        fields: DOCUMENT_FIELDS,
      });
      if (since) params.set("modified__gt", since);
      const data = await json<Page<RawDocument>>(`api/documents/?${params}`);
      // Page au-delà de la dernière (documents supprimés entre deux appels) : rien de plus.
      if (!data) return { documents: [], hasMore: false };
      return { documents: data.results.map(toDocument), hasMore: Boolean(data.next) };
    },

    async documentIds() {
      return (await allPages<{ id: number }>("api/documents/?fields=id&ordering=id")).map((d) => d.id);
    },

    async getDocument(id) {
      const raw = await json<RawDocument>(`api/documents/${id}/?fields=${DOCUMENT_FIELDS}`);
      return raw ? toDocument(raw) : null;
    },

    async upload(file, meta) {
      // Formulaire « multipart » construit à la main : Paperless exige une longueur exacte (Content-Length).
      const boundary = `----sylas${randomBytes(12).toString("hex")}`;
      const field = (name: string, value: string) =>
        Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`, "utf8");
      const safeName = file.fileName.replace(/["\r\n\\]/g, "_");
      const body = Buffer.concat([
        field("title", meta.title.replace(/[\r\n]+/g, " ")),
        ...(meta.created ? [field("created", meta.created)] : []),
        Buffer.from(
          `--${boundary}\r\nContent-Disposition: form-data; name="document"; filename="${safeName}"\r\nContent-Type: ${file.mimeType}\r\n\r\n`,
          "utf8",
        ),
        file.bytes,
        Buffer.from(`\r\n--${boundary}--\r\n`, "utf8"),
      ]);
      const response = await call("api/documents/post_document/", {
        method: "POST",
        body,
        headers: { "content-type": `multipart/form-data; boundary=${boundary}`, "content-length": String(body.length) },
      });
      if (!response.ok) {
        await response.body?.cancel();
        throw new PaperlessHttpError(`Paperless a refusé le fichier (HTTP ${response.status})`, response.status);
      }
      const taskId = (await response.json()) as unknown;
      if (typeof taskId !== "string" || !taskId) throw new Error("Paperless n'a pas renvoyé de numéro de tâche");
      return taskId;
    },

    async task(taskId): Promise<PaperlessTaskState | null> {
      const data = await json<Page<RawTask>>(`api/tasks/?task_id=${encodeURIComponent(taskId)}`);
      const task = data?.results.find((t) => t.task_id === taskId);
      if (!task) return null;
      const status =
        (["pending", "started", "success", "failure", "revoked"] as const).find((s) => s === task.status.toLowerCase()) ?? "pending";
      return {
        status,
        documentId: task.result_data?.document_id ?? null,
        duplicateOf: task.result_data?.duplicate_of ?? null,
        reason: task.result_data?.reason ?? task.result_data?.error_message ?? null,
      };
    },

    async download(id): Promise<PaperlessDownload | null> {
      const response = await call(`api/documents/${id}/download/`, { accept: "*/*" });
      if (response.status === 404) {
        await response.body?.cancel();
        return null;
      }
      if (!response.ok || !response.body) {
        await response.body?.cancel();
        throw new PaperlessHttpError(`Paperless n'a pas donné le fichier (HTTP ${response.status})`, response.status);
      }
      const size = Number(response.headers.get("content-length"));
      return {
        body: response.body,
        contentType: response.headers.get("content-type") ?? "application/octet-stream",
        size: Number.isFinite(size) && size > 0 ? size : null,
      };
    },
  };
}
