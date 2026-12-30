import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import { audit, type Actor } from "../../lib/audit/audit";
import { withTransaction, type Queryable } from "../../lib/db";
import { AppError } from "../../lib/errors";
import { emitEvent } from "../../lib/events/events";
import { WISH_PRIORITIES, WISH_PRIORITY_IDS, type WishPriority } from "./format";

/**
 * La wishlist partagée par un lien, sans compte (30/12/2026, demande d'Alex). Qui a le lien voit les envies
 * ouvertes et coche « je l'ai pris » ; les autres visiteurs et les proches le voient.
 *
 * La règle d'or reste celle de `shared-wishlist.ts` : **Alex ne voit jamais ce qui est pris**. Aucune page, route ni
 * notification d'Alex ne lit `wish_public_claims` ; il sait seulement combien de liens existent, et peut tout remettre
 * à zéro sans rien voir. Le lien est un secret de 256 bits : seule son empreinte est gardée, et il n'est montré
 * qu'une fois, à sa création.
 */
const TOKEN = /^[A-Za-z0-9_-]{43}$/;
const hashOf = (token: string) => createHash("sha256").update(token).digest("hex");

export type ShareLink = { id: string; label: string; createdAt: Date; revokedAt: Date | null };

export async function listShareLinks(db: Queryable): Promise<ShareLink[]> {
  return (
    await db.query<{ id: string; label: string; created_at: Date; revoked_at: Date | null }>(
      `SELECT id, label, created_at, revoked_at FROM wish_share_links ORDER BY revoked_at NULLS FIRST, created_at DESC LIMIT 50`,
    )
  ).rows.map((r) => ({ id: r.id, label: r.label, createdAt: r.created_at, revokedAt: r.revoked_at }));
}

export const shareLinkInputSchema = z.object({ label: z.string().trim().min(1).max(80) });

/** Crée un lien. Le jeton rendu ici ne peut plus être relu ensuite : à copier tout de suite. */
export async function createShareLink(
  db: Queryable,
  input: z.input<typeof shareLinkInputSchema>,
  actor: Actor,
): Promise<{ id: string; token: string }> {
  const { label } = shareLinkInputSchema.parse(input);
  const token = randomBytes(32).toString("base64url");
  return withTransaction(db, async (client) => {
    const active = await client.query(`SELECT 1 FROM wish_share_links WHERE revoked_at IS NULL`);
    if ((active.rowCount ?? 0) >= 10) throw new AppError("CONFLICT", "dix liens actifs au plus : retire-en un d'abord");
    const id = (
      await client.query<{ id: string }>(`INSERT INTO wish_share_links (token_hash, label) VALUES ($1, $2) RETURNING id`, [
        hashOf(token),
        label,
      ])
    ).rows[0]!.id;
    await emitEvent(client, { type: "inventory.wishlist_link_changed", actor, payload: { action: "created" } });
    await audit(client, { actor, action: "inventory.wishlist_link_created", target: id });
    return { id, token };
  });
}

/** Retire un lien : il ne s'ouvre plus. Ce qui avait été pris par ce lien reste pris (les cadeaux sont peut-être achetés). */
export async function revokeShareLink(db: Queryable, id: string, actor: Actor): Promise<void> {
  await withTransaction(db, async (client) => {
    const done = await client.query(`UPDATE wish_share_links SET revoked_at = now() WHERE id = $1 AND revoked_at IS NULL`, [id]);
    if (!done.rowCount) throw new AppError("NOT_FOUND", "lien introuvable ou déjà retiré");
    await emitEvent(client, { type: "inventory.wishlist_link_changed", actor, payload: { action: "revoked" } });
    await audit(client, { actor, action: "inventory.wishlist_link_revoked", target: id });
  });
}

/**
 * « Tout remettre à zéro » : efface ce que les visiteurs des liens ont coché, sans le montrer à Alex ni le compter
 * pour lui (un nombre lui dirait déjà quelque chose).
 */
export async function resetPublicClaims(db: Queryable, actor: Actor): Promise<void> {
  await withTransaction(db, async (client) => {
    await client.query(`DELETE FROM wish_public_claims`);
    await emitEvent(client, { type: "inventory.wishlist_link_changed", actor, payload: { action: "claims_reset" } });
    await audit(client, { actor, action: "inventory.wishlist_claims_reset" });
  });
}

