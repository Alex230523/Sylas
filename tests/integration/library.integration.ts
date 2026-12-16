import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { setApiKey } from "@/ai/settings";
import { generateKey, parseKeyring } from "@/lib/crypto/field-encryption";
import { listEvents } from "@/lib/events/events";
import { proposeGenres } from "@/automations/book-genres";
import { listShelves, setShelfLayout, updateShelf } from "@/domains/homestead/furniture";
import { archivePart, createPart, listParts, restorePart, updateHomeTerrain, updatePart } from "@/domains/homestead/plan";
import { loadPlanView } from "@/domains/homestead/plan-view";
import { createFlow } from "@/domains/homestead/plan-networks";
import { createBook, getBook, setBookCover, updateBook } from "@/domains/inventory/books";
import { acceptGenres, genreCounts, genreProposals } from "@/domains/inventory/genres";
import {
  applyShelving,
  furnitureFronts,
  furnitureView,
  libraryView,
  placeItem,
  placesOf,
  saveSpineColors,
  scanToShelf,
  shelvingProposal,
  unplaceItem,
} from "@/domains/inventory/library";
import type { BookSource } from "@/domains/inventory/scan";
import { createTestDatabase, type TestDatabase } from "../support/database";
import { FakeAnthropic, reply } from "../support/fake-anthropic";

/**
 * Lot 12 (ADR 0039) contre une vraie base : « Chez moi » à côté du Homestead,
 * meubles et étagères, placements (rang, déplacement, retrait), scan d'une
 * étagère, proposition de rangement par genre, genres proposés (sujets
 * d'Open Library simulés, faux Claude) et validés, couleur des dos.
 * Données fictives.
 */
let db: TestDatabase;
let ai: FakeAnthropic;
const keyring = parseKeyring(`test:${generateKey()}`);
const aiDeps = () => ({ keyring, env: { SYLAS_ANTHROPIC_BASE_URL: ai.url } });
const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1, 0, 1]);

let salon: string;
let biblio: string;
let homeBiblio: string;
const books: Record<string, string> = {};

/** Source de livres simulée : aucune requête vers Open Library. */
const source: BookSource & { subjectsAsked: string[] } = {
  subjectsAsked: [],
  async lookup(isbn) {
    this.subjectsAsked.push(isbn);
    if (isbn === "9780000000019")
      return {
        title: "Le potager fictif",
        authors: ["Jeanne Exemple"],
        publisher: null,
        publishedYear: 2020,
        pages: 200,
        hasCover: false,
        subjects: ["Gardening"],
      };
    if (isbn === "9780000000026")
      return {
        title: "Un roman fictif",
        authors: ["Marc Fictif"],
        publisher: null,
        publishedYear: 2021,
        pages: 300,
        hasCover: false,
        subjects: ["Accessible book"],
      };
    return null;
  },
  async cover() {
    return null;
  },
};

beforeAll(async () => {
  db = await createTestDatabase("library");
  ai = await new FakeAnthropic().start();
  // « Chez moi » : un logement, un salon, une bibliothèque de 2 colonnes × 3 étagères.
  await updateHomeTerrain(db.pool, { width: 14, depth: 10 }, "owner");
  const flat = await createPart(db.pool, { site: "home", kind: "building", name: "Appartement fictif", x: 1, y: 1, w: 12, d: 8 }, "owner");
  salon = await createPart(db.pool, { site: "home", kind: "room", name: "Salon fictif", parentId: flat, x: 1, y: 1, w: 6, d: 5 }, "owner");
  homeBiblio = await createPart(
    db.pool,
    {
      site: "home",
      kind: "furniture",
      name: "Bibliothèque du salon",
      parentId: salon,
      x: 1.2,
      y: 1.2,
      w: 1.6,
      d: 0.32,
      h: 1,
      layout: { columns: 2, rows: 3 },
    },
    "owner",
  );
  // Homestead : une bibliothèque dans un kiosque.
  const kiosk = await createPart(db.pool, { kind: "kiosk", name: "Kiosque fictif", x: 10, y: 10 }, "owner");
  biblio = await createPart(
    db.pool,
    { kind: "furniture", name: "Bibliothèque du kiosque", parentId: kiosk, x: 10.5, y: 10.5, w: 0.8, d: 0.3, h: 2 },
    "owner",
  );
  for (const [key, title, pages, genre] of [
    ["h1", "Histoire fictive", 400, "history"],
    ["h2", "Autre histoire", 200, "history"],
    ["c1", "Cuisine fictive", 150, "cooking"],
    ["x1", "Sans genre", 100, null],
  ] as const) {
    books[key] = (await createBook(db.pool, { title, authors: [`Auteur ${key}`], pages, genre: genre ?? undefined }, "owner")).id;
  }
});

