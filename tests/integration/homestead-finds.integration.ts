import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { setApiKey } from "@/ai/settings";
import { listAudit } from "@/lib/audit/audit";
import { generateKey, parseKeyring } from "@/lib/crypto/field-encryption";
import { listEvents } from "@/lib/events/events";
import { processFinds } from "@/automations/homestead-finds";
import type { LinkPreviewer } from "@/connectors/link-preview";
import { NotionClient } from "@/connectors/notion/client";
import { applyFindsPlan, buildFindsPlan } from "@/connectors/notion/homestead-finds";
import {
  acceptProposal,
  captureFind,
  createFind,
  findCounts,
  findImage,
  getFind,
  inboxFinds,
  listFinds,
  removeFind,
  updateFind,
} from "@/domains/homestead/finds";
import { listListings, updateListing } from "@/domains/homestead/land";
import { createElement, createSpace } from "@/domains/homestead/spaces";
import { createPart } from "@/domains/homestead/plan";
import { loadPlanView } from "@/domains/homestead/plan-view";
import { listNotes } from "@/domains/notes/notes";
import { authenticateCaptureToken, createCaptureToken } from "@/domains/tasks/capture";
import { createTestDatabase, type TestDatabase } from "../support/database";
import { FakeAnthropic, reply } from "../support/fake-anthropic";

/**
 * Lot 11 (ADR 0038) contre une vraie base : ajout rapide et doublons, aperçu
 * du lien et proposition de Claude (faux serveur), validation, recherche,
 * fenêtre du plan, jeton « Homestead », import du catalogue, des équipements
 * et des lieux de Notion (rejouable). Données fictives.
 */
let db: TestDatabase;
let ai: FakeAnthropic;
const keyring = parseKeyring(`test:${generateKey()}`);
const aiDeps = () => ({ keyring, env: { SYLAS_ANTHROPIC_BASE_URL: ai.url } });
const actor = "automation:trouvailles-homestead" as const;
const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1, 0, 1]);

let piscine: string;
let cuisine: string;
let batterie: string;

/** Faux aperçu : rien ne sort sur Internet pendant les tests. */
function fakePreviewer(
  pages: Record<string, { title: string; description?: string; image?: Buffer } | "erreur">,
): LinkPreviewer & { seen: string[] } {
  const seen: string[] = [];
  return {
    seen,
    async preview(url: string) {
      seen.push(url);
      const page = pages[url];
      if (!page || page === "erreur") throw new Error("site injoignable");
      return {
        title: page.title,
        description: page.description ?? null,
        image: page.image ? { bytes: page.image, type: "image/jpeg" } : null,
      };
    },
  };
}

beforeAll(async () => {
  db = await createTestDatabase("homestead_finds");
  ai = await new FakeAnthropic().start();
  piscine = await createSpace(db.pool, { name: "Piscine naturelle fictive" }, "owner");
  cuisine = await createSpace(db.pool, { name: "Cuisine fictive" }, "owner");
  batterie = await createElement(db.pool, { name: "Batterie maison", spaceIds: [cuisine] }, "owner");
});

afterAll(async () => {
  await ai?.stop();
  await db?.drop();
});

