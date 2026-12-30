import { z } from "zod";
import { AppError } from "@/lib/errors";
import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/**
 * POST /api/contacts/proposes — décider des fiches proposées. Le champ `op` choisit l'action :
 * `accept` { entries, inICloud } (`crm.proposals.accept`), `attach` { key, personId } (`crm.proposals.attach`),
 * `dismiss` { keys } (`crm.proposals.dismiss`).
 */
export const dynamic = "force-dynamic";

const ACTIONS = { accept: "crm.proposals.accept", attach: "crm.proposals.attach", dismiss: "crm.proposals.dismiss" } as const;

export async function POST(request: Request) {
  try {
    const op = z.enum(["accept", "attach", "dismiss"]).safeParse(new URL(request.url).searchParams.get("op"));
    if (!op.success) throw new AppError("INVALID_INPUT", "opération inconnue");
    return json(await ownerAction(request, ACTIONS[op.data]));
  } catch (error) {
    return failure(error);
  }
}
