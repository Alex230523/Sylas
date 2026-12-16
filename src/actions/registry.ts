import * as agenda from "./agenda";
import * as business from "./business";
import * as finances from "./finances";
import * as health from "./health";
import * as tasks from "./tasks";

/**
 * Le catalogue des actions (lot 15). Un module y entre quand ses routes y
 * passent : Tâches, l'entretien du matériel de sport et les fenêtres de projet
 * d'abord, puis l'agenda, les finances, le budget et la santé ; les autres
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
