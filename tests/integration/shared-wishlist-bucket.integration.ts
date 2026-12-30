import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runAction } from "@/actions/run";
import { applyBucketPlan, readDestinationPage } from "@/connectors/notion/bucket";
import type { NotionPage } from "@/connectors/notion/client";
import { addBucketItem, listBucket, listBucketDetails, setBucketDone } from "@/domains/halloffame/bucket";
import { listSharedBucket } from "@/domains/halloffame/shared-bucket";
import { listSharedWishes } from "@/domains/inventory/shared-wishlist";
import { createWish, listWishes, obtainWish } from "@/domains/inventory/wishes";
import { setMemberSpaces } from "@/domains/members/members";
import { withMemberScope } from "@/lib/db/member-scope";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * Wishlist et bucket list partagées avec les proches (lot 16, suite du 16
 * décembre), contre une vraie base et sous le rôle des proches :
 * - un proche voit les envies qu'Alex n'a pas encore ; « Je l'offre » se voit
 *   des autres proches, jamais d'Alex ;
 * - la bucket list se consulte seulement, avec les détails repris de Notion.
 */
let db: TestDatabase;
let bike = "";
let book = "";
let kept = "";
const camille = { kind: "member", userId: "camille", spaces: [] } as const;
const lea = { kind: "member", userId: "lea", spaces: [] } as const;
const noe = { kind: "member", userId: "noe", spaces: [] } as const;
const as = <T>(userId: string, read: Parameters<typeof withMemberScope<T>>[2]) => withMemberScope(db.pool, userId, read);

/** Une page de la base « Destinations » de Notion, réduite à ce que l'import lit. */
function destination(id: string, name: string, extra: Record<string, unknown> = {}): NotionPage {
  const multi = (values: string[]) => ({ type: "multi_select", multi_select: values.map((v) => ({ name: v })) });
  return {
    id,
    properties: {
      Name: { type: "title", title: [{ plain_text: name }] },
      Status: { type: "status", status: { name: "Want to go" } },
      Continent: multi(["Asia"]),
      Type: multi(["City Trip", "Culture"]),
      Budget: multi(["€€"]),
      "Time to Travel": multi(["Spring"]),
      Duration: multi(["Two weeks"]),
      Nights: { type: "number", number: 12 },
      Favorite: { type: "checkbox", checkbox: true },
      Booked: { type: "checkbox", checkbox: false },
      ...extra,
    },
  };
}

beforeAll(async () => {
  db = await createTestDatabase("shared_wishlist_bucket");
  for (const id of ["alex", "camille", "lea", "noe"]) {
    await db.pool.query(
      `INSERT INTO "user" (id, name, email, "emailVerified", "createdAt", "updatedAt") VALUES ($1, initcap($1), $1 || '@example.test', false, now(), now())`,
      [id],
    );
  }
  await setMemberSpaces(
    db.pool,
    "camille",
    [
      { space: "wishlist", level: "write" },
      { space: "bucket-list", level: "read" },
    ],
    "owner",
  );
  await setMemberSpaces(db.pool, "noe", [{ space: "wishlist", level: "write" }], "owner");
  await setMemberSpaces(db.pool, "lea", [{ space: "wishlist", level: "read" }], "owner");
  bike = await createWish(db.pool, { name: "Vélo fictif", notes: "Taille M", price: 450, priority: "high", category: "Sport" }, "owner");
  book = await createWish(db.pool, { name: "Livre fictif", priority: "someday", url: "https://boutique.example.test/livre" }, "owner");
  kept = await createWish(db.pool, { name: "Envie déjà obtenue", priority: "medium" }, "owner");
  await obtainWish(db.pool, kept, { toInventory: false }, "owner");
  await addBucketItem(db.pool, "Voir une aurore boréale (fictif)", "owner");
});
afterAll(async () => {
  await db?.drop();
});

