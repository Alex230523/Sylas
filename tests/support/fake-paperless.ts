import { createHash, randomUUID } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

/**
 * Faux Paperless-ngx (API REST, version 10) pour les tests du lot 3, sur un
 * serveur local. Il respecte ce qui compte pour SYLAS :
 *
 * - jeton « Authorization: Token … » exigé (401 sinon) ; version 10 de l'API
 *   demandée dans Accept (406 si `tooOld`) ;
 * - listes paginées { count, next, previous, results } (page, page_size),
 *   filtre `modified__gt`, tri `modified,id` ou `id`, champs `fields` ;
 * - envoi d'un fichier (multipart, Content-Length exigé) → numéro de tâche ;
 *   la « consommation » se fait quand le test appelle `consume()` : document
 *   créé, ou refus (doublon d'après l'empreinte du fichier, ou `rejectNext`) ;
 * - suivi d'une tâche (/api/tasks/?task_id=…), téléchargement d'un document.
 */
type Doc = {
  id: number;
  title: string;
  correspondent: number | null;
  document_type: number | null;
  tags: number[];
  created: string;
  modified: string;
  original_file_name: string;
  content: Buffer;
  contentType: string;
  checksum: string;
};

type Task = {
  task_id: string;
  status: "pending" | "started" | "success" | "failure" | "revoked";
  result_data: Record<string, unknown> | null;
  upload: { title: string | null; created: string | null; fileName: string; content: Buffer; contentType: string };
};

export const FAKE_PAPERLESS_TOKEN = "jeton-paperless-de-test-0123456789";

export class FakePaperless {
  url = "";
  private server: Server | null = null;
  token = FAKE_PAPERLESS_TOKEN;
  /** Paperless 2.x : refuse la version 10 de l'API. */
  tooOld = false;
  /** Le prochain document consommé est refusé (fichier illisible). */
  rejectNext: string | null = null;
  readonly correspondents = new Map<number, string>([
    [1, "Proximus"],
    [2, "Mutualité"],
  ]);
  readonly documentTypes = new Map<number, string>([
    [1, "Facture"],
    [2, "Contrat"],
    [3, "Garantie"],
  ]);
  readonly tags = new Map<number, string>([
    [1, "maison"],
    [2, "voiture"],
  ]);
  readonly documents = new Map<number, Doc>();
  readonly tasks = new Map<string, Task>();
  readonly requests: { method: string; path: string; accept: string | null }[] = [];
  private nextId = 1;
  private clock = Date.parse("2026-12-01T09:00:00Z");