describe("ajout rapide", () => {
  it("une phrase arrive « à trier » ; un lien déjà connu n'est pas recréé et complète les notes", async () => {
    const idea = await captureFind(db.pool, { input: "un mur de cartes anciennes dans l'entrée" }, "voice", "owner");
    expect(idea.created).toBe(true);
    expect(await getFind(db.pool, idea.id)).toMatchObject({
      status: "inbox",
      kind: null,
      capturedVia: "voice",
      previewStatus: "skipped",
      proposalStatus: "pending",
      title: "un mur de cartes anciennes dans l'entrée",
    });

    const first = await captureFind(db.pool, { input: "https://lagon.example.test/piscine?utm_source=insta" }, "share", "owner");
    const again = await captureFind(db.pool, { input: "https://lagon.example.test/piscine pour la piscine" }, "app", "owner");
    expect(again).toMatchObject({ id: first.id, created: false });
    expect(await getFind(db.pool, first.id)).toMatchObject({
      url: "https://lagon.example.test/piscine",
      site: "lagon.example.test",
      previewStatus: "pending",
      notes: "pour la piscine",
    });

    // L'événement dit le geste, jamais le contenu.
    const events = await listEvents(db.pool, { type: "homestead.find_captured" });
    expect(events.map((e) => e.payload)).toEqual(
      expect.arrayContaining([
        { via: "voice", link: false },
        { via: "share", link: true },
      ]),
    );
    expect(JSON.stringify(events.map((e) => e.payload))).not.toMatch(/cartes anciennes|lagon/);
    expect((await findCounts(db.pool)).inbox).toBe(2);
  });

  it("le jeton « Homestead » n'ouvre que sa porte", async () => {
    const { token } = await createCaptureToken(db.pool, { label: "iPhone fictif", scope: "homestead" }, "owner");
    expect(await authenticateCaptureToken(db.pool, token, "homestead")).not.toBeNull();
    expect(await authenticateCaptureToken(db.pool, token, "notes")).toBeNull();
  });
});

describe("aperçu et proposition", () => {
  it("l'essai à blanc compte sans rien faire ; sans clé, la trouvaille attend", async () => {
    const reader = fakePreviewer({});
    expect(await processFinds(db.pool, aiDeps(), actor, true, reader)).toMatchObject({ planned: 2 });
    expect(reader.seen).toEqual([]);
    const run = await processFinds(db.pool, aiDeps(), actor, false, fakePreviewer({}));
    // Lien illisible (retenté plus tard) ; la phrase attend la clé de Claude.
    expect(run).toMatchObject({ previews: 0, previewFailures: 1, waiting: 1, proposals: [] });
    expect(ai.requests).toHaveLength(0);
  });

  it("lit l'aperçu (image vérifiée), puis Claude propose sans outil, la trouvaille encadrée comme une donnée", async () => {
    await setApiKey(db.pool, keyring, ai.apiKey, "owner");
    const reader = fakePreviewer({
      "https://lagon.example.test/piscine": { title: "Piscine naturelle sans chlore", description: "Lagon fictif", image: jpeg },
    });
    ai.queue.push(
      reply.json({
        kind: "idea",
        theme: "decor",
        title: "Mur de cartes anciennes à l'entrée",
        space: 0,
        element: 0,
        price: null,
        summary: "",
      }),
      reply.json({
        kind: "product",
        theme: "water",
        title: "Lagon fictif",
        space: 1, // « Cuisine fictive » vient avant « Piscine… » dans l'ordre alphabétique : le 1 est la cuisine.
        element: 0,
        price: 9500,
        summary: "Piscine naturelle sans chlore.",
      }),
    );
    const run = await processFinds(db.pool, aiDeps(), actor, false, reader);
    expect(run).toMatchObject({ previews: 1, failed: 0, waiting: 0 });
    expect(run.proposals).toHaveLength(2);
    const lagon = (await inboxFinds(db.pool)).find((f) => f.url === "https://lagon.example.test/piscine")!;
    expect(lagon).toMatchObject({
      previewStatus: "done",
      previewTitle: "Piscine naturelle sans chlore",
      hasImage: true,
      proposalStatus: "done",
    });
    expect(lagon.proposal).toMatchObject({ kind: "product", theme: "water", spaceId: cuisine, priceCents: 950_000 });
    expect((await findImage(db.pool, lagon.id))?.type).toBe("image/jpeg");
    for (const request of ai.requests) {
      expect(request.body.tools).toBeUndefined();
      expect(JSON.stringify(request.body.messages)).toContain("<trouvaille>");
    }
    // Ce que Claude reçoit : la trouvaille et les noms des espaces et besoins ; jamais l'image.
    expect(JSON.stringify(ai.requests.at(-1)!.body)).not.toContain("/9j/");
  });

  it("modifier le titre d'une trouvaille rangée ne la remet pas « à trier »", async () => {
    const { id } = await createFind(db.pool, { title: "Poêle fictif", kind: "product", status: "shortlisted" }, "owner");
    await updateFind(db.pool, id, { title: "Poêle à bois fictif" }, "owner");
    expect((await getFind(db.pool, id))!).toMatchObject({ title: "Poêle à bois fictif", status: "shortlisted" });
  });

  it("Alex valide en corrigeant l'espace : la trouvaille quitte « À trier » ; une seconde validation est refusée", async () => {
    const lagon = (await inboxFinds(db.pool)).find((f) => f.url === "https://lagon.example.test/piscine")!;
    await acceptProposal(db.pool, lagon.id, { spaceId: piscine, status: "shortlisted" }, "owner");
    expect(await getFind(db.pool, lagon.id)).toMatchObject({
      status: "shortlisted",
      kind: "product",
      theme: "water",
      title: "Lagon fictif",
      spaceId: piscine,
      priceCents: 950_000,
    });
    await expect(acceptProposal(db.pool, lagon.id, {}, "owner")).rejects.toMatchObject({ code: "CONFLICT" });
    const idea = (await inboxFinds(db.pool))[0]!;
    await acceptProposal(db.pool, idea.id, {}, "owner");
    expect((await findCounts(db.pool)).inbox).toBe(0);
    const sorted = await listEvents(db.pool, { type: "homestead.find_changed" });
    expect(sorted.map((e) => e.payload)).toEqual(expect.arrayContaining([{ action: "sorted", kind: "product" }]));
  });

  it("une réponse illisible de Claude est retentée trois fois, puis Alex range lui-même", async () => {
    const find = await captureFind(db.pool, { input: "une douche à température précise" }, "app", "owner");
    for (let i = 0; i < 3; i++) {
      ai.queue.push(reply.text("pas du JSON"));
      await processFinds(db.pool, aiDeps(), actor, false, fakePreviewer({}));
    }
    expect(await getFind(db.pool, find.id)).toMatchObject({ proposalStatus: "failed", proposal: null });
    await expect(acceptProposal(db.pool, find.id, {}, "owner")).rejects.toThrow(/sorte/);
    await acceptProposal(db.pool, find.id, { kind: "idea", theme: "building" }, "owner");
    expect(await getFind(db.pool, find.id)).toMatchObject({ status: "to_review", kind: "idea", theme: "building" });
  });
});

