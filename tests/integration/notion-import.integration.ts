import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { listAudit } from "@/lib/audit/audit";
import { listEvents } from "@/lib/events/events";
import { NOTION_VERSION, NotionClient } from "@/connectors/notion/client";
import { applyImportPlan, buildImportPlan, summarizePlan } from "@/connectors/notion/importer";
import { listProjects } from "@/domains/tasks/projects";
import { listTasks } from "@/domains/tasks/tasks";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * Import Notion de bout en bout, avec une fausse API Notion (contenu FICTIF
 * qui imite la structure des pages d'Alex) : lecture paginée, plan, écriture
 * en une transaction, rejeu sans doublon.
 */
let db: TestDatabase;
const requests: { method: string; path: string; version: string | null; auth: string | null }[] = [];

const text = (value: string) => [{ plain_text: value }];
const block = (id: string, type: string, data: Record<string, unknown> = {}, hasChildren = false) => ({
  object: "block",
  id,
  type,
  has_children: hasChildren,
  in_trash: false,
  [type]: data,
});
const todo = (id: string, title: string, checked = false, hasChildren = false) =>
  block(id, "to_do", { rich_text: text(title), checked }, hasChildren);
const heading = (id: string, title: string, level = 2) => block(id, `heading_${level}`, { rich_text: text(title) });

const children: Record<string, unknown[]> = {
  // Page « à sections » : trois colonnes Urgent / To Do later / Lore.
  "sections-page": [block("cl", "column_list", {}, true)],
  cl: [block("col-1", "column", {}, true), block("col-2", "column", {}, true), block("col-3", "column", {}, true)],
  "col-1": [block("co-1", "callout", { rich_text: [] }, true), todo("u-1", "Organiser la sortie"), todo("u-2", "Déjà faite", true)],
  "co-1": [heading("h-u", "Urgent")],
  "col-2": [block("co-2", "callout", { rich_text: [] }, true), todo("l-1", "Apprendre le code de la route")],
  "co-2": [heading("h-l", "To Do later")],
  "col-3": [block("co-3", "callout", { rich_text: [] }, true), todo("g-1", "Faire un stand-up"), todo("g-2", "Voyage en Islande")],
  "co-3": [heading("h-g", "Lore")],
  // Projet « Tigerstorm » du Task Manager, avec rubriques, sous-tâches et sous-page.
  "projet-tiger": [
    heading("t-h1", "To do", 1),
    heading("t-h2", "Subside", 3),
    todo("t-1", "Remplir le dossier", false, true),
    block("t-page", "child_page", { title: "Chariot de transport" }),
  ],
  "t-1": [todo("t-1a", "Budget prévisionnel")],
  "t-page": [heading("c-h", "Urgent"), todo("c-1", "Demander trois devis")],
};

const pages: Record<string, unknown> = {
  "projet-x": { id: "projet-x", properties: { Name: { type: "title", title: text("Site web") } } },
};

function respond(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

const fakeFetch: typeof fetch = async (input, init) => {
  const url = new URL(String(input));
  const headers = new Headers(init?.headers);
  const path = url.pathname.replace("/v1", "");
  requests.push({ method: init?.method ?? "GET", path, version: headers.get("notion-version"), auth: headers.get("authorization") });
  let m = /^\/blocks\/([^/]+)\/children$/.exec(path);
  if (m) {
    const list = children[m[1]!];
    return list ? respond({ results: list, has_more: false, next_cursor: null }) : respond({ message: "introuvable" }, 404);
  }
  m = /^\/databases\/([^/]+)$/.exec(path);
  if (m) return respond({ data_sources: [{ id: `ds-${m[1]}`, name: "Source" }] });
  m = /^\/data_sources\/([^/]+)\/query$/.exec(path);
  if (m?.[1] === "ds-task-manager") {
    return respond({
      results: [{ id: "projet-tiger", properties: { Name: { type: "title", title: text("🐅 Tigerstorm") } } }],
      has_more: false,
      next_cursor: null,
    });
  }
  if (m?.[1] === "ds-tasks-db") {
    const body = JSON.parse(String(init?.body ?? "{}")) as { start_cursor?: string };
    const first = {
      id: "db-task-1",
      properties: {
        Name: { type: "title", title: text("Écrire la page d'accueil") },
        Status: { type: "status", status: { name: "To-Do" } },
        "Priority ": { type: "select", select: { name: "High Priority" } },
        "Due Date ": { type: "date", date: { start: "2026-11-20" } },
        "Project ": { type: "relation", relation: [{ id: "projet-x" }] },
      },
    };
    const second = {
      id: "db-task-2",
      properties: { Name: { type: "title", title: text("Vieille tâche") }, "Complete ": { type: "checkbox", checkbox: true } },
    };
    return body.start_cursor
      ? respond({ results: [second], has_more: false, next_cursor: null })
      : respond({ results: [first], has_more: true, next_cursor: "page-2" });
  }
  m = /^\/pages\/([^/]+)$/.exec(path);
  if (m && pages[m[1]!]) return respond(pages[m[1]!]);
  return respond({ message: "introuvable" }, 404);
};

const client = () => new NotionClient("secret-de-test", { fetch: fakeFetch, minIntervalMs: 0 });
const sources = { sectionPages: ["sections-page"], taskManagers: ["task-manager"], taskDatabases: ["tasks-db"] };

beforeAll(async () => {
  db = await createTestDatabase("notion");
});
afterAll(async () => {
  await db?.drop();
});

describe("import Notion", () => {
  it("lit Notion en lecture seule, avec la version d'API épinglée", async () => {
    const plan = await buildImportPlan(client(), sources);
    expect(requests.every((r) => r.method === "GET" || r.path.endsWith("/query"))).toBe(true);
    expect(requests.every((r) => r.version === NOTION_VERSION && r.auth === "Bearer secret-de-test")).toBe(true);
    expect(summarizePlan(plan)).toEqual({ projects: 3, tasks: 6, goals: 2, ignored: 0, skipped: 2 });
  });

  it("écrit tout en une fois, puis ne réimporte rien au rejeu", async () => {
    const plan = await buildImportPlan(client(), sources);
    expect(await applyImportPlan(db.pool, plan)).toEqual({ projects: 3, tasks: 6, goals: 2, existing: 0 });

    const projects = await listProjects(db.pool);
    const tiger = projects.find((p) => p.title === "🐅 Tigerstorm")!;
    expect(tiger.contextId).toBe("tigerstorm");
    expect(projects.find((p) => p.title === "Chariot de transport")).toMatchObject({ parentProjectId: tiger.id, contextId: "tigerstorm" });

    const all = await listTasks(db.pool, { today: "2026-11-02" });
    const byTitle = new Map(all.map((t) => [t.title, t]));
    expect(byTitle.get("Organiser la sortie")).toMatchObject({ importance: 3, status: "todo", projectId: null });
    expect(byTitle.get("Apprendre le code de la route")).toMatchObject({ status: "someday" });
    expect(byTitle.get("Remplir le dossier")).toMatchObject({
      heading: "Subside",
      projectId: tiger.id,
      contextId: "tigerstorm",
      subtasksTotal: 1,
    });
    expect(byTitle.get("Demander trois devis")).toMatchObject({ importance: 3 });
    expect(byTitle.get("Écrire la page d'accueil")).toMatchObject({ importance: 3, dueOn: "2026-11-20", projectTitle: "Site web" });
    expect(byTitle.has("Vieille tâche")).toBe(false);
    const goals = await db.pool.query(`SELECT title, metadata FROM items WHERE kind = 'goal' ORDER BY title`);
    expect(goals.rows).toEqual([
      { title: "Faire un stand-up", metadata: { list: "lore", done: false } },
      { title: "Voyage en Islande", metadata: { list: "lore", done: false } },
    ]);

    // Rejeu : rien de nouveau, rien de modifié.
    expect(await applyImportPlan(db.pool, await buildImportPlan(client(), sources))).toEqual({
      projects: 0,
      tasks: 0,
      goals: 0,
      existing: 11,
    });
    expect((await listEvents(db.pool, { type: "import.notion_completed" })).length).toBe(2);
    expect((await listAudit(db.pool)).filter((a) => a.action === "imports.notion_applied")).toHaveLength(2);
  });

  it("explique un refus de Notion sans montrer le jeton", async () => {
    const refusing = new NotionClient("secret-de-test", { fetch: async () => respond({ message: "unauthorized" }, 401), minIntervalMs: 0 });
    await expect(buildImportPlan(refusing, { sectionPages: ["x"] })).rejects.toThrow(/jeton Notion refusé/);
    await expect(buildImportPlan(refusing, { sectionPages: ["x"] })).rejects.not.toThrow(/secret-de-test/);
  });
});
