import { z } from "zod";
import { refreshHome } from "../connectors/home-accounts";
import { homeSettingsSchema, setFavorite, updateHomeSettings } from "../domains/home/entities";
import {
  historyDaysSchema,
  setHistoryDays,
  stopTracking,
  stopTrackingSchema,
  trackSensor,
  trackSensorSchema,
} from "../domains/home/sensor-history";
import { homeTerrainSchema, updateHomeTerrain } from "../domains/homestead/plan";
import { assignProfile, profileAssignSchema } from "../domains/streameo/shared-streameo";
import { forgetWatch, mediaSettingsSchema, updateMediaSettings } from "../domains/streameo/watch";
import { importNetflixHistory } from "../domains/streameo/netflix";
import { addToWatchlist, removeFromWatchlist, setWatchlistSeen, watchlistInputSchema } from "../domains/streameo/watchlist";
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

// « À voir » : une liste d'envies sans conséquence hors de SYLAS. Une IA peut y ajouter ; retirer passe par Alex.
export const addWatchlistAction = defineAction({
  name: "streameo.watchlist.add",
  module: "maison-streameo",
  summary: "Ajouter un film, une série ou une vidéo à la liste « À voir »",
  effect: "create",
  agents: "autonomous",
  input: watchlistInputSchema,
  run: async ({ db, actor }, input) => ({ item: await addToWatchlist(db, input, actor) }),
});

export const setWatchlistSeenAction = defineAction({
  name: "streameo.watchlist.seen",
  module: "maison-streameo",
  summary: "Cocher « vu » (ou décocher) une ligne de la liste « À voir »",
  effect: "update",
  agents: "autonomous",
  input: z.object({ id: z.uuid(), seen: z.boolean() }),
  run: ({ db, actor }, input) => setWatchlistSeen(db, input.id, input.seen, actor),
});

export const removeWatchlistAction = defineAction({
  name: "streameo.watchlist.remove",
  module: "maison-streameo",
  summary: "Retirer une ligne de la liste « À voir »",
  effect: "delete",
  agents: "validation",
  input: z.object({ id: z.uuid() }),
  run: ({ db, actor }, input) => removeFromWatchlist(db, input.id, actor),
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

/** Lot 20 : l'historique Netflix (export RGPD) rejoint celui de Streameo. Beaucoup de lignes d'un coup : c'est Alex qui le lance. */
export const importNetflixAction = defineAction({
  name: "streameo.netflix.import",
  module: "maison-streameo",
  summary: "Importer les films et épisodes vus d'après l'export Netflix (ViewingActivity.csv)",
  effect: "create",
  agents: "validation",
  input: z.object({ csv: z.string().min(1).max(20_000_000) }),
  run: ({ db, actor }, input) => importNetflixHistory(db, input.csv, actor),
});

/**
 * Historique des capteurs d'ambiance (ADR 0059). Choisir ce qui est gardé, l'arrêter, l'effacer ou
 * changer la durée de garde est un choix d'Alex sur ses données : interdit aux agents.
 */
const history = { module: "maison-streameo", agents: "forbidden" } as const;

export const trackSensorAction = defineAction({
  ...history,
  name: "home.sensor.track",
  summary: "Garder l'historique d'un capteur d'ambiance de la maison",
  effect: "create",
  input: trackSensorSchema,
  run: ({ db, actor }, input) => trackSensor(db, input, actor),
});

export const stopTrackingAction = defineAction({
  ...history,
  name: "home.sensor.stop",
  summary: "Arrêter l'historique d'un capteur (et l'effacer si demandé)",
  effect: "delete",
  input: stopTrackingSchema,
  run: ({ db, actor }, input) => stopTracking(db, input, actor),
});

export const setHistoryDaysAction = defineAction({
  ...history,
  name: "home.history.retention",
  summary: "Changer la durée de garde de l'historique des capteurs",
  effect: "update",
  input: historyDaysSchema,
  run: ({ db, actor }, input) => setHistoryDays(db, input, actor),
});
