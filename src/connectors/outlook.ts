import { z } from "zod";
import type { Keyring } from "../lib/crypto/field-encryption";
import type { Queryable } from "../lib/db";
import { addDays, localDate, zonedTimeToInstant } from "../lib/time";
import {
  applyRemoteMessage,
  knownProviderIds,
  mailAccountConfigSchema,
  markRemovedRemotely,
  type ApplyContext,
  type MailAccountConfig,
} from "../domains/mail/mailbox";
import { pushMailOutbox, type MailRemote } from "../domains/mail/outbox";
import { downloadMailAttachments } from "../domains/documents/imports";
import { createGraphApi, SIMPLE_ATTACHMENT_MAX, type GraphApi } from "./microsoft/graph-api";
import { GRAPH_FOLDERS, parseGraphMessage, type GraphFolderName } from "./microsoft/graph-message";
import { ensureAccessToken, oauthSecretsSchema, readOAuthApp, type OAuthEndpoints, type OAuthSecrets } from "./oauth";
import { ConnectorAuthError, type ConnectorDefinition } from "./types";

/**
 * Connecteur « Outlook.com (Microsoft Graph) » : la boîte perso d'Alex.
 *
 * Requêtes « delta » par dossier (boîte de réception, envoyés, archives) :
 * le premier passage importe le dossier page par page (150 mails au plus par
 * passage, une tranche par minute), les suivants ne lisent que les changements.
 * Les mails récents de la boîte de réception sont relus un par un pour leurs
 * en-têtes (liste de diffusion) et leurs pièces jointes.
 */
const folderState = z.object({ link: z.string().nullable(), complete: z.boolean() });
const cursorSchema = z.object({
  verified: z.boolean().default(false),
  folders: z.record(z.string(), folderState).default({}),
});
type Cursor = z.infer<typeof cursorSchema>;

export type OutlookDeps = {
  apiBaseUrl?: string;
  endpoints?: OAuthEndpoints;
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  /** Taille d'une tranche (les tests en prennent une petite). */
  messagesPerRun?: number;
};

export const MESSAGES_PER_RUN = 150;
const FOLDERS = Object.keys(GRAPH_FOLDERS) as GraphFolderName[];

function parseCursor(raw: string | null): Cursor {
  if (!raw) return cursorSchema.parse({});
  try {
    return cursorSchema.parse(JSON.parse(raw));
  } catch {
    return cursorSchema.parse({});
  }
}

type ApiInput = {
  db: Queryable;
  keyring: Keyring;
  secrets: OAuthSecrets;
  saveSecrets: (s: OAuthSecrets) => Promise<void>;
  signal: AbortSignal;
};

async function openApi(deps: OutlookDeps, input: ApiInput): Promise<GraphApi> {
  const app = await readOAuthApp(input.db, input.keyring, "microsoft");
  let secrets = input.secrets;
  return createGraphApi({
    baseUrl: deps.apiBaseUrl,
    fetch: deps.fetch,
    sleep: deps.sleep,
    signal: input.signal,
    getToken: async (force) => {
      const result = await ensureAccessToken({
        provider: "microsoft",
        app,
        secrets,
        saveSecrets: input.saveSecrets,
        endpoints: deps.endpoints,
        fetch: deps.fetch,
        force,
        signal: input.signal,
      });
      secrets = result.secrets;
      return result.accessToken;
    },
  });
}

/** Date avant laquelle un mail n'entre pas dans l'archive (profondeur choisie). */
function archiveLimit(config: MailAccountConfig, now = new Date()): Date | null {
  if (!config.archiveSinceMonths) return null;
  return zonedTimeToInstant(addDays(localDate(now), -Math.round(config.archiveSinceMonths * 30.44)));
}

