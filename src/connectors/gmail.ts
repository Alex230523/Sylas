import { z } from "zod";
import { addDays, localDate } from "../lib/time";
import {
  applyRemoteMessage,
  knownProviderIds,
  mailAccountConfigSchema,
  markRemovedRemotely,
  updateRemoteFlags,
  type ApplyContext,
  type MailAccountConfig,
} from "../domains/mail/mailbox";
import { buildReplyMime, replyReferences, toBase64Url } from "../domains/mail/mime";
import { pushMailOutbox, type MailRemote } from "../domains/mail/outbox";
import { downloadMailAttachments } from "../domains/documents/imports";
import { createGmailApi, type GmailApi } from "./google/gmail-api";
import { folderFromLabels, parseGmailMessage } from "./google/gmail-message";
import { mapLimit } from "./http-json";
import { ensureAccessToken, oauthSecretsSchema, readOAuthApp, type OAuthEndpoints, type OAuthSecrets } from "./oauth";
import { ConnectorAuthError, type ConnectorDefinition } from "./types";
import type { Keyring } from "../lib/crypto/field-encryption";
import type { Queryable } from "../lib/db";

/**
 * Connecteur « Gmail et Google Workspace » (un compte = un connecteur) :
 * Gmail du club (Tigerstorm), Workspace de Prêt…
 *
 * - premier passage : repère d'historique Gmail, puis import de l'archive par
 *   tranches de 150 mails (les plus récents d'abord), une tranche par minute ;
 * - ensuite : seulement les changements (API « history ») : nouveaux mails,
 *   libellés (lu, archivé, étoile), suppressions ;
 * - envoi (push) : réponses validées par Alex, rangement en archive, « lu ».
 *
 * Un historique trop ancien (Gmail ne garde que quelques jours de changements
 * si SYLAS a été coupé longtemps) relance un rattrapage des 7 derniers jours.
 */
const cursorSchema = z.object({
  historyId: z.string().nullable().default(null),
  historyPageToken: z.string().nullable().default(null),
  backfill: z.object({ query: z.string(), pageToken: z.string().nullable(), done: z.boolean() }).nullable().default(null),
});
type Cursor = z.infer<typeof cursorSchema>;

export type GmailDeps = {
  apiBaseUrl?: string;
  endpoints?: OAuthEndpoints;
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  /** Taille d'une tranche (les tests en prennent une petite). */
  messagesPerRun?: number;
};

/** Mails téléchargés au plus par passage (le reste attend le passage suivant, une minute plus tard). */
export const MESSAGES_PER_RUN = 150;
const PARALLEL_DOWNLOADS = 5;
const CHUNK = 10;

function parseCursor(raw: string | null): Cursor {
  if (!raw) return cursorSchema.parse({});
  try {
    return cursorSchema.parse(JSON.parse(raw));
  } catch {
    return cursorSchema.parse({});
  }
}

/** Recherche Gmail du premier import : la profondeur d'archive choisie, sans les discussions (Chat). */
export function backfillQuery(config: Pick<MailAccountConfig, "archiveSinceMonths">, now = new Date()): string {
  if (!config.archiveSinceMonths) return "-in:chats";
  const since = addDays(localDate(now), -Math.round(config.archiveSinceMonths * 30.44));
  return `after:${since.replaceAll("-", "/")} -in:chats`;
}

type ApiInput = {
  db: Queryable;
  keyring: Keyring;
  secrets: OAuthSecrets;
  saveSecrets: (secrets: OAuthSecrets) => Promise<void>;
  signal: AbortSignal;
};

