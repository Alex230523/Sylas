/**
 * npm run import:notion — importe les tâches de Notion dans SYLAS (lot 1).
 *
 * LECTURE SEULE côté Notion ; rejouable côté SYLAS (rien n'est importé deux
 * fois, rien de ce qu'Alex a changé dans SYLAS n'est écrasé).
 * Pas à pas : docs/runbooks/importer-depuis-notion.md.
 *
 *   NOTION_TOKEN_FILE=… npm run import:notion -- \
 *     --page <id de la page « Second Brain »> \
 *     --task-manager <id de la base « Task Manager »> \
 *     --base-taches <id de la base « Tasks Manager »> \
 *     [--appliquer] [--inclure-faites] [--details]
 *
 * Sans --appliquer, c'est un ESSAI : le script montre ce qu'il importerait,
 * sans rien écrire. Les identifiants sont les 32 caractères à la fin du lien
 * Notion (« Copier le lien »).
 */
import { parseArgs } from "node:util";
import { createPool } from "../src/lib/db";
import { databaseUrl, readSetting } from "../src/lib/env";
import { NotionClient } from "../src/connectors/notion/client";
import { applyImportPlan, buildImportPlan, summarizePlan, type PlannedProject } from "../src/connectors/notion/importer";
import { countTasks, type PlannedTask } from "../src/connectors/notion/plan";

const ID = /([0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12})(?:[?#].*)?$/i;

/** Accepte un identifiant nu ou un lien Notion complet. */
function notionId(value: string): string {
  const match = ID.exec(value.trim());
  if (!match) throw new Error(`identifiant Notion illisible : « ${value} » (attendu : 32 caractères hexadécimaux ou un lien Notion)`);
  return match[1]!.replaceAll("-", "").toLowerCase();
}

function printTasks(tasks: PlannedTask[], indent: string) {
  for (const task of tasks) {
    const flags = [
      task.importance === 3 ? "urgent" : "",
      task.status === "someday" ? "un jour" : "",
      task.heading ? `rubrique « ${task.heading} »` : "",
      task.done ? "faite" : "",
    ]
      .filter(Boolean)
      .join(", ");
    console.log(`${indent}☐ ${task.title}${flags ? `  (${flags})` : ""}`);
    printTasks(task.subtasks, `${indent}   `);
  }
}

function printProject(project: PlannedProject, indent: string) {
  console.log(`${indent}▸ ${project.title} — ${countTasks(project.tasks)} tâche(s)`);
  printTasks(project.tasks, `${indent}   `);
  for (const child of project.children) printProject(child, `${indent}   `);
}

async function main() {
  const { values } = parseArgs({
    options: {
      page: { type: "string", multiple: true },
      "task-manager": { type: "string", multiple: true },
      "base-taches": { type: "string", multiple: true },
      appliquer: { type: "boolean", default: false },
      "inclure-faites": { type: "boolean", default: false },
      details: { type: "boolean", default: false },
    },
  });
  const sources = {
    sectionPages: (values.page ?? []).map(notionId),
    taskManagers: (values["task-manager"] ?? []).map(notionId),
    taskDatabases: (values["base-taches"] ?? []).map(notionId),
  };
  if (!sources.sectionPages.length && !sources.taskManagers.length && !sources.taskDatabases.length) {
    console.error(
      "Rien à importer : indique au moins --page, --task-manager ou --base-taches (voir docs/runbooks/importer-depuis-notion.md).",
    );
    process.exit(2);
  }
  const token = readSetting(process.env, "NOTION_TOKEN");
  if (!token) {
    console.error("NOTION_TOKEN (ou NOTION_TOKEN_FILE) manque : secret de l'intégration Notion en lecture seule.");
    process.exit(2);
  }

  console.log("Lecture de Notion (lecture seule)…");
  const plan = await buildImportPlan(new NotionClient(token), sources, { includeDone: values["inclure-faites"] });
  const summary = summarizePlan(plan);
  console.log(
    `Trouvé : ${summary.projects} projet(s), ${summary.tasks} tâche(s), ${summary.goals} objectif(s) « Lore ».` +
      ` Non importé : ${summary.skipped} case(s) vide(s) ou cochée(s), ${summary.ignored} puce(s) ou paragraphe(s) (ils restent dans Notion).`,
  );
  if (values.details) {
    printTasks(plan.loose.tasks, "  ");
    for (const goal of plan.loose.goals) console.log(`  ★ ${goal.title}`);
    for (const project of plan.projects) printProject(project, "  ");
    for (const task of plan.databaseTasks) console.log(`  ☐ ${task.title} (base de tâches${task.dueOn ? `, échéance ${task.dueOn}` : ""})`);
  }
  if (!values.appliquer) {
    console.log("Essai terminé : rien n'a été écrit. Relance avec --appliquer pour importer.");
    return;
  }

  const pool = createPool({ connectionString: databaseUrl(), applicationName: "sylas-import-notion", max: 2 });
  try {
    const counts = await applyImportPlan(pool, plan, "owner");
    console.log(
      `Import terminé : ${counts.projects} projet(s), ${counts.tasks} tâche(s), ${counts.goals} objectif(s) créés ; ${counts.existing} déjà présent(s), laissé(s) tels quels.`,
    );
  } finally {
    await pool.end();
  }
}

main().catch((error: unknown) => {
  console.error(`Import interrompu : ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});
