import { createHash } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import type { GmailMessage } from "../../src/connectors/google/gmail-message";
import type { GraphMessage } from "../../src/connectors/microsoft/graph-message";

/**
 * Faux fournisseurs de mail pour les tests du lot 2, sur UN serveur local :
 *
 * - /oauth/<fournisseur>/token : échange de code (avec vérification PKCE) et
 *   renouvellement de jeton ;
 * - /gmail/v1/users/me/… : profil, liste, lecture, historique, libellés, envoi ;
 * - /graph/v1.0/… : profil, requêtes delta par dossier, lecture, brouillon de
 *   réponse, envoi, déplacement.
 *
 * Il respecte ce qui compte pour SYLAS : jeton « Bearer » exigé (401 sinon),
 * identifiants et historique cohérents, liens de pagination absolus, et il
 * sait simuler des pannes (réponse perdue, historique expiré, jeton périmé).
 */
type Json = Record<string, unknown>;

export class FakeMailProviders {
  url = "";
  private server: Server | null = null;

  // ── OAuth ──
  readonly clients = {
    google: { id: "google-client-id-test", secret: "google-secret-test" },
    microsoft: { id: "ms-client-id-test", secret: "ms-secret-test" },
  };
  /** Code d'autorisation valide → défi PKCE attendu (rempli par le test à partir de l'URL d'autorisation). */
  readonly codes = new Map<string, { challenge: string; provider: "google" | "microsoft" }>();
  validAccessTokens = new Set<string>();
  validRefreshTokens = new Set<string>(["refresh-initial-0001"]);
  /**
   * Date des faux mails : il y a deux jours, à la minute près. Relative à
   * l'horloge réelle, et pas fixe : SYLAS ne trie que les mails des 7 derniers
   * jours au branchement, un test écrit avec une date fixe cesserait de passer.
   */
  private readonly baseTime = Math.floor((Date.now() - 2 * 86_400_000) / 60_000) * 60_000;
  tokenRequests: Json[] = [];
  private tokenCounter = 0;
  /** Microsoft change le jeton de rafraîchissement à chaque renouvellement. */
  rotateRefreshTokens = false;

  // ── Gmail ──
  gmailAddress = "club@example.test";
  readonly gmail = new Map<string, GmailMessage>();
  private gmailHistory: { id: number; record: Json }[] = [];
  private gmailHistoryId = 1000;
  /** L'historique antérieur à ce numéro n'existe plus (404, comme Gmail après une longue coupure). */
  gmailHistoryFloor = 0;
  gmailSent: { raw: string; threadId: string | null }[] = [];
  /** Contenu des pièces jointes (lot 3 : « Ranger » dans Documents), par identifiant. */
  readonly gmailAttachments = new Map<string, Buffer>();
  /** Contenu de la pièce jointe « facture.pdf » des mails Outlook qui en ont une. */
  graphAttachmentContent = Buffer.from("%PDF-1.4\nfacture Outlook de test\n");
  /** Le prochain envoi est fait, mais la réponse se perd (erreur 500). */
  loseNextSendResponse = false;
  private gmailCounter = 0;

  // ── Microsoft Graph ──
  graphAddress = "alex.perso@example.test";
  readonly graphFolders: Record<string, Map<string, GraphMessage & { _version: number }>> = {
    inbox: new Map(),
    sentitems: new Map(),
    archive: new Map(),
  };
  private graphRemoved: Record<string, { id: string; version: number; reason: string }[]> = { inbox: [], sentitems: [], archive: [] };
  private graphVersion = 1;
  graphPageSize = 2;
  readonly graphDrafts = new Map<string, Json>();
  graphSent: Json[] = [];
  private graphCounter = 0;

  readonly requests: { method: string; path: string }[] = [];

