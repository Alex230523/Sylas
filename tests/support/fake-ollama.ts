import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import type { OllamaChatRequest } from "../../src/ai/ollama";

/**
 * Faux serveur Ollama, pour les tests (lot 18) : `POST /api/chat` et
 * `GET /api/tags`. Il garde les requêtes reçues (pour contrôler ce que SYLAS
 * a envoyé : masquage, schéma, outils) et répond ce que le test a prévu.
 */
export type OllamaReply =
  | { kind: "text"; text: string; doneReason?: string }
  | { kind: "tool"; name: string; arguments: Record<string, unknown> }
  | { kind: "error"; status: number };

export const ollamaReply = {
  text: (text: string): OllamaReply => ({ kind: "text", text }),
  json: (value: unknown): OllamaReply => ({ kind: "text", text: JSON.stringify(value) }),
  tool: (name: string, args: Record<string, unknown>): OllamaReply => ({ kind: "tool", name, arguments: args }),
  error: (status: number): OllamaReply => ({ kind: "error", status }),
};

export class FakeOllama {
  readonly requests: OllamaChatRequest[] = [];
  readonly queue: OllamaReply[] = [];
  models = ["llama3.2:3b", "qwen3:8b"];
  private server: Server | null = null;
  url = "";

  async start(): Promise<this> {
    this.server = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on("data", (chunk: Buffer) => chunks.push(chunk));
      req.on("end", () => {
        const send = (status: number, payload: unknown) => {
          res.writeHead(status, { "content-type": "application/json" });
          res.end(JSON.stringify(payload));
        };
        if (req.method === "GET" && req.url === "/api/tags") return send(200, { models: this.models.map((name) => ({ name })) });
        if (req.method !== "POST" || req.url !== "/api/chat") return send(404, { error: "inconnu" });
        const body = JSON.parse(Buffer.concat(chunks).toString("utf8")) as OllamaChatRequest;
        this.requests.push(body);
        const answer = this.queue.shift() ?? ollamaReply.text("D'accord.");
        if (answer.kind === "error") return send(answer.status, { error: "erreur simulée" });
        send(200, {
          model: body.model,
          created_at: new Date().toISOString(),
          message:
            answer.kind === "tool"
              ? { role: "assistant", content: "", tool_calls: [{ function: { name: answer.name, arguments: answer.arguments } }] }
              : { role: "assistant", content: answer.text },
          done: true,
          done_reason: answer.kind === "text" ? (answer.doneReason ?? "stop") : "stop",
          prompt_eval_count: 120,
          eval_count: 30,
        });
      });
    });
    await new Promise<void>((resolve) => this.server!.listen(0, "127.0.0.1", resolve));
    this.url = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
    return this;
  }

  async stop(): Promise<void> {
    await new Promise<void>((resolve) => (this.server ? this.server.close(() => resolve()) : resolve()));
    this.server = null;
  }
}
