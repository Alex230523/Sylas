import { finishShopping, finishShoppingSchema } from "../domains/inventory/consumable-shopping";
import { z } from "zod";
import {
  addGenomeMarker,
  createLabReport,
  deleteGenome,
  deleteGenomeMarker,
  deleteLabReport,
  genomeUploadSchema,
  labReportSchema,
  markerSchema,
  profileSchema,
  saveGenome,
  saveHealthProfile,
} from "../domains/health/dossier";
import { addManualObservation, manualObservationSchema, removeObservation } from "../domains/health/observations";
import { deviceSchema, eraseOriginObservations, eraseOriginSchema, removeDevice, saveDevice } from "../domains/health/devices";
import { saveSleepEnvironment, sleepEnvironmentSchema } from "../domains/health/sleep-environment";
import { saveTodayTiles, todayTilesSchema } from "../domains/health/today-tiles";
import { fileImportSchema, runFileImport } from "../domains/health/file-import";
import { addShoppingItem, removeShoppingItem, setShoppingDone, shoppingInputSchema } from "../domains/health/shopping";
import {
  aisleOrderInputSchema,
  createShoppingList,
  linkShoppingListEvent,
  moveShoppingItem,
  removeShoppingList,
  renameShoppingList,
  setShoppingListAisles,
  shoppingListInputSchema,
} from "../domains/health/shopping-lists";
import { confirmSlot, intakeInputSchema, recordIntake, skipSlot, slotInputSchema } from "../domains/health/intakes";
import {
  appointmentInputSchema,
  appointmentNotesSchema,
  conditionInputSchema,
  createAppointment,
  deleteAppointment,
  deleteCondition,
  deleteVaccine,
  practitionerInputSchema,
  removePractitioner,
  saveCondition,
  savePractitioner,
  saveVaccine,
  updateAppointmentNotes,
  vaccineInputSchema,
} from "../domains/health/records";
import {
  createTreatment,
  deleteTreatment,
  restockSchema,
  restockTreatment,
  treatmentInputSchema,
  treatmentPatchSchema,
  updateTreatment,
} from "../domains/health/treatments";
import {
  addEmergencyContact,
  deleteEmergencyContact,
  emergencyContactPatchSchema,
  emergencyContactSchema,
  emergencyOrderSchema,
  reorderEmergencyContacts,
  updateEmergencyContact,
} from "../domains/health/emergency";
import { ingestHealthExport } from "../domains/sport/apple-health";
import { defineAction, keyringOf } from "./action";

/**
 * Actions de la santé (lot 15). Zone protégée : aucune IA n'y écrit, quelle
 * que soit la demande (ADR 0050 — « interdit »), et Alex doit s'être
 * connecté il y a peu (`recentAuth`), sauf pour noter une prise : cocher
 * « c'est pris » ne montre ni ne révèle rien.
 *
 * Les réponses ne portent jamais de contenu médical : un identifiant, un
 * nombre, rien de plus (l'écran relit le dossier lui-même).
 */

const id = z.object({ id: z.uuid() });
const health = { module: "sante", agents: "forbidden", recentAuth: true } as const;

export const saveProfileAction = defineAction({
  ...health,
  name: "health.profile.save",
  summary: "Enregistrer la fiche de base de la santé",
  effect: "update",
  input: profileSchema,
  run: (ctx, input) => saveHealthProfile(ctx.db, keyringOf(ctx), input, ctx.actor),
});

export const createConditionAction = defineAction({
  ...health,
  name: "health.condition.create",
  summary: "Ajouter un problème de santé au dossier",
  effect: "create",
  input: conditionInputSchema,
  run: async (ctx, input) => ({ id: await saveCondition(ctx.db, keyringOf(ctx), null, input, ctx.actor) }),
});

export const updateConditionAction = defineAction({
  ...health,
  name: "health.condition.update",
  summary: "Modifier un problème de santé",
  effect: "update",
  input: z.object({ id: z.uuid(), condition: conditionInputSchema }),
  run: async (ctx, input) => {
    await saveCondition(ctx.db, keyringOf(ctx), input.id, input.condition, ctx.actor);
  },
});

export const deleteConditionAction = defineAction({
  ...health,
  name: "health.condition.delete",
  summary: "Retirer un problème de santé du dossier",
  effect: "delete",
  input: id,
  run: ({ db, actor, meta }, input) => deleteCondition(db, input.id, actor, meta),
});

