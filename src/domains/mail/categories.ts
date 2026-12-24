import { z } from "zod";
import type { Actor } from "../../lib/audit/audit";
import { withTransaction, type Queryable } from "../../lib/db";
import { AppError } from "../../lib/errors";
import { emitEvent } from "../../lib/events/events";

/**
 * Les 22 catégories de la communication (Communication V7, M5 et MSG5) : un seul référentiel, en base,
 * pour Mails et Messages. Ce sont des VUES : classer un mail dans « Factures » ne le déplace pas chez le
 * fournisseur, et un mail peut être dans plusieurs catégories. Couple, Famille, Amis, Foyer, Vacances
 * gardent les identifiants des catégories du calendrier ; aucune ne devient un projet.
 */
export const CATEGORY_SECTIONS = {
  achats: "Achats et réservations",
  gestion: "Gestion personnelle",
  travail: "Travail et engagements",
  publications: "Publications et alertes",
  "vie-privee": "Vie privée",
} as const;
export type CategorySection = keyof typeof CATEGORY_SECTIONS;
export type CommunicationCategory = { id: string; label: string; section: CategorySection };

/** Le type du tri existant qui place d'office un mail dans une catégorie, tant qu'Alex ne l'en a pas retiré. */
export const TRIAGE_CATEGORY: Record<string, "facture" | "billet" | "commande" | "newsletter"> = {
  factures: "facture",
  "billets-reservations": "billet",
  "commandes-colis": "commande",
  newsletters: "newsletter",
};

export async function listCategories(db: Queryable): Promise<CommunicationCategory[]> {
  return (await db.query<CommunicationCategory>("SELECT id, label, section FROM communication_categories ORDER BY position")).rows;
}

export type MailCategory = {
  id: string;
  label: string;
  source: "manual" | "rule" | "triage" | "ai";
  validation: "validated" | "suggested";
};

export async function mailCategories(db: Queryable, mailId: string): Promise<MailCategory[]> {
  return (
    await db.query<MailCategory>(
      `SELECT c.id, c.label, m.source, m.validation FROM mail_categories m JOIN communication_categories c ON c.id = m.category_id
        WHERE m.mail_item_id = $1 AND m.validation <> 'rejected' ORDER BY c.position`,
      [mailId],
    )
  ).rows;
}

export const mailCategoriesInput = z.strictObject({
  mailId: z.uuid(),
  /** Les catégories choisies par Alex pour ce mail, toutes ensemble. */
  categoryIds: z
    .array(z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/))
    .max(22)
    .transform((ids) => [...new Set(ids)]),
});

/**
 * Le choix d'Alex prime : les catégories cochées deviennent manuelles et validées ; celles décochées sont
 * écartées (et ne reviennent pas par une règle ou une proposition sur ce mail).
 */
export async function setMailCategories(db: Queryable, input: z.input<typeof mailCategoriesInput>, actor: Actor) {
  const data = mailCategoriesInput.parse(input);
  return withTransaction(db, async (client) => {
    const mail = await client.query("SELECT 1 FROM mail_messages WHERE item_id = $1", [data.mailId]);
    if (!mail.rowCount) throw new AppError("NOT_FOUND", "Mail introuvable.");
    const known = await client.query<{ id: string }>("SELECT id FROM communication_categories WHERE id = ANY($1)", [data.categoryIds]);
    if (known.rows.length !== data.categoryIds.length) throw new AppError("INVALID_INPUT", "Catégorie inconnue.");
    await client.query(
      `UPDATE mail_categories SET validation = 'rejected', source = 'manual', rule_id = NULL WHERE mail_item_id = $1 AND NOT (category_id = ANY($2))`,
      [data.mailId, data.categoryIds],
    );
    // La catégorie que le tri donne d'office n'a pas forcément de ligne : la décocher doit l'écarter aussi.
    const triage = (await client.query<{ type: string | null }>("SELECT type FROM mail_triage WHERE item_id = $1", [data.mailId])).rows[0];
    const fromTriage = Object.entries(TRIAGE_CATEGORY).find(([, type]) => type === triage?.type)?.[0];
    if (fromTriage && !data.categoryIds.includes(fromTriage))
      await client.query(
        `INSERT INTO mail_categories (mail_item_id, category_id, source, validation) VALUES ($1, $2, 'manual', 'rejected')
         ON CONFLICT (mail_item_id, category_id) DO UPDATE SET source = 'manual', validation = 'rejected', rule_id = NULL`,
        [data.mailId, fromTriage],
      );
    for (const id of data.categoryIds)
      await client.query(
        `INSERT INTO mail_categories (mail_item_id, category_id, source, validation) VALUES ($1, $2, 'manual', 'validated')
         ON CONFLICT (mail_item_id, category_id) DO UPDATE SET source = 'manual', validation = 'validated', rule_id = NULL`,
        [data.mailId, id],
      );
    await emitEvent(client, { type: "mail.categories_changed", actor, payload: { categories: data.categoryIds.length } });
    return { categories: data.categoryIds.length };
  });
}