afterAll(async () => {
  await ai?.stop();
  await db?.drop();
});

describe("deux maisons", () => {
  it("« Chez moi » a ses parties, sans espace, et ne se mélange pas au Homestead", async () => {
    const home = await listParts(db.pool, { site: "home" });
    expect(home.map((p) => p.kind).sort()).toEqual(["building", "furniture", "room"]);
    expect(home.every((p) => p.site === "home" && p.spaceId === null)).toBe(true);
    expect((await listParts(db.pool)).map((p) => p.kind).sort()).toEqual(["furniture", "kiosk"]);
    const view = await loadPlanView(db.pool, "home");
    expect(view).toMatchObject({ site: "home", terrain: { width: 14, depth: 10 }, lines: [], flows: [] });
    // Pas de planification ni de réseau pour « Chez moi ».
    await expect(
      createPart(db.pool, { site: "home", kind: "building", name: "Annexe", x: 2, y: 2, w: 3, d: 3, plan: true }, "owner"),
    ).rejects.toThrow(/ne se planifie pas/);
    await expect(
      createFlow(db.pool, { partId: salon, network: "power", direction: "consume", name: "Lampe", perDay: 1 }, "owner"),
    ).rejects.toThrow(/introuvable/);
    // Un meuble va dans une pièce de sa maison.
    await expect(createPart(db.pool, { kind: "furniture", name: "Égaré", parentId: salon, x: 1, y: 1 }, "owner")).rejects.toThrow(
      /même maison/,
    );
    await expect(createPart(db.pool, { site: "home", kind: "furniture", name: "Sans pièce", x: 1, y: 1 }, "owner")).rejects.toThrow(
      /pièce/,
    );
  });

  it("un meuble naît découpé en étagères à ses mesures", async () => {
    const shelves = await listShelves(db.pool, { partIds: [homeBiblio] });
    expect(shelves).toHaveLength(6);
    expect(shelves[0]).toMatchObject({ col: 0, row: 0, widthCm: 77, heightCm: 30.7, depthCm: 30 });
    // Par défaut : une colonne tous les 80 cm, une étagère tous les 33 cm.
    expect(await listShelves(db.pool, { partIds: [biblio] })).toHaveLength(6);
  });
});