export const createVaccineAction = defineAction({
  ...health,
  name: "health.vaccine.create",
  summary: "Ajouter un vaccin",
  effect: "create",
  input: vaccineInputSchema,
  run: async (ctx, input) => ({ id: await saveVaccine(ctx.db, keyringOf(ctx), null, input, ctx.actor) }),
});

export const updateVaccineAction = defineAction({
  ...health,
  name: "health.vaccine.update",
  summary: "Modifier un vaccin",
  effect: "update",
  input: z.object({ id: z.uuid(), vaccine: vaccineInputSchema }),
  run: async (ctx, input) => {
    await saveVaccine(ctx.db, keyringOf(ctx), input.id, input.vaccine, ctx.actor);
  },
});

export const deleteVaccineAction = defineAction({
  ...health,
  name: "health.vaccine.delete",
  summary: "Retirer un vaccin du dossier",
  effect: "delete",
  input: id,
  run: ({ db, actor, meta }, input) => deleteVaccine(db, input.id, actor, meta),
});

export const savePractitionerAction = defineAction({
  ...health,
  name: "health.practitioner.save",
  summary: "Compter une personne du CRM parmi les soignants",
  effect: "create",
  input: practitionerInputSchema,
  run: (ctx, input) => savePractitioner(ctx.db, keyringOf(ctx), input, ctx.actor),
});

export const removePractitionerAction = defineAction({
  ...health,
  name: "health.practitioner.remove",
  summary: "Ne plus compter une personne parmi les soignants",
  effect: "delete",
  input: z.object({ personId: z.uuid() }),
  run: ({ db, actor }, input) => removePractitioner(db, input.personId, actor),
});

export const createAppointmentAction = defineAction({
  ...health,
  name: "health.appointment.create",
  summary: "Ajouter un rendez-vous médical (dans l'agenda sous un titre neutre si demandé)",
  effect: "create",
  input: appointmentInputSchema,
  run: async (ctx, input) => ({ id: await createAppointment(ctx.db, keyringOf(ctx), input, ctx.actor) }),
});

export const updateAppointmentAction = defineAction({
  ...health,
  name: "health.appointment.update",
  summary: "Noter le motif et ce qui a été dit lors d'un rendez-vous",
  effect: "update",
  input: appointmentNotesSchema.extend({ id: z.uuid() }),
  run: (ctx, { id: appointmentId, ...input }) => updateAppointmentNotes(ctx.db, keyringOf(ctx), appointmentId, input, ctx.actor),
});

export const deleteAppointmentAction = defineAction({
  ...health,
  name: "health.appointment.delete",
  summary: "Retirer un rendez-vous du dossier (l'événement de l'agenda reste)",
  effect: "delete",
  input: id,
  run: ({ db, actor, meta }, input) => deleteAppointment(db, input.id, actor, meta),
});

export const createLabReportAction = defineAction({
  ...health,
  name: "health.lab_report.create",
  summary: "Ajouter une prise de sang et ses valeurs",
  effect: "create",
  input: labReportSchema,
  run: async (ctx, input) => ({ id: await createLabReport(ctx.db, keyringOf(ctx), input, ctx.actor) }),
});

export const deleteLabReportAction = defineAction({
  ...health,
  name: "health.lab_report.delete",
  summary: "Retirer une prise de sang du dossier",
  effect: "delete",
  input: id,
  run: ({ db, actor, meta }, input) => deleteLabReport(db, input.id, actor, meta),
});

export const saveGenomeAction = defineAction({
  ...health,
  name: "health.genome.save",
  summary: "Enregistrer le fichier brut d'un test génétique (compressé, chiffré)",
  effect: "create",
  // La taille est bornée par la porte, pendant la lecture du fichier.
  input: genomeUploadSchema.extend({ fileText: z.string().min(1) }),
  run: (ctx, { fileText, ...options }) => saveGenome(ctx.db, keyringOf(ctx), fileText, options, ctx.actor, ctx.meta),
});

export const deleteGenomeAction = defineAction({
  ...health,
  name: "health.genome.delete",
  summary: "Effacer le génome (les marqueurs suivis restent, sans génotype)",
  effect: "delete",
  input: z.object({}),
  run: ({ db, actor, meta }) => deleteGenome(db, actor, meta),
});