  async start(): Promise<this> {
    this.server = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on("data", (c: Buffer) => chunks.push(c));
      req.on("end", () => {
        const raw = Buffer.concat(chunks);
        const body = raw.toString("utf8");
        try {
          if (req.url!.startsWith("/outlook-upload/")) return this.uploadChunk(req, res, raw);
          this.route(req, res, body);
        } catch (error) {
          send(res, 500, { error: String(error) });
        }
      });
    });
    await new Promise<void>((resolve) => this.server!.listen(0, "127.0.0.1", resolve));
    this.url = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
    return this;
  }

  async stop(): Promise<void> {
    await new Promise<void>((resolve) => (this.server ? this.server.close(() => resolve()) : resolve()));
  }

  endpoints(provider: "google" | "microsoft") {
    return { authorizeUrl: `${this.url}/oauth/${provider}/authorize`, tokenUrl: `${this.url}/oauth/${provider}/token` };
  }
  get gmailBase() {
    return `${this.url}/gmail/v1/users/me`;
  }
  get graphBase() {
    return `${this.url}/graph/v1.0`;
  }

  /** Jeton d'accès valide tout de suite (pour un connecteur déjà branché). */
  issueAccessToken(): string {
    const token = `access-${++this.tokenCounter}-xxxxxxxx`;
    this.validAccessTokens.add(token);
    return token;
  }

  /** Le test lit l'URL d'autorisation construite par SYLAS et prépare le code correspondant. */
  approve(authorizeUrl: string, provider: "google" | "microsoft"): { code: string; state: string } {
    const url = new URL(authorizeUrl);
    const code = `code-${++this.tokenCounter}-abcdef`;
    this.codes.set(code, { challenge: url.searchParams.get("code_challenge")!, provider });
    return { code, state: url.searchParams.get("state")! };
  }

  /** Sessions d'envoi d'une grosse pièce (V7 13A) : adresse pré-autorisée, morceaux dans l'ordre, sans jeton. */
  readonly uploads = new Map<string, { draftId: string; item: Json; bytes: Buffer }>();
  /** Répond 503 aux N prochains morceaux. */
  failChunks = 0;
  uploadAuthorizations = 0;
  private uploadChunk(req: IncomingMessage, res: ServerResponse, raw: Buffer) {
    this.requests.push({ method: req.method!, path: "/outlook-upload" });
    if (req.headers.authorization) this.uploadAuthorizations++;
    const session = this.uploads.get(req.url!.split("/").at(-1)!);
    const range = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(req.headers["content-range"] ?? "");
    if (!session || !range) return send(res, 404, {});
    if (this.failChunks > 0) {
      this.failChunks--;
      return send(res, 503, {});
    }
    const [start, end, total] = range.slice(1).map(Number) as [number, number, number];
    if (start !== session.bytes.length || end - start + 1 !== raw.length || raw.length >= 4 * 1024 * 1024 || total !== session.item.size)
      return send(res, 400, {});
    session.bytes = Buffer.concat([session.bytes, raw]);
    if (session.bytes.length < total) return send(res, 200, { nextExpectedRanges: [`${session.bytes.length}-`] });
    const draft = this.graphDrafts.get(session.draftId)!;
    const list = ((draft.attachments as Json[] | undefined) ??= []);
    list.push({ ...session.item, contentBytes: session.bytes.toString("base64") });
    return send(res, 201, {});
  }

  private route(req: IncomingMessage, res: ServerResponse, body: string) {
    const url = new URL(req.url!, this.url);
    this.requests.push({ method: req.method!, path: url.pathname });
    if (url.pathname.startsWith("/oauth/")) return this.oauth(url, res, body);
    const auth = /^Bearer (.+)$/.exec(req.headers.authorization ?? "")?.[1];
    if (!auth || !this.validAccessTokens.has(auth)) return send(res, 401, { error: { code: 401, message: "Invalid Credentials" } });
    if (url.pathname.startsWith("/gmail/v1/users/me")) return this.gmailRoute(req.method!, url, res, body);
    if (url.pathname.startsWith("/graph/v1.0")) return this.graphRoute(req.method!, url, res, body);
    send(res, 404, {});
  }

  // ── OAuth ───────────────────────────────────────────────────────────
  private oauth(url: URL, res: ServerResponse, body: string) {
    const provider = url.pathname.split("/")[2] as "google" | "microsoft";
    const params = Object.fromEntries(new URLSearchParams(body));
    this.tokenRequests.push(params);
    const client = this.clients[provider];
    if (params.client_id !== client.id || params.client_secret !== client.secret) return send(res, 401, { error: "invalid_client" });
    if (params.grant_type === "authorization_code") {
      const expected = this.codes.get(params.code ?? "");
      this.codes.delete(params.code ?? "");
      const challenge = createHash("sha256")
        .update(params.code_verifier ?? "")
        .digest("base64url");
      if (!expected || expected.challenge !== challenge) return send(res, 400, { error: "invalid_grant" });
      const refresh = `refresh-${++this.tokenCounter}-zzzzzzzz`;
      this.validRefreshTokens.add(refresh);
      return send(res, 200, { access_token: this.issueAccessToken(), expires_in: 3599, refresh_token: refresh, token_type: "Bearer" });
    }
    if (params.grant_type === "refresh_token") {
      if (!this.validRefreshTokens.has(params.refresh_token ?? "")) return send(res, 400, { error: "invalid_grant" });
      const reply: Json = { access_token: this.issueAccessToken(), expires_in: 3599, token_type: "Bearer" };
      if (this.rotateRefreshTokens) {
        const refresh = `refresh-${++this.tokenCounter}-rotated`;
        this.validRefreshTokens.add(refresh);
        reply.refresh_token = refresh;
      }
      return send(res, 200, reply);
    }
    send(res, 400, { error: "unsupported_grant_type" });
  }

  // ── Gmail ───────────────────────────────────────────────────────────
  private pushHistory(record: Json) {
    this.gmailHistoryId++;
    this.gmailHistory.push({ id: this.gmailHistoryId, record: { id: String(this.gmailHistoryId), ...record } });
  }

  /** Mail reçu dans la boîte Gmail (hors SYLAS). */
  gmailReceive(input: {
    from: string;
    subject: string;
    text?: string;
    html?: string;
    to?: string;
    labels?: string[];
    headers?: Record<string, string>;
    date?: Date;
    attachment?: { filename: string; mimeType: string; size: number; content?: Buffer };
  }): string {
    const id = `g${String(++this.gmailCounter).padStart(4, "0")}`;
    const date = input.date ?? new Date(this.baseTime + this.gmailCounter * 60_000);
    const headers = [
      { name: "From", value: input.from },
      { name: "To", value: input.to ?? this.gmailAddress },
      { name: "Subject", value: input.subject },
      { name: "Date", value: date.toUTCString() },
      { name: "Message-ID", value: `<${id}@mail.example.test>` },
      ...Object.entries(input.headers ?? {}).map(([name, value]) => ({ name, value })),
    ];
    const parts = [
      ...(input.text !== undefined
        ? [
            {
              mimeType: "text/plain",
              headers: [{ name: "Content-Type", value: "text/plain; charset=UTF-8" }],
              body: { size: input.text.length, data: Buffer.from(input.text).toString("base64url") },
            },
          ]
        : []),
      ...(input.html !== undefined
        ? [
            {
              mimeType: "text/html",
              headers: [{ name: "Content-Type", value: "text/html; charset=UTF-8" }],
              body: { size: input.html.length, data: Buffer.from(input.html).toString("base64url") },
            },
          ]
        : []),
      ...(input.attachment
        ? [
            {
              mimeType: input.attachment.mimeType,
              filename: input.attachment.filename,
              headers: [{ name: "Content-Disposition", value: `attachment; filename="${input.attachment.filename}"` }],
              body: { size: input.attachment.content?.length ?? input.attachment.size, attachmentId: `att-${id}` },
            },
          ]
        : []),
    ];
    if (input.attachment?.content) this.gmailAttachments.set(`att-${id}`, input.attachment.content);
    const labels = input.labels ?? ["INBOX", "UNREAD"];
    this.gmail.set(id, {
      id,
      threadId: `t-${id}`,
      labelIds: labels,
      snippet: (input.text ?? "").slice(0, 100),
      internalDate: String(date.getTime()),
      sizeEstimate: 2000,
      payload: { mimeType: "multipart/mixed", headers, parts },
    });
    this.pushHistory({ messagesAdded: [{ message: { id, threadId: `t-${id}`, labelIds: labels } }] });
    return id;
  }

  /** Alex change des libellés dans Gmail (lu, archivé…), hors SYLAS. */
  gmailRelabel(id: string, labels: string[]) {
    this.gmail.get(id)!.labelIds = labels;
    this.pushHistory({ labelsAdded: [{ message: { id, labelIds: labels }, labelIds: labels }] });
  }

  gmailDelete(id: string) {
    this.gmail.delete(id);
    this.pushHistory({ messagesDeleted: [{ message: { id } }] });
  }

  private gmailRoute(method: string, url: URL, res: ServerResponse, body: string) {
    const path = url.pathname.slice("/gmail/v1/users/me".length);
    if (path === "/profile") return send(res, 200, { emailAddress: this.gmailAddress, historyId: String(this.gmailHistoryId) });
    if (path === "/messages" && method === "GET") {
      const q = url.searchParams.get("q") ?? "";
      const byMessageId = /rfc822msgid:(\S+)/.exec(q)?.[1];
      let ids = [...this.gmail.values()]
        .filter(
          (m) => !(m.labelIds ?? []).some((l) => l === "SPAM" || l === "TRASH") || url.searchParams.get("includeSpamTrash") === "true",
        )
        .filter(
          (m) => !byMessageId || m.payload?.headers?.some((h) => h.name === "Message-ID" && h.value.replace(/^<|>$/g, "") === byMessageId),
        )
        .sort((a, b) => Number(b.internalDate) - Number(a.internalDate))
        .map((m) => m.id);
      const start = Number(url.searchParams.get("pageToken") ?? 0);
      const max = Number(url.searchParams.get("maxResults") ?? 100);
      const page = ids.slice(start, start + max);
      ids = [];
      const next = start + max < [...this.gmail.values()].length && page.length === max ? String(start + max) : undefined;
      return send(res, 200, {
        messages: page.map((id) => ({ id })),
        ...(next ? { nextPageToken: next } : {}),
        resultSizeEstimate: page.length,
      });
    }
    const messageMatch = /^\/messages\/([^/]+)$/.exec(path);
    if (messageMatch && method === "GET") {
      const message = this.gmail.get(decodeURIComponent(messageMatch[1]!));
      if (!message) return send(res, 404, { error: { code: 404 } });
      return send(res, 200, url.searchParams.get("format") === "minimal" ? { id: message.id, labelIds: message.labelIds } : message);
    }
    const attachment = /^\/messages\/([^/]+)\/attachments\/([^/]+)$/.exec(path);
    if (attachment && method === "GET") {
      const content = this.gmail.has(decodeURIComponent(attachment[1]!))
        ? this.gmailAttachments.get(decodeURIComponent(attachment[2]!))
        : undefined;
      if (!content) return send(res, 404, { error: { code: 404 } });
      return send(res, 200, { size: content.length, data: content.toString("base64url") });
    }
    const modify = /^\/messages\/([^/]+)\/modify$/.exec(path);
    if (modify && method === "POST") {
      const message = this.gmail.get(decodeURIComponent(modify[1]!));
      if (!message) return send(res, 404, {});
      const change = JSON.parse(body) as { addLabelIds: string[]; removeLabelIds: string[] };
      message.labelIds = [
        ...new Set([...(message.labelIds ?? []).filter((l) => !change.removeLabelIds.includes(l)), ...change.addLabelIds]),
      ];
      this.pushHistory({ labelsRemoved: [{ message: { id: message.id, labelIds: message.labelIds }, labelIds: change.removeLabelIds }] });
      return send(res, 200, { id: message.id, labelIds: message.labelIds });
    }
    if (path === "/messages/send" && method === "POST") {
      const { raw, threadId } = JSON.parse(body) as { raw: string; threadId?: string };
      const decoded = Buffer.from(raw, "base64url").toString("utf8");
      this.gmailSent.push({ raw: decoded, threadId: threadId ?? null });
      const id = `s${String(++this.gmailCounter).padStart(4, "0")}`;
      const messageId = /^Message-ID: (.+)$/m.exec(decoded)?.[1]?.trim() ?? "";
      this.gmail.set(id, {
        id,
        threadId: threadId ?? `t-${id}`,
        labelIds: ["SENT"],
        snippet: "",
        internalDate: String(Date.now()),
        payload: {
          mimeType: "text/plain",
          headers: [
            { name: "Message-ID", value: messageId },
            { name: "Subject", value: "envoyé" },
          ],
        },
      });
      if (this.loseNextSendResponse) {
        this.loseNextSendResponse = false;
        return send(res, 500, { error: { code: 500, message: "backend error" } });
      }
      return send(res, 200, { id, threadId });
    }
    if (path === "/history") {
      const start = Number(url.searchParams.get("startHistoryId"));
      if (start < this.gmailHistoryFloor) return send(res, 404, { error: { code: 404, message: "Requested entity was not found." } });
      const records = this.gmailHistory.filter((h) => h.id > start).map((h) => h.record);
      return send(res, 200, { history: records, historyId: String(this.gmailHistoryId) });
    }
    send(res, 404, {});
  }

  // ── Microsoft Graph ─────────────────────────────────────────────────
  /** Mail arrivé dans un dossier Outlook (hors SYLAS). */
  graphReceive(folder: "inbox" | "sentitems" | "archive", message: Partial<GraphMessage> & { subject: string; from: string }): string {
    const id = `AAMk${String(++this.graphCounter).padStart(4, "0")}`;
    const received = new Date(this.baseTime + 3_600_000 + this.graphCounter * 60_000).toISOString();
    this.graphFolders[folder]!.set(id, {
      id,
      conversationId: `conv-${id}`,
      internetMessageId: `<${id}@outlook.example.test>`,
      bodyPreview: "Aperçu",
      body: { contentType: "html", content: "<p>Bonjour Alex</p>" },
      toRecipients: [{ emailAddress: { address: this.graphAddress } }],
      receivedDateTime: received,
      sentDateTime: received,
      isRead: false,
      isDraft: false,
      hasAttachments: false,
      ...message,
      from: { emailAddress: { name: message.from.split("@")[0], address: message.from } },
      _version: ++this.graphVersion,
    } as GraphMessage & { _version: number });
    return id;
  }

  graphMove(id: string, from: string, to: string) {
    const message = this.graphFolders[from]!.get(id)!;
    this.graphFolders[from]!.delete(id);
    this.graphRemoved[from]!.push({ id, version: ++this.graphVersion, reason: "changed" });
    this.graphFolders[to]!.set(id, { ...message, _version: ++this.graphVersion });
  }

  graphDelete(id: string, folder: string) {
    this.graphFolders[folder]!.delete(id);
    this.graphRemoved[folder]!.push({ id, version: ++this.graphVersion, reason: "deleted" });
  }

  private graphFind(id: string): (GraphMessage & { _version: number }) | undefined {
    for (const folder of Object.values(this.graphFolders)) if (folder.has(id)) return folder.get(id);
    return undefined;
  }

  private graphRoute(method: string, url: URL, res: ServerResponse, body: string) {
    const path = decodeURIComponent(url.pathname.slice("/graph/v1.0".length));
    if (path === "/me") return send(res, 200, { mail: this.graphAddress, userPrincipalName: this.graphAddress });
    const delta = /^\/me\/mailFolders\/([^/]+)\/messages\/delta$/.exec(path);
    if (delta) {
      const folder = delta[1]!;
      if (!this.graphFolders[folder]) return send(res, 404, { error: { code: "ErrorFolderNotFound" } });
      const since = Number(url.searchParams.get("$deltatoken") ?? 0);
      const skip = Number(url.searchParams.get("$skiptoken") ?? 0);
      const changed = [...this.graphFolders[folder]!.values()].filter((m) => m._version > since).sort((a, b) => a._version - b._version);
      const removed = since ? this.graphRemoved[folder]!.filter((r) => r.version > since) : [];
      const all: Json[] = [
        ...changed.map(({ _version, ...m }) => ({ ...m, internetMessageHeaders: undefined, attachments: undefined, _v: _version })),
        ...removed.map((r) => ({ id: r.id, "@removed": { reason: r.reason } })),
      ];
      const page = all.slice(skip, skip + this.graphPageSize);
      const base = `${this.graphBase}/me/mailFolders/${folder}/messages/delta`;
      const more = skip + this.graphPageSize < all.length;
      return send(res, 200, {
        value: page.map(({ _v, ...m }) => (void _v, m)),
        ...(more
          ? { "@odata.nextLink": `${base}?$skiptoken=${skip + this.graphPageSize}${since ? `&$deltatoken=${since}` : ""}` }
          : { "@odata.deltaLink": `${base}?$deltatoken=${this.graphVersion}` }),
      });
    }
    // Nouveau mail (V7 M11) : un brouillon neuf, sans fil d'origine.
    if (path === "/me/messages" && method === "POST") {
      const id = `draft-${++this.graphCounter}`;
      this.graphDrafts.set(id, { id, isDraft: true, ...(JSON.parse(body || "{}") as Json) });
      return send(res, 201, this.graphDrafts.get(id)!);
    }
    const createReply = /^\/me\/messages\/([^/]+)\/createReply$/.exec(path);
    if (createReply && method === "POST") {
      const original = this.graphFind(createReply[1]!);
      if (!original) return send(res, 404, {});
      const id = `draft-${++this.graphCounter}`;
      this.graphDrafts.set(id, { id, isDraft: true, replyTo: original.id, conversationId: original.conversationId });
      return send(res, 201, this.graphDrafts.get(id)!);
    }
    const sendDraft = /^\/me\/messages\/([^/]+)\/send$/.exec(path);
    if (sendDraft && method === "POST") {
      const draft = this.graphDrafts.get(sendDraft[1]!);
      if (!draft) return send(res, 404, {});
      this.graphDrafts.delete(sendDraft[1]!);
      this.graphSent.push(draft);
      if (this.loseNextSendResponse) {
        this.loseNextSendResponse = false;
        return send(res, 503, {});
      }
      res.writeHead(202);
      return res.end();
    }
    const move = /^\/me\/messages\/([^/]+)\/move$/.exec(path);
    if (move && method === "POST") {
      const id = move[1]!;
      const { destinationId } = JSON.parse(body) as { destinationId: string };
      const from = Object.keys(this.graphFolders).find((f) => this.graphFolders[f]!.has(id));
      if (!from) return send(res, 404, {});
      this.graphMove(id, from, destinationId);
      return send(res, 201, { id });
    }
    // Pièces d'un brouillon (V7 07B) : posées une à une, listées pour ne pas les poser deux fois.
    const draftAttachments = /^\/me\/messages\/([^/]+)\/attachments$/.exec(path);
    if (draftAttachments && this.graphDrafts.has(draftAttachments[1]!)) {
      const draft = this.graphDrafts.get(draftAttachments[1]!)!;
      const list = ((draft.attachments as Json[] | undefined) ??= []);
      if (method === "POST") {
        list.push(JSON.parse(body) as Json);
        return send(res, 201, list.at(-1)!);
      }
      return send(res, 200, { value: list.map((a) => ({ name: a.name })) });
    }
    const session = /^\/me\/messages\/([^/]+)\/attachments\/createUploadSession$/.exec(path);
    if (session && method === "POST" && this.graphDrafts.has(session[1]!)) {
      const token = `session-${++this.graphCounter}`;
      const { AttachmentItem } = JSON.parse(body) as { AttachmentItem: Json };
      this.uploads.set(token, { draftId: session[1]!, item: AttachmentItem, bytes: Buffer.alloc(0) });
      return send(res, 201, { uploadUrl: `${this.url}/outlook-upload/${token}`, nextExpectedRanges: ["0-"] });
    }
    const graphAttachment = /^\/me\/messages\/([^/]+)\/attachments\/([^/]+)$/.exec(path);
    if (graphAttachment && method === "GET") {
      const found = this.graphFind(graphAttachment[1]!);
      if (!found?.hasAttachments || graphAttachment[2] !== "att-1") return send(res, 404, {});
      return send(res, 200, {
        id: "att-1",
        name: "facture.pdf",
        contentType: "application/pdf",
        contentBytes: this.graphAttachmentContent.toString("base64"),
      });
    }
    const message = /^\/me\/messages\/([^/]+)$/.exec(path);
    if (message) {
      const id = message[1]!;
      if (this.graphDrafts.has(id)) {
        if (method === "PATCH") Object.assign(this.graphDrafts.get(id)!, JSON.parse(body));
        return send(res, 200, this.graphDrafts.get(id)!);
      }
      const found = this.graphFind(id);
      if (!found) return send(res, 404, {});
      if (method === "PATCH") {
        Object.assign(found, JSON.parse(body), { _version: ++this.graphVersion });
        return send(res, 200, found);
      }
      const { _version, ...rest } = found;
      void _version;
      return send(res, 200, {
        ...rest,
        internetMessageHeaders: [{ name: "List-Id", value: rest.subject?.includes("Newsletter") ? "<news.example.test>" : "" }].filter(
          (h) => h.value,
        ),
        attachments: rest.hasAttachments
          ? [{ id: "att-1", name: "facture.pdf", contentType: "application/pdf", size: 1234, isInline: false }]
          : [],
      });
    }
    send(res, 404, {});
  }
}

function send(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
}
