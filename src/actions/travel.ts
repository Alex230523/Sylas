import { z } from "zod";
import { rereadTripPhotos } from "../connectors/photos-accounts";
import { saveJournal } from "../domains/travel/journal";
import { assetIdSchema, setTripCover } from "../domains/travel/photos";
import {
  addPlaceVisit,
  createPlace,
  placeInputSchema,
  placePatchSchema,
  placeVisitSchema,
  removePlace,
  updatePlace,
} from "../domains/travel/places";
import { mergeInputSchema, mergePlaces } from "../domains/travel/place-merge";
import { setPlaceCover } from "../domains/travel/place-photos";
import {
  addChecklist,
  addStop,
  createTrip,
  linkTripTransaction,
  moveStop,
  removeStop,
  removeTrip,
  stopInputSchema,
  stopPatchSchema,
  tripInputSchema,
  tripPatchSchema,
  unlinkTripTransaction,
  updateStop,
  updateTrip,
} from "../domains/travel/trips";
import { localDate } from "../lib/time";
import { addCompanion, companionInputSchema, removeCompanion } from "../domains/travel/companions";
import { applyPinTravelerImport, importInputSchema, importOptionsSchema, undoImportBatch } from "../domains/travel/pin-traveler-import";
import { applyDeposit, depositExport, depositInputSchema, dismissDeposit, setWatchPaused } from "../domains/travel/pin-traveler-deposits";
import { saveMapColors } from "../domains/travel/map-colors";
import { mapColorsInput } from "../domains/travel/map-palette";
import { importRides } from "../domains/travel/rides";
import { reviewCustomizationSchema, saveReviewCustomization, yearSchema } from "../domains/travel/year-review-store";
import { shareTrip, tripShareSchema } from "../domains/travel/shared-trips";
import { addTrainRoute, homeStationSchema, removeTrainRoute, setHomeStation, trainRouteInputSchema } from "../domains/travel/trains";
import { createWish, planWish, removeWish, saveWish, wishCreateSchema, wishInputSchema, wishPlanSchema } from "../domains/travel/wishes";
import {
  addWishCompanion,
  addWishDocument,
  addWishLink,
  addWishTask,
  removeWishCompanion,
  removeWishDocument,
  removeWishLink,
  wishCompanionSchema,
  wishDocumentSchema,
  wishLinkSchema,
  wishTaskSchema,
} from "../domains/travel/wish-extras";
import { defineAction } from "./action";

/**
 * Actions des voyages (lot 15). Préparer un voyage — le créer, ses étapes,
 * ses lieux, sa checklist, relier une dépense — une IA le fait seule
 * (ADR 0050 : « préparer »). Retirer quelque chose, et écrire dans le carnet
 * de voyage (le texte d'Alex), demandent sa validation.
 */

const id = z.uuid();
const direction = z.enum(["up", "down"]);

export const createTripAction = defineAction({
  name: "travel.trip.create",
  module: "voyages",
  summary: "Créer un voyage",
  effect: "create",
  agents: "autonomous",
  input: tripInputSchema,
  run: async ({ db, actor }, input) => ({ id: await createTrip(db, input, actor) }),
});

export const updateTripAction = defineAction({
  name: "travel.trip.update",
  module: "voyages",
  summary: "Modifier un voyage (nom, destination, dates, budget)",
  effect: "update",
  agents: "autonomous",
  input: z.object({ id, patch: tripPatchSchema }),
  run: async ({ db, actor }, input) => ({ fields: await updateTrip(db, input.id, input.patch, actor) }),
});

export const removeTripAction = defineAction({
  name: "travel.trip.remove",
  module: "voyages",
  summary: "Retirer un voyage (billets, lieux et dépenses restent)",
  effect: "delete",
  agents: "validation",
  input: z.object({ id }),
  run: ({ db, actor }, input) => removeTrip(db, input.id, actor),
});

export const addStopAction = defineAction({
  name: "travel.stop.add",
  module: "voyages",
  summary: "Ajouter une étape à un voyage",
  effect: "create",
  agents: "autonomous",
  input: z.object({ tripId: id, stop: stopInputSchema }),
  run: async ({ db, actor }, input) => ({ id: await addStop(db, input.tripId, input.stop, actor) }),
});

