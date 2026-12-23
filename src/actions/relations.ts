import { z } from "zod";
import { dateChange, dateChangeInput, noteChange, noteChangeInput } from "../domains/crm/changes";
import {
  contributionInput,
  giftExpenseInput,
  giftInput,
  giftLeadInput,
  giftStatusInput,
  linkGiftExpense,
  removeContribution,
  removeGift,
  saveContribution,
  saveGift,
  setGiftLead,
  setGiftStatus,
} from "../domains/crm/gifts";
import { changeTouch, touchInput } from "../domains/crm/keep-in-touch";
import { objectiveInput, setObjective } from "../domains/meetings/prepare";
import { defineAction } from "./action";

/**
 * Communication V7, étape 10C (C12) : relations à entretenir, cadeaux, changements notés, objectif d'un rendez-vous.
 * Tout reste dans SYLAS et rien ne contacte personne. Ces gestes parlent de proches et d'argent : une IA n'en fait aucun.
 */
const id = z.uuid();
const mine = { module: "crm", agents: "forbidden" } as const;

export const changeTouchAction = defineAction({
  ...mine,
  name: "crm.touch.change",
  summary: "Activer, reporter, suspendre, reprendre ou désactiver le rappel d'une relation",
  effect: "update",
  input: touchInput,
  run: ({ db, actor }, input) => changeTouch(db, input, actor),
});
export const saveGiftAction = defineAction({
  ...mine,
  name: "crm.gift.save",
  summary: "Noter ou corriger un cadeau",
  effect: "update",
  input: giftInput,
  run: ({ db, actor }, input) => saveGift(db, input, actor),
});
export const setGiftStatusAction = defineAction({
  ...mine,
  name: "crm.gift.status",
  summary: "Marquer un cadeau idée, acheté ou offert",
  effect: "update",
  input: giftStatusInput,
  run: ({ db, actor }, input) => setGiftStatus(db, input, actor),
});
export const removeGiftAction = defineAction({
  ...mine,
  name: "crm.gift.remove",
  summary: "Retirer un cadeau noté",
  effect: "delete",
  input: z.strictObject({ id }),
  run: ({ db, actor }, input) => removeGift(db, input.id, actor),
});
export const saveContributionAction = defineAction({
  ...mine,
  name: "crm.gift.contribution.save",
  summary: "Noter ou corriger une contribution à un cadeau collectif",
  effect: "update",
  input: contributionInput,
  run: ({ db, actor }, input) => saveContribution(db, input, actor),
});
export const removeContributionAction = defineAction({
  ...mine,
  name: "crm.gift.contribution.remove",
  summary: "Retirer une contribution",
  effect: "delete",
  input: z.strictObject({ id }),
  run: ({ db, actor }, input) => removeContribution(db, input.id, actor),
});
export const linkGiftExpenseAction = defineAction({
  ...mine,
  name: "crm.gift.expense",
  summary: "Relier un cadeau à une dépense déjà relevée",
  effect: "update",
  input: giftExpenseInput,
  run: ({ db, actor }, input) => linkGiftExpense(db, input, actor),
});
export const setGiftLeadAction = defineAction({
  ...mine,
  name: "crm.gift.lead",
  summary: "Choisir combien de jours avant préparer un cadeau",
  effect: "update",
  input: giftLeadInput,
  run: ({ db, actor }, input) => setGiftLead(db, input, actor),
});
export const noteChangeAction = defineAction({
  ...mine,
  name: "crm.change.note",
  summary: "Noter un changement (poste, diplôme, déménagement…)",
  effect: "create",
  input: noteChangeInput,
  run: ({ db, actor }, input) => noteChange(db, input, actor),
});
export const dateChangeAction = defineAction({
  ...mine,
  name: "crm.change.date",
  summary: "Corriger la date d'un changement",
  effect: "update",
  input: dateChangeInput,
  run: ({ db, actor }, input) => dateChange(db, input, actor),
});
export const setObjectiveAction = defineAction({
  name: "calendar.meeting.objective",
  module: "agenda",
  agents: "forbidden",
  summary: "Écrire l'objectif privé d'un rendez-vous",
  effect: "update",
  input: objectiveInput,
  run: ({ db, actor }, input) => setObjective(db, input, actor),
});
