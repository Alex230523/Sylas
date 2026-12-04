import { withTransaction, type Pool, type PoolClient } from "../../lib/db";
import { audit, type Actor } from "../../lib/audit/audit";
import { emitEvent } from "../../lib/events/events";
import { createItem } from "../../lib/items/items";
import { listContexts } from "../../lib/contexts/contexts";
import { foldText } from "../../domains/tasks/quick-add";
import { createProject } from "../../domains/tasks/projects";
import { createTask } from "../../domains/tasks/tasks";
import { plainText, type NotionBlock, type NotionClient, type RichText } from "./client";
import {
  countTasks,
  pageTitle,
  planDatabaseTask,
  planPageContent,
  type BlockNode,
  type PageContent,
  type PlannedDatabaseTask,
  type PlannedGoal,
  type PlannedTask,
} from "./plan";

/**
 * Import Notion → SYLAS, en deux temps (scripts/import-notion.ts) :
 *
 * 1. `buildImportPlan` LIT Notion (lecture seule) et prépare un plan ;
 * 2. `applyImportPlan` l'écrit dans SYLAS, en UNE transaction (tout ou rien).
 *
 * Rejouable : chaque élément importé garde son identifiant Notion
 * (items.source = 'notion', external_id = identifiant du bloc ou de la page).
 * Au rejeu, ce qui existe déjà — même archivé dans SYLAS — n'est ni recréé ni
 * modifié : seules les nouveautés de Notion arrivent.
 */
export const NOTION_SOURCE = "notion";

export type PlannedProject = {
  externalId: string;
  title: string;
  tasks: PlannedTask[];
  children: PlannedProject[];
};

export type ImportPlan = {
  /** Pages à sections (Urgent, To Do later, Lore…) : tâches sans projet et objectifs. */
  loose: { tasks: PlannedTask[]; goals: PlannedGoal[] };
  /** Pages des bases « Task Manager » : un projet par page, sous-pages en sous-projets. */
  projects: PlannedProject[];
  /** Base de tâches structurée (« Tasks Manager ») et les projets qu'elle cite. */
  databaseTasks: PlannedDatabaseTask[];
  databaseProjects: { externalId: string; title: string }[];
  ignored: number;
  skipped: number;
};

const MAX_DEPTH = 8;

function blockText(block: NotionBlock): string {
  const data = block[block.type] as { rich_text?: unknown; title?: string } | undefined;
  if (block.type === "child_page") return (data?.title ?? "").trim();
  return plainText(data?.rich_text);
}

