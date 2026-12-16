import { z } from "zod";
import {
  acceptProposal,
  acceptSchema,
  captureFind,
  findPatchSchema,
  quickAddSchema,
  removeFind,
  updateFind,
} from "../domains/homestead/finds";
import { layoutSchema, setShelfLayout } from "../domains/homestead/furniture";
import {
  criteriaSchema,
  createListing,
  listingInputSchema,
  listingPatchSchema,
  removeListing,
  saveCriteria,
  updateListing,
} from "../domains/homestead/land";
import {
  createMaintenance,
  maintenanceInputSchema,
  maintenancePatchSchema,
  markMaintenanceDone,
  removeMaintenance,
  updateMaintenance,
} from "../domains/homestead/maintenance";
import {
  addLevel,
  addStandardSteps,
  archivePart,
  createPart,
  getPart,
  levelPatchSchema,
  panesSchema,
  partInputSchema,
  partPatchSchema,
  removeLevel,
  resetPanes,
  restorePart,
  saveRelief,
  savePanes,
  terrainSchema,
  updateLevel,
  updatePart,
  updateTerrain,
} from "../domains/homestead/plan";
import {
  createFlow,
  createHeatOption,
  createLine,
  flowInputSchema,
  flowPatchSchema,
  heatOptionPatchSchema,
  heatOptionSchema,
  lineInputSchema,
  linePatchSchema,
  removeFlow,
  removeHeatOption,
  removeLine,
  updateFlow,
  updateHeatOption,
  updateLine,
} from "../domains/homestead/plan-networks";
import { createPlant, plantInputSchema, plantPatchSchema, removePlant, updatePlant } from "../domains/homestead/plants";
import {
  createElement,
  createSpace,
  elementInputSchema,
  elementPatchSchema,
  linkSpaceTransaction,
  removeElement,
  removeSpace,
  spaceInputSchema,
  spacePatchSchema,
  unlinkSpaceTransaction,
  updateElement,
  updateSpace,
} from "../domains/homestead/spaces";
import { AppError } from "../lib/errors";
import { defineAction } from "./action";

/**
 * Actions du homestead (lot 15). C'est le projet d'Alex : une IA peut y
 * travailler comme un architecte — espaces, éléments, plantes, annonces,
 * trouvailles, plan 3D, réseaux, entretiens — seule (ADR 0050 : « chercher
 * des opportunités », « préparer »). Ses critères, la taille du terrain, la
 * validation d'une trouvaille proposée, un entretien déclaré fait et tout
 * retrait attendent Alex ; valider ses propres propositions lui est interdit.
 */

const id = z.uuid();
const level = z.number().int().min(-3).max(6);

// ── Espaces, éléments, dépenses ──────────────────────────────────────────

export const createSpaceAction = defineAction({
  name: "homestead.space.create",
  module: "homestead",
  summary: "Ajouter un espace au projet (potager, atelier…)",
  effect: "create",
  agents: "autonomous",
  input: spaceInputSchema,
  run: async ({ db, actor }, input) => ({ id: await createSpace(db, input, actor) }),
});

export const updateSpaceAction = defineAction({
  name: "homestead.space.update",
  module: "homestead",
  summary: "Modifier un espace",
  effect: "update",
  agents: "autonomous",
  input: z.object({ id, patch: spacePatchSchema }),
  run: ({ db, actor }, input) => updateSpace(db, input.id, input.patch, actor),
});

export const removeSpaceAction = defineAction({
  name: "homestead.space.remove",
  module: "homestead",
  summary: "Retirer un espace",
  effect: "delete",
  agents: "validation",
  input: z.object({ id }),
  run: ({ db, actor }, input) => removeSpace(db, input.id, actor),
});

export const createElementAction = defineAction({
  name: "homestead.element.create",
  module: "homestead",
  summary: "Ajouter un élément (équipement, aménagement) relié à des espaces",
  effect: "create",
  agents: "autonomous",
  input: elementInputSchema,
  run: async ({ db, actor }, input) => ({ id: await createElement(db, input, actor) }),
});

export const updateElementAction = defineAction({
  name: "homestead.element.update",
  module: "homestead",
  summary: "Modifier un élément",
  effect: "update",
  agents: "autonomous",
  input: z.object({ id, patch: elementPatchSchema }),
  run: ({ db, actor }, input) => updateElement(db, input.id, input.patch, actor),
});

export const removeElementAction = defineAction({
  name: "homestead.element.remove",
  module: "homestead",
  summary: "Retirer un élément",
  effect: "delete",
  agents: "validation",
  input: z.object({ id }),
  run: ({ db, actor }, input) => removeElement(db, input.id, actor),
});

