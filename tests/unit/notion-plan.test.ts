import { describe, expect, it } from "vitest";
import { classifyHeading, countTasks, planDatabaseTask, planPageContent, type BlockNode } from "@/connectors/notion/plan";
import type { NotionPage } from "@/connectors/notion/client";

/**
 * Traduction du contenu Notion en plan d'import (exemples FICTIFS, construits
 * comme la structure des pages d'Alex : colonnes, encadrés, sections).
 */
let next = 0;
function block(type: string, text = "", children: BlockNode[] = [], checked = false): BlockNode {
  next++;
  return { id: `bloc-${next}`, type, text, checked, children };
}
const todo = (text: string, children: BlockNode[] = [], checked = false) => block("to_do", text, children, checked);
const heading = (text: string) => block("heading_2", text);
const callout = (...children: BlockNode[]) => block("callout", "", children);
const column = (...children: BlockNode[]) => block("column", "", children);

describe("sections", () => {
  it("reconnaît Urgent, Later, Lore et À faire, sans accents ni casse", () => {
    expect(classifyHeading("Urgent")?.kind).toBe("urgent");
    expect(classifyHeading("To Do later")?.kind).toBe("later");
    expect(classifyHeading("TO DO LATER")?.kind).toBe("later");
    expect(classifyHeading("Lore")?.kind).toBe("lore");
    expect(classifyHeading("Á Faire")?.kind).toBe("todo");
    expect(classifyHeading("Quotidien")).toEqual({ kind: "heading", label: "Quotidien" });
  });
});

describe("page à colonnes (Urgent / To Do later / Lore)", () => {
  const page = [
    block("paragraph", "Citation du jour"),
    block("column_list", "", [
      column(
        callout(heading("Urgent")),
        todo("Organiser la sortie"),
        todo(""),
        todo("Déjà fait", [], true),
        block("divider"),
        block("bulleted_list_item", "Une note"),
      ),
      column(callout(heading("To Do later")), todo("Apprendre le code de la route")),
      column(callout(heading("Lore")), todo("Faire un stand-up"), todo("Voyage au Japon")),
    ]),
    todo("Tâche hors colonnes"),
  ];

  it("range chaque colonne selon sa propre section", () => {
    const content = planPageContent(page);
    expect(content.tasks.map((t) => [t.title, t.importance, t.status])).toEqual([
      ["Organiser la sortie", 3, "todo"],
      ["Apprendre le code de la route", 2, "someday"],
      ["Tâche hors colonnes", 2, "todo"],
    ]);
    expect(content.goals.map((g) => g.title)).toEqual(["Faire un stand-up", "Voyage au Japon"]);
    expect(content.skipped).toBe(2);
    expect(content.ignored).toBe(2);
  });

  it("importe aussi les cases cochées si demandé", () => {
    const content = planPageContent(page, { includeDone: true });
    expect(content.tasks.find((t) => t.title === "Déjà fait")?.done).toBe(true);
  });
});

describe("page de projet (Task Manager)", () => {
  it("garde les rubriques, les sous-tâches et les sous-pages", () => {
    const content = planPageContent([
      block("heading_1", "To do"),
      block("heading_3", "Quotidien"),
      todo("Faire les comptes", [todo("Relevés bancaires"), todo("Factures", [todo("Classer")])]),
      block("heading_3", "Later"),
      todo("Refaire le site"),
      block("child_page", "Chariot de transport"),
    ]);
    expect(content.tasks[0]).toMatchObject({ title: "Faire les comptes", heading: "Quotidien", status: "todo" });
    expect(content.tasks[0]!.subtasks.map((s) => s.title)).toEqual(["Relevés bancaires", "Factures"]);
    expect(countTasks(content.tasks)).toBe(5);
    expect(content.tasks[1]).toMatchObject({ title: "Refaire le site", status: "someday", heading: null });
    expect(content.childPages).toEqual([{ id: expect.any(String), title: "Chariot de transport" }]);
  });
});

describe("base de tâches structurée", () => {
  const page = (properties: NotionPage["properties"]): NotionPage => ({ id: "page-1", properties });
  it("lit les propriétés par leur type, même avec des espaces dans les noms", () => {
    const task = planDatabaseTask(
      page({
        Name: { type: "title", title: [{ plain_text: "Envoyer le dossier" }] },
        Status: { type: "status", status: { name: "In progress" } },
        "Priority ": { type: "select", select: { name: "High Priority" } },
        "Due Date ": { type: "date", date: { start: "2026-11-20T14:00:00.000+01:00" } },
        "Complete ": { type: "checkbox", checkbox: false },
        "Project ": { type: "relation", relation: [{ id: "projet-9" }] },
      }),
    );
    expect(task).toEqual({
      externalId: "page-1",
      title: "Envoyer le dossier",
      status: "in_progress",
      importance: 3,
      dueOn: "2026-11-20",
      dueTime: "14:00",
      projectPageIds: ["projet-9"],
    });
  });

  it("considère une case « Complete » cochée comme faite, et ignore une page sans titre", () => {
    expect(
      planDatabaseTask(
        page({
          Name: { type: "title", title: [{ plain_text: "Ranger" }] },
          "Complete ": { type: "checkbox", checkbox: true },
          "Due Date ": { type: "date", date: { start: "2026-12-01" } },
        }),
      ),
    ).toMatchObject({ status: "done", dueOn: "2026-12-01", dueTime: null, importance: 2 });
    expect(planDatabaseTask(page({ Name: { type: "title", title: [] } }))).toBeNull();
  });
});
