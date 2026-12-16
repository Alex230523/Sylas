import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/**
 * POST /api/mails/:id/send { to, cc, subject, body, followUp } — « Envoyer » :
 * la réponse, telle qu'Alex la voit, part dans la boîte d'envoi du compte
 * (envoyée par le worker en quelques secondes, sans jamais de doublon).
 * Avec { retry: true } : renvoie une réponse en échec. Action `mail.reply.send`.
 */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    const { draft } = await ownerAction(request, "mail.reply.send", (reply) => ({ id, reply }));
    return draft ? json({ draft }, { status: 202 }) : json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
