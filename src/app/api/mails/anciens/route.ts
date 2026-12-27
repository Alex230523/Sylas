import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/**
 * Vieux mails (Réglages › Mails) :
 * - PUT { days } : la limite d'âge (`mail.old.limit.set`) ;
 * - POST : le ménage, marquer traités les mails plus vieux que la limite (`mail.old.clean`) ;
 * - DELETE : annuler le dernier ménage (`mail.old.restore`).
 */
export const dynamic = "force-dynamic";

export async function PUT(request: Request) {
  try {
    await ownerAction(request, "mail.old.limit.set");
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "mail.old.clean", () => ({})));
  } catch (error) {
    return failure(error);
  }
}

export async function DELETE(request: Request) {
  try {
    return json(await ownerAction(request, "mail.old.restore", () => ({})));
  } catch (error) {
    return failure(error);
  }
}