export const updateStopAction = defineAction({
  name: "travel.stop.update",
  module: "voyages",
  summary: "Modifier une étape (dates, notes) ou la déplacer",
  effect: "update",
  agents: "autonomous",
  input: z.object({ tripId: id, stopId: id, change: z.union([z.object({ move: direction }), stopPatchSchema]) }),
  run: ({ db, actor }, { tripId, stopId, change }) =>
    "move" in change ? moveStop(db, tripId, stopId, change.move, actor) : updateStop(db, tripId, stopId, change, actor),
});

export const removeStopAction = defineAction({
  name: "travel.stop.remove",
  module: "voyages",
  summary: "Retirer une étape",
  effect: "delete",
  agents: "validation",
  input: z.object({ tripId: id, stopId: id }),
  run: ({ db, actor }, input) => removeStop(db, input.tripId, input.stopId, actor),
});

export const addChecklistAction = defineAction({
  name: "travel.checklist.add",
  module: "voyages",
  summary: "Ajouter les tâches de la checklist type d'un voyage",
  effect: "create",
  agents: "autonomous",
  input: z.object({ tripId: id }),
  run: async ({ db, actor }, input) => ({ created: await addChecklist(db, input.tripId, actor) }),
});

export const setCoverAction = defineAction({
  name: "travel.cover.set",
  module: "voyages",
  summary: "Choisir la photo de couverture d'un voyage",
  effect: "update",
  agents: "autonomous",
  input: z.object({ tripId: id, assetId: assetIdSchema }),
  run: ({ db, actor }, input) => setTripCover(db, input.tripId, input.assetId, actor),
});

/** Atlas : la couverture d'un lieu, choisie parmi les photos prises ici ; `null` rend le choix à SYLAS. Se défait d'un geste. */
export const setPlaceCoverAction = defineAction({
  name: "travel.place.cover.set",
  module: "voyages",
  summary: "Choisir la photo de couverture d'un lieu, ou revenir au choix automatique",
  effect: "update",
  agents: "autonomous",
  input: z.object({ id, assetId: assetIdSchema.nullable() }),
  run: ({ db, actor }, input) => setPlaceCover(db, input.id, input.assetId, actor),
});

export const rereadPhotosAction = defineAction({
  name: "travel.photos.reread",
  module: "voyages",
  summary: "Relire les photos d'un voyage dans Immich (au prochain passage)",
  effect: "update",
  agents: "autonomous",
  input: z.object({ tripId: id }),
  run: ({ db, actor }, input) => rereadTripPhotos(db, input.tripId, actor),
});

export const linkExpenseAction = defineAction({
  name: "travel.expense.link",
  module: "voyages",
  summary: "Relier une dépense à un voyage",
  effect: "update",
  agents: "autonomous",
  input: z.object({ tripId: id, transactionId: id }),
  run: ({ db, actor }, input) => linkTripTransaction(db, input.tripId, input.transactionId, actor),
});

export const unlinkExpenseAction = defineAction({
  name: "travel.expense.unlink",
  module: "voyages",
  summary: "Détacher une dépense d'un voyage",
  effect: "update",
  agents: "validation",
  input: z.object({ tripId: id, transactionId: id }),
  run: ({ db, actor }, input) => unlinkTripTransaction(db, input.tripId, input.transactionId, actor),
});

export const saveJournalAction = defineAction({
  name: "travel.journal.save",
  module: "voyages",
  summary: "Écrire le carnet d'un voyage",
  effect: "update",
  agents: "validation",
  input: z.object({ tripId: id, text: z.string().max(20_000).nullable() }),
  run: ({ db, actor }, input) => saveJournal(db, input.tripId, input.text, actor),
});

export const createPlaceAction = defineAction({
  name: "travel.place.create",
  module: "voyages",
  summary: "Ajouter un lieu (visité, à voir)",
  effect: "create",
  agents: "autonomous",
  input: placeInputSchema,
  run: async ({ db, actor }, input) => ({ id: await createPlace(db, input, actor, { today: localDate() }) }),
});

export const updatePlaceAction = defineAction({
  name: "travel.place.update",
  module: "voyages",
  summary: "Modifier un lieu",
  effect: "update",
  agents: "autonomous",
  input: z.object({ id, patch: placePatchSchema }),
  run: ({ db, actor }, input) => updatePlace(db, input.id, input.patch, actor),
});

export const removePlaceAction = defineAction({
  name: "travel.place.remove",
  module: "voyages",
  summary: "Retirer un lieu",
  effect: "delete",
  agents: "validation",
  input: z.object({ id }),
  run: ({ db, actor }, input) => removePlace(db, input.id, actor),
});

