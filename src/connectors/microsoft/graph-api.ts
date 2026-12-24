import { createBearerFetch, type BearerFetchOptions } from "../http-json";
import type { GraphFolderName, GraphMessage } from "./graph-message";

/**
 * Client minimal de Microsoft Graph pour la boîte Outlook.com d'Alex :
 * profil, requêtes « delta » par dossier (changements depuis la dernière
 * fois), lecture, réponse (brouillon puis envoi), déplacement, lu.
 * https://learn.microsoft.com/graph/api/resources/mail-api-overview
 *
 * Toujours avec `Prefer: IdType="ImmutableId"` : l'identifiant d'un message
 * ne change pas quand il change de dossier.
 */
export const GRAPH_API_BASE = "https://graph.microsoft.com/v1.0";

const SELECT = [
  "id",
  "conversationId",
  "internetMessageId",
  "subject",
  "bodyPreview",
  "body",
  "from",
  "sender",
  "toRecipients",
  "ccRecipients",
  "replyTo",
  "receivedDateTime",
  "sentDateTime",
  "isRead",
  "isDraft",
  "flag",
  "hasAttachments",
  "inferenceClassification",
].join(",");

const PREFER_IMMUTABLE = 'IdType="ImmutableId"';
const PREFER_BODY = 'outlook.body-content-type="html"';

export type GraphApi = ReturnType<typeof createGraphApi>;

