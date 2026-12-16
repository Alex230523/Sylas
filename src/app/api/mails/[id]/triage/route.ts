import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/**
 * POST /api/mails/:id/triage { type?, urgency?, contextId?, dueOn? } —
 * correction du tri par Alex : définitive (l'IA ne repasse plus) et gardée
 * pour le jeu de test du tri. Action `mail.triage.correct`.
 */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    await ownerAction(request, "mail.triage.correct", (correction) => ({ id, correction }));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
