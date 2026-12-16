import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { setApiKey } from "@/ai/settings";
import { listAudit } from "@/lib/audit/audit";
import { generateKey, parseKeyring } from "@/lib/crypto/field-encryption";
import { listEvents } from "@/lib/events/events";
import type { ConsumedEvent } from "@/lib/events/consume";
import { createItem } from "@/lib/items/items";
import { listLinks } from "@/lib/items/links";
import { localDate } from "@/lib/time";
import { gardenCalendar, queueLandFromEvent, readLandAlerts } from "@/automations/knowledge-reminders";
import { NotionClient } from "@/connectors/notion/client";
import { applyKnowledgePlan, buildKnowledgePlan } from "@/connectors/notion/knowledge";
import { getCriteria, listListings, removeListing, saveCriteria, createListing, updateListing } from "@/domains/homestead/land";
import { listPlants, createPlant, removePlant } from "@/domains/homestead/plants";
import {
  createElement,
  createSpace,
  getSpace,
  linkSpaceTransaction,
  listElements,
  listSpaces,
  overview,
  removeSpace,
  spaceSpending,
  unlinkSpaceTransaction,
  updateElement,
  updateSpace,
} from "@/domains/homestead/spaces";
import { listNotes } from "@/domains/notes/notes";
import { listQuotes } from "@/domains/notes/quotes";
import { listTasks } from "@/domains/tasks/tasks";
import { createTestDatabase, type TestDatabase } from "../support/database";
import { FakeAnthropic, reply } from "../support/fake-anthropic";

/**
 * Homestead (lot 7, ADR 0033) contre une vraie base, une fausse API Claude et
 * une fausse API Notion : espaces × systèmes × phases × budget, éléments,
 * dépenses reliées, potager et rappels du mois (une fois), terrains notés,
 * lecture des alertes immobilières, et import des bases Notion. Données fictives.
 */
let db: TestDatabase;
let ai: FakeAnthropic;
const keyring = parseKeyring(`test:${generateKey()}`);
const today = localDate();
const aiDeps = () => ({ keyring, env: { SYLAS_ANTHROPIC_BASE_URL: ai.url } });

function consumed(type: string, itemId: string | null, payload: Record<string, unknown>): ConsumedEvent {
  return { id: "1", txId: "1", type, actor: "owner", itemId, occurredAt: new Date(), payload };
}

let mailCounter = 0;
async function alertMail(from: string, body: string, daysAgo = 0) {
  const id = ++mailCounter;
  const item = await createItem(
    db.pool,
    { kind: "mail", title: "Nouveaux terrains", contextId: "perso", source: "mail-perso", externalId: `t${id}` },
    "connector:mail-perso",
  );
  await db.pool.query(
    `INSERT INTO mail_messages (item_id, connector_id, provider_id, thread_id, folder, from_name, from_address, subject, body_text, attachments, received_at)
     VALUES ($1, 'mail-perso', $2, $2, 'inbox', 'Alertes', $3, 'Nouveaux terrains', $4, '[]', now() - make_interval(days => $5))`,
    [item.id, `t${id}`, from, body, daysAgo],
  );
  // Comme en vrai : l'automatisation part d'un mail déjà trié (mail.triaged).
  await db.pool.query(
    `INSERT INTO mail_triage (item_id, status, type, urgency, method, summary) VALUES ($1, 'done', 'info', 1, 'ai', 'Alerte')`,
    [item.id],
  );
  return item.id;
}

beforeAll(async () => {
  db = await createTestDatabase("homestead");
  ai = await new FakeAnthropic().start();
  await setApiKey(db.pool, keyring, ai.apiKey, "owner");
  await db.pool.query(
    `INSERT INTO connectors (id, kind, label, enabled, config) VALUES ('mail-perso', 'gmail', 'Gmail perso', true, '{"address":"alex@example.test","provider":"google"}'),
                                                                     ('actual-perso', 'actual-budget', 'Perso', true, '{"budgetName":"Perso"}')`,
  );
});

afterAll(async () => {
  await ai?.stop();
  await db?.drop();
});