/** Lot 16 : ce que voient les proches ne se décide que par Alex, avec une connexion récente. */
export const shareTripAction = defineAction({
  name: "travel.trip.share",
  module: "voyages",
  summary: "Partager un voyage avec des proches (espace « Vacances »), ou le reprendre",
  effect: "update",
  agents: "forbidden",
  recentAuth: true,
  input: tripShareSchema,
  run: ({ db, actor, meta }, input) => shareTrip(db, input, actor, meta),
});

/** Lot 20 : trajets en train habituels. En ajouter un prépare un déplacement ; en retirer un attend Alex. */
export const addTrainRouteAction = defineAction({
  name: "travel.train_route.add",
  module: "voyages",
  summary: "Ajouter un trajet en train habituel (deux gares SNCB)",
  effect: "create",
  agents: "autonomous",
  input: trainRouteInputSchema,
  run: async ({ db, actor }, input) => ({ id: await addTrainRoute(db, input, actor) }),
});

export const removeTrainRouteAction = defineAction({
  name: "travel.train_route.remove",
  module: "voyages",
  summary: "Retirer un trajet en train habituel",
  effect: "delete",
  agents: "validation",
  input: z.object({ id }),
  run: ({ db, actor }, input) => removeTrainRoute(db, input.id, actor),
});

/** Lot 20 : la gare d'où Alex part d'habitude, pour les trains vers ses rendez-vous. */
export const setHomeStationAction = defineAction({
  name: "travel.home_station.set",
  module: "voyages",
  summary: "Choisir la gare de départ habituelle (trains vers les rendez-vous)",
  effect: "update",
  agents: "autonomous",
  input: homeStationSchema,
  run: ({ db, actor }, input) => setHomeStation(db, input, actor),
});

/** Lot 20 : les villes des trajets Uber et Bolt rejoignent la carte (sans montant ni adresse). */
export const importRidesAction = defineAction({
  name: "travel.rides.import",
  module: "voyages",
  summary: "Importer les villes des trajets Uber ou Bolt (export RGPD) sur la carte",
  effect: "create",
  agents: "validation",
  input: z.object({ text: z.string().min(1).max(30_000_000) }),
  run: ({ db, actor }, input) => importRides(db, input.text, actor),
});

/**
 * Atlas (24/12/2026) : un export Pin Traveler devient un lot de lieux et de voyages. L'aperçu se lit sans action
 * (rien n'est écrit) ; l'import et son annulation demandent Alex — une IA ne décide pas de ce qu'il a visité.
 */
export const applyImportAction = defineAction({
  name: "travel.import.apply",
  module: "voyages",
  summary: "Importer un export Pin Traveler (épingles, lieux, voyages) sur la carte",
  effect: "create",
  agents: "validation",
  input: importInputSchema,
  run: ({ db, actor }, input) => applyPinTravelerImport(db, input, actor, localDate()),
});

export const undoImportAction = defineAction({
  name: "travel.import.undo",
  module: "voyages",
  summary: "Annuler un lot d'import des voyages (seuls ses apports non modifiés partent)",
  effect: "delete",
  agents: "validation",
  input: z.object({ id }),
  run: ({ db, actor }, input) => undoImportBatch(db, input.id, actor),
});

/**
 * Atlas, fonction D : un accompagnant est une confirmation d'Alex (jamais déduite d'un mail ou d'une photo).
 * Une IA peut le proposer, pas le décider.
 */
export const addCompanionAction = defineAction({
  name: "travel.companion.add",
  module: "voyages",
  summary: "Noter une personne du carnet comme accompagnante d'un voyage ou d'une étape",
  effect: "create",
  agents: "validation",
  input: z.object({ tripId: id, companion: companionInputSchema }),
  run: async ({ db, actor }, input) => ({ id: await addCompanion(db, input.tripId, input.companion, actor) }),
});

export const removeCompanionAction = defineAction({
  name: "travel.companion.remove",
  module: "voyages",
  summary: "Retirer un accompagnant d'un voyage",
  effect: "delete",
  agents: "validation",
  input: z.object({ tripId: id, companionId: id }),
  run: ({ db, actor }, input) => removeCompanion(db, input.tripId, input.companionId, actor),
});

