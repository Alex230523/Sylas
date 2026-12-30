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
 * Lot 5 : le Habits Tracker (habitudes et jours cochés), seul ou avec le reste :
 *
 *   NOTION_TOKEN_FILE=… npm run import:notion -- --habitudes <id de la base « Habit Tracker »> [--appliquer]
 *
 * Lot 7 : notes, citations et Homestead (une option par base, toutes facultatives) :
 *
 *   NOTION_TOKEN_FILE=… npm run import:notion -- \
 *     --notes <base « Notes »> --ressources <base « Resources »> --citations <base « Citations »> \
 *     --espaces <base « Rooms - Homestead »> --elements <base « Catégories élément »> \
 *     --plantes <base « Plantes et arbre »> [--appliquer] [--details]
 *
 * Lot 8 : bibliothèque et wishlist :
 *
 *   NOTION_TOKEN_FILE=… npm run import:notion -- --bibliotheque <base « Library »> --wishlist <base « My wishlist »> [--appliquer]
 *
 * Lot 16 (suite) : la Travel Bucket List (base « Destinations ») dans la bucket list :
 *
 *   NOTION_TOKEN_FILE=… npm run import:notion -- --bucket-list <base « Destinations »> [--appliquer]
 *
 * Lot 11 : le reste du Homestead (catalogue de la page, équipements, lieux), après le lot 7
 * (les équipements se rattachent aux éléments déjà importés) :
 *
 *   NOTION_TOKEN_FILE=… npm run import:notion -- --catalogue <page « Projet Homestead »> \
 *     --equipements <base « Éléments - Homestead »> --lieux <base « Recherche d'endroit - Homestead »> [--appliquer] [--details]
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
import { applyHabitsPlan, buildHabitsPlan } from "../src/connectors/notion/habits";
import { countTasks, type PlannedTask } from "../src/connectors/notion/plan";
import { applyKnowledgePlan, buildKnowledgePlan, type KnowledgeSources } from "../src/connectors/notion/knowledge";
import { applyInventoryPlan, buildInventoryPlan, type InventorySources } from "../src/connectors/notion/inventory";
import { applyFindsPlan, buildFindsPlan, type FindsSources } from "../src/connectors/notion/homestead-finds";
import { applyBucketPlan, buildBucketPlan } from "../src/connectors/notion/bucket";
import { BUCKET_STATUS, bucketTags } from "../src/domains/halloffame/bucket-format";
import { FIND_KINDS, FIND_THEMES } from "../src/domains/homestead/finds-format";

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
      habitudes: { type: "string", multiple: true },
      notes: { type: "string", multiple: true },
      ressources: { type: "string", multiple: true },
      citations: { type: "string", multiple: true },
      espaces: { type: "string", multiple: true },
      elements: { type: "string", multiple: true },
      plantes: { type: "string", multiple: true },
      bibliotheque: { type: "string", multiple: true },
      wishlist: { type: "string", multiple: true },
      catalogue: { type: "string", multiple: true },
      equipements: { type: "string", multiple: true },
      lieux: { type: "string", multiple: true },
      "bucket-list": { type: "string", multiple: true },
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
  const habitDatabases = (values.habitudes ?? []).map(notionId);
  const knowledge: KnowledgeSources = {
    notes: (values.notes ?? []).map(notionId),
    resources: (values.ressources ?? []).map(notionId),
    quotes: (values.citations ?? []).map(notionId),
    rooms: (values.espaces ?? []).map(notionId),
    elements: (values.elements ?? []).map(notionId),
    plants: (values.plantes ?? []).map(notionId),
  };
  const knowledgeWanted = Object.values(knowledge).some((ids) => ids.length > 0);
  const inventory: InventorySources = {
    library: (values.bibliotheque ?? []).map(notionId),
    wishlist: (values.wishlist ?? []).map(notionId),
  };
  const inventoryWanted = inventory.library.length > 0 || inventory.wishlist.length > 0;
  const finds: FindsSources = {
    catalogue: (values.catalogue ?? []).map(notionId),
    equipments: (values.equipements ?? []).map(notionId),
    places: (values.lieux ?? []).map(notionId),
  };
  const findsWanted = Object.values(finds).some((ids) => ids.length > 0);
  const bucketDatabases = (values["bucket-list"] ?? []).map(notionId);
  const tasksWanted = Boolean(sources.sectionPages.length || sources.taskManagers.length || sources.taskDatabases.length);
  if (!tasksWanted && !habitDatabases.length && !knowledgeWanted && !inventoryWanted && !findsWanted && !bucketDatabases.length) {
    console.error(
      "Rien à importer : indique au moins --page, --task-manager, --base-taches, --habitudes, --notes, --ressources, --citations, --espaces, --elements, --plantes, --bibliotheque, --wishlist, --catalogue, --equipements, --lieux ou --bucket-list (voir docs/runbooks/importer-depuis-notion.md).",
    );
    process.exit(2);
  }
  const token = readSetting(process.env, "NOTION_TOKEN");
  if (!token) {
    console.error("NOTION_TOKEN (ou NOTION_TOKEN_FILE) manque : secret de l'intégration Notion en lecture seule.");
    process.exit(2);
  }

  const notion = new NotionClient(token);
  if (habitDatabases.length) await importHabits(notion, habitDatabases, values.appliquer, values.details);
  if (knowledgeWanted) await importKnowledge(notion, knowledge, values.appliquer, values.details);
  if (inventoryWanted) await importInventory(notion, inventory, values.appliquer, values.details);
  if (findsWanted) await importFinds(notion, finds, values.appliquer, values.details);
  if (bucketDatabases.length) await importBucket(notion, bucketDatabases, values.appliquer, values.details);
  if (!tasksWanted) return;

  console.log("Lecture de Notion (lecture seule)…");
  const plan = await buildImportPlan(notion, sources, { includeDone: values["inclure-faites"] });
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

