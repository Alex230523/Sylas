import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { listAudit } from "@/lib/audit/audit";
import { generateKey, parseKeyring } from "@/lib/crypto/field-encryption";
import { listEvents } from "@/lib/events/events";
import { createItem } from "@/lib/items/items";
import { listLinks } from "@/lib/items/links";
import { listNotifications } from "@/lib/notifications/notifications";
import { addDays, localDate } from "@/lib/time";
import { overdueLoanReminders, warrantyReminders } from "@/automations/inventory-reminders";
import { createOpenLibrary } from "@/connectors/openlibrary";
import { NotionClient } from "@/connectors/notion/client";
import { applyInventoryPlan, buildInventoryPlan } from "@/connectors/notion/inventory";
import { createPerson } from "@/domains/crm/people";
import { storeInVault } from "@/domains/documents/documents";
import { createLifeGoal, listLifeGoals } from "@/domains/halloffame/goals";
import { yearStats } from "@/domains/halloffame/recap";
import {
  bookCounts,
  bookCover,
  booksReadBetween,
  checkCover,
  createBook,
  getBook,
  listBooks,
  removeBook,
  setBookCover,
  updateBook,
} from "@/domains/inventory/books";
import { closeLoan, listLoans, openLoan } from "@/domains/inventory/loans";
import {
  attachDocument,
  checkPhoto,
  createObject,
  detachDocument,
  getObject,
  linkPurchase,
  listObjects,
  objectDocuments,
  objectPhoto,
  objectPurchase,
  removeObject,
  setObjectPhoto,
  updateObject,
} from "@/domains/inventory/objects";
import { addBookByIsbn } from "@/domains/inventory/scan";
import { createWish, getWish, listWishes, obtainWish, updateWish } from "@/domains/inventory/wishes";
import { getTask } from "@/domains/tasks/tasks";
import { createTestDatabase, type TestDatabase } from "../support/database";
import { FAKE_COVER, FakeOpenLibrary } from "../support/fake-openlibrary";

/**
 * Inventaire (lot 8, ADR 0034) contre une vraie base, une fausse Open Library
 * et une fausse API Notion : livres (scan, ISBN, à la main, couverture, dates
 * de lecture), Hall of Fame (livres lus), objets (photo, facture, achat),
 * wishlist (« Je l'ai »), prêts (tâche de rappel, retour), règles « Fin de
 * garantie » et « Prêts en retard », import Notion. Données fictives.
 */
let db: TestDatabase;
let openLibrary: FakeOpenLibrary;
const keyring = parseKeyring(`test:${generateKey()}`);
const today = localDate();
const year = Number(today.slice(0, 4));
const source = () => createOpenLibrary({ baseUrl: openLibrary.url, coversUrl: openLibrary.url });

beforeAll(async () => {
  db = await createTestDatabase("inventaire");
  openLibrary = await new FakeOpenLibrary().start();
  await db.pool.query(
    `INSERT INTO connectors (id, kind, label, enabled, context_id, config) VALUES ('actual-perso', 'actual-budget', 'Perso', true, 'perso', '{"budgetName":"Perso"}')`,
  );
});

afterAll(async () => {
  await openLibrary?.stop();
  await db?.drop();
});

