import type { Queryable } from "./db";

/**
 * Les espaces partagés avec les proches (lot 16, ADR 0046), au niveau du
 * socle : la couche d'actions et les pages s'en servent pour décider ce qu'un
 * proche peut faire, sans dépendre du domaine des proches.
 */
export const SHARED_SPACES = ["maison", "streameo", "calendrier", "vacances", "livres", "wishlist", "bucket-list"] as const;
export type SharedSpace = (typeof SHARED_SPACES)[number];
export type SpaceLevel = "read" | "write";
export type SpaceGrant = { space: SharedSpace; level: SpaceLevel };

/** « write » comprend « read » : on n'écrit pas dans un espace qu'on ne voit pas. */
export function allowsSpace(grants: readonly SpaceGrant[], space: SharedSpace, level: SpaceLevel): boolean {
  const grant = grants.find((g) => g.space === space);
  return grant !== undefined && (level === "read" || grant.level === "write");
}

/**
 * Les espaces d'un proche, lus en base à chaque décision : un accès retiré
 * par Alex vaut tout de suite, même pour une session déjà ouverte. Un compte
 * qui n'est pas un proche n'a aucun espace.
 */
export async function loadSpaceGrants(db: Queryable, userId: string): Promise<SpaceGrant[]> {
  return (
    await db.query<SpaceGrant>(
      `SELECT s.space, s.level FROM member_spaces s JOIN "user" u ON u.id = s.user_id
        WHERE s.user_id = $1 AND u.role = 'member' ORDER BY s.space`,
      [userId],
    )
  ).rows;
}
