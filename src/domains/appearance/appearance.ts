import { createHash } from "node:crypto";
import { z } from "zod";
import type { Actor } from "../../lib/audit/audit";
import { withTransaction, type Queryable } from "../../lib/db";
import { AppError } from "../../lib/errors";
import { emitEvent } from "../../lib/events/events";
import { sniffImage, type ImageType } from "../inventory/format";

/**
 * Apparence de SYLAS (Communication V7, étape 03, M4) : thème, fond, transparence des surfaces, menu
 * compact ou déplié, largeurs des colonnes. Lue par la mise en page racine avant le premier rendu.
 */
export const THEMES = ["system", "light", "dark"] as const;
export const WALLPAPERS = ["aurore", "brume", "uni", "custom"] as const;
export const RAILS = ["compact", "expanded"] as const;
export type Theme = (typeof THEMES)[number];
export type Wallpaper = (typeof WALLPAPERS)[number];
export type Rail = (typeof RAILS)[number];

/** Style Givre (ADR 0057) : 36 % donne le verre de la maquette (cartes à 64 %). */
export const MAX_TRANSPARENCY = 60;
export const DEFAULT_TRANSPARENCY = 36;

export type Appearance = {
  theme: Theme;
  wallpaper: Wallpaper;
  transparency: number;
  rail: Rail;
  paneSizes: Record<string, Record<string, number>>;
  /** Empreinte de l'image importée, pour son adresse ; null sans image. */
  wallpaperDigest: string | null;
};

export const DEFAULT_APPEARANCE: Appearance = {
  theme: "system",
  wallpaper: "aurore",
  transparency: DEFAULT_TRANSPARENCY,
  rail: "expanded",
  paneSizes: {},
  wallpaperDigest: null,
};

/**
 * Opacité de chaque surface, en pourcentage, pour une transparence donnée (0 à 60) : le taux complet aux
 * dossiers, environ 70 % à la liste, au plus 2 % au lecteur. Le papier d'un mail reste toujours opaque.
 * Le cadre qui porte les titres et les textes posés à même le fond ne prend que la moitié du taux : à 60 %,
 * le texte secondaire y garde un contraste AA (4,5:1) même sur la partie la plus sombre du fond « Aurore ».
 */
export function surfaceOpacity(transparency: number): { frame: number; panel: number; list: number; reader: number } {
  const t = Math.min(Math.max(Math.round(transparency), 0), MAX_TRANSPARENCY);
  return { frame: 100 - Math.round(t / 2), panel: 100 - t, list: Math.round(100 - t * 0.7), reader: 100 - Math.min(t, 2) };
}

export async function getAppearance(db: Queryable): Promise<Appearance> {
  const row = (
    await db.query<{
      theme: Theme;
      wallpaper: Wallpaper;
      transparency: number;
      rail: Rail;
      pane_sizes: Record<string, Record<string, number>>;
      digest: string | null;
    }>(
      `SELECT s.theme, s.wallpaper, s.transparency, s.rail, s.pane_sizes, w.digest
         FROM appearance_settings s LEFT JOIN appearance_wallpaper w ON true`,
    )
  ).rows[0];
  if (!row) {
    const digest = (await db.query<{ digest: string }>("SELECT digest FROM appearance_wallpaper")).rows[0]?.digest ?? null;
    return { ...DEFAULT_APPEARANCE, wallpaperDigest: digest };
  }
  return {
    theme: row.theme,
    // Une image retirée entre-temps : le fond intégré par défaut reprend sa place.
    wallpaper: row.wallpaper === "custom" && !row.digest ? DEFAULT_APPEARANCE.wallpaper : row.wallpaper,
    transparency: row.transparency,
    rail: row.rail,
    paneSizes: row.pane_sizes,
    wallpaperDigest: row.digest,
  };
}

export const appearanceInput = z.strictObject({
  theme: z.enum(THEMES).optional(),
  wallpaper: z.enum(WALLPAPERS).optional(),
  transparency: z.number().int().min(0).max(MAX_TRANSPARENCY).optional(),
  rail: z.enum(RAILS).optional(),
});