export const linkExpenseAction = defineAction({
  name: "homestead.expense.link",
  module: "homestead",
  summary: "Relier une dépense à un espace",
  effect: "update",
  agents: "autonomous",
  input: z.object({ spaceId: id, transactionId: id }),
  run: ({ db, actor }, input) => linkSpaceTransaction(db, input.spaceId, input.transactionId, actor),
});

export const unlinkExpenseAction = defineAction({
  name: "homestead.expense.unlink",
  module: "homestead",
  summary: "Détacher une dépense d'un espace",
  effect: "update",
  agents: "validation",
  input: z.object({ spaceId: id, transactionId: id }),
  run: ({ db, actor }, input) => unlinkSpaceTransaction(db, input.spaceId, input.transactionId, actor),
});

// ── Plantes, terrains, critères, trouvailles ─────────────────────────────

export const createPlantAction = defineAction({
  name: "homestead.plant.create",
  module: "homestead",
  summary: "Ajouter une plante",
  effect: "create",
  agents: "autonomous",
  input: plantInputSchema,
  run: async ({ db, actor }, input) => ({ id: await createPlant(db, input, actor) }),
});

export const updatePlantAction = defineAction({
  name: "homestead.plant.update",
  module: "homestead",
  summary: "Modifier une plante",
  effect: "update",
  agents: "autonomous",
  input: z.object({ id, patch: plantPatchSchema }),
  run: ({ db, actor }, input) => updatePlant(db, input.id, input.patch, actor),
});

export const removePlantAction = defineAction({
  name: "homestead.plant.remove",
  module: "homestead",
  summary: "Retirer une plante",
  effect: "delete",
  agents: "validation",
  input: z.object({ id }),
  run: ({ db, actor }, input) => removePlant(db, input.id, actor),
});

export const createListingAction = defineAction({
  name: "homestead.listing.create",
  module: "homestead",
  summary: "Ajouter une annonce de terrain (ou retrouver celle qui existe)",
  effect: "create",
  agents: "autonomous",
  input: listingInputSchema,
  run: ({ db, actor }, input) => createListing(db, input, actor),
});

export const updateListingAction = defineAction({
  name: "homestead.listing.update",
  module: "homestead",
  summary: "Modifier une annonce de terrain",
  effect: "update",
  agents: "autonomous",
  input: z.object({ id, patch: listingPatchSchema }),
  run: ({ db, actor }, input) => updateListing(db, input.id, input.patch, actor),
});

export const removeListingAction = defineAction({
  name: "homestead.listing.remove",
  module: "homestead",
  summary: "Retirer une annonce de terrain",
  effect: "delete",
  agents: "validation",
  input: z.object({ id }),
  run: ({ db, actor }, input) => removeListing(db, input.id, actor),
});

export const saveCriteriaAction = defineAction({
  name: "homestead.criteria.save",
  module: "homestead",
  summary: "Changer les critères de recherche d'un terrain",
  effect: "update",
  agents: "validation",
  input: criteriaSchema,
  run: ({ db, actor }, input) => saveCriteria(db, input, actor),
});

export const captureFindAction = defineAction({
  name: "homestead.find.capture",
  module: "homestead",
  summary: "Garder une trouvaille (un lien, une idée) « à trier »",
  effect: "create",
  agents: "autonomous",
  // Le Raccourci « Pour le Homestead » (ADR 0038) : son jeton ne permet que ce dépôt.
  tokenScopes: ["homestead"],
  input: quickAddSchema.extend({ via: z.enum(["app", "share", "voice"]).default("app") }),
  run: ({ db, actor }, { via, ...input }) => captureFind(db, input, via, actor),
});

export const updateFindAction = defineAction({
  name: "homestead.find.update",
  module: "homestead",
  summary: "Modifier une trouvaille",
  effect: "update",
  agents: "autonomous",
  input: z.object({ id, patch: findPatchSchema }),
  run: ({ db, actor }, input) => updateFind(db, input.id, input.patch, actor),
});

export const acceptFindAction = defineAction({
  name: "homestead.find.accept",
  module: "homestead",
  summary: "Valider le classement proposé pour une trouvaille",
  effect: "update",
  agents: "forbidden",
  input: z.object({ id, accepted: acceptSchema }),
  run: ({ db, actor }, input) => acceptProposal(db, input.id, input.accepted, actor),
});

export const removeFindAction = defineAction({
  name: "homestead.find.remove",
  module: "homestead",
  summary: "Retirer une trouvaille",
  effect: "delete",
  agents: "validation",
  input: z.object({ id }),
  run: ({ db, actor }, input) => removeFind(db, input.id, actor),
});

// ── Plan 3D ──────────────────────────────────────────────────────────────

