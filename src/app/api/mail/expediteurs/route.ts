import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/**
 * PUT /api/mail/expediteurs { sender, contextId } — relie une adresse ou un
 * domaine (« @club.example ») à une casquette. Action `mail.sender_context.set`.
 * DELETE /api/mail/expediteurs { sender } — le délie. Action `mail.sender_context.remove`.
 */
export const dynamic = "force-dynamic";

export async function PUT(request: Request) {
  try {
    return json(await ownerAction(request, "mail.sender_context.set"));
  } catch (error) {
    return failure(error);
  }
}

export async function DELETE(request: Request) {
  try {
    return json(await ownerAction(request, "mail.sender_context.remove"));
  } catch (error) {
    return failure(error);
  }
}