/** Enregistrer ce qu'Alex a choisi ; un champ absent garde sa valeur. « Réinitialiser » envoie `reset`. */
export async function updateAppearance(db: Queryable, input: z.input<typeof appearanceInput> & { reset?: boolean }, actor: Actor) {
  const { reset, ...rest } = input;
  const data = appearanceInput.parse(rest);
  return withTransaction(db, async (client) => {
    if (data.wallpaper === "custom") {
      const image = await client.query("SELECT 1 FROM appearance_wallpaper");
      if (!image.rowCount) throw new AppError("INVALID_INPUT", "Importe d'abord une image.");
    }
    const next = reset ? { ...DEFAULT_APPEARANCE } : { ...(await getAppearance(client)), ...data };
    await client.query(
      `INSERT INTO appearance_settings (id, theme, wallpaper, transparency, rail) VALUES (true, $1, $2, $3, $4)
       ON CONFLICT (id) DO UPDATE SET theme = $1, wallpaper = $2, transparency = $3, rail = $4`,
      [next.theme, next.wallpaper, next.transparency, next.rail],
    );
    await emitEvent(client, { type: "appearance.changed", actor, payload: { what: reset ? "reset" : "settings" } });
    return { theme: next.theme, wallpaper: next.wallpaper, transparency: next.transparency, rail: next.rail };
  });
}

// ── Largeurs des colonnes ──────────────────────────────────────────────────────────────────

export const paneSizeInput = z.strictObject({
  /** Écran et format : « mails@bureau », « messages@large ». */
  view: z.string().regex(/^[a-z0-9-]{1,30}@[a-z0-9-]{1,20}$/),
  /** Poignée et largeur en pixels, ou null pour revenir à la largeur de départ (double clic). */
  handle: z.string().regex(/^[a-z0-9-]{1,30}$/),
  width: z.number().int().min(120).max(1200).nullable(),
});

/** Une largeur mémorisée par écran ET format : réduire la fenêtre un moment n'écrase pas le réglage du bureau. */
export async function savePaneSize(db: Queryable, input: z.input<typeof paneSizeInput>, actor: Actor) {
  const data = paneSizeInput.parse(input);
  return withTransaction(db, async (client) => {
    const current = await getAppearance(client);
    const view = { ...(current.paneSizes[data.view] ?? {}) };
    if (data.width === null) delete view[data.handle];
    else view[data.handle] = data.width;
    const sizes = { ...current.paneSizes, [data.view]: view };
    if (!Object.keys(view).length) delete sizes[data.view];
    if (Object.keys(sizes).length > 40) throw new AppError("CONFLICT", "Trop de largeurs mémorisées.");
    await client.query(
      `INSERT INTO appearance_settings (id, pane_sizes) VALUES (true, $1)
       ON CONFLICT (id) DO UPDATE SET pane_sizes = $1`,
      [JSON.stringify(sizes)],
    );
    await emitEvent(client, { type: "appearance.changed", actor, payload: { what: "panes" } });
    return { saved: true };
  });
}

// ── Image de fond importée ─────────────────────────────────────────────────────────────────

export const MAX_WALLPAPER_BYTES = 4 * 1024 * 1024;

/** Vérifie une image importée : JPEG, PNG ou WebP d'après ses octets (jamais d'après son nom), taille bornée. */
export function checkWallpaper(bytes: Buffer): { mime: ImageType; bytes: Buffer } {
  if (!bytes.length) throw new AppError("INVALID_INPUT", "Fichier vide.");
  if (bytes.length > MAX_WALLPAPER_BYTES) throw new AppError("INVALID_INPUT", "Image trop lourde (4 Mo au plus).");
  const mime = sniffImage(bytes);
  if (!mime) throw new AppError("INVALID_INPUT", "Choisis une image JPEG, PNG ou WebP.");
  return { mime, bytes };
}

export async function setWallpaper(db: Queryable, bytes: Buffer, actor: Actor) {
  const image = checkWallpaper(bytes);
  const digest = createHash("sha256").update(image.bytes).digest("hex").slice(0, 16);
  return withTransaction(db, async (client) => {
    await client.query(
      `INSERT INTO appearance_wallpaper (id, mime, bytes, digest) VALUES (true, $1, $2, $3)
       ON CONFLICT (id) DO UPDATE SET mime = $1, bytes = $2, digest = $3, created_at = now()`,
      [image.mime, image.bytes, digest],
    );
    await emitEvent(client, { type: "appearance.changed", actor, payload: { what: "wallpaper" } });
    return { digest };
  });
}

/** Retirer l'image : le fond intégré par défaut reprend sa place. */
export async function removeWallpaper(db: Queryable, actor: Actor) {
  return withTransaction(db, async (client) => {
    await client.query("DELETE FROM appearance_wallpaper");
    await client.query("UPDATE appearance_settings SET wallpaper = $1 WHERE wallpaper = 'custom'", [DEFAULT_APPEARANCE.wallpaper]);
    await emitEvent(client, { type: "appearance.changed", actor, payload: { what: "wallpaper" } });
    return { removed: true };
  });
}

export async function getWallpaper(db: Queryable): Promise<{ mime: ImageType; bytes: Buffer } | null> {
  const row = (await db.query<{ mime: ImageType; bytes: Buffer }>("SELECT mime, bytes FROM appearance_wallpaper")).rows[0];
  return row ?? null;
}