/** Atlas, fonction E : les choix d'Alex pour le bilan d'une année (ordre, séquences masquées, titre, conclusion). */
export const saveYearReviewAction = defineAction({
  name: "travel.year_review.save",
  module: "voyages",
  summary: "Régler le bilan d'une année de voyages (ordre des séquences, titre, conclusion)",
  effect: "update",
  agents: "validation",
  input: z.object({ year: yearSchema, review: reviewCustomizationSchema }),
  run: ({ db, actor }, input) => saveReviewCustomization(db, input.year, input.review, actor),
});

/**
 * Atlas, dossier surveillé : l'agent du Mac dépose, avec un jeton qui ne permet que cela. Un dépôt n'écrit aucun
 * lieu ; c'est Alex qui le valide ou l'écarte. Une IA ne dépose rien et ne valide rien seule.
 */
export const depositImportAction = defineAction({
  name: "travel.import.deposit",
  module: "voyages",
  summary: "Déposer un export Pin Traveler à valider (dossier surveillé du Mac)",
  effect: "create",
  agents: "forbidden",
  tokenScopes: ["voyages"],
  input: depositInputSchema,
  run: ({ db, actor }, input) => depositExport(db, input, actor),
});

export const applyDepositAction = defineAction({
  name: "travel.deposit.apply",
  module: "voyages",
  summary: "Valider un export déposé par le Mac : il devient un lot d'import",
  effect: "create",
  agents: "validation",
  input: z.object({ id, options: importOptionsSchema.prefault({}) }),
  run: ({ db, actor }, input) => applyDeposit(db, input.id, input.options, actor, localDate()),
});

export const dismissDepositAction = defineAction({
  name: "travel.deposit.dismiss",
  module: "voyages",
  summary: "Écarter un export déposé par le Mac sans rien importer",
  effect: "delete",
  agents: "validation",
  input: z.object({ id }),
  run: ({ db, actor }, input) => dismissDeposit(db, input.id, actor),
});

export const pauseWatchAction = defineAction({
  name: "travel.watch.pause",
  module: "voyages",
  summary: "Suspendre ou reprendre le dossier surveillé des voyages",
  effect: "update",
  agents: "validation",
  input: z.object({ paused: z.boolean() }),
  run: ({ db, actor }, input) => setWatchPaused(db, input.paused, actor),
});

/** Atlas : un choix d'Alex sur son propre écran. Aucun agent n'y touche. */
export const mapColorsAction = defineAction({
  name: "travel.map.colors",
  module: "voyages",
  summary: "Choisir les couleurs de la carte par statut de lieu (ou revenir à celles d'origine)",
  effect: "update",
  agents: "forbidden",
  input: mapColorsInput,
  run: ({ db, actor }, input) => saveMapColors(db, input, actor),
});

/**
 * Atlas, lot 14 : la liste de souhaits. Noter une envie et son détail, c'est
 * « préparer » : une IA le fait seule. En faire un voyage ou la retirer demande
 * la validation d'Alex.
 */
export const createWishAction = defineAction({
  name: "travel.wish.create",
  module: "voyages",
  summary: "Ajouter un souhait de voyage (un lieu où aller un jour, avec priorité, saison, durée et budget)",
  effect: "create",
  agents: "autonomous",
  input: wishCreateSchema,
  run: async ({ db, actor }, input) => ({ id: await createWish(db, input, actor) }),
});

export const saveWishAction = defineAction({
  name: "travel.wish.save",
  module: "voyages",
  summary: "Enregistrer le détail d'un souhait de voyage (priorité, saison, année, durée, budget, épargne, envies)",
  effect: "update",
  agents: "autonomous",
  input: z.object({ id, wish: wishInputSchema }),
  run: ({ db, actor }, input) => saveWish(db, input.id, input.wish, actor),
});

export const removeWishAction = defineAction({
  name: "travel.wish.remove",
  module: "voyages",
  summary: "Retirer un lieu des souhaits de voyage (son détail est effacé, le lieu reste)",
  effect: "delete",
  agents: "validation",
  input: z.object({ id }),
  run: ({ db, actor }, input) => removeWish(db, input.id, actor),
});

export const planWishAction = defineAction({
  name: "travel.wish.plan",
  module: "voyages",
  summary: "Faire d'un souhait un voyage (crée le voyage avec ce lieu pour étape)",
  effect: "create",
  agents: "validation",
  input: z.object({ id, plan: wishPlanSchema }),
  run: async ({ db, actor }, input) => ({ id: await planWish(db, input.id, input.plan, actor) }),
});