describe("livres", () => {
  it("ajoute un livre scanné : fiche et couverture d'Open Library, une seule fois par ISBN", async () => {
    const first = await addBookByIsbn(db.pool, source(), "2-07-036822-X", { status: "to_read" }, "owner");
    expect(first).toMatchObject({ found: true, created: true, title: "Le Jardin fictif" });
    const id = (first as { id: string }).id;
    expect(await getBook(db.pool, id)).toMatchObject({
      isbn13: "9782070368228",
      authors: ["Autrice Exemple"],
      publisher: "Éditions Exemple",
      publishedYear: 1972,
      pages: 320,
      hasCover: true,
      status: "to_read",
    });
    expect((await bookCover(db.pool, id))!.bytes.equals(FAKE_COVER)).toBe(true);
    // On n'envoie à Open Library que l'ISBN.
    expect(openLibrary.requests.every((r) => r.includes("9782070368228"))).toBe(true);

    expect(await addBookByIsbn(db.pool, source(), "9782070368228", {}, "owner")).toMatchObject({ found: true, created: false, id });
    expect(await addBookByIsbn(db.pool, source(), "9781234567897", {}, "owner")).toMatchObject({ found: true, created: true });
    expect(await addBookByIsbn(db.pool, source(), "9780306406157", {}, "owner")).toEqual({
      found: false,
      isbn13: "9780306406157",
      reason: "unknown",
    });
    openLibrary.down = true;
    expect(await addBookByIsbn(db.pool, source(), "9780306406157", {}, "owner")).toMatchObject({ found: false, reason: "unavailable" });
    openLibrary.down = false;
    expect(await addBookByIsbn(db.pool, null, "9780306406157", {}, "owner")).toMatchObject({ found: false, reason: "disabled" });
    await expect(addBookByIsbn(db.pool, source(), "5410041001204", {}, "owner")).rejects.toThrow(/ISBN/);

    const event = (await listEvents(db.pool, { type: "inventory.book_added", itemId: id }))[0]!;
    expect(event.payload).toEqual({ source: "openlibrary", format: "paper", status: "to_read" });
  });

  it("suit la lecture : commencer, finir, noter ; les livres lus comptent pour le Hall of Fame", async () => {
    const { id } = await createBook(db.pool, { title: "Roman fictif", authors: ["Auteur Fictif"], status: "to_read" }, "owner");
    await updateBook(db.pool, id, { status: "reading" }, "owner", today);
    expect(await getBook(db.pool, id)).toMatchObject({ status: "reading", startedOn: today, finishedOn: null });
    await updateBook(db.pool, id, { status: "read", rating: 4 }, "owner", today);
    expect(await getBook(db.pool, id)).toMatchObject({ status: "read", startedOn: today, finishedOn: today, rating: 4 });
    await expect(updateBook(db.pool, id, { startedOn: addDays(today, 1) }, "owner", today)).rejects.toThrow(/fin de lecture/);
    // Une modification partielle ne remet rien par défaut (état, format, auteurs).
    await updateBook(db.pool, id, { shelf: "Salon" }, "owner", today);
    expect(await getBook(db.pool, id)).toMatchObject({
      status: "read",
      format: "paper",
      authors: ["Auteur Fictif"],
      shelf: "Salon",
      rating: 4,
    });
    await expect(updateBook(db.pool, id, { isbn: "9782070368228" }, "owner")).rejects.toThrow(/déjà cet ISBN/);

    expect(await booksReadBetween(db.pool, `${year}-01-01`, `${year}-12-31`)).toBe(1);
    expect((await yearStats(db.pool, year, today)).booksRead).toBe(1);
    await createLifeGoal(db.pool, { title: "Lire un livre fictif", year, metric: "books", target: 1 }, "owner");
    const goal = (await listLifeGoals(db.pool, { year }, today)).find((g) => g.title === "Lire un livre fictif")!;
    expect(goal).toMatchObject({ value: 1 });

    expect((await listBooks(db.pool, { q: "fictif auteur" })).length).toBe(0);
    expect((await listBooks(db.pool, { q: "Auteur Fictif" })).map((b) => b.title).sort()).toEqual([
      "Livre sans couverture",
      "Roman fictif",
    ]);
    expect((await listBooks(db.pool, { q: "9782070368228" })).map((b) => b.title)).toEqual(["Le Jardin fictif"]);
    expect((await bookCounts(db.pool)).read).toBe(1);
  });

  it("refuse une couverture qui n'est pas une image, et retire un livre (l'ISBN est libéré)", async () => {
    const { id } = await createBook(db.pool, { title: "À retirer", isbn: "9780306406157" }, "owner");
    expect(() => checkCover(Buffer.from("<svg/>"))).toThrow(/JPEG/);
    await setBookCover(db.pool, id, checkCover(FAKE_COVER), "owner");
    expect((await getBook(db.pool, id))!.hasCover).toBe(true);
    await removeBook(db.pool, id, "owner");
    expect(await getBook(db.pool, id)).toBeNull();
    expect((await listAudit(db.pool, { limit: 3 })).some((a) => a.action === "inventory.book_removed")).toBe(true);
    expect((await createBook(db.pool, { title: "Rescanné", isbn: "9780306406157" }, "owner")).created).toBe(true);
  });
});