describe("espaces et éléments", () => {
  it("crée des espaces par zones et phases, des éléments reliés, et les additionne", async () => {
    const garden = await createSpace(
      db.pool,
      { name: "Potager fictif", zones: ["jardin", "nourriture"], phase: 1, budget: 1200, priority: "high" },
      "owner",
    );
    const roof = await createSpace(
      db.pool,
      { name: "Toiture solaire", zones: ["energie", "maison"], phase: 2, budget: 15_000, status: "funding" },
      "owner",
    );
    await createElement(db.pool, { name: "Bac en bois", cost: 150, spaceIds: [garden] }, "owner");
    await createElement(db.pool, { name: "Panneaux", cost: 9000, status: "chosen", spaceIds: [roof, garden] }, "owner");

    const spaces = await listSpaces(db.pool);
    expect(spaces.map((s) => s.name)).toEqual(["Potager fictif", "Toiture solaire"]);
    expect((await getSpace(db.pool, garden))!).toMatchObject({
      budgetCents: 120_000,
      elements: 2,
      elementsCostCents: 915_000,
      priority: "high",
    });
    const view = overview(spaces);
    expect(view.totals).toMatchObject({ spaces: 2, budgetCents: 1_620_000 });
    expect(view.byZone.find((z) => z.zone === "energie")).toMatchObject({ spaces: 1, budgetCents: 1_500_000 });
    expect((await listElements(db.pool, roof)).map((e) => e.name)).toEqual(["Panneaux"]);

    await updateSpace(db.pool, roof, { status: "works", phase: 3 }, "owner");
    expect((await getSpace(db.pool, roof))!).toMatchObject({ status: "works", phase: 3 });
    // Un PATCH partiel ne remet pas les autres champs à leur valeur par défaut.
    const before = (await getSpace(db.pool, roof))!;
    await updateSpace(db.pool, roof, { notes: "Note fictive" }, "owner");
    expect((await getSpace(db.pool, roof))!).toMatchObject({ status: "works", phase: 3, priority: before.priority, zones: before.zones });
    await expect(updateSpace(db.pool, roof, { zones: ["inconnue" as never] }, "owner")).rejects.toThrow();
    // Même règle pour un élément : modifier ses notes ne le détache pas de ses espaces ni ne le remet « en idée ».
    const panels = (await listElements(db.pool, roof)).find((e) => e.name === "Panneaux")!;
    await updateElement(db.pool, panels.id, { notes: "Note fictive" }, "owner");
    expect((await listElements(db.pool, roof)).find((e) => e.id === panels.id)).toMatchObject({
      status: "chosen",
      spaceIds: expect.arrayContaining([roof, garden]),
    });
    const changed = await listEvents(db.pool, { type: "homestead.space_changed", limit: 10 });
    expect(changed.length).toBeGreaterThanOrEqual(3);
    // L'événement ne porte ni nom ni montant.
    expect(JSON.stringify(changed.map((e) => e.payload))).not.toMatch(/Toiture|15000|1500000/);
  });

  it("relie et délie des dépenses d'Actual à un espace", async () => {
    const space = (await listSpaces(db.pool)).find((s) => s.name === "Potager fictif")!.id;
    const item = await createItem(
      db.pool,
      { kind: "transaction", title: "Jardinerie fictive", source: "actual-perso", externalId: "h1" },
      "connector:actual-perso",
    );
    await db.pool.query(
      `INSERT INTO finance_transactions (item_id, connector_id, remote_id, account_remote_id, booked_on, amount_cents, payee, fingerprint)
       VALUES ($1, 'actual-perso', 'h1', 'compte-courant', $2, -8900, 'Jardinerie fictive', 'h1')`,
      [item.id, today],
    );
    let spending = await spaceSpending(db.pool, space, today);
    expect(spending.suggestions.map((t) => t.itemId)).toContain(item.id);
    await linkSpaceTransaction(db.pool, space, item.id, "owner");
    spending = await spaceSpending(db.pool, space, today);
    expect(spending).toMatchObject({ spentCents: 8900 });
    expect(spending.suggestions.map((t) => t.itemId)).not.toContain(item.id);
    expect((await getSpace(db.pool, space))!.spentCents).toBe(8900);
    await expect(linkSpaceTransaction(db.pool, space, space, "owner")).rejects.toThrow(/transaction introuvable/);
    await unlinkSpaceTransaction(db.pool, space, item.id, "owner");
    expect((await spaceSpending(db.pool, space, today)).spentCents).toBe(0);
  });
});

