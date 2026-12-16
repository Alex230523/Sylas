import * as business from "./business";
import * as tasks from "./tasks";

/**
 * Le catalogue des actions (lot 15). Un module y entre quand ses routes y
 * passent : Tâches, l'entretien du matériel de sport et les fenêtres de projet
 * d'abord ; les autres suivent, module par module (ADR 0045). Les agents du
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
