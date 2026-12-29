import { z } from "zod";
import type { Actor } from "../../lib/audit/audit";
import { withTransaction, type Queryable } from "../../lib/db";
import { AppError } from "../../lib/errors";
import { emitEvent } from "../../lib/events/events";
import { sniffImage, type ImageType } from "../inventory/format";

/**
 * Les logos des plateformes de messagerie, pour la pastille d'une conversation.
 *
 * Un logo est une marque déposée : il n'est pas dans le dépôt public (ADR 0051), mais en base,
 * déposé une fois par l'action `messages.logo.set`. Une plateforme sans logo garde ses deux lettres.
 */

/** Les clés de pastille reconnues : le nom du canal en minuscules, sans espace (voir `Avatar`). */
export const LOGO_PLATFORMS = ["whatsapp", "linkedin", "messenger", "instagram", "slack", "imessage", "telegram", "signal"] as const;
export type LogoPlatform = (typeof LOGO_PLATFORMS)[number];

/** Une pastille fait 18 px à l'écran : au-delà, ce n'est plus un logo de pastille. */
export const LOGO_MAX_BYTES = 48 * 1024;

export const logoSetInput = z.strictObject({
  platform: z.enum(LOGO_PLATFORMS),
  // L'image en base64 : une action d'agent ne transporte que du JSON.
  image: z
    .string()
    .min(8)
    .max(Math.ceil(LOGO_MAX_BYTES / 3) * 4)
    .regex(/^[A-Za-z0-9+/]+={0,2}$/, "image en base64 attendue"),
});
export const logoRemoveInput = z.strictObject({ platform: z.enum(LOGO_PLATFORMS) });

export function isLogoPlatform(value: string): value is LogoPlatform {
  return (LOGO_PLATFORMS as readonly string[]).includes(value);
}

/** Dépose (ou remplace) le logo d'une plateforme. Le type est lu dans les octets, jamais annoncé. */
export async function setPlatformLogo(db: Queryable, input: z.infer<typeof logoSetInput>, actor: Actor) {
  const bytes = Buffer.from(input.image, "base64");
  if (bytes.byteLength === 0 || bytes.byteLength > LOGO_MAX_BYTES) {
    throw new AppError("INVALID_INPUT", "Logo trop lourd : 48 Ko au plus.");
  }
  const type = sniffImage(bytes);
  if (!type) throw new AppError("INVALID_INPUT", "Image attendue : PNG, JPEG ou WebP.");
  return withTransaction(db, async (client) => {
    await client.query(
      `INSERT INTO message_platform_logos (platform, content_type, bytes) VALUES ($1, $2, $3)
       ON CONFLICT (platform) DO UPDATE SET content_type = EXCLUDED.content_type, bytes = EXCLUDED.bytes, updated_at = now()`,
      [input.platform, type, bytes],
    );
    await emitEvent(client, { type: "messages.logo_changed", actor, payload: { platform: input.platform, removed: false } });
    return { saved: true };
  });
}

/** Retire le logo : la pastille reprend ses deux lettres. */
export async function removePlatformLogo(db: Queryable, input: z.infer<typeof logoRemoveInput>, actor: Actor) {
  return withTransaction(db, async (client) => {
    const removed = await client.query("DELETE FROM message_platform_logos WHERE platform = $1", [input.platform]);
    if (!removed.rowCount) throw new AppError("NOT_FOUND", "Aucun logo pour cette plateforme.");
    await emitEvent(client, { type: "messages.logo_changed", actor, payload: { platform: input.platform, removed: true } });
    return { removed: true };
  });
}

/** Les plateformes qui ont un logo : la mise en page le dit à la feuille de style. */
export async function platformsWithLogo(db: Queryable): Promise<LogoPlatform[]> {
  const rows = (await db.query<{ platform: LogoPlatform }>("SELECT platform FROM message_platform_logos ORDER BY platform")).rows;
  return rows.map((r) => r.platform);
}

export async function platformLogo(db: Queryable, platform: string): Promise<{ bytes: Buffer; type: ImageType; version: string } | null> {
  if (!isLogoPlatform(platform)) return null;
  const row = (
    await db.query<{ bytes: Buffer; content_type: ImageType; updated_at: Date }>(
      "SELECT bytes, content_type, updated_at FROM message_platform_logos WHERE platform = $1",
      [platform],
    )
  ).rows[0];
  return row ? { bytes: row.bytes, type: row.content_type, version: String(row.updated_at.getTime()) } : null;
}
