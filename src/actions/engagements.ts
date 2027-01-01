import { answerChange, changeInput } from "../domains/engagements/changes";
import {
  commitmentInput,
  commitmentTask,
  commitmentTaskInput,
  restoreCommitment,
  saveCommitment,
} from "../domains/engagements/commitments";
import { decisionMarkInput, markDecision } from "../domains/engagements/decisions";
import { answerMeeting, meetingAnswerInput } from "../domains/engagements/meetings";
import { defineAction, keyringOf } from "./action";

/**
 * Promesses, changements de programme et décisions (Communication V7, étape 12C). Tout vient de messages écrits par
 * d'autres : une IA ne répond jamais à la place d'Alex.
 */
export const commitmentAction = defineAction({
  name: "engagements.commitment",
  module: "messages",
  summary: "Confirmer, corriger, marquer accomplie ou ignorer une promesse repérée",
  effect: "update",
  agents: "forbidden",
  input: commitmentInput,
  run: (ctx, input) => saveCommitment(ctx.db, keyringOf(ctx), input, ctx.actor),
});

export const commitmentTaskAction = defineAction({
  name: "engagements.commitment.task",
  module: "messages",
  summary: "Créer la tâche d'une promesse confirmée",
  effect: "create",
  agents: "forbidden",
  input: commitmentTaskInput,
  run: (ctx, input) => commitmentTask(ctx.db, keyringOf(ctx), input, ctx.actor),
});

export const commitmentRestoreAction = defineAction({
  name: "engagements.commitment.restore",
  module: "messages",
  summary: "Reprendre une promesse ignorée",
  effect: "update",
  agents: "forbidden",
  input: commitmentTaskInput,
  run: ({ db, actor }, input) => restoreCommitment(db, input, actor),
});

export const changeAction = defineAction({
  name: "engagements.change",
  module: "messages",
  summary: "Appliquer à l'agenda, ou ignorer, un changement annoncé dans une conversation",
  effect: "update",
  agents: "forbidden",
  input: changeInput,
  run: ({ db, actor }, input) => answerChange(db, input, actor),
});

export const decisionAction = defineAction({
  name: "engagements.decision",
  module: "messages",
  summary: "Corriger l'état d'une décision de groupe",
  effect: "update",
  agents: "forbidden",
  input: decisionMarkInput,
  run: ({ db, actor }, input) => markDecision(db, input, actor),
});

export const meetingAction = defineAction({
  name: "engagements.meeting",
  module: "messages",
  summary: "Ajouter à l'agenda, ou ignorer, un rendez-vous lu dans une conversation",
  effect: "create",
  agents: "forbidden",
  input: meetingAnswerInput,
  run: (ctx, input) => answerMeeting(ctx.db, keyringOf(ctx), input, ctx.actor),
});
