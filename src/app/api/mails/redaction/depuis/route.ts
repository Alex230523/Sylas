import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/**
 * POST /api/mails/redaction/depuis — { mailItemId, mode: "reply" | "reply_all" | "forward" } : ouvrir une réponse ou un
 * transfert dans la fenêtre de rédaction (`mail.compose.start`). Une réponse reprend le brouillon ouvert de son mail.
 */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json({ composition: await ownerAction(request, "mail.compose.start") });
  } catch (error) {
    return failure(error);
  }
}