describe("objets", () => {
  it("garde la valeur, la photo, la facture et l'achat d'un objet", async () => {
    const id = await createObject(
      db.pool,
      {
        name: "Perceuse fictive",
        category: "outil",
        room: "Garage",
        brand: "Marque",
        serial: "SN-0001",
        price: 129.9,
        purchasedOn: addDays(today, -10),
        warrantyUntil: addDays(today, 700),
      },
      "owner",
    );
    expect(await getObject(db.pool, id)).toMatchObject({ priceCents: 12990, valueCents: null, room: "Garage", hasPhoto: false });
    await updateObject(db.pool, id, { value: 150 }, "owner");
    expect((await getObject(db.pool, id))!.valueCents).toBe(15000);
    expect((await listObjects(db.pool, { q: "marque" })).map((o) => o.id)).toEqual([id]);
    expect((await listObjects(db.pool, { room: "Salon" })).length).toBe(0);

    await setObjectPhoto(db.pool, id, checkPhoto(FAKE_COVER), "owner");
    expect((await objectPhoto(db.pool, id))!.type).toBe("image/png");
    expect(() => checkPhoto(Buffer.from("%PDF-1.4"))).toThrow(/JPEG/);

    const invoice = await storeInVault(
      db.pool,
      keyring,
      { title: "Facture perceuse fictive", category: "facture" },
      { name: "facture.pdf", bytes: Buffer.from("%PDF-1.4\n% facture fictive\n") },
      "owner",
    );
    await attachDocument(db.pool, id, invoice, "owner");
    expect((await objectDocuments(db.pool, id)).map((d) => d.title)).toEqual(["Facture perceuse fictive"]);
    await expect(attachDocument(db.pool, id, id, "owner")).rejects.toThrow(/document introuvable/);
    await detachDocument(db.pool, id, invoice, "owner");
    expect(await objectDocuments(db.pool, id)).toEqual([]);

    const tx = await createItem(
      db.pool,
      { kind: "transaction", title: "Magasin de bricolage fictif", source: "actual-perso", externalId: "t-inv" },
      "connector:actual-perso",
    );
    await db.pool.query(
      `INSERT INTO finance_transactions (item_id, connector_id, remote_id, account_remote_id, booked_on, amount_cents, payee, fingerprint)
       VALUES ($1, 'actual-perso', 't-inv', 'compte-courant', $2, -13490, 'Magasin de bricolage fictif', 't-inv')`,
      [tx.id, addDays(today, -9)],
    );
    let purchase = await objectPurchase(db.pool, id, today);
    expect(purchase.suggestions.map((t) => t.itemId)).toEqual([tx.id]);
    await linkPurchase(db.pool, id, tx.id, "owner");
    purchase = await objectPurchase(db.pool, id, today);
    expect(purchase.linked.map((t) => t.itemId)).toEqual([tx.id]);
    expect(purchase.suggestions).toEqual([]);

    // Les événements ne portent ni nom, ni prix, ni numéro de série.
    const saved = await listEvents(db.pool, { type: "inventory.object_saved", itemId: id });
    expect(JSON.stringify(saved.map((e) => e.payload))).not.toMatch(/Perceuse|SN-0001|129|150/);

    await removeObject(db.pool, id, "owner");
    expect(await getObject(db.pool, id)).toBeNull();
  });
});

