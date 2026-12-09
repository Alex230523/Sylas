import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createItem } from "@/lib/items/items";
import { noteGraph } from "@/domains/notes/graph";
import { createNote, removeNote, updateNote } from "@/domains/notes/notes";
import { createTestDatabase, type TestDatabase } from "../support/database";

/** Graphe des notes (ADR 0041) contre une vraie base : notes, mentions, éléments mentionnés. Données fictives. */
let db: TestDatabase;

beforeAll(async () => {
  db = await createTestDatabase("note_graph");
});

afterAll(async () => {
  await db?.drop();
});

const mention = (item: { id: string; title: string }) => ({ type: "mention", attrs: { id: item.id, label: item.title } });
const body = (...content: object[]) => ({
  type: "doc",
  content: [{ type: "paragraph", content: [{ type: "text", text: "Voir " }, ...content] }],
});

describe("graphe des notes", () => {
  it("relie les notes et les éléments qu'elles mentionnent, sans les modèles ni les notes retirées", async () => {
    const task = await createItem(db.pool, { kind: "task", title: "Tâche fictive", contextId: "perso" }, "owner");
    const health = await createItem(db.pool, { kind: "health_record", title: "Bilan fictif", contextId: "perso" }, "owner");
    const a = await createNote(db.pool, { title: "Note A", category: "Essai", body: body() }, "owner");
    const b = await createNote(db.pool, { title: "Note B", body: body(mention({ id: a, title: "Note A" }), mention(task)) }, "owner");
    await createNote(db.pool, { title: "Note C", body: body(mention({ id: b, title: "Note B" }), mention(health)) }, "owner");
    const lonely = await createNote(db.pool, { title: "Note seule", body: body() }, "owner");
    await createNote(db.pool, { title: "Modèle fictif", isTemplate: true, body: body(mention({ id: a, title: "Note A" })) }, "owner");
    const gone = await createNote(db.pool, { title: "Note retirée", body: body(mention({ id: a, title: "Note A" })) }, "owner");
    await removeNote(db.pool, gone, "owner");

    const graph = await noteGraph(db.pool);
    const byTitle = new Map(graph.nodes.map((n) => [n.title, n]));
    expect([...byTitle.keys()].sort()).toEqual(["Note A", "Note B", "Note C", "Note seule", "Santé", "Tâche fictive"]);
    expect(byTitle.get("Note A")).toMatchObject({ kind: "note", category: "Essai", degree: 1 });
    expect(byTitle.get("Note B")!.degree).toBe(3);
    expect(byTitle.get("Tâche fictive")).toMatchObject({ kind: "task", degree: 1 });
    // Un élément de santé n'affiche pas son titre dans le graphe.
    expect(byTitle.get("Santé")).toMatchObject({ id: health.id, kind: "health_record" });
    expect(byTitle.get("Note seule")).toMatchObject({ id: lonely, degree: 0 });
    expect(graph.edges).toHaveLength(4);
    expect(graph.truncated).toBe(false);
  });

  it("ne compte qu'un trait quand deux notes se citent l'une l'autre", async () => {
    const x = await createNote(db.pool, { title: "Note X", body: body() }, "owner");
    const y = await createNote(db.pool, { title: "Note Y", body: body(mention({ id: x, title: "Note X" })) }, "owner");
    await updateNote(db.pool, x, { body: body(mention({ id: y, title: "Note Y" })) }, "owner");
    const graph = await noteGraph(db.pool);
    const ids = new Set([x, y]);
    expect(graph.edges.filter((e) => ids.has(e.from) && ids.has(e.to))).toHaveLength(1);
    expect(graph.nodes.find((n) => n.id === x)!.degree).toBe(1);
  });
});