export const addGenomeMarkerAction = defineAction({
  ...health,
  name: "health.genome_marker.add",
  summary: "Suivre un marqueur génétique",
  effect: "create",
  input: markerSchema,
  run: async (ctx, input) => ({ id: await addGenomeMarker(ctx.db, keyringOf(ctx), input, ctx.actor) }),
});

export const deleteGenomeMarkerAction = defineAction({
  ...health,
  name: "health.genome_marker.delete",
  summary: "Ne plus suivre un marqueur génétique",
  effect: "delete",
  input: id,
  run: ({ db, actor, meta }, input) => deleteGenomeMarker(db, input.id, actor, meta),
});

// Plan unique 36 : contacts d'urgence reliés aux fiches du CRM. La réponse ne dit ni qui ni quel numéro.
export const addEmergencyContactAction = defineAction({
  ...health,
  name: "health.emergency_contact.add",
  summary: "Ajouter un contact d'urgence (une fiche des contacts)",
  effect: "create",
  input: emergencyContactSchema,
  run: async (ctx, input) => ({ id: await addEmergencyContact(ctx.db, keyringOf(ctx), input, ctx.actor) }),
});

export const updateEmergencyContactAction = defineAction({
  ...health,
  name: "health.emergency_contact.update",
  summary: "Modifier un contact d'urgence (numéro préféré, lien, fiche)",
  effect: "update",
  input: z.object({ id: z.uuid(), contact: emergencyContactPatchSchema }),
  run: async (ctx, input) => {
    await updateEmergencyContact(ctx.db, keyringOf(ctx), input.id, input.contact, ctx.actor);
  },
});

export const reorderEmergencyContactsAction = defineAction({
  ...health,
  name: "health.emergency_contact.reorder",
  summary: "Changer l'ordre d'appel des contacts d'urgence",
  effect: "update",
  input: emergencyOrderSchema,
  run: ({ db, actor }, input) => reorderEmergencyContacts(db, input, actor),
});

export const deleteEmergencyContactAction = defineAction({
  ...health,
  name: "health.emergency_contact.delete",
  summary: "Retirer un contact d'urgence (la fiche reste dans Contacts)",
  effect: "delete",
  input: id,
  run: ({ db, actor, meta }, input) => deleteEmergencyContact(db, input.id, actor, meta),
});

export const createTreatmentAction = defineAction({
  ...health,
  name: "health.treatment.create",
  summary: "Ajouter un complément ou un médicament",
  effect: "create",
  input: treatmentInputSchema,
  run: async (ctx, input) => ({ id: (await createTreatment(ctx.db, keyringOf(ctx), input, ctx.actor)).id }),
});

export const updateTreatmentAction = defineAction({
  ...health,
  name: "health.treatment.update",
  summary: "Modifier un traitement (posologie, stock, nom…)",
  effect: "update",
  input: z.object({ id: z.uuid(), patch: treatmentPatchSchema }),
  run: async (ctx, input) => {
    await updateTreatment(ctx.db, keyringOf(ctx), input.id, input.patch, ctx.actor);
  },
});

export const restockTreatmentAction = defineAction({
  ...health,
  name: "health.treatment.restock",
  summary: "Noter un rachat (« J'ai racheté »)",
  effect: "update",
  input: restockSchema.extend({ id: z.uuid() }),
  run: ({ db, actor }, { id: treatmentId, ...input }) => restockTreatment(db, treatmentId, input, actor),
});

export const deleteTreatmentAction = defineAction({
  ...health,
  name: "health.treatment.delete",
  summary: "Arrêter et archiver un traitement",
  effect: "delete",
  input: id,
  run: ({ db, actor, meta }, input) => deleteTreatment(db, input.id, actor, meta),
});

export const recordIntakeAction = defineAction({
  ...health,
  recentAuth: false,
  name: "health.intake.record",
  summary: "Noter une prise, ou une prise sautée",
  effect: "create",
  input: intakeInputSchema,
  run: ({ db, actor }, input) => recordIntake(db, input, actor),
});

