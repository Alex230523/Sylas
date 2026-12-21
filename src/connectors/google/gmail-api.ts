import { createBearerFetch, type BearerFetchOptions } from "../http-json";
import type { GmailMessage } from "./gmail-message";

/**
 * Client minimal de l'API Gmail (v1), pour Gmail et Google Workspace.
 * Seulement ce dont SYLAS a besoin : profil, liste, lecture, historique des
 * changements, libellés (archiver, lu), envoi, pièce jointe.
 * https://developers.google.com/workspace/gmail/api/reference/rest
 */
export const GMAIL_API_BASE = "https://gmail.googleapis.com/gmail/v1/users/me";

export type GmailHistoryRecord = {
  id: string;
  messagesAdded?: { message: { id: string; labelIds?: string[] } }[];
  messagesDeleted?: { message: { id: string } }[];
  labelsAdded?: { message: { id: string; labelIds?: string[] }; labelIds?: string[] }[];
  labelsRemoved?: { message: { id: string; labelIds?: string[] }; labelIds?: string[] }[];
};

export type GmailApi = ReturnType<typeof createGmailApi>;

export function createGmailApi(options: Omit<BearerFetchOptions, "baseUrl" | "service"> & { baseUrl?: string }) {
  const request = createBearerFetch({ ...options, baseUrl: options.baseUrl ?? GMAIL_API_BASE, service: "Gmail" });
  const encode = encodeURIComponent;

  return {
    async profile(): Promise<{ emailAddress: string; historyId: string }> {
      const { data } = await request<{ emailAddress: string; historyId: string }>("/profile");
      if (!data?.emailAddress || !data.historyId) throw new Error("Gmail : profil illisible");
      return data;
    },

    async listMessageIds(input: {
      q?: string;
      pageToken?: string | null;
      maxResults?: number;
    }): Promise<{ ids: string[]; nextPageToken: string | null }> {
      const params = new URLSearchParams({ maxResults: String(input.maxResults ?? 100), includeSpamTrash: "false" });
      if (input.q) params.set("q", input.q);
      if (input.pageToken) params.set("pageToken", input.pageToken);
      const { data } = await request<{ messages?: { id: string }[]; nextPageToken?: string }>(`/messages?${params}`);
      return { ids: (data?.messages ?? []).map((m) => m.id), nextPageToken: data?.nextPageToken ?? null };
    },

    /** Message complet, ou `null` s'il n'existe plus. */
    async getMessage(id: string, format: "full" | "minimal" = "full"): Promise<GmailMessage | null> {
      const { status, data } = await request<GmailMessage>(`/messages/${encode(id)}?format=${format}`);
      return status === 404 ? null : data;
    },

    /** Changements depuis `startHistoryId`, ou « expired » si Gmail ne les a plus (404). */
    async history(
      startHistoryId: string,
      pageToken?: string | null,
    ): Promise<{ history: GmailHistoryRecord[]; nextPageToken: string | null; historyId: string } | "expired"> {
      const params = new URLSearchParams({ startHistoryId, maxResults: "500" });
      for (const type of ["messageAdded", "messageDeleted", "labelAdded", "labelRemoved"]) params.append("historyTypes", type);
      if (pageToken) params.set("pageToken", pageToken);
      const { status, data } = await request<{ history?: GmailHistoryRecord[]; nextPageToken?: string; historyId?: string }>(
        `/history?${params}`,
      );
      if (status === 404) return "expired";
      return { history: data?.history ?? [], nextPageToken: data?.nextPageToken ?? null, historyId: data?.historyId ?? startHistoryId };
    },

    async modify(id: string, change: { add?: string[]; remove?: string[] }): Promise<boolean> {
      const { status } = await request(`/messages/${encode(id)}/modify`, {
        method: "POST",
        idempotent: true,
        body: { addLabelIds: change.add ?? [], removeLabelIds: change.remove ?? [] },
      });
      return status !== 404;
    },

    /** Corbeille Gmail (V7 M7) : réversible par `untrash` ; jamais de suppression définitive (`gmail.modify`). */
    async trash(id: string, restore = false): Promise<boolean> {
      const { status } = await request(`/messages/${encode(id)}/${restore ? "untrash" : "trash"}`, { method: "POST", idempotent: true });
      return status !== 404;
    },

    async send(raw: string, threadId: string | null): Promise<{ id: string }> {
      const { data } = await request<{ id: string }>("/messages/send", {
        method: "POST",
        body: { raw, ...(threadId ? { threadId } : {}) },
      });
      if (!data?.id) throw new Error("Gmail : envoi sans identifiant de message");
      return data;
    },

    /** Message déjà présent avec ce Message-ID (pour ne jamais envoyer deux fois). */
    async findByMessageId(messageId: string): Promise<string | null> {
      const params = new URLSearchParams({
        q: `rfc822msgid:${messageId.replace(/^<|>$/g, "")}`,
        includeSpamTrash: "true",
        maxResults: "1",
      });
      const { data } = await request<{ messages?: { id: string }[] }>(`/messages?${params}`);
      return data?.messages?.[0]?.id ?? null;
    },

    /**
     * Réponse automatique (lot 9) : `settings/vacation`, portée gmail.settings.basic.
     * `startTime` / `endTime` en millisecondes depuis 1970 ; sans réglage, la réponse est coupée.
     */
    async setVacation(settings: { enable: boolean; subject?: string; body?: string; startTime?: number; endTime?: number }): Promise<void> {
      await request("/settings/vacation", {
        method: "PUT",
        body: settings.enable
          ? {
              enableAutoReply: true,
              responseSubject: settings.subject ?? "",
              responseBodyPlainText: settings.body ?? "",
              restrictToContacts: false,
              restrictToDomain: false,
              ...(settings.startTime ? { startTime: String(settings.startTime) } : {}),
              ...(settings.endTime ? { endTime: String(settings.endTime) } : {}),
            }
          : { enableAutoReply: false },
      });
    },

    async attachment(messageId: string, attachmentId: string): Promise<{ data: string; size: number } | null> {
      const { status, data } = await request<{ data: string; size: number }>(
        `/messages/${encode(messageId)}/attachments/${encode(attachmentId)}`,
      );
      return status === 404 ? null : data;
    },
  };
}