/** Liens et premier passage en gras d'un bloc (le reste de la mise en forme n'est pas gardé). */
function richParts(block: NotionBlock): Pick<BlockNode, "links" | "strong"> {
  const rich = (block[block.type] as { rich_text?: RichText[] } | undefined)?.rich_text;
  if (!Array.isArray(rich)) return {};
  const links = rich
    .filter((r) => typeof r.href === "string" && /^https?:\/\//i.test(r.href))
    .map((r) => ({ text: (r.plain_text ?? "").replace(/\s+/g, " ").trim(), href: r.href! }));
  const strong = rich
    .find((r) => r.annotations?.bold && (r.plain_text ?? "").trim())
    ?.plain_text?.replace(/\s+/g, " ")
    .trim();
  return { ...(links.length ? { links } : {}), ...(strong ? { strong } : {}) };
}

/** Arbre des blocs d'une page (les sous-pages et sous-bases ne sont pas ouvertes ici). */
export async function loadBlockTree(client: NotionClient, blockId: string, depth = 0): Promise<BlockNode[]> {
  const out: BlockNode[] = [];
  for (const block of await client.children(blockId)) {
    if (block.in_trash) continue;
    const node: BlockNode = {
      id: block.id,
      type: block.type,
      text: blockText(block),
      checked: Boolean((block.to_do as { checked?: boolean } | undefined)?.checked),
      children: [],
      ...richParts(block),
    };
    if (block.has_children && !["child_page", "child_database"].includes(block.type) && depth < MAX_DEPTH) {
      node.children = await loadBlockTree(client, block.id, depth + 1);
    }
    out.push(node);
  }
  return out;
}

async function loadProject(
  client: NotionClient,
  id: string,
  title: string,
  options: { includeDone?: boolean },
  plan: ImportPlan,
): Promise<PlannedProject> {
  const content: PageContent = planPageContent(await loadBlockTree(client, id), options);
  plan.ignored += content.ignored;
  plan.skipped += content.skipped;
  // Une liste « Lore » dans une page de projet rejoint les objectifs.
  plan.loose.goals.push(...content.goals);
  const children: PlannedProject[] = [];
  for (const child of content.childPages) {
    const sub = await loadProject(client, child.id, child.title, options, plan);
    // Un seul niveau de sous-projet dans SYLAS : les sous-pages plus profondes remontent sous le projet de tête.
    children.push({ ...sub, children: [] }, ...sub.children);
  }
  return { externalId: id, title, tasks: content.tasks, children };
}

export async function buildImportPlan(
  client: NotionClient,
  sources: { sectionPages?: string[]; taskManagers?: string[]; taskDatabases?: string[] },
  options: { includeDone?: boolean } = {},
): Promise<ImportPlan> {
  const plan: ImportPlan = {
    loose: { tasks: [], goals: [] },
    projects: [],
    databaseTasks: [],
    databaseProjects: [],
    ignored: 0,
    skipped: 0,
  };

  for (const pageId of sources.sectionPages ?? []) {
    const content = planPageContent(await loadBlockTree(client, pageId), options);
    plan.loose.tasks.push(...content.tasks);
    plan.loose.goals.push(...content.goals);
    plan.ignored += content.ignored;
    plan.skipped += content.skipped;
  }

  for (const databaseId of sources.taskManagers ?? []) {
    for (const source of await client.dataSources(databaseId)) {
      for (const page of await client.queryDataSource(source.id)) {
        if (page.in_trash) continue;
        plan.projects.push(await loadProject(client, page.id, pageTitle(page), options, plan));
      }
    }
  }

  const projectTitles = new Map<string, string>();
  for (const databaseId of sources.taskDatabases ?? []) {
    for (const source of await client.dataSources(databaseId)) {
      for (const page of await client.queryDataSource(source.id)) {
        const task = planDatabaseTask(page);
        if (!task) continue;
        if (task.status === "done" && !options.includeDone) {
          plan.skipped++;
          continue;
        }
        plan.databaseTasks.push(task);
        for (const projectId of task.projectPageIds) {
          if (!projectTitles.has(projectId)) projectTitles.set(projectId, pageTitle(await client.page(projectId)));
        }
      }
    }
  }
  plan.databaseProjects = [...projectTitles.entries()].map(([externalId, title]) => ({ externalId, title }));
  return plan;
}

export type ImportCounts = { projects: number; tasks: number; goals: number; existing: number };

/** Résumé chiffré d'un plan, pour l'aperçu (--essai) et le contrôle avant écriture. */
export function summarizePlan(plan: ImportPlan): { projects: number; tasks: number; goals: number; ignored: number; skipped: number } {
  const projectCount = (list: PlannedProject[]): number => list.reduce((n, p) => n + 1 + projectCount(p.children), 0);
  const projectTasks = (list: PlannedProject[]): number => list.reduce((n, p) => n + countTasks(p.tasks) + projectTasks(p.children), 0);
  return {
    projects: projectCount(plan.projects) + plan.databaseProjects.length,
    tasks: countTasks(plan.loose.tasks) + projectTasks(plan.projects) + plan.databaseTasks.length,
    goals: plan.loose.goals.length,
    ignored: plan.ignored,
    skipped: plan.skipped,
  };
}

/** Contexte SYLAS dont le nom correspond au titre d'un projet Notion (« 🐅 Tigerstorm » → tigerstorm). */
function contextMatcher(contexts: { id: string; label: string }[]) {
  const key = (s: string) => foldText(s).replace(/[^a-z0-9]/g, "");
  return (title: string): string | null => {
    const k = key(title);
    if (!k) return null;
    return contexts.find((c) => key(c.id) === k || key(c.label) === k)?.id ?? null;
  };
}

export async function applyImportPlan(pool: Pool, plan: ImportPlan, actor: Actor = "owner"): Promise<ImportCounts> {
  const contexts = await listContexts(pool);
  const matchContext = contextMatcher(contexts);
  return withTransaction(pool, async (client) => {
    const known = new Map(
      (
        await client.query<{ external_id: string; id: string }>(
          `SELECT external_id, id FROM items WHERE source = $1 AND external_id IS NOT NULL`,
          [NOTION_SOURCE],
        )
      ).rows.map((r) => [r.external_id, r.id]),
    );
    const counts: ImportCounts = { projects: 0, tasks: 0, goals: 0, existing: 0 };

    const ensureProject = async (
      externalId: string,
      title: string,
      contextId: string | null,
      parentProjectId: string | null,
    ): Promise<string> => {
      const found = known.get(externalId);
      if (found) {
        counts.existing++;
        return found;
      }
      const project = await createProject(
        client,
        { title: title.slice(0, 200), contextId, parentProjectId, source: NOTION_SOURCE, externalId },
        actor,
      );
      known.set(externalId, project.id);
      counts.projects++;
      return project.id;
    };

    const createTree = async (
      task: PlannedTask,
      place: { projectId: string | null; parentTaskId: string | null; contextId?: string | null },
    ) => {
      let id = known.get(task.externalId);
      if (id) counts.existing++;
      else {
        const created = await createTask(
          client,
          {
            title: task.title,
            projectId: place.projectId,
            parentTaskId: place.parentTaskId,
            ...(place.contextId !== undefined ? { contextId: place.contextId } : {}),
            status: task.done ? "done" : task.status,
            importance: task.importance,
            heading: task.heading,
            source: NOTION_SOURCE,
            externalId: task.externalId,
          },
          actor,
        );
        id = created.id;
        known.set(task.externalId, id);
        counts.tasks++;
      }
      for (const sub of task.subtasks) await createTree(sub, { projectId: place.projectId, parentTaskId: id });
    };

    for (const task of plan.loose.tasks) await createTree(task, { projectId: null, parentTaskId: null, contextId: null });

    for (const goal of plan.loose.goals) {
      if (known.has(goal.externalId)) {
        counts.existing++;
        continue;
      }
      const item = await createItem(
        client,
        {
          kind: "goal",
          title: goal.title,
          source: NOTION_SOURCE,
          externalId: goal.externalId,
          metadata: { list: "lore", done: goal.done },
        },
        actor,
      );
      known.set(goal.externalId, item.id);
      counts.goals++;
    }

    const importProject = async (project: PlannedProject, parent: { id: string; contextId: string | null } | null) => {
      const contextId = parent ? parent.contextId : matchContext(project.title);
      const id = await ensureProject(project.externalId, project.title, contextId, parent?.id ?? null);
      for (const task of project.tasks) await createTree(task, { projectId: id, parentTaskId: null });
      for (const child of project.children) await importProject(child, { id, contextId });
    };
    for (const project of plan.projects) await importProject(project, null);

    const databaseProjectIds = new Map<string, string>();
    for (const p of plan.databaseProjects)
      databaseProjectIds.set(p.externalId, await ensureProject(p.externalId, p.title, matchContext(p.title), null));
    for (const task of plan.databaseTasks) {
      if (known.has(task.externalId)) {
        counts.existing++;
        continue;
      }
      const projectId = task.projectPageIds.map((id) => databaseProjectIds.get(id)).find(Boolean) ?? null;
      const created = await createTask(
        client,
        {
          title: task.title,
          projectId,
          status: task.status,
          importance: task.importance,
          dueOn: task.dueOn,
          dueTime: task.dueTime,
          source: NOTION_SOURCE,
          externalId: task.externalId,
        },
        actor,
      );
      known.set(task.externalId, created.id);
      counts.tasks++;
    }

    await recordImport(client, counts, plan, actor);
    return counts;
  });
}

async function recordImport(client: PoolClient, counts: ImportCounts, plan: ImportPlan, actor: Actor) {
  await emitEvent(client, {
    type: "import.notion_completed",
    actor,
    payload: { projects: counts.projects, tasks: counts.tasks, goals: counts.goals, skipped: counts.existing + plan.skipped },
  });
  await audit(client, { actor, action: "imports.notion_applied", details: { ...counts, ignored: plan.ignored, skipped: plan.skipped } });
}