describe("potager", () => {
  it("crée UNE tâche par geste et par mois, reliée aux plantes, même si la règle repasse", async () => {
    const month = Number(today.slice(5, 7));
    const space = (await listSpaces(db.pool)).find((s) => s.name === "Potager fictif")!.id;
    const tomato = await createPlant(
      db.pool,
      { name: "Tomate fictive", status: "to_buy", sowMonths: [month], harvestMonths: [((month + 3) % 12) + 1], spaceId: space },
      "owner",
    );
    await createPlant(db.pool, { name: "Pommier fictif", status: "established", harvestMonths: [month] }, "owner");
    await createPlant(db.pool, { name: "Kiwi rêvé", status: "idea", sowMonths: [month] }, "owner");
    expect((await getSpace(db.pool, space))!.plants).toBe(1);

    const dry = await gardenCalendar(db.pool, "automation:calendrier-potager", today, true);
    expect(dry.reminders.map((r) => [r.action, r.plants])).toEqual([
      ["sow", ["Tomate fictive"]],
      ["harvest", ["Pommier fictif"]],
    ]);
    expect((await listTasks(db.pool, { today })).filter((t) => t.title.includes("fictive") || t.title.includes("fictif"))).toEqual([]);

    const run = await gardenCalendar(db.pool, "automation:calendrier-potager", today, false);
    expect(run.created).toHaveLength(2);
    const sowTask = run.created.find((r) => r.action === "sow")!.taskId!;
    expect((await listLinks(db.pool, sowTask)).filter((l) => l.relation === "involves").map((l) => l.item.id)).toEqual([tomato]);
    const again = await gardenCalendar(db.pool, "automation:calendrier-potager", today, false);
    expect(again.created).toEqual([]);
    expect((await db.pool.query(`SELECT count(*)::int AS n FROM garden_reminders`)).rows[0]!.n).toBe(2);

    await removePlant(db.pool, tomato, "owner");
    expect((await listPlants(db.pool)).map((p) => p.name)).not.toContain("Tomate fictive");
    expect((await listAudit(db.pool, { limit: 3 })).some((a) => a.action === "homestead.plant_removed")).toBe(true);
  });
});