/** Habits Tracker : une habitude par case à cocher, une coche par jour coché (lot 5). */
async function importHabits(notion: NotionClient, databases: string[], apply: boolean, details: boolean) {
  console.log("Lecture du Habits Tracker (lecture seule)…");
  const plans = [];
  for (const database of databases) plans.push(await buildHabitsPlan(notion, database));
  const habits = plans.flatMap((p) => p.habits);
  const pages = plans.reduce((n, p) => n + p.pages, 0);
  const undated = plans.reduce((n, p) => n + p.undated, 0);
  const checks = habits.reduce((n, h) => n + h.days.length, 0);
  console.log(
    `Trouvé : ${habits.length} habitude(s), ${checks} jour(s) coché(s) sur ${pages} page(s) ; ${undated} page(s) sans date ignorée(s).`,
  );
  if (details)
    for (const habit of habits)
      console.log(`  ✓ ${habit.name} — ${habit.days.length} jour(s), du ${habit.days[0] ?? "—"} au ${habit.days.at(-1) ?? "—"}`);
  if (!apply) {
    console.log("Essai terminé pour les habitudes : rien n'a été écrit. Relance avec --appliquer pour importer.");
    return;
  }
  const pool = createPool({ connectionString: databaseUrl(), applicationName: "sylas-import-notion", max: 2 });
  try {
    let created = 0;
    let existing = 0;
    let added = 0;
    for (const plan of plans) {
      const counts = await applyHabitsPlan(pool, plan, "owner");
      created += counts.habitsCreated;
      existing += counts.habitsExisting;
      added += counts.checks;
    }
    console.log(`Habitudes importées : ${created} créée(s), ${existing} déjà présente(s) ; ${added} coche(s) ajoutée(s).`);
  } finally {
    await pool.end();
  }
}

