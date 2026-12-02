import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import type { MessagesRequest } from "../../src/ai/claude";

/**
 * Faux serveur de l'API Messages d'Anthropic, pour les tests (lot 2).
 *
 * Il vérifie ce qu'une vraie requête doit porter (clé, version d'API, JSON),
 * garde toutes les requêtes reçues (pour contrôler ce que SYLAS a envoyé :
 * masquage, outils, schéma), et répond ce que le test a prévu : texte, JSON,
 * appel d'outil, erreur HTTP. Aucune donnée ne sort de la machine.
 */
export type FakeReply =
  | { kind: "text"; text: string; stopReason?: string; usage?: Partial<FakeUsage> }
  | { kind: "tool"; name: string; input: Record<string, unknown>; text?: string; thinking?: string; usage?: Partial<FakeUsage> }
  | { kind: "error"; status: number; type: string; retryAfter?: number };

type FakeUsage = { input_tokens: number; output_tokens: number; cache_read_input_tokens: number; cache_creation_input_tokens: number };

export const reply = {
  text: (text: string, usage?: Partial<FakeUsage>): FakeReply => ({ kind: "text", text, usage }),
  json: (value: unknown, usage?: Partial<FakeUsage>): FakeReply => ({ kind: "text", text: JSON.stringify(value), usage }),
  tool: (name: string, input: Record<string, unknown>, text?: string, thinking?: string): FakeReply => ({
    kind: "tool",
    name,
    input,
    text,
    thinking,
  }),
  refusal: (): FakeReply => ({ kind: "text", text: "", stopReason: "refusal" }),
  error: (status: number, type: string, retryAfter?: number): FakeReply => ({ kind: "error", status, type, retryAfter }),
};

export type ReceivedRequest = { headers: IncomingMessage["headers"]; body: MessagesRequest };

/** Clé acceptée par le faux serveur (fictive : elle n'ouvre rien chez Anthropic). */
export const FAKE_ANTHROPIC_KEY = "sk-ant-test-0000000000000000000000";

export class FakeAnthropic {
  /**
   * Routes de commande /__test/… (tests de bout en bout, où le faux serveur
   * tourne dans un autre processus que le test) : voir FakeAnthropicRemote.
   */
  controlRoutes = false;
  readonly requests: ReceivedRequest[] = [];
  /** Réponses à servir dans l'ordre ; quand la file est vide, `fallback` répond. */
  readonly queue: FakeReply[] = [];
  fallback: (body: MessagesRequest, index: number) => FakeReply = () => reply.text("D'accord.");
  apiKey = FAKE_ANTHROPIC_KEY;
  private server: Server | null = null;
  private toolCounter = 0;
  url = "";

