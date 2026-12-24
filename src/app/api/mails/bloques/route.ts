import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/mails/bloques { mailId, scope, moveExisting } — bloquer un expéditeur ; DELETE { sender } — le débloquer. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "mail.sender.block"));
  } catch (error) {
    return failure(error);
  }
}

export async function DELETE(request: Request) {
  try {
    return json(await ownerAction(request, "mail.sender.unblock"));
  } catch (error) {
    return failure(error);
  }
}
