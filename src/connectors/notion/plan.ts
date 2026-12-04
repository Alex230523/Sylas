import { foldText } from "../../domains/tasks/quick-add";
import { localDate, localTime } from "../../lib/time";
import { plainText, type NotionPage } from "./client";

/**
 * Traduction PURE du contenu Notion d'Alex en « plan d'import » (aucun accès
 * réseau ni base : testé avec des exemples fictifs dans tests/unit/notion-plan.test.ts).
 *
 * Ce qui est reconnu dans une page :
 * - les cases à cocher (to-do) deviennent des tâches ; une case cochée est
 *   ignorée (sauf --inclure-faites) ; une case vide est ignorée ;
 * - une case dans une case devient une sous-tâche ;
 * - les titres de section donnent le sens :
 *     « Urgent » → importance haute ;
 *     « To Do later », « Later », « Plus tard » → « un jour peut-être » ;
 *     « Lore » → liste d'objectifs (bucket list, module Hall of Fame) ;
 *     « À faire », « To do » → tâche normale ;
 *     tout autre titre (« Quotidien », « Subside »…) → rubrique de la tâche ;
 * - un titre placé dans un encadré (callout) vaut pour la suite de sa
 *   colonne ; chaque colonne a ses propres sections ;
 * - les sous-pages deviennent des sous-projets ;
 * - le reste (puces, paragraphes, images) n'est pas importé : il est compté
 *   pour qu'Alex sache ce qui reste dans Notion.
 */
export type BlockNode = {
  id: string;
  type: string;
  text: string;
  checked: boolean;
  children: BlockNode[];
  /** Liens du texte (texte affiché + adresse), lus pour le catalogue du Homestead (lot 11). */
  links?: { text: string; href: string }[];
  /** Le premier passage en gras (souvent le nom d'un produit). */
  strong?: string;
};

export type Section = { kind: "urgent" | "later" | "lore" | "todo" | "heading"; label: string } | null;

export type PlannedTask = {
  externalId: string;
  title: string;
  done: boolean;
  importance: 2 | 3;
  status: "todo" | "someday";
  heading: string | null;
  subtasks: PlannedTask[];
};

export type PlannedGoal = { externalId: string; title: string; done: boolean };

export type PageContent = {
  tasks: PlannedTask[];
  goals: PlannedGoal[];
  childPages: { id: string; title: string }[];
  /** Puces et paragraphes non importés (ils restent dans Notion). */
  ignored: number;
  /** Cases vides ou cochées non importées. */
  skipped: number;
};

const HEADINGS = new Set(["heading_1", "heading_2", "heading_3"]);
/** Blocs qui contiennent d'autres blocs et dont un titre intérieur vaut pour la suite. */
const PASS_THROUGH = new Set(["callout", "quote", "toggle", "synced_block", "template"]);

export function classifyHeading(text: string): Section {
  const key = foldText(text)
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!key) return null;
  if (/^urgent/.test(key)) return { kind: "urgent", label: text.trim() };
  if (/^(to do later|todo later|later|plus tard|a faire plus tard)$/.test(key)) return { kind: "later", label: text.trim() };
  if (key === "lore" || key === "bucket list") return { kind: "lore", label: text.trim() };
  if (/^(a faire|to do|todo|to-do)$/.test(key)) return { kind: "todo", label: text.trim() };
  return { kind: "heading", label: text.trim().slice(0, 100) };
}

function isMeaningful(block: BlockNode): boolean {
  return ["bulleted_list_item", "numbered_list_item", "paragraph"].includes(block.type) && block.text.length > 0;
}