async function openApi(deps: GmailDeps, input: ApiInput): Promise<GmailApi> {
  const app = await readOAuthApp(input.db, input.keyring, "google");
  let secrets = input.secrets;
  return createGmailApi({
    baseUrl: deps.apiBaseUrl,
    fetch: deps.fetch,
    sleep: deps.sleep,
    signal: input.signal,
    getToken: async (force) => {
      const result = await ensureAccessToken({
        provider: "google",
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

export function gmailConnector(deps: GmailDeps = {}): ConnectorDefinition<MailAccountConfig, OAuthSecrets> {
  return {
    kind: "gmail",
    module: "mails",
    label: "Gmail et Google Workspace",
    description: "Boîte Gmail ou Google Workspace : archive locale, tri par l'IA, réponses envoyées après validation.",
    configSchema: mailAccountConfigSchema,
    secretsSchema: oauthSecretsSchema,
    defaultIntervalMinutes: 5,

    async sync(ctx) {
      const gmail = await openApi(deps, {
        db: ctx.client,
        keyring: ctx.keyring,
        secrets: ctx.secrets,
        saveSecrets: ctx.saveSecrets,
        signal: ctx.signal,
      });
      const cursor = parseCursor(ctx.cursor);
      const apply: ApplyContext = {
        connectorId: ctx.connectorId,
        contextId: ctx.contextId,
        actor: `connector:${ctx.connectorId}`,
        triageEnabled: ctx.config.triage,
        triageFrom: new Date(ctx.config.triageFrom),
      };
      const counts = { created: 0, updated: 0 };
      let budget = deps.messagesPerRun ?? MESSAGES_PER_RUN;

      const download = async (ids: string[]) => {
        const known = await knownProviderIds(ctx.client, ctx.connectorId, ids);
        const wanted = ids.filter((id) => !known.has(id));
        // Par petits paquets : la transaction de la synchronisation ne reste jamais longtemps inactive.
        for (let i = 0; i < wanted.length; i += CHUNK) {
          const messages = await mapLimit(wanted.slice(i, i + CHUNK), PARALLEL_DOWNLOADS, (id) => gmail.getMessage(id));
          for (const message of messages) {
            if (!message) continue;
            const labels = message.labelIds ?? [];
            if (labels.includes("DRAFT") || labels.includes("SPAM") || labels.includes("TRASH") || labels.includes("CHAT")) continue;
            const outcome = await applyRemoteMessage(ctx.client, apply, parseGmailMessage(message));
            if (outcome === "created") counts.created++;
            if (outcome === "updated") counts.updated++;
          }
        }
        budget -= wanted.length;
      };

      if (!cursor.historyId) {
        const profile = await gmail.profile();
        if (profile.emailAddress.toLowerCase() !== ctx.config.address.toLowerCase()) {
          throw new ConnectorAuthError("le compte Google autorisé n'est pas celui de ce connecteur : reconnecte-le");
        }
        cursor.historyId = profile.historyId;
        cursor.backfill = { query: backfillQuery(ctx.config), pageToken: null, done: false };
      } else {
        const changes = await gmail.history(cursor.historyId, cursor.historyPageToken);
        if (changes === "expired") {
          ctx.logger.warn("historique Gmail trop ancien : rattrapage des 7 derniers jours");
          cursor.historyId = (await gmail.profile()).historyId;
          cursor.historyPageToken = null;
          cursor.backfill = { query: "newer_than:7d -in:chats", pageToken: null, done: false };
        } else {
          const added = new Set<string>();
          for (const record of changes.history) {
            for (const entry of record.messagesAdded ?? []) added.add(entry.message.id);
            for (const entry of [...(record.labelsAdded ?? []), ...(record.labelsRemoved ?? [])]) {
              const labels = entry.message.labelIds;
              if (!labels || added.has(entry.message.id)) continue;
              const changed = await updateRemoteFlags(ctx.client, ctx.connectorId, entry.message.id, {
                folder: folderFromLabels(labels),
                labels,
                isRead: !labels.includes("UNREAD"),
                isStarred: labels.includes("STARRED"),
              });
              if (changed) counts.updated++;
            }
            for (const entry of record.messagesDeleted ?? []) {
              if (await markRemovedRemotely(ctx.client, ctx.connectorId, entry.message.id)) counts.updated++;
            }
          }
          await download([...added]);
          if (changes.nextPageToken) {
            cursor.historyPageToken = changes.nextPageToken;
          } else {
            cursor.historyId = changes.historyId;
            cursor.historyPageToken = null;
          }
        }
      }

      while (cursor.backfill && !cursor.backfill.done && budget > 0) {
        const page = await gmail.listMessageIds({
          q: cursor.backfill.query,
          pageToken: cursor.backfill.pageToken,
          maxResults: Math.min(100, budget),
        });
        await download(page.ids);
        cursor.backfill.pageToken = page.nextPageToken;
        cursor.backfill.done = !page.nextPageToken;
        if (!page.ids.length) break;
      }

      return {
        cursor: JSON.stringify(cursor),
        counts,
        continueSoon: Boolean((cursor.backfill && !cursor.backfill.done) || cursor.historyPageToken),
      };
    },

    async push(ctx) {
      // Connexion à Gmail ouverte une seule fois, et seulement s'il y a quelque chose à faire.
      let api: Promise<GmailApi> | null = null;
      const open = () =>
        (api ??= openApi(deps, {
          db: ctx.pool,
          keyring: ctx.keyring,
          secrets: ctx.secrets,
          saveSecrets: ctx.saveSecrets,
          signal: ctx.signal,
        }));
      const actor = `connector:${ctx.connectorId}` as const;
      const result = await pushMailOutbox(ctx.pool, ctx.connectorId, async () => gmailRemote(await open()), {
        actor,
        logger: ctx.logger,
        keyring: ctx.keyring,
      });
      // Pièces jointes à ranger dans Documents (lot 3) : téléchargées par ce compte, à la demande d'Alex.
      const downloaded = await downloadMailAttachments(
        ctx.pool,
        ctx.keyring,
        ctx.connectorId,
        async () => {
          const gmailApi = await open();
          return async (providerId, attachmentId) => {
            const attachment = await gmailApi.attachment(providerId, attachmentId);
            return attachment ? Buffer.from(attachment.data, "base64url") : null;
          };
        },
        { actor, logger: ctx.logger },
      );
      return { pushed: result.pushed + downloaded, conflicts: 0 };
    },
  };
}

/** Envoi et rangement côté Gmail. */
export function gmailRemote(gmail: GmailApi, now: () => Date = () => new Date()): MailRemote {
  return {
    async alreadySent(reply) {
      return (await gmail.findByMessageId(reply.messageIdHeader)) !== null;
    },
    async send(reply) {
      const raw = buildReplyMime({
        from: reply.from,
        to: reply.to,
        cc: reply.cc,
        bcc: reply.bcc,
        subject: reply.subject,
        inReplyTo: reply.original?.messageIdHeader ?? null,
        references: reply.original ? replyReferences(reply.original.references, reply.original.messageIdHeader) : null,
        messageId: reply.messageIdHeader,
        date: now(),
        body: reply.body,
        html: reply.html,
        attachments: reply.attachments,
      });
      const sent = await gmail.send(toBase64Url(raw), reply.original?.threadId ?? null);
      return { providerMessageId: sent.id };
    },
    async archive(providerId) {
      await gmail.modify(providerId, { remove: ["INBOX"] });
    },
    async originalAttachment(providerId, attachmentId) {
      const attachment = await gmail.attachment(providerId, attachmentId);
      return attachment ? Buffer.from(attachment.data, "base64url") : null;
    },
    async markRead(providerId) {
      await gmail.modify(providerId, { remove: ["UNREAD"] });
    },
    async markUnread(providerId) {
      await gmail.modify(providerId, { add: ["UNREAD"] });
    },
    async trash(providerId) {
      await gmail.trash(providerId);
    },
    async untrash(providerId) {
      await gmail.trash(providerId, true);
    },
    // Gmail apprend de ce geste, comme « Signaler comme spam » dans son interface.
    async setSpam(providerId, spam) {
      await gmail.modify(providerId, spam ? { add: ["SPAM"], remove: ["INBOX"] } : { add: ["INBOX"], remove: ["SPAM"] });
    },
    async setStarred(providerId, starred) {
      await gmail.modify(providerId, starred ? { add: ["STARRED"] } : { remove: ["STARRED"] });
    },
  };
}

export const gmail = gmailConnector();
