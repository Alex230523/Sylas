import { OUT_FILE_MAX } from "@/domains/messages/outgoing-files";
import { AppError } from "@/lib/errors";
import { ownerUploadAction } from "@/server/actions";
import { failure, json } from "@/server/http";

/**
 * POST /api/messages/reponse/fichier — joint une photo ou un fichier au brouillon d'une conversation (formulaire : `file`,
 * `conversation`, `cleaned=1` pour une photo redessinée par le navigateur). Rien ne part d'ici (`messages.draft.attach`).
 */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    // Un peu plus que la limite : l'enveloppe du formulaire compte aussi ; le cœur vérifie la taille exacte.
    const file = await ownerUploadAction(request, "messages.draft.attach", OUT_FILE_MAX + 64 * 1024, ({ file, fields }) => {
      if (!file) throw new AppError("INVALID_INPUT", "Aucun fichier reçu.");
      return { conversationKey: fields.conversation ?? "", cleaned: fields.cleaned === "1", file };
    });
    return json({ file }, { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