describe("wishlist partagée", () => {
  it("un proche voit les envies qu'Alex n'a pas encore, les plus fortes d'abord", async () => {
    const wishes = await as("lea", (c) => listSharedWishes(c));
    expect(wishes.map((w) => [w.name, w.priorityLabel, w.priceCents, w.taken])).toEqual([
      ["Vélo fictif", "Alex très heureux", 45000, false],
      ["Livre fictif", "Quand je serai riche", null, false],
    ]);
    expect(wishes[0]!.notes).toBe("Taille M");
  });

  it("« Je l'offre » : les autres proches le voient, Alex jamais, et le journal ne dit pas quoi", async () => {
    await runAction(db.pool, camille, "wishlist.reserve", { wishId: bike });
    const forCamille = (await as("camille", (c) => listSharedWishes(c))).find((w) => w.id === bike)!;
    expect([forCamille.taken, forCamille.takenByMe, forCamille.takenBy]).toEqual([true, true, null]);
    const forLea = (await as("lea", (c) => listSharedWishes(c))).find((w) => w.id === bike)!;
    expect([forLea.taken, forLea.takenByMe, forLea.takenBy]).toEqual([true, false, "Camille"]);

    // Alex : ni sa wishlist, ni la fonction des proches, ni le journal ne trahissent la surprise.
    expect(JSON.stringify(await listWishes(db.pool))).not.toMatch(/camille|taken|reserv/i);
    expect((await db.pool.query(`SELECT count(*)::int AS n FROM sylas_shared_wishlist()`)).rows[0].n).toBe(0);
    const events = (await db.pool.query(`SELECT actor, item_id, payload FROM events WHERE type = 'member.wish_reserved'`)).rows;
    expect(events).toEqual([{ actor: "member:camille", item_id: null, payload: {} }]);
  });

  it("une envie ne se prend qu'une fois ; un proche en lecture seule ne prend rien", async () => {
    await expect(runAction(db.pool, noe, "wishlist.reserve", { wishId: bike })).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(runAction(db.pool, lea, "wishlist.reserve", { wishId: book })).rejects.toMatchObject({ code: "FORBIDDEN" });
    const forged = { ...lea, spaces: [{ space: "wishlist", level: "write" }] } as const;
    await expect(runAction(db.pool, forged, "wishlist.reserve", { wishId: book })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(runAction(db.pool, noe, "wishlist.reserve", { wishId: kept })).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("seul celui qui l'a prise la rend ; ensuite un autre peut la prendre", async () => {
    await expect(runAction(db.pool, noe, "wishlist.release", { wishId: bike })).rejects.toMatchObject({ code: "NOT_FOUND" });
    await runAction(db.pool, camille, "wishlist.release", { wishId: bike });
    await runAction(db.pool, noe, "wishlist.reserve", { wishId: bike });
    expect((await as("camille", (c) => listSharedWishes(c))).find((w) => w.id === bike)!.takenBy).toBe("Noe");
  });

  it("sous le rôle des proches, la table des envies prises reste fermée ; sans l'espace, rien", async () => {
    await expect(as("camille", (c) => c.query(`SELECT * FROM wish_reservations`))).rejects.toMatchObject({ code: "42501" });
    await expect(as("camille", (c) => c.query(`SELECT * FROM wishes`))).rejects.toMatchObject({ code: "42501" });
    await setMemberSpaces(db.pool, "lea", [], "owner");
    expect(await as("lea", (c) => listSharedWishes(c))).toEqual([]);
  });
});

describe("bucket list partagée et import de Notion", () => {
  it("lit une destination de Notion : statut, continent, type, budget, saison, durée, favori", () => {
    const unknown: string[] = [];
    const planned = readDestinationPage(
      destination("11111111-1111-4111-8111-111111111111", "Kyoto (fictif)", {
        Continent: { type: "multi_select", multi_select: [{ name: "Asia" }, { name: "Mars" }] },
      }),
      unknown,
    );
    expect(planned?.details).toMatchObject({
      status: "want",
      continents: ["asia"],
      tripTypes: ["city", "culture"],
      budget: "€€",
      seasons: ["spring"],
      durations: ["two-weeks"],
      nights: 12,
      favorite: true,
    });
    expect(unknown).toEqual(["Continent : Mars"]);
  });

  it("importe sans doublon ; une destination « Visited » arrive cochée ; cocher suit le statut", async () => {
    const plan = {
      destinations: [
        readDestinationPage(destination("22222222-2222-4222-8222-222222222222", "Lisbonne (fictif)"), [])!,
        readDestinationPage(
          destination("33333333-3333-4333-8333-333333333333", "Rome (fictif)", { Status: { type: "status", status: { name: "Visited" } } }),
          [],
        )!,
      ],
      unknown: [],
    };
    expect(await applyBucketPlan(db.pool, plan)).toEqual({ destinations: 2, existing: 0 });
    expect(await applyBucketPlan(db.pool, plan)).toEqual({ destinations: 0, existing: 2 });
    const lines = await listBucket(db.pool);
    expect(lines.find((l) => l.title === "Rome (fictif)")).toMatchObject({ done: true, doneOn: null });
    const lisbon = lines.find((l) => l.title === "Lisbonne (fictif)")!;
    await setBucketDone(db.pool, lisbon.id, true, "owner", "2026-12-16");
    expect((await listBucketDetails(db.pool)).get(lisbon.id)?.status).toBe("done");
    await setBucketDone(db.pool, lisbon.id, false, "owner");
    expect((await listBucketDetails(db.pool)).get(lisbon.id)?.status).toBe("want");
  });

  it("un proche consulte la bucket list avec ses étiquettes en français ; sans l'espace, rien", async () => {
    const lines = await as("camille", (c) => listSharedBucket(c));
    expect(lines.map((l) => [l.title, l.done])).toEqual([
      ["Lisbonne (fictif)", false],
      ["Voir une aurore boréale (fictif)", false],
      ["Rome (fictif)", true],
    ]);
    expect(lines[0]).toMatchObject({
      favorite: true,
      status: "Envie",
      tags: ["Asie", "Ville", "Culture", "€€", "Printemps", "Deux semaines"],
    });
    await expect(as("camille", (c) => c.query(`SELECT * FROM bucket_details`))).rejects.toMatchObject({ code: "42501" });
    expect(await as("noe", (c) => listSharedBucket(c))).toEqual([]);
  });

  it("la bucket list se consulte seulement : la base refuse l'écriture", async () => {
    await expect(setMemberSpaces(db.pool, "noe", [{ space: "bucket-list", level: "write" }], "owner")).rejects.toThrow();
  });
});