describe("wishlist", () => {
  it("« Je l'ai » fait entrer l'envie dans l'inventaire, avec son prix, une seule fois", async () => {
    const id = await createWish(
      db.pool,
      { name: "Casque fictif", price: 199, priority: "high", url: "https://boutique.example.test/casque" },
      "owner",
    );
    expect((await listWishes(db.pool, { obtained: false })).map((w) => w.id)).toContain(id);
    // Plusieurs catégories, sans doublon ; la première est celle que voient les proches. L'ancien champ seul marche encore.
    const multi = await createWish(db.pool, { name: "Montre fictive", priority: "goal", categories: ["Sport", "Tech", "sport"] }, "owner");
    expect(await getWish(db.pool, multi)).toMatchObject({ priority: "goal", category: "Sport", categories: ["Sport", "Tech"] });
    await updateWish(db.pool, multi, { category: "Cadeau" }, "owner");
    expect(await getWish(db.pool, multi)).toMatchObject({ category: "Cadeau", categories: ["Cadeau"] });
    await updateWish(db.pool, multi, { categories: [] }, "owner");
    expect(await getWish(db.pool, multi)).toMatchObject({ category: null, categories: [] });
    await updateWish(db.pool, multi, { name: "Montre fictive 2" }, "owner");
    expect(await getWish(db.pool, multi)).toMatchObject({ name: "Montre fictive 2", priority: "goal", categories: [] });
    const { objectId } = await obtainWish(db.pool, id, { category: "electronique", room: "Bureau" }, "owner", today);
    expect(await getObject(db.pool, objectId!)).toMatchObject({
      name: "Casque fictif",
      priceCents: 19900,
      purchasedOn: today,
      room: "Bureau",
    });
    expect(await getWish(db.pool, id)).toMatchObject({ obtainedOn: today, objectId });
    expect((await listLinks(db.pool, objectId!)).some((l) => l.relation === "created_from" && l.item.id === id)).toBe(true);
    await expect(obtainWish(db.pool, id, {}, "owner")).rejects.toThrow(/déjà/);

    const course = await createWish(db.pool, { name: "Cours fictif" }, "owner");
    expect(await obtainWish(db.pool, course, { toInventory: false }, "owner")).toEqual({ objectId: null });
    await expect(createWish(db.pool, { name: "Lien douteux", url: "javascript:alert(1)" }, "owner")).rejects.toThrow();
  });
});

describe("prêts et rappels", () => {
  it("prête avec une tâche de rappel reliée à la personne, refuse un second prêt, et coche la tâche au retour", async () => {
    const person = await createPerson(db.pool, { givenName: "Sam", familyName: "Exemple", inICloud: false }, "owner");
    const { id: book } = await createBook(db.pool, { title: "Livre prêté fictif" }, "owner");
    const loanId = await openLoan(db.pool, book, { personId: person.id, dueOn: addDays(today, 14) }, "owner", today);
    const loan = (await listLoans(db.pool, { open: true })).find((l) => l.id === loanId)!;
    expect(loan).toMatchObject({ personName: "Sam Exemple", direction: "out", dueOn: addDays(today, 14) });
    const task = await getTask(db.pool, loan.taskId!);
    expect(task).toMatchObject({ title: "Récupérer « Livre prêté fictif » chez Sam Exemple", dueOn: addDays(today, 14) });
    expect((await listLinks(db.pool, loan.taskId!)).map((l) => l.item.id).sort()).toEqual([book, person.id].sort());
    expect((await getBook(db.pool, book))!.loanedTo).toBe("Sam Exemple");
    await expect(openLoan(db.pool, book, { personName: "Autre" }, "owner", today)).rejects.toThrow(/déjà prêté/);
    await expect(openLoan(db.pool, book, {}, "owner", today)).rejects.toThrow();

    await closeLoan(db.pool, loanId, "owner", today);
    expect((await getTask(db.pool, loan.taskId!))!.status).toBe("done");
    expect((await getBook(db.pool, book))!.loanedTo).toBeNull();
    await expect(closeLoan(db.pool, loanId, "owner", today)).rejects.toThrow(/déjà rendu/);
    // Un emprunt sans date : pas de tâche.
    const borrowed = await openLoan(db.pool, book, { direction: "in", personName: "Bibliothèque fictive" }, "owner", today);
    expect((await listLoans(db.pool, { open: true })).find((l) => l.id === borrowed)!.taskId).toBeNull();
  });

  it("« Prêts en retard » prévient une fois, sans nom ni titre dans la notification", async () => {
    const object = await createObject(db.pool, { name: "Tente fictive" }, "owner");
    await openLoan(
      db.pool,
      object,
      { personName: "Voisin fictif", lentOn: addDays(today, -20), dueOn: addDays(today, -2) },
      "owner",
      today,
    );
    const dry = await overdueLoanReminders(db.pool, "automation:prets-en-retard", today, true);
    expect(dry.loans).toEqual(["Tente fictive (Voisin fictif)"]);
    expect((await overdueLoanReminders(db.pool, "automation:prets-en-retard", today, false)).notified).toEqual([object]);
    expect((await overdueLoanReminders(db.pool, "automation:prets-en-retard", today, false)).notified).toEqual([]);
    const notice = (await listNotifications(db.pool, { limit: 1 }))[0]!;
    expect(notice.title).toBe("Un prêt aurait dû revenir");
    expect(`${notice.title} ${notice.body}`).not.toMatch(/Tente|Voisin/);
  });

  it("« Fin de garantie » crée une tâche une fois par date de fin, et rouvre si la date change", async () => {
    const id = await createObject(db.pool, { name: "Lave-linge fictif", warrantyUntil: addDays(today, 20) }, "owner");
    const first = await warrantyReminders(db.pool, "automation:fin-de-garantie", today, false);
    expect(first.created).toHaveLength(1);
    const task = await getTask(db.pool, first.created[0]!);
    expect(task).toMatchObject({ title: "Vérifier « Lave-linge fictif » avant la fin de garantie", dueOn: addDays(today, 13) });
    expect((await warrantyReminders(db.pool, "automation:fin-de-garantie", today, false)).created).toEqual([]);
    await updateObject(db.pool, id, { warrantyUntil: addDays(today, 25) }, "owner");
    expect((await warrantyReminders(db.pool, "automation:fin-de-garantie", today, false)).created).toHaveLength(1);
  });
});

