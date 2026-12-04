/**
 * Petit client de l'API REST de Notion, en LECTURE SEULE, pour l'import
 * (scripts/import-notion.ts). Pas de bibliothèque : trois routes suffisent.
 *
 * - version d'API épinglée (en-tête Notion-Version) : changer de version est
 *   une décision (voir le guide de migration de Notion avant) ;
 * - débit limité à environ 3 requêtes par seconde (limite de Notion), avec
 *   nouvel essai sur 429 (Retry-After) et sur les pannes passagères (5xx) ;
 * - le jeton (intégration « interne », droits de lecture seulement) ne figure
 *   jamais dans un message d'erreur.
 */
export const NOTION_VERSION = "2026-03-11";
const API = "https://api.notion.com/v1";

export type RichText = { plain_text?: string; href?: string | null; annotations?: { bold?: boolean } };

export type NotionBlock = {
  id: string;
  type: string;
  has_children: boolean;
  in_trash?: boolean;
  [key: string]: unknown;
};

export type NotionPage = {
  id: string;
  in_trash?: boolean;
  created_time?: string;
  properties: Record<string, { id?: string; type: string; [key: string]: unknown }>;
};

/** Schéma d'une source de données : ses propriétés (nom → identifiant et type). */
export type NotionDataSource = {
  id: string;
  properties: Record<string, { id: string; name?: string; type: string }>;
};

export class NotionError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "NotionError";
  }
}

type Fetch = typeof fetch;

export class NotionClient {
  private last = 0;

  constructor(
    private readonly token: string,
    private readonly options: { fetch?: Fetch; minIntervalMs?: number; sleep?: (ms: number) => Promise<void> } = {},
  ) {}

  private sleep(ms: number) {
    return this.options.sleep ? this.options.sleep(ms) : new Promise<void>((resolve) => setTimeout(resolve, ms));
  }

  async request<T>(method: "GET" | "POST", path: string, body?: unknown): Promise<T> {
    const doFetch = this.options.fetch ?? fetch;
    for (let attempt = 1; ; attempt++) {
      const wait = this.last + (this.options.minIntervalMs ?? 350) - Date.now();
      if (wait > 0) await this.sleep(wait);
      this.last = Date.now();
      let response: Response;
      try {
        response = await doFetch(`${API}${path}`, {
          method,
          headers: {
            authorization: `Bearer ${this.token}`,
            "notion-version": NOTION_VERSION,
            ...(body === undefined ? {} : { "content-type": "application/json" }),
          },
          body: body === undefined ? undefined : JSON.stringify(body),
          signal: AbortSignal.timeout(30_000),
        });
      } catch {
        if (attempt < 4) {
          await this.sleep(1000 * attempt);
          continue;
        }
        throw new NotionError("Notion injoignable (erreur réseau)", 0);
      }
      if (response.ok) return (await response.json()) as T;
      if ((response.status === 429 || response.status >= 500) && attempt < 4) {
        const retryAfter = Number(response.headers.get("retry-after") ?? 0);
        await this.sleep(Math.max(retryAfter * 1000, 1000 * attempt));
        continue;
      }
      if (response.status === 401) throw new NotionError("jeton Notion refusé : vérifie le secret de l'intégration", 401);
      if (response.status === 404) {
        throw new NotionError("page ou base introuvable : vérifie l'identifiant et partage-la avec l'intégration (Connexions)", 404);
      }
      throw new NotionError(`Notion a répondu HTTP ${response.status}`, response.status);
    }
  }

  /** Tous les blocs enfants d'un bloc ou d'une page, page après page. */
  async children(blockId: string): Promise<NotionBlock[]> {
    const out: NotionBlock[] = [];
    let cursor: string | undefined;
    do {
      const query = new URLSearchParams({ page_size: "100", ...(cursor ? { start_cursor: cursor } : {}) });
      const page = await this.request<{ results: NotionBlock[]; has_more: boolean; next_cursor: string | null }>(
        "GET",
        `/blocks/${encodeURIComponent(blockId)}/children?${query}`,
      );
      out.push(...page.results);
      cursor = page.has_more && page.next_cursor ? page.next_cursor : undefined;
    } while (cursor);
    return out;
  }

  async page(pageId: string): Promise<NotionPage> {
    return this.request<NotionPage>("GET", `/pages/${encodeURIComponent(pageId)}`);
  }

  /** Sources de données d'une base (depuis la version 2025-09-03, une base peut en avoir plusieurs). */
  async dataSources(databaseId: string): Promise<{ id: string; name: string }[]> {
    const database = await this.request<{ data_sources?: { id: string; name: string }[] }>(
      "GET",
      `/databases/${encodeURIComponent(databaseId)}`,
    );
    return database.data_sources ?? [];
  }

  /** Schéma d'une source de données (lot 5 : les cases à cocher du Habits Tracker). */
  async dataSource(dataSourceId: string): Promise<NotionDataSource> {
    return this.request<NotionDataSource>("GET", `/data_sources/${encodeURIComponent(dataSourceId)}`);
  }

  /** Toutes les pages d'une source de données. */
  async queryDataSource(dataSourceId: string): Promise<NotionPage[]> {
    const out: NotionPage[] = [];
    let cursor: string | undefined;
    do {
      const page = await this.request<{ results: NotionPage[]; has_more: boolean; next_cursor: string | null }>(
        "POST",
        `/data_sources/${encodeURIComponent(dataSourceId)}/query`,
        { page_size: 100, ...(cursor ? { start_cursor: cursor } : {}) },
      );
      out.push(...page.results);
      cursor = page.has_more && page.next_cursor ? page.next_cursor : undefined;
    } while (cursor);
    return out;
  }
}

/** Texte brut d'un tableau de « rich text » Notion. */
export function plainText(value: unknown): string {
  if (!Array.isArray(value)) return "";
  return (value as RichText[])
    .map((r) => r.plain_text ?? "")
    .join("")
    .replace(/\s+/g, " ")
    .trim();
}
