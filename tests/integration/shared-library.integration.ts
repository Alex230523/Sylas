import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runAction } from "@/actions/run";
import { checkCover, createBook } from "@/domains/inventory/books";
import { openLoan } from "@/domains/inventory/loans";
import { listSharedBooks, sharedBookCover } from "@/domains/inventory/shared-library";
import { setMemberSpaces } from "@/domains/members/members";
import { getTask } from "@/domains/tasks/tasks";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * L'espace « Livres » des proches (lot 16, partie 2) contre une vraie base :
 * ce qu'un proche voit, ce qu'il ne voit jamais, et ses demandes d'emprunt.
 * Les espaces sont relus en base à chaque action : ceux d'un principal forgé
 * ne comptent pas.
 */
let db: TestDatabase;
let owned = "";
let lent = "";
let wish = "";
const camille = { kind: "member", userId: "camille", spaces: [] } as const;
const lea = { kind: "member", userId: "lea", spaces: [] } as const;
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]);

async function addUser(id: string): Promise<void> {
  await db.pool.query(
    `INSERT INTO "user" (id, name, email, "emailVerified", "createdAt", "updatedAt") VALUES ($1, initcap($1), $1 || '@example.test', false, now(), now())`,
    [id],
  );
}

beforeAll(async () => {
  db = await createTestDatabase("shared_library");
  for (const id of ["alex", "camille", "lea"]) await addUser(id);
  await setMemberSpaces(db.pool, "camille", [{ space: "livres", level: "write" }], "owner");
  await setMemberSpaces(db.pool, "lea", [{ space: "livres", level: "read" }], "owner");
  owned = (
    await createBook(
      db.pool,
      { title: "Roman fictif", authors: ["Autrice Fictive"], status: "read", rating: 2, notes: "Note privée d'Alex" },
      "owner",
      {
        cover: checkCover(JPEG),
      },
    )
  ).id;
  lent = (await createBook(db.pool, { title: "Essai fictif", status: "to_read" }, "owner")).id;
  await openLoan(db.pool, lent, { personName: "Voisin fictif" }, "owner");
  wish = (await createBook(db.pool, { title: "Envie secrète", status: "wishlist" }, "owner", { cover: checkCover(JPEG) })).id;
});
afterAll(async () => {
  await db?.drop();
});

describe("ce qu'un proche voit", () => {
  it("les livres d'Alex, sans ses envies, ses notes, sa note ni à qui un livre est prêté", async () => {
    const books = await listSharedBooks(db.pool, "camille");
    expect(books.map((b) => [b.title, b.available])).toEqual([
      ["Essai fictif", false],
      ["Roman fictif", true],
    ]);
    const text = JSON.stringify(books);
    for (const secret of ["Note privée", "Voisin fictif", "Envie secrète", "rating", "status"]) expect(text).not.toContain(secret);
    expect(await sharedBookCover(db.pool, owned)).not.toBeNull();
    expect(await sharedBookCover(db.pool, wish)).toBeNull();
    expect((await listSharedBooks(db.pool, "camille", { q: "roman" })).map((b) => b.title)).toEqual(["Roman fictif"]);
  });
});

describe("demander un livre", () => {
  it("devient une tâche « à trier » pour Alex, au nom du proche ; une seule demande en cours", async () => {
    const { requestId } = await runAction(db.pool, camille, "library.borrow.request", { bookId: owned });
    const request = (
      await db.pool.query<{ task_item_id: string }>(`SELECT task_item_id FROM member_book_requests WHERE id = $1`, [requestId])
    ).rows[0]!;
    const task = await getTask(db.pool, request.task_item_id);
    expect(task).toMatchObject({ title: "Prêter « Roman fictif » à Camille", status: "inbox" });
    const event = (await db.pool.query(`SELECT actor, payload FROM events WHERE type = 'member.book_requested'`)).rows;
    expect(event).toEqual([{ actor: "member:camille", payload: { requestId } }]);
    expect((await listSharedBooks(db.pool, "camille")).find((b) => b.id === owned)?.requested).toBe(true);
    expect((await listSharedBooks(db.pool, "lea")).find((b) => b.id === owned)?.requested).toBe(false);
    await expect(runAction(db.pool, camille, "library.borrow.request", { bookId: owned })).rejects.toMatchObject({ code: "CONFLICT" });
  });

  it("refuse un livre déjà prêté, une envie, un proche en lecture seule, une IA et Alex lui-même", async () => {
    await expect(runAction(db.pool, camille, "library.borrow.request", { bookId: lent })).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(runAction(db.pool, camille, "library.borrow.request", { bookId: wish })).rejects.toMatchObject({ code: "NOT_FOUND" });
    // Léa ne lit que : même un principal qui prétend l'écriture est relu en base.
    const forged = { ...lea, spaces: [{ space: "livres", level: "write" }] } as const;
    await expect(runAction(db.pool, forged, "library.borrow.request", { bookId: owned })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      runAction(db.pool, { kind: "agent", agentId: "assistant" }, "library.borrow.request", { bookId: owned }),
    ).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await expect(runAction(db.pool, { kind: "owner" }, "library.borrow.request", { bookId: owned })).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
  });

  it("le proche retire sa demande : la tâche d'Alex s'annule ; un prêt clôt la demande suivante", async () => {
    const taskId = (
      await db.pool.query<{ task_item_id: string }>(`SELECT task_item_id FROM member_book_requests WHERE cancelled_at IS NULL`)
    ).rows[0]!.task_item_id;
    await runAction(db.pool, camille, "library.borrow.cancel", { bookId: owned });
    expect((await getTask(db.pool, taskId))?.status).toBe("cancelled");
    await expect(runAction(db.pool, camille, "library.borrow.cancel", { bookId: owned })).rejects.toMatchObject({ code: "NOT_FOUND" });

    await runAction(db.pool, camille, "library.borrow.request", { bookId: owned });
    await openLoan(db.pool, owned, { personName: "Camille" }, "owner");
    const book = (await listSharedBooks(db.pool, "camille")).find((b) => b.id === owned);
    expect(book).toMatchObject({ available: false, requested: false });
  });

  it("un espace refermé par Alex vaut tout de suite", async () => {
    await setMemberSpaces(db.pool, "camille", [], "owner");
    await expect(runAction(db.pool, camille, "library.borrow.request", { bookId: lent })).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});