/** Catalogue, équipements et lieux du Homestead (lot 11). */
async function importFinds(notion: NotionClient, sources: FindsSources, apply: boolean, details: boolean) {
  console.log("Lecture du catalogue, des équipements et des lieux du Homestead (lecture seule)…");
  const plan = await buildFindsPlan(notion, sources);
  const byKind = (kind: keyof typeof FIND_KINDS) => plan.finds.filter((f) => f.kind === kind).length;
  console.log(
    `Trouvé : ${byKind("product")} équipement(s), ${byKind("idea")} idée(s), ${byKind("resource")} lien(s) utile(s), ` +
      `${plan.places.length} lieu(x), ${plan.notes.length} note(s). ${plan.duplicates} doublon(s) fusionné(s) ; ` +
      `${plan.ignored} bloc(s) sans équivalent (images, fichiers) restent dans Notion.`,
  );
  if (plan.unknown.length) {
    console.log("Valeurs que SYLAS ne connaît pas (laissées vides ou rangées dans « Autres ») :");
    for (const value of plan.unknown) console.log(`  ? ${value}`);
  }
  if (details) {
    for (const find of plan.finds) {
      const theme = find.theme ? FIND_THEMES[find.theme].label : "sans thème";
      console.log(
        `  ${find.kind === "product" ? "◆" : find.kind === "idea" ? "✦" : "↗"} ${find.title} — ${theme}${find.shelf ? ` › ${find.shelf}` : ""}`,
      );
    }
    for (const place of plan.places) console.log(`  ⌂ ${place.title}${place.country ? ` (${place.country})` : ""}`);
    for (const note of plan.notes) console.log(`  ✎ ${note.title}`);
  }
  if (!apply) {
    console.log("Essai terminé pour le catalogue du Homestead : rien n'a été écrit. Relance avec --appliquer pour importer.");
    return;
  }
  const pool = createPool({ connectionString: databaseUrl(), applicationName: "sylas-import-notion", max: 2 });
  try {
    const counts = await applyFindsPlan(pool, plan, "owner");
    console.log(
      `Import terminé : ${counts.finds} trouvaille(s), ${counts.places} lieu(x), ${counts.notes} note(s) créés ; ` +
        `${counts.existing} déjà présent(s), laissé(s) tels quels. Les images des liens arrivent dans l'heure qui suit (règle « Trouvailles du Homestead », 25 liens toutes les 10 minutes).`,
    );
  } finally {
    await pool.end();
  }
}

/** Notes, citations et Homestead (lot 7). */
async function importKnowledge(notion: NotionClient, sources: KnowledgeSources, apply: boolean, details: boolean) {
  console.log("Lecture des notes, citations et du Homestead (lecture seule)…");
  const plan = await buildKnowledgePlan(notion, sources);
  console.log(
    `Trouvé : ${plan.notes.length} note(s), ${plan.quotes.length} citation(s), ${plan.spaces.length} espace(s), ` +
      `${plan.elements.length} élément(s), ${plan.plants.length} plante(s). ` +
      `${plan.ignoredBlocks} bloc(s) sans équivalent (images, fichiers, sous-pages) restent dans Notion.`,
  );
  if (plan.unknown.length) {
    console.log("Valeurs que SYLAS ne connaît pas (laissées vides, à compléter à la main) :");
    for (const value of plan.unknown) console.log(`  ? ${value}`);
  }
  if (details) {
    for (const note of plan.notes)
      console.log(`  ✎ ${note.title}${note.category ? ` (${note.category})` : ""}${note.pinned ? " · épinglée" : ""}`);
    for (const space of plan.spaces) console.log(`  ▣ ${space.name} — phase ${space.phase}, ${space.zones.join(", ") || "sans zone"}`);
    for (const element of plan.elements) console.log(`  ◆ ${element.name} — ${element.spaces.length} espace(s)`);
    for (const plant of plan.plants) console.log(`  ✿ ${plant.name}`);
    console.log(`  « » ${plan.quotes.length} citation(s)`);
  }
  if (!apply) {
    console.log("Essai terminé pour les notes et le Homestead : rien n'a été écrit. Relance avec --appliquer pour importer.");
    return;
  }
  const pool = createPool({ connectionString: databaseUrl(), applicationName: "sylas-import-notion", max: 2 });
  try {
    const counts = await applyKnowledgePlan(pool, plan, "owner");
    console.log(
      `Import terminé : ${counts.notes} note(s), ${counts.quotes} citation(s), ${counts.spaces} espace(s), ` +
        `${counts.elements} élément(s), ${counts.plants} plante(s) créés ; ${counts.existing} déjà présent(s), laissé(s) tels quels.`,
    );
  } finally {
    await pool.end();
  }
}