export const confirmSlotAction = defineAction({
  ...health,
  recentAuth: false,
  name: "health.slot.confirm",
  summary: "Noter « c'est pris » pour tout un créneau (rend le nombre de prises notées)",
  effect: "create",
  input: slotInputSchema,
  run: async ({ db, actor }, input) => ({ recorded: await confirmSlot(db, input, actor) }),
});

// Plan unique 20 : « Pas ce soir » depuis la fenêtre d'une prise, sans reconfirmer (rien n'est lu).
export const skipSlotAction = defineAction({
  ...health,
  recentAuth: false,
  name: "health.slot.skip",
  summary: "Noter « pas ce soir » pour tout un créneau (rend le nombre de prises sautées)",
  effect: "create",
  input: slotInputSchema,
  run: async ({ db, actor }, input) => ({ skipped: await skipSlot(db, input, actor) }),
});

// La liste des courses de la santé (compléments à racheter…) : pas de connexion
// récente, comme une prise ; une IA n'y écrit pas plus qu'ailleurs en santé.
const shopping = { ...health, recentAuth: false } as const;

export const addShoppingAction = defineAction({
  ...shopping,
  name: "health.shopping.add",
  summary: "Ajouter un article à la liste des courses",
  effect: "create",
  input: shoppingInputSchema,
  run: async ({ db, actor }, input) => ({ item: await addShoppingItem(db, input, actor) }),
});

export const setShoppingDoneAction = defineAction({
  ...shopping,
  name: "health.shopping.done",
  summary: "Cocher ou décocher un article de la liste des courses",
  effect: "update",
  input: z.object({ id: z.uuid(), done: z.boolean() }),
  run: ({ db, actor }, input) => setShoppingDone(db, input.id, input.done, actor),
});

export const removeShoppingAction = defineAction({
  ...shopping,
  name: "health.shopping.remove",
  summary: "Retirer un article de la liste des courses",
  effect: "delete",
  input: id,
  run: ({ db, actor }, input) => removeShoppingItem(db, input.id, actor),
});

// Listes par magasin (ADR 0080) : les mêmes règles que la liste elle-même.
export const createShoppingListAction = defineAction({
  ...shopping,
  name: "health.shopping.list.create",
  summary: "Créer une liste de courses (un magasin)",
  effect: "create",
  input: shoppingListInputSchema,
  run: async ({ db, actor }, input) => ({ id: await createShoppingList(db, input, actor) }),
});

export const renameShoppingListAction = defineAction({
  ...shopping,
  name: "health.shopping.list.rename",
  summary: "Renommer une liste de courses",
  effect: "update",
  input: shoppingListInputSchema.extend({ id: z.uuid() }),
  run: ({ db, actor }, { id: listId, ...input }) => renameShoppingList(db, listId, input, actor),
});

export const removeShoppingListAction = defineAction({
  ...shopping,
  name: "health.shopping.list.remove",
  summary: "Supprimer une liste de courses (ses articles retournent « à ranger »)",
  effect: "delete",
  input: id,
  run: ({ db, actor }, input) => removeShoppingList(db, input.id, actor),
});

export const linkShoppingListAction = defineAction({
  ...shopping,
  name: "health.shopping.list.link",
  summary: "Relier une liste de courses à un rendez-vous de l'agenda, ou retirer le lien",
  effect: "update",
  input: z.object({ id: z.uuid(), eventId: z.uuid().nullable() }),
  run: ({ db, actor }, input) => linkShoppingListEvent(db, input.id, input.eventId, actor),
});

export const orderShoppingListAislesAction = defineAction({
  ...shopping,
  name: "health.shopping.list.aisles",
  summary: "Fixer l'ordre des rayons d'une liste de courses (celui du magasin)",
  effect: "update",
  input: aisleOrderInputSchema.extend({ id: z.uuid() }),
  run: ({ db, actor }, input) => setShoppingListAisles(db, input.id, { aisles: input.aisles }, actor),
});

export const moveShoppingAction = defineAction({
  ...shopping,
  name: "health.shopping.move",
  summary: "Ranger un article dans une liste de courses, ou le remettre « à ranger »",
  effect: "update",
  input: z.object({ id: z.uuid(), listId: z.uuid().nullable() }),
  run: ({ db, actor }, input) => moveShoppingItem(db, input.id, input.listId, actor),
});

