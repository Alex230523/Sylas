import { z } from "zod";
import { proposeReply } from "@/domains/mail/drafts";
import { ownerAction } from "@/server/actions";
import { assertSameOrigin, failure, json, readJson, uuidParam } from "@/server/http";
import { getKeyring, getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * Brouillon de réponse d'un mail :
 * POST   { instruction? } — Claude Sonnet propose un texte (rien n'est envoyé). Pas une action :
 *        un appel à l'IA de plusieurs secondes ne se fait pas dans une transaction ;
 * PUT    { to, cc, subject, body, followUp } — Alex enregistre son brouillon — `mail.draft.save` ;
 * DELETE — supprime le brouillon — `mail.draft.discard`.
 */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const { id } = await params;
    const { instruction } = await readJson(request, z.object({ instruction: z.string().trim().max(500).nullish() }));
    const draft = await proposeReply(getPool(), { keyring: getKeyring() }, id, { instruction, actor: "owner", signal: request.signal });
    return json({ draft });
  } catch (error) {
    return failure(error);
  }
}

export async function PUT(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    return json({ draft: await ownerAction(request, "mail.draft.save", (body) => ({ ...(body as object), id })) });
  } catch (error) {
    return failure(error);
  }
}

export async function DELETE(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    await ownerAction(request, "mail.draft.discard", () => ({ id }));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