export const updateTerrainAction = defineAction({
  name: "homestead.terrain.update",
  module: "homestead",
  summary: "Changer la taille du terrain du plan",
  effect: "update",
  agents: "validation",
  input: terrainSchema,
  run: ({ db, actor }, input) => updateTerrain(db, input, actor),
});

export const saveReliefAction = defineAction({
  name: "homestead.relief.save",
  module: "homestead",
  summary: "Enregistrer le relief du terrain",
  effect: "update",
  agents: "validation",
  // Le relief est vérifié par `saveRelief` (grille de hauteurs) ; ici, seulement sa présence.
  input: z.object({ relief: z.unknown() }),
  run: ({ db, actor }, input) => saveRelief(db, input.relief, actor),
});

export const createPartAction = defineAction({
  name: "homestead.part.create",
  module: "homestead",
  summary: "Ajouter une partie au plan (bâtiment, pièce, serre, chemin…)",
  effect: "create",
  agents: "autonomous",
  input: partInputSchema,
  run: async ({ db, actor }, input) => ({ id: await createPart(db, input, actor) }),
});

export const updatePartAction = defineAction({
  name: "homestead.part.update",
  module: "homestead",
  summary: "Modifier une partie du plan",
  effect: "update",
  agents: "autonomous",
  input: z.object({ id, patch: partPatchSchema }),
  run: ({ db, actor }, input) => updatePart(db, input.id, input.patch, actor),
});

export const archivePartAction = defineAction({
  name: "homestead.part.archive",
  module: "homestead",
  summary: "Retirer une partie du plan",
  effect: "delete",
  agents: "validation",
  input: z.object({ id }),
  run: ({ db, actor }, input) => archivePart(db, input.id, actor),
});

export const restorePartAction = defineAction({
  name: "homestead.part.restore",
  module: "homestead",
  summary: "Remettre une partie retirée du plan",
  effect: "update",
  agents: "autonomous",
  input: z.object({ id }),
  run: ({ db, actor }, input) => restorePart(db, input.id, actor),
});

export const addStandardStepsAction = defineAction({
  name: "homestead.part.steps",
  module: "homestead",
  summary: "Ajouter les étapes types (tâches) d'une partie planifiée",
  effect: "create",
  agents: "autonomous",
  input: z.object({ id }),
  run: async ({ db, actor }, input) => {
    const part = await getPart(db, input.id);
    if (!part || part.archived) throw new AppError("NOT_FOUND", "partie introuvable");
    if (!part.spaceId) throw new AppError("INVALID_INPUT", "planifie d'abord cette partie");
    return { created: await addStandardSteps(db, part.spaceId, part.name, actor) };
  },
});

export const addLevelAction = defineAction({
  name: "homestead.level.add",
  module: "homestead",
  summary: "Ajouter un étage ou un sous-sol à un bâtiment",
  effect: "create",
  agents: "autonomous",
  input: z.object({ id, direction: z.enum(["up", "down"]) }),
  run: async ({ db, actor }, input) => ({ level: await addLevel(db, input.id, input.direction, actor) }),
});

export const updateLevelAction = defineAction({
  name: "homestead.level.update",
  module: "homestead",
  summary: "Modifier un niveau d'un bâtiment",
  effect: "update",
  agents: "autonomous",
  input: z.object({ id, level, patch: levelPatchSchema }),
  run: ({ db, actor }, input) => updateLevel(db, input.id, input.level, input.patch, actor),
});

export const removeLevelAction = defineAction({
  name: "homestead.level.remove",
  module: "homestead",
  summary: "Retirer un niveau d'un bâtiment",
  effect: "delete",
  agents: "validation",
  input: z.object({ id, level }),
  run: ({ db, actor }, input) => removeLevel(db, input.id, input.level, actor),
});

export const setShelfLayoutAction = defineAction({
  name: "homestead.shelves.layout",
  module: "homestead",
  summary: "Changer la disposition des étagères d'un meuble (ce qui n'a plus de place en sort)",
  effect: "update",
  agents: "validation",
  input: z.object({ id, layout: layoutSchema }),
  run: ({ db, actor }, input) => setShelfLayout(db, input.id, input.layout, actor),
});

export const savePanesAction = defineAction({
  name: "homestead.panes.save",
  module: "homestead",
  summary: "Retenir la place des fenêtres d'une partie à l'écran",
  effect: "update",
  agents: "autonomous",
  input: z.object({ id, panes: panesSchema }),
  // Une préférence d'affichage : ni événement ni acteur (voir `savePanes`).
  run: ({ db }, input) => savePanes(db, input.id, input.panes),
});

