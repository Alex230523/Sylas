import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { withTransaction } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { listEvents } from "@/lib/events/events";
import { archiveItem, countItemsByContext, createItem, getItem, listRecentItems, upsertExternalItem } from "@/lib/items/items";
import { linkItems, listLinks, unlinkItems } from "@/lib/items/links";
import { searchItems } from "@/lib/search/search";
import { createTestDatabase, type TestDatabase } from "../support/database";

/** Éléments universels, liens entre éléments et recherche globale ⌘K (ADR 0004). */
let db: TestDatabase;

beforeAll(async () => {
  db = await createTestDatabase("items");
});
afterAll(async () => {
  await db?.drop();
});

async function count(sql: string): Promise<number> {
  return (await db.pool.query<{ n: number }>(`SELECT (${sql})::int AS n`)).rows[0]!.n;
}

describe("éléments", () => {
  it("écrit l'élément et son événement dans la même transaction", async () => {
    const item = await createItem(db.pool, { kind: "task", title: "Préparer le matériel", contextId: "tigerstorm" }, "owner");
    expect(item).toMatchObject({ kind: "task", title: "Préparer le matériel", context_label: "Tigerstorm", source: "sylas" });
    const events = await listEvents(db.pool, { itemId: item.id });
    expect(events.map((e) => e.type)).toEqual(["item.created"]);
    // Le titre n'est pas copié dans le journal : il se lit dans items, par jointure.
    expect(events[0]!.payload).toEqual({ kind: "task", source: "sylas" });
    expect(events[0]!.item_title).toBe("Préparer le matériel");
  });

  it("n'écrit rien si la transaction échoue : pas d'élément sans événement, ni l'inverse", async () => {
    const before = await count("SELECT count(*) FROM events");
    await expect(
      withTransaction(db.pool, async (client) => {
        await createItem(client, { kind: "note", title: "Fantôme" }, "owner");
        throw new Error("échec après coup");
      }),
    ).rejects.toThrow("échec après coup");
    expect(await count("SELECT count(*) FROM items WHERE title = 'Fantôme'")).toBe(0);
    expect(await count("SELECT count(*) FROM events")).toBe(before);
  });

  it("refuse un type inconnu, un contexte inconnu et un identifiant externe sans source", async () => {
    await expect(createItem(db.pool, { kind: "vaisseau" as never, title: "X" }, "owner")).rejects.toThrow();
    await expect(createItem(db.pool, { kind: "task", title: "X", contextId: "inconnu" }, "owner")).rejects.toThrow(/foreign key/);
    await expect(createItem(db.pool, { kind: "task", title: "X", externalId: "42" }, "owner")).rejects.toThrow(AppError);
    expect(await getItem(db.pool, "pas-un-uuid")).toBeUndefined();
  });

  it("importe sans doublon : créé, inchangé, puis modifié", async () => {
    const input = {
      kind: "event" as const,
      title: "Match à Liège",
      source: "connector-test",
      externalId: "evt-1",
      contextId: "tigerstorm",
      occurredAt: new Date("2026-11-08T14:00:00Z"),
    };
    const first = await upsertExternalItem(db.pool, input, "connector:connector-test");
    const again = await upsertExternalItem(db.pool, input, "connector:connector-test");
    const changed = await upsertExternalItem(db.pool, { ...input, title: "Match à Namur" }, "connector:connector-test");
    expect([first.outcome, again.outcome, changed.outcome]).toEqual(["created", "unchanged", "updated"]);
    expect(changed.item.id).toBe(first.item.id);
    const events = await listEvents(db.pool, { itemId: first.item.id });
    expect(events.map((e) => [e.type, e.payload])).toEqual([
      ["item.updated", { fields: ["title"] }],
      ["item.created", { kind: "event", source: "connector-test" }],
    ]);
  });

  it("archive un élément une seule fois et le retire des listes", async () => {
    const item = await createItem(db.pool, { kind: "note", title: "Brouillon à archiver", contextId: "perso" }, "owner");
    const perso = (await countItemsByContext(db.pool)).get("perso") ?? 0;
    await archiveItem(db.pool, item.id, "owner");
    expect((await getItem(db.pool, item.id))!.archived_at).toBeInstanceOf(Date);
    expect((await listRecentItems(db.pool)).some((i) => i.id === item.id)).toBe(false);
    expect((await countItemsByContext(db.pool)).get("perso") ?? 0).toBe(perso - 1);
    await expect(archiveItem(db.pool, item.id, "owner")).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});

describe("liens universels", () => {
  it("relie deux éléments une seule fois, quel que soit le sens d'un lien symétrique", async () => {
    const a = await createItem(db.pool, { kind: "person", title: "Personne A" }, "owner");
    const b = await createItem(db.pool, { kind: "organization", title: "Organisation B" }, "owner");
    const first = await linkItems(db.pool, { fromItemId: b.id, toItemId: a.id }, "owner");
    const reverse = await linkItems(db.pool, { fromItemId: a.id, toItemId: b.id }, "owner");
    expect(first.created).toBe(true);
    expect(reverse).toMatchObject({ created: false, link: { id: first.link.id } });
    expect(first.link.from_item_id < first.link.to_item_id).toBe(true);
    // La base refuse aussi l'ordre inverse si on contourne le code.
    await expect(
      db.pool.query(`INSERT INTO item_links (from_item_id, to_item_id, relation, created_by) VALUES ($1, $2, 'related', 'owner')`, [
        first.link.to_item_id,
        first.link.from_item_id,
      ]),
    ).rejects.toThrow(/check/);
  });

  it("lit un lien orienté depuis chaque bout", async () => {
    const task = await createItem(db.pool, { kind: "task", title: "Préparer les chasubles" }, "owner");
    const event = await createItem(db.pool, { kind: "event", title: "Entraînement samedi" }, "owner");
    await linkItems(db.pool, { fromItemId: task.id, toItemId: event.id, relation: "prepares", note: "pour 10 h" }, "owner");
    expect(await listLinks(db.pool, task.id)).toMatchObject([
      { relation: "prepares", label: "Prépare", outgoing: true, note: "pour 10 h", item: { id: event.id, title: "Entraînement samedi" } },
    ]);
    expect(await listLinks(db.pool, event.id)).toMatchObject([{ label: "Préparé par", outgoing: false, item: { id: task.id } }]);
  });

  it("refuse un lien vers soi-même ou vers un élément inconnu", async () => {
    const item = await createItem(db.pool, { kind: "note", title: "Seule" }, "owner");
    await expect(linkItems(db.pool, { fromItemId: item.id, toItemId: item.id }, "owner")).rejects.toMatchObject({ code: "INVALID_INPUT" });
    await expect(
      linkItems(db.pool, { fromItemId: item.id, toItemId: "00000000-0000-4000-8000-000000000000" }, "owner"),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("retire un lien et le note dans le journal", async () => {
    const a = await createItem(db.pool, { kind: "mail", title: "Mail licences" }, "owner");
    const b = await createItem(db.pool, { kind: "task", title: "Valider les licences" }, "owner");
    const { link } = await linkItems(db.pool, { fromItemId: b.id, toItemId: a.id, relation: "created_from" }, "owner");
    await unlinkItems(db.pool, link.id, "owner");
    expect(await listLinks(db.pool, a.id)).toEqual([]);
    const [last] = await listEvents(db.pool, { type: "link.deleted", limit: 1 });
    expect(last!.payload).toMatchObject({ linkId: link.id, relation: "created_from" });
    await expect(unlinkItems(db.pool, link.id, "owner")).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("supprime les liens avec l'élément, mais garde ses événements", async () => {
    const a = await createItem(db.pool, { kind: "note", title: "Éphémère" }, "owner");
    const b = await createItem(db.pool, { kind: "note", title: "Durable" }, "owner");
    await linkItems(db.pool, { fromItemId: a.id, toItemId: b.id }, "owner");
    await db.pool.query(`DELETE FROM items WHERE id = $1`, [a.id]);
    expect(await listLinks(db.pool, b.id)).toEqual([]);
    expect(await count(`SELECT count(*) FROM events WHERE type = 'item.created' AND item_id IS NULL`)).toBeGreaterThanOrEqual(1);
  });
});

describe("recherche globale", () => {
  beforeAll(async () => {
    for (const [kind, title, contextId] of [
      ["event", "Réunion budget Tigerstorm", "tigerstorm"],
      ["mail", "Licences 2027 à valider", "tigerstorm"],
      ["note", "Grille de critères du terrain", "homestead"],
      ["task", "Réserver la salle de réunion", "volte"],
    ] as const) {
      await createItem(db.pool, { kind, title, contextId }, "owner");
    }
    const old = await createItem(db.pool, { kind: "event", title: "Ancienne réunion archivée" }, "owner");
    await archiveItem(db.pool, old.id, "owner");
  });

  const titles = async (q: string, extra: { kind?: string; contextId?: string } = {}) =>
    (await searchItems(db.pool, { q, ...extra })).map((r) => r.title);

  it("ignore les accents et les pluriels (français)", async () => {
    expect(await titles("reunion")).toContain("Réunion budget Tigerstorm");
    expect(await titles("RÉUNIONS")).toContain("Réunion budget Tigerstorm");
    expect(await titles("criteres")).toEqual(["Grille de critères du terrain"]);
  });

  it("tolère les fautes de frappe et les débuts de mot", async () => {
    expect(await titles("tigerstorn")).toContain("Réunion budget Tigerstorm");
    expect(await titles("tigerst")).toContain("Réunion budget Tigerstorm");
  });

  it("filtre par type et par contexte, et cache les éléments archivés", async () => {
    expect(await titles("réunion", { contextId: "volte" })).toEqual(["Réserver la salle de réunion"]);
    expect(await titles("valider", { kind: "mail" })).toEqual(["Licences 2027 à valider"]);
    expect(await titles("archivée")).toEqual([]);
  });

  it("met les correspondances exactes devant", async () => {
    const results = await searchItems(db.pool, { q: "budget" });
    expect(results[0]!.title).toBe("Réunion budget Tigerstorm");
    expect(results[0]!.context_label).toBe("Tigerstorm");
  });

  it("refuse une requête vide ou trop longue", async () => {
    await expect(searchItems(db.pool, { q: "   " })).rejects.toThrow();
    await expect(searchItems(db.pool, { q: "x".repeat(201) })).rejects.toThrow();
  });
});
