import { defineConfig, globalIgnores } from "eslint/config";
import next from "eslint-config-next/core-web-vitals";
import ts from "eslint-config-next/typescript";

/**
 * Le cœur de SYLAS (socle, modules métier, connecteurs, automatisations, IA,
 * scripts et worker) reste en TypeScript pur, indépendant de Next.js et de
 * React (ADR 0002). Cette règle le rend vérifiable : une importation interdite
 * casse le lint au lieu de passer inaperçue en revue de code.
 */
const frameworkFreeCore = {
  files: [
    "src/lib/**/*.ts",
    "src/domains/**/*.ts",
    "src/connectors/**/*.ts",
    "src/automations/**/*.ts",
    "src/ai/**/*.ts",
    "src/actions/**/*.ts",
    "scripts/**/*.ts",
  ],
  rules: {
    "no-restricted-imports": [
      "error",
      {
        patterns: [
          {
            group: ["next", "next/*", "server-only", "client-only"],
            message: "Le cœur reste indépendant de Next.js (ADR 0002) : la colle Next.js vit dans src/server ou src/app.",
          },
          {
            group: ["react", "react/*", "react-dom", "react-dom/*"],
            message: "Le cœur ne dépend pas de React (ADR 0002).",
          },
          {
            group: ["@/app/*", "@/components/*", "@/server/*"],
            message: "Le cœur ne dépend pas de l'interface ni de la colle Next.js.",
          },
        ],
      },
    ],
  },
};

/**
 * La couche d'actions est la seule porte vers les données (ADR 0045, lot 15).
 * Pour chaque module passé aux actions, les fonctions qui écrivent ne
 * s'importent plus depuis l'interface ni la colle Next.js : une route appelle
 * `ownerAction` (ou `runAction`), qui valide, autorise et ouvre la
 * transaction. La liste s'allonge à chaque module migré.
 */