describe("terrains", () => {
  it("note les annonces sur les critères, ignore les doublons d'adresse, et écarte", async () => {
    await saveCriteria(db.pool, { maxPrice: 100_000, minSurface: 5000, alertSenders: ["immo.example.test", "immo.example.test"] }, "owner");
    expect(await getCriteria(db.pool)).toEqual({ maxPriceCents: 10_000_000, minSurfaceM2: 5000, alertSenders: ["immo.example.test"] });
    const a = await createListing(
      db.pool,
      { url: "https://immo.example.test/1", locality: "Ciney", price: 50_000, surfaceM2: 10_000 },
      "owner",
    );
    expect(a.created).toBe(true);
    expect((await createListing(db.pool, { url: "https://immo.example.test/1", locality: "Ciney" }, "owner")).created).toBe(false);
    await updateListing(db.pool, a.id, { isolation: 5, access: 5, climate: 5, status: "favorite" }, "owner");
    const listing = (await listListings(db.pool)).find((l) => l.id === a.id)!;
    expect(listing).toMatchObject({ title: "Terrain 1 ha à Ciney", score: 100, known: 5, status: "favorite" });
    await updateListing(db.pool, a.id, { status: "rejected" }, "owner");
    expect((await listListings(db.pool)).map((l) => l.id)).not.toContain(a.id);
    expect((await listListings(db.pool, { includeRejected: true })).map((l) => l.id)).toContain(a.id);
    await removeListing(db.pool, a.id, "owner");
    expect((await listAudit(db.pool, { limit: 3 })).some((x) => x.action === "homestead.listing_removed")).toBe(true);
  });

  it("met en file les alertes des sites suivis, et Claude (sans outil) en tire les annonces", async () => {
    const alert = await alertMail(
      "alertes@immo.example.test",
      "Terrain à bâtir, Rochefort, 8 500 m², 89 000 €. https://immo.example.test/rochefort",
    );
    const other = await alertMail("promo@boutique.example.test", "Soldes");
    const old = await alertMail("alertes@immo.example.test", "Vieille alerte", 30);
    const client = await db.pool.connect();
    try {
      expect(await queueLandFromEvent(client, consumed("mail.triaged", alert, {}), new Date())).toBe(true);
      expect(await queueLandFromEvent(client, consumed("mail.triaged", alert, {}), new Date())).toBe(false);
      expect(await queueLandFromEvent(client, consumed("mail.triaged", other, {}), new Date())).toBe(false);
      expect(await queueLandFromEvent(client, consumed("mail.triaged", old, {}), new Date())).toBe(false);
    } finally {
      client.release();
    }
    expect(await readLandAlerts(db.pool, aiDeps(), "automation:annonces-terrain", true)).toMatchObject({ waiting: 1 });
    ai.queue.push(
      reply.json({
        listings: [
          { url: "https://immo.example.test/rochefort", locality: "Rochefort", price: 89000, surfaceM2: 8500, title: "Terrain à bâtir" },
          { url: "javascript:alert(1)", locality: null, price: null, surfaceM2: null, title: null },
        ],
      }),
    );
    const run = await readLandAlerts(db.pool, aiDeps(), "automation:annonces-terrain", false);
    expect(run).toMatchObject({ mails: 1, existing: 0, failed: 0 });
    expect(run.listings).toHaveLength(1);
    const request = ai.requests.at(-1)!.body;
    expect(request.tools).toBeUndefined();
    expect(JSON.stringify(request.messages)).toContain("<mail>");
    const listing = (await listListings(db.pool)).find((l) => l.id === run.listings[0])!;
    expect(listing).toMatchObject({
      source: "mail",
      mailItemId: alert,
      locality: "Rochefort",
      priceCents: 8_900_000,
      site: "immo.example.test",
    });
    expect((await listLinks(db.pool, listing.id)).some((l) => l.relation === "created_from" && l.item.id === alert)).toBe(true);
    // Déjà lue : pas de second appel.
    const calls = ai.requests.length;
    await readLandAlerts(db.pool, aiDeps(), "automation:annonces-terrain", false);
    expect(ai.requests).toHaveLength(calls);
  });
});