  async start(): Promise<this> {
    this.server = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on("data", (c: Buffer) => chunks.push(c));
      req.on("end", () => {
        void this.route(req, res, Buffer.concat(chunks)).catch((error: unknown) => {
          res.writeHead(500);
          res.end(String(error));
        });
      });
    });
    await new Promise<void>((resolve) => this.server!.listen(0, "127.0.0.1", resolve));
    this.url = `http://127.0.0.1:${(this.server!.address() as AddressInfo).port}`;
    return this;
  }

  async stop(): Promise<void> {
    await new Promise<void>((resolve) => this.server?.close(() => resolve()));
  }

  /** Horodatage de Paperless : microsecondes et décalage horaire, comme Django. */
  private tick(): string {
    this.clock += 60_000;
    return new Date(this.clock).toISOString().replace(/\.(\d{3})Z$/, ".$1456+00:00");
  }

  /** Un document ajouté (ou modifié) directement dans Paperless, hors de SYLAS. */
  addDocument(input: Partial<Omit<Doc, "id" | "modified" | "checksum">> & { title: string }): number {
    const id = this.nextId++;
    const content = input.content ?? Buffer.from(`%PDF-1.7\n${input.title}\n`);
    this.documents.set(id, {
      correspondent: null,
      document_type: null,
      tags: [],
      created: "2026-11-15",
      original_file_name: `${input.title}.pdf`,
      contentType: "application/pdf",
      ...input,
      id,
      content,
      checksum: createHash("md5").update(content).digest("hex"),
      modified: this.tick(),
    });
    return id;
  }

  editDocument(id: number, change: Partial<Pick<Doc, "title" | "correspondent" | "document_type" | "tags" | "created">>) {
    Object.assign(this.documents.get(id)!, change, { modified: this.tick() });
  }

  deleteDocument(id: number) {
    this.documents.delete(id);
  }

  /** Paperless consomme les fichiers reçus (OCR, classement) : un document par tâche, ou un refus. */
  consume() {
    for (const task of this.tasks.values()) {
      if (task.status !== "pending") continue;
      const checksum = createHash("md5").update(task.upload.content).digest("hex");
      const duplicate = [...this.documents.values()].find((d) => d.checksum === checksum);
      if (this.rejectNext) {
        task.status = "failure";
        task.result_data = { reason: this.rejectNext };
        this.rejectNext = null;
      } else if (duplicate) {
        task.status = "failure";
        task.result_data = {
          reason: `Not consuming ${task.upload.fileName}: It is a duplicate of ${duplicate.title} (#${duplicate.id})`,
          duplicate_of: duplicate.id,
        };
      } else {
        const id = this.addDocument({
          title: task.upload.title ?? task.upload.fileName.replace(/\.[^.]+$/, ""),
          document_type: 1,
          correspondent: 1,
          original_file_name: task.upload.fileName,
          content: task.upload.content,
          contentType: task.upload.contentType,
          ...(task.upload.created ? { created: task.upload.created } : {}),
        });
        task.status = "success";
        task.result_data = { document_id: id };
      }
    }
  }

  private async route(req: IncomingMessage, res: ServerResponse, body: Buffer) {
    const url = new URL(req.url!, this.url);
    this.requests.push({ method: req.method!, path: url.pathname, accept: req.headers.accept ?? null });
    if (req.headers.authorization !== `Token ${this.token}`) return send(res, 401, { detail: "Invalid token." });
    if (this.tooOld && /version=10/.test(req.headers.accept ?? "")) return send(res, 406, { detail: "Invalid version in Accept header." });
    const path = url.pathname;

    const lookup = { "/api/correspondents/": this.correspondents, "/api/document_types/": this.documentTypes, "/api/tags/": this.tags }[
      path
    ];
    if (lookup && req.method === "GET") {
      return send(
        res,
        200,
        page(
          url,
          [...lookup.entries()].map(([id, name]) => ({ id, name, slug: name.toLowerCase() })),
        ),
      );
    }
    if (path === "/api/documents/" && req.method === "GET") {
      let docs = [...this.documents.values()];
      const since = url.searchParams.get("modified__gt");
      if (since) docs = docs.filter((d) => Date.parse(d.modified) > Date.parse(since));
      docs.sort((a, b) =>
        url.searchParams.get("ordering") === "id" ? a.id - b.id : Date.parse(a.modified) - Date.parse(b.modified) || a.id - b.id,
      );
      const fields = url.searchParams.get("fields")?.split(",");
      return send(
        res,
        200,
        page(
          url,
          docs.map((d) => pick(serialize(d), fields)),
        ),
      );
    }
    const one = /^\/api\/documents\/(\d+)\/$/.exec(path);
    if (one && req.method === "GET") {
      const doc = this.documents.get(Number(one[1]));
      return doc
        ? send(res, 200, pick(serialize(doc), url.searchParams.get("fields")?.split(",")))
        : send(res, 404, { detail: "Not found." });
    }
    const file = /^\/api\/documents\/(\d+)\/download\/$/.exec(path);
    if (file && req.method === "GET") {
      const doc = this.documents.get(Number(file[1]));
      if (!doc) return send(res, 404, { detail: "Not found." });
      res.writeHead(200, { "content-type": doc.contentType, "content-length": doc.content.length });
      return res.end(doc.content);
    }
    if (path === "/api/documents/post_document/" && req.method === "POST") {
      if (Number(req.headers["content-length"]) !== body.length) return send(res, 400, { detail: "Content-Length manquant ou faux" });
      const form = await new Response(new Uint8Array(body), { headers: { "content-type": req.headers["content-type"] ?? "" } }).formData();
      const document = form.get("document");
      if (!(document instanceof File)) return send(res, 400, { document: ["This field is required."] });
      const taskId = randomUUID();
      this.tasks.set(taskId, {
        task_id: taskId,
        status: "pending",
        result_data: null,
        upload: {
          title: typeof form.get("title") === "string" ? (form.get("title") as string) : null,
          created: typeof form.get("created") === "string" ? (form.get("created") as string) : null,
          fileName: document.name,
          content: Buffer.from(await document.arrayBuffer()),
          contentType: document.type,
        },
      });
      return send(res, 200, taskId);
    }
    if (path === "/api/tasks/" && req.method === "GET") {
      const task = this.tasks.get(url.searchParams.get("task_id") ?? "");
      const results = task
        ? [{ id: 1, task_id: task.task_id, task_type: "consume_file", status: task.status, result_data: task.result_data }]
        : [];
      return send(res, 200, page(url, results));
    }
    send(res, 404, { detail: "Not found." });
  }
}

function serialize(d: Doc) {
  return {
    id: d.id,
    title: d.title,
    correspondent: d.correspondent,
    document_type: d.document_type,
    tags: d.tags,
    created: d.created,
    modified: d.modified,
    original_file_name: d.original_file_name,
    content: "texte reconnu par l'OCR",
  };
}

function pick(object: Record<string, unknown>, fields: string[] | undefined) {
  return fields ? Object.fromEntries(Object.entries(object).filter(([k]) => fields.includes(k))) : object;
}

function page<T>(url: URL, all: T[]) {
  const size = Number(url.searchParams.get("page_size") ?? 25);
  const number = Number(url.searchParams.get("page") ?? 1);
  const results = all.slice((number - 1) * size, number * size);
  const next = number * size < all.length ? new URL(`?page=${number + 1}`, url).href : null;
  return { count: all.length, next, previous: number > 1 ? "…" : null, results };
}

function send(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
}