// ── Côté visiteur : tout passe par le jeton ─────────────────────────────

async function linkOf(db: Queryable, token: string): Promise<string> {
  // Un jeton mal formé n'atteint même pas la base.
  if (!TOKEN.test(token)) throw new AppError("NOT_FOUND", "lien introuvable");
  const row = (
    await db.query<{ id: string }>(`SELECT id FROM wish_share_links WHERE token_hash = $1 AND revoked_at IS NULL`, [hashOf(token)])
  ).rows[0];
  if (!row) throw new AppError("NOT_FOUND", "lien introuvable");
  return row.id;
}

export type PublicWish = {
  id: string;
  name: string;
  notes: string | null;
  priceCents: number | null;
  url: string | null;
  priorityLabel: string;
  categories: string[];
  taken: boolean;
  takenBy: string | null;
};

/** Les envies qu'Alex n'a pas encore, pour qui a le lien : celles qui comptent le plus d'abord. */
export async function publicWishlist(db: Queryable, token: string): Promise<PublicWish[]> {
  await linkOf(db, token);
  const rows = (
    await db.query<{
      id: string;
      title: string;
      summary: string | null;
      price_cents: string | null;
      url: string | null;
      priority: WishPriority;
      categories: string[];
      taken: boolean;
      taken_by: string | null;
    }>(
      `SELECT w.item_id AS id, i.title, i.summary, w.price_cents, w.url, w.priority, w.categories,
              (r.wish_item_id IS NOT NULL OR c.wish_item_id IS NOT NULL) AS taken, coalesce(u.name, c.taken_by) AS taken_by
         FROM wishes w JOIN items i ON i.id = w.item_id
         LEFT JOIN wish_reservations r ON r.wish_item_id = w.item_id
         LEFT JOIN "user" u ON u.id = r.user_id
         LEFT JOIN wish_public_claims c ON c.wish_item_id = w.item_id
        WHERE w.obtained_on IS NULL AND i.archived_at IS NULL
        ORDER BY array_position($1::text[], w.priority), i.created_at DESC LIMIT 500`,
      [WISH_PRIORITY_IDS],
    )
  ).rows;
  return rows.map((r) => ({
    id: r.id,
    name: r.title,
    notes: r.summary,
    priceCents: r.price_cents === null ? null : Number(r.price_cents),
    url: r.url,
    priorityLabel: WISH_PRIORITIES[r.priority] ?? r.priority,
    categories: r.categories,
    taken: r.taken,
    takenBy: r.taken_by,
  }));
}

export const publicClaimSchema = z.object({
  wishId: z.uuid(),
  // Facultatif : un prénom pour que les autres sachent qui s'en occupe.
  name: z
    .string()
    .trim()
    .max(60)
    .nullish()
    .transform((v) => v?.replace(/\s+/g, " ") || null),
});

/** « Je l'ai pris » depuis le lien. Une envie n'est prise qu'une fois ; rien n'est dit à Alex. */
export async function claimPublicWish(db: Queryable, token: string, input: z.input<typeof publicClaimSchema>): Promise<void> {
  const { wishId, name } = publicClaimSchema.parse(input);
  await withTransaction(db, async (client) => {
    const linkId = await linkOf(client, token);
    const open = await client.query(
      `SELECT 1 FROM wishes w JOIN items i ON i.id = w.item_id WHERE w.item_id = $1 AND w.obtained_on IS NULL AND i.archived_at IS NULL FOR UPDATE OF w`,
      [wishId],
    );
    if (!open.rowCount) throw new AppError("NOT_FOUND", "envie introuvable");
    if ((await client.query(`SELECT 1 FROM wish_reservations WHERE wish_item_id = $1`, [wishId])).rowCount) {
      throw new AppError("CONFLICT", "quelqu'un l'a déjà prise");
    }
    const inserted = await client.query(
      `INSERT INTO wish_public_claims (wish_item_id, link_id, taken_by) VALUES ($1, $2, $3) ON CONFLICT (wish_item_id) DO NOTHING`,
      [wishId, linkId, name],
    );
    if (!inserted.rowCount) throw new AppError("CONFLICT", "quelqu'un l'a déjà prise");
    // Ni l'envie, ni le lien, ni le prénom : Alex lit le journal, et ce doit rester une surprise.
    await emitEvent(client, { type: "member.wish_reserved", actor: "system", payload: {} });
  });
}
