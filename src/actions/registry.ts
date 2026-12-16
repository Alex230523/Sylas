import * as agenda from "./agenda";
import * as business from "./business";
import * as crm from "./crm";
import * as finances from "./finances";
import * as hof from "./hall-of-fame";
import * as health from "./health";
import * as home from "./home";
import * as journal from "./journal";
import * as mail from "./mail";
import * as notes from "./notes";
import * as tasks from "./tasks";
import * as travel from "./travel";

/**
 * Le catalogue des actions (lot 15). Un module y entre quand ses routes y
 * passent : Tâches, l'entretien du matériel de sport et les fenêtres de projet
 * d'abord, puis l'agenda, les finances, le budget, la santé, les mails, le
 * CRM, la page Maison, les notes, les voyages, le journal et le Hall of
 * Fame ; les autres
 * suivent, module par module (ADR 0045). Les agents du
 * lot 17 ne verront que ce catalogue.
 */
// La clé répète le nom de l'action (un test le vérifie) : c'est ce qui donne aux appelants le nom exact et le type de l'entrée.
const ACTIONS = {
  "tasks.create": tasks.createTaskAction,
  "tasks.capture": tasks.captureTaskAction,
  "tasks.update": tasks.updateTaskAction,
  "tasks.archive": tasks.archiveTaskAction,
  "tasks.plan": tasks.planTaskAction,
  "sport.maintenance_done": tasks.maintenanceDoneAction,
  "business.allowance_cap.save": business.saveAllowanceCapAction,
  "business.allowance.create": business.createAllowanceAction,
  "business.allowance.delete": business.deleteAllowanceAction,
  "business.funding.create": business.createFundingAction,
  "business.funding.update": business.updateFundingAction,
  "business.funding.archive": business.archiveFundingAction,
  "business.payout.create": business.createPayoutAction,
  "business.payout.delete": business.deletePayoutAction,
  "calendar.event.create": agenda.createEventAction,
  "calendar.event.update": agenda.updateEventAction,
  "calendar.event.delete": agenda.deleteEventAction,
  "calendar.occurrence.delete": agenda.deleteOccurrenceAction,
  "calendar.conflict.resolve": agenda.resolveConflictAction,
  "calendar.outbox.retry": agenda.retryOutboxAction,
  "calendar.calendar.update": agenda.updateCalendarAction,
  "tasks.deadline.create": agenda.createDeadlineAction,
  "tasks.deadline.update": agenda.updateDeadlineAction,
  "tasks.deadline.delete": agenda.deleteDeadlineAction,
  "finances.transaction.categorize": finances.categorizeTransactionAction,
  "finances.suggestion.decide": finances.decideSuggestionAction,
  "finances.auto_category.undo": finances.undoAutoCategoryAction,
  "finances.advance.mark": finances.markAdvanceAction,
  "finances.budget.set_context": finances.setBudgetContextAction,
  "finances.account.set_consent": finances.setAccountConsentAction,
  "finances.settings.update": finances.updateFinanceSettingsAction,
  "budget.settings.update": finances.updateBudgetSettingsAction,
  "budget.fixed_cost.create": finances.createFixedCostAction,
  "budget.fixed_cost.update": finances.updateFixedCostAction,
  "budget.fixed_cost.delete": finances.deleteFixedCostAction,
  "health.profile.save": health.saveProfileAction,
  "health.condition.create": health.createConditionAction,
  "health.condition.update": health.updateConditionAction,
  "health.condition.delete": health.deleteConditionAction,
  "health.vaccine.create": health.createVaccineAction,
  "health.vaccine.update": health.updateVaccineAction,
  "health.vaccine.delete": health.deleteVaccineAction,
  "health.practitioner.save": health.savePractitionerAction,
  "health.practitioner.remove": health.removePractitionerAction,
  "health.appointment.create": health.createAppointmentAction,
  "health.appointment.update": health.updateAppointmentAction,
  "health.appointment.delete": health.deleteAppointmentAction,
  "health.lab_report.create": health.createLabReportAction,
  "health.lab_report.delete": health.deleteLabReportAction,
  "health.genome.save": health.saveGenomeAction,
  "health.genome.delete": health.deleteGenomeAction,
  "health.genome_marker.add": health.addGenomeMarkerAction,
  "health.genome_marker.delete": health.deleteGenomeMarkerAction,
  "health.treatment.create": health.createTreatmentAction,
  "health.treatment.update": health.updateTreatmentAction,
  "health.treatment.restock": health.restockTreatmentAction,
  "health.treatment.delete": health.deleteTreatmentAction,
  "health.intake.record": health.recordIntakeAction,
  "health.slot.confirm": health.confirmSlotAction,
  "mail.handled.set": mail.setHandledAction,
  "mail.archive": mail.archiveMailAction,
  "mail.draft.save": mail.saveDraftAction,
  "mail.draft.discard": mail.discardDraftAction,
  "mail.reply.send": mail.sendReplyAction,
  "mail.triage.correct": mail.correctTriageAction,
  "mail.triage.requeue": mail.requeueTriageAction,
  "mail.parcel.set_status": mail.setParcelStatusAction,
  "crm.person.create": crm.createPersonAction,
  "crm.person.update": crm.updatePersonAction,
  "crm.person.delete": crm.deletePersonAction,
  "crm.organization.create": crm.createOrganizationAction,
  "crm.organization.update": crm.updateOrganizationAction,
  "crm.interaction.add": crm.addInteractionAction,
  "crm.interaction.delete": crm.deleteInteractionAction,
  "crm.relationship.add": crm.addRelationshipAction,
  "crm.relationship.remove": crm.removeRelationshipAction,
  "crm.address_book.update": crm.updateAddressBookAction,
  "crm.outbox.retry": crm.retryContactOutboxAction,
  "home.favorite.set": home.setFavoriteAction,
  "home.settings.update": home.updateHomeSettingsAction,
  "home.plan.update": home.updateHomeTerrainAction,
  "home.refresh": home.refreshHomeAction,
  "notes.note.create": notes.createNoteAction,
  "notes.note.update": notes.updateNoteAction,
  "notes.note.remove": notes.removeNoteAction,
  "notes.meeting_note.open": notes.meetingNoteAction,
  "notes.memo.retry": notes.retryMemoAction,
  "travel.trip.create": travel.createTripAction,
  "travel.trip.update": travel.updateTripAction,
  "travel.trip.remove": travel.removeTripAction,
  "travel.stop.add": travel.addStopAction,
  "travel.stop.update": travel.updateStopAction,
  "travel.stop.remove": travel.removeStopAction,
  "travel.checklist.add": travel.addChecklistAction,
  "travel.cover.set": travel.setCoverAction,
  "travel.photos.reread": travel.rereadPhotosAction,
  "travel.expense.link": travel.linkExpenseAction,
  "travel.expense.unlink": travel.unlinkExpenseAction,
  "travel.journal.save": travel.saveJournalAction,
  "travel.place.create": travel.createPlaceAction,
  "travel.place.update": travel.updatePlaceAction,
  "travel.place.remove": travel.removePlaceAction,
  "journal.entry.save": journal.saveEntryAction,
  "journal.day.capture": journal.captureDayAction,
  "journal.habit.check": journal.checkHabitAction,
  "journal.habit.create": journal.createHabitAction,
  "journal.habit.update": journal.updateHabitAction,
  "journal.habit.move": journal.moveHabitAction,
  "journal.habit.archive": journal.archiveHabitAction,
  "hof.ticket.create": hof.createTicketAction,
  "hof.ticket.update": hof.updateTicketAction,
  "hof.ticket.remove": hof.removeTicketAction,
  "hof.bucket.add": hof.addBucketItemAction,
  "hof.bucket.update": hof.updateBucketItemAction,
  "hof.bucket.remove": hof.removeBucketItemAction,
  "hof.goal.create": hof.createLifeGoalAction,
  "hof.goal.update": hof.updateLifeGoalAction,
  "hof.goal.remove": hof.removeLifeGoalAction,
  "hof.trophy.create": hof.createTrophyAction,
  "hof.trophy.remove": hof.removeTrophyAction,
  "hof.recap.recompute": hof.recomputeRecapAction,
  "hof.recap.frame_text": hof.saveFrameTextAction,
} as const;

export type ActionName = keyof typeof ACTIONS;
export type ActionOf<N extends ActionName> = (typeof ACTIONS)[N];

export function getAction<N extends ActionName>(name: N): ActionOf<N> {
  return ACTIONS[name];
}

export function listActions() {
  return Object.values(ACTIONS);
}

export function isActionName(value: string): value is ActionName {
  return Object.hasOwn(ACTIONS, value);
}