describe("import Notion de la bibliothèque et de la wishlist", () => {
  const text = (value: string) => [{ plain_text: value }];
  const respond = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  const pages: Record<string, unknown> = {
    "a0000000-0000-4000-8000-000000000001": {
      id: "a0000000-0000-4000-8000-000000000001",
      properties: { Name: { type: "title", title: text("Autrice Notion") } },
    },
    "d0000000-0000-4000-8000-000000000001": {
      id: "d0000000-0000-4000-8000-000000000001",
      properties: { Name: { type: "title", title: text("Sport fictif") } },
    },
    "d0000000-0000-4000-8000-000000000002": {
      id: "d0000000-0000-4000-8000-000000000002",
      properties: { Name: { type: "title", title: text("Tech fictive") } },
    },
  };
  const fakeFetch: typeof fetch = async (input) => {
    const path = new URL(String(input)).pathname.replace("/v1", "");
    if (path === "/databases/bibliotheque")
      return respond({
        data_sources: [
          { id: "ds-livres", name: "Library" },
          { id: "ds-auteurs", name: "Authors" },
        ],
      });
    if (path === "/databases/envies") return respond({ data_sources: [{ id: "ds-envies", name: "My wishlist" }] });
    if (path === "/data_sources/ds-livres")
      return respond({
        id: "ds-livres",
        properties: { Name: { id: "t", type: "title" }, Status: { id: "s", type: "status" }, Author: { id: "a", type: "relation" } },
      });
    if (path === "/data_sources/ds-auteurs")
      return respond({ id: "ds-auteurs", properties: { Name: { id: "t", type: "title" }, Library: { id: "l", type: "relation" } } });
    if (path === "/data_sources/ds-envies") return respond({ id: "ds-envies", properties: { Name: { id: "t", type: "title" } } });
    if (path === "/data_sources/ds-livres/query") {
      return respond({
        results: [
          {
            id: "b0000000-0000-4000-8000-000000000001",
            properties: {
              Name: { type: "title", title: text("Livre Notion fictif") },
              Status: { type: "status", status: { name: "Read" } },
              Author: { type: "relation", relation: [{ id: "a0000000-0000-4000-8000-000000000001" }] },
              "Date Read": { type: "date", date: { start: "2025-05-01" } },
            },
          },
        ],
        has_more: false,
        next_cursor: null,
      });
    }
    if (path === "/data_sources/ds-auteurs/query")
      return respond({
        results: [{ id: "a0000000-0000-4000-8000-000000000001", properties: { Name: { type: "title", title: text("Autrice Notion") } } }],
        has_more: false,
        next_cursor: null,
      });
    if (path === "/data_sources/ds-envies/query") {
      return respond({
        results: [
          {
            id: "c0000000-0000-4000-8000-000000000001",
            properties: {
              Name: { type: "title", title: text("Envie Notion fictive") },
              Priority: { type: "select", select: { name: "Quand je serai riche" } },
              Price: { type: "number", number: 49 },
            },
          },
          {
            id: "c0000000-0000-4000-8000-000000000002",
            properties: {
              Name: { type: "title", title: text("Capteur Notion fictif") },
              Priority: { type: "select", select: { name: "Nécessité pour le travail" } },
              Category: {
                type: "relation",
                relation: [{ id: "d0000000-0000-4000-8000-000000000001" }, { id: "d0000000-0000-4000-8000-000000000002" }],
              },
            },
          },
        ],
        has_more: false,
        next_cursor: null,
      });
    }
    // SYLAS demande les pages reliées par leur identifiant sans tirets.
    const page = /^\/pages\/(.+)$/.exec(path);
    const wanted = page ? Object.keys(pages).find((id) => id.replace(/-/g, "") === page[1]!.replace(/-/g, "")) : undefined;
    if (wanted) return respond(pages[wanted]);
    return respond({ message: "introuvable" }, 404);
  };
  const notion = () => new NotionClient("secret-de-test", { fetch: fakeFetch, minIntervalMs: 0 });

  it("importe les livres (pas les auteurs) et les envies, rejouable", async () => {
    const plan = await buildInventoryPlan(notion(), { library: ["bibliotheque"], wishlist: ["envies"] }, today);
    expect(plan.books.map((b) => [b.title, b.authors, b.status, b.finishedOn])).toEqual([
      ["Livre Notion fictif", ["Autrice Notion"], "read", "2025-05-01"],
    ]);
    expect(await applyInventoryPlan(db.pool, plan, "owner")).toEqual({ books: 1, wishes: 2, existing: 0, refreshed: 0 });
    expect(await applyInventoryPlan(db.pool, plan, "owner")).toEqual({ books: 0, wishes: 0, existing: 3, refreshed: 0 });
    const book = (await listBooks(db.pool, { q: "Livre Notion" }))[0]!;
    expect(book).toMatchObject({ source: "notion", finishedOn: "2025-05-01" });
    expect((await listWishes(db.pool)).find((w) => w.name === "Envie Notion fictive")).toMatchObject({
      priority: "someday",
      priceCents: 4900,
    });
    // 30/12/2026 : chaque priorité d'Alex garde la sienne, et toutes les catégories reliées suivent.
    const sensor = (await listWishes(db.pool)).find((w) => w.name === "Capteur Notion fictif")!;
    const sensorExternal = (await db.pool.query<{ external_id: string }>(`SELECT external_id FROM items WHERE id = $1`, [sensor.id]))
      .rows[0]!.external_id;
    expect(sensor).toMatchObject({ priority: "work", category: "Sport fictif", categories: ["Sport fictif", "Tech fictive"] });

    // 01/01/2027 : une envie déjà ajoutée à la main sous le même nom n'est pas recréée par l'import.
    await db.pool.query(`UPDATE items SET external_id = NULL WHERE id = $1`, [sensor.id]);
    await updateWish(db.pool, sensor.id, { name: "  capteur notion   FICTIF " }, "owner");
    expect(await applyInventoryPlan(db.pool, plan, "owner")).toEqual({ books: 0, wishes: 0, existing: 3, refreshed: 0 });
    expect((await listWishes(db.pool)).filter((w) => /capteur notion/i.test(w.name))).toHaveLength(1);
    await updateWish(db.pool, sensor.id, { name: "Capteur Notion fictif" }, "owner");
    await db.pool.query(`UPDATE items SET external_id = $2 WHERE id = $1`, [sensor.id, sensorExternal]);

    // Une envie importée avant (priorité ramenée à « high », une seule catégorie) est remise au format de Notion…
    await db.pool.query(`UPDATE wishes SET priority = 'high', categories = ARRAY['Sport fictif'] WHERE item_id = $1`, [sensor.id]);
    expect(await applyInventoryPlan(db.pool, plan, "owner")).toMatchObject({ existing: 3, refreshed: 1 });
    expect(await getWish(db.pool, sensor.id)).toMatchObject({ priority: "work", categories: ["Sport fictif", "Tech fictive"] });
    // … mais pas celle qu'Alex a changée lui-même dans SYLAS.
    await updateWish(db.pool, sensor.id, { priority: "low", categories: ["Rangé par Alex"] }, "owner");
    expect(await applyInventoryPlan(db.pool, plan, "owner")).toMatchObject({ refreshed: 0 });
    expect(await getWish(db.pool, sensor.id)).toMatchObject({
      priority: "low",
      category: "Rangé par Alex",
      categories: ["Rangé par Alex"],
    });
  });
});

