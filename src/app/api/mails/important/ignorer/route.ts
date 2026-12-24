import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/mails/important/ignorer { mailId, ignored } — refuser une suggestion « Important », ou revenir dessus. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "mail.important.ignore"));
  } catch (error) {
    return failure(error);
  }
}
