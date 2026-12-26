import { z } from "zod";
import { getMessageDraft, listMessageSends, sendCapability } from "@/domains/messages/compose";
import { draftFile } from "@/domains/messages/outgoing-files";
import { failure, json } from "@/server/http";
import { getKeyring, getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * GET /api/messages/reponse?conversation=thread/…&sousfil= — le brouillon de cette conversation (et de ce sous-fil
 * seulement), son fichier joint, ce que l'envoi permet d'ici, et l'état des envois récents (MSG9).
 */
export const dynamic = "force-dynamic";

const query = z.object({
  conversation: z.string().regex(/^(thread|slack|shared)\/[A-Za-z0-9:._-]{1,120}$/),
  sousfil: z.string().max(120).default(""),
});

export async function GET(request: Request) {
  try {
    await requireOwnerApi(request);
    const url = new URL(request.url);
    const { conversation, sousfil } = query.parse({
      conversation: url.searchParams.get("conversation") ?? "",
      sousfil: url.searchParams.get("sousfil") ?? "",
    });
    const pool = getPool();
    const keys = getKeyring();
    const threadId = conversation.startsWith("thread/") ? conversation.slice(7) : null;
    return json(
      {
        draft: await getMessageDraft(pool, keys, { conversationKey: conversation, subThread: sousfil }),
        file: threadId ? await draftFile(pool, keys, threadId, sousfil) : null,
        capability: await sendCapability(pool, conversation),
        sends: threadId ? await listMessageSends(pool, keys, threadId) : [],
      },
      { headers: { "cache-control": "no-store" } },
    );
  } catch (error) {
    return failure(error);
  }
}