export const resetPanesAction = defineAction({
  name: "homestead.panes.reset",
  module: "homestead",
  summary: "Remettre les fenêtres d'une partie à leur place",
  effect: "update",
  agents: "autonomous",
  input: z.object({ id }),
  run: ({ db }, input) => resetPanes(db, input.id),
});

// ── Réseaux, chauffage, entretiens ───────────────────────────────────────

export const createLineAction = defineAction({
  name: "homestead.line.create",
  module: "homestead",
  summary: "Tracer une ligne de réseau (eau, électricité…)",
  effect: "create",
  agents: "autonomous",
  input: lineInputSchema,
  run: async ({ db, actor }, input) => ({ id: await createLine(db, input, actor) }),
});

export const updateLineAction = defineAction({
  name: "homestead.line.update",
  module: "homestead",
  summary: "Modifier une ligne de réseau",
  effect: "update",
  agents: "autonomous",
  input: z.object({ id, patch: linePatchSchema }),
  run: ({ db, actor }, input) => updateLine(db, input.id, input.patch, actor),
});

export const removeLineAction = defineAction({
  name: "homestead.line.remove",
  module: "homestead",
  summary: "Retirer une ligne de réseau",
  effect: "delete",
  agents: "validation",
  input: z.object({ id }),
  run: ({ db, actor }, input) => removeLine(db, input.id, actor),
});

export const createFlowAction = defineAction({
  name: "homestead.flow.create",
  module: "homestead",
  summary: "Ajouter un flux (eau de pluie, compost…) entre deux parties",
  effect: "create",
  agents: "autonomous",
  input: flowInputSchema,
  run: async ({ db, actor }, input) => ({ id: await createFlow(db, input, actor) }),
});

export const updateFlowAction = defineAction({
  name: "homestead.flow.update",
  module: "homestead",
  summary: "Modifier un flux",
  effect: "update",
  agents: "autonomous",
  input: z.object({ id, patch: flowPatchSchema }),
  run: ({ db, actor }, input) => updateFlow(db, input.id, input.patch, actor),
});

export const removeFlowAction = defineAction({
  name: "homestead.flow.remove",
  module: "homestead",
  summary: "Retirer un flux",
  effect: "delete",
  agents: "validation",
  input: z.object({ id }),
  run: ({ db, actor }, input) => removeFlow(db, input.id, actor),
});

export const createHeatOptionAction = defineAction({
  name: "homestead.heat.create",
  module: "homestead",
  summary: "Ajouter une option de chauffage à comparer",
  effect: "create",
  agents: "autonomous",
  input: heatOptionSchema,
  run: async ({ db, actor }, input) => ({ id: await createHeatOption(db, input, actor) }),
});

export const updateHeatOptionAction = defineAction({
  name: "homestead.heat.update",
  module: "homestead",
  summary: "Modifier une option de chauffage",
  effect: "update",
  agents: "autonomous",
  input: z.object({ id, patch: heatOptionPatchSchema }),
  run: ({ db, actor }, input) => updateHeatOption(db, input.id, input.patch, actor),
});

export const removeHeatOptionAction = defineAction({
  name: "homestead.heat.remove",
  module: "homestead",
  summary: "Retirer une option de chauffage",
  effect: "delete",
  agents: "validation",
  input: z.object({ id }),
  run: ({ db, actor }, input) => removeHeatOption(db, input.id, actor),
});

export const createMaintenanceAction = defineAction({
  name: "homestead.maintenance.create",
  module: "homestead",
  summary: "Ajouter un entretien à faire (tous les N mois)",
  effect: "create",
  agents: "autonomous",
  input: maintenanceInputSchema,
  run: async ({ db, actor }, input) => ({ id: await createMaintenance(db, input, actor) }),
});

export const updateMaintenanceAction = defineAction({
  name: "homestead.maintenance.update",
  module: "homestead",
  summary: "Modifier un entretien",
  effect: "update",
  agents: "autonomous",
  input: z.object({ id, patch: maintenancePatchSchema }),
  run: ({ db, actor }, input) => updateMaintenance(db, input.id, input.patch, actor),
});

export const maintenanceDoneAction = defineAction({
  name: "homestead.maintenance.done",
  module: "homestead",
  summary: "Noter un entretien fait (le prochain est recalculé)",
  effect: "update",
  agents: "validation",
  input: z.object({ id }),
  run: ({ db, actor }, input) => markMaintenanceDone(db, input.id, actor),
});

export const removeMaintenanceAction = defineAction({
  name: "homestead.maintenance.remove",
  module: "homestead",
  summary: "Retirer un entretien",
  effect: "delete",
  agents: "validation",
  input: z.object({ id }),
  run: ({ db, actor }, input) => removeMaintenance(db, input.id, actor),
});