describe("ranger", () => {
  it("pose, insère à un rang, déplace et retire ; les voisins se resserrent", async () => {
    const [s1, s2] = (await listShelves(db.pool, { partIds: [homeBiblio] })).map((s) => s.id);
    expect(await placeItem(db.pool, { itemId: books.h1!, shelfId: s1! }, "owner")).toBe(0);
    expect(await placeItem(db.pool, { itemId: books.h2!, shelfId: s1! }, "owner")).toBe(1);
    expect(await placeItem(db.pool, { itemId: books.c1!, shelfId: s1!, position: 0 }, "owner")).toBe(0);
    let view = await furnitureView(db.pool, homeBiblio);
    expect(view!.shelves[0]!.books.map((b) => b.title)).toEqual(["Cuisine fictive", "Histoire fictive", "Autre histoire"]);

    await placeItem(db.pool, { itemId: books.c1!, shelfId: s2! }, "owner");
    view = await furnitureView(db.pool, homeBiblio);
    expect(view!.shelves[0]!.books.map((b) => b.title)).toEqual(["Histoire fictive", "Autre histoire"]);
    expect(view!.shelves[1]!.books.map((b) => b.title)).toEqual(["Cuisine fictive"]);

    const places = await placesOf(db.pool, books.c1!);
    expect(places).toEqual([
      expect.objectContaining({
        site: "home",
        furnitureName: "Bibliothèque du salon",
        roomName: "Salon fictif",
        col: 0,
        row: 1,
        position: 0,
        columns: 2,
      }),
    ]);
    // La place prévue au Homestead est indépendante.
    const [k1] = (await listShelves(db.pool, { partIds: [biblio] })).map((s) => s.id);
    await placeItem(db.pool, { itemId: books.c1!, shelfId: k1! }, "owner");
    expect((await placesOf(db.pool, books.c1!)).map((p) => p.site).sort()).toEqual(["home", "homestead"]);

    await unplaceItem(db.pool, { itemId: books.h1!, site: "home" }, "owner");
    expect((await furnitureView(db.pool, homeBiblio))!.shelves[0]!.books.map((b) => b.title)).toEqual(["Autre histoire"]);
    expect((await libraryView(db.pool, "home")).unplaced.map((b) => b.title)).toEqual(["Histoire fictive", "Sans genre"]);

    // Une envie ne se range pas.
    const wish = (await createBook(db.pool, { title: "Envie fictive", status: "wishlist" }, "owner")).id;
    await expect(placeItem(db.pool, { itemId: wish, shelfId: s1! }, "owner")).rejects.toThrow(/envie/);

    const events = await listEvents(db.pool, { type: "inventory.placement_changed" });
    expect(events.map((e) => e.payload)).toEqual(expect.arrayContaining([{ action: "moved", site: "home", count: 1 }]));
    expect(JSON.stringify(events.map((e) => e.payload))).not.toMatch(/fictive|histoire|salon/i);
  });

  it("scanner une étagère : un livre connu ou ajouté depuis Open Library se pose au bout", async () => {
    const shelves = await listShelves(db.pool, { partIds: [homeBiblio] });
    const last = shelves.at(-1)!.id;
    const added = await scanToShelf(db.pool, source, { shelfId: last, isbn: "978-0-00-000001-9" }, "owner");
    expect(added).toMatchObject({ found: true, created: true, title: "Le potager fictif", position: 0, overflowMm: 0, tooTall: false });
    const again = await scanToShelf(db.pool, source, { shelfId: last, isbn: "9780000000019" }, "owner");
    expect(again).toMatchObject({ found: true, created: false, position: 0 });
    expect(await scanToShelf(db.pool, source, { shelfId: last, isbn: "9780000000033" }, "owner")).toMatchObject({
      found: false,
      reason: "unknown",
    });
    // Les sujets d'Open Library sont gardés avec la fiche.
    const book = (await getBook(db.pool, (added as { id: string }).id))!;
    books.p1 = book.id;
  });

  it("redécouper un meuble garde les cases qui restent et rend les autres livres « à ranger »", async () => {
    const before = await listShelves(db.pool, { partIds: [homeBiblio] });
    const lastShelf = before.at(-1)!;
    expect(await setShelfLayout(db.pool, homeBiblio, { columns: 1, rows: 3 }, "owner")).toEqual({ released: 1 });
    const after = await listShelves(db.pool, { partIds: [homeBiblio] });
    expect(after).toHaveLength(3);
    expect(after[0]!.id).toBe(before[0]!.id);
    expect(after.map((s) => s.id)).not.toContain(lastShelf.id);
    expect(after[0]!.widthCm).toBe(156);
    // Agrandir le meuble garde la découpe et les livres.
    await updatePart(db.pool, homeBiblio, { h: 1.3 }, "owner");
    const taller = await listShelves(db.pool, { partIds: [homeBiblio] });
    expect(taller.map((s) => s.id)).toEqual(after.map((s) => s.id));
    expect(taller[0]!.heightCm).toBe(40.7);
  });

  it("retirer la pièce retire ses meubles ; les livres gardent leur place, retrouvée en la remettant", async () => {
    await archivePart(db.pool, salon, "owner");
    expect((await libraryView(db.pool, "home")).furniture).toEqual([]);
    expect(await placesOf(db.pool, books.h2!)).toEqual([]);
    await restorePart(db.pool, salon, "owner");
    expect((await placesOf(db.pool, books.h2!)).map((p) => p.furnitureName)).toEqual(["Bibliothèque du salon"]);
  });
});

describe("proposition de rangement", () => {
  it("propose sans rien écrire, puis applique : genres posés sur les étagères, livres rangés par genre", async () => {
    const shelves = await listShelves(db.pool, { partIds: [biblio] });
    await updateShelf(db.pool, shelves[0]!.id, { genre: "history" }, "owner");
    const preview = await shelvingProposal(db.pool, { site: "homestead", keepPlaced: false });
    const titleOf = (id: string) => preview.books.get(id)!.title;
    const onFirst = preview.placements.filter((p) => p.shelfId === shelves[0]!.id).map((p) => titleOf(p.bookId));
    expect(onFirst).toEqual(["Histoire fictive", "Autre histoire"]);
    expect(preview.labels.map((l) => l.genre)).toContain("cooking");
    expect(await placesOf(db.pool, books.h1!)).toEqual([]);

    const applied = await applyShelving(db.pool, { site: "homestead", keepPlaced: false }, "owner");
    expect(applied.placed).toBe(preview.placements.length);
    expect((await placesOf(db.pool, books.h1!)).map((p) => [p.site, p.row])).toEqual([["homestead", 0]]);
    const labeled = await listShelves(db.pool, { partIds: [biblio] });
    expect(labeled.filter((s) => s.genre).map((s) => s.genre)).toEqual(expect.arrayContaining(["history", "cooking"]));
    // « Chez moi » n'a pas bougé.
    expect((await placesOf(db.pool, books.h2!)).filter((p) => p.site === "home")).toHaveLength(1);
    const fronts = await furnitureFronts(db.pool, "homestead");
    expect(fronts[biblio]![0]!.spines).toHaveLength(2);
  });
});