describe("retrouver", () => {
  it("cherche par mot (titre, pour, site, rayon), thème, sorte et espace — un besoin rattache à ses espaces", async () => {
    const battery = await createFind(
      db.pool,
      {
        title: "Batterie murale fictive",
        kind: "product",
        theme: "energy",
        shelf: "Batteries — Maison",
        elementId: batterie,
        url: "https://batterie.example.test/",
        pros: "13,5 kWh\nApplication avancée",
        cons: "Prix élevé",
        price: 10_000,
      },
      "owner",
    );
    expect(battery.created).toBe(true);
    const titles = async (filters: Parameters<typeof listFinds>[1]) => (await listFinds(db.pool, filters)).map((f) => f.title);
    expect(await titles({ q: "application avancee" })).toEqual(["Batterie murale fictive"]);
    expect(await titles({ q: "batterie.example" })).toEqual(["Batterie murale fictive"]);
    expect(await titles({ q: "batteries" })).toContain("Batterie murale fictive");
    expect(await titles({ q: "sans chlore" })).toEqual(["Lagon fictif"]);
    expect(await titles({ theme: "water" })).toEqual(["Lagon fictif"]);
    expect(await titles({ kind: "idea" })).toEqual(expect.arrayContaining(["Mur de cartes anciennes à l'entrée"]));
    expect(await titles({ spaceId: cuisine })).toEqual(["Batterie murale fictive"]);
    expect(await titles({ status: "inbox" })).toEqual([]);
    // Les retenues passent devant.
    expect((await listFinds(db.pool))[0]!.title).toBe("Lagon fictif");
  });

  it("le plan 3D montre les trouvailles de l'espace (et de ses besoins) ; une trouvaille écartée n'y est pas", async () => {
    const part = await createPart(db.pool, { kind: "building", name: "Cuisine (plan)", x: 2, y: 2, spaceId: cuisine }, "owner");
    expect(part).toBeTruthy();
    const view = await loadPlanView(db.pool);
    expect(view.finds[cuisine]?.map((f) => f.title)).toEqual(["Batterie murale fictive"]);
    expect(view.finds[piscine]?.map((f) => f.title)).toEqual(["Lagon fictif"]);
    const lagon = (await listFinds(db.pool, { q: "lagon" }))[0]!;
    await updateFind(db.pool, lagon.id, { status: "rejected" }, "owner");
    expect((await loadPlanView(db.pool)).finds[piscine]).toBeUndefined();
  });

  it("modifier : un lien déjà pris est refusé ; changer de lien relance l'aperçu ; retirer libère le lien (audité)", async () => {
    const lagon = (await listFinds(db.pool, { q: "lagon" }))[0]!;
    const battery = (await listFinds(db.pool, { q: "batterie murale" }))[0]!;
    await expect(updateFind(db.pool, battery.id, { url: "https://lagon.example.test/piscine" }, "owner")).rejects.toMatchObject({
      code: "CONFLICT",
    });
    await updateFind(db.pool, battery.id, { url: "https://batterie.example.test/v2" }, "owner");
    expect(await getFind(db.pool, battery.id)).toMatchObject({ previewStatus: "pending", hasImage: false, site: "batterie.example.test" });
    await removeFind(db.pool, lagon.id, "owner");
    expect(await getFind(db.pool, lagon.id)).toBeNull();
    expect((await listAudit(db.pool, { limit: 200 })).filter((a) => a.action === "homestead.find_removed").map((a) => a.target)).toContain(
      lagon.id,
    );
    expect((await captureFind(db.pool, { input: "https://lagon.example.test/piscine" }, "share", "owner")).created).toBe(true);
  });
});

