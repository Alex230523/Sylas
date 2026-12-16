import { z } from "zod";
import { requestTaskClose } from "../domains/hub/close";
import { setRequestStatus } from "../domains/hub/requests";
import { AppError } from "../lib/errors";
import { defineAction } from "./action";

/**
 * Actions du méga hub (lot 15). Trier une demande reçue, une IA le fait
 * seule ; fermer une tâche dans l'application d'où elle vient agit hors de
 * SYLAS, donc demande la validation d'Alex (ADR 0050).
 */

const id = z.uuid();

export const setRequestStatusAction = defineAction({
  name: "hub.request.status",
  module: "mega-hub",
  summary: "Changer l'état d'une demande reçue par mail (nouvelle, ouverte, en attente, close)",
  effect: "update",
  agents: "autonomous",
  input: z.object({ id, status: z.enum(["new", "open", "waiting", "closed"]) }),
  run: async ({ db, actor }, input) => {
    if (!(await setRequestStatus(db, input.id, input.status, actor))) throw new AppError("NOT_FOUND");
  },
});

export const closeTaskAction = defineAction({
  name: "hub.task.close",
  module: "mega-hub",
  summary: "Fermer une tâche dans l'application d'où elle vient",
  effect: "update",
  agents: "validation",
  input: z.object({ id }),
  run: ({ db, actor, meta }, input) => requestTaskClose(db, input.id, actor, meta),
});