const writesGoThroughActions = {
  files: ["src/app/**/*.{ts,tsx}", "src/server/**/*.ts", "src/components/**/*.{ts,tsx}"],
  rules: {
    "no-restricted-imports": [
      "error",
      {
        paths: [
          {
            name: "next/link",
            message: "Un lien passe par @/components/link : celui de Next, sans préchargement (note du 27/12/2026).",
          },
          {
            name: "@/domains/tasks/tasks",
            importNames: ["createTask", "createTaskLinkedTo", "updateTask", "setTaskStatus", "archiveTask", "postponeTask"],
            message: "Écriture d'une tâche : passer par une action (ownerAction, ADR 0045).",
          },
          {
            name: "@/domains/tasks/legal-review",
            importNames: ["recordLegalReview"],
            message: "Noter un contrôle de la veille légale : action « tasks.legal_review.record » (ADR 0045).",
          },
          {
            name: "@/domains/tasks/focus",
            importNames: ["startFocusSession", "changeFocusSession", "endFocusSession"],
            message: "Séance de concentration : passer par une action (ownerAction, ADR 0045).",
          },
          {
            name: "@/domains/tasks/capture",
            importNames: ["captureTask"],
            message: "Capture d'une tâche : action « tasks.capture » (ADR 0045).",
          },
          {
            name: "@/automations/plan-task",
            importNames: ["planTaskInCalendar", "unplanTask"],
            message: "Placer une tâche dans l'agenda, ou la remettre au carnet : actions « tasks.plan », « tasks.unplan » (ADR 0045).",
          },
          {
            name: "@/domains/business/business",
            importNames: [
              "saveAllowanceCap",
              "createAllowance",
              "deleteAllowance",
              "createFunding",
              "updateFunding",
              "archiveFunding",
              "createPayout",
              "deletePayout",
            ],
            message: "Écriture d'une fenêtre de projet : passer par une action (ownerAction, ADR 0045).",
          },
          {
            name: "@/domains/calendar/overlaps",
            importNames: ["acceptOverlap", "reactivateOverlap", "dismissOverlapSuggestion"],
            message:
              "Chevauchement gardé, réactivé ou proposition ignorée : actions « calendar.overlap.accept », « calendar.overlap.reactivate » et « calendar.overlap.dismiss_suggestion » (ADR 0045).",
          },
          {
            name: "@/domains/calendar/places",
            importNames: ["createPlace", "updatePlace", "archivePlace", "setCommuteMode", "removeCommute"],
            message: "Lieu fréquent ou trajet mesuré : actions « calendar.place.* » et « calendar.commute.* » (ADR 0045).",
          },
          {
            name: "@/domains/assistant/remarks",
            importNames: ["dismissRemark"],
            message: "Écarter une remarque de SYLAS : action « cockpit.remark.dismiss » (ADR 0045).",
          },
          {
            name: "@/domains/calendar/events",
            importNames: ["createLocalEvent", "updateLocalEvent", "deleteLocalEvent", "deleteOccurrence", "resolveConflict"],
            message: "Écriture dans l'agenda : passer par une action (ownerAction, ADR 0045).",
          },
          {
            name: "@/domains/calendar/event-links",
            importNames: ["setEventContext", "linkEventHabit"],
            message: "Casquette ou habitude d'un événement : actions « calendar.event.set_context » et « calendar.event.link_habit ».",
          },
          {
            name: "@/domains/calendar/outbox",
            importNames: ["retryOutboxEntry"],
            message: "Relance d'un envoi : action « calendar.outbox.retry ».",
          },
          {
            name: "@/domains/calendar/calendars",
            importNames: ["updateCalendar"],
            message: "Réglage d'un calendrier : action « calendar.calendar.update ».",
          },
          {
            name: "@/domains/tasks/deadlines",
            importNames: ["saveDeadline", "deleteDeadline"],
            message: "Échéance récurrente : passer par une action (ownerAction, ADR 0045).",
          },
          {
            name: "@/domains/finances/proposals",
            importNames: ["acceptProposals", "retryFailedWrites"],
            message: "Lot de propositions : actions « finances.suggestion.accept_all » et « finances.writes.retry_failed ».",
          },
          {
            name: "@/domains/finances/categories",
            importNames: ["setTransactionCategory", "acceptSuggestion", "rejectSuggestion", "undoAutoCategory"],
            message: "Classement d'une transaction : passer par une action (ownerAction, ADR 0045).",
          },
          { name: "@/domains/finances/advances", importNames: ["markAdvance"], message: "Avance : action « finances.advance.mark »." },
          {
            name: "@/domains/finances/settings",
            importNames: ["updateFinanceSettings"],
            message: "Réglages des finances : action « finances.settings.update ».",
          },
          {
            name: "@/connectors/finance-accounts",
            importNames: ["setBudgetContext", "setAccountConsent"],
            message: "Budget suivi ou compte : passer par une action (ownerAction, ADR 0045).",
          },
          {
            name: "@/domains/budget/budget",
            importNames: ["updateBudgetSettings", "createFixedCost", "updateFixedCost", "deleteFixedCost"],
            message: "Budget de SYLAS : passer par une action (ownerAction, ADR 0045).",
          },
          {
            name: "@/domains/health/dossier",
            importNames: [
              "saveHealthProfile",
              "createLabReport",
              "deleteLabReport",
              "saveGenome",
              "deleteGenome",
              "addGenomeMarker",
              "deleteGenomeMarker",
            ],
            message: "Écriture dans le dossier de santé : passer par une action (ownerAction, ADR 0045).",
          },
          {
            name: "@/domains/health/records",
            importNames: [
              "saveCondition",
              "deleteCondition",
              "saveVaccine",
              "deleteVaccine",
              "savePractitioner",
              "removePractitioner",
              "createAppointment",
              "updateAppointmentNotes",
              "deleteAppointment",
            ],
            message: "Écriture dans le dossier de santé : passer par une action (ownerAction, ADR 0045).",
          },
          {
            name: "@/domains/health/treatments",
            importNames: ["createTreatment", "updateTreatment", "restockTreatment", "deleteTreatment"],
            message: "Écriture d'un traitement : passer par une action (ownerAction, ADR 0045).",
          },
          {
            name: "@/domains/health/intakes",
            importNames: ["recordIntake", "confirmSlot", "skipSlot"],
            message: "Prise notée : passer par une action (ownerAction, ADR 0045).",
          },
          {
            name: "@/domains/mail/drafts",
            importNames: ["saveDraft", "discardDraft", "queueReply"],
            message: "Brouillon ou envoi d'une réponse : passer par une action (ownerAction, ADR 0045).",
          },
          { name: "@/domains/mail/inbox", importNames: ["setMailHandled"], message: "Mail traité : action « mail.handled.set »." },
          {
            name: "@/domains/mail/senders",
            importNames: ["setSenderContext", "removeSenderContext"],
            message: "Expéditeur relié à une casquette : actions « mail.sender_context.set » et « .remove ».",
          },
          {
            name: "@/domains/crm/linkedin",
            importNames: ["setPersonLinkedin", "importLinkedinConnections"],
            message: "Lien LinkedIn : actions « crm.person.set_linkedin » et « crm.linkedin.import ».",
          },
          {
            name: "@/domains/mail/slack",
            importNames: ["dismissSlackWaiting", "slackWaitingToTask"],
            message: "Message Slack : actions « slack.waiting.dismiss » et « slack.waiting.to_task ».",
          },
          {
            name: "@/domains/mail/outbox",
            importNames: ["queueArchive", "retryReply"],
            message: "Ranger ou renvoyer un mail : passer par une action (ADR 0045).",
          },
          {
            name: "@/domains/mail/parcels",
            importNames: ["setParcelStatus"],
            message: "État d'un colis : action « mail.parcel.set_status ».",
          },
          {
            name: "@/domains/mail/mail-tasks",
            importNames: ["createTaskFromMail"],
            message: "Tâche liée à un mail : action « mail.task.create ».",
          },
          {
            name: "@/domains/mail/bills",
            importNames: ["markBillPaid"],
            message: "Facture payée : action « mail.bill.mark_paid ».",
          },
          {
            name: "@/domains/mail/triage",
            importNames: ["correctTriage", "requeueTriage"],
            message: "Tri d'un mail : passer par une action (ADR 0045).",
          },
          {
            name: "@/domains/crm/people",
            importNames: ["createPerson", "updatePerson", "deletePerson"],
            message: "Écriture d'une personne : passer par une action (ownerAction, ADR 0045).",
          },
          {
            name: "@/domains/crm/organizations",
            importNames: ["createOrganization", "updateOrganization"],
            message: "Écriture d'une organisation : passer par une action (ownerAction, ADR 0045).",
          },
          {
            name: "@/domains/crm/interactions",
            importNames: ["addInteractionNote", "deleteInteractionNote"],
            message: "Échange noté : passer par une action (ownerAction, ADR 0045).",
          },
          {
            name: "@/domains/crm/relationships",
            importNames: ["addRelationship", "removeRelationship"],
            message: "Relation entre personnes : passer par une action (ownerAction, ADR 0045).",
          },
          {
            name: "@/domains/crm/address-books",
            importNames: ["updateAddressBook"],
            message: "Réglage d'un carnet : action « crm.address_book.update ».",
          },
          {
            name: "@/domains/crm/outbox",
            importNames: ["retryContactOutboxEntry"],
            message: "Relance vers iCloud : action « crm.outbox.retry ».",
          },
          {
            name: "@/domains/home/entities",
            importNames: ["setFavorite", "updateHomeSettings"],
            message: "Écriture de la page Maison : passer par une action (ownerAction, ADR 0045).",
          },
          { name: "@/connectors/home-accounts", importNames: ["refreshHome"], message: "Relire la maison : action « home.refresh »." },
          {
            name: "@/domains/notes/notes",
            importNames: ["createNote", "updateNote", "removeNote", "meetingNote"],
            message: "Écriture d'une note : passer par une action (ownerAction, ADR 0045).",
          },
          { name: "@/domains/notes/memo", importNames: ["retryMemo"], message: "Compte rendu d'un mémo : action « notes.memo.retry »." },
          {
            name: "@/domains/travel/trips",
            importNames: [
              "createTrip",
              "updateTrip",
              "removeTrip",
              "addStop",
              "updateStop",
              "moveStop",
              "removeStop",
              "addChecklist",
              "linkTripTransaction",
              "unlinkTripTransaction",
            ],
            message: "Écriture d'un voyage : passer par une action (ownerAction, ADR 0045).",
          },
          {
            name: "@/domains/travel/places",
            importNames: ["createPlace", "updatePlace", "removePlace"],
            message: "Écriture d'un lieu : passer par une action (ownerAction, ADR 0045).",
          },
          {
            name: "@/domains/travel/trains",
            importNames: ["addTrainRoute", "removeTrainRoute", "setHomeStation"],
            message: "Écriture d'un trajet en train : passer par une action (ownerAction, ADR 0045).",
          },
          {
            name: "@/domains/travel/photos",
            importNames: ["setTripCover"],
            message: "Couverture d'un voyage : action « travel.cover.set ».",
          },
          { name: "@/domains/travel/journal", importNames: ["saveJournal"], message: "Carnet de voyage : action « travel.journal.save »." },
          {
            name: "@/connectors/photos-accounts",
            importNames: ["rereadTripPhotos"],
            message: "Photos d'un voyage : action « travel.photos.reread ».",
          },
          {
            name: "@/domains/journal/entries",
            importNames: ["saveEntry", "captureDay"],
            message: "Écriture du journal : passer par une action (ownerAction, ADR 0045).",
          },
          {
            name: "@/domains/journal/habits",
            importNames: ["createHabit", "updateHabit", "moveHabit", "archiveHabit", "checkHabit", "setHabitMeasure"],
            message: "Écriture d'une habitude : passer par une action (ownerAction, ADR 0045).",
          },
          {
            name: "@/domains/halloffame/tickets",
            importNames: ["createTicket", "updateTicket", "removeTicket"],
            message: "Écriture d'un billet : passer par une action (ownerAction, ADR 0045).",
          },
          {
            name: "@/domains/halloffame/bucket",
            importNames: ["addBucketItem", "renameBucketItem", "setBucketDone", "removeBucketItem"],
            message: "Écriture de la bucket list : passer par une action (ownerAction, ADR 0045).",
          },
          {
            name: "@/domains/halloffame/goals",
            importNames: ["createLifeGoal", "updateLifeGoal", "removeLifeGoal"],
            message: "Écriture d'un objectif : passer par une action (ownerAction, ADR 0045).",
          },
          {
            name: "@/domains/objectives/career",
            importNames: ["createCareerGoal", "updateCareerGoal", "removeCareerGoal"],
            message: "Écriture d'un objectif de carrière : passer par une action (ownerAction, ADR 0045).",
          },
          {
            name: "@/domains/objectives/finance",
            importNames: ["createFinanceGoal", "updateFinanceGoal", "removeFinanceGoal"],
            message: "Écriture d'un objectif de finance : passer par une action (ownerAction, ADR 0045).",
          },
          {
            name: "@/domains/objectives/pilotage",
            importNames: ["addNextAction", "saveReview"],
            message: "Prochaine action ou bilan des objectifs : passer par une action (ownerAction, ADR 0045).",
          },
          {
            name: "@/domains/objectives/learning",
            importNames: [
              "createLearning",
              "updateLearning",
              "removeLearning",
              "addLearningStep",
              "updateLearningStep",
              "removeLearningStep",
              "addLearningTime",
              "removeLearningTime",
              "addLearningTask",
            ],
            message: "Écriture d'un apprentissage : passer par une action (ownerAction, ADR 0045).",
          },
          {
            name: "@/domains/halloffame/trophies",
            importNames: ["createTrophy", "removeTrophy"],
            message: "Écriture d'un trophée : passer par une action (ownerAction, ADR 0045).",
          },
          {
            name: "@/domains/halloffame/recap",
            importNames: ["saveYearRecap", "saveFrameText"],
            message: "Récap de l'année : passer par une action (ownerAction, ADR 0045).",
          },
          {
            name: "@/domains/sport/plan",
            importNames: [
              "createRoutine",
              "updateRoutine",
              "moveRoutine",
              "archiveRoutine",
              "createSkill",
              "updateSkill",
              "setSkillStep",
              "archiveSkill",
              "updateSportSettings",
            ],
            message: "Écriture du sport : passer par une action (ownerAction, ADR 0045).",
          },
          {
            name: "@/domains/sport/equipment",
            importNames: [
              "markMaintenanceDone",
              "saveEquipment",
              "retireEquipment",
              "addMaintenance",
              "updateMaintenance",
              "archiveMaintenance",
            ],
            message: "Matériel et entretiens : passer par une action (ownerAction, ADR 0045).",
          },
          {
            name: "@/domains/sport/goals",
            importNames: ["createGoal", "renameGoal", "setGoalStatus", "removeGoal"],
            message: "Objectif sportif : passer par une action (ownerAction, ADR 0045).",
          },
          {
            name: "@/domains/sport/workouts",
            importNames: ["createManualWorkout", "updateWorkout", "confirmWorkout", "dismissWorkout", "removeWorkout"],
            message: "Séance de sport : passer par une action (ownerAction, ADR 0045).",
          },
          {
            name: "@/domains/finances/properties",
            importNames: [
              "createProperty",
              "updateProperty",
              "removeProperty",
              "createLease",
              "updateLease",
              "removeLease",
              "createCharge",
              "updateCharge",
              "removeCharge",
              "createLoan",
              "updateLoan",
              "removeLoan",
            ],
            message: "Écriture d'un bien immobilier : passer par une action (ownerAction, ADR 0045).",
          },
          {
            name: "@/domains/finances/property-ledger",
            importNames: ["createMovement", "removeMovement", "createRule", "removeRule"],
            message: "Écriture d'un mouvement ou d'une règle de bien : passer par une action (ownerAction, ADR 0045).",
          },
          {
            name: "@/domains/finances/property-issues",
            importNames: ["createIssue", "updateIssue", "removeIssue"],
            message: "Écriture d'un problème de bien : passer par une action (ownerAction, ADR 0045).",
          },
          {
            name: "@/domains/inventory/objects",
            importNames: [
              "createObject",
              "updateObject",
              "removeObject",
              "setObjectPhoto",
              "linkPurchase",
              "unlinkPurchase",
              "attachDocument",
              "detachDocument",
            ],
            message: "Écriture d'un objet : passer par une action (ownerAction, ADR 0045).",
          },
          {
            name: "@/domains/inventory/books",
            importNames: ["createBook", "updateBook", "removeBook", "setBookCover"],
            message: "Écriture d'un livre : passer par une action (ownerAction, ADR 0045).",
          },
          {
            name: "@/domains/inventory/categories",
            importNames: ["createCategory", "updateCategory", "removeCategory"],
            message: "Catégorie d'objets : passer par une action (ownerAction, ADR 0045).",
          },
          {
            name: "@/domains/inventory/wishes",
            importNames: ["createWish", "updateWish", "obtainWish", "removeWish"],
            message: "Wishlist : passer par une action (ownerAction, ADR 0045).",
          },
          {
            name: "@/domains/inventory/loans",
            importNames: ["openLoan", "closeLoan"],
            message: "Prêt : passer par une action (ownerAction, ADR 0045).",
          },
          {
            name: "@/domains/inventory/genres",
            importNames: ["acceptGenres"],
            message: "Genres des livres : action « inventory.book.genres ».",
          },
          {
            name: "@/domains/inventory/library",
            importNames: ["saveSpineColors", "placeItem", "unplaceItem", "applyShelving"],
            message: "Rangement de la bibliothèque : passer par une action (ownerAction, ADR 0045).",
          },
          {
            name: "@/domains/homestead/furniture",
            importNames: ["updateShelf", "setShelfLayout"],
            message: "Étagères : passer par une action (ownerAction, ADR 0045).",
          },
          {
            name: "@/domains/homestead/spaces",
            importNames: [
              "createSpace",
              "updateSpace",
              "removeSpace",
              "createElement",
              "updateElement",
              "removeElement",
              "linkSpaceTransaction",
              "unlinkSpaceTransaction",
            ],
            message: "Espaces et éléments du homestead : passer par une action (ownerAction, ADR 0045).",
          },
          {
            name: "@/domains/homestead/plants",
            importNames: ["createPlant", "updatePlant", "removePlant"],
            message: "Plantes : passer par une action (ownerAction, ADR 0045).",
          },
          {
            name: "@/domains/homestead/land",
            importNames: ["createListing", "updateListing", "removeListing", "saveCriteria"],
            message: "Terrains et critères : passer par une action (ownerAction, ADR 0045).",
          },
          {
            name: "@/domains/homestead/finds",
            importNames: ["captureFind", "updateFind", "acceptProposal", "removeFind"],
            message: "Trouvailles : passer par une action (ownerAction, ADR 0045).",
          },
          {
            name: "@/domains/homestead/plan",
            importNames: [
              "updateHomeTerrain",
              "updateTerrain",
              "saveRelief",
              "createPart",
              "updatePart",
              "archivePart",
              "restorePart",
              "addStandardSteps",
              "addLevel",
              "updateLevel",
              "removeLevel",
              "savePanes",
              "resetPanes",
            ],
            message: "Plan 3D : passer par une action (ownerAction, ADR 0045).",
          },
          {
            name: "@/domains/homestead/plan-networks",
            importNames: [
              "createLine",
              "updateLine",
              "removeLine",
              "createFlow",
              "updateFlow",
              "removeFlow",
              "createHeatOption",
              "updateHeatOption",
              "removeHeatOption",
            ],
            message: "Réseaux et chauffage : passer par une action (ownerAction, ADR 0045).",
          },
          {
            name: "@/domains/homestead/maintenance",
            importNames: ["createMaintenance", "updateMaintenance", "markMaintenanceDone", "removeMaintenance"],
            message: "Entretiens du homestead : passer par une action (ownerAction, ADR 0045).",
          },
          {
            name: "@/domains/tasks/categories",
            importNames: ["createCategory", "updateCategory"],
            message: "Catégorie de tâches : passer par une action (ownerAction, ADR 0045).",
          },
          {
            name: "@/domains/tasks/templates",
            importNames: ["saveTemplate", "setTemplateEnabled", "deleteTemplate"],
            message: "Modèle de tâches : passer par une action (ownerAction, ADR 0045).",
          },
          {
            name: "@/domains/tasks/projects",
            importNames: ["createProject", "updateProject", "archiveProject"],
            message: "Projet : passer par une action (ownerAction, ADR 0045).",
          },
          {
            name: "@/lib/contexts/contexts",
            importNames: ["createContext", "updateContext"],
            message: "Contexte : passer par une action (ownerAction, ADR 0045).",
          },
          {
            name: "@/lib/items/links",
            importNames: ["linkItems", "unlinkItems"],
            message: "Lien entre éléments : passer par une action (ADR 0045).",
          },
          { name: "@/lib/modules/settings", importNames: ["setModuleEnabled"], message: "Activer un module : action « modules.enable »." },
          {
            name: "@/domains/notes/quotes",
            importNames: ["createQuote", "removeQuote"],
            message: "Citation : passer par une action (ADR 0045).",
          },
          {
            name: "@/domains/health/shopping-lists",
            importNames: [
              "createShoppingList",
              "renameShoppingList",
              "removeShoppingList",
              "linkShoppingListEvent",
              "setShoppingListAisles",
              "moveShoppingItem",
            ],
            message: "Écriture d'une liste de courses : passer par une action (ownerAction, ADR 0045).",
          },
          {
            name: "@/domains/health/shopping",
            importNames: [
              "addShoppingItem",
              "setShoppingDone",
              "removeShoppingItem",
              "clearDoneShopping",
              "addShoppingForConsumable",
              "dropShoppingForConsumable",
            ],
            message: "Liste des courses : passer par une action (ownerAction, ADR 0045).",
          },
          {
            name: "@/domains/streameo/watch",
            importNames: ["forgetWatch", "updateMediaSettings"],
            message: "Streameo : passer par une action (ownerAction, ADR 0045).",
          },
          {
            name: "@/domains/streameo/watchlist",
            importNames: ["addToWatchlist", "setWatchlistSeen", "removeFromWatchlist"],
            message: "Streameo, liste « À voir » : passer par une action (ownerAction, ADR 0045).",
          },
          {
            name: "@/domains/streameo/netflix",
            importNames: ["importNetflixHistory"],
            message: "Historique Netflix : action « streameo.netflix.import ».",
          },
          {
            name: "@/domains/inventory/amazon",
            importNames: ["importAmazonOrders", "addAmazonLine", "ignoreAmazonLines"],
            message: "Commandes Amazon : actions « inventory.amazon.* ».",
          },
          {
            name: "@/domains/travel/rides",
            importNames: ["importRides"],
            message: "Trajets Uber et Bolt : action « travel.rides.import ».",
          },
          {
            name: "@/domains/travel/pin-traveler-import",
            importNames: ["applyPinTravelerImport", "undoImportBatch"],
            message:
              "Import Pin Traveler : actions « travel.import.apply » et « travel.import.undo » (l'aperçu et l'essai d'annulation se lisent directement).",
          },
          {
            name: "@/domains/travel/companions",
            importNames: ["addCompanion", "removeCompanion"],
            message: "Accompagnants d'un voyage : actions « travel.companion.add » et « travel.companion.remove ».",
          },
          {
            name: "@/domains/travel/year-review-store",
            importNames: ["saveReviewCustomization"],
            message: "Bilan de l'année : action « travel.year_review.save ».",
          },
          {
            name: "@/domains/travel/pin-traveler-deposits",
            importNames: ["depositExport", "applyDeposit", "dismissDeposit", "setWatchPaused"],
            message: "Dossier surveillé des voyages : actions « travel.import.deposit », « travel.deposit.* » et « travel.watch.pause ».",
          },
          {
            name: "@/domains/travel/map-colors",
            importNames: ["saveMapColors"],
            message: "Couleurs de la carte : action « travel.map.colors ».",
          },
          {
            name: "@/domains/hub/requests",
            importNames: ["setRequestStatus"],
            message: "État d'une demande : action « hub.request.status ».",
          },
          {
            name: "@/domains/hub/close",
            importNames: ["requestTaskClose"],
            message: "Fermer une tâche du hub : action « hub.task.close ».",
          },
          {
            name: "@/domains/members/members",
            importNames: ["createInvitation", "revokeInvitation", "setMemberSpaces", "removeMember"],
            message: "Proches : passer par une action (ownerAction, ADR 0045).",
          },
          {
            name: "@/domains/agents/agents",
            importNames: ["createAgent", "updateAgent", "revokeAgent", "setAgentPolicy", "setAgentsPaused"],
            message: "Agents : passer par une action (ownerAction, lot 17).",
          },
          {
            name: "@/domains/calendar/shared-calendar",
            importNames: ["setCalendarShared"],
            message: "Partager un calendrier : action « calendar.calendar.share » (lot 16).",
          },
          {
            name: "@/domains/streameo/shared-streameo",
            importNames: ["assignProfile", "forgetMemberWatch"],
            message: "Espace « Streameo » : passer par une action (lot 16).",
          },
          {
            name: "@/domains/travel/shared-trips",
            importNames: ["shareTrip", "addSharedChecklistItem", "toggleSharedChecklistItem"],
            message: "Espace « Vacances » : passer par une action (lot 16).",
          },
          {
            name: "@/domains/inventory/shared-library",
            importNames: ["requestBorrow", "cancelBorrowRequest"],
            message: "Espace « Livres » : passer par une action (memberAction, lot 16).",
          },
        ],
      },
    ],
  },
};

export default defineConfig([
  ...next,
  ...ts,
  frameworkFreeCore,
  writesGoThroughActions,
  // Le seul fichier qui importe le lien de Next : il en fait le lien de SYLAS.
  { files: ["src/components/link.tsx"], rules: { "no-restricted-imports": "off" } },
  {
    rules: {
      // Les variables préfixées par _ sont volontairement inutilisées.
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
    },
  },
  // public/carte : le worker de MapLibre, copié depuis node_modules avant chaque build (scripts/copy-map-worker.mjs).
  globalIgnores([".next*/**", ".local/**", "playwright-report/**", "test-results/**", "next-env.d.ts", "public/sw.js", "public/carte/**"]),
]);
