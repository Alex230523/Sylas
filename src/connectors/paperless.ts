import { z } from "zod";
import type { Queryable } from "../lib/db";
import { pushPaperlessImports } from "../domains/documents/imports";
import {
  applyPaperlessDocument,
  knownPaperlessIds,
  PaperlessAuthError,
  removeMissingPaperlessDocuments,
  type PaperlessRemote,
} from "../domains/documents/paperless";
import { createPaperlessApi } from "./paperless/api";
import { getConnector } from "./store";
import { ConnectorAuthError, type ConnectorDefinition } from "./types";

/**
 * Connecteur « Paperless-ngx » (ADR 0025) — Paperless tourne sur le NAS
 * (profil Docker « documents »), joignable par le réseau Docker.
 *
 * - `sync` (toutes les 15 minutes) : lit les documents modifiés depuis la
 *   dernière fois (fiche : titre, correspondant, type, étiquettes, date) ;
 *   toutes les 6 heures, la liste complète des identifiants repère les
 *   documents supprimés dans Paperless (et rattrape un document manqué) ;
 * - `push` (toutes les 30 secondes) : envoie à Paperless les fichiers qu'Alex
 *   y range (pièces jointes de mails, photos d'un Raccourci) et suit leur
 *   traitement jusqu'au document créé.
 *
 * Accès : un jeton d'API créé dans Paperless (« Mon profil »), chiffré en base.
 * `baseUrl` : l'adresse sur le réseau Docker (http://paperless:8000) ;
 * `publicUrl` : celle qu'Alex ouvre dans son navigateur (liens « Ouvrir dans Paperless »).
 */
export const paperlessConfigSchema = z.object({
  baseUrl: z.url().max(300),
  publicUrl: z.url().max(300).nullable().default(null),
});
export const paperlessSecretsSchema = z.object({ token: z.string().trim().min(10).max(200) });

type Config = z.infer<typeof paperlessConfigSchema>;
type Secrets = z.infer<typeof paperlessSecretsSchema>;
export type PaperlessRemoteFactory = (config: { baseUrl: string; token: string }, signal?: AbortSignal) => PaperlessRemote;

const cursorSchema = z.object({
  /** Lecture en cours : documents modifiés après cette date (ISO), page à reprendre. */
  since: z.string().nullable().default(null),
  page: z.number().int().min(1).default(1),
  maxSeen: z.string().nullable().default(null),
  lastFullScanAt: z.string().nullable().default(null),
});
type Cursor = z.infer<typeof cursorSchema>;

/** Pages lues au plus par passage (100 documents chacune) : un gros premier import se fait par tranches. */
export const PAGES_PER_RUN = 20;
const FULL_SCAN_EVERY_MS = 6 * 3_600_000;
/** Marge de relecture : un document modifié pendant une lecture n'est jamais perdu (relire est sans effet). */
const OVERLAP_MS = 10 * 60_000;
const MISSING_PER_RUN = 200;

function parseCursor(raw: string | null): Cursor {
  try {
    return cursorSchema.parse(raw ? JSON.parse(raw) : {});
  } catch {
    return cursorSchema.parse({});
  }
}

const later = (a: string | null, b: string) => (!a || new Date(b).getTime() > new Date(a).getTime() ? b : a);

async function authGuard<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof PaperlessAuthError) throw new ConnectorAuthError(error.message);
    throw error;
  }
}

async function connectorContext(db: Queryable, id: string): Promise<string | null> {
  return (await getConnector(db, id))?.context_id ?? null;
}

export function paperlessConnector(
  createRemote: PaperlessRemoteFactory = (config, signal) => createPaperlessApi({ ...config, signal }),
  now: () => Date = () => new Date(),
): ConnectorDefinition<Config, Secrets> {
  return {
    kind: "paperless",
    module: "documents",
    label: "Paperless-ngx",
    description: "Factures, contrats, garanties : OCR et classement par Paperless, fiches et rappels d'expiration dans SYLAS.",
    configSchema: paperlessConfigSchema,
    secretsSchema: paperlessSecretsSchema,
    defaultIntervalMinutes: 15,

    sync: (ctx) =>
      authGuard(async () => {
        const remote = createRemote({ baseUrl: ctx.config.baseUrl, token: ctx.secrets.token }, ctx.signal);
        const cursor = parseCursor(ctx.cursor);
        const apply = { connectorId: ctx.connectorId, contextId: ctx.contextId, actor: `connector:${ctx.connectorId}` as const };
        const lookups = await remote.lookups();
        const counts = { created: 0, updated: 0 };
        const count = (outcome: "created" | "updated" | "unchanged") => {
          if (outcome !== "unchanged") counts[outcome]++;
        };

        let complete = false;
        for (let pages = 0; pages < PAGES_PER_RUN; pages++) {
          const { documents, hasMore } = await remote.documentsModifiedSince(cursor.since, cursor.page);
          for (const doc of documents) {
            count((await applyPaperlessDocument(ctx.client, apply, doc, lookups)).outcome);
            cursor.maxSeen = later(cursor.maxSeen, doc.modified);
          }
          if (!hasMore) {
            complete = true;
            break;
          }
          cursor.page++;
        }
        if (complete) {
          if (cursor.maxSeen) cursor.since = new Date(new Date(cursor.maxSeen).getTime() - OVERLAP_MS).toISOString();
          cursor.page = 1;
          cursor.maxSeen = null;

          const current = now();
          if (!cursor.lastFullScanAt || current.getTime() - new Date(cursor.lastFullScanAt).getTime() >= FULL_SCAN_EVERY_MS) {
            const ids = await remote.documentIds();
            const known = await knownPaperlessIds(ctx.client, ctx.connectorId);
            for (const id of ids.filter((i) => !known.has(i)).slice(0, MISSING_PER_RUN)) {
              const doc = await remote.getDocument(id);
              if (doc) count((await applyPaperlessDocument(ctx.client, apply, doc, lookups)).outcome);
            }
            const removed = await removeMissingPaperlessDocuments(ctx.client, ctx.connectorId, new Set(ids), apply.actor);
            if (removed) ctx.logger.info("documents supprimés dans Paperless", { removed });
            counts.updated += removed;
            cursor.lastFullScanAt = current.toISOString();
          }
        }
        return { cursor: JSON.stringify(cursor), counts, continueSoon: !complete };
      }),

    push: (ctx) =>
      authGuard(async () => {
        const result = await pushPaperlessImports(
          ctx.pool,
          ctx.keyring,
          { id: ctx.connectorId, contextId: await connectorContext(ctx.pool, ctx.connectorId) },
          async () => createRemote({ baseUrl: ctx.config.baseUrl, token: ctx.secrets.token }, ctx.signal),
          { actor: `connector:${ctx.connectorId}`, logger: ctx.logger },
        );
        return { pushed: result.sent + result.done, conflicts: 0 };
      }),
  };
}

export const paperless = paperlessConnector();