  async start(port = 0): Promise<this> {
    this.server = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on("data", (chunk: Buffer) => chunks.push(chunk));
      req.on("end", () => {
        const send = (status: number, payload: unknown, headers: Record<string, string> = {}) => {
          res.writeHead(status, { "content-type": "application/json", "request-id": `req_fake_${this.requests.length}`, ...headers });
          res.end(JSON.stringify(payload));
        };
        if (this.controlRoutes && req.url?.startsWith("/__test/")) return this.control(req.method ?? "GET", req.url, chunks, send);
        if (req.method !== "POST" || req.url !== "/v1/messages") return send(404, error("not_found_error"));
        if (req.headers["x-api-key"] !== this.apiKey) return send(401, error("authentication_error"));
        if (!req.headers["anthropic-version"]) return send(400, error("invalid_request_error"));
        let body: MessagesRequest;
        try {
          body = JSON.parse(Buffer.concat(chunks).toString("utf8")) as MessagesRequest;
        } catch {
          return send(400, error("invalid_request_error"));
        }
        this.requests.push({ headers: req.headers, body });
        const answer = this.queue.shift() ?? this.fallback(body, this.requests.length - 1);
        if (answer.kind === "error") {
          return send(answer.status, error(answer.type), answer.retryAfter ? { "retry-after": String(answer.retryAfter) } : {});
        }
        const usage: FakeUsage = {
          input_tokens: 1000,
          output_tokens: 100,
          cache_read_input_tokens: 0,
          cache_creation_input_tokens: 0,
          ...answer.usage,
        };
        const content =
          answer.kind === "text"
            ? [{ type: "text", text: answer.text }]
            : [
                // Réflexion entre deux outils (Sonnet) : SYLAS doit la renvoyer telle quelle, signature comprise.
                ...(answer.thinking ? [{ type: "thinking", thinking: answer.thinking, signature: `sig_${this.toolCounter}` }] : []),
                ...(answer.text ? [{ type: "text", text: answer.text }] : []),
                { type: "tool_use", id: `toolu_fake_${++this.toolCounter}`, name: answer.name, input: answer.input },
              ];
        send(200, {
          id: `msg_fake_${this.requests.length}`,
          type: "message",
          role: "assistant",
          model: body.model,
          content,
          stop_reason: answer.kind === "tool" ? "tool_use" : (answer.stopReason ?? "end_turn"),
          stop_sequence: null,
          usage,
        });
      });
    });
    await new Promise<void>((resolve) => this.server!.listen(port, "127.0.0.1", resolve));
    this.url = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
    return this;
  }

  async stop(): Promise<void> {
    await new Promise<void>((resolve) => (this.server ? this.server.close(() => resolve()) : resolve()));
    this.server = null;
  }

  /** Routes de commande : ajouter des réponses, tout remettre à zéro, compter les requêtes reçues. */
  private control(method: string, url: string, chunks: Buffer[], send: (status: number, payload: unknown) => void): void {
    if (method === "POST" && url === "/__test/replies") {
      const { replies } = JSON.parse(Buffer.concat(chunks).toString("utf8")) as { replies: FakeReply[] };
      this.queue.push(...replies);
      return send(200, { queued: this.queue.length });
    }
    if (method === "POST" && url === "/__test/reset") {
      this.queue.length = 0;
      this.requests.length = 0;
      return send(200, { ok: true });
    }
    if (method === "GET" && url === "/__test/requests") {
      return send(200, { count: this.requests.length, queued: this.queue.length, lastUserText: this.lastUserText() });
    }
    send(404, error("not_found_error"));
  }

  /** Variables d'environnement à passer à SYLAS pour qu'il parle à ce faux serveur. */
  env(): Record<string, string> {
    return { SYLAS_ANTHROPIC_BASE_URL: this.url, ANTHROPIC_API_KEY: this.apiKey };
  }

  /** Texte de tous les messages « user » de la dernière requête (pour vérifier le masquage). */
  lastUserText(): string {
    const last = this.requests.at(-1);
    if (!last) return "";
    return last.body.messages
      .filter((m) => m.role === "user")
      .flatMap((m) => (typeof m.content === "string" ? [m.content] : m.content.map((b) => JSON.stringify(b))))
      .join("\n");
  }
}

function error(type: string) {
  return { type: "error", error: { type, message: "erreur simulée" }, request_id: "req_fake_error" };
}

/**
 * Commande à distance du faux serveur, pour les tests de bout en bout : le
 * serveur tourne dans le processus de tests/support/e2e-run.ts, SYLAS
 * l'appelle depuis son propre processus, et le test prépare les réponses
 * depuis le sien.
 */
export class FakeAnthropicRemote {
  constructor(readonly url: string) {}

  /** Réponses à servir, dans l'ordre, aux prochains appels de SYLAS. */
  async queue(...replies: FakeReply[]): Promise<void> {
    await this.call("POST", "/__test/replies", { replies });
  }

  async reset(): Promise<void> {
    await this.call("POST", "/__test/reset", {});
  }

  /** Requêtes reçues, réponses encore en file, texte « user » de la dernière requête. */
  async state(): Promise<{ count: number; queued: number; lastUserText: string }> {
    return (await this.call("GET", "/__test/requests")) as { count: number; queued: number; lastUserText: string };
  }

  private async call(method: string, path: string, body?: unknown): Promise<unknown> {
    const response = await fetch(`${this.url}${path}`, {
      method,
      headers: body ? { "content-type": "application/json" } : {},
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!response.ok) throw new Error(`faux serveur Claude : ${method} ${path} → ${response.status}`);
    return response.json();
  }
}