export const clearShoppingAction = defineAction({
  ...shopping,
  name: "health.shopping.clear",
  summary: "Vider les articles cochés de la liste des courses",
  effect: "delete",
  input: finishShoppingSchema,
  run: ({ db, actor }, input) => finishShopping(db, actor, input),
});

export const removeObservationAction = defineAction({
  ...health,
  name: "health.observation.remove",
  summary: "Retirer une observation des mesures (elle ne revient pas au prochain envoi)",
  effect: "delete",
  input: id,
  run: (ctx, input) => removeObservation(ctx.db, keyringOf(ctx), input.id, ctx.actor, ctx.meta),
});

export const addObservationAction = defineAction({
  ...health,
  name: "health.observation.add",
  summary: "Saisir une mesure à la main (poids, tension, tour de taille…)",
  effect: "create",
  input: manualObservationSchema,
  run: (ctx, input) => addManualObservation(ctx.db, keyringOf(ctx), input, ctx.actor),
});

export const createDeviceAction = defineAction({
  ...health,
  name: "health.device.create",
  summary: "Noter un appareil de santé (balance, montre, tensiomètre…)",
  effect: "create",
  input: deviceSchema,
  run: async (ctx, input) => ({ id: await saveDevice(ctx.db, keyringOf(ctx), null, input, ctx.actor) }),
});

export const updateDeviceAction = defineAction({
  ...health,
  name: "health.device.update",
  summary: "Modifier la fiche d'un appareil de santé",
  effect: "update",
  input: z.object({ id: z.uuid(), device: deviceSchema }),
  run: async (ctx, input) => {
    await saveDevice(ctx.db, keyringOf(ctx), input.id, input.device, ctx.actor);
  },
});

export const removeDeviceAction = defineAction({
  ...health,
  name: "health.device.remove",
  summary: "Retirer la fiche d'un appareil de santé (ses mesures restent)",
  effect: "delete",
  input: id,
  run: (ctx, input) => removeDevice(ctx.db, keyringOf(ctx), input.id, ctx.actor, ctx.meta),
});

export const eraseOriginAction = defineAction({
  ...health,
  name: "health.device.erase_data",
  summary: "Effacer toutes les mesures reçues d'un appareil",
  effect: "delete",
  input: eraseOriginSchema,
  run: async (ctx, input) => ({ erased: await eraseOriginObservations(ctx.db, keyringOf(ctx), input, ctx.actor) }),
});

export const saveSleepEnvironmentAction = defineAction({
  ...health,
  name: "health.sleep_environment.save",
  summary: "Activer, couper ou régler le rapprochement des nuits et des capteurs de la chambre",
  effect: "update",
  input: sleepEnvironmentSchema,
  run: (ctx, input) => saveSleepEnvironment(ctx.db, input, ctx.actor),
});

export const saveTodayTilesAction = defineAction({
  ...health,
  name: "health.today_tiles.save",
  summary: "Choisir les mesures de santé montrées sur Aujourd'hui",
  effect: "update",
  input: todayTilesSchema,
  run: (ctx, input) => saveTodayTiles(ctx.db, input, ctx.actor),
});

/** Un lot de l'export complet de l'app Santé, au format de Health Auto Export (src/domains/health/apple-export.ts). */
export const APPLE_EXPORT_BATCH_MAX_BYTES = 16 * 1024 * 1024;

export const importAppleExportAction = defineAction({
  ...health,
  name: "health.apple_export.import",
  summary: "Vérifier ou importer un lot de l'export complet de l'app Santé d'Apple (historique)",
  effect: "create",
  input: z.strictObject({ apply: z.boolean(), payload: z.unknown() }),
  // L'historique ne remplace jamais une mesure du jour déjà là ; `apply: false` calcule puis défait tout.
  run: (ctx, input) =>
    ingestHealthExport(ctx.db, keyringOf(ctx), input.payload, {
      automation: "Export de l'app Santé",
      actor: ctx.actor,
      fillOnly: true,
      dryRun: !input.apply,
    }),
});

export const importFileAction = defineAction({
  ...health,
  name: "health.import.run",
  summary: "Vérifier ou importer un fichier de mesures (CSV)",
  effect: "create",
  input: fileImportSchema,
  run: (ctx, input) => runFileImport(ctx.db, keyringOf(ctx), input, ctx.actor),
});
