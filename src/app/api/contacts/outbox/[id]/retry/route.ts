import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/contacts/outbox/:id/retry — remet en attente un envoi vers iCloud passé « en échec ». Action `crm.outbox.retry`. */
export const dynamic = "force-dynamic";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    await ownerAction(request, "crm.outbox.retry", () => ({ id }));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
