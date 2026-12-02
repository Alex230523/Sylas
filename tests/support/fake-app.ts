import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import {
  CAPABILITIES,
  CONTRACT_VERSION,
  closeTaskBodySchema,
  infoSchema,
  metricsSchema,
  requestPageSchema,
  taskPageSchema,
  type Capability,
  type Metric,
  type Request,
  type Task,
} from "../../packages/contrat-sylas/contrat";

/**
 * Fausse application du méga hub : elle implémente le contrat SYLAS v1.0
 * (packages/contrat-sylas) comme le ferait Powerchair Manager, Prêt ou Volte,
 * et valide chacune de ses réponses avec les schémas du contrat — un écart
 * entre le faux et le contrat fait échouer le test, pas la production.
 *
 * Elle sert aux tests d'intégration et de bout en bout, et d'exemple
 * d'implémentation (voir packages/contrat-sylas/README.md).
 */
/** Clé SYLAS acceptée par la fausse application (fictive). */
export const FAKE_APP_API_KEY = `sylas_app_${"A".repeat(20)}b-_${"9".repeat(20)}`;

export class FakeContractApp {
  url = "";
  readonly apiKey = FAKE_APP_API_KEY;
  appId = "pret";
  name = "Prêt";
  capabilities: Capability[] = [...CAPABILITIES];
  /** Taille des pages renvoyées (pour tester la pagination). */
  pageSize = 100;
  readonly tasks = new Map<string, Task>();
  readonly requests = new Map<string, Request>();
  metrics: Metric[] = [];
  /** Chemins reçus (avec paramètres), dans l'ordre. */
  readonly calls: string[] = [];
  /** Fermetures effectivement appliquées (une par tâche fermée). */
  readonly closures: { taskId: string; requestId: string }[] = [];
  /** La prochaine fermeture a lieu, mais sa réponse se perd (SYLAS ne reçoit qu'une erreur 502). */
  loseNextCloseResponse = false;
  /** Fermetures refusées (503) tant que c'est vrai : application en maintenance. */
  closeUnavailable = false;
  private readonly answered = new Map<string, unknown>();
  private server: Server | null = null;
  private clock = Date.parse("2026-11-01T08:00:00Z");

  /** Horodatage croissant (une minute de plus à chaque changement). */
  private tick(): string {
    this.clock += 60_000;
    return new Date(this.clock).toISOString();
  }

  addTask(task: Partial<Task> & { id: string; title: string }): Task {
    const full: Task = {
      status: "open",
      priority: "normal",
      dueOn: null,
      url: `https://pret.example.test/taches/${task.id}`,
      assignee: null,
      group: null,
      ...task,
      updatedAt: this.tick(),
    };
    this.tasks.set(full.id, full);
    return full;
  }

  updateTask(id: string, patch: Partial<Task>): void {
    const task = this.tasks.get(id)!;
    this.tasks.set(id, { ...task, ...patch, updatedAt: this.tick() });
  }

  addRequest(request: Partial<Request> & { id: string; subject: string }): Request {
    const at = this.tick();
    const full: Request = {
      status: "new",
      priority: "normal",
      requester: { name: "Camille Exemple", email: "camille@example.test" },
      summary: null,
      url: `https://pret.example.test/demandes/${request.id}`,
      receivedAt: at,
      ...request,
      updatedAt: at,
    };
    this.requests.set(full.id, full);
    return full;
  }

  async start(port = 0): Promise<this> {
    this.server = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on("data", (chunk: Buffer) => chunks.push(chunk));
      req.on("end", () => {
        const send = (status: number, payload: unknown) => {
          res.writeHead(status, { "content-type": "application/json" });
          res.end(JSON.stringify(payload));
        };
        const fail = (status: number, code: string, message: string) => send(status, { error: { code, message } });
        const url = new URL(req.url ?? "/", "http://localhost");
        this.calls.push(`${req.method} ${url.pathname}${url.search}`);
        if (!url.pathname.startsWith("/api/sylas/v1/")) return fail(404, "not_found", "route inconnue");
        if (req.headers.authorization !== `Bearer ${this.apiKey}`) return fail(401, "unauthorized", "clé invalide");
        const path = url.pathname.slice("/api/sylas/v1".length);

        if (req.method === "GET" && path === "/info") {
          return send(
            200,
            infoSchema.parse({
              contract: CONTRACT_VERSION,
              app: { id: this.appId, name: this.name, version: "1.0.0", url: "https://pret.example.test" },
              capabilities: this.capabilities,
            }),
          );
        }
        if (req.method === "GET" && (path === "/tasks" || path === "/requests")) {
          const all: (Task | Request)[] = [...(path === "/tasks" ? this.tasks.values() : this.requests.values())];
          const since = url.searchParams.get("updatedSince");
          const closed = (x: Task | Request) => ["done", "cancelled", "closed"].includes(x.status);
          const monthAgo = this.clock - 30 * 86_400_000;
          // Contrat : avec updatedSince, tout ce qui a changé depuis (inclus) ; sans, l'ouvert et le fermé récent.
          const selected = all
            .filter((x) => (since ? Date.parse(x.updatedAt) >= Date.parse(since) : !closed(x) || Date.parse(x.updatedAt) >= monthAgo))
            .sort((a, b) => a.updatedAt.localeCompare(b.updatedAt) || a.id.localeCompare(b.id));
          const limit = Math.min(Number(url.searchParams.get("limit") ?? 100), 500, this.pageSize);
          const offset = Number(url.searchParams.get("cursor") ?? 0);
          const items = selected.slice(offset, offset + limit);
          const nextCursor = offset + limit < selected.length ? String(offset + limit) : null;
          const page = { items, nextCursor };
          return send(200, path === "/tasks" ? taskPageSchema.parse(page) : requestPageSchema.parse(page));
        }
        if (req.method === "GET" && path === "/metrics") {
          return send(200, metricsSchema.parse({ metrics: this.metrics, generatedAt: new Date(this.clock).toISOString() }));
        }
        const close = /^\/tasks\/([^/]+)\/close$/.exec(path);
        if (req.method === "POST" && close) {
          const taskId = decodeURIComponent(close[1]!);
          let body;
          try {
            body = closeTaskBodySchema.parse(JSON.parse(Buffer.concat(chunks).toString("utf8")));
          } catch {
            return fail(400, "invalid_body", "requestId attendu");
          }
          if (this.closeUnavailable) return fail(503, "unavailable", "maintenance");
          // Idempotence : même requestId, même réponse, jamais deux fermetures.
          const previous = this.answered.get(body.requestId);
          if (previous) return send(200, previous);
          const task = this.tasks.get(taskId);
          if (!task) return fail(404, "not_found", "tâche inconnue");
          if (task.status !== "done" && task.status !== "cancelled") {
            this.updateTask(taskId, { status: "done" });
            this.closures.push({ taskId, requestId: body.requestId });
          }
          const response = { ok: true, task: this.tasks.get(taskId) };
          this.answered.set(body.requestId, response);
          if (this.loseNextCloseResponse) {
            this.loseNextCloseResponse = false;
            // La fermeture a eu lieu, mais SYLAS ne reçoit qu'une erreur.
            return fail(502, "bad_gateway", "réponse perdue");
          }
          return send(200, response);
        }
        return fail(404, "not_found", "route inconnue");
      });
    });
    await new Promise<void>((resolve) => this.server!.listen(port, "127.0.0.1", resolve));
    this.url = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
    return this;
  }

  async stop(): Promise<void> {
    await new Promise<void>((resolve) => (this.server ? this.server.close(() => resolve()) : resolve()));
  }
}