describe("import Notion des notes et du Homestead", () => {
  const text = (value: string) => [{ plain_text: value }];
  const respond = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  const room = "11111111-1111-4111-8111-111111111111";
  const pages: Record<string, unknown[]> = {
    "ds-notes": [
      {
        id: "21111111-1111-4111-8111-111111111111",
        properties: {
          Name: { type: "title", title: text("Notes de lecture fictives") },
          Tags: { type: "multi_select", multi_select: [{ name: "Project" }] },
          Status: { type: "status", status: { name: "Pinned" } },
        },
      },
    ],
    "ds-quotes": [
      {
        id: "31111111-1111-4111-8111-111111111111",
        properties: { Citation: { type: "title", title: text("Petit à petit.") }, Langue: { type: "select", select: { name: "FR" } } },
      },
    ],
    "ds-rooms": [
      {
        id: room,
        properties: {
          Rooms: { type: "title", title: text("Serre fictive") },
          "Zones - Besoin": { type: "multi_select", multi_select: [{ name: "Jardin" }, { name: "Piscine" }] },
          Statut: { type: "select", select: { name: "Idée" } },
          "Budget estimé": { type: "number", number: 3000 },
        },
      },
    ],
    "ds-elements": [
      {
        id: "41111111-1111-4111-8111-111111111111",
        properties: {
          Élément: { type: "title", title: text("Récupérateur d'eau") },
          "Coût estimé": { type: "number", number: 250 },
          Rooms: { type: "relation", relation: [{ id: room.replaceAll("-", "") }] },
        },
      },
    ],
    "ds-plants": [
      {
        id: "51111111-1111-4111-8111-111111111111",
        properties: {
          Nom: { type: "title", title: text("Framboisier fictif") },
          Cycle: { type: "select", select: { name: "Vivace" } },
          Récolte: { type: "multi_select", multi_select: [{ name: "Juillet" }, { name: "Août" }] },
          Espace: { type: "relation", relation: [{ id: room }] },
        },
      },
    ],
  };
  const blocks: Record<string, unknown[]> = {
    "21111111-1111-4111-8111-111111111111": [
      { id: "b1", type: "heading_2", has_children: false, heading_2: { rich_text: text("Idées") } },
      { id: "b2", type: "bulleted_list_item", has_children: false, bulleted_list_item: { rich_text: text("Lire plus lentement") } },
      { id: "b3", type: "image", has_children: false, image: {} },
    ],
  };
  const fakeFetch: typeof fetch = async (input, init) => {
    const path = new URL(String(input)).pathname.replace("/v1", "");
    if ((init?.method ?? "GET") !== "GET" && !path.endsWith("/query")) return respond({ message: "écriture interdite" }, 400);
    let m = /^\/databases\/([^/]+)$/.exec(path);
    if (m) return respond({ data_sources: [{ id: `ds-${m[1]}`, name: "Source" }] });
    m = /^\/data_sources\/([^/]+)\/query$/.exec(path);
    if (m) return respond({ results: pages[m[1]!] ?? [], has_more: false, next_cursor: null });
    m = /^\/blocks\/([^/]+)\/children$/.exec(path);
    if (m) return respond({ results: blocks[m[1]!] ?? [], has_more: false, next_cursor: null });
    return respond({ message: "introuvable" }, 404);
  };
  const notion = () => new NotionClient("secret-de-test", { fetch: fakeFetch, minIntervalMs: 0 });
  const sources = { notes: ["notes"], resources: [], quotes: ["quotes"], rooms: ["rooms"], elements: ["elements"], plants: ["plants"] };

  it("importe notes, citations, espaces, éléments et plantes avec leurs relations ; rejouable", async () => {
    const plan = await buildKnowledgePlan(notion(), sources);
    expect(plan.unknown).toEqual(["Zone : Piscine"]);
    expect(plan.ignoredBlocks).toBe(1);
    const counts = await applyKnowledgePlan(db.pool, plan, "owner");
    expect(counts).toEqual({ notes: 1, quotes: 1, spaces: 1, elements: 1, plants: 1, existing: 0 });

    const serre = (await listSpaces(db.pool)).find((s) => s.name === "Serre fictive")!;
    expect(serre).toMatchObject({ zones: ["jardin"], budgetCents: 300_000, elements: 1, plants: 1 });
    expect((await listElements(db.pool, serre.id)).map((e) => e.name)).toEqual(["Récupérateur d'eau"]);
    expect((await listPlants(db.pool, serre.id))[0]).toMatchObject({
      name: "Framboisier fictif",
      cycle: "perennial",
      harvestMonths: [7, 8],
    });
    const note = (await listNotes(db.pool)).find((n) => n.title === "Notes de lecture fictives")!;
    expect(note).toMatchObject({ source: "notion", pinned: true, category: "Project" });
    expect((await listQuotes(db.pool)).map((q) => q.text)).toContain("Petit à petit.");

    // Rejeu : rien de neuf, et ce qu'Alex a changé dans SYLAS reste.
    await updateSpace(db.pool, serre.id, { name: "Serre agrandie" }, "owner");
    const again = await applyKnowledgePlan(db.pool, await buildKnowledgePlan(notion(), sources), "owner");
    expect(again).toEqual({ notes: 0, quotes: 0, spaces: 0, elements: 0, plants: 0, existing: 5 });
    expect((await getSpace(db.pool, serre.id))!.name).toBe("Serre agrandie");
    expect((await listEvents(db.pool, { type: "import.notion_knowledge_completed", limit: 5 })).length).toBe(2);
    expect((await listAudit(db.pool, { limit: 5 })).some((a) => a.action === "imports.notion_applied")).toBe(true);

    await removeSpace(db.pool, serre.id, "owner");
    expect(await getSpace(db.pool, serre.id)).toBeNull();
  });
});
