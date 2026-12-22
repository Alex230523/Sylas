import { AppError } from "@/lib/errors";
import { UPLOAD_MAX } from "@/domains/mail/draft-attachments";
import { ownerUploadAction } from "@/server/actions";
import { failure, json, uuidParam } from "@/server/http";

/**
 * POST /api/mails/redaction/:id/pieces — joindre un fichier (formulaire : `file`, et `inline=1` pour une image du
 * texte) à un brouillon (`mail.compose.attach`). Le type vient des octets ; les limites du compte sont vérifiées.
 */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  try {
    const draftId = uuidParam((await params).id);
    const attachment = await ownerUploadAction(request, "mail.compose.attach", UPLOAD_MAX, ({ file, fields }) => {
      if (!file) throw new AppError("INVALID_INPUT", "Aucun fichier reçu.");
      return { draftId, inline: fields.inline === "1", file };
    });
    return json({ attachment });
  } catch (error) {
    return failure(error);
  }
}