describe("terrains : ce que notait « Recherche d'endroit »", () => {
  it("pays, type de lieu, distance et risques se modifient", async () => {
    const plan = await buildFindsPlan(notion(), { places: ["lieux"] });
    await applyFindsPlan(db.pool, plan, "owner");
    const place = (await listListings(db.pool)).find((l) => l.title === "Vallée fictive")!;
    await updateListing(db.pool, place.id, { settlement: "village", resilientTo: ["drought"], distance: null }, "owner");
    expect((await listListings(db.pool)).find((l) => l.id === place.id)).toMatchObject({
      country: "Portugal",
      settlement: "village",
      resilientTo: ["drought"],
      distance: null,
      source: "notion",
      status: "to_visit",
    });
  });
});

// ── Import de Notion (faux Notion) ───────────────────────────────────────

const text = (value: string, extra: Record<string, unknown> = {}) => [{ plain_text: value, ...extra }];
const respond = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const CATALOGUE = "835076d7-e302-83ec-95dd-019044939174";
const CATEGORY = "61111111-1111-4111-8111-111111111111";
const pages: Record<string, unknown[]> = {
  "ds-equipements": [
    {
      id: "71111111-1111-4111-8111-111111111111",
      properties: {
        Nom: { type: "title", title: text("Poêle de masse fictif") },
        Statut: { type: "select", select: { name: "Shortlisté" } },
        URL: { type: "url", url: "https://poele.example.test/" },
        Catégorie: { type: "relation", relation: [{ id: CATEGORY.replaceAll("-", "") }] },
      },
    },
    {
      id: "72111111-1111-4111-8111-111111111111",
      properties: {
        Nom: { type: "title", title: text("Lagon (doublon d'un partage)") },
        URL: { type: "url", url: "https://lagon.example.test/piscine" },
      },
    },
  ],
  "ds-lieux": [
    {
      id: "81111111-1111-4111-8111-111111111111",
      properties: {
        Lieu: { type: "title", title: text("Vallée fictive") },
        Pays: { type: "select", select: { name: "Portugal" } },
        Statut: { type: "select", select: { name: "À visiter" } },
        "Résilient à ": { type: "multi_select", multi_select: [{ name: "Inondation" }] },
        "Distance Bruxelles + Transport": { type: "rich_text", rich_text: text("2 h 30 d'avion") },
        Isolement: { type: "select", select: { name: "Hameau" } },
      },
    },
  ],
};
const bullet = (id: string, rich: unknown[], hasChildren = false) => ({
  id,
  type: "bulleted_list_item",
  has_children: hasChildren,
  bulleted_list_item: { rich_text: rich },
});
const blocks: Record<string, unknown[]> = {
  [CATALOGUE]: [
    { id: "c1", type: "callout", has_children: true, callout: { rich_text: [] } },
    { id: "c2", type: "heading_2", has_children: false, heading_2: { rich_text: text("💧 Eau & Traitement") } },
    bullet(
      "c3",
      [
        { plain_text: "Récupérateur fictif", annotations: { bold: true } },
        { plain_text: " — eau de pluie : " },
        { plain_text: "https://pluie.example.test", href: "https://pluie.example.test" },
      ],
      true,
    ),
    { id: "c5", type: "heading_2", has_children: false, heading_2: { rich_text: text("💡 Pas chez moi mais idées de vente potentielle") } },
    bullet("c6", [{ plain_text: "Pommeau fictif", annotations: { bold: true } }]),
    { id: "c7", type: "image", has_children: false, image: {} },
  ],
  c1: [
    { id: "c1a", type: "heading_1", has_children: false, heading_1: { rich_text: text("Guide Esthétique") } },
    bullet("c1b", text("Style : gris, bois, verdure")),
  ],
  c3: [bullet("c4", text("✅ Gratuit une fois installé"))],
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

describe("import du reste du Homestead de Notion", () => {
  it("catalogue, équipements (rattachés à leur catégorie) et notes ; un lien déjà partagé garde sa fiche ; rejouable", async () => {
    // La catégorie a été importée au lot 7 : un élément qui garde l'identifiant de sa page.
    const category = await createElement(db.pool, { name: "Chauffage au bois" }, "owner", CATEGORY);
    const plan = await buildFindsPlan(notion(), { catalogue: [CATALOGUE], equipments: ["equipements"] });
    expect(plan.finds.map((f) => [f.kind, f.title, f.theme])).toEqual([
      ["product", "Poêle de masse fictif", null],
      ["product", "Lagon (doublon d'un partage)", null],
      ["product", "Récupérateur fictif", "water"],
    ]);
    expect(plan.notes.map((n) => n.title)).toEqual(["Guide esthétique du Homestead", "Idées de vente potentielle"]);
    expect(plan.ignored).toBe(1);

    const counts = await applyFindsPlan(db.pool, plan, "owner");
    expect(counts).toEqual({ finds: 2, places: 0, notes: 2, existing: 1 });
    const poele = (await listFinds(db.pool, { q: "poele" }))[0]!;
    expect(poele).toMatchObject({ status: "shortlisted", elementId: category, capturedVia: "notion", previewStatus: "pending" });
    const pluie = (await listFinds(db.pool, { q: "recuperateur" }))[0]!;
    expect(pluie).toMatchObject({
      theme: "water",
      notes: "eau de pluie",
      pros: "Gratuit une fois installé",
      url: "https://pluie.example.test/",
    });
    // Le partage d'avant l'import garde son titre (rien n'est écrasé).
    expect((await listFinds(db.pool, { status: "inbox" })).map((f) => f.title)).toContain("lagon.example.test");
    const notes = await listNotes(db.pool, {});
    expect(notes.find((n) => n.title === "Guide esthétique du Homestead")).toMatchObject({ pinned: true, category: "Homestead" });

    expect(await applyFindsPlan(db.pool, plan, "owner")).toEqual({ finds: 0, places: 0, notes: 0, existing: 5 });
    // Trois imports : les lieux, puis le catalogue deux fois.
    expect(await listEvents(db.pool, { type: "import.notion_finds_completed" })).toHaveLength(3);
  });
});
