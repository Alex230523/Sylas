import { z } from "zod";
import { discardDraft, draftInputSchema, proposeReply, saveDraft } from "@/domains/mail/drafts";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getKeyring, getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * Brouillon de réponse d'un mail :
 * POST   { instruction? } — Claude Sonnet propose un texte (rien n'est envoyé) ;
 * PUT    { to, cc, subject, body, followUp } — Alex enregistre son brouillon ;
 * DELETE — supprime le brouillon.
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
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const { id } = await params;
    const input = await readJson(request, draftInputSchema);
    return json({ draft: await saveDraft(getPool(), id, input) });
  } catch (error) {
    return failure(error);
  }
}

export async function DELETE(request: Request, { params }: Context) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const { id } = await params;
    await discardDraft(getPool(), id);
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
