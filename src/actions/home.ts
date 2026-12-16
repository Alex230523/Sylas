import { z } from "zod";
import { refreshHome } from "../connectors/home-accounts";
import { homeSettingsSchema, setFavorite, updateHomeSettings } from "../domains/home/entities";
import { homeTerrainSchema, updateHomeTerrain } from "../domains/homestead/plan";
import { assignProfile, profileAssignSchema } from "../domains/streameo/shared-streameo";
import { forgetWatch, mediaSettingsSchema, updateMediaSettings } from "../domains/streameo/watch";
import { defineAction } from "./action";

/**
 * Actions de la page Maison (lot 15). Épingler un appareil ou faire relire
 * la maison ne décide rien : une IA le fait seule. Les réglages (scènes,
 * réponse automatique) et la taille de « Chez moi » demandent la validation
 * d'Alex (ADR 0050 : « changer un réglage »).
 *
 * Les gestes sur un appareil et l'annulation d'une absence appellent Home
 * Assistant ou les boîtes mail avant d'écrire : ils passeront aux actions
 * quand la couche saura appeler un service extérieur hors transaction (lot 17).
 */

export const setFavoriteAction = defineAction({
  name: "home.favorite.set",
  module: "maison-streameo",
  summary: "Épingler un appareil en tête de la page Maison (ou l'en retirer)",
  effect: "update",
  agents: "autonomous",
  input: z.object({ entityId: z.string().max(255), favorite: z.boolean() }),
  run: ({ db, actor }, input) => setFavorite(db, input.entityId, input.favorite, actor),
});

export const updateHomeSettingsAction = defineAction({
  name: "home.settings.update",
  module: "maison-streameo",
  summary: "Régler les scènes des règles, les boîtes et le texte de la réponse automatique",
  effect: "update",
  agents: "validation",
  input: homeSettingsSchema,
  run: ({ db, actor }, input) => updateHomeSettings(db, input, actor),
});

export const updateHomeTerrainAction = defineAction({
  name: "home.plan.update",
  module: "maison-streameo",
  summary: "Changer la taille de « Chez moi » (le logement d'aujourd'hui)",
  effect: "update",
  agents: "validation",
  input: homeTerrainSchema,
  run: ({ db, actor }, input) => updateHomeTerrain(db, input, actor),
});

export const refreshHomeAction = defineAction({
  name: "home.refresh",
  module: "maison-streameo",
  summary: "Faire relire la maison à Home Assistant dans la minute",
  effect: "update",
  agents: "autonomous",
  input: z.object({}),
  run: ({ db, actor }) => refreshHome(db, actor),
});

export const forgetWatchAction = defineAction({
  name: "streameo.watch.forget",
  module: "maison-streameo",
  summary: "Oublier une lecture de Streameo (elle ne compte plus dans l'historique)",
  effect: "delete",
  agents: "validation",
  input: z.object({ id: z.uuid() }),
  run: ({ db, actor }, input) => forgetWatch(db, input.id, actor),
});

export const updateMediaSettingsAction = defineAction({
  name: "streameo.settings.update",
  module: "maison-streameo",
  summary: "Changer les réglages de Streameo",
  effect: "update",
  agents: "validation",
  input: mediaSettingsSchema,
  run: ({ db, actor }, input) => updateMediaSettings(db, input, actor),
});

/** Lot 16 : ce que voient les proches ne se décide que par Alex, avec une connexion récente. */
export const assignStreameoProfileAction = defineAction({
  name: "streameo.profile.assign",
  module: "maison-streameo",
  summary: "Relier un profil de Streameo à un proche (espace « Streameo »), ou le délier",
  effect: "update",
  agents: "forbidden",
  recentAuth: true,
  input: profileAssignSchema,
  run: ({ db, actor, meta }, input) => assignProfile(db, input, actor, meta),
});