/** Bibliothèque et wishlist (lot 8). */
async function importInventory(notion: NotionClient, sources: InventorySources, apply: boolean, details: boolean) {
  console.log("Lecture de la bibliothèque et de la wishlist (lecture seule)…");
  const plan = await buildInventoryPlan(notion, sources);
  console.log(`Trouvé : ${plan.books.length} livre(s), ${plan.wishes.length} envie(s). Les images de Notion ne sont pas reprises.`);
  if (plan.unknown.length) {
    console.log("Valeurs que SYLAS ne connaît pas (remplacées par la valeur par défaut) :");
    for (const value of plan.unknown) console.log(`  ? ${value}`);
  }
  if (details) {
    for (const book of plan.books)
      console.log(`  📖 ${book.title}${book.authors.length ? ` — ${book.authors.join(", ")}` : ""} (${book.status})`);
    for (const wish of plan.wishes) console.log(`  ✦ ${wish.name} (${wish.priority})`);
  }
  if (!apply) {
    console.log("Essai terminé pour la bibliothèque et la wishlist : rien n'a été écrit. Relance avec --appliquer pour importer.");
    return;
  }
  const pool = createPool({ connectionString: databaseUrl(), applicationName: "sylas-import-notion", max: 2 });
  try {
    const counts = await applyInventoryPlan(pool, plan, "owner");
    console.log(
      `Import terminé : ${counts.books} livre(s), ${counts.wishes} envie(s) créés ; ${counts.existing} déjà présent(s)${counts.refreshed ? `, dont ${counts.refreshed} envie(s) remise(s) au format de Notion (priorité, catégories)` : ", laissé(s) tels quels"}.`,
    );
  } finally {
    await pool.end();
  }
}

/** Travel Bucket List : une destination = une ligne de la bucket list, avec ses détails (lot 16, suite). */
async function importBucket(notion: NotionClient, databases: string[], apply: boolean, details: boolean) {
  console.log("Lecture de la Travel Bucket List (lecture seule)…");
  const plan = await buildBucketPlan(notion, databases);
  const visited = plan.destinations.filter((d) => d.details.status === "done").length;
  console.log(`Trouvé : ${plan.destinations.length} destination(s), dont ${visited} déjà vécue(s) (arriveront cochées).`);
  if (plan.unknown.length) {
    console.log("Valeurs que SYLAS ne connaît pas (laissées de côté) :");
    for (const value of plan.unknown) console.log(`  ? ${value}`);
  }
  if (details)
    for (const d of plan.destinations)
      console.log(
        `  ✈ ${d.title} — ${BUCKET_STATUS[d.details.status]}${d.details.favorite ? " ★" : ""} · ${bucketTags(d.details).join(", ")}`,
      );
  if (!apply) {
    console.log("Essai terminé pour la bucket list : rien n'a été écrit. Relance avec --appliquer pour importer.");
    return;
  }
  const pool = createPool({ connectionString: databaseUrl(), applicationName: "sylas-import-notion", max: 2 });
  try {
    const counts = await applyBucketPlan(pool, plan, "owner");
    console.log(
      `Import terminé : ${counts.destinations} destination(s) créée(s) ; ${counts.existing} déjà présente(s), laissée(s) telles quelles.`,
    );
  } finally {
    await pool.end();
  }
}

main().catch((error: unknown) => {
  console.error(`Import interrompu : ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});
