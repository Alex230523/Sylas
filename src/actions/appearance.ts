import { z } from "zod";
import {
  appearanceInput,
  paneSizeInput,
  removeWallpaper,
  savePaneSize,
  setWallpaper,
  updateAppearance,
} from "../domains/appearance/appearance";
import { defineAction } from "./action";

/**
 * Apparence (Communication V7, étape 03) : des choix d'Alex sur son propre écran. Aucun agent n'y touche.
 */
const fileBytes = z.custom<Buffer>((value) => Buffer.isBuffer(value), "fichier attendu");

export const updateAppearanceAction = defineAction({
  name: "appearance.update",
  module: "socle",
  summary: "Choisir le thème, le fond, la transparence ou le menu (ou tout réinitialiser)",
  effect: "update",
  agents: "forbidden",
  input: appearanceInput.extend({ reset: z.boolean().optional() }),
  run: ({ db, actor }, input) => updateAppearance(db, input, actor),
});

export const savePaneSizeAction = defineAction({
  name: "appearance.panes.save",
  module: "socle",
  summary: "Mémoriser la largeur d'une colonne pour cet écran et ce format",
  effect: "update",
  agents: "forbidden",
  input: paneSizeInput,
  run: ({ db, actor }, input) => savePaneSize(db, input, actor),
});

export const setWallpaperAction = defineAction({
  name: "appearance.wallpaper.set",
  module: "socle",
  summary: "Importer une image de fond (JPEG, PNG ou WebP, 4 Mo au plus)",
  effect: "update",
  agents: "forbidden",
  input: z.object({ bytes: fileBytes }),
  run: ({ db, actor }, input) => setWallpaper(db, input.bytes, actor),
});

export const removeWallpaperAction = defineAction({
  name: "appearance.wallpaper.remove",
  module: "socle",
  summary: "Retirer l'image de fond importée",
  effect: "delete",
  agents: "forbidden",
  input: z.object({}),
  run: ({ db, actor }) => removeWallpaper(db, actor),
});