/** Atlas, lot 15 : une visite notée à la main sur la fiche d'un lieu (un jour passé). */
export const addPlaceVisitAction = defineAction({
  name: "travel.place.visit",
  module: "voyages",
  summary: "Noter une visite passée d'un lieu (un jour, ou du premier au dernier jour)",
  effect: "update",
  agents: "validation",
  input: z.object({ id, visit: placeVisitSchema }),
  run: ({ db, actor }, input) => addPlaceVisit(db, input.id, input.visit, actor, localDate()),
});

/** Atlas, lot 15 : fusionner deux fiches du même lieu. La fiche absorbée est retirée : jamais sans Alex. */
export const mergePlacesAction = defineAction({
  name: "travel.place.merge",
  module: "voyages",
  summary: "Fusionner deux fiches du même lieu (la seconde est absorbée par la première, puis retirée)",
  effect: "delete",
  agents: "validation",
  input: z.object({ id, merge: mergeInputSchema }),
  run: ({ db, actor }, input) => mergePlaces(db, input.id, input.merge.otherId, actor),
});

/**
 * Atlas : liens et compagnons d'un souhait. Garder un lien, c'est « préparer » : une IA le fait seule, comme le
 * reste du détail d'un souhait. Noter une personne (comme pour un voyage) et tout retrait demandent la validation d'Alex.
 */
export const addWishLinkAction = defineAction({
  name: "travel.wish.link.add",
  module: "voyages",
  summary: "Garder un lien (adresse http ou https) pour un souhait de voyage",
  effect: "create",
  agents: "autonomous",
  input: z.object({ id, link: wishLinkSchema }),
  run: async ({ db, actor }, input) => ({ id: await addWishLink(db, input.id, input.link, actor) }),
});

/** Atlas : une tâche qui prépare un souhait. C'est « préparer » : une IA le fait seule ; la tâche se gère ensuite dans Tâches. */
export const addWishTaskAction = defineAction({
  name: "travel.wish.task.add",
  module: "voyages",
  summary: "Créer une tâche qui prépare un souhait de voyage",
  effect: "create",
  agents: "autonomous",
  input: z.object({ id, task: wishTaskSchema }),
  run: async ({ db, actor }, input) => ({ id: await addWishTask(db, input.id, input.task, actor) }),
});

/**
 * Atlas : les documents d'un souhait. Relier ou délier une fiche du module Documents touche à un autre module :
 * une IA le propose, Alex valide. Le document lui-même n'est jamais modifié ni lu.
 */
export const addWishDocumentAction = defineAction({
  name: "travel.wish.document.add",
  module: "voyages",
  summary: "Relier un document (jamais de santé) à un souhait de voyage",
  effect: "update",
  agents: "validation",
  input: z.object({ id, document: wishDocumentSchema }),
  run: ({ db, actor }, input) => addWishDocument(db, input.id, input.document, actor),
});

export const removeWishDocumentAction = defineAction({
  name: "travel.wish.document.remove",
  module: "voyages",
  summary: "Délier un document d'un souhait de voyage (le document reste)",
  effect: "update",
  agents: "validation",
  input: z.object({ id, documentId: id }),
  run: ({ db, actor }, input) => removeWishDocument(db, input.id, input.documentId, actor),
});

export const removeWishLinkAction = defineAction({
  name: "travel.wish.link.remove",
  module: "voyages",
  summary: "Retirer un lien d'un souhait de voyage",
  effect: "delete",
  agents: "validation",
  input: z.object({ id, linkId: z.uuid() }),
  run: ({ db, actor }, input) => removeWishLink(db, input.id, input.linkId, actor),
});

export const addWishCompanionAction = defineAction({
  name: "travel.wish.companion.add",
  module: "voyages",
  summary: "Noter une personne du carnet comme compagnon d'un souhait de voyage",
  effect: "create",
  agents: "validation",
  input: z.object({ id, companion: wishCompanionSchema }),
  run: ({ db, actor }, input) => addWishCompanion(db, input.id, input.companion, actor),
});

export const removeWishCompanionAction = defineAction({
  name: "travel.wish.companion.remove",
  module: "voyages",
  summary: "Retirer un compagnon d'un souhait de voyage",
  effect: "delete",
  agents: "validation",
  input: z.object({ id, personId: z.uuid() }),
  run: ({ db, actor }, input) => removeWishCompanion(db, input.id, input.personId, actor),
});
