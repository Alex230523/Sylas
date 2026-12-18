import { dismissRemark, dismissRemarkSchema } from "../domains/assistant/remarks";
import { defineAction } from "./action";

/**
 * La page Aujourd'hui (plan unique 11) : écarter une remarque de SYLAS pour la
 * journée. C'est la réponse d'Alex à une suggestion de SYLAS : une IA ne
 * l'écarte pas à sa place.
 */
export const dismissRemarkAction = defineAction({
  name: "cockpit.remark.dismiss",
  module: "cockpit",
  summary: "Écarter une remarque de SYLAS pour aujourd'hui",
  effect: "update",
  agents: "forbidden",
  input: dismissRemarkSchema,
  run: ({ db, actor }, input) => dismissRemark(db, input, actor),
});