export function outlookConnector(deps: OutlookDeps = {}): ConnectorDefinition<MailAccountConfig, OAuthSecrets> {
  return {
    kind: "outlook-graph",
    module: "mails",
    label: "Outlook.com (Microsoft Graph)",
    description: "Boîte Outlook.com perso : archive locale, tri par l'IA, réponses envoyées après validation.",
    configSchema: mailAccountConfigSchema,
    secretsSchema: oauthSecretsSchema,
    defaultIntervalMinutes: 5,

    async sync(ctx) {
      const graph = await openApi(deps, {
        db: ctx.client,
        keyring: ctx.keyring,
        secrets: ctx.secrets,
        saveSecrets: ctx.saveSecrets,
        signal: ctx.signal,
      });
      const cursor = parseCursor(ctx.cursor);
      if (!cursor.verified) {
        const me = await graph.me();
        if (me.address !== ctx.config.address.toLowerCase()) {
          throw new ConnectorAuthError("le compte Microsoft autorisé n'est pas celui de ce connecteur : reconnecte-le");
        }
        cursor.verified = true;
      }
      const apply: ApplyContext = {
        connectorId: ctx.connectorId,
        contextId: ctx.contextId,
        actor: `connector:${ctx.connectorId}`,
        triageEnabled: ctx.config.triage,
        triageFrom: new Date(ctx.config.triageFrom),
      };
      const limit = archiveLimit(ctx.config);
      const counts = { created: 0, updated: 0 };
      let budget = deps.messagesPerRun ?? MESSAGES_PER_RUN;

      for (const folder of FOLDERS) {
        const state = cursor.folders[folder] ?? { link: null, complete: false };
        while (budget > 0) {
          const page = await graph.delta(folder, state.link);
          const ids = page.value.filter((m) => !m["@removed"]).map((m) => m.id);
          const known = await knownProviderIds(ctx.client, ctx.connectorId, ids);
          for (const message of page.value) {
            if (message["@removed"]) {
              // « deleted » : supprimé ; sinon déplacé hors du dossier (il réapparaît dans un autre dossier suivi).
              if (message["@removed"].reason === "deleted" && (await markRemovedRemotely(ctx.client, ctx.connectorId, message.id))) {
                counts.updated++;
              }
              continue;
            }
            let normalized = parseGraphMessage(message, GRAPH_FOLDERS[folder]);
            if (!known.has(message.id) && limit && normalized.receivedAt < limit) continue;
            // Mail récent de la boîte de réception, pas encore connu : relu pour ses en-têtes et ses pièces jointes.
            if (!known.has(message.id) && folder === "inbox" && normalized.receivedAt >= apply.triageFrom) {
              const full = await graph.getMessage(message.id);
              if (full) normalized = parseGraphMessage(full, GRAPH_FOLDERS[folder]);
            }
            const outcome = await applyRemoteMessage(ctx.client, apply, normalized);
            if (outcome === "created") counts.created++;
            if (outcome === "updated") counts.updated++;
          }
          budget -= page.value.length;
          if (page.nextLink) {
            state.link = page.nextLink;
            state.complete = false;
            continue;
          }
          state.link = page.deltaLink;
          state.complete = page.deltaLink !== null;
          break;
        }
        cursor.folders[folder] = state;
      }
      return {
        cursor: JSON.stringify(cursor),
        counts,
        continueSoon: FOLDERS.some((f) => !cursor.folders[f]?.complete),
      };
    },

    async push(ctx) {
      // Connexion à Microsoft ouverte une seule fois, et seulement s'il y a quelque chose à faire.
      let api: Promise<GraphApi> | null = null;
      const open = () =>
        (api ??= openApi(deps, {
          db: ctx.pool,
          keyring: ctx.keyring,
          secrets: ctx.secrets,
          saveSecrets: ctx.saveSecrets,
          signal: ctx.signal,
        }));
      const actor = `connector:${ctx.connectorId}` as const;
      const result = await pushMailOutbox(ctx.pool, ctx.connectorId, async () => outlookRemote(await open()), {
        keyring: ctx.keyring,
        actor,
        logger: ctx.logger,
      });
      // Pièces jointes à ranger dans Documents (lot 3) : téléchargées par ce compte, à la demande d'Alex.
      const downloaded = await downloadMailAttachments(
        ctx.pool,
        ctx.keyring,
        ctx.connectorId,
        async () => {
          const graph = await open();
          return async (providerId, attachmentId) => {
            const attachment = await graph.attachment(providerId, attachmentId);
            return attachment ? Buffer.from(attachment.contentBytes, "base64") : null;
          };
        },
        { actor, logger: ctx.logger },
      );
      return { pushed: result.pushed + downloaded, conflicts: 0 };
    },
  };
}

