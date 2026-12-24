import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/mails/regles — appliquer une règle de classement ; DELETE { id } — la retirer. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "mail.rule.apply"));
  } catch (error) {
    return failure(error);
  }
}

export async function DELETE(request: Request) {
  try {
    return json(await ownerAction(request, "mail.rule.remove"));
  } catch (error) {
    return failure(error);
  }
}