/** Faux GitHub (API REST, lecture seule) : dépôts, commits, pull requests, issues, versions, CI. */
export class FakeGithub {
  url = "";
  readonly token = "github_pat_test_0123456789abcdef";
  readonly repos = new Map<
    string,
    {
      commits: { sha: string; message: string; date: string; login: string }[];
      pulls: { number: number; title: string; state: string; merged: boolean; updated: string }[];
      issues: { number: number; title: string; state: string; updated: string; isPull?: boolean }[];
      releases: { id: number; tag: string; published: string | null }[];
      failures: { id: number; name: string; branch: string; created: string }[];
    }
  >();
  readonly calls: string[] = [];
  private server: Server | null = null;

  async start(): Promise<this> {
    this.server = createServer((req, res) => {
      const send = (status: number, payload: unknown) => {
        res.writeHead(status, { "content-type": "application/json" });
        res.end(JSON.stringify(payload));
      };
      const url = new URL(req.url ?? "/", "http://localhost");
      this.calls.push(`${url.pathname}${url.search}`);
      if (req.headers.authorization !== `Bearer ${this.token}`) return send(401, { message: "Bad credentials" });
      const m = /^\/repos\/([^/]+\/[^/]+)(\/.*)?$/.exec(url.pathname);
      const repo = m ? this.repos.get(m[1]!) : undefined;
      if (!m || !repo) return send(404, { message: "Not Found" });
      const base = `https://github.com/${m[1]}`;
      switch (m[2] ?? "") {
        case "":
          return send(200, { full_name: m[1] });
        case "/commits":
          return send(
            200,
            repo.commits.map((c) => ({
              sha: c.sha,
              html_url: `${base}/commit/${c.sha}`,
              commit: { message: c.message, author: { name: c.login, date: c.date } },
              author: { login: c.login },
            })),
          );
        case "/pulls":
          return send(
            200,
            repo.pulls.map((p) => ({
              number: p.number,
              title: p.title,
              html_url: `${base}/pull/${p.number}`,
              state: p.state,
              merged_at: p.merged ? p.updated : null,
              updated_at: p.updated,
              user: { login: "alex" },
            })),
          );
        case "/issues":
          return send(
            200,
            repo.issues.map((i) => ({
              number: i.number,
              title: i.title,
              html_url: `${base}/issues/${i.number}`,
              state: i.state,
              updated_at: i.updated,
              user: { login: "camille" },
              ...(i.isPull ? { pull_request: { url: "x" } } : {}),
            })),
          );
        case "/releases":
          return send(
            200,
            repo.releases.map((r) => ({
              id: r.id,
              name: null,
              tag_name: r.tag,
              html_url: `${base}/releases/tag/${r.tag}`,
              published_at: r.published,
            })),
          );
        case "/actions/runs":
          return send(200, {
            workflow_runs: repo.failures.map((f) => ({
              id: f.id,
              name: f.name,
              html_url: `${base}/actions/runs/${f.id}`,
              conclusion: "failure",
              created_at: f.created,
              head_branch: f.branch,
            })),
          });
        default:
          return send(404, { message: "Not Found" });
      }
    });
    await new Promise<void>((resolve) => this.server!.listen(0, "127.0.0.1", resolve));
    this.url = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
    return this;
  }

  async stop(): Promise<void> {
    await new Promise<void>((resolve) => (this.server ? this.server.close(() => resolve()) : resolve()));
  }
}