const toRecipients = (list: { name: string | null; address: string }[]) =>
  list.map((r) => ({ emailAddress: { address: r.address, ...(r.name ? { name: r.name } : {}) } }));

/** Envoi et rangement côté Outlook : brouillon de réponse chez Microsoft (garde le fil), puis envoi. */
export function outlookRemote(graph: GraphApi): MailRemote {
  return {
    async alreadySent(reply) {
      // Sans brouillon créé, rien n'a pu partir ; brouillon disparu = envoyé.
      return reply.providerDraftId ? (await graph.draftState(reply.providerDraftId)) === "gone" : false;
    },
    async send(reply, onDraftCreated) {
      let draftId = reply.providerDraftId;
      if (!draftId) {
        // Une réponse garde le fil chez Microsoft ; un nouveau mail est un brouillon neuf.
        draftId = reply.original ? await graph.createReplyDraft(reply.original.providerId) : await graph.createDraft();
        await onDraftCreated(draftId);
      }
      // Graph n'envoie qu'un corps : le HTML quand il y en a un (Outlook en tire lui-même la version texte).
      await graph.updateDraft(draftId, {
        subject: reply.subject,
        body: reply.html ? { contentType: "HTML", content: reply.html } : { contentType: "Text", content: reply.body },
        toRecipients: toRecipients(reply.to),
        ccRecipients: toRecipients(reply.cc),
        bccRecipients: toRecipients(reply.bcc),
      });
      // Les pièces : un envoi repris après une réponse perdue ne repose pas celles déjà sur le brouillon.
      if (reply.attachments.length) {
        const already = await graph.draftAttachmentNames(draftId);
        for (const a of reply.attachments) {
          const index = already.indexOf(a.filename);
          if (index >= 0) {
            already.splice(index, 1);
            continue;
          }
          if (a.content.length > SIMPLE_ATTACHMENT_MAX) {
            await graph.uploadDraftAttachment(draftId, {
              name: a.filename,
              contentType: a.mimeType,
              content: a.content,
              contentId: a.contentId ?? null,
            });
            continue;
          }
          await graph.addDraftAttachment(draftId, {
            name: a.filename,
            contentType: a.mimeType,
            contentBytes: a.content.toString("base64"),
            contentId: a.contentId ?? null,
          });
        }
      }
      await graph.sendDraft(draftId);
      return { providerMessageId: null };
    },
    async archive(providerId) {
      await graph.move(providerId, "archive");
    },
    async originalAttachment(providerId, attachmentId) {
      const attachment = await graph.attachment(providerId, attachmentId);
      return attachment ? Buffer.from(attachment.contentBytes, "base64") : null;
    },
    async markRead(providerId) {
      await graph.markRead(providerId);
    },
    async markUnread(providerId) {
      await graph.markRead(providerId, false);
    },
    async trash(providerId) {
      await graph.move(providerId, "deleteditems");
    },
    // Outlook ne garde pas le dossier d'origine d'un élément supprimé : il revient dans la boîte de réception.
    async untrash(providerId) {
      await graph.move(providerId, "inbox");
    },
    // Microsoft Graph range seulement dans « Courrier indésirable » : ce n'est pas un signalement à Microsoft.
    async setSpam(providerId, spam) {
      await graph.move(providerId, spam ? "junkemail" : "inbox");
    },
    async setStarred(providerId, starred) {
      await graph.setFlag(providerId, starred);
    },
  };
}

export const outlook = outlookConnector();
