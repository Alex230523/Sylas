import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/mails/regles/annuler { kind, id } — défaire un classement par règle (`mail.rule.undo`). */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "mail.rule.undo"));
  } catch (error) {
    return failure(error);
  }
}