export function planPageContent(blocks: BlockNode[], options: { includeDone?: boolean } = {}): PageContent {
  const content: PageContent = { tasks: [], goals: [], childPages: [], ignored: 0, skipped: 0 };

  const toTask = (block: BlockNode, section: Section): PlannedTask | null => {
    if (!block.text || (block.checked && !options.includeDone)) {
      content.skipped += 1 + countTodos(block.children);
      return null;
    }
    const subtasks: PlannedTask[] = [];
    for (const child of block.children) {
      if (child.type === "to_do") {
        const sub = toTask(child, section);
        if (sub) subtasks.push(sub);
      } else if (isMeaningful(child)) content.ignored++;
    }
    return {
      externalId: block.id,
      title: block.text.slice(0, 500),
      done: block.checked,
      importance: section?.kind === "urgent" ? 3 : 2,
      status: section?.kind === "later" ? "someday" : "todo",
      heading: section?.kind === "heading" ? section.label : null,
      subtasks,
    };
  };

  const walk = (blocks: BlockNode[], start: Section): Section => {
    let section = start;
    for (const block of blocks) {
      if (HEADINGS.has(block.type)) {
        section = classifyHeading(block.text);
        // Titre dépliable : son contenu suit la section qu'il ouvre.
        if (block.children.length) walk(block.children, section);
      } else if (block.type === "to_do") {
        if (section?.kind === "lore") {
          if (!block.text || (block.checked && !options.includeDone)) content.skipped++;
          else content.goals.push({ externalId: block.id, title: block.text.slice(0, 500), done: block.checked });
          content.skipped += countTodos(block.children);
        } else {
          const task = toTask(block, section);
          if (task) content.tasks.push(task);
        }
      } else if (block.type === "column_list") {
        // Chaque colonne repart de la section courante, sans influencer ses voisines.
        for (const column of block.children) walk(column.children, section);
      } else if (block.type === "column") {
        walk(block.children, section);
      } else if (PASS_THROUGH.has(block.type)) {
        // Un encadré qui porte lui-même le nom d'une section connue (« Urgent ») l'ouvre aussi.
        const own = block.type === "callout" && block.text ? classifyHeading(block.text) : null;
        if (own && own.kind !== "heading") section = own;
        section = walk(block.children, section);
      } else if (block.type === "child_page") {
        content.childPages.push({ id: block.id, title: block.text || "Sans titre" });
      } else if (isMeaningful(block)) {
        content.ignored++;
      }
    }
    return section;
  };

  walk(blocks, null);
  return content;
}

function countTodos(blocks: BlockNode[]): number {
  return blocks.reduce((n, b) => n + (b.type === "to_do" ? 1 + countTodos(b.children) : 0), 0);
}

/** Nombre total de tâches d'une liste (sous-tâches comprises). */
export function countTasks(tasks: PlannedTask[]): number {
  return tasks.reduce((n, t) => n + 1 + countTasks(t.subtasks), 0);
}

// ── Base de tâches structurée (« Tasks Manager » : Status, Priority, Due Date, Project) ──

export type PlannedDatabaseTask = {
  externalId: string;
  title: string;
  status: "inbox" | "todo" | "in_progress" | "done";
  importance: 1 | 2 | 3;
  dueOn: string | null;
  dueTime: string | null;
  projectPageIds: string[];
};

type Property = NotionPage["properties"][string];

/** Propriété d'un type donné, de préférence celle dont le nom évoque un des mots (noms avec espaces finaux tolérés). */
function property(page: NotionPage, type: string, hints: string[] = []): Property | undefined {
  const entries = Object.entries(page.properties).filter(([, p]) => p.type === type);
  const hinted = entries.find(([name]) => hints.some((h) => foldText(name).includes(h)));
  return (hinted ?? (hints.length ? undefined : entries[0]))?.[1];
}

function statusOf(name: string | undefined, complete: boolean): PlannedDatabaseTask["status"] {
  if (complete) return "done";
  const key = foldText(name ?? "");
  if (/(complet|done|termin|fait)/.test(key)) return "done";
  if (/(progress|en cours)/.test(key)) return "in_progress";
  if (/inbox|a trier/.test(key)) return "inbox";
  return "todo";
}

export function planDatabaseTask(page: NotionPage): PlannedDatabaseTask | null {
  const titleProp = property(page, "title");
  const title = plainText(titleProp?.title);
  if (!title || page.in_trash) return null;
  const status = property(page, "status") as { status?: { name?: string } | null } | undefined;
  const complete = property(page, "checkbox", ["complet", "done", "fait"]) as { checkbox?: boolean } | undefined;
  const priority = property(page, "select", ["prior"]) as { select?: { name?: string } | null } | undefined;
  const due = (property(page, "date", ["due", "echeance", "deadline"]) ?? property(page, "date")) as
    { date?: { start?: string } | null } | undefined;
  const relation = property(page, "relation", ["project", "projet"]) as { relation?: { id: string }[] } | undefined;

  const priorityKey = foldText(priority?.select?.name ?? "");
  const importance: 1 | 2 | 3 = /(high|haute|urgent)/.test(priorityKey) ? 3 : /(low|basse)/.test(priorityKey) ? 1 : 2;

  let dueOn: string | null = null;
  let dueTime: string | null = null;
  const start = due?.date?.start;
  if (start) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(start)) dueOn = start;
    else {
      const instant = new Date(start);
      if (!Number.isNaN(instant.getTime())) {
        dueOn = localDate(instant);
        dueTime = localTime(instant);
      }
    }
  }
  return {
    externalId: page.id,
    title: title.slice(0, 500),
    status: statusOf(status?.status?.name, Boolean(complete?.checkbox)),
    importance,
    dueOn,
    dueTime,
    projectPageIds: (relation?.relation ?? []).map((r) => r.id),
  };
}

/** Titre d'une page Notion (propriété de type « title »). */
export function pageTitle(page: NotionPage): string {
  return plainText(Object.values(page.properties).find((p) => p.type === "title")?.title) || "Sans titre";
}