describe("scan d'un livre déjà là sans ISBN", () => {
  it("demande « c'est ce livre-ci ? », puis complète la fiche ou crée un autre livre", async () => {
    openLibrary.books.set("9782040000011", {
      title: "La Forêt fictive",
      authors: ["Camille Exemple"],
      publisher: "Éditions Exemple",
      publish_date: "2001",
      number_of_pages: 210,
      cover: true,
    });
    openLibrary.books.set("9782040000028", { title: "La forêt fictive", authors: ["Camille Exemple"], publish_date: "2015" });
    // Importé de Notion : un titre (sans article), un auteur abrégé, pas d'ISBN, une note d'Alex.
    const { id } = await createBook(
      db.pool,
      { title: "Forêt fictive", authors: ["C. Exemple"], status: "read", notes: "Offert par un ami." },
      "owner",
    );

    const asked = await addBookByIsbn(db.pool, source(), "9782040000011", {}, "owner");
    expect(asked).toMatchObject({
      found: false,
      reason: "maybe_duplicate",
      isbn13: "9782040000011",
      lookup: { title: "La Forêt fictive", authors: ["Camille Exemple"] },
      candidates: [{ id, title: "Forêt fictive" }],
    });

    // Oui : l'ISBN et ce qui manque complètent la fiche ; ce qu'Alex a saisi reste.
    expect(await addBookByIsbn(db.pool, source(), "9782040000011", { attachTo: id }, "owner")).toMatchObject({
      found: true,
      created: false,
      id,
    });
    expect(await getBook(db.pool, id)).toMatchObject({
      isbn13: "9782040000011",
      title: "Forêt fictive",
      authors: ["C. Exemple"],
      publisher: "Éditions Exemple",
      publishedYear: 2001,
      pages: 210,
      hasCover: true,
      status: "read",
    });
    // Le même ISBN, ensuite : le livre est reconnu.
    expect(await addBookByIsbn(db.pool, source(), "9782040000011", {}, "owner")).toMatchObject({ found: true, created: false, id });

    // Une autre édition, alors que la fiche a désormais un ISBN : rien à demander, un nouveau livre.
    expect(await addBookByIsbn(db.pool, source(), "9782040000028", {}, "owner")).toMatchObject({ found: true, created: true });

    // Non : un autre livre de même titre est créé.
    const { id: other } = await createBook(db.pool, { title: "Le Puits fictif", authors: [] }, "owner");
    openLibrary.books.set("9782040000035", { title: "Le Puits fictif", authors: ["Autre Auteur"] });
    expect(await addBookByIsbn(db.pool, source(), "9782040000035", {}, "owner")).toMatchObject({
      reason: "maybe_duplicate",
      candidates: [{ id: other }],
    });
    const created = await addBookByIsbn(db.pool, source(), "9782040000035", { newBook: true }, "owner");
    expect(created).toMatchObject({ found: true, created: true });
    expect((created as { id: string }).id).not.toBe(other);

    // Une fiche qui a déjà un ISBN ne se complète pas une seconde fois.
    await expect(addBookByIsbn(db.pool, source(), "9782040000042", { attachTo: id }, "owner")).rejects.toMatchObject({ code: "CONFLICT" });
    const events = await listEvents(db.pool, { type: "item.updated", itemId: id });
    expect(events.some((e) => JSON.stringify(e.payload) === JSON.stringify({ fields: ["isbn"] }))).toBe(true);
  });
});