describe("genres", () => {
  it("Open Library d'abord ; Claude (titre et auteur seulement) quand c'est flou ; rien sans clé", async () => {
    const roman = (await createBook(db.pool, { title: "Un roman fictif", isbn: "9780000000026", authors: ["Marc Fictif"] }, "owner")).id;
    // Sans clé : le potager a sa proposition (Open Library), les autres attendent.
    let run = await proposeGenres(db.pool, aiDeps(), "automation:genres-livres", false, source);
    expect(run.fromOpenLibrary).toBe(1);
    expect(run.waiting).toBeGreaterThan(0);
    expect(await getBook(db.pool, books.p1!)).toMatchObject({ genreProposal: "nature", genreSource: "openlibrary", genre: null });

    await setApiKey(db.pool, keyring, ai.apiKey, "owner");
    // Dans l'ordre d'arrivée : « Sans genre », l'envie, puis le roman.
    ai.queue.push(
      reply.json({ genre: "other", confidence: "low" }),
      reply.json({ genre: "other", confidence: "low" }),
      reply.json({ genre: "novel", confidence: "high" }),
    );
    run = await proposeGenres(db.pool, aiDeps(), "automation:genres-livres", false, source);
    expect(run.fromClaude).toHaveLength(3);
    const sent = JSON.stringify(ai.requests.map((r) => r.body.messages));
    expect(sent).toContain("<livre>");
    expect(sent).toContain("Un roman fictif");
    expect(sent).not.toMatch(/Salon|Bibliothèque du|to_read|9780000000026/);
    expect((await getBook(db.pool, roman))!.genreProposal).toBe("novel");

    const proposals = await genreProposals(db.pool);
    expect(proposals.map((p) => p.source).sort()).toEqual(["claude", "claude", "claude", "openlibrary"]);
    expect(await genreCounts(db.pool)).toEqual({ withoutGenre: 4, proposals: 4 });
    // Alex corrige le roman (c'est un polar) et valide le reste.
    expect(
      await acceptGenres(
        db.pool,
        proposals.map((p) => ({ id: p.id, genre: p.id === roman ? "crime" : p.proposal })),
        "owner",
      ),
    ).toBe(4);
    expect(await getBook(db.pool, roman)).toMatchObject({ genre: "crime", genreProposal: null });
    expect(await genreCounts(db.pool)).toEqual({ withoutGenre: 0, proposals: 0 });
    // Plus rien à proposer : un genre posé n'est jamais remplacé par le worker.
    expect((await proposeGenres(db.pool, aiDeps(), "automation:genres-livres", true, source)).planned).toBe(0);
    await updateBook(db.pool, books.x1!, { genre: "art" }, "owner");
    expect((await listEvents(db.pool, { type: "inventory.genre_set" })).map((e) => e.payload)).toEqual(
      expect.arrayContaining([
        { via: "proposal", count: 4 },
        { via: "manual", count: 1 },
      ]),
    );
  });

  it("couleur des dos : posée une fois, effacée quand la couverture change", async () => {
    await setBookCover(db.pool, books.h1!, { bytes: jpeg, type: "image/jpeg" }, "owner");
    expect(
      await saveSpineColors(
        db.pool,
        [
          { id: books.h1!, color: "#2f4a63" },
          { id: books.h2!, color: "#7a4e3a" },
        ],
        "owner",
      ),
    ).toBe(1);
    expect(await saveSpineColors(db.pool, [{ id: books.h1!, color: "#000000" }], "owner")).toBe(0);
    const spine = async () => (await furnitureView(db.pool, biblio))!.shelves[0]!.books[0]!.spineColor;
    expect(await spine()).toBe("#2f4a63");
    await setBookCover(db.pool, books.h1!, { bytes: jpeg, type: "image/jpeg" }, "owner");
    expect(await spine()).toBeNull();
  });
});
