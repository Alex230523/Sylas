import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  claimPublicWish,
  createShareLink,
  listShareLinks,
  publicWishlist,
  resetPublicClaims,
  revokeShareLink,
} from "@/domains/inventory/public-wishlist";
import { publicWishlistHtml } from "@/domains/inventory/public-wishlist-page";
import { createWish, listWishes, obtainWish } from "@/domains/inventory/wishes";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * La wishlist partagée par un lien, sans compte (30/12/2026), contre une vraie base : le jeton est le seul droit, une
 * envie n'est prise qu'une fois, et rien de ce qui est pris ne remonte vers Alex. Envies fictives.
 */
let db: TestDatabase;
const owner = "owner" as const;
const ids: Record<string, string> = {};
let token = "";
let linkId = "";

beforeAll(async () => {
  db = await createTestDatabase("wishlist_lien");
  ids.watch = await createWish(
    db.pool,
    { name: "Montre fictive", price: 219.99, priority: "high", categories: ["Sport"], url: "https://boutique.example.test/montre" },
    owner,
  );
  ids.book = await createWish(db.pool, { name: "Livre <b>fictif</b>", notes: 'Édition "poche" & reliée', priority: "someday" }, owner);
  ids.got = await createWish(db.pool, { name: "Déjà obtenue", priority: "medium" }, owner);
  await obtainWish(db.pool, ids.got!, { toInventory: false }, owner);
  ({ token, id: linkId } = await createShareLink(db.pool, { label: "Famille" }, owner));
});
afterAll(() => db?.drop());

describe("wishlist par un lien", () => {
  it("le lien est un secret : seule son empreinte est gardée, et un mauvais jeton n'ouvre rien", async () => {
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const stored = (await db.pool.query(`SELECT token_hash, label FROM wish_share_links`)).rows;
    expect(stored).toEqual([{ token_hash: expect.stringMatching(/^[0-9a-f]{64}$/), label: "Famille" }]);
    expect(JSON.stringify(stored)).not.toContain(token);
    expect((await listShareLinks(db.pool)).map((l) => [l.label, l.revokedAt])).toEqual([["Famille", null]]);
    for (const bad of ["", "court", `${token}x`, token.slice(0, 42) + (token.endsWith("A") ? "B" : "A"), "'; DROP TABLE wishes; --"]) {
      await expect(publicWishlist(db.pool, bad)).rejects.toThrow(/lien introuvable/);
      await expect(claimPublicWish(db.pool, bad, { wishId: ids.watch! })).rejects.toThrow(/lien introuvable/);
    }
  });

  it("le visiteur voit les envies ouvertes, les plus voulues d'abord ; pas celles déjà obtenues", async () => {
    expect((await publicWishlist(db.pool, token)).map((w) => [w.name, w.priorityLabel, w.priceCents, w.categories, w.taken])).toEqual([
      ["Montre fictive", "Alex très heureux", 21999, ["Sport"], false],
      ["Livre <b>fictif</b>", "Quand je serai riche", null, [], false],
    ]);
  });

  it("« Je le prends » : une seule fois, le prénom pour les autres, et rien pour Alex", async () => {
    await claimPublicWish(db.pool, token, { wishId: ids.watch!, name: "  Camille   Fictive " });
    await expect(claimPublicWish(db.pool, token, { wishId: ids.watch!, name: "Sam" })).rejects.toThrow(/déjà prise/);
    await expect(claimPublicWish(db.pool, token, { wishId: ids.got! })).rejects.toThrow(/envie introuvable/);
    expect((await publicWishlist(db.pool, token)).find((w) => w.id === ids.watch)).toMatchObject({
      taken: true,
      takenBy: "Camille Fictive",
    });
    // Ce que voit Alex ne change pas, et le journal ne dit ni quelle envie ni qui.
    const mine = await listWishes(db.pool);
    expect(JSON.stringify(mine)).not.toMatch(/Camille|taken/);
    const event = (await db.pool.query(`SELECT item_id, payload FROM events WHERE type = 'member.wish_reserved' ORDER BY id DESC LIMIT 1`))
      .rows[0];
    expect(event).toEqual({ item_id: null, payload: {} });
  });

  it("la page est un HTML sans script, où tout texte de la base est échappé", async () => {
    const html = publicWishlistHtml({
      owner: "Alex",
      action: `/api/w/${token}`,
      wishes: await publicWishlist(db.pool, token),
      notice: "pris",
    });
    expect(html).not.toMatch(/<script|onclick=|javascript:/i);
    expect(html).toContain("Livre &lt;b&gt;fictif&lt;/b&gt;");
    expect(html).toContain("Édition &quot;poche&quot; &amp; reliée");
    expect(html).toContain("Déjà pris par Camille Fictive");
    expect(html).toContain('href="https://boutique.example.test/montre"');
    expect(html).toContain("219,99 €");
    // Un seul formulaire : l'envie encore libre.
    expect(html.match(/<form /g)).toHaveLength(1);
    expect(html).toContain("C&#39;est noté");
  });

  it("remettre à zéro efface sans montrer ; retirer le lien le ferme, et dix liens actifs au plus", async () => {
    await resetPublicClaims(db.pool, owner);
    expect((await publicWishlist(db.pool, token)).every((w) => !w.taken)).toBe(true);
    await claimPublicWish(db.pool, token, { wishId: ids.book! });
    await revokeShareLink(db.pool, linkId, owner);
    await expect(publicWishlist(db.pool, token)).rejects.toThrow(/lien introuvable/);
    await expect(revokeShareLink(db.pool, linkId, owner)).rejects.toThrow(/déjà retiré/);
    // Ce qui a été pris par un lien retiré reste pris : le cadeau est peut-être acheté.
    const again = await createShareLink(db.pool, { label: "Amis" }, owner);
    expect((await publicWishlist(db.pool, again.token)).find((w) => w.id === ids.book)).toMatchObject({ taken: true, takenBy: null });
    for (let i = 0; i < 9; i++) await createShareLink(db.pool, { label: `Lien ${i}` }, owner);
    await expect(createShareLink(db.pool, { label: "De trop" }, owner)).rejects.toThrow(/dix liens/);
    expect(
      (await db.pool.query(`SELECT count(*)::int AS n FROM audit_log WHERE action LIKE 'inventory.wishlist_%'`)).rows[0].n,
    ).toBeGreaterThanOrEqual(12);
  });
});