export function createGraphApi(options: Omit<BearerFetchOptions, "baseUrl" | "service"> & { baseUrl?: string }) {
  const request = createBearerFetch({ ...options, baseUrl: options.baseUrl ?? GRAPH_API_BASE, service: "Outlook" });
  const encode = encodeURIComponent;
  const prefer = (...values: string[]) => ({ prefer: values.join(", ") });

  return {
    async me(): Promise<{ address: string }> {
      const { data } = await request<{ mail?: string | null; userPrincipalName?: string | null }>("/me?$select=mail,userPrincipalName");
      const address = (data?.mail || data?.userPrincipalName || "").trim().toLowerCase();
      if (!address.includes("@")) throw new Error("Outlook : adresse du compte illisible");
      return { address };
    },

    /**
     * Une page de la requête delta d'un dossier : `link` = lien « suivant » ou
     * « delta » mémorisé, sinon première page. Les liens sont des adresses
     * complètes de Graph (vérifiées par createBearerFetch).
     */
    async delta(
      folder: GraphFolderName,
      link: string | null,
    ): Promise<{ value: GraphMessage[]; nextLink: string | null; deltaLink: string | null }> {
      const url = link ?? `/me/mailFolders/${folder}/messages/delta?$select=${SELECT}`;
      const { status, data } = await request<{ value?: GraphMessage[]; "@odata.nextLink"?: string; "@odata.deltaLink"?: string }>(url, {
        headers: prefer(PREFER_IMMUTABLE, PREFER_BODY, "odata.maxpagesize=50"),
      });
      // Lien delta trop ancien ou dossier absent (pas d'archive) : on repart de zéro, sans erreur.
      if (status === 404 || status === 410) return { value: [], nextLink: null, deltaLink: null };
      return { value: data?.value ?? [], nextLink: data?.["@odata.nextLink"] ?? null, deltaLink: data?.["@odata.deltaLink"] ?? null };
    },

    /** Message avec en-têtes internet et pièces jointes (nom, type, taille), ou `null`. */
    async getMessage(id: string): Promise<GraphMessage | null> {
      const { status, data } = await request<GraphMessage>(
        `/me/messages/${encode(id)}?$select=${SELECT},internetMessageHeaders&$expand=attachments($select=id,name,contentType,size,isInline)`,
        { headers: prefer(PREFER_IMMUTABLE, PREFER_BODY) },
      );
      return status === 404 ? null : data;
    },

    /** Crée le brouillon de réponse chez Microsoft ; retourne son identifiant. */
    async createReplyDraft(id: string): Promise<string> {
      const { status, data } = await request<{ id: string }>(`/me/messages/${encode(id)}/createReply`, {
        method: "POST",
        body: {},
        headers: prefer(PREFER_IMMUTABLE),
      });
      if (status === 404 || !data?.id) throw new Error("Outlook : message d'origine introuvable");
      return data.id;
    },

    /** Un brouillon neuf (nouveau mail), rempli ensuite par `updateDraft`. */
    async createDraft(): Promise<string> {
      const { data } = await request<{ id: string }>(`/me/messages`, { method: "POST", body: {}, headers: prefer(PREFER_IMMUTABLE) });
      if (!data?.id) throw new Error("Outlook : brouillon non créé");
      return data.id;
    },

    async updateDraft(id: string, patch: Record<string, unknown>): Promise<void> {
      await request(`/me/messages/${encode(id)}`, { method: "PATCH", body: patch, headers: prefer(PREFER_IMMUTABLE) });
    },

    /** Les pièces déjà posées sur un brouillon (un envoi repris ne les pose pas deux fois). */
    async draftAttachmentNames(id: string): Promise<string[]> {
      const { data } = await request<{ value?: { name?: string }[] }>(`/me/messages/${encode(id)}/attachments?$select=name`, {
        headers: prefer(PREFER_IMMUTABLE),
      });
      return (data?.value ?? []).map((a) => a.name ?? "");
    },

    /** Une pièce (3 Mo au plus) sur un brouillon ; une image du texte porte son Content-ID. */
    async addDraftAttachment(
      id: string,
      attachment: { name: string; contentType: string; contentBytes: string; contentId?: string | null },
    ): Promise<void> {
      await request(`/me/messages/${encode(id)}/attachments`, {
        method: "POST",
        body: {
          "@odata.type": "#microsoft.graph.fileAttachment",
          name: attachment.name,
          contentType: attachment.contentType,
          contentBytes: attachment.contentBytes,
          ...(attachment.contentId ? { isInline: true, contentId: attachment.contentId } : {}),
        },
        headers: prefer(PREFER_IMMUTABLE),
      });
    },

    async sendDraft(id: string): Promise<void> {
      const { status } = await request(`/me/messages/${encode(id)}/send`, { method: "POST", headers: prefer(PREFER_IMMUTABLE) });
      if (status === 404) throw new Error("Outlook : brouillon introuvable");
    },

    /** État d'un brouillon créé par SYLAS : encore un brouillon, ou disparu (donc envoyé). */
    async draftState(id: string): Promise<"draft" | "gone"> {
      const { status, data } = await request<{ isDraft?: boolean }>(`/me/messages/${encode(id)}?$select=isDraft`, {
        headers: prefer(PREFER_IMMUTABLE),
      });
      return status === 404 || data?.isDraft === false ? "gone" : "draft";
    },

    async move(id: string, destination: "archive" | "inbox" | "deleteditems" | "junkemail"): Promise<boolean> {
      const { status } = await request(`/me/messages/${encode(id)}/move`, {
        method: "POST",
        idempotent: true,
        body: { destinationId: destination },
        headers: prefer(PREFER_IMMUTABLE),
      });
      return status !== 404;
    },

    async markRead(id: string, read = true): Promise<boolean> {
      const { status } = await request(`/me/messages/${encode(id)}`, {
        method: "PATCH",
        body: { isRead: read },
        headers: prefer(PREFER_IMMUTABLE),
      });
      return status !== 404;
    },

    /** L'« Important » de SYLAS est le drapeau d'Outlook (V7 M5) : même portée, même retour dans la synchronisation. */
    async setFlag(id: string, flagged: boolean): Promise<boolean> {
      const { status } = await request(`/me/messages/${encode(id)}`, {
        method: "PATCH",
        body: { flag: { flagStatus: flagged ? "flagged" : "notFlagged" } },
        headers: prefer(PREFER_IMMUTABLE),
      });
      return status !== 404;
    },

    /**
     * Réponse automatique (lot 9) : `mailboxSettings`, portée MailboxSettings.ReadWrite.
     * Programmée entre deux instants (UTC), ou coupée.
     */
    async setAutomaticReplies(settings: { enable: boolean; message?: string; start?: Date; end?: Date }): Promise<void> {
      const at = (d: Date) => ({ dateTime: d.toISOString().replace("Z", ""), timeZone: "UTC" });
      await request("/me/mailboxSettings", {
        method: "PATCH",
        body: {
          automaticRepliesSetting: settings.enable
            ? {
                status: settings.start && settings.end ? "scheduled" : "alwaysEnabled",
                externalAudience: "all",
                internalReplyMessage: settings.message ?? "",
                externalReplyMessage: settings.message ?? "",
                ...(settings.start && settings.end
                  ? { scheduledStartDateTime: at(settings.start), scheduledEndDateTime: at(settings.end) }
                  : {}),
              }
            : { status: "disabled" },
        },
      });
    },

    async attachment(messageId: string, attachmentId: string): Promise<{ contentBytes: string; name: string; contentType: string } | null> {
      const { status, data } = await request<{ contentBytes?: string; name?: string; contentType?: string }>(
        `/me/messages/${encode(messageId)}/attachments/${encode(attachmentId)}`,
        { headers: prefer(PREFER_IMMUTABLE) },
      );
      if (status === 404 || !data?.contentBytes) return null;
      return {
        contentBytes: data.contentBytes,
        name: data.name ?? "piece-jointe",
        contentType: data.contentType ?? "application/octet-stream",
      };
    },
  };
}
